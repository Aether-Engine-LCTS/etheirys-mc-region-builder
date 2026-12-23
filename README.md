# etheirys-mc-region-builder

Full-world Minecraft Java Edition **Anvil (`.mca`) region compiler**, **binary NBT engine**, and **dimensional gateway datapack generator** for Etheirys.

Zero external dependencies. Pure Node 24 ESM. Consumes:
- `../etheirys-world-source` — Layer 0 deterministic `sampleColumn(x, z)` geology, Era deltas, material registry, and Conservation-of-Stone provenance hash.
- `../etheirys-atlas-data` — 16 dimensions, 116 regions (ARR through Dawntrail), 138 corridors, and 16 lore-grounded dimensional gateways (all gateways in `gateways.json`).

## What It Builds

1. **Pure-Node Binary NBT + `level.dat` (`src/nbt.mjs`)**
   - Full big-endian Java Edition binary NBT encoder & decoder for all 12 standard tag types (`Byte` through `LongArray`).
   - Gzipped `level.dat` writer & reader pre-enabling `file/etheirys_world`.

2. **Pure-Node Anvil `.mca` Engine (`src/anvil.mjs`)**
   - Standard 8192-byte Anvil header, 4096-byte sector alignment, zlib-compressed (type 2) modern Java 1.21.4 (`DataVersion: 4189`) chunk NBT with 24 sections (`Y = -4..19`), packed 64-bit `block_states`, `biomes`, and `Heightmaps`.
   - Compiles `etheirys-world-source` strata + `etheirys-atlas-data` regional biomes/elevations + Era >= 1 Copperbell Mines quarry excavations, Ul'dah Thanalan limestone walls, and physical Dimensional Gateway Shrines (lodestone pad + aspected portal arch).

3. **Full-World Datapack (`src/datapack.mjs`)**
   - Custom `dimension_type` and `dimension` JSONs for all **5 active dimensions**: `etheirys:source`, `etheirys:first`, `etheirys:thirteenth`, `etheirys:mare_lamentorum`, and `etheirys:ultima_thule`.
   - Proximity-triggered `etheirys:tick` + per-gateway `etheirys:gateways/<id>` (and `_return`) functions for all dimensional gateways in `etheirys-atlas-data`, gated by the `etheirys_era` scoreboard with aspected particles, sounds, and anti-bounce cooldowns.
   - Time-Travel Era switchers (`/function etheirys:era/<era_id>`) for all **8 Eras**.
   - Explorer teleporters (`/function etheirys:visit/<region_id>`) for all **116 regions**.
   - `geyser-mappings.json` sidecar for Bedrock / console cross-play via Geyser.

## Quickstart

Clone sibling repos side-by-side:

```bash
git clone https://github.com/Aether-Engine-LCTS/etheirys-world-source
git clone https://github.com/Aether-Engine-LCTS/etheirys-atlas-data
git clone https://github.com/Aether-Engine-LCTS/etheirys-mc-region-builder
cd etheirys-mc-region-builder
```

### 1. Build a Ready-to-Play Full-World Save (`hubs`)

```bash
node src/cli.mjs build-world-save --out out/Etheirys
```

Default `--regions hubs` compiles starter playable `.mca` chunks across **17 multi-expansion & multi-dimension hubs**:
- **The Source (ARR -> DT):** `uldah`, `copperbell_mines`, `crystal_tower`, `tam_tara_deepcroft`, `lost_city_of_amdapor`, `amdapor_keep`, `ishgard`, `kugane`, `tuliyollal`
- **The First:** `crystarium`
- **The Thirteenth (Void):** `fell_court_of_troia`
- **Mare Lamentorum (Moon):** `mare_lamentorum`
- **Ultima Thule:** `ultima_thule`
- **Mhach, Gold Saucer & parkour sites (Source):** `weeping_city_of_mhach`, `manderville_gold_saucer`, `floating_city_of_nym`, `sylphlands`

Drop `out/Etheirys` directly into your Minecraft Java Edition `saves/` folder (or a Paper + Geyser server's world directory) and open it!

In-game commands:
- `/function etheirys:visit/uldah` (or any of the 116 regions)
- `/function etheirys:era/era-07-dawntrail` (switch active Era scoreboard)
- `/function etheirys:gateways/gw_crystal_tower_crystarium` (or walk directly into any Gateway Shrine)

### 2. Build Only the Datapack

```bash
node src/cli.mjs build-datapack --out out/etheirys_world --era era-07-dawntrail
```

### 3. Build the Native Bedrock Behavior Pack

```bash
node src/cli.mjs build-bedrock-pack --out out/etheirys_bedrock_bp
```

Writes a Bedrock behavior pack (`manifest.json` with `format_version: 2`, deterministic UUIDs, `pack_icon.png`) with Bedrock-syntax functions:
- `/function visit/<region_id>` for all 116 regions (`tp @s` + `titleraw`/`tellraw` with name, expansion, dimension, coordinates)
- `/function gateways/<gateway_id>` (and `<gateway_id>_return`) for all 16 gateways, gated by each player's `etheirys_era` score
- `/function era/<era_id>` for all 8 Eras
- `/function help`

Native Bedrock only has the Overworld, Nether and The End, so non-Source regions/gateway endpoints are placed at their atlas coordinates in the Overworld and say so in chat. For all 5 custom dimensions with the compiled `.mca` terrain on Bedrock, run the Java world on Paper + GeyserMC + Floodgate (see the Geyser bundle in the v0.1.0 release).

Zip the pack's contents (with `manifest.json` at the zip root) as `.mcpack` to double-click import it.

### 4. Build Custom `.mca` Chunks for Any Single Region

```bash
node src/cli.mjs build-region \
  --dimension etheirys:source \
  --region copperbell_mines \
  --radius 2 \
  --out out/copperbell-region
```

### Custom Sibling Paths

Pass `--world-source <dir>` / `--atlas-data <dir>` or set `ETHEIRYS_WORLD_SOURCE_DIR` / `ETHEIRYS_ATLAS_DATA_DIR`.

## Tests

```bash
npm test
# or
node --test test/*.test.mjs
```
