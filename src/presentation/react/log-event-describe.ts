import type { StoredLogEvent } from '../../domain/logging';

/** One-line rendering of a stored log event for the settings viewer. */

export function describeLogEvent(event: StoredLogEvent): string {
  const t = `${String(Math.floor(event.t / 60000)).padStart(2, '0')}:${String(Math.floor(event.t / 1000) % 60).padStart(2, '0')}`;
  switch (event.kind) {
    case 'action':
      return `[${t}] ${event.action} → ${event.outcome}${event.detail ? ` (${event.detail})` : ''}`;
    case 'error':
      return `[${t}] ERROR ${event.source}: ${event.message}`;
    case 'fps':
      return `[${t}] fps ${event.fps}`;
    case 'save':
    case 'load':
      return `[${t}] ${event.kind} ${event.outcome}${event.detail ? ` (${event.detail})` : ''}`;
    case 'world-start':
      return `[${t}] world seed=${event.seed} ${event.preset} size=${event.size} ${event.mode}`;
    case 'renderer-ready':
      return `[${t}] renderer ${event.backend}`;
    case 'session-start':
      return `[${t}] session ${event.os}/${event.browser} ${event.viewportW}x${event.viewportH}`;
    case 'lifecycle':
      return `[${t}] ${event.phase}`;
    case 'note':
      return `[${t}] ${event.message}`;
  }
}
