import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { loadEtheirysContext } from "../src/loaders.mjs";
import { readLevelDat, unwrapNbt } from "../src/nbt.mjs";
import { readRegionFile, getBlockInChunk, blockToChunk, chunkToRegion } from "../src/anvil.mjs";
import { readEntityRegionFile } from "../src/entities.mjs";
import { buildSurvivalWorld } from "../src/survival-builder.mjs";

function terrainReader(root) {
  const cache = new Map();
  return (x, y, z) => {
    const { chunkX, chunkZ } = blockToChunk(x, z);
    const { regionX, regionZ } = chunkToRegion(chunkX, chunkZ);
    const p = join(root, "region", "r." + regionX + "." + regionZ + ".mca");
    if (!cache.has(p)) cache.set(p, existsSync(p) ? readRegionFile(p) : null);
    const reg = cache.get(p);
    const c = reg?.chunks.get(chunkX + "," + chunkZ);
    if (!c) return "<unchunked>";
    return getBlockInChunk(c.nbt, ((x % 16) + 16) % 16, y, ((z % 16) + 16) % 16);
  };
}

function allVillagers(root) {
  const dir = join(root, "entities");
  const out = [];
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".mca"))) {
    const reg = readEntityRegionFile(join(dir, f));
    for (const c of reg.chunks.values()) {
      assert.equal(c.nbt.value.DataVersion.value, 4189);
      assert.equal(c.nbt.value.Position.type, 11);
      for (const e of c.nbt.value.Entities.value) out.push({ e: unwrapNbt(e), raw: e });
    }
  }
  return out;
}

describe("CurseForge Survival Custom World Edition (v0.3.0)", () => {
  it("writes a pure-Survival, advancements-enabled level.dat with vanilla world generation", async () => {
    const ctx = await loadEtheirysContext({});
    const tmp = mkdtempSync(join(tmpdir(), "etheirys-survival-"));
    try {
      const m = buildSurvivalWorld({ ctx, outDir: tmp });
      const L = unwrapNbt(readLevelDat(join(tmp, "level.dat")).value).Data;
      assert.equal(L.GameType, 0);
      assert.equal(L.allowCommands, 0);
      assert.equal(L.Difficulty, 2);
      assert.equal(L.hardcore, 0);
      assert.deepEqual(L.DataPacks.Enabled, ["vanilla"]);
      assert.deepEqual(L.DataPacks.Disabled, []);
      assert.equal(existsSync(join(tmp, "datapacks")), false, "no custom datapacks");
      const dims = L.WorldGenSettings.dimensions;
      for (const d of ["minecraft:overworld", "minecraft:the_nether", "minecraft:the_end"]) {
        assert.ok(dims[d], "WorldGenSettings has " + d);
        assert.equal(dims[d].generator.type, "minecraft:noise");
      }
      assert.equal(dims["minecraft:overworld"].generator.settings, "minecraft:overworld");
      assert.equal(L.DataVersion, 4189);

      const blk = terrainReader(tmp);
      const { x, y, z } = m.spawn;
      assert.equal(L.SpawnX, x); assert.equal(L.SpawnY, y); assert.equal(L.SpawnZ, z);
      const below = blk(x, y - 1, z);
      assert.ok(!["minecraft:air", "minecraft:water", "<unchunked>"].includes(below), "solid below spawn: " + below);
      assert.equal(blk(x, y, z), "minecraft:air");
      assert.equal(blk(x, y + 1, z), "minecraft:air");
      for (let yy = y + 2; yy <= 319; yy++) assert.equal(blk(x, yy, z), "minecraft:air", "sky above spawn at " + yy);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("round-trips real minecraft:villager entities for every settlement, including the named starter camps", async () => {
    const ctx = await loadEtheirysContext({});
    const tmp = mkdtempSync(join(tmpdir(), "etheirys-survival-"));
    try {
      const m = buildSurvivalWorld({ ctx, outDir: tmp });
      const settlements = ctx.atlas.settlements;
      assert.equal(m.totals.settlements, settlements.length);
      assert.equal(m.totals.villagers, settlements.reduce((n, s) => n + s.villager_count, 0));

      const villagers = allVillagers(tmp);
      assert.equal(villagers.length, m.totals.villagers);
      const uuids = new Set();
      for (const { e, raw } of villagers) {
        assert.equal(e.id, "minecraft:villager");
        assert.equal(raw.value.Pos.type, 9);
        assert.equal(e.Pos.length, 3);
        assert.equal(raw.value.UUID.type, 11);
        assert.equal(e.UUID.length, 4);
        uuids.add(e.UUID.join(","));
        assert.equal(e.PersistenceRequired, 1);
        assert.equal(e.Health, 20);
        assert.equal(e.VillagerData.level, 1);
        assert.match(e.VillagerData.profession, /^minecraft:[a-z_]+$/);
        assert.match(e.VillagerData.type, /^minecraft:(desert|plains|savanna|snow|swamp|taiga|jungle)$/);
      }
      assert.equal(uuids.size, villagers.length, "villager UUIDs unique");

      const blk = terrainReader(tmp);
      for (const id of ["lost_hope", "stonesthrow", "buscarrons_druthers", "quarrymill", "camp_overlook", "bronze_lake", "uldah", "gridania", "limsa_lominsa", "ishgard"]) {
        const s = settlements.find((q) => q.id === id);
        assert.ok(s, "settlement " + id);
        const near = villagers.filter(({ e }) => Math.abs(e.Pos[0] - s.x) <= 11 && Math.abs(e.Pos[2] - s.z) <= 11);
        assert.equal(near.length, s.villager_count, id + " villager count");
        for (const { e } of near) {
          assert.equal(e.VillagerData.type, "minecraft:" + s.villager_type, id + " villager type");
          assert.ok(s.professions.includes(e.VillagerData.profession.replace("minecraft:", "")), id + " profession " + e.VillagerData.profession);
          const [vx, vy, vz] = e.Pos.map(Math.floor);
          assert.equal(blk(vx, vy, vz), "minecraft:air", id + " villager feet in air");
          assert.notEqual(blk(vx, vy - 1, vz), "minecraft:air", id + " villager stands on solid block");
        }
        const info = m.settlements.find((q) => q.id === id);
        const found = new Set();
        let beds = 0;
        for (let dx = -10; dx <= 10; dx++) for (let dz = -10; dz <= 10; dz++) for (let dy = 0; dy <= 4; dy++) {
          const b = blk(s.x + dx, info.floor_y + dy, s.z + dz);
          found.add(b);
          if (b.endsWith("_bed")) beds++;
        }
        assert.ok(found.has("minecraft:bell"), id + " has bell");
        assert.ok(found.has("minecraft:campfire"), id + " has campfire");
        assert.ok(beds / 2 >= s.villager_count, id + " beds " + beds / 2 + " >= villagers " + s.villager_count);
        for (const w of s.workstations) assert.ok(found.has("minecraft:" + w), id + " has workstation " + w);
      }

      assert.ok(existsSync(join(tmp, "HOW-TO-PLAY-SURVIVAL.txt")));
      assert.ok(existsSync(join(tmp, "CURSEFORGE-DESCRIPTION.md")));
      assert.match(readFileSync(join(tmp, "HOW-TO-PLAY-SURVIVAL.txt"), "utf8"), /malm/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("CLI build-survival-world supports --settlements and --radius", () => {
    const tmp = mkdtempSync(join(tmpdir(), "etheirys-survival-cli-"));
    try {
      const out = execFileSync(process.execPath, [join(process.cwd(), "src/cli.mjs"), "build-survival-world", "--out", join(tmp, "w"), "--settlements", "lost_hope,stonesthrow", "--radius", "0"], { encoding: "utf8" });
      const res = JSON.parse(out);
      assert.equal(res.totals.settlements, 2);
      assert.equal(res.totals.villagers, 11);
      assert.equal(res.rules.GameType, 0);
      assert.ok(existsSync(join(tmp, "w", "entities")));
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
