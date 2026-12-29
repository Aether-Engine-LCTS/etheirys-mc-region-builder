#!/usr/bin/env node
// Compile detailed multi-layer exports into a Minecraft Java 1.21.1 world save.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { pathToFileURL } from "node:url";
import { voxelizeZoneToBedrock } from "./export-voxelizer.mjs";
import { chunkToRegion, unpackPaletteIndices } from "./anvil.mjs";
import { TAG, nbt, encodeNbt, decodeNbt, createLevelDatNbt, writeLevelDat } from "./nbt.mjs";
import { ACTIVE_DIMENSIONS } from "./datapack.mjs";

export const JAVA_EXPORT_DATA_VERSION = 3955; // Java 1.21.1, used by the NeoForge server
const AIR = "minecraft:air";

export function toJavaBlock(name) {
  const props = {};
  let id = name;
  switch (name) {
    case "minecraft:brick_block": id = "minecraft:bricks"; break;
    case "minecraft:lit_redstone_lamp": id = "minecraft:redstone_lamp"; props.lit = "true"; break;
    case "minecraft:oak_leaves":
      props.distance = "7"; props.persistent = "true"; props.waterlogged = "false"; break;
    case "minecraft:oak_log":
    case "minecraft:quartz_pillar": props.axis = "y"; break;
    case "minecraft:basalt":
    case "minecraft:deepslate": props.axis = "y"; break;
  }
  const fields = { Name: nbt.string(id) };
  if (Object.keys(props).length) {
    fields.Properties = nbt.compound(Object.fromEntries(Object.entries(props).map(([k, v]) => [k, nbt.string(v)])));
  }
  return nbt.compound(fields);
}

function fromJavaBlock(entry) {
  const name = entry.value.Name.value;
  if (name === "minecraft:bricks") return "minecraft:brick_block";
  if (name === "minecraft:redstone_lamp" && entry.value.Properties?.value.lit?.value === "true") return "minecraft:lit_redstone_lamp";
  return name;
}

class RegionStore {
  constructor(root) { this.root = root; this.open = new Map(); this.overlapChunks = 0; this.chunks = 0; }

  dir(dim) {
    if (dim === "minecraft:overworld") return path.join(this.root, "region");
    const [ns, name] = dim.split(":");
    return path.join(this.root, "dimensions", ns, name, "region");
  }

  handle(dim, cx, cz, create = false) {
    const r = chunkToRegion(cx, cz);
    const file = path.join(this.dir(dim), `r.${r.regionX}.${r.regionZ}.mca`);
    let h = this.open.get(file);
    if (h) {
      this.open.delete(file);
      this.open.set(file, h);
    } else {
      if (!create && !fs.existsSync(file)) return null;
      if (!fs.existsSync(file)) {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, Buffer.alloc(8192));
      }
      const fd = fs.openSync(file, "r+");
      const header = Buffer.alloc(8192);
      fs.readSync(fd, header, 0, 8192, 0);
      h = { fd, header, end: fs.fstatSync(fd).size };
      this.open.set(file, h);
      if (this.open.size > 48) {
        const [oldFile, old] = this.open.entries().next().value;
        fs.closeSync(old.fd);
        this.open.delete(oldFile);
      }
    }
    return { h, index: r.localX + r.localZ * 32 };
  }

  read(dim, cx, cz) {
    const loc = this.handle(dim, cx, cz);
    if (!loc) return null;
    const { h, index } = loc;
    const entry = h.header.readUInt32BE(index * 4);
    if (!entry) return null;
    const offset = (entry >>> 8) * 4096;
    const size = Buffer.alloc(5);
    fs.readSync(h.fd, size, 0, 5, offset);
    const len = size.readUInt32BE(0);
    const data = Buffer.alloc(len - 1);
    fs.readSync(h.fd, data, 0, len - 1, offset + 5);
    return decodeNbt(zlib.inflateSync(data)).value;
  }

  write(dim, cx, cz, chunk) {
    const { h, index } = this.handle(dim, cx, cz, true);
    const compressed = zlib.deflateSync(encodeNbt(chunk, ""), { level: 3 });
    const bytes = 5 + compressed.length;
    const sectors = Math.ceil(bytes / 4096);
    if (sectors > 255) throw new RangeError(`Chunk ${cx},${cz} in ${dim} exceeds Anvil size limit`);
    const previous = h.header.readUInt32BE(index * 4);
    let start;
    if (previous && (previous & 255) >= sectors) start = (previous >>> 8) * 4096;
    else { start = h.end; h.end += sectors * 4096; }
    const buf = Buffer.alloc(sectors * 4096);
    buf.writeUInt32BE(compressed.length + 1, 0);
    buf[4] = 2;
    compressed.copy(buf, 5);
    writeAll(h.fd, buf, start);
    h.header.writeUInt32BE(((start / 4096) << 8 | sectors) >>> 0, index * 4);
    h.header.writeUInt32BE(Math.floor(Date.now() / 1000), 4096 + index * 4);
    fs.writeSync(h.fd, h.header, 4096 + index * 4, 4, 4096 + index * 4);
    fs.writeSync(h.fd, h.header, index * 4, 4, index * 4);
    if (previous) this.overlapChunks++; else this.chunks++;
  }

  close() {
    for (const h of this.open.values()) fs.closeSync(h.fd);
    this.open.clear();
  }
}

function writeAll(fd, buf, pos) {
  let done = 0;
  while (done < buf.length) done += fs.writeSync(fd, buf, done, buf.length - done, pos + done);
}

function decodeSections(chunk) {
  const out = new Map();
  if (!chunk) return out;
  for (const s of chunk.value.sections.value) {
    const bs = s.value.block_states.value;
    const palette = bs.palette.value.map(fromJavaBlock);
    const blocks = palette.length === 1
      ? new Uint16Array(4096)
      : unpackPaletteIndices(bs.data.value, palette.length, 4096);
    // Internal representation uses Bedrock ordering: x, z, y.
    const internal = new Uint16Array(4096);
    if (palette.length > 1 || palette[0] !== AIR) {
      for (let y = 0; y < 16; y++) for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
        internal[(x << 8) | (z << 4) | y] = blocks[(y << 8) | (z << 4) | x];
      }
    }
    out.set(s.value.Y.value, { palette, blocks: internal });
  }
  return out;
}

function mergeSections(previous, incoming) {
  const merged = new Map(previous);
  for (const [sy, sc] of incoming) {
    const old = merged.get(sy);
    if (!old) { merged.set(sy, sc); continue; }
    const palette = [...old.palette];
    const lookup = new Map(palette.map((b, i) => [b, i]));
    const remap = sc.palette.map((b) => {
      if (!lookup.has(b)) { lookup.set(b, palette.length); palette.push(b); }
      return lookup.get(b);
    });
    const blocks = old.blocks.slice();
    for (let i = 0; i < 4096; i++) {
      const idx = sc.blocks[i];
      if (sc.palette[idx] !== AIR) blocks[i] = remap[idx];
    }
    merged.set(sy, { palette, blocks });
  }
  return merged;
}

const UNSAFE = new Set([AIR, "minecraft:water", "minecraft:lava", "minecraft:magma", "minecraft:torch"]);

const LITTLE_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;

function packBlocks(indices, paletteSize) {
  const bits = Math.max(4, Math.ceil(Math.log2(Math.max(2, paletteSize))));
  const per = Math.floor(64 / bits);
  const out = new BigInt64Array(Math.ceil(indices.length / per));
  const words = new Uint32Array(out.buffer);
  const lo = LITTLE_ENDIAN ? 0 : 1, hi = 1 - lo;
  for (let i = 0, j = 0; i < indices.length; j += 2) {
    let low = 0, high = 0;
    const end = Math.min(indices.length, i + per);
    for (let bit = 0; i < end; i++, bit += bits) {
      const v = indices[i];
      if (bit < 32) {
        low |= v << bit;
        if (bit + bits > 32) high |= v >>> (32 - bit);
      } else high |= v << (bit - 32);
    }
    words[j + lo] = low >>> 0;
    words[j + hi] = high >>> 0;
  }
  return out;
}

function packHeights(heights, height) {
  const bits = Math.ceil(Math.log2(height + 1));
  const per = Math.floor(64 / bits);
  const out = new BigInt64Array(Math.ceil(256 / per));
  for (let i = 0; i < 256; i++) {
    const j = Math.floor(i / per);
    const v = BigInt(heights[i]) << BigInt((i % per) * bits);
    out[j] = BigInt.asIntN(64, BigInt.asUintN(64, out[j]) | v);
  }
  return out;
}

function encodeChunk(cx, cz, sections, minY, height, biome) {
  const encoded = [];
  const sorted = [...sections.entries()].sort((a, b) => a[0] - b[0]);
  for (const [sy, sc] of sorted) {
    const palette = [];
    const lookup = new Map();
    const indices = new Uint16Array(4096);
    let nonAir = false;
    for (let y = 0; y < 16; y++) for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
      const name = sc.palette[sc.blocks[(x << 8) | (z << 4) | y]];
      if (name !== AIR) nonAir = true;
      let p = lookup.get(name);
      if (p === undefined) { p = palette.length; lookup.set(name, p); palette.push(name); }
      indices[(y << 8) | (z << 4) | x] = p;
    }
    if (!nonAir) continue;
    const bs = { palette: nbt.list(TAG.COMPOUND, palette.map(toJavaBlock)) };
    if (palette.length > 1) bs.data = nbt.longArray(packBlocks(indices, palette.length));
    encoded.push(nbt.compound({
      Y: nbt.byte(sy),
      block_states: nbt.compound(bs),
      biomes: nbt.compound({ palette: nbt.list(TAG.STRING, [nbt.string(biome)]) }),
    }));
  }
  const heights = new Uint16Array(256);
  for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
    outer: for (let k = sorted.length - 1; k >= 0; k--) {
      const [sy, sc] = sorted[k];
      for (let y = 15; y >= 0; y--) {
        if (sc.palette[sc.blocks[(x << 8) | (z << 4) | y]] !== AIR) {
          heights[z * 16 + x] = sy * 16 + y - minY + 1;
          break outer;
        }
      }
    }
  }
  const hm = packHeights(heights, height);
  return nbt.compound({
    DataVersion: nbt.int(JAVA_EXPORT_DATA_VERSION),
    xPos: nbt.int(cx),
    yPos: nbt.int(minY / 16),
    zPos: nbt.int(cz),
    Status: nbt.string("minecraft:full"),
    LastUpdate: nbt.long(0n),
    InhabitedTime: nbt.long(0n),
    isLightOn: nbt.byte(0),
    sections: nbt.list(TAG.COMPOUND, encoded),
    Heightmaps: nbt.compound({
      WORLD_SURFACE: nbt.longArray(hm),
      MOTION_BLOCKING: nbt.longArray(hm),
    }),
    block_entities: nbt.list(TAG.COMPOUND, []),
    structures: nbt.compound({ starts: nbt.compound({}), References: nbt.compound({}) }),
  });
}

function blockAt(sections, x, y, z) {
  const sc = sections.get(Math.floor(y / 16));
  if (!sc) return AIR;
  return sc.palette[sc.blocks[(x << 8) | (z << 4) | (y & 15)]];
}

function safeStand(sections, x, y, z, minY, maxY) {
  if (y - 1 < minY || y + 1 >= maxY) return false;
  return !UNSAFE.has(blockAt(sections, x, y - 1, z)) &&
    blockAt(sections, x, y, z) === AIR && blockAt(sections, x, y + 1, z) === AIR;
}

function findLanding(cx, cz, sections, preferred, previous, minY, maxY) {
  let best = previous;
  const sorted = [...sections.keys()].sort((a, b) => a - b);
  for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) {
    const wx = cx * 16 + x, wz = cz * 16 + z;
    const horizontal = Math.hypot(wx - preferred.x, wz - preferred.z);
    if (best && horizontal >= best.score) continue;
    for (const sy of sorted) {
      const sc = sections.get(sy);
      for (let ly = 0; ly < 16; ly++) {
        if (UNSAFE.has(sc.palette[sc.blocks[(x << 8) | (z << 4) | ly]])) continue;
        const y = sy * 16 + ly + 1;
        const score = horizontal + Math.abs(y - preferred.y);
        if (best && score >= best.score) continue;
        if (safeStand(sections, x, y, z, minY, maxY)) best = { x: wx, y, z: wz, score };
      }
    }
  }
  return best;
}

function checkDimension(dim) {
  if (typeof dim !== "string" || !/^[a-z0-9_.-]+:[a-z0-9_.-]+$/.test(dim) ||
      dim.split(":").some((p) => p === "." || p === "..")) {
    throw new Error(`Invalid dimension identifier: ${dim}`);
  }
}

/**
 * Build a new Java world from one or more export roots.
 * verticalMode "java": full Java height and the atlas Java offsets.
 * verticalMode "aligned": identical -512..511 coordinates to the Bedrock tall dimensions.
 */
export function compileExportJavaWorld({
  layoutPath,
  exportDir,
  exportDirs = exportDir ? [exportDir] : [],
  outDir,
  territoryIds = null,
  verticalMode = "java",
  customSource = false,
  levelName = "Etheirys 1:1",
} = {}) {
  if (!layoutPath || !outDir || !exportDirs.length) throw new Error("layoutPath, export directories and outDir are required");
  if (!["java", "aligned"].includes(verticalMode)) throw new Error(`Unknown vertical mode: ${verticalMode}`);
  const layout = JSON.parse(fs.readFileSync(layoutPath, "utf8"));
  let zones = layout.zones;
  if (territoryIds) {
    const wanted = new Set(territoryIds);
    const known = new Set(layout.zones.map((z) => z.territoryId));
    for (const id of wanted) if (!known.has(id)) throw new Error(`Unknown territory ID: ${id}`);
    zones = zones.filter((z) => wanted.has(z.territoryId));
  }
  if (!zones.length) throw new Error("No zones matched territoryIds");

  const finalOut = path.resolve(outDir);
  if (fs.existsSync(finalOut) && (!fs.statSync(finalOut).isDirectory() || fs.readdirSync(finalOut).length)) {
    throw new Error(`Output already exists and is not an empty directory: ${finalOut}`);
  }

  const work = zones.map((z) => {
    checkDimension(z.dimension);
    for (const root of exportDirs) {
      const direct = path.join(root, z.folder, "heightmap.json");
      if (fs.existsSync(direct)) return { zone: z, root, folder: z.folder };
      const nested = path.basename(z.folder);
      if (fs.existsSync(path.join(root, nested, "heightmap.json"))) return { zone: z, root, folder: nested };
    }
    throw new Error(`Missing export for zone ${z.territoryId} (${z.folder})`);
  });

  const minY = verticalMode === "java" ? -2032 : -512;
  const height = verticalMode === "java" ? 4064 : 1024;
  const maxY = minY + height;
  const runtimeDim = (d) => d === "etheirys:source" && !customSource ? "minecraft:overworld" : d;

  fs.mkdirSync(path.dirname(finalOut), { recursive: true });
  const stage = fs.mkdtempSync(path.join(path.dirname(finalOut), `.${path.basename(finalOut)}-building-`));
  const store = new RegionStore(stage);
  try {
    const landings = [];
    const zoneStats = [];
    for (const item of work) {
      const z = item.zone;
      const dim = runtimeDim(z.dimension);
      const offset = verticalMode === "java" ? (z.javaYOffset ?? z.bedrockYOffset) : z.bedrockYOffset;
      const adjusted = { ...z, folder: item.folder, bedrockYOffset: offset };
      if (verticalMode === "java") adjusted.bedrockClipMode = "none";
      const a = z.aetherytes?.[0];
      let preferred;
      if (a) {
        const ay = verticalMode === "java" && Number.isFinite(a.javaY) ? a.javaY : a.bedrockY;
        preferred = { x: Math.round(a.worldX), y: Math.round(ay), z: Math.round(a.worldZ) };
      } else {
        preferred = {
          x: Math.round((z.worldBounds.minX + z.worldBounds.maxX) / 2),
          y: Math.round(z.heightStats.medianY + offset + 1),
          z: Math.round((z.worldBounds.minZ + z.worldBounds.maxZ) / 2),
        };
      }
      const dimInfo = layout.dimensions?.find((d) => d.id === z.dimension);
      const biome = dimInfo?.bedrock?.default_biome || "minecraft:plains";
      let landing = null;
      const stats = voxelizeZoneToBedrock(adjusted, item.root, null, {
        minY, maxY, sectionCount: height / 16,
        onChunk: (cx, cz, sections) => {
          let combined = sections;
          const existing = store.read(dim, cx, cz);
          if (existing) combined = mergeSections(decodeSections(existing), sections);
          landing = findLanding(cx, cz, sections, preferred, landing, minY, maxY);
          store.write(dim, cx, cz, encodeChunk(cx, cz, combined, minY, height, biome));
        },
      });
      zoneStats.push({ territoryId: z.territoryId, dimension: dim, chunks: stats.chunksWritten, lights: stats.lightsPlaced, walls: stats.wallBlocksPlaced });
      if (landing) landings.push({ territoryId: z.territoryId, placeName: z.placeName, dimension: dim, x: landing.x, y: landing.y, z: landing.z });
    }

    // Later overlapping zones can change a previously selected landing point.
    for (const l of landings) {
      const cx = Math.floor(l.x / 16), cz = Math.floor(l.z / 16);
      const sections = decodeSections(store.read(l.dimension, cx, cz));
      if (!safeStand(sections, l.x - cx * 16, l.y, l.z - cz * 16, minY, maxY)) {
        const replacement = findLanding(cx, cz, sections, l, null, minY, maxY);
        if (replacement) Object.assign(l, { x: replacement.x, y: replacement.y, z: replacement.z });
        else l.unavailable = true;
      }
    }
    const start = landings.find((l) => !l.unavailable);
    if (!start) throw new Error("The selected exports produced no safe landing point");

    const pack = path.join(stage, "datapacks", "etheirys_world");
    const emit = (rel, data) => {
      const p = path.join(pack, rel);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, typeof data === "string" ? data : JSON.stringify(data, null, 2) + "\n");
    };
    emit("pack.mcmeta", {
      pack: {
        pack_format: 48,
        supported_formats: [48, 61],
        description: "Etheirys detailed world generated from multi-layer exports",
      },
    });

    const dimensions = new Set(zones.map((z) => z.dimension));
    const flat = (biome) => ({
      type: "minecraft:flat",
      settings: {
        biome,
        lakes: false,
        features: false,
        structure_overrides: [],
        layers: [{ block: "minecraft:air", height: 1 }],
      },
    });
    const baseType = ACTIVE_DIMENSIONS[0].dimensionType;
    const definitions = [];
    for (const d of dimensions) {
      const info = layout.dimensions?.find((x) => x.id === d);
      const typeName = d.replace(":", "_");
      const type = { ...baseType, min_y: minY, height, logical_height: height };
      if (d === "etheirys:cosmos") type.effects = "minecraft:the_end";
      emit(`data/etheirys/dimension_type/${typeName}.json`, type);
      definitions.push({ dim: runtimeDim(d), type: `etheirys:${typeName}`, biome: info?.bedrock?.default_biome || "minecraft:plains" });
    }
    if (!definitions.some((d) => d.dim === "minecraft:overworld")) {
      emit("data/etheirys/dimension_type/entry.json", { ...baseType, min_y: minY, height, logical_height: height });
      definitions.push({ dim: "minecraft:overworld", type: "etheirys:entry", biome: "minecraft:the_void" });
      // A small entry platform keeps players safe until the first-join teleport runs.
      const blocks = new Uint16Array(4096);
      for (let x = 0; x < 5; x++) for (let z = 0; z < 5; z++) blocks[(x << 8) | (z << 4)] = 1;
      store.write("minecraft:overworld", 0, 0,
        encodeChunk(0, 0, new Map([[4, { palette: [AIR, "minecraft:stone"], blocks }]]), minY, height, "minecraft:the_void"));
    }

    const level = createLevelDatNbt({
      levelName,
      spawnX: start.dimension === "minecraft:overworld" ? start.x : 2,
      spawnY: start.dimension === "minecraft:overworld" ? start.y : 65,
      spawnZ: start.dimension === "minecraft:overworld" ? start.z : 2,
      dataVersion: JAVA_EXPORT_DATA_VERSION,
      gameType: 0,
    });
    const data = level.value.Data.value;
    data.Version.value.Name = nbt.string("1.21.1");
    data.allowCommands = nbt.byte(1);
    data.GameRules = nbt.compound({ spawnRadius: nbt.string("0") });
    const worldDims = data.WorldGenSettings.value.dimensions.value;
    for (const d of definitions) {
      const [ns, name] = d.dim.split(":");
      emit(`data/${ns}/dimension/${name}.json`, { type: d.type, generator: flat(d.biome) });
      worldDims[d.dim] = nbt.compound({
        type: nbt.string(d.type),
        generator: nbt.compound({
          type: nbt.string("minecraft:flat"),
          settings: nbt.compound({
            biome: nbt.string(d.biome),
            lakes: nbt.byte(0),
            features: nbt.byte(0),
            structure_overrides: nbt.list(TAG.STRING, []),
            layers: nbt.list(TAG.COMPOUND, [nbt.compound({ block: nbt.string(AIR), height: nbt.int(1) })]),
          }),
        }),
      });
    }
    writeLevelDat(path.join(stage, "level.dat"), level);

    const teleport = (l) => `execute in ${l.dimension} run tp @s ${l.x + 0.5} ${l.y} ${l.z + 0.5}`;
    const tick = [
      "scoreboard players enable @a etheirys_zone",
      "execute as @a[tag=!etheirys_export_started] run function etheirys:export/start",
    ];
    for (const l of landings.filter((v) => !v.unavailable)) {
      emit(`data/etheirys/function/export/zone_${l.territoryId}.mcfunction`,
      `${teleport(l)}\n`);
    tick.push(`execute as @a[scores={etheirys_zone=${l.territoryId}}] run function etheirys:export/zone_${l.territoryId}`);
    }
    tick.push("execute as @a[scores={etheirys_zone=-2147483648..2147483647}] run scoreboard players reset @s etheirys_zone");
    // Keep the trigger enabled for players after resetting their scores.
    tick.push("scoreboard players enable @a etheirys_zone");
    const menu = landings.filter((v) => !v.unavailable).map((l) => {
      const label = JSON.stringify(String(l.placeName || l.territoryId));
      return `tellraw @s [{"text":${label},"color":"aqua","clickEvent":{"action":"run_command","value":"/trigger etheirys_zone set ${l.territoryId}"}}]`;
    });
    emit("data/etheirys/function/export/list.mcfunction", (menu.join("\n") || "# No zones") + "\n");
    tick.splice(2, 0, "execute as @a[scores={etheirys_zone=0}] run function etheirys:export/list");
    emit("data/etheirys/function/export/start.mcfunction",
      `tag @s add etheirys_export_started\n${teleport(start)}\ntellraw @s [{"text":"Choose a starting zone","color":"green","clickEvent":{"action":"run_command","value":"/trigger etheirys_zone set 0"}}]\n`);
    emit("data/etheirys/function/export/load.mcfunction", "scoreboard objectives add etheirys_zone trigger\n");
    emit("data/etheirys/function/export/tick.mcfunction", tick.join("\n") + "\n");
    emit("data/minecraft/tags/function/load.json", { values: ["etheirys:export/load"] });
    emit("data/minecraft/tags/function/tick.json", { values: ["etheirys:export/tick"] });

    const manifest = {
      minecraftVersion: "1.21.1",
      verticalMode, minY, height,
      start,
      chunks: store.chunks,
      mergedChunkWrites: store.overlapChunks,
      landings,
      zoneStats,
    };
    fs.writeFileSync(path.join(stage, "etheirys-export.json"), JSON.stringify(manifest, null, 2) + "\n");
    store.close();
    if (fs.existsSync(finalOut)) fs.rmdirSync(finalOut);
    fs.renameSync(stage, finalOut);
    return { ...manifest, outDir: finalOut };
  } catch (err) {
    store.close();
    fs.rmSync(stage, { recursive: true, force: true });
    throw err;
  }
}

function main(argv) {
  const flags = { exports: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") { flags.help = true; break; }
    if (a === "--aligned") { flags.aligned = true; continue; }
    if (a === "--custom-source") { flags.customSource = true; continue; }
    if (!["--layout", "--exports", "--out", "--zones", "--name"].includes(a)) throw new Error(`Unknown argument: ${a}`);
    const v = argv[++i];
    if (!v || v.startsWith("--")) throw new Error(`Missing value for ${a}`);
    if (a === "--exports") flags.exports.push(v);
    else flags[a.slice(2)] = v;
  }
  if (flags.help || !argv.length) {
    console.log(`Usage: node src/export-java.mjs --layout <atlas_layout.json> --exports <dir> [--exports <dir> ...] --out <new world dir> [options]

  --zones <id,id,...>  Build only these territory IDs (default: all zones)
  --aligned            Use the same -512..511 coordinates as tall Bedrock dimensions
  --custom-source      Store The Source in etheirys:source instead of minecraft:overworld
  --name <name>        World name

Default: full Java height (-2032..2031) and the atlas Java vertical offsets.`);
    return;
  }
  let territoryIds = null;
  if (flags.zones) {
    territoryIds = flags.zones.split(",").map((s) => {
      if (!/^\d+$/.test(s.trim())) throw new Error(`Invalid zone ID: ${s}`);
      return Number(s.trim());
    });
  }
  const res = compileExportJavaWorld({
    layoutPath: flags.layout,
    exportDirs: flags.exports,
    outDir: flags.out,
    territoryIds,
    verticalMode: flags.aligned ? "aligned" : "java",
    customSource: !!flags.customSource,
    levelName: flags.name || "Etheirys 1:1",
  });
  console.log(JSON.stringify({
    outDir: res.outDir, minecraftVersion: res.minecraftVersion, verticalMode: res.verticalMode,
    zones: res.zoneStats.length, chunks: res.chunks, mergedChunkWrites: res.mergedChunkWrites, start: res.start,
  }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try { main(process.argv.slice(2)); }
  catch (err) { console.error(`Error: ${err.message}`); process.exitCode = 1; }
}
