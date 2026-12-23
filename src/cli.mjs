#!/usr/bin/env node
// CLI for etheirys-mc-region-builder:
//   node src/cli.mjs build-datapack --out <dir> [--era <eraId>]
//   node src/cli.mjs build-region --dimension <dim> --region <regionId> --radius <chunks> --out <dir> [--era <eraId>]
//   node src/cli.mjs build-world-save --out <dir> [--era <eraId>] [--regions <comma-separated-ids|hubs>] [--radius <chunks>]
//   node src/cli.mjs build-bedrock-pack --out <dir> [--era <eraId>]
//   node src/cli.mjs build-survival-world --out <dir> [--settlements all|<csv>] [--radius <chunks>] [--era <eraId>]
import { resolve } from "node:path";
import { loadEtheirysContext } from "./loaders.mjs";
import { buildDatapack } from "./datapack.mjs";
import { buildRegion, buildWorldSave, DEFAULT_HUB_REGIONS } from "./world-builder.mjs";
import { buildBedrockPack } from "./bedrock.mjs";
import { buildSurvivalWorld } from "./survival-builder.mjs";

function parseArgs(argv) {
  const cmd = argv[0];
  const flags = {};
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    }
  }
  return { cmd, flags };
}

function usage() {
  console.log(`etheirys-mc-region-builder — Full-World Minecraft Anvil (.mca) & Datapack Builder

Commands:
  build-datapack   --out <dir> [--era <eraId>]
  build-region     --dimension <dim> --region <regionId> --radius <chunks> --out <dir> [--era <eraId>]
  build-world-save --out <dir> [--era <eraId>] [--regions <comma-separated-ids|hubs>] [--radius <chunks>]
  build-bedrock-pack --out <dir> [--era <eraId>]   (writes <dir>/etheirys_bp + <dir>/etheirys_rp)

Global options:
  --world-source <dir>   Path to etheirys-world-source (default: ../etheirys-world-source)
  --atlas-data <dir>     Path to etheirys-atlas-data   (default: ../etheirys-atlas-data)

Default hubs (${DEFAULT_HUB_REGIONS.length}):
  ${DEFAULT_HUB_REGIONS.join(", ")}
`);
}

async function main() {
  const { cmd, flags } = parseArgs(process.argv.slice(2));
  if (!cmd || cmd === "--help" || cmd === "-h" || cmd === "help") {
    usage();
    process.exit(0);
  }
  if (!flags.out) {
    console.error("Error: --out <dir> is required.");
    usage();
    process.exit(1);
  }

  const outDir = resolve(flags.out);
  const ctx = await loadEtheirysContext({
    era: flags.era || "era-07-dawntrail",
    worldSourceDir: flags["world-source"],
    atlasDataDir: flags["atlas-data"],
  });

  if (cmd === "build-datapack") {
    const res = buildDatapack(ctx, outDir);
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === "build-region") {
    if (!flags.region) {
      console.error("Error: --region <regionId> is required for build-region.");
      process.exit(1);
    }
    const res = buildRegion({
      ctx,
      dimension: flags.dimension,
      regionId: flags.region,
      radius: flags.radius !== undefined ? Number(flags.radius) : 1,
      outDir,
    });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === "build-world-save") {
    const res = buildWorldSave({
      ctx,
      outDir,
      regions: flags.regions || "hubs",
      radius: flags.radius !== undefined ? Number(flags.radius) : 1,
      levelName: flags.name || "Etheirys",
    });
    console.log(
      JSON.stringify(
        {
          outDir,
          era: res.era.id,
          spawn: res.spawn,
          totals: res.totals,
          conservation_of_stone: {
            ok: res.conservation_of_stone.ok,
            core_hash: res.conservation_of_stone.core_hash,
          },
        },
        null,
        2
      )
    );
    return;
  }

  if (cmd === "build-bedrock-pack") {
    const res = buildBedrockPack(ctx, outDir);
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === "build-survival-world") {
    const res = buildSurvivalWorld({
      ctx,
      outDir,
      settlements: flags.settlements || "all",
      radius: flags.radius !== undefined ? Number(flags.radius) : 1,
      levelName: flags.name || "Etheirys Survival",
    });
    console.log(JSON.stringify({ outDir, spawn: res.spawn, totals: res.totals, rules: res.rules }, null, 2));
    return;
  }

  console.error(`Unknown command '${cmd}'.`);
  usage();
  process.exit(1);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
