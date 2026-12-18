import * as THREE from 'three/webgpu';

/** Render quality tier; drives the pixel-ratio cap. */
export type Quality = 'auto' | 'high' | 'balanced' | 'low';

const QUALITY_DPR_CAP: Readonly<Record<Quality, number>> = {
  auto: 2,
  high: 2,
  balanced: 1.5,
  low: 1,
};

/** Initial pixel ratio for a quality tier (adaptive controller refines it). */
export function initialPixelRatio(quality: Quality = 'auto', devicePixelRatio?: number): number {
  const raw = devicePixelRatio ?? (typeof globalThis !== 'undefined' ? globalThis.devicePixelRatio || 1 : 1);
  const dpr = Number.isFinite(raw) && raw > 0 ? raw : 1;
  const cap = QUALITY_DPR_CAP[quality] ?? 2;
  return Math.min(cap, Math.max(Math.min(0.75, dpr), Math.min(dpr, cap)));
}

/**
 * Adaptive DPR: the reliable quality lever on both backends (MSAA can
 * be a no-op in WebGPU compatibility mode). Feed it frame times; it
 * steps pixel ratio down under sustained load and back up with
 * hysteresis + cooldown so it does not oscillate.
 */
export class AdaptiveDpr {
  readonly #renderer: THREE.WebGPURenderer;
  #quality: Quality;
  #min: number;
  #max: number;
  #current: number;
  #emaMs = 16.7;
  #baselineMs = 16.7;
  #framesSinceChange = 0;
  #width = 0;
  #height = 0;

  constructor(renderer: THREE.WebGPURenderer, quality: Quality = 'auto') {
    this.#renderer = renderer;
    this.#quality = quality;
    this.#max = initialPixelRatio(quality);
    this.#min = Math.min(0.75, this.#max);
    this.#current = this.#max;
    renderer.setPixelRatio(this.#current);
  }

  /** Apply a quality change to the running renderer. */
  setQuality(quality: Quality): void {
    this.#quality = quality;
    this.#max = initialPixelRatio(quality);
    this.#min = Math.min(0.75, this.#max);
    this.#apply(Math.min(this.#current, this.#max));
  }

  get current(): number {
    return this.#current;
  }

  get max(): number {
    return this.#max;
  }

  /** Call on resize instead of renderer.setSize so DPR reapplies. */
  resize(width: number, height: number): void {
    this.#width = width;
    this.#height = height;
    // Re-read the DPR cap (zoom / fold / display change) on resize.
    this.#max = initialPixelRatio(this.#quality);
    this.#min = Math.min(0.75, this.#max);
    this.#current = Math.min(this.#current, this.#max);
    this.#renderer.setPixelRatio(this.#current);
    // updateStyle=false: CSS owns the canvas box; inline px would freeze
    // clientWidth and break every subsequent resize/rotation.
    this.#renderer.setSize(width, height, false);
  }

  /** Feed one frame duration; returns the (possibly new) pixel ratio. */
  update(frameMs: number): number {
    if (!Number.isFinite(frameMs) || frameMs <= 0) return this.#current;
    const sample = Math.min(frameMs, 100); // clamp tab-switch spikes, don't go blind
    this.#baselineMs = Math.min(this.#baselineMs * 1.001, sample);
    this.#emaMs = this.#emaMs * 0.92 + sample * 0.08;
    this.#framesSinceChange++;
    if (this.#framesSinceChange < 45) return this.#current;
    // Compare against the vsync baseline: at 60Hz frameMs can never go
    // below ~16.7, so an absolute step-up threshold is unreachable.
    if (this.#emaMs > this.#baselineMs * 1.35 && this.#current > this.#min) {
      this.#apply(Math.max(this.#min, this.#current - 0.25));
    } else if (this.#emaMs < this.#baselineMs * 1.12 && this.#current < this.#max) {
      this.#apply(Math.min(this.#max, this.#current + 0.25));
    }
    return this.#current;
  }

  #apply(next: number): void {
    this.#current = next;
    this.#framesSinceChange = 0;
    this.#renderer.setPixelRatio(next);
    if (this.#width > 0 && this.#height > 0) this.#renderer.setSize(this.#width, this.#height, false);
  }
}
