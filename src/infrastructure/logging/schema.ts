import {
  LOG_SCHEMA,
  LOG_SCHEMA_VERSION,
  type LogEventKind,
  type LogExport,
  type StoredLogEvent,
} from '../../domain/logging';

/**
 * Validation for log exports arriving from users (analyzer side). The
 * envelope is checked strictly — wrong schema/version is a hard error with
 * an actionable message — while individual malformed events are skipped and
 * counted, so one corrupt entry never loses a whole bug report.
 */

const KINDS: ReadonlySet<string> = new Set<LogEventKind>([
  'session-start',
  'renderer-ready',
  'world-start',
  'action',
  'error',
  'fps',
  'save',
  'load',
  'lifecycle',
  'note',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isStoredEvent(value: unknown): value is StoredLogEvent {
  if (!isRecord(value)) return false;
  return (
    typeof value['kind'] === 'string' &&
    KINDS.has(value['kind']) &&
    typeof value['seq'] === 'number' &&
    Number.isFinite(value['seq']) &&
    typeof value['t'] === 'number' &&
    Number.isFinite(value['t'])
  );
}

export interface ParsedLogExport {
  readonly log: LogExport;
  /** Events dropped as malformed during validation. */
  readonly skippedEvents: number;
}

export function parseLogExport(raw: unknown): ParsedLogExport {
  if (!isRecord(raw)) throw new Error('log export is not a JSON object');
  if (raw['schema'] !== LOG_SCHEMA) {
    throw new Error(`not a Voxel Sandbox log export (schema=${JSON.stringify(raw['schema'] ?? null)})`);
  }
  if (raw['version'] !== LOG_SCHEMA_VERSION) {
    throw new Error(
      `unsupported log schema version ${JSON.stringify(raw['version'] ?? null)} (this analyzer reads v${LOG_SCHEMA_VERSION})`,
    );
  }
  if (!Array.isArray(raw['events'])) throw new Error('log export has no events array');

  const events: StoredLogEvent[] = [];
  let skipped = 0;
  for (const event of raw['events']) {
    if (isStoredEvent(event)) events.push(event);
    else skipped++;
  }
  // oxlint-disable-next-line unicorn/no-array-sort -- local scratch array
  events.sort((a, b) => a.seq - b.seq);

  const str = (key: string): string => (typeof raw[key] === 'string' ? raw[key] : 'unknown');
  const num = (key: string, fallback: number): number =>
    typeof raw[key] === 'number' && Number.isFinite(raw[key]) ? raw[key] : fallback;

  return {
    skippedEvents: skipped,
    log: {
      schema: LOG_SCHEMA,
      version: LOG_SCHEMA_VERSION,
      appVersion: str('appVersion'),
      sessionId: str('sessionId'),
      sessionStartedAt: str('sessionStartedAt'),
      exportedAt: str('exportedAt'),
      eventCount: events.length,
      droppedCount: num('droppedCount', 0),
      events,
    },
  };
}
