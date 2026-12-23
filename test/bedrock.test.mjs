import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { inflateSync } from "node:zlib";
import { execFileSync } from "node:child_process";
import { loadEtheirysContext } from "../src/loaders.mjs";
import {
  BEDROCK_CUSTOM_DIMENSIONS,
  BEDROCK_DIMENSION_FORMAT_VERSION,
  BEDROCK_MIN_ENGINE_VERSION,
  BEDROCK_PACK_VERSION,
  BEDROCK_SCRIPT_SERVER_VERSION,
  buildBedrockPack,
  buildBedrockManifest,
  buildBedrockResourceManifest,
  deterministicUuid,
  isCustomBedrockDimension,
  isValidUuid,
  mapBedrockRuntimeDimension,
} from "../src/bedrock.mjs";
import {
  BEDROCK_BLOCK_IDS,
  BEDROCK_FILL_LIMIT,
  JAVA_ONLY_BLOCK_IDS,
  SIGNATURE_HUBS,
  arrivalSurfaceY,
  computeOverlapPlan,
  regionNumericIds,
} from "../src/bedrock-terrain.mjs";
import { buildWorldSave, DEFAULT_HUB_REGIONS } from "../src/world-builder.mjs";

const NEW_HUBS = ["weeping_city_of_mhach", "manderville_gold_saucer", "floating_city_of_nym", "sylphlands"];

function commandLines(text) {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));
}

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

const ALLOWED_VERBS = [
  "tp",
  "teleport",
  "tellraw",
  "titleraw",
  "scoreboard",
  "execute",
  "function",
  "fill",
  "setblock",
  "scriptevent",
];

function assertBedrockSyntax(file, text) {
  for (const line of commandLines(text)) {
    assert.ok(!line.startsWith("/"), `${file}: function lines must not start with '/': ${line}`);
    assert.ok(!/\bexecute\b.*\bin\s+(minecraft|etheirys):/.test(line), `${file}: Java-only 'execute in <dim>' found: ${line}`);
    assert.ok(!/\bif score\b/.test(line), `${file}: Java-style 'if score' comparison found: ${line}`);
    assert.ok(!/minecraft:/.test(line), `${file}: namespaced Java-style id found: ${line}`);
    if (/^(fill|setblock)\b/.test(line.replace(/^(?:execute\b.*?\brun\s+)+/, ""))) {
      assert.ok(!/\[/.test(line), `${file}: block states are not allowed in Bedrock fills: ${line}`);
    }
    const m = line.match(/^(tellraw|titleraw)\s+\S+(?:\s+(?:title|subtitle|actionbar))?\s+(\{.*\})$/);
    if (/^(tellraw|titleraw)\b/.test(line)) {
      assert.ok(m, `${file}: malformed tellraw/titleraw: ${line}`);
      const json = JSON.parse(m[2]);
      assert.ok(Array.isArray(json.rawtext), `${file}: Bedrock tellraw/titleraw must use {"rawtext":[...]}: ${line}`);
    }
    // Strip leading 'execute ... run ' prefixes to find the effective verb.
    const effective = line.replace(/^(?:execute\b.*?\brun\s+)+/, "");
    const verb = effective.split(/\s+/)[0];
    assert.ok(ALLOWED_VERBS.includes(verb), `${file}: unexpected command '${verb}' in: ${line}`);
  }
}

function fillVolume(line) {
  const effective = line.replace(/^(?:execute\b.*?\brun\s+)+/, "");
  const p = effective.split(/\s+/);
  if (p[0] !== "fill") return null;
  assert.equal(p.length, 8, `fill must be 'fill x1 y1 z1 x2 y2 z2 block' with no states/modes: ${line}`);
  const n = p.slice(1, 7).map(Number);
  assert.ok(n.every(Number.isInteger), `fill coordinates must be integers: ${line}`);
  return { volume: (Math.abs(n[3] - n[0]) + 1) * (Math.abs(n[4] - n[1]) + 1) * (Math.abs(n[5] - n[2]) + 1), block: p[7], ys: [n[1], n[4]] };
}

async function withPack(fn) {
  const ctx = await loadEtheirysContext({ era: "era-07-dawntrail" });
  const tmp = mkdtempSync(join(tmpdir(), "etheirys-bedrock-"));
  try {
    const res = buildBedrockPack(ctx, tmp);
    return await fn(ctx, tmp, res, join(tmp, "etheirys_bp"), join(tmp, "etheirys_rp"));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

function assertPng(path) {
  const png = readFileSync(path);
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(png.subarray(12, 16).toString("ascii"), "IHDR");
  const idatLen = png.readUInt32BE(33);
  assert.equal(png.subarray(37, 41).toString("ascii"), "IDAT");
  const inflated = inflateSync(png.subarray(41, 41 + idatLen));
  assert.equal(inflated.length, (64 * 4 + 1) * 64);
}

describe("Bedrock add-on: paired behavior + resource pack", () => {
  it("writes etheirys_bp/ and etheirys_rp/ with valid format_version 2 manifests, data + script modules, @minecraft/server beta, and BP -> RP dependency", async () => {
    await withPack(async (ctx, tmp, res, bp, rp) => {
      assert.deepEqual(readdirSync(tmp).sort(), ["etheirys_bp", "etheirys_rp"]);
      const bm = JSON.parse(readFileSync(join(bp, "manifest.json"), "utf8"));
      const rm = JSON.parse(readFileSync(join(rp, "manifest.json"), "utf8"));
      for (const m of [bm, rm]) {
        assert.equal(m.format_version, 2);
        assert.ok(isValidUuid(m.header.uuid));
        assert.deepEqual(m.header.version, BEDROCK_PACK_VERSION);
        assert.deepEqual(m.header.version, [0, 2, 0]);
        assert.deepEqual(m.header.min_engine_version, BEDROCK_MIN_ENGINE_VERSION);
      }
      assert.equal(bm.modules.length, 2, "BP must declare data + script modules");
      assert.equal(bm.modules[0].type, "data");
      assert.deepEqual(bm.modules[0].version, [0, 2, 0]);
      assert.equal(bm.modules[1].type, "script");
      assert.equal(bm.modules[1].language, "javascript");
      assert.equal(bm.modules[1].entry, "scripts/main.js");
      assert.deepEqual(bm.modules[1].version, [0, 2, 0]);
      assert.equal(rm.modules[0].type, "resources");
      assert.deepEqual(rm.modules[0].version, [0, 2, 0]);

      assert.ok(Array.isArray(bm.dependencies) && bm.dependencies.length === 2);
      const rpDep = bm.dependencies.find((d) => d.uuid);
      const scriptDep = bm.dependencies.find((d) => d.module_name === "@minecraft/server");
      assert.ok(rpDep, "BP must depend on RP UUID");
      assert.equal(rpDep.uuid, rm.header.uuid, "BP must depend on the RP header UUID");
      assert.deepEqual(rpDep.version, [0, 2, 0]);
      assert.ok(scriptDep, "BP must depend on @minecraft/server");
      assert.equal(scriptDep.version, BEDROCK_SCRIPT_SERVER_VERSION);

      const all = [
        bm.header.uuid,
        bm.modules[0].uuid,
        bm.modules[1].uuid,
        rm.header.uuid,
        rm.modules[0].uuid,
      ];
      for (const u of all) assert.ok(isValidUuid(u));
      assert.equal(new Set(all).size, 5, "all pack and module UUIDs must be distinct");
      assert.deepEqual(buildBedrockManifest(ctx), bm);
      assert.deepEqual(buildBedrockResourceManifest(ctx), rm);
      assert.equal(deterministicUuid("x"), deterministicUuid("x"));
      assert.equal(res.header_uuid, bm.header.uuid);
      assert.equal(res.script_module_uuid, bm.modules[1].uuid);
      assert.equal(res.resource_header_uuid, rm.header.uuid);
      assertPng(join(bp, "pack_icon.png"));
      assertPng(join(rp, "pack_icon.png"));
    });
  });

  it("resource pack has texts/languages.json [en_US] and texts/en_US.lang with pack + region + gateway strings", async () => {
    await withPack(async (ctx, tmp, res, bp, rp) => {
      assert.deepEqual(JSON.parse(readFileSync(join(rp, "texts", "languages.json"), "utf8")), ["en_US"]);
      const lang = readFileSync(join(rp, "texts", "en_US.lang"), "utf8");
      assert.match(lang, /^pack\.name=Etheirys World Explorer \(Bedrock\) v0\.2\.0$/m);
      assert.match(lang, /^pack\.description=.+/m);
      for (const r of ctx.atlas.regions) assert.ok(lang.includes(`etheirys.region.${r.id}=`), `lang missing region ${r.id}`);
      for (const g of ctx.atlas.gateways) assert.ok(lang.includes(`etheirys.gateway.${g.id}=`), `lang missing gateway ${g.id}`);
    });
  });

  it("removes a stale v0.1.0 root-level behavior pack layout when rebuilding into the same folder", async () => {
    const ctx = await loadEtheirysContext({ era: "era-07-dawntrail" });
    const tmp = mkdtempSync(join(tmpdir(), "etheirys-bedrock-stale-"));
    try {
      execFileSync("mkdir", ["-p", join(tmp, "functions")]);
      execFileSync("touch", [join(tmp, "manifest.json")]);
      buildBedrockPack(ctx, tmp);
      assert.deepEqual(readdirSync(tmp).sort(), ["etheirys_bp", "etheirys_rp"]);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("Bedrock 26.x native custom dimensions & Script API", () => {
  it("emits valid dimensions/*.json files matching Bedrock Wiki 1.26.70 schema for all 4 non-Source active Shards", async () => {
    await withPack(async (ctx, tmp, res, bp) => {
      const dimDir = join(bp, "dimensions");
      assert.ok(existsSync(dimDir), "etheirys_bp/dimensions/ must exist");
      const files = readdirSync(dimDir).sort();
      assert.deepEqual(
        files,
        BEDROCK_CUSTOM_DIMENSIONS.map((d) => d.file).sort()
      );
      assert.equal(res.customDimensionCount, 4);

      const seenIds = new Set();
      for (const spec of BEDROCK_CUSTOM_DIMENSIONS) {
        const doc = JSON.parse(readFileSync(join(dimDir, spec.file), "utf8"));
        assert.equal(doc.format_version, BEDROCK_DIMENSION_FORMAT_VERSION);
        assert.equal(doc.format_version, "1.26.70");

        const dim = doc["minecraft:dimension"];
        assert.ok(dim && typeof dim === "object", `${spec.file}: missing minecraft:dimension`);
        const id = dim.description?.identifier;
        assert.equal(id, spec.id);
        assert.match(id, /^[a-z0-9_]+:[a-z0-9_]+$/);
        assert.ok(!id.startsWith("minecraft:"), `${spec.file}: custom dimension cannot use minecraft: namespace`);
        seenIds.add(id);

        const c = dim.components;
        assert.ok(c && typeof c === "object");
        assert.equal(c["minecraft:generation"]?.generator_type, "void");

        const h = c["minecraft:dimension_height"];
        assert.ok(Number.isInteger(h.min_y) && h.min_y >= -512 && h.min_y <= 512, `${spec.file}: min_y out of [-512, 512]`);
        assert.ok(
          Number.isInteger(h.height_range) && h.height_range >= 16 && h.height_range <= 1024 && h.height_range % 16 === 0,
          `${spec.file}: height_range must be multiple of 16 in [16, 1024]`
        );
        assert.ok(h.min_y + h.height_range <= 512, `${spec.file}: top (${h.min_y + h.height_range}) exceeds 512`);

        const biome = c["minecraft:default_biome"]?.biome;
        assert.match(biome, /^[a-z0-9_]+:[a-z0-9_]+$/);
      }
      assert.equal(seenIds.size, 4);

      // Verify Moon & Ultima Thule take advantage of the full 512 ceiling.
      const moon = JSON.parse(readFileSync(join(dimDir, "etheirys_mare_lamentorum.json"), "utf8"));
      const moonH = moon["minecraft:dimension"].components["minecraft:dimension_height"];
      assert.equal(moonH.min_y + moonH.height_range, 512);
    });
  });

  it("emits syntactically valid ESM scripts/main.js (verified via node --check) with Script API dimension routing", async () => {
    await withPack(async (ctx, tmp, res, bp) => {
      const scriptPath = join(bp, "scripts", "main.js");
      assert.ok(existsSync(scriptPath), "etheirys_bp/scripts/main.js must exist");

      // Node's --check parses ES module syntax without executing imports.
      execFileSync(process.execPath, ["--check", scriptPath], { encoding: "utf8" });

      const code = readFileSync(scriptPath, "utf8");
      assert.match(code, /from "@minecraft\/server"/);
      assert.match(code, /system.afterEvents.scriptEventReceive.subscribe/);
      assert.ok(code.includes("world.getDimension("));
      assert.ok(code.includes("player.teleport("));
      assert.match(code, /tickingAreaManager.createTickingArea/);
      assert.match(code, /"etheirys:visit"/);
      assert.match(code, /"etheirys:gateway"/);
      assert.match(code, /"etheirys:era"/);
      assert.match(code, /"etheirys:help"/);
      assert.match(code, /Beta APIs/);
      for (const dim of BEDROCK_CUSTOM_DIMENSIONS) {
        assert.ok(code.includes(dim.id), `scripts/main.js missing dimension ${dim.id}`);
      }
      for (const id of ["uldah", "crystarium", "fell_court_of_troia", "mare_lamentorum", "ultima_thule", "weeping_city_of_mhach"]) {
        assert.ok(code.includes(`"${id}"`), `scripts/main.js missing region ${id}`);
      }
    });
  });
});

describe("Bedrock behavior pack functions", () => {
  it("emits visit functions for all atlas regions, gateway functions for all gateways, era functions for all 8 eras, and help", async () => {
    await withPack(async (ctx, tmp, res, bp) => {
      assert.equal(ctx.atlas.regions.length, 116);
      assert.equal(ctx.atlas.gateways.length, 16);
      assert.equal(ctx.atlas.eras.length, 8);
      const plan = computeOverlapPlan(ctx.atlas);

      const visits = readdirSync(join(bp, "functions", "visit")).filter((f) => f.endsWith(".mcfunction"));
      assert.equal(visits.length, 116);
      for (const r of ctx.atlas.regions) {
        const f = join(bp, "functions", "visit", `${r.id}.mcfunction`);
        assert.ok(existsSync(f), `missing visit function for ${r.id}`);
        const text = readFileSync(f, "utf8");
        const lines = commandLines(text);
        const runtimeDim = mapBedrockRuntimeDimension(r.dimension);
        if (isCustomBedrockDimension(runtimeDim)) {
          assert.ok(
            lines.includes(`scriptevent etheirys:visit ${r.id}`),
            `${r.id}: custom-dimension visit must invoke scriptevent etheirys:visit ${r.id}`
          );
          assert.ok(!lines.some((l) => l.startsWith("tp @s ")), `${r.id}: custom-dimension visit must not Overworld-tp`);
        } else {
          const tp = lines.find((l) => l.startsWith("tp @s "));
          assert.ok(tp, `${r.id}: missing 'tp @s'`);
          const [, , x, y, z] = tp.split(/\s+/);
          assert.equal(Number(x), Math.round(r.center.x));
          assert.equal(Number(z), Math.round(r.center.z));
          assert.equal(Number(y), arrivalSurfaceY(ctx.atlas, plan, r) + (r.id === "copperbell_mines" ? 1 : 2));
          assert.ok(Number(y) >= -60 && Number(y) <= 315);
          assert.ok(lines.includes(`scriptevent etheirys:visit ${r.id} cross_only`));
        }
        assert.ok(text.includes(r.name), `${r.id}: name missing`);
        assertBedrockSyntax(`visit/${r.id}`, text);
      }
      for (const id of NEW_HUBS) assert.ok(existsSync(join(bp, "functions", "visit", `${id}.mcfunction`)));

      const gwFiles = readdirSync(join(bp, "functions", "gateways")).filter((f) => f.endsWith(".mcfunction"));
      for (const gw of ctx.atlas.gateways) {
        const f = join(bp, "functions", "gateways", `${gw.id}.mcfunction`);
        assert.ok(existsSync(f), `missing gateway function for ${gw.id}`);
        const text = readFileSync(f, "utf8");
        const targetRuntime = mapBedrockRuntimeDimension(gw.to.dimension);
        if (isCustomBedrockDimension(targetRuntime)) {
          assert.ok(
            commandLines(text).some((l) => l.includes(`run scriptevent etheirys:gateway ${gw.id}`)),
            `${gw.id}: custom-dimension gateway must dispatch scriptevent`
          );
        } else {
          assert.ok(commandLines(text).some((l) => /run tp @s /.test(l)), `${gw.id}: missing tp`);
          assert.ok(commandLines(text).some((l) => l.includes(`run scriptevent etheirys:gateway ${gw.id} cross_only`)));
        }
        assertBedrockSyntax(`gateways/${gw.id}`, text);
        if (gw.bidirectional) {
          const rf = join(bp, "functions", "gateways", `${gw.id}_return.mcfunction`);
          assert.ok(existsSync(rf));
          assertBedrockSyntax(`gateways/${gw.id}_return`, readFileSync(rf, "utf8"));
        }
      }
      assert.equal(gwFiles.filter((f) => ctx.atlas.gateways.some((g) => `${g.id}.mcfunction` === f)).length, 16);

      const eras = readdirSync(join(bp, "functions", "era")).filter((f) => f.endsWith(".mcfunction"));
      assert.equal(eras.length, 8);
      for (const e of ctx.atlas.eras) {
        const text = readFileSync(join(bp, "functions", "era", `${e.id}.mcfunction`), "utf8");
        assert.ok(text.includes("scoreboard objectives add etheirys_era dummy"));
        assert.ok(text.includes(`scoreboard players set @s etheirys_era ${e.index}`));
        assertBedrockSyntax(`era/${e.id}`, text);
      }

      assert.ok(existsSync(join(bp, "functions", "help.mcfunction")));
      assertBedrockSyntax("help", readFileSync(join(bp, "functions", "help.mcfunction"), "utf8"));
      assertBedrockSyntax("etheirys_init", readFileSync(join(bp, "functions", "etheirys_init.mcfunction"), "utf8"));

      assert.equal(res.regionVisitCount, 116);
      assert.equal(res.gatewayCount, 16);
      assert.equal(res.eraCount, 8);
    });
  });

  it("CLI build-bedrock-pack writes etheirys_bp/ (with dimensions + scripts) and etheirys_rp/", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "etheirys-bedrock-cli-"));
    try {
      const out = execFileSync(process.execPath, [join(import.meta.dirname, "..", "src", "cli.mjs"), "build-bedrock-pack", "--out", join(tmp, "pack")], {
        encoding: "utf8",
      });
      const res = JSON.parse(out);
      assert.equal(res.regionVisitCount, 116);
      assert.equal(res.regionBuildCount, 116);
      assert.equal(res.customDimensionCount, 4);
      assert.ok(existsSync(join(tmp, "pack", "etheirys_bp", "manifest.json")));
      assert.ok(existsSync(join(tmp, "pack", "etheirys_bp", "scripts", "main.js")));
      assert.ok(existsSync(join(tmp, "pack", "etheirys_bp", "dimensions", "etheirys_first.json")));
      assert.ok(existsSync(join(tmp, "pack", "etheirys_rp", "manifest.json")));
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("Bedrock on-arrival terrain materialization", () => {
  it("every /fill and /setblock in every generated function uses valid Bedrock block ids, Bedrock syntax, and /fill volume <= 32,768", async () => {
    await withPack(async (ctx, tmp, res, bp) => {
      const files = walk(join(bp, "functions")).filter((f) => f.endsWith(".mcfunction"));
      assert.ok(files.length >= 116 * 2);
      let fills = 0;
      let maxVol = 0;
      for (const f of files) {
        const rel = relative(bp, f);
        const text = readFileSync(f, "utf8");
        assertBedrockSyntax(rel, text);
        for (const line of commandLines(text)) {
          const fv = fillVolume(line);
          if (fv) {
            fills++;
            maxVol = Math.max(maxVol, fv.volume);
            assert.ok(fv.volume <= BEDROCK_FILL_LIMIT, `${rel}: fill volume ${fv.volume} exceeds ${BEDROCK_FILL_LIMIT}: ${line}`);
            assert.ok(BEDROCK_BLOCK_IDS.has(fv.block), `${rel}: block '${fv.block}' not a known Bedrock id`);
            assert.ok(!JAVA_ONLY_BLOCK_IDS.has(fv.block), `${rel}: Java/legacy block id '${fv.block}'`);
            for (const y of fv.ys) assert.ok(y >= -64 && y <= 319, `${rel}: y ${y} outside Bedrock build range`);
          }
          const sb = line.replace(/^(?:execute\b.*?\brun\s+)+/, "").split(/\s+/);
          if (sb[0] === "setblock") {
            assert.equal(sb.length, 5, `${rel}: setblock must be 'setblock x y z block': ${line}`);
            assert.ok(BEDROCK_BLOCK_IDS.has(sb[4]), `${rel}: block '${sb[4]}' not a known Bedrock id`);
          }
        }
      }
      assert.ok(fills > 500, `expected many fills, got ${fills}`);
      assert.ok(maxVol <= BEDROCK_FILL_LIMIT);
      assert.equal(res.maxFillVolume, maxVol);
    });
  });

  it("visit/<region> schedules chunk-load-safe delayed build (Overworld) or Script API cross-dimension build (custom Shards)", async () => {
    await withPack(async (ctx, tmp, res, bp) => {
      const ids = regionNumericIds(ctx.atlas);
      const seen = new Set();
      let customCount = 0;
      let overworldCount = 0;
      for (const r of ctx.atlas.regions) {
        const lines = commandLines(readFileSync(join(bp, "functions", "visit", `${r.id}.mcfunction`), "utf8"));
        const n = ids.get(r.id);
        seen.add(n);
        if (isCustomBedrockDimension(mapBedrockRuntimeDimension(r.dimension))) {
          customCount++;
          assert.ok(lines.includes(`scriptevent etheirys:visit ${r.id}`));
        } else {
          overworldCount++;
          const tpIdx = lines.findIndex((l) => l.startsWith("tp @s "));
          const idIdx = lines.indexOf(`scoreboard players set @s etheirys_build_id ${n}`);
          const timerIdx = lines.indexOf("scoreboard players set @s etheirys_build_timer 20");
          assert.ok(tpIdx >= 0 && idIdx > tpIdx && timerIdx > tpIdx, `${r.id}: visit must tp then schedule build id ${n} with timer 20`);
          assert.ok(lines.some((l) => l.startsWith("tellraw @s") && /1 second/.test(l)), `${r.id}: missing 'materializes in 1 second' notice`);
        }
        assert.ok(!lines.some((l) => /^(fill|setblock)\b/.test(l)), `${r.id}: visit must not fill in the same tick as tp`);
      }
      assert.equal(seen.size, 116);
      assert.equal(customCount, 25, "13 First + 7 Thirteenth + 4 Moon + 1 Ultima Thule = 25 custom-dimension regions");
      assert.equal(overworldCount, 91, "90 Source + 1 Shard 09 = 91 Overworld-staged regions");
    });
  });

  it("tick.json / tick.mcfunction / build_dispatch.mcfunction cover all 116 regions and build each once", async () => {
    await withPack(async (ctx, tmp, res, bp) => {
      const tickJson = JSON.parse(readFileSync(join(bp, "functions", "tick.json"), "utf8"));
      assert.deepEqual(tickJson.values, ["etheirys_init", "tick"]);
      const init = readFileSync(join(bp, "functions", "etheirys_init.mcfunction"), "utf8");
      for (const obj of ["etheirys_build_id", "etheirys_build_timer", "etheirys_built"]) {
        assert.ok(init.includes(`scoreboard objectives add ${obj} dummy`), `init missing objective ${obj}`);
      }
      const tick = readFileSync(join(bp, "functions", "tick.mcfunction"), "utf8");
      assert.ok(tick.includes("execute as @a[scores={etheirys_build_timer=1}] run function build_dispatch"));
      assert.ok(tick.includes("scoreboard players remove @a[scores={etheirys_build_timer=1..}] etheirys_build_timer 1"));

      const dispatch = readFileSync(join(bp, "functions", "build_dispatch.mcfunction"), "utf8");
      const ids = regionNumericIds(ctx.atlas);
      for (const r of ctx.atlas.regions) {
        const n = ids.get(r.id);
        assert.ok(dispatch.includes(`scores={etheirys_build_id=${n}}`), `build_dispatch missing region ${r.id} (#${n})`);
        assert.ok(dispatch.includes(`run function build/${r.id}`), `build_dispatch missing call to build/${r.id}`);
        const built = readFileSync(join(bp, "functions", "build", `${r.id}.mcfunction`), "utf8");
        assert.ok(built.includes(`scoreboard players set ${r.id} etheirys_built 1`), `build/${r.id} must mark itself built`);
      }
      assertBedrockSyntax("tick", tick);
      assertBedrockSyntax("build_dispatch", dispatch);
    });
  });

  it("gateway crossings route custom-dimension targets through Script API and Overworld targets through delayed builds", async () => {
    await withPack(async (ctx, tmp, res, bp) => {
      for (const gw of ctx.atlas.gateways) {
        const text = readFileSync(join(bp, "functions", "gateways", `${gw.id}.mcfunction`), "utf8");
        if (isCustomBedrockDimension(mapBedrockRuntimeDimension(gw.to.dimension))) {
          assert.match(text, new RegExp(`run scriptevent etheirys:gateway ${gw.id}`), `${gw.id}: custom-dim gateway must dispatch scriptevent`);
        } else {
          assert.match(text, /run scoreboard players set @s etheirys_build_timer 20/, `${gw.id}: Overworld gateway should schedule terrain build`);
        }
      }
    });
  });

  it("simulates every build/<region>: solid ground under the arrival point, air above, never ocean or void", async () => {
    await withPack(async (ctx, tmp, res, bp) => {
      const plan = computeOverlapPlan(ctx.atlas);
      const run = (id, world) => {
        const text = readFileSync(join(bp, "functions", "build", `${id}.mcfunction`), "utf8");
        for (const line of commandLines(text)) {
          const p = line.split(/\s+/);
          if (p[0] === "function" && p[1].startsWith("build/")) {
            run(p[1].slice(6), world);
          } else if (p[0] === "fill") {
            const [x1, y1, z1, x2, y2, z2] = p.slice(1, 7).map(Number);
            for (let x = Math.min(x1, x2); x <= Math.max(x1, x2); x++)
              for (let y = Math.min(y1, y2); y <= Math.max(y1, y2); y++)
                for (let z = Math.min(z1, z2); z <= Math.max(z1, z2); z++) world.set(`${x},${y},${z}`, p[7]);
          } else if (p[0] === "setblock") {
            world.set(`${Number(p[1])},${Number(p[2])},${Number(p[3])}`, p[4]);
          }
        }
      };
      for (const r of ctx.atlas.regions) {
        const world = new Map();
        run(r.id, world);
        const x = Math.round(r.center.x);
        const z = Math.round(r.center.z);
        const s = arrivalSurfaceY(ctx.atlas, plan, r);
        const at = (y) => world.get(`${x},${y},${z}`);
        let floor = null;
        for (let y = s + 2; y > s - 20; y--) {
          const b = at(y);
          if (b !== undefined && b !== "air") {
            floor = y;
            break;
          }
        }
        assert.ok(floor !== null, `${r.id}: no solid floor under arrival point (void)`);
        assert.ok(floor < s + 2, `${r.id}: arrival point is inside a block`);
        assert.equal(at(floor + 1), "air", `${r.id}: block above floor is not air`);
        assert.equal(at(floor + 2), "air", `${r.id}: no headroom above floor`);
        assert.notEqual(at(floor), "water", `${r.id}: arrival floor is water`);
        for (let d = 1; d <= 3; d++) {
          const b = at(floor - d);
          assert.ok(b !== undefined && b !== "air" && b !== "water", `${r.id}: foundation missing ${d} below floor`);
        }
      }
    });
  });

  it("17 signature hubs get distinctive architecture with their lore block palettes", async () => {
    await withPack(async (ctx, tmp, res, bp) => {
      assert.equal(SIGNATURE_HUBS.length, 17);
      const blocksOf = (id) => {
        const set = new Set();
        for (const line of commandLines(readFileSync(join(bp, "functions", "build", `${id}.mcfunction`), "utf8"))) {
          const p = line.split(/\s+/);
          if (p[0] === "fill" || p[0] === "setblock") set.add(p[p.length - 1]);
        }
        return set;
      };
      const expect = {
        uldah: ["sandstone", "calcite", "smooth_sandstone", "gold_block"],
        copperbell_mines: ["sandstone", "copper_ore", "iron_ore", "oak_log"],
        crystal_tower: ["amethyst_block", "quartz_block", "sea_lantern"],
        weeping_city_of_mhach: ["mossy_stone_bricks", "blackstone", "obsidian", "crying_obsidian", "purple_stained_glass"],
        manderville_gold_saucer: ["gold_block", "quartz_block", "sandstone"],
        floating_city_of_nym: ["stone_bricks", "mossy_stone_bricks", "grass_block"],
        sylphlands: ["grass_block", "red_mushroom_block", "brown_mushroom_block", "lantern"],
        ishgard: ["snow", "stone_bricks"],
        kugane: ["dark_oak_planks", "white_concrete"],
        tuliyollal: ["smooth_sandstone", "red_wool"],
        crystarium: ["smooth_quartz", "amethyst_block"],
        fell_court_of_troia: ["blackstone", "polished_blackstone", "crying_obsidian"],
        mare_lamentorum: ["light_gray_concrete_powder", "sea_lantern"],
        ultima_thule: ["obsidian", "end_stone", "amethyst_block"],
        tam_tara_deepcroft: ["mossy_cobblestone", "soul_lantern"],
        lost_city_of_amdapor: ["smooth_quartz", "quartz_block"],
        amdapor_keep: ["quartz_block", "mossy_stone_bricks"],
      };
      for (const id of SIGNATURE_HUBS) {
        assert.ok(expect[id], `no palette expectation for hub ${id}`);
        const blocks = blocksOf(id);
        for (const b of expect[id]) assert.ok(blocks.has(b), `${id}: expected ${b}`);
      }
      assert.equal(res.signatureHubBuildCount, 17);
      // Non-hub regions get a pad + marker
      const generic = blocksOf("central_shroud");
      assert.ok(generic.has("grass_block") && generic.has("lantern"));
    });
  });
});

describe("Default hubs release preset", () => {
  it("includes the 13 original hubs plus Mhach, Gold Saucer, Nym and Sylphlands (17 hubs)", async () => {
    const ctx = await loadEtheirysContext({ era: "era-07-dawntrail" });
    assert.equal(DEFAULT_HUB_REGIONS.length, 17);
    for (const id of NEW_HUBS) {
      assert.ok(ctx.atlas.regionById.get(id), `atlas missing ${id}`);
      assert.ok(DEFAULT_HUB_REGIONS.includes(id), `hubs preset missing ${id}`);
    }
    const tmp = mkdtempSync(join(tmpdir(), "etheirys-hubs-"));
    try {
      const manifest = buildWorldSave({ ctx, outDir: tmp, regions: "hubs", radius: 1 });
      assert.equal(manifest.totals.regions_built, 17);
      for (const id of NEW_HUBS) assert.ok(manifest.regions.some((r) => r.id === id));
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
