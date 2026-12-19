import {
  LOG_SCHEMA,
  LOG_SCHEMA_VERSION,
  SUPPORTED_LOG_SCHEMA_VERSIONS,
  type LogEventKind,
  type LogExport,
  type LogSchemaVersion,
  type StoredLogEvent,
} from '../../domain/logging';

/**
 * Validation for log exports arriving from users (analyzer side). The
 * envelope is checked strictly — wrong schema/version is a hard error with
 * an actionable message — while individual malformed events are skipped and
 * counted, so one corrupt entry never loses a whole bug report. Schema v1
 * and v2 both parse; v2 only adds optional fps fields, so a v1 export is a
 * valid subset and a v2 export with malformed fps extras keeps the event
 * with the bad fields stripped.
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

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isStoredEvent(value: unknown): value is StoredLogEvent {
  if (!isRecord(value)) return false;
  return (
    typeof value['kind'] === 'string' &&
    KINDS.has(value['kind']) &&
    isFiniteNumber(value['seq']) &&
    isFiniteNumber(value['t'])
  );
}

/** Strip malformed v2 fps extras; the sample itself stays usable. */
function normalizeEvent(event: StoredLogEvent): StoredLogEvent {
  if (event.kind !== 'fps') return event;
  const raw: Record<string, unknown> = { ...event };
  const pos = raw['pos'];
  const validPos =
    isRecord(pos) && isFiniteNumber(pos['x']) && isFiniteNumber(pos['y']) && isFiniteNumber(pos['z'])
      ? { x: pos['x'], y: pos['y'], z: pos['z'] }
      : undefined;
  const count = (key: string): number | undefined => (isFiniteNumber(raw[key]) && raw[key] >= 0 ? raw[key] : undefined);
  const chunksExpected = count('chunksExpected');
  const chunksRendered = count('chunksRendered');
  return {
    kind: 'fps',
    fps: event.fps,
    seq: event.seq,
    t: event.t,
    ...(validPos !== undefined ? { pos: validPos } : {}),
    ...(chunksExpected !== undefined ? { chunksExpected } : {}),
    ...(chunksRendered !== undefined ? { chunksRendered } : {}),
  };
}

function supportedVersion(value: unknown): LogSchemaVersion | null {
  return value === 1 || value === LOG_SCHEMA_VERSION ? value : null;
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
  const version = supportedVersion(raw['version']);
  if (version === null) {
    throw new Error(
      `unsupported log schema version ${JSON.stringify(raw['version'] ?? null)} ` +
        `(this analyzer reads v${SUPPORTED_LOG_SCHEMA_VERSIONS.join(' and v')})`,
    );
  }
  if (!Array.isArray(raw['events'])) throw new Error('log export has no events array');

  const events: StoredLogEvent[] = [];
  let skipped = 0;
  for (const event of raw['events']) {
    if (isStoredEvent(event)) events.push(normalizeEvent(event));
    else skipped++;
  }
  // oxlint-disable-next-line unicorn/no-array-sort -- local scratch array
  events.sort((a, b) => a.seq - b.seq);

  const str = (key: string): string => (typeof raw[key] === 'string' ? raw[key] : 'unknown');
  const num = (key: string, fallback: number): number => (isFiniteNumber(raw[key]) ? raw[key] : fallback);

  return {
    skippedEvents: skipped,
    log: {
      schema: LOG_SCHEMA,
      version,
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
