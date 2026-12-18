import { describe, expect, it } from 'vitest';

import {
  FpsHistory,
  FpsSampler,
  clearSharedFpsHistory,
  readSharedFpsHistory,
  recordSharedFpsFrame,
  sharedFpsHistoryVersion,
  subscribeSharedFpsHistory,
} from '../src/application/fps-history';
import {
  FPS_GRAPH_SAMPLE_CAPACITY,
  FPS_GRAPH_SAMPLE_INTERVAL_MS,
  FPS_GRAPH_SAMPLES_PER_SECOND,
  FPS_GRAPH_WINDOW_SECONDS,
} from '../src/application/game-tuning';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../src/application/ports';
import {
  formatFpsStats,
  fpsGraphPoints,
  fpsGraphReferenceLines,
  fpsGraphYMax,
} from '../src/presentation/react/fps-graph-model';
import { migrateSettings, serializeSettings } from '../src/presentation/settings-store';

describe('fps graph tuning', () => {
  it('covers a 60s window at 4 samples/sec with a capped ring', () => {
    expect(FPS_GRAPH_WINDOW_SECONDS).toBe(60);
    expect(FPS_GRAPH_SAMPLES_PER_SECOND).toBe(4);
    expect(FPS_GRAPH_SAMPLE_CAPACITY).toBe(240);
    expect(FPS_GRAPH_SAMPLE_INTERVAL_MS).toBe(250);
  });
});

describe('FpsHistory ring buffer', () => {
  it('keeps oldest-to-newest order before wrapping', () => {
    const history = new FpsHistory(4);
    history.push(30);
    history.push(60);
    expect(history.count).toBe(2);
    expect(history.orderedSamples()).toEqual([30, 60]);
  });

  it('evicts the oldest sample once at capacity', () => {
    const history = new FpsHistory(3);
    for (const fps of [10, 20, 30, 40, 50]) history.push(fps);
    expect(history.count).toBe(3);
    expect(history.capacity).toBe(3);
    expect(history.orderedSamples()).toEqual([30, 40, 50]);
  });

  it('clear empties the window', () => {
    const history = new FpsHistory(3);
    history.push(60);
    history.clear();
    expect(history.count).toBe(0);
    expect(history.orderedSamples()).toEqual([]);
    expect(history.stats()).toBeNull();
  });
});

describe('FpsHistory stats', () => {
  it('reports current/avg/min/max and the 1st-percentile low', () => {
    const history = new FpsHistory(240);
    // 240 samples: 3 hitches at 10/20/30, the rest at 60, newest at 50.
    history.push(10);
    history.push(20);
    history.push(30);
    for (let i = 0; i < 236; i += 1) history.push(60);
    history.push(50);
    const stats = history.stats();
    expect(stats?.sampleCount).toBe(240);
    expect(stats?.current).toBe(50);
    expect(stats?.minimum).toBe(10);
    expect(stats?.maximum).toBe(60);
    // ceil(240 * 1%) = 3rd-lowest sample.
    expect(stats?.onePercentLow).toBe(30);
    expect(stats?.average).toBeCloseTo((10 + 20 + 30 + 236 * 60 + 50) / 240, 5);
  });

  it('1% low is the minimum for a short window', () => {
    const history = new FpsHistory(240);
    for (const fps of [60, 45, 60]) history.push(fps);
    expect(history.stats()?.onePercentLow).toBe(45);
  });
});

describe('FpsSampler aggregation', () => {
  it('emits one frames/elapsed sample per interval, not per frame', () => {
    const history = new FpsHistory(240);
    const sampler = new FpsSampler(history, 250);
    // 9 frames x 25ms = 225ms: still inside the first interval.
    for (let i = 0; i < 9; i += 1) expect(sampler.recordFrame(25)).toBe(false);
    expect(history.count).toBe(0);
    // 10th frame completes 250ms at exactly 40 fps.
    expect(sampler.recordFrame(25)).toBe(true);
    expect(history.orderedSamples()).toEqual([40]);
  });

  it('a hitch inside the interval lowers the aggregated sample', () => {
    const history = new FpsHistory(240);
    const sampler = new FpsSampler(history, 250);
    for (let i = 0; i < 5; i += 1) sampler.recordFrame(16);
    sampler.recordFrame(170); // one long frame completes the interval
    expect(history.orderedSamples()).toEqual([(6 * 1000) / 250]);
  });

  it('pause/tab-switch gaps and non-positive frames reset instead of sampling', () => {
    const history = new FpsHistory(240);
    const sampler = new FpsSampler(history, 250);
    sampler.recordFrame(200);
    expect(sampler.recordFrame(5000)).toBe(false);
    expect(sampler.recordFrame(0)).toBe(false);
    expect(sampler.recordFrame(-16)).toBe(false);
    // Accumulator was reset by the gap: a full fresh interval is needed.
    for (let i = 0; i < 9; i += 1) expect(sampler.recordFrame(25)).toBe(false);
    expect(sampler.recordFrame(25)).toBe(true);
    expect(history.orderedSamples()).toEqual([40]);
  });
});

describe('shared fps history store', () => {
  it('notifies subscribers only when a sample lands, and clears', () => {
    clearSharedFpsHistory();
    let notifications = 0;
    const unsubscribe = subscribeSharedFpsHistory(() => {
      notifications += 1;
    });
    const versionBefore = sharedFpsHistoryVersion();
    recordSharedFpsFrame(16); // inside first 250ms interval: no sample yet
    expect(notifications).toBe(0);
    for (let i = 0; i < 15; i += 1) recordSharedFpsFrame(16);
    expect(notifications).toBe(1);
    expect(sharedFpsHistoryVersion()).toBe(versionBefore + 1);
    expect(readSharedFpsHistory().samples).toHaveLength(1);
    unsubscribe();
    clearSharedFpsHistory();
    expect(notifications).toBe(1);
    expect(readSharedFpsHistory().stats).toBeNull();
  });
});

describe('showFpsGraph setting', () => {
  it('defaults off and sanitizes garbage to off', () => {
    expect(DEFAULT_SETTINGS.showFpsGraph).toBe(false);
    expect(sanitizeSettings({}).showFpsGraph).toBe(false);
    expect(sanitizeSettings({ showFpsGraph: 'yes' }).showFpsGraph).toBe(false);
    expect(sanitizeSettings({ showFpsGraph: true }).showFpsGraph).toBe(true);
  });

  it('survives the persistence round-trip; legacy payloads default off', () => {
    const enabled = { ...DEFAULT_SETTINGS, showFpsGraph: true };
    expect(migrateSettings(JSON.parse(serializeSettings(enabled)) as unknown).showFpsGraph).toBe(true);
    expect(migrateSettings({ showFps: true }).showFpsGraph).toBe(false);
  });
});

describe('fps graph model', () => {
  it('y axis is at least 60 and rounds up by 30 above the peak', () => {
    expect(fpsGraphYMax(45)).toBe(60);
    expect(fpsGraphYMax(60)).toBe(60);
    expect(fpsGraphYMax(61)).toBe(90);
    expect(fpsGraphYMax(120)).toBe(120);
    expect(fpsGraphReferenceLines(60)).toEqual([30]);
    expect(fpsGraphReferenceLines(90)).toEqual([30, 60]);
  });

  it('pins the newest sample to the right edge at full-window scale', () => {
    const points = fpsGraphPoints([60, 30], 60, { width: 239, height: 44 }).split(' ');
    expect(points).toEqual(['238.0,0.0', '239.0,22.0']);
  });

  it('clamps samples above the axis instead of drawing outside', () => {
    expect(fpsGraphPoints([240], 60, { width: 239, height: 44 })).toBe('239.0,0.0');
  });

  it('formats the stats line', () => {
    const text = formatFpsStats({
      current: 59.6,
      average: 57.2,
      minimum: 41.4,
      maximum: 60,
      onePercentLow: 44.5,
      sampleCount: 240,
    });
    expect(text).toBe('60 fps · avg 57 · min 41 · 1% low 45');
  });
});
