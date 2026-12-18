import { DAY_CYCLE_SECONDS, DAY_START_TIME } from '../config/config';

export type DayPhase = 'dawn' | 'day' | 'dusk' | 'night';

const DAWN_START = 0.22;
const DAY_START = 0.3;
const DUSK_START = 0.7;
const NIGHT_START = 0.78;
const MIN_CYCLE_SECONDS = 10;

export const phaseAt = (dayFraction: number): DayPhase =>
  dayFraction < DAWN_START
    ? 'night'
    : dayFraction < DAY_START
      ? 'dawn'
      : dayFraction < DUSK_START
        ? 'day'
        : dayFraction < NIGHT_START
          ? 'dusk'
          : 'night';

const wrapDayFraction = (value: number): number => ((value % 1) + 1) % 1;

/** Pure world clock: time is a day fraction in [0,1); 0.25 = noon-ish. */
export class WorldClock {
  #dayFraction: number;
  #phase: DayPhase;
  readonly cycleSeconds: number;

  constructor(cycleSeconds = DAY_CYCLE_SECONDS, startDayFraction = DAY_START_TIME) {
    if (!Number.isFinite(cycleSeconds) || !Number.isFinite(startDayFraction)) {
      throw new RangeError('WorldClock cycle/start must be finite');
    }
    this.cycleSeconds = Math.max(MIN_CYCLE_SECONDS, cycleSeconds);
    this.#dayFraction = wrapDayFraction(startDayFraction);
    this.#phase = phaseAt(this.#dayFraction);
  }

  get time(): number {
    return this.#dayFraction;
  }
  set time(value: number) {
    this.setTime(value);
  }
  get phase(): DayPhase {
    return phaseAt(this.#dayFraction);
  }
  get sunElevation(): number {
    return Math.sin((this.#dayFraction - 0.25) * Math.PI * 2);
  }
  get daylight(): number {
    return 0.14 + 0.86 * Math.max(0, Math.min(1, (this.sunElevation + 0.25) / 0.9));
  }
  get isNight(): boolean {
    return this.phase === 'night';
  }

  /** Advance; returns the new phase when it changed, else null. */
  advance(dtSeconds: number): DayPhase | null {
    if (!(dtSeconds > 0) || !Number.isFinite(dtSeconds)) return null;
    this.#dayFraction = wrapDayFraction(this.#dayFraction + dtSeconds / this.cycleSeconds);
    const phase = this.phase;
    if (phase === this.#phase) return null;
    this.#phase = phase;
    return phase;
  }

  setTime(dayFraction: number): void {
    if (!Number.isFinite(dayFraction)) return;
    this.#dayFraction = wrapDayFraction(dayFraction);
    this.#phase = this.phase;
  }
}
