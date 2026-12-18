/**
 * Deterministic value-noise primitives. Pure functions - no state, no imports
 * (the generator owns the seed). Small enough to stay in one cohesive module.
 *
 * NOTE on integer math: the naive `n*n*n` polynomial hash silently collapses
 * to 0 in JavaScript because n^3 exceeds Number.MAX_SAFE_INTEGER (float64
 * precision is lost before the `|0` conversion). Everything below uses
 * Math.imul so the mixing stays exact 32-bit - which is what actually
 * produces varied terrain. Generation must stay engine-independent: integer
 * hashing plus float + - * / and Math.floor/min/max only (no sin/cos/pow),
 * so a seed reproduces byte-for-byte on every device.
 */

/** Mix a 32-bit value (xor-shift-multiply finalizer). Returns uint32. */
function mix32(n: number): number {
  let m = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d);
  m = Math.imul(m ^ (m >>> 12), 0x297a2d39);
  m ^= m >>> 15;
  return m >>> 0;
}

/**
 * Domain-separation salts: every worldgen feature hashes with its own salt
 * (folded into the seed) so adding/tuning one feature never reshuffles the
 * others. Append-only; changing a salt changes generated worlds.
 */
export const SALT = Object.freeze({
  height: 0x01,
  temp: 0x02,
  moist: 0x03,
  caveA: 0x04,
  caveB: 0x05,
  ore: 0x06,
  tree: 0x07,
  struct: 0x08,
  decor: 0x09,
  bedrock: 0x0a,
  gravel: 0x0b,
  river: 0x0c,
  lake: 0x0d,
});

/** Fold a feature salt into a seed, producing an independent stream seed. */
export function saltedSeed(seed: number, salt: number): number {
  return (seed ^ Math.imul(salt | 0, 0x9e3779b9)) | 0;
}

/** 2D integer hash in [0, 1). */
export function hash2(x: number, z: number, seed: number): number {
  const n = (Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(z | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b9)) | 0;
  return mix32(n) / 4294967296;
}

/**
 * 3D integer hash in [0, 1). The optional seed keeps the original unseeded
 * behaviour (per-block colour jitter in the renderer) when omitted/0, and
 * gives worldgen features (ores, caves, decor) their own streams otherwise.
 */
export function hash3(x: number, y: number, z: number, seed = 0): number {
  const n =
    (Math.imul(x | 0, 0x27d4eb2d) ^
      Math.imul(y | 0, 0x85ebca6b) ^
      Math.imul(z | 0, 0x165667b1) ^
      Math.imul(seed | 0, 0x9e3779b9)) |
    0;
  return mix32(n) / 4294967296;
}

/** Smoothstep easing for bilinear/trilinear interpolation. */
export const smooth = (t: number): number => t * t * (3 - 2 * t);

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Bilinear value noise in [0, 1] at fractional coordinates. */
export function noise2(x: number, z: number, seed: number): number {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const fx = smooth(x - xi);
  const fz = smooth(z - zi);
  const a = hash2(xi, zi, seed);
  const b = hash2(xi + 1, zi, seed);
  const c = hash2(xi, zi + 1, seed);
  const d = hash2(xi + 1, zi + 1, seed);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}

export interface NoiseOctave {
  readonly freq: number;
  readonly amp: number;
}

/**
 * Fractal value noise: weighted octaves, amplitudes normalised to sum 1.
 * Each octave hashes with a salted seed so octaves stay decorrelated.
 */
export function fbm2(x: number, z: number, seed: number, octaves: readonly NoiseOctave[]): number {
  let sum = 0;
  let total = 0;
  for (let i = 0; i < octaves.length; i++) {
    const octave = octaves[i];
    if (!octave) continue;
    sum += noise2(x * octave.freq, z * octave.freq, saltedSeed(seed, i + 1)) * octave.amp;
    total += octave.amp;
  }
  return total > 0 ? sum / total : 0;
}

/** Trilinear value noise in [0, 1] at fractional coordinates (8 hashes). */
export function noise3(x: number, y: number, z: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const fx = smooth(x - xi);
  const fy = smooth(y - yi);
  const fz = smooth(z - zi);
  const c000 = hash3(xi, yi, zi, seed);
  const c100 = hash3(xi + 1, yi, zi, seed);
  const c010 = hash3(xi, yi + 1, zi, seed);
  const c110 = hash3(xi + 1, yi + 1, zi, seed);
  const c001 = hash3(xi, yi, zi + 1, seed);
  const c101 = hash3(xi + 1, yi, zi + 1, seed);
  const c011 = hash3(xi, yi + 1, zi + 1, seed);
  const c111 = hash3(xi + 1, yi + 1, zi + 1, seed);
  return lerp(
    lerp(lerp(c000, c100, fx), lerp(c010, c110, fx), fy),
    lerp(lerp(c001, c101, fx), lerp(c011, c111, fx), fy),
    fz,
  );
}

/**
 * Precomputed coarse 3D lattice for cave carving: hashing every voxel with
 * noise3 costs 8 hashes/voxel (~3M per 96^2 world); a lattice at spacing s
 * hashes only ~(sx/s+1)(sy/s+1)(sz/s+1) points and samples with 8 array
 * reads + lerps. Sample coordinates are voxel coordinates; the field is
 * smoothstep-trilinear between lattice points, values in [0, 1).
 */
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
