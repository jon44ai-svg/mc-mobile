import { MOB_TEXTURE_CONFIG } from '../../config/mob-textures';

/**
 * Tiny deterministic face painter for procedural mob textures.
 * Pure pixel math (no DOM canvas, no Math.random): the same seed
 * always paints the same face, in Node tests and in the browser.
 * Coordinates are face pixels, (0,0) top-left, size = facePx.
 */

/** Box face: px/nx sides, py top, ny bottom, pz front, nz back. */
export type MobFace = 'px' | 'nx' | 'py' | 'ny' | 'pz' | 'nz';

export type Rgb = readonly [number, number, number];

export type PartPainter = (face: MobFace, canvas: FaceCanvas) => void;

export function rgb(hex: number): Rgb {
  return [(hex >> 16) & 0xff, (hex >> 8) & 0xff, hex & 0xff];
}

/** Multiply brightness; factor > 1 lightens, < 1 darkens. */
export function shade(color: Rgb, factor: number): Rgb {
  return [
    Math.min(255, Math.round(color[0] * factor)),
    Math.min(255, Math.round(color[1] * factor)),
    Math.min(255, Math.round(color[2] * factor)),
  ];
}

export function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

/** Deterministic hash noise in [0,1) from seed + pixel + salt. */
function hashNoise(seed: number, x: number, y: number, salt: number): number {
  let h = (seed + 1) * 0x9e3779b1;
  h ^= (x + 1) * 0x85ebca6b;
  h ^= (y + 1) * 0xc2b2ae35;
  h ^= (salt + 1) * 0x27d4eb2f;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 0x100000000;
}

const SIZE = MOB_TEXTURE_CONFIG.facePx;

export class FaceCanvas {
  readonly data = new Uint8ClampedArray(SIZE * SIZE * 4);
  readonly size = SIZE;
  readonly #seed: number;

  constructor(seed: number) {
    this.#seed = seed;
  }

  noiseAt(x: number, y: number, salt = 0): number {
    return hashNoise(this.#seed, x, y, salt);
  }

  px(x: number, y: number, color: Rgb): void {
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
    const o = (y * SIZE + x) * 4;
    this.data[o] = color[0];
    this.data[o + 1] = color[1];
    this.data[o + 2] = color[2];
    this.data[o + 3] = 255;
  }

  fill(color: Rgb): void {
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) this.px(x, y, color);
  }

  /** Flat-ish underside/top fill that still carries pixel noise. */
  coat(color: Rgb): void {
    this.fill(color);
    this.noise();
    this.shadeRows(1.04, 0.92);
  }

  rect(x: number, y: number, w: number, h: number, color: Rgb): void {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.px(i, j, color);
  }

  ellipse(cx: number, cy: number, rx: number, ry: number, color: Rgb): void {
    for (let y = Math.floor(cy - ry); y <= cy + ry; y++) {
      for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
        const dx = (x - cx) / rx;
        const dy = (y - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.px(x, y, color);
      }
    }
  }

  /** Per-pixel brightness jitter; breaks flat solid-colour faces. */
  noise(amount: number = MOB_TEXTURE_CONFIG.noiseAmount, salt = 1): void {
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const o = (y * SIZE + x) * 4;
        const f = 1 + (this.noiseAt(x, y, salt) - 0.5) * 2 * amount;
        this.data[o] = (this.data[o] ?? 0) * f;
        this.data[o + 1] = (this.data[o + 1] ?? 0) * f;
        this.data[o + 2] = (this.data[o + 2] ?? 0) * f;
      }
    }
  }

  /** Vertical brightness ramp, top factor to bottom factor. */
  shadeRows(topFactor: number, bottomFactor: number): void {
    for (let y = 0; y < SIZE; y++) {
      const f = topFactor + ((bottomFactor - topFactor) * y) / (SIZE - 1);
      for (let x = 0; x < SIZE; x++) {
        const o = (y * SIZE + x) * 4;
        this.data[o] = (this.data[o] ?? 0) * f;
        this.data[o + 1] = (this.data[o + 1] ?? 0) * f;
        this.data[o + 2] = (this.data[o + 2] ?? 0) * f;
      }
    }
  }

  /** Soft deterministic blotches (fur patches, dirt, wool curls). */
  blotches(count: number, color: Rgb, radius: number, salt = 2): void {
    for (let i = 0; i < count; i++) {
      const cx = this.noiseAt(i, 0, salt) * SIZE;
      const cy = this.noiseAt(0, i, salt + 1) * SIZE;
      const r = radius * (0.6 + this.noiseAt(i, i, salt + 2) * 0.8);
      this.ellipse(cx, cy, r, r * 0.8, color);
    }
  }

  /** Single-pixel speckles (freckles, feather barbs, bone pores). */
  speckles(count: number, color: Rgb, salt = 3): void {
    for (let i = 0; i < count; i++) {
      const x = Math.floor(this.noiseAt(i, 7, salt) * SIZE);
      const y = Math.floor(this.noiseAt(7, i, salt + 1) * SIZE);
      this.px(x, y, color);
    }
  }
}
