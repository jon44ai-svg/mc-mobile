import type { LogEventInput } from '../../domain/logging';
import { redactStack, redactText } from './redact';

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
    default:
      return event;
  }
}
