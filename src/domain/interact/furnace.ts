import type { Inventory, ItemStack } from '../inventory';
import { canSmelt, isFuel, isFurnaceLit, smeltResult, fuelSeconds, SMELT_SECONDS } from './furnace-recipes';
import { moveStackBetween } from './stacks';
import type { FurnaceState } from './states';

export {
  canSmelt,
  fuelSeconds,
  isFuel,
  isFurnaceLit,
  smeltResult,
  FUEL_SECONDS,
  SMELTING,
  SMELT_SECONDS,
} from './furnace-recipes';

export interface FurnaceTickResult {
  /** Items finished during this tick (0 unless dt spans completions). */
  readonly smelted: number;
  /** Whether the furnace is lit after the tick. */
  readonly lit: boolean;
}

/**
 * Advance a furnace deterministically by dt seconds (any dt: frame
 * step, offline catch-up, or a whole test cycle in one call).
 *
 * Rules: a fuel item is consumed only when canSmelt() holds and the
 * previous burn ran out; burn time only drains while smelting, so
 * pausing (input removed, output blocked) wastes nothing; progress
 * resets when the input stops being smeltable and is held while the
 * output is blocked. Completing an item consumes 1 input and adds 1
 * output, stacking onto a matching output stack.
 */
export function tickFurnace(state: FurnaceState, dt: number): FurnaceTickResult {
  if (!Number.isFinite(dt) || dt <= 0) return { smelted: 0, lit: isFurnaceLit(state) };
  if (!Number.isFinite(state.progress) || state.progress < 0) state.progress = 0;
  if (!Number.isFinite(state.burnLeft) || state.burnLeft < 0) state.burnLeft = 0;
  if (!Number.isFinite(state.burnTotal) || state.burnTotal < 0) state.burnTotal = state.burnLeft;
  state.progress = Math.min(state.progress, SMELT_SECONDS);

  if (!canSmelt(state)) {
    // No smeltable input at all -> progress is meaningless. Output
    // merely blocked -> hold progress so unblocking resumes mid-item.
    const input = state.input;
    if (!input || input.count <= 0 || !smeltResult(input.itemId)) state.progress = 0;
    return { smelted: 0, lit: false };
  }

  // Epsilon snapping: many small frame ticks (0.1s, 1/60s) accumulate
  // float error and would otherwise strand progress a hair below
  // SMELT_SECONDS with the burn exhausted. 1µs is gameplay-invisible.
  const EPS = 1e-6;
  let remaining = dt;
  let smelted = 0;
  while (remaining > 0 && canSmelt(state)) {
    if (state.progress >= SMELT_SECONDS - EPS) {
      // Earned progress (e.g. restored from save at exactly 10s):
      // complete without demanding fresh fuel.
      completeSmelt(state);
      smelted++;
      continue;
    }
    if (state.burnLeft <= 0) {
      const fuel = state.fuel;
      const burn = fuel ? fuelSeconds(fuel.itemId) : 0;
      if (!fuel || fuel.count <= 0 || burn <= 0) break;
      fuel.count -= 1;
      if (fuel.count <= 0) state.fuel = null;
      state.burnLeft = burn;
      state.burnTotal = burn;
    }
    const step = Math.min(remaining, state.burnLeft, SMELT_SECONDS - state.progress);
    if (step <= 0) break;
    state.progress += step;
    state.burnLeft -= step;
    if (state.burnLeft <= EPS) state.burnLeft = 0;
    remaining -= step;
    if (state.progress >= SMELT_SECONDS - EPS) {
      completeSmelt(state);
      smelted++;
    }
  }
  return { smelted, lit: isFurnaceLit(state) };
}

function completeSmelt(state: FurnaceState): void {
  const input = state.input;
  if (!input) return;
  const result = smeltResult(input.itemId);
  if (!result) return;
  input.count -= 1;
  if (input.count <= 0) state.input = null;
  if (state.output?.itemId === result) state.output.count += 1;
  else state.output = { itemId: result, count: 1 };
  state.progress = 0;
}

export type FurnaceSlot = 'input' | 'fuel' | 'output';

/**
 * Move/merge/swap a player stack into a furnace slot. The fuel slot
 * only accepts fuel and the output slot accepts nothing (take-only),
 * matching vanilla; the input slot accepts anything (non-smeltables
 * simply never smelt). A swap that would leave a non-fuel stack in
 * the fuel slot is refused.
 */
export function movePlayerToFurnaceSlot(
  state: FurnaceState,
  slot: FurnaceSlot,
  inventory: Inventory,
  playerSlot: number,
  count?: number,
): boolean {
  if (slot === 'output') return false;
  const source = inventory.slots[playerSlot] ?? null;
  if (!source) return false;
  if (slot === 'fuel' && !isFuel(source.itemId)) return false;
  const adapter: (ItemStack | null)[] = [state[slot]];
  const changed = moveStackBetween(inventory.slots, playerSlot, adapter, 0, count);
  if (changed) state[slot] = adapter[0] ?? null;
  return changed;
}

/** Move/merge/swap a furnace slot stack back to a player slot. */
export function moveFurnaceSlotToPlayer(
  state: FurnaceState,
  slot: FurnaceSlot,
  inventory: Inventory,
  playerSlot: number,
  count?: number,
): boolean {
  const adapter: (ItemStack | null)[] = [state[slot]];
  const changed = moveStackBetween(adapter, 0, inventory.slots, playerSlot, count);
  if (changed) state[slot] = adapter[0] ?? null;
  return changed;
}

/** Smelt progress as 0..1 for the UI arrow. */
export function furnaceProgressFraction(state: FurnaceState): number {
  if (!Number.isFinite(state.progress)) return 0;
  return Math.max(0, Math.min(1, state.progress / SMELT_SECONDS));
}

/** Remaining burn as 0..1 for the UI flame (0 when unlit). */
export function furnaceBurnFraction(state: FurnaceState): number {
  if (!Number.isFinite(state.burnLeft) || !Number.isFinite(state.burnTotal) || state.burnTotal <= 0) return 0;
  return Math.max(0, Math.min(1, state.burnLeft / state.burnTotal));
}
