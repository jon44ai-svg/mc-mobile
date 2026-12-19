import type { Settings } from '../application/ports';

export interface TouchControlsConfig {
  /** Ms a look touch must be held before break starts. <= 0 means "use default" (350). */
  readonly breakDelay: number;
  /** Legacy: repeat cadence now owned by the game. Accepted for config compatibility. */
  readonly breakRepeat?: number;
  /** Max ms for a tap to count as tap-place. */
  readonly tapTime: number;
  /**
   * Tap/drag displacement threshold in CSS px at DPR 3 (the tuned reference
   * density). Converted per gesture: clamp(tapMove * 3 / dpr, 8, 20) CSS px.
   */
  readonly tapMove: number;
  /** Radians of look per CSS px dragged, before settings.sensitivity. */
  readonly lookSens: number;
}

export type TouchSettings = Pick<Settings, 'sensitivity' | 'invertY' | 'leftHanded'>;

export interface TouchPointLike {
  readonly identifier: number;
  readonly clientX: number;
  readonly clientY: number;
}

export interface TouchEventLike {
  readonly changedTouches: Iterable<TouchPointLike>;
  readonly touches: { readonly length: number };
  /** Event creation time (ms, performance timeline) when the DOM provides it. */
  readonly timeStamp?: number;
  preventDefault(): void;
}

/** Minimal event-target surface; a real HTMLElement satisfies this. */
export interface TouchLayer {
  addEventListener(type: string, listener: (e: TouchEventLike) => void, options?: AddEventListenerOptions): void;
  removeEventListener(type: string, listener: (e: TouchEventLike) => void, options?: EventListenerOptions): void;
}

/** Minimal style surface for the joystick base/knob visuals. */
export interface JoystickElement {
  readonly style: {
    display: string;
    left: string;
    top: string;
    transform: string;
  };
}

export interface TouchControlsOptions {
  /** Live settings getter; read per gesture/event so changes apply immediately. */
  readonly settings?: () => TouchSettings;
  readonly joystickBase?: JoystickElement | null;
  readonly joystickKnob?: JoystickElement | null;
  /** Viewport width in CSS px. Default: globalThis.innerWidth. */
  readonly viewportWidth?: () => number;
  /** Device pixel ratio for tap-threshold scaling. Default: globalThis.devicePixelRatio. */
  readonly devicePixelRatio?: () => number;
  /** Clock in ms for tap timing. Default: performance.now. */
  readonly now?: () => number;
  /** Joystick deadzone as a fraction of radius. Default 0.12. */
  readonly deadzone?: number;
  /** Rescaled joystick magnitude at/above which sprint engages. Default 0.92. */
  readonly sprintThreshold?: number;
  /** Joystick radius in CSS px. Default 52. */
  readonly radius?: number;
  /** Overrides cfg.breakDelay when set (including 0 for instant break). */
  readonly breakDelayMs?: number;
}

export const DEFAULT_BREAK_DELAY_MS = 350;
export const DEFAULT_DEADZONE = 0.12;
export const DEFAULT_SPRINT_THRESHOLD = 0.92;
export const DEFAULT_RADIUS = 52;
export const JOYSTICK_ZONE_FRACTION = 0.45;
export const BASE_HALF_PX = 64;

export interface JoystickVector {
  readonly x: number;
  readonly z: number;
  /** Curved magnitude in [0, 1] after deadzone + response curve. */
  readonly magnitude: number;
}

/**
 * Response-curve exponent: >1 gives fine control at small pushes
 * (creep/walk) while full deflection still reaches exactly 1, so
 * sprint (threshold on curved magnitude) only engages near the rim.
 */
export const JOYSTICK_CURVE_EXPONENT = 1.4;

/**
 * Pure joystick mapping: deadzone + rescale so the usable range starts at
 * the deadzone edge and still reaches exactly 1 at full deflection, then
 * the response curve above. Knob up (dy < 0) is forward (+z); knob right
 * is strafe right (+x).
 */
export function joystickVector(dx: number, dy: number, radius: number, deadzone: number): JoystickVector {
  const dist = Math.hypot(dx, dy);
  if (dist === 0 || radius <= 0) return { x: 0, z: 0, magnitude: 0 };
  const raw = Math.min(dist / radius, 1);
  if (raw < deadzone) return { x: 0, z: 0, magnitude: 0 };
  const magnitude = ((raw - deadzone) / (1 - deadzone)) ** JOYSTICK_CURVE_EXPONENT;
  const ux = dx / dist;
  const uz = -dy / dist;
  // `+ 0` normalises -0 so consumers/tests never see negative zero.
  return { x: ux * magnitude + 0, z: uz * magnitude + 0, magnitude };
}
