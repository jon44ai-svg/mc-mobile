import type { ISolidityProbe, Vec3 } from './contracts';

/**
 * Shared axis-aligned body physics (player + entities): collision
 * probe, block overlap, axis-separated movement with auto-step and
 * contact snapping. Pure functions over an explicit body state.
 * Entities still carry a duplicate copy — adopt this (flagged).
 */

export interface BodyDimensions {
  readonly widthBlocks: number;
  readonly heightBlocks: number;
}

export interface BodyState {
  readonly pos: Vec3;
  readonly vel: Vec3;
  onGround: boolean;
  lastLandingImpact: number;
}

export type Axis = 'x' | 'y' | 'z';

const CONTACT_EPSILON = 1e-6;
const SNAP_ITERATIONS = 24;

export function bodyCollides(
  dimensions: BodyDimensions,
  isSolid: ISolidityProbe,
  px: number,
  py: number,
  pz: number,
): boolean {
  const halfWidth = dimensions.widthBlocks / 2;
  const x0 = Math.floor(px - halfWidth);
  const x1 = Math.floor(px + halfWidth - CONTACT_EPSILON);
  const y0 = Math.floor(py);
  const y1 = Math.floor(py + dimensions.heightBlocks - CONTACT_EPSILON);
  const z0 = Math.floor(pz - halfWidth);
  const z1 = Math.floor(pz + halfWidth - CONTACT_EPSILON);
  for (let x = x0; x <= x1; x++)
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) if (isSolid(x, y, z)) return true;
  return false;
}

export function bodyOverlapsBlock(dimensions: BodyDimensions, pos: Vec3, bx: number, by: number, bz: number): boolean {
  const halfWidth = dimensions.widthBlocks / 2;
  return (
    bx < pos.x + halfWidth &&
    bx + 1 > pos.x - halfWidth &&
    by < pos.y + dimensions.heightBlocks &&
    by + 1 > pos.y &&
    bz < pos.z + halfWidth &&
    bz + 1 > pos.z - halfWidth
  );
}

const HALF_STEP_RISE_BLOCKS = 0.51;
const FULL_STEP_RISE_BLOCKS = 1.01;
const STEP_HEIGHT_TOLERANCE_BLOCKS = 0.02;

/**
 * Auto-step onto a half/full block while grounded. The body rises in
 * one tick (collision correctness); `onAutoStep` reports the rise so
 * the caller can smooth the camera eye over it (step-smoothing.ts).
 * Never fires airborne, so deliberate jumps, swimming and flying —
 * all of which clear onGround before the horizontal move — are
 * unaffected, and a wall taller than the step height still blocks.
 */
function tryAutoStep(
  body: BodyState,
  dimensions: BodyDimensions,
  isSolid: ISolidityProbe,
  axis: Axis,
  stepHeightBlocks: number,
  onAutoStep: ((riseBlocks: number) => void) | undefined,
): boolean {
  if (axis === 'y' || stepHeightBlocks <= 0 || !body.onGround) return false;
  for (const riseBlocks of [HALF_STEP_RISE_BLOCKS, FULL_STEP_RISE_BLOCKS]) {
    if (riseBlocks > stepHeightBlocks + STEP_HEIGHT_TOLERANCE_BLOCKS) continue;
    if (!bodyCollides(dimensions, isSolid, body.pos.x, body.pos.y + riseBlocks, body.pos.z)) {
      body.pos.y += riseBlocks;
      onAutoStep?.(riseBlocks);
      return true;
    }
  }
  return false;
}

/** Move along one axis; false when contact stopped the move (snapped flush). */
export function moveBodyAxis(
  body: BodyState,
  dimensions: BodyDimensions,
  isSolid: ISolidityProbe,
  axis: Axis,
  deltaBlocks: number,
  stepHeightBlocks: number,
  onAutoStep?: (riseBlocks: number) => void,
): boolean {
  if (deltaBlocks === 0) return true;
  const start = body.pos[axis];
  body.pos[axis] += deltaBlocks;
  if (!bodyCollides(dimensions, isSolid, body.pos.x, body.pos.y, body.pos.z)) return true;
  if (tryAutoStep(body, dimensions, isSolid, axis, stepHeightBlocks, onAutoStep)) return true;
  let freeFraction = 0;
  let blockedFraction = 1;
  for (let i = 0; i < SNAP_ITERATIONS; i++) {
    const midFraction = (freeFraction + blockedFraction) / 2;
    body.pos[axis] = start + deltaBlocks * midFraction;
    if (bodyCollides(dimensions, isSolid, body.pos.x, body.pos.y, body.pos.z)) blockedFraction = midFraction;
    else freeFraction = midFraction;
  }
  body.pos[axis] = start + deltaBlocks * freeFraction;
  if (axis === 'y') {
    if (deltaBlocks < 0) {
      body.onGround = true;
      if (body.vel.y < -1) body.lastLandingImpact = Math.max(body.lastLandingImpact, -body.vel.y);
    }
    body.vel.y = 0;
  }
  return false;
}
