import type { ActionHooks } from '../domain/contracts';
import type { InputState } from './input-state';

// Touch adapter: writes only the 'touch' slice. One joystick finger +
// one look finger; touchcancel never places; pinch/palm cancels.
// Gesture detail belongs in docs (see report), invariants stay here.

export * from './touch-types';
import {
  BASE_HALF_PX,
  DEFAULT_BREAK_DELAY_MS,
  DEFAULT_DEADZONE,
  DEFAULT_RADIUS,
  DEFAULT_SPRINT_THRESHOLD,
  JOYSTICK_ZONE_FRACTION,
  joystickVector,
  type TouchControlsConfig,
  type TouchEventLike,
  type TouchPointLike,
  type TouchControlsOptions,
  type TouchLayer,
  type TouchSettings,
} from './touch-types';

interface LookEntry {
  readonly id: number;
  lastX: number;
  lastY: number;
  readonly startX: number;
  readonly startY: number;
  readonly startT: number;
  readonly tapThreshold: number;
  moved: boolean;
  /** Break hold has engaged (setBreakHeld(true) was emitted). */
  breakEngaged: boolean;
  /** Gesture was cancelled (drag/pinch/cancel): release must not place. */
  cancelled: boolean;
  timer: ReturnType<typeof setTimeout> | null;
}

export class TouchControls {
  readonly #layer: TouchLayer;
  readonly #state: InputState;
  readonly #actions: ActionHooks;
  readonly #cfg: TouchControlsConfig;
  readonly #options: TouchControlsOptions;
  readonly #breakDelayMs: number;
  readonly #deadzone: number;
  readonly #sprintThreshold: number;
  readonly #radius: number;

  #joyId: number | null = null;
  #joyCX = 0;
  #joyCY = 0;
  #joyStartT = 0;
  #joyTapThreshold = 0;
  #joyMoved = false;
  #look: LookEntry | null = null;
  /** Touch ids deliberately ignored (extra joystick finger, pinch fingers). */
  readonly #ignored = new Set<number>();
  /** Look-zone ids present while pinch-blocked; look resumes when empty. */
  readonly #pinchIds = new Set<number>();
  #disposed = false;

  constructor(
    layer: TouchLayer,
    state: InputState,
    actions: ActionHooks,
    cfg: TouchControlsConfig,
    options: TouchControlsOptions = {},
  ) {
    this.#layer = layer;
    this.#state = state;
    this.#actions = actions;
    this.#cfg = cfg;
    this.#options = options;
    this.#breakDelayMs = options.breakDelayMs ?? (cfg.breakDelay > 0 ? cfg.breakDelay : DEFAULT_BREAK_DELAY_MS);
    this.#deadzone = options.deadzone ?? DEFAULT_DEADZONE;
    this.#sprintThreshold = options.sprintThreshold ?? DEFAULT_SPRINT_THRESHOLD;
    this.#radius = options.radius ?? DEFAULT_RADIUS;

    layer.addEventListener('touchstart', this.#onStart, { passive: false });
    layer.addEventListener('touchmove', this.#onMove, { passive: false });
    layer.addEventListener('touchend', this.#onEnd, { passive: false });
    layer.addEventListener('touchcancel', this.#onCancel, { passive: false });
  }

  /** Cancel every gesture and neutralise the touch slice; listeners stay attached. */
  reset(): void {
    this.#cancelLook();
    this.#pinchIds.clear();
    this.#ignored.clear();
    this.#endJoystick();
    this.#state.reset('touch');
  }

  /** Remove listeners/timers and neutralise held state. Idempotent. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#layer.removeEventListener('touchstart', this.#onStart);
    this.#layer.removeEventListener('touchmove', this.#onMove);
    this.#layer.removeEventListener('touchend', this.#onEnd);
    this.#layer.removeEventListener('touchcancel', this.#onCancel);
    this.reset();
  }

  #settings(): TouchSettings {
    return this.#options.settings?.() ?? { sensitivity: 1, invertY: false, leftHanded: false };
  }

  #now(): number {
    return this.#options.now?.() ?? performance.now();
  }

  /** When the gesture physically happened, not when a busy main thread ran the handler. */
  #eventTime(e: TouchEventLike): number {
    return typeof e.timeStamp === 'number' && Number.isFinite(e.timeStamp) && e.timeStamp > 0
      ? e.timeStamp
      : this.#now();
  }

  /** Release before this (and before break engages) counts as tap-place. */
  get #tapWindowMs(): number {
    return Math.max(this.#cfg.tapTime, this.#breakDelayMs);
  }

  #inJoystickZone(clientX: number): boolean {
    const width = this.#options.viewportWidth?.() ?? globalThis.innerWidth;
    if (!Number.isFinite(width) || width <= 0) return false;
    return this.#settings().leftHanded
      ? clientX > width * (1 - JOYSTICK_ZONE_FRACTION)
      : clientX < width * JOYSTICK_ZONE_FRACTION;
  }

  /** DPR-scaled tap/drag threshold in CSS px, read per gesture (B11). */
  #tapThreshold(): number {
    const dpr = this.#options.devicePixelRatio?.() ?? globalThis.devicePixelRatio ?? 1;
    const safeDpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
    return Math.min(20, Math.max(8, (this.#cfg.tapMove * 3) / safeDpr));
  }

  #onStart = (e: TouchEventLike): void => {
    e.preventDefault();
    if (e.touches.length > 4) {
      // Palm/face touch: cancel everything, ignore all current fingers.
      this.reset();
      for (const t of e.changedTouches) this.#ignored.add(t.identifier);
      return;
    }
    for (const t of e.changedTouches) {
      if (this.#inJoystickZone(t.clientX)) {
        if (this.#joyId !== null) {
          this.#ignored.add(t.identifier); // second joystick finger: ignored, not look
        } else {
          this.#startJoystick(t, e);
        }
      } else if (this.#look !== null || this.#pinchIds.size > 0) {
        // Pinch guard: second look finger cancels the active gesture and
        // blocks look until all look-zone fingers lift.
        if (this.#look !== null) {
          this.#pinchIds.add(this.#look.id);
          this.#cancelLook();
        }
        this.#pinchIds.add(t.identifier);
      } else {
        this.#startLook(t, e);
      }
    }
  };

  #onMove = (e: TouchEventLike): void => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.identifier === this.#joyId) {
        this.#moveJoystick(t);
      } else if (this.#look !== null && t.identifier === this.#look.id) {
        this.#moveLook(t);
      }
      // Ignored/pinch fingers: no-op.
    }
  };

  #onEnd = (e: TouchEventLike): void => {
    e.preventDefault();
    for (const t of e.changedTouches) this.#finishTouch(t, false, e);
  };

  #onCancel = (e: TouchEventLike): void => {
    e.preventDefault();
    for (const t of e.changedTouches) this.#finishTouch(t, true, e);
  };

  #finishTouch(t: TouchPointLike, cancelled: boolean, e: TouchEventLike): void {
    if (t.identifier === this.#joyId) {
      const quickTap =
        !cancelled &&
        this.#look === null &&
        !this.#joyMoved &&
        Math.hypot(t.clientX - this.#joyCX, t.clientY - this.#joyCY) <= this.#joyTapThreshold &&
        this.#eventTime(e) - this.#joyStartT < this.#tapWindowMs;
      this.#endJoystick();
      if (quickTap) this.#actions.placeBlock();
      return;
    }
    this.#ignored.delete(t.identifier);
    this.#pinchIds.delete(t.identifier);
    const entry = this.#look;
    if (entry === null || t.identifier !== entry.id) return;
    this.#look = null;
    if (entry.timer !== null) clearTimeout(entry.timer);
    if (entry.breakEngaged) this.#actions.setBreakHeld(false, 'touch');
    // touchcancel NEVER places (B07); only a clean quick tap does.
    // Duration comes from event timestamps, not handler time: if a janky
    // frame delayed this touchend past the break timer, break may already
    // have engaged (released above) even though the physical tap was
    // quick — it still places instead of doing nothing.
    const quickTap =
      !cancelled && !entry.cancelled && !entry.moved && this.#eventTime(e) - entry.startT < this.#tapWindowMs;
    if (quickTap) this.#actions.placeBlock();
  }

  #startJoystick(t: TouchPointLike, e: TouchEventLike): void {
    this.#joyId = t.identifier;
    this.#joyCX = t.clientX;
    this.#joyCY = t.clientY;
    this.#joyStartT = this.#eventTime(e);
    this.#joyTapThreshold = this.#tapThreshold();
    this.#joyMoved = false;
    const base = this.#options.joystickBase;
    if (base) {
      base.style.display = 'block';
      base.style.left = `${this.#joyCX - BASE_HALF_PX}px`;
      base.style.top = `${this.#joyCY - BASE_HALF_PX}px`;
    }
    const knob = this.#options.joystickKnob;
    if (knob) knob.style.transform = 'translate(0px, 0px)';
    const slice = this.#state.source('touch');
    slice.move.x = 0;
    slice.move.z = 0;
    slice.sprintHeld = false;
  }

  #moveJoystick(t: TouchPointLike): void {
    if (Math.hypot(t.clientX - this.#joyCX, t.clientY - this.#joyCY) > this.#joyTapThreshold) {
      this.#joyMoved = true;
    }
    let dx = t.clientX - this.#joyCX;
    let dy = t.clientY - this.#joyCY;
    const dist = Math.hypot(dx, dy);
    if (dist > this.#radius) {
      dx *= this.#radius / dist;
      dy *= this.#radius / dist;
    }
    const knob = this.#options.joystickKnob;
    if (knob) knob.style.transform = `translate(${dx}px, ${dy}px)`;
    const v = joystickVector(t.clientX - this.#joyCX, t.clientY - this.#joyCY, this.#radius, this.#deadzone);
    const slice = this.#state.source('touch');
    slice.move.x = v.x;
    slice.move.z = v.z;
    slice.sprintHeld = v.magnitude >= this.#sprintThreshold;
  }

  #endJoystick(): void {
    if (this.#joyId === null) return;
    this.#joyId = null;
    const base = this.#options.joystickBase;
    if (base) base.style.display = 'none';
    const slice = this.#state.source('touch');
    slice.move.x = 0;
    slice.move.z = 0;
    slice.sprintHeld = false;
  }

  #startLook(t: TouchPointLike, e: TouchEventLike): void {
    const entry: LookEntry = {
      id: t.identifier,
      lastX: t.clientX,
      lastY: t.clientY,
      startX: t.clientX,
      startY: t.clientY,
      startT: this.#eventTime(e),
      tapThreshold: this.#tapThreshold(),
      moved: false,
      breakEngaged: false,
      cancelled: false,
      timer: null,
    };
    entry.timer = setTimeout(() => {
      entry.timer = null;
      if (this.#look === entry && !entry.moved && !entry.cancelled) {
        entry.breakEngaged = true;
        this.#actions.setBreakHeld(true, 'touch');
      }
    }, this.#breakDelayMs);
    this.#look = entry;
  }

  #moveLook(t: TouchPointLike): void {
    const entry = this.#look;
    if (entry === null) return;
    const settings = this.#settings();
    const sens = this.#cfg.lookSens * settings.sensitivity;
    this.#state.addLook(
      (t.clientX - entry.lastX) * sens,
      (t.clientY - entry.lastY) * sens * (settings.invertY ? -1 : 1),
    );
    entry.lastX = t.clientX;
    entry.lastY = t.clientY;
    if (!entry.moved && Math.hypot(t.clientX - entry.startX, t.clientY - entry.startY) > entry.tapThreshold) {
      entry.moved = true;
      // Dragging ends the break gesture (B10): cancel a pending hold, or
      // release an engaged one. The player must lift and re-hold to break.
      if (entry.timer !== null) {
        clearTimeout(entry.timer);
        entry.timer = null;
      }
      if (entry.breakEngaged) {
        entry.breakEngaged = false;
        entry.cancelled = true;
        this.#actions.setBreakHeld(false, 'touch');
      }
    }
  }

  /** Drop the active look gesture without placing; releases an engaged break hold. */
  #cancelLook(): void {
    const entry = this.#look;
    if (entry === null) return;
    this.#look = null;
    if (entry.timer !== null) clearTimeout(entry.timer);
    if (entry.breakEngaged) this.#actions.setBreakHeld(false, 'touch');
  }
}
