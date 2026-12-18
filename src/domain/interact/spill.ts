import type { BlockEntities, BlockEntityState } from '../block-entities';
import { cloneStack, isLiveStack } from '../combat/stack';
import type { ItemStack } from '../inventory';

/**
 * Contents spilled when a block-entity block breaks (chest slots, furnace
 * input/fuel/output), as copies. The block's own registry drop is separate.
 * Broken/fractional/unknown stacks are discarded, matching inventory cleanup.
 */
export function spillForState(state: BlockEntityState | null | undefined): ItemStack[] {
  if (!state) return [];
  const stacks: readonly (ItemStack | null)[] =
    state.kind === 'chest' ? state.slots : state.kind === 'furnace' ? [state.input, state.fuel, state.output] : [];
  return stacks.filter(isLiveStack).map(cloneStack);
}

/** Remove the sidecar state at a broken block and return its spilled contents. */
export function onBlockBroken(entities: BlockEntities, x: number, y: number, z: number): ItemStack[] {
  const spill = spillForState(entities.get(x, y, z));
  entities.delete(x, y, z);
  return spill;
}
