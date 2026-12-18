import { APP_VERSION } from '../config/config';
import type { BrowserEnvironmentMetrics, GpuMetrics } from '../infrastructure/metrics/browser-environment';
import type { FpsHistorySnapshot, FpsStats } from './fps-history';
import type { WorldMetrics } from './metrics-world-port';
import type { HudState, Settings } from './ports';

/**
 * Structured metrics snapshot behind the Export metrics button, for
 * comparing web vs native performance on the same device. Every field
 * is measured or explicitly null (listed in `unavailable`); browsers
 * expose no CPU/GPU usage %, so those stay null by construction.
 */

export const METRICS_SCHEMA = 'voxel-sandbox-metrics';
export const METRICS_SCHEMA_VERSION = 1;

const MS_PER_SECOND = 1000;
const PERCENTILE_50 = 0.5;
const PERCENTILE_95 = 0.95;
const ROUND_FACTOR = 100;

export type MetricsHudInput = Pick<HudState, 'backend' | 'mode' | 'coords' | 'flying' | 'paused' | 'timeOfDay'>;

export interface MetricsSnapshotInput {
  readonly capturedAt: string;
  readonly environment: BrowserEnvironmentMetrics;
  readonly fps: FpsHistorySnapshot;
  readonly hud: MetricsHudInput;
  readonly world: WorldMetrics;
  readonly settings: Settings;
}

export interface MetricsSnapshot {
  readonly schema: typeof METRICS_SCHEMA;
  readonly version: typeof METRICS_SCHEMA_VERSION;
  readonly appVersion: string;
  readonly capturedAt: string;
  readonly device: Omit<
    BrowserEnvironmentMetrics,
    'hardwareConcurrency' | 'deviceMemoryGb' | 'jsHeap' | 'storage' | 'gpu' | 'longTasks'
  >;
  readonly backend: { readonly active: string; readonly preference: Settings['backend'] };
  readonly gpu: GpuMetrics & { readonly usagePercent: null };
  readonly performance: {
    readonly fps: FpsStats | null;
    /** Derived as 1000/fps per history sample, so approximate. */
    readonly frameMsP50: number | null;
    readonly frameMsP95: number | null;
    readonly renderMs: number | null;
    readonly cpuMs: number | null;
    readonly cpuUsagePercent: null;
  };
  readonly memory: {
    readonly jsHeap: BrowserEnvironmentMetrics['jsHeap'];
    readonly deviceMemoryGb: number | null;
    readonly storage: BrowserEnvironmentMetrics['storage'];
  };
  readonly cpu: {
    readonly hardwareConcurrency: number | null;
    readonly longTasks: BrowserEnvironmentMetrics['longTasks'];
  };
  readonly world: WorldMetrics & {
    readonly mode: string;
    readonly coords: { readonly x: number; readonly y: number; readonly z: number };
    readonly flying: boolean;
    readonly paused: boolean;
    readonly timeOfDay: number;
  };
  readonly settings: Settings;
  /** Dotted paths of fields that are null because unmeasured here. */
  readonly unavailable: readonly string[];
}

function round(value: number): number {
  return Math.round(value * ROUND_FACTOR) / ROUND_FACTOR;
}

function percentile(sorted: readonly number[], fraction: number): number | null {
  if (sorted.length === 0) return null;
  const index = Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1);
  const value = sorted[Math.max(0, index)];
  return value === undefined ? null : round(value);
}

function frameMsPercentiles(samples: readonly number[]): { p50: number | null; p95: number | null } {
  const frameMs = samples.filter((fps) => fps > 0).map((fps) => MS_PER_SECOND / fps);
  // oxlint-disable-next-line unicorn/no-array-sort -- fresh array; toSorted is ES2023, lib is ES2022
  frameMs.sort((a, b) => a - b);
  return { p50: percentile(frameMs, PERCENTILE_50), p95: percentile(frameMs, PERCENTILE_95) };
}

/** Every null leaf in the snapshot, as a dotted path. */
function collectUnavailable(value: unknown, path: string, out: string[]): void {
  if (value === null) {
    out.push(path);
    return;
  }
  if (typeof value !== 'object' || Array.isArray(value)) return;
  for (const [key, child] of Object.entries(value)) {
    collectUnavailable(child, path.length > 0 ? `${path}.${key}` : key, out);
  }
}

export function buildMetricsSnapshot(input: MetricsSnapshotInput): MetricsSnapshot {
  const env = input.environment;
  const frameMs = frameMsPercentiles(input.fps.samples);
  const partial: Omit<MetricsSnapshot, 'unavailable'> = {
    schema: METRICS_SCHEMA,
    version: METRICS_SCHEMA_VERSION,
    appVersion: APP_VERSION,
    capturedAt: input.capturedAt,
    device: {
      os: env.os,
      browser: env.browser,
      isMobile: env.isMobile,
      language: env.language,
      viewportWidth: env.viewportWidth,
      viewportHeight: env.viewportHeight,
      screenWidth: env.screenWidth,
      screenHeight: env.screenHeight,
      devicePixelRatio: env.devicePixelRatio,
      maxTouchPoints: env.maxTouchPoints,
    },
    backend: { active: input.hud.backend, preference: input.settings.backend },
    gpu: { ...env.gpu, usagePercent: null },
    performance: {
      fps: input.fps.stats,
      frameMsP50: frameMs.p50,
      frameMsP95: frameMs.p95,
      renderMs: input.world.renderMs,
      cpuMs: input.world.cpuMs,
      cpuUsagePercent: null,
    },
    memory: { jsHeap: env.jsHeap, deviceMemoryGb: env.deviceMemoryGb, storage: env.storage },
    cpu: { hardwareConcurrency: env.hardwareConcurrency, longTasks: env.longTasks },
    world: {
      ...input.world,
      mode: input.hud.mode,
      coords: input.hud.coords,
      flying: input.hud.flying,
      paused: input.hud.paused,
      timeOfDay: input.hud.timeOfDay,
    },
    settings: { ...input.settings },
  };
  const unavailable: string[] = [];
  collectUnavailable(partial, '', unavailable);
  return { ...partial, unavailable };
}
