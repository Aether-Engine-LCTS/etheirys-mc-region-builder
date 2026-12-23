import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { execFileSync } from "node:child_process";
import { loadEtheirysContext } from "../src/loaders.mjs";
import { buildBedrockPack, buildBedrockManifest, deterministicUuid, isValidUuid } from "../src/bedrock.mjs";
import { buildWorldSave, DEFAULT_HUB_REGIONS } from "../src/world-builder.mjs";

const NEW_HUBS = ["weeping_city_of_mhach", "manderville_gold_saucer", "floating_city_of_nym", "sylphlands"];

function commandLines(text) {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));
}

function assertBedrockSyntax(file, text) {
  for (const line of commandLines(text)) {
    assert.ok(!line.startsWith("/"), `${file}: function lines must not start with '/': ${line}`);
    assert.ok(!/\bexecute\b.*\bin\s+(minecraft|etheirys):/.test(line), `${file}: Java-only 'execute in <dim>' found: ${line}`);
    assert.ok(!/\bif score\b/.test(line), `${file}: Java-style 'if score' comparison found: ${line}`);
    const m = line.match(/^(tellraw|titleraw)\s+\S+(?:\s+(?:title|subtitle|actionbar))?\s+(\{.*\})$/);
    if (/^(tellraw|titleraw)\b/.test(line)) {
      assert.ok(m, `${file}: malformed tellraw/titleraw: ${line}`);
      const json = JSON.parse(m[2]);
      assert.ok(Array.isArray(json.rawtext), `${file}: Bedrock tellraw/titleraw must use {"rawtext":[...]}: ${line}`);
      assert.ok(!("text" in json) || json.rawtext, `${file}: Java-style tellraw root 'text'`);
    }
    const verb = line.split(/\s+/)[0];
    assert.ok(
      ["tp", "teleport", "tellraw", "titleraw", "scoreboard", "execute", "function"].includes(verb),
      `${file}: unexpected command '${verb}'`
    );
  }
}

describe("Bedrock Behavior Pack Builder", () => {
  it("writes a format_version 2 manifest with deterministic valid UUIDs and a valid PNG icon", async () => {
    const ctx = await loadEtheirysContext({ era: "era-07-dawntrail" });
    const tmp = mkdtempSync(join(tmpdir(), "etheirys-bedrock-"));
    try {
      const res = buildBedrockPack(ctx, tmp);
      const manifest = JSON.parse(readFileSync(join(tmp, "manifest.json"), "utf8"));
      assert.equal(manifest.format_version, 2);
      assert.ok(isValidUuid(manifest.header.uuid));
      assert.equal(manifest.modules.length, 1);
      assert.equal(manifest.modules[0].type, "data");
      assert.ok(isValidUuid(manifest.modules[0].uuid));
      assert.notEqual(manifest.header.uuid, manifest.modules[0].uuid);
      assert.deepEqual(manifest.header.min_engine_version, [1, 21, 0]);
      assert.deepEqual(manifest.header.version, [0, 1, 0]);
      assert.ok(manifest.header.name && manifest.header.description);
      // deterministic
      assert.deepEqual(buildBedrockManifest(ctx), manifest);
      assert.equal(deterministicUuid("x"), deterministicUuid("x"));
      assert.equal(res.header_uuid, manifest.header.uuid);

      const png = readFileSync(join(tmp, "pack_icon.png"));
      assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      assert.equal(png.subarray(12, 16).toString("ascii"), "IHDR");
      const idatLen = png.readUInt32BE(33);
      assert.equal(png.subarray(37, 41).toString("ascii"), "IDAT");
      const inflated = inflateSync(png.subarray(41, 41 + idatLen));
      assert.equal(inflated.length, (64 * 4 + 1) * 64);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("emits visit functions for all atlas regions, gateway functions for all gateways, era functions for all 8 eras, and help", async () => {
    const ctx = await loadEtheirysContext({ era: "era-07-dawntrail" });
    const tmp = mkdtempSync(join(tmpdir(), "etheirys-bedrock-"));
    try {
      const res = buildBedrockPack(ctx, tmp);
      assert.equal(ctx.atlas.regions.length, 116);
      assert.equal(ctx.atlas.gateways.length, 16);
      assert.equal(ctx.atlas.eras.length, 8);

      const visits = readdirSync(join(tmp, "functions", "visit")).filter((f) => f.endsWith(".mcfunction"));
      assert.equal(visits.length, 116);
      for (const r of ctx.atlas.regions) {
        const f = join(tmp, "functions", "visit", `${r.id}.mcfunction`);
        assert.ok(existsSync(f), `missing visit function for ${r.id}`);
        const text = readFileSync(f, "utf8");
        const tp = commandLines(text).find((l) => l.startsWith("tp @s "));
        assert.ok(tp, `${r.id}: missing 'tp @s'`);
        const [, , x, y, z] = tp.split(/\s+/);
        assert.equal(Number(x), Math.round(r.center.x));
        assert.equal(Number(z), Math.round(r.center.z));
        assert.ok(Number(y) >= -60 && Number(y) <= 315);
        assert.ok(text.includes(r.name), `${r.id}: name missing`);
        if (r.dimension !== "etheirys:source") {
          assert.match(text, /Geyser cross-play bundle/, `${r.id}: non-Source region should mention the Geyser bundle`);
        }
        assertBedrockSyntax(`visit/${r.id}`, text);
      }
      for (const id of NEW_HUBS) assert.ok(existsSync(join(tmp, "functions", "visit", `${id}.mcfunction`)));

      const gwFiles = readdirSync(join(tmp, "functions", "gateways")).filter((f) => f.endsWith(".mcfunction"));
      for (const gw of ctx.atlas.gateways) {
        const f = join(tmp, "functions", "gateways", `${gw.id}.mcfunction`);
        assert.ok(existsSync(f), `missing gateway function for ${gw.id}`);
        const text = readFileSync(f, "utf8");
        assert.ok(text.includes(gw.stability), `${gw.id}: stability missing`);
        assert.ok(commandLines(text).some((l) => /run tp @s /.test(l)), `${gw.id}: missing tp`);
        assertBedrockSyntax(`gateways/${gw.id}`, text);
        if (gw.bidirectional) {
          const rf = join(tmp, "functions", "gateways", `${gw.id}_return.mcfunction`);
          assert.ok(existsSync(rf));
          assertBedrockSyntax(`gateways/${gw.id}_return`, readFileSync(rf, "utf8"));
        }
      }
      assert.equal(gwFiles.filter((f) => ctx.atlas.gateways.some((g) => `${g.id}.mcfunction` === f)).length, 16);

      const eras = readdirSync(join(tmp, "functions", "era")).filter((f) => f.endsWith(".mcfunction"));
      assert.equal(eras.length, 8);
      for (const e of ctx.atlas.eras) {
        const text = readFileSync(join(tmp, "functions", "era", `${e.id}.mcfunction`), "utf8");
        assert.ok(text.includes("scoreboard objectives add etheirys_era dummy"));
        assert.ok(text.includes(`scoreboard players set @s etheirys_era ${e.index}`));
        assertBedrockSyntax(`era/${e.id}`, text);
      }

      assert.ok(existsSync(join(tmp, "functions", "help.mcfunction")));
      assertBedrockSyntax("help", readFileSync(join(tmp, "functions", "help.mcfunction"), "utf8"));
      assertBedrockSyntax("etheirys_init", readFileSync(join(tmp, "functions", "etheirys_init.mcfunction"), "utf8"));
      assert.deepEqual(JSON.parse(readFileSync(join(tmp, "functions", "tick.json"), "utf8")).values, ["etheirys_init"]);

      assert.equal(res.regionVisitCount, 116);
      assert.equal(res.gatewayCount, 16);
      assert.equal(res.eraCount, 8);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("CLI build-bedrock-pack writes the pack", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "etheirys-bedrock-cli-"));
    try {
      const out = execFileSync(process.execPath, [join(import.meta.dirname, "..", "src", "cli.mjs"), "build-bedrock-pack", "--out", join(tmp, "pack")], {
        encoding: "utf8",
      });
      const res = JSON.parse(out);
      assert.equal(res.regionVisitCount, 116);
      assert.ok(existsSync(join(tmp, "pack", "manifest.json")));
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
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
