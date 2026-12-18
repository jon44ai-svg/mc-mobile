/** Flowing water/lava + buckets: level 0-7, sources 7, no sidecar entry = implicit static source. */
export {
  DEFAULT_FLUID_BUDGET,
  emptyBucket,
  fillBucket,
  FLUID_SOURCE_LEVEL,
  FLUID_SPREAD_DECREMENT,
  FLUID_TICK_SECONDS,
  fluidAt,
  type FluidCell,
  type FluidKind,
  fluidKindOfBlock,
  type FluidTickResult,
  type FluidWorld,
  LAVA_TICK_DIVISOR,
} from './fluids/cells';
export { FluidSim } from './fluids/sim';
export { type FluidSimState } from './fluids/state';
