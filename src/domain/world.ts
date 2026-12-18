import { AIR, isKnownBlockId, isSolidBlock } from '../config/blocks';
import type { IBlockSink, IBlockSource, IWorldDimensions } from './contracts';
import {
  forEachVoxel,
  getBlock,
  indexOf,
  isInBounds,
  setBlock,
  transact,
  type WorldListener,
  type WorldState,
} from './world-ops';

export interface WorldDimensions {
  readonly sizeX: number;
  readonly sizeY: number;
  readonly sizeZ: number;
}

/** Bounded voxel storage + change notification; facade over WorldState. */
export class World implements IBlockSource, IBlockSink, IWorldDimensions {
  readonly #state: WorldState;

  constructor({ sizeX, sizeY, sizeZ }: WorldDimensions) {
    if (![sizeX, sizeY, sizeZ].every((n) => Number.isInteger(n) && n > 0)) {
      throw new RangeError(`Invalid world dimensions ${sizeX}x${sizeY}x${sizeZ}`);
    }
    this.#state = {
      sizeX,
      sizeY,
      sizeZ,
      data: new Uint8Array(sizeX * sizeY * sizeZ),
      listeners: new Set(),
      batch: null,
    };
  }

  get sx(): number {
    return this.#state.sizeX;
  }
  get sy(): number {
    return this.#state.sizeY;
  }
  get sz(): number {
    return this.#state.sizeZ;
  }
  get data(): Uint8Array {
    return this.#state.data;
  }

  inBounds(x: number, y: number, z: number): boolean {
    return isInBounds(this.#state, x, y, z);
  }
  get(x: number, y: number, z: number): number {
    return getBlock(this.#state, x, y, z);
  }

  /** Feet Y of the surface at a float column, or null. Floors floats (get does not). */
  surfaceY(x: number, z: number): number | null {
    const state = this.#state;
    const blockX = Math.floor(x);
    const blockZ = Math.floor(z);
    if (blockX < 0 || blockX >= state.sizeX || blockZ < 0 || blockZ >= state.sizeZ) return null;
    for (let y = state.sizeY - 1; y >= 0; y--) if (isSolidBlock(getBlock(state, blockX, y, blockZ))) return y + 1;
    return null;
  }

  surfaceBlockId(x: number, z: number): number | null {
    const y = this.surfaceY(x, z);
    return y === null ? null : this.get(Math.floor(x), y - 1, Math.floor(z));
  }

  set(x: number, y: number, z: number, id: number): boolean {
    return setBlock(this.#state, x, y, z, id);
  }
  transact(fn: () => void): void {
    transact(this.#state, fn);
  }
  clear(): void {
    transact(this.#state, () => forEachVoxel(this.#state, (x, y, z) => setBlock(this.#state, x, y, z, AIR)));
  }
  loadData(data: Uint8Array): boolean {
    const state = this.#state;
    if (data.length !== state.data.length) return false;
    transact(state, () =>
      forEachVoxel(state, (x, y, z) => {
        const id = data[indexOf(state, x, y, z)] ?? AIR;
        setBlock(state, x, y, z, isKnownBlockId(id) ? id : AIR);
      }),
    );
    return true;
  }
  onChange(listener: WorldListener): () => void {
    this.#state.listeners.add(listener);
    return () => {
      this.#state.listeners.delete(listener);
    };
  }
}
