import { afterEach, describe, expect, it } from 'vitest';

import { FpsHistory } from '../src/application/fps-history';
import { exportMetrics, metricsExportFilename, type MetricsExportPorts } from '../src/application/metrics-export';
import { buildMetricsSnapshot, type MetricsSnapshotInput } from '../src/application/metrics-snapshot';
import { formatMetricsSummary, METRICS_JSON_MARKER, serializeMetricsExport } from '../src/application/metrics-summary';
import {
  EMPTY_WORLD_METRICS,
  readWorldMetrics,
  registerWorldMetricsProvider,
} from '../src/application/metrics-world-port';
import { DEFAULT_SETTINGS } from '../src/application/ports';
import {
  readBrowserEnvironmentMetrics,
  type BrowserEnvironmentMetrics,
} from '../src/infrastructure/metrics/browser-environment';

const CAPTURED_AT = '2026-12-19T00:59:00.000Z';
const MIB = 1024 * 1024;

function fullEnvironment(): BrowserEnvironmentMetrics {
  return {
    os: 'Android',
    browser: 'Chrome',
    isMobile: true,
    language: 'en',
    viewportWidth: 412,
    viewportHeight: 915,
    screenWidth: 412,
    screenHeight: 915,
    devicePixelRatio: 2.625,
    maxTouchPoints: 5,
    hardwareConcurrency: 8,
    deviceMemoryGb: 8,
    jsHeap: { usedBytes: 64 * MIB, totalBytes: 96 * MIB, limitBytes: 512 * MIB },
    storage: { usageBytes: 12 * MIB, quotaBytes: 1024 * MIB },
    gpu: {
      webgpuAvailable: true,
      adapterVendor: 'arm',
      adapterArchitecture: 'valhall',
      adapterDevice: 'Mali-G68',
      adapterDescription: null,
      webglVendor: 'ARM',
      webglRenderer: 'Mali-G68 MC4',
    },
    longTasks: { count: 3, maxMs: 117.6, totalMs: 240 },
  };
}

function bareEnvironment(): BrowserEnvironmentMetrics {
  return {
    ...fullEnvironment(),
    viewportWidth: null,
    hardwareConcurrency: null,
    deviceMemoryGb: null,
    jsHeap: null,
    storage: null,
    gpu: {
      webgpuAvailable: false,
      adapterVendor: null,
      adapterArchitecture: null,
      adapterDevice: null,
      adapterDescription: null,
      webglVendor: null,
      webglRenderer: null,
    },
    longTasks: null,
  };
}

function snapshotInput(environment: BrowserEnvironmentMetrics): MetricsSnapshotInput {
  const history = new FpsHistory(10);
  for (const fps of [60, 60, 30, 60]) history.push(fps);
  return {
    capturedAt: CAPTURED_AT,
    environment,
    fps: { samples: history.orderedSamples(), stats: history.stats() },
    hud: {
      backend: 'WebGPU',
      mode: 'survival',
      coords: { x: 1.5, y: 64, z: -2.5 },
      flying: false,
      paused: false,
      timeOfDay: 0.5,
    },
    world: { ...EMPTY_WORLD_METRICS, chunksLoaded: 81, chunksMeshed: 79, entityCount: 12, meshMsMaximum: 117.6 },
    settings: { ...DEFAULT_SETTINGS, quality: 'balanced', backend: 'webgpu' },
  };
}

afterEach(() => registerWorldMetricsProvider(null));

describe('metrics snapshot shape', () => {
  it('captures app, device, backend, gpu, fps, memory, cpu, world and settings', () => {
    const snapshot = buildMetricsSnapshot(snapshotInput(fullEnvironment()));
    expect(snapshot.schema).toBe('voxel-sandbox-metrics');
    expect(snapshot.capturedAt).toBe(CAPTURED_AT);
    expect(snapshot.appVersion.length).toBeGreaterThan(0);
    expect(snapshot.device.os).toBe('Android');
    expect(snapshot.backend).toEqual({ active: 'WebGPU', preference: 'webgpu' });
    expect(snapshot.gpu.adapterDevice).toBe('Mali-G68');
    expect(snapshot.performance.fps?.current).toBe(60);
    expect(snapshot.performance.fps?.onePercentLow).toBe(30);
    // Frame ms derived from samples [16.7, 16.7, 33.3, 16.7].
    expect(snapshot.performance.frameMsP50).toBeCloseTo(16.67, 1);
    expect(snapshot.performance.frameMsP95).toBeCloseTo(33.33, 1);
    expect(snapshot.memory.jsHeap?.usedBytes).toBe(64 * MIB);
    expect(snapshot.cpu.hardwareConcurrency).toBe(8);
    expect(snapshot.world.chunksLoaded).toBe(81);
    expect(snapshot.world.coords).toEqual({ x: 1.5, y: 64, z: -2.5 });
    expect(snapshot.settings.quality).toBe('balanced');
  });

  it('marks unexposed usage percentages null instead of fabricating them', () => {
    const snapshot = buildMetricsSnapshot(snapshotInput(fullEnvironment()));
    expect(snapshot.gpu.usagePercent).toBeNull();
    expect(snapshot.performance.cpuUsagePercent).toBeNull();
    expect(snapshot.unavailable).toContain('gpu.usagePercent');
    expect(snapshot.unavailable).toContain('performance.cpuUsagePercent');
    expect(snapshot.unavailable).toContain('world.quads');
    expect(snapshot.unavailable).not.toContain('memory.jsHeap');
  });

  it('reports every absent browser API as null and lists it unavailable', () => {
    const snapshot = buildMetricsSnapshot(snapshotInput(bareEnvironment()));
    expect(snapshot.memory.jsHeap).toBeNull();
    expect(snapshot.memory.deviceMemoryGb).toBeNull();
    expect(snapshot.memory.storage).toBeNull();
    expect(snapshot.cpu.hardwareConcurrency).toBeNull();
    expect(snapshot.cpu.longTasks).toBeNull();
    expect(snapshot.gpu.webglRenderer).toBeNull();
    for (const path of ['memory.jsHeap', 'memory.deviceMemoryGb', 'cpu.longTasks', 'gpu.adapterVendor']) {
      expect(snapshot.unavailable).toContain(path);
    }
  });

  it('has null fps and frame times before any sample is recorded', () => {
    const input = { ...snapshotInput(fullEnvironment()), fps: { samples: [], stats: null } };
    const snapshot = buildMetricsSnapshot(input);
    expect(snapshot.performance.fps).toBeNull();
    expect(snapshot.performance.frameMsP50).toBeNull();
    expect(snapshot.unavailable).toContain('performance.fps');
  });
});

describe('metrics summary and payload', () => {
  it('formats a human summary with measured values and honest gaps', () => {
    const summary = formatMetricsSummary(buildMetricsSnapshot(snapshotInput(bareEnvironment())));
    expect(summary).toContain('Android / Chrome (mobile)');
    expect(summary).toContain('FPS current 60.0');
    expect(summary).toContain('JS heap unavailable');
    expect(summary).toContain('CPU usage unavailable in browsers');
    expect(summary).toContain('chunks loaded 81');
    expect(summary).toContain('Unavailable fields:');
    expect(summary).toContain('memory.jsHeap');
  });

  it('serializes summary, marker and parseable JSON in one payload', () => {
    const snapshot = buildMetricsSnapshot(snapshotInput(fullEnvironment()));
    const payload = serializeMetricsExport(snapshot);
    const [summary, json] = payload.split(`\n${METRICS_JSON_MARKER}\n`);
    expect(summary).toContain('Voxel Sandbox metrics');
    const parsed = JSON.parse(json ?? '') as { schema: string; gpu: { adapterDevice: string } };
    expect(parsed.schema).toBe('voxel-sandbox-metrics');
    expect(parsed.gpu.adapterDevice).toBe('Mali-G68');
  });
});

describe('exportMetrics action', () => {
  it('copies exactly the payload it downloads', async () => {
    const copied: string[] = [];
    const downloaded: { filename: string; contents: string }[] = [];
    const ports: MetricsExportPorts = {
      readEnvironment: () => Promise.resolve(fullEnvironment()),
      readWorld: () => EMPTY_WORLD_METRICS,
      copyText: (text) => {
        copied.push(text);
        return Promise.resolve({ status: 'copied', method: 'clipboard-api' });
      },
      download: (filename, contents) => downloaded.push({ filename, contents }),
      now: () => new Date(CAPTURED_AT),
    };
    const input = snapshotInput(fullEnvironment());
    const result = await exportMetrics({ fps: input.fps, hud: input.hud, settings: input.settings }, ports);
    expect(result.copyResult.status).toBe('copied');
    expect(result.downloaded).toBe(true);
    expect(copied).toEqual([result.payload]);
    expect(downloaded).toEqual([
      { filename: 'voxel-sandbox-metrics-2026-12-19T00-59-00.txt', contents: result.payload },
    ]);
    expect(metricsExportFilename(CAPTURED_AT)).toBe('voxel-sandbox-metrics-2026-12-19T00-59-00.txt');
  });

  it('still downloads when the clipboard copy fails', async () => {
    const ports: MetricsExportPorts = {
      readEnvironment: () => Promise.resolve(bareEnvironment()),
      readWorld: () => EMPTY_WORLD_METRICS,
      copyText: () => Promise.resolve({ status: 'failed' }),
      download: () => undefined,
      now: () => new Date(CAPTURED_AT),
    };
    const input = snapshotInput(bareEnvironment());
    const result = await exportMetrics({ fps: input.fps, hud: input.hud, settings: input.settings }, ports);
    expect(result.copyResult.status).toBe('failed');
    expect(result.downloaded).toBe(true);
    expect(result.payload).toContain('unavailable');
  });
});

describe('world metrics port and browser probe', () => {
  it('reads all-null world metrics until a provider registers, then merges', () => {
    expect(readWorldMetrics()).toEqual(EMPTY_WORLD_METRICS);
    registerWorldMetricsProvider(() => ({ chunksLoaded: 49, renderMs: 11.6 }));
    const merged = readWorldMetrics();
    expect(merged.chunksLoaded).toBe(49);
    expect(merged.renderMs).toBe(11.6);
    expect(merged.triangles).toBeNull();
    registerWorldMetricsProvider(() => {
      throw new Error('game disposed');
    });
    expect(readWorldMetrics()).toEqual(EMPTY_WORLD_METRICS);
  });

  it('probes a non-browser environment as unavailable, never throwing', async () => {
    const environment = await readBrowserEnvironmentMetrics();
    expect(environment.jsHeap).toBeNull();
    expect(environment.deviceMemoryGb).toBeNull();
    expect(environment.storage).toBeNull();
    expect(environment.gpu.webgpuAvailable).toBe(false);
    expect(environment.gpu.webglRenderer).toBeNull();
    expect(environment.longTasks).toBeNull();
  });
});
