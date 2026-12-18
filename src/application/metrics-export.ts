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
import { buildMetricsSnapshot, type MetricsHudInput, type MetricsSnapshot } from './metrics-snapshot';
import { serializeMetricsExport } from './metrics-summary';
import { readWorldMetrics, type WorldMetrics } from './metrics-world-port';
import type { Settings } from './ports';

/**
 * Explicit Export metrics action: build one snapshot, copy its payload
 * to the clipboard and download the identical text. Only ever runs
 * from the button press; nothing is uploaded or sent silently.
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
    copyText: (text: string): Promise<ClipboardCopyResult> => copyTextToClipboard(text, clipboardPorts),
    download: downloadMetricsText,
    now: (): Date => new Date(),
  };
}

export function metricsExportFilename(capturedAt: string): string {
  const stamp = capturedAt.replaceAll(':', '-').slice(0, FILENAME_STAMP_LENGTH);
  return `voxel-sandbox-metrics-${stamp}.txt`;
}

export async function exportMetrics(
  input: MetricsExportInput,
  ports: MetricsExportPorts = browserPorts(undefined),
): Promise<MetricsExportResult> {
  const capturedAt = ports.now().toISOString();
  const snapshot = buildMetricsSnapshot({
    capturedAt,
    environment: await ports.readEnvironment(),
    fps: input.fps,
    hud: input.hud,
    world: ports.readWorld(),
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
