import { APP_VERSION } from '../../config/config';
import type { DiagnosticLogPort, LogEventInput } from '../../domain/logging';
import { encodeLogCode } from './codec';
import type { EventLog } from './event-log';

/**
 * Browser seam for diagnostics: coarse device summary, error capture, and
 * explicit export actions. Nothing transmits; exports follow a user click.
 */
export { APP_VERSION };

export interface DeviceSummary {
  readonly os: string;
  readonly browser: string;
  readonly isMobile: boolean;
}

const OS_PATTERNS: readonly (readonly [RegExp, string])[] = [
  [/Android/i, 'Android'],
  [/iPhone|iPad|iPod/i, 'iOS'],
  [/Windows/i, 'Windows'],
  [/Macintosh|Mac OS/i, 'macOS'],
  [/Linux/i, 'Linux'],
];

const BROWSER_PATTERNS: readonly (readonly [RegExp, string])[] = [
  [/Edg\//i, 'Edge'],
  [/OPR\/|Opera/i, 'Opera'],
  [/Firefox\//i, 'Firefox'],
  [/Chrome\/|Chromium\//i, 'Chrome'],
  [/Safari\//i, 'Safari'],
];

function firstMatch(patterns: readonly (readonly [RegExp, string])[], text: string): string {
  return patterns.find(([pattern]) => pattern.test(text))?.[1] ?? 'unknown';
}

/** Bucket a user-agent string into coarse fields; never store it raw. */
export function summarizeUserAgent(userAgent: string): DeviceSummary {
  return {
    os: firstMatch(OS_PATTERNS, userAgent),
    browser: firstMatch(BROWSER_PATTERNS, userAgent),
    isMobile: /Mobi|Android|iPhone|iPad/i.test(userAgent),
  };
}

export interface DeviceEnvironment {
  readonly userAgent: string;
  readonly hasTouch: boolean;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly devicePixelRatio: number;
  readonly language: string;
}

function readDeviceEnvironment(): DeviceEnvironment {
  return {
    userAgent: navigator.userAgent,
    hasTouch: 'ontouchstart' in window || navigator.maxTouchPoints > 0,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    devicePixelRatio: window.devicePixelRatio,
    language: navigator.language,
  };
}

export function sessionStartEvent(env: DeviceEnvironment = readDeviceEnvironment()): LogEventInput {
  const device = summarizeUserAgent(env.userAgent);
  return {
    kind: 'session-start',
    appVersion: APP_VERSION,
    os: device.os,
    browser: device.browser,
    mobile: device.isMobile,
    touch: env.hasTouch,
    viewportW: env.viewportWidth,
    viewportH: env.viewportHeight,
    dpr: Math.round(env.devicePixelRatio * 100) / 100,
    language: (env.language || 'unknown').split('-')[0] ?? 'unknown',
  };
}

function errorFields(reason: unknown, fallback: string): { message: string; stack?: string } {
  if (reason instanceof Error) {
    return { message: `${reason.name}: ${reason.message}`, ...(reason.stack ? { stack: reason.stack } : {}) };
  }
  return { message: fallback };
}

/** Capture window errors + unhandled rejections; returns a disposer. */
export function installGlobalErrorLogging(log: DiagnosticLogPort, target: Window = window): () => void {
  const listeners = new AbortController();
  const { signal } = listeners;
  target.addEventListener(
    'error',
    (event) =>
      log.record({
        kind: 'error',
        source: 'window',
        ...errorFields(event.error, String(event.message || 'unknown error')),
      }),
    { signal },
  );
  target.addEventListener(
    'unhandledrejection',
    (event) =>
      log.record({ kind: 'error', source: 'unhandledrejection', ...errorFields(event.reason, String(event.reason)) }),
    { signal },
  );
  return () => listeners.abort();
}

export function logExportFilename(log: EventLog): string {
  const stamp = new Date().toISOString().replaceAll(':', '-').slice(0, 19);
  return `voxel-sandbox-log-${log.sessionId}-${stamp}.json`;
}

/** Download seam; injectable so export logic is testable without DOM. */
export type DownloadSink = (filename: string, contents: string) => void;

export const downloadTextFile: DownloadSink = (filename, contents) => {
  const url = URL.createObjectURL(new Blob([contents], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

/** Explicit user action: download the JSON export. */
export function downloadLogExport(log: EventLog, download: DownloadSink = downloadTextFile): void {
  download(logExportFilename(log), JSON.stringify(log.exportEnvelope(APP_VERSION), null, 2));
}

/** Explicit user action: copy the compact bug-report code. Returns the code. */
export async function copyLogCode(log: EventLog): Promise<string> {
  const code = await encodeLogCode(log.exportEnvelope(APP_VERSION));
  await navigator.clipboard.writeText(code);
  return code;
}
