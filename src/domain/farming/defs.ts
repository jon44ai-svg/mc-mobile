import { AIR, BLOCK } from '../../config/blocks';
import { itemDef } from '../../config/items';
import type { BlockEntities } from '../block-entities';
import type { IBlockSink, IBlockSource } from '../contracts';

export type CropKind = 'wheat' | 'carrot' | 'potato';

/** Crop block id per kind (foundation registry: 32/33/34). */
export const CROP_BLOCK: Readonly<Record<CropKind, number>> = Object.freeze({
  wheat: BLOCK.wheatCrop,
  carrot: BLOCK.carrotCrop,
  potato: BLOCK.potatoCrop,
});

/** Item planted (and returned by an immature harvest) per kind. */
export const CROP_SEED_ITEM: Readonly<Record<CropKind, string>> = Object.freeze({
  wheat: 'wheat-seeds',
  carrot: 'carrot',
  potato: 'potato',
});

/** Horizontal radius (blocks) in which water hydrates farmland / speeds crops. */
export const HYDRATION_RADIUS = 4;
/** Per-tick growth probability when no water is in hydration range. */
export const GROWTH_CHANCE_DRY = 0.08;
/** Per-tick growth probability with water in hydration range (~3x dry). */
export const GROWTH_CHANCE_WET = 0.25;
/** Per-tick probability dry, empty farmland reverts to dirt. */
export const FARMLAND_REVERT_CHANCE = 0.1;
/** Wheat-seed drop probability when breaking a grass block. */
export const GRASS_SEED_CHANCE = 0.12;
/** Wheat-seed drop probability when breaking a flower. */
export const FLOWER_SEED_CHANCE = 0.3;

export type RngFn = () => number;
export const midRoll: RngFn = () => 0.25;

/** Sanitised roll in [0,1): NaN/out-of-range rng output must not force growth/drops. */
export function rollUnit(rng: RngFn): number {
  const value = rng();
  return Number.isFinite(value) ? Math.max(0, Math.min(0.999999, value)) : 0.999999;
}

export type FarmingWorld = IBlockSource & IBlockSink;

export function cropKindForBlock(blockId: number): CropKind | null {
  if (blockId === BLOCK.wheatCrop) return 'wheat';
  if (blockId === BLOCK.carrotCrop) return 'carrot';
  if (blockId === BLOCK.potatoCrop) return 'potato';
  return null;
}

export function isCropBlock(blockId: number): boolean {
  return cropKindForBlock(blockId) !== null;
}

/** Seed item id -> crop kind, or null for non-seed items. */
export function cropKindForSeedItem(itemId: string | null | undefined): CropKind | null {
  if (itemId === CROP_SEED_ITEM.wheat) return 'wheat';
  if (itemId === CROP_SEED_ITEM.carrot) return 'carrot';
  if (itemId === CROP_SEED_ITEM.potato) return 'potato';
  return null;
}

export function isHoe(itemId: string | null | undefined): boolean {
  return itemId !== null && itemId !== undefined && itemDef(itemId)?.tool === 'hoe';
}

/** Grass and dirt can be tilled; farmland/mud/sand/stone cannot. */
export function isTillable(blockId: number): boolean {
  return blockId === BLOCK.grass || blockId === BLOCK.dirt;
}

/** /** */
export function canTill(
  world: IBlockSource,
  x: number,
  y: number,
  z: number,
  heldItemId: string | null | undefined,
): boolean {
  if (!isHoe(heldItemId) || !world.inBounds(x, y, z) || !world.inBounds(x, y + 1, z)) return false;
  return isTillable(world.get(x, y, z)) && world.get(x, y + 1, z) === AIR;
}

/** Till grass/dirt into farmland. Returns false (no mutation) if not allowed. */
export function till(
  world: FarmingWorld,
  x: number,
  y: number,
  z: number,
  heldItemId: string | null | undefined,
): boolean {
  if (!canTill(world, x, y, z, heldItemId)) return false;
  world.set(x, y, z, BLOCK.farmland);
  return true;
}

/** /** */
export function canPlant(
  world: IBlockSource,
  x: number,
  y: number,
  z: number,
  heldItemId: string | null | undefined,
): boolean {
  if (cropKindForSeedItem(heldItemId) === null) return false;
  if (!world.inBounds(x, y, z) || !world.inBounds(x, y + 1, z)) return false;
  return world.get(x, y, z) === BLOCK.farmland && world.get(x, y + 1, z) === AIR;
}

/** /** */
export function plant(
  world: FarmingWorld,
  entities: BlockEntities,
  x: number,
  y: number,
  z: number,
  heldItemId: string | null | undefined,
): boolean {
  const kind = cropKindForSeedItem(heldItemId);
  if (kind === null || !canPlant(world, x, y, z, heldItemId)) return false;
  world.set(x, y + 1, z, CROP_BLOCK[kind]);
  entities.set(x, y + 1, z, { kind: 'crop', stage: 0 });
  return true;
}
