/**
 * Critically damped spring to zero, semi-implicit substeps so the
 * velocity cap bounds actual per-frame eye movement. Sprinting up a
 * 45° slope rises 7.4 blocks/s average; uncapped, the spring peaks
 * past 12 and lags the eye below the feet.
 */

export interface SpringOffsetState {
  offsetBlocks: number;
  velocityBlocksPerSecond: number;
}

const MAX_EYE_VELOCITY_BLOCKS_PER_SECOND = 8.5;
const SETTLE_OFFSET_BLOCKS = 0.001;
const SETTLE_VELOCITY_BLOCKS_PER_SECOND = 0.01;

const SPRING_SUBSTEP_SECONDS = 1 / 240;

export function springOffsetToZero(state: SpringOffsetState, dtSeconds: number, smoothSeconds: number): void {
  if (dtSeconds <= 0) return;
  const omega = 2 / smoothSeconds;
  const substeps = Math.max(1, Math.ceil(dtSeconds / SPRING_SUBSTEP_SECONDS));
  const substepSeconds = dtSeconds / substeps;
  for (let i = 0; i < substeps; i++) {
    const acceleration = -omega * omega * state.offsetBlocks - 2 * omega * state.velocityBlocksPerSecond;
    state.velocityBlocksPerSecond = Math.max(
      -MAX_EYE_VELOCITY_BLOCKS_PER_SECOND,
      Math.min(MAX_EYE_VELOCITY_BLOCKS_PER_SECOND, state.velocityBlocksPerSecond + acceleration * substepSeconds),
    );
    state.offsetBlocks += state.velocityBlocksPerSecond * substepSeconds;
  }
  if (
    Math.abs(state.offsetBlocks) < SETTLE_OFFSET_BLOCKS &&
    Math.abs(state.velocityBlocksPerSecond) < SETTLE_VELOCITY_BLOCKS_PER_SECOND
  ) {
    state.offsetBlocks = 0;
    state.velocityBlocksPerSecond = 0;
  }
}
