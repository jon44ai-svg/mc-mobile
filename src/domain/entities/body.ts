import { CONFIG } from '../../config/config';
import type { ISolidityProbe, Vec3 } from '../contracts';
import { wrapAngle } from './defs';
import { KNOCKBACK_POP_UP_SPEED } from './tuning';

/**
 * AABB body physics as pure functions over an explicit state record.
 * `EntityBody` is a thin compatibility wrapper; new code can use the
 * functions directly. The collision helpers are shared with the player
 * body shape (player.ts has identical collides/overlaps code and can
 * adopt `aabbCollides`/`aabbOverlapsBlock` at integration).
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
  };
}

/** Does an AABB of width/height with feet-centre at (px,py,pz) hit a solid voxel? */
export function aabbCollides(
  width: number,
  height: number,
  px: number,
  py: number,
  pz: number,
  isSolid: ISolidityProbe,
): boolean {
  const w2 = width / 2;
  const EPS = 1e-6;
  const x0 = Math.floor(px - w2);
  const x1 = Math.floor(px + w2 - EPS);
  const y0 = Math.floor(py);
  const y1 = Math.floor(py + height - EPS);
  const z0 = Math.floor(pz - w2);
  const z1 = Math.floor(pz + w2 - EPS);
  for (let x = x0; x <= x1; x++)
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) if (isSolid(x, y, z)) return true;
  return false;
}

export function aabbOverlapsBlock(
  pos: Vec3,
  width: number,
  height: number,
  bx: number,
  by: number,
  bz: number,
): boolean {
  const w2 = width / 2;
  return (
    bx < pos.x + w2 &&
    bx + 1 > pos.x - w2 &&
    by < pos.y + height &&
    by + 1 > pos.y &&
    bz < pos.z + w2 &&
    bz + 1 > pos.z - w2
  );
}

export function bodyCollides(state: BodyState, px: number, py: number, pz: number, isSolid: ISolidityProbe): boolean {
  return aabbCollides(state.width, state.height, px, py, pz, isSolid);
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
