/**
 * Transient held-action state: which input sources currently hold
 * break/place, an in-progress bow draw, and block-crack progress.
 *
 * One owner with one `clear()` so death, pause, respawn and dispose
 * all drop the whole bundle. Previously these were separate fields
 * and death cleared the held sources but not the bow draw or crack,
 * so the HUD kept showing a draw while dead and releasing the button
 * after respawn fired a stale arrow.
 */
export interface CrackState {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly blockId: number;
  progress: number;
}

export interface HeldChange {
  readonly wasHeld: boolean;
  readonly held: boolean;
}

export class TransientActions {
  readonly #breakSources = new Set<string>();
  readonly #placeSources = new Set<string>();
  #bowDrawStart: number | null = null;
  #crack: CrackState | null = null;

  get isBreakHeld(): boolean {
    return this.#breakSources.size > 0;
  }

  get isPlaceHeld(): boolean {
    return this.#placeSources.size > 0;
  }

  get bowDrawStart(): number | null {
    return this.#bowDrawStart;
  }

  get crack(): CrackState | null {
    return this.#crack;
  }

  setBreakHeld(source: string, held: boolean): HeldChange {
    const wasHeld = this.isBreakHeld;
    if (held) this.#breakSources.add(source);
    else this.#breakSources.delete(source);
    if (!this.isBreakHeld) this.#crack = null;
    return { wasHeld, held: this.isBreakHeld };
  }

  setPlaceHeld(source: string, held: boolean): HeldChange {
    const wasHeld = this.isPlaceHeld;
    if (held) this.#placeSources.add(source);
    else this.#placeSources.delete(source);
    return { wasHeld, held: this.isPlaceHeld };
  }

  /** Discrete tap: hold break from `source` for one synchronous update. */
  holdBreak(source: string): void {
    this.#breakSources.add(source);
  }

  releaseBreak(source: string): void {
    this.#breakSources.delete(source);
  }

  startBowDraw(now: number): void {
    this.#bowDrawStart = now;
  }

  /** Consume the bow draw start (firing or cancelling); null = none. */
  takeBowDrawStart(): number | null {
    const start = this.#bowDrawStart;
    this.#bowDrawStart = null;
    return start;
  }

  setCrack(crack: CrackState | null): void {
    this.#crack = crack;
  }

  /** Drop everything: death, pause, respawn, dispose. */
  clear(): void {
    this.#breakSources.clear();
    this.#placeSources.clear();
    this.#bowDrawStart = null;
    this.#crack = null;
  }
}
