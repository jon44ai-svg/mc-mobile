/**
 * Save/load finite-state machine: the load-settled gate.
 *
 * The critical bug this exists to prevent: Game.start() used to mark
 * itself started and build a fresh generated world *before* awaiting
 * the save load, so any saveNow() landing during that await (pause on
 * tab-hide, dispose on unmount, quit) serialised the fresh world over
 * the player's existing save. Here a save can only begin from
 * idle/saving/error — states reachable only after `settleLoad` — so
 * writes during loading are rejected, never queued over the old save.
 *
 * `blocked` is the quarantine state: a save exists but could not be
 * read/applied, and overwriting it needs an explicit user choice on
 * the Worlds screen, so every save is rejected for the session.
 *
 * A monotonically increasing generation identifies each save attempt;
 * a completion carrying a stale generation (superseded attempt) is
 * ignored instead of clobbering newer state. Dirty tracking uses its
 * own sequence so edits made while a write is in flight stay dirty.
 */
export type SaveState = 'not-started' | 'loading' | 'idle' | 'saving' | 'error' | 'blocked';

export type BeginSave =
  /** Nothing exists to persist yet; resolves as success. */
  | { readonly kind: 'nothing-to-save' }
  /** Load has not settled, or saving is quarantined; resolves false. */
  | { readonly kind: 'rejected'; readonly state: SaveState }
  | { readonly kind: 'started'; readonly generation: number };

export class SaveMachine {
  #state: SaveState = 'not-started';
  #generation = 0;
  #dirtySeq = 0;
  #savedSeq = 0;

  get state(): SaveState {
    return this.#state;
  }

  get generation(): number {
    return this.#generation;
  }

  /** Unsaved edits exist (including edits made during a write). */
  get isDirty(): boolean {
    return this.#dirtySeq !== this.#savedSeq;
  }

  /** Last completed save attempt failed. */
  get hasFailed(): boolean {
    return this.#state === 'error';
  }

  get isBlocked(): boolean {
    return this.#state === 'blocked';
  }

  /** start() began; until settleLoad, every save is rejected. */
  beginLoad(): boolean {
    if (this.#state !== 'not-started') return false;
    this.#state = 'loading';
    return true;
  }

  /** Load finished. blocked=true quarantines the existing save. */
  settleLoad(blocked: boolean): boolean {
    if (this.#state !== 'loading') return false;
    this.#state = blocked ? 'blocked' : 'idle';
    return true;
  }

  markDirty(): void {
    this.#dirtySeq++;
  }

  beginSave(): BeginSave {
    switch (this.#state) {
      case 'not-started':
        return { kind: 'nothing-to-save' };
      case 'loading':
      case 'blocked':
        return { kind: 'rejected', state: this.#state };
      case 'idle':
      case 'saving':
      case 'error':
        this.#state = 'saving';
        this.#generation++;
        return { kind: 'started', generation: this.#generation };
    }
  }

  /**
   * Record a finished write. False = stale generation, ignored.
   * `dirtySeqAtSnapshot` is the dirty sequence captured when the
   * snapshot was taken; later edits remain dirty after success.
   */
  completeSave(generation: number, ok: boolean, dirtySeqAtSnapshot: number): boolean {
    if (generation !== this.#generation || this.#state !== 'saving') return false;
    if (ok) {
      this.#savedSeq = Math.max(this.#savedSeq, dirtySeqAtSnapshot);
      this.#state = 'idle';
    } else {
      this.#state = 'error';
    }
    return true;
  }

  /** Dirty sequence to capture alongside a snapshot. */
  get dirtySeq(): number {
    return this.#dirtySeq;
  }
}
