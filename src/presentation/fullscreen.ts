/**
 * Fullscreen adapter (wave 2, Jo: "Also add full screen").
 *
 * Fullscreen is requested on the document element so the whole shell
 * (canvas + HUD + overlays) goes fullscreen, not just the canvas. The
 * renderer needs no fullscreen-specific code: entering/leaving fires
 * `resize`, which game.ts already handles (plus `orientationchange`).
 *
 * Contract: toggle()/enter()/exit() NEVER throw or reject. Headless
 * browsers, missing user activation, iframe permission policy, and
 * iPhone Safari (no element Fullscreen API at all) all surface as a
 * result value the UI can explain, mirroring how DesktopControls
 * swallows pointer-lock rejections.
 *
 * State sync: `fullscreenchange` (and the legacy `webkitfullscreenchange`)
 * is the source of truth, so browser-driven exits (Esc, swipe, F11)
 * update every button. This module deliberately never touches pause or
 * pointer-lock state: Esc in fullscreen may also drop pointer lock, and
 * the existing pointer-lock-exit -> pause path owns that transition.
 *
 * Shortcut: Alt+Enter. Plain F is toggle-fly and F11 is browser-owned
 * (it toggles browser chrome fullscreen without setting
 * document.fullscreenElement, so intercepting it would desync state).
 *
 * DOM-light and injectable like DesktopControls: the document is a
 * structural interface satisfied by the real DOM and faked in tests.
 * WebKit-prefixed members cover older Safari/iPad; iPhone Safari has
 * neither spelling and reports `supported === false`.
 */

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

export const FULLSCREEN_UNSUPPORTED_HINT =
  'Fullscreen is not available in this browser. On iPhone/iPad, use Share → Add to Home Screen, then open Voxel Sandbox from the home screen for a full-screen app view.';

export const FULLSCREEN_STANDALONE_HINT =
  'You are already in the installed full-screen app view, so there is nothing extra to toggle.';

export const FULLSCREEN_REJECTED_HINT =
  'The browser blocked fullscreen. Tap the fullscreen button again, or check the browser site settings.';

/** True when this document can put an element into fullscreen at all. */
export function isFullscreenSupported(doc: FullscreenDocumentLike | null | undefined): boolean {
  if (!doc) return false;
  if (doc.fullscreenEnabled === false || doc.webkitFullscreenEnabled === false) return false;
  const el = doc.documentElement;
  return typeof el.requestFullscreen === 'function' || typeof el.webkitRequestFullscreen === 'function';
}

/**
 * True when running as an installed PWA (already chrome-less/full-screen).
 * Injectable for tests; defaults read the real window/navigator.
 */
export function isStandaloneDisplay(env?: {
  matchMedia?: (query: string) => { matches: boolean };
  navigatorStandalone?: boolean;
}): boolean {
  const matchMedia = env?.matchMedia ?? globalThis.matchMedia?.bind(globalThis);
  if (matchMedia?.('(display-mode: fullscreen)').matches) return true;
  if (matchMedia?.('(display-mode: standalone)').matches) return true;
  const navStandalone =
    env?.navigatorStandalone ?? (globalThis.navigator as { standalone?: boolean } | undefined)?.standalone;
  return navStandalone === true;
}

/** Explanation to show when the toggle cannot work here, else null. */
export function fullscreenUnavailableHint(supported: boolean, standalone: boolean): string | null {
  if (supported) return null;
  return standalone ? FULLSCREEN_STANDALONE_HINT : FULLSCREEN_UNSUPPORTED_HINT;
}

export class FullscreenController {
  readonly #doc: FullscreenDocumentLike | null;
  readonly #listeners = new Set<FullscreenListener>();
  #lastKnown: boolean;
  #disposed = false;

  constructor(doc?: FullscreenDocumentLike | null) {
    this.#doc = doc === undefined ? ((globalThis as { document?: FullscreenDocumentLike }).document ?? null) : doc;
    this.#lastKnown = this.isFullscreen();
    this.#doc?.addEventListener('fullscreenchange', this.#onChange);
    this.#doc?.addEventListener('webkitfullscreenchange', this.#onChange);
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
    if (!this.supported || !this.#doc) return 'unsupported';
    if (this.isFullscreen()) return 'entered';
    try {
      const el = this.#doc.documentElement;
      const result =
        typeof el.requestFullscreen === 'function'
          ? el.requestFullscreen({ navigationUI: 'hide' })
          : el.webkitRequestFullscreen?.();
      await result;
    } catch {
      return 'rejected';
    }
    this.#sync();
    return 'entered';
  }

  async exit(): Promise<FullscreenResult> {
    if (!this.supported || !this.#doc) return 'unsupported';
    if (!this.isFullscreen()) return 'exited';
    try {
      const result =
        typeof this.#doc.exitFullscreen === 'function'
          ? this.#doc.exitFullscreen()
          : this.#doc.webkitExitFullscreen?.();
      await result;
    } catch {
      return 'rejected';
    }
    this.#sync();
    return 'exited';
  }

  toggle(): Promise<FullscreenResult> {
    return this.isFullscreen() ? this.exit() : this.enter();
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#doc?.removeEventListener('fullscreenchange', this.#onChange);
    this.#doc?.removeEventListener('webkitfullscreenchange', this.#onChange);
    this.#listeners.clear();
  }

  #onChange = (): void => {
    this.#sync();
  };

  /** Notify subscribers only on an actual flip (event + promise may both fire). */
  #sync(): void {
    const now = this.isFullscreen();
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

// ---------------------------------------------------------------- shortcut

export interface ShortcutEventLike {
  readonly code?: string;
  readonly altKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly repeat?: boolean;
  readonly target?: unknown;
  preventDefault(): void;
}

export interface ShortcutTargetLike {
  addEventListener(type: string, listener: (e: ShortcutEventLike) => void): void;
  removeEventListener(type: string, listener: (e: ShortcutEventLike) => void): void;
}

function isTypingTarget(target: unknown): boolean {
  if (target === null || typeof target !== 'object') return false;
  const t = target as { tagName?: unknown; isContentEditable?: unknown };
  if (t.isContentEditable === true) return true;
  return t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT';
}

/** Alt+Enter toggles fullscreen (F is fly, F11 is the browser's). */
export function isFullscreenShortcut(e: ShortcutEventLike): boolean {
  if (e.altKey !== true || e.ctrlKey === true || e.metaKey === true) return false;
  if (e.repeat === true) return false;
  if (e.code !== 'Enter' && e.code !== 'NumpadEnter') return false;
  return !isTypingTarget(e.target);
}

/** Install the Alt+Enter listener once (shell entry); returns an uninstaller. */
export function installFullscreenShortcut(
  controller: FullscreenController,
  target: ShortcutTargetLike = globalThis as unknown as ShortcutTargetLike,
): () => void {
  const onKeyDown = (e: ShortcutEventLike): void => {
    if (!isFullscreenShortcut(e)) return;
    e.preventDefault();
    void controller.toggle();
  };
  target.addEventListener('keydown', onKeyDown);
  return () => target.removeEventListener('keydown', onKeyDown);
}
