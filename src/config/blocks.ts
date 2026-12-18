/**
 * Block registry — the extension point of the voxel world.
 * Ids are append-only forever (saves depend on them); never reuse an id.
 * Metadata is data, not code: mesher, physics, raycast, HUD, audio and
 * progression all read these fields instead of hard-coding block behaviour.
 */

export type Transparency = 'opaque' | 'cutout' | 'translucent' | 'invisible';
export type ToolKind = 'none' | 'pickaxe' | 'axe' | 'shovel' | 'sword' | 'hoe' | 'bow';
/** Render/collision shape; mesher draws partial boxes for non-cube shapes. */
export type BlockShape =
  | 'cube'
  | 'cross'
  | 'slab'
  | 'stairs'
  | 'fence'
  | 'door'
  | 'trapdoor'
  | 'bed'
  | 'ladder'
  | 'sign'
  | 'crop';
export type SoundMaterial = 'grass' | 'dirt' | 'stone' | 'wood' | 'sand' | 'glass' | 'leaves' | 'water' | 'plant';

export interface BlockTiles {
  readonly top: string;
  readonly side: string;
  readonly bottom: string;
}

export interface BlockDef {
  readonly name: string;
  /** Flat colours: UI swatches, particles, minimap, fallback rendering. */
  readonly top: number;
  readonly side: number;
  readonly bottom: number;
  readonly ui: string;
  /** Procedural texture-atlas tile keys per face. */
  readonly tiles: BlockTiles;
  readonly transparency: Transparency;
  /** Collides with bodies. Water/flowers/torch do not. */
  readonly solid: boolean;
  /** Can be selected/placed by the player. */
  readonly placeable: boolean;
  /** Seconds to break by hand in survival; Infinity = unbreakable. */
  readonly hardness: number;
  readonly tool: ToolKind;
  /** Item id dropped when broken (see config/items.ts), null = nothing. */
  readonly drop: string | null;
  readonly sound: SoundMaterial;
  /** Fake emissive level 0-15 (no light propagation yet). */
  readonly emissive: number;
  readonly liquid: boolean;
  /** Falls when unsupported (sand/gravel). */
  readonly gravity: boolean;
  /** Rendered as a small cross/quad instead of a full cube. */
  readonly cross: boolean;
  readonly shape: BlockShape;
  /** Interaction kind opened/toggled by use-action, if any. */
  readonly interact: 'chest' | 'furnace' | 'door' | 'bed' | 'crafting-table' | 'sign' | null;
}

export const AIR = 0;

function def(
  partial: Partial<BlockDef> & Pick<BlockDef, 'name' | 'top' | 'side' | 'bottom' | 'ui' | 'tiles'>,
): BlockDef {
  return Object.freeze({
    transparency: 'opaque',
    solid: true,
    placeable: true,
    hardness: 0.6,
    tool: 'none',
    drop: null,
    sound: 'stone',
    emissive: 0,
    liquid: false,
    gravity: false,
    cross: false,
    shape: partial.cross ? 'cross' : 'cube',
    interact: null,
    ...partial,
  });
}

const t = (top: string, side: string, bottom: string): BlockTiles => Object.freeze({ top, side, bottom });
const same = (tile: string): BlockTiles => t(tile, tile, tile);

export const BLOCK = Object.freeze({
  grass: 1,
  dirt: 2,
  stone: 3,
  planks: 4,
  sand: 5,
  log: 6,
  leaves: 7,
  cobble: 8,
  brick: 9,
  snow: 10,
  glass: 11,
  water: 12,
  gravel: 13,
  coalOre: 14,
  ironOre: 15,
  goldOre: 16,
  diamondOre: 17,
  flower: 18,
  torch: 19,
  bedrock: 20,
  sandstone: 21,
  clay: 22,
  chest: 23,
  furnace: 24,
  door: 25,
  trapdoor: 26,
  fenceGate: 27,
  bed: 28,
  ladder: 29,
  craftingTable: 30,
  farmland: 31,
  wheatCrop: 32,
  carrotCrop: 33,
  potatoCrop: 34,
  lava: 35,
  stairs: 36,
  slab: 37,
  fence: 38,
  sign: 39,
  mud: 40,
  jungleLog: 41,
  jungleLeaves: 42,
  acaciaLog: 43,
  acaciaLeaves: 44,
} as const);

export const BLOCKS: Readonly<Record<number, BlockDef>> = Object.freeze({
  [BLOCK.grass]: def({
    name: 'Grass',
    top: 0x71b84e,
    side: 0x8f6d3f,
    bottom: 0x8a5f3c,
    ui: '#71b84e',
    tiles: t('grass_top', 'grass_side', 'dirt'),
    hardness: 0.45,
    tool: 'shovel',
    drop: 'block:dirt',
    sound: 'grass',
  }),
  [BLOCK.dirt]: def({
    name: 'Dirt',
    top: 0x9c6b44,
    side: 0x8a5a38,
    bottom: 0x8a5a38,
    ui: '#9c6b44',
    tiles: same('dirt'),
    hardness: 0.4,
    tool: 'shovel',
    drop: 'block:dirt',
    sound: 'dirt',
  }),
  [BLOCK.stone]: def({
    name: 'Stone',
    top: 0xa0a0a0,
    side: 0x909090,
    bottom: 0x808080,
    ui: '#909090',
    tiles: same('stone'),
    hardness: 1.6,
    tool: 'pickaxe',
    drop: 'block:cobble',
    sound: 'stone',
  }),
  [BLOCK.planks]: def({
    name: 'Planks',
    top: 0xbe9558,
    side: 0xb28a50,
    bottom: 0xa87f49,
    ui: '#b28a50',
    tiles: same('planks'),
    hardness: 0.9,
    tool: 'axe',
    drop: 'block:planks',
    sound: 'wood',
  }),
  [BLOCK.sand]: def({
    name: 'Sand',
    top: 0xe3d69b,
    side: 0xdcc98e,
    bottom: 0xd3bd7d,
    ui: '#e3d69b',
    tiles: same('sand'),
    hardness: 0.35,
    tool: 'shovel',
    drop: 'block:sand',
    sound: 'sand',
    gravity: true,
  }),
  [BLOCK.log]: def({
    name: 'Log',
    top: 0xb59a5e,
    side: 0x6b4f2a,
    bottom: 0xb59a5e,
    ui: '#6b4f2a',
    tiles: t('log_top', 'log_side', 'log_top'),
    hardness: 1.0,
    tool: 'axe',
    drop: 'block:log',
    sound: 'wood',
  }),
  [BLOCK.leaves]: def({
    name: 'Leaves',
    top: 0x3f7d2e,
    side: 0x356b27,
    bottom: 0x2c5c21,
    ui: '#3f7d2e',
    tiles: same('leaves'),
    transparency: 'cutout',
    hardness: 0.15,
    drop: 'apple',
    sound: 'leaves',
  }),
  [BLOCK.cobble]: def({
    name: 'Cobblestone',
    top: 0x8d8d8d,
    side: 0x7d7d7d,
    bottom: 0x6e6e6e,
    ui: '#7d7d7d',
    tiles: same('cobble'),
    hardness: 1.8,
    tool: 'pickaxe',
    drop: 'block:cobble',
    sound: 'stone',
  }),
  [BLOCK.brick]: def({
    name: 'Brick',
    top: 0xa8543f,
    side: 0x9c4a36,
    bottom: 0x8a4030,
    ui: '#9c4a36',
    tiles: same('brick'),
    hardness: 1.8,
    tool: 'pickaxe',
    drop: 'block:brick',
    sound: 'stone',
  }),
  [BLOCK.snow]: def({
    name: 'Snow',
    top: 0xf4f8f8,
    side: 0xe8f0f0,
    bottom: 0xdce8e8,
    ui: '#f4f8f8',
    tiles: same('snow'),
    hardness: 0.3,
    tool: 'shovel',
    drop: 'block:snow',
    sound: 'sand',
  }),
  [BLOCK.glass]: def({
    name: 'Glass',
    top: 0xd6f2f5,
    side: 0xc4e8ec,
    bottom: 0xd6f2f5,
    ui: '#c4e8ec',
    tiles: same('glass'),
    transparency: 'translucent',
    hardness: 0.25,
    drop: null,
    sound: 'glass',
  }),
  [BLOCK.water]: def({
    name: 'Water',
    top: 0x2f6fd6,
    side: 0x2a63c4,
    bottom: 0x2458b0,
    ui: '#2f6fd6',
    tiles: same('water'),
    transparency: 'translucent',
    solid: false,
    placeable: false,
    hardness: Infinity,
    drop: null,
    sound: 'water',
    liquid: true,
  }),
  [BLOCK.gravel]: def({
    name: 'Gravel',
    top: 0x8a817c,
    side: 0x7a716c,
    bottom: 0x6a615c,
    ui: '#7a716c',
    tiles: same('gravel'),
    hardness: 0.45,
    tool: 'shovel',
    drop: 'block:gravel',
    sound: 'dirt',
    gravity: true,
  }),
  [BLOCK.coalOre]: def({
    name: 'Coal Ore',
    top: 0x8f8f8f,
    side: 0x858585,
    bottom: 0x7a7a7a,
    ui: '#555555',
    tiles: same('coal_ore'),
    hardness: 2.2,
    tool: 'pickaxe',
    drop: 'coal',
    sound: 'stone',
  }),
  [BLOCK.ironOre]: def({
    name: 'Iron Ore',
    top: 0xa89a8c,
    side: 0x9c8e80,
    bottom: 0x8c7e70,
    ui: '#c8a583',
    tiles: same('iron_ore'),
    hardness: 2.6,
    tool: 'pickaxe',
    drop: 'raw-iron',
    sound: 'stone',
  }),
  [BLOCK.goldOre]: def({
    name: 'Gold Ore',
    top: 0xb8a888,
    side: 0xa89878,
    bottom: 0x988868,
    ui: '#f2d24b',
    tiles: same('gold_ore'),
    hardness: 2.6,
    tool: 'pickaxe',
    drop: 'raw-gold',
    sound: 'stone',
  }),
  [BLOCK.diamondOre]: def({
    name: 'Diamond Ore',
    top: 0x9fc8c8,
    side: 0x8fb8b8,
    bottom: 0x7fa8a8,
    ui: '#5fe8e0',
    tiles: same('diamond_ore'),
    hardness: 3.2,
    tool: 'pickaxe',
    drop: 'diamond',
    sound: 'stone',
    emissive: 2,
  }),
  [BLOCK.flower]: def({
    name: 'Flower',
    top: 0xe84f6f,
    side: 0x3f7d2e,
    bottom: 0x3f7d2e,
    ui: '#e84f6f',
    tiles: same('flower'),
    transparency: 'cutout',
    solid: false,
    hardness: 0.05,
    drop: 'block:flower',
    sound: 'plant',
    cross: true,
  }),
  [BLOCK.torch]: def({
    name: 'Torch',
    top: 0xffc84f,
    side: 0x8a5a38,
    bottom: 0x6b4f2a,
    ui: '#ffc84f',
    tiles: same('torch'),
    transparency: 'cutout',
    solid: false,
    hardness: 0.05,
    drop: 'block:torch',
    sound: 'wood',
    emissive: 14,
    cross: true,
  }),
  [BLOCK.bedrock]: def({
    name: 'Bedrock',
    top: 0x3a3a3a,
    side: 0x333333,
    bottom: 0x2a2a2a,
    ui: '#333333',
    tiles: same('bedrock'),
    placeable: false,
    hardness: Infinity,
    drop: null,
    sound: 'stone',
  }),
  [BLOCK.sandstone]: def({
    name: 'Sandstone',
    top: 0xe0d2a0,
    side: 0xd8c894,
    bottom: 0xcdbc84,
    ui: '#d8c894',
    tiles: t('sandstone_top', 'sandstone_side', 'sandstone_top'),
    hardness: 1.0,
    tool: 'pickaxe',
    drop: 'block:sandstone',
    sound: 'stone',
  }),
  [BLOCK.clay]: def({
    name: 'Clay',
    top: 0xa8b0c0,
    side: 0x98a0b0,
    bottom: 0x8890a0,
    ui: '#98a0b0',
    tiles: same('clay'),
    hardness: 0.5,
    tool: 'shovel',
    drop: 'block:clay',
    sound: 'dirt',
  }),
  [BLOCK.chest]: def({
    name: 'Chest',
    top: 0xa87f49,
    side: 0x8a6a3e,
    bottom: 0x7d5f36,
    ui: '#a87f49',
    tiles: same('chest'),
    hardness: 1.0,
    tool: 'axe',
    drop: 'block:chest',
    sound: 'wood',
    interact: 'chest',
  }),
  [BLOCK.furnace]: def({
    name: 'Furnace',
    top: 0x6e6e6e,
    side: 0x5c5c5c,
    bottom: 0x4f4f4f,
    ui: '#5c5c5c',
    tiles: same('furnace'),
    hardness: 2.0,
    tool: 'pickaxe',
    drop: 'block:furnace',
    sound: 'stone',
    interact: 'furnace',
  }),
  [BLOCK.door]: def({
    name: 'Door',
    top: 0x8a6a3e,
    side: 0x7d5f36,
    bottom: 0x6b4f2a,
    ui: '#8a6a3e',
    tiles: same('door'),
    transparency: 'cutout',
    hardness: 0.8,
    tool: 'axe',
    drop: 'block:door',
    sound: 'wood',
    shape: 'door',
    interact: 'door',
  }),
  [BLOCK.trapdoor]: def({
    name: 'Trapdoor',
    top: 0xa87f49,
    side: 0x8a6a3e,
    bottom: 0x7d5f36,
    ui: '#a87f49',
    tiles: same('planks'),
    hardness: 0.8,
    tool: 'axe',
    drop: 'block:trapdoor',
    sound: 'wood',
    shape: 'trapdoor',
    interact: 'door',
  }),
  [BLOCK.fenceGate]: def({
    name: 'Fence Gate',
    top: 0xa87f49,
    side: 0x8a6a3e,
    bottom: 0x7d5f36,
    ui: '#b28a50',
    tiles: same('planks'),
    transparency: 'cutout',
    hardness: 0.8,
    tool: 'axe',
    drop: 'block:fence-gate',
    sound: 'wood',
    shape: 'fence',
    interact: 'door',
  }),
  [BLOCK.bed]: def({
    name: 'Bed',
    top: 0xc23b3b,
    side: 0x8a5a38,
    bottom: 0x6b4f2a,
    ui: '#c23b3b',
    tiles: t('bed', 'bed', 'planks'),
    hardness: 0.4,
    tool: 'axe',
    drop: 'block:bed',
    sound: 'wood',
    shape: 'bed',
    interact: 'bed',
  }),
  [BLOCK.ladder]: def({
    name: 'Ladder',
    top: 0xa87f49,
    side: 0x8a6a3e,
    bottom: 0x7d5f36,
    ui: '#a87f49',
    tiles: same('ladder'),
    transparency: 'cutout',
    solid: false,
    hardness: 0.3,
    tool: 'axe',
    drop: 'block:ladder',
    sound: 'wood',
    shape: 'ladder',
  }),
  [BLOCK.craftingTable]: def({
    name: 'Crafting Table',
    top: 0xb28a50,
    side: 0x8a6a3e,
    bottom: 0x7d5f36,
    ui: '#b28a50',
    tiles: t('crafting_table', 'crafting_table', 'planks'),
    hardness: 1.0,
    tool: 'axe',
    drop: 'block:crafting-table',
    sound: 'wood',
    interact: 'crafting-table',
  }),
  [BLOCK.farmland]: def({
    name: 'Farmland',
    top: 0x5c4028,
    side: 0x8a5a38,
    bottom: 0x8a5f3c,
    ui: '#5c4028',
    tiles: t('farmland', 'dirt', 'dirt'),
    placeable: false,
    hardness: 0.4,
    tool: 'shovel',
    drop: 'block:dirt',
    sound: 'dirt',
  }),
  [BLOCK.wheatCrop]: def({
    name: 'Wheat Crop',
    top: 0xd8b84f,
    side: 0xb89a3a,
    bottom: 0x8a7a2a,
    ui: '#d8b84f',
    tiles: same('wheat'),
    transparency: 'cutout',
    solid: false,
    placeable: false,
    hardness: 0.05,
    drop: 'wheat',
    sound: 'plant',
    cross: true,
    shape: 'crop',
  }),
  [BLOCK.carrotCrop]: def({
    name: 'Carrot Crop',
    top: 0xe07b2e,
    side: 0x4c9140,
    bottom: 0x356b27,
    ui: '#e07b2e',
    tiles: same('carrot_crop'),
    transparency: 'cutout',
    solid: false,
    placeable: false,
    hardness: 0.05,
    drop: 'carrot',
    sound: 'plant',
    cross: true,
    shape: 'crop',
  }),
  [BLOCK.potatoCrop]: def({
    name: 'Potato Crop',
    top: 0xc8a86a,
    side: 0x4c9140,
    bottom: 0x356b27,
    ui: '#c8a86a',
    tiles: same('potato_crop'),
    transparency: 'cutout',
    solid: false,
    placeable: false,
    hardness: 0.05,
    drop: 'potato',
    sound: 'plant',
    cross: true,
    shape: 'crop',
  }),
  [BLOCK.lava]: def({
    name: 'Lava',
    top: 0xf06a1e,
    side: 0xd65414,
    bottom: 0xb8430f,
    ui: '#f06a1e',
    tiles: same('lava'),
    transparency: 'translucent',
    solid: false,
    placeable: false,
    hardness: Infinity,
    drop: null,
    sound: 'water',
    emissive: 15,
    liquid: true,
  }),
  [BLOCK.stairs]: def({
    name: 'Stairs',
    top: 0xbe9558,
    side: 0xb28a50,
    bottom: 0xa87f49,
    ui: '#b28a50',
    tiles: same('planks'),
    hardness: 0.9,
    tool: 'axe',
    drop: 'block:stairs',
    sound: 'wood',
    shape: 'stairs',
  }),
  [BLOCK.slab]: def({
    name: 'Slab',
    top: 0xbe9558,
    side: 0xb28a50,
    bottom: 0xa87f49,
    ui: '#c8a86a',
    tiles: same('planks'),
    hardness: 0.9,
    tool: 'axe',
    drop: 'block:slab',
    sound: 'wood',
    shape: 'slab',
  }),
  [BLOCK.fence]: def({
    name: 'Fence',
    top: 0xa87f49,
    side: 0x8a6a3e,
    bottom: 0x7d5f36,
    ui: '#a87f49',
    tiles: same('planks'),
    transparency: 'cutout',
    hardness: 0.8,
    tool: 'axe',
    drop: 'block:fence',
    sound: 'wood',
    shape: 'fence',
  }),
  [BLOCK.sign]: def({
    name: 'Sign',
    top: 0xc8a86a,
    side: 0xa87f49,
    bottom: 0x8a6a3e,
    ui: '#c8a86a',
    tiles: same('sign'),
    transparency: 'cutout',
    solid: false,
    hardness: 0.4,
    tool: 'axe',
    drop: 'block:sign',
    sound: 'wood',
    shape: 'sign',
    interact: 'sign',
  }),
  [BLOCK.mud]: def({
    name: 'Mud',
    top: 0x4f3d2e,
    side: 0x453527,
    bottom: 0x3a2d21,
    ui: '#4f3d2e',
    tiles: same('mud'),
    hardness: 0.35,
    tool: 'shovel',
    drop: 'block:mud',
    sound: 'dirt',
  }),
  [BLOCK.jungleLog]: def({
    name: 'Jungle Log',
    top: 0xa88a5e,
    side: 0x5c4a2a,
    bottom: 0xa88a5e,
    ui: '#5c4a2a',
    tiles: t('log_top', 'jungle_log', 'log_top'),
    hardness: 1.0,
    tool: 'axe',
    drop: 'block:jungle-log',
    sound: 'wood',
  }),
  [BLOCK.jungleLeaves]: def({
    name: 'Jungle Leaves',
    top: 0x2e7d32,
    side: 0x276b2b,
    bottom: 0x1f5c24,
    ui: '#2e7d32',
    tiles: same('jungle_leaves'),
    transparency: 'cutout',
    hardness: 0.15,
    drop: 'apple',
    sound: 'leaves',
  }),
  [BLOCK.acaciaLog]: def({
    name: 'Acacia Log',
    top: 0xb59a5e,
    side: 0x7a6a5c,
    bottom: 0xb59a5e,
    ui: '#7a6a5c',
    tiles: t('log_top', 'acacia_log', 'log_top'),
    hardness: 1.0,
    tool: 'axe',
    drop: 'block:acacia-log',
    sound: 'wood',
  }),
  [BLOCK.acaciaLeaves]: def({
    name: 'Acacia Leaves',
    top: 0x6a9a3a,
    side: 0x5c8a32,
    bottom: 0x4c7a2a,
    ui: '#6a9a3a',
    tiles: same('acacia_leaves'),
    transparency: 'cutout',
    hardness: 0.15,
    drop: 'apple',
    sound: 'leaves',
  }),
});

export function blockDef(id: number): BlockDef | undefined {
  // Integer + own-property checks: '1' / 'toString' style lookups via
  // edited saves must never resolve through the prototype chain.
  return Number.isInteger(id) && Object.hasOwn(BLOCKS, id) ? BLOCKS[id] : undefined;
}

export function isKnownBlockId(id: number): boolean {
  return Number.isInteger(id) && (id === AIR || Object.hasOwn(BLOCKS, id));
}

export function isSolidBlock(id: number): boolean {
  return blockDef(id)?.solid ?? false;
}

export function isOpaqueBlock(id: number): boolean {
  return blockDef(id)?.transparency === 'opaque';
}

/** Default hotbar order (9 slots); players can reassign from the palette. */
export const HOTBAR_IDS: readonly number[] = Object.freeze([
  BLOCK.grass,
  BLOCK.dirt,
  BLOCK.stone,
  BLOCK.planks,
  BLOCK.log,
  BLOCK.sand,
  BLOCK.glass,
  BLOCK.brick,
  BLOCK.torch,
]);

/** Every placeable block, for the creative palette. */
export const PLACEABLE_IDS: readonly number[] = Object.freeze(
  Object.keys(BLOCKS)
    .map(Number)
    .filter((id) => BLOCKS[id]?.placeable), // integer keys iterate ascending
);
