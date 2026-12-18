import { AIR, BLOCK, type BlockDef } from './block-def';
import { BLOCKS_INTERACTIVE } from './blocks-interactive';
import { BLOCKS_RESOURCES } from './blocks-resources';
import { BLOCKS_SHAPES } from './blocks-shapes';
import { BLOCKS_TERRAIN } from './blocks-terrain';

export { AIR, BLOCK } from './block-def';
export type { BlockDef, BlockShape, BlockTiles, SoundMaterial, ToolKind, Transparency } from './block-def';

/** Full block registry; data lives in blocks-terrain/resources/interactive/shapes. */
export const BLOCKS: Readonly<Record<number, BlockDef>> = Object.freeze({
  ...BLOCKS_TERRAIN,
  ...BLOCKS_RESOURCES,
  ...BLOCKS_INTERACTIVE,
  ...BLOCKS_SHAPES,
});

export function blockDef(id: number): BlockDef | undefined {
  // Integer + own-property checks: edited saves must never resolve via prototype.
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

/** Default hotbar order; players can reassign from the palette. */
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
    .filter((id) => BLOCKS[id]?.placeable),
);
