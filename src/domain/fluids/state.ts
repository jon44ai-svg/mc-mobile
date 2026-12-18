import type { BlockEntities } from '../block-entities';
import type { FluidWorld } from './cells';
import { FluidCellQueue } from './queue';

export interface FluidSimState {
  readonly world: FluidWorld;
  readonly entities: BlockEntities;
  readonly waterQueue: FluidCellQueue;
  readonly lavaQueue: FluidCellQueue;
  step: number;
  accumulatorSeconds: number;
}

export function createFluidSimState(world: FluidWorld, entities: BlockEntities): FluidSimState {
  return {
    world,
    entities,
    waterQueue: new FluidCellQueue(),
    lavaQueue: new FluidCellQueue(),
    step: 0,
    accumulatorSeconds: 0,
  };
}

export function fluidPendingCount(state: FluidSimState): number {
  return state.waterQueue.size + state.lavaQueue.size;
}
