import { CONFIG } from '../../config/config';
import { bodyCollides as sharedBodyCollides, bodyOverlapsBlock as sharedBodyOverlapsBlock } from '../aabb';
import type { ISolidityProbe, Vec3 } from '../contracts';
import { wrapAngle } from './defs';
import { KNOCKBACK_POP_UP_SPEED } from './tuning';

/**
 * AABB body physics as pure functions over an explicit state record.
 * `EntityBody` is a thin compatibility wrapper; new code can use the
 * functions directly. Collision/overlap math is the shared aabb.ts
 * implementation the player uses (one copy, contact-snapping included).
 */

export interface EntityBodyConfig {
  readonly width: number;
  readonly height: number;
  readonly gravity?: number;
  readonly jumpVelocity?: number;
  readonly stepHeight?: number;
  readonly gravityScale?: number;
  readonly terminalVelocity?: number;
}

export interface BodyState {
  pos: Vec3;
  vel: Vec3;
  onGround: boolean;
  readonly width: number;
  readonly height: number;
  readonly gravity: number;
  readonly jumpVelocity: number;
  readonly stepHeight: number;
  readonly gravityScale: number;
  readonly terminalVelocity: number;
  readonly knock: { x: number; z: number };
  /** Surface-bobbing phase while swimming (body-step advances it). */
  swimPhaseRadians: number;
}

export interface BodyStepResult {
  readonly hitWall: boolean;
  readonly steppedUp: boolean;
  readonly landingImpact: number;
}

export const finiteOr = (value: number | undefined, fallback: number): number =>
  value !== undefined && Number.isFinite(value) ? value : fallback;

export function createBodyState(pos: Vec3, cfg: EntityBodyConfig): BodyState {
  return {
    pos: { ...pos },
    vel: { x: 0, y: 0, z: 0 },
    onGround: false,
    width: cfg.width,
    height: cfg.height,
    gravity: finiteOr(cfg.gravity, CONFIG.player.gravity),
    jumpVelocity: finiteOr(cfg.jumpVelocity, CONFIG.player.jump),
    stepHeight: finiteOr(cfg.stepHeight, CONFIG.player.stepHeight),
    gravityScale: finiteOr(cfg.gravityScale, 1),
    terminalVelocity: finiteOr(cfg.terminalVelocity, CONFIG.player.terminalVelocity),
    knock: { x: 0, z: 0 },
    swimPhaseRadians: 0,
  };
}

export function bodyCollides(state: BodyState, px: number, py: number, pz: number, isSolid: ISolidityProbe): boolean {
  return sharedBodyCollides({ widthBlocks: state.width, heightBlocks: state.height }, isSolid, px, py, pz);
}

export function bodyOverlapsBlock(state: BodyState, bx: number, by: number, bz: number): boolean {
  return sharedBodyOverlapsBlock({ widthBlocks: state.width, heightBlocks: state.height }, state.pos, bx, by, bz);
}

export function applyBodyKnockback(state: BodyState, from: Vec3, strength = 6): void {
  if (!Number.isFinite(strength)) return;
  let dx = state.pos.x - from.x;
  let dz = state.pos.z - from.z;
  const len = Math.hypot(dx, dz);
  if (!Number.isFinite(len)) return;
  if (len < 1e-4) {
    dx = 0;
    dz = 1;
  } else {
    dx /= len;
    dz /= len;
  }
  state.knock.x += dx * strength;
  state.knock.z += dz * strength;
  if (state.onGround) state.vel.y = Math.max(state.vel.y, KNOCKBACK_POP_UP_SPEED);
  state.onGround = false;
}

export function bodyJump(state: BodyState, strength = 1): void {
  if (!state.onGround || !Number.isFinite(strength)) return;
  state.vel.y = state.jumpVelocity * strength;
  state.onGround = false;
}

/** Turn `yaw` toward `targetYaw` by at most `rate * dt` radians. */
export function turnYawToward(yaw: number, targetYaw: number, rate: number, dt: number): number {
  const delta = wrapAngle(targetYaw - yaw);
  const maxTurn = rate * dt;
  return wrapAngle(yaw + Math.max(-maxTurn, Math.min(maxTurn, delta)));
}
