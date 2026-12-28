# Etheirys Materials Wishlist: All 148 Zones

For Claude (systems, modpack, block IDs) and Pandora (Draw Things texture generation, starting from Fae's `/Apps/src/minecraft-asset-studio/` on SEASIDE).

This lists the blocks and textures that vanilla Minecraft and Create 6 don't have, for every region we are building. It is grounded in our real exports: the 148-zone atlas (`etheirys-atlas-data/data/atlas_layout.json`), the material audit of the six expansion zips Mrrowr-murrr exported (`material_audit.json`), and the 20 `MaterialClass` values the exporter writes and the builder paints.

---

## 1. Overview and world status

- **Pipeline:** [`etheirys-ffxiv-exporter`](https://github.com/Aether-Engine-LCTS/etheirys-ffxiv-exporter) at `4e3e57c` (FFXIV client data to per-zone heightmaps, 20-class materials, vertical wall spans, up to 16 interior layers, and `lights.json`) feeding [`etheirys-mc-region-builder`](https://github.com/Aether-Engine-LCTS/etheirys-mc-region-builder) at `1ecf027` (pure-Node Bedrock LevelDB `.mcworld` compiler, plus Java Anvil and datapack output).
- **Coverage:** all **148 atlas zones** exported across six expansions: A Realm Reborn 51, Heavensward 21, Stormblood 24, Shadowbringers 17, Endwalker 21, Dawntrail 14.
- **Dimensions:** four Bedrock custom dimensions, each with `min_y -512` and a height range of 1024, so the full 1:1 vertical span of **-512..512** with no skybox ceiling (FFXIV skyboxes are stripped so you can fly to the Moon):

| Dimension | Name | Zones |
|---|---|---:|
| `etheirys:source` | The Source (Etheirys) | 111 |
| `etheirys:first` | The First (Norvrandt) | 14 |
| `etheirys:special` | Eureka, Diadem and the Thirteenth | 13 |
| `etheirys:cosmos` | The Sea of Stars and the Ancient World | 10 |

- **Scale:** 1 yalm = 1 block, true 1:1, vertical scale preserved even where that costs Bedrock achievements.
- **Where we are:** the Limsa cluster builds and boots on BDS 1.26.71 with no errors. The latest Limsa build fills the salt-pillar sea stacks and cliff gaps down to the seabed with diorite and calcite. The six zips on Drive are still the earlier 8-layer export (tuned materials, but no `walls.bin.gz`), so interiors, walls and ships are waiting on the fresh re-export from `4e3e57c`.
- **What the current export tells us about materials:** across all 148 zones, placed structures are tagged **45.1% `stoneWall`**, the classifier's generic fallback. 39 zones are above 70% `stoneWall`, mostly trial arenas but also interiors like The Hourglass, The Roost and Blue Sky, and cities like Radz-at-Han (80%), Old Sharlayan (73%) and Eulmore (71%). `interiorFloor` never triggered in this export. `shipHull` is only 0.07% because Limsa's hulls (`hune`/`hun1b`) were missed; that rule is fixed in `4e3e57c`. So the region palettes below are what should replace that fallback once custom blocks exist. The export has **48,337 light sources** and the atlas lists **190 aetherytes across 64 zones**.

### The 20 exporter material classes and what the builder paints today

| # | `MaterialClass` | Current vanilla placeholder in `export-voxelizer.mjs` | Gap |
|---:|---|---|---|
| 0 | `empty` | air | |
| 1 | `terrainDefault` | region palette terrain | region soils and ground covers |
| 2 | `cliffRock` | region cliff list (Limsa: calcite/diorite) | region-specific cliff stone |
| 3 | `sand` | sand / sandstone | lunar regolith, coloured sands |
| 4 | `snow` | snow block / packed ice | |
| 5 | `water` | water | |
| 6 | `lava` | lava / magma | |
| 7 | `stoneWall` | region `struct` + stone bricks + cobblestone (Limsa: calcite/diorite/quartz) | **biggest gap**: one fallback for dozens of masonries |
| 8 | `marbleQuartz` | smooth quartz / quartz / calcite | whitewash, marble, plaster variants |
| 9 | `woodTimber` | spruce / oak planks | regional timbers |
| 10 | `shipHull` | dark oak / spruce planks | weathered, tarred hull timber |
| 11 | `sailCloth` | white wool | canvas, dyed sails, banners, awnings |
| 12 | `roofTile` | prismarine (Limsa) or brick / deepslate bricks | regional roof tiles |
| 13 | `metalIron` | iron block / deepslate bricks | **steel** (iron is the wrong shade), brass, bronze, electrope |
| 14 | `glassWindow` | glass | stained, leaded, coloured and glowing glass |
| 15 | `foliage` | oak leaves / oak log | regional trees and plants |
| 16 | `crystalAether` | sea lantern / amethyst | aetheryte and aspected crystal |
| 17 | `interiorFloor` | oak / spruce planks (+ polished andesite outside Limsa) | warm interior floors, tile, tatami |
| 18 | `roadCobble` | cobblestone / stone bricks / andesite (Limsa: quartz/diorite/calcite) | paved streets per city |
| 19 | `lightFixture` | **shroomlight** / glowstone | must become lit redstone lamps, torches, lanterns |

Region terrain comes from `REGION_PALETTES` (18 named regions), with `DEFAULT_PALETTE` for the unnamed (`???`) regions and `SPECIAL_PALETTE` (blackstone/basalt) for `etheirys:special`. Limsa city zones 128 and 129 use their own `LIMSA_CITY` palette.

---

## 2. Shared and cross-Etheirys essentials

These are needed in almost every region, so they are worth making first.

### 2.1 Clean vs. extracted (answering Pandora)

Both, but the split is simple: **the economy decides which variant an item is, and the texture shows it.** A clean good and its extracted counterpart can share a base material and differ only in surface tells, so one Draw Things base texture can produce both.

| | Clean (hand-worked, weathered, salvaged, repaired) | Extracted (industrial, stripped, mass-cut) |
|---|---|---|
| How it reads | made by hand or recovered and reused; belongs to the place | pulled out at scale by machines; uniform |
| Texture tells | uneven tone, tool marks, worn edges, patina, salt or soot staining, visible repairs, mismatched reused pieces, rope or strap lashings | straight saw or machine cuts, uniform grain or colour, sharp edges, rivets and stamped plates, fresh unweathered faces, drill holes |
| Examples | salvaged ship timber, hand-dressed limestone, Lominsan plank walkways with steel strap bracing, patched sailcloth | quarry-cut stone blocks, mill-sawn lumber, rolled steel plate, Garlean machined panels |

Suggested naming: `<material>` for the clean variant and `<material>_extracted` (or `stripped_`) for the other, so recipes and the builder can pick either without new logic.

### 2.2 Lighting (no shroomlights)

Mrrowr-murrr's call: lighting should be **redstone lamps or torches as appropriate, not shroomlights**. Today `lightFixture` paints shroomlight and `lightToBlock()` picks shroomlight or glowstone for warm lights (sea lantern for cool ones). Until custom fixtures exist, the vanilla stand-ins should be **lit redstone lamps** for fixtures and **torches** where an open flame fits.

| Fixture | Where | Draw Things notes |
|---|---|---|
| Hanging lantern (warm) | Limsa, inns, ships, markets | brass or dark iron cage, warm amber glass, slight soot at the top; emissive glass |
| Wall sconce | interiors, guild halls, corridors | iron or brass bracket, candle or small lamp |
| Streetlamp post | cities: Limsa, Ul'dah, Ishgard, Crystarium, Sharlayan | tall post with a glass lamp head; regional metal and glass colour |
| Paper lantern | Kugane, Shirogane, Doma, Hingashi housing | warm paper with inked bands, soft glow |
| Brazier / fire bowl | camps, temples, barracks | iron bowl, flame; torch stand-in |
| Crystal lamp | Crystarium, Mor Dhona, Labyrinthos | pale blue-white crystal glow |
| Ceruleum lamp | Garlean sites, Garlemald | cold blue flame behind glass |
| Electrope / neon strip | Solution Nine, Heritage Found, Everkeep | saturated cyan, magenta, violet emissive lines |

Each fixture wants a lit and unlit state where the block type allows it. The export gives position, colour, range and intensity per light, so warm vs. cool and small vs. large can be chosen automatically.

### 2.3 Aetheryte and crystal

| Block | Where | Draw Things notes |
|---|---|---|
| Aetheryte crystal (blue) | 190 aetherytes in 64 zones | deep blue translucent crystal with a lighter glowing core; emissive |
| Aethernet shard | city aethernet nodes | small blue crystal on a stone or metal base |
| Aspected / corrupted crystal | Mor Dhona, The Diadem, The Mothercrystal, Azys Lla | Mor Dhona: jagged blue-violet clusters erupting from grey rock; Mothercrystal: pale blue-white |
| Light-aspected crystal | Lakeland, Crystarium, Il Mheg | lavender and pale violet crystal, soft inner glow |
| Allagan glowing node | Azys Lla, Crystal Tower area, Allagan ruins | dark alloy frame with cyan or red emissive lines |
| Dynamis / stardust crystal | Ultima Thule, Mare Lamentorum | dark stone shot with faint star-like points |

### 2.4 Structural, maritime and interior

| Block | Notes |
|---|---|
| **Plank walkway with steel strap bracing** | Walkways are **mostly planks, braced by metal**, not solid metal slabs. Texture: weathered planks with dark steel straps, bolts and brackets at the joints. Iron blocks are the placeholder for the steel until modpack steel is wired in, because iron is a different shade. |
| Weathered steel | cool grey, slightly blue-dark, with rust streaks and worn edges; plates, straps, grates, railings |
| Steel grate / grating | see-through floor and drain texture |
| Weathered ship timber | tarred dark brown hull planks, salt-bleached edges, caulked seams |
| Ship deck planking | scrubbed lighter timber, parallel seams |
| Coiled rope and rigging | hemp rope coil, rope-wrapped posts, thin rigging lines |
| Canvas sailcloth | off-white woven canvas, seams and patches; dyed variants for banners and awnings |
| Fishing net | rope mesh, for docks and ships |
| Warm interior wood floor | worn oak/spruce boards, darker near walls |
| Wood wainscot / interior panelling | lower-wall panelling for inns and guilds |
| Plaster and whitewash interior wall | warm off-white plaster over stone |
| Stained and leaded glass | lead cames with coloured panes; regional colours (Ishgard blues and reds, Ul'dah ambers) |
| Crate, barrel, sack | harbour clutter, regional wood tones |

---

## 3. Region-by-region wishlist

Each region lists its zones exactly as they appear in the atlas (territory ID, export folder, place name, dimension), the top materials the current export assigned to placed structures, the number of exported lights and atlas aetherytes, and the signature blocks vanilla and Create lack. "Top exported materials" shows where the generic `stoneWall` fallback is standing in for regional masonry.

### 3.1 A Realm Reborn (51 zones)

#### La Noscea (14 zones)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 128 | `128_s1t1` | Limsa Lominsa Upper Decks | `etheirys:source` | marbleQuartz 44%, foliage 18%, lightFixture 13% | 693 | 3 |
| 129 | `129_s1t2` | Limsa Lominsa Lower Decks | `etheirys:source` | marbleQuartz 42%, woodTimber 18%, foliage 14% | 599 | 4 |
| 134 | `134_s1f1` | Middle La Noscea | `etheirys:source` | stoneWall 48%, foliage 41%, woodTimber 7% | 255 | 1 |
| 135 | `135_s1f2` | Lower La Noscea | `etheirys:source` | stoneWall 55%, foliage 22%, woodTimber 8% | 547 | 1 |
| 136 | `136_s1h1` | Mist | `etheirys:source` | stoneWall 55%, foliage 23%, woodTimber 13% | 430 | 0 |
| 137 | `137_s1f3` | Eastern La Noscea | `etheirys:source` | foliage 36%, stoneWall 31%, cliffRock 22% | 534 | 2 |
| 138 | `138_s1f4` | Western La Noscea | `etheirys:source` | stoneWall 68%, foliage 25%, woodTimber 4% | 569 | 2 |
| 139 | `139_s1f5` | Upper La Noscea | `etheirys:source` | foliage 40%, stoneWall 36%, cliffRock 12% | 166 | 1 |
| 177 | `177_s1ti` | Mizzenmast Inn | `etheirys:source` | marbleQuartz 49%, stoneWall 20%, lightFixture 12% | 19 | 0 |
| 180 | `180_s1f6` | Outer La Noscea | `etheirys:source` | foliage 41%, stoneWall 28%, cliffRock 13% | 365 | 1 |
| 281 | `281_o1fa` | The Whorleater | `etheirys:source` | stoneWall 100% | 26 | 0 |
| 293 | `293_s1fa` | The Navel | `etheirys:source` | cliffRock 89%, stoneWall 11% | 20 | 0 |
| 389 | `389_s1fb` | Chocobo Square | `etheirys:source` | stoneWall 50%, cliffRock 27%, foliage 15% | 126 | 0 |
| 536 | `536_s1tg` | Maelstrom Barracks | `etheirys:source` | marbleQuartz 50%, stoneWall 23%, woodTimber 14% | 35 | 0 |

Signature blocks:
- **Limestone / calcite sea-stack stone** (salt pillars, cliffs): pale cream-grey, chalky, salt-streaked, with horizontal weathering bands. Vanilla calcite and diorite are close but too uniform.
- **Lominsan whitewashed masonry**: warm white lime render over stone, chipped to show grey stone beneath; arches, bridges, the Aftcastle.
- **Whitewashed plaster with blue-green trim**: Limsa's painted bands and roof edges (prismarine is the current stand-in).
- **Plank walkways with steel strap bracing**, as in 2.4.
- **Weathered ship timber, deck planking, rope, sailcloth, nets**: hulls (`hune`) are still white in the current build.
- **Harbour stone paving**: pale worn slabs, wet and darker near the water.
- **Warm interior wood**: floors, wainscot and beams for the Drowning Wench / Mizzenmast, the Rogue's Guild, the Fisherman's Guild and the Maelstrom Barracks.
- **Maritime lanterns**: hanging brass-caged lamps (693 lights in the Upper Decks, 599 in the Lower Decks).
- **La Noscea countryside**: ochre and cream rock, dry grass, palms and coastal scrub, timber farm fences, Kobold timber and hide structures in Outer La Noscea.
- **Mist housing**: plaster-and-timber cottages, terracotta roof tiles, garden hedges.
- Trials: The Whorleater (a ship deck arena, 100% `stoneWall`) wants deck planking and rigging; The Navel wants raw rock.

#### Thanalan (15 zones)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 130 | `130_w1t1` | Ul'dah - Steps of Nald | `etheirys:source` | marbleQuartz 51%, woodTimber 17%, stoneWall 15% | 819 | 3 |
| 131 | `131_w1t2` | Ul'dah - Steps of Thal | `etheirys:source` | marbleQuartz 51%, woodTimber 17%, stoneWall 12% | 1091 | 7 |
| 140 | `140_w1f1` | Western Thanalan | `etheirys:source` | stoneWall 72%, woodTimber 11%, foliage 10% | 494 | 1 |
| 141 | `141_w1f2` | Central Thanalan | `etheirys:source` | stoneWall 61%, foliage 14%, cliffRock 13% | 288 | 1 |
| 144 | `144_w1eb` | The Gold Saucer | `etheirys:source` | stoneWall 63%, woodTimber 22%, foliage 12% | 606 | 7 |
| 145 | `145_w1f3` | Eastern Thanalan | `etheirys:source` | stoneWall 76%, foliage 8%, woodTimber 5% | 479 | 1 |
| 146 | `146_w1f4` | Southern Thanalan | `etheirys:source` | stoneWall 76%, foliage 13%, woodTimber 5% | 411 | 2 |
| 147 | `147_w1f5` | Northern Thanalan | `etheirys:source` | stoneWall 85%, woodTimber 6%, foliage 5% | 128 | 2 |
| 178 | `178_w1ti` | The Hourglass | `etheirys:source` | stoneWall 85%, lightFixture 11%, woodTimber 4% | 13 | 0 |
| 292 | `292_w1fa` | Bowl of Embers | `etheirys:source` | foliage 76%, stoneWall 23%, cliffRock 1% | 16 | 0 |
| 341 | `341_w1h1` | The Goblet | `etheirys:source` | stoneWall 85%, foliage 11%, woodTimber 2% | 412 | 0 |
| 348 | `348_w1fb` | Porta Decumana | `etheirys:source` | stoneWall 79%, metalIron 21% | 16 | 0 |
| 390 | `390_w1fc` | Chocobo Square | `etheirys:source` | stoneWall 78%, foliage 13%, woodTimber 3% | 158 | 0 |
| 535 | `535_w1tg` | Flame Barracks | `etheirys:source` | stoneWall 61%, marbleQuartz 25%, lightFixture 8% | 43 | 0 |
| 796 | `796_w1tz` | Blue Sky | `etheirys:source` | stoneWall 93%, lightFixture 4%, foliage 3% | 246 | 0 |

Signature blocks:
- **Ul'dahn sandstone ashlar**: warm golden-tan cut stone, sun-bleached, with carved borders.
- **Ul'dahn brass and gold trim**: warm brass, not yellow gold blocks; lamps, railings, domes.
- **Painted plaster and tile**: cream and ochre plaster, patterned floor tile, mosaic bands.
- **Striped awning cloth**: market awnings (Ul'dah has hundreds of `sailCloth` structures).
- **Desert sandstone and red rock**: banded cliffs, cracked dry earth.
- **Brass lanterns and braziers**.
- **The Gold Saucer and Chocobo Square**: lacquered panels, gilt trim, carnival lights, polished floors.
- **Garlean imperial plating** (Porta Decumana, 21% `metalIron`): dark gunmetal panels with red accents and rivets.
- **The Goblet housing**: sandstone villas, stucco walls, clay roof tiles.
- Interiors: The Hourglass and Blue Sky (93% `stoneWall`) want warm interior floors and panelling.

#### The Black Shroud (12 zones)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 132 | `132_f1t1` | New Gridania | `etheirys:source` | stoneWall 48%, foliage 14%, cliffRock 13% | 264 | 2 |
| 133 | `133_f1t2` | Old Gridania | `etheirys:source` | stoneWall 48%, foliage 17%, cliffRock 12% | 532 | 5 |
| 148 | `148_f1f1` | Central Shroud | `etheirys:source` | foliage 51%, stoneWall 29%, cliffRock 7% | 290 | 1 |
| 152 | `152_f1f2` | East Shroud | `etheirys:source` | foliage 47%, stoneWall 46%, lightFixture 2% | 378 | 1 |
| 153 | `153_f1f3` | South Shroud | `etheirys:source` | foliage 34%, stoneWall 25%, roadCobble 24% | 358 | 2 |
| 154 | `154_f1f4` | North Shroud | `etheirys:source` | stoneWall 45%, foliage 22%, cliffRock 18% | 416 | 1 |
| 179 | `179_f1ti` | The Roost | `etheirys:source` | stoneWall 83%, lightFixture 11%, glassWindow 2% | 13 | 0 |
| 340 | `340_f1h1` | The Lavender Beds | `etheirys:source` | foliage 41%, woodTimber 29%, stoneWall 17% | 766 | 0 |
| 364 | `364_f1fa` | Thornmarch | `etheirys:source` | stoneWall 68%, foliage 32% | 17 | 0 |
| 374 | `374_f1fb` | The Striking Tree | `etheirys:source` | stoneWall 45%, foliage 41%, lightFixture 5% | 32 | 0 |
| 391 | `391_f1fc` | Chocobo Square | `etheirys:source` | stoneWall 29%, foliage 29%, roadCobble 27% | 189 | 0 |
| 534 | `534_f1tg` | Twin Adder Barracks | `etheirys:source` | stoneWall 74%, lightFixture 10%, woodTimber 9% | 46 | 0 |

Signature blocks:
- **Gridanian living-wood architecture**: pale carved timber grown into curves, with leaf and vine motifs.
- **Mossy grey stone**: damp stone with moss in the joints, for walls and bridges.
- **Forest floor**: leaf litter, moss, ferns; Gridanian flagstone paths (South Shroud is 24% `roadCobble`).
- **Shroud timber and thatch**: dark timber framing, shingled and thatched roofs.
- **Warm lanterns** hung from branches and posts.
- **The Lavender Beds housing**: timber cottages, hedges, flower beds.
- Interiors: The Roost (83% `stoneWall`) and the Twin Adder Barracks want wood floors and carved panelling.

#### Coerthas, ARR zones (6 zones)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 155 | `155_r1f1` | Coerthas Central Highlands | `etheirys:source` | cliffRock 45%, stoneWall 31%, foliage 17% | 557 | 1 |
| 294 | `294_r1fa` | The Howling Eye | `etheirys:source` | foliage 77%, cliffRock 13%, stoneWall 6% | 42 | 0 |
| 366 | `366_r1fb` | Griffin Crossing | `etheirys:source` | stoneWall 62%, woodTimber 26%, cliffRock 6% | 53 | 0 |
| 377 | `377_r1fc` | Akh Afah Amphitheatre | `etheirys:source` | stoneWall 72%, cliffRock 19%, lightFixture 6% | 5 | 0 |
| 979 | `979_r1h1` | Empyreum | `etheirys:source` | stoneWall 50%, foliage 18%, woodTimber 18% | 1079 | 0 |
| 1068 | `1068_r1fd` | Steps of Faith | `etheirys:source` | stoneWall 81%, foliage 8%, woodTimber 8% | 9 | 0 |

Signature blocks:
- **Snow-dusted grey highland stone** (`iwa` rocks dominate the Central Highlands).
- **Ishgardian grey ashlar and gothic trim**: cold grey cut stone, pointed arches (Empyreum housing).
- **Dark timber fencing and framing**.
- **Iron gates and railings** (weathered steel placeholder).
- **Ishgardian streetlamps**: tall dark iron posts with warm glass.
- **Slate roof tiles**, snow-covered variant.

#### Mor Dhona (1 zone)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 156 | `156_l1f1` | Mor Dhona | `etheirys:source` | stoneWall 54%, foliage 17%, crystalAether 11% | 488 | 1 |

Signature blocks:
- **Crystallized grey rock**: dull grey stone fused with blue-violet crystal.
- **Corrupted crystal clusters** (`cry1*` models, 11% `crystalAether`): jagged, faintly glowing.
- **Revenant's Toll stone and timber**: rough frontier masonry, timber scaffolds and ramps.
- **Crystal Tower / Allagan alloy** accents.

#### Hingashi, ARR zone (1 zone)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 641 | `641_e1h1` | Shirogane | `etheirys:source` | stoneWall 60%, woodTimber 15%, foliage 10% | 580 | 0 |

Signature blocks:
- **Shirogane plaster walls and dark timber**: white plaster panels in dark wood frames.
- **Grey-blue curved roof tiles**.
- **Stone lanterns and garden stone**.
- **Paper lanterns**, cherry wood, bamboo fencing.

#### ARR unnamed-region zones (2 zones)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 1055 | `1055_h1m2` | Unnamed Island | `etheirys:source` | foliage 52%, stoneWall 28%, roadCobble 13% | 64 | 0 |
| 1166 | `1166_w1fd` | The Memory of Embers | `etheirys:special` | foliage 59%, cliffRock 23%, stoneWall 17% | 23 | 0 |

Signature blocks:
- **Unnamed Island**: lush meadow grass, wildflowers, pale rocks, dirt paths.
- **The Memory of Embers** (`etheirys:special`): scorched earth, ember-lit rock, burnt timber.

---

### 3.2 Heavensward (21 zones)

#### Coerthas, Heavensward zones (6 zones)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 397 | `397_r2f1` | Coerthas Western Highlands | `etheirys:source` | stoneWall 48%, cliffRock 24%, woodTimber 7% | 269 | 1 |
| 418 | `418_r2t1` | Foundation | `etheirys:source` | stoneWall 63%, woodTimber 16%, lightFixture 9% | 545 | 4 |
| 419 | `419_r2t2` | The Pillars | `etheirys:source` | stoneWall 63%, woodTimber 9%, lightFixture 8% | 859 | 5 |
| 429 | `429_r2ti` | Cloud Nine | `etheirys:source` | stoneWall 76%, lightFixture 15%, woodTimber 6% | 16 | 0 |
| 559 | `559_r1fe` | Steps of Faith | `etheirys:source` | stoneWall 83%, foliage 8%, woodTimber 7% | 0 | 0 |
| 886 | `886_r1hx` | The Firmament | `etheirys:source` | stoneWall 51%, foliage 20%, woodTimber 17% | 554 | 0 |

Signature blocks:
- **Ishgardian gothic grey stone**: cold grey ashlar, carved tracery, gargoyles and finials (Foundation, The Pillars).
- **Ishgardian stained glass**: deep blue and red leaded windows (`win3a` appears in Foundation).
- **Dark slate roofs** with snow.
- **Wrought iron** railings, gates, lamp brackets.
- **Ishgardian streetlamps** (`lmp*` models are frequent).
- **The Firmament**: fresh-cut pale stone, new timber scaffolding, restoration lumber.
- **Cloud Nine inn interior**: warm wood floors, rugs, panelling.
- **Steps of Faith**: massive bridge stone, banners.

#### Dravania (5 zones)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 398 | `398_d2f1` | The Dravanian Forelands | `etheirys:source` | stoneWall 58%, cliffRock 22%, foliage 13% | 573 | 2 |
| 399 | `399_d2f2` | The Dravanian Hinterlands | `etheirys:source` | stoneWall 64%, terrainDefault 17%, foliage 7% | 607 | 0 |
| 400 | `400_d2f3` | The Churning Mists | `etheirys:source` | stoneWall 48%, cliffRock 33%, foliage 15% | 231 | 2 |
| 432 | `432_d2fa` | Thok ast Thok | `etheirys:source` | stoneWall 79%, woodTimber 21% | 34 | 0 |
| 478 | `478_d2t1` | Idyllshire | `etheirys:source` | stoneWall 67%, metalIron 17%, woodTimber 7% | 255 | 2 |

Signature blocks:
- **Dravanian highland rock**: grey-brown weathered rock, sparse grass.
- **Ancient Sharlayan / Dravanian ruins**: pale carved stone columns and arches, overgrown.
- **Idyllshire goblin scrap**: riveted mismatched metal plates, pipes, gears (17% `metalIron`), weathered steel placeholder.
- **Gnath hive resin**: dark amber-brown resin walls (Thok ast Thok).
- **Churning Mists**: floating rock, cloud-pale stone, Moghome timber.

#### Abalathia's Spine (10 zones)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 401 | `401_a2f1` | The Sea of Clouds | `etheirys:source` | foliage 39%, cliffRock 33%, stoneWall 19% | 314 | 2 |
| 402 | `402_a2f2` | Azys Lla | `etheirys:source` | stoneWall 52%, cliffRock 36%, foliage 10% | 547 | 1 |
| 436 | `436_a2fa` | The Limitless Blue | `etheirys:source` | stoneWall 59%, cliffRock 29%, foliage 12% | 13 | 0 |
| 437 | `437_a2fb` | Singularity Reactor | `etheirys:source` | stoneWall 100%, cliffRock 0% | 32 | 0 |
| 512 | `512_a2fc` | The Diadem | `etheirys:special` | foliage 45%, cliffRock 43%, stoneWall 6% | 315 | 0 |
| 517 | `517_a2fd` | Containment Bay S1T7 | `etheirys:source` | foliage 71%, stoneWall 22%, cliffRock 4% | 118 | 0 |
| 576 | `576_a2fe` | Containment Bay P1T6 | `etheirys:source` | stoneWall 100% | 50 | 0 |
| 637 | `637_a2fg` | Containment Bay Z1T9 | `etheirys:source` | metalIron 49%, stoneWall 48%, crystalAether 1% | 31 | 0 |
| 656 | `656_a2fh` | The Diadem | `etheirys:special` | cliffRock 42%, foliage 41%, stoneWall 12% | 385 | 0 |
| 901 | `901_a2fx` | The Diadem | `etheirys:special` | foliage 46%, cliffRock 41%, stoneWall 8% | 414 | 0 |

Signature blocks:
- **Sea of Clouds floating island rock**: pale stone with grass caps, cloud-bleached.
- **Vanu Vanu timber, rope and feather decoration**.
- **Azys Lla Allagan alloy**: dark blue-grey metal with hexagonal panel lines and cyan/red glowing seams.
- **Allagan containment glass and energy barriers**.
- **Allagan neurolink panels**: dark panels with circuit-like emissive traces.
- **The Diadem** (`etheirys:special`): sky-island stone, crystal outcrops, clouds.
- Trials: Singularity Reactor and Containment Bay P1T6 are 100% `stoneWall`; they want Allagan alloy floors and glowing nodes.

---

### 3.3 Stormblood (24 zones)

#### Gyr Abania (7 zones)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 612 | `612_g3f1` | The Fringes | `etheirys:source` | stoneWall 75%, terrainDefault 9%, woodTimber 8% | 1181 | 2 |
| 620 | `620_g3f2` | The Peaks | `etheirys:source` | stoneWall 46%, cliffRock 36%, foliage 11% | 1534 | 2 |
| 621 | `621_g3f3` | The Lochs | `etheirys:source` | stoneWall 68%, cliffRock 24%, woodTimber 6% | 816 | 2 |
| 635 | `635_g3t1` | Rhalgr's Reach | `etheirys:source` | stoneWall 76%, woodTimber 11%, lightFixture 5% | 326 | 3 |
| 679 | `679_g3fb` | The Royal Airship Landing | `etheirys:source` | stoneWall 46%, crystalAether 26%, woodTimber 24% | 369 | 0 |
| 719 | `719_g3fa` | Emanation | `etheirys:source` | stoneWall 89%, crystalAether 7%, lightFixture 5% | 58 | 0 |
| 730 | `730_g3fc` | Transparency | `etheirys:source` | crystalAether 94%, snow 4%, stoneWall 1% | 119 | 0 |

Signature blocks:
- **Gyr Abanian red-orange rock** (`rork*` models dominate): layered rust, ochre and red strata.
- **Ala Mhigan sandstone masonry**: warm tan carved stone, lion motifs.
- **Rhalgr's Reach monk stone**: pale carved stone, prayer pillars, braziers.
- **Resistance timber and canvas**: rough timber, canvas tents.
- **Royal Menagerie crystal and pale stone** (The Royal Airship Landing is 26% `crystalAether`).
- Trials: Emanation and Transparency (94% `crystalAether`) want crystal floors.

#### Othard (10 zones)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 353 | `353_e3ff` | Kugane Ohashi | `etheirys:source` | stoneWall 43%, roofTile 22%, foliage 15% | 239 | 0 |
| 613 | `613_e3f1` | The Ruby Sea | `etheirys:source` | stoneWall 49%, foliage 21%, cliffRock 18% | 777 | 2 |
| 614 | `614_e3f2` | Yanxia | `etheirys:source` | cliffRock 39%, foliage 31%, stoneWall 21% | 465 | 2 |
| 622 | `622_e3f3` | The Azim Steppe | `etheirys:source` | stoneWall 47%, cliffRock 29%, foliage 10% | 705 | 3 |
| 674 | `674_e3fa` | The Blessed Treasury | `etheirys:source` | stoneWall 67%, woodTimber 13%, cliffRock 12% | 14 | 0 |
| 746 | `746_e3fb` | The Jade Stoa | `etheirys:source` | foliage 65%, cliffRock 30%, stoneWall 5% | 7 | 0 |
| 761 | `761_e3fc` | The Great Hunt | `etheirys:source` | cliffRock 51%, stoneWall 27%, terrainDefault 12% | 125 | 0 |
| 778 | `778_e3fd` | Castrum Fluminis | `etheirys:source` | foliage 59%, cliffRock 22%, stoneWall 11% | 86 | 0 |
| 810 | `810_e3fe` | Hells' Kier | `etheirys:source` | stoneWall 64%, cliffRock 32%, lightFixture 3% | 117 | 0 |
| 824 | `824_e3fg` | The Wreath of Snakes | `etheirys:source` | foliage 40%, stoneWall 31%, woodTimber 28% | 31 | 0 |

Signature blocks:
- **Ruby Sea coral and pale rock**: pink-red coral, turquoise shallows, pale cliffs.
- **Confederate timber docks and stilt houses**, rope bridges.
- **Yanxian plaster and dark timber**, grey curved roof tiles, stone lanterns.
- **Doman architecture**: dark wood, white plaster, tiled roofs.
- **Azim Steppe stone and felt**: grey steppe stone, felt yurt walls (canvas-like), timber frames.
- **Kugane Ohashi**: long timber-and-stone bridge, red railings.
- Trials: Hells' Kier, The Jade Stoa, Castrum Fluminis want their temple stone, jade and Garlean plating.

#### Hingashi (2 zones)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 628 | `628_e3t1` | Kugane | `etheirys:source` | woodTimber 36%, stoneWall 30%, marbleQuartz 14% | 587 | 9 |
| 629 | `629_e3ti` | Bokairo Inn | `etheirys:source` | marbleQuartz 28%, stoneWall 27%, roofTile 15% | 17 | 0 |

Signature blocks:
- **Kugane white plaster and dark timber** (36% `woodTimber`).
- **Grey-blue kawara roof tiles** (this Hingashi region is 5% `roofTile`, the highest regional share; Kugane Ohashi alone is 22%).
- **Red lacquered gates and railings**.
- **Paper shoji screens** and paper lanterns.
- **Bokairo Inn**: tatami floor mats, wood floors, paper screens.

#### Stormblood unnamed-region zones (5 zones)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 732 | `732_z3fa` | Eureka Anemos | `etheirys:special` | stoneWall 75%, foliage 20%, woodTimber 2% | 671 | 0 |
| 763 | `763_z3fb` | Eureka Pagos | `etheirys:special` | stoneWall 61%, foliage 19%, snow 18% | 236 | 0 |
| 777 | `777_w1fz` | Ultimacy | `etheirys:special` | cliffRock 36%, foliage 35%, stoneWall 18% | 84 | 0 |
| 795 | `795_z3fc` | Eureka Pyros | `etheirys:special` | snow 37%, cliffRock 31%, stoneWall 27% | 208 | 0 |
| 827 | `827_z3fd` | Eureka Hydatos | `etheirys:special` | stoneWall 57%, foliage 19%, woodTimber 7% | 541 | 0 |

Signature blocks:
- **Eureka Anemos**: windswept grass, pale ruins, elemental crystal.
- **Eureka Pagos**: ice and snow over dark rock, frozen ruins.
- **Eureka Pyros**: volcanic rock, ash, glowing lava cracks (the export tags 37% `snow`, likely pale ash).
- **Eureka Hydatos**: flooded ruins, crystal, wet stone.
- **Ultimacy**: pale stone arena, metal accents.

---

### 3.4 Shadowbringers (17 zones)

#### Norvrandt (14 zones)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 354 | `354_n4fa` | The Dancing Plague | `etheirys:first` | stoneWall 35%, foliage 30%, woodTimber 30% | 284 | 0 |
| 813 | `813_n4f1` | Lakeland | `etheirys:first` | foliage 35%, stoneWall 29%, cliffRock 26% | 586 | 2 |
| 814 | `814_n4f2` | Kholusia | `etheirys:first` | stoneWall 26%, cliffRock 24%, foliage 21% | 625 | 3 |
| 815 | `815_n4f3` | Amh Araeng | `etheirys:first` | stoneWall 55%, cliffRock 16%, woodTimber 14% | 568 | 3 |
| 816 | `816_n4f4` | Il Mheg | `etheirys:first` | foliage 52%, marbleQuartz 22%, stoneWall 10% | 302 | 3 |
| 817 | `817_n4f5` | The Rak'tika Greatwood | `etheirys:first` | stoneWall 36%, foliage 28%, cliffRock 26% | 915 | 2 |
| 818 | `818_n4f6` | The Tempest | `etheirys:first` | foliage 59%, stoneWall 31%, cliffRock 5% | 1000 | 2 |
| 819 | `819_n4t1` | The Crystarium | `etheirys:first` | stoneWall 53%, woodTimber 15%, metalIron 12% | 693 | 8 |
| 820 | `820_n4t2` | Eulmore | `etheirys:first` | stoneWall 71%, woodTimber 12%, metalIron 5% | 549 | 5 |
| 843 | `843_n4ti` | The Pendants Personal Suite | `etheirys:first` | stoneWall 45%, woodTimber 31%, foliage 10% | 28 | 0 |
| 846 | `846_n4fb` | The Crown of the Immaculate | `etheirys:first` | stoneWall 67%, foliage 17%, lightFixture 10% | 297 | 0 |
| 847 | `847_n4fc` | The Dying Gasp | `etheirys:first` | stoneWall 100% | 51 | 0 |
| 885 | `885_n4fd` | The Dying Gasp | `etheirys:first` | stoneWall 82%, cliffRock 18% | 49 | 0 |
| 922 | `922_n4ff` | The Seat of Sacrifice | `etheirys:first` | stoneWall 47%, metalIron 25%, foliage 14% | 112 | 0 |

Signature blocks:
- **Lakeland violet crystal trees and pale stone**: lavender crystal growths, purple-tinged rock.
- **Crystarium pale stone and crystal**: white-grey masonry with blue crystal inlays, crystal lamps.
- **Kholusia white chalk cliffs** (`peb*` models) and Eulmore's white-and-gold opulence: polished white stone, gold trim, velvet-coloured carpets.
- **Amh Araeng desert sandstone and ruins**: pale gold sand, sun-bleached ruins, the crystalline wave of frozen Light.
- **Il Mheg fae marble and flowers**: pastel marble, flower fields, castle stone.
- **Rak'tika Greatwood**: mossy Ronkan stone ruins, jungle canopy.
- **The Tempest coral seabed**: colourful coral, pale sand under the sea.
- **Amaurot art-deco obsidian**: near-black polished stone with fine gold linework, tall fluted columns.
- **Amaurot warm gold-lit windows**: tall narrow windows glowing warm gold.
- **Pendants suite interior**: warm wood floors, rugs, panelling.
- Trials: The Dying Gasp (100% and 82% `stoneWall`) wants Amaurot stone; The Seat of Sacrifice (25% `metalIron`) wants pale stone and metal.

#### Gyr Abania, Shadowbringers zone (1 zone)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 897 | `897_n4fe` | Cinder Drift | `etheirys:source` | stoneWall 79%, cliffRock 20%, woodTimber 1% | 86 | 0 |

Signature blocks:
- **Cinder Drift**: shattered rock and rubble (`rub*` models), broken weapons and debris, scorched stone.

#### Thanalan, Shadowbringers zone (1 zone)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 934 | `934_n4fg` | Castrum Marinum Drydocks | `etheirys:source` | stoneWall 80%, cliffRock 11%, woodTimber 9% | 45 | 0 |

Signature blocks:
- **Castrum Marinum Drydocks**: Garlean gunmetal plating, riveted steel, drydock gantries, dark stone.

#### Shadowbringers unnamed-region zone (1 zone)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 950 | `950_n4fh` | G-Savior Deck | `etheirys:special` | stoneWall 100% | 0 | 0 |

Signature blocks:
- **G-Savior Deck**: spacecraft deck plating, dark metal panels, lit consoles (100% `stoneWall`, 26 distinct models).

---

### 3.5 Endwalker (21 zones)

#### Ilsabard (5 zones)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 509 | `509_m5fb` | The Gilded Araya | `etheirys:source` | foliage 53%, stoneWall 37%, woodTimber 7% | 5 | 0 |
| 957 | `957_m5f1` | Thavnair | `etheirys:source` | stoneWall 44%, foliage 30%, cliffRock 22% | 212 | 3 |
| 958 | `958_m5f2` | Garlemald | `etheirys:source` | cliffRock 47%, stoneWall 44%, foliage 5% | 173 | 2 |
| 963 | `963_m5t1` | Radz-at-Han | `etheirys:source` | stoneWall 80%, foliage 15%, woodTimber 2% | 654 | 9 |
| 1095 | `1095_m5fa` | Mount Ordeals | `etheirys:source` | foliage 61%, stoneWall 22%, woodTimber 12% | 35 | 0 |

Signature blocks:
- **Thavnair sandstone and jungle**: warm pale stone, lush tropical foliage.
- **Radz-at-Han jewel tones** (80% `stoneWall`): turquoise, coral and gold painted plaster, patterned tile, domes, brass lamps.
- **Garlemald concrete and steel**: brutalist grey concrete, dark steel, snow drifts, rubble.
- **Ceruleum blue lamps and pipes**: cold blue glow.
- **Mount Ordeals**: pale stone shrines, autumn foliage.
- **The Gilded Araya**: ornate gold-trimmed airship interior.

#### The Northern Empty (4 zones)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 956 | `956_k5f1` | Labyrinthos | `etheirys:source` | stoneWall 50%, foliage 25%, cliffRock 12% | 233 | 3 |
| 962 | `962_k5t1` | Old Sharlayan | `etheirys:source` | stoneWall 73%, woodTimber 13%, foliage 7% | 641 | 7 |
| 990 | `990_k5ti` | Andron | `etheirys:source` | stoneWall 70%, foliage 21%, lightFixture 2% | 51 | 0 |
| 995 | `995_k5fa` | The Mothercrystal | `etheirys:source` | crystalAether 95%, stoneWall 5% | 5 | 0 |

Signature blocks:
- **Sharlayan white marble** (Old Sharlayan 73% `stoneWall`): clean white marble with blue-grey veins.
- **Sharlayan blue roofs and trim**: deep blue painted or tiled surfaces, brass fittings.
- **Sharlayan tall windows** (`win02` is frequent): pale framed glass.
- **Labyrinthos**: underground garden stone, glass conservatory panels, scholar lamps, planters.
- **The Mothercrystal**: pale blue-white glowing crystal (95% `crystalAether`).
- **Andron interior**: wood floors, bookshelves, warm lamps.

#### The Sea of Stars (7 zones)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 959 | `959_u5f1` | Mare Lamentorum | `etheirys:cosmos` | sand 47%, stoneWall 21%, metalIron 8% | 466 | 2 |
| 960 | `960_u5f2` | Ultima Thule | `etheirys:cosmos` | stoneWall 52%, cliffRock 28%, foliage 19% | 252 | 3 |
| 997 | `997_u5fb` | The Final Day | `etheirys:cosmos` | stoneWall 100%, glassWindow 0% | 30 | 0 |
| 1237 | `1237_c1w1` | Sinus Ardorum | `etheirys:cosmos` | sand 35%, foliage 33%, stoneWall 22% | 239 | 0 |
| 1291 | `1291_c1w2` | Phaenna | `etheirys:cosmos` | cliffRock 31%, stoneWall 22%, terrainDefault 22% | 718 | 0 |
| 1310 | `1310_c1w3` | Oizys | `etheirys:cosmos` | cliffRock 51%, stoneWall 23%, foliage 13% | 110 | 0 |
| 1319 | `1319_c1w4` | Auxesia | `etheirys:cosmos` | foliage 62%, stoneWall 14%, cliffRock 12% | 123 | 0 |

Signature blocks:
- **Lunar regolith** (Mare Lamentorum 47% `sand`): pale grey dust with fine grain and small craters.
- **Lunar rock**: grey-blue stone, darker basalt.
- **Bestways Burrow glass and marble**: smooth white marble, clear and pale blue glass domes.
- **Loporrit machinery**: rounded white and brass panels, soft lights.
- **Ultima Thule dark dynamis stone**: near-black stone with faint star-like flecks, broken floating fragments.
- **Stardust paving**: dark surface with subtle glittering points.
- **Sinus Ardorum, Phaenna, Oizys, Auxesia**: cosmic colony ground, alien grasses and vines, pale rock, crates and supply timber.
- **The Final Day**: dark stone arena (100% `stoneWall`).

#### The World Unsundered (1 zone)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 961 | `961_n5f1` | Elpis | `etheirys:cosmos` | foliage 50%, stoneWall 27%, cliffRock 17% | 242 | 3 |

Signature blocks:
- **Elpis white marble**: bright white marble paths, railings and planters.
- **Elpis gold and pale blue trim**.
- **Ethereal flora**: oversized flowers, glowing plants, crystal-leaved trees.
- **Creation benches and concept crystals**.

#### Endwalker Coerthas zone (1 zone)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 968 | `968_r1fz` | Medias Res | `etheirys:source` | stoneWall 90%, foliage 3%, cliffRock 2% | 124 | 0 |

Signature blocks:
- **Medias Res**: ornate pale stone, pillars, hex-pattern floors (90% `stoneWall`).

#### Endwalker unnamed-region zones (3 zones)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 1071 | `1071_z5fa` | Storm's Crown | `etheirys:special` | stoneWall 83%, cliffRock 17%, woodTimber 0% | 31 | 0 |
| 1140 | `1140_z5fb` | The Voidcast Dais | `etheirys:special` | stoneWall 100% | 24 | 0 |
| 1168 | `1168_z5fc` | The Abyssal Fracture | `etheirys:special` | crystalAether 74%, stoneWall 25%, foliage 1% | 42 | 0 |

Signature blocks:
- **Storm's Crown**: broken stone and rubble, storm-grey rock.
- **The Voidcast Dais**: dark void stone, jagged rock (100% `stoneWall`).
- **The Abyssal Fracture**: dark crystal (74% `crystalAether`), void-corrupted stone.

---

### 3.6 Dawntrail (14 zones)

#### Yok Tural (6 zones)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 1185 | `1185_y6t1` | Tuliyollal | `etheirys:source` | stoneWall 59%, cliffRock 15%, foliage 11% | 382 | 8 |
| 1187 | `1187_y6f1` | Urqopacha | `etheirys:source` | stoneWall 37%, foliage 29%, cliffRock 27% | 198 | 2 |
| 1188 | `1188_y6f2` | Kozama'uka | `etheirys:source` | foliage 50%, stoneWall 28%, woodTimber 13% | 592 | 4 |
| 1189 | `1189_y6f3` | Yak T'el | `etheirys:source` | foliage 60%, stoneWall 30%, woodTimber 3% | 731 | 2 |
| 1195 | `1195_y6fa` | Worqor Lar Dor | `etheirys:source` | foliage 50%, cliffRock 45%, stoneWall 5% | 18 | 0 |
| 1205 | `1205_y6ti` | The For'ard Cabins | `etheirys:source` | foliage 39%, stoneWall 28%, cliffRock 22% | 17 | 0 |

Signature blocks:
- **Tuliyollal painted stone and stucco**: warm cream, turquoise, red and yellow painted walls, carved stone.
- **Tuliyollal terracotta and clay roof tiles**, timber balconies, market awnings.
- **Urqopacha mountain stone** (`wal1*` walls): red-brown rock, adobe-like village walls, terraces.
- **Kozama'uka jungle**: dense canopy, reeds, river stone, timber walkways, hanging lamps (`lmp01`).
- **Yak T'el cenote stone**: pale limestone, moss, giant trees, glowing plants.
- **Worqor Lar Dor**: mountain meadow rock and grass.
- **The For'ard Cabins inn**: warm wood interior.

#### Xak Tural (6 zones)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 1186 | `1186_x6t1` | Solution Nine | `etheirys:source` | stoneWall 64%, woodTimber 14%, foliage 12% | 1992 | 8 |
| 1190 | `1190_x6f1` | Shaaloani | `etheirys:source` | foliage 45%, stoneWall 33%, cliffRock 15% | 748 | 3 |
| 1191 | `1191_x6f2` | Heritage Found | `etheirys:source` | stoneWall 68%, woodTimber 15%, foliage 9% | 206 | 3 |
| 1200 | `1200_x6fa` | Summit of Everkeep | `etheirys:source` | stoneWall 96%, woodTimber 4% | 99 | 0 |
| 1270 | `1270_x6fd` | Recollection | `etheirys:source` | stoneWall 74%, lightFixture 20%, sailCloth 6% | 63 | 0 |
| 1300 | `1300_x6ff` | The Windward Wilds | `etheirys:source` | cliffRock 71%, stoneWall 15%, foliage 11% | 101 | 0 |

Signature blocks:
- **Shaaloani red desert rock and scrub**: red sandstone mesas, dry brush, frontier timber.
- **Heritage Found electrope ruins**: dark stone with cyan electrope inlays, glowing lines.
- **Solution Nine electrope and neon alloy** (64% `stoneWall`, 1,992 lights): dark alloy panels with saturated cyan, magenta and violet emissive strips, glass floors, holographic-looking panels.
- **Everkeep dark alloy**: massive dark metal and stone walls (Summit of Everkeep 96% `stoneWall`).
- **Recollection**: pale memory-space stone, lights (20% `lightFixture`).
- **The Windward Wilds**: pale wind-carved rock (71% `cliffRock`), crystal.

#### Unlost World (2 zones)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 1192 | `1192_x6f3` | Living Memory | `etheirys:cosmos` | stoneWall 83%, woodTimber 7%, foliage 7% | 955 | 3 |
| 1295 | `1295_x6fe` | The Ageless Necropolis | `etheirys:cosmos` | stoneWall 99%, lightFixture 1%, roadCobble 0% | 355 | 0 |

Signature blocks:
- **Living Memory golden glass** (83% `stoneWall`): translucent warm gold glass blocks and walls, glowing softly.
- **Living Memory polished pale stone and gold trim**.
- **Meso Terminal panels**: smooth white and gold panels with light lines.
- **The Ageless Necropolis**: pale stone, gold inlay, lights (99% `stoneWall`).

---
## 4. Builder integration hook

The builder already has the two lookup points a custom palette needs:

1. `materialToBlocks(mat, pal, isLimsa, wx, wz)` in `src/export-voxelizer.mjs` maps each of the 20 `MaterialClass` values to vanilla blocks.
2. `getRegionPalette(regionName, dimensionId)` picks the region terrain palette (`REGION_PALETTES`, `DEFAULT_PALETTE`, `SPECIAL_PALETTE`, and `LIMSA_CITY` for zones 128 and 129).

Once custom block IDs exist, the plan is a small override table keyed by **material class + region** (and optionally zone ID or dimension), checked before the vanilla mapping:

```js
// Illustrative only: IDs are placeholders until the asset pack names its blocks.
const CUSTOM_BLOCKS = {
  // [MaterialClass, region or "*"] -> block id
  "metalIron|*":            "etheirys:weathered_steel",        // today: minecraft:iron_block
  "lightFixture|*":         "etheirys:warm_lantern",           // today: minecraft:shroomlight
  "crystalAether|*":        "etheirys:aetheryte_crystal",      // today: sea_lantern / amethyst
  "stoneWall|La Noscea":    "etheirys:lominsan_whitewash",
  "stoneWall|Thanalan":     "etheirys:uldahn_sandstone",
  "stoneWall|Coerthas":     "etheirys:ishgardian_grey_ashlar",
  "marbleQuartz|The Northern Empty": "etheirys:sharlayan_marble",
  "stoneWall|Xak Tural":    "etheirys:electrope_alloy",
  "stoneWall|Unlost World": "etheirys:living_memory_gold_glass",
  "shipHull|*":             "etheirys:weathered_ship_timber",
  "interiorFloor|*":        "etheirys:warm_interior_floor",
};
```

- Lookup order: zone override, then region override, then `*` default, then the current vanilla mapping. With no custom pack installed, worlds build exactly as they do now.
- Walkway bracing is a placement rule rather than a class: plank surfaces tagged as walkways/bridges get steel strap blocks or a braced-plank block along edges and joints, instead of solid metal.
- Clean vs. extracted: the override can carry both IDs, and the builder picks the clean variant for hand-built and salvaged structures (ships, walkways, old masonry) and the extracted variant where the source is industrial (Garlean plating, quarried blocks), if the asset pack provides both.
- Lights: `lightToBlock()` can map warm lights to lit redstone lamps or custom lanterns and torches, and cool lights to crystal or ceruleum lamps, replacing shroomlight and glowstone.
- Bedrock custom blocks need a behavior/resource pack in the `.mcworld`; Java needs the mod or resource pack. The IDs should match across both so the same palette table works for crossplay.

---

## 5. First citizen hub and core systems (answering Claude)

**First citizen hub: Limsa Lominsa.** Start with **Limsa Lominsa Upper Decks (128)** and **Lower Decks (129)**, plus **Middle La Noscea (134)** as the surrounding countryside. The interiors that belong to that hub are the **Mizzenmast Inn (177)**, which holds the Drowning Wench, and the **Maelstrom Barracks (536)**; the Rogue's Guild and Fisherman's Guild are inside the Limsa decks. Limsa is the most-walked and most-reviewed part of the world so far, and it exercises almost every shared material: whitewashed masonry, limestone sea stacks, plank-and-steel walkways, ships, docks, lanterns and warm interiors.

**Core systems the world side needs:**

- **Aetheryte, zone-line and cross-dimension travel:** 190 aetherytes across 64 zones, zone-line portals between zones, and gateways between the four dimensions (`etheirys:source`, `etheirys:first`, `etheirys:special`, `etheirys:cosmos`).
- **Full 1:1 vertical height with no skybox ceiling:** custom dimensions spanning -512..512, true vertical scale kept even if Bedrock achievements are lost, and FFXIV skyboxes stripped so flight to the Moon works.
- **Maritime, dock and ship support:** deep oceans (about 40 blocks to the seabed), docks at different heights (the Fisherman's Guild dock sits lower, the Rhotano Sea a few yalms below it), ships as structures, and later boats and ships as travel.
- **Regional resource and work-based crafting:** tie Claude's value-conserving, work-based crafting and clean-vs-extracted goods to regional resources, for example Copperbell ore in Western Thanalan, Lominsan limestone, salvage and ship timber, Thanalan sandstone and brass, Shroud timber, Coerthas stone, and Garlean steel and ceruleum.
- **Lighting:** placed from the 48,337 exported light sources, using redstone lamps, torches and lanterns rather than shroomlights.
- **Citizens and housing:** housing wards already in the atlas (Mist, The Lavender Beds, The Goblet, Shirogane, Empyreum) are natural later homes for citizens.

---

## 6. Coverage check

| Expansion | Zones |
|---|---:|
| A Realm Reborn | 51 |
| Heavensward | 21 |
| Stormblood | 24 |
| Shadowbringers | 17 |
| Endwalker | 21 |
| Dawntrail | 14 |
| **Total** | **148** |

Every zone in `atlas_layout.json` appears exactly once in section 3, matched to the material audit by territory ID (10 export folders use a different suffix than the atlas folder name, such as `136_s1h1` vs `136_s1h1_test`; the IDs agree).
