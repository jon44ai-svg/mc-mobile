/**
 * Diagnostic log schema v2 + port (pure domain types, no DOM/storage).
 * v2 (world-size wave) enriches fps samples with player position and
 * rendered/expected chunk counts so hole-chunk reports carry the deficit
 * signal; the analyzer still reads v1 exports.
 *
 * Privacy contract (see docs/LOGGING.md and docs/DECISIONS.md 2026-12-18):
 * events live in a bounded in-memory ring buffer on the user's device and
 * leave it ONLY when the user explicitly exports them (download / copy).
 * There is no server, no analytics endpoint and no silent exfiltration.
 * Payloads are coarse by construction: device/browser buckets instead of a
 * raw user-agent string, world seed/preset/size/mode but never the world
 * name, and every free-text field passes the redaction helper on record.
 */

export const LOG_SCHEMA = 'voxel-sandbox-log';
export const LOG_SCHEMA_VERSION = 2;
/** Export versions the analyzer accepts; new exports always write the latest. */
export const SUPPORTED_LOG_SCHEMA_VERSIONS: readonly number[] = [1, LOG_SCHEMA_VERSION];
export type LogSchemaVersion = 1 | 2;
/** Bounded memory: oldest events are evicted (and counted) past this. */
export const LOG_RING_CAPACITY = 2000;

export type LogAction = 'place' | 'break' | 'attack' | 'eat' | 'craft' | 'select-slot' | 'toggle-fly' | 'respawn';

/**
 * Why an attempted action did or did not trigger. This is the core signal
 * for "what fails or doesn't trigger": attempts are logged even when the
 * game silently ignores them today.
 */
export type ActionOutcome =
  | 'success'
  | 'started' // e.g. crack started; completion logs its own success
  | 'no-target' // raycast hit nothing within reach
  | 'blocked' // generic refusal (see detail)
  | 'cooldown'
  | 'empty-hand' // nothing selected in the hotbar slot
  | 'not-placeable' // selected item has no block form
  | 'no-inventory' // survival: selected item not in inventory
  | 'out-of-bounds'
  | 'occupied' // target cell already has a solid block
  | 'player-overlap' // placing would intersect the player body
  | 'unbreakable' // infinite hardness (bedrock-like)
  | 'paused'
  | 'dead'
  | 'wrong-mode' // e.g. fly toggle in survival
  | 'unknown-recipe'
  | 'missing-ingredients'
  | 'not-food'
  | 'full' // vitals already full (eat)
  | 'ignored';

export type LogEventInput =
  | {
      readonly kind: 'session-start';
      readonly appVersion: string;
      /** Coarse buckets, never the raw UA string. */
      readonly os: string;
      readonly browser: string;
      readonly mobile: boolean;
      readonly touch: boolean;
      readonly viewportW: number;
      readonly viewportH: number;
      readonly dpr: number;
      readonly language: string;
    }
  | { readonly kind: 'renderer-ready'; readonly backend: string }
  | {
      readonly kind: 'world-start';
      /** Seed/preset/size/mode only — the world name is user text, omitted. */
      readonly seed: number;
      readonly preset: string;
      readonly size: number;
      readonly mode: string;
      readonly loadedFromSave: boolean;
    }
  | {
      readonly kind: 'action';
      readonly action: LogAction;
      readonly outcome: ActionOutcome;
      /** Input source / item id / block id — short, redacted on record. */
      readonly detail?: string;
    }
  | {
      readonly kind: 'error';
      readonly source: 'window' | 'unhandledrejection' | 'game' | 'gpu' | 'save' | 'load' | 'shell';
      readonly message: string;
      readonly stack?: string;
    }
  | {
      readonly kind: 'fps';
      readonly fps: number;
      /** v2: player block position, rounded to whole blocks on record. */
      readonly pos?: { readonly x: number; readonly y: number; readonly z: number };
      /** v2: chunks the render window should show at this position. */
      readonly chunksExpected?: number;
      /** v2: chunks actually meshed/rendered; deficit = expected - rendered. */
      readonly chunksRendered?: number;
    }
  | { readonly kind: 'save'; readonly outcome: 'success' | 'failure'; readonly detail?: string }
  | {
      readonly kind: 'load';
      readonly outcome: 'success' | 'fresh' | 'failure';
      readonly detail?: string;
    }
  | { readonly kind: 'lifecycle'; readonly phase: 'pause' | 'resume' | 'dispose' | 'hidden' | 'visible' }
  | { readonly kind: 'note'; readonly message: string };

export type LogEventKind = LogEventInput['kind'];

/** An event as stored/exported: input + monotonic seq + ms since session start. */
export type StoredLogEvent = LogEventInput & {
  readonly seq: number;
  readonly t: number;
};

/** Versioned export envelope: what download/copy produce and the analyzer reads. */
export interface LogExport {
  readonly schema: typeof LOG_SCHEMA;
  /** 2 for new exports; 1 when the analyzer parsed a legacy export. */
  readonly version: LogSchemaVersion;
  readonly appVersion: string;
  /** Random per-page-load id; correlates events, identifies nobody. */
  readonly sessionId: string;
  readonly sessionStartedAt: string; // ISO 8601
  readonly exportedAt: string; // ISO 8601
  readonly eventCount: number;
  /** Events evicted from the ring buffer before export (0 = complete). */
  readonly droppedCount: number;
  readonly events: readonly StoredLogEvent[];
}

/**
 * Port the game/shell record through. Implementations must never throw and
 * must be cheap: recording is on input/frame-adjacent paths.
 */
export interface DiagnosticLogPort {
  record(event: LogEventInput): void;
}

/** No-op adapter for tests / logging disabled at composition time. */
export const NULL_LOG: DiagnosticLogPort = Object.freeze({
  record(): void {
    /* intentionally empty */
  },
});
