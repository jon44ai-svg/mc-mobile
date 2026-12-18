import { hash3, lerp, smooth } from './hash';

/** Precomputed coarse 3D lattice: cave sampling without 8 hashes/voxel. */
export class Lattice3 {
  readonly #values: Float32Array;
  readonly #nx: number;
  readonly #ny: number;
  readonly #spacing: number;

  constructor(seed: number, spacing: number, sizeX: number, sizeY: number, sizeZ: number) {
    this.#spacing = Math.max(1, spacing);
    this.#nx = Math.floor(sizeX / this.#spacing) + 2;
    this.#ny = Math.floor(sizeY / this.#spacing) + 2;
    const nz = Math.floor(sizeZ / this.#spacing) + 2;
    this.#values = new Float32Array(this.#nx * this.#ny * nz);
    for (let iz = 0; iz < nz; iz++) {
      for (let iy = 0; iy < this.#ny; iy++) {
        for (let ix = 0; ix < this.#nx; ix++) {
          this.#values[(iz * this.#ny + iy) * this.#nx + ix] = hash3(ix, iy, iz, seed);
        }
      }
    }
  }

  sample(x: number, y: number, z: number): number {
    const gx = x / this.#spacing;
    const gy = y / this.#spacing;
    const gz = z / this.#spacing;
    const xi = Math.floor(gx);
    const yi = Math.floor(gy);
    const zi = Math.floor(gz);
    const fx = smooth(gx - xi);
    const fy = smooth(gy - yi);
    const fz = smooth(gz - zi);
    const nx = this.#nx;
    const layer = this.#ny * nx;
    const v = this.#values;
    const base = zi * layer + yi * nx + xi;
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
