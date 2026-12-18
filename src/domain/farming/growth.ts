import { BLOCK } from '../../config/blocks';
import { MAX_CROP_STAGE, parseEntityKey, type BlockEntities } from '../block-entities';
import type { IBlockSource } from '../contracts';
import {
  HYDRATION_RADIUS,
  GROWTH_CHANCE_DRY,
  GROWTH_CHANCE_WET,
  isCropBlock,
  midRoll,
  rollUnit,
  type RngFn,
} from './defs';

/** Current growth stage of the crop at (x, y, z); 0 when no entity exists. */
export function cropStage(entities: BlockEntities, x: number, y: number, z: number): number {
  const state = entities.get(x, y, z);
  if (state?.kind !== 'crop') return 0;
  return Math.max(0, Math.min(MAX_CROP_STAGE, Math.floor(state.stage)));
}

export function isMature(stage: number): boolean {
  return stage >= MAX_CROP_STAGE;
}

/** /** */
export function isFarmlandHydrated(world: IBlockSource, x: number, y: number, z: number): boolean {
  for (let dx = -HYDRATION_RADIUS; dx <= HYDRATION_RADIUS; dx++) {
    for (let dz = -HYDRATION_RADIUS; dz <= HYDRATION_RADIUS; dz++) {
      if (world.get(x + dx, y, z + dz) === BLOCK.water) return true;
      if (world.get(x + dx, y + 1, z + dz) === BLOCK.water) return true;
    }
  }
  return false;
}

/** Per-tick growth probability for a crop given its hydration. */
export function growthChance(hydrated: boolean): number {
  return hydrated ? GROWTH_CHANCE_WET : GROWTH_CHANCE_DRY;
}

/** /** */
export function tickCrop(
  world: IBlockSource,
  entities: BlockEntities,
  x: number,
  y: number,
  z: number,
  rng: RngFn = midRoll,
): boolean {
  if (!isCropBlock(world.get(x, y, z))) return false;
  const stage = cropStage(entities, x, y, z);
  if (isMature(stage)) return false;
  const hydrated = isFarmlandHydrated(world, x, y - 1, z);
  if (rollUnit(rng) >= growthChance(hydrated)) return false;
  entities.set(x, y, z, { kind: 'crop', stage: stage + 1 });
  return true;
}

export interface CropTickSummary {
  /** Crops whose stage advanced this tick. */
  readonly grown: number;
  /** Crops already mature (untouched). */
  readonly mature: number;
  /** Stale crop entities removed because the block is no longer a crop. */
  readonly cleaned: number;
}

/** /** */
export function tickAllCrops(world: IBlockSource, entities: BlockEntities, rng: RngFn = midRoll): CropTickSummary {
  const positions: { x: number; y: number; z: number }[] = [];
  for (const [key, state] of entities.entries()) {
    if (state.kind !== 'crop') continue;
    const pos = parseEntityKey(key);
    if (pos) positions.push(pos);
  }
  let grown = 0;
  let mature = 0;
  let cleaned = 0;
  for (const { x, y, z } of positions) {
    if (!isCropBlock(world.get(x, y, z))) {
      entities.delete(x, y, z);
      cleaned++;
    } else if (isMature(cropStage(entities, x, y, z))) {
      mature++;
    } else if (tickCrop(world, entities, x, y, z, rng)) {
      grown++;
    }
  }
  return { grown, mature, cleaned };
}
