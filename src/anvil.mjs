// Pure Node 24 Minecraft Java Edition Anvil (.mca) Region Writer/Reader
// and Etheirys Terrain / Landmark / Gateway Chunk Compiler.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { deflateSync, inflateSync } from "node:zlib";
import { TAG, nbt, encodeNbt, decodeNbt } from "./nbt.mjs";

export const DATA_VERSION = 4189; // Minecraft Java Edition 1.21.4
export const SECTOR_BYTES = 4096;
export const HEADER_BYTES = 8192;
export const MIN_Y = -64;
export const MAX_Y = 319;
export const SECTION_MIN_Y = -4; // y = -64..-49
export const SECTION_MAX_Y = 19; // y = 304..319

export function chunkToRegion(chunkX, chunkZ) {
  return {
    regionX: Math.floor(chunkX / 32),
    regionZ: Math.floor(chunkZ / 32),
    localX: ((chunkX % 32) + 32) % 32,
    localZ: ((chunkZ % 32) + 32) % 32,
  };
}

export function blockToChunk(x, z) {
  return {
    chunkX: Math.floor(x / 16),
    chunkZ: Math.floor(z / 16),
  };
}

/**
 * Pack 4096 block palette indices into Minecraft 1.16+ non-spanning 64-bit longs.
 */
export function packPaletteIndices(indices, paletteSize) {
  const bits = Math.max(4, Math.ceil(Math.log2(Math.max(2, paletteSize))));
  const perLong = Math.floor(64 / bits);
  const longCount = Math.ceil(indices.length / perLong);
  const out = new BigInt64Array(longCount);
  const mask = (1n << BigInt(bits)) - 1n;

  for (let i = 0; i < indices.length; i++) {
    const longIdx = Math.floor(i / perLong);
    const bitOffset = BigInt((i % perLong) * bits);
    const cur = BigInt.asUintN(64, out[longIdx]);
    const next = cur | ((BigInt(indices[i]) & mask) << bitOffset);
    out[longIdx] = BigInt.asIntN(64, next);
  }
  return out;
}

/**
 * Unpack Minecraft 1.16+ non-spanning 64-bit longs back into palette indices.
 */
export function unpackPaletteIndices(longArray, paletteSize, count = 4096) {
  const bits = Math.max(4, Math.ceil(Math.log2(Math.max(2, paletteSize))));
  const perLong = Math.floor(64 / bits);
  const mask = (1n << BigInt(bits)) - 1n;
  const out = new Uint16Array(count);

  for (let i = 0; i < count; i++) {
    const longIdx = Math.floor(i / perLong);
    const bitOffset = BigInt((i % perLong) * bits);
    const word = BigInt.asUintN(64, longArray[longIdx] ?? 0n);
    out[i] = Number((word >> bitOffset) & mask);
  }
  return out;
}

/** Pack 256 surface heights into a 9-bit heightmap LongArray (37 longs). */
export function packHeightmap(heights256, minY = MIN_Y) {
  const bits = 9;
  const perLong = Math.floor(64 / bits); // 7
  const longCount = Math.ceil(256 / perLong); // 37
  const out = new BigInt64Array(longCount);
  const mask = (1n << BigInt(bits)) - 1n;

  for (let i = 0; i < 256; i++) {
    const val = Math.max(0, Math.min(511, (heights256[i] - minY + 1) | 0));
    const longIdx = Math.floor(i / perLong);
    const bitOffset = BigInt((i % perLong) * bits);
    const cur = BigInt.asUintN(64, out[longIdx]);
    out[longIdx] = BigInt.asIntN(64, cur | ((BigInt(val) & mask) << bitOffset));
  }
  return out;
}

// Deterministic lightweight 2D value noise for non-Eorzea / Shard terrain variation
function hash2(seed, ix, iz) {
  let h = (seed | 0) ^ Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iz | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function smoothNoise(seed, x, z) {
  const x0 = Math.floor(x), z0 = Math.floor(z);
  const tx = x - x0, tz = z - z0;
  const sx = tx * tx * (3 - 2 * tx);
  const sz = tz * tz * (3 - 2 * tz);
  const a = hash2(seed, x0, z0) + (hash2(seed, x0 + 1, z0) - hash2(seed, x0, z0)) * sx;
  const b = hash2(seed, x0, z0 + 1) + (hash2(seed, x0 + 1, z0 + 1) - hash2(seed, x0, z0 + 1)) * sx;
  return (a + (b - a) * sz) * 2 - 1;
}

/** Map an Atlas biome string + dimension to a valid vanilla Minecraft biome ID. */
export function atlasBiomeToMcBiome(biome = "", dimensionId = "etheirys:source") {
  if (dimensionId === "etheirys:first") {
    if (biome.includes("violet") || biome.includes("crystal")) return "minecraft:cherry_grove";
    if (biome.includes("desert") || biome.includes("light")) return "minecraft:desert";
    if (biome.includes("fae")) return "minecraft:flower_forest";
    if (biome.includes("greatwood")) return "minecraft:jungle";
    return "minecraft:plains";
  }
  if (dimensionId === "etheirys:thirteenth") return "minecraft:basalt_deltas";
  if (dimensionId === "etheirys:mare_lamentorum") return "minecraft:end_barrens";
  if (dimensionId === "etheirys:ultima_thule") return "minecraft:the_end";

  const b = biome.toLowerCase();
  if (b.includes("snow") || b.includes("frozen") || b.includes("tundra")) return "minecraft:snowy_plains";
  if (b.includes("desert") || b.includes("arid") || b.includes("sand") || b.includes("salt")) return "minecraft:desert";
  if (b.includes("jungle") || b.includes("tropical") || b.includes("cenote")) return "minecraft:jungle";
  if (b.includes("forest") || b.includes("wood")) return "minecraft:forest";
  if (b.includes("mountain") || b.includes("highland") || b.includes("cliff")) return "minecraft:stony_peaks";
  if (b.includes("ocean") || b.includes("sea") || b.includes("underwater")) return "minecraft:ocean";
  if (b.includes("coastal") || b.includes("harbor") || b.includes("island")) return "minecraft:beach";
  if (b.includes("steppe") || b.includes("plains")) return "minecraft:plains";
  return "minecraft:plains";
}

function biomePalette(biome = "", dimensionId = "etheirys:source") {
  if (dimensionId === "etheirys:first") {
    if (biome.includes("crystal") || biome.includes("violet")) {
      return { surface: "minecraft:calcite", sub: "minecraft:smooth_quartz", deep: "minecraft:diorite", accent: "minecraft:amethyst_block" };
    }
    return { surface: "minecraft:calcite", sub: "minecraft:white_terracotta", deep: "minecraft:diorite", accent: "minecraft:quartz_block" };
  }
  if (dimensionId === "etheirys:thirteenth") {
    return { surface: "minecraft:blackstone", sub: "minecraft:deepslate", deep: "minecraft:obsidian", accent: "minecraft:crying_obsidian" };
  }
  if (dimensionId === "etheirys:mare_lamentorum") {
    return { surface: "minecraft:light_gray_concrete_powder", sub: "minecraft:diorite", deep: "minecraft:end_stone", accent: "minecraft:sea_lantern" };
  }
  if (dimensionId === "etheirys:ultima_thule") {
    return { surface: "minecraft:obsidian", sub: "minecraft:black_concrete", deep: "minecraft:end_stone_bricks", accent: "minecraft:amethyst_block" };
  }
  const b = biome.toLowerCase();
  if (b.includes("snow") || b.includes("frozen")) {
    return { surface: "minecraft:snow_block", sub: "minecraft:polished_andesite", deep: "minecraft:deepslate" };
  }
  if (b.includes("arid") || b.includes("desert") || b.includes("sand")) {
    return { surface: "minecraft:sandstone", sub: "minecraft:calcite", deep: "minecraft:deepslate" };
  }
  if (b.includes("tropical") || b.includes("jungle") || b.includes("cenote")) {
    return { surface: "minecraft:grass_block", sub: "minecraft:dirt", deep: "minecraft:deepslate" };
  }
  if (b.includes("harbor") || b.includes("coastal")) {
    return { surface: "minecraft:smooth_stone", sub: "minecraft:stone", deep: "minecraft:deepslate" };
  }
  return { surface: "minecraft:grass_block", sub: "minecraft:stone", deep: "minecraft:deepslate" };
}

function nearestAtlasRegion(atlas, dimensionId, x, z) {
  let best = null;
  let bestD = Infinity;
  for (const r of atlas.regions) {
    if (r.dimension !== dimensionId || !r.center) continue;
    const d = Math.hypot(x - r.center.x, z - r.center.z);
    if (d <= (r.radius_m || 20000) && d < bestD) {
      best = r;
      bestD = d;
    }
  }
  return best;
}

/** Collect all gateway endpoints (both from & to when bidirectional) that fall in a dimension. */
export function getDimensionGatewayEndpoints(atlas, dimensionId) {
  const endpoints = [];
  for (const gw of atlas.gateways) {
    if (gw.from?.dimension === dimensionId) {
      endpoints.push({
        gatewayId: gw.id,
        name: gw.name,
        aspect: gw.aether_aspect || "astral",
        x: Math.round(gw.from.x),
        y: Math.round(gw.from.y),
        z: Math.round(gw.from.z),
      });
    }
    if (gw.bidirectional && gw.to?.dimension === dimensionId) {
      endpoints.push({
        gatewayId: gw.id,
        name: gw.name,
        aspect: gw.aether_aspect || "astral",
        x: Math.round(gw.to.x),
        y: Math.round(gw.to.y),
        z: Math.round(gw.to.z),
      });
    }
  }
  return endpoints;
}

function gatewayArchBlock(aspect) {
  switch (aspect) {
    case "void":
    case "darkness":
      return "minecraft:crying_obsidian";
    case "light":
      return "minecraft:quartz_pillar";
    case "aether":
    case "astral":
    case "dynamis":
      return "minecraft:amethyst_block";
    default:
      return "minecraft:obsidian";
  }
}

/**
 * Build a modern Java Edition Chunk NBT compound at (chunkX, chunkZ) in dimensionId.
 * Consumes ctx.sampleColumn (from etheirys-world-source) + ctx.atlas (from etheirys-atlas-data).
 */
export function buildChunkNbt(chunkX, chunkZ, dimensionId, ctx, opts = {}) {
  const eraIndex = opts.eraIndex ?? ctx.atlasEra?.index ?? 7;
  const world = ctx.worldSource.world;
  const materialToMc = ctx.materialToMc;

  // Allocate 24 sections (Y = -4 .. 19), each holding 4096 block names (sparse-filled with air)
  const sectionCount = SECTION_MAX_Y - SECTION_MIN_Y + 1; // 24
  const sectionsBlocks = Array.from({ length: sectionCount }, () => null);

  function setBlock(lx, y, lz, blockName) {
    if (y < MIN_Y || y > MAX_Y) return;
    const secIdx = Math.floor(y / 16) - SECTION_MIN_Y;
    const ly = ((y % 16) + 16) % 16;
    let arr = sectionsBlocks[secIdx];
    if (!arr) {
      arr = new Array(4096).fill("minecraft:air");
      sectionsBlocks[secIdx] = arr;
    }
    arr[(ly * 16 + lz) * 16 + lx] = blockName;
  }

  function fillColumnRange(lx, lz, yFrom, yTo, blockName) {
    const start = Math.max(MIN_Y, yFrom);
    const end = Math.min(MAX_Y, yTo);
    for (let y = start; y <= end; y++) {
      setBlock(lx, y, lz, blockName);
    }
  }

  const baseX = chunkX * 16;
  const baseZ = chunkZ * 16;

  // Pre-filter gateway shrines that could touch this chunk (within 8 blocks of chunk bounds)
  const allEndpoints = opts.gatewayEndpoints || getDimensionGatewayEndpoints(ctx.atlas, dimensionId);
  const nearbyGateways = allEndpoints.filter(
    (g) => g.x >= baseX - 8 && g.x <= baseX + 23 && g.z >= baseZ - 8 && g.z <= baseZ + 23
  );

  // Landmarks for Era >= 1 feature overlays on the Source
  const copperbell = world.landmarks.find((l) => l.id === "copperbell_mines");
  const uldah = world.landmarks.find((l) => l.id === "uldah");

  const centerAtlasReg = nearestAtlasRegion(ctx.atlas, dimensionId, baseX + 8, baseZ + 8);
  const chunkMcBiome = atlasBiomeToMcBiome(centerAtlasReg?.biome || "", dimensionId);

  const worldSurface = new Int32Array(256);
  const motionBlocking = new Int32Array(256);

  for (let lz = 0; lz < 16; lz++) {
    for (let lx = 0; lx < 16; lx++) {
      const wx = baseX + lx;
      const wz = baseZ + lz;
      let topY = MIN_Y;

      if (dimensionId === "etheirys:source") {
        const col = ctx.sampleColumn(wx, wz);
        const atlasReg = nearestAtlasRegion(ctx.atlas, dimensionId, wx, wz);

        // Inside world-source's defined Eorzean regions, obey sampleColumn strata verbatim.
        // Outside (where sampleColumn falls back to open_ocean), use atlas region elevation/biome if present.
        const useAtlasFallback = col.region === "open_ocean" && atlasReg && !atlasReg.biome?.includes("ocean");

        if (!useAtlasFallback) {
          for (const st of col.strata) {
            const mcBlock = materialToMc.get(st.material) || "minecraft:stone";
            fillColumnRange(lx, lz, st.from_y, st.to_y, mcBlock);
            if (st.to_y > topY) topY = st.to_y;
          }
          // Solid bedrock floor at MIN_Y
          setBlock(lx, MIN_Y, lz, "minecraft:bedrock");
        } else {
          const pal = biomePalette(atlasReg.biome, dimensionId);
          const n = smoothNoise(4211, wx / 24, wz / 24) * 3 + smoothNoise(9137, wx / 8, wz / 8);
          const h = Math.max(MIN_Y + 4, Math.min(MAX_Y - 16, Math.round((atlasReg.elevation_m ?? 72) + n)));
          setBlock(lx, MIN_Y, lz, "minecraft:bedrock");
          fillColumnRange(lx, lz, MIN_Y + 1, 0, pal.deep);
          fillColumnRange(lx, lz, 1, h - 3, pal.sub);
          fillColumnRange(lx, lz, Math.max(1, h - 2), h, pal.surface);
          topY = h;
        }

        // Era >= 1 Landmark Deltas: Copperbell Mines excavation & Ul'dah limestone walls
        if (eraIndex >= 1 && copperbell) {
          const dcb = Math.hypot(wx - copperbell.x, wz - copperbell.z);
          if (dcb <= 16) {
            // Stepped quarry excavation pit exposing copper ore & limestone
            const depth = Math.max(4, Math.round(16 - dcb));
            const pitFloor = Math.max(20, topY - depth);
            fillColumnRange(lx, lz, pitFloor + 1, topY + 2, "minecraft:air");
            setBlock(lx, pitFloor, lz, (wx + wz) % 3 === 0 ? "minecraft:copper_ore" : "minecraft:calcite");
            setBlock(lx, pitFloor - 1, lz, "minecraft:sandstone");
            if (Math.abs(wx - copperbell.x) === 4 && Math.abs(wz - copperbell.z) <= 6) {
              setBlock(lx, pitFloor + 1, lz, "minecraft:oak_fence");
              setBlock(lx, pitFloor + 2, lz, "minecraft:oak_planks");
            }
            topY = pitFloor;
          }
        }

        if (eraIndex >= 1 && uldah) {
          const dx = Math.abs(wx - uldah.x);
          const dz = Math.abs(wz - uldah.z);
          const cheb = Math.max(dx, dz);
          // Ul'dah Thanalan limestone citadel ring wall at radius 18..20 blocks (with cardinal gates)
          if (cheb >= 18 && cheb <= 20 && Math.min(dx, dz) > 3) {
            const wallTop = Math.min(MAX_Y - 2, topY + 9);
            fillColumnRange(lx, lz, topY + 1, wallTop - 1, "minecraft:calcite");
            setBlock(lx, wallTop, lz, (wx + wz) % 2 === 0 ? "minecraft:sandstone" : "minecraft:calcite");
            topY = wallTop;
          } else if (cheb < 18) {
            // Paved limestone plaza inside the citadel center
            setBlock(lx, topY, lz, (wx + wz) % 4 === 0 ? "minecraft:sandstone" : "minecraft:calcite");
          }
        }
      } else {
        // Active Shards & Deep Space / Moon dimensions
        const atlasReg = nearestAtlasRegion(ctx.atlas, dimensionId, wx, wz);
        const pal = biomePalette(atlasReg?.biome || "", dimensionId);
        const baseElev = atlasReg?.elevation_m ?? 72;
        const seed = dimensionId.length * 1009;
        const n = smoothNoise(seed, wx / 20, wz / 20) * 4 + smoothNoise(seed + 71, wx / 7, wz / 7) * 1.5;
        const h = Math.max(MIN_Y + 4, Math.min(MAX_Y - 20, Math.round(baseElev + n)));
        setBlock(lx, MIN_Y, lz, "minecraft:bedrock");
        fillColumnRange(lx, lz, MIN_Y + 1, Math.min(0, h - 4), pal.deep);
        fillColumnRange(lx, lz, Math.max(MIN_Y + 1, Math.min(1, h - 3)), h - 2, pal.sub);
        fillColumnRange(lx, lz, Math.max(MIN_Y + 2, h - 1), h, pal.surface);
        if (pal.accent && ((wx * 13 + wz * 7) & 31) === 0) {
          setBlock(lx, h, lz, pal.accent);
        }
        topY = h;
      }

      // Dimensional Gateway Shrines: physical portal arch + lodestone pad at every gateway endpoint
      for (const gw of nearbyGateways) {
        const dx = wx - gw.x;
        const dz = wz - gw.z;
        const distCheb = Math.max(Math.abs(dx), Math.abs(dz));
        if (distCheb <= 3) {
          const gy = Math.max(MIN_Y + 4, Math.min(MAX_Y - 10, gw.y));
          const archMat = gatewayArchBlock(gw.aspect);
          // Solid plinth under the shrine
          fillColumnRange(lx, lz, Math.min(topY, gy - 3), gy - 2, "minecraft:stone_bricks");
          setBlock(lx, gy - 1, lz, distCheb === 0 ? "minecraft:lodestone" : "minecraft:polished_blackstone_bricks");
          // Clear interior air above plinth
          fillColumnRange(lx, lz, gy, gy + 5, "minecraft:air");
          // Corner glow beacons
          if (Math.abs(dx) === 3 && Math.abs(dz) === 3) {
            setBlock(lx, gy, lz, "minecraft:sea_lantern");
          }
          // Portal arch pillars on dx = +/-2, dz = 0 and lintel at gy + 4
          if (dz === 0 && Math.abs(dx) === 2) {
            fillColumnRange(lx, lz, gy, gy + 4, archMat);
          }
          if (dz === 0 && Math.abs(dx) <= 2) {
            setBlock(lx, gy + 4, lz, archMat);
          }
          topY = Math.max(topY, gy + 4);
        }
      }

      const idx256 = lz * 16 + lx;
      worldSurface[idx256] = topY;
      motionBlocking[idx256] = topY;
    }
  }

  // Encode all 24 sections into modern Java Edition section NBT
  const sectionCompounds = [];
  for (let s = 0; s < sectionCount; s++) {
    const sectionY = SECTION_MIN_Y + s;
    const blocks = sectionsBlocks[s];

    let blockStatesCompound;
    if (!blocks) {
      blockStatesCompound = nbt.compound({
        palette: nbt.list(TAG.COMPOUND, [
          nbt.compound({ Name: nbt.string("minecraft:air") }),
        ]),
      });
    } else {
      const paletteMap = new Map();
      const paletteList = [];
      const indices = new Uint16Array(4096);
      for (let i = 0; i < 4096; i++) {
        const name = blocks[i];
        let pIdx = paletteMap.get(name);
        if (pIdx === undefined) {
          pIdx = paletteList.length;
          paletteMap.set(name, pIdx);
          paletteList.push(nbt.compound({ Name: nbt.string(name) }));
        }
        indices[i] = pIdx;
      }
      if (paletteList.length === 1) {
        blockStatesCompound = nbt.compound({
          palette: nbt.list(TAG.COMPOUND, paletteList),
        });
      } else {
        blockStatesCompound = nbt.compound({
          palette: nbt.list(TAG.COMPOUND, paletteList),
          data: nbt.longArray(packPaletteIndices(indices, paletteList.length)),
        });
      }
    }

    sectionCompounds.push(
      nbt.compound({
        Y: nbt.byte(sectionY),
        block_states: blockStatesCompound,
        biomes: nbt.compound({
          palette: nbt.list(TAG.STRING, [nbt.string(chunkMcBiome)]),
        }),
      })
    );
  }

  return nbt.compound({
    DataVersion: nbt.int(DATA_VERSION),
    xPos: nbt.int(chunkX),
    yPos: nbt.int(SECTION_MIN_Y),
    zPos: nbt.int(chunkZ),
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

/**
 * Encode an array of { chunkX, chunkZ, nbt, timestamp? } into a valid Anvil .mca Buffer.
 * All chunks must belong to the same 32x32 region.
 */
export function encodeRegionBuffer(chunks) {
  const locationTable = Buffer.alloc(SECTOR_BYTES, 0);
  const timestampTable = Buffer.alloc(SECTOR_BYTES, 0);
  const payloadBuffers = [];
  let nextSector = 2; // sectors 0 and 1 are the 8192-byte header
  const nowSec = Math.floor(Date.now() / 1000);

  for (const ch of chunks) {
    const { localX, localZ } = chunkToRegion(ch.chunkX, ch.chunkZ);
    const index = localX + localZ * 32;
    const rawNbt = encodeNbt(ch.nbt, "");
    const compressed = deflateSync(rawNbt);

    const payloadLen = 1 + compressed.length; // 1 byte compression type + zlib payload
    const totalBytes = 4 + payloadLen;
    const sectorCount = Math.ceil(totalBytes / SECTOR_BYTES);
    if (sectorCount > 255) {
      throw new RangeError(`Chunk (${ch.chunkX}, ${ch.chunkZ}) exceeds 255 Anvil sectors (${sectorCount})`);
    }

    const padded = Buffer.alloc(sectorCount * SECTOR_BYTES, 0);
    padded.writeUInt32BE(payloadLen, 0);
    padded.writeUInt8(2, 4); // Compression type 2 = zlib
    compressed.copy(padded, 5);

    // 3-byte big-endian sector offset + 1-byte sector count
    const entry = ((nextSector & 0xffffff) << 8) | (sectorCount & 0xff);
    locationTable.writeUInt32BE(entry >>> 0, index * 4);
    timestampTable.writeUInt32BE((ch.timestamp ?? nowSec) >>> 0, index * 4);

    payloadBuffers.push(padded);
    nextSector += sectorCount;
  }

  return Buffer.concat([locationTable, timestampTable, ...payloadBuffers]);
}

/** Write an Anvil .mca region file to disk. */
export function writeRegionFile(filePath, chunks) {
  mkdirSync(dirname(filePath), { recursive: true });
  const buf = encodeRegionBuffer(chunks);
  writeFileSync(filePath, buf);
  return { filePath, bytes: buf.length, chunkCount: chunks.length };
}

/** Decode an Anvil .mca Buffer back into parsed chunk NBT structures. */
export function decodeRegionBuffer(buf, opts = {}) {
  if (buf.length < HEADER_BYTES) {
    throw new Error(`Invalid .mca buffer: expected >= ${HEADER_BYTES} bytes, got ${buf.length}`);
  }
  if (buf.length % SECTOR_BYTES !== 0) {
    throw new Error(`Invalid .mca alignment: ${buf.length} is not a multiple of ${SECTOR_BYTES}`);
  }

  const chunks = new Map();
  for (let index = 0; index < 1024; index++) {
    const loc = buf.readUInt32BE(index * 4);
    if (loc === 0) continue;
    const sectorOffset = loc >>> 8;
    const sectorCount = loc & 0xff;
    const timestamp = buf.readUInt32BE(SECTOR_BYTES + index * 4);

    const byteOffset = sectorOffset * SECTOR_BYTES;
    const maxBytes = sectorCount * SECTOR_BYTES;
    if (byteOffset + maxBytes > buf.length) {
      throw new Error(`Chunk slot ${index} points past EOF (offset ${byteOffset} + ${maxBytes} > ${buf.length})`);
    }

    const payloadLen = buf.readUInt32BE(byteOffset);
    const compressionType = buf.readUInt8(byteOffset + 4);
    if (compressionType !== 2) {
      throw new Error(`Unsupported Anvil compression type ${compressionType} (expected 2 = zlib)`);
    }
    const compressed = buf.subarray(byteOffset + 5, byteOffset + 4 + payloadLen);
    const rawNbt = inflateSync(compressed);
    const decoded = decodeNbt(rawNbt);
    const root = decoded.value;
    const localX = index % 32;
    const localZ = Math.floor(index / 32);
    // Terrain chunks carry xPos/zPos; entity chunks (1.17+) carry Position: [cx, cz].
    // Callers may pass the absolute region origin via opts, otherwise derive from the slot only.
    let chunkX = root.value.xPos?.value;
    let chunkZ = root.value.zPos?.value;
    if (chunkX === undefined || chunkZ === undefined) {
      const pos = root.value.Position?.value;
      if (pos) { chunkX = pos[0]; chunkZ = pos[1]; }
      else { chunkX = (opts.regionX ?? 0) * 32 + localX; chunkZ = (opts.regionZ ?? 0) * 32 + localZ; }
    }

    chunks.set(`${chunkX},${chunkZ}`, {
      chunkX,
      chunkZ,
      localX,
      localZ,
      sectorOffset,
      sectorCount,
      timestamp,
      compressionType,
      nbt: root,
    });
  }

  return { fileSize: buf.length, chunks };
}

/** Read and decode an Anvil .mca region file from disk. */
export function readRegionFile(filePath) {
  if (!existsSync(filePath)) {
    throw new Error(`Region file not found: ${filePath}`);
  }
  return decodeRegionBuffer(readFileSync(filePath));
}

/** Query a single block's Minecraft Name at (localX 0..15, y -64..319, localZ 0..15) in a decoded chunk NBT. */
export function getBlockInChunk(chunkNbt, localX, y, localZ) {
  const targetSectionY = Math.floor(y / 16);
  const ly = ((y % 16) + 16) % 16;
  const sections = chunkNbt.value.sections.value;
  const sec = sections.find((s) => s.value.Y.value === targetSectionY);
  if (!sec) return "minecraft:air";

  const bs = sec.value.block_states.value;
  const palette = bs.palette.value;
  if (palette.length === 1) return palette[0].value.Name.value;

  const indices = unpackPaletteIndices(bs.data.value, palette.length, 4096);
  const idx = (ly * 16 + localZ) * 16 + localX;
  const pIdx = indices[idx];
  return palette[pIdx]?.value?.Name?.value ?? "minecraft:air";
}
