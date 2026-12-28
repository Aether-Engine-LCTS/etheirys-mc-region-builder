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
  findSkyPlates,
  loadZoneRasters,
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
    assert.equal(materialToBlocks(MATERIAL.LIGHT_FIXTURE, laNoscea, true, 10, 20).surface, "minecraft:lit_redstone_lamp");
    assert.equal(materialToBlocks(MATERIAL.TERRAIN_DEFAULT, laNoscea, true, 10, 20), null);

    assert.equal(lightToBlock({ color: [80, 180, 255], intensity: 1.2, range: 10 }), "minecraft:sea_lantern");
    assert.equal(lightToBlock({ color: [255, 190, 120], intensity: 1.0, range: 8 }), "minecraft:torch");
    assert.equal(lightToBlock({ color: [255, 220, 150], intensity: 2.5, range: 20 }), "minecraft:lit_redstone_lamp");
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
      assert.equal(res.blocks["minecraft:lit_redstone_lamp"], 1);
      assert.equal(res.blocks["minecraft:sea_lantern"], 1);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("keeps v3 geometry above the v2-derived clip window when atlas clip mode is none", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "etheirys-clip-"));
    try {
      const zdir = path.join(tmp, "128_s1t1");
      fs.mkdirSync(zdir, { recursive: true });
      const W = 16, D = 16, L = 2, n = W * D;
      const layersF = new Float32Array(L * n).fill(Number.NaN);
      const layersS = new Uint8Array(L * n);
      for (let k = 0; k < n; k++) { layersF[k] = 10; layersS[k] = SURFACE.TERRAIN; }
      for (let j = 6; j < 10; j++) for (let i = 6; i < 10; i++) {
        const k = j * W + i;
        layersF[k] = 150; layersS[k] = SURFACE.STRUCTURE;
        layersF[n + k] = 40; layersS[n + k] = SURFACE.STRUCTURE;
      }
      const writeGz = (name, a) => fs.writeFileSync(path.join(zdir, name), zlib.gzipSync(Buffer.from(a.buffer, a.byteOffset, a.byteLength)));
      writeGz("heightmap.f32.gz", layersF.slice(0, n));
      writeGz("surface.u8.gz", layersS.slice(0, n));
      writeGz("layers.f32.gz", layersF);
      writeGz("layers-surface.u8.gz", layersS);
      fs.writeFileSync(path.join(zdir, "heightmap.json"), JSON.stringify({
        file: "heightmap.f32.gz", surfaceFile: "surface.u8.gz", layersFile: "layers.f32.gz",
        layersSurfaceFile: "layers-surface.u8.gz", originX: 0, originZ: 0, width: W, depth: D, layers: L,
      }));
      const base = {
        territoryId: 128, placeName: "Limsa Lominsa Upper Decks", folder: "128_s1t1", region: "La Noscea",
        dimension: "etheirys:source", worldOriginX: 0, worldOriginZ: 0, bedrockYOffset: 64,
        bedrockClipMinY: -5.89, bedrockClipMaxY: 98.13,
      };
      const run = (mode) => {
        const ldb = new BedrockLevelDbWriter(path.join(tmp, "db_" + mode));
        const res = voxelizeZoneToBedrock({ ...base, bedrockClipMode: mode }, tmp, ldb);
        ldb.close();
        return res;
      };
      assert.equal(run("none").columnsFilled, n, "clip mode none must not drop tower columns");
      assert.equal(run("walkable-window").columnsFilled, n - 16, "explicit clip modes still clip above clipMax");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("does not mistake a flat roof ringed by taller towers for a sky disc", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "etheirys-roof-"));
    try {
      const mk = (name, ringTowers) => {
        const zdir = path.join(tmp, name);
        fs.mkdirSync(zdir, { recursive: true });
        const W = 96, D = 96, L = 2, n = W * D;
        const lf = new Float32Array(L * n).fill(Number.NaN);
        const ls = new Uint8Array(L * n);
        for (let k = 0; k < n; k++) { lf[k] = 20; ls[k] = SURFACE.TERRAIN; }
        for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) {
          const k = j * W + i;
          if ((i - 48) ** 2 + (j - 48) ** 2 <= 28 ** 2) {
            lf[k] = 112; ls[k] = SURFACE.STRUCTURE;
            lf[n + k] = 80; ls[n + k] = SURFACE.STRUCTURE;
          }
        }
        if (ringTowers) {
          for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) {
            const r = Math.hypot(i - 48, j - 48);
            if (r > 28 && r <= 33) { const k = j * W + i; lf[k] = 150; ls[k] = SURFACE.STRUCTURE; }
          }
        }
        const writeGz = (nm, a) => fs.writeFileSync(path.join(zdir, nm), zlib.gzipSync(Buffer.from(a.buffer, a.byteOffset, a.byteLength)));
        writeGz("heightmap.f32.gz", lf.slice(0, n));
        writeGz("surface.u8.gz", ls.slice(0, n));
        writeGz("layers.f32.gz", lf);
        writeGz("layers-surface.u8.gz", ls);
        fs.writeFileSync(path.join(zdir, "heightmap.json"), JSON.stringify({
          file: "heightmap.f32.gz", surfaceFile: "surface.u8.gz", layersFile: "layers.f32.gz",
          layersSurfaceFile: "layers-surface.u8.gz", originX: 0, originZ: 0, width: W, depth: D, layers: L,
        }));
        return loadZoneRasters(zdir);
      };
      assert.equal(findSkyPlates(mk("sky", false), { seaY: 0 }).plates.length, 1, "isolated floating disc is still removed as a sky plate");
      assert.equal(findSkyPlates(mk("roof", true), { seaY: 0 }).plates.length, 0, "flat roof enclosed by taller towers must be kept");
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

  // Helper: capture subchunk v9 buffers from a mock dbWriter and look up block names at (wx, wy, wz)
  function createBlockCapturer() {
    const subChunks = new Map(); // "cx,cz,sy" -> Buffer
    const dbWriter = {
      put(key, val) {
        if (key.length === 10 && key[8] === CHUNK_TAG.SubChunkPrefix) {
          const cx = key.readInt32LE(0), cz = key.readInt32LE(4), sy = key.readInt8(9);
          subChunks.set(`${cx},${cz},${sy}`, Buffer.from(val));
        } else if (key.length === 14 && key[12] === CHUNK_TAG.SubChunkPrefix) {
          const cx = key.readInt32LE(0), cz = key.readInt32LE(4), sy = key.readInt8(13);
          subChunks.set(`${cx},${cz},${sy}`, Buffer.from(val));
        }
      },
    };
    function getBlock(wx, wy, wz) {
      const cx = Math.floor(wx / 16), cz = Math.floor(wz / 16), sy = Math.floor(wy / 16);
      const buf = subChunks.get(`${cx},${cz},${sy}`);
      if (!buf) return "minecraft:air";
      const bits = buf[3] >> 1;
      const lx = ((wx % 16) + 16) % 16, lz = ((wz % 16) + 16) % 16, ly = ((wy % 16) + 16) % 16;
      const idx = (lx << 8) | (lz << 4) | ly;
      let pIdx = 0;
      let off = 4;
      if (bits > 0) {
        const bpw = Math.floor(32 / bits);
        const wordCount = Math.ceil(4096 / bpw);
        const w = Math.floor(idx / bpw);
        const shift = (idx % bpw) * bits;
        pIdx = (buf.readUInt32LE(off + w * 4) >>> shift) & ((1 << bits) - 1);
        off += wordCount * 4;
        const palLen = buf.readInt32LE(off);
        off += 4;
        if (pIdx >= palLen) return "minecraft:air";
      }
      // Parse pIdx-th LE NBT compound to read its "name" string
      for (let p = 0; p <= pIdx; p++) {
        // compound tag (10) + empty name (u16=0)
        off += 3;
        let name = "minecraft:air";
        while (off < buf.length && buf[off] !== 0) {
          const tag = buf[off++];
          const kLen = buf.readUInt16LE(off); off += 2;
          const k = buf.toString("utf8", off, off + kLen); off += kLen;
          if (tag === 8) {
            const vLen = buf.readUInt16LE(off); off += 2;
            const v = buf.toString("utf8", off, off + vLen); off += vLen;
            if (k === "name") name = v;
          } else if (tag === 3) {
            off += 4;
          } else if (tag === 10) {
            // empty states compound -> skip until End (0)
            while (buf[off] !== 0) off++;
            off++;
          } else {
            throw new Error("Unexpected NBT tag in test decoder: " + tag);
          }
        }
        off++; // End of compound
        if (p === pIdx) return name;
      }
      return "minecraft:air";
    }
    return { dbWriter, getBlock };
  }

  it("loads walls.bin.gz and builds solid vertical room walls while keeping interior air open", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "etheirys-walls-"));
    try {
      const zdir = path.join(tmp, "128_s1t1");
      fs.mkdirSync(zdir, { recursive: true });
      const W = 16, D = 16, L = 3, n = W * D;
      const layersF = new Float32Array(L * n).fill(Number.NaN);
      const layersS = new Uint8Array(L * n);
      const layersM = new Uint8Array(L * n);
      // 12x12 room from i=2..13, j=2..13 with floor at y=0 (INTERIOR_FLOOR) and ceiling at y=8 (ROOF_TILE)
      for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) {
        const k = j * W + i;
        if (i >= 2 && i <= 13 && j >= 2 && j <= 13) {
          layersF[k] = 8; layersS[k] = SURFACE.STRUCTURE; layersM[k] = MATERIAL.ROOF_TILE;
          layersF[n + k] = 0; layersS[n + k] = SURFACE.STRUCTURE; layersM[n + k] = MATERIAL.INTERIOR_FLOOR;
        } else {
          layersF[k] = 0; layersS[k] = SURFACE.TERRAIN; layersM[k] = MATERIAL.TERRAIN_DEFAULT;
        }
      }
      const writeGz = (name, a) => fs.writeFileSync(path.join(zdir, name), zlib.gzipSync(Buffer.from(a.buffer, a.byteOffset, a.byteLength)));
      writeGz("heightmap.f32.gz", layersF.slice(0, n));
      writeGz("surface.u8.gz", layersS.slice(0, n));
      writeGz("material.u8.gz", layersM.slice(0, n));
      writeGz("layers.f32.gz", layersF);
      writeGz("layers-surface.u8.gz", layersS);
      writeGz("layers-material.u8.gz", layersM);

      // Build walls.bin.gz (EWAL v1) along the 4 perimeter walls of the room (yMin=0, yMax=8)
      const spans = [];
      for (let i = 2; i <= 13; i++) {
        spans.push([i, 2, 0, 8, MATERIAL.STONE_WALL]);
        spans.push([i, 13, 0, 8, MATERIAL.STONE_WALL]);
      }
      for (let j = 3; j <= 12; j++) {
        spans.push([2, j, 0, 8, MATERIAL.STONE_WALL]);
        spans.push([13, j, 0, 8, MATERIAL.STONE_WALL]);
      }
      const wallBuf = Buffer.alloc(20 + spans.length * 10);
      wallBuf.write("EWAL", 0, "ascii");
      wallBuf.writeUInt16LE(1, 4);
      wallBuf.writeUInt32LE(W, 8);
      wallBuf.writeUInt32LE(D, 12);
      wallBuf.writeUInt32LE(spans.length, 16);
      spans.forEach(([i, j, yMin, yMax, mat], idx) => {
        const off = 20 + idx * 10;
        wallBuf.writeUInt16LE(i, off);
        wallBuf.writeUInt16LE(j, off + 2);
        wallBuf.writeInt16LE(yMin, off + 4);
        wallBuf.writeInt16LE(yMax, off + 6);
        wallBuf.writeUInt8(mat, off + 8);
      });
      fs.writeFileSync(path.join(zdir, "walls.bin.gz"), zlib.gzipSync(wallBuf));

      fs.writeFileSync(path.join(zdir, "heightmap.json"), JSON.stringify({
        file: "heightmap.f32.gz", surfaceFile: "surface.u8.gz", materialFile: "material.u8.gz",
        layersFile: "layers.f32.gz", layersSurfaceFile: "layers-surface.u8.gz", layersMaterialFile: "layers-material.u8.gz",
        wallsFile: "walls.bin.gz", wallSpanCount: spans.length,
        originX: 0, originZ: 0, width: W, depth: D, layers: L,
      }));
      fs.writeFileSync(path.join(zdir, "lights.json"), JSON.stringify({
        territoryId: 128, count: 1,
        lights: [{ id: 1, type: "Point", position: [7, 4, 7], color: [255, 200, 120], intensity: 1.2, range: 9 }],
      }));

      const cap = createBlockCapturer();
      const zone = {
        territoryId: 128, placeName: "Limsa Lominsa Upper Decks", folder: "128_s1t1", region: "La Noscea",
        dimension: "etheirys:source", worldOriginX: 0, worldOriginZ: 0, bedrockYOffset: 64,
        bedrockClipMinY: -512, bedrockClipMaxY: 512,
      };
      const res = voxelizeZoneToBedrock(zone, tmp, cap.dbWriter);

      assert.equal(res.wallSpansPlaced, spans.length);
      assert.equal(res.wallBlocksPlaced, spans.length * 9);
      // Perimeter wall is solid from y=64..72
      for (let y = 64; y <= 72; y++) {
        assert.notEqual(cap.getBlock(2, y, 7), "minecraft:air", `Expected solid wall at (2,${y},7)`);
        assert.notEqual(cap.getBlock(7, y, 2), "minecraft:air", `Expected solid wall at (7,${y},2)`);
      }
      // Interior floor at y=64 is planks, ceiling at y=72 is prismarine, interior air at y=65..71 is open
      assert.ok(cap.getBlock(7, 64, 7) === "minecraft:oak_planks" || cap.getBlock(7, 64, 7) === "minecraft:spruce_planks");
      assert.equal(cap.getBlock(5, 68, 5), "minecraft:air", "Interior room cavity must stay open air");
      assert.equal(cap.getBlock(7, 68, 7), "minecraft:lit_redstone_lamp", "Interior light must still place in air");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("fills tall hollow sea stacks down to seabed with diorite/calcite while keeping narrow bridges open", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "etheirys-cliff-"));
    try {
      const zdir = path.join(tmp, "129_s1t2");
      fs.mkdirSync(zdir, { recursive: true });
      const W = 64, D = 64, L = 2, n = W * D;
      const layersF = new Float32Array(L * n).fill(Number.NaN);
      const layersS = new Uint8Array(L * n);
      const layersM = new Uint8Array(L * n);

      // Ocean across entire 64x64 grid at y=0
      for (let k = 0; k < n; k++) {
        layersF[k] = 0; layersS[k] = SURFACE.WATER; layersM[k] = MATERIAL.WATER;
      }
      // Tall 22x22 sea stack (i=6..27, j=6..27) at y=80 (above maxSolidDepth=64!)
      for (let j = 6; j <= 27; j++) for (let i = 6; i <= 27; i++) {
        const k = j * W + i;
        layersF[k] = 80; layersS[k] = SURFACE.STRUCTURE; layersM[k] = MATERIAL.MARBLE_QUARTZ;
      }
      // Narrow 6-block-wide bridge (i=40..45, j=10..50) at y=20 over water with NO lower layer stored
      for (let j = 10; j <= 50; j++) for (let i = 40; i <= 45; i++) {
        const k = j * W + i;
        layersF[k] = 20; layersS[k] = SURFACE.STRUCTURE; layersM[k] = MATERIAL.STONE_WALL;
      }

      const writeGz = (name, a) => fs.writeFileSync(path.join(zdir, name), zlib.gzipSync(Buffer.from(a.buffer, a.byteOffset, a.byteLength)));
      writeGz("heightmap.f32.gz", layersF.slice(0, n));
      writeGz("surface.u8.gz", layersS.slice(0, n));
      writeGz("material.u8.gz", layersM.slice(0, n));
      writeGz("layers.f32.gz", layersF);
      writeGz("layers-surface.u8.gz", layersS);
      writeGz("layers-material.u8.gz", layersM);
      fs.writeFileSync(path.join(zdir, "heightmap.json"), JSON.stringify({
        file: "heightmap.f32.gz", surfaceFile: "surface.u8.gz", materialFile: "material.u8.gz",
        layersFile: "layers.f32.gz", layersSurfaceFile: "layers-surface.u8.gz", layersMaterialFile: "layers-material.u8.gz",
        originX: 0, originZ: 0, width: W, depth: D, layers: L,
      }));

      const cap = createBlockCapturer();
      const zone = {
        territoryId: 129, placeName: "Limsa Lominsa Lower Decks", folder: "129_s1t2", region: "La Noscea",
        dimension: "etheirys:source", worldOriginX: 0, worldOriginZ: 0, bedrockYOffset: 64,
        bedrockClipMinY: -512, bedrockClipMaxY: 512,
      };
      const res = voxelizeZoneToBedrock(zone, tmp, cap.dbWriter);

      assert.ok(res.cliffFillColumns >= 400, `Expected sea stack columns to trigger deep cliff fill, got ${res.cliffFillColumns}`);
      // Sea stack center (16, 16): seaMc=64, seabed=24, top=144. Every block from 24..143 must be solid!
      let diorite = 0, calcite = 0;
      for (let y = 24; y <= 140; y++) {
        const b = cap.getBlock(16, y, 16);
        assert.notEqual(b, "minecraft:air", `Sea stack must not be hollow at y=${y}`);
        if (b === "minecraft:diorite") diorite++;
        if (b === "minecraft:calcite") calcite++;
      }
      assert.ok(diorite > 40 && calcite > 15, `Expected ~70/30 diorite/calcite mix, got diorite=${diorite}, calcite=${calcite}`);

      // Narrow bridge center (42, 30): deck at y=82..84 is solid, space underneath y=66..80 is OPEN AIR!
      assert.notEqual(cap.getBlock(42, 84, 30), "minecraft:air", "Bridge deck must be solid");
      for (let y = 66; y <= 80; y++) {
        assert.equal(cap.getBlock(42, y, 30), "minecraft:air", `Bridge underside must stay open at y=${y}`);
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
  it("builds elevated wooden walkways mostly from planks with iron edge bracing and supported torches", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "etheirys-walkways-"));
    try {
      const zdir = path.join(tmp, "128_s1t1");
      fs.mkdirSync(zdir, { recursive: true });
      const W = 32, D = 32, L = 3, n = W * D;
      const f = new Float32Array(L * n).fill(Number.NaN);
      const s = new Uint8Array(L * n), m = new Uint8Array(L * n);
      for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) {
        const k = j * W + i;
        let mat = 0;
        if (i >= 2 && i <= 29 && j >= 3 && j <= 6) mat = MATERIAL.WOOD_TIMBER;
        if (i >= 2 && i <= 29 && j >= 11 && j <= 14) mat = MATERIAL.MARBLE_QUARTZ;
        if (i >= 2 && i <= 29 && j >= 19 && j <= 22) mat = MATERIAL.MARBLE_QUARTZ;
        if (i >= 2 && i <= 15 && j >= 25 && j <= 30) mat = MATERIAL.SHIP_HULL;
        if (mat) {
          f[k] = 12; s[k] = SURFACE.STRUCTURE; m[k] = mat;
          f[n + k] = 0; s[n + k] = SURFACE.TERRAIN; m[n + k] = MATERIAL.TERRAIN_DEFAULT;
        } else {
          f[k] = 0; s[k] = SURFACE.TERRAIN; m[k] = MATERIAL.TERRAIN_DEFAULT;
        }
      }
      const writeGz = (name, a) => fs.writeFileSync(path.join(zdir, name), zlib.gzipSync(Buffer.from(a.buffer, a.byteOffset, a.byteLength)));
      writeGz("heightmap.f32.gz", f.slice(0, n));
      writeGz("surface.u8.gz", s.slice(0, n));
      writeGz("material.u8.gz", m.slice(0, n));
      writeGz("layers.f32.gz", f);
      writeGz("layers-surface.u8.gz", s);
      writeGz("layers-material.u8.gz", m);
      fs.writeFileSync(path.join(zdir, "heightmap.json"), JSON.stringify({
        file: "heightmap.f32.gz", surfaceFile: "surface.u8.gz", materialFile: "material.u8.gz",
        layersFile: "layers.f32.gz", layersSurfaceFile: "layers-surface.u8.gz", layersMaterialFile: "layers-material.u8.gz",
        originX: 0, originZ: 0, width: W, depth: D, layers: L,
      }));
      fs.writeFileSync(path.join(zdir, "structures.json"), JSON.stringify({ structures: [{
        modelPath: "bg/ffxiv/sea_s1/twn/common/bgparts/s1t0_u2_bri01.mdl",
        materialClass: "marbleQuartz", min: [2, 11, 19], max: [30, 13, 23],
      }] }));
      fs.writeFileSync(path.join(zdir, "lights.json"), JSON.stringify({ lights: [
        { position: [24, 1, 28], color: [255, 200, 120], intensity: 1, range: 4 },
        { position: [27, 5, 28], color: [255, 200, 120], intensity: 1, range: 4 },
      ] }));
      const cap = createBlockCapturer();
      const zone = {
        territoryId: 128, placeName: "Limsa Lominsa Upper Decks", folder: "128_s1t1", region: "La Noscea",
        dimension: "etheirys:source", worldOriginX: 0, worldOriginZ: 0, bedrockYOffset: 64,
        bedrockClipMinY: -512, bedrockClipMaxY: 512,
      };
      voxelizeZoneToBedrock(zone, tmp, cap.dbWriter, { fillOcean: false });
      for (const start of [3, 19]) {
        let planks = 0, iron = 0;
        for (let i = 2; i <= 29; i++) for (let j = start; j < start + 4; j++) {
          const b = cap.getBlock(i, 76, j);
          if (b === "minecraft:iron_block") {
            iron++;
            assert.ok(j === start || j === start + 3, "Surface bracing stays on walkway edges");
          } else {
            assert.ok(b === "minecraft:oak_planks" || b === "minecraft:spruce_planks", `Unexpected walkway block ${b} at ${i},${j}`);
            planks++;
          }
        }
        assert.ok(iron > 0 && planks > iron * 3, `Expected mostly planks, got ${planks} planks and ${iron} iron`);
        assert.equal(cap.getBlock(10, 70, start + 1), "minecraft:air");
      }
      for (let i = 2; i <= 29; i++) {
        assert.ok(["minecraft:smooth_quartz", "minecraft:quartz_block", "minecraft:calcite"].includes(cap.getBlock(i, 76, 12)));
      }
      for (let i = 2; i <= 15; i++) {
        assert.ok(["minecraft:dark_oak_planks", "minecraft:spruce_planks"].includes(cap.getBlock(i, 76, 27)));
      }
      assert.equal(cap.getBlock(24, 65, 28), "minecraft:torch");
      assert.equal(cap.getBlock(27, 69, 28), "minecraft:lit_redstone_lamp");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
