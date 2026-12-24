// Pure-Node Bedrock Edition LevelDB (.ldb SSTable + MANIFEST + CURRENT) & level.dat writer.
// Zero external dependencies. Supports Bedrock 1.21+ / 1.26.70+ SubChunk v9, Data3D, Version 40,
// FinalizedState, Little-Endian NBT, and Zlib Raw (compression type 4) LevelDB SSTable blocks.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

// ─── CRC32C (Castagnoli) + LevelDB Masking ───────────────────────────────────
const CRC32C_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0x82f63b78 ^ (c >>> 1)) : (c >>> 1);
  CRC32C_TABLE[i] = c >>> 0;
}

export function crc32c(buf, seed = 0) {
  let c = (seed ^ 0xffffffff) >>> 0;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32C_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function maskCrc(crc) {
  return ((((crc >>> 15) | (crc << 17)) >>> 0) + 0xa282ead8) >>> 0;
}

// ─── Varint32 / Varint64 ─────────────────────────────────────────────────────
export function encodeVarint32(v, out) {
  let x = v >>> 0;
  while (x >= 0x80) {
    out.push((x & 0x7f) | 0x80);
    x >>>= 7;
  }
  out.push(x);
}

export function encodeVarint64(v, out) {
  let x = BigInt(v);
  while (x >= 0x80n) {
    out.push(Number((x & 0x7fn) | 0x80n));
    x >>= 7n;
  }
  out.push(Number(x));
}

// ─── Little-Endian NBT Encoder (Bedrock Edition) ─────────────────────────────
export const LE_TAG = {
  End: 0, Byte: 1, Short: 2, Int: 3, Long: 4, Float: 5, Double: 6,
  ByteArray: 7, String: 8, List: 9, Compound: 10, IntArray: 11, LongArray: 12,
};

export function leNbt(type, value) { return { type, value }; }

export function encodeLeNbt(rootName, compoundObj) {
  const chunks = [];
  const pushU8 = (v) => chunks.push(Buffer.from([v & 0xff]));
  const pushI16 = (v) => { const b = Buffer.allocUnsafe(2); b.writeInt16LE(v, 0); chunks.push(b); };
  const pushU16 = (v) => { const b = Buffer.allocUnsafe(2); b.writeUInt16LE(v, 0); chunks.push(b); };
  const pushI32 = (v) => { const b = Buffer.allocUnsafe(4); b.writeInt32LE(v, 0); chunks.push(b); };
  const pushI64 = (v) => { const b = Buffer.allocUnsafe(8); b.writeBigInt64LE(BigInt(v), 0); chunks.push(b); };
  const pushF32 = (v) => { const b = Buffer.allocUnsafe(4); b.writeFloatLE(v, 0); chunks.push(b); };
  const pushF64 = (v) => { const b = Buffer.allocUnsafe(8); b.writeDoubleLE(v, 0); chunks.push(b); };
  const pushStr = (s) => {
    const sb = Buffer.from(s, "utf8");
    pushU16(sb.length);
    chunks.push(sb);
  };

  function writePayload(type, val) {
    switch (type) {
      case LE_TAG.Byte: pushU8(val); break;
      case LE_TAG.Short: pushI16(val); break;
      case LE_TAG.Int: pushI32(val); break;
      case LE_TAG.Long: pushI64(val); break;
      case LE_TAG.Float: pushF32(val); break;
      case LE_TAG.Double: pushF64(val); break;
      case LE_TAG.String: pushStr(val); break;
      case LE_TAG.List: {
        pushU8(val.itemType ?? LE_TAG.End);
        pushI32(val.items.length);
        for (const item of val.items) writePayload(val.itemType, item);
        break;
      }
      case LE_TAG.Compound: {
        for (const [k, entry] of Object.entries(val)) {
          pushU8(entry.type);
          pushStr(k);
          writePayload(entry.type, entry.value);
        }
        pushU8(LE_TAG.End);
        break;
      }
      default:
        throw new Error(`Unsupported LE NBT tag type: ${type}`);
    }
  }

  pushU8(LE_TAG.Compound);
  pushStr(rootName);
  writePayload(LE_TAG.Compound, compoundObj);
  return Buffer.concat(chunks);
}

/** Encode a Bedrock level.dat (8-byte LE header: [storageVersion=10, nbtByteLength] + LE NBT). */
export function encodeBedrockLevelDat({
  levelName = "Etheirys 1:1",
  spawnX = 0,
  spawnY = 120,
  spawnZ = 0,
  gameType = 1, // 1 = Creative (for exploring & flying to the Moon), 0 = Survival
  generator = 2, // 2 = Flat/Void (prevents unwanted vanilla overworld generation)
  seed = 93n,
} = {}) {
  const nowSec = BigInt(Math.floor(Date.now() / 1000));
  const nbtBuf = encodeLeNbt("", {
    StorageVersion: leNbt(LE_TAG.Int, 10),
    LevelName: leNbt(LE_TAG.String, levelName),
    Generator: leNbt(LE_TAG.Int, generator),
    GameType: leNbt(LE_TAG.Int, gameType),
    Difficulty: leNbt(LE_TAG.Int, 1),
    SpawnX: leNbt(LE_TAG.Int, Math.round(spawnX)),
    SpawnY: leNbt(LE_TAG.Int, Math.round(spawnY)),
    SpawnZ: leNbt(LE_TAG.Int, Math.round(spawnZ)),
    RandomSeed: leNbt(LE_TAG.Long, seed),
    LastPlayed: leNbt(LE_TAG.Long, nowSec),
    Time: leNbt(LE_TAG.Long, 6000n),
    commandsEnabled: leNbt(LE_TAG.Byte, 1),
    cheatsEnabled: leNbt(LE_TAG.Byte, 0),
    hasBeenLoadedInCreative: leNbt(LE_TAG.Byte, gameType === 1 ? 1 : 0),
    Platform: leNbt(LE_TAG.Int, 2),
    NetworkVersion: leNbt(LE_TAG.Int, 786),
    InventoryVersion: leNbt(LE_TAG.String, "1.26.70"),
    baseGameVersion: leNbt(LE_TAG.String, "*"),
    lastOpenedWithVersion: leNbt(LE_TAG.List, { itemType: LE_TAG.Int, items: [1, 26, 70, 0, 0] }),
    MinimumCompatibleClientVersion: leNbt(LE_TAG.List, { itemType: LE_TAG.Int, items: [1, 26, 70, 0, 0] }),
    FlatWorldLayers: leNbt(LE_TAG.String, JSON.stringify({
      biome_id: 1,
      block_layers: [{ block_name: "minecraft:air", count: 1 }],
      encoding_version: 6,
      structure_options: null,
      world_version: "version.post_1_18",
    })),
    doDaylightCycle: leNbt(LE_TAG.Byte, 1),
    doWeatherCycle: leNbt(LE_TAG.Byte, 1),
    doMobSpawning: leNbt(LE_TAG.Byte, 0),
    keepinventory: leNbt(LE_TAG.Byte, 1),
    showcoordinates: leNbt(LE_TAG.Byte, 1),
    abilities: leNbt(LE_TAG.Compound, {
      mayfly: leNbt(LE_TAG.Byte, 1),
      flying: leNbt(LE_TAG.Byte, 0),
      instabuild: leNbt(LE_TAG.Byte, gameType === 1 ? 1 : 0),
      invulnerable: leNbt(LE_TAG.Byte, gameType === 1 ? 1 : 0),
      build: leNbt(LE_TAG.Byte, 1),
      mine: leNbt(LE_TAG.Byte, 1),
      flySpeed: leNbt(LE_TAG.Float, 0.05),
      walkSpeed: leNbt(LE_TAG.Float, 0.1),
    }),
  });
  const header = Buffer.allocUnsafe(8);
  header.writeInt32LE(10, 0);
  header.writeInt32LE(nbtBuf.length, 4);
  return Buffer.concat([header, nbtBuf]);
}

// ─── Bedrock Chunk Key & SubChunk v9 Encoders ────────────────────────────────
export const CHUNK_TAG = {
  Data3D: 43,
  Version: 44,
  SubChunkPrefix: 47,
  FinalizedState: 54,
};

/**
 * Encode a Bedrock LevelDB chunk key.
 * - Overworld (dimId === null || dimId === undefined || dimId === 0): 9 bytes (or 10 with subChunkY)
 * - Nether (1), End (2), or custom dim numeric ID (>= 3): 13 bytes (or 14 with subChunkY)
 */
export function encodeChunkKey(cx, cz, dimId, tag, subChunkY = null) {
  const hasDim = dimId !== null && dimId !== undefined && dimId !== 0;
  const hasSub = subChunkY !== null && subChunkY !== undefined;
  const len = 8 + (hasDim ? 4 : 0) + 1 + (hasSub ? 1 : 0);
  const buf = Buffer.allocUnsafe(len);
  let off = 0;
  buf.writeInt32LE(cx, off); off += 4;
  buf.writeInt32LE(cz, off); off += 4;
  if (hasDim) { buf.writeInt32LE(dimId, off); off += 4; }
  buf.writeUInt8(tag, off); off += 1;
  if (hasSub) { buf.writeInt8(subChunkY, off); }
  return buf;
}

// Cache encoded block state LE NBT buffers by block name (huge speedup!)
const BLOCK_STATE_NBT_CACHE = new Map();
const BEDROCK_BLOCK_STATE_VERSION = 18163713; // 1.21.50+ persistent state version

export function encodeBlockStateNbt(blockName) {
  const fullName = blockName.includes(":") ? blockName : `minecraft:${blockName}`;
  let cached = BLOCK_STATE_NBT_CACHE.get(fullName);
  if (!cached) {
    cached = encodeLeNbt("", {
      name: leNbt(LE_TAG.String, fullName),
      states: leNbt(LE_TAG.Compound, {}),
      version: leNbt(LE_TAG.Int, BEDROCK_BLOCK_STATE_VERSION),
    });
    BLOCK_STATE_NBT_CACHE.set(fullName, cached);
  }
  return cached;
}

const VALID_BITS = [1, 2, 3, 4, 5, 6, 8, 16];

/**
 * Encode a Bedrock SubChunk Version 9 buffer.
 * @param {number} subChunkY signed int8 subchunk Y index (blockY >> 4)
 * @param {Uint16Array} blocks 4096 palette indices in Bedrock XZY order: (x << 8) | (z << 4) | y
 * @param {string[]} palette array of Bedrock block identifiers (e.g., ["minecraft:air", "minecraft:stone"])
 */
export function encodeSubChunkV9(subChunkY, blocks, palette) {
  const pLen = palette.length;
  if (pLen === 1) {
    // 0 bits per block (single-entry palette)
    const stateBuf = encodeBlockStateNbt(palette[0]);
    const out = Buffer.allocUnsafe(4 + stateBuf.length);
    out[0] = 9; // SubChunk version 9
    out[1] = 1; // 1 storage layer
    out.writeInt8(subChunkY, 2);
    out[3] = 0; // (0 << 1) | 0 persistent single-value storage
    stateBuf.copy(out, 4);
    return out;
  }

  let bits = 1;
  for (const b of VALID_BITS) {
    if ((1 << b) >= pLen) { bits = b; break; }
  }
  const blocksPerWord = Math.floor(32 / bits);
  const wordCount = Math.ceil(4096 / blocksPerWord);
  const wordsBuf = Buffer.allocUnsafe(wordCount * 4);

  let idx = 0;
  for (let w = 0; w < wordCount; w++) {
    let word = 0;
    for (let k = 0; k < blocksPerWord && idx < 4096; k++, idx++) {
      word |= (blocks[idx] << (k * bits));
    }
    wordsBuf.writeUInt32LE(word >>> 0, w * 4);
  }

  const stateBufs = palette.map(encodeBlockStateNbt);
  const header = Buffer.allocUnsafe(4);
  header[0] = 9;
  header[1] = 1;
  header.writeInt8(subChunkY, 2);
  header[3] = (bits << 1) | 0; // persistent storage

  const pLenBuf = Buffer.allocUnsafe(4);
  pLenBuf.writeInt32LE(pLen, 0);

  return Buffer.concat([header, wordsBuf, pLenBuf, ...stateBufs]);
}

/**
 * Encode Bedrock Data3D (tag 43): 512-byte heightmap + uniform 3D biome sections.
 * @param {Int16Array|Uint16Array} heightmap256 256 values in ZX order (z * 16 + x), relative to minY
 * @param {number} biomeId numeric Bedrock biome ID (1 = plains)
 * @param {number} sectionCount 24 for Overworld (-64..320), 64 for 1024-block custom dimensions (-512..512)
 */
export function encodeData3D(heightmap256, biomeId = 1, sectionCount = 64) {
  // 512 bytes heightmap + 1 single-value biome palette section (5 bytes) + (sectionCount - 1) copy-previous markers (1 byte each = 0xff)
  const out = Buffer.allocUnsafe(512 + 5 + Math.max(0, sectionCount - 1));
  for (let i = 0; i < 256; i++) {
    out.writeUInt16LE(Math.max(0, Math.min(65535, heightmap256[i] || 0)), i * 2);
  }
  // Section 0: 0 bits per block, persistent -> header = 0x00, followed by biomeId as int32le
  out[512] = 0x00;
  out.writeInt32LE(biomeId, 513);
  // Remaining sections: 0xff = copy previous section
  out.fill(0xff, 517);
  return out;
}

export const VERSION_40_BUF = Buffer.from([40]);
export const FINALIZED_STATE_DONE_BUF = (() => {
  const b = Buffer.allocUnsafe(4);
  b.writeInt32LE(2, 0);
  return b;
})();

// ─── LevelDB SSTable (.ldb) + MANIFEST Writer ────────────────────────────────
const LEVELDB_TABLE_MAGIC = 0xdb4775248b80fb57n;
const K_ZLIB_RAW_COMPRESSION = 4; // Bedrock LevelDB raw deflate (RFC 1951)
const K_NO_COMPRESSION = 0;
const BLOCK_SIZE_TARGET = 4096;
const RESTART_INTERVAL = 16;

function buildDataBlock(entries) {
  const parts = [];
  const restarts = [];
  let prevKey = Buffer.alloc(0);
  let byteLen = 0;

  for (let i = 0; i < entries.length; i++) {
    const { key, val } = entries[i];
    let shared = 0;
    if (i % RESTART_INTERVAL === 0) {
      restarts.push(byteLen);
      shared = 0;
    } else {
      const lim = Math.min(prevKey.length, key.length);
      while (shared < lim && prevKey[shared] === key[shared]) shared++;
    }
    const nonShared = key.length - shared;
    const hdr = [];
    encodeVarint32(shared, hdr);
    encodeVarint32(nonShared, hdr);
    encodeVarint32(val.length, hdr);
    const hdrBuf = Buffer.from(hdr);
    const suffix = shared === 0 ? key : key.subarray(shared);
    parts.push(hdrBuf, suffix, val);
    byteLen += hdrBuf.length + suffix.length + val.length;
    prevKey = key;
  }

  const trailer = Buffer.allocUnsafe((restarts.length + 1) * 4);
  for (let i = 0; i < restarts.length; i++) trailer.writeUInt32LE(restarts[i], i * 4);
  trailer.writeUInt32LE(restarts.length, restarts.length * 4);
  parts.push(trailer);
  return Buffer.concat(parts);
}

function encodeBlockWithTrailer(rawBlock, useCompression = true) {
  let payload = rawBlock;
  let compType = K_NO_COMPRESSION;
  if (useCompression && rawBlock.length >= 64) {
    const deflated = zlib.deflateRawSync(rawBlock, { level: 6 });
    if (deflated.length < rawBlock.length) {
      payload = deflated;
      compType = K_ZLIB_RAW_COMPRESSION;
    }
  }
  const typeBuf = Buffer.from([compType]);
  const crc = maskCrc(crc32c(typeBuf, crc32c(payload)));
  const trailer = Buffer.allocUnsafe(5);
  trailer[0] = compType;
  trailer.writeUInt32LE(crc, 1);
  return { buf: Buffer.concat([payload, trailer]), size: payload.length };
}

function encodeBlockHandle(offset, size) {
  const arr = [];
  encodeVarint64(offset, arr);
  encodeVarint64(size, arr);
  return Buffer.from(arr);
}

function makeInternalKey(userKey, seq) {
  // InternalKey = userKey + 8-byte LE ((seq << 8) | kTypeValue=1)
  const out = Buffer.allocUnsafe(userKey.length + 8);
  userKey.copy(out, 0);
  const tag = (BigInt(seq) << 8n) | 1n;
  out.writeBigUInt64LE(tag, userKey.length);
  return out;
}

function encodeLogRecord(payload) {
  // LevelDB WAL/MANIFEST record: 32KiB blocks; kFullType = 1
  // For simplicity, supports payloads up to 32760 bytes (plenty for hundreds of .ldb files)
  const typeByte = Buffer.from([1]);
  const crc = maskCrc(crc32c(payload, crc32c(typeByte)));
  const hdr = Buffer.allocUnsafe(7);
  hdr.writeUInt32LE(crc, 0);
  hdr.writeUInt16LE(payload.length, 4);
  hdr[6] = 1; // kFullType
  return Buffer.concat([hdr, payload]);
}

/**
 * Streaming Bedrock LevelDB writer.
 * Buffers entries in RAM up to flushBytes (default 16 MiB), sorts and flushes valid .ldb SSTables,
 * then writes MANIFEST-000001 and CURRENT on close().
 */
export class BedrockLevelDbWriter {
  constructor(dbDir, { flushBytes = 16 * 1024 * 1024, useCompression = true } = {}) {
    this.dbDir = dbDir;
    this.flushBytes = flushBytes;
    this.useCompression = useCompression;
    fs.mkdirSync(dbDir, { recursive: true });
    this.pending = [];
    this.pendingBytes = 0;
    this.nextFileNumber = 2; // 1 is MANIFEST-000001
    this.seq = 1n;
    this.files = [];
    this.totalKeys = 0;
    this.totalRawBytes = 0;
    this.totalDiskBytes = 0;
  }

  put(key, val) {
    this.pending.push({ key, val });
    this.pendingBytes += key.length + val.length;
    this.totalKeys++;
    this.totalRawBytes += key.length + val.length;
    if (this.pendingBytes >= this.flushBytes) {
      this.flushTable();
    }
  }

  flushTable() {
    if (this.pending.length === 0) return;
    // Sort by user key unsigned byte order (deduplicating latest if needed)
    this.pending.sort((a, b) => Buffer.compare(a.key, b.key));
    const internalEntries = [];
    for (let i = 0; i < this.pending.length; i++) {
      // Keep last value if duplicate user key
      if (i + 1 < this.pending.length && this.pending[i].key.equals(this.pending[i + 1].key)) continue;
      internalEntries.push({
        key: makeInternalKey(this.pending[i].key, this.seq++),
        val: this.pending[i].val,
      });
    }

    const fileNum = this.nextFileNumber++;
    const fileName = String(fileNum).padStart(6, "0") + ".ldb";
    const filePath = path.join(this.dbDir, fileName);

    const fileChunks = [];
    const indexEntries = [];
    let offset = 0;
    let curBlock = [];
    let curBytes = 0;

    const finishDataBlock = () => {
      if (curBlock.length === 0) return;
      const raw = buildDataBlock(curBlock);
      const { buf, size } = encodeBlockWithTrailer(raw, this.useCompression);
      const lastKey = curBlock[curBlock.length - 1].key;
      indexEntries.push({ key: lastKey, val: encodeBlockHandle(offset, size) });
      fileChunks.push(buf);
      offset += buf.length;
      curBlock = [];
      curBytes = 0;
    };

    for (const e of internalEntries) {
      curBlock.push(e);
      curBytes += e.key.length + e.val.length + 12;
      if (curBytes >= BLOCK_SIZE_TARGET) finishDataBlock();
    }
    finishDataBlock();

    // Empty metaindex block
    const metaRaw = buildDataBlock([]);
    const metaEnc = encodeBlockWithTrailer(metaRaw, false);
    const metaHandle = encodeBlockHandle(offset, metaEnc.size);
    fileChunks.push(metaEnc.buf);
    offset += metaEnc.buf.length;

    // Index block
    const idxRaw = buildDataBlock(indexEntries);
    const idxEnc = encodeBlockWithTrailer(idxRaw, false);
    const idxHandle = encodeBlockHandle(offset, idxEnc.size);
    fileChunks.push(idxEnc.buf);
    offset += idxEnc.buf.length;

    // 48-byte footer: metaHandle + idxHandle + zero padding + 8-byte magic
    const footer = Buffer.alloc(48);
    metaHandle.copy(footer, 0);
    idxHandle.copy(footer, metaHandle.length);
    footer.writeBigUInt64LE(LEVELDB_TABLE_MAGIC, 40);
    fileChunks.push(footer);
    offset += 48;

    const tableBuf = Buffer.concat(fileChunks);
    fs.writeFileSync(filePath, tableBuf);
    this.totalDiskBytes += tableBuf.length;

    this.files.push({
      fileNum,
      fileSize: tableBuf.length,
      smallest: internalEntries[0].key,
      largest: internalEntries[internalEntries.length - 1].key,
    });

    this.pending = [];
    this.pendingBytes = 0;
  }

  close() {
    this.flushTable();
    // Write MANIFEST-000001 (VersionEdit)
    const edit = [];
    const pushBytes = (tag, buf) => {
      encodeVarint32(tag, edit);
      encodeVarint32(buf.length, edit);
      for (let i = 0; i < buf.length; i++) edit.push(buf[i]);
    };
    // Tag 1: comparator
    pushBytes(1, Buffer.from("leveldb.BytewiseComparator", "utf8"));
    // Tag 2: log_number = 0
    encodeVarint32(2, edit); encodeVarint64(0, edit);
    // Tag 3: next_file_number
    encodeVarint32(3, edit); encodeVarint64(this.nextFileNumber, edit);
    // Tag 4: last_sequence
    encodeVarint32(4, edit); encodeVarint64(this.seq, edit);
    // Tag 7: kNewFile (level=0, number, size, smallest, largest)
    for (const f of this.files) {
      encodeVarint32(7, edit);
      encodeVarint32(0, edit); // level 0
      encodeVarint64(f.fileNum, edit);
      encodeVarint64(f.fileSize, edit);
      encodeVarint32(f.smallest.length, edit);
      for (let i = 0; i < f.smallest.length; i++) edit.push(f.smallest[i]);
      encodeVarint32(f.largest.length, edit);
      for (let i = 0; i < f.largest.length; i++) edit.push(f.largest[i]);
    }

    const manifestRec = encodeLogRecord(Buffer.from(edit));
    fs.writeFileSync(path.join(this.dbDir, "MANIFEST-000001"), manifestRec);
    fs.writeFileSync(path.join(this.dbDir, "CURRENT"), "MANIFEST-000001\n", "utf8");
    fs.writeFileSync(path.join(this.dbDir, "LOG"), "", "utf8");

    return {
      tables: this.files.length,
      totalKeys: this.totalKeys,
      totalRawBytes: this.totalRawBytes,
      totalDiskBytes: this.totalDiskBytes,
    };
  }
}
