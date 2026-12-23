// Java Edition entity storage (1.17+): entities live in entities/r.<rx>.<rz>.mca,
// using the same Anvil container as terrain. Each entity chunk NBT holds:
//   DataVersion, Position: [cx, cz], Entities: [compound...]
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { TAG, nbt } from "./nbt.mjs";
import { DATA_VERSION, decodeRegionBuffer, writeRegionFile, blockToChunk, chunkToRegion } from "./anvil.mjs";

/** Deterministic UUID as 4 signed 32-bit ints derived from a name. */
export function deterministicUuidInts(name) {
  const h = createHash("sha256").update(String(name)).digest();
  const ints = [h.readInt32BE(0), h.readInt32BE(4), h.readInt32BE(8), h.readInt32BE(12)];
  // RFC 4122 variant/version bits (version 4, variant 1) for tidiness
  ints[1] = ((ints[1] & 0xffff0fff) | 0x00004000) | 0;
  ints[2] = ((ints[2] & 0x3fffffff) | 0x80000000) | 0;
  return ints;
}

export const VILLAGER_TYPES = ["desert", "plains", "savanna", "snow", "swamp", "taiga", "jungle"];

/** Build a minecraft:villager entity compound. */
export function createVillagerNbt({ x, y, z, profession, type, level = 1, uuidName, yaw = 0 }) {
  const prof = profession.includes(":") ? profession : "minecraft:" + profession;
  const vtype = type.includes(":") ? type : "minecraft:" + type;
  return nbt.compound({
    id: nbt.string("minecraft:villager"),
    Pos: nbt.list(TAG.DOUBLE, [nbt.double(x), nbt.double(y), nbt.double(z)]),
    Motion: nbt.list(TAG.DOUBLE, [nbt.double(0), nbt.double(0), nbt.double(0)]),
    Rotation: nbt.list(TAG.FLOAT, [nbt.float(yaw), nbt.float(0)]),
    UUID: nbt.intArray(deterministicUuidInts(uuidName ?? `villager:${x},${y},${z}:${prof}`)),
    Health: nbt.float(20),
    Air: nbt.short(300),
    Fire: nbt.short(-1),
    OnGround: nbt.byte(1),
    Invulnerable: nbt.byte(0),
    PortalCooldown: nbt.int(0),
    FallDistance: nbt.float(0),
    PersistenceRequired: nbt.byte(1),
    CanPickUpLoot: nbt.byte(1),
    Age: nbt.int(0),
    Xp: nbt.int(0),
    VillagerData: nbt.compound({
      level: nbt.int(level),
      profession: nbt.string(prof),
      type: nbt.string(vtype),
    }),
  });
}

/** Entity-chunk NBT for chunk (cx, cz). */
export function buildEntityChunkNbt(cx, cz, entities) {
  return nbt.compound({
    DataVersion: nbt.int(DATA_VERSION),
    Position: nbt.intArray([cx, cz]),
    Entities: nbt.list(TAG.COMPOUND, entities),
  });
}

/**
 * Group entities (each { x, z, nbt }) by chunk and Anvil region file and write entities/r.*.mca.
 * Returns [{ file, path, bytes, chunks, entities }].
 */
export function writeEntityRegions(entitiesDir, placed) {
  const byChunk = new Map();
  for (const e of placed) {
    const { chunkX, chunkZ } = blockToChunk(Math.floor(e.x), Math.floor(e.z));
    const key = chunkX + "," + chunkZ;
    if (!byChunk.has(key)) byChunk.set(key, { chunkX, chunkZ, list: [] });
    byChunk.get(key).list.push(e.nbt);
  }
  const byMca = new Map();
  for (const c of byChunk.values()) {
    const { regionX, regionZ } = chunkToRegion(c.chunkX, c.chunkZ);
    const name = `r.${regionX}.${regionZ}.mca`;
    if (!byMca.has(name)) byMca.set(name, []);
    byMca.get(name).push({ chunkX: c.chunkX, chunkZ: c.chunkZ, nbt: buildEntityChunkNbt(c.chunkX, c.chunkZ, c.list) });
  }
  const files = [];
  for (const [name, chunks] of byMca) {
    const path = entitiesDir + "/" + name;
    const res = writeRegionFile(path, chunks);
    files.push({ file: "entities/" + name, path, bytes: res.bytes, chunks: res.chunkCount, entities: chunks.reduce((n, c) => n + c.nbt.value.Entities.value.length, 0) });
  }
  return files;
}

/** Read an entities .mca file; keys chunks by the Position [cx, cz] stored in each entity chunk. */
export function readEntityRegionFile(filePath) {
  if (!existsSync(filePath)) throw new Error("Entity region file not found: " + filePath);
  const buf = readFileSync(filePath);
  // decodeRegionBuffer keys by xPos/zPos which entity chunks do not carry; re-key by Position + slot.
  const parsed = decodeRegionBuffer(buf, { keyBySlot: true });
  const chunks = new Map();
  for (const c of parsed.chunks.values()) {
    const pos = c.nbt.value.Position?.value;
    const cx = pos ? pos[0] : c.chunkX;
    const cz = pos ? pos[1] : c.chunkZ;
    chunks.set(cx + "," + cz, { ...c, chunkX: cx, chunkZ: cz });
  }
  return { fileSize: parsed.fileSize, chunks };
}
