// End-to-end Bedrock 1.26.70+ true 1:1 Etheirys .mcworld compiler.
// Combines atlas_layout.json, real FFXIV multi-layer heightmaps/structures, Bedrock LevelDB SSTables,
// and an embedded 1.26.70 custom-dimension Behavior Pack (1,024-block void dims + Moon flight script).
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { deterministicUuid, buildPackIconPng } from "./bedrock.mjs";
import { BedrockLevelDbWriter, encodeBedrockLevelDat } from "./bedrock-leveldb.mjs";
import { voxelizeZoneToBedrock } from "./export-voxelizer.mjs";

export const MCWORLD_BP_VERSION = [1, 0, 0];
export const MCWORLD_ENGINE_VERSION = [1, 26, 70];
export const MCWORLD_SCRIPT_SERVER_VERSION = "1.17.0"; // Stable @minecraft/server (no Beta APIs required)

/**
 * Default LevelDB dimension ID mapping.
 * NOTE: Overworld (null) uses verified 9/10-byte keys; custom dimension numeric IDs (>= 3)
 * are configurable because Bedrock 1.26.70's internal LevelDB dimId registry for JSON custom
 * dimensions is not publicly documented and should be probed on a live 26.71 client if needed.
 */
export const DEFAULT_DIMENSION_ID_MAP = {
  "etheirys:source": null,  // Overworld verified 9/10-byte keys by default (or set to probed custom dimId)
  "etheirys:first": 3,
  "etheirys:cosmos": 4,
  "etheirys:special": 5,
};

export function buildEmbeddedBehaviorPack(bpDir, layout, selectedZones) {
  fs.mkdirSync(path.join(bpDir, "dimensions"), { recursive: true });
  fs.mkdirSync(path.join(bpDir, "scripts"), { recursive: true });

  const bpHeaderUuid = deterministicUuid("etheirys-mcworld-bp-header-v1");
  const bpDataUuid = deterministicUuid("etheirys-mcworld-bp-data-v1");
  const bpScriptUuid = deterministicUuid("etheirys-mcworld-bp-script-v1");

  const manifest = {
    format_version: 2,
    header: {
      name: "Etheirys 1:1 — Custom Dimensions & Aetherytes",
      description: "True 1:1 scale Etheirys custom void dimensions (-512..+512), Aetheryte fast-travel, zone-line portals, and upper-atmosphere flight to Mare Lamentorum.",
      uuid: bpHeaderUuid,
      version: MCWORLD_BP_VERSION,
      min_engine_version: MCWORLD_ENGINE_VERSION,
    },
    modules: [
      { type: "data", uuid: bpDataUuid, version: MCWORLD_BP_VERSION },
      {
        type: "script",
        language: "javascript",
        uuid: bpScriptUuid,
        version: MCWORLD_BP_VERSION,
        entry: "scripts/main.js",
      },
    ],
    dependencies: [
      { module_name: "@minecraft/server", version: MCWORLD_SCRIPT_SERVER_VERSION },
    ],
  };
  fs.writeFileSync(path.join(bpDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
  fs.writeFileSync(path.join(bpDir, "pack_icon.png"), buildPackIconPng());

  // Write BP/dimensions/*.json for all 4 custom 1024-block void dimensions (Bedrock 1.26.70 schema)
  for (const dim of layout.dimensions) {
    const file = dim.id.replace(":", "_") + ".json";
    const dimJson = {
      format_version: "1.26.70",
      "minecraft:dimension": {
        description: { identifier: dim.id },
        components: {
          "minecraft:generation": { generator_type: "void" },
          "minecraft:dimension_height": {
            min_y: dim.bedrock.min_y,
            height_range: dim.bedrock.height_range,
          },
          "minecraft:default_biome": { biome: dim.bedrock.default_biome },
        },
      },
    };
    fs.writeFileSync(path.join(bpDir, "dimensions", file), JSON.stringify(dimJson, null, 2) + "\n", "utf8");
  }

  // Build compact Aetheryte & Gateway data for scripts/main.js
  const aetherytes = {};
  for (const z of selectedZones) {
    if (z.aetherytes && z.aetherytes.length > 0) {
      const a = z.aetherytes[0];
      aetherytes[z.territoryId] = {
        name: z.placeName,
        dim: z.dimension,
        x: Math.round(a.worldX),
        y: Math.round(a.bedrockY) + 2,
        z: Math.round(a.worldZ),
      };
    } else {
      aetherytes[z.territoryId] = {
        name: z.placeName,
        dim: z.dimension,
        x: Math.round((z.worldBounds.minX + z.worldBounds.maxX) / 2),
        y: Math.round(z.heightStats.medianY + z.bedrockYOffset) + 2,
        z: Math.round((z.worldBounds.minZ + z.worldBounds.maxZ) / 2),
      };
    }
  }

  const moonGw = layout.dimensionGateways.find((g) => g.id === "source-upper-atmosphere-to-moon");
  const descentGw = layout.dimensionGateways.find((g) => g.id === "moon-descent-to-source");

  const scriptMain = `// Etheirys 1:1 Bedrock 1.26.70+ Runtime Script (stable @minecraft/server)
// Features: Aetheryte fast-travel (/scriptevent etheirys:aetheryte <id>), high-altitude Source -> Moon flight.
import { world, system } from "@minecraft/server";

const AETHERYTES = ${JSON.stringify(aetherytes)};
const MOON_DEST = ${JSON.stringify(moonGw?.destination || { x: 0, bedrockY: 80, z: 0 })};
const DESCENT_DEST = ${JSON.stringify(descentGw?.destination || { x: 0, bedrockY: 440, z: 0 })};
const MOON_TRIGGER_Y = ${moonGw?.minBedrockY ?? 480};

function safeGetDimension(id) {
  try { return world.getDimension(id); } catch { return world.getDimension("minecraft:overworld"); }
}

// High-altitude orbital transition: fly/build above Y=480 in Source -> Mare Lamentorum (Moon)
system.runInterval(() => {
  for (const player of world.getAllPlayers()) {
    const loc = player.location;
    const dimId = player.dimension.id;
    if ((dimId === "etheirys:source" || dimId === "minecraft:overworld") && loc.y >= MOON_TRIGGER_Y) {
      const cosmos = safeGetDimension("etheirys:cosmos");
      player.teleport({ x: MOON_DEST.x, y: MOON_DEST.bedrockY, z: MOON_DEST.z }, { dimension: cosmos });
      player.sendMessage("§b[Etheirys] §fBreaking atmosphere — welcome to Mare Lamentorum!");
    } else if (dimId === "etheirys:cosmos" && loc.y <= -480) {
      const source = safeGetDimension("etheirys:source");
      player.teleport({ x: DESCENT_DEST.x, y: DESCENT_DEST.bedrockY, z: DESCENT_DEST.z }, { dimension: source });
      player.sendMessage("§b[Etheirys] §fRe-entering Etheirys atmosphere...");
    }
  }
}, 20);

// Aetheryte fast-travel: /scriptevent etheirys:aetheryte <territoryId>
system.afterEvents.scriptEventReceive.subscribe((ev) => {
  if (!ev.sourceEntity) return;
  if (ev.id === "etheirys:aetheryte") {
    const target = AETHERYTES[ev.message.trim()];
    if (!target) {
      ev.sourceEntity.sendMessage("§c[Etheirys] Unknown territoryId: " + ev.message);
      return;
    }
    const dim = safeGetDimension(target.dim);
    ev.sourceEntity.teleport({ x: target.x, y: target.y, z: target.z }, { dimension: dim });
    ev.sourceEntity.sendMessage("§b[Aetheryte] §fAttuned to " + target.name + " (" + target.dim + ")");
  }
});
`;
  fs.writeFileSync(path.join(bpDir, "scripts", "main.js"), scriptMain, "utf8");

  return { uuid: bpHeaderUuid, version: MCWORLD_BP_VERSION };
}

export function buildEmbeddedResourcePack(rpDir) {
  fs.mkdirSync(path.join(rpDir, "texts"), { recursive: true });
  const rpHeaderUuid = deterministicUuid("etheirys-mcworld-rp-header-v1");
  const rpResUuid = deterministicUuid("etheirys-mcworld-rp-res-v1");
  const manifest = {
    format_version: 2,
    header: {
      name: "Etheirys 1:1 — Resource Pack",
      description: "Resource pack for Etheirys 1:1 Bedrock world.",
      uuid: rpHeaderUuid,
      version: MCWORLD_BP_VERSION,
      min_engine_version: MCWORLD_ENGINE_VERSION,
    },
    modules: [{ type: "resources", uuid: rpResUuid, version: MCWORLD_BP_VERSION }],
  };
  fs.writeFileSync(path.join(rpDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
  fs.writeFileSync(path.join(rpDir, "pack_icon.png"), buildPackIconPng());
  fs.writeFileSync(path.join(rpDir, "texts", "languages.json"), JSON.stringify(["en_US"]) + "\n", "utf8");
  fs.writeFileSync(path.join(rpDir, "texts", "en_US.lang"), "pack.name=Etheirys 1:1\n", "utf8");
  return { uuid: rpHeaderUuid, version: MCWORLD_BP_VERSION };
}

/**
 * Compile selected zones (or all 148 zones) into a Bedrock 1.26.70+ .mcworld package.
 */
export function compileEtheirysMcworld({
  layoutPath,
  exportDir,
  workDir,
  mcworldPath,
  territoryIds = null,
  levelName = "Etheirys 1:1",
  dimensionIdMap = DEFAULT_DIMENSION_ID_MAP,
  flushBytes = 16 * 1024 * 1024,
  includeStructures = true,
} = {}) {
  const t0 = performance.now();
  const layout = JSON.parse(fs.readFileSync(layoutPath, "utf8"));
  const selectedZones = territoryIds
    ? layout.zones.filter((z) => territoryIds.includes(z.territoryId))
    : layout.zones;

  if (selectedZones.length === 0) {
    throw new Error("No zones matched territoryIds");
  }

  fs.rmSync(workDir, { recursive: true, force: true });
  fs.mkdirSync(workDir, { recursive: true });

  // Choose spawn at first zone's first aetheryte (or zone center)
  const spawnZone = selectedZones[0];
  let spawnX = Math.round((spawnZone.worldBounds.minX + spawnZone.worldBounds.maxX) / 2);
  let spawnY = Math.round(spawnZone.heightStats.medianY + spawnZone.bedrockYOffset) + 4;
  let spawnZ = Math.round((spawnZone.worldBounds.minZ + spawnZone.worldBounds.maxZ) / 2);
  if (spawnZone.aetherytes && spawnZone.aetherytes.length > 0) {
    spawnX = Math.round(spawnZone.aetherytes[0].worldX);
    spawnY = Math.round(spawnZone.aetherytes[0].bedrockY) + 3;
    spawnZ = Math.round(spawnZone.aetherytes[0].worldZ);
  }

  // 1. Embedded Behavior Pack & Resource Pack
  const bpMeta = buildEmbeddedBehaviorPack(path.join(workDir, "behavior_packs", "etheirys_bp"), layout, selectedZones);
  const rpMeta = buildEmbeddedResourcePack(path.join(workDir, "resource_packs", "etheirys_rp"));
  fs.writeFileSync(
    path.join(workDir, "world_behavior_packs.json"),
    JSON.stringify([{ pack_id: bpMeta.uuid, version: bpMeta.version }], null, 2) + "\n",
    "utf8"
  );
  fs.writeFileSync(
    path.join(workDir, "world_resource_packs.json"),
    JSON.stringify([{ pack_id: rpMeta.uuid, version: rpMeta.version }], null, 2) + "\n",
    "utf8"
  );
  fs.writeFileSync(path.join(workDir, "levelname.txt"), levelName, "utf8");
  fs.writeFileSync(
    path.join(workDir, "level.dat"),
    encodeBedrockLevelDat({ levelName, spawnX, spawnY, spawnZ, gameType: 1, generator: 2 })
  );

  // 2. Voxelize zones into Bedrock LevelDB
  const dbWriter = new BedrockLevelDbWriter(path.join(workDir, "db"), { flushBytes, useCompression: true });
  const zoneStats = [];
  let peakRssBytes = process.memoryUsage().rss;

  for (const z of selectedZones) {
    const dimId = Object.prototype.hasOwnProperty.call(dimensionIdMap, z.dimension)
      ? dimensionIdMap[z.dimension]
      : null;
    const isOverworld = dimId === null || dimId === 0;
    const stats = voxelizeZoneToBedrock(z, exportDir, dbWriter, {
      dimId,
      minY: isOverworld ? -64 : -512,
      maxY: isOverworld ? 320 : 512,
      sectionCount: isOverworld ? 24 : 64,
      includeStructures,
    });
    zoneStats.push(stats);
    const rss = process.memoryUsage().rss;
    if (rss > peakRssBytes) peakRssBytes = rss;
  }

  const dbStats = dbWriter.close();
  const rssAfterClose = process.memoryUsage().rss;
  if (rssAfterClose > peakRssBytes) peakRssBytes = rssAfterClose;

  // 3. Package into .mcworld ZIP archive
  let mcworldBytes = 0;
  if (mcworldPath) {
    fs.mkdirSync(path.dirname(mcworldPath), { recursive: true });
    if (fs.existsSync(mcworldPath)) fs.unlinkSync(mcworldPath);
    execFileSync("python3", [
      "-c",
      "import os, sys, zipfile; src, dst = sys.argv[1], sys.argv[2]; zf = zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED, compresslevel=6); [zf.write(os.path.join(r, f), os.path.relpath(os.path.join(r, f), src)) for r, _, fs in os.walk(src) for f in sorted(fs)]; zf.close()",
      workDir,
      mcworldPath,
    ]);
    mcworldBytes = fs.statSync(mcworldPath).size;
  }

  const elapsedMs = performance.now() - t0;
  const totalChunks = zoneStats.reduce((s, z) => s + z.chunksWritten, 0);
  const totalSubChunks = zoneStats.reduce((s, z) => s + z.subChunksWritten, 0);
  const totalColumns = zoneStats.reduce((s, z) => s + z.columnsFilled, 0);

  return {
    zonesCompiled: zoneStats.length,
    zoneStats,
    totalChunks,
    totalSubChunks,
    totalColumns,
    dbStats,
    mcworldPath: mcworldPath || null,
    mcworldBytes,
    elapsedMs: +elapsedMs.toFixed(1),
    chunksPerSec: +(totalChunks / (elapsedMs / 1000)).toFixed(1),
    peakRssMB: +(peakRssBytes / (1024 * 1024)).toFixed(1),
    spawn: { x: spawnX, y: spawnY, z: spawnZ },
  };
}
