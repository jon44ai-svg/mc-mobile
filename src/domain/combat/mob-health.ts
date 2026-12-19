import { MOB_DAMAGE_NUMBER_MS, MOB_HEALTH_BAR_VISIBLE_MS } from '../../config/health';
import type { Vec3 } from '../contracts';

/**
 * Mob health-bar rules: when a bar shows, its fill, display name, and
 * world→screen projection for the DOM overlay (the mob renderer draws
 * the 3D body + hurt flash; bars are HUD so they stay readable).
 */

export interface MobHealthVisibilityInput {
  readonly health: number;
  readonly aimed: boolean;
  readonly lastDamagedAtMs: number | null;
  readonly nowMs: number;
}

/** Bar shows while aimed at, or for a window after taking damage. Dead mobs never show. */
export function mobHealthBarVisible(input: MobHealthVisibilityInput): boolean {
  if (input.health <= 0) return false;
  if (input.aimed) return true;
  if (input.lastDamagedAtMs === null) return false;
  const ageMs = input.nowMs - input.lastDamagedAtMs;
  return ageMs >= 0 && ageMs <= MOB_HEALTH_BAR_VISIBLE_MS;
}

export function mobHealthFraction(health: number, maxHealth: number): number {
  if (!Number.isFinite(health) || !Number.isFinite(maxHealth) || maxHealth <= 0) return 0;
  return Math.max(0, Math.min(1, health / maxHealth));
}

/** 'zombie' → 'Zombie'; unknown kinds still render readably. */
export function mobDisplayName(kind: string): string {
  return kind.length === 0 ? 'Mob' : kind.charAt(0).toUpperCase() + kind.slice(1);
}

export interface ScreenPoint {
  /** Normalized viewport coords: 0..1 across, 0..1 down. May exceed when off-screen. */
  readonly x: number;
  readonly y: number;
  readonly distanceBlocks: number;
}

export interface CameraView {
  readonly eye: Vec3;
  readonly yaw: number;
  readonly pitch: number;
  /** Vertical field of view, radians. */
  readonly fovRad: number;
  readonly aspect: number;
}

/**
 * Project a world point (mob head) to normalized screen coords.
 * Null when behind the camera or inputs are degenerate. Basis matches
 * lookDirection: forward = (-sin yaw·cos pitch, sin pitch, -cos yaw·cos pitch).
 */
export function projectToScreen(point: Vec3, view: CameraView): ScreenPoint | null {
  const dx = point.x - view.eye.x;
  const dy = point.y - view.eye.y;
  const dz = point.z - view.eye.z;
  if (![dx, dy, dz, view.yaw, view.pitch, view.fovRad, view.aspect].every(Number.isFinite)) return null;
  if (view.fovRad <= 0 || view.fovRad >= Math.PI || view.aspect <= 0) return null;
  const sinYaw = Math.sin(view.yaw);
  const cosYaw = Math.cos(view.yaw);
  const sinPitch = Math.sin(view.pitch);
  const cosPitch = Math.cos(view.pitch);
  const forward = dx * -sinYaw * cosPitch + dy * sinPitch + dz * -cosYaw * cosPitch;
  if (forward <= 0.1) return null;
  const right = dx * cosYaw + dz * -sinYaw;
  const up = dx * sinYaw * sinPitch + dy * cosPitch + dz * cosYaw * sinPitch;
  const tanHalfFov = Math.tan(view.fovRad / 2);
  return {
    x: 0.5 + right / forward / (2 * tanHalfFov * view.aspect),
    y: 0.5 - up / forward / (2 * tanHalfFov),
    distanceBlocks: Math.hypot(dx, dy, dz),
  };
}

export interface MobDamageNumberInput {
  readonly lastDamageAmount: number | null;
  readonly lastDamagedAtMs: number | null;
  readonly nowMs: number;
}

/** Floating "-N" shows for MOB_DAMAGE_NUMBER_MS after a landed hit. */
export function mobDamageNumberVisible(input: MobDamageNumberInput): boolean {
  if (input.lastDamageAmount === null || input.lastDamageAmount <= 0) return false;
  if (input.lastDamagedAtMs === null) return false;
  const ageMs = input.nowMs - input.lastDamagedAtMs;
  return ageMs >= 0 && ageMs <= MOB_DAMAGE_NUMBER_MS;
}
