import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  TAG,
  nbt,
  encodeNbt,
  decodeNbt,
  unwrapNbt,
  createLevelDatNbt,
  writeLevelDat,
  readLevelDat,
} from "../src/nbt.mjs";

describe("Pure-Node Binary NBT Engine", () => {
  it("round-trips every standard NBT tag type including signed 64-bit LongArray and nested Compounds", () => {
    const sample = nbt.compound({
      tByte: nbt.byte(-42),
      tShort: nbt.short(-12345),
      tInt: nbt.int(0x12345678),
      tLong: nbt.long(-9223372036854775000n),
      tFloat: nbt.float(3.25),
      tDouble: nbt.double(2.718281828459045),
      tByteArray: nbt.byteArray([-128, -1, 0, 1, 127]),
      tString: nbt.string("Etheirys — Ul'dah ↔ Copperbell ✨"),
      tEmptyList: nbt.list(TAG.COMPOUND, []),
      tStringList: nbt.list(TAG.STRING, [nbt.string("source"), nbt.string("first"), nbt.string("thirteenth")]),
      tIntArray: nbt.intArray([-2147483648, 0, 42, 2147483647]),
      tLongArray: nbt.longArray([
        -9223372036854775808n,
        -1n,
        0n,
        1n,
        9223372036854775807n,
      ]),
      nested: nbt.compound({
        era: nbt.string("era-07-dawntrail"),
        shards: nbt.list(TAG.COMPOUND, [
          nbt.compound({ id: nbt.string("etheirys:first"), active: nbt.byte(1) }),
          nbt.compound({ id: nbt.string("etheirys:thirteenth"), active: nbt.byte(1) }),
        ]),
      }),
    });

    const buf = encodeNbt(sample, "RootTest");
    assert.ok(Buffer.isBuffer(buf) && buf.length > 0);
    const decoded = decodeNbt(buf);
    assert.equal(decoded.name, "RootTest");

    const plain = unwrapNbt(decoded.value);
    assert.equal(plain.tByte, -42);
    assert.equal(plain.tShort, -12345);
    assert.equal(plain.tInt, 0x12345678);
    assert.equal(plain.tLong, -9223372036854775000n);
    assert.equal(plain.tFloat, 3.25);
    assert.equal(plain.tDouble, 2.718281828459045);
    assert.deepEqual(Array.from(plain.tByteArray), [-128, -1, 0, 1, 127]);
    assert.equal(plain.tString, "Etheirys — Ul'dah ↔ Copperbell ✨");
    assert.deepEqual(plain.tEmptyList, []);
    assert.deepEqual(plain.tStringList, ["source", "first", "thirteenth"]);
    assert.deepEqual(Array.from(plain.tIntArray), [-2147483648, 0, 42, 2147483647]);
    assert.deepEqual(Array.from(plain.tLongArray), [
      -9223372036854775808n,
      -1n,
      0n,
      1n,
      9223372036854775807n,
    ]);
    assert.equal(plain.nested.era, "era-07-dawntrail");
    assert.equal(plain.nested.shards.length, 2);
    assert.equal(plain.nested.shards[0].id, "etheirys:first");
  });

  it("writes and reads back a valid gzipped level.dat", () => {
    const tmp = mkdtempSync(join(tmpdir(), "etheirys-nbt-"));
    try {
      const p = join(tmp, "level.dat");
      const level = createLevelDatNbt({
        levelName: "Etheirys Test",
        spawnX: 60000,
        spawnY: 82,
        spawnZ: 380000,
        eraId: "era-07-dawntrail",
      });
      const info = writeLevelDat(p, level);
      assert.ok(info.gzipBytes > 0 && info.rawBytes > info.gzipBytes);

      const decoded = readLevelDat(p);
      const data = unwrapNbt(decoded.value).Data;
      assert.equal(data.version, 19133);
      assert.equal(data.LevelName, "Etheirys Test");
      assert.equal(data.SpawnX, 60000);
      assert.equal(data.SpawnY, 82);
      assert.equal(data.SpawnZ, 380000);
      assert.ok(data.DataPacks.Enabled.includes("file/etheirys_world"));
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
