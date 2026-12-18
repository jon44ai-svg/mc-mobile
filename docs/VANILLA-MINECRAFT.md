# Vanilla Minecraft — feature catalogue vs Voxel Sandbox

Researched and judged 2026-12-18 (IST) against this codebase at `main` `ac6dc47` (22 blocks in `src/config/blocks.ts`, items/recipes in `src/config/items.ts`, mobs in `src/domain/entities.ts`, vitals in `src/domain/vitals.ts`, worldgen in `src/domain/terrain/`, deferred list in `docs/CHECKLIST.md`). This is a parity map for planning waves, not a promise to clone Minecraft: status `wont-do` marks deliberate divergences.

## Which vanilla? (verified 2026-12-18)

- Current release: **Java Edition 26.4.1** (2026-12-17), hotfix for the **Deep Freeze** drop (Java 26.4 / Bedrock 26.70, 2026-12-08: ice caves, frostbite zombie, Freezing effect, packed-ice/snow/calcite sets, jukebox playlists).
- Version numbering changed in 2026: year.drop.hotfix from **26.1 Tiny Takeover** (baby-mob redesign, golden dandelion, craftable name tags); the last 1.x release was **1.21.11 Mounts of Mayhem** (spears, nautilus). Other 2026 drops: **26.2 Chaos Cubed** (sulfur caves/cube, friends list), **26.3 Wilderness Bound** (dappled forest, poplar wood, abandoned camps, straw beds, wool/concrete stairs+slabs).
- 1.21-era drops for reference: Tricky Trials 1.21 (trial chambers, breeze, mace, crafter), The Garden Awakens 1.21.4 (pale garden, creaking), Spring to Life 1.21.5 (animal variants, firefly bushes), Chase the Skies 1.21.6 (happy ghast, locator bar), The Copper Age 1.21.9 (copper golem/tools/armour, shelves).
- Scale of vanilla (Java 26.4 game files): **1,593 items, 1,166 blocks, 92 mobs, 68 biomes, 22 structure types, 2,065 recipes, 43 enchantments, 127 advancements**, 3 dimensions (a 4th, the Sift, announced for 2027). Voxel Sandbox today: 22 blocks, ~37 items, 17 recipes, 6 mobs, 6 biomes, 1 dimension, 7 objectives. Feature-for-feature parity is not the goal; closing the survival-loop gaps is.

## How to read this

- **Status**: `have` = implemented recognisably; `partial` = a slice exists; `missing` = absent; `wont-do` = deliberate divergence or not cloneable.
- **Priority**: P1 = core loop / identity, P2 = important depth, P3 = completeness. `—` where the row needs no work.
- **Wave**: proposed implementation wave (W2 = next wave, then W3/W4/W5). Ordering weighs dependencies (e.g. enchanting needs XP; hoppers need chests) and mobile-first value, not vanilla release order.

## Summary counts

Catalogue rows: **175** across 17 categories.

| Status    |    Rows | Share |
| --------- | ------: | ----: |
| have      |      22 |   13% |
| partial   |      37 |   21% |
| missing   |     111 |   63% |
| wont-do   |       5 |    3% |
| **total** | **175** |  100% |

Open gaps (partial + missing): **148** — P1 37, P2 58, P3 53.

| Category                         | Rows | have | partial | missing | wont-do |
| -------------------------------- | ---: | ---: | ------: | ------: | ------: |
| 1. Blocks & building             |   19 |    2 |       7 |      10 |       0 |
| 2. Items & materials             |   16 |    0 |       3 |      13 |       0 |
| 3. Tools, weapons & armour       |    9 |    2 |       4 |       3 |       0 |
| 4. Crafting & workstations       |   13 |    0 |       1 |      11 |       1 |
| 5. Survival & player             |   13 |    3 |       5 |       5 |       0 |
| 6. Mobs: passive & neutral       |   10 |    1 |       0 |       9 |       0 |
| 7. Mobs: hostile & bosses        |   14 |    0 |       3 |      11 |       0 |
| 8. World generation              |   15 |    2 |       7 |       6 |       0 |
| 9. Dimensions                    |    4 |    1 |       0 |       2 |       1 |
| 10. Fluids, physics & transport  |    9 |    2 |       0 |       7 |       0 |
| 11. Redstone                     |    7 |    0 |       0 |       7 |       0 |
| 12. Farming & food               |    7 |    0 |       0 |       7 |       0 |
| 13. Trading & villagers          |    6 |    0 |       0 |       6 |       0 |
| 14. Multiplayer & online         |    7 |    1 |       0 |       4 |       2 |
| 15. UI, settings & accessibility |   12 |    5 |       4 |       3 |       0 |
| 16. Game modes & commands        |    8 |    2 |       1 |       5 |       0 |
| 17. Audio & visuals              |    6 |    1 |       2 |       2 |       1 |

## Top 20 gaps (ranked)

Ranked by survival-loop impact per effort for a mobile-first game; estimates are raw minutes before the estimation-model multiplier.

|   # | Gap                                                                                 | Priority | Est. raw min |
| --: | ----------------------------------------------------------------------------------- | -------- | -----------: |
|   1 | Furnace block + smelting + fuel (iron/gold/glass/cooked food stop bypassing it)     | P1       |          240 |
|   2 | Chest/barrel container block + container UI + save persistence                      | P1       |          180 |
|   3 | Bed block, sleep to skip night, set respawn point                                   | P1       |          150 |
|   4 | Doors, trapdoors, fence gates with open/close block state                           | P1       |          180 |
|   5 | Experience orbs, levels and XP bar (mining, mobs, smelting)                         | P1       |          180 |
|   6 | Hoe, farmland, wheat/carrot/potato crops, growth, bone meal                         | P1       |          300 |
|   7 | Armour slots, leather/iron/diamond sets, defence and worn rendering                 | P1       |          240 |
|   8 | Iron/diamond axe+shovel, diamond sword, per-block minimum tool tier                 | P1       |           90 |
|   9 | Creeper with explosion system + spider with wall climbing                           | P1       |          180 |
|  10 | Cow, animal breeding/babies, shearing wool, milking                                 | P1       |          240 |
|  11 | Real block-light propagation so torches light terrain and gate spawns               | P1       |          300 |
|  12 | Slabs, stairs, walls, fences in mesher, collision and raycast                       | P1       |          360 |
|  13 | Flowing water simulation + lava block, damage and obsidian generation               | P1       |          360 |
|  14 | Bucket item: pick up and place water/lava, milk cows                                | P1       |           90 |
|  15 | Village structures, villager NPCs, emerald trading with 3-4 professions             | P1       |          480 |
|  16 | Copper/redstone/lapis/emerald ores, 3+ wood types, stone variants, recipe expansion | P1       |          240 |
|  17 | Projectile system, bow and arrows, skeleton ranged AI                               | P1       |          240 |
|  18 | Redstone dust, lever/button/plate, powered doors and lamps                          | P2       |          360 |
|  19 | Enchanting table with bookshelves, lapis, anvil repair/rename                       | P2       |          300 |
|  20 | Guarantee diamond in small worlds, loot chests in ruins, fix ambient mob spawn      | P1       |          150 |

Top-20 total: **4860 raw minutes**.

## Catalogue

### 1. Blocks & building

| Feature                                                                                                | Status  | Notes (this codebase)                                                                 | Priority | Wave |
| ------------------------------------------------------------------------------------------------------ | ------- | ------------------------------------------------------------------------------------- | -------- | ---- |
| Core terrain blocks (grass, dirt, stone, sand, gravel, clay, snow, bedrock)                            | have    | 8 of our 22 blocks; ids 1-22 in src/config/blocks.ts vs 1,166 vanilla blocks          | —        | —    |
| Wood types (oak, spruce, birch, jungle, acacia, dark oak, mangrove, cherry, bamboo, pale oak, poplar…) | partial | One generic log/planks/leaves set; vanilla has 12+ wood families, poplar added 26.3   | P1       | W2   |
| Stone variants (andesite, diorite, granite, tuff, deepslate, calcite, basalt, blackstone…)             | partial | Only cobble, brick, sandstone; calcite set expanded 26.4                              | P2       | W3   |
| Ore blocks (coal, iron, gold, diamond, copper, redstone, lapis, emerald, quartz, ancient debris)       | partial | Coal/iron/gold/diamond only; no copper, redstone, lapis, emerald ore                  | P1       | W2   |
| Glass (panes, tinted, 16 colours)                                                                      | partial | Single translucent glass block; no panes or colours                                   | P3       | W4   |
| Slabs, stairs, walls, fences                                                                           | missing | No non-cube block shapes in mesher or collision; biggest building gap                 | P1       | W2   |
| Doors, trapdoors, fence gates                                                                          | missing | Explicitly deferred in CHECKLIST.md; needs block state + interaction                  | P1       | W2   |
| Bed (sleep, spawn point, 16 colours)                                                                   | missing | Deferred; blocks the whole sleep loop, see survival                                   | P1       | W2   |
| Chest / barrel / shulker box storage                                                                   | missing | Deferred; no container block or container UI at all                                   | P1       | W2   |
| Coloured blocks (wool, concrete, terracotta, glazed, 16 colours each)                                  | missing | Wool and concrete gained stairs/slabs in 26.3; we have no dye system                  | P2       | W3   |
| Lighting blocks (torch, lantern, glowstone, campfire, candle, sea lantern)                             | partial | Torch only, fake emissive level, no light propagation (deferred)                      | P1       | W2   |
| Decor (signs, banners, paintings, item frames, flower pots, shelves, cushions)                         | missing | Shelf added 1.21.9, cushions 26.3; we have one flower cross-quad                      | P3       | W4   |
| Gravity blocks (sand, gravel, concrete powder, anvil)                                                  | have    | Sand and gravel fall when unsupported (gravity flag in BlockDef)                      | —        | —    |
| TNT and explosions                                                                                     | missing | No explosive block, entity or terrain damage                                          | P2       | W3   |
| Obsidian and portal-frame blocks                                                                       | missing | Prerequisite for the Nether; no lava to make it either                                | P2       | W4   |
| Ice and snow variants (packed, blue, brittle ice, powder snow, icicles)                                | partial | Snow block only; brittle ice, icicles, ice crystals added 26.4                        | P3       | W4   |
| Copper family with oxidation and waxing                                                                | missing | Copper Age 1.21.9 made copper a full tool/armour/building tier                        | P3       | W4   |
| Sculk family (sensor, shrieker, catalyst, vein)                                                        | missing | Deep-dark content; sensor is also a redstone input                                    | P3       | W5   |
| Plants and flora (saplings, tall grass, flowers, mushrooms, vines, kelp, bamboo…)                      | partial | One flower type; Spring to Life 1.21.5 added leaf litter, wildflowers, firefly bushes | P2       | W3   |

### 2. Items & materials

| Feature                                                              | Status  | Notes (this codebase)                                                               | Priority | Wave |
| -------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------- | -------- | ---- |
| Basic materials (stick, coal, iron, gold, diamond)                   | partial | Iron/gold ore drops the finished metal; no raw ore, nuggets or ingot step           | P2       | W2   |
| Food items (40 in vanilla: bread, steak, carrot, golden apple…)      | partial | Apple, meat, egg only; no cooked variants                                           | P1       | W2   |
| Bucket (water, lava, milk, powder snow, mob buckets)                 | missing | No way to move fluids; gates farming, obsidian and milking                          | P1       | W2   |
| Utility items (flint and steel, shears, fishing rod, lead, name tag) | missing | Name tags became craftable in 26.1; none of these exist here                        | P2       | W3   |
| Ranged weapons (bow, crossbow, trident, arrows, wind charge)         | missing | No projectile system at all; skeleton is melee-only as a result                     | P1       | W3   |
| Mace and spear (1.21 smash weapon, 1.21.11 spear)                    | missing | Newest weapon classes; mace needs trial-chamber loot in vanilla                     | P3       | W5   |
| Shield and offhand slot                                              | missing | No offhand, no blocking                                                             | P2       | W3   |
| Elytra and totem of undying                                          | missing | End/raid endgame items                                                              | P3       | W5   |
| Maps, compass, clock, spyglass, recovery compass                     | partial | Non-vanilla compass-ring minimap + coords instead; no map item (maps improved 26.3) | P3       | W4   |
| Books, paper, written/enchanted books                                | missing | Prerequisite for enchanting and librarian trades                                    | P2       | W3   |
| Dyes (16 colours)                                                    | missing | Prerequisite for coloured blocks, beds, banners, sheep                              | P3       | W3   |
| Spawn eggs (creative)                                                | missing | 88 in vanilla; cheap creative-mode win once mobs exist                              | P3       | W3   |
| Music discs, jukebox, note block                                     | missing | Jukebox gained playlist behaviour in 26.4; our audio is procedural SFX/music        | P3       | W4   |
| Bundle and shulker box (portable storage)                            | missing | Inventory-pressure relief items                                                     | P3       | W4   |
| Emerald (trading currency)                                           | missing | No emerald ore, item or economy                                                     | P2       | W3   |
| Golden dandelion, copper trumpet, ice ball (2026 drops)              | missing | 26.1 baby-aging item, 26.4 frostbite projectile; catalogue completeness             | P3       | W5   |

### 3. Tools, weapons & armour

| Feature                                                                    | Status  | Notes (this codebase)                                                     | Priority | Wave |
| -------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------- | -------- | ---- |
| Pickaxes (wood, stone, iron, diamond)                                      | have    | 4 tiers with speed and durability; vanilla adds gold, copper, netherite   | —        | —    |
| Axes and shovels                                                           | partial | Wood and stone only; iron/diamond tiers missing                           | P1       | W2   |
| Swords                                                                     | partial | Wood, stone, iron; diamond sword missing despite diamond pickaxe existing | P1       | W2   |
| Hoe                                                                        | missing | No farming tool; gates the whole crop loop                                | P1       | W2   |
| Armour (leather, chainmail, iron, gold, copper, diamond, netherite, trims) | missing | No armour slots, defence values or worn rendering                         | P1       | W2   |
| Tool durability and breaking                                               | have    | Per-item durability, stack 1; values are our own, not vanilla's           | —        | —    |
| Correct-tool and minimum-tier mining rules                                 | partial | Any correct tool of tier 1+ gets the drop; no per-block minimum tier      | P2       | W2   |
| Combat (attack cooldown, critical hits, sweep, knockback)                  | partial | Cooldown and sword damage exist; no crits, sweep or knockback tuning      | P2       | W3   |
| Enchanted gear (43 enchantments)                                           | missing | See enchanting; no enchantment data on items                              | P2       | W3   |

### 4. Crafting & workstations

| Feature                                             | Status  | Notes (this codebase)                                                         | Priority | Wave |
| --------------------------------------------------- | ------- | ----------------------------------------------------------------------------- | -------- | ---- |
| Crafting recipes                                    | partial | 17 tap-to-craft recipes vs 2,065 vanilla recipes (Java 26.4 data)             | P1       | W2   |
| 2x2 / 3x3 crafting grid                             | wont-do | Deliberate mobile-first choice: tap-to-craft list instead of drag grid        | —        | —    |
| Recipe book / unlock discovery                      | missing | Objectives hint at progression; no searchable recipe catalogue in game        | P2       | W3   |
| Furnace smelting with fuel                          | missing | Deferred; the single biggest progression gap, iron and glass bypass it today  | P1       | W2   |
| Blast furnace and smoker (2x specialised smelting)  | missing | Also villager job sites (armorer, butcher)                                    | P2       | W3   |
| Stonecutter                                         | missing | Cheap stone-variant crafting; mason job site                                  | P3       | W4   |
| Smithing table (netherite upgrade, armour trims)    | missing | Toolsmith job site                                                            | P3       | W4   |
| Anvil (repair, rename, combine enchantments)        | missing | Needs XP levels and item naming first                                         | P2       | W3   |
| Grindstone (disenchant, repair)                     | missing | Weaponsmith job site                                                          | P3       | W4   |
| Enchanting table and bookshelf power                | missing | Needs XP, lapis and enchantment data model                                    | P1       | W3   |
| Brewing stand and potions                           | missing | Needs blaze rods (Nether) in vanilla; ~40 potion variants incl. Freezing 26.4 | P2       | W4   |
| Loom, cartography table, fletching table, composter | missing | Villager job sites; composter also makes bone meal                            | P3       | W4   |
| Crafter (redstone auto-crafting, 1.21)              | missing | Needs redstone first                                                          | P3       | W5   |

### 5. Survival & player

| Feature                                                 | Status  | Notes (this codebase)                                                            | Priority | Wave |
| ------------------------------------------------------- | ------- | -------------------------------------------------------------------------------- | -------- | ---- |
| Health (20 HP) and natural regeneration                 | have    | Vitals domain class; regen at hunger 18+                                         | —        | —    |
| Hunger, exertion and starvation                         | partial | Core loop works; no saturation or exhaustion values like vanilla                 | P3       | W3   |
| Experience points, orbs and levels                      | missing | No XP from mining, mobs or trading; gates enchanting and anvil                   | P1       | W2   |
| Sleeping (skip night, set spawn, phantom reset)         | missing | No bed; night must be waited out or survived                                     | P1       | W2   |
| Death, respawn and item dropping                        | partial | Death exists but reload state is inconsistent (known residual); items never drop | P1       | W2   |
| Fall damage                                             | have    | From landing impact speed in Vitals.fallDamage                                   | —        | —    |
| Drowning and air supply                                 | have    | 12s underwater grace then damage; no air meter UI or water breathing             | —        | —    |
| Fire, lava and burning damage                           | missing | No lava or fire in the world at all                                              | P2       | W3   |
| Status effects (poison, regeneration, speed, freezing…) | missing | 37+ effects in vanilla data; Freezing added 26.4; no effect system               | P2       | W4   |
| Difficulty (peaceful, easy, normal, hard) and hardcore  | partial | Creative suppresses hostiles like peaceful; no difficulty setting                | P2       | W3   |
| Movement (sprint, swim, fly, sneak, crawl, auto-step)   | partial | Sprint, swim, creative fly and 1-block auto-step; no sneak or crawl              | P2       | W3   |
| Advancements (127 in Java 26.4)                         | partial | 7 linear objectives instead of an advancement tree                               | P2       | W3   |
| Statistics and play-time tracking                       | missing | No per-world stats screen                                                        | P3       | W4   |

### 6. Mobs: passive & neutral

| Feature                                                                      | Status  | Notes (this codebase)                                                             | Priority | Wave |
| ---------------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------- | -------- | ---- |
| Pig, sheep, chicken, rabbit                                                  | have    | 4 passive kinds in src/domain/entities.ts; wander/idle/flee AI, drops             | —        | —    |
| Cow and mooshroom (milk, leather, beef)                                      | missing | Most useful farm animal absent; warm/cold variants added 1.21.5                   | P1       | W2   |
| Animal breeding, babies and feeding                                          | missing | No babies at all; baby models redesigned in 26.1 Tiny Takeover                    | P1       | W2   |
| Shearing sheep for wool, milking, egg laying                                 | missing | Sheep drop meat only; chicken egg item exists but no laying loop verified         | P2       | W2   |
| Wolf and cat (taming, pets, collars)                                         | missing | Armored Paws 1.20.5 added wolf armour and variants                                | P2       | W3   |
| Mounts (horse, donkey, camel, nautilus, happy ghast) and saddles             | missing | Happy ghast flying mount 1.21.6, nautilus 1.21.11; saddles craftable since 1.21.6 | P2       | W4   |
| Villager (professions, schedules, breeding)                                  | missing | See trading; no NPC villagers in structures                                       | P1       | W3   |
| Golems (iron, snow, copper)                                                  | missing | Copper golem sorts items into chests and oxidises to a statue (1.21.9)            | P3       | W4   |
| Ambient animals (bee, fish, squid, axolotl, turtle, frog, bat, sulfur cube…) | missing | Sulfur cube absorbs blocks for physics (26.2); we have no aquatic mobs            | P3       | W4   |
| Neutral mobs (enderman, spider by day, piglin, goat, llama)                  | missing | Temperament type is only passive or hostile today                                 | P2       | W3   |

### 7. Mobs: hostile & bosses

| Feature                                                                     | Status  | Notes (this codebase)                                                                        | Priority | Wave |
| --------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------- | -------- | ---- |
| Zombie and skeleton                                                         | partial | Both exist with chase/attack; skeleton has no bow or arrows (melee)                          | P1       | W3   |
| Creeper (explosive ambush)                                                  | missing | The iconic hostile; needs explosion system shared with TNT                                   | P1       | W2   |
| Spider and cave spider (climbing)                                           | missing | Needs wall-climbing movement                                                                 | P2       | W3   |
| Enderman (teleport, block carrying, stare aggro)                            | missing | Also the ender-pearl source for the End                                                      | P2       | W4   |
| Witch, slime, magma cube, silverfish                                        | missing | Witch is the redstone-farm mob since 1.21                                                    | P2       | W4   |
| Zombie/skeleton variants (drowned, husk, stray, bogged, frostbite, parched) | missing | Bogged 1.21, parched and camel husk 1.21.11, frostbite 26.4                                  | P3       | W4   |
| Illagers and raids (pillager, vindicator, evoker, ravager)                  | missing | Raid waves plus Hero of the Village; ominous events since 1.21                               | P2       | W4   |
| Nether hostiles (blaze, ghast, wither skeleton, piglin brute, hoglin)       | missing | Blaze rods gate brewing and the End in vanilla                                               | P2       | W4   |
| Trial-chamber mobs (breeze) and trial spawners/vaults                       | missing | Tricky Trials 1.21 content                                                                   | P3       | W5   |
| Warden and the deep dark                                                    | missing | Blind vibration-hunting mini-boss; ancient cities                                            | P3       | W5   |
| Ender Dragon boss fight                                                     | missing | Vanilla's ending; needs the End dimension                                                    | P2       | W5   |
| Wither boss (player-summoned)                                               | missing | Drops nether star for beacons                                                                | P3       | W5   |
| Mob spawning rules (light level, caps, despawn, difficulty scaling)         | partial | Night surface spawning around player; ambient-spawn float-coord defect is top known residual | P1       | W2   |
| Mob drops and loot tables                                                   | partial | Fixed drop tables per kind; no rare drops, equipment or XP orbs                              | P2       | W3   |

### 8. World generation

| Feature                                                                                    | Status  | Notes (this codebase)                                                               | Priority | Wave |
| ------------------------------------------------------------------------------------------ | ------- | ----------------------------------------------------------------------------------- | -------- | ---- |
| Seeded finite worlds (48/72/96) with presets                                               | partial | Normal, flat, island, mountains presets; vanilla worlds are effectively infinite    | P2       | W3   |
| Infinite chunk streaming world                                                             | missing | Explicitly deferred in wave 1; the largest architectural gap                        | P2       | W5   |
| Biomes                                                                                     | partial | 6 biomes (plains, forest, desert, snow, beach, ocean) vs 68 in Java 26.4            | P1       | W3   |
| Caves (lattice-3D carving, entrances)                                                      | have    | Two-octave lattice caves under terrain; no cave biomes yet                          | —        | —    |
| Cave biomes (lush, dripstone, deep dark, sulfur 26.2, ice 26.4)                            | missing | Newest worldgen frontier; sulfur and ice caves are 2026 additions                   | P3       | W4   |
| Ore distribution and veins                                                                 | partial | Ores generate but diamond is absent in about 25% of 48-size worlds (known residual) | P1       | W2   |
| Trees and vegetation decoration                                                            | partial | One tree shape; no saplings, fallen trees (1.21.5) or biome flora                   | P2       | W3   |
| Oceans, rivers and lakes                                                                   | partial | Ocean biome and static water level; no rivers, ravines or ocean floor features      | P2       | W4   |
| Ruined structures (hut, tower, well)                                                       | partial | 1-2 stamped ruins per world but no loot chests inside                               | P1       | W2   |
| Villages (houses, farms, villagers, golem, bell)                                           | missing | The social and trading hub of vanilla survival                                      | P1       | W3   |
| Dungeons, mineshafts and strongholds                                                       | missing | Spawner dungeons and the End-portal stronghold                                      | P2       | W4   |
| Temples, witch hut, igloo, mansion, monument, ancient city, trial chambers, abandoned camp | missing | 22 structure types in Java 26.4 data; abandoned camp added 26.3                     | P3       | W4   |
| Weather (rain, snow, thunder, lightning)                                                   | missing | No weather system; sky is day/night only                                            | P2       | W3   |
| Day/night cycle and sky (sun, moon, stars, clouds, fog)                                    | have    | Clock domain, sky renderer with blocky clouds and fog                               | —        | —    |
| World height and verticality (vanilla Y -64 to 320)                                        | partial | Fixed-height finite world; no deep underground or build height range                | P3       | W5   |

### 9. Dimensions

| Feature                                                           | Status  | Notes (this codebase)                                        | Priority | Wave |
| ----------------------------------------------------------------- | ------- | ------------------------------------------------------------ | -------- | ---- |
| Overworld                                                         | have    | The only dimension; finite rather than infinite              | —        | —    |
| The Nether (portal, 5 biomes, fortress, bastion, 1:8 travel)      | missing | No second world instance, portal travel or nether content    | P2       | W4   |
| The End (stronghold portal, dragon, end cities, elytra, shulkers) | missing | Vanilla's endgame; depends on strongholds and endermen       | P2       | W5   |
| The Sift (announced at Minecraft Live Sep 2026, planned 2027)     | wont-do | Not shipped in vanilla yet; revisit after Mojang releases it | —        | —    |

### 10. Fluids, physics & transport

| Feature                                                    | Status  | Notes (this codebase)                                                | Priority | Wave |
| ---------------------------------------------------------- | ------- | -------------------------------------------------------------------- | -------- | ---- |
| Static water with swimming                                 | have    | Water block, swim speed, drowning; placeable only via worldgen today | —        | —    |
| Flowing water (spread, currents, waterfalls, waterlogging) | missing | Explicitly deferred; no fluid simulation                             | P1       | W3   |
| Lava (flow, damage, obsidian/cobble generation, light)     | missing | No lava block; gates obsidian, furnaces-as-fuel and the Nether       | P1       | W3   |
| Fire spread and flammability                               | missing | No fire block or burning blocks                                      | P3       | W4   |
| Dropped item entities (pickup, despawn, merging)           | missing | Drops go straight to inventory; no item entities in the world        | P2       | W3   |
| Projectiles (arrows, thrown items, fireballs)              | missing | Shared prerequisite for bow, skeleton, ghast, blaze, frostbite       | P1       | W3   |
| Boats and rafts (water transport, chest boats)             | missing | No vehicles or riding physics                                        | P2       | W4   |
| Minecarts and rails (powered, detector, activator)         | missing | Also a redstone transport family                                     | P3       | W5   |
| Block gravity and falling entities                         | have    | Sand/gravel fall; no falling-block entity animation                  | —        | —    |

### 11. Redstone

| Feature                                                                                | Status  | Notes (this codebase)                                                   | Priority | Wave |
| -------------------------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------- | -------- | ---- |
| Redstone dust and signal strength 0-15                                                 | missing | No redstone ore, dust or power model; needs block-state and tick design | P2       | W3   |
| Power sources (lever, button, pressure plate, redstone torch/block, daylight detector) | missing | Lever plus door/lamp is the smallest useful slice                       | P2       | W3   |
| Repeater and comparator (delay, compare, container reading)                            | missing | Comparator needs containers first                                       | P3       | W4   |
| Piston and sticky piston (push 12 blocks)                                              | missing | Needs movable-block rules and entity pushing                            | P2       | W4   |
| Hopper, dispenser, dropper (item automation)                                           | missing | Needs chests and item entities first                                    | P3       | W4   |
| Observer, sculk sensor, target, tripwire (event sensing)                               | missing | Calibrated sculk sensor reads vibration type                            | P3       | W5   |
| Mechanisms (doors, trapdoors, lamps, note blocks, TNT ignition)                        | missing | Depends on doors and TNT existing                                       | P2       | W4   |

### 12. Farming & food

| Feature                                                             | Status  | Notes (this codebase)                                              | Priority | Wave |
| ------------------------------------------------------------------- | ------- | ------------------------------------------------------------------ | -------- | ---- |
| Crops (wheat, carrot, potato, beetroot, melon, pumpkin, berries)    | missing | Farming explicitly deferred in wave 1                              | P1       | W2   |
| Farmland, irrigation, bone meal, growth stages                      | missing | Needs hoe, bucket and block-state growth                           | P1       | W2   |
| Tree farming (saplings, growth, leaf decay)                         | missing | Trees are worldgen-only; leaves drop apples but never regrow       | P2       | W3   |
| Cooking (furnace, smoker, campfire) and prepared food               | missing | Meat is eaten raw; no bread, cake or stews                         | P1       | W2   |
| Fishing (rod, loot, treasure, junk)                                 | missing | Also a source of name tags, saddles and enchanted books in vanilla | P2       | W3   |
| Beekeeping (hives, honey, candles)                                  | missing | Honey also feeds redstone contraptions in vanilla                  | P3       | W4   |
| Exotic crops (sugar cane, bamboo, cocoa, kelp, nether wart, chorus) | missing | Several gate paper, brewing and the End                            | P3       | W4   |

### 13. Trading & villagers

| Feature                                                                | Status  | Notes (this codebase)                                                    | Priority | Wave |
| ---------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------ | -------- | ---- |
| Villager professions and job-site blocks (13 professions)              | missing | Farmer, librarian, cleric, armorer etc.; needs villages and workstations | P2       | W3   |
| Emerald economy (trade levels, restock, demand and reputation pricing) | missing | Five levels novice to master; restock twice daily at job site            | P2       | W3   |
| Wandering trader                                                       | missing | Periodic rare-goods seller; trades rebalanced in 1.21.5                  | P3       | W4   |
| Raids and Hero of the Village                                          | missing | Bad Omen triggers waves; ominous events unified in 1.21                  | P2       | W4   |
| Zombie villager curing and discounts                                   | missing | Needs weakness potion and golden apple                                   | P3       | W4   |
| Piglin bartering (gold for loot)                                       | missing | Nether economy; dried ghast obtainable this way since 1.21.6             | P3       | W4   |

### 14. Multiplayer & online

| Feature                                                   | Status  | Notes (this codebase)                                                        | Priority | Wave |
| --------------------------------------------------------- | ------- | ---------------------------------------------------------------------------- | -------- | ---- |
| Singleplayer world list (create, continue, export/import) | have    | Multiple saved worlds with seeds, sizes, presets, export codes               | —        | —    |
| LAN / local co-op multiplayer                             | missing | Explicitly deferred in wave 1; no networking layer                           | P2       | W5   |
| Dedicated servers and server browser                      | missing | Vanilla Java servers plus management protocol (1.21.9)                       | P3       | W5   |
| Realms (paid hosted worlds)                               | wont-do | Subscription service tied to Mojang accounts; not cloneable                  | —        | —    |
| Chat, friends list and locator bar                        | missing | Locator bar 1.21.6, Java friends list 26.2; only meaningful with multiplayer | P3       | W5   |
| Skins, capes and player identity                          | missing | No player model customisation; first-person viewmodel only                   | P3       | W5   |
| Marketplace, add-ons, data packs, resource packs, mods    | wont-do | Ecosystem/store features; a data-driven registry is our modding seam instead | —        | —    |

### 15. UI, settings & accessibility

| Feature                                                                          | Status  | Notes (this codebase)                                                            | Priority | Wave |
| -------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------- | -------- | ---- |
| Title, worlds, settings, help and pause screens                                  | have    | React shell with TanStack Router; routes for worlds, game, settings, help        | —        | —    |
| HUD (hotbar, hearts, hunger, crosshair, FPS)                                     | have    | 9-slot hotbar, vitals display, optional FPS readout                              | —        | —    |
| Inventory screen (drag, split, shift-click, sort)                                | partial | Tap-based inventory and crafting; no drag-and-drop stack handling                | P2       | W3   |
| Creative palette with search and categories                                      | partial | All 20 placeable blocks in palette; no search, tabs or saved hotbars             | P3       | W3   |
| Settings (sensitivity, FOV, quality, button scale/opacity, left-handed, volumes) | have    | Persisted settings store; stronger than vanilla on touch layout                  | —        | —    |
| Accessibility (reduced motion, invert Y, subtitles, narrator, colourblind aids)  | partial | Reduced motion and invert Y exist; no closed captions or text-to-speech narrator | P2       | W3   |
| Touch controls (joystick, look drag, tap place, hold break)                      | have    | Mobile-first; comparable to Bedrock touch, our core strength                     | —        | —    |
| Desktop controls (WASD, pointer lock, mouse break/place)                         | have    | Full keyboard/mouse path alongside touch                                         | —        | —    |
| Controller / gamepad support                                                     | missing | Vanilla Bedrock supports controllers; we have touch and desktop only             | P2       | W4   |
| Debug screen (coordinates, biome, facing, chunk info)                            | partial | Coords and compass label shown; no F3-style debug overlay                        | P3       | W4   |
| Localisation (100+ languages in vanilla)                                         | missing | English only; strings are not externalised                                       | P3       | W4   |
| Screenshots and photo mode                                                       | missing | No in-game capture button                                                        | P3       | W4   |

### 16. Game modes & commands

| Feature                                                               | Status  | Notes (this codebase)                                         | Priority | Wave |
| --------------------------------------------------------------------- | ------- | ------------------------------------------------------------- | -------- | ---- |
| Creative mode (fly, infinite blocks, instant break, palette)          | have    | Default mode; hostiles suppressed                             | —        | —    |
| Survival mode (opt-in, vitals, finite inventory, hostiles)            | have    | Chosen per world at creation                                  | —        | —    |
| Adventure mode (no block breaking without tools)                      | missing | Map-making mode                                               | P3       | W5   |
| Spectator mode (noclip, mob possession)                               | missing | Needs noclip camera work                                      | P3       | W5   |
| Hardcore mode (one life, hard difficulty)                             | missing | Needs difficulty and death handling first                     | P3       | W4   |
| Slash commands (gamemode, give, tp, time, weather, locate, fill…)     | missing | No chat or command parser; useful for testing as much as play | P2       | W3   |
| Game rules (keepInventory, mobGriefing, doDaylightCycle…)             | missing | No per-world rule toggles                                     | P2       | W3   |
| World creation options (seed, structures on/off, bonus chest, cheats) | partial | Seed, size, preset and mode; no structure/bonus/cheat toggles | P3       | W4   |

### 17. Audio & visuals

| Feature                                                       | Status  | Notes (this codebase)                                                      | Priority | Wave |
| ------------------------------------------------------------- | ------- | -------------------------------------------------------------------------- | -------- | ---- |
| Procedural sound effects and music                            | partial | Synthesised SFX and music; no per-mob voices, discs or biome ambience      | P3       | W4   |
| Particles (break, hit, ambient)                               | have    | Particle system in renderer; no weather or falling-leaf particles (1.21.5) | —        | —    |
| Dynamic lighting (block light propagation, day/night shading) | partial | Fake emissive values and directional shading; torches do not light terrain | P1       | W2   |
| Shadows and fancy graphics options                            | missing | Quality setting exists; no shadow maps or fancy leaves/water               | P3       | W4   |
| Vibrant Visuals / ray tracing (Bedrock)                       | wont-do | WebGPU TSL path is our renderer bet; no RTX-style mode planned             | —        | —    |
| Texture packs and custom skins/models                         | missing | Procedural atlas only, by design decision                                  | P3       | W5   |

## Sources

- Minecraft.net — Java Edition 26.4.1 release (2026-12-17), current version: https://www.minecraft.net/en-us/article/minecraft-java-edition-26-4-1
- Minecraft Wiki — Game drop (all drops incl. 2026 Tiny Takeover to Deep Freeze): https://minecraft.wiki/w/Game_drop
- Metabot — Java 26.4 content counts from game files (1,593 items, 1,166 blocks, 92 mobs, 68 biomes, 2,065 recipes, 43 enchantments, 127 advancements): https://metabot.gg/en/minecraft
- Minecraft.net — Java Edition 1.21 Tricky Trials (trial chambers, breeze, mace, crafter): https://www.minecraft.net/en-us/article/minecraft-java-edition-1-21
- Minecraft Wiki — Dimension (Overworld/Nether/End, Sift planned 2027): https://minecraft.wiki/w/Dimension
- Minecraft Wiki — Redstone components: https://minecraft.wiki/w/Redstone_components
- Minecraft Wiki — Settings/accessibility (closed captions, text-to-speech): https://minecraft.wiki/w/Setting
- Villager trades — 13 professions, levels, restocking, wandering trader: https://minecraft.pl/en/wiki/trading/villager-trades
- 2026 drops recap — Tiny Takeover, Chaos Cubed, Wilderness Bound, Deep Freeze: https://www.sportskeeda.com/minecraft/minecraft-2026-recap-every-new-block-mob-biome-changes
- Version history — year-based numbering from 26.1, last 1.x was 1.21.11: https://minecraft.1337wiki.com/minecraft-versions/

## Machine-readable top gaps (for kanban seeding)

Format: `id | title | priority | est raw minutes`

```text
furnace-smelting | Furnace block + smelting + fuel (iron/gold/glass/cooked food stop bypassing it) | P1 | 240
chest-storage | Chest/barrel container block + container UI + save persistence | P1 | 180
bed-sleep-spawn | Bed block, sleep to skip night, set respawn point | P1 | 150
doors-gates | Doors, trapdoors, fence gates with open/close block state | P1 | 180
xp-levels | Experience orbs, levels and XP bar (mining, mobs, smelting) | P1 | 180
farming-crops | Hoe, farmland, wheat/carrot/potato crops, growth, bone meal | P1 | 300
armor | Armour slots, leather/iron/diamond sets, defence and worn rendering | P1 | 240
complete-tool-tiers | Iron/diamond axe+shovel, diamond sword, per-block minimum tool tier | P1 | 90
creeper-spider | Creeper with explosion system + spider with wall climbing | P1 | 180
cow-breeding-shearing | Cow, animal breeding/babies, shearing wool, milking | P1 | 240
light-propagation | Real block-light propagation so torches light terrain and gate spawns | P1 | 300
block-shapes | Slabs, stairs, walls, fences in mesher, collision and raycast | P1 | 360
flowing-fluids-lava | Flowing water simulation + lava block, damage and obsidian generation | P1 | 360
buckets | Bucket item: pick up and place water/lava, milk cows | P1 | 90
villages-trading-lite | Village structures, villager NPCs, emerald trading with 3-4 professions | P1 | 480
more-blocks-ores-woods | Copper/redstone/lapis/emerald ores, 3+ wood types, stone variants, recipe expansion | P1 | 240
bow-projectiles | Projectile system, bow and arrows, skeleton ranged AI | P1 | 240
redstone-lite | Redstone dust, lever/button/plate, powered doors and lamps | P2 | 360
enchanting-anvil | Enchanting table with bookshelves, lapis, anvil repair/rename | P2 | 300
progression-fixes | Guarantee diamond in small worlds, loot chests in ruins, fix ambient mob spawn | P1 | 150
```
