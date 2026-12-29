import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { compileExportJavaWorld } from "../src/export-java.mjs";
import { voxelizeZoneToBedrock, MATERIAL, SURFACE } from "../src/export-voxelizer.mjs";
import { readRegionFile, getBlockInChunk } from "../src/anvil.mjs";
import { readLevelDat, unwrapNbt } from "../src/nbt.mjs";

function fixture(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "etheirys-java-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const a = path.join(tmp, "a"), b = path.join(tmp, "b");
  const zones = [];
  const make = (id, root, originX, originZ, dimension, offset = 0) => {
    const folder = `zones/${id}`;
    const dir = path.join(root, folder);
    fs.mkdirSync(dir, { recursive: true });
    const W = 8, D = 7, n = W * D;
    const h = new Float32Array(n), s = new Uint8Array(n), m = new Uint8Array(n);
    for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) {
      const k = j * W + i;
      h[k] = i === 5 ? 900 : 10 + (i % 2);
      s[k] = SURFACE.STRUCTURE;
      m[k] = [MATERIAL.ROOF_TILE, MATERIAL.LIGHT_FIXTURE, MATERIAL.FOLIAGE, MATERIAL.SHIP_HULL][(i + j + id) % 4];
    }
    const write = (name, arr) => fs.writeFileSync(path.join(dir, name), zlib.gzipSync(Buffer.from(arr.buffer)));
    write("h.gz", h); write("s.gz", s); write("m.gz", m);
    fs.writeFileSync(path.join(dir, "heightmap.json"), JSON.stringify({
      file: "h.gz", surfaceFile: "s.gz", materialFile: "m.gz", originX: 0, originZ: 0, width: W, depth: D,
    }));
    const walls = Buffer.alloc(20 + 10);
    walls.write("EWAL", 0);
    walls.writeUInt16LE(1, 4);
    walls.writeUInt32LE(W, 8);
    walls.writeUInt32LE(D, 12);
    walls.writeUInt32LE(1, 16);
    walls.writeUInt16LE(1, 20);
    walls.writeUInt16LE(2, 22);
    walls.writeInt16LE(11, 24);
    walls.writeInt16LE(18, 26);
    walls.writeUInt8(MATERIAL.STONE_WALL, 28);
    fs.writeFileSync(path.join(dir, "walls.bin.gz"), zlib.gzipSync(walls));
    fs.writeFileSync(path.join(dir, "lights.json"), JSON.stringify({
      lights: [{ position: [originX + 2, 12, originZ + 1], color: [255, 220, 180], intensity: 3 }],
    }));
    zones.push({
      territoryId: id, placeName: `Zone ${id}`, folder, region: "Thanalan", dimension,
      worldOriginX: originX, worldOriginZ: originZ, bedrockYOffset: 0, javaYOffset: offset,
      bedrockClipMode: "none",
      worldBounds: { minX: originX, maxX: originX + W - 1, minZ: originZ, maxZ: originZ + D - 1 },
      heightStats: { medianY: 10 },
    });
  };
  make(1, a, -18, -7, "etheirys:source", 20);
  make(2, b, -12, -7, "etheirys:source", 20);
  make(3, b, 30, 30, "etheirys:first", 20);
  const layoutPath = path.join(tmp, "layout.json");
  fs.writeFileSync(layoutPath, JSON.stringify({ zones, dimensions: [] }));
  return { tmp, a, b, zones, layoutPath };
}

function reader(root) {
  const cache = new Map();
  return (dim, x, y, z) => {
    const cx = Math.floor(x / 16), cz = Math.floor(z / 16);
    const rx = Math.floor(cx / 32), rz = Math.floor(cz / 32);
    const dir = dim === "minecraft:overworld" ? path.join(root, "region") : path.join(root, "dimensions", ...dim.split(":"), "region");
    const file = path.join(dir, `r.${rx}.${rz}.mca`);
    if (!cache.has(file)) cache.set(file, fs.existsSync(file) ? readRegionFile(file).chunks : new Map());
    const ch = cache.get(file).get(`${cx},${cz}`);
    if (!ch) return "minecraft:air";
    // Decode once per chunk to keep full comparisons fast.
    return getBlockInChunk(ch.nbt, x - cx * 16, y, z - cz * 16);
  };
}

test("Java export preserves aligned blocks, coordinates, dimensions and overlapping zones", (t) => {
  const f = fixture(t);
  const out = path.join(f.tmp, "aligned");
  const res = compileExportJavaWorld({
    layoutPath: f.layoutPath, exportDirs: [f.a, path.join(f.b, "zones")], outDir: out, verticalMode: "aligned",
  });
  assert.ok(res.mergedChunkWrites > 0);
  const expected = new Map();
  for (const z of f.zones) {
    const root = z.territoryId === 1 ? f.a : f.b;
    const dim = z.dimension === "etheirys:source" ? "minecraft:overworld" : z.dimension;
    voxelizeZoneToBedrock(z, root, null, {
      minY: -512, maxY: 512, sectionCount: 64,
      onChunk(cx, cz, sections) {
        for (const [sy, sc] of sections) for (let x = 0; x < 16; x++) for (let zz = 0; zz < 16; zz++) for (let y = 0; y < 16; y++) {
          let name = sc.palette[sc.blocks[(x << 8) | (zz << 4) | y]];
          if (name === "minecraft:air") continue;
          if (name === "minecraft:brick_block") name = "minecraft:bricks";
          if (name === "minecraft:lit_redstone_lamp") name = "minecraft:redstone_lamp";
          expected.set(`${dim}|${cx * 16 + x}|${sy * 16 + y}|${cz * 16 + zz}`, name);
        }
      },
    });
  }
  const get = reader(out);
  assert.ok(expected.size > 100);
  for (const [key, name] of expected) {
    const [dim, x, y, z] = key.split("|");
    assert.equal(get(dim, +x, +y, +z), name, key);
  }
  let actualCount = 0;
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".mca")) {
        for (const ch of readRegionFile(p).chunks.values()) {
          const c = unwrapNbt(ch.nbt);
          assert.equal(c.DataVersion, 3955);
          assert.equal(c.yPos, -32);
          for (const s of c.sections) {
            for (const p of s.block_states.palette) assert.notEqual(p.Name, "minecraft:lit_redstone_lamp");
          }
          for (const s of c.sections) {
            if (s.block_states.palette.length === 1) {
              if (s.block_states.palette[0].Name !== "minecraft:air") actualCount += 4096;
              continue;
            }
            const palette = s.block_states.palette;
            const bits = Math.max(4, Math.ceil(Math.log2(palette.length)));
            const per = Math.floor(64 / bits);
            for (let i = 0; i < 4096; i++) {
              const word = BigInt.asUintN(64, s.block_states.data[Math.floor(i / per)]);
              const idx = Number((word >> BigInt((i % per) * bits)) & ((1n << BigInt(bits)) - 1n));
              if (palette[idx].Name !== "minecraft:air") actualCount++;
            }
          }
        }
      }
    }
  };
  walk(out);
  assert.equal(actualCount, expected.size);
  assert.equal(res.landings.length, 3);
  for (const l of res.landings) {
    assert.notEqual(get(l.dimension, l.x, l.y - 1, l.z), "minecraft:air");
    assert.equal(get(l.dimension, l.x, l.y, l.z), "minecraft:air");
    assert.equal(get(l.dimension, l.x, l.y + 1, l.z), "minecraft:air");
    assert.ok(fs.existsSync(path.join(out, "datapacks/etheirys_world/data/etheirys/function/export", `zone_${l.territoryId}.mcfunction`)));
  }
  const level = unwrapNbt(readLevelDat(path.join(out, "level.dat")).value);
  assert.equal(level.Data.Version.Name, "1.21.1");
});

test("full-height Java export retains tall structures and supports custom Source", (t) => {
  const f = fixture(t);
  const out = path.join(f.tmp, "full");
  const res = compileExportJavaWorld({
    layoutPath: f.layoutPath, exportDirs: [f.a, f.b], outDir: out, territoryIds: [1], customSource: true,
  });
  assert.equal(res.height, 4064);
  const get = reader(out);
  assert.notEqual(get("etheirys:source", -13, 920, -7), "minecraft:air");
  assert.equal(get("minecraft:overworld", 2, 64, 2), "minecraft:stone");
  const def = JSON.parse(fs.readFileSync(path.join(out, "datapacks/etheirys_world/data/etheirys/dimension/source.json")));
  assert.equal(def.type, "etheirys:etheirys_source");
  const type = JSON.parse(fs.readFileSync(path.join(out, "datapacks/etheirys_world/data/etheirys/dimension_type/etheirys_source.json")));
  assert.equal(type.min_y, -2032);
});

test("Java export refuses to overwrite worlds or silently omit missing exports", (t) => {
  const f = fixture(t);
  const out = path.join(f.tmp, "existing");
  fs.mkdirSync(out);
  fs.writeFileSync(path.join(out, "keep.txt"), "keep");
  assert.throws(() => compileExportJavaWorld({ layoutPath: f.layoutPath, exportDir: f.a, outDir: out }), /already exists/);
  assert.equal(fs.readFileSync(path.join(out, "keep.txt"), "utf8"), "keep");
  const missing = path.join(f.tmp, "missing");
  assert.throws(() => compileExportJavaWorld({ layoutPath: f.layoutPath, exportDir: f.a, outDir: missing }), /Missing export/);
  assert.equal(fs.existsSync(missing), false);
});
