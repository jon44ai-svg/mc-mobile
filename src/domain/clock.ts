export type DayPhase = 'dawn' | 'day' | 'dusk' | 'night';

/** Pure world clock: time is a fraction of a day in [0,1). 0.25 = noon-ish. */
export class WorldClock {
  time: number;
  readonly cycleSeconds: number;
  #phase: DayPhase;

  constructor(cycleSeconds = 600, startTime = 0.32) {
    this.cycleSeconds = Math.max(10, cycleSeconds);
    this.time = ((startTime % 1) + 1) % 1;
    this.#phase = this.phase;
  }

  get phase(): DayPhase {
    if (this.time < 0.22) return 'night';
    if (this.time < 0.3) return 'dawn';
    if (this.time < 0.7) return 'day';
    if (this.time < 0.78) return 'dusk';
    return 'night';
  }

  /** Sun elevation in [-1,1]; daylight factor in [0.12,1] for tinting. */
  get sunElevation(): number {
    return Math.sin((this.time - 0.25) * Math.PI * 2);
  }

  get daylight(): number {
    return 0.14 + 0.86 * Math.max(0, Math.min(1, (this.sunElevation + 0.25) / 0.9));
  }

  get isNight(): boolean {
    return this.phase === 'night';
  }

  /** Advance; returns the new phase when it changed, else null. */
  advance(dtSeconds: number): DayPhase | null {
    if (!(dtSeconds > 0)) return null;
    this.time = (this.time + dtSeconds / this.cycleSeconds) % 1;
    const phase = this.phase;
    if (phase !== this.#phase) {
      this.#phase = phase;
      return phase;
    }
    return null;
  }

  setTime(time: number): void {
    this.time = ((time % 1) + 1) % 1;
    this.#phase = this.phase;
  }
}
