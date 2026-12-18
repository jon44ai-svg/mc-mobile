import { APP_VERSION } from '../../config/config';
import type { DiagnosticLogPort, LogEventInput } from '../../domain/logging';
import { encodeLogCode } from './codec';
import type { EventLog } from './event-log';

/**
 * Browser adapter: coarse device summary, global error capture, and the two
 * explicit export actions (download / copy). Nothing here transmits data;
 * both exports are direct responses to a user click.
 */

/** Re-exported for existing importers; defined in config from package.json. */
export { APP_VERSION };

export interface DeviceSummary {
  readonly os: string;
  readonly browser: string;
  readonly mobile: boolean;
}

/** Bucket a UA string into coarse os/browser/mobile — never store it raw. */
export function summarizeUserAgent(ua: string): DeviceSummary {
  const os = /Android/i.test(ua)
    ? 'Android'
    : /iPhone|iPad|iPod/i.test(ua)
      ? 'iOS'
      : /Windows/i.test(ua)
        ? 'Windows'
        : /Macintosh|Mac OS/i.test(ua)
          ? 'macOS'
          : /Linux/i.test(ua)
            ? 'Linux'
            : 'unknown';
  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /OPR\/|Opera/i.test(ua)
      ? 'Opera'
      : /Firefox\//i.test(ua)
        ? 'Firefox'
        : /Chrome\/|Chromium\//i.test(ua)
          ? 'Chrome'
          : /Safari\//i.test(ua)
            ? 'Safari'
            : 'unknown';
  return { os, browser, mobile: /Mobi|Android|iPhone|iPad/i.test(ua) };
}

export function sessionStartEvent(): LogEventInput {
  const device = summarizeUserAgent(navigator.userAgent);
  return {
    kind: 'session-start',
    appVersion: APP_VERSION,
    os: device.os,
    browser: device.browser,
    mobile: device.mobile,
    touch: 'ontouchstart' in window || navigator.maxTouchPoints > 0,
    viewportW: window.innerWidth,
    viewportH: window.innerHeight,
    dpr: Math.round(window.devicePixelRatio * 100) / 100,
    language: (navigator.language || 'unknown').split('-')[0] as string,
  };
}

/**
 * Capture window errors + unhandled rejections into the log. Returns a
 * disposer. (main.tsx also toasts these; logging is additive.)
 */
export function installGlobalErrorLogging(log: DiagnosticLogPort, target: Window = window): () => void {
  const onError = (event: ErrorEvent): void => {
    const err: unknown = event.error;
    log.record({
      kind: 'error',
      source: 'window',
      message: err instanceof Error ? `${err.name}: ${err.message}` : String(event.message || 'unknown error'),
      ...(err instanceof Error && err.stack ? { stack: err.stack } : {}),
    });
  };
  const onRejection = (event: PromiseRejectionEvent): void => {
    const reason: unknown = event.reason;
    log.record({
      kind: 'error',
      source: 'unhandledrejection',
      message: reason instanceof Error ? `${reason.name}: ${reason.message}` : String(reason),
      ...(reason instanceof Error && reason.stack ? { stack: reason.stack } : {}),
    });
  };
  target.addEventListener('error', onError);
  target.addEventListener('unhandledrejection', onRejection);
  return () => {
    target.removeEventListener('error', onError);
    target.removeEventListener('unhandledrejection', onRejection);
  };
}

export function logExportFilename(log: EventLog): string {
  const stamp = new Date().toISOString().replaceAll(':', '-').slice(0, 19);
  return `voxel-sandbox-log-${log.sessionId}-${stamp}.json`;
}

/** Explicit user action: download the JSON export. */
export function downloadLogExport(log: EventLog): void {
  const blob = new Blob([JSON.stringify(log.exportEnvelope(APP_VERSION), null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = logExportFilename(log);
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Explicit user action: copy the compact bug-report code. Returns the code. */
export async function copyLogCode(log: EventLog): Promise<string> {
  const code = await encodeLogCode(log.exportEnvelope(APP_VERSION));
  await navigator.clipboard.writeText(code);
  return code;
}
