/**
 * Port for world/renderer metrics the shell cannot see (chunk counts,
 * mesh times, draw size, entity count, render-vs-CPU split). The game
 * composition registers a provider; until it does, every field reads
 * null and the export says so instead of inventing numbers.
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
  /** Last frame's renderer time, where the game measures it. */
  readonly renderMs: number | null;
  /** Last frame's non-render (simulation/input) time, where measured. */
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

/** Register (or with null, unregister) the game's world-metrics provider. */
export function registerWorldMetricsProvider(provider: WorldMetricsProvider | null): void {
  registeredProvider = provider;
}

/** Current world metrics; unprovided or throwing fields stay null. */
export function readWorldMetrics(): WorldMetrics {
  if (registeredProvider === null) return EMPTY_WORLD_METRICS;
  try {
    return { ...EMPTY_WORLD_METRICS, ...registeredProvider() };
  } catch {
    return EMPTY_WORLD_METRICS;
  }
}
