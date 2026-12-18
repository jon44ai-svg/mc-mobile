import { BLOCK, isSolidBlock } from '../../config/blocks';
import type { BlockEntities, BlockEntityState } from '../block-entities';
import { ensureOpenable } from './states';

export const OPENABLE_BLOCK_IDS: ReadonlySet<number> = new Set([BLOCK.door, BLOCK.trapdoor, BLOCK.fenceGate]);

export function isOpenableBlock(blockId: number): boolean {
  return OPENABLE_BLOCK_IDS.has(blockId);
}

/**
 * Toggle a door/trapdoor/gate, creating closed state on first touch.
 * Returns the new open flag, or null (no mutation) when a blockId is
 * supplied and is not openable — a stale use-action can never create
 * openable state on a stone block.
 */
export function toggleOpenable(
  entities: BlockEntities,
  x: number,
  y: number,
  z: number,
  blockId?: number,
): boolean | null {
  if (blockId !== undefined && !isOpenableBlock(blockId)) return null;
  const state = ensureOpenable(entities, x, y, z);
  state.open = !state.open;
  return state.open;
}

export function setOpenable(entities: BlockEntities, x: number, y: number, z: number, open: boolean): boolean {
  const state = ensureOpenable(entities, x, y, z);
  state.open = open;
  return state.open;
}

export function isOpenableOpen(state: BlockEntityState | null | undefined): boolean {
  return state?.kind === 'openable' && state.open;
}

/**
 * Solidity for the physics probe: closed door/trapdoor/gate is solid,
 * open is not (walk through). Missing/wrong-kind state means closed
 * (solid) — the safe default before first interaction. Non-openable
 * blocks defer to the registry, so the coordinator's probe can call
 * this uniformly for every voxel:
 *   (x,y,z) => isOpenableSolid(world.get(x,y,z), entities.get(x,y,z))
 */
export function isOpenableSolid(blockId: number, state: BlockEntityState | null | undefined): boolean {
  if (!isOpenableBlock(blockId)) return isSolidBlock(blockId);
  return !isOpenableOpen(state);
}

/** Readability alias for use as the world solidity probe. */
export const isBlockSolidWithState = isOpenableSolid;
