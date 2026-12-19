/**
 * Per-frame CPU timing for the metrics export, split by phase:
 * simulation/input (`cpuMs`) vs the render phase (`renderMs`: scene
 * sync plus the renderer.render call). Both are main-thread CPU time
 * measured with performance.now() around each phase in frame-loop;
 * neither is GPU time, which browsers do not expose. An exponential
 * moving average keeps the export reading stable instead of showing
 * whichever single frame happened to precede the button press.
 */

const EMA_WEIGHT = 0.1;

export interface FrameTiming {
  readonly cpuMs: number | null;
  readonly renderMs: number | null;
}

let cpuEmaMs: number | null = null;
let renderEmaMs: number | null = null;

function ema(previous: number | null, sampleMs: number): number | null {
  if (!Number.isFinite(sampleMs) || sampleMs < 0) return previous;
  if (previous === null) return sampleMs;
  return previous + (sampleMs - previous) * EMA_WEIGHT;
}

/** Feed one frame's measured phase durations. */
export function recordFrameTiming(timing: { readonly cpuMs: number; readonly renderMs: number }): void {
  cpuEmaMs = ema(cpuEmaMs, timing.cpuMs);
  renderEmaMs = ema(renderEmaMs, timing.renderMs);
}

/** Smoothed phase timings; null until the first frame is measured. */
export function readFrameTiming(): FrameTiming {
  return { cpuMs: cpuEmaMs, renderMs: renderEmaMs };
}

/** Forget prior timings so a new game session never reports the old one. */
export function resetFrameTiming(): void {
  cpuEmaMs = null;
  renderEmaMs = null;
}
