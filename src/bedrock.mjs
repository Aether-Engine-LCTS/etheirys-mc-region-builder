// Native Minecraft Bedrock Edition add-on generator for Etheirys (v0.2.0: native custom dimensions + Script API).
// Writes two sibling folders into outDir:
//   etheirys_bp/  behavior pack:
//     - manifest.json (format_version 2, data + script modules, @minecraft/server beta + etheirys_rp [0,2,0])
//     - dimensions/etheirys_{first,thirteenth,mare_lamentorum,ultima_thule}.json (Bedrock 26.x format_version 1.26.70)
//     - scripts/main.js (@minecraft/server native dimension router, safety platform, ticking area & terrain stamper)
//     - functions/visit, build, gateways, era, help, tick, build_dispatch, etheirys_init
//   etheirys_rp/  resource pack:
//     - manifest.json ([0, 2, 0]), pack_icon.png, texts/languages.json, texts/en_US.lang
// Zip both folders together (at the zip root) as .mcaddon to import both in one shot.
import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";

import { renderBedrockScriptMain } from "./bedrock-script.mjs";
import {
  buildOwnerOf,
  buildRegionFunction,
  computeOverlapPlan,
  regionNumericIds,
  arrivalSurfaceY,
} from "./bedrock-terrain.mjs";

export const BEDROCK_PACK_VERSION = [0, 3, 0];
export const BEDROCK_BUILD_DELAY_TICKS = 20;
export const BEDROCK_MIN_ENGINE_VERSION = [1, 21, 120];
export const BEDROCK_DIMENSION_FORMAT_VERSION = "1.26.70";
export const BEDROCK_SCRIPT_SERVER_VERSION = "beta";

/**
 * Native Bedrock 26.x custom dimensions (BP/dimensions/*.json).
 * The Source maps to minecraft:overworld so players spawn directly on Etheirys.
 * Verified against https://wiki.bedrock.dev/world-generation/dimensions.html:
 *   - format_version: "1.26.70"
 *   - minecraft:generation.generator_type: "void"
 *   - minecraft:dimension_height: min_y in [-512, 512], height_range in [16, 1024] multiple of 16, min_y + height_range <= 512
 *   - minecraft:default_biome.biome: valid Bedrock biome id
 */
export const BEDROCK_CUSTOM_DIMENSIONS = [
  {
    id: "etheirys:first",
    file: "etheirys_first.json",
    name: "The First (Norvrandt)",
    min_y: -64,
    height_range: 384,
    default_biome: "minecraft:plains",
  },
  {
    id: "etheirys:thirteenth",
    file: "etheirys_thirteenth.json",
    name: "The Thirteenth (The Void)",
    min_y: -64,
    height_range: 384,
    default_biome: "minecraft:basalt_deltas",
  },
  {
    id: "etheirys:mare_lamentorum",
    file: "etheirys_mare_lamentorum.json",
    name: "Mare Lamentorum (The Moon)",
    min_y: -64,
    height_range: 576, // top = 512 (full Bedrock 26.x ceiling)
    default_biome: "minecraft:the_end",
  },
  {
    id: "etheirys:ultima_thule",
    file: "etheirys_ultima_thule.json",
    name: "Ultima Thule (Deep Space)",
    min_y: -64,
    height_range: 576, // top = 512 (full Bedrock 26.x ceiling)
    default_biome: "minecraft:the_end",
  },
];

const CUSTOM_DIM_IDS = new Set(BEDROCK_CUSTOM_DIMENSIONS.map((d) => d.id));

export function mapBedrockRuntimeDimension(dimId) {
  if (dimId === "etheirys:source") return "minecraft:overworld";
  if (CUSTOM_DIM_IDS.has(dimId)) return dimId;
  return "minecraft:overworld";
}

export function isCustomBedrockDimension(dimId) {
  return CUSTOM_DIM_IDS.has(dimId);
}

/** Build one BP/dimensions/<file>.json object matching the Bedrock 26.x schema. */
export function buildBedrockDimensionJson(spec) {
  return {
    format_version: BEDROCK_DIMENSION_FORMAT_VERSION,
    "minecraft:dimension": {
      description: {
        identifier: spec.id,
      },
      components: {
        "minecraft:generation": {
          generator_type: "void",
        },
        "minecraft:dimension_height": {
          min_y: spec.min_y,
          height_range: spec.height_range,
        },
        "minecraft:default_biome": {
          biome: spec.default_biome,
        },
      },
    },
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Deterministic RFC 4122 name-based UUID (version 5, SHA-1) — stable across rebuilds. */
export function deterministicUuid(name) {
  const h = createHash("sha1").update(`etheirys-mc-region-builder:${name}`, "utf8").digest();
  const b = Buffer.from(h.subarray(0, 16));
  b[6] = (b[6] & 0x0f) | 0x50;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = b.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function isValidUuid(s) {
  return typeof s === "string" && UUID_RE.test(s);
}

export function buildBedrockManifest(ctx) {
  const ver = BEDROCK_PACK_VERSION.join(".");
  const atlas = ctx.atlas;
  return {
    format_version: 2,
    header: {
      name: "Etheirys World Explorer (Bedrock) v" + ver + " (BP)",
      description:
        "Etheirys full-world explorer Behavior Pack: 5 native Bedrock dimensions, " +
        atlas.regions.length +
        " regions, " +
        atlas.gateways.length +
        " dimensional gateways, and " +
        atlas.eras.length +
        " Time-Travel Eras. Enable Beta APIs in Experiments.",
      uuid: deterministicUuid("bedrock-behavior-pack/header"),
      version: BEDROCK_PACK_VERSION,
      min_engine_version: BEDROCK_MIN_ENGINE_VERSION,
    },
    modules: [
      {
        type: "data",
        uuid: deterministicUuid("bedrock-behavior-pack/data-module"),
        version: BEDROCK_PACK_VERSION,
      },
      {
        type: "script",
        language: "javascript",
        uuid: deterministicUuid("bedrock-behavior-pack/script-module"),
        version: BEDROCK_PACK_VERSION,
        entry: "scripts/main.js",
      },
    ],
    metadata: {
      authors: ["Glasswing", "Aether-Engine-LCTS"],
      license: "MIT",
    },
    dependencies: [
      {
        uuid: deterministicUuid("bedrock-resource-pack/header"),
        version: BEDROCK_PACK_VERSION,
      },
      {
        module_name: "@minecraft/server",
        version: BEDROCK_SCRIPT_SERVER_VERSION,
      },
    ],
  };
}

/** Resource pack manifest paired with the behavior pack (same version, deterministic UUIDs). */
export function buildBedrockResourceManifest(ctx) {
  return {
    format_version: 2,
    header: {
      name: "pack.name",
      description: "pack.description",
      uuid: deterministicUuid("bedrock-resource-pack/header"),
      version: BEDROCK_PACK_VERSION,
      min_engine_version: BEDROCK_MIN_ENGINE_VERSION,
    },
    modules: [
      {
        type: "resources",
        uuid: deterministicUuid("bedrock-resource-pack/resources-module"),
        version: BEDROCK_PACK_VERSION,
      },
    ],
    metadata: {
      authors: ["Glasswing", "Aether-Engine-LCTS"],
      license: "MIT",
    },
  };
}

function langEscape(s) {
  return String(s).replace(/[\r\n]+/g, " ").replace(/=/g, "-");
}

/** texts/en_US.lang for the resource pack: pack name/description + region & gateway strings. */
export function buildBedrockLang(ctx) {
  const atlas = ctx.atlas;
  const ver = BEDROCK_PACK_VERSION.join(".");
  const lines = [
    "## Etheirys World Explorer (Bedrock) v" + ver + " - resource pack strings",
    "pack.name=Etheirys World Explorer (Bedrock) v" + ver,
    "pack.description=Etheirys full-world explorer: 5 native Bedrock dimensions (Source, First, Thirteenth, Mare Lamentorum, Ultima Thule), " +
      atlas.regions.length +
      " regions, " +
      atlas.gateways.length +
      " dimensional gateways, and " +
      atlas.eras.length +
      " Time-Travel Eras with on-arrival terrain. Enable Beta APIs in Experiments.",
    "",
    "## Dimensions",
  ];
  for (const d of atlas.dimensions || []) {
    lines.push("etheirys.dimension." + d.id.replace(/^etheirys:/, "") + "=" + langEscape(d.name || d.id));
  }
  lines.push("", "## Regions");
  for (const r of atlas.regions) lines.push("etheirys.region." + r.id + "=" + langEscape(r.name));
  lines.push("", "## Dimensional gateways");
  for (const g of atlas.gateways) lines.push("etheirys.gateway." + g.id + "=" + langEscape(g.name || g.id));
  lines.push("", "## Time-Travel Eras");
  for (const e of atlas.eras) lines.push("etheirys.era." + e.id + "=" + langEscape(e.name || e.id));
  lines.push("");
  return lines.join("\n");
}

// ---- tiny PNG encoder (RGBA, no dependencies) ----
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typeBuf = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])));
  return Buffer.concat([len, typeBuf, data, crc]);
}

/** 64x64 pack icon: aether-blue crystal on a deep night-sky background with a gold ring. */
export function buildPackIconPng(size = 64) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const c = (size - 1) / 2;
  let o = 0;
  for (let y = 0; y < size; y++) {
    raw[o++] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      const dx = Math.abs(x - c) / c;
      const dy = Math.abs(y - c) / c;
      const diamond = dx * 0.75 + dy * 0.45; // tall crystal
      const ring = Math.hypot(x - c, y - c) / c;
      let rgba;
      if (diamond < 0.42) {
        const shade = Math.round(150 + 90 * (1 - diamond / 0.42));
        rgba = [Math.round(shade * 0.45), Math.round(shade * 0.8), shade, 255];
      } else if (ring > 0.78 && ring < 0.9) {
        rgba = [232, 190, 82, 255];
      } else {
        rgba = [18, 22, 48, 255];
      }
      raw[o++] = rgba[0];
      raw[o++] = rgba[1];
      raw[o++] = rgba[2];
      raw[o++] = rgba[3];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---- helpers ----
function bedrockText(parts) {
  return JSON.stringify({ rawtext: parts.map((p) => (typeof p === "string" ? { text: p } : p)) });
}

function clampY(y) {
  return Math.min(315, Math.max(-60, Math.round(y)));
}

function dimensionName(atlas, dimId) {
  const dims = Array.isArray(atlas.dimensions) ? atlas.dimensions : [];
  const hit = dims.find((d) => d.id === dimId);
  return hit?.name || dimId;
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

function arrivalLines(n, prefix = "") {
  return [
    prefix + "scoreboard players set @s etheirys_build_id " + n,
    prefix + "scoreboard players set @s etheirys_build_timer " + BEDROCK_BUILD_DELAY_TICKS,
  ];
}

function makeVisitFunction(atlas, r, info, plan) {
  const x = Math.round(r.center.x);
  const y = arrivalSurfaceY(atlas, plan, r) + (r.id === "copperbell_mines" ? 1 : 2);
  const z = Math.round(r.center.z);
  const dimLabel = dimensionName(atlas, r.dimension);
  const runtimeDim = mapBedrockRuntimeDimension(r.dimension);

  if (isCustomBedrockDimension(runtimeDim)) {
    // Native Bedrock custom dimension: route through @minecraft/server Script API
    // so the player enters the real separate Shard dimension with zero Overworld collision.
    return [
      "# Visit " + r.name + " (" + r.expansion + " - native dimension " + runtimeDim + ") [region #" + info.n + "]",
      "scriptevent etheirys:visit " + r.id,
      "",
    ].join("\n");
  }

  const lines = [
    "# Visit " + r.name + " (" + r.expansion + " - " + r.dimension + " -> " + runtimeDim + ") [region #" + info.n + "]",
    "tp @s " + x + " " + y + " " + z,
    "titleraw @s title " + bedrockText([{ text: "§6" + r.name }]),
    "titleraw @s subtitle " + bedrockText([{ text: "§e" + r.expansion + " §7| §b" + dimLabel }]),
    "tellraw @s " + bedrockText([
      { text: "§a[Etheirys] Arrived at §f" + r.name + " §7[" + r.expansion + " | " + dimLabel + " (" + r.dimension + ")] §7at (" + x + ", " + y + ", " + z + ")" },
    ]),
    ...arrivalLines(info.n),
    "tellraw @s " + bedrockText([
      { text: "§7[Etheirys] Terrain for " + r.name + " materializes in 1 second, once the chunks around you have loaded (built once; your own edits are kept)." },
    ]),
    "# If called while standing inside a custom Shard dimension, return cleanly to minecraft:overworld",
    "scriptevent etheirys:visit " + r.id + " cross_only",
  ];
  if (r.dimension !== "etheirys:source") {
    lines.push("tellraw @s " + bedrockText([
      { text: "§d[Etheirys] " + dimLabel + " is a reserved Shard currently staged in the Overworld." },
    ]));
  }
  lines.push("");
  return lines.join("\n");
}

function makeGatewayFunction(atlas, gw, eraMap, arrival = null) {
  const minEraIdx = minEraIndexForGateway(gw, eraMap);
  const tx = Math.round(gw.to.x);
  const ty = arrival ? arrival.y : clampY((gw.to.y ?? 80) + 1);
  const tz = Math.round(gw.to.z);
  const toDim = dimensionName(atlas, gw.to.dimension);
  const fromDim = dimensionName(atlas, gw.from.dimension);
  const targetRuntimeDim = mapBedrockRuntimeDimension(gw.to.dimension);

  if (isCustomBedrockDimension(targetRuntimeDim)) {
    const lines = [
      `# Gateway: ${gw.id} (native custom dimension -> ${targetRuntimeDim})`,
      `# ${gw.name}`,
      `# Active from era index >= ${minEraIdx} (${(gw.eras || []).join(", ")})`,
      "scoreboard objectives add etheirys_era dummy",
      `execute as @s[scores={etheirys_era=..${minEraIdx - 1}}] run tellraw @s ${bedrockText([
        { text: `§7[Etheirys] Gateway '${gw.id}' is sealed in your current Era (requires era >= ${minEraIdx}). Use /function era/<era_id> first.` },
      ])}`,
      `execute as @s[scores={etheirys_era=${minEraIdx}..}] run scriptevent etheirys:gateway ${gw.id}`,
    ];
    if (gw.bidirectional) {
      lines.push(`# Return trip: /function gateways/${gw.id}_return (returns to ${gw.from.region ?? "origin"})`);
    }
    lines.push("");
    return { text: lines.join("\n"), hasReturn: Boolean(gw.bidirectional) };
  }

  const lines = [
    `# Gateway: ${gw.id}`,
    `# ${gw.name}`,
    `# Active from era index >= ${minEraIdx} (${(gw.eras || []).join(", ")})`,
    "scoreboard objectives add etheirys_era dummy",
    `execute as @s[scores={etheirys_era=..${minEraIdx - 1}}] run tellraw @s ${bedrockText([
      { text: `§7[Etheirys] Gateway '${gw.id}' is sealed in your current Era (requires era >= ${minEraIdx}). Use /function era/<era_id> first.` },
    ])}`,
    `execute as @s[scores={etheirys_era=${minEraIdx}..}] run tp @s ${tx} ${ty} ${tz}`,
    ...(arrival ? arrivalLines(arrival.n, `execute as @s[scores={etheirys_era=${minEraIdx}..}] run `) : []),
    `execute as @s[scores={etheirys_era=${minEraIdx}..}] run tellraw @s ${bedrockText([
      {
        text: `§b[Etheirys] Crossed gateway: §f${gw.name}§b -> destination ${toDim} / ${gw.to.region ?? "?"} (${tx}, ${ty}, ${tz})`,
      },
    ])}`,
    `execute as @s[scores={etheirys_era=${minEraIdx}..}] run tellraw @s ${bedrockText([
      {
        text: `§7  From: ${fromDim} / ${gw.from.region ?? "?"} | Stability: ${gw.stability ?? "unknown"} | Kind: ${gw.kind ?? "gateway"} | Two-way: ${gw.bidirectional ? "yes" : "no"}`,
      },
    ])}`,
    `execute as @s[scores={etheirys_era=${minEraIdx}..}] run tellraw @s ${bedrockText([
      { text: `§7  Lore: ${gw.storyline_source ?? "See the Etheirys gateway registry."}` },
    ])}`,
    `execute as @s[scores={etheirys_era=${minEraIdx}..}] run scriptevent etheirys:gateway ${gw.id} cross_only`,
  ];
  if (gw.bidirectional) {
    lines.push(`# Return trip: /function gateways/${gw.id}_return (returns to ${gw.from.region ?? "origin"})`);
  }
  lines.push("");
  return { text: lines.join("\n"), hasReturn: Boolean(gw.bidirectional) };
}

function makeGatewayReturnFunction(atlas, gw, eraMap, arrival = null) {
  const minEraIdx = minEraIndexForGateway(gw, eraMap);
  const fx = Math.round(gw.from.x);
  const fy = arrival ? arrival.y : clampY((gw.from.y ?? 80) + 1);
  const fz = Math.round(gw.from.z);
  const fromDim = dimensionName(atlas, gw.from.dimension);
  const originRuntimeDim = mapBedrockRuntimeDimension(gw.from.dimension);

  if (isCustomBedrockDimension(originRuntimeDim)) {
    return [
      `# Gateway return: ${gw.id} (native custom dimension -> ${originRuntimeDim})`,
      `# Return: ${gw.name}`,
      "scoreboard objectives add etheirys_era dummy",
      `execute as @s[scores={etheirys_era=..${minEraIdx - 1}}] run tellraw @s ${bedrockText([
        { text: `§7[Etheirys] Gateway '${gw.id}' is sealed in your current Era (requires era >= ${minEraIdx}).` },
      ])}`,
      `execute as @s[scores={etheirys_era=${minEraIdx}..}] run scriptevent etheirys:gateway ${gw.id}_return`,
      "",
    ].join("\n");
  }

  return [
    `# Gateway return: ${gw.id}`,
    `# Return: ${gw.name}`,
    "scoreboard objectives add etheirys_era dummy",
    `execute as @s[scores={etheirys_era=..${minEraIdx - 1}}] run tellraw @s ${bedrockText([
      { text: `§7[Etheirys] Gateway '${gw.id}' is sealed in your current Era (requires era >= ${minEraIdx}).` },
    ])}`,
    `execute as @s[scores={etheirys_era=${minEraIdx}..}] run tp @s ${fx} ${fy} ${fz}`,
    ...(arrival ? arrivalLines(arrival.n, `execute as @s[scores={etheirys_era=${minEraIdx}..}] run `) : []),
    `execute as @s[scores={etheirys_era=${minEraIdx}..}] run tellraw @s ${bedrockText([
      { text: `§b[Etheirys] Returned through gateway: §f${gw.name}§b -> ${fromDim} / ${gw.from.region ?? "?"} (${fx}, ${fy}, ${fz})` },
    ])}`,
    `execute as @s[scores={etheirys_era=${minEraIdx}..}] run scriptevent etheirys:gateway ${gw.id}_return cross_only`,
    "",
  ].join("\n");
}

function makeEraFunction(e, defaultEraIndex) {
  return [
    `# Set your Etheirys Time-Travel Era to ${e.name}`,
    "scoreboard objectives add etheirys_era dummy",
    `scoreboard players set @s etheirys_era ${e.index}`,
    `tellraw @s ${bedrockText([
      { text: `§e[Etheirys] Your Era is now ${e.name} (${e.id}, index ${e.index}). Gateways sealed after this Era stay closed.` },
    ])}`,
    defaultEraIndex === e.index ? "# (default Era for this build)" : `# Default Era index: ${defaultEraIndex}`,
    "",
  ].join("\n");
}

function makeHelpFunction(atlas) {
  const ver = BEDROCK_PACK_VERSION.join(".");
  const byDim = new Map();
  for (const r of atlas.regions) byDim.set(r.dimension, (byDim.get(r.dimension) || 0) + 1);
  return [
    "# Etheirys World Explorer (Bedrock) - quick help",
    `tellraw @s ${bedrockText([{ text: `§6===== Etheirys World Explorer v${ver} (Native Dimensions) =====` }])}`,
    `tellraw @s ${bedrockText([
      { text: `§a/function visit/<region_id>§f - travel to any of the ${atlas.regions.length} regions across all 5 native Bedrock dimensions` },
    ])}`,
    `tellraw @s ${bedrockText([
      { text: "§a  e.g. /function visit/uldah, visit/crystarium (First), visit/fell_court_of_troia (13th), visit/mare_lamentorum, visit/ultima_thule" },
    ])}`,
    `tellraw @s ${bedrockText([
      { text: `§b/function gateways/<gateway_id>§f - cross any of the ${atlas.gateways.length} dimensional gateways (Era-gated, real Shard crossings)` },
    ])}`,
    `tellraw @s ${bedrockText([
      { text: "§b  e.g. /function gateways/gw_crystal_tower_crystarium, gateways/mhach_void_egress, gateways/gw_tam_tara_thirteenth" },
    ])}`,
    `tellraw @s ${bedrockText([
      { text: `§e/function era/<era_id>§f - set your Time-Travel Era (${atlas.eras.map((e) => e.id).join(", ")})` },
    ])}`,
    `tellraw @s ${bedrockText([
      { text: "§6/function build/<region_id>§f - stamp or rebuild a region's terrain & landmark right now (e.g. /function build/uldah)" },
    ])}`,
    `tellraw @s ${bedrockText([
      { text: "§d/scriptevent etheirys:help§f - Script API status & active native dimensions (requires Beta APIs in World Settings -> Experiments)" },
    ])}`,
    `tellraw @s ${bedrockText([
      {
        text: `§7Native Bedrock dimensions: Overworld (Source), ${BEDROCK_CUSTOM_DIMENSIONS.map((d) => d.id).join(", ")}. Regions: ${[...byDim.entries()].map(([d, n]) => `${d}=${n}`).join(", ")}.`,
      },
    ])}`,
    "",
  ].join("\n");
}

function endpointRegion(atlas, endpoint) {
  if (endpoint.region && atlas.regionById.get(endpoint.region)) return atlas.regionById.get(endpoint.region);
  return (
    atlas.regions.find(
      (r) =>
        r.dimension === endpoint.dimension &&
        Math.round(r.center.x) === Math.round(endpoint.x) &&
        Math.round(r.center.z) === Math.round(endpoint.z)
    ) || null
  );
}

function makeTickFunction() {
  return [
    "# Etheirys chunk-load-safe delayed builder (runs every tick).",
    "# Overworld visit/<region> sets etheirys_build_id + etheirys_build_timer=20; after ~1s (chunks streamed in)",
    "# the matching build/<region> runs once, then the player is placed on the fresh surface.",
    "execute as @a[scores={etheirys_build_timer=1}] run function build_dispatch",
    "scoreboard players remove @a[scores={etheirys_build_timer=1..}] etheirys_build_timer 1",
    "",
  ].join("\n");
}

function makeDispatchFunction(atlas, ids, plan) {
  const lines = ["# Dispatch the pending region build for this player (called by tick when the timer reaches 1)."];
  for (const r of atlas.regions) {
    const n = ids.get(r.id);
    const owner = buildOwnerOf(plan, r.id);
    lines.push(
      `execute as @s[scores={etheirys_build_id=${n}}] unless score ${owner} etheirys_built matches 1 run function build/${r.id}`
    );
  }
  lines.push("# Settle the player on the materialized surface (or the region's arrival spot).");
  for (const r of atlas.regions) {
    const n = ids.get(r.id);
    const x = Math.round(r.center.x);
    const z = Math.round(r.center.z);
    const y = arrivalSurfaceY(atlas, plan, r) + (r.id === "copperbell_mines" ? 1 : 2);
    lines.push(`execute as @s[scores={etheirys_build_id=${n}}] run tp @s ${x} ${y} ${z}`);
  }
  lines.push(
    "scoreboard players set @s etheirys_build_id 0",
    "scoreboard players set @s etheirys_build_timer 0",
    ""
  );
  return lines.join("\n");
}

/**
 * Generate BP/scripts/main.js for Bedrock 26.x (@minecraft/server beta).
 * Handles:
 *   - scriptevent etheirys:visit <region_id> [cross_only]
 *   - scriptevent etheirys:gateway <gateway_id|gateway_id_return> [cross_only]
 *   - scriptevent etheirys:era <era_id>
 *   - scriptevent etheirys:help
 */
export function buildBedrockScriptMain(ctx, ids, plan, eraMap) {
  const atlas = ctx.atlas;
  const ver = BEDROCK_PACK_VERSION.join(".");

  const dimensionsData = {
    "minecraft:overworld": { name: "The Source (Etheirys)", custom: false, min_y: -64, max_y: 319 },
  };
  for (const d of BEDROCK_CUSTOM_DIMENSIONS) {
    dimensionsData[d.id] = {
      name: d.name,
      custom: true,
      min_y: d.min_y,
      max_y: d.min_y + d.height_range - 1,
    };
  }

  const regionsData = {};
  for (const r of atlas.regions) {
    const runtimeDim = mapBedrockRuntimeDimension(r.dimension);
    regionsData[r.id] = {
      id: r.id,
      n: ids.get(r.id),
      name: r.name,
      expansion: r.expansion,
      dimension: r.dimension,
      runtimeDim,
      x: Math.round(r.center.x),
      y: arrivalSurfaceY(atlas, plan, r) + (r.id === "copperbell_mines" ? 1 : 2),
      z: Math.round(r.center.z),
      buildOwner: buildOwnerOf(plan, r.id),
    };
  }

  const gatewaysData = {};
  for (const gw of atlas.gateways) {
    const minEra = minEraIndexForGateway(gw, eraMap);
    const toRegion = endpointRegion(atlas, gw.to);
    const fromRegion = endpointRegion(atlas, gw.from);
    const toEntry = {
      id: gw.id,
      name: gw.name,
      direction: "forward",
      minEra,
      bidirectional: Boolean(gw.bidirectional),
      stability: gw.stability ?? "unknown",
      kind: gw.kind ?? "gateway",
      lore: gw.storyline_source ?? "See the Etheirys gateway registry.",
      fromDim: dimensionName(atlas, gw.from.dimension),
      fromRegion: gw.from.region ?? "?",
      toDim: dimensionName(atlas, gw.to.dimension),
      toRegion: toRegion ? toRegion.id : null,
      runtimeDim: mapBedrockRuntimeDimension(gw.to.dimension),
      x: Math.round(gw.to.x),
      y: toRegion
        ? arrivalSurfaceY(atlas, plan, toRegion) + (toRegion.id === "copperbell_mines" ? 1 : 2)
        : clampY((gw.to.y ?? 80) + 1),
      z: Math.round(gw.to.z),
      buildOwner: toRegion ? buildOwnerOf(plan, toRegion.id) : null,
      regionNum: toRegion ? ids.get(toRegion.id) : null,
    };
    gatewaysData[gw.id] = toEntry;

    if (gw.bidirectional) {
      gatewaysData[`${gw.id}_return`] = {
        id: `${gw.id}_return`,
        name: gw.name,
        direction: "return",
        minEra,
        bidirectional: true,
        stability: gw.stability ?? "unknown",
        kind: gw.kind ?? "gateway",
        lore: gw.storyline_source ?? "See the Etheirys gateway registry.",
        fromDim: dimensionName(atlas, gw.to.dimension),
        fromRegion: gw.to.region ?? "?",
        toDim: dimensionName(atlas, gw.from.dimension),
        toRegion: fromRegion ? fromRegion.id : null,
        runtimeDim: mapBedrockRuntimeDimension(gw.from.dimension),
        x: Math.round(gw.from.x),
        y: fromRegion
          ? arrivalSurfaceY(atlas, plan, fromRegion) + (fromRegion.id === "copperbell_mines" ? 1 : 2)
          : clampY((gw.from.y ?? 80) + 1),
        z: Math.round(gw.from.z),
        buildOwner: fromRegion ? buildOwnerOf(plan, fromRegion.id) : null,
        regionNum: fromRegion ? ids.get(fromRegion.id) : null,
      };
    }
  }

  const erasData = {};
  for (const e of atlas.eras) {
    erasData[e.id] = { id: e.id, name: e.name, index: e.index };
  }

  return renderBedrockScriptMain({
    packVersion: ver,
    defaultEraIndex: ctx.atlasEra.index,
    buildDelayTicks: BEDROCK_BUILD_DELAY_TICKS,
    dimensions: dimensionsData,
    regions: regionsData,
    gateways: gatewaysData,
    eras: erasData,
  });
}

/**
 * Build the paired Bedrock add-on (etheirys_bp/ + etheirys_rp/) into outDir.
 */
export function buildBedrockPack(ctx, outDir) {
  const atlas = ctx.atlas;
  const eraMap = eraIndexMap(atlas.eras);
  const filesWritten = [];
  // Remove stale v0.1.0 single-behavior-pack layout at the output root, if present.
  for (const stale of ["manifest.json", "pack_icon.png", "functions"]) {
    const p = join(outDir, stale);
    if (existsSync(p)) rmSync(p, { recursive: true, force: true });
  }
  const emit = (rel, content) => {
    const full = join(outDir, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
    filesWritten.push(rel);
  };
  const bp = (rel) => join("etheirys_bp", rel);
  const rp = (rel) => join("etheirys_rp", rel);

  const ids = regionNumericIds(atlas);
  const plan = computeOverlapPlan(atlas);

  // ---- behavior pack ----
  const manifest = buildBedrockManifest(ctx);
  emit(bp("manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  emit(bp("pack_icon.png"), buildPackIconPng());

  // Native Bedrock 26.x custom dimensions (dimensions/*.json)
  for (const dimSpec of BEDROCK_CUSTOM_DIMENSIONS) {
    emit(bp(`dimensions/${dimSpec.file}`), JSON.stringify(buildBedrockDimensionJson(dimSpec), null, 2) + "\n");
  }

  // @minecraft/server Script API engine (scripts/main.js)
  emit(bp("scripts/main.js"), buildBedrockScriptMain(ctx, ids, plan, eraMap));

  emit(bp("functions/tick.json"), JSON.stringify({ values: ["etheirys_init", "tick"] }, null, 2) + "\n");
  emit(
    bp("functions/etheirys_init.mcfunction"),
    [
      "# Etheirys Bedrock pack initialization (runs every tick; cheap no-op once set up)",
      "scoreboard objectives add etheirys_era dummy",
      "scoreboard objectives add etheirys_init dummy",
      "scoreboard objectives add etheirys_build_id dummy",
      "scoreboard objectives add etheirys_build_timer dummy",
      "scoreboard objectives add etheirys_built dummy",
      "scoreboard players add @a etheirys_era 0",
      "scoreboard players add @a etheirys_init 0",
      "scoreboard players add @a etheirys_build_id 0",
      "scoreboard players add @a etheirys_build_timer 0",
      ...atlas.regions.map((r) => `scoreboard players add ${r.id} etheirys_built 0`),
      `execute as @a[scores={etheirys_init=0}] run scoreboard players set @s etheirys_era ${ctx.atlasEra.index}`,
      "execute as @a[scores={etheirys_init=0}] run function help",
      "scoreboard players set @a[scores={etheirys_init=0}] etheirys_init 1",
      "",
    ].join("\n")
  );
  emit(bp("functions/tick.mcfunction"), makeTickFunction());
  emit(bp("functions/build_dispatch.mcfunction"), makeDispatchFunction(atlas, ids, plan));

  emit(bp("functions/help.mcfunction"), makeHelpFunction(atlas));

  let maxFillVolume = 0;
  let fillCount = 0;
  let hubBuildCount = 0;
  for (const r of atlas.regions) {
    const info = { n: ids.get(r.id) };
    emit(bp(`functions/visit/${r.id}.mcfunction`), makeVisitFunction(atlas, r, info, plan));
    const built = buildRegionFunction(ctx, r, plan, ids);
    emit(bp(`functions/build/${r.id}.mcfunction`), built.text);
    maxFillVolume = Math.max(maxFillVolume, built.maxFillVolume);
    fillCount += built.fillCount;
    if (built.hub) hubBuildCount++;
  }

  const arrivalFor = (endpoint) => {
    const region = endpointRegion(atlas, endpoint);
    if (!region) return null;
    return {
      n: ids.get(region.id),
      y: arrivalSurfaceY(atlas, plan, region) + (region.id === "copperbell_mines" ? 1 : 2),
    };
  };

  let returnCount = 0;
  for (const gw of atlas.gateways) {
    const { text, hasReturn } = makeGatewayFunction(atlas, gw, eraMap, arrivalFor(gw.to));
    emit(bp(`functions/gateways/${gw.id}.mcfunction`), text);
    if (hasReturn) {
      emit(bp(`functions/gateways/${gw.id}_return.mcfunction`), makeGatewayReturnFunction(atlas, gw, eraMap, arrivalFor(gw.from)));
      returnCount++;
    }
  }

  for (const e of atlas.eras) {
    emit(bp(`functions/era/${e.id}.mcfunction`), makeEraFunction(e, ctx.atlasEra.index));
  }

  emit(bp("texts/languages.json"), JSON.stringify(["en_US"], null, 2) + "\n");
  emit(bp("texts/en_US.lang"), buildBedrockLang(ctx));

  // ---- resource pack ----
  const rpManifest = buildBedrockResourceManifest(ctx);
  emit(rp("manifest.json"), JSON.stringify(rpManifest, null, 2) + "\n");
  emit(rp("pack_icon.png"), buildPackIconPng());
  emit(rp("texts/languages.json"), JSON.stringify(["en_US"], null, 2) + "\n");
  emit(rp("texts/en_US.lang"), buildBedrockLang(ctx));

  return {
    outDir,
    behaviorPackDir: join(outDir, "etheirys_bp"),
    resourcePackDir: join(outDir, "etheirys_rp"),
    format_version: manifest.format_version,
    header_uuid: manifest.header.uuid,
    module_uuid: manifest.modules[0].uuid,
    script_module_uuid: manifest.modules[1].uuid,
    resource_header_uuid: rpManifest.header.uuid,
    resource_module_uuid: rpManifest.modules[0].uuid,
    version: BEDROCK_PACK_VERSION,
    customDimensionCount: BEDROCK_CUSTOM_DIMENSIONS.length,
    customDimensions: BEDROCK_CUSTOM_DIMENSIONS.map((d) => d.id),
    era: ctx.atlasEra.id,
    regionVisitCount: atlas.regions.length,
    regionBuildCount: atlas.regions.length,
    signatureHubBuildCount: hubBuildCount,
    buildFillCount: fillCount,
    maxFillVolume,
    gatewayCount: atlas.gateways.length,
    gatewayReturnCount: returnCount,
    eraCount: atlas.eras.length,
    fileCount: filesWritten.length,
  };
}
