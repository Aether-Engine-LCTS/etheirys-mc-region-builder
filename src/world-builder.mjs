// Full World-Save & Region Builder for Etheirys.
// Combines pure-Node NBT (level.dat), Anvil (.mca) terrain/landmark/gateway chunks,
// and the etheirys_world datapack into a ready-to-drop Minecraft Java Edition world save.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createLevelDatNbt, writeLevelDat } from "./nbt.mjs";
import {
  blockToChunk,
  buildChunkNbt,
  chunkToRegion,
  getDimensionGatewayEndpoints,
  writeRegionFile,
} from "./anvil.mjs";
import { ACTIVE_DIMENSIONS, buildDatapack } from "./datapack.mjs";

export const DEFAULT_HUB_REGIONS = [
  "uldah",
  "copperbell_mines",
  "crystal_tower",
  "tam_tara_deepcroft",
  "lost_city_of_amdapor",
  "amdapor_keep",
  "ishgard",
  "kugane",
  "tuliyollal",
  "crystarium",
  "fell_court_of_troia",
  "mare_lamentorum",
  "ultima_thule",
  // Added for v0.1.0: Mhach Void egress, Gold Saucer, and Leap of Faith / GATE parkour sites
  "weeping_city_of_mhach",
  "manderville_gold_saucer",
  "floating_city_of_nym",
  "sylphlands",
];

/** Map an Etheirys dimension ID to its region folder inside a Java Edition world save. */
export function dimensionRegionDir(saveRoot, dimensionId) {
  if (dimensionId === "etheirys:source" || dimensionId === "minecraft:overworld") {
    return join(saveRoot, "region");
  }
  const [ns, name] = dimensionId.includes(":") ? dimensionId.split(":") : ["etheirys", dimensionId];
  return join(saveRoot, "dimensions", ns, name, "region");
}

function resolveRegionList(atlas, regionsSpec) {
  if (!regionsSpec || regionsSpec === "hubs") {
    return DEFAULT_HUB_REGIONS.map((id) => {
      const r = atlas.regionById.get(id);
      if (!r) throw new Error(`Default hub region '${id}' not found in atlas`);
      return r;
    });
  }
  const ids = Array.isArray(regionsSpec)
    ? regionsSpec
    : String(regionsSpec)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
  if (ids.length === 0) throw new Error("No region IDs specified");
  return ids.map((id) => {
    const r = atlas.regionById.get(id);
    if (!r) throw new Error(`Unknown region ID '${id}'`);
    return r;
  });
}

/**
 * Build Anvil (.mca) region files for a single region around its center with chunk radius.
 * Writes r.<rx>.<rz>.mca directly into outDir.
 */
export function buildRegion({ ctx, dimension, regionId, radius = 1, outDir }) {
  const region = ctx.atlas.regionById.get(regionId);
  if (!region) throw new Error(`Unknown region '${regionId}'`);
  const dimId = dimension || region.dimension;
  if (dimension && region.dimension !== dimension) {
    throw new Error(`Region '${regionId}' belongs to '${region.dimension}', not '${dimension}'`);
  }

  const rChunks = Math.max(0, Number(radius) | 0);
  const { chunkX: cx0, chunkZ: cz0 } = blockToChunk(region.center.x, region.center.z);
  const gatewayEndpoints = getDimensionGatewayEndpoints(ctx.atlas, dimId);

  const byMca = new Map();
  let totalChunks = 0;

  for (let dz = -rChunks; dz <= rChunks; dz++) {
    for (let dx = -rChunks; dx <= rChunks; dx++) {
      const cx = cx0 + dx;
      const cz = cz0 + dz;
      const { regionX, regionZ } = chunkToRegion(cx, cz);
      const key = `r.${regionX}.${regionZ}.mca`;
      let list = byMca.get(key);
      if (!list) {
        list = [];
        byMca.set(key, list);
      }
      const nbtChunk = buildChunkNbt(cx, cz, dimId, ctx, {
        eraIndex: ctx.atlasEra.index,
        gatewayEndpoints,
      });
      list.push({ chunkX: cx, chunkZ: cz, nbt: nbtChunk });
      totalChunks++;
    }
  }

  mkdirSync(outDir, { recursive: true });
  const files = [];
  for (const [filename, chunks] of byMca.entries()) {
    const full = join(outDir, filename);
    const res = writeRegionFile(full, chunks);
    files.push({ file: filename, path: full, bytes: res.bytes, chunks: res.chunkCount });
  }

  return {
    dimension: dimId,
    region: region.id,
    name: region.name,
    center: region.center,
    radiusChunks: rChunks,
    chunkCount: totalChunks,
    files,
  };
}

/**
 * Build a complete ready-to-drop Minecraft Java Edition world save folder:
 *   - level.dat (gzipped NBT)
 *   - datapacks/etheirys_world/
 *   - region/r.*.mca (Source)
 *   - dimensions/etheirys/<dim>/region/r.*.mca (First, Thirteenth, Mare Lamentorum, Ultima Thule)
 *   - manifest.json (chunks, regions, gateways, Conservation-of-Stone verification hash)
 */
export function buildWorldSave({
  ctx,
  outDir,
  regions = "hubs",
  radius = 1,
  levelName = "Etheirys",
}) {
  mkdirSync(outDir, { recursive: true });
  const rChunks = Math.max(0, Number(radius) | 0);
  const selectedRegions = resolveRegionList(ctx.atlas, regions);

  // 1. Build datapack inside <save>/datapacks/etheirys_world
  const datapackDir = join(outDir, "datapacks", "etheirys_world");
  const datapackSummary = buildDatapack(ctx, datapackDir);

  // 2. Collect unique chunks per (dimension, mcaFile)
  // dimensionId -> Map<mcaFilename, Map<"cx,cz", { chunkX, chunkZ }>>
  const chunkPlan = new Map();
  for (const reg of selectedRegions) {
    const dimId = reg.dimension;
    let dimMap = chunkPlan.get(dimId);
    if (!dimMap) {
      dimMap = new Map();
      chunkPlan.set(dimId, dimMap);
    }
    const { chunkX: cx0, chunkZ: cz0 } = blockToChunk(reg.center.x, reg.center.z);
    for (let dz = -rChunks; dz <= rChunks; dz++) {
      for (let dx = -rChunks; dx <= rChunks; dx++) {
        const cx = cx0 + dx;
        const cz = cz0 + dz;
        const { regionX, regionZ } = chunkToRegion(cx, cz);
        const mcaName = `r.${regionX}.${regionZ}.mca`;
        let mcaMap = dimMap.get(mcaName);
        if (!mcaMap) {
          mcaMap = new Map();
          dimMap.set(mcaName, mcaMap);
        }
        mcaMap.set(`${cx},${cz}`, { chunkX: cx, chunkZ: cz });
      }
    }
  }

  // 3. Compile & write all .mca region files across all dimensions
  const dimensionOutputs = {};
  let totalChunks = 0;
  let totalMcaFiles = 0;

  for (const [dimId, dimMap] of chunkPlan.entries()) {
    const regDir = dimensionRegionDir(outDir, dimId);
    mkdirSync(regDir, { recursive: true });
    const gatewayEndpoints = getDimensionGatewayEndpoints(ctx.atlas, dimId);
    const dimFiles = [];
    let dimChunkCount = 0;

    for (const [mcaName, coordsMap] of dimMap.entries()) {
      const compiledChunks = [];
      for (const { chunkX, chunkZ } of coordsMap.values()) {
        const nbtChunk = buildChunkNbt(chunkX, chunkZ, dimId, ctx, {
          eraIndex: ctx.atlasEra.index,
          gatewayEndpoints,
        });
        compiledChunks.push({ chunkX, chunkZ, nbt: nbtChunk });
      }
      const fullPath = join(regDir, mcaName);
      const res = writeRegionFile(fullPath, compiledChunks);
      dimFiles.push({
        file: mcaName,
        relativePath: fullPath.slice(outDir.length + 1),
        bytes: res.bytes,
        chunks: res.chunkCount,
      });
      dimChunkCount += res.chunkCount;
      totalChunks += res.chunkCount;
      totalMcaFiles += 1;
    }

    dimensionOutputs[dimId] = {
      regionDir: regDir.slice(outDir.length + 1),
      chunkCount: dimChunkCount,
      mcaFiles: dimFiles,
    };
  }

  // 4. Write gzipped level.dat (spawn at Ul'dah if present, else first Source region)
  const spawnRegion =
    selectedRegions.find((r) => r.id === "uldah") ||
    selectedRegions.find((r) => r.dimension === "etheirys:source") ||
    selectedRegions[0];

  const spawnX = Math.round(spawnRegion.center.x);
  const spawnY = Math.round((spawnRegion.center.y ?? spawnRegion.elevation_m ?? 80) + 2);
  const spawnZ = Math.round(spawnRegion.center.z);

  const levelNbt = createLevelDatNbt({
    levelName,
    spawnX,
    spawnY,
    spawnZ,
    eraId: ctx.atlasEra.id,
  });
  const levelDatInfo = writeLevelDat(join(outDir, "level.dat"), levelNbt);

  // 5. Write manifest.json with Conservation-of-Stone verification
  const manifest = {
    generator: "etheirys-mc-region-builder",
    version: "0.1.0",
    era: {
      id: ctx.atlasEra.id,
      index: ctx.atlasEra.index,
      name: ctx.atlasEra.name,
      world_source_era: ctx.worldSource.stack.era.id,
    },
    spawn: {
      region: spawnRegion.id,
      dimension: spawnRegion.dimension,
      x: spawnX,
      y: spawnY,
      z: spawnZ,
    },
    radius_chunks: rChunks,
    totals: {
      regions_built: selectedRegions.length,
      chunks_built: totalChunks,
      mca_files: totalMcaFiles,
      active_dimensions_in_datapack: ACTIVE_DIMENSIONS.length,
      gateways_in_datapack: ctx.atlas.gateways.length,
      visit_functions_in_datapack: ctx.atlas.regions.length,
    },
    conservation_of_stone: {
      ok: ctx.worldSource.provenance.ok,
      core_hash: ctx.worldSource.core_hash,
      totals: ctx.worldSource.provenance.totals,
    },
    level_dat: {
      raw_bytes: levelDatInfo.rawBytes,
      gzip_bytes: levelDatInfo.gzipBytes,
    },
    datapack: datapackSummary,
    regions: selectedRegions.map((r) => ({
      id: r.id,
      name: r.name,
      expansion: r.expansion,
      dimension: r.dimension,
      center: r.center,
    })),
    dimensions: dimensionOutputs,
    gateways: ctx.atlas.gateways.map((g) => ({
      id: g.id,
      name: g.name,
      from: g.from,
      to: g.to,
      bidirectional: g.bidirectional,
      eras: g.eras,
    })),
  };

  writeFileSync(join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
  return manifest;
}
