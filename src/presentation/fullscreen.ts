// Fullscreen seam: enter/exit/toggle never throw or reject — failures
// are result values. `fullscreenchange` is the source of truth so
// browser-driven exits sync subscribers. Never touches pause/pointer
// lock; that transition is owned by the shell FSM / desktop controls.

export {
  installFullscreenShortcut,
  isFullscreenShortcut,
  type ShortcutEventLike,
  type ShortcutTargetLike,
} from './fullscreen-shortcut';

export interface FullscreenElementLike {
  requestFullscreen?: ((options?: { navigationUI?: string }) => Promise<void> | void) | undefined;
  webkitRequestFullscreen?: (() => void) | undefined;
}

export interface FullscreenDocumentLike {
  readonly documentElement: FullscreenElementLike;
  readonly fullscreenElement?: unknown;
  readonly webkitFullscreenElement?: unknown;
  readonly fullscreenEnabled?: boolean | undefined;
  readonly webkitFullscreenEnabled?: boolean | undefined;
  exitFullscreen?: (() => Promise<void> | void) | undefined;
  webkitExitFullscreen?: (() => void) | undefined;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

/** Outcome of a toggle attempt; failures are values, never exceptions. */
export type FullscreenResult = 'entered' | 'exited' | 'unsupported' | 'rejected';

export type FullscreenListener = (isFullscreen: boolean) => void;

/** Typed lifecycle; entering/exiting guard concurrent toggle races. */
export type FullscreenState =
  | 'unsupported' | 'windowed' | 'entering' | 'fullscreen' | 'exiting' | 'disposed';

export interface FullscreenControllerApi {
  readonly supported: boolean;
  readonly state: FullscreenState;
  isFullscreen(): boolean;
  subscribe(listener: FullscreenListener): () => void;
  enter(): Promise<FullscreenResult>;
  exit(): Promise<FullscreenResult>;
  toggle(): Promise<FullscreenResult>;
  dispose(): void;
}

import { isFullscreenSupported } from './fullscreen-env';

export * from './fullscreen-env';

export class FullscreenController implements FullscreenControllerApi {
  readonly #doc: FullscreenDocumentLike | null;
  readonly #listeners = new Set<FullscreenListener>();
  #lastKnown: boolean;
  #state: FullscreenState = 'windowed';

  constructor(doc?: FullscreenDocumentLike | null) {
    this.#doc = doc === undefined ? ((globalThis as { document?: FullscreenDocumentLike }).document ?? null) : doc;
    this.#lastKnown = this.isFullscreen();
    this.#state = !this.supported ? 'unsupported' : this.#lastKnown ? 'fullscreen' : 'windowed';
    this.#doc?.addEventListener('fullscreenchange', this.#onChange);
    this.#doc?.addEventListener('webkitfullscreenchange', this.#onChange);
  }

  get state(): FullscreenState {
    return this.#state;
  }

  get supported(): boolean {
    return isFullscreenSupported(this.#doc);
  }

  isFullscreen(): boolean {
    if (!this.#doc) return false;
    return (this.#doc.fullscreenElement ?? this.#doc.webkitFullscreenElement ?? null) !== null;
  }

  /** Subscribe to state changes (button labels); returns an unsubscribe. */
  subscribe(listener: FullscreenListener): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  async enter(): Promise<FullscreenResult> {
    if (!this.supported || !this.#doc || this.#state === 'disposed') return 'unsupported';
    if (this.isFullscreen()) return 'entered';
    if (this.#state === 'entering') return 'rejected';
    this.#state = 'entering';
    try {
      const el = this.#doc.documentElement;
      const result =
        typeof el.requestFullscreen === 'function'
          ? el.requestFullscreen({ navigationUI: 'hide' })
          : el.webkitRequestFullscreen?.();
      await result;
    } catch {
      this.#state = 'windowed';
      return 'rejected';
    }
    this.#sync();
    return 'entered';
  }

  async exit(): Promise<FullscreenResult> {
    if (!this.supported || !this.#doc || this.#state === 'disposed') return 'unsupported';
    if (!this.isFullscreen()) return 'exited';
    if (this.#state === 'exiting') return 'rejected';
    this.#state = 'exiting';
    try {
      const result =
        typeof this.#doc.exitFullscreen === 'function'
          ? this.#doc.exitFullscreen()
          : this.#doc.webkitExitFullscreen?.();
      await result;
    } catch {
      this.#state = 'fullscreen';
      return 'rejected';
    }
    this.#sync();
    return 'exited';
  }

  toggle(): Promise<FullscreenResult> {
    return this.isFullscreen() ? this.exit() : this.enter();
  }

  dispose(): void {
    if (this.#state === 'disposed') return;
    this.#state = 'disposed';
    this.#doc?.removeEventListener('fullscreenchange', this.#onChange);
    this.#doc?.removeEventListener('webkitfullscreenchange', this.#onChange);
    this.#listeners.clear();
  }

  #onChange = (): void => {
    this.#sync();
  };

  /** Notify subscribers only on an actual flip (event + promise may both fire). */
  #sync(): void {
    if (this.#state === 'disposed') return;
    const now = this.isFullscreen();
    this.#state = now ? 'fullscreen' : 'windowed';
    if (now === this.#lastKnown) return;
    this.#lastKnown = now;
    for (const listener of this.#listeners) listener(now);
  }
}

let shared: FullscreenController | null = null;

/** App-wide controller bound to the real document (one listener set total). */
export function sharedFullscreen(): FullscreenController {
  shared ??= new FullscreenController();
  return shared;
}

