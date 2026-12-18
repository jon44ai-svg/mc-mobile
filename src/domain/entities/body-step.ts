import type { ISolidityProbe, Vec3 } from '../contracts';
import { bodyCollides, type BodyState, type BodyStepResult } from './body';

type Axis = 'x' | 'y' | 'z';

interface MutableStepResult {
  hitWall: boolean;
  steppedUp: boolean;
  landingImpact: number;
}

function tryAutoStep(state: BodyState, isSolid: ISolidityProbe, result: MutableStepResult): boolean {
  if (state.stepHeight <= 0 || !state.onGround) return false;
  for (let rise = 0.1; rise <= state.stepHeight + 0.1; rise += 0.1) {
    const lift = Math.min(rise, state.stepHeight);
    if (!bodyCollides(state, state.pos.x, state.pos.y + lift, state.pos.z, isSolid)) {
      state.pos.y += lift;
      result.steppedUp = true;
      return true;
    }
    if (lift >= state.stepHeight) break;
  }
  return false;
}

function moveBodyAxis(
  state: BodyState,
  axis: Axis,
  delta: number,
  isSolid: ISolidityProbe,
  result: MutableStepResult,
): void {
  if (delta === 0) return;
  const before = state.pos[axis];
  state.pos[axis] += delta;
  if (!bodyCollides(state, state.pos.x, state.pos.y, state.pos.z, isSolid)) return;
  if (axis !== 'y' && tryAutoStep(state, isSolid, result)) return;
  state.pos[axis] = before;
  if (axis === 'y') {
    if (delta < 0) {
      state.onGround = true;
      if (state.vel.y < -1) result.landingImpact = Math.max(result.landingImpact, -state.vel.y);
    }
    state.vel.y = 0;
  } else {
    result.hitWall = true;
  }
}

/** Advance physics; `wish` is desired horizontal velocity, knockback rides on top. */
export function stepBody(state: BodyState, dtRaw: number, wish: Vec3, isSolid: ISolidityProbe): BodyStepResult {
  const result: MutableStepResult = { hitWall: false, steppedUp: false, landingImpact: 0 };
  if (!Number.isFinite(dtRaw) || !Number.isFinite(wish.x) || !Number.isFinite(wish.z)) return result;
  const dt = Math.max(0, Math.min(dtRaw, 0.25));
  if (dt === 0) return result;
  const steps = Math.max(1, Math.ceil(dt / (1 / 60)));
  const sdt = dt / steps;
  for (let i = 0; i < steps; i++) {
    const decay = Math.exp(-6 * sdt);
    state.knock.x *= decay;
    state.knock.z *= decay;
    state.vel.x = wish.x + state.knock.x;
    state.vel.z = wish.z + state.knock.z;
    state.vel.y = Math.max(state.vel.y - state.gravity * state.gravityScale * sdt, state.terminalVelocity);
    state.onGround = false;
    moveBodyAxis(state, 'y', state.vel.y * sdt, isSolid, result);
    moveBodyAxis(state, 'x', state.vel.x * sdt, isSolid, result);
    moveBodyAxis(state, 'z', state.vel.z * sdt, isSolid, result);
  }
  return result;
}
