import type { LogExport } from '../../domain/logging';
import type { ActionStats, ErrorCluster, LogSummary } from './analyze-types';


export function formatTimestampMs(t: number): string {
  const s = Math.floor(t / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function summarizeLog(log: LogExport): LogSummary {
  const events = log.events;
  let device: string | null = null;
  let backend: string | null = null;
  const worlds: string[] = [];
  const actionMap = new Map<string, { attempts: number; successes: number; failures: Map<string, number> }>();
  const errorMap = new Map<string, ErrorCluster & { count: number; lastT: number }>();
  let errorTotal = 0;
  const saves = { success: 0, failure: 0 };
  const loads = { success: 0, fresh: 0, failure: 0 };
  const fpsSamples: number[] = [];
  const timeline: string[] = [];

  for (const event of events) {
    switch (event.kind) {
      case 'session-start':
        device = `${event.os} / ${event.browser}${event.mobile ? ' (mobile)' : ''}, ${event.viewportW}x${event.viewportH} @${event.dpr}x, touch=${event.touch}, lang=${event.language}`;
        timeline.push(`[${formatTimestampMs(event.t)}] session start — ${device}`);
        break;
      case 'renderer-ready':
        backend = event.backend;
        timeline.push(`[${formatTimestampMs(event.t)}] renderer ready — backend=${event.backend}`);
        break;
      case 'world-start': {
        const desc = `seed=${event.seed} preset=${event.preset} size=${event.size} mode=${event.mode} loadedFromSave=${event.loadedFromSave}`;
        worlds.push(desc);
        timeline.push(`[${formatTimestampMs(event.t)}] world start — ${desc}`);
        break;
      }
      case 'action': {
        let stats = actionMap.get(event.action);
        if (!stats) {
          stats = { attempts: 0, successes: 0, failures: new Map() };
          actionMap.set(event.action, stats);
        }
        stats.attempts++;
        if (event.outcome === 'success') stats.successes++;
        else if (event.outcome !== 'started') {
          stats.failures.set(event.outcome, (stats.failures.get(event.outcome) ?? 0) + 1);
        }
        break;
      }
      case 'error': {
        errorTotal++;
        const key = `${event.source}\n${event.message}`;
        const existing = errorMap.get(key);
        if (existing) {
          existing.count++;
          existing.lastT = event.t;
        } else {
          errorMap.set(key, {
            source: event.source,
            message: event.message,
            count: 1,
            firstT: event.t,
            lastT: event.t,
          });
        }
        break;
      }
      case 'fps':
        if (Number.isFinite(event.fps)) fpsSamples.push(event.fps);
        break;
      case 'save':
        saves[event.outcome]++;
        if (event.outcome === 'failure') {
          timeline.push(`[${formatTimestampMs(event.t)}] SAVE FAILED${event.detail ? ` — ${event.detail}` : ''}`);
        }
        break;
      case 'load':
        loads[event.outcome]++;
        if (event.outcome === 'failure') {
          timeline.push(`[${formatTimestampMs(event.t)}] LOAD FAILED${event.detail ? ` — ${event.detail}` : ''}`);
        }
        break;
      case 'lifecycle':
        timeline.push(`[${formatTimestampMs(event.t)}] lifecycle: ${event.phase}`);
        break;
      case 'note':
        timeline.push(`[${formatTimestampMs(event.t)}] note: ${event.message}`);
        break;
      default:
        break;
    }
  }

  // Errors join the timeline, merged by time.
  for (const cluster of errorMap.values()) {
    timeline.push(
      `[${formatTimestampMs(cluster.firstT)}] ERROR (${cluster.source}) x${cluster.count}: ${cluster.message}` +
        (cluster.count > 1 ? ` (last at ${formatTimestampMs(cluster.lastT)})` : ''),
    );
  }
  // oxlint-disable-next-line unicorn/no-array-sort -- local scratch array
  timeline.sort((a, b) => a.localeCompare(b));

  const actions: ActionStats[] = [...actionMap.entries()]
    .map(([action, s]) => ({
      action,
      attempts: s.attempts,
      successes: s.successes,
      failures: Object.fromEntries(
        // oxlint-disable-next-line unicorn/no-array-sort -- sorting a fresh array
        [...s.failures.entries()].sort((a, b) => b[1] - a[1]),
      ),
      neverTriggered: s.attempts > 0 && s.successes === 0,
    }))
    // oxlint-disable-next-line unicorn/no-array-sort -- sorting a fresh array
    .sort((a, b) => b.attempts - a.attempts);

  // oxlint-disable-next-line unicorn/no-array-sort -- local scratch array
  fpsSamples.sort((a, b) => a - b);
  const fpsMin = fpsSamples[0];
  const fpsMedian = fpsSamples[Math.floor(fpsSamples.length / 2)];
  const fpsMax = fpsSamples[fpsSamples.length - 1];
  const fps =
    fpsMin === undefined || fpsMedian === undefined || fpsMax === undefined
      ? null
      : { samples: fpsSamples.length, min: fpsMin, median: fpsMedian, max: fpsMax };

  return {
    appVersion: log.appVersion,
    sessionId: log.sessionId,
    sessionStartedAt: log.sessionStartedAt,
    exportedAt: log.exportedAt,
    eventCount: events.length,
    droppedCount: log.droppedCount,
    durationMs: events[events.length - 1]?.t ?? 0,
    device,
    backend,
    worlds,
    actions,
    // oxlint-disable-next-line unicorn/no-array-sort -- sorting a fresh array
    errors: [...errorMap.values()].sort((a, b) => b.count - a.count),
    errorTotal,
    saves,
    loads,
    fps,
    timeline,
  };
}
