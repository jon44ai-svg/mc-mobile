import type { Settings } from '../application/ports';
import type { ActionHooks } from '../domain/contracts';
import type { InputState } from './input-state';

/**
 * Desktop adapter (plan 06 §3.3/3.5/3.8/3.23).
 *
 *  - WASD/arrows move (per-direction OR, never double-counted), Space jump,
 *    Shift sprint + fly-down, Ctrl sprint. Writes only the 'desktop' slice.
 *  - Digit1-9 / Numpad1-9 -> selectSlot(0-8); wheel -> cycleSlot(±1) with
 *    delta accumulation so trackpad micro-deltas cycle smoothly. Wheel is
 *    honoured while pointer-locked, or in drag-look fallback mode (below).
 *  - LMB hold -> setBreakHeld, RMB hold -> setPlaceHeld (button-specific
 *    release; the game owns repeat cadence). Context menu prevented.
 *  - KeyF -> onToggleFly, KeyE -> onInventory. Escape is NOT handled here:
 *    the shell owns overlay keys (Escape/E/digits toggle overlays), and a
 *    second Escape handler here double-fired with the shell's — the shell
 *    saw the just-opened pause overlay and closed it in the same keydown.
 *    Pointer-lock exit (below) still fires onPause.
 *  - Pointer lock: clicking the layer while unlocked requests lock. A
 *    left-click capture does not fire break (it is the focus gesture), but
 *    a right-click is unambiguous place intent, so it places immediately
 *    as well as requesting lock — previously the first RMB did nothing and
 *    placing looked broken until a second click. The request promise is
 *    always caught (B05) — a rejection (Esc cooldown, unsupported) never
 *    becomes an unhandled rejection; instead the adapter enters drag-look
 *    fallback: hold a mouse button and drag past a small threshold to look
 *    around. Browsers that fail lock silently (no promise, no lock event)
 *    are detected too: a request still unlocked after 500ms on the next
 *    mousedown engages the same fallback.
 *  - Mouse look only while pointer-locked (movementX/Y), or via drag-look
 *    fallback. Sensitivity + invertY come from the settings getter.
 *  - Stuck-input reset (B08): window blur, pagehide, tab hidden, and
 *    pointer-lock exit all clear keys/buttons, reset the desktop slice and
 *    emit setBreakHeld(false)/setPlaceHeld(false) if held. Lock exit also
 *    fires onPause (Esc is the pause gesture while locked; the browser
 *    consumes the Escape keydown itself) — onPause is a request, so the
 *    handler must be idempotent.
 *
 * DOM-light and injectable: layer/document/window are structural interfaces
 * satisfied by the real DOM, and can be faked in tests. dispose() removes
 * every listener and neutralises held state; it does not exit pointer lock
 * (the shell owns lock lifecycle).
 */

export interface DesktopControlsConfig {
  /** Legacy: repeat cadence now owned by the game. Accepted for config compatibility. */
  readonly breakRepeat?: number;
  /** Radians of look per mouse count, before settings.sensitivity. */
  readonly lookSens: number;
}

export type DesktopSettings = Pick<Settings, 'sensitivity' | 'invertY' | 'leftHanded'>;

/** Broad event shape covering keyboard/mouse/wheel; real DOM events satisfy it. */
export interface DesktopEventLike {
  readonly code?: string;
  readonly target?: unknown;
  readonly repeat?: boolean;
  readonly button?: number;
  readonly movementX?: number;
  readonly movementY?: number;
  readonly clientX?: number;
  readonly clientY?: number;
  readonly deltaY?: number;
  readonly deltaMode?: number;
  preventDefault(): void;
}

export interface DesktopEventTarget {
  addEventListener(type: string, listener: (e: DesktopEventLike) => void, options?: AddEventListenerOptions): void;
  removeEventListener(type: string, listener: (e: DesktopEventLike) => void, options?: EventListenerOptions): void;
}

export interface DesktopLayer extends DesktopEventTarget {
  requestPointerLock(): Promise<void> | void;
}

export interface DesktopDocument extends DesktopEventTarget {
  readonly pointerLockElement: unknown;
  readonly hidden: boolean;
  exitPointerLock?: () => void;
}

export interface DesktopControlsOptions {
  /** Live settings getter; read per event so changes apply immediately. */
  readonly settings?: () => DesktopSettings;
  /** Pause request (pointer-lock exit only; shell owns Escape). Must be idempotent. */
  readonly onPause?: () => void;
  readonly onToggleFly?: () => void;
  readonly onInventory?: () => void;
  /** Injectable document. Default: globalThis.document. */
  readonly document?: DesktopDocument;
  /** Injectable window (blur/pagehide). Default: globalThis. */
  readonly window?: DesktopEventTarget;
  /** Allow drag-look when pointer lock is unavailable/rejected. Default true. */
  readonly dragLookFallback?: boolean;
  /** Clock in ms for silent lock-failure detection. Default: performance.now. */
  readonly now?: () => number;
}

const WHEEL_STEP_PX = 40; // Firefox line-mode notch = 3 lines x 16px = 48
const DRAG_LOOK_THRESHOLD_PX = 6;

const FORWARD = ['KeyW', 'ArrowUp'] as const;
const BACK = ['KeyS', 'ArrowDown'] as const;
const LEFT = ['KeyA', 'ArrowLeft'] as const;
const RIGHT = ['KeyD', 'ArrowRight'] as const;
const PREVENT_DEFAULT_CODES = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

export class DesktopControls {
  readonly #layer: DesktopLayer;
  readonly #doc: DesktopDocument;
  readonly #win: DesktopEventTarget;
  readonly #state: InputState;
  readonly #actions: ActionHooks;
  readonly #cfg: DesktopControlsConfig;
  readonly #options: DesktopControlsOptions;

  readonly #keys = new Set<string>();
  #breakHeld = false;
  #placeHeld = false;
  #wheelAcc = 0;
  /** True after a lock request failed; enables drag-look + unlocked wheel. */
  #lockFailed = false;
  /** When the outstanding lock request was made, for silent-failure detection. */
  #lockPendingSince: number | null = null;
  #wasLocked = false;
  #drag: { button: number; startX: number; startY: number; lastX: number; lastY: number; active: boolean } | null =
    null;
  #disposed = false;

  constructor(
    layer: DesktopLayer,
    state: InputState,
    actions: ActionHooks,
    cfg: DesktopControlsConfig,
    options: DesktopControlsOptions = {},
  ) {
    const doc = options.document ?? (globalThis as { document?: DesktopDocument }).document;
    if (!doc) throw new TypeError('DesktopControls: no document available; pass options.document');
    this.#layer = layer;
    this.#doc = doc;
    this.#win = options.window ?? (globalThis as unknown as DesktopEventTarget);
    this.#state = state;
    this.#actions = actions;
    this.#cfg = cfg;
    this.#options = options;

    layer.addEventListener('mousedown', this.#onMouseDown);
    layer.addEventListener('wheel', this.#onWheel, { passive: false });
    doc.addEventListener('mouseup', this.#onMouseUp);
    doc.addEventListener('mousemove', this.#onMouseMove);
    doc.addEventListener('contextmenu', this.#onContextMenu);
    doc.addEventListener('keydown', this.#onKeyDown);
    doc.addEventListener('keyup', this.#onKeyUp);
    doc.addEventListener('visibilitychange', this.#onVisibilityChange);
    doc.addEventListener('pointerlockchange', this.#onPointerLockChange);
    this.#win.addEventListener('blur', this.#onBlur);
    this.#win.addEventListener('pagehide', this.#onBlur);
  }

  /**
   * Clear keys/buttons, reset the desktop slice, and release held actions.
   * Listeners stay attached. Idempotent.
   */
  reset(): void {
    this.#lockPendingSince = null;
    this.#keys.clear();
    this.#wheelAcc = 0;
    this.#drag = null;
    this.#state.reset('desktop');
    this.#setBreakHeld(false);
    this.#setPlaceHeld(false);
  }

  /** Release pointer lock so menus/death overlays get a usable cursor. */
  releasePointerLock(): void {
    this.#wasLocked = false;
    if (this.#locked()) {
      try {
        this.#doc.exitPointerLock?.();
      } catch {
        /* best-effort */
      }
    }
  }

  /** Remove every listener and neutralise held state. Idempotent. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#layer.removeEventListener('mousedown', this.#onMouseDown);
    this.#layer.removeEventListener('wheel', this.#onWheel);
    this.#doc.removeEventListener('mouseup', this.#onMouseUp);
    this.#doc.removeEventListener('mousemove', this.#onMouseMove);
    this.#doc.removeEventListener('contextmenu', this.#onContextMenu);
    this.#doc.removeEventListener('keydown', this.#onKeyDown);
    this.#doc.removeEventListener('keyup', this.#onKeyUp);
    this.#doc.removeEventListener('visibilitychange', this.#onVisibilityChange);
    this.#doc.removeEventListener('pointerlockchange', this.#onPointerLockChange);
    this.#win.removeEventListener('blur', this.#onBlur);
    this.#win.removeEventListener('pagehide', this.#onBlur);
    this.releasePointerLock();
    this.reset();
  }

  #settings(): DesktopSettings {
    return this.#options.settings?.() ?? { sensitivity: 1, invertY: false, leftHanded: false };
  }

  #locked(): boolean {
    return this.#doc.pointerLockElement === this.#layer;
  }

  #setBreakHeld(held: boolean): void {
    if (this.#breakHeld === held) return;
    this.#breakHeld = held;
    this.#actions.setBreakHeld(held, 'desktop');
  }

  #setPlaceHeld(held: boolean): void {
    if (this.#placeHeld === held) return;
    this.#placeHeld = held;
    this.#actions.setPlaceHeld(held, 'desktop');
  }

  #now(): number {
    return this.#options.now?.() ?? performance.now();
  }

  #requestLock(): void {
    this.#lockPendingSince = this.#now();
    try {
      const result = this.#layer.requestPointerLock();
      if (result !== undefined && typeof result.catch === 'function') {
        // Swallow rejections (Esc cooldown, unsupported): fall back to
        // drag-look instead of surfacing a fatal unhandled rejection (B05).
        result.catch(() => {
          this.#lockFailed = true;
          this.#lockPendingSince = null;
        });
      }
    } catch {
      this.#lockFailed = true;
      this.#lockPendingSince = null;
    }
  }

  #onMouseDown = (e: DesktopEventLike): void => {
    const button = e.button ?? 0;
    if (!this.#locked()) {
      // Silent lock failure (no promise rejection, never locked): after a
      // grace period, treat as failed so clicks act via drag-look fallback
      // instead of being swallowed as capture clicks forever.
      if (this.#lockPendingSince !== null && this.#now() - this.#lockPendingSince > 500) {
        this.#lockFailed = true;
      }
      const wasLockFailed = this.#lockFailed;
      this.#requestLock();
      if (this.#options.dragLookFallback !== false) {
        const x = e.clientX ?? 0;
        const y = e.clientY ?? 0;
        this.#drag = { button, startX: x, startY: y, lastX: x, lastY: y, active: false };
      }
      // In drag-look fallback (lock already failed), holding the button
      // breaks/places until a drag turns it into look. A right-click
      // capture places immediately too: RMB is never the focus gesture,
      // and swallowing it made placing look broken. LMB capture still
      // never breaks (clicking to focus must not mine the crosshair block).
      if (wasLockFailed || button === 2) {
        if (button === 0) this.#setBreakHeld(true);
        else if (button === 2) this.#setPlaceHeld(true);
      }
      return;
    }
    if (button === 0) this.#setBreakHeld(true);
    else if (button === 2) this.#setPlaceHeld(true);
  };

  #onMouseUp = (e: DesktopEventLike): void => {
    const button = e.button ?? 0;
    // Button-specific release: letting go of LMB must not cancel RMB place.
    if (button === 0) this.#setBreakHeld(false);
    else if (button === 2) this.#setPlaceHeld(false);
    if (this.#drag !== null && this.#drag.button === button) this.#drag = null;
  };

  #onMouseMove = (e: DesktopEventLike): void => {
    const settings = this.#settings();
    const sens = this.#cfg.lookSens * settings.sensitivity;
    const invert = settings.invertY ? -1 : 1;
    if (this.#locked()) {
      this.#state.addLook((e.movementX ?? 0) * sens, (e.movementY ?? 0) * sens * invert);
      return;
    }
    const drag = this.#drag;
    if (drag === null) return;
    const x = e.clientX ?? drag.lastX;
    const y = e.clientY ?? drag.lastY;
    if (!drag.active && Math.hypot(x - drag.startX, y - drag.startY) > DRAG_LOOK_THRESHOLD_PX) {
      drag.active = true;
      if (drag.button === 0) this.#setBreakHeld(false);
      else if (drag.button === 2) this.#setPlaceHeld(false);
      drag.lastX = x;
      drag.lastY = y;
      return; // start looking from here, no initial jump
    }
    if (drag.active) {
      this.#state.addLook((x - drag.lastX) * sens, (y - drag.lastY) * sens * invert);
      drag.lastX = x;
      drag.lastY = y;
    }
  };

  #onWheel = (e: DesktopEventLike): void => {
    if (!this.#locked() && !this.#lockFailed) return; // don't hijack wheel over menus
    e.preventDefault();
    const mode = e.deltaMode ?? 0;
    const scale = mode === 1 ? 16 : mode === 2 ? 400 : 1;
    this.#wheelAcc += (e.deltaY ?? 0) * scale;
    while (Math.abs(this.#wheelAcc) >= WHEEL_STEP_PX) {
      const delta = this.#wheelAcc > 0 ? 1 : -1;
      this.#wheelAcc -= delta * WHEEL_STEP_PX;
      this.#actions.cycleSlot(delta);
    }
  };

  #onContextMenu = (e: DesktopEventLike): void => {
    e.preventDefault();
  };

  #onKeyDown = (e: DesktopEventLike): void => {
    const code = e.code ?? '';
    // Keys belong to overlay controls (sliders/buttons/inputs) when focused
    // there; Escape is shell-owned and ignored here. Prevents Space/arrows being
    // stolen from settings UI while an overlay is open.
    if (code !== 'Escape' && isFormControlTarget(e.target)) return;
    if (PREVENT_DEFAULT_CODES.has(code)) e.preventDefault();
    if (e.repeat === true) return; // held keys already recorded; discrete actions fire once
    this.#keys.add(code);
    this.#applyKeys();

    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(code);
    if (digit?.[1] !== undefined) {
      this.#actions.selectSlot(Number(digit[1]) - 1);
    } else if (code === 'KeyF') {
      this.#options.onToggleFly?.();
    } else if (code === 'KeyE') {
      this.#options.onInventory?.();
    }
    // Escape: shell-owned (see header); lock exit fires onPause instead.
  };

  #onKeyUp = (e: DesktopEventLike): void => {
    if ((e.code ?? '') !== 'Escape' && isFormControlTarget(e.target)) {
      this.#keys.delete(e.code ?? '');
      this.#applyKeys();
      return;
    }
    this.#keys.delete(e.code ?? '');
    this.#applyKeys();
  };

  #applyKeys(): void {
    const has = (codes: readonly string[]): boolean => codes.some((c) => this.#keys.has(c));
    const slice = this.#state.source('desktop');
    slice.move.x = (has(RIGHT) ? 1 : 0) - (has(LEFT) ? 1 : 0);
    slice.move.z = (has(FORWARD) ? 1 : 0) - (has(BACK) ? 1 : 0);
    slice.jumpHeld = this.#keys.has('Space');
    const shift = this.#keys.has('ShiftLeft') || this.#keys.has('ShiftRight');
    const ctrl = this.#keys.has('ControlLeft') || this.#keys.has('ControlRight');
    slice.sprintHeld = shift || ctrl;
    // Shift doubles as fly-down; the game interprets it by flying state.
    slice.downHeld = shift;
  }

  #onBlur = (): void => {
    this.reset();
  };

  #onVisibilityChange = (): void => {
    if (this.#doc.hidden) this.reset();
  };

  #onPointerLockChange = (): void => {
    const locked = this.#locked();
    if (locked) {
      this.#lockFailed = false;
      this.#lockPendingSince = null;
      this.#drag = null;
    } else if (this.#wasLocked) {
      // Esc / lock loss is the user's "stop" gesture: full reset + pause.
      this.reset();
      this.#options.onPause?.();
    }
    this.#wasLocked = locked;
  };
}

function isFormControlTarget(target: unknown): boolean {
  if (target === null || typeof target !== 'object') return false;
  const t = target as { tagName?: unknown; isContentEditable?: unknown };
  if (t.isContentEditable === true) return true;
  return t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.tagName === 'BUTTON';
}
