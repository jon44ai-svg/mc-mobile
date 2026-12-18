import { APP_VERSION } from '../../config/config';
import { copyTextToClipboard, type ClipboardCopyResult, type ClipboardPorts } from './clipboard';
import { encodeLogCode } from './codec';
import type { EventLog } from './event-log';

/**
 * Explicit log-export actions. Every path is a user click; nothing is
 * uploaded or sent silently. Download and "Copy logs to clipboard"
 * share `serializeLogExport`, so the copied text is byte-for-byte the
 * downloaded file's contents. The bug-report code is the separate
 * compact single-line form of the same envelope.
 */

const JSON_INDENT_SPACES = 2;

/** The one export payload: pretty-printed JSON envelope. */
export function serializeLogExport(log: EventLog): string {
  return JSON.stringify(log.exportEnvelope(APP_VERSION), null, JSON_INDENT_SPACES);
}

/** Explicit user action: copy the full JSON export to the clipboard. */
export function copyLogExport(log: EventLog, ports?: ClipboardPorts): Promise<ClipboardCopyResult> {
  return copyTextToClipboard(serializeLogExport(log), ports);
}

/** Explicit user action: copy the compact VSLOG bug-report code. */
export async function copyLogCode(log: EventLog, ports?: ClipboardPorts): Promise<ClipboardCopyResult> {
  const code = await encodeLogCode(log.exportEnvelope(APP_VERSION));
  return copyTextToClipboard(code, ports);
}
