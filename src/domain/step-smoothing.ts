/**
 * Camera-eye smoothing for auto-step. Physics feet still snap onto a
 * 1-block step in one tick (collision correctness), but the eye
 * carries an offset cancelling the snap, repaid by a critically
 * damped spring — the camera glides instead of teleporting 1.01
 * blocks/frame. Step-down mirrors it: eye descent is rate-capped
 * while the fall is step-sized, difference accumulating into the
 * offset. Jumps/swim/fly return the offset to zero unsmoothed.
 */

import { springOffsetToZero, type SpringOffsetState } from './step-eye-spring';

export interface StepEyeState extends SpringOffsetState {
  // offsetBlocks (from SpringOffsetState): eye Y minus feet+eye;
  // negative after step-up, positive after step-down.
  /** Feet Y at the last grounded frame; step-down is measured from here. */
  groundedFeetY: number;
  airborneSeconds: number;
}

export function createStepEyeState(): StepEyeState {
  return { offsetBlocks: 0, velocityBlocksPerSecond: 0, groundedFeetY: 0, airborneSeconds: 0 };
}

export interface StepEyeTuning {
  readonly smoothSeconds: number;
  readonly stepDownMaxDescentBlocksPerSecond: number;
  readonly maxStepBlocks: number;
}

export interface StepEyeFrame {
  readonly dtSeconds: number;
  /** Total auto-step rise the physics body took this frame. */
  readonly autoStepRiseBlocks: number;
  readonly feetY: number;
  /** Feet Y change this frame, including any auto-step rise. */
  readonly feetDeltaYBlocks: number;
  readonly onGround: boolean;
  readonly verticalVelocityBlocksPerSecond: number;
  readonly wantsHorizontalMove: boolean;
  /** Flying / swimming / climbing: eye must track the body directly. */
  readonly freeMovement: boolean;
}

const FREE_MOVEMENT_SMOOTH_SECONDS = 0.05;
const MAX_OFFSET_BLOCKS = 2.5;
const TELEPORT_DELTA_BLOCKS = 2.5;
/** Extra descent allowed per block of offset; long down-slopes stabilise. */
const STEP_DOWN_OFFSET_GAIN_PER_SECOND = 3.5;
/**
 * Walked-down slopes keep the body airborne ~0.4s, landing ~2 steps
 * below takeoff (it falls past one tread); candidacy spans that
 * window only, or walking off a cliff would float the eye.
 */
const STEP_DOWN_MAX_DROP_STEPS = 2.1;
const STEP_DOWN_MAX_AIRBORNE_SECONDS = 0.75;
const STEP_DOWN_MIN_VERTICAL_VELOCITY = -16;
/** Softer spring mid-fall, so repayment doesn't add to fall speed. */
const FALLING_SMOOTH_SECONDS = 0.3;

function clampOffset(state: StepEyeState): void {
  state.offsetBlocks = Math.max(-MAX_OFFSET_BLOCKS, Math.min(MAX_OFFSET_BLOCKS, state.offsetBlocks));
}

function isStepDownFall(state: StepEyeState, frame: StepEyeFrame, tuning: StepEyeTuning): boolean {
  const dropBlocks = state.groundedFeetY - frame.feetY;
  return (
    !frame.onGround &&
    frame.verticalVelocityBlocksPerSecond <= 0 &&
    frame.verticalVelocityBlocksPerSecond >= STEP_DOWN_MIN_VERTICAL_VELOCITY &&
    frame.wantsHorizontalMove &&
    state.airborneSeconds <= STEP_DOWN_MAX_AIRBORNE_SECONDS &&
    dropBlocks > 0 &&
    dropBlocks <= tuning.maxStepBlocks * STEP_DOWN_MAX_DROP_STEPS
  );
}

/**
 * Cap eye descent for a step-down frame, accumulating the excess
 * into the offset. False when descent is already within the cap.
 */
function applyStepDownCap(state: StepEyeState, frame: StepEyeFrame, tuning: StepEyeTuning): boolean {
  const descentBlocks = Math.max(0, -(frame.feetDeltaYBlocks - frame.autoStepRiseBlocks));
  const maxDescent =
    tuning.stepDownMaxDescentBlocksPerSecond + STEP_DOWN_OFFSET_GAIN_PER_SECOND * Math.max(0, state.offsetBlocks);
  const excessBlocks = descentBlocks - maxDescent * frame.dtSeconds;
  if (excessBlocks <= 0) return false;
  state.offsetBlocks += excessBlocks;
  clampOffset(state);
  // No spring this frame: the eye is already descending at the cap.
  state.velocityBlocksPerSecond = 0;
  return true;
}

/** Landing frame of a step-down fall: feet snap the last fraction
 * at fall speed, so the descent cap must cover this frame too. */
function isLandingStepDown(state: StepEyeState, frame: StepEyeFrame, tuning: StepEyeTuning): boolean {
  const dropBlocks = state.groundedFeetY - frame.feetY;
  return (
    frame.onGround &&
    state.airborneSeconds > 0 &&
    frame.wantsHorizontalMove &&
    dropBlocks > 0 &&
    dropBlocks <= tuning.maxStepBlocks * STEP_DOWN_MAX_DROP_STEPS
  );
}

function trackGrounded(state: StepEyeState, frame: StepEyeFrame): void {
  if (frame.onGround) {
    state.groundedFeetY = frame.feetY;
    state.airborneSeconds = 0;
  } else {
    state.airborneSeconds += frame.dtSeconds;
  }
}

export function advanceStepEye(state: StepEyeState, frame: StepEyeFrame, tuning: StepEyeTuning): void {
  if (Math.abs(frame.feetDeltaYBlocks) > TELEPORT_DELTA_BLOCKS) {
    // Teleport / depenetration rescue: no smoothing across the jump.
    state.offsetBlocks = 0;
    state.velocityBlocksPerSecond = 0;
    state.groundedFeetY = frame.feetY;
    return;
  }
  // Cancel the physics snap: feet rose, eye stays, spring repays it.
  state.offsetBlocks -= frame.autoStepRiseBlocks;
  clampOffset(state);

  if (frame.freeMovement) {
    state.groundedFeetY = frame.feetY;
    springOffsetToZero(state, frame.dtSeconds, FREE_MOVEMENT_SMOOTH_SECONDS);
    return;
  }
  const landingStepDown = isLandingStepDown(state, frame, tuning);
  trackGrounded(state, frame);

  if ((landingStepDown || isStepDownFall(state, frame, tuning)) && applyStepDownCap(state, frame, tuning)) {
    return;
  }
  // Descent within cap (e.g. brief airborne frame after auto-step)
  // falls through to the spring; resetting its velocity would stall
  // step-up repayment.
  const fallingWithPositiveOffset =
    !frame.onGround && frame.verticalVelocityBlocksPerSecond < 0 && state.offsetBlocks > 0;
  springOffsetToZero(
    state,
    frame.dtSeconds,
    fallingWithPositiveOffset ? Math.max(tuning.smoothSeconds, FALLING_SMOOTH_SECONDS) : tuning.smoothSeconds,
  );
}
