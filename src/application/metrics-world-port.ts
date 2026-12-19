import { readFrameTiming, resetFrameTiming } from './metrics-frame-timing';

/**
 * Port for world/renderer metrics the shell cannot see (chunk counts,
 * mesh times, draw size, entity count). The game composition registers
 * a provider while a world is mounted; until it does, every field
 * reads null and the export says so instead of inventing numbers.
 * Render/CPU phase timings come from metrics-frame-timing, measured
 * in frame-loop, and merge in here so the provider stays world-only.
 */

export interface WorldMetrics {
  readonly chunksLoaded: number | null;
  readonly chunksMeshed: number | null;
  readonly chunksPending: number | null;
  readonly quads: number | null;
  readonly triangles: number | null;
  readonly meshMsAverage: number | null;
  readonly meshMsMaximum: number | null;
  readonly entityCount: number | null;
  /** Smoothed render-phase CPU ms (scene sync + render call), not GPU time. */
  readonly renderMs: number | null;
  /** Smoothed simulation/input CPU ms per frame. */
  readonly cpuMs: number | null;
}

export type WorldMetricsProvider = () => Partial<WorldMetrics>;

export const EMPTY_WORLD_METRICS: WorldMetrics = {
  chunksLoaded: null,
  chunksMeshed: null,
  chunksPending: null,
  quads: null,
  triangles: null,
  meshMsAverage: null,
  meshMsMaximum: null,
  entityCount: null,
  renderMs: null,
  cpuMs: null,
};

let registeredProvider: WorldMetricsProvider | null = null;

/**
 * Register (or with null, unregister) the game's world-metrics
 * provider. Registering starts a fresh timing window so a new world
 * never reports the previous session's frame timings as its own.
 */
export function registerWorldMetricsProvider(provider: WorldMetricsProvider | null): void {
  registeredProvider = provider;
  if (provider !== null) resetFrameTiming();
}

/** True while a game world is mounted and reporting world metrics. */
export function hasWorldMetricsProvider(): boolean {
  return registeredProvider !== null;
}

/** Current world metrics; unprovided or throwing fields stay null. */
export function readWorldMetrics(): WorldMetrics {
  if (registeredProvider === null) return EMPTY_WORLD_METRICS;
  try {
    const provided = registeredProvider();
    const timing = readFrameTiming();
    return {
      ...EMPTY_WORLD_METRICS,
      ...provided,
      renderMs: provided.renderMs ?? timing.renderMs,
      cpuMs: provided.cpuMs ?? timing.cpuMs,
    };
  } catch {
    return EMPTY_WORLD_METRICS;
  }
}
