// Streaming multi-layer FFXIV export voxelizer for Bedrock LevelDB (.mcworld) — v3.
//
// v3 additions (consuming etheirys-ffxiv-exporter v3 output while staying 100% v2-compatible):
//   - 20-class semantic material painting (material.u8.gz & layers-material.u8.gz): ships render as
//     dark oak/spruce hulls with white wool sails instead of salt cliffs; Limsa roofs get prismarine;
//     windows get glass; foliage gets leaves; aetherytes get sea_lantern/amethyst; fixtures glow.
//   - True multi-layer 3D interiors (up to 8 stored layers from layers.f32.gz / layers-surface.u8.gz /
//     layers-material.u8.gz): preserves multi-story interiors, ship decks + sails, arches, and bridges
//     with hollow air headroom between floors instead of flattening to 2 layers.
//   - LGB/SGB light source placement (lights.json): places warm lit redstone lamps/torches and cool
//     sea_lantern light blocks in air at extracted world light positions without overwriting solids.
//   - Deep oceans: default seabedDepth bumped from 8 to 40 blocks (baseDepthBelowSea = 48) with
//     subtle deterministic seabed relief so the Rhotano Sea feels like a real ocean.
//
// v2 foundation preserved:
//   - Solid terrain with cliff skirts down to lowest 8-neighbour, void flat floor, sky-plate filter.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import {
  CHUNK_TAG,
  VERSION_40_BUF,
  FINALIZED_STATE_DONE_BUF,
  encodeChunkKey,
  encodeSubChunkV9,
  encodeData3D,
} from "./bedrock-leveldb.mjs";

export const SURFACE = { VOID: 0, TERRAIN: 1, STRUCTURE: 2, WATER: 3 };

// Matches MaterialClass enum in etheirys-ffxiv-exporter/src/EtheirysExporter/MaterialClassifier.cs
export const MATERIAL = {
  EMPTY: 0,
  TERRAIN_DEFAULT: 1,
  CLIFF_ROCK: 2,
  SAND: 3,
  SNOW: 4,
  WATER: 5,
  LAVA: 6,
  STONE_WALL: 7,
  MARBLE_QUARTZ: 8,
  WOOD_TIMBER: 9,
  SHIP_HULL: 10,
  SAIL_CLOTH: 11,
  ROOF_TILE: 12,
  METAL_IRON: 13,
  GLASS_WINDOW: 14,
  FOLIAGE: 15,
  CRYSTAL_AETHER: 16,
  INTERIOR_FLOOR: 17,
  ROAD_COBBLE: 18,
  LIGHT_FIXTURE: 19,
};

// Thin visual materials that should be placed as 1-block shells rather than thick slabs.
const THIN_MATERIALS = new Set([
  MATERIAL.SAIL_CLOTH,
  MATERIAL.GLASS_WINDOW,
  MATERIAL.FOLIAGE,
  MATERIAL.LIGHT_FIXTURE,
  MATERIAL.CRYSTAL_AETHER,
  MATERIAL.METAL_IRON,
  MATERIAL.ROOF_TILE,
]);

// Materials eligible for deep salt-pillar / cliff-gap limestone fill down to the seabed/base.
const CLIFF_FILL_MATERIALS = new Set([
  MATERIAL.EMPTY,
  MATERIAL.TERRAIN_DEFAULT,
  MATERIAL.CLIFF_ROCK,
  MATERIAL.STONE_WALL,
  MATERIAL.MARBLE_QUARTZ,
]);

// Region-themed Bedrock block palettes. cliff = exposed steep faces / skirts, shore = near sea level.
const REGION_PALETTES = {
  "La Noscea":          { top: "minecraft:grass_block", sub: "minecraft:calcite", deep: "minecraft:diorite", cliff: ["minecraft:calcite", "minecraft:diorite", "minecraft:calcite", "minecraft:polished_diorite"], shore: "minecraft:sand", shoreSub: "minecraft:sandstone", struct: "minecraft:smooth_quartz", bed: "minecraft:sand", biome: 1 },
  "Thanalan":           { top: "minecraft:sand", sub: "minecraft:sandstone", deep: "minecraft:terracotta", cliff: ["minecraft:sandstone", "minecraft:terracotta", "minecraft:smooth_sandstone"], shore: "minecraft:sand", shoreSub: "minecraft:sandstone", struct: "minecraft:smooth_sandstone", bed: "minecraft:sand", biome: 2 },
  "The Black Shroud":   { top: "minecraft:grass_block", sub: "minecraft:dirt", deep: "minecraft:stone", cliff: ["minecraft:stone", "minecraft:andesite", "minecraft:mossy_cobblestone"], shore: "minecraft:sand", shoreSub: "minecraft:dirt", struct: "minecraft:oak_planks", bed: "minecraft:gravel", biome: 4 },
  "Coerthas":           { top: "minecraft:snow_block", sub: "minecraft:stone", deep: "minecraft:deepslate", cliff: ["minecraft:stone", "minecraft:andesite", "minecraft:deepslate"], shore: "minecraft:snow_block", shoreSub: "minecraft:stone", struct: "minecraft:stone_bricks", bed: "minecraft:packed_ice", biome: 12 },
  "Dravania":           { top: "minecraft:grass_block", sub: "minecraft:coarse_dirt", deep: "minecraft:andesite", cliff: ["minecraft:andesite", "minecraft:stone", "minecraft:polished_andesite"], shore: "minecraft:gravel", shoreSub: "minecraft:andesite", struct: "minecraft:stone_bricks", bed: "minecraft:gravel", biome: 3 },
  "Abalathia's Spine":  { top: "minecraft:grass_block", sub: "minecraft:dirt", deep: "minecraft:stone", cliff: ["minecraft:stone", "minecraft:andesite", "minecraft:calcite"], shore: "minecraft:gravel", shoreSub: "minecraft:stone", struct: "minecraft:quartz_bricks", bed: "minecraft:gravel", biome: 3 },
  "Gyr Abania":         { top: "minecraft:red_sand", sub: "minecraft:terracotta", deep: "minecraft:red_sandstone", cliff: ["minecraft:terracotta", "minecraft:red_sandstone", "minecraft:orange_terracotta"], shore: "minecraft:sand", shoreSub: "minecraft:sandstone", struct: "minecraft:cut_sandstone", bed: "minecraft:sand", biome: 37 },
  "Othard":             { top: "minecraft:grass_block", sub: "minecraft:dirt", deep: "minecraft:stone", cliff: ["minecraft:stone", "minecraft:andesite", "minecraft:calcite"], shore: "minecraft:sand", shoreSub: "minecraft:sandstone", struct: "minecraft:dark_oak_planks", bed: "minecraft:sand", biome: 1 },
  "Hingashi":           { top: "minecraft:grass_block", sub: "minecraft:dirt", deep: "minecraft:stone", cliff: ["minecraft:stone", "minecraft:andesite", "minecraft:calcite"], shore: "minecraft:sand", shoreSub: "minecraft:sandstone", struct: "minecraft:dark_oak_planks", bed: "minecraft:sand", biome: 1 },
  "Ilsabard":           { top: "minecraft:snow_block", sub: "minecraft:gravel", deep: "minecraft:deepslate", cliff: ["minecraft:deepslate", "minecraft:stone", "minecraft:tuff"], shore: "minecraft:gravel", shoreSub: "minecraft:deepslate", struct: "minecraft:deepslate_bricks", bed: "minecraft:gravel", biome: 12 },
  "The Northern Empty": { top: "minecraft:grass_block", sub: "minecraft:dirt", deep: "minecraft:calcite", cliff: ["minecraft:calcite", "minecraft:stone", "minecraft:diorite"], shore: "minecraft:sand", shoreSub: "minecraft:sandstone", struct: "minecraft:quartz_bricks", bed: "minecraft:sand", biome: 1 },
  "Mor Dhona":          { top: "minecraft:stone", sub: "minecraft:deepslate", deep: "minecraft:deepslate", cliff: ["minecraft:deepslate", "minecraft:stone", "minecraft:tuff"], shore: "minecraft:gravel", shoreSub: "minecraft:deepslate", struct: "minecraft:amethyst_block", bed: "minecraft:gravel", biome: 3 },
  "Norvrandt":          { top: "minecraft:grass_block", sub: "minecraft:dirt", deep: "minecraft:diorite", cliff: ["minecraft:diorite", "minecraft:calcite", "minecraft:stone"], shore: "minecraft:sand", shoreSub: "minecraft:sandstone", struct: "minecraft:quartz_bricks", bed: "minecraft:sand", biome: 1 },
  "Yok Tural":          { top: "minecraft:grass_block", sub: "minecraft:dirt", deep: "minecraft:terracotta", cliff: ["minecraft:terracotta", "minecraft:andesite", "minecraft:stone"], shore: "minecraft:sand", shoreSub: "minecraft:sandstone", struct: "minecraft:cut_sandstone", bed: "minecraft:sand", biome: 21 },
  "Xak Tural":          { top: "minecraft:red_sand", sub: "minecraft:terracotta", deep: "minecraft:deepslate", cliff: ["minecraft:terracotta", "minecraft:red_sandstone", "minecraft:deepslate"], shore: "minecraft:red_sand", shoreSub: "minecraft:terracotta", struct: "minecraft:polished_blackstone_bricks", bed: "minecraft:red_sand", biome: 37 },
  "The Sea of Stars":   { top: "minecraft:end_stone", sub: "minecraft:calcite", deep: "minecraft:deepslate", cliff: ["minecraft:end_stone", "minecraft:calcite"], shore: "minecraft:end_stone", shoreSub: "minecraft:calcite", struct: "minecraft:quartz_pillar", bed: "minecraft:end_stone", biome: 9 },
  "The World Unsundered": { top: "minecraft:grass_block", sub: "minecraft:calcite", deep: "minecraft:quartz_block", cliff: ["minecraft:calcite", "minecraft:quartz_block", "minecraft:diorite"], shore: "minecraft:sand", shoreSub: "minecraft:calcite", struct: "minecraft:smooth_quartz", bed: "minecraft:sand", biome: 1 },
  "Unlost World":       { top: "minecraft:grass_block", sub: "minecraft:quartz_block", deep: "minecraft:deepslate", cliff: ["minecraft:calcite", "minecraft:quartz_block"], shore: "minecraft:sand", shoreSub: "minecraft:calcite", struct: "minecraft:smooth_quartz", bed: "minecraft:sand", biome: 1 },
};

const DEFAULT_PALETTE = {
  top: "minecraft:grass_block", sub: "minecraft:dirt", deep: "minecraft:stone",
  cliff: ["minecraft:stone", "minecraft:andesite"], shore: "minecraft:sand", shoreSub: "minecraft:sandstone",
  struct: "minecraft:stone_bricks", bed: "minecraft:sand", biome: 1,
};

const SPECIAL_PALETTE = {
  top: "minecraft:blackstone", sub: "minecraft:basalt", deep: "minecraft:deepslate",
  cliff: ["minecraft:basalt", "minecraft:blackstone", "minecraft:deepslate"], shore: "minecraft:gravel", shoreSub: "minecraft:basalt",
  struct: "minecraft:polished_blackstone_bricks", bed: "minecraft:gravel", biome: 1,
};

// Limsa Lominsa city zones: whitewashed stone decks, plank docks/bridges, prismarine roof trims.
export const LIMSA_CITY_ZONES = new Set([128, 129]);
const LIMSA_CITY = {
  deck: ["minecraft:calcite", "minecraft:calcite", "minecraft:smooth_quartz", "minecraft:diorite", "minecraft:quartz_block"],
  plank: ["minecraft:spruce_planks", "minecraft:oak_planks"],
  trim: ["minecraft:prismarine", "minecraft:dark_prismarine"],
  wall: ["minecraft:calcite", "minecraft:diorite", "minecraft:calcite", "minecraft:smooth_quartz"],
};

export function getRegionPalette(regionName, dimensionId) {
  if (REGION_PALETTES[regionName]) return REGION_PALETTES[regionName];
  if (dimensionId === "etheirys:special") return SPECIAL_PALETTE;
  return DEFAULT_PALETTE;
}

// Deterministic 2D hash -> [0, 1)
export function hash2(x, z, salt = 0) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263) + Math.imul(salt | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function pick(list, x, z, salt = 0) {
  return list[Math.min(list.length - 1, Math.floor(hash2(x, z, salt) * list.length))];
}
// Patchy variation: low-frequency patches plus per-block speckle.
function patchPick(list, x, z, salt = 0) {
  const px = Math.floor(x / 5), pz = Math.floor(z / 5);
  const r = 0.65 * hash2(px, pz, salt) + 0.35 * hash2(x, z, salt + 17);
  return list[Math.min(list.length - 1, Math.floor(r * list.length))];
}

/**
 * Map a v3 MaterialClass (0..19) to { surface, sub, deep, thin } Bedrock blocks.
 * Returns null for EMPTY / TERRAIN_DEFAULT so region/slope/shore terrain logic applies.
 */
export function materialToBlocks(mat, pal, isLimsa, wx, wz) {
  switch (mat) {
    case MATERIAL.CLIFF_ROCK: {
      const c = patchPick(isLimsa ? LIMSA_CITY.wall : pal.cliff, wx, wz, 5);
      return { surface: c, sub: c, deep: pal.deep, thin: false };
    }
    case MATERIAL.SAND:
      return { surface: "minecraft:sand", sub: "minecraft:sandstone", deep: pal.deep, thin: false };
    case MATERIAL.SNOW:
      return { surface: "minecraft:snow_block", sub: "minecraft:packed_ice", deep: pal.deep, thin: false };
    case MATERIAL.WATER:
      return { surface: "minecraft:water", sub: "minecraft:water", deep: pal.deep, thin: false };
    case MATERIAL.LAVA:
      return { surface: "minecraft:lava", sub: "minecraft:magma", deep: "minecraft:basalt", thin: false };
    case MATERIAL.STONE_WALL: {
      const c = isLimsa
        ? patchPick(LIMSA_CITY.wall, wx, wz, 11)
        : pick([pal.struct, "minecraft:stone_bricks", "minecraft:cobblestone"], wx, wz, 11);
      return { surface: c, sub: c, deep: pal.deep, thin: false };
    }
    case MATERIAL.MARBLE_QUARTZ: {
      const c = pick(["minecraft:smooth_quartz", "minecraft:quartz_block", "minecraft:calcite"], wx, wz, 12);
      return { surface: c, sub: "minecraft:calcite", deep: pal.deep, thin: false };
    }
    case MATERIAL.WOOD_TIMBER: {
      const c = pick(["minecraft:spruce_planks", "minecraft:oak_planks"], Math.floor(wx / 4), Math.floor(wz / 4), 13);
      return { surface: c, sub: "minecraft:spruce_planks", deep: pal.deep, thin: false };
    }
    case MATERIAL.SHIP_HULL: {
      const c = pick(["minecraft:dark_oak_planks", "minecraft:spruce_planks", "minecraft:dark_oak_planks"], Math.floor(wx / 3), Math.floor(wz / 3), 14);
      return { surface: c, sub: "minecraft:dark_oak_planks", deep: "minecraft:spruce_planks", thin: false };
    }
    case MATERIAL.SAIL_CLOTH:
      return { surface: "minecraft:white_wool", sub: "minecraft:white_wool", deep: "minecraft:white_wool", thin: true };
    case MATERIAL.ROOF_TILE: {
      const c = isLimsa
        ? pick(LIMSA_CITY.trim, Math.floor(wx / 2), Math.floor(wz / 2), 15)
        : pick(["minecraft:brick_block", "minecraft:deepslate_bricks"], Math.floor(wx / 3), Math.floor(wz / 3), 15);
      return { surface: c, sub: c, deep: pal.deep, thin: true };
    }
    case MATERIAL.METAL_IRON: {
      const c = pick(["minecraft:iron_block", "minecraft:deepslate_bricks"], wx, wz, 16);
      return { surface: c, sub: "minecraft:deepslate_bricks", deep: pal.deep, thin: true };
    }
    case MATERIAL.GLASS_WINDOW:
      return { surface: "minecraft:glass", sub: "minecraft:glass", deep: "minecraft:glass", thin: true };
    case MATERIAL.FOLIAGE:
      return { surface: "minecraft:oak_leaves", sub: "minecraft:oak_leaves", deep: "minecraft:oak_log", thin: true };
    case MATERIAL.CRYSTAL_AETHER: {
      const c = hash2(wx, wz, 18) < 0.45 ? "minecraft:sea_lantern" : "minecraft:amethyst_block";
      return { surface: c, sub: "minecraft:amethyst_block", deep: "minecraft:amethyst_block", thin: true };
    }
    case MATERIAL.INTERIOR_FLOOR: {
      const c = isLimsa
        ? pick(["minecraft:oak_planks", "minecraft:spruce_planks"], Math.floor(wx / 4), Math.floor(wz / 4), 19)
        : pick(["minecraft:oak_planks", "minecraft:spruce_planks", "minecraft:polished_andesite"], Math.floor(wx / 4), Math.floor(wz / 4), 19);
      return { surface: c, sub: "minecraft:spruce_planks", deep: pal.deep, thin: false };
    }
    case MATERIAL.ROAD_COBBLE: {
      const c = isLimsa
        ? pick(["minecraft:smooth_quartz", "minecraft:polished_diorite", "minecraft:calcite"], wx, wz, 20)
        : pick(["minecraft:cobblestone", "minecraft:stone_bricks", "minecraft:andesite"], wx, wz, 20);
      return { surface: c, sub: pal.sub, deep: pal.deep, thin: false };
    }
    case MATERIAL.LIGHT_FIXTURE:
      return { surface: "minecraft:lit_redstone_lamp", sub: "minecraft:lit_redstone_lamp", deep: pal.deep, thin: true };
    default:
      return null;
  }
}

/** Pick a Bedrock light block for an extracted LGB/SGB light source. */
export function lightToBlock(light) {
  const [r = 255, g = 220, b = 180] = Array.isArray(light?.color) ? light.color : [255, 220, 180];
  if (b > r + 30) return "minecraft:sea_lantern";
  const range = Number(light?.range) || 0;
  const intensity = Number(light?.intensity) || 1;
  return (range >= 14 || intensity >= 2.0) ? "minecraft:lit_redstone_lamp" : "minecraft:torch";
}

function getOrCreateSubChunk(chunkObj, sy) {
  let sc = chunkObj.subChunks.get(sy);
  if (!sc) {
    sc = { blocks: new Uint16Array(4096), palette: ["minecraft:air"], paletteMap: new Map([["minecraft:air", 0]]), nonAir: 0 };
    chunkObj.subChunks.set(sy, sc);
  }
  return sc;
}

function getBlockInChunk(chunkObj, lx, wy, lz, minY, maxY) {
  if (wy < minY || wy >= maxY) return 1; // treat out-of-bounds as non-air
  const sy = wy >> 4;
  const sc = chunkObj.subChunks.get(sy);
  if (!sc) return 0;
  return sc.blocks[(lx << 8) | (lz << 4) | (wy & 15)];
}

function setBlockInChunk(chunkObj, lx, wy, lz, blockName, minY, maxY, stats) {
  if (wy < minY || wy >= maxY) return;
  const sy = wy >> 4;
  const ly = wy & 15;
  const sc = getOrCreateSubChunk(chunkObj, sy);
  let pIdx = sc.paletteMap.get(blockName);
  if (pIdx === undefined) {
    pIdx = sc.palette.length;
    sc.palette.push(blockName);
    sc.paletteMap.set(blockName, pIdx);
  }
  const idx = (lx << 8) | (lz << 4) | ly;
  if (sc.blocks[idx] === 0 && pIdx !== 0) sc.nonAir++;
  sc.blocks[idx] = pIdx;
  if (stats) stats[blockName] = (stats[blockName] || 0) + 1;
}

function readGz(p) { return zlib.gunzipSync(fs.readFileSync(p)); }

/**
 * Parse an uncompressed EWAL v1 wall-span binary buffer (from walls.bin.gz).
 * Layout: 20-byte LE header ("EWAL", u16 version=1, u16 reserved, u32 width, u32 depth, u32 count),
 * followed by count * 10-byte LE records (u16 i, u16 j, i16 yMin, i16 yMax, u8 material, u8 pad).
 */
export function parseWallSpansBuffer(buf) {
  if (!buf || buf.byteLength < 20) return null;
  if (buf[0] !== 0x45 || buf[1] !== 0x57 || buf[2] !== 0x41 || buf[3] !== 0x4c) return null; // "EWAL"
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const version = dv.getUint16(4, true);
  if (version !== 1) return null;
  const width = dv.getUint32(8, true);
  const depth = dv.getUint32(12, true);
  const count = dv.getUint32(16, true);
  const expected = 20 + count * 10;
  if (buf.byteLength < expected || count === 0) return null;
  const i = new Uint16Array(count);
  const j = new Uint16Array(count);
  const yMin = new Int16Array(count);
  const yMax = new Int16Array(count);
  const mat = new Uint8Array(count);
  let off = 20;
  for (let k = 0; k < count; k++, off += 10) {
    i[k] = dv.getUint16(off, true);
    j[k] = dv.getUint16(off + 2, true);
    yMin[k] = dv.getInt16(off + 4, true);
    yMax[k] = dv.getInt16(off + 6, true);
    mat[k] = dv.getUint8(off + 8);
  }
  return { width, depth, count, i, j, yMin, yMax, mat };
}
function toF32(b) { return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); }

/** Load a zone's export rasters (v2 or v3) and optional lights.json into memory (one zone at a time). */
export function loadZoneRasters(zdir) {
  const hm = JSON.parse(fs.readFileSync(path.join(zdir, "heightmap.json"), "utf8"));
  const n = hm.width * hm.depth;
  const top = toF32(readGz(path.join(zdir, hm.file))).slice();
  const topS = new Uint8Array(readGz(path.join(zdir, hm.surfaceFile)));

  let topM = null;
  if (hm.materialFile && fs.existsSync(path.join(zdir, hm.materialFile))) {
    topM = new Uint8Array(readGz(path.join(zdir, hm.materialFile)));
  }

  let low = null, lowS = null, stored = 1;
  let layersF32 = null, layersS = null, layersM = null;
  if (hm.layersFile && fs.existsSync(path.join(zdir, hm.layersFile))) {
    const lf = toF32(readGz(path.join(zdir, hm.layersFile)));
    stored = Math.floor(lf.length / n);
    if (stored >= 2) {
      layersF32 = lf;
      layersS = new Uint8Array(readGz(path.join(zdir, hm.layersSurfaceFile)));
      low = lf.slice(n, 2 * n);
      lowS = layersS.slice(n, 2 * n);
      if (hm.layersMaterialFile && fs.existsSync(path.join(zdir, hm.layersMaterialFile))) {
        layersM = new Uint8Array(readGz(path.join(zdir, hm.layersMaterialFile)));
      }
    }
  }

  let walls = null;
  const wallsFile = hm.wallsFile || "walls.bin.gz";
  const wallsPath = path.join(zdir, wallsFile);
  if (fs.existsSync(wallsPath)) {
    try {
      walls = parseWallSpansBuffer(readGz(wallsPath));
    } catch { /* ignore malformed optional walls.bin.gz */ }
  }

  let lights = [];
  const lightsPath = path.join(zdir, "lights.json");
  if (fs.existsSync(lightsPath)) {
    try {
      const lj = JSON.parse(fs.readFileSync(lightsPath, "utf8"));
      if (Array.isArray(lj.lights)) lights = lj.lights;
    } catch { /* ignore malformed optional lights.json */ }
  }

  return {
    hm,
    width: hm.width,
    depth: hm.depth,
    n,
    top,
    topS,
    topM,
    low,
    lowS,
    layersF32,
    layersS,
    layersM,
    storedLayers: stored,
    walls,
    lights,
  };
}

/**
 * Detect the zone's sea level in FFXIV yalms.
 * 1. If the zone has water-class cells, use their median height.
 * 2. Otherwise look for a dominant flat plane within +-6 yalms of 0 (>= 8% of filled cells,
 *    >= 3000 cells, and flat: neighbours at the same height) -> FFXIV ocean collision plane.
 */
export const COASTAL_REGIONS = new Set(["La Noscea", "Othard", "Hingashi", "Norvrandt", "Yok Tural", "Ilsabard", "Gyr Abania"]);

export function detectSeaLevel(r, { allowPlane = true } = {}) {
  const { top, topS, n, width: W, depth: D } = r;
  const water = [];
  let filled = 0;
  for (let k = 0; k < n; k++) {
    if (!topS[k] || Number.isNaN(top[k])) continue;
    filled++;
    if (topS[k] === SURFACE.WATER) water.push(top[k]);
  }
  if (water.length >= 200) {
    water.sort((a, b) => a - b);
    const med = water[Math.floor(water.length / 2)];
    if (med >= -8 && med <= 8) return { seaY: med, method: "water-class", count: water.length };
  }
  if (!allowPlane || filled === 0) return null;
  const hist = new Map();
  for (let k = 0; k < n; k++) {
    if (!topS[k] || Number.isNaN(top[k])) continue;
    const y = top[k];
    if (y < -6 || y > 6) continue;
    const b = Math.round(y * 4) / 4;
    hist.set(b, (hist.get(b) || 0) + 1);
  }
  let best = null;
  for (const [b, c] of hist) if (!best || c > best[1]) best = [b, c];
  if (!best || best[1] < 3000 || best[1] / filled < 0.08) return null;
  const lvl = best[0];
  let plane = 0, flat = 0;
  for (let j = 1; j < D - 1; j++) {
    for (let i = 1; i < W - 1; i++) {
      const k = j * W + i;
      if (!topS[k] || Math.abs(top[k] - lvl) > 0.05) continue;
      plane++;
      let same = 0;
      for (const nk of [k - 1, k + 1, k - W, k + W]) if (topS[nk] && Math.abs(top[nk] - lvl) <= 0.05) same++;
      if (same >= 3) flat++;
    }
  }
  if (plane === 0 || flat / plane < 0.8) return null;
  return { seaY: lvl, method: "flat-plane", count: best[1], flatFraction: +(flat / plane).toFixed(3) };
}

/**
 * Sky-plate filter. Finds connected components of exactly-flat cells that float > minGap above
 * a stored lower surface, and marks disc-like plates for removal.
 */
export function findSkyPlates(r, { minCells = 1500, maxCells = 60000, minGap = 12, seaY = null, minAboveSea = 30 } = {}) {
  const { top, topS, topM, low, lowS, layersM, n, width: W, depth: D } = r;
  if (!low) return { remove: null, plates: [] };
  const cand = new Uint8Array(n);
  for (let k = 0; k < n; k++) {
    if (!topS[k] || Number.isNaN(top[k])) continue;
    if (!lowS[k] || Number.isNaN(low[k])) continue;
    if (top[k] - low[k] < minGap) continue;
    if (seaY !== null && top[k] <= seaY + 2) continue;
    cand[k] = 1;
  }
  const label = new Int32Array(n).fill(-1);
  const comps = [];
  const stack = [];
  for (let k0 = 0; k0 < n; k0++) {
    if (!cand[k0] || label[k0] >= 0) continue;
    const id = comps.length;
    const c = { cells: [], h: top[k0] };
    label[k0] = id;
    stack.push(k0);
    while (stack.length) {
      const k = stack.pop();
      c.cells.push(k);
      const i = k % W, j = (k - i) / W;
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const ii = i + di, jj = j + dj;
          if (ii < 0 || jj < 0 || ii >= W || jj >= D) continue;
          const kk = jj * W + ii;
          if (!cand[kk] || label[kk] >= 0) continue;
          if (Math.abs(top[kk] - top[k]) > 0.05) continue;
          label[kk] = id;
          stack.push(kk);
        }
      }
    }
    comps.push(c);
  }
  const remove = new Uint8Array(n);
  const plates = [];
  for (const c of comps) {
    if (c.cells.length < minCells) continue;
    {
      const inC = new Uint8Array(n);
      for (const k of c.cells) inC[k] = 1;
      const grow = [...c.cells];
      while (grow.length) {
        const k = grow.pop();
        const i = k % W, j = (k - i) / W;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const ii = i + di, jj = j + dj;
          if (ii < 0 || jj < 0 || ii >= W || jj >= D) continue;
          const kk = jj * W + ii;
          if (inC[kk] || !topS[kk] || Number.isNaN(top[kk])) continue;
          if (Math.abs(top[kk] - c.h) > 0.05) continue;
          if (lowS[kk] && !Number.isNaN(low[kk]) && top[kk] - low[kk] >= minGap) continue;
          inC[kk] = 1;
          c.cells.push(kk);
          grow.push(kk);
        }
      }
    }
    if (c.cells.length > maxCells) continue;
    let imin = W, imax = -1, jmin = D, jmax = -1;
    for (const k of c.cells) { const i = k % W, j = (k - i) / W; if (i < imin) imin = i; if (i > imax) imax = i; if (j < jmin) jmin = j; if (j > jmax) jmax = j; }
    const bw = imax - imin + 1, bh = jmax - jmin + 1;
    const fill = c.cells.length / (bw * bh);
    const aspect = Math.max(bw, bh) / Math.min(bw, bh);
    const discLike = fill >= 0.45 && fill <= 0.92 && aspect <= 1.35 && Math.min(bw, bh) >= 24;
    if (!discLike) continue;
    const inComp = new Uint8Array(n);
    for (const k of c.cells) inComp[k] = 1;
    let ring = 0, ringOdd = 0;
    for (const k of c.cells) {
      const i = k % W, j = (k - i) / W;
      let boundary = false, odd = false;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= W || jj >= D) { boundary = true; odd = true; continue; }
        const kk = jj * W + ii;
        if (inComp[kk]) continue;
        boundary = true;
        if (!topS[kk] || Number.isNaN(top[kk]) || Math.abs(top[kk] - c.h) > 8) odd = true;
      }
      if (boundary) { ring++; if (odd) ringOdd++; }
    }
    const floatingFraction = ring ? ringOdd / ring : 0;
    if (floatingFraction < 0.6) continue;
    const ref = seaY !== null ? seaY : 0;
    if (c.h < ref + minAboveSea) continue;
    // A real roof / terrace inside a building (e.g. the flat Aftcastle roof at y=112 in Limsa v3,
    // ringed by taller towers) is hemmed in by neighbouring surfaces that rise above it.
    // A sky disc floats in open air, so reject plates whose boundary mostly touches taller geometry.
    {
      let ringB = 0, ringTaller = 0;
      for (const k of c.cells) {
        const i = k % W, j = (k - i) / W;
        let boundary = false, taller = false;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const ii = i + di, jj = j + dj;
          if (ii < 0 || jj < 0 || ii >= W || jj >= D) continue;
          const kk = jj * W + ii;
          if (inComp[kk]) continue;
          boundary = true;
          if (topS[kk] && !Number.isNaN(top[kk]) && top[kk] > c.h + 2) taller = true;
        }
        if (boundary) { ringB++; if (taller) ringTaller++; }
      }
      if (ringB && ringTaller / ringB >= 0.3) continue;
    }
    for (const k of c.cells) remove[k] = 1;
    plates.push({ floatingFraction: +floatingFraction.toFixed(2), cells: c.cells.length, height: +c.h.toFixed(2), bbox: { i: [imin, imax], j: [jmin, jmax] }, fill: +fill.toFixed(2), imin, imax, jmin, jmax });
  }
  if (!plates.length) return { remove: null, plates: [] };

  let restored = 0, droppedObjects = 0, holes = 0;
  for (const p of plates) {
    const i0 = Math.max(0, p.imin - 2), i1 = Math.min(W - 1, p.imax + 2);
    const j0 = Math.max(0, p.jmin - 2), j1 = Math.min(D - 1, p.jmax + 2);
    const plateAt = (k) => remove[k] === 1 && Math.abs(top[k] - p.height) <= 0.05;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const k = j * W + i;
        if (!topS[k]) continue;
        if (remove[k]) {
          if (lowS[k] && low[k] < p.height - 1) {
            top[k] = low[k];
            topS[k] = lowS[k];
            if (topM && layersM) topM[k] = layersM[n + k];
            lowS[k] = 0;
            restored++;
          } else {
            topS[k] = 0;
            if (topM) topM[k] = 0;
            holes++;
          }
          remove[k] = 2;
          continue;
        }
        if (top[k] > p.height + 0.5 && lowS[k] && Math.abs(low[k] - p.height) <= 0.05) {
          let near = false;
          for (let dj = -3; dj <= 3 && !near; dj++) for (let di = -3; di <= 3; di++) {
            const ii = i + di, jj = j + dj;
            if (ii < 0 || jj < 0 || ii >= W || jj >= D) continue;
            if (plateAt(jj * W + ii)) { near = true; break; }
          }
          if (near) { topS[k] = 0; if (topM) topM[k] = 0; remove[k] = 3; droppedObjects++; }
        }
      }
    }
    for (let pass = 0; pass < 64; pass++) {
      let changed = 0;
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const k = j * W + i;
          if (remove[k] !== 3 || topS[k]) continue;
          let best = null;
          for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const ii = i + di, jj = j + dj;
            if (ii < 0 || jj < 0 || ii >= W || jj >= D) continue;
            const kk = jj * W + ii;
            if (topS[kk] && (remove[kk] === 2 || remove[kk] === 4) && top[kk] < p.height - 1) { best = kk; break; }
          }
          if (best !== null) {
            top[k] = top[best];
            topS[k] = topS[best];
            if (topM) topM[k] = topM[best];
            remove[k] = 4;
            changed++;
            restored++;
          }
        }
      }
      if (!changed) break;
    }
  }
  let plateLayerFixed = 0;
  for (const p of plates) {
    const i0 = Math.max(0, p.imin - 2), i1 = Math.min(W - 1, p.imax + 2);
    const j0 = Math.max(0, p.jmin - 2), j1 = Math.min(D - 1, p.jmax + 2);
    const isPlateLevel = (k) => lowS[k] && Math.abs(low[k] - p.height) <= 0.05;
    const pending = [];
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * W + i;
      if (topS[k] && isPlateLevel(k)) pending.push(k);
    }
    const resolved = new Map();
    for (let pass = 0; pass < 96 && pending.length; pass++) {
      const next = [];
      for (const k of pending) {
        const i = k % W, j = (k - i) / W;
        let best = null;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
          const ii = i + di, jj = j + dj;
          if (ii < i0 || jj < j0 || ii > i1 || jj > j1) continue;
          const kk = jj * W + ii;
          if (!topS[kk] || isPlateLevel(kk)) continue;
          const cand = top[kk] < p.height - 1 ? [top[kk], topS[kk]] : (lowS[kk] && low[kk] < p.height - 1 ? [low[kk], lowS[kk]] : null);
          if (cand) { best = cand; break; }
        }
        if (best) resolved.set(k, best); else next.push(k);
      }
      for (const [k, v] of resolved) {
        if (!isPlateLevel(k)) continue;
        if (top[k] > p.height + 0.5) { low[k] = v[0]; lowS[k] = v[1]; }
        else { top[k] = v[0]; topS[k] = v[1]; lowS[k] = 0; }
        plateLayerFixed++;
      }
      resolved.clear();
      if (next.length === pending.length) break;
      pending.length = 0;
      pending.push(...next);
    }
  }
  let removedCells = 0;
  for (let k = 0; k < n; k++) if (remove[k]) removedCells++;
  return { remove, plates, restored, droppedObjects, removedCells, plateLayerFixed };
}

/**
 * Voxelize a single placed zone from atlas_layout.json directly into a BedrockLevelDbWriter.
 */
export function voxelizeZoneToBedrock(zone, exportDir, dbWriter, {
  dimId = null,
  minY = -512,
  maxY = 512,
  sectionCount = 64,
  solidTerrain = true,
  fillOcean = true,
  floodExtent = "filled", // "filled" | "bounds" | "none"
  skyPlateFilter = true,
  seabedDepth = 40,
  baseDepthBelowSea = 48,
  maxSolidDepth = 64,
  deckGap = 6,
  dockMaxAboveSea = 10,
  placeLights = true,
  onChunk = null,
} = {}) {
  const zdir = path.join(exportDir, zone.folder);
  const r = loadZoneRasters(zdir);
  const { width: W, depth: D, n, top, topS, topM, low, lowS, layersF32, layersS, layersM, storedLayers, walls = null, lights = [] } = r;
  const originX = r.hm.originX, originZ = r.hm.originZ;

  const coastal = COASTAL_REGIONS.has(zone.region) || LIMSA_CITY_ZONES.has(zone.territoryId) || zone.territoryId === 136;
  const sea = fillOcean ? detectSeaLevel(r, { allowPlane: coastal }) : null;
  const seaY = sea ? sea.seaY : null;
  const sky = skyPlateFilter ? findSkyPlates(r, { seaY }) : { plates: [] };

  const pal = getRegionPalette(zone.region, zone.dimension);
  const isLimsa = LIMSA_CITY_ZONES.has(zone.territoryId);
  const yOff = zone.bedrockYOffset;
  // atlas_layout clip windows were derived from the v2 (collision-only) export height range.
  // With bedrockClipMode "none" that window is just the v2 raw min/max, so applying it to v3
  // exports (visual .mdl meshes: the Aftcastle tower reaches ~252 yalms) dropped every column
  // whose top surface rose above the old maximum. Only clip when the atlas asked for clipping;
  // otherwise limit to what fits inside the dimension height.
  const atlasClips = zone.bedrockClipMode && zone.bedrockClipMode !== "none";
  const clipMin = atlasClips ? zone.bedrockClipMinY : minY - yOff;
  const clipMax = atlasClips ? zone.bedrockClipMaxY : (maxY - 1) - yOff;
  const wOx = zone.worldOriginX, wOz = zone.worldOriginZ;
  const toMc = (y) => Math.round(y + yOff);
  const seaMc = seaY !== null ? toMc(seaY) : null;
  const hasMultiLayers = storedLayers > 2 && layersF32 && layersS;

  // Deterministic gentle seabed relief (-3..+3 blocks) for deep ocean floors so they aren't dead-flat
  const seabedRelief = (wx, wz) => {
    if (seabedDepth < 12) return 0;
    const gx = Math.floor(wx / 16), gz = Math.floor(wz / 16);
    return Math.round((hash2(gx, gz, 93) - 0.5) * 6);
  };

  // Filled extent (for ocean flooding)
  let fi0 = W, fi1 = -1, fj0 = D, fj1 = -1;
  for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) {
    if (topS[j * W + i]) { if (i < fi0) fi0 = i; if (i > fi1) fi1 = i; if (j < fj0) fj0 = j; if (j > fj1) fj1 = j; }
  }
  if (floodExtent === "bounds") { fi0 = 0; fi1 = W - 1; fj0 = 0; fj1 = D - 1; }
  const doFlood = seaY !== null && floodExtent !== "none";

  // Classify columns.
  // kind: 0 none, 1 ground, 2 sea-plane/water surface, 3 seabed (ground below sea), 4 ocean void
  const kind = new Uint8Array(n);
  const gY = new Int32Array(n);   // ground surface MC y (top of solid)
  const gM = new Uint8Array(n);   // ground surface MaterialClass (0 if none/v2)
  const dY = new Int32Array(n);   // deck MC y (upper floating layer), NO_DECK if none
  const dS = new Uint8Array(n);
  const dM = new Uint8Array(n);
  const slope = new Float32Array(n);
  const NO_DECK = -32768;
  let minGroundMc = Infinity;

  for (let j = 0; j < D; j++) {
    for (let i = 0; i < W; i++) {
      const k = j * W + i;
      dY[k] = NO_DECK;
      const s = topS[k];
      const m0 = topM ? topM[k] : 0;
      const inExtent = i >= fi0 && i <= fi1 && j >= fj0 && j <= fj1;
      if (!s || Number.isNaN(top[k]) || top[k] < clipMin || top[k] > clipMax) {
        if (doFlood && inExtent && (!s || Number.isNaN(top[k]))) kind[k] = 4;
        continue;
      }
      const y = top[k];
      const hasLow = low && lowS[k] && !Number.isNaN(low[k]) && low[k] >= clipMin && low[k] <= clipMax && y - low[k] >= 2;
      if (seaY !== null && Math.abs(y - seaY) <= 0.05 && s !== SURFACE.STRUCTURE) {
        kind[k] = 2;
        gY[k] = hasLow && low[k] < seaY - 1 ? toMc(low[k]) : seaMc - seabedDepth;
        if (gY[k] < minGroundMc) minGroundMc = gY[k];
        continue;
      }
      if (s === SURFACE.WATER) {
        kind[k] = 2;
        gY[k] = hasLow ? toMc(low[k]) : toMc(y) - seabedDepth;
        dY[k] = toMc(y);
        if (gY[k] < minGroundMc) minGroundMc = gY[k];
        continue;
      }
      if (seaY !== null && y < seaY - 0.05) {
        kind[k] = 3;
        gY[k] = toMc(y);
        gM[k] = m0;
        if (gY[k] < minGroundMc) minGroundMc = gY[k];
        continue;
      }
      kind[k] = 1;

      if (hasMultiLayers) {
        // With 3..8 layers, find the lowest valid non-void layer as the solid foundation ground;
        // every upper layer above it with >= 2 blocks headroom renders as a true interior/deck/roof!
        let lowestY = y;
        let lowestMat = m0;
        for (let l = storedLayers - 1; l >= 1; l--) {
          const idx = l * n + k;
          const ls = layersS[idx];
          if (!ls) continue;
          const ly = layersF32[idx];
          if (Number.isNaN(ly) || ly < clipMin || ly > clipMax) continue;
          if (seaY !== null && Math.abs(ly - seaY) <= 0.05 && ls !== SURFACE.STRUCTURE && y <= seaY + dockMaxAboveSea) {
            // Pier over sea: keep solid wharf up to top
            lowestY = y;
            lowestMat = m0;
            break;
          }
          lowestY = ly;
          lowestMat = layersM ? layersM[idx] : 0;
          break;
        }
        gY[k] = toMc(lowestY);
        gM[k] = lowestMat;
      } else {
        const pierOverSea = seaY !== null && hasLow && low[k] <= seaY + 0.5 && y <= seaY + dockMaxAboveSea;
        if (hasLow && y - low[k] >= deckGap && !pierOverSea) {
          dY[k] = toMc(y);
          dS[k] = s;
          dM[k] = m0;
          gY[k] = toMc(low[k]);
          gM[k] = layersM ? layersM[n + k] : 0;
        } else {
          gY[k] = toMc(y);
          gM[k] = m0;
        }
      }
      if (gY[k] < minGroundMc) minGroundMc = gY[k];
    }
  }

  // Base floor
  let baseMc;
  if (!solidTerrain) baseMc = null;
  else if (seaMc !== null) baseMc = Math.min(seaMc - baseDepthBelowSea, Number.isFinite(minGroundMc) ? minGroundMc - 2 : seaMc);
  else baseMc = Number.isFinite(minGroundMc) ? minGroundMc - 4 : minY;
  if (baseMc !== null) baseMc = Math.max(minY, baseMc);

  // Slope from ground heights (8-neighbour max diff), only for ground-ish columns.
  const isGround = (k) => kind[k] === 1 || kind[k] === 3;
  for (let j = 0; j < D; j++) {
    for (let i = 0; i < W; i++) {
      const k = j * W + i;
      if (!isGround(k)) continue;
      let sl = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= W || jj >= D) continue;
        const kk = jj * W + ii;
        if (!isGround(kk)) continue;
        const d = Math.abs(gY[k] - gY[kk]);
        if (d > sl) sl = d;
      }
      slope[k] = sl;
    }
  }

  // Index lights.json entries by chunk Z (cz) for single-pass streaming placement
  const lightsByCz = new Map();
  if (placeLights && lights.length > 0) {
    for (const light of lights) {
      if (!Array.isArray(light?.position) || light.position.length < 3) continue;
      const [lx, ly, lz] = light.position;
      if (!Number.isFinite(lx) || !Number.isFinite(ly) || !Number.isFinite(lz)) continue;
      if (ly < clipMin || ly > clipMax) continue;
      const wx = Math.round(wOx + lx);
      const wy = toMc(ly);
      const wz = Math.round(wOz + lz);
      if (wy < minY || wy >= maxY) continue;
      const cz = Math.floor(wz / 16);
      let arr = lightsByCz.get(cz);
      if (!arr) { arr = []; lightsByCz.set(cz, arr); }
      arr.push({ wx, wy, wz, block: lightToBlock(light) });
    }
  }

  const stats = {};
  // Index optional walls.bin.gz spans by chunk Z (cz) for single-pass streaming placement
  const wallsByCz = new Map();
  if (walls && walls.count > 0) {
    for (let idx = 0; idx < walls.count; idx++) {
      const wz = wOz + originZ + walls.j[idx];
      const cz = Math.floor(wz / 16);
      let arr = wallsByCz.get(cz);
      if (!arr) { arr = []; wallsByCz.set(cz, arr); }
      arr.push(idx);
    }
  }

  // Detect narrow elevated structure spans (bridges, docks, arches) so cliff seabed fill never seals them shut.
  const isNarrowBridgeOrArch = (ci, cj, gy) => {
    const MAX_R = 10;
    const MAX_WIDTH = 12;
    const dirs = [[1, 0], [0, 1]];
    for (let d = 0; d < 2; d++) {
      const dx = dirs[d][0], dz = dirs[d][1];
      let dPos = 0, hitPos = false;
      for (let step = 1; step <= MAX_R; step++) {
        const ni = ci + dx * step, nj = cj + dz * step;
        if (ni < 0 || nj < 0 || ni >= W || nj >= D) { hitPos = true; dPos = step; break; }
        const nk = nj * W + ni;
        const nkd = kind[nk];
        if (nkd === 0 || nkd === 2 || nkd === 4 || (isGround(nk) && gY[nk] < gy - 6)) {
          hitPos = true; dPos = step; break;
        }
      }
      if (!hitPos) continue;
      let dNeg = 0, hitNeg = false;
      for (let step = 1; step <= MAX_R; step++) {
        const ni = ci - dx * step, nj = cj - dz * step;
        if (ni < 0 || nj < 0 || ni >= W || nj >= D) { hitNeg = true; dNeg = step; break; }
        const nk = nj * W + ni;
        const nkd = kind[nk];
        if (nkd === 0 || nkd === 2 || nkd === 4 || (isGround(nk) && gY[nk] < gy - 6)) {
          hitNeg = true; dNeg = step; break;
        }
      }
      if (hitNeg && (dPos + dNeg - 1) <= MAX_WIDTH) return true;
    }
    return false;
  };

  // True when a foliage column sits on top of a tall sea stack surrounded by cliff/stone/marble at similar height
  const isFoliageOnCliff = (ci, cj, gy) => {
    const seaRef = seaMc !== null ? seaMc : baseMc;
    if (seaRef === null || gy <= seaRef + maxSolidDepth - 8) return false;
    for (let dj = -3; dj <= 3; dj++) {
      const nj = cj + dj;
      if (nj < 0 || nj >= D) continue;
      for (let di = -3; di <= 3; di++) {
        if (!di && !dj) continue;
        const ni = ci + di;
        if (ni < 0 || ni >= W) continue;
        const nk = nj * W + ni;
        if (kind[nk] === 1 && CLIFF_FILL_MATERIALS.has(gM[nk]) && gY[nk] >= gy - 12) return true;
      }
    }
    return false;
  };

  // Wooden elevated walkways across all regions, plus named Limsa bridges whose old exports
  // tagged them as white stone. Iron is a placeholder until custom steel is available.
  const namedWalkways = [];
  const structuresPath = path.join(zdir, "structures.json");
  if (fs.existsSync(structuresPath)) {
    try {
      const data = JSON.parse(fs.readFileSync(structuresPath, "utf8").replace(/^\uFEFF/, ""));
      for (const st of Array.isArray(data.structures) ? data.structures : []) {
        const model = String(st?.modelPath || "").replace(/\\/g, "/").toLowerCase();
        const base = model.slice(model.lastIndexOf("/") + 1);
        if (!/_(?:brdg|bridg|brid|brig|bri|brge|brg|bridge|walkway|dck|dock|pier|sanbashi|hashi)(?=[0-9_.]|$)/.test(base)) continue;
        const limsaBridge = isLimsa && /\/sea_s1\/twn\/.*\/s1t0_u\d+_(?:brdg|bri)\d+[a-z]*\.mdl$/.test(model);
        if (!limsaBridge && st.materialClass !== "woodTimber") continue;
        const { min, max } = st;
        if (!Array.isArray(min) || !Array.isArray(max) || min.length < 3 || max.length < 3) continue;
        if (![...min.slice(0, 3), ...max.slice(0, 3)].every(Number.isFinite)) continue;
        if (min[0] > max[0] || min[1] > max[1] || min[2] > max[2]) continue;
        namedWalkways.push({ min, max, limsaBridge });
      }
    } catch { /* optional structure metadata; geometric detection still applies */ }
  }
  const walkwayTiles = new Map();
  for (const st of namedWalkways) {
    const x0 = Math.max(0, Math.floor(st.min[0] - originX)), x1 = Math.min(W - 1, Math.floor(st.max[0] - originX));
    const z0 = Math.max(0, Math.floor(st.min[2] - originZ)), z1 = Math.min(D - 1, Math.floor(st.max[2] - originZ));
    if (x1 < x0 || z1 < z0) continue;
    for (let tz = z0 >> 4; tz <= z1 >> 4; tz++) for (let tx = x0 >> 4; tx <= x1 >> 4; tx++) {
      const key = tz * 65536 + tx;
      if (!walkwayTiles.has(key)) walkwayTiles.set(key, []);
      walkwayTiles.get(key).push(st);
    }
  }

  const hasWalkwaySurface = (i, j, y) => {
    if (i < 0 || j < 0 || i >= W || j >= D) return false;
    const k = j * W + i;
    const match = (s, h, m) => s && s !== SURFACE.WATER && Number.isFinite(h) &&
      m !== MATERIAL.WATER && m !== MATERIAL.LAVA && m !== MATERIAL.FOLIAGE &&
      Math.abs(toMc(h) - y) <= 1;
    if (match(topS[k], top[k], topM ? topM[k] : 0)) return true;
    if (layersF32 && layersS) {
      for (let l = 1; l < storedLayers; l++) {
        const idx = l * n + k;
        if (match(layersS[idx], layersF32[idx], layersM ? layersM[idx] : 0)) return true;
      }
    }
    return false;
  };

  const walkwayBlocks = (i, j, y, surfaceKind, mat, wx, wz, elevated) => {
    if (surfaceKind !== SURFACE.STRUCTURE || !elevated) return null;
    if (mat !== MATERIAL.WOOD_TIMBER && !(isLimsa && mat === MATERIAL.MARBLE_QUARTZ)) return null;
    let named = null;
    const tile = walkwayTiles.get((j >> 4) * 65536 + (i >> 4));
    if (tile) {
      const x = originX + i + 0.5, z = originZ + j + 0.5;
      for (const st of tile) {
        if (x < st.min[0] - 0.5 || x > st.max[0] + 0.5 || z < st.min[2] - 0.5 || z > st.max[2] + 0.5) continue;
        if (y < toMc(st.min[1]) - 1 || y > toMc(st.max[1]) + 1) continue;
        if ((mat === MATERIAL.WOOD_TIMBER) || st.limsaBridge) { named = st; break; }
      }
    }
    if (mat !== MATERIAL.WOOD_TIMBER && !named) return null;

    // Do not restyle covered interior floors.
    const covered = (s, h) => s && s !== SURFACE.WATER && Number.isFinite(h) && toMc(h) > y && toMc(h) <= y + 4;
    const k = j * W + i;
    if (covered(topS[k], top[k])) return null;
    if (layersF32 && layersS) {
      for (let l = 1; l < storedLayers; l++) {
        const idx = l * n + k;
        if (covered(layersS[idx], layersF32[idx])) return null;
      }
    }

    const reach = (di, dj, limit) => {
      let d = 0;
      while (d < limit && hasWalkwaySurface(i + di * (d + 1), j + dj * (d + 1), y)) d++;
      return d;
    };
    let best = null;
    for (const alongX of [true, false]) {
      const cp = alongX ? reach(0, 1, 8) : reach(1, 0, 8);
      const cn = alongX ? reach(0, -1, 8) : reach(-1, 0, 8);
      const width = cp + cn + 1;
      if (width < 2 || width > 8) continue;
      const lp = alongX ? reach(1, 0, 4) : reach(0, 1, 4);
      const ln = alongX ? reach(-1, 0, 4) : reach(0, -1, 4);
      if (lp + ln + 1 < 5) continue;
      const score = lp + ln - width;
      if (!best || score > best.score) best = { alongX, edge: cp === 0 || cn === 0, score };
    }
    if (!best) return null;
    const along = best.alongX ? wx : wz;
    const joint = ((along % 4) + 4) % 4 === 0;
    const plank = pick(["minecraft:spruce_planks", "minecraft:oak_planks"], Math.floor(wx / 4), Math.floor(wz / 4), 13);
    return {
      surface: best.edge && joint ? "minecraft:iron_block" : plank,
      sub: best.edge && joint ? "minecraft:iron_block" : "minecraft:spruce_planks",
      deep: "minecraft:spruce_planks",
      thin: false,
    };
  };

  const counters = { solidBlocks: 0, waterColumns: 0, deckColumns: 0, multiLayerSlabs: 0, lightsPlaced: 0, wallSpansPlaced: 0, wallBlocksPlaced: 0, cliffFillColumns: 0 };

  const narrowSpanForWalkway = (i, j, gy, k) => {
    if (topS[k] !== SURFACE.STRUCTURE) return false;
    if (gM[k] !== MATERIAL.WOOD_TIMBER && !(isLimsa && gM[k] === MATERIAL.MARBLE_QUARTZ)) return false;
    // Only a ground-level column that is itself an elevated span qualifies.
    const ref = seaMc !== null ? seaMc : baseMc;
    return ref !== null && gy > ref + 3 && isNarrowBridgeOrArch(i, j, gy);
  };

  const groundBlocks = (k, i, j, wx, wz) => {
    const mat = gM[k];
    if (mat && mat !== MATERIAL.TERRAIN_DEFAULT) {
      const mb = materialToBlocks(mat, pal, isLimsa, wx, wz);
      if (mb) return { surface: mb.surface, sub: mb.sub, deep: mb.deep, steepWall: isLimsa ? LIMSA_CITY.wall : pal.cliff };
    }
    const s = topS[k];
    const gy = gY[k];
    const steep = slope[k] >= 2;
    const nearSea = seaMc !== null && gy <= seaMc + 2;
    const underSea = seaMc !== null && gy < seaMc;
    if (isLimsa) {
      if (s === SURFACE.STRUCTURE) {
        return { surface: pick(LIMSA_CITY.deck, wx, wz, 3), sub: "minecraft:calcite", deep: "minecraft:diorite", steepWall: LIMSA_CITY.wall };
      }
      if (underSea) return { surface: pal.bed, sub: pal.bed, deep: "minecraft:diorite", steepWall: LIMSA_CITY.wall };
      if (steep) { const c = patchPick(LIMSA_CITY.wall, wx, wz, 5); return { surface: c, sub: c, deep: "minecraft:diorite", steepWall: LIMSA_CITY.wall }; }
      if (nearSea) return { surface: "minecraft:sand", sub: "minecraft:sandstone", deep: "minecraft:diorite", steepWall: LIMSA_CITY.wall };
      if (seaMc !== null && gy <= seaMc + dockMaxAboveSea) {
        return { surface: pick(LIMSA_CITY.plank, Math.floor(wx / 4), Math.floor(wz / 4), 6), sub: "minecraft:calcite", deep: "minecraft:diorite", steepWall: LIMSA_CITY.wall };
      }
      return { surface: "minecraft:grass_block", sub: "minecraft:calcite", deep: "minecraft:diorite", steepWall: LIMSA_CITY.wall };
    }
    if (s === SURFACE.STRUCTURE && dY[k] === NO_DECK && topS[k] === SURFACE.STRUCTURE && kind[k] !== 3) {
      return { surface: pal.struct, sub: pal.struct, deep: pal.deep, steepWall: pal.cliff };
    }
    if (underSea) return { surface: pal.bed, sub: pal.bed, deep: pal.deep, steepWall: pal.cliff };
    if (steep) { const c = patchPick(pal.cliff, wx, wz, 5); return { surface: c, sub: c, deep: pal.deep, steepWall: pal.cliff }; }
    if (nearSea) return { surface: pal.shore, sub: pal.shoreSub, deep: pal.deep, steepWall: pal.cliff };
    return { surface: pal.top, sub: pal.sub, deep: pal.deep, steepWall: pal.cliff };
  };

  const layerBlock = (surfaceKind, mat, wx, wz) => {
    if (mat && mat !== MATERIAL.TERRAIN_DEFAULT) {
      const mb = materialToBlocks(mat, pal, isLimsa, wx, wz);
      if (mb) return mb;
    }
    if (isLimsa) {
      if (surfaceKind === SURFACE.STRUCTURE) {
        const b = hash2(Math.floor(wx / 3), Math.floor(wz / 3), 9) < 0.12 ? pick(LIMSA_CITY.trim, wx, wz, 4) : pick(LIMSA_CITY.deck, wx, wz, 3);
        return { surface: b, sub: "minecraft:calcite", deep: "minecraft:diorite", thin: false };
      }
      const p = pick(LIMSA_CITY.plank, Math.floor(wx / 4), Math.floor(wz / 4), 6);
      return { surface: p, sub: p, deep: "minecraft:diorite", thin: false };
    }
    const b = surfaceKind === SURFACE.STRUCTURE ? pal.struct : pal.top;
    return { surface: b, sub: pal.sub, deep: pal.deep, thin: false };
  };

  // World ranges
  const minWz = wOz + originZ, maxWz = wOz + originZ + D - 1;
  const minCz = Math.floor(minWz / 16), maxCz = Math.floor(maxWz / 16);
  let chunksWritten = 0, subChunksWritten = 0, columnsFilled = 0;

  for (let cz = minCz; cz <= maxCz; cz++) {
    const strip = new Map();
    const wzStart = Math.max(minWz, cz * 16), wzEnd = Math.min(maxWz, cz * 16 + 15);
    for (let wz = wzStart; wz <= wzEnd; wz++) {
      const j = wz - minWz;
      const lz = wz & 15;
      for (let i = 0; i < W; i++) {
        const k = j * W + i;
        const kd = kind[k];
        if (!kd) continue;
        const wx = wOx + originX + i;
        const cx = Math.floor(wx / 16), lx = wx - cx * 16;
        let chunkObj = strip.get(cx);
        if (!chunkObj) { chunkObj = { subChunks: new Map(), heightmap: new Uint16Array(256) }; strip.set(cx, chunkObj); }
        const put = (y, b) => { setBlockInChunk(chunkObj, lx, y, lz, b, minY, maxY, stats); counters.solidBlocks++; };
        const before = counters.solidBlocks;

        if (kd === 4 || kd === 2) {
          const baseBed = kd === 2 ? gY[k] : seaMc - seabedDepth;
          const bed = Math.max(minY + 4, Math.min(seaMc - 2, baseBed + seabedRelief(wx, wz)));
          const waterTop = (kd === 2 && topS[k] === SURFACE.WATER && dY[k] !== NO_DECK) ? dY[k] : seaMc;
          put(bed, pal.bed);
          if (solidTerrain) {
            const subBedFloor = Math.max(minY, Math.min(baseMc, bed - 3));
            for (let y = Math.max(subBedFloor, bed - 4); y < bed; y++) {
              put(y, pal.bed === "minecraft:sand" ? "minecraft:sandstone" : pal.deep);
            }
          }
          for (let y = bed + 1; y <= waterTop; y++) put(y, "minecraft:water");
          counters.waterColumns++;
        } else {
          const gy = gY[k];
          const groundWalkway = narrowSpanForWalkway(i, j, gy, k)
            ? walkwayBlocks(i, j, gy, topS[k], gM[k], wx, wz, true) : null;
          const gb = groundWalkway
            ? { ...groundWalkway, steepWall: isLimsa ? LIMSA_CITY.wall : pal.cliff }
            : groundBlocks(k, i, j, wx, wz);
          let lowestNb = gy;
          let touchesWater = false;
          for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
            if (!di && !dj) continue;
            const ii = i + di, jj = j + dj;
            if (ii < 0 || jj < 0 || ii >= W || jj >= D) continue;
            const kk = jj * W + ii;
            if (isGround(kk)) { if (gY[kk] < lowestNb) lowestNb = gY[kk]; }
            else if (kind[kk] === 2 || kind[kk] === 4) touchesWater = true;
          }
          if (seaMc !== null && gy <= seaMc + 1 && touchesWater) lowestNb = Math.min(lowestNb, seaMc - seabedDepth);
          put(gy, gb.surface);
          const seaRef = seaMc !== null ? seaMc : baseMc;
          const cliffTargetFloor = seaMc !== null ? (seaMc - seabedDepth) : baseMc;
          const lowestMat = gM[k];
          const cliffEligible = CLIFF_FILL_MATERIALS.has(lowestMat) || (lowestMat === MATERIAL.FOLIAGE && isFoliageOnCliff(i, j, gy));
          const narrowSpan = solidTerrain && kd === 1 && topS[k] === SURFACE.STRUCTURE && seaRef !== null && gy > seaRef + 3 && isNarrowBridgeOrArch(i, j, gy);
          let bottom;
          let deepCliffFill = false;
          if (narrowSpan) {
            // Preserve open headroom under narrow bridges, docks, and arches
            bottom = Math.max(minY, gy - 2);
          } else if (solidTerrain) {
            bottom = Math.max(baseMc, gy - maxSolidDepth);
            bottom = Math.min(bottom, lowestNb - 1);
            if (cliffEligible && cliffTargetFloor !== null && seaRef !== null && gy > seaRef + 2 && bottom > cliffTargetFloor) {
              bottom = cliffTargetFloor;
              deepCliffFill = true;
              counters.cliffFillColumns++;
            }
            bottom = Math.max(minY, Math.min(bottom, gy - 2));
          } else bottom = gy - 2;
          const cliffFace = slope[k] >= 2;
          for (let y = gy - 1; y >= bottom; y--) {
            let b;
            if (deepCliffFill && y < gy - 3) b = hash2(wx + y, wz - y, 8) < 0.7 ? "minecraft:diorite" : "minecraft:calcite";
            else if (cliffFace || lowestNb < gy - 1) b = y >= gy - 3 ? gb.sub : (isLimsa ? (hash2(wx + y, wz - y, 8) < 0.7 ? "minecraft:diorite" : "minecraft:calcite") : gb.deep);
            else b = y >= gy - 3 ? gb.sub : gb.deep;
            put(y, b);
          }
          if (kd === 3 && seaMc !== null) {
            for (let y = gy + 1; y <= seaMc; y++) put(y, "minecraft:water");
            counters.waterColumns++;
          }

          if (hasMultiLayers) {
            // Materialize all upper layers (storedLayers-1 down to 0) above the foundation ground,
            // preserving hollow multi-story interiors, ship decks, sails, roofs, and bridges.
            let prevY = gy;
            for (let l = storedLayers - 1; l >= 0; l--) {
              const idx = l * n + k;
              const ls = l === 0 ? topS[k] : layersS[idx];
              if (!ls) continue;
              const lyRaw = l === 0 ? top[k] : layersF32[idx];
              if (Number.isNaN(lyRaw) || lyRaw < clipMin || lyRaw > clipMax) continue;
              const ly = toMc(lyRaw);
              if (ly <= prevY + 1) continue; // same surface or already solid ground
              const lMat = l === 0 ? (topM ? topM[k] : 0) : (layersM ? layersM[idx] : 0);
              const gap = ly - prevY;
              const lb = walkwayBlocks(i, j, ly, ls, lMat, wx, wz, gap >= 3) || layerBlock(ls, lMat, wx, wz);
              put(ly, lb.surface);
              if (!lb.thin && !THIN_MATERIALS.has(lMat)) {
                if (gap >= 5) {
                  put(ly - 1, lb.sub);
                  if (gap >= 7) put(ly - 2, lb.deep);
                }
              }
              prevY = ly;
              counters.multiLayerSlabs++;
            }
          } else if (dY[k] !== NO_DECK) {
            const dy = dY[k];
            const lb = walkwayBlocks(i, j, dy, dS[k], dM[k], wx, wz, dy - gy >= 3) || layerBlock(dS[k], dM[k], wx, wz);
            put(dy, lb.surface);
            if (!lb.thin) {
              put(dy - 1, lb.sub);
              put(dy - 2, lb.deep);
            }
            counters.deckColumns++;
          }
        }
        if (counters.solidBlocks > before) columnsFilled++;
        const scs = chunkObj.subChunks;
        let topY = null;
        for (const [sy, sc] of scs) {
          for (let y = 15; y >= 0; y--) { if (sc.blocks[(lx << 8) | (lz << 4) | y] !== 0) { const wy = sy * 16 + y; if (topY === null || wy > topY) topY = wy; break; } }
        }
        if (topY !== null) chunkObj.heightmap[(lz << 4) | lx] = Math.max(0, Math.min(sectionCount * 16 - 1, topY - minY + 1));
      }
    }

    // Place vertical wall spans from walls.bin.gz (before lights so lights still place in air,
    // and only along wall perimeter cells so interior air cavities remain open)
    const stripWalls = wallsByCz.get(cz);
    if (stripWalls) {
      for (let sIdx = 0; sIdx < stripWalls.length; sIdx++) {
        const idx = stripWalls[sIdx];
        const yMinRaw = walls.yMin[idx];
        const yMaxRaw = walls.yMax[idx];
        if (yMaxRaw < clipMin || yMinRaw > clipMax) continue;
        const y0 = Math.max(minY, toMc(Math.max(clipMin, yMinRaw)));
        const y1 = Math.min(maxY - 1, toMc(Math.min(clipMax, yMaxRaw)));
        if (y1 < y0) continue;
        const wx = wOx + originX + walls.i[idx];
        const wz = wOz + originZ + walls.j[idx];
        const cx = Math.floor(wx / 16);
        const lx = wx - cx * 16;
        const lz = wz & 15;
        let chunkObj = strip.get(cx);
        if (!chunkObj) { chunkObj = { subChunks: new Map(), heightmap: new Uint16Array(256) }; strip.set(cx, chunkObj); }
        const mat = walls.mat[idx];
        const mb = materialToBlocks(mat, pal, isLimsa, wx, wz);
        const block = mb ? mb.surface : (isLimsa ? patchPick(LIMSA_CITY.wall, wx, wz, 11) : pal.struct);
        for (let y = y0; y <= y1; y++) {
          setBlockInChunk(chunkObj, lx, y, lz, block, minY, maxY, stats);
          counters.wallBlocksPlaced++;
        }
        const hmIdx = (lz << 4) | lx;
        const hmVal = Math.max(0, Math.min(sectionCount * 16 - 1, y1 - minY + 1));
        if (hmVal > chunkObj.heightmap[hmIdx]) chunkObj.heightmap[hmIdx] = hmVal;
        counters.wallSpansPlaced++;
      }
    }

    // Place LGB/SGB lights belonging to this chunk-Z strip into air cells only
    const stripLights = lightsByCz.get(cz);
    if (stripLights) {
      for (const lt of stripLights) {
        const cx = Math.floor(lt.wx / 16);
        const chunkObj = strip.get(cx);
        if (!chunkObj) continue;
        const lx = lt.wx - cx * 16;
        const lz = lt.wz & 15;
        for (const dy of [0, 1, -1]) {
          const wy = lt.wy + dy;
          if (wy < minY || wy >= maxY) continue;
          if (getBlockInChunk(chunkObj, lx, wy, lz, minY, maxY) === 0) {
            let block = lt.block;
            if (block === "minecraft:torch") {
              // Torches need a solid floor; unsupported or ceiling lights become lit lamps.
              const below = wy - 1;
              let support = "minecraft:air";
              if (below >= minY) {
                const sc = chunkObj.subChunks.get(below >> 4);
                if (sc) support = sc.palette[sc.blocks[(lx << 8) | (lz << 4) | (below & 15)]];
              }
              if (["minecraft:air", "minecraft:water", "minecraft:lava", "minecraft:torch",
                   "minecraft:glass", "minecraft:oak_leaves"].includes(support)) {
                block = "minecraft:lit_redstone_lamp";
              }
            }
            setBlockInChunk(chunkObj, lx, wy, lz, block, minY, maxY, stats);
            counters.lightsPlaced++;
            break;
          }
        }
      }
    }

    for (const [cx, chunkObj] of strip.entries()) {
      if (chunkObj.subChunks.size === 0) continue;
      if (onChunk) {
        onChunk(cx, cz, chunkObj.subChunks);
        for (const sc of chunkObj.subChunks.values()) if (sc.nonAir > 0) subChunksWritten++;
        chunksWritten++;
        continue;
      }
      dbWriter.put(encodeChunkKey(cx, cz, dimId, CHUNK_TAG.Version), VERSION_40_BUF);
      dbWriter.put(encodeChunkKey(cx, cz, dimId, CHUNK_TAG.Data3D), encodeData3D(chunkObj.heightmap, pal.biome, sectionCount));
      for (const [sy, sc] of chunkObj.subChunks.entries()) {
        if (sc.nonAir === 0) continue;
        dbWriter.put(encodeChunkKey(cx, cz, dimId, CHUNK_TAG.SubChunkPrefix, sy), encodeSubChunkV9(sy, sc.blocks, sc.palette));
        subChunksWritten++;
      }
      dbWriter.put(encodeChunkKey(cx, cz, dimId, CHUNK_TAG.FinalizedState), FINALIZED_STATE_DONE_BUF);
      chunksWritten++;
    }
  }

  return {
    territoryId: zone.territoryId,
    placeName: zone.placeName,
    chunksWritten,
    subChunksWritten,
    columnsFilled,
    sea: sea ? { ...sea, seaMc } : null,
    baseMc,
    skyPlates: sky.plates.map((p) => ({ floatingFraction: p.floatingFraction, cells: p.cells, height: p.height, fill: p.fill, bbox: p.bbox })),
    skyPlateCellsRemoved: sky.removedCells || 0,
    waterColumns: counters.waterColumns,
    deckColumns: counters.deckColumns,
    multiLayerSlabs: counters.multiLayerSlabs,
    lightsPlaced: counters.lightsPlaced,
    wallSpansPlaced: counters.wallSpansPlaced,
    wallBlocksPlaced: counters.wallBlocksPlaced,
    cliffFillColumns: counters.cliffFillColumns,
    blocks: stats,
  };
}
