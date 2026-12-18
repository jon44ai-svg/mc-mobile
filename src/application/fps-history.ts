import { FPS_GRAPH_MAX_FRAME_GAP_MS, FPS_GRAPH_SAMPLE_CAPACITY, FPS_GRAPH_SAMPLE_INTERVAL_MS } from './game-tuning';

/**
 * FPS-over-time history for the HUD graph. FpsSampler aggregates frames into
 * one sample per FPS_GRAPH_SAMPLE_INTERVAL_MS (frames / elapsed, so hitches
 * lower the sample) in a preallocated ring buffer covering the configured
 * window of sampled, unpaused play. Push is O(1), no allocation; copies and
 * stats happen only when the graph reads, at sample rate. The shared
 * instance seams frame-loop (writer) to the graph component (reader), so HUD
 * wiring is one JSX line; sampling runs only while an FPS display is on.
 */

const MS_PER_SECOND = 1000;
const ONE_PERCENT = 0.01;
export interface FpsStats {
  readonly current: number;
  readonly average: number;
  readonly minimum: number;
  readonly maximum: number;
  /** Sample at the 1st percentile (worst-1% mean is overkill at this count). */
  readonly onePercentLow: number;
  readonly sampleCount: number;
}

export interface FpsHistorySnapshot {
  readonly samples: readonly number[]; // oldest to newest
  readonly stats: FpsStats | null;
}

export class FpsHistory {
  readonly #samples: Float32Array;
  #nextWriteIndex = 0;
  #count = 0;

  constructor(capacity: number) {
    this.#samples = new Float32Array(capacity);
  }

  get capacity(): number {
    return this.#samples.length;
  }
  get count(): number {
    return this.#count;
  }

  push(fps: number): void {
    this.#samples[this.#nextWriteIndex] = fps;
    this.#nextWriteIndex = (this.#nextWriteIndex + 1) % this.#samples.length;
    if (this.#count < this.#samples.length) this.#count += 1;
  }

  clear(): void {
    this.#nextWriteIndex = 0;
    this.#count = 0;
  }

  /** Oldest-to-newest copy. Allocates; call at display rate, never per frame. */
  orderedSamples(): number[] {
    const ordered: number[] = [];
    const oldestIndex = (this.#nextWriteIndex - this.#count + this.#samples.length) % this.#samples.length;
    for (let offset = 0; offset < this.#count; offset += 1) {
      const sample = this.#samples[(oldestIndex + offset) % this.#samples.length];
      if (sample !== undefined) ordered.push(sample);
    }
    return ordered;
  }

  stats(): FpsStats | null {
    const samples = this.orderedSamples();
    if (samples.length === 0) return null;
    // oxlint-disable-next-line unicorn/no-array-sort -- fresh typed-array copy; toSorted is ES2023, lib is ES2022
    const sorted = Float32Array.from(samples).sort();
    const total = samples.reduce((sum, sample) => sum + sample, 0);
    const lowIndex = Math.max(0, Math.ceil(samples.length * ONE_PERCENT) - 1);
    return {
      current: samples[samples.length - 1] ?? 0,
      average: total / samples.length,
      minimum: sorted[0] ?? 0,
      maximum: sorted[sorted.length - 1] ?? 0,
      onePercentLow: sorted[lowIndex] ?? 0,
      sampleCount: samples.length,
    };
  }
}

export class FpsSampler {
  readonly #history: FpsHistory;
  readonly #intervalMs: number;
  #accumulatedMs = 0;
  #accumulatedFrames = 0;

  constructor(history: FpsHistory, intervalMs: number) {
    this.#history = history;
    this.#intervalMs = intervalMs;
  }

  /** Feed one frame duration; true when a sample was pushed. */
  recordFrame(frameMs: number): boolean {
    if (!(frameMs > 0) || frameMs > FPS_GRAPH_MAX_FRAME_GAP_MS) {
      this.reset();
      return false;
    }
    this.#accumulatedMs += frameMs;
    this.#accumulatedFrames += 1;
    if (this.#accumulatedMs < this.#intervalMs) return false;
    this.#history.push((this.#accumulatedFrames * MS_PER_SECOND) / this.#accumulatedMs);
    this.reset();
    return true;
  }

  reset(): void {
    this.#accumulatedMs = 0;
    this.#accumulatedFrames = 0;
  }
}
const sharedHistory = new FpsHistory(FPS_GRAPH_SAMPLE_CAPACITY);
const sharedSampler = new FpsSampler(sharedHistory, FPS_GRAPH_SAMPLE_INTERVAL_MS);
const sharedListeners = new Set<() => void>();
let sharedVersion = 0;

function notifySharedListeners(): void {
  sharedVersion += 1;
  for (const listener of sharedListeners) listener();
}

export function recordSharedFpsFrame(frameMs: number): void {
  if (sharedSampler.recordFrame(frameMs)) notifySharedListeners();
}

export function subscribeSharedFpsHistory(listener: () => void): () => void {
  sharedListeners.add(listener);
  return () => {
    sharedListeners.delete(listener);
  };
}

/** Monotonic sample counter (getSnapshot for useSyncExternalStore). */
export function sharedFpsHistoryVersion(): number {
  return sharedVersion;
}

export function readSharedFpsHistory(): FpsHistorySnapshot {
  return { samples: sharedHistory.orderedSamples(), stats: sharedHistory.stats() };
}

export function clearSharedFpsHistory(): void {
  sharedHistory.clear();
  sharedSampler.reset();
  notifySharedListeners();
}
