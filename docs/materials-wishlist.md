# World Asset, Lighting, Megastructure and Systems Specification

A catalog of the blocks, textures, lighting fixtures, megastructure materials and core systems the world build needs beyond what vanilla Minecraft and Create 6 provide. It is written for the systems/modpack side and for texture generation (Draw Things), and it uses **neutral architectural and biome labels** throughout the main body. The exact mapping from these labels to our 148 exported zones lives in the [Builder Mapping Appendix](#builder-mapping-appendix-internal) at the bottom, which is for our own builder only.

Scope: every realm, biome and landmark megastructure in the full world, not one starting city. Players choose where they begin, so every region needs its own complete material set from day one.

---

## 1. How to read this catalog

- **Asset** = a block, slab, stair, wall, pane, fixture or decorative piece, plus its texture set.
- **Draw Things notes** describe palette, surface finish, weathering and emission so textures can be generated consistently.
- **Clean / extracted** provenance is purely economic/systems-level (section 3)—no duplicate texture variants are needed.
- **Stand-ins**: until a custom asset exists, the builder paints a vanilla placeholder (section 11). Vanilla redstone lamps, torches and lanterns remain valid stand-ins and accents. **Shroomlights are not used.**
- Suggested IDs use a neutral namespace such as `world:` or the modpack's own namespace. Final IDs are up to the modpack; the builder maps them on our side.

### Current export signal (why the catalog is broad)

Across the 148 exported zones, 45.1% of placed structures are tagged with the exporter's generic masonry fallback, and 39 zones are above 70% fallback, including several cities and most arena-style zones. One fallback currently stands in for dozens of distinct masonries, which is why each biome and architectural style below gets its own stone, timber, metal, glass and roof set.

---

## 2. Delivery format for assets

| Item | Request |
|---|---|
| Block shapes | Full block plus slab, stairs and wall where the material is masonry, timber or metal; pane for glass; thin plate for panels |
| Texture size | Consistent base resolution across the set (16x16 minimum, higher if the pack standard allows), tileable |
| Variants | Weathered and pristine where the style calls for it; lit and unlit for fixtures (no separate clean/extracted textures needed) |
| Emission | Emissive map or a separate lit texture for crystals, lamps, neon, glow-windows and conduits |
| Transparency | Alpha for glass, grates, nets, foliage cards and phantom stone |
| Naming | Neutral descriptive names (`brass_clockwork_plate`, `void_masonry_bruised`), no setting-specific proper nouns |
| Pairing | Matching Java (`pack_format` 34 for NeoForge 1.21.1) and Bedrock resource pack entries with the same IDs, for crossplay |

### Provisional rendering & intentional fallback

The initial world state is already established—civilizations, cities, guilds, and civic institutions are **physically built** in the exported world (with the wilds stretching beyond for natural modded terrain, player claims, and optional random teleports at character creation).

While custom regional Draw Things packs stream in on demand, every hub renders **provisionally** using intentional vanilla placeholders mapped by our builder (for example: diorite/calcite for coastal limestone, iron blocks for weathered steel, oak/spruce planks for maritime timber, redstone lamps and torches for fixtures) rather than untextured/missing blocks. As each custom block ID lands, the builder swaps its placeholder cleanly via the override hook in section 11—so every starting region is immediately playable on day one and upgrades visually as its regional pack arrives.

---

## 3. Clean vs. extracted goods (provenance, not textures)

Clean and extracted are **purely economic and provenance-based**, not separate visual textures—a clean material and an extracted one look the same, so Draw Things does **not** need duplicate texture variants for them.

- **Clean (non-extractive):** sourced through non-violent, non-block-breaking methods—such as respawning gathering nodes, sanctioned guild harvesting or hunts/bounties, or legitimate trade with guilds, concerns, and traders (examples are illustrative, not exhaustive).
- **Extracted:** obtained through raw block-breaking, strip mining, poaching, or mob farming.
- **Regional authentication & trade:** how sourcing is checked depends on each culture's own social structures and local authentication authorities (such as customs offices, guild assayers, market stewards, elders, or local clerks). Civilized markets may require provenance approval to trade legitimately within their walls—pushing uncertified/extracted goods toward fences or unregulated channels—while other places may not care how goods were obtained.

---

## 4. Shared structural, maritime and interior materials

| Asset | Draw Things notes |
|---|---|
| **Plank walkway with steel strap bracing** | Walkways are **mostly planks braced by metal**, not solid metal slabs. Weathered planks with dark steel straps, bolts and brackets at joints and edges. Iron blocks are only a placeholder for steel, because iron is a different shade. |
| Weathered steel | Cool grey, slightly blue-dark, rust streaks, worn edges; plates, straps, brackets, railings |
| Steel grate / grating | See-through floor, drain and catwalk texture |
| Weathered ship timber | Tarred dark brown hull planks, salt-bleached edges, caulked seams |
| Ship deck planking | Scrubbed lighter timber, parallel seams, pitch lines |
| Coiled rope and rigging | Hemp rope coil, rope-wrapped posts, thin rigging lines |
| Canvas sailcloth | Off-white woven canvas, seams, patches; dyed variants for banners and awnings |
| Fishing net / cargo net | Rope mesh, alpha cut-out |
| Warm interior wood floor | Worn boards, darker near walls |
| Wood wainscot / panelling | Lower-wall panelling for inns, guild halls, offices |
| Plaster interior wall | Warm off-white plaster over stone |
| Stone tile interior floor | Worn flagstone, polished variants for civic halls |
| Stained and leaded glass | Lead cames, coloured panes; palette per architectural style |
| Crate, barrel, sack, chest | Harbour and market clutter, regional wood tones |
| Scaffolding timber and lashings | Construction and repair sites |
| Bridge stone and arch blocks | Dressed voussoirs, keystones, worn parapets |

---

## 5. Custom lighting fixtures by architectural style

Custom fixtures are modeled on the lighting found in each architectural style. Vanilla redstone lamps, torches and lanterns stay available as stand-ins and accents; shroomlights are not used. Each fixture wants a lit texture with emission, and an unlit state where the block type allows it.

| Fixture | Style / where | Draw Things notes |
|---|---|---|
| Maritime brass lantern | Coastal ports, ships, docks, harbours | Brass cage, warm amber glass, salt patina, soot at the top; hanging and post versions |
| Iron wall sconce | Interiors, guild halls, corridors, barracks | Blackened iron bracket, candle or small oil lamp |
| Gothic candelabra and iron chandelier | Alpine gothic cities, cathedrals, manors | Dark wrought iron, candle clusters, wax drips, warm flame |
| Gothic streetlamp | Alpine gothic streets and bridges | Tall dark iron post, pointed glass lamp head |
| Crystal / ether lamp | Crystal cities, crystal-lit caverns, scholar districts | Pale blue-white crystal in a slim metal or stone mount; cool glow |
| Arcane floating orb | Arcane academies, ancient gardens, ritual sites | Suspended translucent orb with inner swirl, soft coloured glow, faint halo |
| Industrial steam-lamp | Industrial districts, imperial fortresses, factories | Riveted iron housing, caged glass, faint steam vent, cold or amber light |
| Clockwork brass floodlight | Clockwork fortress, brass machinery halls | Burnished brass housing, lens rings, warm golden beam glass |
| Neon / electro-strip panel | Neon megacity, electro-alloy ruins | Dark alloy frame, saturated cyan, magenta and violet emissive strips |
| Obsidian art-deco glow-window | Submerged art-deco towers | Tall narrow window, warm gold glow, thin gold line trim in near-black stone |
| Abyssal / void brazier | Abyssal and corrupted-void realms | Rusted iron cage bowl, sickly violet or green flame |
| Ancient marble brazier | Ancient marble gardens, temples, ruins | White marble pedestal bowl, warm flame, gold trim |
| Eastern paper lantern | Eastern port cities, inns, gardens, festivals | Warm paper with inked bands, bamboo or wood frame, soft glow |
| Stone lantern | Eastern gardens, temple paths | Carved grey stone, small warm window |
| Mesoamerican gold / fire brazier | Tropical stepped-temple cities, jungle ruins | Carved stone bowl with gold inlay, open fire |
| Desert brass lamp and oil lamp | Desert cities, bazaars | Pierced brass, coloured glass, warm glow |
| Forest hanging lantern | Forest towns, tree-built halls | Carved pale wood or brass, hung from branches or beams |
| Cold-blue fuel lamp | Imperial industrial sites, frozen imperial ruins | Cold blue flame behind glass, dark metal housing |
| Lunar soft-light panel | Lunar colony, observatory | Rounded white panel, diffuse pale light |
| Stardust ember light | Deep-space void realm | Dim points of dying-star light embedded in dark stone |
| Brazier / fire bowl (generic) | Camps, temples, barracks | Iron or stone bowl, flame; torch stand-in |
| Campfire and torch post | Wilderness, roads | Regional post material |

---

## 6. Crystal, waypoint and magical materials

| Asset | Draw Things notes |
|---|---|
| Waypoint crystal (blue) | Deep blue translucent crystal, lighter glowing core, emissive; large and small versions |
| Waypoint base / plinth | Carved stone or metal base with inlay ring |
| Local transit shard | Small blue crystal on a post or wall mount |
| Aspected crystal, fire / ice / wind / earth / lightning / water | Colour per aspect, internal glow, faceted |
| Corrupted crystal | Jagged blue-violet or crimson clusters erupting from rock |
| Light-aspected crystal | Lavender and pale violet, soft inner glow |
| Ancient-tech glowing node | Dark alloy frame with cyan or red emissive lines |
| Arcane rune stone | Carved stone with faintly glowing glyph lines |
| Magical glass / ward pane | Translucent tinted pane with faint pattern |

---
## 7. Realm and biome catalog

Each entry lists the terrain, masonry, timber, metal, glass, roof and detail assets that realm needs, with Draw Things notes. Lighting fixtures refer to section 5.

### 7.1 Coastal limestone and maritime timber

- **Limestone sea-stack stone**: pale cream-grey, chalky, salt-streaked, horizontal weathering bands.
- **Whitewashed masonry**: warm white lime render over stone, chipped to show grey stone beneath; arches, bridges, towers.
- **Whitewash with blue-green painted trim**: painted bands, roof edges.
- **Harbour stone paving**: pale worn slabs, wet and darker near water.
- **Maritime timber**: plank walkways with steel strap bracing, docks, piers, weathered ship timber, deck planking.
- **Rope, rigging, sailcloth, nets**.
- **Warm interior wood**: floors, wainscot, beams for inns, guild halls and barracks.
- **Coastal countryside**: ochre and cream rock, dry grass, palms, coastal scrub, timber farm fences, hide-and-timber tribal huts.
- **Coastal housing ward**: plaster-and-timber cottages, terracotta roof tiles, hedges.
- **Lighting**: maritime brass lanterns, iron sconces.

### 7.2 Arid desert sandstone and oasis plaster

- **Desert sandstone ashlar**: warm golden-tan cut stone, sun-bleached, carved borders.
- **Brass and gold trim**: warm brass, not yellow gold blocks; lamps, railings, domes.
- **Painted plaster and tile**: cream and ochre plaster, patterned floor tile, mosaic bands.
- **Striped awning cloth**: bazaar awnings.
- **Banded desert rock and cracked dry earth**, red rock variants.
- **Carnival / pleasure-dome set**: lacquered panels, gilt trim, carnival lights, polished floors.
- **Imperial gunmetal plating**: dark panels with red accents and rivets, at desert imperial fortresses.
- **Desert housing ward**: sandstone villas, stucco, clay roof tiles.
- **Lighting**: desert brass lamps, oil lamps, braziers.

### 7.3 Dense forest, weathered bark and stone ruins

- **Living-wood architecture**: pale carved timber grown into curves, leaf and vine motifs.
- **Weathered bark and timber framing**, shingled and thatched roofs.
- **Mossy grey stone**: damp stone with moss in joints, walls, bridges, ruins.
- **Forest floor**: leaf litter, moss, ferns; flagstone paths.
- **Ancient forest ruin stone**: carved, root-wrapped, mossy.
- **Forest housing ward**: timber cottages, hedges, flower beds.
- **Lighting**: forest hanging lanterns, warm lanterns on posts.

### 7.4 Alpine gothic granite, slate and snow

- **Snow-dusted grey highland stone and granite**.
- **Gothic grey ashlar**: cold grey cut stone, pointed arches, tracery, gargoyles, finials.
- **Gothic stained glass**: deep blue and red leaded windows.
- **Dark slate roofs**, snow-covered variant.
- **Wrought iron**: railings, gates, lamp brackets.
- **Dark timber fencing and framing**.
- **Restoration set**: fresh-cut pale stone, timber scaffolding, new lumber.
- **Alpine housing ward**: stone townhouses, snowy gardens.
- **Lighting**: gothic candelabras, chandeliers, gothic streetlamps.

### 7.5 Crystallized blight basin

- **Crystallized grey rock**: dull grey stone fused with blue-violet crystal.
- **Corrupted crystal clusters**: jagged, faintly glowing.
- **Frontier masonry and timber**: rough stone, scaffolds, ramps.
- **Ancient-tech alloy accents** near the crystalline spire (section 8.1).
- **Lighting**: crystal / ether lamps.

### 7.6 Highland ruins and mountain valleys

- **Highland rock**: grey-brown weathered rock, sparse grass.
- **Ancient carved stone ruins**: pale columns and arches, overgrown.
- **Scrap-built metal**: riveted mismatched plates, pipes, gears.
- **Resin hive walls**: dark amber-brown resin.
- **Floating mountain isles**: pale rock, cloud-bleached stone, small timber homes.
- **Lighting**: braziers, iron sconces.

### 7.7 Sky islands and floating rock

- **Floating island rock**: pale stone with grass caps, cloud-bleached undersides.
- **Tribal timber, rope and feather decoration**.
- **Cloud-sea stone platforms and bridges**.
- **Sky-island crystal outcrops**.
- **Lighting**: crystal lamps, braziers.

### 7.8 Red rock canyons and highland masonry

- **Layered red-orange rock**: rust, ochre and red strata.
- **Carved highland sandstone masonry**: warm tan, carved motifs.
- **Monastery stone**: pale carved stone, prayer pillars.
- **Resistance timber and canvas**: rough timber, canvas tents.
- **Crystal palace stone**: pale stone with crystal inlay.
- **Lighting**: braziers, iron lamps.

### 7.9 Eastern cedar, tiled roofs, lacquer and bamboo

- **White plaster panels in dark timber frames**.
- **Grey-blue curved roof tiles**.
- **Red lacquered gates, railings and pillars**.
- **Cedar and dark wood**, bamboo fencing, cherry wood.
- **Paper shoji screens**, tatami floor mats.
- **Coral coast**: pink-red coral, turquoise shallows, pale cliffs, stilt houses, timber docks, rope bridges.
- **River highlands**: plaster and dark timber villages, stone lanterns.
- **Steppe**: grey steppe stone, felt yurt walls, timber frames.
- **Long stone-and-timber bridge** with red railings.
- **Eastern housing ward**: plaster-and-timber houses, gardens, stone lanterns.
- **Lighting**: eastern paper lanterns, stone lanterns.

### 7.10 Elemental isles

- **Windswept grass isle**: pale ruins, elemental crystal.
- **Frozen isle**: ice and snow over dark rock, frozen ruins.
- **Volcanic isle**: basalt, ash, glowing lava cracks.
- **Flooded isle**: wet stone, flooded ruins, crystal.
- **Lighting**: elemental crystal glow, braziers.

### 7.11 Tropical coast, jungle and stepped-temple stone

- **Painted stone and stucco**: warm cream, turquoise, red and yellow painted walls, carved stone.
- **Terracotta and clay roof tiles**, timber balconies, market awnings.
- **Mountain village stone**: red-brown rock, adobe-like walls, terraces.
- **Jungle**: dense canopy, reeds, river stone, timber walkways.
- **Cenote limestone**: pale limestone, moss, giant trees, glowing plants.
- **Stepped-temple stone**: carved blocks, stair terraces, jade and gold inlay.
- **Lighting**: mesoamerican gold / fire braziers, hanging lamps.

### 7.12 Red desert frontier and electro-alloy ruins

- **Red sandstone mesas**, dry brush, frontier timber.
- **Electro-alloy ruins**: dark stone with cyan conductive inlays, glowing lines.
- **Wind-carved pale rock**, crystal.
- **Lighting**: neon / electro-strip panels, frontier lanterns.

### 7.13 Northern jungle and jewel-toned city

- **Warm pale sandstone**, lush tropical foliage.
- **Jewel-toned painted plaster**: turquoise, coral and gold, patterned tile, domes.
- **Lighting**: brass lamps, hanging lanterns.

### 7.14 Frozen imperial ruins and industrial concrete

- **Brutalist grey concrete**, dark steel, snow drifts, rubble.
- **Riveted steel plating**, pipes, gantries.
- **Lighting**: cold-blue fuel lamps, industrial steam-lamps.

### 7.15 Scholar marble city and underground gardens

- **Clean white marble** with blue-grey veins.
- **Deep blue roofs and trim**, brass fittings.
- **Tall pale-framed windows**.
- **Underground garden stone**, glass conservatory panels, planters.
- **Massive pale blue-white crystal**.
- **Lighting**: crystal / ether lamps, scholar lamps.

### 7.16 Ancient marble garden realm

- **Bright white marble** paths, railings, planters.
- **Gold and pale blue trim**.
- **Ethereal flora**: oversized flowers, glowing plants, crystal-leaved trees.
- **Creation benches and concept crystals**.
- **Lighting**: ancient marble braziers, arcane floating orbs.

### 7.17 Lunar regolith and observatory glass

- **Pale moon-dust regolith**: fine grain, small craters.
- **Crater basalt**: grey-blue stone, darker basalt.
- **Crisp alabaster observatory masonry**: smooth white marble.
- **Panoramic dome glass**: clear and pale blue glass.
- **Rounded lunar machinery**: white and brass panels.
- **Cosmic colony ground**: alien grasses and vines, pale rock, supply crates and timber.
- **Lighting**: lunar soft-light panels.

### 7.18 Deep-space, nebula and stardust void

- **Dark iridescent void-basalt**: near-black with oil-slick colour shifts.
- **Stardust-veined slate**: dark slate with fine glittering veins.
- **Shattered crystalline-memory glass**: broken translucent shards with faint inner images or colour.
- **Translucent phantom-architecture stone**: semi-transparent pale stone, fading edges.
- **Dying-star emissives**: dim warm and cool points of light embedded in dark surfaces.
- **Broken floating fragments** and dark stone arenas.
- **Lighting**: stardust ember lights.

### 7.19 Light-flooded, bleached and crystalline realms

- **Bleached chalk-stone**: white chalk cliffs, pale pebbles.
- **Iridescent prism-crystal**: rainbow-sheened crystal, violet crystal trees, purple-tinged rock.
- **Pale crystal-city masonry**: white-grey stone with blue crystal inlays.
- **White-and-gold opulence**: polished white stone, gold trim, rich carpets.
- **Ornate sandstone domes**: pale gold sandstone, domed roofs, carved arches.
- **Sun-bleached desert ruins**, crystalline frozen-light formations.
- **Lighting**: crystal / ether lamps.

### 7.20 Faerie glade

- **Lush fae-wood**: pale twisting wood, moss, flowers.
- **Pastel marble**: pink, lilac and mint marble.
- **Fae stained glass**: soft pastel leaded glass.
- **Flower-field ground cover**, castle stone.
- **Lighting**: arcane floating orbs, crystal lamps.

### 7.21 Jungle ruins and submerged art-deco obsidian

- **Mossy carved jungle ruin stone**.
- **Deep-sea coral seabed**: colourful coral, pale sand.
- **Deep-sea dark art-deco basalt / obsidian**: near-black polished stone, fine gold linework, tall fluted columns.
- **Warm gold-lit tower windows**: tall narrow windows glowing warm gold.
- **Lighting**: obsidian art-deco glow-windows.

### 7.22 Abyssal, corrupted-aether and dark-gothic void realm

This realm is planned in the world atlas but is **not yet among the 148 exported zones**, so its assets are specified ahead of export.

- **Charred obsidian crust**: black, cracked, ash-dulled.
- **Crimson and violet corrupted-crystal veins**.
- **Bruised-purple void-masonry**: dark purple-grey stone, cracked.
- **Rusted iron-cage stonework**: stone bound in rusted iron bars and cages.
- **Abyssal gothic arches**: dark pointed arches, broken spires.
- **Lighting**: abyssal / void braziers with sickly glow.

### 7.23 Volcanic basalt and obsidian

- **Basalt columns**, dark volcanic rock.
- **Obsidian**: glassy black, sharp edges.
- **Ash ground**, glowing lava cracks, cooled lava crust.
- **Lighting**: braziers, lava glow.

### 7.24 Arena, trial and interior sets

Arena-style zones are mostly tagged with the generic fallback, so they need explicit sets: ship-deck arenas (deck planking, rigging), rock arenas, crystal floors, ancient-tech alloy floors, spacecraft deck plating, dark stone arenas, and ornate pale stone halls. Interiors (inns, guild halls, barracks, suites) need warm wood floors, panelling, rugs, plaster walls and interior fixtures.

---
## 8. Monumental megastructures and landmarks

Each megastructure gets its own material set so it reads as a distinct landmark rather than a recoloured region.

### 8.1 Crystalline Spire / Ancient Tech Tower

- **Towering faceted crystal blocks**: iridescent cyan and white, large facets, internal glow.
- **Gilded ancient-tech panelling**: gold-trimmed panels with engraved lines.
- **Glowing circuit-stone**: stone with emissive circuit traces.
- **Inlaid royal marble**: polished marble with gold and blue inlay.
- **Crystal stair and bridge pieces**, crystal archways.
- **Lighting**: crystal / ether lamps, glowing nodes.

### 8.2 Rusted Sky-Galleon / Floating Stone-Ark

- **Weathered dark-iron hull plating**: rusted, pitted, riveted.
- **Ancient mossy coffin-stone**: grey stone, moss, carved lids and reliefs.
- **Corroded bronze filigree**: green-patina bronze scrollwork.
- **Tattered sky-sailcloth**: torn, faded canvas.
- **Eerie lantern glass**: green and violet glowing glass.
- **Chains, anchors, hull ribs**.
- **Lighting**: eerie green/violet lanterns, void braziers.

### 8.3 Brass Clockwork Colossus / Steampunk Fortress

- **Burnished brass plating**: warm brass, polished faces, tarnished recesses.
- **Interlocking clockwork gear-blocks**: exposed gears, teeth, axles.
- **Copper steam-pipes**: copper with verdigris, valves.
- **Riveted bronze girders**.
- **Warm golden chronometer glass**: amber-gold glass with dial markings.
- **White-stone cathedral framing**: pale stone arches and buttresses around the machinery.
- **Lighting**: clockwork brass floodlights, warm golden glass.

### 8.4 Ancient Orbital / Hex-Alloy Ruins

- **Matte dark hex-alloy**: dark blue-grey metal, hexagonal panel lines.
- **Glowing cyan and amber neurolink conduits**.
- **Containment glass** and energy barrier panes.
- **Holographic / data-node blocks**: translucent glowing panels.
- **Floating rock and crystal outcrops** around the ruins.
- **Lighting**: ancient-tech glowing nodes.

### 8.5 Electro-Alloy Neon Megacity and Golden-Glass Memory Plaza

- **Brushed dark cyber-alloy**: dark brushed metal, panel seams.
- **Neon purple and cyan trim**.
- **Electro-conduit glass**: glass with glowing conductive lines.
- **Gilded glass**: translucent warm gold glass, softly glowing.
- **Luminous marble**: pale marble with soft inner light.
- **Dark alloy fortress walls**, glass floors, smooth white-and-gold terminal panels.
- **Lighting**: neon / electro-strip panels.

### 8.6 Lunar Regolith and Observatory

- **Pale moon-dust regolith**, crater basalt.
- **Crisp alabaster observatory masonry**.
- **Panoramic dome glass**.
- **Lighting**: lunar soft-light panels.

### 8.7 Other landmarks worth distinct sets

- **Imperial fortress gates and drydocks**: gunmetal plating, riveted steel, gantries, cold blue lamps.
- **Carnival pleasure dome**: lacquer, gilt, carnival lights.
- **Giant stone bridge**: massive bridge stone, banners, statues.
- **Crystal palace**: pale stone, crystal floors and walls.
- **Submerged art-deco towers**: dark art-deco obsidian, gold-lit windows.
- **Spacecraft deck**: deck plating, dark metal panels, lit consoles.

### Sky, atmosphere and high-altitude blocks

Because custom dimensions span the full `-512..512` vertical range with skyboxes stripped (allowing airship transit and flight all the way into upper atmosphere and space), the asset set also needs lightweight sky and atmosphere blocks for high-altitude transition layers, floating islands, and multi-dimension skies:

| Asset | Draw Things notes |
|---|---|
| Soft cloud / cumulus block | Translucent/alpha fluffy white-grey cloud volume, seamless, non-solid feel for high-altitude cloud decks |
| Horizon mist / sea-fog block | Faint translucent pale-blue/white mist for coastal valleys, waterfalls, and deep-sea drop-offs |
| Upper-atmosphere haze / stratocumulus | Thin pale-indigo translucent wisp layer for climbing from sky toward space |
| Starfield / deep-space dust veil | Subtle translucent dark-indigo with pinprick starlight/nebula glow for orbital and cosmic zones |
| Iridescent aurora / aether-stream ribbon | Softly glowing translucent cyan/violet/gold curtain for high skies, crystalline realms, and magical peaks |
| Flood-light haze / bleached sky-mist | Warm luminous pale-gold/white translucent veil for light-flooded realms |
| Void-miasma / abyssal fog | Dark bruised-purple/charcoal translucent drift for abyssal void realms |

---

## 9. Core systems

- **Martial systems**: weapons, armour, combat skills and training spaces (arenas, barracks, guild halls).
- **Magickal systems**: spellcasting, crystals, wards, arcane materials and magical lighting.
- **Trade systems**: markets, merchants, regional provenance authentication fitting each culture's social structures, legitimate trade vs. fences/unregulated channels for extracted goods, regional goods.
- **Gathering systems**: mining, logging, harvesting and fishing, tied to regional resources, with work and energy costs conserved.
- **Multi-dimension and waypoint travel**: waypoint crystals, local transit shards, zone passages and gateways between realms and dimensions.
- **Ships, airships and mounted travel networks**: ocean-going ships moving between ports and docks at different heights across deep oceans; airships flying from airship landing to airship landing; and mounted waypoint travel networks carrying players along regional routes.
- **Full vertical height without a skybox ceiling**: custom dimensions spanning -512..512, true 1:1 vertical scale, skyboxes stripped so airship travel and flight into space are possible.
- **Player-selected starting hubs**: a character-creation flow at the very start places each player in the region or dimension they choose, so they can pursue whatever stories they want: coastal, alpine, desert, forest, eastern, tropical, crystalline, void, cosmic and more. Every realm therefore needs its full material, lighting and interior set, not just one city.
- **Lighting placement**: fixtures placed from the exported light sources (48,337 across the exported zones), choosing style by region and warm vs. cool by light colour.
- **Housing**: housing wards in several regions are natural later homes.

---

## 10. Asset priority suggestion

1. Shared structural, maritime and interior set.
2. Custom lighting fixtures for every style in section 5.
3. Crystal and waypoint set.
4. Realm sets for every starting choice in section 7, including the planned abyssal void realm.
5. Megastructure sets in section 8.
6. Arena and interior detail sets.

---

## 11. Builder integration hook (internal)

The builder already has the two lookup points a custom palette needs:

1. `materialToBlocks(...)` in `src/export-voxelizer.mjs` maps each of the 20 exporter material classes to vanilla blocks.
2. `getRegionPalette(regionName, dimensionId)` picks the region terrain palette (`REGION_PALETTES`, `DEFAULT_PALETTE`, `SPECIAL_PALETTE`, and the coastal city palette for two city zones).

| # | Material class | Current vanilla placeholder | Target custom asset family |
|---:|---|---|---|
| 0 | `empty` | air | |
| 1 | `terrainDefault` | region palette terrain | biome soils and ground covers (section 7) |
| 2 | `cliffRock` | region cliff list | biome cliff stone |
| 3 | `sand` | sand / sandstone | desert sands, lunar regolith |
| 4 | `snow` | snow block / packed ice | snow, ice, ash |
| 5 | `water` | water | |
| 6 | `lava` | lava / magma | |
| 7 | `stoneWall` | region structure + stone bricks + cobblestone | per-style masonry (largest gap) |
| 8 | `marbleQuartz` | smooth quartz / quartz / calcite | whitewash, marble, plaster |
| 9 | `woodTimber` | spruce / oak planks | regional timbers |
| 10 | `shipHull` | dark oak / spruce planks | weathered ship timber, hull plating |
| 11 | `sailCloth` | white wool | canvas, sails, awnings, felt |
| 12 | `roofTile` | prismarine, brick or deepslate bricks | regional roof tiles, slate, thatch |
| 13 | `metalIron` | iron block / deepslate bricks | weathered steel, brass, bronze, hex-alloy, cyber-alloy |
| 14 | `glassWindow` | glass | stained, leaded, coloured, glowing glass |
| 15 | `foliage` | oak leaves / oak log | regional trees and plants |
| 16 | `crystalAether` | sea lantern / amethyst | waypoint and aspected crystal |
| 17 | `interiorFloor` | oak / spruce planks (+ polished andesite) | warm interior floors, tile, tatami |
| 18 | `roadCobble` | cobblestone / stone bricks / andesite | paved streets per city |
| 19 | `lightFixture` | lit redstone lamp | custom fixtures (section 5); redstone lamps, torches, lanterns as stand-ins |

Once custom block IDs exist, a small override table keyed by **material class + region or style** (optionally zone ID, dimension or megastructure tag) is checked before the vanilla mapping:

```js
// Illustrative only: IDs are placeholders until the asset pack names its blocks.
const CUSTOM_BLOCKS = {
  "metalIron|*":                 "world:weathered_steel",
  "lightFixture|*":              "world:iron_wall_sconce",
  "lightFixture|coastal":        "world:maritime_brass_lantern",
  "lightFixture|alpine_gothic":  "world:gothic_streetlamp",
  "lightFixture|eastern":        "world:eastern_paper_lantern",
  "lightFixture|neon_megacity":  "world:neon_strip_panel",
  "crystalAether|*":             "world:waypoint_crystal",
  "stoneWall|coastal":           "world:whitewashed_masonry",
  "stoneWall|alpine_gothic":     "world:gothic_grey_ashlar",
  "stoneWall|stardust_void":     "world:void_basalt_iridescent",
  "stoneWall|abyssal_void":      "world:void_masonry_bruised",
  "shipHull|*":                  "world:weathered_ship_timber",
  "interiorFloor|*":             "world:warm_interior_floor",
};
```

- Lookup order: zone or megastructure override, then region/style override, then `*` default, then the current vanilla mapping. Without the custom pack, worlds build exactly as now.
- Walkway bracing is a placement rule: plank walkways and bridges get braced-plank or steel strap pieces along edges and joints, not solid metal. The builder currently applies this to uncovered, elevated wooden walkways in every region and to named Limsa bridge models, using iron blocks at edge joints as steel placeholders.
- Clean vs. extracted: handled by item/provenance metadata in the economy system rather than separate world-placement block textures.
- Lights: `lightToBlock()` currently uses lit redstone lamps for strong warm lights and torches for smaller warm lights (lit redstone lamps when a torch has no floor support). It can later map each exported light to the regional fixture.
- The mapping from neutral style labels to zones and regions is in the appendix.

---

## Builder Mapping Appendix (internal)

This appendix is for our own builder. It maps the neutral labels in the main catalog to the 148 exported zones in `etheirys-atlas-data/data/atlas_layout.json`, with the material audit of the current expansion exports. Territory IDs, export folders, place names, regions, expansions and dimensions are kept exactly as exported.

Notes:

- The abyssal void realm (the Thirteenth, `etheirys:thirteenth` in `dimensions.json`) is planned and reached by gateways in `gateways.json`, but none of the 148 exported zones belongs to it yet.
- The Crystalline Spire (Crystal Tower) stands inside Mor Dhona (156). The Rusted Sky-Galleon (Void Ark) and the Brass Clockwork Colossus (Alexander) are landmark instances that are not separate zones in the 148-zone atlas; their asset sets are specified so they can be built when their geometry is available.
- Ten export folders use a different suffix than the atlas folder name (for example `136_s1h1` vs `136_s1h1_test`); territory IDs agree.

### A Realm Reborn (51 zones)

#### La Noscea (14 zones) -> Coastal limestone and maritime timber (7.1)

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

#### Thanalan (15 zones) -> Arid desert sandstone and oasis plaster (7.2); volcanic (7.23)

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

#### The Black Shroud (12 zones) -> Dense forest, weathered bark and stone ruins (7.3)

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

#### Coerthas, ARR zones (6 zones) -> Alpine gothic granite, slate and snow (7.4)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 155 | `155_r1f1` | Coerthas Central Highlands | `etheirys:source` | cliffRock 45%, stoneWall 31%, foliage 17% | 557 | 1 |
| 294 | `294_r1fa` | The Howling Eye | `etheirys:source` | foliage 77%, cliffRock 13%, stoneWall 6% | 42 | 0 |
| 366 | `366_r1fb` | Griffin Crossing | `etheirys:source` | stoneWall 62%, woodTimber 26%, cliffRock 6% | 53 | 0 |
| 377 | `377_r1fc` | Akh Afah Amphitheatre | `etheirys:source` | stoneWall 72%, cliffRock 19%, lightFixture 6% | 5 | 0 |
| 979 | `979_r1h1` | Empyreum | `etheirys:source` | stoneWall 50%, foliage 18%, woodTimber 18% | 1079 | 0 |
| 1068 | `1068_r1fd` | Steps of Faith | `etheirys:source` | stoneWall 81%, foliage 8%, woodTimber 8% | 9 | 0 |

#### Mor Dhona (1 zone) -> Crystallized blight basin (7.5); Crystalline Spire (8.1)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 156 | `156_l1f1` | Mor Dhona | `etheirys:source` | stoneWall 54%, foliage 17%, crystalAether 11% | 488 | 1 |

#### Hingashi, ARR zone (1 zone) -> Eastern cedar, tiled roofs, lacquer and bamboo (7.9)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 641 | `641_e1h1` | Shirogane | `etheirys:source` | stoneWall 60%, woodTimber 15%, foliage 10% | 580 | 0 |

#### ARR unnamed-region zones (2 zones) -> Meadow island; scorched special realm

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 1055 | `1055_h1m2` | Unnamed Island | `etheirys:source` | foliage 52%, stoneWall 28%, roadCobble 13% | 64 | 0 |
| 1166 | `1166_w1fd` | The Memory of Embers | `etheirys:special` | foliage 59%, cliffRock 23%, stoneWall 17% | 23 | 0 |

### Heavensward (21 zones)

#### Coerthas, Heavensward zones (6 zones) -> Alpine gothic granite, slate and snow (7.4)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 397 | `397_r2f1` | Coerthas Western Highlands | `etheirys:source` | stoneWall 48%, cliffRock 24%, woodTimber 7% | 269 | 1 |
| 418 | `418_r2t1` | Foundation | `etheirys:source` | stoneWall 63%, woodTimber 16%, lightFixture 9% | 545 | 4 |
| 419 | `419_r2t2` | The Pillars | `etheirys:source` | stoneWall 63%, woodTimber 9%, lightFixture 8% | 859 | 5 |
| 429 | `429_r2ti` | Cloud Nine | `etheirys:source` | stoneWall 76%, lightFixture 15%, woodTimber 6% | 16 | 0 |
| 559 | `559_r1fe` | Steps of Faith | `etheirys:source` | stoneWall 83%, foliage 8%, woodTimber 7% | 0 | 0 |
| 886 | `886_r1hx` | The Firmament | `etheirys:source` | stoneWall 51%, foliage 20%, woodTimber 17% | 554 | 0 |

#### Dravania (5 zones) -> Highland ruins and mountain valleys (7.6)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 398 | `398_d2f1` | The Dravanian Forelands | `etheirys:source` | stoneWall 58%, cliffRock 22%, foliage 13% | 573 | 2 |
| 399 | `399_d2f2` | The Dravanian Hinterlands | `etheirys:source` | stoneWall 64%, terrainDefault 17%, foliage 7% | 607 | 0 |
| 400 | `400_d2f3` | The Churning Mists | `etheirys:source` | stoneWall 48%, cliffRock 33%, foliage 15% | 231 | 2 |
| 432 | `432_d2fa` | Thok ast Thok | `etheirys:source` | stoneWall 79%, woodTimber 21% | 34 | 0 |
| 478 | `478_d2t1` | Idyllshire | `etheirys:source` | stoneWall 67%, metalIron 17%, woodTimber 7% | 255 | 2 |

#### Abalathia's Spine (10 zones) -> Sky islands (7.7); Ancient Orbital / Hex-Alloy Ruins (8.4)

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

### Stormblood (24 zones)

#### Gyr Abania (7 zones) -> Red rock canyons and highland masonry (7.8)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 612 | `612_g3f1` | The Fringes | `etheirys:source` | stoneWall 75%, terrainDefault 9%, woodTimber 8% | 1181 | 2 |
| 620 | `620_g3f2` | The Peaks | `etheirys:source` | stoneWall 46%, cliffRock 36%, foliage 11% | 1534 | 2 |
| 621 | `621_g3f3` | The Lochs | `etheirys:source` | stoneWall 68%, cliffRock 24%, woodTimber 6% | 816 | 2 |
| 635 | `635_g3t1` | Rhalgr's Reach | `etheirys:source` | stoneWall 76%, woodTimber 11%, lightFixture 5% | 326 | 3 |
| 679 | `679_g3fb` | The Royal Airship Landing | `etheirys:source` | stoneWall 46%, crystalAether 26%, woodTimber 24% | 369 | 0 |
| 719 | `719_g3fa` | Emanation | `etheirys:source` | stoneWall 89%, crystalAether 7%, lightFixture 5% | 58 | 0 |
| 730 | `730_g3fc` | Transparency | `etheirys:source` | crystalAether 94%, snow 4%, stoneWall 1% | 119 | 0 |

#### Othard (10 zones) -> Eastern cedar, tiled roofs, lacquer and bamboo (7.9); coral coast; steppe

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

#### Hingashi (2 zones) -> Eastern cedar, tiled roofs, lacquer and bamboo (7.9)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 628 | `628_e3t1` | Kugane | `etheirys:source` | woodTimber 36%, stoneWall 30%, marbleQuartz 14% | 587 | 9 |
| 629 | `629_e3ti` | Bokairo Inn | `etheirys:source` | marbleQuartz 28%, stoneWall 27%, roofTile 15% | 17 | 0 |

#### Stormblood unnamed-region zones (5 zones) -> Elemental isles (7.10)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 732 | `732_z3fa` | Eureka Anemos | `etheirys:special` | stoneWall 75%, foliage 20%, woodTimber 2% | 671 | 0 |
| 763 | `763_z3fb` | Eureka Pagos | `etheirys:special` | stoneWall 61%, foliage 19%, snow 18% | 236 | 0 |
| 777 | `777_w1fz` | Ultimacy | `etheirys:special` | cliffRock 36%, foliage 35%, stoneWall 18% | 84 | 0 |
| 795 | `795_z3fc` | Eureka Pyros | `etheirys:special` | snow 37%, cliffRock 31%, stoneWall 27% | 208 | 0 |
| 827 | `827_z3fd` | Eureka Hydatos | `etheirys:special` | stoneWall 57%, foliage 19%, woodTimber 7% | 541 | 0 |

### Shadowbringers (17 zones)

#### Norvrandt (14 zones) -> Light-flooded and crystalline realms (7.19); faerie glade (7.20); jungle ruins and submerged art-deco obsidian (7.21)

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

#### Gyr Abania, Shadowbringers zone (1 zone) -> Shattered rock and rubble arena (7.24)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 897 | `897_n4fe` | Cinder Drift | `etheirys:source` | stoneWall 79%, cliffRock 20%, woodTimber 1% | 86 | 0 |

#### Thanalan, Shadowbringers zone (1 zone) -> Imperial fortress drydocks (8.7)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 934 | `934_n4fg` | Castrum Marinum Drydocks | `etheirys:source` | stoneWall 80%, cliffRock 11%, woodTimber 9% | 45 | 0 |

#### Shadowbringers unnamed-region zone (1 zone) -> Spacecraft deck (8.7)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 950 | `950_n4fh` | G-Savior Deck | `etheirys:special` | stoneWall 100% | 0 | 0 |

### Endwalker (18 zones)

#### Ilsabard (5 zones) -> Northern jungle and jewel-toned city (7.13); frozen imperial ruins (7.14)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 509 | `509_m5fb` | The Gilded Araya | `etheirys:source` | foliage 53%, stoneWall 37%, woodTimber 7% | 5 | 0 |
| 957 | `957_m5f1` | Thavnair | `etheirys:source` | stoneWall 44%, foliage 30%, cliffRock 22% | 212 | 3 |
| 958 | `958_m5f2` | Garlemald | `etheirys:source` | cliffRock 47%, stoneWall 44%, foliage 5% | 173 | 2 |
| 963 | `963_m5t1` | Radz-at-Han | `etheirys:source` | stoneWall 80%, foliage 15%, woodTimber 2% | 654 | 9 |
| 1095 | `1095_m5fa` | Mount Ordeals | `etheirys:source` | foliage 61%, stoneWall 22%, woodTimber 12% | 35 | 0 |

#### The Northern Empty (4 zones) -> Scholar marble city and underground gardens (7.15)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 956 | `956_k5f1` | Labyrinthos | `etheirys:source` | stoneWall 50%, foliage 25%, cliffRock 12% | 233 | 3 |
| 962 | `962_k5t1` | Old Sharlayan | `etheirys:source` | stoneWall 73%, woodTimber 13%, foliage 7% | 641 | 7 |
| 990 | `990_k5ti` | Andron | `etheirys:source` | stoneWall 70%, foliage 21%, lightFixture 2% | 51 | 0 |
| 995 | `995_k5fa` | The Mothercrystal | `etheirys:source` | crystalAether 95%, stoneWall 5% | 5 | 0 |

#### The Sea of Stars (7 zones) -> Lunar regolith and observatory glass (7.17); deep-space, nebula and stardust void (7.18)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 959 | `959_u5f1` | Mare Lamentorum | `etheirys:cosmos` | sand 47%, stoneWall 21%, metalIron 8% | 466 | 2 |
| 960 | `960_u5f2` | Ultima Thule | `etheirys:cosmos` | stoneWall 52%, cliffRock 28%, foliage 19% | 252 | 3 |
| 997 | `997_u5fb` | The Final Day | `etheirys:cosmos` | stoneWall 100%, glassWindow 0% | 30 | 0 |
| 1237 | `1237_c1w1` | Sinus Ardorum | `etheirys:cosmos` | sand 35%, foliage 33%, stoneWall 22% | 239 | 0 |
| 1291 | `1291_c1w2` | Phaenna | `etheirys:cosmos` | cliffRock 31%, stoneWall 22%, terrainDefault 22% | 718 | 0 |
| 1310 | `1310_c1w3` | Oizys | `etheirys:cosmos` | cliffRock 51%, stoneWall 23%, foliage 13% | 110 | 0 |
| 1319 | `1319_c1w4` | Auxesia | `etheirys:cosmos` | foliage 62%, stoneWall 14%, cliffRock 12% | 123 | 0 |

#### The World Unsundered (1 zone) -> Ancient marble garden realm (7.16)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 961 | `961_n5f1` | Elpis | `etheirys:cosmos` | foliage 50%, stoneWall 27%, cliffRock 17% | 242 | 3 |

#### Endwalker Coerthas zone (1 zone) -> Ornate pale stone hall (7.24)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 968 | `968_r1fz` | Medias Res | `etheirys:source` | stoneWall 90%, foliage 3%, cliffRock 2% | 124 | 0 |

### Dawntrail (17 zones)

#### Endwalker unnamed-region zones (3 zones) -> Storm rock, void stone and dark crystal arenas (7.24)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 1071 | `1071_z5fa` | Storm's Crown | `etheirys:special` | stoneWall 83%, cliffRock 17%, woodTimber 0% | 31 | 0 |
| 1140 | `1140_z5fb` | The Voidcast Dais | `etheirys:special` | stoneWall 100% | 24 | 0 |
| 1168 | `1168_z5fc` | The Abyssal Fracture | `etheirys:special` | crystalAether 74%, stoneWall 25%, foliage 1% | 42 | 0 |

#### Yok Tural (6 zones) -> Tropical coast, jungle and stepped-temple stone (7.11)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 1185 | `1185_y6t1` | Tuliyollal | `etheirys:source` | stoneWall 59%, cliffRock 15%, foliage 11% | 382 | 8 |
| 1187 | `1187_y6f1` | Urqopacha | `etheirys:source` | stoneWall 37%, foliage 29%, cliffRock 27% | 198 | 2 |
| 1188 | `1188_y6f2` | Kozama'uka | `etheirys:source` | foliage 50%, stoneWall 28%, woodTimber 13% | 592 | 4 |
| 1189 | `1189_y6f3` | Yak T'el | `etheirys:source` | foliage 60%, stoneWall 30%, woodTimber 3% | 731 | 2 |
| 1195 | `1195_y6fa` | Worqor Lar Dor | `etheirys:source` | foliage 50%, cliffRock 45%, stoneWall 5% | 18 | 0 |
| 1205 | `1205_y6ti` | The For'ard Cabins | `etheirys:source` | foliage 39%, stoneWall 28%, cliffRock 22% | 17 | 0 |

#### Xak Tural (6 zones) -> Red desert frontier and electro-alloy ruins (7.12); Electro-Alloy Neon Megacity (8.5)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 1186 | `1186_x6t1` | Solution Nine | `etheirys:source` | stoneWall 64%, woodTimber 14%, foliage 12% | 1992 | 8 |
| 1190 | `1190_x6f1` | Shaaloani | `etheirys:source` | foliage 45%, stoneWall 33%, cliffRock 15% | 748 | 3 |
| 1191 | `1191_x6f2` | Heritage Found | `etheirys:source` | stoneWall 68%, woodTimber 15%, foliage 9% | 206 | 3 |
| 1200 | `1200_x6fa` | Summit of Everkeep | `etheirys:source` | stoneWall 96%, woodTimber 4% | 99 | 0 |
| 1270 | `1270_x6fd` | Recollection | `etheirys:source` | stoneWall 74%, lightFixture 20%, sailCloth 6% | 63 | 0 |
| 1300 | `1300_x6ff` | The Windward Wilds | `etheirys:source` | cliffRock 71%, stoneWall 15%, foliage 11% | 101 | 0 |

#### Unlost World (2 zones) -> Golden-Glass Memory Plaza (8.5)

| ID | Export folder | Place | Dimension | Top exported materials (placed structures) | Lights | Aetherytes |
|---:|---|---|---|---|---:|---:|
| 1192 | `1192_x6f3` | Living Memory | `etheirys:cosmos` | stoneWall 83%, woodTimber 7%, foliage 7% | 955 | 3 |
| 1295 | `1295_x6fe` | The Ageless Necropolis | `etheirys:cosmos` | stoneWall 99%, lightFixture 1%, roadCobble 0% | 355 | 0 |

### Coverage

All **148** atlas zones are listed above exactly once: A Realm Reborn 51, Heavensward 21, Stormblood 24, Shadowbringers 17, Endwalker 21, Dawntrail 14. By dimension: `etheirys:source` 111, `etheirys:first` 14, `etheirys:special` 13, `etheirys:cosmos` 10.
