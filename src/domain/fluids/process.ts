import { AIR, BLOCK } from '../../config/blocks';
import {
  FLUID_BLOCK,
  FLUID_HORIZONTAL,
  FLUID_NEIGHBOURS,
  FLUID_SOURCE_LEVEL,
  fluidAt,
  fluidKindOfBlock,
  isFluidReplaceable,
  isFluidSupport,
  type FluidKind,
} from './cells';
import { strongestFluidContribution } from './contribution';
import type { FluidSimState } from './state';

export function enqueueFluidCell(state: FluidSimState, x: number, y: number, z: number, hint: FluidKind): void {
  if (!state.world.inBounds(x, y, z)) return;
  const kind = fluidKindOfBlock(state.world.get(x, y, z)) ?? hint;
  (kind === 'lava' ? state.lavaQueue : state.waterQueue).push(x, y, z);
}

/** Neighbours whose desired state a change at (x,y,z) can affect. */
export function enqueueAffectedFluidCells(
  state: FluidSimState,
  x: number,
  y: number,
  z: number,
  hint: FluidKind,
): void {
  for (const d of FLUID_NEIGHBOURS) enqueueFluidCell(state, x + d.x, y + d.y, z + d.z, hint);
  // The cell above may gain/lose its down-flow, which gates whether it
  // contributes sideways — its horizontal neighbours must re-evaluate.
  for (const d of FLUID_HORIZONTAL) enqueueFluidCell(state, x + d.x, y + 1, z + d.z, hint);
}

/** /** */
function recordFluidChange(
  state: FluidSimState,
  x: number,
  y: number,
  z: number,
  kind: FluidKind,
  record: (x: number, y: number, z: number) => void,
): void {
  record(x, y, z);
  enqueueFluidCell(state, x, y, z, kind);
  enqueueAffectedFluidCells(state, x, y, z, kind);
}

function setFlowingCell(state: FluidSimState, x: number, y: number, z: number, kind: FluidKind, level: number): void {
  state.world.set(x, y, z, FLUID_BLOCK[kind]);
  state.entities.set(x, y, z, { kind: 'fluid', level, source: false });
}

export function processFluidCell(
  state: FluidSimState,
  x: number,
  y: number,
  z: number,
  record: (x: number, y: number, z: number) => void,
): void {
  const world = state.world;
  const entities = state.entities;
  if (!world.inBounds(x, y, z)) return;
  const cell = fluidAt(world, entities, x, y, z);

  if (!cell) {
    // Stale sidecar entry under a non-fluid block: drop it.
    if (entities.get(x, y, z)?.kind === 'fluid') {
      entities.delete(x, y, z);
      record(x, y, z);
    }
    if (!isFluidReplaceable(world, entities, x, y, z)) return;
    // Air/replaceable voxel: does anything flow in?
    const incoming = strongestFluidContribution(state, x, y, z, null);
    if (!incoming) return;
    setFlowingCell(state, x, y, z, incoming.kind, incoming.level);
    recordFluidChange(state, x, y, z, incoming.kind, record);
    return;
  }

  // Water/lava contact: the lava side solidifies to cobblestone.
  const other: FluidKind = cell.kind === 'water' ? 'lava' : 'water';
  let reacted = false;
  for (const d of FLUID_NEIGHBOURS) {
    const nx = x + d.x;
    const ny = y + d.y;
    const nz = z + d.z;
    if (fluidKindOfBlock(world.get(nx, ny, nz)) !== other) continue;
    const lavaPos = cell.kind === 'lava' ? { x, y, z } : { x: nx, y: ny, z: nz };
    if (!world.inBounds(lavaPos.x, lavaPos.y, lavaPos.z)) continue;
    world.set(lavaPos.x, lavaPos.y, lavaPos.z, BLOCK.cobble);
    entities.delete(lavaPos.x, lavaPos.y, lavaPos.z);
    record(lavaPos.x, lavaPos.y, lavaPos.z);
    enqueueAffectedFluidCells(state, lavaPos.x, lavaPos.y, lavaPos.z, 'water');
    reacted = true;
    if (cell.kind === 'lava') return; // this cell is gone
  }
  if (reacted) {
    // Neighbourhood changed under us; re-evaluate next wavefront.
    enqueueFluidCell(state, x, y, z, cell.kind);
    return;
  }

  if (cell.source) {
    // Normalise an explicit source entry; implicit sources stay implicit.
    const entityState = entities.get(x, y, z);
    if (entityState?.kind === 'fluid' && entityState.level !== FLUID_SOURCE_LEVEL) {
      entities.set(x, y, z, { kind: 'fluid', level: FLUID_SOURCE_LEVEL, source: true });
      record(x, y, z);
    }
    return;
  }

  // Flowing: infinite-source promotion, else relax toward contributions.
  let sourceNeighbours = 0;
  for (const d of FLUID_HORIZONTAL) {
    const n = fluidAt(world, entities, x + d.x, y, z + d.z);
    if (n?.kind === cell.kind && n.source) sourceNeighbours++;
  }
  if (sourceNeighbours >= 2 && isFluidSupport(world, entities, x, y - 1, z, cell.kind)) {
    entities.set(x, y, z, { kind: 'fluid', level: FLUID_SOURCE_LEVEL, source: true });
    recordFluidChange(state, x, y, z, cell.kind, record);
    return;
  }

  const incoming = strongestFluidContribution(state, x, y, z, cell.kind);
  if (!incoming) {
    world.set(x, y, z, AIR);
    entities.delete(x, y, z);
    recordFluidChange(state, x, y, z, cell.kind, record);
    return;
  }
  if (incoming.level !== cell.level) {
    setFlowingCell(state, x, y, z, cell.kind, incoming.level);
    recordFluidChange(state, x, y, z, cell.kind, record);
  }
}

/** /** */
