/**
 * Deterministic value noise. Integer hashing (Math.imul, exact 32-bit)
 * plus float + - * / only, so seeds reproduce byte-for-byte anywhere.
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

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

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

export { Lattice3 } from './lattice';
