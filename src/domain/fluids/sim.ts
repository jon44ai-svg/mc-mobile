import { parseEntityKey, type BlockEntities } from '../block-entities';
import type { Vec3 } from '../contracts';
import {
  DEFAULT_FLUID_BUDGET,
  FLUID_TICK_SECONDS,
  LAVA_TICK_DIVISOR,
  MAX_FLUID_STEPS_PER_UPDATE,
  emptyBucket,
  fillBucket,
  fluidCellKey,
  fluidKindOfBlock,
  type FluidKind,
  type FluidTickResult,
  type FluidWorld,
} from './cells';
import { enqueueAffectedFluidCells, enqueueFluidCell, processFluidCell } from './process';
import { createFluidSimState, fluidPendingCount, type FluidSimState } from './state';

export function notifyFluidChanged(state: FluidSimState, x: number, y: number, z: number): void {
  if (![x, y, z].every(Number.isInteger)) return;
  const hint = fluidKindOfBlock(state.world.get(x, y, z)) ?? 'water';
  enqueueFluidCell(state, x, y, z, hint);
  enqueueAffectedFluidCells(state, x, y, z, hint);
}

export function tickFluidSim(state: FluidSimState, budget: number = DEFAULT_FLUID_BUDGET): FluidTickResult {
  const limit = Number.isFinite(budget) ? Math.max(0, Math.floor(budget)) : DEFAULT_FLUID_BUDGET;
  state.step++;
  const changed: Vec3[] = [];
  const seen = new Set<string>();
  const record = (x: number, y: number, z: number): void => {
    const key = fluidCellKey(x, y, z);
    if (seen.has(key)) return;
    seen.add(key);
    changed.push({ x, y, z });
  };
  let processed = 0;
  const queues = state.step % LAVA_TICK_DIVISOR === 0 ? [state.waterQueue, state.lavaQueue] : [state.waterQueue];
  for (const queue of queues) {
    const wavefront = queue.size;
    for (let i = 0; i < wavefront && processed < limit; i++) {
      const cell = queue.shift();
      if (!cell) break;
      processed++;
      processFluidCell(state, cell.x, cell.y, cell.z, record);
    }
  }
  return { changed, processed, pending: fluidPendingCount(state) };
}

export function updateFluidSim(
  state: FluidSimState,
  dtSeconds: number,
  budgetPerStep: number = DEFAULT_FLUID_BUDGET,
): FluidTickResult & { steps: number } {
  if (!Number.isFinite(dtSeconds) || dtSeconds <= 0) {
    return { changed: [], processed: 0, pending: fluidPendingCount(state), steps: 0 };
  }
  state.accumulatorSeconds += dtSeconds;
  let steps = Math.floor(state.accumulatorSeconds / FLUID_TICK_SECONDS);
  if (steps > MAX_FLUID_STEPS_PER_UPDATE) {
    steps = MAX_FLUID_STEPS_PER_UPDATE;
    state.accumulatorSeconds = 0;
  } else {
    state.accumulatorSeconds -= steps * FLUID_TICK_SECONDS;
  }
  const changed: Vec3[] = [];
  const seen = new Set<string>();
  let processed = 0;
  for (let i = 0; i < steps; i++) {
    const result = tickFluidSim(state, budgetPerStep);
    processed += result.processed;
    for (const pos of result.changed) {
      const key = fluidCellKey(pos.x, pos.y, pos.z);
      if (seen.has(key)) continue;
      seen.add(key);
      changed.push(pos);
    }
  }
  return { changed, processed, pending: fluidPendingCount(state), steps };
}

/** Thin wrapper over FluidSimState + free functions; deps injected once. */
export class FluidSim {
  readonly #state: FluidSimState;

  constructor(world: FluidWorld, entities: BlockEntities) {
    this.#state = createFluidSimState(world, entities);
  }

  get state(): FluidSimState {
    return this.#state;
  }

  get pending(): number {
    return fluidPendingCount(this.#state);
  }

  notifyChanged(x: number, y: number, z: number): void {
    notifyFluidChanged(this.#state, x, y, z);
  }

  seedFromEntities(): number {
    let seeded = 0;
    for (const [key, entityState] of this.#state.entities.entries()) {
      if (entityState.kind !== 'fluid') continue;
      const pos = parseEntityKey(key);
      if (!pos) continue;
      this.notifyChanged(pos.x, pos.y, pos.z);
      seeded++;
    }
    return seeded;
  }

  fillBucket(pos: Vec3): 'water-bucket' | 'lava-bucket' | null {
    const filled = fillBucket(this.#state.world, this.#state.entities, pos);
    if (filled) this.notifyChanged(pos.x, pos.y, pos.z);
    return filled;
  }

  emptyBucket(pos: Vec3, kind: FluidKind): boolean {
    const placed = emptyBucket(this.#state.world, this.#state.entities, pos, kind);
    if (placed) this.notifyChanged(pos.x, pos.y, pos.z);
    return placed;
  }

  tick(budget: number = DEFAULT_FLUID_BUDGET): FluidTickResult {
    return tickFluidSim(this.#state, budget);
  }

  update(dtSeconds: number, budgetPerStep: number = DEFAULT_FLUID_BUDGET): FluidTickResult & { steps: number } {
    return updateFluidSim(this.#state, dtSeconds, budgetPerStep);
  }
}
