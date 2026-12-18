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
  /** Emitted light level 0-15, seeded into block-light propagation. */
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

export function defineBlock(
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

export const tiles = (top: string, side: string, bottom: string): BlockTiles => Object.freeze({ top, side, bottom });
export const sameTile = (tile: string): BlockTiles => tiles(tile, tile, tile);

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
