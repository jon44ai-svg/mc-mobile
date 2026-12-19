import { APP_VERSION } from '../config/config';
import type { BrowserEnvironmentMetrics, GpuMetrics } from '../infrastructure/metrics/browser-environment';
import type { FpsHistorySnapshot, FpsStats } from './fps-history';
import { frameMsPercentiles } from './metrics-frame-stats';
import type { MetricsCapture, MetricsHudInput } from './metrics-session';
import type { WorldMetrics } from './metrics-world-port';
import type { Settings } from './ports';

/**
 * Structured metrics snapshot behind the Export metrics button, for
 * comparing web vs native performance on the same device. Every field
 * is measured or explicitly null (listed in `unavailable`); browsers
 * expose no CPU/GPU usage %, so those stay null by construction.
 * `capture` says where the game-session readings came from: the live
 * game, the persisted last session (title-screen export), or no
 * session at all — in which case session fields are null, never the
 * shell's placeholder defaults dressed up as measurements.
 */

export const METRICS_SCHEMA = 'voxel-sandbox-metrics';
export const METRICS_SCHEMA_VERSION = 2;

export interface MetricsSnapshotInput {
  readonly capturedAt: string;
  readonly environment: BrowserEnvironmentMetrics;
  readonly capture: MetricsCapture;
  readonly fps: FpsHistorySnapshot;
  /** Null when no game session exists to report (never placeholder defaults). */
  readonly hud: MetricsHudInput | null;
  readonly world: WorldMetrics;
  readonly settings: Settings;
}

export interface MetricsSnapshot {
  readonly schema: typeof METRICS_SCHEMA;
  readonly version: typeof METRICS_SCHEMA_VERSION;
  readonly appVersion: string;
  readonly capturedAt: string;
  readonly capture: MetricsCapture;
  readonly device: Omit<
    BrowserEnvironmentMetrics,
    'hardwareConcurrency' | 'deviceMemoryGb' | 'jsHeap' | 'storage' | 'gpu' | 'longTasks'
  >;
  readonly backend: { readonly active: string | null; readonly preference: Settings['backend'] };
  readonly gpu: GpuMetrics & { readonly usagePercent: null };
  readonly performance: {
    readonly fps: FpsStats | null;
    /** HUD's smoothed current FPS; fills in when history sampling was off. */
    readonly fpsCurrent: number | null;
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
    readonly mode: string | null;
    readonly coords: { readonly x: number; readonly y: number; readonly z: number } | null;
    readonly flying: boolean | null;
    readonly paused: boolean | null;
    readonly timeOfDay: number | null;
  };
  readonly settings: Settings;
  /** Dotted paths of fields that are null because unmeasured here. */
  readonly unavailable: readonly string[];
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
    capture: input.capture,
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
    backend: { active: input.hud === null ? null : input.hud.backend, preference: input.settings.backend },
    gpu: { ...env.gpu, usagePercent: null },
    performance: {
      fps: input.fps.stats,
      fpsCurrent: input.hud !== null && input.hud.fps > 0 ? input.hud.fps : null,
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
      mode: input.hud === null ? null : input.hud.mode,
      coords: input.hud === null ? null : input.hud.coords,
      flying: input.hud === null ? null : input.hud.flying,
      paused: input.hud === null ? null : input.hud.paused,
      timeOfDay: input.hud === null ? null : input.hud.timeOfDay,
    },
    settings: { ...input.settings },
  };
  const unavailable: string[] = [];
  collectUnavailable(partial, '', unavailable);
  return { ...partial, unavailable };
}
