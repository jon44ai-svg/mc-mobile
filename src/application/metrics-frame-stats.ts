/**
 * Frame-time percentiles derived from FPS history samples
 * (1000/fps per sample, so approximate — the samples are already
 * interval averages, not raw frame durations).
 */

const MS_PER_SECOND = 1000;
const PERCENTILE_50 = 0.5;
const PERCENTILE_95 = 0.95;
const ROUND_FACTOR = 100;

function round(value: number): number {
  return Math.round(value * ROUND_FACTOR) / ROUND_FACTOR;
}

function percentile(sorted: readonly number[], fraction: number): number | null {
  if (sorted.length === 0) return null;
  const index = Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1);
  const value = sorted[Math.max(0, index)];
  return value === undefined ? null : round(value);
}

export function frameMsPercentiles(samples: readonly number[]): { p50: number | null; p95: number | null } {
  const frameMs = samples.filter((fps) => fps > 0).map((fps) => MS_PER_SECOND / fps);
  // oxlint-disable-next-line unicorn/no-array-sort -- fresh array; toSorted is ES2023, lib is ES2022
  frameMs.sort((a, b) => a - b);
  return { p50: percentile(frameMs, PERCENTILE_50), p95: percentile(frameMs, PERCENTILE_95) };
}
