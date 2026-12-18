import { APP_VERSION } from '../../config/config';
import type { LogExport } from '../../domain/logging';
import { EventLog } from './event-log';

/**
 * Synthetic session used by `bun run logs:analyze -- --sample`, the tests,
 * and docs/LOGGING.md. It deliberately contains the failure shape we most
 * want to catch: place attempts that never trigger (no-target), plus a
 * repeated runtime error. Deterministic clock → stable fixture.
 */
export function buildSampleLogExport(appVersion = APP_VERSION): LogExport {
  let now = Date.parse('2026-12-18T01:30:00+02:00');
  const log = new EventLog({ now: () => now, sessionId: 'sample01' });
  const at = (seconds: number): void => {
    now += seconds * 1000;
  };

  log.record({
    kind: 'session-start',
    appVersion,
    os: 'Android',
    browser: 'Chrome',
    mobile: true,
    touch: true,
    viewportW: 412,
    viewportH: 915,
    dpr: 2.6,
    language: 'en',
  });
  at(1);
  log.record({ kind: 'load', outcome: 'success' });
  log.record({
    kind: 'world-start',
    seed: 424242,
    preset: 'normal',
    size: 48,
    mode: 'creative',
    loadedFromSave: true,
  });
  log.record({ kind: 'renderer-ready', backend: 'webgpu' });
  at(4);
  log.record({ kind: 'fps', fps: 58 });
  // The bug shape: user taps Place repeatedly, nothing ever places.
  for (let i = 0; i < 6; i++) {
    at(1);
    log.record({ kind: 'action', action: 'place', outcome: 'no-target', detail: 'touch block:grass' });
  }
  at(2);
  log.record({ kind: 'action', action: 'break', outcome: 'started', detail: 'touch' });
  log.record({ kind: 'action', action: 'break', outcome: 'success', detail: 'block:grass' });
  at(3);
  log.record({ kind: 'fps', fps: 41 });
  log.record({
    kind: 'error',
    source: 'window',
    message: 'TypeError: Cannot read properties of undefined (reading "set")',
  });
  at(5);
  log.record({
    kind: 'error',
    source: 'window',
    message: 'TypeError: Cannot read properties of undefined (reading "set")',
  });
  at(2);
  log.record({ kind: 'save', outcome: 'success' });
  log.record({ kind: 'lifecycle', phase: 'pause' });
  return log.exportEnvelope(appVersion);
}
