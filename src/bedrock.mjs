// Native Minecraft Bedrock Edition add-on generator for Etheirys (v0.1.1: paired behavior + resource pack).
// Writes two sibling folders into outDir:
//   etheirys_bp/  behavior pack: manifest (depends on etheirys_rp), functions/visit, build, gateways, era, tick
//   etheirys_rp/  resource pack: manifest, pack_icon.png, texts/languages.json, texts/en_US.lang
// Zip both folders together (at the zip root) as .mcaddon to import both in one shot.
// Emits a standards-compliant Bedrock behavior pack (manifest format_version 2) from
// etheirys-atlas-data + etheirys-world-source:
//   - manifest.json (deterministic UUIDs, min_engine_version 1.21.0)
//   - pack_icon.png (tiny valid PNG)
//   - functions/visit/<region_id>.mcfunction   (all atlas regions)
//   - functions/gateways/<gateway_id>.mcfunction (all atlas gateways)
//   - functions/era/<era_id>.mcfunction       (all 8 Eras)
//   - functions/help.mcfunction
//   - functions/tick.json + functions/etheirys_init.mcfunction (one-time setup)
//
// Bedrock command syntax only: no Java-only "execute in <dimension>" clauses, because native
// Bedrock has 3 fixed dimensions (Overworld, Nether, The End). Regions and gateway endpoints in
// The First, The Thirteenth, Mare Lamentorum and Ultima Thule are teleported to their atlas
// coordinates inside the Overworld, with a chat note pointing to the Geyser cross-play bundle.
import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";

import {
  buildOwnerOf,
  buildRegionFunction,
  computeOverlapPlan,
  regionNumericIds,
  regionSurfaceY,
  arrivalSurfaceY,
} from "./bedrock-terrain.mjs";

export const BEDROCK_PACK_VERSION = [0, 1, 1];
export const BEDROCK_BUILD_DELAY_TICKS = 20;
export const BEDROCK_MIN_ENGINE_VERSION = [1, 21, 0];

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
  const atlas = ctx.atlas;
  return {
    format_version: 2,
    header: {
      name: "pack.name",
      description: "pack.description",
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
  const lines = [
    "## Etheirys World Explorer (Bedrock) v0.1.1 - resource pack strings",
    "pack.name=Etheirys World Explorer (Bedrock) v0.1.1",
    "pack.description=Etheirys full-world explorer: " + atlas.regions.length + " regions, " + atlas.gateways.length + " dimensional gateways, " + atlas.eras.length + " Time-Travel Eras, with on-arrival terrain for every region. Built from etheirys-atlas-data + etheirys-world-source.",
    "",
    "## Dimensions",
  ];
  for (const d of atlas.dimensions || []) lines.push("etheirys.dimension." + d.id.replace(/^etheirys:/, "") + "=" + langEscape(d.name || d.id));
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
  // Bedrock Overworld build range is Y -64..319 (1.18+).
  return Math.min(315, Math.max(-60, Math.round(y)));
}

function dimensionName(atlas, dimId) {
  const dims = Array.isArray(atlas.dimensions) ? atlas.dimensions : [];
  const hit = dims.find((d) => d.id === dimId);
  return hit?.name || dimId;
}

const GEYSER_NOTE =
  "Native Bedrock has 3 fixed dimensions (Overworld, Nether, The End), so this atlas position was placed in the Overworld. Full 5-dimension Etheirys terrain on Bedrock uses the Geyser cross-play bundle (Paper + GeyserMC + Floodgate).";

function isSource(dimId) {
  return dimId === "etheirys:source";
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
  const y = arrivalSurfaceY(atlas, plan, r) + 2;
  const z = Math.round(r.center.z);
  const dimLabel = dimensionName(atlas, r.dimension);
  const lines = [
    "# Visit " + r.name + " (" + r.expansion + " - " + r.dimension + ") [region #" + info.n + "]",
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
  ];
  if (!isSource(r.dimension)) {
    lines.push("tellraw @s " + bedrockText([{ text: "§d[Etheirys] " + dimLabel + ": " + GEYSER_NOTE }]));
  }
  if (info.cross && info.cross.length) {
    lines.push("tellraw @s " + bedrockText([{ text: "§8[Etheirys] Native Bedrock has one Overworld: this spot is shared with " + info.cross.join(", ") + ". Visiting one of those re-stamps this spot." }]));
  }
  lines.push("");
  return lines.join("\n");
}

function makeGatewayFunction(atlas, gw, eraMap, arrival = null) {
  const minEraIdx = minEraIndexForGateway(gw, eraMap);
  const tx = Math.round(gw.to.x);
  const ty = clampY((gw.to.y ?? 80) + 1);
  const tz = Math.round(gw.to.z);
  const toDim = dimensionName(atlas, gw.to.dimension);
  const fromDim = dimensionName(atlas, gw.from.dimension);
  const crossesDimensions = gw.to.dimension !== "etheirys:source";
  const lines = [
    `# Gateway: ${gw.id}`,
    `# ${gw.name}`,
    `# Active from era index >= ${minEraIdx} (${(gw.eras || []).join(", ")})`,
    "scoreboard objectives add etheirys_era dummy",
    `execute as @s[scores={etheirys_era=..${minEraIdx - 1}}] run tellraw @s ${bedrockText([
      { text: `§7[Etheirys] Gateway '${gw.id}' is sealed in your current Era (requires era >= ${minEraIdx}). Use /function era/<era_id> first.` },
    ])}`,
    `execute as @s[scores={etheirys_era=${minEraIdx}..}] run tp @s ${tx} ${arrival ? arrival.y : ty} ${tz}`,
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
  ];
  if (crossesDimensions) {
    lines.push(
      `execute as @s[scores={etheirys_era=${minEraIdx}..}] run tellraw @s ${bedrockText([
        { text: `§d  Note: destination is in ${toDim}. ${GEYSER_NOTE}` },
      ])}`
    );
  }
  if (gw.bidirectional) {
    lines.push(
      `# Return trip: /function gateways/${gw.id}_return (returns to ${gw.from.region ?? "origin"})`
    );
  }
  lines.push("");
  return { text: lines.join("\n"), hasReturn: Boolean(gw.bidirectional) };
}

function makeGatewayReturnFunction(atlas, gw, eraMap, arrival = null) {
  const minEraIdx = minEraIndexForGateway(gw, eraMap);
  const fx = Math.round(gw.from.x);
  const fy = clampY((gw.from.y ?? 80) + 1);
  const fz = Math.round(gw.from.z);
  const fromDim = dimensionName(atlas, gw.from.dimension);
  const lines = [
    `# Gateway return: ${gw.id}`,
    `# Return: ${gw.name}`,
    "scoreboard objectives add etheirys_era dummy",
    `execute as @s[scores={etheirys_era=..${minEraIdx - 1}}] run tellraw @s ${bedrockText([
      { text: `§7[Etheirys] Gateway '${gw.id}' is sealed in your current Era (requires era >= ${minEraIdx}).` },
    ])}`,
    `execute as @s[scores={etheirys_era=${minEraIdx}..}] run tp @s ${fx} ${arrival ? arrival.y : fy} ${fz}`,
    ...(arrival ? arrivalLines(arrival.n, `execute as @s[scores={etheirys_era=${minEraIdx}..}] run `) : []),
    `execute as @s[scores={etheirys_era=${minEraIdx}..}] run tellraw @s ${bedrockText([
      { text: `§b[Etheirys] Returned through gateway: §f${gw.name}§b -> ${fromDim} / ${gw.from.region ?? "?"} (${fx}, ${fy}, ${fz})` },
    ])}`,
  ];
  if (gw.from.dimension !== "etheirys:source") {
    lines.push(
      `execute as @s[scores={etheirys_era=${minEraIdx}..}] run tellraw @s ${bedrockText([
        { text: `§d  Note: ${fromDim}. ${GEYSER_NOTE}` },
      ])}`
    );
  }
  lines.push("");
  return lines.join("\n");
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
  const byDim = new Map();
  for (const r of atlas.regions) byDim.set(r.dimension, (byDim.get(r.dimension) || 0) + 1);
  const lines = [
    "# Etheirys World Explorer (Bedrock) - quick help",
    `tellraw @s ${bedrockText([{ text: "§6===== Etheirys World Explorer v0.1.1 =====" }])}`,
    `tellraw @s ${bedrockText([
      { text: `§a/function visit/<region_id>§f - teleport to any of the ${atlas.regions.length} atlas regions (terrain materializes 1 second after arrival)` },
    ])}`,
    `tellraw @s ${bedrockText([
      { text: "§a  e.g. /function visit/uldah, visit/copperbell_mines, visit/weeping_city_of_mhach, visit/manderville_gold_saucer, visit/floating_city_of_nym, visit/sylphlands" },
    ])}`,
    `tellraw @s ${bedrockText([
      { text: `§b/function gateways/<gateway_id>§f - cross any of the ${atlas.gateways.length} dimensional gateways (add _return to go back)` },
    ])}`,
    `tellraw @s ${bedrockText([
      { text: "§b  e.g. /function gateways/gw_crystal_tower_crystarium, gateways/mhach_void_egress, gateways/gw_tam_tara_thirteenth" },
    ])}`,
    `tellraw @s ${bedrockText([
      { text: `§e/function era/<era_id>§f - set your Time-Travel Era (${atlas.eras.map((e) => e.id).join(", ")})` },
    ])}`,
    `tellraw @s ${bedrockText([
      { text: `§6/function build/<region_id>§f - stamp or rebuild a region's terrain & landmark right now (e.g. /function build/uldah)` },
    ])}`,
    `tellraw @s ${bedrockText([
      { text: "§d/function help§f - show this help again" },
    ])}`,
    `tellraw @s ${bedrockText([
      {
        text: `§7Regions by dimension: ${[...byDim.entries()].map(([d, n]) => `${d}=${n}`).join(", ")}. Non-Source regions are placed at their atlas coordinates in the Overworld; full 5-dimension terrain on Bedrock uses the Geyser cross-play bundle.`,
      },
    ])}`,
    "",
  ];
  return lines.join("\n");
}

/**
 * Resolve which region build a gateway endpoint should stamp: its named region when known,
 * otherwise the region whose center matches the endpoint coordinates.
 */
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

function makeTickFunction(atlas, ids) {
  return [
    "# Etheirys chunk-load-safe delayed builder (runs every tick).",
    "# visit/<region> sets etheirys_build_id + etheirys_build_timer=20; after ~1s (chunks streamed in)",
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
  for (const sub of ["etheirys_bp", "etheirys_rp"]) {
    const p = join(outDir, sub);
    if (existsSync(p)) rmSync(p, { recursive: true, force: true });
  }
  const emit = (rel, content) => {
    const full = join(outDir, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
    filesWritten.push(rel);
  };
  const bp = (rel) => "etheirys_bp/" + rel;
  const rp = (rel) => "etheirys_rp/" + rel;

  const ids = regionNumericIds(atlas);
  const plan = computeOverlapPlan(atlas);

  // ---- behavior pack ----
  const manifest = buildBedrockManifest(ctx);
  emit(bp("manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  emit(bp("pack_icon.png"), buildPackIconPng());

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
  emit(bp("functions/tick.mcfunction"), makeTickFunction(atlas, ids));
  emit(bp("functions/build_dispatch.mcfunction"), makeDispatchFunction(atlas, ids, plan));

  emit(bp("functions/help.mcfunction"), makeHelpFunction(atlas));

  let maxFillVolume = 0;
  let fillCount = 0;
  let hubBuildCount = 0;
  for (const r of atlas.regions) {
    const info = { n: ids.get(r.id), cross: plan.crossDimension.get(r.id) || null };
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
    return { n: ids.get(region.id), y: arrivalSurfaceY(atlas, plan, region) + 2 };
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
    resource_header_uuid: rpManifest.header.uuid,
    resource_module_uuid: rpManifest.modules[0].uuid,
    version: BEDROCK_PACK_VERSION,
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
