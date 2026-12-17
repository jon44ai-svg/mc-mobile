/**
 * Deterministic value-noise primitives. Pure functions - no state, no imports
 * (the generator owns the seed). Small enough to stay in one cohesive module.
 *
 * NOTE on integer math: the naive `n*n*n` polynomial hash silently collapses
 * to 0 in JavaScript because n^3 exceeds Number.MAX_SAFE_INTEGER (float64
 * precision is lost before the `|0` conversion). Everything below uses
 * Math.imul so the mixing stays exact 32-bit - which is what actually
 * produces varied terrain.
 */

/**
 * Mix a 32-bit value (xor-shift-multiply finalizer).
 * @param {number} n
 * @returns {number} uint32
 */
function mix32(n) {
  n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d);
  n = Math.imul(n ^ (n >>> 12), 0x297a2d39);
  n ^= n >>> 15;
  return n >>> 0;
}

/**
 * 2D integer hash in [0, 1).
 * @param {number} x @param {number} z @param {number} seed
 * @returns {number}
 */
export function hash2(x, z, seed) {
  const n = (Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(z | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b9)) | 0;
  return mix32(n) / 4294967296;
}

/**
 * 3D integer hash in [0, 1) - used for per-block color jitter.
 * @param {number} x @param {number} y @param {number} z
 * @returns {number}
 */
export function hash3(x, y, z) {
  const n = (Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x85ebca6b) ^ Math.imul(z | 0, 0x165667b1)) | 0;
  return mix32(n) / 4294967296;
}

/** Smoothstep easing for bilinear interpolation. @param {number} t */
export const smooth = (t) => t * t * (3 - 2 * t);
