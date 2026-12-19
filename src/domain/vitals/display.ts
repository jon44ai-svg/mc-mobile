import { DAMAGE_FLASH_MS, LOW_HEALTH_THRESHOLD, VITAL_PIP_COUNT } from '../../config/health';
import type { Vec3 } from '../contracts';
import { MAX_HEALTH, MAX_HUNGER, REGEN_HUNGER_THRESHOLD, type SurvivalPolicy } from './rules';

/**
 * Pure health-display rules: pip fills, regen state, low-health and
 * damage-flash math. The React HUD renders these; no mode strings here —
 * callers pass the injected SurvivalPolicy like the rest of vitals.
 */

const finiteClamp = (value: number, min: number, max: number): number =>
  Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : min;

/**
 * Fill fraction (0..1) per pip, left to right. Each pip covers
 * max/pipCount points, so 1 HP of 20 is a half heart and fractional
 * damage (armor reduction) shows as a proportional sliver.
 */
export function pipFills(value: number, max: number, pipCount: number = VITAL_PIP_COUNT): readonly number[] {
  const perPip = max / pipCount;
  const clamped = finiteClamp(value, 0, max);
  return Array.from({ length: pipCount }, (_, i) => finiteClamp((clamped - i * perPip) / perPip, 0, 1));
}

export type PipKind = 'full' | 'half' | 'empty';

export function pipKind(fill: number): PipKind {
  if (fill >= 1) return 'full';
  return fill > 0 ? 'half' : 'empty';
}

export type RegenState = 'dead' | 'full' | 'regenerating' | 'blocked-by-hunger' | 'starving';

/** Why health is (or is not) coming back, for hearts/hunger styling. */
export function regenState(health: number, hunger: number, policy: SurvivalPolicy): RegenState {
  if (health <= 0) return 'dead';
  if (policy.doesHungerTick && hunger <= 0) return 'starving';
  if (health >= MAX_HEALTH) return 'full';
  if (policy.regenerates && hunger >= REGEN_HUNGER_THRESHOLD) return 'regenerating';
  return 'blocked-by-hunger';
}

/** Hunger value at/above which regen runs; HUD hint text uses this. */
export const REGEN_HUNGER_MIN = REGEN_HUNGER_THRESHOLD;
export const DISPLAY_MAX_HEALTH = MAX_HEALTH;
export const DISPLAY_MAX_HUNGER = MAX_HUNGER;

export function isLowHealth(health: number): boolean {
  return health > 0 && health <= LOW_HEALTH_THRESHOLD;
}

/**
 * Bearing of a damage source relative to facing: 0 = ahead,
 * +PI/2 = right, PI = behind. Null when the source is at the player
 * (fall/lava/starvation have no direction) or inputs are non-finite.
 * Facing convention matches Player: forward = (-sin yaw, -cos yaw).
 */
export function damageBearingRad(playerPos: Vec3, sourcePos: Vec3, yaw: number): number | null {
  const dx = sourcePos.x - playerPos.x;
  const dz = sourcePos.z - playerPos.z;
  if (![dx, dz, yaw].every(Number.isFinite) || Math.hypot(dx, dz) < 0.01) return null;
  const forward = dx * -Math.sin(yaw) + dz * -Math.cos(yaw);
  const right = dx * Math.cos(yaw) + dz * -Math.sin(yaw);
  return Math.atan2(right, forward);
}

/** Vignette opacity 0..1 for a hit `elapsedMs` ago; bigger hits flash harder. */
export function damageFlashOpacity(amount: number, elapsedMs: number): number {
  if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(elapsedMs) || elapsedMs < 0) return 0;
  const strength = finiteClamp(0.35 + amount * 0.12, 0.35, 0.9);
  return strength * finiteClamp(1 - elapsedMs / DAMAGE_FLASH_MS, 0, 1);
}
