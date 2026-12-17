/**
 * Block registry — the extension point of the voxel world.
 * Ids are append-only forever (saves depend on them); never reuse an id.
 * Metadata is data, not code: mesher, physics, raycast, HUD, audio and
 * progression all read these fields instead of hard-coding block behaviour.
 */

export type Transparency = 'opaque' | 'cutout' | 'translucent' | 'invisible';
export type ToolKind = 'none' | 'pickaxe' | 'axe' | 'shovel' | 'sword';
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
    drop: 'iron',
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
    drop: 'gold',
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
