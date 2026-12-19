import type { FpsHistorySnapshot, FpsStats } from './fps-history';
import type { LastSessionMetrics, MetricsHudInput } from './metrics-session';
import { EMPTY_WORLD_METRICS, type WorldMetrics } from './metrics-world-port';

/**
 * Validation for the persisted last-session metrics payload. Storage
 * is user-writable and survives app versions, so every field is
 * checked; a corrupt or legacy payload reads as no session rather
 * than exporting half-invented numbers.
 */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function parseCoords(value: unknown): MetricsHudInput['coords'] | null {
  if (!isRecord(value)) return null;
  const x = finiteNumber(value['x']);
  const y = finiteNumber(value['y']);
  const z = finiteNumber(value['z']);
  if (x === null || y === null || z === null) return null;
  return { x, y, z };
}

function parseHud(value: unknown): MetricsHudInput | null {
  if (!isRecord(value)) return null;
  const coords = parseCoords(value['coords']);
  const fps = finiteNumber(value['fps']);
  const timeOfDay = finiteNumber(value['timeOfDay']);
  if (coords === null || fps === null || timeOfDay === null) return null;
  if (typeof value['backend'] !== 'string') return null;
  if (value['mode'] !== 'creative' && value['mode'] !== 'survival') return null;
  if (typeof value['flying'] !== 'boolean' || typeof value['paused'] !== 'boolean') return null;
  return {
    backend: value['backend'],
    mode: value['mode'],
    coords,
    flying: value['flying'],
    paused: value['paused'],
    timeOfDay,
    fps,
  };
}

function parseFpsStats(value: unknown): FpsStats | null {
  if (!isRecord(value)) return null;
  const current = finiteNumber(value['current']);
  const average = finiteNumber(value['average']);
  const minimum = finiteNumber(value['minimum']);
  const maximum = finiteNumber(value['maximum']);
  const onePercentLow = finiteNumber(value['onePercentLow']);
  const sampleCount = finiteNumber(value['sampleCount']);
  if (current === null || average === null || minimum === null) return null;
  if (maximum === null || onePercentLow === null || sampleCount === null) return null;
  return { current, average, minimum, maximum, onePercentLow, sampleCount };
}

function parseFps(value: unknown): FpsHistorySnapshot | null {
  if (!isRecord(value) || !Array.isArray(value['samples'])) return null;
  const samples: number[] = [];
  for (const sample of value['samples']) {
    const parsed = finiteNumber(sample);
    if (parsed === null) return null;
    samples.push(parsed);
  }
  return { samples, stats: value['stats'] === null ? null : parseFpsStats(value['stats']) };
}

function parseWorld(value: unknown): WorldMetrics | null {
  if (!isRecord(value)) return null;
  const world: Record<string, number | null> = {};
  for (const key of Object.keys(EMPTY_WORLD_METRICS)) {
    const field = value[key];
    if (field !== null && finiteNumber(field) === null) return null;
    world[key] = finiteNumber(field);
  }
  return { ...EMPTY_WORLD_METRICS, ...world };
}

/** Validate a persisted payload; anything unrecognised reads as none. */
export function parseLastSessionMetrics(parsed: unknown, expectedVersion: number): LastSessionMetrics | null {
  if (!isRecord(parsed) || parsed['version'] !== expectedVersion) return null;
  if (typeof parsed['capturedAt'] !== 'string') return null;
  const fps = parseFps(parsed['fps']);
  const hud = parseHud(parsed['hud']);
  const world = parseWorld(parsed['world']);
  if (fps === null || hud === null || world === null) return null;
  return { capturedAt: parsed['capturedAt'], fps, hud, world };
}
