import { browserMetricsStorage, type MetricsStorage } from '../infrastructure/metrics/metrics-storage';
import { readSharedFpsHistory, type FpsHistorySnapshot } from './fps-history';
import { parseLastSessionMetrics } from './metrics-session-parse';
import { hasWorldMetricsProvider, readWorldMetrics, type WorldMetrics } from './metrics-world-port';
import type { HudState } from './ports';

/**
 * Last-session metrics binding: when a game pauses or exits, its
 * fps/HUD/world readings are persisted on-device so Export metrics
 * from the title-screen Settings reports that session (labelled with
 * when it was captured) instead of the shell's placeholder defaults.
 * Local storage only; the snapshot leaves the device solely through
 * the explicit export action, like the diagnostic log.
 */

export type { MetricsStorage };

export type MetricsHudInput = Pick<HudState, 'backend' | 'mode' | 'coords' | 'flying' | 'paused' | 'timeOfDay' | 'fps'>;

/** Where the game-session readings in an export came from. */
export type MetricsCaptureContext = 'live-game' | 'last-session' | 'no-session';

export interface MetricsCapture {
  readonly context: MetricsCaptureContext;
  /** When the session readings were taken; null for no-session. */
  readonly sessionCapturedAt: string | null;
}

export const LAST_SESSION_METRICS_STORAGE_KEY = 'voxel-sandbox:last-session-metrics';
const LAST_SESSION_METRICS_VERSION = 1;

export interface LastSessionMetrics {
  readonly capturedAt: string;
  readonly fps: FpsHistorySnapshot;
  readonly hud: MetricsHudInput;
  readonly world: WorldMetrics;
}

/** Persist the session snapshot; best-effort, never throws. */
export function saveLastSessionMetrics(
  metrics: LastSessionMetrics,
  storage: MetricsStorage | null = browserMetricsStorage(),
): void {
  if (storage === null) return;
  try {
    storage.setItem(
      LAST_SESSION_METRICS_STORAGE_KEY,
      JSON.stringify({ version: LAST_SESSION_METRICS_VERSION, ...metrics }),
    );
  } catch {
    /* persistence is best-effort; export falls back to honest labelling */
  }
}

/** Read the persisted snapshot; corrupt or legacy payloads read as none. */
export function readLastSessionMetrics(
  storage: MetricsStorage | null = browserMetricsStorage(),
): LastSessionMetrics | null {
  if (storage === null) return null;
  try {
    const text = storage.getItem(LAST_SESSION_METRICS_STORAGE_KEY);
    if (text === null) return null;
    const parsed: unknown = JSON.parse(text);
    return parseLastSessionMetrics(parsed, LAST_SESSION_METRICS_VERSION);
  } catch {
    return null;
  }
}

/** Drop the persisted snapshot (diagnostics opt-out). */
export function clearLastSessionMetrics(storage: MetricsStorage | null = browserMetricsStorage()): void {
  try {
    storage?.removeItem(LAST_SESSION_METRICS_STORAGE_KEY);
  } catch {
    /* best-effort */
  }
}

/** HUD backend placeholders shown before a renderer exists. */
const PLACEHOLDER_BACKENDS: ReadonlySet<string> = new Set(['—', '…', '']);

export function isPlaceholderBackend(backend: string): boolean {
  return PLACEHOLDER_BACKENDS.has(backend);
}

/**
 * Snapshot the mounted game's readings as the last session. Called on
 * pause and exit; a no-op (false) when no game is mounted or the HUD
 * still shows placeholder defaults, so defaults are never persisted
 * as if they were a real session.
 */
export function captureLastSessionMetrics(
  hud: MetricsHudInput | null,
  storage: MetricsStorage | null = browserMetricsStorage(),
  now: () => Date = () => new Date(),
): boolean {
  if (hud === null || !hasWorldMetricsProvider() || isPlaceholderBackend(hud.backend)) return false;
  saveLastSessionMetrics(
    {
      capturedAt: now().toISOString(),
      fps: readSharedFpsHistory(),
      hud: { ...hud, coords: { ...hud.coords } },
      world: readWorldMetrics(),
    },
    storage,
  );
  return true;
}
