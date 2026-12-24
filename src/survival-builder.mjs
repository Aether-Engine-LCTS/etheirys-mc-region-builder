// CurseForge Survival Custom World Edition builder (v0.3.0).
// Pure Survival (GameType 0), cheats OFF (allowCommands 0), vanilla datapacks only, vanilla noise
// WorldGenSettings so ordinary Minecraft terrain generates outside the pre-built Etheirys chunks.
// Pre-builds every populated settlement from etheirys-atlas-data data/settlements.json with a
// walkable village stamp and real vanilla villagers in entities/r.*.mca.
import { mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { join } from "node:path";
import { TAG, nbt, writeLevelDat } from "./nbt.mjs";
import {
  DATA_VERSION, MIN_Y, MAX_Y, SECTION_MIN_Y, SECTION_MAX_Y,
  blockToChunk, chunkToRegion, buildChunkNbt, writeRegionFile,
  packPaletteIndices, unpackPaletteIndices, packHeightmap,
} from "./anvil.mjs";
import { createVillagerNbt, writeEntityRegions } from "./entities.mjs";

export const SURVIVAL_VERSION = "0.3.0";
export const SURVIVAL_SEED = 1400140014n;
export const SETTLEMENT_HALF = 10; // settlement stamp footprint: 21 x 21 blocks

// ---------------------------------------------------------------- level.dat

function noiseDimension(type, settings, biomeSource) {
  return nbt.compound({
    type: nbt.string(type),
    generator: nbt.compound({
      type: nbt.string("minecraft:noise"),
      settings: nbt.string(settings),
      biome_source: biomeSource,
    }),
  });
}

/** Pure-Survival, advancements-enabled Java 1.21.4 level.dat with vanilla world generation. */
export function createSurvivalLevelDatNbt({ levelName = "Etheirys Survival", spawn, seed = SURVIVAL_SEED } = {}) {
  const multiNoise = (preset) => nbt.compound({ type: nbt.string("minecraft:multi_noise"), preset: nbt.string(preset) });
  return nbt.compound({
    Data: nbt.compound({
      version: nbt.int(19133),
      DataVersion: nbt.int(DATA_VERSION),
      LevelName: nbt.string(levelName),
      GameType: nbt.int(0),
      Difficulty: nbt.byte(2),
      DifficultyLocked: nbt.byte(0),
      hardcore: nbt.byte(0),
      allowCommands: nbt.byte(0),
      initialized: nbt.byte(1),
      WasModded: nbt.byte(0),
      SpawnX: nbt.int(spawn.x),
      SpawnY: nbt.int(spawn.y),
      SpawnZ: nbt.int(spawn.z),
      SpawnAngle: nbt.float(0),
      Time: nbt.long(0n),
      DayTime: nbt.long(1000n),
      LastPlayed: nbt.long(BigInt(Date.now())),
      clearWeatherTime: nbt.int(0),
      raining: nbt.byte(0),
      rainTime: nbt.int(0),
      thundering: nbt.byte(0),
      thunderTime: nbt.int(0),
      BorderCenterX: nbt.double(0),
      BorderCenterZ: nbt.double(0),
      BorderSize: nbt.double(59999968),
      BorderSafeZone: nbt.double(5),
      BorderWarningBlocks: nbt.int(5),
      BorderWarningTime: nbt.int(15),
      BorderDamagePerBlock: nbt.double(0.2),
      spawnBonusChest: nbt.byte(0),
      DataPacks: nbt.compound({
        Enabled: nbt.list(TAG.STRING, [nbt.string("vanilla")]),
        Disabled: nbt.list(TAG.STRING, []),
      }),
      Version: nbt.compound({
        Id: nbt.int(DATA_VERSION),
        Name: nbt.string("1.21.4"),
        Series: nbt.string("main"),
        Snapshot: nbt.byte(0),
      }),
      WorldGenSettings: nbt.compound({
        bonus_chest: nbt.byte(0),
        generate_structures: nbt.byte(1),
        seed: nbt.long(BigInt(seed)),
        dimensions: nbt.compound({
          "minecraft:overworld": noiseDimension("minecraft:overworld", "minecraft:overworld", multiNoise("minecraft:overworld")),
          "minecraft:the_nether": noiseDimension("minecraft:the_nether", "minecraft:nether", multiNoise("minecraft:nether")),
          "minecraft:the_end": noiseDimension("minecraft:the_end", "minecraft:end", nbt.compound({ type: nbt.string("minecraft:the_end") })),
        }),
      }),
    }),
  });
}

// ---------------------------------------------------------------- chunk grid

const keyOf = (name, props) => (props ? name + "|" + Object.entries(props).sort().map(([k, v]) => k + "=" + v).join(",") : name);

class ChunkGrid {
  constructor(cx, cz, chunkNbt) {
    this.cx = cx; this.cz = cz;
    this.sections = [];
    this.biomes = [];
    const secs = chunkNbt.value.sections.value;
    for (let sy = SECTION_MIN_Y; sy <= SECTION_MAX_Y; sy++) {
      const sec = secs.find((s) => s.value.Y.value === sy);
      const arr = new Array(4096).fill("minecraft:air");
      const propsArr = new Array(4096).fill(null);
      let biome = "minecraft:plains";
      if (sec) {
        const bs = sec.value.block_states.value;
        const pal = bs.palette.value;
        const idx = pal.length === 1 ? null : unpackPaletteIndices(bs.data.value, pal.length, 4096);
        for (let i = 0; i < 4096; i++) {
          const p = pal[idx ? idx[i] : 0].value;
          arr[i] = p.Name.value;
          if (p.Properties) {
            const props = {};
            for (const [k, v] of Object.entries(p.Properties.value)) props[k] = v.value;
            propsArr[i] = props;
          }
        }
        biome = sec.value.biomes?.value?.palette?.value?.[0]?.value ?? biome;
      }
      this.sections.push(arr);
      this.props = this.props ?? [];
      this.props.push(propsArr);
      this.biomes.push(biome);
    }
  }
  lx(x) { return ((x % 16) + 16) % 16; }
  get(x, y, z) {
    if (y < MIN_Y || y > MAX_Y) return "minecraft:air";
    const s = Math.floor(y / 16) - SECTION_MIN_Y;
    return this.sections[s][(this.lx(y) * 16 + this.lx(z)) * 16 + this.lx(x)];
  }
  set(x, y, z, name, props = null) {
    if (y < MIN_Y || y > MAX_Y) return;
    const s = Math.floor(y / 16) - SECTION_MIN_Y;
    const i = (this.lx(y) * 16 + this.lx(z)) * 16 + this.lx(x);
    this.sections[s][i] = name;
    this.props[s][i] = props;
  }
  toNbt() {
    const sectionCompounds = [];
    const worldSurface = new Int32Array(256).fill(MIN_Y - 1);
    const motionBlocking = new Int32Array(256).fill(MIN_Y - 1);
    for (let s = 0; s < this.sections.length; s++) {
      const blocks = this.sections[s];
      const propsArr = this.props[s];
      const paletteMap = new Map();
      const paletteList = [];
      const indices = new Uint16Array(4096);
      for (let i = 0; i < 4096; i++) {
        const k = keyOf(blocks[i], propsArr[i]);
        let p = paletteMap.get(k);
        if (p === undefined) {
          p = paletteList.length;
          paletteMap.set(k, p);
          const entry = { Name: nbt.string(blocks[i]) };
          if (propsArr[i]) {
            const pe = {};
            for (const [pk, pv] of Object.entries(propsArr[i])) pe[pk] = nbt.string(String(pv));
            entry.Properties = nbt.compound(pe);
          }
          paletteList.push(nbt.compound(entry));
        }
        indices[i] = p;
      }
      const blockStates = paletteList.length === 1
        ? nbt.compound({ palette: nbt.list(TAG.COMPOUND, paletteList) })
        : nbt.compound({ palette: nbt.list(TAG.COMPOUND, paletteList), data: nbt.longArray(packPaletteIndices(indices, paletteList.length)) });
      sectionCompounds.push(nbt.compound({
        Y: nbt.byte(SECTION_MIN_Y + s),
        block_states: blockStates,
        biomes: nbt.compound({ palette: nbt.list(TAG.STRING, [nbt.string(this.biomes[s])]) }),
      }));
    }
    for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
      for (let y = MAX_Y; y >= MIN_Y; y--) {
        const b = this.get(this.cx * 16 + lx, y, this.cz * 16 + lz);
        if (b !== "minecraft:air") {
          const i = lz * 16 + lx;
          if (worldSurface[i] === MIN_Y - 1) worldSurface[i] = y;
          if (motionBlocking[i] === MIN_Y - 1 && !NON_MOTION.includes(b)) motionBlocking[i] = y;
          if (worldSurface[i] !== MIN_Y - 1 && motionBlocking[i] !== MIN_Y - 1) break;
        }
      }
    }
    return nbt.compound({
      DataVersion: nbt.int(DATA_VERSION),
      xPos: nbt.int(this.cx),
      yPos: nbt.int(SECTION_MIN_Y),
      zPos: nbt.int(this.cz),
      Status: nbt.string("minecraft:full"),
      LastUpdate: nbt.long(0n),
      InhabitedTime: nbt.long(0n),
      sections: nbt.list(TAG.COMPOUND, sectionCompounds),
      Heightmaps: nbt.compound({
        WORLD_SURFACE: nbt.longArray(packHeightmap(worldSurface, MIN_Y)),
        MOTION_BLOCKING: nbt.longArray(packHeightmap(motionBlocking, MIN_Y)),
      }),
      block_entities: nbt.list(TAG.COMPOUND, []),
    });
  }
}
const NON_MOTION = ["minecraft:air", "minecraft:torch", "minecraft:wall_torch", "minecraft:ladder"];

class World {
  constructor(ctx) { this.ctx = ctx; this.chunks = new Map(); }
  chunk(cx, cz) {
    const k = cx + "," + cz;
    let g = this.chunks.get(k);
    if (!g) {
      g = new ChunkGrid(cx, cz, buildChunkNbt(cx, cz, "etheirys:source", this.ctx, { eraIndex: this.ctx.atlasEra.index }));
      this.chunks.set(k, g);
    }
    return g;
  }
  get(x, y, z) { const { chunkX, chunkZ } = blockToChunk(x, z); return this.chunk(chunkX, chunkZ).get(x, y, z); }
  set(x, y, z, name, props) { const { chunkX, chunkZ } = blockToChunk(x, z); this.chunk(chunkX, chunkZ).set(x, y, z, name, props); }
  ensureArea(x0, z0, x1, z1) {
    const a = blockToChunk(x0, z0), b = blockToChunk(x1, z1);
    for (let cz = a.chunkZ; cz <= b.chunkZ; cz++) for (let cx = a.chunkX; cx <= b.chunkX; cx++) this.chunk(cx, cz);
  }
}

const isWater = (b) => b === "minecraft:water" || b === "minecraft:kelp" || b === "minecraft:seagrass";
const isPassable = (b) => b === "minecraft:air" || isWater(b) || NON_MOTION.includes(b);

/** Highest solid block y at (x, z); water counts as the surface for oceans (returns { y, block, water }). */
function surfaceAt(world, x, z) {
  for (let y = MAX_Y; y >= MIN_Y; y--) {
    const b = world.get(x, y, z);
    if (b === "minecraft:air") continue;
    if (isWater(b)) return { y, block: b, water: true };
    return { y, block: b, water: false };
  }
  return { y: MIN_Y, block: "minecraft:bedrock", water: false };
}

// ---------------------------------------------------------------- settlement stamp

const STYLE = {
  desert: { ground: "minecraft:sandstone", accent: "minecraft:cut_sandstone", wall: "minecraft:smooth_sandstone", log: "minecraft:sandstone_wall", roof: "minecraft:smooth_sandstone_slab", bed: "minecraft:orange_bed" },
  plains: { ground: "minecraft:cobblestone", accent: "minecraft:gravel", wall: "minecraft:oak_planks", log: "minecraft:oak_log", roof: "minecraft:oak_slab", bed: "minecraft:red_bed" },
  savanna: { ground: "minecraft:cobblestone", accent: "minecraft:dirt_path", wall: "minecraft:acacia_planks", log: "minecraft:acacia_log", roof: "minecraft:acacia_slab", bed: "minecraft:yellow_bed" },
  snow: { ground: "minecraft:stone_bricks", accent: "minecraft:cobblestone", wall: "minecraft:spruce_planks", log: "minecraft:spruce_log", roof: "minecraft:spruce_slab", bed: "minecraft:blue_bed" },
  swamp: { ground: "minecraft:mud_bricks", accent: "minecraft:gravel", wall: "minecraft:mangrove_planks", log: "minecraft:mangrove_log", roof: "minecraft:mangrove_slab", bed: "minecraft:green_bed" },
  taiga: { ground: "minecraft:cobblestone", accent: "minecraft:gravel", wall: "minecraft:spruce_planks", log: "minecraft:spruce_log", roof: "minecraft:spruce_slab", bed: "minecraft:brown_bed" },
  jungle: { ground: "minecraft:cobblestone", accent: "minecraft:mossy_cobblestone", wall: "minecraft:jungle_planks", log: "minecraft:jungle_log", roof: "minecraft:jungle_slab", bed: "minecraft:lime_bed" },
};

const DIRS = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };
const OPP = { north: "south", south: "north", east: "west", west: "east" };

function flattenPad(world, cx, cz, half, gy, style) {
  for (let dz = -half; dz <= half; dz++) for (let dx = -half; dx <= half; dx++) {
    const x = cx + dx, z = cz + dz;
    // foundation down to solid ground (or up to 6 blocks for water/void)
    for (let y = gy - 1; y >= Math.max(MIN_Y + 1, gy - 24); y--) {
      const b = world.get(x, y, z);
      if (!isPassable(b)) break;
      world.set(x, y, z, style.ground);
    }
    const edge = Math.max(Math.abs(dx), Math.abs(dz)) === half;
    const ring = Math.max(Math.abs(dx), Math.abs(dz)) === 5;
    world.set(x, gy, z, edge ? style.accent : ring && (dx + dz) % 2 === 0 ? style.accent : style.ground);
    for (let y = gy + 1; y <= Math.min(MAX_Y, gy + 14); y++) world.set(x, y, z, "minecraft:air");
  }
}

function buildShelter(world, x0, z0, gy, style, doorSide, bedCount, state) {
  // 5 x 5 shelter from (x0, z0) to (x0+4, z0+4); interior 3 x 3
  const x1 = x0 + 4, z1 = z0 + 4;
  for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
    const wall = x === x0 || x === x1 || z === z0 || z === z1;
    const corner = (x === x0 || x === x1) && (z === z0 || z === z1);
    for (let y = gy + 1; y <= gy + 3; y++) {
      if (wall) world.set(x, y, z, corner ? style.log : style.wall);
      else world.set(x, y, z, "minecraft:air");
    }
    world.set(x, gy + 4, z, style.wall);
  }
  // door opening on the side facing the plaza (2 blocks high)
  const door = { north: [x0 + 2, z0], south: [x0 + 2, z1], west: [x0, z0 + 2], east: [x1, z0 + 2] }[doorSide];
  world.set(door[0], gy + 1, door[1], "minecraft:air");
  world.set(door[0], gy + 2, door[1], "minecraft:air");
  // window slits
  world.set(x0, gy + 2, z0 + 2 === door[1] && doorSide === "west" ? z0 + 1 : z0 + 2, "minecraft:glass_pane");
  // beds: up to 4 foot + head pairs; heads against the back/front interior walls, feet toward the middle row
  const pairs = [
    { x: x0 + 1, foot: z0 + 2, head: z0 + 1, facing: "north" },
    { x: x0 + 3, foot: z0 + 2, head: z0 + 1, facing: "north" },
    { x: x0 + 1, foot: z0 + 2, head: z0 + 3, facing: "south" },
    { x: x0 + 3, foot: z0 + 2, head: z0 + 3, facing: "south" },
  ];
  let placed = 0;
  for (const p of pairs) {
    if (placed >= bedCount) break;
    const fk = p.x + "," + p.foot, hk = p.x + "," + p.head;
    if (state.bedCells.has(fk) || state.bedCells.has(hk)) continue;
    world.set(p.x, gy + 1, p.foot, style.bed, { facing: p.facing, occupied: "false", part: "foot" });
    world.set(p.x, gy + 1, p.head, style.bed, { facing: p.facing, occupied: "false", part: "head" });
    state.bedCells.add(fk); state.bedCells.add(hk);
    placed++;
  }
  world.set(x0 + 2, gy + 3, z0 + 2, "minecraft:air");
  return placed;
}

/** Stamp one settlement. Returns info incl. floor y and villager placements. */
export function stampSettlement(world, s) {
  const style = STYLE[s.villager_type] ?? STYLE.plains;
  const cx = Math.round(s.x), cz = Math.round(s.z);
  const H = SETTLEMENT_HALF;
  world.ensureArea(cx - H - 2, cz - H - 18, cx + H + 18, cz + H + 2);

  const surf = surfaceAt(world, cx, cz);
  let gy;
  let sky = false;
  if (s.sky_platform) {
    gy = Math.min(MAX_Y - 16, Math.round(s.y));
    sky = true;
  } else if (surf.water) {
    gy = Math.max(surf.y + 1, 63);
  } else {
    gy = surf.y;
  }

  flattenPad(world, cx, cz, H, gy, style);
  const floor = gy + 1; // feet level

  // shelters in the four corners, doors facing the plaza
  const state = { bedCells: new Set() };
  const shelters = [
    [cx - H + 1, cz - H + 1, "south"],
    [cx + H - 5, cz - H + 1, "south"],
    [cx - H + 1, cz + H - 5, "north"],
    [cx + H - 5, cz + H - 5, "north"],
  ];
  let bedsPlaced = 0;
  const bedTarget = Math.max(s.beds, s.villager_count);
  for (let i = 0; i < shelters.length; i++) {
    const remaining = bedTarget - bedsPlaced;
    const want = Math.min(4, Math.ceil(remaining / (shelters.length - i)));
    bedsPlaced += buildShelter(world, shelters[i][0], shelters[i][1], gy, style, shelters[i][2], Math.max(1, want), state);
  }
  // overflow beds outdoors along the west and east plaza edges (head to the west, foot to the east)
  const overflow = [];
  for (const dz of [-3, -1, 1, 3]) { overflow.push([cx - 8, cz + dz]); overflow.push([cx + 7, cz + dz]); }
  for (const [hx, bz] of overflow) {
    if (bedsPlaced >= bedTarget) break;
    const fx = hx + 1;
    if (world.get(hx, floor, bz) !== "minecraft:air" || world.get(fx, floor, bz) !== "minecraft:air") continue;
    world.set(hx, floor, bz, style.bed, { facing: "west", occupied: "false", part: "head" });
    world.set(fx, floor, bz, style.bed, { facing: "west", occupied: "false", part: "foot" });
    bedsPlaced++;
  }
  // extra beds if still short (shouldn't happen: 4 shelters x 4 = 16 >= max beds)
  // village bell + campfire at plaza centre
  world.set(cx, floor, cz, "minecraft:bell", { attachment: "floor", facing: "north" });
  world.set(cx + 2, floor, cz, "minecraft:campfire", { lit: "true", signal_fire: "false", waterlogged: "false", facing: "north" });

  // workstations ringing the plaza
  const ring = [];
  for (let d = -4; d <= 4; d++) { ring.push([cx + d, cz - 4]); ring.push([cx + d, cz + 4]); }
  for (let d = -3; d <= 3; d++) { ring.push([cx - 4, cz + d]); ring.push([cx + 4, cz + d]); }
  const wsSpots = ring.filter(([x, z]) => !(x === cx && z === cz));
  const stations = [];
  s.workstations.forEach((w, i) => {
    const [x, z] = wsSpots[(i * 3) % wsSpots.length];
    world.set(x, floor, z, "minecraft:" + w);
    stations.push({ block: "minecraft:" + w, x, y: floor, z });
  });

  // torches on posts at plaza corners
  for (const [dx, dz] of [[-5, -5], [5, -5], [-5, 5], [5, 5]]) {
    world.set(cx + dx, floor, cz + dz, style.log);
    world.set(cx + dx, floor + 1, cz + dz, style.log);
    world.set(cx + dx, floor + 2, cz + dz, "minecraft:torch");
  }

  // sky platform: ladder tower down to the ground/water below, with a small landing
  let tower = null;
  if (sky) {
    const tx = cx, tz = cz + H + 1; // just outside the south edge
    const base = surfaceAt(world, tx, tz + 1);
    const bottom = base.water ? Math.max(base.y + 1, 63) : base.y + 1;
    for (let y = bottom - 1; y <= gy + 1; y++) {
      world.set(tx, y, tz + 1, style.ground); // full-block support column behind the ladder (walls cannot hold ladders)
      world.set(tx, y, tz, "minecraft:ladder", { facing: "north", waterlogged: "false" });
    }
    // landing pad
    for (let dx = -2; dx <= 2; dx++) for (let dz = 0; dz <= 3; dz++) { if (dx === 0 && dz === 0) continue; world.set(tx + dx, bottom - 1, tz + dz, style.ground); }
    world.set(cx, gy, cz + H, style.ground);
    world.set(cx, floor, cz + H, "minecraft:air");
    tower = { x: tx, z: tz, bottom_y: bottom, top_y: gy };
  }

  // villagers: on the plaza ring, profession cycling through the settlement's professions
  const villagerSpots = [];
  for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
    if (Math.abs(dx) <= 1 && Math.abs(dz) <= 1) continue;
    const x = cx + dx, z = cz + dz;
    if (world.get(x, floor, z) === "minecraft:air" && !isPassable(world.get(x, floor - 1, z))) villagerSpots.push([x, z]);
  }
  const villagers = [];
  for (let i = 0; i < s.villager_count; i++) {
    const spot = villagerSpots[i % villagerSpots.length];
    const prof = s.professions[i % s.professions.length];
    const [x, z] = spot;
    const y = floor + Math.floor(i / villagerSpots.length) * 0; // all on the floor
    villagers.push({
      x: x + 0.5, y, z: z + 0.5, settlement: s.id,
      nbt: createVillagerNbt({ x: x + 0.5, y, z: z + 0.5, profession: prof, type: s.villager_type, uuidName: `etheirys:villager:${s.id}:${i}` }),
    });
  }

  return { id: s.id, name: s.name, center: { x: cx, y: gy, z: cz }, floor_y: floor, surface_before: surf, sky_platform: sky, tower, beds: bedsPlaced, workstations: stations, villagers };
}

// ---------------------------------------------------------------- spawn

function findSpawn(world, settlements) {
  const uldah = settlements.find((s) => s.id === "uldah");
  const cx = uldah ? Math.round(uldah.x) : 60000, cz = uldah ? Math.round(uldah.z) : 380000;
  // just west of Ul'dah's citadel wall (walls at radius 18..20), on the road toward Stonesthrow
  for (const dx of [-24, -26, -28, -23, 24, 0]) {
    const x = cx + dx, z = cz;
    const below = world.get(x, surfaceAt(world, x, z).y, z);
    const surf = surfaceAt(world, x, z);
    if (!surf.water && world.get(x, surf.y + 1, z) === "minecraft:air" && world.get(x, surf.y + 2, z) === "minecraft:air") {
      return { x, y: surf.y + 1, z, standing_on: below, settlement: "uldah", note: "Thanalan crossroads just outside Ul'dah's western gate" };
    }
  }
  const surf = surfaceAt(world, cx - 24, cz);
  return { x: cx - 24, y: surf.y + 1, z: cz, standing_on: surf.block, settlement: "uldah" };
}

// ---------------------------------------------------------------- docs

const compass = (a, b) => {
  const dx = b.x - a.x, dz = b.z - a.z;
  if (!dx && !dz) return "here";
  const names = ["E", "SE", "S", "SW", "W", "NW", "N", "NE"];
  return names[((Math.round((Math.atan2(dz, dx) * 180) / Math.PI / 45) % 8) + 8) % 8];
};
export function formatYalms(blocks) {
  const totalIlms = Math.round(Math.abs(blocks) * 36);
  const malms = Math.floor(totalIlms / 63360);
  const yalms = Math.floor((totalIlms - malms * 63360) / 36);
  const parts = [];
  if (malms) parts.push(malms + (malms === 1 ? " malm" : " malms"));
  if (yalms || !malms) parts.push(yalms + (yalms === 1 ? " yalm" : " yalms"));
  return parts.join(" ");
}

function settlementTable(infos, origin) {
  const rows = ["| Settlement | Kind | X | Y (feet) | Z | Villagers | From Ul'dah |", "| --- | --- | --- | --- | --- | --- | --- |"];
  for (const i of infos) {
    const d = Math.hypot(i.center.x - origin.x, i.center.z - origin.z);
    const from = i.id === "uldah" ? "-" : formatYalms(d) + " " + compass(origin, i.center);
    rows.push(`| ${i.name} | ${i.kind} | ${i.center.x} | ${i.floor_y} | ${i.center.z} | ${i.villagers.length} | ${from} |`);
  }
  return rows.join("\n");
}

export function howToPlayText(infos, spawn) {
  const origin = infos.find((i) => i.id === "uldah")?.center ?? spawn;
  const lines = [
    "ETHEIRYS SURVIVAL - HOW TO PLAY (v" + SURVIVAL_VERSION + ")",
    "================================================",
    "",
    "Pure Survival, Normal difficulty, cheats OFF, no datapacks: advancements are enabled.",
    "",
    "Scale: ilm for ilm, yalm for yalm, malm for malm.",
    "  1 yalm = 1 block, 1 malm = 1,760 yalms = 1,760 blocks, 1 ilm = 1/36 yalm.",
    "",
    `You spawn at X ${spawn.x}, Y ${spawn.y}, Z ${spawn.z} - ${spawn.note ?? "near Ul'dah"}.`,
    "Press F3 (Java) to see your coordinates. Facing south, the sun rises on your left (east = +X) and +Z is south.",
    "Outside the pre-built Etheirys areas, ordinary Minecraft terrain generates as usual.",
    "",
    "Every settlement below has a village bell, a campfire, shelters with beds, job-site blocks and living villagers.",
    "",
    "Settlement                                       X          Y      Z        Villagers  From Ul'dah",
  ];
  for (const i of infos) {
    const d = Math.hypot(i.center.x - origin.x, i.center.z - origin.z);
    const from = i.id === "uldah" ? "-" : formatYalms(d) + " " + compass(origin, i.center);
    lines.push(`${i.name.padEnd(48)} ${String(i.center.x).padEnd(10)} ${String(i.floor_y).padEnd(6)} ${String(i.center.z).padEnd(8)} ${String(i.villagers.length).padEnd(10)} ${from}`);
  }
  lines.push("", "The Manderville Gold Saucer is a sky platform; climb the ladder tower on its south side.", "");
  return lines.join("\n");
}

export function curseforgeDescription(infos, spawn) {
  const origin = infos.find((i) => i.id === "uldah")?.center ?? spawn;
  const total = infos.reduce((n, i) => n + i.villagers.length, 0);
  return `# Etheirys Survival - CurseForge Custom World (v${SURVIVAL_VERSION})

Walk the world of Etheirys from Final Fantasy XIV in **pure Minecraft Survival**.

- **Survival only, advancements enabled.** Game mode Survival, cheats off, Normal difficulty, vanilla datapacks only, never opened in Creative.
- **ilm for ilm, yalm for yalm, malm for malm.** 1 yalm = 1 block; 1 malm = 1,760 yalms.
- **${infos.length} living settlements with ${total} vanilla villagers** - Ul'dah, Lost Hope, Stonesthrow, Buscarron's Druthers, Quarrymill, Camp Overlook, Bronze Lake, Gridania, Limsa Lominsa, Ishgard, Kugane, Tuliyollal and more. Each has a village bell, campfire, shelters with beds, torches and job-site blocks.
- **Vanilla Minecraft terrain generates seamlessly outside the pre-built Etheirys areas**, so there is always more world to explore.
- Spawn: X ${spawn.x}, Y ${spawn.y}, Z ${spawn.z} (${spawn.note ?? "near Ul'dah"}).

## Install (Java Edition 1.21.4)

1. Download \`etheirys-survival-java-v${SURVIVAL_VERSION}.zip\` and unzip it.
2. Move the \`Etheirys-Survival-v${SURVIVAL_VERSION}\` folder into \`.minecraft/saves/\`.
3. Launch Minecraft Java 1.21.4, open **Singleplayer**, and play **Etheirys Survival**. Do not open it to LAN with cheats or switch it to Creative if you want to keep advancements.

## Install (Bedrock Edition 1.26.70+)

1. Download \`etheirys-survival-bedrock-v${SURVIVAL_VERSION}.mcworld\`.
2. Double-click or tap the file to import **Etheirys Survival v${SURVIVAL_VERSION}** straight into Minecraft Bedrock (no converter needed).
3. Play in Survival with cheats off to keep Bedrock achievements enabled. All 42 settlements, 278 villagers, and colored beds are already included with no Behavior Packs or experiments.

*(Looking for the separate Explorer/Dimensions edition with custom dimensions and teleport hubs? Use \`etheirys-bedrock-v${SURVIVAL_VERSION}.mcaddon\` instead—note that it uses Behavior Packs and Beta APIs, so it is not achievement-safe.)*

## Settlements

${settlementTable(infos, origin)}

Built by Glasswing for the #OneMoment crew. Coordinates are calibrated macro-scale placements and will be refined against lore measurements.
`;
}

// ---------------------------------------------------------------- main build

export function selectSettlements(atlas, spec) {
  const all = atlas.settlements ?? [];
  if (!all.length) throw new Error("atlas has no settlements (needs etheirys-atlas-data >= v0.3.0)");
  if (!spec || spec === "all") return all;
  const ids = String(spec).split(",").map((s) => s.trim()).filter(Boolean);
  return ids.map((id) => {
    const s = all.find((x) => x.id === id);
    if (!s) throw new Error("Unknown settlement '" + id + "'");
    return s;
  });
}

export function buildSurvivalWorld({ ctx, outDir, settlements = "all", radius = 1, levelName = "Etheirys Survival" }) {
  if (existsSync(outDir)) rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  const list = selectSettlements(ctx.atlas, settlements);
  const r = Math.max(0, Number(radius) | 0);
  const world = new World(ctx);

  // surrounding terrain radius around each settlement
  for (const s of list) {
    const { chunkX, chunkZ } = blockToChunk(Math.round(s.x), Math.round(s.z));
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) world.chunk(chunkX + dx, chunkZ + dz);
  }

  const infos = [];
  for (const s of list) infos.push({ ...stampSettlement(world, s), kind: s.kind, region_id: s.region_id });

  const spawn = findSpawn(world, list);

  // terrain region files
  const byMca = new Map();
  for (const g of world.chunks.values()) {
    const { regionX, regionZ } = chunkToRegion(g.cx, g.cz);
    const name = `r.${regionX}.${regionZ}.mca`;
    if (!byMca.has(name)) byMca.set(name, []);
    byMca.get(name).push({ chunkX: g.cx, chunkZ: g.cz, nbt: g.toNbt() });
  }
  const regionDir = join(outDir, "region");
  const regionFiles = [];
  for (const [name, chunks] of byMca) {
    const res = writeRegionFile(join(regionDir, name), chunks);
    regionFiles.push({ file: "region/" + name, bytes: res.bytes, chunks: res.chunkCount });
  }

  // entity region files
  const placed = infos.flatMap((i) => i.villagers);
  const entityFiles = writeEntityRegions(join(outDir, "entities"), placed);

  const level = writeLevelDat(join(outDir, "level.dat"), createSurvivalLevelDatNbt({ levelName, spawn }));

  writeFileSync(join(outDir, "HOW-TO-PLAY-SURVIVAL.txt"), howToPlayText(infos, spawn));
  writeFileSync(join(outDir, "CURSEFORGE-DESCRIPTION.md"), curseforgeDescription(infos, spawn));

  const manifest = {
    generator: "etheirys-mc-region-builder",
    edition: "curseforge-survival",
    version: SURVIVAL_VERSION,
    minecraft: "Java Edition 1.21.4",
    rules: { GameType: 0, allowCommands: 0, Difficulty: 2, datapacks: ["vanilla"], advancements: "enabled" },
    scale: "1 yalm = 1 block; 1 malm = 1,760 yalms; 1 ilm = 1/36 yalm",
    spawn,
    radius_chunks: r,
    totals: {
      settlements: infos.length,
      villagers: placed.length,
      terrain_chunks: world.chunks.size,
      region_files: regionFiles.length,
      entity_region_files: entityFiles.length,
    },
    conservation_of_stone: { ok: ctx.worldSource.provenance.ok, core_hash: ctx.worldSource.core_hash },
    level_dat: { gzip_bytes: level.gzipBytes },
    settlements: infos.map((i) => ({
      id: i.id, name: i.name, kind: i.kind, region_id: i.region_id,
      x: i.center.x, floor_y: i.floor_y, z: i.center.z,
      villagers: i.villagers.length, beds: i.beds, sky_platform: i.sky_platform,
      workstations: i.workstations.map((w) => w.block),
    })),
    region_files: regionFiles,
    entity_files: entityFiles.map(({ path, ...f }) => f),
  };
  writeFileSync(join(outDir, "survival-manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  return manifest;
}
