# Next Wave — Top 100 Features (PROPOSAL for Jo to reprioritize)

> **Status: PROPOSAL, not a decision.** Jo will do initial prioritization in the touch-drag UI
> (`mc-mobile-feature-prioritization`); seed data: `~/workspace/your_files/mc-mobile/top100-seed.json`.
> All 100 belong to ONE next wave, split across milestones M1-M6 (~16-17 each, dependency-ordered,
> each a coherent shippable slice). Rank = proposed priority order (dependency-aware).
> Source pool: `docs/FEATURE-IDEAS-1000.md`. Requested by Jo 2026-12-18 01:23 IST.

## How to read estimates

Raw effort = naive single-agent minutes. Adjusted median = raw x task-class multiplier from the
estimation model (overall x0.31; research .34, bugfix .54, shell-ui .50, integration .43,
renderer .70, worldgen-save .44, mobs-survival .48). Kanban p10 = 0.3x median, p90 = 3.3x median.
Impact 1-5 (5 = game-changing).

## Milestone summary (proposed)

| Milestone | Theme | Count | Total adjusted minutes |
|---|---|---:|---:|
| M1 (ranks 1-17) | Foundations, trust & feel — fix known defects, lighting/fluids, survival substrate | 17 | 2181 |
| M2 (ranks 18-34) | Survival core — iconic mobs, combat, farming, stations, enchanting | 17 | 3334 |
| M3 (ranks 35-51) | World & exploration — streaming, biomes, caves, villages, travel | 17 | 4937 |
| M4 (ranks 52-68) | Building & automation — block palette, redstone, creative tools | 17 | 5584 |
| M5 (ranks 69-84) | Dimensions, bosses & endgame — nether, end, wither, deep dark | 16 | 6315 |
| M6 (ranks 85-100) | Together & everywhere — multiplayer, APK/RN, modding, accessibility, beyond-vanilla | 16 | 6346 |
| **Total** | **One next wave** | **100** | **28697** |

## Ranked top 100

| Rank | Feature | Category | Impact | Raw min | Class x | Adjusted median min | Milestone | Dependencies | Rationale |
|---:|---|---|---:|---:|---|---:|---|---|---|
| 1 | Ambient mob-spawn fix (integer coords) | Performance, Tech, Saves & Engine | 5 | 90 | bugfix x0.54 | 49 | M1 | — | Known defect: hostiles/passives may not spawn correctly; survival depends on it |
| 2 | Save quarantine for corrupt/incompatible saves | Performance, Tech, Saves & Engine | 5 | 180 | worldgen-save x0.44 | 79 | M1 | — | Never overwrite a player's world; trust foundation |
| 3 | Unified versioned export/import format | Performance, Tech, Saves & Engine | 5 | 240 | worldgen-save x0.44 | 106 | M1 | Save quarantine | One format kills the two-format confusion, enables sharing |
| 4 | Offline precache manifest for hashed chunks | Platform, PWA & React Native | 5 | 180 | integration x0.43 | 77 | M1 | — | Guarantees offline-after-first-visit PWA promise |
| 5 | Compass/minimap orientation fix | UI, UX & Quality of Life | 4 | 60 | bugfix x0.54 | 32 | M1 | — | Known mirrored-compass defect confuses navigation |
| 6 | Death-state reload consistency | Survival Systems | 4 | 120 | bugfix x0.54 | 65 | M1 | Save quarantine | Death must persist identically across reload |
| 7 | Diamond/progression ore guarantee | Worldgen, Biomes & Terrain | 5 | 150 | worldgen-save x0.44 | 66 | M1 | — | ~25% of 48-worlds lack diamond: progression soft-lock |
| 8 | Lighting engine (block + sky flood-fill) | Visuals, Lighting & Atmosphere | 5 | 600 | renderer x0.70 | 420 | M1 | — | Torches/caves/night only read correctly with real light |
| 9 | Dynamic held-torch light | Visuals, Lighting & Atmosphere | 4 | 240 | renderer x0.70 | 168 | M1 | Lighting engine | Exploring caves with a torch feels magical on mobile |
| 10 | Water flow simulation | Performance, Tech, Saves & Engine | 5 | 480 | worldgen-save x0.44 | 211 | M1 | — | Flowing water unlocks farms, falls, buckets, swimming feel |
| 11 | Swimming + buoyancy physics | Performance, Tech, Saves & Engine | 4 | 300 | mobs-survival x0.48 | 144 | M1 | Water flow | Water traversal parity; drowning needs it |
| 12 | Falling blocks (sand/gravel gravity) | Performance, Tech, Saves & Engine | 4 | 240 | worldgen-save x0.44 | 106 | M1 | — | Mining/desert/cave-in feel; TNT/sand machines later |
| 13 | Block hardness + correct-tool mining times | Survival Systems | 5 | 300 | mobs-survival x0.48 | 144 | M1 | — | Core survival pacing: tools must matter per material |
| 14 | Tool durability + breaking | Survival Systems | 4 | 240 | mobs-survival x0.48 | 115 | M1 | Mining times | Resource sink that makes crafting loop repeat |
| 15 | Status effects framework | Survival Systems | 5 | 360 | mobs-survival x0.48 | 173 | M1 | — | Poison/regen/speed substrate for mobs, food, potions |
| 16 | XP points, orbs + levels | Survival Systems | 5 | 300 | mobs-survival x0.48 | 144 | M1 | — | Progression currency for enchanting/anvil |
| 17 | Real-device WebGPU/touch/audio verification pass | Platform, PWA & React Native | 5 | 240 | research x0.34 | 82 | M1 | — | Jo's realme RMX3741 is the target; unverified = unknown |
| 18 | Creeper | Mobs & Entities | 5 | 300 | mobs-survival x0.48 | 144 | M2 | Status effects, mob spawn fix | Iconic mob; night danger + gunpowder economy |
| 19 | Spider + wall-climbing | Mobs & Entities | 4 | 300 | mobs-survival x0.48 | 144 | M2 | Mob spawn fix | Vertical threat variety, string economy |
| 20 | Enderman (teleport, stare aggro) | Mobs & Entities | 5 | 360 | mobs-survival x0.48 | 173 | M2 | — | Iconic mob, ender-pearl progression gate |
| 21 | Bow + arrows | Items, Tools, Weapons & Armor | 5 | 360 | mobs-survival x0.48 | 173 | M2 | — | Ranged combat vs skeletons/creepers |
| 22 | Shield + blocking | Items, Tools, Weapons & Armor | 4 | 300 | mobs-survival x0.48 | 144 | M2 | — | Defensive combat depth, skeleton counter |
| 23 | Armor sets (leather/iron/diamond) + armor points | Items, Tools, Weapons & Armor | 5 | 480 | mobs-survival x0.48 | 230 | M2 | Mining times | Survival progression backbone |
| 24 | Bed: sleep, night skip, set spawn | Blocks & Building Materials | 5 | 300 | mobs-survival x0.48 | 144 | M2 | Death consistency | Night skip + spawn control, phantom counter later |
| 25 | Farming: wheat/carrot/potato + farmland hydration | Survival Systems | 5 | 600 | mobs-survival x0.48 | 288 | M2 | — | Renewable food loop, village life |
| 26 | Animal breeding + baby growth | Survival Systems | 4 | 360 | mobs-survival x0.48 | 173 | M2 | Farming | Renewable meat/wool/leather economy |
| 27 | Fishing rod + loot | Items, Tools, Weapons & Armor | 4 | 300 | mobs-survival x0.48 | 144 | M2 | Water/swimming | Chill food/treasure loop, mobile-friendly |
| 28 | Furnace block + smelting UI (placeable station) | Blocks & Building Materials | 5 | 360 | shell-ui x0.50 | 180 | M2 | — | Placeable station parity vs tap-to-craft abstraction |
| 29 | Chest block + storage UI | Blocks & Building Materials | 5 | 360 | shell-ui x0.50 | 180 | M2 | — | Storage is survival's backbone; loot needs it |
| 30 | Crafting table block (3x3 shaped recipes) | Crafting, Progression & Economy | 5 | 480 | shell-ui x0.50 | 240 | M2 | — | Vanilla crafting parity, recipe depth |
| 31 | Recipe book (unlock, search, craft-from-book) | Crafting, Progression & Economy | 4 | 360 | shell-ui x0.50 | 180 | M2 | Crafting table | Discoverability on small screens |
| 32 | Enchanting table + bookshelves | Survival Systems | 5 | 600 | mobs-survival x0.48 | 288 | M2 | XP, bookshelf block | XP sink, gear progression, lapis economy |
| 33 | Anvil (repair/rename/combine) | Survival Systems | 4 | 360 | mobs-survival x0.48 | 173 | M2 | Enchanting, XP | Gear maintenance loop with enchanting |
| 34 | Weather: rain, thunder, lightning | Survival Systems | 4 | 480 | renderer x0.70 | 336 | M2 | Lighting | Atmosphere + lightning-rod/fire gameplay hooks |
| 35 | Infinite chunk streaming | Worldgen, Biomes & Terrain | 5 | 1200 | worldgen-save x0.44 | 528 | M3 | Chunk meshing (exists), save format | Removes 96-block world cap; biggest exploration unlock |
| 36 | Ocean + river biomes with kelp/seagrass | Worldgen, Biomes & Terrain | 5 | 600 | worldgen-save x0.44 | 264 | M3 | Chunk streaming, swimming | Water worlds, boats, monuments need oceans |
| 37 | Desert + savanna + jungle biomes | Worldgen, Biomes & Terrain | 5 | 720 | worldgen-save x0.44 | 317 | M3 | Chunk streaming | Biome variety is exploration's reward |
| 38 | Taiga/snowy/badlands/swamp biomes | Worldgen, Biomes & Terrain | 4 | 720 | worldgen-save x0.44 | 317 | M3 | Chunk streaming | Completes overworld biome set |
| 39 | Large cave systems + aquifers | Worldgen, Biomes & Terrain | 5 | 720 | worldgen-save x0.44 | 317 | M3 | Chunk streaming, lighting | Caving is core Minecraft; ores need depth |
| 40 | Lush + dripstone cave biomes | Worldgen, Biomes & Terrain | 4 | 480 | worldgen-save x0.44 | 211 | M3 | Large caves | Beautiful caves, glow berries, dripstone |
| 41 | Full wood sets (spruce/birch/jungle/acacia/dark oak/cherry) | Worldgen, Biomes & Terrain | 4 | 600 | worldgen-save x0.44 | 264 | M3 | Biomes | Building palette + biome identity |
| 42 | New ores: redstone, lapis, copper, emerald, deepslate variants | Worldgen, Biomes & Terrain | 5 | 480 | worldgen-save x0.44 | 211 | M3 | Large caves | Feeds redstone/enchanting/economy systems |
| 43 | Village (plains) with villagers + trades | Structures & Dungeons | 5 | 900 | mobs-survival x0.48 | 432 | M3 | Farming, chest, bed | Emerald economy, beds, farms, life |
| 44 | Villager professions, workstations, leveling | Crafting, Progression & Economy | 4 | 600 | mobs-survival x0.48 | 288 | M3 | Village | Trade progression depth |
| 45 | Desert pyramid + jungle temple | Structures & Dungeons | 4 | 600 | worldgen-save x0.44 | 264 | M3 | Biomes, loot tables | Trap loot exploration |
| 46 | Mineshaft + dungeon spawner rooms | Structures & Dungeons | 4 | 600 | worldgen-save x0.44 | 264 | M3 | Large caves | Underground exploration + spawner farms |
| 47 | Loot tables system | Structures & Dungeons | 4 | 300 | worldgen-save x0.44 | 132 | M3 | Chest | Weighted loot substrate for all structures |
| 48 | Minimap + full map + waypoints | UI, UX & Quality of Life | 5 | 600 | shell-ui x0.50 | 300 | M3 | Chunk streaming, compass fix | Navigation at streaming scale; mobile essential |
| 49 | Boat + minecart/rails basics | Items, Tools, Weapons & Armor | 4 | 720 | integration x0.43 | 310 | M3 | Ocean/rivers | Travel infrastructure for big worlds |
| 50 | Wolf + cat taming (pets) | Mobs & Entities | 4 | 480 | mobs-survival x0.48 | 230 | M3 | Breeding | Emotional hook, creeper deterrent, companions |
| 51 | Horse riding + saddle | Mobs & Entities | 4 | 600 | mobs-survival x0.48 | 288 | M3 | Breeding | Land travel speed, mount progression |
| 52 | Stairs/slabs/walls/fences/gates set | Blocks & Building Materials | 5 | 720 | renderer x0.70 | 504 | M4 | — | Building expressiveness jump; block-state system |
| 53 | Doors/trapdoors/ladders | Blocks & Building Materials | 5 | 600 | integration x0.43 | 258 | M4 | Block states | Functional building: entrances, climbing |
| 54 | Signs, banners, item frames, paintings, flower pots | Blocks & Building Materials | 4 | 600 | shell-ui x0.50 | 300 | M4 | — | Personalization + labeling storage |
| 55 | Colored blocks: wool/carpet/stained glass/terracotta/concrete (16 dyes) | Blocks & Building Materials | 5 | 720 | renderer x0.70 | 504 | M4 | Dye items | Color palette is building's core ask |
| 56 | Copper family + oxidation + lightning rod | Blocks & Building Materials | 4 | 600 | worldgen-save x0.44 | 264 | M4 | Copper ore, weather | Living building material, storm gameplay |
| 57 | Lanterns, candles, campfires (light + cooking) | Blocks & Building Materials | 4 | 480 | renderer x0.70 | 336 | M4 | Lighting | Cozy lighting + campfire cooking |
| 58 | Redstone dust + torch + lever/button/pressure plate | Redstone & Automation | 5 | 900 | integration x0.43 | 387 | M4 | Block states | Automation substrate; doors/lamps/TNT |
| 59 | Repeater, comparator, observer | Redstone & Automation | 5 | 720 | integration x0.43 | 310 | M4 | Redstone basics | Real circuits: delay, compare, detect |
| 60 | Piston + sticky piston (+ slime/honey blocks) | Redstone & Automation | 5 | 900 | integration x0.43 | 387 | M4 | Redstone basics | Secret doors, farms, flying machines |
| 61 | Hopper + dispenser + dropper | Redstone & Automation | 5 | 720 | integration x0.43 | 310 | M4 | Chest, redstone | Item logistics: sorters, auto-smelters, farms |
| 62 | TNT + explosions (chain, griefing toggle) | Blocks & Building Materials | 4 | 480 | mobs-survival x0.48 | 230 | M4 | Falling blocks | Iconic; mining, cannons, creeper parity |
| 63 | Creative tools: fill/copy-paste/undo/brush/mirror | Creative Tools & Building UX | 5 | 900 | shell-ui x0.50 | 450 | M4 | — | Creative default mode deserves real tools |
| 64 | Structure templates: save/load/rotate builds | Creative Tools & Building UX | 4 | 600 | worldgen-save x0.44 | 264 | M4 | Export format | Share builds; structure-block parity |
| 65 | Photo mode + screenshot sharing | Creative Tools & Building UX | 4 | 360 | shell-ui x0.50 | 180 | M4 | — | Showcase builds, viral sharing loop |
| 66 | Advancement tree + toasts | Meta, Achievements, Objectives & Retention | 4 | 720 | shell-ui x0.50 | 360 | M4 | XP | Guided progression beyond objectives list |
| 67 | Statistics + collection/bestiary logs | Meta, Achievements, Objectives & Retention | 3 | 480 | shell-ui x0.50 | 240 | M4 | Advancements | Completionist retention, discovery tracking |
| 68 | Tutorial onboarding + codex/help | UI, UX & Quality of Life | 5 | 600 | shell-ui x0.50 | 300 | M4 | — | New players bounce without guidance |
| 69 | Nether dimension + portal linking | Dimensions, Portals & Endgame | 5 | 1200 | worldgen-save x0.44 | 528 | M5 | Chunk streaming, save format | Second world: fortress, blaze, quartz, netherite |
| 70 | Nether biomes + wood/stone sets | Dimensions, Portals & Endgame | 4 | 900 | worldgen-save x0.44 | 396 | M5 | Nether | Nether identity beyond red cave |
| 71 | Blaze, ghast, wither skeleton, piglin + bartering | Mobs & Entities | 5 | 900 | mobs-survival x0.48 | 432 | M5 | Nether | Nether ecology + brewing/trade gates |
| 72 | Nether fortress + bastion remnant | Structures & Dungeons | 5 | 900 | worldgen-save x0.44 | 396 | M5 | Nether, loot tables | Endgame loot destinations |
| 73 | Brewing stand + potions (splash/lingering) | Survival Systems | 5 | 720 | mobs-survival x0.48 | 346 | M5 | Blaze, status effects | Buff system depth, witch/raid counters |
| 74 | Stronghold + end portal | Structures & Dungeons | 5 | 720 | worldgen-save x0.44 | 317 | M5 | Enderman (eyes), loot | Endgame gate structure |
| 75 | End dimension + ender dragon boss | Dimensions, Portals & Endgame | 5 | 1200 | mobs-survival x0.48 | 576 | M5 | Stronghold, bow | The win condition; credits moment |
| 76 | End cities + elytra + shulker boxes | Dimensions, Portals & Endgame | 5 | 900 | worldgen-save x0.44 | 396 | M5 | End/dragon | Flight endgame + portable storage |
| 77 | Elytra flight + firework boost | Items, Tools, Weapons & Armor | 5 | 600 | integration x0.43 | 258 | M5 | End cities | Traversal revolution, world feels new |
| 78 | Wither boss + beacon | Dimensions, Portals & Endgame | 4 | 900 | mobs-survival x0.48 | 432 | M5 | Wither skeletons | Second boss, area-buff endgame |
| 79 | Ocean monument + guardians + conduit | Structures & Dungeons | 4 | 900 | worldgen-save x0.44 | 396 | M5 | Ocean, swimming | Underwater endgame destination |
| 80 | Woodland mansion + pillager outpost + raids | Structures & Dungeons | 4 | 900 | mobs-survival x0.48 | 432 | M5 | Village | Illager arc, totem of undying economy |
| 81 | Deep dark + ancient city + warden | Worldgen, Biomes & Terrain | 5 | 1200 | mobs-survival x0.48 | 576 | M5 | Large caves, sculk | Horror endgame, swift-sneak loot |
| 82 | Trial chambers + mace | Structures & Dungeons | 4 | 900 | worldgen-save x0.44 | 396 | M5 | Loot, copper | Replayable combat dungeon |
| 83 | Netherite tier + smithing upgrades/trims | Crafting, Progression & Economy | 4 | 600 | mobs-survival x0.48 | 288 | M5 | Nether, ancient debris | Top gear tier + cosmetic trims |
| 84 | Hardcore mode + difficulty levels | Survival Systems | 3 | 300 | shell-ui x0.50 | 150 | M5 | Death consistency | Challenge modes for veterans |
| 85 | LAN + room-code multiplayer (WebRTC P2P) | Multiplayer & Social | 5 | 1800 | integration x0.43 | 774 | M6 | Save format, deterministic sim | Playing together is Minecraft's multiplier |
| 86 | Player skins, nameplates, chat, emotes | Multiplayer & Social | 4 | 720 | shell-ui x0.50 | 360 | M6 | Multiplayer | Social identity layer |
| 87 | Shared-world permissions + claim protection | Multiplayer & Social | 4 | 720 | integration x0.43 | 310 | M6 | Multiplayer | Anti-grief trust for shared worlds |
| 88 | Co-op objectives, sleep voting, waypoints sharing | Multiplayer & Social | 4 | 600 | integration x0.43 | 258 | M6 | Multiplayer, map | Co-op quality of life |
| 89 | Mini-games: spleef, build battle, parkour race | Multiplayer & Social | 4 | 1200 | integration x0.43 | 516 | M6 | Multiplayer, creative tools | Party content, retention |
| 90 | Expo WebView APK (installable Android) | Platform, PWA & React Native | 5 | 600 | integration x0.43 | 258 | M6 | Offline precache | Jo installs on phone; Spike A productized |
| 91 | Native RN + WebGPU spike-to-product decision | Platform, PWA & React Native | 4 | 900 | research x0.34 | 306 | M6 | Device verification | True native path if WebView limits bite |
| 92 | World sharing links + QR codes | Platform, PWA & React Native | 4 | 480 | integration x0.43 | 206 | M6 | Export format | Viral loop: share seed/world in one tap |
| 93 | Data-driven registries (blocks/items/recipes/mobs JSON) | Modding, Data, Commands & Creator Tools | 5 | 900 | integration x0.43 | 387 | M6 | — | Modding substrate; content velocity |
| 94 | Texture/sound packs + mod loader | Modding, Data, Commands & Creator Tools | 4 | 900 | integration x0.43 | 387 | M6 | Data registries | Creator ecosystem |
| 95 | Commands (/give /tp /fill /summon /locate) + console | Modding, Data, Commands & Creator Tools | 4 | 720 | shell-ui x0.50 | 360 | M6 | — | Creator/admin power, map-making |
| 96 | Adventure mode + map-making kit | Modding, Data, Commands & Creator Tools | 4 | 720 | integration x0.43 | 310 | M6 | Commands, templates | User-made maps = endless content |
| 97 | Accessibility pack: remap, gamepad, captions, colorblind, UI scale | Accessibility & Input | 5 | 900 | shell-ui x0.50 | 450 | M6 | — | More players can play; store requirements |
| 98 | Hebrew RTL + localization framework | Accessibility & Input | 4 | 720 | shell-ui x0.50 | 360 | M6 | — | Jo's locale first; i18n substrate |
| 99 | Seasons + temperature/thirst (beyond-vanilla survival) | Beyond-Vanilla Wildcards | 3 | 1200 | mobs-survival x0.48 | 576 | M6 | Weather, biomes | Differentiator beyond parity, opt-in |
| 100 | Sky dimension (floating islands) | Beyond-Vanilla Wildcards | 4 | 1200 | worldgen-save x0.44 | 528 | M6 | Chunk streaming, elytra | Beyond-vanilla flagship exploration |

## Notes for reprioritization

- Known residuals from the M0-M8 verification pass are ranks 1-7 (mob-spawn, save quarantine,
  export format, offline precache, compass, death reload, diamond guarantee) — fixing trust
  defects before new content is the strongest recommendation in this proposal.
- Dependency spine: lighting/fluids (M1) -> survival stations (M2) -> chunk streaming (M3)
  -> redstone/block-states (M4) -> dimensions (M5) -> multiplayer/modding (M6). Moving an item
  earlier than its dependencies is the main thing to check when reprioritizing.
- Multiplayer is deliberately last: it multiplies the cost of every unsettled system before it.
- Nothing here is implemented by this proposal; kanban tasks `top100-001..top100-100` are backlog.
