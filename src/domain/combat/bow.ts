import type { Vec3 } from '../contracts';
import { lookDirection } from '../raycast';

export const BOW_FULL_DRAW_SECONDS = 1;
/** Below this power the bow will not loose (vanilla-ish fizzle threshold). */
export const BOW_MIN_POWER = 0.1;
/** Arrow launch speed at full power, blocks/sec (sized to this world). */
export const ARROW_MAX_SPEED = 32;
export const ARROW_GRAVITY = 20;
export const ARROW_DRAG_PER_TICK = 0.99;
export const ARROW_MAX_AGE_SECONDS = 30;

/**
 * Draw power 0..1 from hold time, vanilla curve: with t = draw fraction,
 * power = (t² + 2t) / 3 — snappy early, full at BOW_FULL_DRAW_SECONDS.
 */
export function bowDrawPower(drawSeconds: number): number {
  if (!Number.isFinite(drawSeconds) || drawSeconds <= 0) return 0;
  const t = Math.min(1, drawSeconds / BOW_FULL_DRAW_SECONDS);
  return (t * t + 2 * t) / 3;
}

export function bowCanFire(power: number): boolean {
  return Number.isFinite(power) && power >= BOW_MIN_POWER;
}

export function arrowSpeed(power: number): number {
  const p = Number.isFinite(power) ? Math.max(0, Math.min(1, power)) : 0;
  return p * ARROW_MAX_SPEED;
}

/** Arrow damage by draw power: 2 (barely drawn) .. 9 (full draw). */
export function arrowDamage(power: number): number {
  const p = Number.isFinite(power) ? Math.max(0, Math.min(1, power)) : 0;
  return Math.max(1, Math.round(1 + 8 * p));
}

export interface ArrowProjectile {
  readonly pos: Vec3;
  readonly vel: Vec3;
  /** Draw power 0..1 the arrow was loosed with (drives damage). */
  readonly power: number;
  readonly age: number;
  /** Shooter id; a target with this id is never hit (no self-shots). */
  readonly ownerId: string | number | null;
}

/** Loose an arrow from `origin` along `direction` (need not be normalized). */
export function createArrow(
  origin: Vec3,
  direction: Vec3,
  power: number,
  ownerId: string | number | null = null,
): ArrowProjectile {
  const len = Math.hypot(direction.x, direction.y, direction.z);
  const speed = arrowSpeed(power);
  const scale = len < 1e-6 ? 0 : speed / len;
  return {
    pos: { ...origin },
    vel: { x: direction.x * scale, y: direction.y * scale, z: direction.z * scale },
    power: Number.isFinite(power) ? Math.max(0, Math.min(1, power)) : 0,
    age: 0,
    ownerId,
  };
}

/** Loose an arrow along a look direction (player yaw/pitch convention). */
export function createArrowFromLook(
  origin: Vec3,
  yaw: number,
  pitch: number,
  power: number,
  ownerId: string | number | null = null,
): ArrowProjectile {
  return createArrow(origin, lookDirection(yaw, pitch), power, ownerId);
}
