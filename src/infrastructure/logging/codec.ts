import type { LogExport } from '../../domain/logging';
import { parseLogExport, type ParsedLogExport } from './schema';

/**
 * Copy-paste bug-report codes: `VSLOG1:<base64url(json)>`, or gzip-compressed
 * `VSLOG1G:<base64url(gzip(json))>` when CompressionStream is available
 * (all modern browsers + bun/node). The analyzer accepts a code, a raw JSON
 * export, or either wrapped in surrounding chat text whitespace.
 */

export const LOG_CODE_PREFIX = 'VSLOG1:';
export const LOG_CODE_GZIP_PREFIX = 'VSLOG1G:';

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

function base64UrlToBytes(text: string): Uint8Array {
  const b64 = text.replaceAll('-', '+').replaceAll('_', '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function pipeThrough(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  void writer.write(bytes as BufferSource);
  void writer.close();
  const chunks: Uint8Array[] = [];
  const reader = stream.readable.getReader();
  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- stream reads are sequential by nature
    const { done, value } = await reader.read();
    if (done) break;
    if (value) chunks.push(value as Uint8Array);
  }
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

export function hasGzip(): boolean {
  return typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';
}

/** Encode an export as a single-line copy-paste code (gzip when available). */
export async function encodeLogCode(log: LogExport): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(log));
  if (hasGzip()) {
    try {
      const gz = await pipeThrough(json, new CompressionStream('gzip'));
      return LOG_CODE_GZIP_PREFIX + bytesToBase64Url(gz);
    } catch {
      /* fall through to plain */
    }
  }
  return LOG_CODE_PREFIX + bytesToBase64Url(json);
}

export function isLogCode(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.startsWith(LOG_CODE_PREFIX) || trimmed.startsWith(LOG_CODE_GZIP_PREFIX);
}

/** Decode a code back into a validated export. Throws with a clear reason. */
export async function decodeLogCode(text: string): Promise<ParsedLogExport> {
  const trimmed = text.trim().replace(/\s+/g, '');
  let jsonBytes: Uint8Array;
  if (trimmed.startsWith(LOG_CODE_GZIP_PREFIX)) {
    if (!hasGzip()) throw new Error('this log code is gzip-compressed but DecompressionStream is unavailable here');
    jsonBytes = await pipeThrough(
      base64UrlToBytes(trimmed.slice(LOG_CODE_GZIP_PREFIX.length)),
      new DecompressionStream('gzip'),
    );
  } else if (trimmed.startsWith(LOG_CODE_PREFIX)) {
    jsonBytes = base64UrlToBytes(trimmed.slice(LOG_CODE_PREFIX.length));
  } else {
    throw new Error(`not a log code (expected ${LOG_CODE_PREFIX}… or ${LOG_CODE_GZIP_PREFIX}…)`);
  }
  return parseLogExport(JSON.parse(new TextDecoder().decode(jsonBytes)) as unknown);
}

/** Accept either a downloaded JSON export or a pasted code. */
export async function parseLogText(text: string): Promise<ParsedLogExport> {
  const trimmed = text.trim();
  if (isLogCode(trimmed)) return decodeLogCode(trimmed);
  // A code pasted inside a chat message: find it.
  const match = /VSLOG1G?:[A-Za-z0-9_-]+/.exec(trimmed);
  if (match && !trimmed.startsWith('{')) return decodeLogCode(match[0]);
  return parseLogExport(JSON.parse(trimmed) as unknown);
}
