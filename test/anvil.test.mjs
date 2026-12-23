import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadEtheirysContext } from "../src/loaders.mjs";
import {
  DATA_VERSION,
  HEADER_BYTES,
  SECTOR_BYTES,
  blockToChunk,
  buildChunkNbt,
  packPaletteIndices,
  unpackPaletteIndices,
  writeRegionFile,
  readRegionFile,
  getBlockInChunk,
} from "../src/anvil.mjs";

describe("Pure-Node Anvil (.mca) Engine & Terrain Compiler", () => {
  it("packs and unpacks 4096 non-spanning 64-bit palette indices losslessly", () => {
    for (const paletteSize of [2, 5, 16, 17, 33]) {
      const src = new Uint16Array(4096);
      for (let i = 0; i < 4096; i++) src[i] = (i * 7 + 3) % paletteSize;
      const packed = packPaletteIndices(src, paletteSize);
      const unpacked = unpackPaletteIndices(packed, paletteSize, 4096);
      assert.deepEqual(unpacked, src, `round-trip failed for paletteSize=${paletteSize}`);
    }
  });

  it("writes and reads back a valid 4KB-aligned .mca file matching sampleColumn strata", async () => {
    const ctx = await loadEtheirysContext({ era: "era-02-post-calamity" });
    // Pick a Thanalan coordinate away from Ul'dah walls / Copperbell pit so pure sampleColumn strata apply
    const wx = 35000;
    const wz = 355000;
    const { chunkX, chunkZ } = blockToChunk(wx, wz);
    const chunkNbt = buildChunkNbt(chunkX, chunkZ, "etheirys:source", ctx, { eraIndex: 2 });

    const tmp = mkdtempSync(join(tmpdir(), "etheirys-anvil-"));
    try {
      const mcaPath = join(tmp, "r.test.mca");
      writeRegionFile(mcaPath, [{ chunkX, chunkZ, nbt: chunkNbt }]);

      const raw = readFileSync(mcaPath);
      assert.ok(raw.length >= HEADER_BYTES + SECTOR_BYTES);
      assert.equal(raw.length % SECTOR_BYTES, 0, ".mca file must be 4096-byte aligned");

      const parsed = readRegionFile(mcaPath);
      assert.equal(parsed.chunks.size, 1);
      const rec = parsed.chunks.get(`${chunkX},${chunkZ}`);
      assert.ok(rec, "chunk should be present in parsed .mca");
      assert.equal(rec.compressionType, 2, "zlib compression type must be 2");
      assert.equal(rec.sectorOffset, 2, "first chunk starts at sector 2");
      assert.equal(rec.nbt.value.DataVersion.value, DATA_VERSION);
      assert.equal(rec.nbt.value.Status.value, "minecraft:full");
      assert.equal(rec.nbt.value.sections.value.length, 24);

      // Verify exact block match against sampleColumn at (wx, wz)
      const lx = ((wx % 16) + 16) % 16;
      const lz = ((wz % 16) + 16) % 16;
      const col = ctx.sampleColumn(wx, wz);
      const expectedSurface = ctx.materialToMc.get(col.surface_material);
      const actualSurface = getBlockInChunk(rec.nbt, lx, col.height, lz);
      assert.equal(actualSurface, expectedSurface);
      assert.equal(getBlockInChunk(rec.nbt, lx, col.height + 1, lz), "minecraft:air");
      assert.equal(getBlockInChunk(rec.nbt, lx, -64, lz), "minecraft:bedrock");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("compiles Copperbell quarry excavation, Ul'dah limestone walls, and Crystal Tower gateway shrine", async () => {
    const ctx = await loadEtheirysContext({ era: "era-07-dawntrail" });

    // 1. Crystal Tower gateway shrine at (350000, 90, -330000)
    const ct = blockToChunk(350000, -330000);
    const ctChunk = buildChunkNbt(ct.chunkX, ct.chunkZ, "etheirys:source", ctx, { eraIndex: 7 });
    const ctLx = ((350000 % 16) + 16) % 16;
    const ctLz = ((-330000 % 16) + 16) % 16;
    assert.equal(getBlockInChunk(ctChunk, ctLx, 89, ctLz), "minecraft:lodestone");
    assert.equal(getBlockInChunk(ctChunk, ctLx, 90, ctLz), "minecraft:air");

    // 2. Copperbell Mines quarry pit at (10000, 330000) is lower than natural Layer 0 surface
    const cb = blockToChunk(10000, 330000);
    const cbChunk = buildChunkNbt(cb.chunkX, cb.chunkZ, "etheirys:source", ctx, { eraIndex: 2 });
    const cbLx = ((10000 % 16) + 16) % 16;
    const cbLz = ((330000 % 16) + 16) % 16;
    const naturalCb = ctx.sampleColumn(10000, 330000);
    assert.equal(
      getBlockInChunk(cbChunk, cbLx, naturalCb.height, cbLz),
      "minecraft:air",
      "Copperbell center should be excavated below natural surface in Era >= 1"
    );

    // 3. Ul'dah limestone wall at (60019, 380010) rises above natural Layer 0 surface
    const ul = blockToChunk(60019, 380010);
    const ulChunk = buildChunkNbt(ul.chunkX, ul.chunkZ, "etheirys:source", ctx, { eraIndex: 2 });
    const ulLx = ((60019 % 16) + 16) % 16;
    const ulLz = ((380010 % 16) + 16) % 16;
    const naturalUl = ctx.sampleColumn(60019, 380010);
    assert.equal(
      getBlockInChunk(ulChunk, ulLx, naturalUl.height + 5, ulLz),
      "minecraft:calcite",
      "Ul'dah perimeter wall should be Thanalan limestone (minecraft:calcite)"
    );
  });

  it("preserves untouched Layer 0 geology in Era 0 (Amaurot) before Copperbell/Ul'dah deltas", async () => {
    const ctx0 = await loadEtheirysContext({ era: "era-00-amaurot" });
    const cb = blockToChunk(10000, 330000);
    const chunk0 = buildChunkNbt(cb.chunkX, cb.chunkZ, "etheirys:source", ctx0, { eraIndex: 0 });
    const lx = ((10000 % 16) + 16) % 16;
    const lz = ((330000 % 16) + 16) % 16;
    const natural = ctx0.sampleColumn(10000, 330000);
    assert.equal(
      getBlockInChunk(chunk0, lx, natural.height, lz),
      ctx0.materialToMc.get(natural.surface_material),
      "Era 0 Copperbell should remain unexcavated natural geology"
    );
  });
});
