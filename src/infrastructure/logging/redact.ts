/**
 * Redaction helper: last line of defence before anything is stored/exported.
 * Schema payloads are coarse by construction, but error messages/stacks are
 * free text from the browser and can embed URLs, paths or tokens. Every
 * string field passes through here on record (see EventLog).
 */

const MAX_TEXT = 500;
const MAX_STACK = 1500;

const PATTERNS: readonly (readonly [RegExp, string])[] = [
  // email addresses
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '<email>'],
  // URLs: keep scheme+host (useful for asset/CDN failures), drop path+query
  [/\b(https?:\/\/[^\s/'"<>]+)(?:\/[^\s'"<>]*)?/g, '$1/<path>'],
  // bearer / api-key-ish tokens
  [/\b(?:bearer|token|api[-_]?key|secret|password|passwd|authorization)\b\s*[:=]?\s*\S+/gi, '<redacted>'],
  // long hex / base64 blobs (hashes, ids, keys)
  [/\b[0-9a-f]{32,}\b/gi, '<hex>'],
  [/\b[A-Za-z0-9+/=_-]{40,}\b/g, '<blob>'],
  // home-directory paths (unix + windows)
  [/(?:\/home|\/Users)\/[^/\s'"]+/g, '<home>'],
  [/[A-Za-z]:\\Users\\[^\\\s'"]+/g, '<home>'],
  // IPv4 addresses
  [/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '<ip>'],
];

export function redactText(text: string, maxLength: number = MAX_TEXT): string {
  let out = text;
  for (const [pattern, replacement] of PATTERNS) out = out.replace(pattern, replacement);
  return out.length > maxLength ? `${out.slice(0, maxLength)}…` : out;
}

export function redactStack(stack: string): string {
  return redactText(stack, MAX_STACK);
}

/** Keys whose values never belong in a diagnostic export. */
const SENSITIVE_KEY = /(?:name|email|token|secret|password|passwd|authorization|cookie|user|account|address|phone)/i;

/**
 * Deep-redact an arbitrary value (defence in depth for future payloads):
 * sensitive keys are dropped, strings redacted/truncated, depth bounded.
 */
export function redactValue(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return redactText(value);
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (depth >= 4) return '<deep>';
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redactValue(v, depth + 1));
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY.test(key)) continue;
      out[key] = redactValue(v, depth + 1);
    }
    return out;
  }
  return String(value);
}
