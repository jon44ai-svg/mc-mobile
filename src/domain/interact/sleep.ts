import type { DayPhase } from '../clock';

/** Clock time to wake at: 0.3 is the start of the day phase in clock.ts (dawn is 0.22-0.3). */
export const DAWN_WAKE_TIME = 0.3;

export type SleepRefusal = 'daytime' | 'monsters-nearby';

export type SleepDecision =
  | { readonly ok: true; readonly wakeTime: number; readonly setSpawn: true }
  | { readonly ok: false; readonly reason: SleepRefusal; readonly message: string };

export interface SleepContext {
  /** World-clock phase, when the caller has it. */
  readonly phase?: DayPhase;
  /** Explicit night flag; wins over phase/time when supplied. */
  readonly isNight?: boolean;
  /** Clock time in [0,1); used when neither isNight nor phase given. */
  readonly time?: number;
  /** Hostile count nearby, or a plain boolean. */
  readonly nearbyHostiles?: number | boolean;
}

/**
 * Pure sleep decision. Sleepable at dusk and night (phase), at night
 * (isNight), or from 0.70 through 0.22 (raw time, matching clock.ts
 * dusk/night bounds). Daytime is refused before monsters, matching
 * vanilla message order. On success the coordinator sets the clock to
 * wakeTime, records the bed position as spawn, and heals per vitals.
 */
export function canSleep(context: SleepContext): SleepDecision {
  const sleepable =
    context.isNight ??
    (context.phase !== undefined
      ? context.phase === 'night' || context.phase === 'dusk'
      : context.time !== undefined && Number.isFinite(context.time)
        ? ((context.time % 1) + 1) % 1 >= 0.7 || ((context.time % 1) + 1) % 1 < 0.22
        : false);
  if (!sleepable) {
    return { ok: false, reason: 'daytime', message: 'You can only sleep at night.' };
  }
  const hostiles =
    typeof context.nearbyHostiles === 'number' ? context.nearbyHostiles > 0 : context.nearbyHostiles === true;
  if (hostiles) {
    return { ok: false, reason: 'monsters-nearby', message: 'You may not rest now; there are monsters nearby.' };
  }
  return { ok: true, wakeTime: DAWN_WAKE_TIME, setSpawn: true };
}
