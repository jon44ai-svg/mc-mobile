/**
 * Metrics: percentile summaries over frame/render/mesh samples and
 * the shareable text report. Pure code, bun-tested. fps percentiles
 * are derived from frame times (fps p50 = 1000 / frame p50), which
 * is the honest pairing; a mean-fps number would hide jank.
 */

export interface Summary {
  readonly count: number;
  readonly p50: number;
  readonly p95: number;
  readonly max: number;
  readonly total: number;
}

const EMPTY: Summary = { count: 0, p50: 0, p95: 0, max: 0, total: 0 };

export function summarize(samples: readonly number[]): Summary {
  if (samples.length === 0) return EMPTY;
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (q: number): number => {
    const index = Math.min(
      sorted.length - 1,
      Math.max(0, Math.ceil(q * sorted.length) - 1),
    );
    return sorted[index] ?? 0;
  };
  let total = 0;
  for (const sample of sorted) total += sample;
  return {
    count: sorted.length,
    p50: at(0.5),
    p95: at(0.95),
    max: sorted[sorted.length - 1] ?? 0,
    total,
  };
}

export class SampleLog {
  private samples: number[] = [];

  push(value: number): void {
    if (Number.isFinite(value) && value >= 0) this.samples.push(value);
  }

  reset(): void {
    this.samples = [];
  }

  get count(): number {
    return this.samples.length;
  }

  summary(): Summary {
    return summarize(this.samples);
  }
}

export type MeshMode = 'js' | 'worklet';

export interface RunReport {
  readonly mode: MeshMode;
  readonly workletFallback: boolean;
  readonly fallbackReason: string;
  readonly sectionsDone: number;
  readonly sectionsTotal: number;
  readonly quads: number;
  readonly drawMeshes: number;
  readonly streamWallMs: number;
  readonly worldGenMs: number;
  readonly mesh: Summary;
  readonly dispatch: Summary;
  readonly streamingFrame: Summary;
  readonly streamingRender: Summary;
  readonly steadyFrame: Summary;
  readonly steadyRender: Summary;
  readonly adapter: string;
  readonly canvasPx: string;
}

const ms = (value: number): string => `${value.toFixed(1)}ms`;
const fpsOf = (frameMs: number): string =>
  frameMs > 0 ? (1000 / frameMs).toFixed(1) : 'n/a';

function frameLine(label: string, frame: Summary, render: Summary): string {
  return (
    `${label}: fps p50 ${fpsOf(frame.p50)} p95 ${fpsOf(frame.p95)} · ` +
    `frame p50 ${ms(frame.p50)} p95 ${ms(frame.p95)} max ${ms(frame.max)} ` +
    `(${frame.count} frames) · renderCpu p50 ${ms(render.p50)} p95 ${ms(render.p95)}`
  );
}

/** The exact text the Share button exports. Keep it self-describing. */
export function formatReport(report: RunReport): string {
  const lines = [
    'Voxel Spike Native v2 metrics (render-128, 128 sections 16^3)',
    `mode: ${report.mode}` +
      (report.workletFallback
        ? ` (WORKLET FALLBACK to js: ${report.fallbackReason})`
        : ''),
    `sections: ${report.sectionsDone}/${report.sectionsTotal} · quads: ${report.quads} · drawMeshes: ${report.drawMeshes}`,
    `streamWall: ${ms(report.streamWallMs)} · worldGen: ${ms(report.worldGenMs)}`,
    `mesh/section: p50 ${ms(report.mesh.p50)} p95 ${ms(report.mesh.p95)} max ${ms(report.mesh.max)} total ${ms(report.mesh.total)} (${report.mesh.count} sections)`,
  ];
  if (report.dispatch.count > 0) {
    lines.push(
      `workletDispatch roundtrip/section: p50 ${ms(report.dispatch.p50)} p95 ${ms(report.dispatch.p95)} max ${ms(report.dispatch.max)}`,
    );
  }
  lines.push(frameLine('streaming', report.streamingFrame, report.streamingRender));
  lines.push(frameLine('steady', report.steadyFrame, report.steadyRender));
  lines.push(`canvas: ${report.canvasPx}`);
  lines.push(`adapter: ${report.adapter}`);
  return lines.join('\n');
}
