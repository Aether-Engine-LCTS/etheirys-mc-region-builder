import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  crc32c,
  maskCrc,
  encodeChunkKey,
  encodeSubChunkV9,
  encodeData3D,
  encodeBedrockLevelDat,
  BedrockLevelDbWriter,
  CHUNK_TAG,
} from "../src/bedrock-leveldb.mjs";
import { getRegionPalette } from "../src/export-voxelizer.mjs";
import { compileEtheirysMcworld } from "../src/mcworld-compiler.mjs";

describe("Bedrock 1.26.70 LevelDB & Export .mcworld Compiler", () => {
  it("encodes valid Overworld (9/10B) and custom dimension (13/14B) chunk keys", () => {
    const owVer = encodeChunkKey(10, -5, null, CHUNK_TAG.Version);
    assert.equal(owVer.length, 9);
    assert.equal(owVer.readInt32LE(0), 10);
    assert.equal(owVer.readInt32LE(4), -5);
    assert.equal(owVer[8], 44);

    const owSub = encodeChunkKey(10, -5, 0, CHUNK_TAG.SubChunkPrefix, -4);
    assert.equal(owSub.length, 10);
    assert.equal(owSub.readInt8(9), -4);

    const custSub = encodeChunkKey(10, -5, 3, CHUNK_TAG.SubChunkPrefix, -32);
    assert.equal(custSub.length, 14);
    assert.equal(custSub.readInt32LE(8), 3);
    assert.equal(custSub[12], 47);
    assert.equal(custSub.readInt8(13), -32);
  });

  it("encodes SubChunk v9 (single-block & multi-block palettes) and Data3D", () => {
    const single = encodeSubChunkV9(0, new Uint16Array(4096), ["minecraft:stone"]);
    assert.equal(single[0], 9);
    assert.equal(single[1], 1);
    assert.equal(single.readInt8(2), 0);
    assert.equal(single[3], 0); // 0 bits per block

    const blocks = new Uint16Array(4096);
    blocks[0] = 1;
    blocks[4095] = 2;
    const multi = encodeSubChunkV9(-2, blocks, ["minecraft:air", "minecraft:grass_block", "minecraft:dirt"]);
    assert.equal(multi[0], 9);
    assert.equal(multi.readInt8(2), -2);
    assert.equal(multi[3], (2 << 1)); // 2 bits per block for 3 palette entries

    const d3d = encodeData3D(new Uint16Array(256).fill(100), 1, 64);
    assert.equal(d3d.length, 512 + 5 + 63);
  });

  it("writes valid LevelDB SSTable (.ldb), MANIFEST-000001, CURRENT, and level.dat", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "etheirys-ldb-"));
    try {
      const ldb = new BedrockLevelDbWriter(path.join(tmp, "db"), { flushBytes: 1024 });
      for (let i = 0; i < 30; i++) {
        ldb.put(encodeChunkKey(i, 0, null, CHUNK_TAG.Version), Buffer.from([40]));
      }
      const stats = ldb.close();
      assert.ok(stats.tables >= 1);
      assert.equal(stats.totalKeys, 30);
      assert.ok(fs.existsSync(path.join(tmp, "db", "CURRENT")));
      assert.ok(fs.existsSync(path.join(tmp, "db", "MANIFEST-000001")));
      assert.equal(fs.readFileSync(path.join(tmp, "db", "CURRENT"), "utf8").trim(), "MANIFEST-000001");
      // Check LevelDB magic at end of 000002.ldb
      const tbl = fs.readFileSync(path.join(tmp, "db", "000002.ldb"));
      assert.equal(tbl.readBigUInt64LE(tbl.length - 8), 0xdb4775248b80fb57n);

      const ldat = encodeBedrockLevelDat({ levelName: "Test", spawnX: 1, spawnY: 70, spawnZ: 2 });
      assert.equal(ldat.readInt32LE(0), 10);
      assert.equal(ldat.readInt32LE(4), ldat.length - 8);
      assert.ok(maskCrc(crc32c(Buffer.from("hello"))) > 0);
      assert.equal(getRegionPalette("La Noscea", "etheirys:source").struct, "minecraft:smooth_quartz");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("compiles a real FFXIV zone (144 Gold Saucer) into a valid Bedrock 1.26.70 .mcworld", () => {
    const layoutPath = "/workspace/etheirys-atlas-data/data/atlas_layout.json";
    const exportDir = "/workspace/etheirys-export-data/etheirys-export";
    if (!fs.existsSync(layoutPath) || !fs.existsSync(exportDir)) return;
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "etheirys-gs-"));
    try {
      const res = compileEtheirysMcworld({
        layoutPath,
        exportDir,
        workDir: path.join(tmp, "world"),
        mcworldPath: path.join(tmp, "gold_saucer.mcworld"),
        territoryIds: [144],
        levelName: "Gold Saucer Test",
      });
      assert.equal(res.zonesCompiled, 1);
      assert.ok(res.totalChunks > 100);
      assert.ok(res.mcworldBytes > 10000);
      // Verify embedded 1.26.70 Behavior Pack custom dimensions
      const srcDim = JSON.parse(fs.readFileSync(path.join(tmp, "world/behavior_packs/etheirys_bp/dimensions/etheirys_source.json"), "utf8"));
      assert.equal(srcDim.format_version, "1.26.70");
      assert.equal(srcDim["minecraft:dimension"].components["minecraft:dimension_height"].min_y, -512);
      assert.equal(srcDim["minecraft:dimension"].components["minecraft:dimension_height"].height_range, 1024);
      assert.equal(srcDim["minecraft:dimension"].components["minecraft:generation"].generator_type, "void");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
