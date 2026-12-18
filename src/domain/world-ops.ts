import { AIR, isKnownBlockId } from '../config/blocks';
import type { BlockChange } from './contracts';

export type WorldListener = (changes: readonly BlockChange[]) => void;

export interface WorldState {
  readonly sizeX: number;
  readonly sizeY: number;
  readonly sizeZ: number;
  readonly data: Uint8Array;
  readonly listeners: Set<WorldListener>;
  batch: BlockChange[] | null;
}

export const indexOf = (state: WorldState, x: number, y: number, z: number): number =>
  (y * state.sizeZ + z) * state.sizeX + x;

export function isInBounds(state: WorldState, x: number, y: number, z: number): boolean {
  return (
    Number.isInteger(x) &&
    Number.isInteger(y) &&
    Number.isInteger(z) &&
    x >= 0 &&
    x < state.sizeX &&
    y >= 0 &&
    y < state.sizeY &&
    z >= 0 &&
    z < state.sizeZ
  );
}

export const getBlock = (state: WorldState, x: number, y: number, z: number): number =>
  isInBounds(state, x, y, z) ? (state.data[indexOf(state, x, y, z)] ?? AIR) : AIR;

export function notify(state: WorldState, changes: readonly BlockChange[]): void {
  const frozen = Object.freeze([...changes]);
  for (const listener of Array.from(state.listeners)) {
    try {
      listener(frozen);
    } catch {
      // Listener errors are isolated: one bad subscriber starves nobody.
    }
  }
}

export function setBlock(state: WorldState, x: number, y: number, z: number, id: number): boolean {
  if (!isInBounds(state, x, y, z) || !isKnownBlockId(id)) return false;
  const index = indexOf(state, x, y, z);
  const prev = state.data[index] ?? AIR;
  if (prev === id) return false;
  state.data[index] = id;
  const change: BlockChange = Object.freeze({ x, y, z, prev, next: id });
  if (state.batch) state.batch.push(change);
  else notify(state, [change]);
  return true;
}

export function transact(state: WorldState, fn: () => void): void {
  if (state.batch) {
    fn();
    return;
  }
  state.batch = [];
  try {
    fn();
  } finally {
    const changes = state.batch;
    state.batch = null;
    if (changes.length > 0) notify(state, changes);
  }
}

export function forEachVoxel(state: WorldState, visit: (x: number, y: number, z: number) => void): void {
  for (let y = 0; y < state.sizeY; y++)
    for (let z = 0; z < state.sizeZ; z++) for (let x = 0; x < state.sizeX; x++) visit(x, y, z);
}
