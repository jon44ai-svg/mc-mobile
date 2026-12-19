import type { LogEventInput } from '../../domain/logging';
import { redactStack, redactText } from './redact';

function chunkCount(value: number | undefined): number | undefined {
  return value !== undefined && Number.isFinite(value) ? Math.max(0, Math.round(value)) : undefined;
}

/** v2 fps extras stay coarse: whole-block position, whole chunk counts. */
function sanitizeFps(event: Extract<LogEventInput, { kind: 'fps' }>): LogEventInput {
  const pos =
    event.pos !== undefined &&
    Number.isFinite(event.pos.x) &&
    Number.isFinite(event.pos.y) &&
    Number.isFinite(event.pos.z)
      ? { x: Math.round(event.pos.x), y: Math.round(event.pos.y), z: Math.round(event.pos.z) }
      : undefined;
  const chunksExpected = chunkCount(event.chunksExpected);
  const chunksRendered = chunkCount(event.chunksRendered);
  return {
    kind: 'fps',
    fps: event.fps,
    ...(pos !== undefined ? { pos } : {}),
    ...(chunksExpected !== undefined ? { chunksExpected } : {}),
    ...(chunksRendered !== undefined ? { chunksRendered } : {}),
  };
}

/** Redact every free-text field before storage; structured fields pass through. */
export function sanitizeLogEvent(event: LogEventInput): LogEventInput {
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
    case 'fps':
      return sanitizeFps(event);
    default:
      return event;
  }
}
