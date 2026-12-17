import { hash2, smooth } from './hash.js';

/**
 * Procedural terrain: three octaves of bilinear value noise.
 *
 * Implements IWorldGenerator (Open/Closed: swap in a flat plot, a cave
 * generator or an imported map without touching Game) and writes through the
 * IBlockSink contract only - it never reaches into World internals.
 */
export class TerrainGenerator {
  /**
   * @param {number} seed
   */
  constructor(seed) {
    this.seed = seed | 0;
  }

  /**
   * Bilinear value noise in [0, 1].
   * @param {number} x @param {number} z
   * @returns {number}
   */
  noise2(x, z) {
    const xi = Math.floor(x);
    const zi = Math.floor(z);
    const fx = smooth(x - xi);
    const fz = smooth(z - zi);
    const a = hash2(xi, zi, this.seed);
    const b = hash2(xi + 1, zi, this.seed);
    const c = hash2(xi, zi + 1, this.seed);
    const d = hash2(xi + 1, zi + 1, this.seed);
    return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
  }

  /**
   * Surface height at a column (topmost solid y).
   * @param {number} x @param {number} z @param {number} maxY
   * @returns {number}
   */
  heightAt(x, z, maxY) {
    const n =
      this.noise2(x * 0.06, z * 0.06) * 0.62 +
      this.noise2(x * 0.16, z * 0.16) * 0.28 +
      this.noise2(x * 0.38, z * 0.38) * 0.10;
    const cap = (maxY ?? 40) - 6;
    return Math.min(cap, Math.floor(6 + n * 20));
  }

  /**
   * Fill the world: bedrock line at y=0, stone below, dirt near surface,
   * grass on top.
   * @param {import('../contracts.js').IBlockSink & { sx:number, sy:number, sz:number }} world
   */
  generate(world) {
    for (let x = 0; x < world.sx; x++) {
      for (let z = 0; z < world.sz; z++) {
        const h = this.heightAt(x, z, world.sy);
        for (let y = 0; y <= h; y++) {
          const id = y === 0 ? 3 : y === h ? 1 : y >= h - 3 ? 2 : 3;
          world.set(x, y, z, id);
        }
      }
    }
  }
}
