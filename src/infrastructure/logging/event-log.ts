import {
  LOG_RING_CAPACITY,
  LOG_SCHEMA,
  LOG_SCHEMA_VERSION,
  type DiagnosticLogPort,
  type LogEventInput,
  type LogExport,
  type StoredLogEvent,
} from '../../domain/logging';
import { redactStack, redactText } from './redact';
import { RingBuffer } from './ring-buffer';

/**
 * In-memory diagnostic event log (the DiagnosticLogPort adapter).
 *
 * - Bounded ring buffer, memory only: nothing is persisted to disk and
 *   nothing is transmitted. Export is an explicit user action.
 * - `enabled=false` records nothing; disabling also clears what was held,
 *   so turning diagnostics off is a real opt-out, not just a pause.
 * - record() never throws and does no I/O: it sits on input paths.
 * - Clock/session id are injected for deterministic tests.
 */

export interface EventLogOptions {
  readonly capacity?: number;
  readonly enabled?: boolean;
  /** Wall clock (ms epoch). Defaults to Date.now. */
  readonly now?: () => number;
  readonly sessionId?: string;
}

type Listener = () => void;

function randomSessionId(): string {
  try {
    return globalThis.crypto.randomUUID().slice(0, 8);
  } catch {
    return Math.random().toString(36).slice(2, 10);
  }
}

/** Redact every free-text field before storage; structured fields pass through. */
function sanitize(event: LogEventInput): LogEventInput {
  switch (event.kind) {
    case 'error':
      return {
        ...event,
        message: redactText(event.message),
        ...(event.stack === undefined ? {} : { stack: redactStack(event.stack) }),
      };
    case 'note':
      return { ...event, message: redactText(event.message) };
    case 'action':
    case 'save':
    case 'load':
      return event.detail === undefined ? event : { ...event, detail: redactText(event.detail, 120) };
    default:
      return event;
  }
}

export class EventLog implements DiagnosticLogPort {
  readonly #buffer: RingBuffer<StoredLogEvent>;
  readonly #now: () => number;
  readonly #startedAtMs: number;
  readonly #sessionId: string;
  readonly #listeners = new Set<Listener>();
  #enabled: boolean;
  #seq = 0;

  constructor(options: EventLogOptions = {}) {
    this.#buffer = new RingBuffer(options.capacity ?? LOG_RING_CAPACITY);
    this.#enabled = options.enabled ?? true;
    this.#now = options.now ?? Date.now;
    this.#startedAtMs = this.#now();
    this.#sessionId = options.sessionId ?? randomSessionId();
  }

  get enabled(): boolean {
    return this.#enabled;
  }

  get size(): number {
    return this.#buffer.size;
  }

  get droppedCount(): number {
    return this.#buffer.dropped;
  }

  get sessionId(): string {
    return this.#sessionId;
  }

  /** Turning diagnostics off clears the buffer (real opt-out). */
  setEnabled(enabled: boolean): void {
    if (this.#enabled === enabled) return;
    this.#enabled = enabled;
    if (!enabled) this.#buffer.clear();
    this.#notify();
  }

  record(event: LogEventInput): void {
    if (!this.#enabled) return;
    try {
      const stored: StoredLogEvent = {
        ...sanitize(event),
        seq: this.#seq++,
        t: Math.max(0, Math.round(this.#now() - this.#startedAtMs)),
      };
      this.#buffer.push(stored);
      this.#notify();
    } catch {
      /* diagnostics must never break the game */
    }
  }

  /** Oldest → newest snapshot for the in-app viewer. */
  events(): StoredLogEvent[] {
    return this.#buffer.toArray();
  }

  clear(): void {
    this.#buffer.clear();
    this.#notify();
  }

  /** Subscribe to changes (viewer UI). Returns an unsubscribe function. */
  subscribe(listener: Listener): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  exportEnvelope(appVersion: string): LogExport {
    const events = this.#buffer.toArray();
    return {
      schema: LOG_SCHEMA,
      version: LOG_SCHEMA_VERSION,
      appVersion,
      sessionId: this.#sessionId,
      sessionStartedAt: new Date(this.#startedAtMs).toISOString(),
      exportedAt: new Date(this.#now()).toISOString(),
      eventCount: events.length,
      droppedCount: this.#buffer.dropped,
      events,
    };
  }

  #notify(): void {
    for (const listener of this.#listeners) {
      try {
        listener();
      } catch {
        /* a broken viewer must not break recording */
      }
    }
  }
}
