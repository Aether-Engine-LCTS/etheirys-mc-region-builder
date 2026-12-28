// Bedrock terrain & landmark materialization for the native Etheirys Bedrock add-on (v0.1.1).
//
// Generates, for every atlas region, a functions/build/<region>.mcfunction that stamps a
// walkable, biome-matched pad (and, for the 17 signature hubs, lore-recognizable architecture)
// around the region's atlas coordinates using ONLY Bedrock /fill and /setblock commands with
// Bedrock 1.21 block identifiers. Every /fill is split so its volume never exceeds 32,768 blocks.
//
// Palettes are derived from etheirys-world-source (sampleColumn surface material at the region
// center, mapped through the world-source material registry) and refined by the atlas biome and
// dimension, so the Bedrock pads match the Java .mca strata for the same landmark.
import { DEFAULT_HUB_REGIONS } from "./world-builder.mjs";

export const BEDROCK_FILL_LIMIT = 32768;
export const BEDROCK_MIN_Y = -64;
export const BEDROCK_MAX_Y = 319;
// Keep room for the foundation (surface-8 and below) and the cleared sky + tall landmarks.
export const MIN_SURFACE_Y = -48;
export const MAX_SURFACE_Y = 288;

export const SIGNATURE_HUBS = [...DEFAULT_HUB_REGIONS];

/**
 * Bedrock block identifiers accepted by /fill and /setblock (flattened names, Bedrock 1.21.20+).
 * Checked against PrismarineJS minecraft-data Bedrock 1.21.20..1.21.90 block lists and the
 * Minecraft Wiki "Bedrock Edition data values/Blocks2" table.
 */
export const BEDROCK_BLOCK_IDS = new Set([
  "air", "water",
  "sandstone", "smooth_sandstone", "cut_sandstone", "chiseled_sandstone", "red_sandstone", "sand", "red_sand",
  "stone", "smooth_stone", "stone_bricks", "mossy_stone_bricks", "cracked_stone_bricks", "chiseled_stone_bricks",
  "cobblestone", "mossy_cobblestone", "andesite", "polished_andesite", "diorite", "polished_diorite", "calcite", "tuff",
  "deepslate", "cobbled_deepslate", "polished_deepslate", "deepslate_bricks", "deepslate_tiles",
  "copper_ore", "iron_ore", "gold_ore", "coal_ore",
  "oak_log", "oak_planks", "spruce_log", "spruce_planks", "dark_oak_log", "dark_oak_planks", "birch_log", "birch_planks",
  "jungle_log", "jungle_planks", "oak_fence", "oak_leaves", "spruce_leaves", "jungle_leaves", "dark_oak_leaves",
  "amethyst_block", "quartz_block", "smooth_quartz", "quartz_bricks", "quartz_pillar",
  "sea_lantern", "lantern", "soul_lantern", "glowstone", "shroomlight", "lit_redstone_lamp", "torch", "beacon", "end_rod",
  "blackstone", "polished_blackstone", "polished_blackstone_bricks", "gilded_blackstone",
  "obsidian", "crying_obsidian", "basalt", "smooth_basalt",
  "glass", "tinted_glass", "purple_stained_glass", "blue_stained_glass", "light_blue_stained_glass",
  "cyan_stained_glass", "yellow_stained_glass", "white_stained_glass",
  "gold_block", "iron_block", "copper_block",
  "grass_block", "dirt", "podzol", "mycelium", "coarse_dirt", "moss_block", "mud", "packed_mud", "mud_bricks",
  "red_mushroom_block", "brown_mushroom_block",
  "snow", "packed_ice", "ice", "gravel", "clay",
  "light_gray_concrete_powder", "end_stone", "end_bricks", "purpur_block", "purpur_pillar",
  "black_concrete", "white_concrete", "yellow_concrete",
  "purple_terracotta", "white_terracotta",
  "prismarine", "prismarine_bricks", "brick_block",
  "white_wool", "yellow_wool", "red_wool", "blue_wool", "light_blue_wool",
  "cactus",
]);

// Legacy / Java-style identifiers that Bedrock commands reject (or that name a different block).
export const JAVA_ONLY_BLOCK_IDS = new Set([
  "stonebrick", "grass", "seaLantern", "leaves", "leaves2", "tallgrass", "deadbush", "snow_block",
]);

/** World-source material id -> Bedrock block id. */
const WS_MATERIAL_TO_BEDROCK = {
  "etheirys:thanalan_limestone": "calcite",
  "etheirys:thanalan_sandstone": "sandstone",
  "etheirys:copperbell_ore": "copper_ore",
  "etheirys:coerthas_granite": "polished_andesite",
  "etheirys:vylbrand_limestone": "diorite",
  "etheirys:galadion_ship_timber": "dark_oak_planks",
  "etheirys:shroud_heartwood": "oak_log",
  "etheirys:shroud_stone": "mossy_cobblestone",
  "etheirys:shroud_loam": "grass_block",
  "etheirys:seabed_sediment": "gravel",
  "etheirys:deep_bedrock_stone": "deepslate",
  "etheirys:calamity_rubble": "cobblestone",
};

export function clampSurfaceY(y) {
  const n = Math.round(Number.isFinite(y) ? y : 80);
  return Math.min(MAX_SURFACE_Y, Math.max(MIN_SURFACE_Y, n));
}

export function regionSurfaceY(region) {
  return clampSurfaceY(region.center?.y ?? region.elevation_m ?? 80);
}

/** Numeric, stable region ids 1..N in atlas order. */
export function regionNumericIds(atlas) {
  const m = new Map();
  atlas.regions.forEach((r, i) => m.set(r.id, i + 1));
  return m;
}

/**
 * Native Bedrock has one Overworld, so regions from different Etheirys dimensions that share
 * atlas coordinates (Crystarium, Troia, Mare Lamentorum, Ultima Thule, Norvrandt, Alexandria all
 * at 0,0) would overwrite each other's pads. Regions sharing a spot inside the SAME dimension
 * (macro-region + its city, e.g. Thanalan/Ul'dah, Coerthas/Ishgard) reuse one owner's build.
 * Cross-dimension overlaps are reported so the visit functions can warn in chat.
 */
export function computeOverlapPlan(atlas) {
  const hubs = new Set(SIGNATURE_HUBS);
  const groups = new Map();
  for (const r of atlas.regions) {
    const key = Math.round(r.center.x) + "," + Math.round(r.center.z);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const aliasOf = new Map();
  const crossDimension = new Map();
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    const byDim = new Map();
    for (const r of members) {
      if (!byDim.has(r.dimension)) byDim.set(r.dimension, []);
      byDim.get(r.dimension).push(r);
    }
    for (const sameDim of byDim.values()) {
      if (sameDim.length < 2) continue;
      // Only alias regions that also share (roughly) the same surface height; vertically stacked
      // spots such as Isle of Haam (y=66) over Alzadaal's Legacy (y=10) stay separate.
      const levels = [];
      for (const r of sameDim) {
        const y = regionSurfaceY(r);
        let lvl = levels.find((l) => Math.abs(l.y - y) <= 4);
        if (!lvl) { lvl = []; lvl.y = y; levels.push(lvl); }
        lvl.push(r);
      }
      for (const same of levels) {
      if (same.length < 2) continue;
      const owner = same.find((r) => hubs.has(r.id)) || same.find((r) => r.kind !== "macro_region") || same[0];
      for (const r of same) if (r.id !== owner.id) aliasOf.set(r.id, owner.id);
      }
    }
    for (const r of members) {
      const others = members.filter((o) => o.id !== r.id && o.dimension !== r.dimension).map((o) => o.id);
      if (others.length) crossDimension.set(r.id, others);
    }
  }
  return { aliasOf, crossDimension };
}

/** The region whose build represents this region (itself unless it is a same-spot alias). */
export function buildOwnerOf(plan, id) {
  return plan.aliasOf.get(id) || id;
}

function biomePalette(region, wsSurface) {
  const b = String(region.biome || "").toLowerCase();
  const dim = region.dimension;
  if (dim === "etheirys:first") {
    if (b.includes("crystal") || b.includes("violet")) return { surface: "calcite", sub: "smooth_quartz", deep: "diorite" };
    if (b.includes("greatwood")) return { surface: "grass_block", sub: "dirt", deep: "stone" };
    if (b.includes("desert") || b.includes("light_wall")) return { surface: "sandstone", sub: "sandstone", deep: "calcite" };
    if (b.includes("undersea") || b.includes("sunken")) return { surface: "prismarine", sub: "prismarine_bricks", deep: "prismarine" };
    return { surface: "calcite", sub: "white_terracotta", deep: "diorite" };
  }
  if (dim === "etheirys:thirteenth") return { surface: "blackstone", sub: "deepslate", deep: "obsidian" };
  if (dim === "etheirys:mare_lamentorum") return { surface: "light_gray_concrete_powder", sub: "diorite", deep: "end_stone" };
  if (dim === "etheirys:ultima_thule") return { surface: "obsidian", sub: "black_concrete", deep: "end_bricks" };
  if (dim === "etheirys:shard_09") return { surface: "polished_deepslate", sub: "deepslate_bricks", deep: "deepslate" };

  if (wsSurface === "sandstone") return { surface: "sandstone", sub: "sandstone", deep: "calcite" };
  if (wsSurface === "grass_block") return { surface: "grass_block", sub: "dirt", deep: "stone" };
  if (wsSurface === "diorite") return { surface: "grass_block", sub: "diorite", deep: "stone" };
  if (wsSurface === "polished_andesite") return { surface: "snow", sub: "polished_andesite", deep: "deepslate" };

  if (b.includes("snow") || b.includes("frozen") || b.includes("tundra")) return { surface: "snow", sub: "polished_andesite", deep: "deepslate" };
  if (b.includes("salt_marsh") || b.includes("void_mage")) return { surface: "mud", sub: "packed_mud", deep: "clay" };
  if (b.includes("arid") || b.includes("desert") || b.includes("sand") || b.includes("salt")) return { surface: "sandstone", sub: "sandstone", deep: "calcite" };
  if (b.includes("crystal")) return { surface: "calcite", sub: "stone", deep: "deepslate" };
  if (b.includes("ocean") || b.includes("sea") || b.includes("underwater") || b.includes("sunken")) return { surface: "sand", sub: "sandstone", deep: "gravel" };
  if (b.includes("mountain") || b.includes("highland") || b.includes("spine")) return { surface: "stone", sub: "andesite", deep: "deepslate" };
  if (b.includes("sky") || b.includes("floating") || b.includes("paradise")) return { surface: "grass_block", sub: "diorite", deep: "calcite" };
  return { surface: "grass_block", sub: "dirt", deep: "stone" };
}

export function paletteForRegion(ctx, region) {
  let wsSurface = null;
  try {
    const col = ctx.sampleColumn(Math.round(region.center.x), Math.round(region.center.z));
    if (col && col.region !== "open_ocean") wsSurface = WS_MATERIAL_TO_BEDROCK[col.surface_material] || null;
  } catch {
    wsSurface = null;
  }
  return { ...biomePalette(region, wsSurface), world_source_surface: wsSurface };
}

// ---------- command emitters with fill splitting ----------
class Build {
  constructor(cx, cy, cz) {
    this.cx = cx;
    this.cy = cy;
    this.cz = cz;
    this.lines = [];
    this.maxFillVolume = 0;
    this.fillCount = 0;
  }
  comment(s) {
    this.lines.push("# " + s);
  }
  check(block) {
    if (!BEDROCK_BLOCK_IDS.has(block)) throw new Error("Block '" + block + "' is not in the Bedrock allowlist");
  }
  /** Absolute fill, split along Y into chunks of <= BEDROCK_FILL_LIMIT blocks. */
  fillAbs(x1, y1, z1, x2, y2, z2, block) {
    const ax = Math.min(x1, x2), bx = Math.max(x1, x2);
    let ay = Math.min(y1, y2), by = Math.max(y1, y2);
    const az = Math.min(z1, z2), bz = Math.max(z1, z2);
    ay = Math.max(ay, BEDROCK_MIN_Y);
    by = Math.min(by, BEDROCK_MAX_Y);
    if (by < ay) return;
    this.check(block);
    const dx = bx - ax + 1;
    const dz = bz - az + 1;
    const maxLayers = Math.max(1, Math.floor(BEDROCK_FILL_LIMIT / (dx * dz)));
    for (let y = ay; y <= by; y += maxLayers) {
      const yTop = Math.min(by, y + maxLayers - 1);
      this.maxFillVolume = Math.max(this.maxFillVolume, dx * (yTop - y + 1) * dz);
      this.fillCount++;
      this.lines.push("fill " + ax + " " + y + " " + az + " " + bx + " " + yTop + " " + bz + " " + block);
    }
  }
  /** Relative fill: x/z offsets from region center, y offset from surface. */
  fill(x1, y1, z1, x2, y2, z2, block) {
    this.fillAbs(this.cx + x1, this.cy + y1, this.cz + z1, this.cx + x2, this.cy + y2, this.cz + z2, block);
  }
  set(x, y, z, block) {
    const ay = this.cy + y;
    if (ay < BEDROCK_MIN_Y || ay > BEDROCK_MAX_Y) return;
    this.check(block);
    this.lines.push("setblock " + (this.cx + x) + " " + ay + " " + (this.cz + z) + " " + block);
  }
  ring(radius, y, block, thickness = 1) {
    const R = Math.ceil(radius + thickness);
    for (let x = -R; x <= R; x++) {
      for (let z = -R; z <= R; z++) {
        const d = Math.hypot(x, z);
        if (d >= radius - 0.5 && d < radius - 0.5 + thickness) this.set(x, y, z, block);
      }
    }
  }
  column(x, z, y1, y2, block) {
    this.fill(x, y1, z, x, y2, z, block);
  }
  text() {
    return this.lines.join("\n") + "\n";
  }
}

/** Solid pad: clear everything above (water/ocean/terrain), lay foundation, lay surface. */
function pad(b, radius, pal, clearTop = 24) {
  b.comment("Foundation & clearing: +/-" + radius + " blocks, clear y+1..y+" + clearTop + " (removes ocean water), solid y-8..y-1");
  b.fill(-radius, 1, -radius, radius, clearTop, radius, "air");
  b.fill(-radius, -8, -radius, radius, -3, radius, pal.deep);
  b.fill(-radius, -2, -radius, radius, -1, radius, pal.sub);
  b.fill(-radius, 0, -radius, radius, 0, radius, pal.surface);
}

function marker(b, x, z, base, light) {
  b.column(x, z, 1, 2, base);
  b.set(x, 3, z, light);
}

function tower(b, x, z, radius, height, wall, top, light = "lantern") {
  b.fill(x - radius, 1, z - radius, x + radius, height, z + radius, wall);
  b.fill(x - radius, height + 1, z - radius, x + radius, height + 1, z + radius, top);
  b.set(x, height + 2, z, light);
}

const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

// ---------- signature hubs ----------
const HUB_BUILDERS = {
  uldah(b) {
    pad(b, 20, { surface: "sandstone", sub: "sandstone", deep: "calcite" });
    b.comment("Ul'dah: Thanalan sandstone basin, circular limestone / smooth-sandstone curtain walls, corner towers, golden plaza");
    for (let y = 1; y <= 6; y++) b.ring(17, y, y % 3 === 0 ? "smooth_sandstone" : "calcite", 1.6);
    b.ring(17, 7, "cut_sandstone", 1.6);
    for (const [gx, gz, dx, dz] of [[17, 0, 0, 1], [-17, 0, 0, 1], [0, 17, 1, 0], [0, -17, 1, 0]]) {
      b.fill(gx - dx * 2, 1, gz - dz * 2, gx + dx * 2, 4, gz + dz * 2, "air");
      b.fill(gx - dx * 2, 5, gz - dz * 2, gx + dx * 2, 5, gz + dz * 2, "gold_block");
    }
    for (const [sx, sz] of DIAG) tower(b, sx * 12, sz * 12, 2, 10, "smooth_sandstone", "cut_sandstone");
    b.fill(-6, 0, -6, 6, 0, 6, "smooth_sandstone");
    b.fill(-4, 0, -4, 4, 0, 4, "cut_sandstone");
    b.ring(6, 0, "gold_block", 1);
    for (const [sx, sz] of DIAG) b.column(sx * 6, sz * 6, 1, 3, "cut_sandstone");
    marker(b, 3, 3, "gold_block", "lantern");
  },
  copperbell_mines(b) {
    pad(b, 20, { surface: "sandstone", sub: "sandstone", deep: "calcite" });
    b.comment("Copperbell Mines: excavated multi-tier sandstone quarry pit, exposed copper_ore / iron_ore veins, timber shaft supports (Conservation of Stone)");
    for (const t of [{ r: 14, y: -1 }, { r: 11, y: -3 }, { r: 8, y: -5 }, { r: 5, y: -7 }]) {
      b.fill(-t.r, t.y + 1, -t.r, t.r, 0, t.r, "air");
      b.fill(-t.r, t.y, -t.r, t.r, t.y, t.r, "sandstone");
    }
    b.fill(-5, -7, -5, 5, -7, 5, "deepslate");
    b.fill(-14, -10, -14, 14, -8, 14, "calcite");
    const veins = [[11, -2, 3, "copper_ore"], [11, -2, -4, "iron_ore"], [-11, -2, 2, "copper_ore"], [4, -2, 11, "iron_ore"],
      [-3, -4, -8, "copper_ore"], [8, -4, 0, "copper_ore"], [0, -4, 8, "iron_ore"], [-8, -4, -1, "copper_ore"],
      [5, -6, 1, "copper_ore"], [-5, -6, -2, "iron_ore"], [1, -6, -5, "copper_ore"], [-2, -7, 5, "iron_ore"]];
    for (const [x, y, z, ore] of veins) b.set(x, y, z, ore);
    for (const [x, z] of [[3, 3], [3, -3], [-3, 3], [-3, -3]]) b.column(x, z, -6, -1, "oak_log");
    b.fill(-3, -1, -3, 3, -1, -3, "oak_planks");
    b.fill(-3, -1, 3, 3, -1, 3, "oak_planks");
    for (const [x, z] of [[16, 16], [16, -16], [-16, 16], [-16, -16]]) {
      b.column(x, z, 1, 4, "oak_log");
      b.set(x, 5, z, "lantern");
    }
    // stepped ramp from the rim down into the pit (south side)
    b.fill(-1, -1, 12, 1, -1, 14, "oak_planks");
    b.fill(-1, -3, 9, 1, -3, 11, "oak_planks");
    b.fill(-1, -5, 6, 1, -5, 8, "oak_planks");
    marker(b, 18, 0, "oak_log", "lantern");
  },
  crystal_tower(b) {
    pad(b, 20, { surface: "calcite", sub: "stone", deep: "deepslate" });
    b.comment("The Crystal Tower: amethyst + quartz + sea lantern spire and Mor Dhona crystal gateway plaza");
    for (const [x, z] of [[-14, 8], [10, -13], [-9, -15], [15, 6]]) b.fill(x - 1, 0, z - 1, x + 1, 0, z + 1, "amethyst_block");
    b.ring(9, 0, "quartz_block", 1);
    b.ring(12, 0, "smooth_quartz", 1);
    const sz = -10;
    b.fill(-3, 1, sz - 3, 3, 20, sz + 3, "amethyst_block");
    b.fill(-2, 1, sz - 2, 2, 20, sz + 2, "quartz_block");
    for (const y of [4, 9, 14, 19]) {
      b.set(0, y, sz + 3, "sea_lantern");
      b.set(0, y, sz - 3, "sea_lantern");
      b.set(3, y, sz, "sea_lantern");
      b.set(-3, y, sz, "sea_lantern");
    }
    b.fill(-1, 21, sz - 1, 1, 23, sz + 1, "amethyst_block");
    b.set(0, 24, sz, "sea_lantern");
    b.column(-2, sz + 5, 1, 4, "quartz_block");
    b.column(2, sz + 5, 1, 4, "quartz_block");
    b.fill(-2, 5, sz + 5, 2, 5, sz + 5, "amethyst_block");
    marker(b, 4, 4, "quartz_block", "sea_lantern");
  },
  tam_tara_deepcroft(b) {
    pad(b, 20, { surface: "grass_block", sub: "dirt", deep: "stone" });
    b.comment("Tam-Tara Deepcroft: Shroud burial catacomb mound with mossy stone entrance and a Void-touched shrine");
    b.fill(-8, 1, -16, 8, 4, -6, "mossy_cobblestone");
    b.fill(-6, 5, -14, 6, 6, -8, "mossy_cobblestone");
    b.fill(-2, 1, -12, 2, 3, -6, "air");
    b.fill(-2, 0, -12, 2, 0, -6, "stone_bricks");
    b.set(0, 3, -12, "soul_lantern");
    b.fill(6, 1, 4, 8, 1, 6, "obsidian");
    b.set(7, 2, 5, "crying_obsidian");
    b.set(7, 3, 5, "purple_stained_glass");
    for (const [x, z] of [[-14, 10], [14, 12], [-12, -2]]) {
      b.column(x, z, 1, 5, "oak_log");
      b.fill(x - 2, 5, z - 2, x + 2, 6, z + 2, "oak_leaves");
    }
    marker(b, 3, 3, "mossy_cobblestone", "soul_lantern");
  },
  lost_city_of_amdapor(b) {
    pad(b, 20, { surface: "grass_block", sub: "dirt", deep: "stone" });
    b.comment("Lost City of Amdapor: overgrown white stone ruins with broken colonnade and a marble gateway dais (Amdapor <-> First / Thirteenth)");
    b.fill(-12, 0, -12, 12, 0, 12, "smooth_quartz");
    b.fill(-2, 0, -2, 2, 0, 2, "quartz_block");
    for (const [x, z, h] of [[-10, -10, 6], [10, -10, 4], [-10, 10, 3], [10, 10, 7], [0, -12, 5], [-12, 0, 2], [12, 0, 5]]) {
      b.column(x, z, 1, h, "quartz_block");
      if (h >= 5) b.set(x, h, z, "moss_block");
    }
    b.fill(-10, 6, -10, -4, 6, -10, "quartz_block");
    b.fill(6, 1, 8, 10, 2, 10, "mossy_stone_bricks");
    b.fill(-3, 1, -9, 3, 1, -7, "smooth_quartz");
    b.set(0, 2, -8, "sea_lantern");
    marker(b, 3, 3, "quartz_block", "sea_lantern");
  },
  amdapor_keep(b) {
    pad(b, 20, { surface: "grass_block", sub: "dirt", deep: "stone" });
    b.comment("Amdapor Keep: white stone keep with corner turrets, mossy courtyard and Void-aspected shrine");
    for (let y = 1; y <= 7; y++) {
      b.fill(-12, y, -12, 12, y, -12, "quartz_block");
      b.fill(-12, y, 12, 12, y, 12, "quartz_block");
      b.fill(-12, y, -12, -12, y, 12, "quartz_block");
      b.fill(12, y, -12, 12, y, 12, "quartz_block");
    }
    b.fill(-2, 1, 12, 2, 4, 12, "air");
    b.fill(-11, 0, -11, 11, 0, 11, "smooth_quartz");
    for (const [sx, sz] of DIAG) tower(b, sx * 12, sz * 12, 2, 11, "quartz_block", "smooth_quartz", "sea_lantern");
    b.fill(-9, 1, -9, -6, 1, -6, "moss_block");
    b.fill(6, 1, -9, 9, 1, -8, "mossy_stone_bricks");
    b.set(0, 1, -8, "obsidian");
    b.set(0, 2, -8, "crying_obsidian");
    marker(b, 3, 3, "quartz_block", "sea_lantern");
  },
  ishgard(b) {
    pad(b, 20, { surface: "snow", sub: "polished_andesite", deep: "deepslate" });
    b.comment("Ishgard: snow-covered Coerthas granite, grey stone gothic walls and the spires of the Holy See");
    b.fill(-16, 0, -16, 16, 0, 16, "polished_andesite");
    for (let y = 1; y <= 8; y++) b.ring(18, y, "stone_bricks", 1.4);
    b.fill(-2, 1, 17, 2, 5, 18, "air");
    for (const [x, z, h] of [[-7, -9, 18], [7, -9, 18], [0, -13, 23]]) {
      b.fill(x - 1, 1, z - 1, x + 1, h, z + 1, "stone_bricks");
      b.set(x, h + 1, z, "polished_andesite");
      b.set(x, h + 2, z, "lantern");
    }
    b.fill(-5, 1, -11, 5, 8, -7, "stone_bricks");
    b.fill(-1, 3, -7, 1, 5, -7, "light_blue_stained_glass");
    b.fill(-3, 0, 5, 3, 0, 9, "stone_bricks");
    marker(b, 4, 3, "stone_bricks", "lantern");
  },
  kugane(b) {
    pad(b, 20, { surface: "grass_block", sub: "diorite", deep: "stone" });
    b.comment("Kugane: Hingan harbor city - stone quay, white-walled buildings with dark timber roofs, red bridge and pagoda");
    b.fill(-20, 0, 12, 20, 0, 20, "smooth_stone");
    b.fill(-20, -2, 19, 20, 0, 20, "stone_bricks");
    b.fill(-2, 1, 4, 2, 1, 12, "red_wool");
    b.column(-3, 4, 2, 2, "dark_oak_log");
    b.column(3, 12, 2, 2, "dark_oak_log");
    for (const [x, z] of [[-12, -8], [12, -8], [-13, 4]]) {
      b.fill(x - 3, 1, z - 3, x + 3, 4, z + 3, "white_concrete");
      b.fill(x - 2, 1, z - 2, x + 2, 4, z + 2, "air");
      b.fill(x - 1, 1, z + 3, x + 1, 2, z + 3, "air");
      b.fill(x - 4, 5, z - 4, x + 4, 5, z + 4, "dark_oak_planks");
      b.fill(x - 2, 6, z - 2, x + 2, 6, z + 2, "dark_oak_planks");
    }
    const px = 11, pz = -13;
    for (const [y, r] of [[1, 4], [6, 3], [10, 2]]) {
      b.fill(px - r, y, pz - r, px + r, y + 3, pz + r, "spruce_planks");
      b.fill(px - r + 1, y, pz - r + 1, px + r - 1, y + 3, pz + r - 1, "air");
      b.fill(px - r - 1, y + 4, pz - r - 1, px + r + 1, y + 4, pz + r + 1, "dark_oak_planks");
    }
    b.set(px, 15, pz, "gold_block");
    marker(b, 4, 3, "dark_oak_log", "lantern");
  },
  tuliyollal(b) {
    pad(b, 20, { surface: "grass_block", sub: "dirt", deep: "stone" });
    b.comment("Tuliyollal: Yok Tural coastal capital - sandstone terraces, bright dyed awnings, palm-lined plaza");
    b.fill(-14, 0, -14, 14, 0, 14, "smooth_sandstone");
    b.fill(-8, 1, -16, 8, 3, -12, "cut_sandstone");
    b.fill(-6, 4, -17, 6, 6, -13, "cut_sandstone");
    b.fill(-20, 0, 15, 20, 0, 20, "sand");
    for (const [x, z, col] of [[-12, 6, "red_wool"], [12, 6, "yellow_wool"], [-12, -4, "blue_wool"], [12, -4, "light_blue_wool"]]) {
      for (const [dx, dz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) b.column(x + dx, z + dz, 1, 3, "oak_fence");
      b.fill(x - 3, 4, z - 3, x + 3, 4, z + 3, col);
    }
    for (const [x, z] of [[-17, -14], [17, -14], [17, 10]]) {
      b.column(x, z, 1, 6, "jungle_log");
      b.fill(x - 2, 7, z - 2, x + 2, 7, z + 2, "jungle_leaves");
    }
    marker(b, 3, 3, "cut_sandstone", "lantern");
  },
  weeping_city_of_mhach(b) {
    pad(b, 20, { surface: "mud", sub: "packed_mud", deep: "clay" });
    b.comment("The Weeping City of Mhach: mossy stone brick / blackstone ruins in Yafaem Saltmoor, with a glowing Void egress rift");
    b.fill(-19, 0, -19, -14, 0, -12, "water");
    b.fill(14, 0, 13, 19, 0, 19, "water");
    b.fill(-14, 1, -14, -6, 5, -14, "mossy_stone_bricks");
    b.fill(-14, 1, -14, -14, 3, -5, "stone_bricks");
    b.fill(7, 1, -15, 15, 6, -15, "blackstone");
    b.fill(15, 1, -15, 15, 4, -7, "polished_blackstone_bricks");
    b.fill(-15, 1, 8, -9, 2, 8, "mossy_stone_bricks");
    b.fill(8, 1, 6, 12, 3, 10, "mossy_stone_bricks");
    b.fill(9, 4, 7, 11, 4, 9, "air");
    for (const [x, z, h] of [[-6, 12, 4], [5, -6, 6], [-9, -3, 3]]) b.column(x, z, 1, h, "mossy_stone_bricks");
    b.fill(-3, 0, -11, 3, 0, -7, "obsidian");
    b.fill(-2, 1, -9, 2, 7, -9, "purple_stained_glass");
    b.fill(-3, 1, -9, -3, 8, -9, "crying_obsidian");
    b.fill(3, 1, -9, 3, 8, -9, "crying_obsidian");
    b.fill(-3, 8, -9, 3, 8, -9, "obsidian");
    b.set(0, 4, -9, "crying_obsidian");
    b.set(-2, 1, -8, "soul_lantern");
    b.set(2, 1, -8, "soul_lantern");
    marker(b, 3, 3, "blackstone", "soul_lantern");
  },
  manderville_gold_saucer(b) {
    pad(b, 20, { surface: "sandstone", sub: "sandstone", deep: "calcite" });
    b.comment("The Manderville Gold Saucer: raised gold + quartz + sandstone grand pavilion above Southern Thanalan, GATE / Leap of Faith platforms");
    b.fill(-18, 0, -18, 18, 0, 18, "smooth_sandstone");
    b.ring(18, 0, "gold_block", 1);
    b.ring(12, 0, "quartz_block", 1);
    for (const [sx, sz] of DIAG) b.column(sx * 8, sz * 8, 1, 8, "quartz_block");
    for (const [x, z] of [[0, 8], [0, -8], [8, 0], [-8, 0]]) b.column(x, z, 1, 8, "quartz_block");
    b.fill(-10, 9, -10, 10, 9, 10, "gold_block");
    b.fill(-7, 10, -7, 7, 10, 7, "yellow_concrete");
    b.fill(-4, 11, -4, 4, 11, 4, "gold_block");
    b.set(0, 12, 0, "sea_lantern");
    for (const [x, z] of [[-15, -15], [15, -15], [-15, 15], [15, 15]]) b.column(x, z, 1, 3, "cactus");
    for (const [x, y, z] of [[14, 3, 0], [16, 5, 5], [12, 7, 10], [6, 9, 14]]) b.fill(x - 1, y, z - 1, x + 1, y, z + 1, "quartz_block");
    marker(b, 3, 3, "gold_block", "sea_lantern");
  },
  floating_city_of_nym(b) {
    pad(b, 20, { surface: "grass_block", sub: "diorite", deep: "stone" });
    b.comment("The Floating City of Nym: sky-island stone brick / mossy stone brick / grass ruins above La Noscea with Leap of Faith parkour platforms");
    b.fill(-16, -11, -16, 16, -9, 16, "stone");
    b.fill(-12, -14, -12, 12, -12, 12, "stone");
    b.fill(-6, -17, -6, 6, -15, 6, "andesite");
    b.fill(-16, 0, -16, 16, 0, 16, "grass_block");
    b.ring(19, 0, "diorite", 1.5);
    b.fill(-12, 1, -12, -4, 4, -12, "stone_bricks");
    b.fill(-12, 1, -12, -12, 5, -4, "mossy_stone_bricks");
    b.fill(5, 1, -13, 13, 3, -13, "mossy_stone_bricks");
    for (const [x, z, h] of [[-8, 6, 5], [-4, 6, 5], [6, 8, 4], [10, 8, 6]]) b.column(x, z, 1, h, "stone_bricks");
    b.fill(-8, 6, 6, -4, 6, 6, "stone_bricks");
    for (const [x, y, z] of [[0, 2, 18], [5, 4, 20], [10, 5, 17], [14, 7, 12], [18, 8, 6], [20, 10, 0], [17, 12, -6]]) {
      b.fill(x - 1, y, z - 1, x + 1, y, z + 1, "mossy_stone_bricks");
    }
    marker(b, 3, 3, "stone_bricks", "lantern");
  },
  sylphlands(b) {
    pad(b, 20, { surface: "grass_block", sub: "dirt", deep: "stone" });
    b.comment("The Sylphlands: East Shroud forest floor with giant red / brown mushroom canopy platforms, glowing lanterns and Leap of Faith parkour");
    for (const [x, z, h, cap] of [[-11, -9, 9, "red_mushroom_block"], [10, -11, 11, "brown_mushroom_block"], [-12, 10, 8, "brown_mushroom_block"], [12, 9, 10, "red_mushroom_block"]]) {
      b.column(x, z, 1, h, "brown_mushroom_block");
      b.fill(x - 3, h + 1, z - 3, x + 3, h + 1, z + 3, cap);
      b.set(x, h + 2, z, "lit_redstone_lamp");
    }
    for (const [x, z] of [[-5, -16], [6, 16], [17, -3], [-17, 2]]) {
      b.column(x, z, 1, 7, "oak_log");
      b.fill(x - 2, 7, z - 2, x + 2, 8, z + 2, "oak_leaves");
    }
    for (const [x, y, z] of [[-6, 6, -12], [0, 7, -13], [5, 8, -12], [-1, 5, 12], [4, 6, 11]]) b.fill(x - 1, y, z - 1, x + 1, y, z + 1, "moss_block");
    b.set(-3, 1, 0, "lantern");
    marker(b, 3, 3, "oak_log", "lantern");
  },
  crystarium(b) {
    pad(b, 20, { surface: "calcite", sub: "smooth_quartz", deep: "diorite" });
    b.comment("The Crystarium (The First): white crystal city plaza with an amethyst Crystal Tower counterpart and Lakeland accents");
    b.fill(-16, 0, -16, 16, 0, 16, "smooth_quartz");
    b.ring(16, 0, "amethyst_block", 1);
    b.ring(8, 0, "light_blue_stained_glass", 1);
    const sz = -10;
    b.fill(-2, 1, sz - 2, 2, 20, sz + 2, "amethyst_block");
    b.fill(-1, 1, sz - 1, 1, 22, sz + 1, "quartz_block");
    for (const y of [5, 10, 15, 20]) b.set(0, y, sz + 2, "sea_lantern");
    b.set(0, 23, sz, "sea_lantern");
    for (const sx of [1, -1]) {
      b.fill(sx * 13 - 2, 1, 10, sx * 13 + 2, 7, 14, "quartz_block");
      b.fill(sx * 13 - 1, 8, 11, sx * 13 + 1, 9, 13, "blue_stained_glass");
    }
    for (const [x, z] of [[-14, 0], [14, 0], [0, 14]]) {
      b.column(x, z, 1, 3, "quartz_block");
      b.set(x, 4, z, "purple_stained_glass");
    }
    marker(b, 3, 3, "quartz_block", "sea_lantern");
  },
  fell_court_of_troia(b) {
    pad(b, 20, { surface: "blackstone", sub: "deepslate", deep: "obsidian" });
    b.comment("The Fell Court of Troia (The Thirteenth): blackstone / polished blackstone castle court with crying obsidian braziers");
    b.fill(-15, 0, -15, 15, 0, 15, "polished_blackstone");
    for (let y = 1; y <= 7; y++) {
      b.fill(-16, y, -16, 16, y, -16, "polished_blackstone_bricks");
      b.fill(-16, y, 16, 16, y, 16, "polished_blackstone_bricks");
      b.fill(-16, y, -16, -16, y, 16, "polished_blackstone_bricks");
      b.fill(16, y, -16, 16, y, 16, "polished_blackstone_bricks");
    }
    b.fill(-2, 1, 16, 2, 4, 16, "air");
    for (const [sx, sz] of DIAG) tower(b, sx * 16, sz * 16, 2, 12, "blackstone", "polished_blackstone", "soul_lantern");
    b.fill(-5, 1, -13, 5, 9, -10, "polished_blackstone_bricks");
    b.fill(-1, 1, -10, 1, 3, -10, "air");
    for (const [x, z] of [[-7, 0], [7, 0], [-7, 8], [7, 8]]) {
      b.column(x, z, 1, 2, "obsidian");
      b.set(x, 3, z, "crying_obsidian");
    }
    b.fill(-2, 0, -2, 2, 0, 2, "purple_terracotta");
    marker(b, 3, 3, "obsidian", "soul_lantern");
  },
  mare_lamentorum(b) {
    pad(b, 20, { surface: "light_gray_concrete_powder", sub: "diorite", deep: "end_stone" });
    b.comment("Mare Lamentorum (The Moon): grey regolith plain with craters, Loporrit burrow lights and a Watching station beacon");
    for (const [cx, cz, r] of [[-11, -10, 4], [12, 9, 3], [9, -13, 2]]) {
      b.fill(cx - r, -1, cz - r, cx + r, 0, cz + r, "diorite");
      b.fill(cx - r + 1, 0, cz - r + 1, cx + r - 1, 0, cz + r - 1, "gravel");
    }
    b.fill(-2, 1, -16, 2, 1, -12, "smooth_quartz");
    b.column(0, -14, 2, 9, "iron_block");
    b.set(0, 10, -14, "sea_lantern");
    for (const [x, z] of [[-15, 12], [15, -4], [-6, 15]]) {
      b.fill(x - 1, 1, z - 1, x + 1, 2, z + 1, "white_concrete");
      b.set(x, 3, z, "sea_lantern");
    }
    marker(b, 3, 3, "smooth_quartz", "sea_lantern");
  },
  ultima_thule(b) {
    pad(b, 20, { surface: "obsidian", sub: "black_concrete", deep: "end_bricks" });
    b.comment("Ultima Thule: fragments of dead stars adrift in the dark - obsidian isles, end stone shards, glowing crystal memories");
    for (const [x, z] of [[-19, -19], [19, 19], [-19, 19], [19, -19]]) {
      const x2 = x < 0 ? x + 3 : x - 3;
      const z2 = z < 0 ? z + 3 : z - 3;
      b.fill(x, -8, z, x2, 0, z2, "air");
    }
    b.fill(-6, 0, -14, 6, 0, -8, "end_stone");
    b.fill(9, 0, -3, 15, 0, 4, "end_stone");
    for (const [x, z, h, c] of [[-10, -6, 5, "amethyst_block"], [11, 11, 4, "purpur_block"], [-13, 9, 6, "amethyst_block"], [4, 13, 3, "purpur_pillar"]]) {
      b.column(x, z, 1, h, c);
      b.set(x, h + 1, z, "sea_lantern");
    }
    b.fill(-16, 10, 4, -13, 11, 7, "end_stone");
    b.fill(12, 12, -14, 15, 13, -11, "obsidian");
    marker(b, 3, 3, "end_stone", "sea_lantern");
  },
};

export const SIGNATURE_HUB_BUILDERS = Object.keys(HUB_BUILDERS);

function genericBuild(b, region, pal) {
  pad(b, 16, pal);
  b.comment(region.name + ": biome-matched arrival pad (" + (region.biome || "unknown biome") + ") with lantern marker");
  const biome = String(region.biome || "").toLowerCase();
  if (biome === "ocean" || biome === "deep_ocean" || biome.includes("island_sea")) {
    b.fill(-16, 0, -16, 16, 0, 16, "sandstone");
    for (const [sx, sz] of DIAG) b.column(sx * 14, sz * 14, 1, 3, "oak_log");
  }
  if (["cloud_airship", "upper_sky"].includes(region.elevation_band) || biome.includes("sky")) {
    b.fill(-12, -11, -12, 12, -9, 12, pal.deep);
    b.fill(-6, -13, -6, 6, -12, 6, pal.deep);
  }
  const base = pal.sub === "dirt" ? "cobblestone" : pal.sub;
  marker(b, 3, 3, base, region.dimension === "etheirys:thirteenth" ? "soul_lantern" : "lantern");
}

/**
 * Build the mcfunction text for one region.
 * Returns { text, maxFillVolume, fillCount, hub, aliasOf }.
 */
export function buildRegionFunction(ctx, region, plan, ids) {
  const cx = Math.round(region.center.x);
  const cz = Math.round(region.center.z);
  const cy = regionSurfaceY(region);
  const owner = plan.aliasOf.get(region.id);
  const n = ids.get(region.id);
  if (owner) {
    const text = [
      "# Build " + region.name + " (" + region.id + ") - shares its atlas spot with " + owner + " in the same dimension; stamps that landmark",
      "function build/" + owner,
      "scoreboard players set " + region.id + " etheirys_built 1",
      "",
    ].join("\n");
    return { text, maxFillVolume: 0, fillCount: 0, hub: false, aliasOf: owner };
  }
  const b = new Build(cx, cy, cz);
  b.comment("Etheirys Bedrock build: " + region.name + " (" + region.id + ") #" + n);
  b.comment("Dimension " + region.dimension + " | " + region.expansion + " | biome " + region.biome + " | surface y=" + cy + " at (" + cx + ", " + cz + ")");
  const pal = paletteForRegion(ctx, region);
  const hub = Boolean(HUB_BUILDERS[region.id]);
  if (hub) HUB_BUILDERS[region.id](b, pal);
  else genericBuild(b, region, pal);
  b.comment("Mark " + region.id + " as built so on-arrival stamping never overwrites later player edits");
  b.lines.push("scoreboard players set " + region.id + " etheirys_built 1");
  const cross = plan.crossDimension.get(region.id);
  if (cross && cross.length) b.comment("Shares this Overworld spot with other-dimension regions: " + cross.join(", "));
  return { text: b.text(), maxFillVolume: b.maxFillVolume, fillCount: b.fillCount, hub, aliasOf: null };
}

/** Surface height a region is actually stamped at (its same-spot owner's height when aliased). */
export function arrivalSurfaceY(atlas, plan, region) {
  const owner = plan.aliasOf.get(region.id);
  const target = owner ? atlas.regionById.get(owner) : region;
  return regionSurfaceY(target || region);
}
