import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadEtheirysContext } from "../src/loaders.mjs";
import { ACTIVE_DIMENSIONS, buildDatapack } from "../src/datapack.mjs";

describe("Full-World Minecraft Datapack Generator", () => {
  it("emits all 5 active dimensions, 15 gateways, 8 eras, 111 visit functions, and valid JSON/mcfunction", async () => {
    const ctx = await loadEtheirysContext({ era: "era-07-dawntrail" });
    const tmp = mkdtempSync(join(tmpdir(), "etheirys-dp-"));
    try {
      const summary = buildDatapack(ctx, tmp);
      assert.equal(summary.dimensions.length, 5);
      assert.ok(summary.gatewayCount >= 15, 'expected at least 15 gateways');
      assert.equal(summary.gatewayCount, ctx.atlas.gateways.length);
      assert.equal(summary.eraCount, 8);
      assert.ok(summary.regionVisitCount >= 111);
      assert.equal(summary.regionVisitCount, ctx.atlas.regions.length);

      // pack.mcmeta
      const mcmeta = JSON.parse(readFileSync(join(tmp, "pack.mcmeta"), "utf8"));
      assert.equal(mcmeta.pack.pack_format, 61);

      // All 5 active dimension_type + dimension JSONs
      for (const dim of ACTIVE_DIMENSIONS) {
        const dtPath = join(tmp, "data/etheirys/dimension_type", `${dim.key}.json`);
        const dPath = join(tmp, "data/etheirys/dimension", `${dim.key}.json`);
        assert.ok(existsSync(dtPath), `missing ${dtPath}`);
        assert.ok(existsSync(dPath), `missing ${dPath}`);
        const dt = JSON.parse(readFileSync(dtPath, "utf8"));
        const d = JSON.parse(readFileSync(dPath, "utf8"));
        assert.equal(dt.height, 384);
        assert.equal(d.type, dim.id);
      }

      // load & tick tags
      const loadTag = JSON.parse(readFileSync(join(tmp, "data/minecraft/tags/function/load.json"), "utf8"));
      const tickTag = JSON.parse(readFileSync(join(tmp, "data/minecraft/tags/function/tick.json"), "utf8"));
      assert.deepEqual(loadTag.values, ["etheirys:load"]);
      assert.deepEqual(tickTag.values, ["etheirys:tick"]);

      // All 15 gateway mcfunctions (+ return functions)
      for (const gw of ctx.atlas.gateways) {
        const fnPath = join(tmp, "data/etheirys/function/gateways", `${gw.id}.mcfunction`);
        assert.ok(existsSync(fnPath), `missing gateway function ${gw.id}`);
        const text = readFileSync(fnPath, "utf8");
        assert.match(text, /execute if score #world etheirys_era matches \d+\.\. in .+ run tp @s/);
        assert.match(text, /particle /);
        assert.match(text, /playsound /);
      }

      // Tick proximity triggers include all 15 gateways
      const tickText = readFileSync(join(tmp, "data/etheirys/function/tick.mcfunction"), "utf8");
      for (const gw of ctx.atlas.gateways) {
        assert.ok(tickText.includes(`etheirys:gateways/${gw.id}`), `tick missing ${gw.id}`);
      }

      // All 8 era functions
      const eraFiles = readdirSync(join(tmp, "data/etheirys/function/era"));
      assert.equal(eraFiles.length, 8);

      // All 111 region visit functions
      const visitFiles = readdirSync(join(tmp, "data/etheirys/function/visit"));
      assert.equal(visitFiles.length, ctx.atlas.regions.length);
      for (const r of ctx.atlas.regions) {
        const vp = join(tmp, "data/etheirys/function/visit", `${r.id}.mcfunction`);
        const vt = readFileSync(vp, "utf8");
        assert.match(vt, /^execute in .+ run tp @s -?\d+ -?\d+ -?\d+$/m);
      }

      // geyser-mappings.json
      const geyser = JSON.parse(readFileSync(join(tmp, "geyser-mappings.json"), "utf8"));
      assert.equal(geyser.gateways.length, ctx.atlas.gateways.length);
      assert.ok(geyser.blocks["etheirys:thanalan_limestone"]);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
