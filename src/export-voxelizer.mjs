// Streaming multi-layer FFXIV export voxelizer for Bedrock LevelDB (.mcworld) — v2.
//
// v2 fixes (from the first in-game walkthrough of the Limsa cluster):
//   - solid terrain: every ground column is filled down to a per-zone base floor, with solid
//     cliff skirts down to the lowest 8-neighbour, so hills/cliffs never show sky through them.
//   - multi-layer decks/bridges/overhangs stay thin slabs (3 blocks) when they float well above
//     the ground layer below; stacked ground layers are filled solid between.
//   - ocean: FFXIV sea is usually a flat collision plane (no water class). The sea level is
//     detected per zone (water-class median, or a dominant flat plane within +-6 yalms of 0),
//     sea-plane cells become water, seabed columns get water above them, and optionally every
//     empty column in the zone's filled extent is flooded up to sea level over a seabed floor.
//   - slope-aware, region-aware palettes (La Noscea / Limsa salt-limestone cliffs = calcite/diorite).
//   - sky-plate filter: large, flat, disc-like collision plates floating high above the surfaces
//     beneath them (e.g. the Limsa Y=76 disc) are removed from the top layer; objects standing on
//     the plate go with it, and surfaces hidden beneath are restored from the stored lower layer.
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

function getOrCreateSubChunk(chunkObj, sy) {
  let sc = chunkObj.subChunks.get(sy);
  if (!sc) {
    sc = { blocks: new Uint16Array(4096), palette: ["minecraft:air"], paletteMap: new Map([["minecraft:air", 0]]), nonAir: 0 };
    chunkObj.subChunks.set(sy, sc);
  }
  return sc;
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
function toF32(b) { return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); }

/** Load a zone's export rasters into memory (one zone at a time). */
export function loadZoneRasters(zdir) {
  const hm = JSON.parse(fs.readFileSync(path.join(zdir, "heightmap.json"), "utf8"));
  const n = hm.width * hm.depth;
  const top = toF32(readGz(path.join(zdir, hm.file))).slice();
  const topS = new Uint8Array(readGz(path.join(zdir, hm.surfaceFile)));
  let low = null, lowS = null, stored = 1;
  if (hm.layersFile && fs.existsSync(path.join(zdir, hm.layersFile))) {
    const lf = toF32(readGz(path.join(zdir, hm.layersFile)));
    stored = Math.floor(lf.length / n);
    if (stored >= 2) {
      low = lf.slice(n, 2 * n);
      lowS = new Uint8Array(readGz(path.join(zdir, hm.layersSurfaceFile))).slice(n, 2 * n);
    }
  }
  return { hm, width: hm.width, depth: hm.depth, n, top, topS, low, lowS, storedLayers: stored };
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
    // Ocean/sea surfaces sit near Y=0 in FFXIV; water-class medians far from 0 are highland lakes,
    // rivers or misclassified surfaces and must not drive ocean flooding.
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
  // Flatness check: plane cells whose 4 neighbours are also plane cells.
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
 * Sky-plate filter. Finds connected components (4-neighbour, 8-neighbour tolerance for joins)
 * of exactly-flat cells that float > minGap above a stored lower surface, and marks disc-like
 * plates (large, compact, roundish or very flat & high) for removal.
 */
export function findSkyPlates(r, { minCells = 1500, maxCells = 60000, minGap = 12, seaY = null, minAboveSea = 30 } = {}) {
  const { top, topS, low, lowS, n, width: W, depth: D } = r;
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
    // Grow across connected cells at the same exact height that lack a stored lower layer
    // (still the same flat plate, just nothing recorded beneath them).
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
          if (lowS[kk] && !Number.isNaN(low[kk]) && top[kk] - low[kk] >= minGap) continue; // belongs to another candidate component
          inC[kk] = 1;
          c.cells.push(kk);
          grow.push(kk);
        }
      }
    }
    if (c.cells.length > maxCells) continue; // huge flat expanses are real ground, not sky plates
    let imin = W, imax = -1, jmin = D, jmax = -1;
    for (const k of c.cells) { const i = k % W, j = (k - i) / W; if (i < imin) imin = i; if (i > imax) imax = i; if (j < jmin) jmin = j; if (j > jmax) jmax = j; }
    const bw = imax - imin + 1, bh = jmax - jmin + 1;
    const fill = c.cells.length / (bw * bh);
    const aspect = Math.max(bw, bh) / Math.min(bw, bh);
    // Disc-like: compact bounding box, roughly round aspect, fill between ~0.45 and ~0.9 (a circle fills pi/4=0.785).
    const discLike = fill >= 0.45 && fill <= 0.92 && aspect <= 1.35 && Math.min(bw, bh) >= 24;
    if (!discLike) continue;
    // Floating check: most cells on the plate's outer boundary must be void or differ from the plate
    // height by > 8 (a real flat plaza/plateau continues into its surroundings at the same height).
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
    // High in the sky: coastal platforms, piers and decks sit close to sea level; sky plates float far above it.
    const ref = seaY !== null ? seaY : 0;
    if (c.h < ref + minAboveSea) continue;
    for (const k of c.cells) remove[k] = 1;
    plates.push({ floatingFraction: +floatingFraction.toFixed(2), cells: c.cells.length, height: +c.h.toFixed(2), bbox: { i: [imin, imax], j: [jmin, jmax] }, fill: +fill.toFixed(2), imin, imax, jmin, jmax });
  }
  if (!plates.length) return { remove: null, plates: [] };

  // Objects standing on a plate (their stored lower layer is the plate itself) are removed too;
  // surfaces hidden beneath are restored from the stored lower layer where it is below the plate.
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
          if (lowS[k] && low[k] < p.height - 1) { top[k] = low[k]; topS[k] = lowS[k]; lowS[k] = 0; restored++; }
          else { topS[k] = 0; holes++; }
          remove[k] = 2;
          continue;
        }
        if (top[k] > p.height + 0.5 && lowS[k] && Math.abs(low[k] - p.height) <= 0.05) {
          // standing on the plate? require the plate nearby
          let near = false;
          for (let dj = -3; dj <= 3 && !near; dj++) for (let di = -3; di <= 3; di++) {
            const ii = i + di, jj = j + dj;
            if (ii < 0 || jj < 0 || ii >= W || jj >= D) continue;
            if (plateAt(jj * W + ii)) { near = true; break; }
          }
          if (near) { topS[k] = 0; remove[k] = 3; droppedObjects++; }
        }
      }
    }
    // Fill holes left where the surface below the object was not stored: nearest restored neighbour.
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
          if (best !== null) { top[k] = top[best]; topS[k] = topS[best]; remove[k] = 4; changed++; restored++; }
        }
      }
      if (!changed) break;
    }
  }
  // Surfaces whose stored lower layer is the plate itself (e.g. roofs sitting on the plate, or the
  // plate hidden beneath a roof) would otherwise survive as decks/ground at plate height. Lower them
  // onto the nearest restored surface below the plate.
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
  seabedDepth = 8,
  baseDepthBelowSea = 16,
  maxSolidDepth = 64,
  deckGap = 6,
  dockMaxAboveSea = 10,
} = {}) {
  const zdir = path.join(exportDir, zone.folder);
  const r = loadZoneRasters(zdir);
  const { width: W, depth: D, n, top, topS, low, lowS } = r;
  const originX = r.hm.originX, originZ = r.hm.originZ;

  const coastal = COASTAL_REGIONS.has(zone.region) || LIMSA_CITY_ZONES.has(zone.territoryId) || zone.territoryId === 136;
  const sea = fillOcean ? detectSeaLevel(r, { allowPlane: coastal }) : null;
  const seaY = sea ? sea.seaY : null;
  const sky = skyPlateFilter ? findSkyPlates(r, { seaY }) : { plates: [] };

  const pal = getRegionPalette(zone.region, zone.dimension);
  const isLimsa = LIMSA_CITY_ZONES.has(zone.territoryId);
  const clipMin = zone.bedrockClipMinY, clipMax = zone.bedrockClipMaxY;
  const yOff = zone.bedrockYOffset;
  const wOx = zone.worldOriginX, wOz = zone.worldOriginZ;
  const toMc = (y) => Math.round(y + yOff);
  const seaMc = seaY !== null ? toMc(seaY) : null;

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
  const dY = new Int32Array(n);   // deck MC y (upper floating layer), INT_MIN if none
  const dS = new Uint8Array(n);
  const slope = new Float32Array(n);
  const NO_DECK = -32768;
  let minGroundMc = Infinity;
  for (let j = 0; j < D; j++) {
    for (let i = 0; i < W; i++) {
      const k = j * W + i;
      dY[k] = NO_DECK;
      const s = topS[k];
      const inExtent = i >= fi0 && i <= fi1 && j >= fj0 && j <= fj1;
      if (!s || Number.isNaN(top[k]) || top[k] < clipMin || top[k] > clipMax) {
        if (doFlood && inExtent && (!s || Number.isNaN(top[k]))) kind[k] = 4;
        continue;
      }
      const y = top[k];
      const hasLow = low && lowS[k] && !Number.isNaN(low[k]) && low[k] >= clipMin && low[k] <= clipMax && y - low[k] >= 2;
      if (seaY !== null && Math.abs(y - seaY) <= 0.05 && s !== SURFACE.STRUCTURE) {
        kind[k] = 2;
        // sea plane with real ground below (rare) -> seabed from lower layer
        gY[k] = hasLow && low[k] < seaY - 1 ? toMc(low[k]) : seaMc - seabedDepth;
        if (gY[k] < minGroundMc) minGroundMc = gY[k];
        continue;
      }
      if (s === SURFACE.WATER) {
        kind[k] = 2;
        gY[k] = hasLow ? toMc(low[k]) : toMc(y) - seabedDepth;
        dY[k] = toMc(y); // water surface height stored here
        if (gY[k] < minGroundMc) minGroundMc = gY[k];
        continue;
      }
      if (seaY !== null && y < seaY - 0.05) {
        kind[k] = 3;
        gY[k] = toMc(y);
        if (hasLow && y - low[k] >= deckGap && low[k] < seaY) { /* keep seabed as top */ }
        if (gY[k] < minGroundMc) minGroundMc = gY[k];
        continue;
      }
      kind[k] = 1;
      // Low piers / quays standing over the sea plane (lower layer at sea level, top within
      // dockMaxAboveSea of it) are solid wharves, not floating decks: keep the top as ground.
      const pierOverSea = seaY !== null && low[k] <= seaY + 0.5 && y <= seaY + dockMaxAboveSea;
      if (hasLow && y - low[k] >= deckGap && !pierOverSea) {
        // top is a floating deck/bridge/overhang; ground is the lower layer
        dY[k] = toMc(y); dS[k] = s;
        gY[k] = toMc(low[k]);
      } else {
        gY[k] = toMc(y);
        if (hasLow) { dY[k] = NO_DECK; }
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

  const stats = {};
  const counters = { solidBlocks: 0, waterColumns: 0, deckColumns: 0 };

  const groundBlocks = (k, i, j, wx, wz) => {
    // returns { surface, sub, deep } block names for a ground column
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
        // low quays / wharves / fisher docks a few blocks above the sea: timber decking over stone
        return { surface: pick(LIMSA_CITY.plank, Math.floor(wx / 4), Math.floor(wz / 4), 6), sub: "minecraft:calcite", deep: "minecraft:diorite", steepWall: LIMSA_CITY.wall };
      }
      // gentle city terrain / plazas: pale limestone with grass on open hillocks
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

  const deckBlock = (k, wx, wz) => {
    if (isLimsa) {
      if (dS[k] === SURFACE.STRUCTURE) return hash2(Math.floor(wx / 3), Math.floor(wz / 3), 9) < 0.12 ? pick(LIMSA_CITY.trim, wx, wz, 4) : pick(LIMSA_CITY.deck, wx, wz, 3);
      return pick(LIMSA_CITY.plank, Math.floor(wx / 4), Math.floor(wz / 4), 6);
    }
    return dS[k] === SURFACE.STRUCTURE ? pal.struct : pal.top;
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
          const bed = kd === 2 ? gY[k] : seaMc - seabedDepth;
          const waterTop = kd === 2 && topS[k] === SURFACE.WATER ? dY[k] : seaMc;
          put(bed, pal.bed);
          if (solidTerrain) for (let y = Math.max(baseMc, bed - 3); y < bed; y++) put(y, pal.bed === "minecraft:sand" ? "minecraft:sandstone" : pal.deep);
          for (let y = bed + 1; y <= waterTop; y++) put(y, "minecraft:water");
          counters.waterColumns++;
        } else {
          const gy = gY[k];
          const gb = groundBlocks(k, i, j, wx, wz);
          // lowest neighbour ground (for cliff skirts) & water adjacency
          let lowestNb = gy;
          let touchesWater = false;
          for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
            if (!di && !dj) continue;
            const ii = i + di, jj = j + dj;
            if (ii < 0 || jj < 0 || ii >= W || jj >= D) continue;
            const kk = jj * W + ii;
            if (isGround(kk)) { if (gY[kk] < lowestNb) lowestNb = gY[kk]; }
            else if (kind[kk] === 2 || kind[kk] === 4) touchesWater = true;
            else if (doFlood && kind[kk] === 0) { /* outside extent */ }
          }
          if (seaMc !== null && gy <= seaMc + 1 && touchesWater) lowestNb = Math.min(lowestNb, seaMc - seabedDepth);
          put(gy, gb.surface);
          let bottom;
          if (solidTerrain) {
            bottom = Math.max(baseMc, gy - maxSolidDepth);
            // always reach the lowest neighbour so cliff faces are closed
            bottom = Math.min(bottom, lowestNb - 1);
            bottom = Math.max(minY, Math.min(bottom, gy - 2));
          } else bottom = gy - 2;
          const cliffFace = slope[k] >= 2;
          for (let y = gy - 1; y >= bottom; y--) {
            let b;
            if (cliffFace || lowestNb < gy - 1) b = y >= gy - 3 ? gb.sub : (isLimsa ? (hash2(wx + y, wz - y, 8) < 0.7 ? "minecraft:diorite" : "minecraft:calcite") : gb.deep);
            else b = y >= gy - 3 ? gb.sub : gb.deep;
            put(y, b);
          }
          // seabed columns: water above up to sea level
          if (kd === 3 && seaMc !== null) {
            for (let y = gy + 1; y <= seaMc; y++) put(y, "minecraft:water");
            counters.waterColumns++;
          }
          // floating deck / bridge / upper layer: thin slab
          if (dY[k] !== NO_DECK) {
            const dy = dY[k];
            const db = deckBlock(k, wx, wz);
            put(dy, db);
            put(dy - 1, isLimsa && dS[k] !== SURFACE.STRUCTURE ? db : (isLimsa ? "minecraft:calcite" : pal.sub));
            put(dy - 2, isLimsa ? "minecraft:diorite" : pal.deep);
            counters.deckColumns++;
          } else if (low && lowS[k] && topS[k] && dY[k] === NO_DECK) {
            // stacked layers closer than deckGap: fill solid between lower and ground if lower is below
            const ly = toMc(low[k]);
            if (ly < gy - 2 && gy - ly < deckGap) { /* already solid */ }
          }
        }
        if (counters.solidBlocks > before) columnsFilled++;
        // heightmap
        const scs = chunkObj.subChunks;
        let topY = null;
        for (const [sy, sc] of scs) {
          for (let y = 15; y >= 0; y--) { if (sc.blocks[(lx << 8) | (lz << 4) | y] !== 0) { const wy = sy * 16 + y; if (topY === null || wy > topY) topY = wy; break; } }
        }
        if (topY !== null) chunkObj.heightmap[(lz << 4) | lx] = Math.max(0, Math.min(sectionCount * 16 - 1, topY - minY + 1));
      }
    }

    for (const [cx, chunkObj] of strip.entries()) {
      if (chunkObj.subChunks.size === 0) continue;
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
    blocks: stats,
  };
}
