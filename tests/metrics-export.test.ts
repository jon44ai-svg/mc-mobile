import { afterEach, describe, expect, it } from 'vitest';

import { FpsHistory } from '../src/application/fps-history';
import { exportMetrics, metricsExportFilename, type MetricsExportPorts } from '../src/application/metrics-export';
import { readFrameTiming, recordFrameTiming, resetFrameTiming } from '../src/application/metrics-frame-timing';
import {
  captureLastSessionMetrics,
  clearLastSessionMetrics,
  readLastSessionMetrics,
  saveLastSessionMetrics,
  type LastSessionMetrics,
  type MetricsHudInput,
  type MetricsStorage,
} from '../src/application/metrics-session';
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

const LIVE_HUD: MetricsHudInput = {
  backend: 'webgpu',
  mode: 'survival',
  coords: { x: 1.5, y: 64, z: -2.5 },
  flying: false,
  paused: false,
  timeOfDay: 0.5,
  fps: 60,
};

/** Shell placeholder HUD before any game mounts (the title-screen bug). */
const PLACEHOLDER_HUD: MetricsHudInput = {
  backend: '—',
  mode: 'creative',
  coords: { x: 0, y: 0, z: 0 },
  flying: false,
  paused: false,
  timeOfDay: 0.3,
  fps: 0,
};

function snapshotInput(environment: BrowserEnvironmentMetrics): MetricsSnapshotInput {
  const history = new FpsHistory(10);
  for (const fps of [60, 60, 30, 60]) history.push(fps);
  return {
    capturedAt: CAPTURED_AT,
    capture: { context: 'live-game', sessionCapturedAt: CAPTURED_AT },
    environment,
    fps: { samples: history.orderedSamples(), stats: history.stats() },
    hud: LIVE_HUD,
    world: {
      ...EMPTY_WORLD_METRICS,
      chunksLoaded: 81,
      chunksMeshed: 79,
      entityCount: 12,
      meshMsMaximum: 117.6,
      renderMs: 4.2,
      cpuMs: 1.1,
    },
    settings: { ...DEFAULT_SETTINGS, quality: 'balanced', backend: 'webgpu' },
  };
}

function makePorts(overrides: Partial<MetricsExportPorts> = {}): MetricsExportPorts {
  return {
    readEnvironment: () => Promise.resolve(fullEnvironment()),
    readWorld: () => EMPTY_WORLD_METRICS,
    isGameMounted: () => true,
    readLastSession: () => null,
    saveLastSession: () => undefined,
    copyText: () => Promise.resolve({ status: 'copied', method: 'clipboard-api' }),
    download: () => undefined,
    now: () => new Date(CAPTURED_AT),
    ...overrides,
  };
}

function fakeStorage(): MetricsStorage & { readonly entries: Map<string, string> } {
  const entries = new Map<string, string>();
  return {
    entries,
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
    removeItem: (key) => entries.delete(key),
  };
}

afterEach(() => {
  registerWorldMetricsProvider(null);
  resetFrameTiming();
});

describe('metrics snapshot shape', () => {
  it('captures app, device, backend, gpu, fps, memory, cpu, world and settings', () => {
    const snapshot = buildMetricsSnapshot(snapshotInput(fullEnvironment()));
    expect(snapshot.schema).toBe('voxel-sandbox-metrics');
    expect(snapshot.capturedAt).toBe(CAPTURED_AT);
    expect(snapshot.appVersion.length).toBeGreaterThan(0);
    expect(snapshot.device.os).toBe('Android');
    expect(snapshot.backend).toEqual({ active: 'webgpu', preference: 'webgpu' });
    expect(snapshot.capture).toEqual({ context: 'live-game', sessionCapturedAt: CAPTURED_AT });
    expect(snapshot.performance.renderMs).toBe(4.2);
    expect(snapshot.performance.cpuMs).toBe(1.1);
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
    expect(summary).toContain('GPU time and CPU/GPU usage % are not exposed by browsers');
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
    const ports = makePorts({
      copyText: (text) => {
        copied.push(text);
        return Promise.resolve({ status: 'copied', method: 'clipboard-api' });
      },
      download: (filename, contents) => downloaded.push({ filename, contents }),
    });
    const input = snapshotInput(fullEnvironment());
    const result = await exportMetrics({ fps: input.fps, hud: LIVE_HUD, settings: input.settings }, ports);
    expect(result.copyResult.status).toBe('copied');
    expect(result.downloaded).toBe(true);
    expect(copied).toEqual([result.payload]);
    expect(downloaded).toEqual([
      { filename: 'voxel-sandbox-metrics-2026-12-19T00-59-00.txt', contents: result.payload },
    ]);
    expect(metricsExportFilename(CAPTURED_AT)).toBe('voxel-sandbox-metrics-2026-12-19T00-59-00.txt');
  });

  it('still downloads when the clipboard copy fails', async () => {
    const ports = makePorts({
      readEnvironment: () => Promise.resolve(bareEnvironment()),
      copyText: () => Promise.resolve({ status: 'failed' }),
    });
    const input = snapshotInput(bareEnvironment());
    const result = await exportMetrics({ fps: input.fps, hud: LIVE_HUD, settings: input.settings }, ports);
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

describe('title-screen export (no game mounted)', () => {
  const lastSession: LastSessionMetrics = {
    capturedAt: '2026-12-19T08:15:00.000Z',
    fps: snapshotInput(fullEnvironment()).fps,
    hud: LIVE_HUD,
    world: {
      ...EMPTY_WORLD_METRICS,
      chunksLoaded: 81,
      chunksMeshed: 79,
      quads: 12345,
      entityCount: 12,
      renderMs: 4.2,
      cpuMs: 1.1,
    },
  };

  it('exports the persisted last session, labelled, not placeholder defaults', async () => {
    const ports = makePorts({ isGameMounted: () => false, readLastSession: () => lastSession });
    const result = await exportMetrics(
      { fps: { samples: [], stats: null }, hud: PLACEHOLDER_HUD, settings: { ...DEFAULT_SETTINGS } },
      ports,
    );
    expect(result.snapshot.capture).toEqual({ context: 'last-session', sessionCapturedAt: lastSession.capturedAt });
    expect(result.snapshot.backend.active).toBe('webgpu');
    expect(result.snapshot.world.coords).toEqual({ x: 1.5, y: 64, z: -2.5 });
    expect(result.snapshot.world.chunksLoaded).toBe(81);
    expect(result.snapshot.world.entityCount).toBe(12);
    expect(result.snapshot.performance.fps?.current).toBe(60);
    expect(result.snapshot.performance.renderMs).toBe(4.2);
    expect(result.payload).toContain('Capture: last game session, captured 2026-12-19T08:15:00.000Z');
    expect(result.payload).not.toContain('backend —');
    expect(result.payload).not.toContain('(0.0, 0.0, 0.0)');
  });

  it('exports honest nulls when no session has ever run', async () => {
    const ports = makePorts({ isGameMounted: () => false, readLastSession: () => null });
    const result = await exportMetrics(
      { fps: { samples: [], stats: null }, hud: PLACEHOLDER_HUD, settings: { ...DEFAULT_SETTINGS } },
      ports,
    );
    expect(result.snapshot.capture).toEqual({ context: 'no-session', sessionCapturedAt: null });
    expect(result.snapshot.backend.active).toBeNull();
    expect(result.snapshot.world.coords).toBeNull();
    expect(result.snapshot.world.mode).toBeNull();
    expect(result.snapshot.performance.fps).toBeNull();
    expect(result.snapshot.performance.fpsCurrent).toBeNull();
    for (const path of ['backend.active', 'world.coords', 'world.chunksLoaded', 'performance.renderMs']) {
      expect(result.snapshot.unavailable).toContain(path);
    }
    expect(result.payload).toContain('Capture: no game session yet');
    expect(result.payload).not.toContain('backend —');
    expect(result.payload).not.toContain('(0.0, 0.0, 0.0)');
  });

  it('treats a placeholder HUD as no live game even if a provider lingers', async () => {
    const ports = makePorts({ isGameMounted: () => true, readLastSession: () => lastSession });
    const result = await exportMetrics(
      { fps: { samples: [], stats: null }, hud: PLACEHOLDER_HUD, settings: { ...DEFAULT_SETTINGS } },
      ports,
    );
    expect(result.snapshot.capture.context).toBe('last-session');
  });
});

describe('in-game export', () => {
  it('fills fps, coords, chunks, entities and phase timings from the live game', async () => {
    const saved: LastSessionMetrics[] = [];
    const world = {
      ...EMPTY_WORLD_METRICS,
      chunksLoaded: 81,
      chunksMeshed: 79,
      chunksPending: 2,
      quads: 12345,
      triangles: 24690,
      entityCount: 12,
      renderMs: 4.2,
      cpuMs: 1.1,
    };
    const ports = makePorts({ readWorld: () => world, saveLastSession: (metrics) => saved.push(metrics) });
    const input = snapshotInput(fullEnvironment());
    const result = await exportMetrics({ fps: input.fps, hud: LIVE_HUD, settings: input.settings }, ports);
    expect(result.snapshot.capture.context).toBe('live-game');
    expect(result.snapshot.performance.fps?.average).toBeCloseTo(52.5);
    expect(result.snapshot.world.coords).toEqual(LIVE_HUD.coords);
    expect(result.snapshot.world.chunksLoaded).toBe(81);
    expect(result.snapshot.world.entityCount).toBe(12);
    expect(result.snapshot.performance.renderMs).toBe(4.2);
    expect(result.snapshot.performance.cpuMs).toBe(1.1);
    expect(result.snapshot.gpu.usagePercent).toBeNull();
    expect(result.snapshot.performance.cpuUsagePercent).toBeNull();
    // Live export also refreshes the persisted last-session binding.
    expect(saved).toHaveLength(1);
    expect(saved[0]?.world.chunksLoaded).toBe(81);
  });

  it('falls back to current FPS when history sampling was off', async () => {
    const ports = makePorts();
    const hud = { ...LIVE_HUD, fps: 47 };
    const result = await exportMetrics(
      { fps: { samples: [], stats: null }, hud, settings: { ...DEFAULT_SETTINGS } },
      ports,
    );
    expect(result.snapshot.performance.fps).toBeNull();
    expect(result.snapshot.performance.fpsCurrent).toBe(47);
    expect(result.payload).toContain('FPS current 47.0 (history unavailable');
  });
});

describe('frame timing and last-session persistence', () => {
  it('smooths phase timings and merges them into world metrics', () => {
    expect(readFrameTiming()).toEqual({ cpuMs: null, renderMs: null });
    recordFrameTiming({ cpuMs: 2, renderMs: 6 });
    recordFrameTiming({ cpuMs: 4, renderMs: 8 });
    const timing = readFrameTiming();
    expect(timing.cpuMs).toBeCloseTo(2.2);
    expect(timing.renderMs).toBeCloseTo(6.2);
    registerWorldMetricsProvider(() => ({ chunksLoaded: 49 }));
    // Registering a new world resets the timing window.
    expect(readWorldMetrics().renderMs).toBeNull();
    recordFrameTiming({ cpuMs: 1, renderMs: 3 });
    const merged = readWorldMetrics();
    expect(merged.chunksLoaded).toBe(49);
    expect(merged.cpuMs).toBe(1);
    expect(merged.renderMs).toBe(3);
  });

  it('round-trips the last session through storage and rejects corrupt payloads', () => {
    const storage = fakeStorage();
    const metrics: LastSessionMetrics = {
      capturedAt: CAPTURED_AT,
      fps: snapshotInput(fullEnvironment()).fps,
      hud: LIVE_HUD,
      world: { ...EMPTY_WORLD_METRICS, chunksLoaded: 81, renderMs: 4.2 },
    };
    saveLastSessionMetrics(metrics, storage);
    expect(readLastSessionMetrics(storage)).toEqual(metrics);
    for (const corrupt of ['not json', '{"version":99}', '{"version":1,"capturedAt":5}']) {
      storage.entries.set('voxel-sandbox:last-session-metrics', corrupt);
      expect(readLastSessionMetrics(storage)).toBeNull();
    }
    saveLastSessionMetrics(metrics, storage);
    clearLastSessionMetrics(storage);
    expect(readLastSessionMetrics(storage)).toBeNull();
  });

  it('captures only a mounted game with a real backend', () => {
    const storage = fakeStorage();
    expect(captureLastSessionMetrics(LIVE_HUD, storage)).toBe(false);
    registerWorldMetricsProvider(() => ({ chunksLoaded: 81, entityCount: 12 }));
    expect(captureLastSessionMetrics(PLACEHOLDER_HUD, storage)).toBe(false);
    expect(captureLastSessionMetrics(null, storage)).toBe(false);
    expect(captureLastSessionMetrics(LIVE_HUD, storage, () => new Date(CAPTURED_AT))).toBe(true);
    const stored = readLastSessionMetrics(storage);
    expect(stored?.capturedAt).toBe(CAPTURED_AT);
    expect(stored?.hud.backend).toBe('webgpu');
    expect(stored?.world.chunksLoaded).toBe(81);
    expect(stored?.world.entityCount).toBe(12);
  });
});
