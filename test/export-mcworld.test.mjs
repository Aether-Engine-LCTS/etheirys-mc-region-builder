import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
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
import {
  SURFACE,
  MATERIAL,
  getRegionPalette,
  materialToBlocks,
  lightToBlock,
  voxelizeZoneToBedrock,
} from "../src/export-voxelizer.mjs";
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

  it("maps v3 MaterialClass values and LGB/SGB lights to accurate Bedrock blocks", () => {
    const laNoscea = getRegionPalette("La Noscea", "etheirys:source");
    const hull = materialToBlocks(MATERIAL.SHIP_HULL, laNoscea, true, 10, 20);
    assert.ok(hull.surface === "minecraft:dark_oak_planks" || hull.surface === "minecraft:spruce_planks");
    assert.equal(materialToBlocks(MATERIAL.SAIL_CLOTH, laNoscea, true, 10, 20).surface, "minecraft:white_wool");
    assert.equal(materialToBlocks(MATERIAL.SAIL_CLOTH, laNoscea, true, 10, 20).thin, true);
    const limsaRoof = materialToBlocks(MATERIAL.ROOF_TILE, laNoscea, true, 10, 20);
    assert.ok(limsaRoof.surface === "minecraft:prismarine" || limsaRoof.surface === "minecraft:dark_prismarine");
    assert.equal(materialToBlocks(MATERIAL.GLASS_WINDOW, laNoscea, true, 10, 20).surface, "minecraft:glass");
    assert.equal(materialToBlocks(MATERIAL.FOLIAGE, laNoscea, true, 10, 20).surface, "minecraft:oak_leaves");
    assert.equal(materialToBlocks(MATERIAL.LIGHT_FIXTURE, laNoscea, true, 10, 20).surface, "minecraft:shroomlight");
    assert.equal(materialToBlocks(MATERIAL.TERRAIN_DEFAULT, laNoscea, true, 10, 20), null);

    assert.equal(lightToBlock({ color: [80, 180, 255], intensity: 1.2, range: 10 }), "minecraft:sea_lantern");
    assert.equal(lightToBlock({ color: [255, 190, 120], intensity: 1.0, range: 8 }), "minecraft:shroomlight");
    assert.equal(lightToBlock({ color: [255, 220, 150], intensity: 2.5, range: 20 }), "minecraft:glowstone");
  });

  it("voxelizes a v3 5-layer zone with ship materials, deep 40-block ocean, and lights.json", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "etheirys-v3-"));
    try {
      const zdir = path.join(tmp, "128_s1t1");
      fs.mkdirSync(zdir, { recursive: true });
      const W = 16, D = 16, L = 5, n = W * D;
      const layersF = new Float32Array(L * n).fill(Number.NaN);
      const layersS = new Uint8Array(L * n);
      const layersM = new Uint8Array(L * n);

      // Left half: deep ocean (water-class at y=0, >= 200 cells needed for water-class sea detection -> let's use 220 water cells + 36 land/ship cells)
      for (let j = 0; j < D; j++) {
        for (let i = 0; i < W; i++) {
          const k = j * W + i;
          if (i < 4 && j < 4) {
            // 4x4 5-story building/ship column: ground (y=4), deck1 (y=8), deck2 (y=12), roof (y=16), sail (y=22)
            // Layer 0 = highest (sail), Layer 4 = lowest (ground)
            layersF[0 * n + k] = 22; layersS[0 * n + k] = SURFACE.STRUCTURE; layersM[0 * n + k] = MATERIAL.SAIL_CLOTH;
            layersF[1 * n + k] = 16; layersS[1 * n + k] = SURFACE.STRUCTURE; layersM[1 * n + k] = MATERIAL.ROOF_TILE;
            layersF[2 * n + k] = 12; layersS[2 * n + k] = SURFACE.STRUCTURE; layersM[2 * n + k] = MATERIAL.INTERIOR_FLOOR;
            layersF[3 * n + k] = 8;  layersS[3 * n + k] = SURFACE.STRUCTURE; layersM[3 * n + k] = MATERIAL.SHIP_HULL;
            layersF[4 * n + k] = 4;  layersS[4 * n + k] = SURFACE.TERRAIN;   layersM[4 * n + k] = MATERIAL.WOOD_TIMBER;
          } else {
            // 240 water cells at y=0 -> triggers water-class sea detection
            layersF[0 * n + k] = 0;
            layersS[0 * n + k] = SURFACE.WATER;
            layersM[0 * n + k] = MATERIAL.WATER;
          }
        }
      }

      const writeGz = (name, typedArr) => {
        const buf = Buffer.from(typedArr.buffer, typedArr.byteOffset, typedArr.byteLength);
        fs.writeFileSync(path.join(zdir, name), zlib.gzipSync(buf));
      };
      writeGz("heightmap.f32.gz", layersF.slice(0, n));
      writeGz("surface.u8.gz", layersS.slice(0, n));
      writeGz("material.u8.gz", layersM.slice(0, n));
      writeGz("layers.f32.gz", layersF);
      writeGz("layers-surface.u8.gz", layersS);
      writeGz("layers-material.u8.gz", layersM);

      fs.writeFileSync(path.join(zdir, "heightmap.json"), JSON.stringify({
        file: "heightmap.f32.gz",
        surfaceFile: "surface.u8.gz",
        materialFile: "material.u8.gz",
        layersFile: "layers.f32.gz",
        layersSurfaceFile: "layers-surface.u8.gz",
        layersMaterialFile: "layers-material.u8.gz",
        originX: 0,
        originZ: 0,
        width: W,
        depth: D,
        layers: L,
      }));

      fs.writeFileSync(path.join(zdir, "lights.json"), JSON.stringify({
        territoryId: 128,
        count: 2,
        lights: [
          { id: 1, type: "Point", position: [2, 10, 2], color: [255, 200, 130], intensity: 1.2, range: 9 },
          { id: 2, type: "Point", position: [3, 14, 3], color: [90, 180, 255], intensity: 1.5, range: 12 },
        ],
      }));

      const ldb = new BedrockLevelDbWriter(path.join(tmp, "db"));
      const zone = {
        territoryId: 128,
        placeName: "Limsa Lominsa Upper Decks",
        folder: "128_s1t1",
        region: "La Noscea",
        dimension: "etheirys:source",
        worldOriginX: 0,
        worldOriginZ: 0,
        bedrockYOffset: 64,
        bedrockClipMinY: -512,
        bedrockClipMaxY: 512,
      };
      const res = voxelizeZoneToBedrock(zone, tmp, ldb);
      ldb.close();

      assert.equal(res.sea.seaMc, 64);
      assert.equal(res.waterColumns, 240);
      // 240 columns * ~40 blocks deep = ~9600 water blocks (well above v2's 7-block shallow ocean)
      assert.ok((res.blocks["minecraft:water"] || 0) >= 240 * 35, `Expected deep ocean water, got ${res.blocks["minecraft:water"]}`);
      // 16 columns * 4 upper layers above ground = 64 multi-layer slabs
      assert.equal(res.multiLayerSlabs, 64);
      // Semantic materials came through!
      assert.equal(res.blocks["minecraft:white_wool"], 16);
      assert.ok((res.blocks["minecraft:prismarine"] || 0) + (res.blocks["minecraft:dark_prismarine"] || 0) === 16);
      assert.ok((res.blocks["minecraft:dark_oak_planks"] || 0) + (res.blocks["minecraft:spruce_planks"] || 0) >= 16);
      // Lights placed in hollow interior air!
      assert.equal(res.lightsPlaced, 2);
      assert.equal(res.blocks["minecraft:shroomlight"], 1);
      assert.equal(res.blocks["minecraft:sea_lantern"], 1);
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
