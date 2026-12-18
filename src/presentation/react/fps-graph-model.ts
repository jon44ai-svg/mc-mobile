import type { FpsStats } from '../../application/fps-history';
import { FPS_GRAPH_SAMPLE_CAPACITY } from '../../application/game-tuning';

/**
 * Pure geometry/formatting for the FPS graph, split from the component so
 * it is unit-testable in Node (no DOM in vitest). The x axis always spans
 * the full window capacity with the newest sample pinned to the right edge,
 * so a partially filled window grows leftwards instead of rescaling.
 */

const Y_AXIS_STEP_FPS = 30;
const Y_AXIS_MINIMUM_FPS = 60;

export interface FpsGraphGeometry {
  readonly width: number;
  readonly height: number;
}

/** Top of the y axis: at least 60, rounded up to a multiple of 30 above the peak. */
export function fpsGraphYMax(maximumFps: number): number {
  const roundedUp = Math.ceil(maximumFps / Y_AXIS_STEP_FPS) * Y_AXIS_STEP_FPS;
  return Math.max(Y_AXIS_MINIMUM_FPS, roundedUp);
}

/** Dashed reference lines to draw, e.g. [30] at yMax 60, [30, 60] at yMax 90. */
export function fpsGraphReferenceLines(yMaxFps: number): number[] {
  const lines: number[] = [];
  for (let fps = Y_AXIS_STEP_FPS; fps < yMaxFps; fps += Y_AXIS_STEP_FPS) lines.push(fps);
  return lines;
}

function pointX(index: number, sampleCount: number, width: number): number {
  const step = width / (FPS_GRAPH_SAMPLE_CAPACITY - 1);
  return width - (sampleCount - 1 - index) * step;
}

function pointY(fps: number, yMaxFps: number, height: number): number {
  const clamped = Math.min(Math.max(fps, 0), yMaxFps);
  return height - (clamped / yMaxFps) * height;
}

/** SVG polyline `points` for the samples, oldest to newest. */
export function fpsGraphPoints(samples: readonly number[], yMaxFps: number, geometry: FpsGraphGeometry): string {
  return samples
    .map((fps, index) => {
      const x = pointX(index, samples.length, geometry.width);
      const y = pointY(fps, yMaxFps, geometry.height);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

export function formatFpsStats(stats: FpsStats): string {
  const current = Math.round(stats.current);
  const average = Math.round(stats.average);
  const minimum = Math.round(stats.minimum);
  const onePercentLow = Math.round(stats.onePercentLow);
  return `${current} fps · avg ${average} · min ${minimum} · 1% low ${onePercentLow}`;
}
