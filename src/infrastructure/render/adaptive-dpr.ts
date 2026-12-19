import type * as THREE from 'three/webgpu';

import { MIN_PIXEL_RATIO, initialPixelRatio } from './pixel-ratio';
import type { Quality } from './pixel-ratio';

export { initialPixelRatio } from './pixel-ratio';
export type { Quality } from './pixel-ratio';

const FRAMES_BETWEEN_DPR_CHANGES = 45;
const DPR_STEP = 0.25;
const STEP_DOWN_EMA_RATIO = 1.35;
const STEP_UP_EMA_RATIO = 1.05;
/** Consecutive headroom frames required before probing a higher DPR. */
const STEP_UP_HEADROOM_FRAMES = 300;
/**
 * After a step-down, the DPR that proved too expensive stays capped
 * for this many frames (~60s at 60Hz). Without the learned ceiling,
 * borderline load limit-cycles: down (fast) -> up (slow) -> down,
 * resizing the canvas every cooldown — visible resolution flicker.
 */
const LEARNED_CEILING_FRAMES = 3600;
/** Baseline (vsync estimate) may drift at most this far above the
 * fastest frame ever seen, so sustained overload cannot redefine
 * "normal" upward and mask itself. */
const BASELINE_MAX_DRIFT_RATIO = 1.25;
/**
 * Absolute frame-time anchors. The baseline ratio alone misreads
 * >60Hz displays: vsync-quantized alternating frame times (8.3/16.7ms
 * at 120Hz, EMA 12.5ms = 80fps) sit permanently above baseline*1.35
 * and below the headroom threshold, so the controller stepped DPR to
 * the floor and never recovered — a permanently soft, shimmering
 * image. Never step down while the EMA already beats ~55fps, and
 * count EMA at/above the 60fps target as headroom regardless of
 * baseline.
 */
const STEP_DOWN_MIN_EMA_MS = 1000 / 55;
const HEADROOM_MAX_EMA_MS = 1000 / 60;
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
  #fastestFrameMs = Number.POSITIVE_INFINITY;
  #headroomStreakFrames = 0;
  #learnedCeiling = Number.POSITIVE_INFINITY;
  #learnedCeilingFramesLeft = 0;
  #framesSinceChange = 0;
  #width = 0;
  #height = 0;

  constructor(renderer: THREE.WebGPURenderer, quality: Quality = 'auto') {
    this.#renderer = renderer;
    this.#quality = quality;
    this.#max = initialPixelRatio(quality);
    this.#min = Math.min(MIN_PIXEL_RATIO, this.#max);
    this.#current = this.#max;
    renderer.setPixelRatio(this.#current);
  }

  /** Apply a quality change to the running renderer. */
  setQuality(quality: Quality): void {
    this.#quality = quality;
    this.#max = initialPixelRatio(quality);
    this.#min = Math.min(MIN_PIXEL_RATIO, this.#max);
    // Explicit user choice overrides the learned ceiling.
    this.#learnedCeilingFramesLeft = 0;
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
    this.#min = Math.min(MIN_PIXEL_RATIO, this.#max);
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
    this.#fastestFrameMs = Math.min(this.#fastestFrameMs, sample);
    this.#baselineMs = Math.min(this.#baselineMs * 1.001, sample, this.#fastestFrameMs * BASELINE_MAX_DRIFT_RATIO);
    this.#emaMs = this.#emaMs * 0.92 + sample * 0.08;
    this.#framesSinceChange++;
    if (this.#learnedCeilingFramesLeft > 0) this.#learnedCeilingFramesLeft--;
    const hasHeadroom = this.#emaMs < this.#baselineMs * STEP_UP_EMA_RATIO || this.#emaMs <= HEADROOM_MAX_EMA_MS;
    this.#headroomStreakFrames = hasHeadroom ? this.#headroomStreakFrames + 1 : 0;
    if (this.#framesSinceChange < FRAMES_BETWEEN_DPR_CHANGES) return this.#current;
    // Compare against the vsync baseline: at 60Hz frameMs can never go
    // below ~16.7, so an absolute step-up threshold is unreachable.
    // The absolute EMA floor keeps >60Hz alternating frame times
    // (already faster than the 60fps target) from reading as overload.
    if (
      this.#emaMs > this.#baselineMs * STEP_DOWN_EMA_RATIO &&
      this.#emaMs > STEP_DOWN_MIN_EMA_MS &&
      this.#current > this.#min
    ) {
      const next = Math.max(this.#min, this.#current - DPR_STEP);
      // Remember that the current DPR was too expensive: do not probe
      // back above `next` until the ceiling expires.
      this.#learnedCeiling = next;
      this.#learnedCeilingFramesLeft = LEARNED_CEILING_FRAMES;
      this.#apply(next);
    } else if (this.#canStepUp()) {
      this.#apply(Math.min(this.#max, this.#current + DPR_STEP));
    }
    return this.#current;
  }

  #canStepUp(): boolean {
    if (this.#current >= this.#max) return false;
    if (this.#headroomStreakFrames < STEP_UP_HEADROOM_FRAMES) return false;
    if (this.#learnedCeilingFramesLeft > 0 && this.#current + DPR_STEP > this.#learnedCeiling) {
      return false;
    }
    return true;
  }

  #apply(next: number): void {
    this.#current = next;
    this.#framesSinceChange = 0;
    this.#headroomStreakFrames = 0;
    this.#renderer.setPixelRatio(next);
    if (this.#width > 0 && this.#height > 0) this.#renderer.setSize(this.#width, this.#height, false);
  }
}
