import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { loadEtheirysContext } from "../src/loaders.mjs";
import { readLevelDat, unwrapNbt } from "../src/nbt.mjs";
import { readRegionFile } from "../src/anvil.mjs";
import { buildWorldSave, DEFAULT_HUB_REGIONS } from "../src/world-builder.mjs";

describe("Full World-Save Builder & CLI", () => {
  it("builds a complete playable hubs world save with valid level.dat, .mca files across all 5 dimensions, and verified Conservation-of-Stone manifest", async () => {
    const ctx = await loadEtheirysContext({ era: "era-07-dawntrail" });
    const tmp = mkdtempSync(join(tmpdir(), "etheirys-save-"));
    try {
      const manifest = buildWorldSave({
        ctx,
        outDir: tmp,
        regions: "hubs",
        radius: 1,
        levelName: "Etheirys Hubs",
      });

      assert.equal(manifest.totals.regions_built, DEFAULT_HUB_REGIONS.length);
      assert.equal(manifest.totals.chunks_built, DEFAULT_HUB_REGIONS.length * 9);
      assert.equal(manifest.conservation_of_stone.ok, true);
      assert.equal(manifest.conservation_of_stone.core_hash, ctx.worldSource.core_hash);

      // Verify level.dat gzipped NBT round-trip
      const level = unwrapNbt(readLevelDat(join(tmp, "level.dat")).value).Data;
      assert.equal(level.LevelName, "Etheirys Hubs");
      assert.equal(level.SpawnX, 60000);
      assert.equal(level.SpawnZ, 380000);

      // Verify datapack exists inside save
      assert.ok(existsSync(join(tmp, "datapacks/etheirys_world/pack.mcmeta")));
      assert.ok(existsSync(join(tmp, "datapacks/etheirys_world/geyser-mappings.json")));

      // Verify .mca files exist in Source, First, Thirteenth, Mare Lamentorum, Ultima Thule
      const expectedDirs = [
        "region",
        "dimensions/etheirys/first/region",
        "dimensions/etheirys/thirteenth/region",
        "dimensions/etheirys/mare_lamentorum/region",
        "dimensions/etheirys/ultima_thule/region",
      ];
      for (const rel of expectedDirs) {
        const dir = join(tmp, rel);
        assert.ok(existsSync(dir), `missing dimension region dir: ${rel}`);
        const mcas = readdirSync(dir).filter((f) => f.endsWith(".mca"));
        assert.ok(mcas.length > 0, `no .mca files in ${rel}`);
        // Parse the first .mca file in each dimension to guarantee binary validity
        const parsed = readRegionFile(join(dir, mcas[0]));
        assert.ok(parsed.chunks.size > 0, `empty .mca in ${rel}`);
      }

      // Verify manifest.json on disk matches returned object
      const onDisk = JSON.parse(readFileSync(join(tmp, "manifest.json"), "utf8"));
      assert.equal(onDisk.conservation_of_stone.core_hash, manifest.conservation_of_stone.core_hash);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("supports all 3 CLI subcommands (build-datapack, build-region, build-world-save)", () => {
    const tmp = mkdtempSync(join(tmpdir(), "etheirys-cli-"));
    try {
      const cli = join(process.cwd(), "src/cli.mjs");

      const dpOut = execFileSync(process.execPath, [cli, "build-datapack", "--out", join(tmp, "dp")], {
        encoding: "utf8",
      });
      const dpRes = JSON.parse(dpOut);
      assert.ok(dpRes.gatewayCount >= 15);
      assert.ok(dpRes.regionVisitCount >= 111);

      const regOut = execFileSync(
        process.execPath,
        [cli, "build-region", "--dimension", "etheirys:first", "--region", "crystarium", "--radius", "0", "--out", join(tmp, "reg")],
        { encoding: "utf8" }
      );
      const regRes = JSON.parse(regOut);
      assert.equal(regRes.chunkCount, 1);
      assert.ok(existsSync(join(tmp, "reg", "r.0.0.mca")));

      const saveOut = execFileSync(
        process.execPath,
        [cli, "build-world-save", "--out", join(tmp, "save"), "--regions", "uldah,crystarium,fell_court_of_troia", "--radius", "0"],
        { encoding: "utf8" }
      );
      const saveRes = JSON.parse(saveOut);
      assert.equal(saveRes.totals.chunks_built, 3);
      assert.equal(saveRes.conservation_of_stone.ok, true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
