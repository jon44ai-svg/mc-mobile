import { hash3, lerp, smooth } from './hash';

/** Lattice-cell origin offset, so a chunk can precompute only its window. */
export interface LatticeOrigin {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * Precomputed coarse 3D lattice: cave sampling without 8 hashes/voxel.
 * Sample coordinates are world coordinates; `origin` (in lattice cells)
 * shifts which window of the infinite hash lattice is materialised, so
 * chunk-local and bounded sampling agree at the same world column.
 * Callers must size the window to cover every sampled cell plus one.
 */
export interface LatticeOptions {
  readonly seed: number;
  readonly spacing: number;
  readonly sizeX: number;
  readonly sizeY: number;
  readonly sizeZ: number;
  readonly origin?: LatticeOrigin;
}

export class Lattice3 {
  readonly #values: Float32Array;
  readonly #nx: number;
  readonly #ny: number;
  readonly #spacing: number;
  readonly #origin: LatticeOrigin;

  constructor(options: LatticeOptions) {
    const { seed, sizeX, sizeY, sizeZ } = options;
    const origin = options.origin ?? { x: 0, y: 0, z: 0 };
    this.#spacing = Math.max(1, options.spacing);
    this.#origin = origin;
    this.#nx = Math.floor(sizeX / this.#spacing) + 2;
    this.#ny = Math.floor(sizeY / this.#spacing) + 2;
    const nz = Math.floor(sizeZ / this.#spacing) + 2;
    this.#values = new Float32Array(this.#nx * this.#ny * nz);
    for (let iz = 0; iz < nz; iz++) {
      for (let iy = 0; iy < this.#ny; iy++) {
        for (let ix = 0; ix < this.#nx; ix++) {
          this.#values[(iz * this.#ny + iy) * this.#nx + ix] = hash3(ix + origin.x, iy + origin.y, iz + origin.z, seed);
        }
      }
    }
  }

  sample(x: number, y: number, z: number): number {
    const gx = x / this.#spacing;
    const gy = y / this.#spacing;
    const gz = z / this.#spacing;
    const cellX = Math.floor(gx);
    const cellY = Math.floor(gy);
    const cellZ = Math.floor(gz);
    const fx = smooth(gx - cellX);
    const fy = smooth(gy - cellY);
    const fz = smooth(gz - cellZ);
    const nx = this.#nx;
    const layer = this.#ny * nx;
    const v = this.#values;
    const base = (cellZ - this.#origin.z) * layer + (cellY - this.#origin.y) * nx + (cellX - this.#origin.x);
    const c000 = v[base] ?? 0;
    const c100 = v[base + 1] ?? 0;
    const c010 = v[base + nx] ?? 0;
    const c110 = v[base + nx + 1] ?? 0;
    const c001 = v[base + layer] ?? 0;
    const c101 = v[base + layer + 1] ?? 0;
    const c011 = v[base + layer + nx] ?? 0;
    const c111 = v[base + layer + nx + 1] ?? 0;
    return lerp(
      lerp(lerp(c000, c100, fx), lerp(c010, c110, fx), fy),
      lerp(lerp(c001, c101, fx), lerp(c011, c111, fx), fy),
      fz,
    );
  }
}
