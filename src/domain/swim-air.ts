import { SWIM } from '../config/swim';
import { clamp01, type SwimState } from './swim';

/** Air supply + drowning cadence (state lives in domain/swim.ts). */

export function airFraction(state: SwimState): number {
  return clamp01(state.airSeconds / SWIM.airCapacitySeconds);
}

/** Whole bubbles remaining; equals the bubble count at full air. */
export function airBubblesRemaining(state: SwimState): number {
  return Math.ceil(airFraction(state) * SWIM.airBubbleCount);
}

/**
 * Air drains with the head submerged and refills fast above water.
 * Empty air accrues drowning damage on a fixed cadence into
 * pendingDrownDamage; the application applies it (and owns death).
 * Creative (takesDamage false) never loses air.
 */
export function tickAir(state: SwimState, dtSeconds: number, headInLiquid: boolean, takesDamage: boolean): void {
  if (!takesDamage) {
    state.airSeconds = SWIM.airCapacitySeconds;
    state.drownTimerSeconds = 0;
    return;
  }
  if (!headInLiquid) {
    state.airSeconds = Math.min(
      SWIM.airCapacitySeconds,
      state.airSeconds + dtSeconds * SWIM.airRefillMultiplier,
    );
    state.drownTimerSeconds = 0;
    return;
  }
  state.airSeconds = Math.max(0, state.airSeconds - dtSeconds);
  if (state.airSeconds > 0) return;
  state.drownTimerSeconds += dtSeconds;
  while (state.drownTimerSeconds >= SWIM.drownIntervalSeconds) {
    state.drownTimerSeconds -= SWIM.drownIntervalSeconds;
    state.pendingDrownDamage += SWIM.drownDamage;
  }
}

/** Drain accrued drowning damage; call once per frame from simulate. */
export function takePendingDrownDamage(state: SwimState): number {
  const damage = state.pendingDrownDamage;
  state.pendingDrownDamage = 0;
  return damage;
}

