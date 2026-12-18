import type { ISolidityProbe, Vec3 } from '../contracts';
import { ARROW_DRAG_PER_TICK, ARROW_GRAVITY, ARROW_MAX_AGE_SECONDS, arrowDamage, type ArrowProjectile } from './bow';

/** Axis-aligned box a target occupies (feet-centre pos + width/height). */
export interface ArrowTarget {
  readonly id: string | number;
  readonly min: Vec3;
  readonly max: Vec3;
}

export function bodyTarget(id: string | number, feetPos: Vec3, width: number, height: number): ArrowTarget {
  const w2 = width / 2;
  return {
    id,
    min: { x: feetPos.x - w2, y: feetPos.y, z: feetPos.z - w2 },
    max: { x: feetPos.x + w2, y: feetPos.y + height, z: feetPos.z + w2 },
  };
}

export type ArrowHit =
  | { readonly kind: 'block'; readonly block: { x: number; y: number; z: number }; readonly point: Vec3 }
  | { readonly kind: 'target'; readonly targetId: string | number; readonly point: Vec3; readonly damage: number }
  | { readonly kind: 'expired' };

export interface ArrowStepEnv {
  readonly isSolid: ISolidityProbe;
  readonly targets?: readonly ArrowTarget[];
  readonly gravity?: number;
  /** Velocity retained per 1/20s tick (vanilla 0.99). */
  readonly dragPerTick?: number;
}

/** Segment vs AABB (slab method); returns entry t in [0,1] or null. */
function segmentAabbT(from: Vec3, to: Vec3, target: ArrowTarget): number | null {
  let tMin = 0;
  let tMax = 1;
  for (const axis of ['x', 'y', 'z'] as const) {
    const d = to[axis] - from[axis];
    if (Math.abs(d) < 1e-9) {
      if (from[axis] < target.min[axis] || from[axis] > target.max[axis]) return null;
      continue;
    }
    let t1 = (target.min[axis] - from[axis]) / d;
    let t2 = (target.max[axis] - from[axis]) / d;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }
  return tMin;
}

const ARROW_SUBSTEP_BLOCKS = 0.1;
const DRAG_TICKS_PER_SECOND = 20;

interface VoxelEntry {
  readonly t: number;
  readonly block: { x: number; y: number; z: number };
}

/** Earliest solid voxel the segment enters (Amanatides–Woo DDA), or null. */
function segmentVoxelEntry(from: Vec3, to: Vec3, isSolid: ISolidityProbe): VoxelEntry | null {
  const voxel = { x: Math.floor(from.x), y: Math.floor(from.y), z: Math.floor(from.z) };
  if (isSolid(voxel.x, voxel.y, voxel.z)) return { t: 0, block: { ...voxel } };
  const axes = ['x', 'y', 'z'] as const;
  const step = { x: 0, y: 0, z: 0 };
  const tDelta = { x: Infinity, y: Infinity, z: Infinity };
  const tMax = { x: Infinity, y: Infinity, z: Infinity };
  for (const axis of axes) {
    const d = to[axis] - from[axis];
    if (Math.abs(d) < 1e-12) continue;
    step[axis] = d > 0 ? 1 : -1;
    tDelta[axis] = Math.abs(1 / d);
    const boundary = d > 0 ? voxel[axis] + 1 : voxel[axis];
    tMax[axis] = (boundary - from[axis]) / d;
  }
  let t = 0;
  for (let i = 0; i < 64; i++) {
    const axis = tMax.x <= tMax.y && tMax.x <= tMax.z ? 'x' : tMax.y <= tMax.z ? 'y' : 'z';
    t = tMax[axis];
    if (t > 1) return null;
    voxel[axis] += step[axis];
    tMax[axis] += tDelta[axis];
    if (isSolid(voxel.x, voxel.y, voxel.z)) return { t, block: { ...voxel } };
  }
  return null;
}

function pointAt(from: Vec3, to: Vec3, t: number): Vec3 {
  return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, z: from.z + (to.z - from.z) * t };
}

/**
 * Advance an arrow one frame (gravity + drag, sub-stepped). The first hit
 * along each sub-segment wins: a target behind a wall corner is not hit
 * through the wall, and a wall behind the target does not steal the hit.
 * Input is not mutated.
 */
export function stepArrow(
  arrow: ArrowProjectile,
  dt: number,
  env: ArrowStepEnv,
): { readonly arrow: ArrowProjectile; readonly hit: ArrowHit | null } {
  if (!Number.isFinite(dt) || dt <= 0) return { arrow, hit: null };
  const gravity = env.gravity ?? ARROW_GRAVITY;
  const drag = Math.pow(env.dragPerTick ?? ARROW_DRAG_PER_TICK, dt * DRAG_TICKS_PER_SECOND);
  const vel: Vec3 = { x: arrow.vel.x * drag, y: arrow.vel.y * drag - gravity * dt, z: arrow.vel.z * drag };
  const age = arrow.age + dt;
  if (age >= ARROW_MAX_AGE_SECONDS) return { arrow: { ...arrow, vel, age }, hit: { kind: 'expired' } };

  const dist = Math.hypot(vel.x, vel.y, vel.z) * dt;
  const steps = Math.max(1, Math.ceil(dist / ARROW_SUBSTEP_BLOCKS));
  const sdt = dt / steps;
  let pos: Vec3 = { ...arrow.pos };
  for (let i = 0; i < steps; i++) {
    const next: Vec3 = { x: pos.x + vel.x * sdt, y: pos.y + vel.y * sdt, z: pos.z + vel.z * sdt };
    let bestT: number | null = null;
    let bestTarget: ArrowTarget | null = null;
    for (const target of env.targets ?? []) {
      if (arrow.ownerId !== null && target.id === arrow.ownerId) continue;
      const t = segmentAabbT(pos, next, target);
      if (t !== null && (bestT === null || t < bestT)) {
        bestT = t;
        bestTarget = target;
      }
    }
    const voxel = segmentVoxelEntry(pos, next, env.isSolid);
    if (bestTarget && bestT !== null && (voxel === null || bestT <= voxel.t)) {
      const point = pointAt(pos, next, bestT);
      return {
        arrow: { ...arrow, pos: point, vel, age },
        hit: { kind: 'target', targetId: bestTarget.id, point, damage: arrowDamage(arrow.power) },
      };
    }
    if (voxel) {
      const point = pointAt(pos, next, voxel.t);
      return { arrow: { ...arrow, pos: point, vel, age }, hit: { kind: 'block', block: voxel.block, point } };
    }
    pos = next;
  }
  return { arrow: { ...arrow, pos, vel, age }, hit: null };
}
