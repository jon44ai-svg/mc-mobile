import { AIR } from '../config/blocks';
import type { IBlockSink, IBlockSource, IWorldDimensions } from './contracts';

export interface WorldDimensions {
  readonly sizeX: number;
  readonly sizeY: number;
  readonly sizeZ: number;
}

/**
 * Pure voxel storage: a flat Uint8Array plus change notification.
 *
 * Single Responsibility: it stores block ids and nothing else - no rendering,
 * no gameplay rules, no physics. It satisfies both IBlockSource (read) and
 * IBlockSink (write) so consumers can depend on only the side they need.
 */
export class World implements IBlockSource, IBlockSink, IWorldDimensions {
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly data: Uint8Array;
  readonly #listeners = new Set<() => void>();

  constructor({ sizeX, sizeY, sizeZ }: WorldDimensions) {
    this.sx = sizeX;
    this.sy = sizeY;
    this.sz = sizeZ;
    this.data = new Uint8Array(sizeX * sizeY * sizeZ);
  }

  inBounds(x: number, y: number, z: number): boolean {
    return x >= 0 && x < this.sx && y >= 0 && y < this.sy && z >= 0 && z < this.sz;
  }

  /** Block id, AIR outside bounds. */
  get(x: number, y: number, z: number): number {
    if (!this.inBounds(x, y, z)) return AIR;
    return this.data[(y * this.sz + z) * this.sx + x] ?? AIR;
  }

  set(x: number, y: number, z: number, id: number): void {
    if (!this.inBounds(x, y, z)) return;
    const i = (y * this.sz + z) * this.sx + x;
    if (this.data[i] === id) return;
    this.data[i] = id;
    this.#notify();
  }

  /**
   * Subscribe to mutations. Returns an unsubscribe function (observer
   * pattern; the renderer marks itself dirty without knowing who wrote).
   */
  onChange(fn: () => void): () => void {
    this.#listeners.add(fn);
    return () => {
      this.#listeners.delete(fn);
    };
  }

  #notify(): void {
    for (const fn of this.#listeners) fn();
  }
}
