/**
 * Block registry - the extension point of the voxel world.
 * Add one entry here (id -> colors) and the terrain generator, the mesher,
 * the raycast highlight and the HUD hotbar all support it unchanged.
 */

export interface BlockDef {
  readonly name: string;
  readonly top: number;
  readonly side: number;
  readonly bottom: number;
  readonly ui: string;
}

/** Empty voxel id. */
export const AIR = 0;

export const BLOCKS: Readonly<Record<number, Readonly<BlockDef>>> = Object.freeze({
  1: Object.freeze({ name: 'Grass', top: 0x71b84e, side: 0x8f6d3f, bottom: 0x8a5f3c, ui: '#71b84e' }),
  2: Object.freeze({ name: 'Dirt', top: 0x9c6b44, side: 0x8a5a38, bottom: 0x8a5a38, ui: '#9c6b44' }),
  3: Object.freeze({ name: 'Stone', top: 0xa0a0a0, side: 0x909090, bottom: 0x808080, ui: '#909090' }),
  4: Object.freeze({ name: 'Planks', top: 0xbe9558, side: 0xb28a50, bottom: 0xa87f49, ui: '#b28a50' }),
});

/** Blocks the player can place, in hotbar order. */
export const HOTBAR_IDS: readonly number[] = Object.freeze([1, 2, 3, 4]);
