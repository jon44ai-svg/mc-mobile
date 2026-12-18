import type { LogExport, StoredLogEvent } from '../../domain/logging';

/**
 * Pure analyzer: turns a user-exported log into the answers we actually
 * need — what failed, what was attempted but never triggered, error
 * clusters, device/backend, fps health and a session timeline.
 * Shared by scripts/analyze-logs.ts and the unit tests; no I/O here.
 */

export interface ActionStats {
  readonly action: string;
  readonly attempts: number;
  readonly successes: number;
  /** outcome → count, excluding 'success'/'started'. */
  readonly failures: Readonly<Record<string, number>>;
  /** True when the action was attempted but never once succeeded. */
  readonly neverTriggered: boolean;
}

export interface ErrorCluster {
  readonly source: string;
  readonly message: string;
  readonly count: number;
  readonly firstT: number;
  readonly lastT: number;
}

export interface LogSummary {
  readonly appVersion: string;
  readonly sessionId: string;
  readonly sessionStartedAt: string;
  readonly exportedAt: string;
  readonly eventCount: number;
  readonly droppedCount: number;
  readonly durationMs: number;
  readonly device: string | null;
  readonly backend: string | null;
  readonly worlds: readonly string[];
  readonly actions: readonly ActionStats[];
  readonly errors: readonly ErrorCluster[];
  readonly errorTotal: number;
  readonly saves: { readonly success: number; readonly failure: number };
  readonly loads: { readonly success: number; readonly fresh: number; readonly failure: number };
  readonly fps: {
    readonly samples: number;
    readonly min: number;
    readonly median: number;
    readonly max: number;
  } | null;
  /** Notable events in order (errors, world starts, lifecycle, failures). */
  readonly timeline: readonly string[];
}

function fmtT(t: number): string {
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
        timeline.push(`[${fmtT(event.t)}] session start — ${device}`);
        break;
      case 'renderer-ready':
        backend = event.backend;
        timeline.push(`[${fmtT(event.t)}] renderer ready — backend=${event.backend}`);
        break;
      case 'world-start': {
        const desc = `seed=${event.seed} preset=${event.preset} size=${event.size} mode=${event.mode} loadedFromSave=${event.loadedFromSave}`;
        worlds.push(desc);
        timeline.push(`[${fmtT(event.t)}] world start — ${desc}`);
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
          timeline.push(`[${fmtT(event.t)}] SAVE FAILED${event.detail ? ` — ${event.detail}` : ''}`);
        }
        break;
      case 'load':
        loads[event.outcome]++;
        if (event.outcome === 'failure') {
          timeline.push(`[${fmtT(event.t)}] LOAD FAILED${event.detail ? ` — ${event.detail}` : ''}`);
        }
        break;
      case 'lifecycle':
        timeline.push(`[${fmtT(event.t)}] lifecycle: ${event.phase}`);
        break;
      case 'note':
        timeline.push(`[${fmtT(event.t)}] note: ${event.message}`);
        break;
      default:
        break;
    }
  }

  // Errors also belong on the timeline, merged by time with the rest.
  for (const cluster of errorMap.values()) {
    timeline.push(
      `[${fmtT(cluster.firstT)}] ERROR (${cluster.source}) x${cluster.count}: ${cluster.message}` +
        (cluster.count > 1 ? ` (last at ${fmtT(cluster.lastT)})` : ''),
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
  const fps =
    fpsSamples.length === 0
      ? null
      : {
          samples: fpsSamples.length,
          min: fpsSamples[0] as number,
          median: fpsSamples[Math.floor(fpsSamples.length / 2)] as number,
          max: fpsSamples[fpsSamples.length - 1] as number,
        };

  return {
    appVersion: log.appVersion,
    sessionId: log.sessionId,
    sessionStartedAt: log.sessionStartedAt,
    exportedAt: log.exportedAt,
    eventCount: events.length,
    droppedCount: log.droppedCount,
    durationMs: events.length === 0 ? 0 : (events[events.length - 1] as StoredLogEvent).t,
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

export function formatSummary(summary: LogSummary): string {
  const lines: string[] = [];
  lines.push('Voxel Sandbox diagnostic log');
  lines.push(
    `  app v${summary.appVersion}  session ${summary.sessionId}  started ${summary.sessionStartedAt}  exported ${summary.exportedAt}`,
  );
  lines.push(
    `  ${summary.eventCount} events over ${fmtT(summary.durationMs)}` +
      (summary.droppedCount > 0 ? `  (WARNING: ${summary.droppedCount} older events were evicted)` : ''),
  );
  lines.push(`  device:  ${summary.device ?? 'unknown (no session-start event)'}`);
  lines.push(`  backend: ${summary.backend ?? 'unknown (renderer never became ready?)'}`);
  for (const world of summary.worlds) lines.push(`  world:   ${world}`);
  lines.push(
    `  saves: ${summary.saves.success} ok / ${summary.saves.failure} failed   loads: ${summary.loads.success} ok / ${summary.loads.fresh} fresh / ${summary.loads.failure} failed`,
  );
  lines.push(
    summary.fps
      ? `  fps:     median ${summary.fps.median} (min ${summary.fps.min}, max ${summary.fps.max}, ${summary.fps.samples} samples)`
      : '  fps:     no samples',
  );

  lines.push('');
  lines.push('Actions (attempts → successes; why the rest did not trigger):');
  if (summary.actions.length === 0) lines.push('  (no actions recorded)');
  for (const action of summary.actions) {
    const failures = Object.entries(action.failures)
      .map(([outcome, count]) => `${outcome} x${count}`)
      .join(', ');
    lines.push(
      `  ${action.action.padEnd(12)} ${action.attempts} attempts, ${action.successes} succeeded` +
        (failures ? ` — ${failures}` : '') +
        (action.neverTriggered ? '  <-- NEVER TRIGGERED' : ''),
    );
  }

  lines.push('');
  lines.push(`Errors: ${summary.errorTotal} total, ${summary.errors.length} distinct`);
  for (const error of summary.errors) {
    lines.push(`  [${error.source}] x${error.count} first ${fmtT(error.firstT)}: ${error.message}`);
  }

  lines.push('');
  lines.push('Timeline (notable events):');
  if (summary.timeline.length === 0) lines.push('  (empty)');
  for (const entry of summary.timeline) lines.push(`  ${entry}`);
  return lines.join('\n');
}
