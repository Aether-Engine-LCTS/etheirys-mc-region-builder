// Full-World Etheirys Minecraft Datapack Generator (Java Edition 1.21+ / pack_format 61).
// Emits:
//   - pack.mcmeta
//   - 5 active custom dimensions + dimension_types (source, first, thirteenth, mare_lamentorum, ultima_thule)
//   - load.mcfunction & tick.mcfunction + minecraft:load / minecraft:tick function tags
//   - All 15 dimensional gateway functions (+ bidirectional return functions) with Era scoreboard gating
//   - All 8 Era switching functions (etheirys:era/<era_id>)
//   - All 111 region explorer functions (etheirys:visit/<region_id>)
//   - geyser-mappings.json sidecar for cross-play Bedrock/console support
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const PACK_FORMAT = 61;

export const ACTIVE_DIMENSIONS = [
  {
    id: "etheirys:source",
    key: "source",
    runtimeMcDimension: "minecraft:overworld",
    description: "The Source (Etheirys) — full continuous planet surface",
    dimensionType: {
      ultrawarm: false,
      natural: true,
      coordinate_scale: 1.0,
      has_skylight: true,
      has_ceiling: false,
      ambient_light: 0.0,
      piglin_safe: false,
      bed_works: true,
      respawn_anchor_works: false,
      has_raids: true,
      logical_height: 384,
      min_y: -64,
      height: 384,
      infiniburn: "#minecraft:infiniburn_overworld",
      effects: "minecraft:overworld",
      monster_spawn_light_level: { type: "minecraft:uniform", min_inclusive: 0, max_inclusive: 7 },
      monster_spawn_block_light_limit: 0,
    },
    flatBiome: "minecraft:plains",
  },
  {
    id: "etheirys:first",
    key: "first",
    runtimeMcDimension: "etheirys:first",
    description: "The First (Norvrandt & The Empty) — Light-aspected sky",
    dimensionType: {
      ultrawarm: false,
      natural: true,
      coordinate_scale: 1.0,
      has_skylight: true,
      has_ceiling: false,
      ambient_light: 0.35,
      fixed_time: 6000,
      piglin_safe: false,
      bed_works: true,
      respawn_anchor_works: false,
      has_raids: false,
      logical_height: 384,
      min_y: -64,
      height: 384,
      infiniburn: "#minecraft:infiniburn_overworld",
      effects: "minecraft:overworld",
      monster_spawn_light_level: 0,
      monster_spawn_block_light_limit: 0,
    },
    flatBiome: "minecraft:plains",
  },
  {
    id: "etheirys:thirteenth",
    key: "thirteenth",
    runtimeMcDimension: "etheirys:thirteenth",
    description: "The Thirteenth (The Void) — eternal Void dusk",
    dimensionType: {
      ultrawarm: false,
      natural: false,
      coordinate_scale: 1.0,
      has_skylight: false,
      has_ceiling: false,
      ambient_light: 0.08,
      fixed_time: 18000,
      piglin_safe: true,
      bed_works: false,
      respawn_anchor_works: true,
      has_raids: false,
      logical_height: 384,
      min_y: -64,
      height: 384,
      infiniburn: "#minecraft:infiniburn_nether",
      effects: "minecraft:the_nether",
      monster_spawn_light_level: 7,
      monster_spawn_block_light_limit: 7,
    },
    flatBiome: "minecraft:basalt_deltas",
  },
  {
    id: "etheirys:mare_lamentorum",
    key: "mare_lamentorum",
    runtimeMcDimension: "etheirys:mare_lamentorum",
    description: "Mare Lamentorum (The Moon) — low-ambient lunar sky",
    dimensionType: {
      ultrawarm: false,
      natural: false,
      coordinate_scale: 1.0,
      has_skylight: true,
      has_ceiling: false,
      ambient_light: 0.12,
      fixed_time: 18000,
      piglin_safe: false,
      bed_works: true,
      respawn_anchor_works: true,
      has_raids: false,
      logical_height: 384,
      min_y: -64,
      height: 384,
      infiniburn: "#minecraft:infiniburn_end",
      effects: "minecraft:the_end",
      monster_spawn_light_level: 0,
      monster_spawn_block_light_limit: 0,
    },
    flatBiome: "minecraft:end_barrens",
  },
  {
    id: "etheirys:ultima_thule",
    key: "ultima_thule",
    runtimeMcDimension: "etheirys:ultima_thule",
    description: "Ultima Thule — edge of creation deep-space sky",
    dimensionType: {
      ultrawarm: false,
      natural: false,
      coordinate_scale: 1.0,
      has_skylight: false,
      has_ceiling: false,
      ambient_light: 0.15,
      fixed_time: 18000,
      piglin_safe: false,
      bed_works: true,
      respawn_anchor_works: true,
      has_raids: false,
      logical_height: 384,
      min_y: -64,
      height: 384,
      infiniburn: "#minecraft:infiniburn_end",
      effects: "minecraft:the_end",
      monster_spawn_light_level: 0,
      monster_spawn_block_light_limit: 0,
    },
    flatBiome: "minecraft:the_end",
  },
];

export function mapDimensionToRuntimeMc(dimensionId) {
  if (dimensionId === "etheirys:source") return "minecraft:overworld";
  return dimensionId;
}

function writeOut(filePath, content) {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, content, "utf8");
}

function gatewayVisuals(aspect = "astral") {
  switch (aspect) {
    case "void":
    case "darkness":
      return { particle: "minecraft:reverse_portal", sound: "minecraft:block.portal.travel" };
    case "light":
      return { particle: "minecraft:end_rod", sound: "minecraft:block.beacon.activate" };
    case "aether":
    case "astral":
    case "dynamis":
      return { particle: "minecraft:enchant", sound: "minecraft:entity.enderman.teleport" };
    default:
      return { particle: "minecraft:portal", sound: "minecraft:block.portal.travel" };
  }
}

function eraIndexMap(eras) {
  const m = new Map();
  for (const e of eras) m.set(e.id, e.index);
  return m;
}

function minEraIndexForGateway(gw, eraMap) {
  if (!Array.isArray(gw.eras) || gw.eras.length === 0) return 0;
  let minIdx = Infinity;
  for (const eid of gw.eras) {
    const idx = eraMap.get(eid);
    if (idx !== undefined && idx < minIdx) minIdx = idx;
  }
  return Number.isFinite(minIdx) ? minIdx : 0;
}

function escapeTellraw(str) {
  return JSON.stringify(String(str));
}

function makeGatewayFunction({ gw, direction, target, minEraIdx }) {
  const vis = gatewayVisuals(gw.aether_aspect);
  const targetDim = mapDimensionToRuntimeMc(target.dimension);
  const tx = Math.round(target.x);
  const ty = Math.min(310, Math.max(-60, Math.round(target.y)));
  const tz = Math.round(target.z);
  const label = direction === "forward" ? gw.name : `Return: ${gw.name}`;

  return [
    `# Gateway: ${gw.id} (${direction})`,
    `# ${gw.name}`,
    `# Active from era index >= ${minEraIdx} (${(gw.eras || []).join(", ")})`,
    `execute unless score #world etheirys_era matches ${minEraIdx}.. run tellraw @s {"text":"[Etheirys] Gateway '${gw.id}' is sealed in the current Era (requires era >= ${minEraIdx}).","color":"gray"}`,
    `execute if score #world etheirys_era matches ${minEraIdx}.. run particle ${vis.particle} ~ ~1 ~ 0.8 1.2 0.8 0.05 40 normal`,
    `execute if score #world etheirys_era matches ${minEraIdx}.. run playsound ${vis.sound} master @s ~ ~ ~ 0.8 1.0`,
    `execute if score #world etheirys_era matches ${minEraIdx}.. run scoreboard players set @s etheirys_gw_cd 60`,
    `execute if score #world etheirys_era matches ${minEraIdx}.. in ${targetDim} run tp @s ${tx} ${ty} ${tz}`,
    `execute if score #world etheirys_era matches ${minEraIdx}.. at @s run particle ${vis.particle} ~ ~1 ~ 0.8 1.2 0.8 0.05 40 normal`,
    `execute if score #world etheirys_era matches ${minEraIdx}.. at @s run playsound ${vis.sound} master @s ~ ~ ~ 0.8 1.15`,
    `execute if score #world etheirys_era matches ${minEraIdx}.. run tellraw @s {"text":${escapeTellraw("[Etheirys] Crossed gateway: " + label)},"color":"aqua"}`,
    "",
  ].join("\n");
}

/**
 * Generate the full etheirys_world Minecraft datapack into outDir.
 */
export function buildDatapack(ctx, outDir, opts = {}) {
  const era = ctx.atlasEra;
  const atlas = ctx.atlas;
  const eraMap = eraIndexMap(atlas.eras);
  const filesWritten = [];

  const emit = (relPath, content) => {
    const full = join(outDir, relPath);
    writeOut(full, content);
    filesWritten.push(relPath);
  };

  // 1. pack.mcmeta
  emit(
    "pack.mcmeta",
    JSON.stringify(
      {
        pack: {
          pack_format: PACK_FORMAT,
          description: `Etheirys Full-World Datapack (${era.id}) — 5 Active Dimensions, ${atlas.gateways.length} Gateways, ${atlas.regions.length} Regions`,
        },
      },
      null,
      2
    ) + "\n"
  );

  // 2. Active custom dimension_type & dimension JSON files (all 5 active dimensions)
  for (const dim of ACTIVE_DIMENSIONS) {
    emit(
      `data/etheirys/dimension_type/${dim.key}.json`,
      JSON.stringify(dim.dimensionType, null, 2) + "\n"
    );
    emit(
      `data/etheirys/dimension/${dim.key}.json`,
      JSON.stringify(
        {
          type: dim.id,
          generator: {
            type: "minecraft:flat",
            settings: {
              biome: dim.flatBiome,
              lakes: false,
              features: false,
              layers: [
                { block: "minecraft:bedrock", height: 1 },
                { block: "minecraft:deepslate", height: 63 },
              ],
            },
          },
        },
        null,
        2
      ) + "\n"
    );
  }

  // 3. Minecraft load & tick function tags
  emit(
    "data/minecraft/tags/function/load.json",
    JSON.stringify({ values: ["etheirys:load"] }, null, 2) + "\n"
  );
  emit(
    "data/minecraft/tags/function/tick.json",
    JSON.stringify({ values: ["etheirys:tick"] }, null, 2) + "\n"
  );

  // 4. load.mcfunction
  emit(
    "data/etheirys/function/load.mcfunction",
    [
      "# Etheirys World Datapack initialization",
      'scoreboard objectives add etheirys_era dummy "Etheirys Era"',
      'scoreboard objectives add etheirys_gw_cd dummy "Gateway Cooldown"',
      `execute unless score #world etheirys_era matches 0..7 run scoreboard players set #world etheirys_era ${era.index}`,
      `tellraw @a {"text":${escapeTellraw(`[Etheirys] Loaded full-world datapack (Era ${era.index}: ${era.id}). Use /function etheirys:visit/<region> or step into any Gateway Shrine.`)},"color":"gold"}`,
      "",
    ].join("\n")
  );

  // 5. Gateway functions & tick proximity triggers
  const tickLines = [
    "# Etheirys Dimensional Gateway proximity & cooldown tick",
    "scoreboard players remove @a[scores={etheirys_gw_cd=1..}] etheirys_gw_cd 1",
    "scoreboard players add @a etheirys_gw_cd 0",
    "",
  ];

  for (const gw of atlas.gateways) {
    const minEraIdx = minEraIndexForGateway(gw, eraMap);

    // Forward gateway function
    emit(
      `data/etheirys/function/gateways/${gw.id}.mcfunction`,
      makeGatewayFunction({ gw, direction: "forward", target: gw.to, minEraIdx })
    );

    const fromDim = mapDimensionToRuntimeMc(gw.from.dimension);
    const fx = Math.round(gw.from.x);
    const fy = Math.min(310, Math.max(-60, Math.round(gw.from.y)));
    const fz = Math.round(gw.from.z);
    tickLines.push(
      `execute in ${fromDim} as @a[x=${fx},y=${fy},z=${fz},distance=..3.5,scores={etheirys_gw_cd=..0}] if score #world etheirys_era matches ${minEraIdx}.. run function etheirys:gateways/${gw.id}`
    );

    // Bidirectional return gateway function
    if (gw.bidirectional) {
      emit(
        `data/etheirys/function/gateways/${gw.id}_return.mcfunction`,
        makeGatewayFunction({ gw, direction: "return", target: gw.from, minEraIdx })
      );
      const toDim = mapDimensionToRuntimeMc(gw.to.dimension);
      const tx = Math.round(gw.to.x);
      const ty = Math.min(310, Math.max(-60, Math.round(gw.to.y)));
      const tz = Math.round(gw.to.z);
      tickLines.push(
        `execute in ${toDim} as @a[x=${tx},y=${ty},z=${tz},distance=..3.5,scores={etheirys_gw_cd=..0}] if score #world etheirys_era matches ${minEraIdx}.. run function etheirys:gateways/${gw.id}_return`
      );
    }
  }
  tickLines.push("");
  emit("data/etheirys/function/tick.mcfunction", tickLines.join("\n"));

  // 6. Era switching functions (all 8 eras)
  for (const e of atlas.eras) {
    emit(
      `data/etheirys/function/era/${e.id}.mcfunction`,
      [
        `# Switch active Etheirys Time-Travel Era to ${e.name}`,
        `scoreboard players set #world etheirys_era ${e.index}`,
        `tellraw @a {"text":${escapeTellraw(`[Etheirys] Active Era switched to ${e.name} (${e.id}).`)},"color":"yellow"}`,
        "",
      ].join("\n")
    );
  }

  // 7. Explorer helper functions for all 111 regions
  for (const r of atlas.regions) {
    const mcDim = mapDimensionToRuntimeMc(r.dimension);
    const rx = Math.round(r.center.x);
    const ry = Math.min(310, Math.max(-60, Math.round((r.center.y ?? r.elevation_m ?? 80) + 2)));
    const rz = Math.round(r.center.z);
    emit(
      `data/etheirys/function/visit/${r.id}.mcfunction`,
      [
        `# Visit ${r.name} (${r.expansion} — ${r.dimension})`,
        `execute in ${mcDim} run tp @s ${rx} ${ry} ${rz}`,
        `tellraw @s {"text":${escapeTellraw(`[Etheirys] Arrived at ${r.name} [${r.expansion} | ${r.dimension}] (${rx}, ${ry}, ${rz})`)},"color":"green"}`,
        "",
      ].join("\n")
    );
  }

  // 8. Geyser cross-play mappings sidecar
  const geyserMappings = {
    format_version: 1,
    note: "Geyser / Bedrock cross-play mappings for Etheirys materials and dimensional gateway shrines.",
    era: era.id,
    blocks: Object.fromEntries(
      ctx.worldSource.materials.materials.map((m) => [
        m.id,
        {
          java_block: m.minecraft_java,
          bedrock_base_block: m.geyser_bedrock?.base_block || m.minecraft_java,
          custom: Boolean(m.geyser_bedrock?.custom),
          emc: m.emc,
        },
      ])
    ),
    gateways: atlas.gateways.map((gw) => ({
      id: gw.id,
      name: gw.name,
      aspect: gw.aether_aspect || "astral",
      shrine_anchor_block: "minecraft:lodestone",
      from: { ...gw.from, mc_dimension: mapDimensionToRuntimeMc(gw.from.dimension) },
      to: { ...gw.to, mc_dimension: mapDimensionToRuntimeMc(gw.to.dimension) },
      min_era_index: minEraIndexForGateway(gw, eraMap),
    })),
  };
  emit("geyser-mappings.json", JSON.stringify(geyserMappings, null, 2) + "\n");

  return {
    outDir,
    packFormat: PACK_FORMAT,
    era: era.id,
    dimensions: ACTIVE_DIMENSIONS.map((d) => d.id),
    gatewayCount: atlas.gateways.length,
    eraCount: atlas.eras.length,
    regionVisitCount: atlas.regions.length,
    fileCount: filesWritten.length,
  };
}
