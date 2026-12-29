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

### 3. Build the Native Bedrock Add-on (Behavior Pack + Resource Pack)

```bash
node src/cli.mjs build-bedrock-pack --out out/etheirys_bedrock
```

Writes **two sibling folders** into the output directory (v0.1.1+):

```
out/etheirys_bedrock/
  etheirys_bp/   Behavior pack: manifest.json (depends on etheirys_rp), pack_icon.png, functions/...
  etheirys_rp/   Resource pack: manifest.json (type "resources"), pack_icon.png, texts/languages.json, texts/en_US.lang
```

Zip `etheirys_bp/` and `etheirys_rp/` together, with both folders at the zip root, and name it `.mcaddon`. Double-clicking it imports **both** packs into Bedrock in one shot. The v0.1.1 release ships this as `etheirys-bedrock-v0.1.1.mcaddon`.

Bedrock-syntax functions:
- `/function visit/<region_id>` for all 116 regions: `tp @s` + `titleraw`/`tellraw`, then schedules the region's terrain build (`etheirys_build_id`, `etheirys_build_timer 20`)
- `/function build/<region_id>` for all 116 regions: stamps or rebuilds that region's terrain and landmark at its atlas coordinates
- `/function gateways/<gateway_id>` (and `<gateway_id>_return`) for all 16 gateways, gated by each player's `etheirys_era` score; crossings also schedule the destination terrain
- `/function era/<era_id>` for all 8 Eras
- `/function help`
- `functions/tick.json` runs `etheirys_init` and `tick`. `tick` counts the timer down and, when it reaches 1 (about 1 second after arrival, once Bedrock has streamed in the destination chunks), runs `build_dispatch`, which calls `build/<region>` **only if that region has not been built yet** (tracked per region on the `etheirys_built` scoreboard). After that it places the player on the new surface and resets the timer.

What gets built:
- **17 signature hubs** (Ul'dah, Copperbell Mines, Crystal Tower, Tam-Tara Deepcroft, Lost City of Amdapor, Amdapor Keep, Ishgard, Kugane, Tuliyollal, Weeping City of Mhach, Manderville Gold Saucer, Floating City of Nym, Sylphlands, Crystarium, Fell Court of Troia, Mare Lamentorum, Ultima Thule) get distinctive terrain and landmarks, for example Ul'dah's circular limestone curtain walls and golden plaza, Copperbell's tiered quarry pit with ore veins and timber supports, and Mhach's ruins with a Void rift.
- **The other 99 regions** get a biome-matched pad (about 33x33) with a lantern marker. Palettes come from `etheirys-world-source` `sampleColumn` plus the atlas biome and dimension.
- Every build clears water and terrain above the pad and lays a solid foundation below it, so you never arrive in an ocean or a void.
- Only Bedrock block IDs are used, and every `/fill` is at most 32,768 blocks (checked by the tests).

Native Bedrock only has the Overworld, Nether and The End, so non-Source regions/gateway endpoints are placed at their atlas coordinates in the Overworld and say so in chat. Regions from different dimensions that share atlas coordinates (Crystarium, Troia, Mare Lamentorum, Ultima Thule and others at 0,0) therefore share one Overworld spot, and visiting one of them re-stamps it. For all 5 custom dimensions with the compiled `.mca` terrain on Bedrock, run the Java world on Paper + GeyserMC + Floodgate (see the Geyser bundle in the release).

### 4. Build Custom `.mca` Chunks for Any Single Region

```bash
node src/cli.mjs build-region \
  --dimension etheirys:source \
  --region copperbell_mines \
  --radius 2 \
  --out out/copperbell-region
```

### 5. Build a Java World from Detailed Zone Exports

```bash
node src/export-java.mjs \
  --layout ../etheirys-atlas-data/data/atlas_layout.json \
  --exports /path/to/unpacked-exports \
  --out ./Etheirys-Java
```

This uses the same multi-layer voxelizer as the Bedrock `.mcworld` compiler, including interiors, walls, materials and lighting, and writes a Minecraft Java 1.21.1 (NeoForge-compatible target) world. Newer Java versions can upgrade the save when opening it. Copy the output folder into `saves/`, or use it as the server world directory.

- Repeat `--exports <dir>` to combine separately unpacked expansion exports. Each directory may contain `zones/` or contain the zone folders directly.
- Add `--zones 128,129` to build selected territory IDs. By default, all 148 atlas zones are built. Missing zone exports stop the build.
- By default, the world uses Java's full vertical range (`-2032..2031`) and the atlas Java offsets. Add `--aligned` for the same `-512..511` coordinates as tall Bedrock dimensions; zones taller than this range are clipped at its boundaries.
- The Source is stored in `minecraft:overworld`. Add `--custom-source` to store it in `etheirys:source`, with every realm in its own custom dimension.
- The output must be a new or empty directory; existing worlds are never overwritten.

The embedded datapack defines void dimensions and places newly joined players at a landing point. Players can use `/trigger etheirys_zone set 0` to display a clickable list of all built zones, or `/trigger etheirys_zone set <territory id>` to travel directly. Zone IDs and landing coordinates are also listed in `etheirys-export.json` in the world folder. Run `node src/export-java.mjs --help` for all options.

### Custom Sibling Paths

Pass `--world-source <dir>` / `--atlas-data <dir>` or set `ETHEIRYS_WORLD_SOURCE_DIR` / `ETHEIRYS_ATLAS_DATA_DIR`.

## Docs

- [`docs/materials-wishlist.md`](docs/materials-wishlist.md): neutral-terminology catalog of blocks, textures, custom lighting fixtures, megastructure materials and core systems beyond vanilla Minecraft and Create, covering every realm and biome, with the internal 148-zone builder mapping in an appendix.

## Tests

```bash
npm test
# or
node --test test/*.test.mjs
```

## CurseForge Survival Custom World Edition (v0.3.0)

A pure **Survival**, **advancements-enabled** Java 1.21.4 world for CurseForge Custom Worlds:

```bash
node src/cli.mjs build-survival-world --out ./Etheirys-Survival-v0.3.0 [--settlements all|<csv>] [--radius <chunks>]
```

- `level.dat`: `GameType: 0` (Survival), `allowCommands: 0` (cheats off), `Difficulty: 2` (Normal), `DataPacks.Enabled: ["vanilla"]` with **no custom datapacks**, and vanilla noise `WorldGenSettings` for the Overworld, Nether and End, so ordinary Minecraft terrain generates outside the pre-built Etheirys chunks.
- Every settlement in `etheirys-atlas-data` `data/settlements.json` gets pre-built terrain from `etheirys-world-source` plus a walkable 21x21 village stamp: plaza, four shelters with beds, village bell, campfire, torch posts and the settlement's job-site blocks.
- Real vanilla `minecraft:villager` entities are written to `entities/r.<rx>.<rz>.mca` (1.17+ entity storage, same Anvil container) with `VillagerData` matching the settlement's professions and villager type and `PersistenceRequired: 1`.
- Scale: ilm for ilm, yalm for yalm, malm for malm (1 yalm = 1 block, 1 malm = 1,760 yalms).
- The save includes `HOW-TO-PLAY-SURVIVAL.txt` (coordinates and yalm/malm distances for navigating without cheats) and `CURSEFORGE-DESCRIPTION.md`.
- Spawn is on the Thanalan crossroads just outside Ul'dah's western gate, standing on sandstone with open sky above.

**Bedrock achievements-safe Survival:** download `etheirys-survival-bedrock-v0.3.0.mcworld` from the release and double-click or tap it to import directly into Minecraft Bedrock 1.26.70+ (no converter needed). It includes all 42 settlements, 278 villagers, and colored beds with no Behavior Packs or experiments so achievements stay enabled. The `.mcaddon` in the same release is the separate Explorer/Dimensions edition (Behavior Pack + Beta APIs), which is not achievement-safe.
