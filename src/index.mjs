// Public library exports for etheirys-mc-region-builder
export { loadEtheirysContext, resolveSiblingPaths, resolveAtlasEra } from "./loaders.mjs";
export {
  TAG,
  nbt,
  encodeNbt,
  decodeNbt,
  unwrapNbt,
  createLevelDatNbt,
  writeLevelDat,
  readLevelDat,
} from "./nbt.mjs";
export {
  DATA_VERSION,
  SECTOR_BYTES,
  HEADER_BYTES,
  MIN_Y,
  MAX_Y,
  chunkToRegion,
  blockToChunk,
  packPaletteIndices,
  unpackPaletteIndices,
  packHeightmap,
  atlasBiomeToMcBiome,
  getDimensionGatewayEndpoints,
  buildChunkNbt,
  encodeRegionBuffer,
  writeRegionFile,
  decodeRegionBuffer,
  readRegionFile,
  getBlockInChunk,
} from "./anvil.mjs";
export {
  PACK_FORMAT,
  ACTIVE_DIMENSIONS,
  mapDimensionToRuntimeMc,
  buildDatapack,
} from "./datapack.mjs";
export {
  DEFAULT_HUB_REGIONS,
  dimensionRegionDir,
  buildRegion,
  buildWorldSave,
} from "./world-builder.mjs";
export {
  BEDROCK_PACK_VERSION,
  BEDROCK_MIN_ENGINE_VERSION,
  BEDROCK_DIMENSION_FORMAT_VERSION,
  BEDROCK_SCRIPT_SERVER_VERSION,
  BEDROCK_CUSTOM_DIMENSIONS,
  mapBedrockRuntimeDimension,
  isCustomBedrockDimension,
  buildBedrockDimensionJson,
  buildBedrockScriptMain,
  deterministicUuid,
  isValidUuid,
  buildBedrockManifest,
  buildBedrockResourceManifest,
  buildBedrockLang,
  buildPackIconPng,
  buildBedrockPack,
} from "./bedrock.mjs";
export {
  SURVIVAL_VERSION,
  createSurvivalLevelDatNbt,
  buildSurvivalWorld,
  stampSettlement,
  selectSettlements,
} from "./survival-builder.mjs";
export { createVillagerNbt, buildEntityChunkNbt, writeEntityRegions, readEntityRegionFile, deterministicUuidInts } from "./entities.mjs";
