// Streaming multi-layer FFXIV export voxelizer for Bedrock LevelDB (.mcworld).
// Reads heightmap.f32.gz, surface.u8.gz, layers.f32.gz, layers-surface.u8.gz, layer-count.u8.gz,
// and structures.json, processing one 16-block Z chunk-strip at a time to keep RAM low.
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

// Region-themed Bedrock block palettes (all valid Bedrock 1.21/1.26 identifiers)
const REGION_PALETTES = {
  "La Noscea":          { top: "minecraft:grass_block", sub: "minecraft:dirt", deep: "minecraft:calcite", struct: "minecraft:smooth_quartz", accent: "minecraft:stone_bricks", bed: "minecraft:sand", biome: 1 },
  "Thanalan":           { top: "minecraft:sand", sub: "minecraft:sandstone", deep: "minecraft:terracotta", struct: "minecraft:smooth_sandstone", accent: "minecraft:chiseled_sandstone", bed: "minecraft:sand", biome: 2 },
  "The Black Shroud":   { top: "minecraft:grass_block", sub: "minecraft:moss_block", deep: "minecraft:stone", struct: "minecraft:oak_planks", accent: "minecraft:mossy_stone_bricks", bed: "minecraft:gravel", biome: 4 },
  "Coerthas":           { top: "minecraft:snow_block", sub: "minecraft:stone", deep: "minecraft:deepslate", struct: "minecraft:stone_bricks", accent: "minecraft:deepslate_bricks", bed: "minecraft:packed_ice", biome: 12 },
  "Dravania":           { top: "minecraft:grass_block", sub: "minecraft:coarse_dirt", deep: "minecraft:andesite", struct: "minecraft:stone_bricks", accent: "minecraft:polished_andesite", bed: "minecraft:gravel", biome: 3 },
  "Abalathia's Spine":  { top: "minecraft:grass_block", sub: "minecraft:dirt", deep: "minecraft:stone", struct: "minecraft:quartz_bricks", accent: "minecraft:smooth_stone", bed: "minecraft:gravel", biome: 3 },
  "Gyr Abania":         { top: "minecraft:red_sand", sub: "minecraft:terracotta", deep: "minecraft:red_sandstone", struct: "minecraft:cut_sandstone", accent: "minecraft:stone_bricks", bed: "minecraft:sand", biome: 37 },
  "Othard":             { top: "minecraft:grass_block", sub: "minecraft:dirt", deep: "minecraft:stone", struct: "minecraft:dark_oak_planks", accent: "minecraft:polished_andesite", bed: "minecraft:sand", biome: 1 },
  "Hingashi":           { top: "minecraft:grass_block", sub: "minecraft:dirt", deep: "minecraft:stone", struct: "minecraft:dark_oak_planks", accent: "minecraft:quartz_block", bed: "minecraft:sand", biome: 1 },
  "Ilsabard":           { top: "minecraft:snow_block", sub: "minecraft:gravel", deep: "minecraft:deepslate", struct: "minecraft:deepslate_bricks", accent: "minecraft:polished_deepslate", bed: "minecraft:gravel", biome: 12 },
  "The Northern Empty": { top: "minecraft:grass_block", sub: "minecraft:dirt", deep: "minecraft:calcite", struct: "minecraft:quartz_bricks", accent: "minecraft:smooth_quartz", bed: "minecraft:sand", biome: 1 },
  "Mor Dhona":          { top: "minecraft:stone", sub: "minecraft:deepslate", deep: "minecraft:obsidian", struct: "minecraft:amethyst_block", accent: "minecraft:stone_bricks", bed: "minecraft:gravel", biome: 3 },
  "Norvrandt":          { top: "minecraft:grass_block", sub: "minecraft:dirt", deep: "minecraft:diorite", struct: "minecraft:quartz_bricks", accent: "minecraft:amethyst_block", bed: "minecraft:sand", biome: 1 },
  "Yok Tural":          { top: "minecraft:grass_block", sub: "minecraft:dirt", deep: "minecraft:terracotta", struct: "minecraft:cut_sandstone", accent: "minecraft:jungle_planks", bed: "minecraft:sand", biome: 21 },
  "Xak Tural":          { top: "minecraft:red_sand", sub: "minecraft:terracotta", deep: "minecraft:deepslate", struct: "minecraft:polished_blackstone_bricks", accent: "minecraft:smooth_sandstone", bed: "minecraft:red_sand", biome: 37 },
  "The Sea of Stars":   { top: "minecraft:end_stone", sub: "minecraft:calcite", deep: "minecraft:deepslate", struct: "minecraft:quartz_pillar", accent: "minecraft:sea_lantern", bed: "minecraft:end_stone", biome: 9 },
  "The World Unsundered": { top: "minecraft:grass_block", sub: "minecraft:calcite", deep: "minecraft:quartz_block", struct: "minecraft:smooth_quartz", accent: "minecraft:quartz_pillar", bed: "minecraft:sand", biome: 1 },
  "Unlost World":       { top: "minecraft:grass_block", sub: "minecraft:quartz_block", deep: "minecraft:deepslate", struct: "minecraft:gold_block", accent: "minecraft:smooth_quartz", bed: "minecraft:sand", biome: 1 },
};

const DEFAULT_PALETTE = {
  top: "minecraft:grass_block",
  sub: "minecraft:dirt",
  deep: "minecraft:stone",
  struct: "minecraft:stone_bricks",
  accent: "minecraft:polished_andesite",
  bed: "minecraft:sand",
  biome: 1,
};

export function getRegionPalette(regionName, dimensionId) {
  if (REGION_PALETTES[regionName]) return REGION_PALETTES[regionName];
  if (dimensionId === "etheirys:special") {
    return {
      top: "minecraft:blackstone",
      sub: "minecraft:basalt",
      deep: "minecraft:deepslate",
      struct: "minecraft:polished_blackstone_bricks",
      accent: "minecraft:gilded_blackstone",
      bed: "minecraft:gravel",
      biome: 1,
    };
  }
  return DEFAULT_PALETTE;
}

function getOrCreateSubChunk(chunkObj, sy) {
  let sc = chunkObj.subChunks.get(sy);
  if (!sc) {
    sc = {
      blocks: new Uint16Array(4096), // 0 = air
      palette: ["minecraft:air"],
      paletteMap: new Map([["minecraft:air", 0]]),
      nonAir: 0,
    };
    chunkObj.subChunks.set(sy, sc);
  }
  return sc;
}

function setBlockInChunk(chunkObj, lx, wy, lz, blockName, minY, maxY) {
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
  const idx = (lx << 8) | (lz << 4) | ly; // Bedrock XZY order
  if (sc.blocks[idx] === 0 && pIdx !== 0) sc.nonAir++;
  sc.blocks[idx] = pIdx;
}

/**
 * Voxelize a single placed zone from atlas_layout.json directly into a BedrockLevelDbWriter.
 * Streams one 16-block chunk-Z strip at a time to bound RAM usage.
 */
export function voxelizeZoneToBedrock(zone, exportDir, dbWriter, {
  dimId = null,
  minY = -512,
  maxY = 512,
  sectionCount = 64,
  includeStructures = true,
} = {}) {
  const zdir = path.join(exportDir, zone.folder);
  const hm = JSON.parse(fs.readFileSync(path.join(zdir, "heightmap.json"), "utf8"));
  const width = hm.width;
  const depth = hm.depth;
  const originX = hm.originX;
  const originZ = hm.originZ;
  const numLayers = hm.layers || 1;
  const totalCells = width * depth;

  const hmBuf = zlib.gunzipSync(fs.readFileSync(path.join(zdir, hm.file)));
  const sfBuf = zlib.gunzipSync(fs.readFileSync(path.join(zdir, hm.surfaceFile)));
  const f32 = new Float32Array(hmBuf.buffer, hmBuf.byteOffset, hmBuf.byteLength / 4);

  let layersF32 = null;
  let layersSf = null;
  let layerCount = null;
  if (numLayers > 1 && hm.layersFile && fs.existsSync(path.join(zdir, hm.layersFile))) {
    const lBuf = zlib.gunzipSync(fs.readFileSync(path.join(zdir, hm.layersFile)));
    layersF32 = new Float32Array(lBuf.buffer, lBuf.byteOffset, lBuf.byteLength / 4);
    layersSf = zlib.gunzipSync(fs.readFileSync(path.join(zdir, hm.layersSurfaceFile)));
    layerCount = zlib.gunzipSync(fs.readFileSync(path.join(zdir, hm.layerCountFile)));
  }

  // Optional compact structure accents grouped by chunkZ
  const structsByCz = new Map();
  if (includeStructures && fs.existsSync(path.join(zdir, "structures.json"))) {
    const sJson = JSON.parse(fs.readFileSync(path.join(zdir, "structures.json"), "utf8"));
    for (const s of sJson.structures || []) {
      if (!s.min || !s.max || (s.triangles || 0) < 40) continue;
      const dx = s.max[0] - s.min[0];
      const dy = s.max[1] - s.min[1];
      const dz = s.max[2] - s.min[2];
      // Only accent compact architectural landmarks (skip giant background shells)
      if (dx < 2 || dx > 24 || dz < 2 || dz > 24 || dy < 2 || dy > 28) continue;
      const wx = Math.round(zone.worldOriginX + (s.min[0] + s.max[0]) / 2);
      const wz = Math.round(zone.worldOriginZ + (s.min[2] + s.max[2]) / 2);
      const cz = wz >> 4;
      if (!structsByCz.has(cz)) structsByCz.set(cz, []);
      structsByCz.get(cz).push({
        wx,
        wz,
        wy: Math.round(s.max[1] + zone.bedrockYOffset),
      });
    }
  }

  const pal = getRegionPalette(zone.region, zone.dimension);
  const clipMin = zone.bedrockClipMinY;
  const clipMax = zone.bedrockClipMaxY;
  const yOff = zone.bedrockYOffset;
  const worldOx = zone.worldOriginX;
  const worldOz = zone.worldOriginZ;

  // Determine world chunk Z range covered by this zone
  const minWz = worldOz + originZ;
  const maxWz = worldOz + originZ + depth - 1;
  const minCz = minWz >> 4;
  const maxCz = maxWz >> 4;

  let chunksWritten = 0;
  let subChunksWritten = 0;
  let columnsFilled = 0;

  for (let cz = minCz; cz <= maxCz; cz++) {
    const stripChunks = new Map(); // cx -> { subChunks: Map, heightmap: Uint16Array(256) }
    const wzStart = Math.max(minWz, cz << 4);
    const wzEnd = Math.min(maxWz, (cz << 4) + 15);

    for (let wz = wzStart; wz <= wzEnd; wz++) {
      const j = wz - minWz;
      const rowOffset = j * width;
      const lz = wz & 15;

      for (let i = 0; i < width; i++) {
        const cellIdx = rowOffset + i;
        const sf = sfBuf[cellIdx];
        if (sf === 0) continue;
        const rawY = f32[cellIdx];
        if (Number.isNaN(rawY)) continue;
        if (rawY < clipMin || rawY > clipMax) continue;

        const wx = worldOx + originX + i;
        const cx = wx >> 4;
        const lx = wx & 15;
        let chunkObj = stripChunks.get(cx);
        if (!chunkObj) {
          chunkObj = { subChunks: new Map(), heightmap: new Uint16Array(256) };
          stripChunks.set(cx, chunkObj);
        }

        const wy = Math.round(rawY + yOff);
        const relH = Math.max(0, Math.min(sectionCount * 16 - 1, wy - minY));
        const hmIdx = (lz << 4) | lx;
        if (relH > chunkObj.heightmap[hmIdx]) chunkObj.heightmap[hmIdx] = relH;

        columnsFilled++;

        // Layer 0 (top surface)
        const nLayers = layerCount ? layerCount[cellIdx] : 1;
        if (sf === SURFACE.WATER) {
          setBlockInChunk(chunkObj, lx, wy, lz, "minecraft:water", minY, maxY);
          setBlockInChunk(chunkObj, lx, wy - 1, lz, "minecraft:water", minY, maxY);
          setBlockInChunk(chunkObj, lx, wy - 2, lz, pal.bed, minY, maxY);
        } else if (sf === SURFACE.STRUCTURE) {
          setBlockInChunk(chunkObj, lx, wy, lz, pal.struct, minY, maxY);
          if (nLayers <= 1) {
            setBlockInChunk(chunkObj, lx, wy - 1, lz, pal.accent, minY, maxY);
          }
        } else {
          setBlockInChunk(chunkObj, lx, wy, lz, pal.top, minY, maxY);
          if (nLayers <= 1) {
            setBlockInChunk(chunkObj, lx, wy - 1, lz, pal.sub, minY, maxY);
            setBlockInChunk(chunkObj, lx, wy - 2, lz, pal.deep, minY, maxY);
          } else {
            setBlockInChunk(chunkObj, lx, wy - 1, lz, pal.sub, minY, maxY);
          }
        }

        // Deeper layers (overhangs, bridges, Limsa lower decks, caves)
        if (layersF32 && nLayers > 1) {
          for (let l = 1; l < Math.min(nLayers, numLayers); l++) {
            const lIdx = l * totalCells + cellIdx;
            const lRawY = layersF32[lIdx];
            if (Number.isNaN(lRawY) || lRawY < clipMin || lRawY > clipMax) continue;
            const lSf = layersSf[lIdx];
            if (lSf === 0) continue;
            const lWy = Math.round(lRawY + yOff);
            if (Math.abs(lWy - wy) < 2) continue;
            const lBlock = lSf === SURFACE.WATER ? "minecraft:water" : lSf === SURFACE.STRUCTURE ? pal.struct : pal.top;
            setBlockInChunk(chunkObj, lx, lWy, lz, lBlock, minY, maxY);
            if (lSf !== SURFACE.WATER) {
              setBlockInChunk(chunkObj, lx, lWy - 1, lz, pal.deep, minY, maxY);
            }
          }
        }
      }
    }

    // Apply compact structure accents in this chunk-Z strip
    const stripStructs = structsByCz.get(cz);
    if (stripStructs) {
      for (const st of stripStructs) {
        const cx = st.wx >> 4;
        const chunkObj = stripChunks.get(cx);
        if (!chunkObj) continue;
        setBlockInChunk(chunkObj, st.wx & 15, st.wy, st.wz & 15, pal.accent, minY, maxY);
      }
    }

    // Flush all chunks in this Z-strip to LevelDB immediately so RAM is freed!
    for (const [cx, chunkObj] of stripChunks.entries()) {
      if (chunkObj.subChunks.size === 0) continue;
      dbWriter.put(encodeChunkKey(cx, cz, dimId, CHUNK_TAG.Version), VERSION_40_BUF);
      dbWriter.put(encodeChunkKey(cx, cz, dimId, CHUNK_TAG.Data3D), encodeData3D(chunkObj.heightmap, pal.biome, sectionCount));
      for (const [sy, sc] of chunkObj.subChunks.entries()) {
        if (sc.nonAir === 0) continue;
        dbWriter.put(
          encodeChunkKey(cx, cz, dimId, CHUNK_TAG.SubChunkPrefix, sy),
          encodeSubChunkV9(sy, sc.blocks, sc.palette)
        );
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
  };
}
