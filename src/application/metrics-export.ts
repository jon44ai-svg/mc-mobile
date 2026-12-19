import {
  copyTextToClipboard,
  type ClipboardCopyResult,
  type ClipboardPorts,
} from '../infrastructure/logging/clipboard';
import {
  readBrowserEnvironmentMetrics,
  type BrowserEnvironmentMetrics,
} from '../infrastructure/metrics/browser-environment';
import { downloadMetricsText, type MetricsDownloadSink } from '../infrastructure/metrics/metrics-download';
import type { FpsHistorySnapshot } from './fps-history';
import {
  isPlaceholderBackend,
  readLastSessionMetrics,
  saveLastSessionMetrics,
  type LastSessionMetrics,
  type MetricsCapture,
  type MetricsHudInput,
} from './metrics-session';
import { buildMetricsSnapshot, type MetricsSnapshot } from './metrics-snapshot';
import { serializeMetricsExport } from './metrics-summary';
import {
  EMPTY_WORLD_METRICS,
  hasWorldMetricsProvider,
  readWorldMetrics,
  type WorldMetrics,
} from './metrics-world-port';
import type { Settings } from './ports';

/**
 * Explicit Export metrics action: build one snapshot, copy + download
 * the identical payload; only ever runs from the button press.
 * Session readings resolve live-game first, then the persisted last
 * session (title screen), else null — placeholder defaults never export.
 */

export interface MetricsExportInput {
  readonly fps: FpsHistorySnapshot;
  readonly hud: MetricsHudInput;
  readonly settings: Settings;
}

/** Injectable seams so the action is testable without a browser. */
export interface MetricsExportPorts {
  readonly readEnvironment: () => Promise<BrowserEnvironmentMetrics>;
  readonly readWorld: () => WorldMetrics;
  readonly isGameMounted: () => boolean;
  readonly readLastSession: () => LastSessionMetrics | null;
  readonly saveLastSession: (metrics: LastSessionMetrics) => void;
  readonly copyText: (text: string) => Promise<ClipboardCopyResult>;
  readonly download: MetricsDownloadSink;
  readonly now: () => Date;
}

export interface MetricsExportResult {
  readonly snapshot: MetricsSnapshot;
  readonly payload: string;
  readonly filename: string;
  readonly copyResult: ClipboardCopyResult;
  readonly downloaded: boolean;
}

const FILENAME_STAMP_LENGTH = 19;

function browserPorts(clipboardPorts: ClipboardPorts | undefined): MetricsExportPorts {
  return {
    readEnvironment: readBrowserEnvironmentMetrics,
    readWorld: readWorldMetrics,
    isGameMounted: hasWorldMetricsProvider,
    readLastSession: readLastSessionMetrics,
    saveLastSession: saveLastSessionMetrics,
    copyText: (text: string): Promise<ClipboardCopyResult> => copyTextToClipboard(text, clipboardPorts),
    download: downloadMetricsText,
    now: (): Date => new Date(),
  };
}

export function metricsExportFilename(capturedAt: string): string {
  return `voxel-sandbox-metrics-${capturedAt.replaceAll(':', '-').slice(0, FILENAME_STAMP_LENGTH)}.txt`;
}

interface ResolvedSession {
  readonly capture: MetricsCapture;
  readonly fps: FpsHistorySnapshot;
  readonly hud: MetricsHudInput | null;
  readonly world: WorldMetrics;
}

function resolveSession(input: MetricsExportInput, ports: MetricsExportPorts, capturedAt: string): ResolvedSession {
  if (ports.isGameMounted() && !isPlaceholderBackend(input.hud.backend)) {
    const world = ports.readWorld();
    // Refresh the persisted binding for later title-screen export.
    if (input.settings.diagnosticsEnabled) {
      ports.saveLastSession({ capturedAt, fps: input.fps, hud: input.hud, world });
    }
    return {
      capture: { context: 'live-game', sessionCapturedAt: capturedAt },
      fps: input.fps,
      hud: input.hud,
      world,
    };
  }
  const last = ports.readLastSession();
  if (last !== null) {
    return {
      capture: { context: 'last-session', sessionCapturedAt: last.capturedAt },
      fps: last.fps,
      hud: last.hud,
      world: last.world,
    };
  }
  return {
    capture: { context: 'no-session', sessionCapturedAt: null },
    fps: { samples: [], stats: null },
    hud: null,
    world: EMPTY_WORLD_METRICS,
  };
}

export async function exportMetrics(
  input: MetricsExportInput,
  ports: MetricsExportPorts = browserPorts(undefined),
): Promise<MetricsExportResult> {
  const capturedAt = ports.now().toISOString();
  const session = resolveSession(input, ports, capturedAt);
  const snapshot = buildMetricsSnapshot({
    capturedAt,
    capture: session.capture,
    environment: await ports.readEnvironment(),
    fps: session.fps,
    hud: session.hud,
    world: session.world,
    settings: input.settings,
  });
  const payload = serializeMetricsExport(snapshot);
  const filename = metricsExportFilename(capturedAt);
  let downloaded = true;
  try {
    ports.download(filename, payload);
  } catch {
    downloaded = false;
  }
  let copyResult: ClipboardCopyResult;
  try {
    copyResult = await ports.copyText(payload);
  } catch {
    copyResult = { status: 'failed' };
  }
  return { snapshot, payload, filename, copyResult, downloaded };
}
