/** When sounds may play: action scaling, rate limits, haptics, mob voicing. */
import type { GameEvent } from '../../domain/contracts';
import { clamp01, LANDING_IMPACT_FULL_SCALE, scaledIntensity } from './audio-math';

/** How a material recipe is re-voiced per action. */
export type MaterialAction = 'break' | 'place' | 'step';

export interface ActionScaling {
  readonly pitchMul: number;
  readonly gainMul: number;
  readonly decayMul: number;
  readonly filterMul: number;
}

export const ACTION_SCALING: Readonly<Record<MaterialAction, ActionScaling>> = Object.freeze({
  // Break is the reference voicing.
  break: Object.freeze({ pitchMul: 1, gainMul: 1, decayMul: 1, filterMul: 1 }),
  // Place: same family, shorter and lower — a "thock".
  place: Object.freeze({ pitchMul: 0.8, gainMul: 0.75, decayMul: 0.6, filterMul: 0.85 }),
  // Footstep: quiet, short scuff of the underfoot material.
  step: Object.freeze({ pitchMul: 0.9, gainMul: 0.22, decayMul: 0.45, filterMul: 0.9 }),
});

/**
 * Crack tick voicing from break progress in [0, 1]: rate-limiting lives in
 * the engine, but pitch and gain rise as the block nears breaking.
 */
export function crackScaling(progress: number): ActionScaling {
  const p = clamp01(progress);
  return {
    pitchMul: 1.15 + 0.55 * p,
    gainMul: 0.14 + 0.2 * p,
    decayMul: 0.3,
    filterMul: 1.2 + 0.6 * p,
  };
}

/** Minimum ms between identical sounds, keyed by sound family. */
export type GameEventType = GameEvent['type'];

export const RATE_LIMIT_MS: Readonly<Partial<Record<GameEventType, number>>> = Object.freeze({
  'block-broken': 50,
  'block-placed': 50,
  'place-blocked': 600,
  'block-crack': 70,
  step: 170,
  jumped: 150,
  landed: 120,
  hurt: 180,
  died: 500,
  respawned: 300,
  'item-gained': 80,
  crafted: 120,
  'mob-sound': 350,
  'mob-spawned': 300,
  'mob-died': 200,
  'day-phase': 1000,
  objective: 300,
  'ui-click': 40,
  saved: 300,
  'save-failed': 1000,
});

export const DEFAULT_RATE_LIMIT_MS = 60;

/**
 * Identical-sound rate limiter. Pure and clock-injected: callers pass a
 * monotonic-ish ms timestamp, so tests never touch real timers.
 */
export interface SoundRateLimiter {
  /** Returns true (and records the play) when `key` may sound at `nowMs`. */
  tryAcquire(key: string, nowMs: number, intervalMs: number): boolean;
  reset(): void;
}

export function createSoundRateLimiter(): SoundRateLimiter {
  const lastPlayedAt = new Map<string, number>();
  return {
    tryAcquire(key, nowMs, intervalMs) {
      const last = lastPlayedAt.get(key);
      if (last !== undefined && nowMs - last < intervalMs) return false;
      lastPlayedAt.set(key, nowMs);
      return true;
    },
    reset() {
      lastPlayedAt.clear();
    },
  };
}

/** Haptic patterns by event type; throttled by createHapticGate. */
export const HAPTIC_PATTERNS: Readonly<Partial<Record<GameEventType, readonly number[]>>> = Object.freeze({
  'block-placed': Object.freeze([8]),
  'block-broken': Object.freeze([15]),
  landed: Object.freeze([30]),
  hurt: Object.freeze([40, 30, 40]),
  objective: Object.freeze([12, 40, 12]),
});

/** Minimum ms between haptics (hurt has its own, longer, gate in the engine). */
export const HAPTIC_MIN_INTERVAL_MS = 60;
export const HURT_HAPTIC_GATE_MS = 200;
/** Landing impact (scaled 0-1) below which no haptic fires. */
export const LANDING_HAPTIC_MIN_INTENSITY = 0.55;

export type MobTemperament = 'passive' | 'hostile';

const HOSTILE_HINTS: readonly string[] = [
  'zombie',
  'skeleton',
  'spider',
  'creeper',
  'slime',
  'witch',
  'phantom',
  'hostile',
  'monster',
  'goblin',
  'wolf', // angry by default in this synth; rename the kind to opt out
];

/** Classify a free-form mob kind string for voicing; unknown kinds are passive. */
export function classifyMobKind(kind: string): MobTemperament {
  const normalized = kind.toLowerCase();
  return HOSTILE_HINTS.some((hint) => normalized.includes(hint)) ? 'hostile' : 'passive';
}

/** Haptic throttle state as a closure; hurt bypasses general gate, own longer one. */
export function createHapticGate(
  vibrate: (pattern: readonly number[]) => void,
  enabled: boolean,
): (event: GameEvent, nowMs: number) => void {
  let lastAt = Number.NEGATIVE_INFINITY;
  let lastHurtAt = Number.NEGATIVE_INFINITY;
  return (event, nowMs) => {
    if (!enabled) return;
    let pattern: readonly number[] | undefined = HAPTIC_PATTERNS[event.type];
    if (
      event.type === 'landed' &&
      scaledIntensity(event.impact, LANDING_IMPACT_FULL_SCALE) < LANDING_HAPTIC_MIN_INTENSITY
    )
      pattern = undefined;
    if (!pattern) return;
    if (event.type === 'hurt') {
      if (nowMs - lastHurtAt < HURT_HAPTIC_GATE_MS) return;
      lastHurtAt = nowMs;
    } else {
      if (nowMs - lastAt < HAPTIC_MIN_INTERVAL_MS) return;
      lastAt = nowMs;
    }
    vibrate(pattern);
  };
}
