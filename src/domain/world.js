import { AIR } from '../config/blocks.js';

/**
 * Pure voxel storage: a flat Uint8Array plus change notification.
 *
 * Single Responsibility: it stores block ids and nothing else - no rendering,
 * no gameplay rules, no physics. It satisfies both IBlockSource (read) and
 * IBlockSink (write) so consumers can depend on only the side they need.
 */
export class World {
  /**
   * @param {{ sizeX:number, sizeY:number, sizeZ:number }} dims
   */
  constructor({ sizeX, sizeY, sizeZ }) {
    this.sx = sizeX;
    this.sy = sizeY;
    this.sz = sizeZ;
    /** @type {Uint8Array} */
    this.data = new Uint8Array(sizeX * sizeY * sizeZ);
    /** @type {Set<() => void>} */
    this.listeners = new Set();
  }

  /**
   * @param {number} x @param {number} y @param {number} z
   * @returns {boolean}
   */
  inBounds(x, y, z) {
    return x >= 0 && x < this.sx && y >= 0 && y < this.sy && z >= 0 && z < this.sz;
  }

  /**
   * @param {number} x @param {number} y @param {number} z
   * @returns {number} block id, AIR outside bounds
   */
  get(x, y, z) {
    if (!this.inBounds(x, y, z)) return AIR;
    return this.data[(y * this.sz + z) * this.sx + x];
  }

  /**
   * @param {number} x @param {number} y @param {number} z @param {number} id
   */
  set(x, y, z, id) {
    if (!this.inBounds(x, y, z)) return;
    const i = (y * this.sz + z) * this.sx + x;
    if (this.data[i] === id) return;
    this.data[i] = id;
    this.#notify();
  }

  /**
   * Subscribe to mutations. Returns an unsubscribe function (observer
   * pattern; the renderer marks itself dirty without knowing who wrote).
   * @param {() => void} fn
   * @returns {() => void}
   */
  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  #notify() {
    for (const fn of this.listeners) fn();
  }
}
