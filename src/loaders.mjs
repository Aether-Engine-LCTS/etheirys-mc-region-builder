// Configurable loaders for sibling repositories:
//   - etheirys-world-source (Layer 0 geology, Era deltas, materials, Conservation of Stone)
//   - etheirys-atlas-data   (16 dimensions, 111 regions, 126 corridors, 15 dimensional gateways)
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(here, "..");

export function resolveSiblingPaths(opts = {}) {
  const worldSourceDir = resolve(
    opts.worldSourceDir ||
      process.env.ETHEIRYS_WORLD_SOURCE_DIR ||
      join(REPO_ROOT, "..", "etheirys-world-source")
  );
  const atlasDataDir = resolve(
    opts.atlasDataDir ||
      process.env.ETHEIRYS_ATLAS_DATA_DIR ||
      join(REPO_ROOT, "..", "etheirys-atlas-data")
  );
  if (!existsSync(worldSourceDir)) {
    throw new Error(`etheirys-world-source not found at ${worldSourceDir}. Set --world-source or ETHEIRYS_WORLD_SOURCE_DIR.`);
  }
  if (!existsSync(atlasDataDir)) {
    throw new Error(`etheirys-atlas-data not found at ${atlasDataDir}. Set --atlas-data or ETHEIRYS_ATLAS_DATA_DIR.`);
  }
  return { worldSourceDir, atlasDataDir };
}

/**
 * Load both etheirys-world-source and etheirys-atlas-data dynamically.
 * Maps extended Atlas eras (era-03..era-07) onto world-source's latest era (era-02-post-calamity)
 * while preserving the requested full Atlas Era ID and index.
 */
export async function loadEtheirysContext(opts = {}) {
  const { worldSourceDir, atlasDataDir } = resolveSiblingPaths(opts);

  const [sourceMod, terrainMod, atlasMod] = await Promise.all([
    import(pathToFileURL(join(worldSourceDir, "lib", "source.mjs")).href),
    import(pathToFileURL(join(worldSourceDir, "layer0", "terrain.mjs")).href),
    import(pathToFileURL(join(atlasDataDir, "src", "atlas.mjs")).href),
  ]);

  const atlas = atlasMod.loadAtlas(join(atlasDataDir, "data"));
  const requestedEra = opts.era || "era-07-dawntrail";

  const atlasEra = resolveAtlasEra(atlas.eras, requestedEra);
  // world-source currently defines eras 0..2; clamp higher atlas eras to "latest"
  const wsEraRef = atlasEra.index <= 2 ? atlasEra.id : "latest";
  const worldSource = sourceMod.loadSource(wsEraRef);

  const materialToMc = new Map();
  for (const m of worldSource.materials.materials) {
    materialToMc.set(m.id, m.minecraft_java);
  }
  materialToMc.set("minecraft:water", "minecraft:water");
  materialToMc.set("minecraft:air", "minecraft:air");

  return {
    worldSourceDir,
    atlasDataDir,
    worldSource,
    atlas,
    atlasEra,
    sampleColumn: (x, z) => terrainMod.sampleColumn(x, z, worldSource.world),
    materialToMc,
  };
}

export function resolveAtlasEra(eras, ref) {
  if (!ref || ref === "latest") return eras[eras.length - 1];
  const s = String(ref);
  const hit = eras.find(
    (e) =>
      e.id === s ||
      String(e.index) === s ||
      `era-${String(e.index).padStart(2, "0")}` === s ||
      e.id.startsWith(`era-${s.padStart(2, "0")}-`)
  );
  if (!hit) {
    throw new Error(`Unknown era '${ref}'. Known eras: ${eras.map((e) => e.id).join(", ")}`);
  }
  return hit;
}
