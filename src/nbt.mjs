// Pure Node 24 Big-Endian Java Edition Binary NBT Encoder & Decoder + gzipped level.dat I/O.
// Supports all 12 standard NBT tag types (TAG_End .. TAG_Long_Array).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";

export const TAG = Object.freeze({
  END: 0,
  BYTE: 1,
  SHORT: 2,
  INT: 3,
  LONG: 4,
  FLOAT: 5,
  DOUBLE: 6,
  BYTE_ARRAY: 7,
  STRING: 8,
  LIST: 9,
  COMPOUND: 10,
  INT_ARRAY: 11,
  LONG_ARRAY: 12,
});

// Typed NBT node constructors
export const nbt = {
  byte: (value) => ({ type: TAG.BYTE, value: Number(value) | 0 }),
  short: (value) => ({ type: TAG.SHORT, value: Number(value) | 0 }),
  int: (value) => ({ type: TAG.INT, value: Number(value) | 0 }),
  long: (value) => ({ type: TAG.LONG, value: BigInt(value) }),
  float: (value) => ({ type: TAG.FLOAT, value: Math.fround(Number(value)) }),
  double: (value) => ({ type: TAG.DOUBLE, value: Number(value) }),
  byteArray: (value) => ({
    type: TAG.BYTE_ARRAY,
    value: value instanceof Int8Array ? value : Int8Array.from(value),
  }),
  string: (value) => ({ type: TAG.STRING, value: String(value) }),
  list: (elementType, items = []) => ({
    type: TAG.LIST,
    elementType,
    value: items,
  }),
  compound: (entries = {}) => ({ type: TAG.COMPOUND, value: entries }),
  intArray: (value) => ({
    type: TAG.INT_ARRAY,
    value: value instanceof Int32Array ? value : Int32Array.from(value),
  }),
  longArray: (value) => ({
    type: TAG.LONG_ARRAY,
    value: value instanceof BigInt64Array ? value : BigInt64Array.from(value, (v) => BigInt(v)),
  }),
};

class ByteWriter {
  constructor(initialCapacity = 4096) {
    this.buf = Buffer.allocUnsafe(initialCapacity);
    this.pos = 0;
  }
  ensure(extra) {
    const needed = this.pos + extra;
    if (needed <= this.buf.length) return;
    let nextCap = this.buf.length * 2;
    while (nextCap < needed) nextCap *= 2;
    const next = Buffer.allocUnsafe(nextCap);
    this.buf.copy(next, 0, 0, this.pos);
    this.buf = next;
  }
  u8(v) { this.ensure(1); this.buf.writeUInt8(v & 0xff, this.pos); this.pos += 1; }
  i8(v) { this.ensure(1); this.buf.writeInt8(v, this.pos); this.pos += 1; }
  u16(v) { this.ensure(2); this.buf.writeUInt16BE(v & 0xffff, this.pos); this.pos += 2; }
  i16(v) { this.ensure(2); this.buf.writeInt16BE(v, this.pos); this.pos += 2; }
  i32(v) { this.ensure(4); this.buf.writeInt32BE(v, this.pos); this.pos += 4; }
  i64(v) { this.ensure(8); this.buf.writeBigInt64BE(BigInt(v), this.pos); this.pos += 8; }
  f32(v) { this.ensure(4); this.buf.writeFloatBE(v, this.pos); this.pos += 4; }
  f64(v) { this.ensure(8); this.buf.writeDoubleBE(v, this.pos); this.pos += 8; }
  str(s) {
    const bytes = Buffer.from(String(s), "utf8");
    if (bytes.length > 0xffff) throw new RangeError(`NBT string too long: ${bytes.length}`);
    this.u16(bytes.length);
    this.ensure(bytes.length);
    bytes.copy(this.buf, this.pos);
    this.pos += bytes.length;
  }
  bytes(b) {
    this.ensure(b.length);
    b.copy(this.buf, this.pos);
    this.pos += b.length;
  }
  toBuffer() {
    return Buffer.from(this.buf.subarray(0, this.pos));
  }
}

function writePayload(w, node) {
  switch (node.type) {
    case TAG.BYTE:
      w.i8(node.value);
      break;
    case TAG.SHORT:
      w.i16(node.value);
      break;
    case TAG.INT:
      w.i32(node.value);
      break;
    case TAG.LONG:
      w.i64(node.value);
      break;
    case TAG.FLOAT:
      w.f32(node.value);
      break;
    case TAG.DOUBLE:
      w.f64(node.value);
      break;
    case TAG.BYTE_ARRAY: {
      const arr = node.value;
      w.i32(arr.length);
      w.ensure(arr.length);
      for (let i = 0; i < arr.length; i++) {
        w.buf.writeInt8(arr[i], w.pos + i);
      }
      w.pos += arr.length;
      break;
    }
    case TAG.STRING:
      w.str(node.value);
      break;
    case TAG.LIST: {
      const items = node.value;
      const elemType = items.length === 0 ? (node.elementType ?? TAG.END) : node.elementType;
      w.u8(elemType);
      w.i32(items.length);
      for (const item of items) {
        if (item.type !== elemType) {
          throw new TypeError(`NBT List element type mismatch: expected ${elemType}, got ${item.type}`);
        }
        writePayload(w, item);
      }
      break;
    }
    case TAG.COMPOUND: {
      for (const [k, v] of Object.entries(node.value)) {
        if (v === undefined || v === null) continue;
        w.u8(v.type);
        w.str(k);
        writePayload(w, v);
      }
      w.u8(TAG.END);
      break;
    }
    case TAG.INT_ARRAY: {
      const arr = node.value;
      w.i32(arr.length);
      w.ensure(arr.length * 4);
      for (let i = 0; i < arr.length; i++) {
        w.buf.writeInt32BE(arr[i], w.pos + i * 4);
      }
      w.pos += arr.length * 4;
      break;
    }
    case TAG.LONG_ARRAY: {
      const arr = node.value;
      w.i32(arr.length);
      w.ensure(arr.length * 8);
      for (let i = 0; i < arr.length; i++) {
        w.buf.writeBigInt64BE(arr[i], w.pos + i * 8);
      }
      w.pos += arr.length * 8;
      break;
    }
    default:
      throw new Error(`Unknown NBT tag type: ${node.type}`);
  }
}

/** Encode a root TAG_Compound into uncompressed big-endian binary NBT. */
export function encodeNbt(rootCompound, rootName = "") {
  if (!rootCompound || rootCompound.type !== TAG.COMPOUND) {
    throw new TypeError("Root NBT tag must be a TAG_Compound");
  }
  const w = new ByteWriter();
  w.u8(TAG.COMPOUND);
  w.str(rootName);
  writePayload(w, rootCompound);
  return w.toBuffer();
}

class ByteReader {
  constructor(buf) {
    this.buf = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
    this.pos = 0;
  }
  u8() { const v = this.buf.readUInt8(this.pos); this.pos += 1; return v; }
  i8() { const v = this.buf.readInt8(this.pos); this.pos += 1; return v; }
  u16() { const v = this.buf.readUInt16BE(this.pos); this.pos += 2; return v; }
  i16() { const v = this.buf.readInt16BE(this.pos); this.pos += 2; return v; }
  i32() { const v = this.buf.readInt32BE(this.pos); this.pos += 4; return v; }
  i64() { const v = this.buf.readBigInt64BE(this.pos); this.pos += 8; return v; }
  f32() { const v = this.buf.readFloatBE(this.pos); this.pos += 4; return v; }
  f64() { const v = this.buf.readDoubleBE(this.pos); this.pos += 8; return v; }
  str() {
    const len = this.u16();
    const s = this.buf.toString("utf8", this.pos, this.pos + len);
    this.pos += len;
    return s;
  }
}

function readPayload(r, type) {
  switch (type) {
    case TAG.BYTE: return nbt.byte(r.i8());
    case TAG.SHORT: return nbt.short(r.i16());
    case TAG.INT: return nbt.int(r.i32());
    case TAG.LONG: return nbt.long(r.i64());
    case TAG.FLOAT: return nbt.float(r.f32());
    case TAG.DOUBLE: return nbt.double(r.f64());
    case TAG.BYTE_ARRAY: {
      const len = r.i32();
      const arr = new Int8Array(len);
      for (let i = 0; i < len; i++) arr[i] = r.i8();
      return nbt.byteArray(arr);
    }
    case TAG.STRING: return nbt.string(r.str());
    case TAG.LIST: {
      const elemType = r.u8();
      const len = r.i32();
      const items = new Array(len);
      for (let i = 0; i < len; i++) items[i] = readPayload(r, elemType);
      return nbt.list(elemType, items);
    }
    case TAG.COMPOUND: {
      const entries = {};
      while (true) {
        const tagType = r.u8();
        if (tagType === TAG.END) break;
        const name = r.str();
        entries[name] = readPayload(r, tagType);
      }
      return nbt.compound(entries);
    }
    case TAG.INT_ARRAY: {
      const len = r.i32();
      const arr = new Int32Array(len);
      for (let i = 0; i < len; i++) arr[i] = r.i32();
      return nbt.intArray(arr);
    }
    case TAG.LONG_ARRAY: {
      const len = r.i32();
      const arr = new BigInt64Array(len);
      for (let i = 0; i < len; i++) arr[i] = r.i64();
      return nbt.longArray(arr);
    }
    default:
      throw new Error(`Unknown NBT tag type during decode: ${type}`);
  }
}

/** Decode an uncompressed big-endian binary NBT buffer into { name, value }. */
export function decodeNbt(buffer) {
  const r = new ByteReader(buffer);
  const rootType = r.u8();
  if (rootType !== TAG.COMPOUND) {
    throw new Error(`Expected root TAG_Compound (10), got ${rootType}`);
  }
  const name = r.str();
  const value = readPayload(r, TAG.COMPOUND);
  return { name, value };
}

/** Convert a typed NBT node tree into plain JS values for convenient inspection. */
export function unwrapNbt(node) {
  if (!node || typeof node !== "object" || typeof node.type !== "number") return node;
  if (node.type === TAG.COMPOUND) {
    const out = {};
    for (const [k, v] of Object.entries(node.value)) out[k] = unwrapNbt(v);
    return out;
  }
  if (node.type === TAG.LIST) {
    return node.value.map(unwrapNbt);
  }
  return node.value;
}

/** Build a valid modern Java Edition (1.21.4 / DataVersion 4189) level.dat NBT compound. */
export function createLevelDatNbt({
  levelName = "Etheirys",
  spawnX = 60000,
  spawnY = 82,
  spawnZ = 380000,
  seed = 1400140014n,
  dataVersion = 4189,
  gameType = 1,
  eraId = "era-07-dawntrail",
} = {}) {
  const nowMs = BigInt(Date.now());
  return nbt.compound({
    Data: nbt.compound({
      version: nbt.int(19133),
      DataVersion: nbt.int(dataVersion),
      LevelName: nbt.string(levelName),
      GameType: nbt.int(gameType),
      Difficulty: nbt.byte(2),
      DifficultyLocked: nbt.byte(0),
      hardcore: nbt.byte(0),
      allowCommands: nbt.byte(1),
      initialized: nbt.byte(1),
      WasModded: nbt.byte(1),
      SpawnX: nbt.int(spawnX),
      SpawnY: nbt.int(spawnY),
      SpawnZ: nbt.int(spawnZ),
      SpawnAngle: nbt.float(0),
      Time: nbt.long(0n),
      DayTime: nbt.long(6000n),
      LastPlayed: nbt.long(nowMs),
      clearWeatherTime: nbt.int(0),
      raining: nbt.byte(0),
      rainTime: nbt.int(0),
      thundering: nbt.byte(0),
      thunderTime: nbt.int(0),
      DragonFight: nbt.compound({
        NeedsStateScanning: nbt.byte(1),
        DragonKilled: nbt.byte(0),
        PreviouslyKilled: nbt.byte(0),
      }),
      BorderCenterX: nbt.double(0),
      BorderCenterZ: nbt.double(0),
      BorderSize: nbt.double(59999968),
      BorderSafeZone: nbt.double(5),
      BorderWarningBlocks: nbt.int(5),
      BorderWarningTime: nbt.int(15),
      BorderDamagePerBlock: nbt.double(0.2),
      DataPacks: nbt.compound({
        Enabled: nbt.list(TAG.STRING, [
          nbt.string("vanilla"),
          nbt.string("file/etheirys_world"),
        ]),
        Disabled: nbt.list(TAG.STRING, []),
      }),
      Version: nbt.compound({
        Id: nbt.int(dataVersion),
        Name: nbt.string("1.21.4"),
        Series: nbt.string("main"),
        Snapshot: nbt.byte(0),
      }),
      WorldGenSettings: nbt.compound({
        bonus_chest: nbt.byte(0),
        generate_features: nbt.byte(0),
        seed: nbt.long(BigInt(seed)),
        dimensions: nbt.compound({
          "minecraft:overworld": nbt.compound({
            type: nbt.string("minecraft:overworld"),
            generator: nbt.compound({
              type: nbt.string("minecraft:flat"),
              settings: nbt.compound({
                biome: nbt.string("minecraft:plains"),
                lakes: nbt.byte(0),
                features: nbt.byte(0),
                layers: nbt.list(TAG.COMPOUND, [
                  nbt.compound({ block: nbt.string("minecraft:bedrock"), height: nbt.int(1) }),
                  nbt.compound({ block: nbt.string("minecraft:deepslate"), height: nbt.int(63) }),
                ]),
              }),
            }),
          }),
        }),
      }),
      ServerBrands: nbt.list(TAG.STRING, [
        nbt.string("etheirys-mc-region-builder"),
        nbt.string(`etheirys-era:${eraId}`),
      ]),
    }),
  });
}

/** Write a gzipped Minecraft level.dat file. */
export function writeLevelDat(filePath, rootCompound) {
  mkdirSync(dirname(filePath), { recursive: true });
  const raw = encodeNbt(rootCompound, "");
  const gz = gzipSync(raw);
  writeFileSync(filePath, gz);
  return { filePath, rawBytes: raw.length, gzipBytes: gz.length };
}

/** Read and decode a gzipped Minecraft level.dat file. */
export function readLevelDat(filePath) {
  const gz = readFileSync(filePath);
  const raw = gunzipSync(gz);
  return decodeNbt(raw);
}
