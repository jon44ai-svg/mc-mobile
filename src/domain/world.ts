import { AIR, isKnownBlockId, isSolidBlock } from '../config/blocks';
import type { BlockChange, IBlockSink, IBlockSource, IWorldDimensions } from './contracts';

export interface WorldDimensions {
  readonly sizeX: number;
  readonly sizeY: number;
  readonly sizeZ: number;
}

type Listener = (changes: readonly BlockChange[]) => void;

/**
 * Pure voxel storage: flat Uint8Array plus change notification with payloads.
 * Validates coordinates/ids so invalid writes can never create invisible
 * solid blocks. Listener errors are isolated: one throwing subscriber must
 * not corrupt a mutation or starve later subscribers.
 */
export class World implements IBlockSource, IBlockSink, IWorldDimensions {
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly data: Uint8Array;
  readonly #listeners = new Set<Listener>();
  #batch: BlockChange[] | null = null;

  constructor({ sizeX, sizeY, sizeZ }: WorldDimensions) {
    if (![sizeX, sizeY, sizeZ].every((n) => Number.isInteger(n) && n > 0)) {
      throw new Error(`Invalid world dimensions ${sizeX}x${sizeY}x${sizeZ}`);
    }
    this.sx = sizeX;
    this.sy = sizeY;
    this.sz = sizeZ;
    this.data = new Uint8Array(sizeX * sizeY * sizeZ);
  }

  inBounds(x: number, y: number, z: number): boolean {
    return (
      Number.isInteger(x) &&
      Number.isInteger(y) &&
      Number.isInteger(z) &&
      x >= 0 &&
      x < this.sx &&
      y >= 0 &&
      y < this.sy &&
      z >= 0 &&
      z < this.sz
    );
  }

  get(x: number, y: number, z: number): number {
    if (!this.inBounds(x, y, z)) return AIR;
    return this.data[(y * this.sz + z) * this.sx + x] ?? AIR;
  }

  /**
   * Feet Y of the surface at a world-space column (top of the highest
   * solid block), or null when the column has no surface. Accepts float
   * world coordinates and floors to the containing voxel column — unlike
   * get(), which is integer-voxel-only and returns AIR for floats. This
   * distinction was the ambient mob-spawn defect: float spawn candidates
   * fed straight into get() always looked like void.
   */
  surfaceY(x: number, z: number): number | null {
    const bx = Math.floor(x);
    const bz = Math.floor(z);
    if (bx < 0 || bx >= this.sx || bz < 0 || bz >= this.sz) return null;
    for (let y = this.sy - 1; y >= 0; y--) {
      if (isSolidBlock(this.get(bx, y, bz))) return y + 1;
    }
    return null;
  }

  /** Block id of the surface block at a float world column, or null. */
  surfaceBlockId(x: number, z: number): number | null {
    const y = this.surfaceY(x, z);
    return y === null ? null : this.get(Math.floor(x), y - 1, Math.floor(z));
  }

  /** Returns true when the voxel actually changed. Invalid input is a no-op. */
  set(x: number, y: number, z: number, id: number): boolean {
    if (!this.inBounds(x, y, z) || !isKnownBlockId(id)) return false;
    const i = (y * this.sz + z) * this.sx + x;
    const prev = this.data[i] ?? AIR;
    if (prev === id) return false;
    this.data[i] = id;
    const change: BlockChange = Object.freeze({ x, y, z, prev, next: id });
    if (this.#batch) this.#batch.push(change);
    else this.#notify([change]);
    return true;
  }

  /** Run many mutations, notifying once with all changes (worldgen/load). */
  transact(fn: () => void): void {
    if (this.#batch) {
      fn();
      return;
    }
    this.#batch = [];
    try {
      fn();
    } finally {
      const changes = this.#batch;
      this.#batch = null;
      if (changes.length > 0) this.#notify(changes);
    }
  }

  clear(): void {
    this.transact(() => {
      for (let y = 0; y < this.sy; y++)
        for (let z = 0; z < this.sz; z++) for (let x = 0; x < this.sx; x++) this.set(x, y, z, AIR);
    });
  }

  /** Replace all voxels from a snapshot of identical dimensions. */
  loadData(data: Uint8Array): boolean {
    if (data.length !== this.data.length) return false;
    this.transact(() => {
      for (let y = 0; y < this.sy; y++)
        for (let z = 0; z < this.sz; z++)
          for (let x = 0; x < this.sx; x++) {
            const id = data[(y * this.sz + z) * this.sx + x] ?? AIR;
            this.set(x, y, z, isKnownBlockId(id) ? id : AIR);
          }
    });
    return true;
  }

  onChange(fn: Listener): () => void {
    this.#listeners.add(fn);
    return () => {
      this.#listeners.delete(fn);
    };
  }

  #notify(changes: readonly BlockChange[]): void {
    const frozen = Object.freeze([...changes]);
    for (const fn of Array.from(this.#listeners)) {
      try {
        fn(frozen);
      } catch {
        // Isolated by design; see class doc.
      }
    }
  }
}
