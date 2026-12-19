import { formatTimestampMs } from './analyze-summary';
import type { ChunkDeficitStats, LogSummary } from './analyze-types';

const ACTION_NAME_WIDTH = 12;

function chunkDeficitLine(chunks: ChunkDeficitStats): string {
  if (chunks.deficitSamples === 0) return `  chunks:  all ${chunks.samples} samples fully rendered`;
  const worst = chunks.worst
    ? `, worst ${chunks.worst.chunksRendered}/${chunks.worst.chunksExpected} at ${formatTimestampMs(chunks.worst.t)}` +
      (chunks.worst.pos ? ` pos (${chunks.worst.pos.x}, ${chunks.worst.pos.y}, ${chunks.worst.pos.z})` : '')
    : '';
  return (
    `  chunks:  deficit in ${chunks.deficitSamples}/${chunks.samples} samples, ` +
    `max ${chunks.maxDeficit} missing (mean ${chunks.meanDeficit})${worst}`
  );
}

function actionLines(summary: LogSummary): string[] {
  const lines = ['', 'Actions (attempts → successes; why the rest did not trigger):'];
  if (summary.actions.length === 0) lines.push('  (no actions recorded)');
  for (const action of summary.actions) {
    const failures = Object.entries(action.failures)
      .map(([outcome, count]) => `${outcome} x${count}`)
      .join(', ');
    lines.push(
      `  ${action.action.padEnd(ACTION_NAME_WIDTH)} ${action.attempts} attempts, ${action.successes} succeeded` +
        (failures ? ` — ${failures}` : '') +
        (action.neverTriggered ? '  <-- NEVER TRIGGERED' : ''),
    );
  }
  return lines;
}

export function formatSummary(summary: LogSummary): string {
  const lines: string[] = [];
  lines.push('Voxel Sandbox diagnostic log');
  lines.push(
    `  app v${summary.appVersion}  session ${summary.sessionId}  started ${summary.sessionStartedAt}  exported ${summary.exportedAt}`,
  );
  lines.push(
    `  ${summary.eventCount} events over ${formatTimestampMs(summary.durationMs)}` +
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
  if (summary.chunks) lines.push(chunkDeficitLine(summary.chunks));
  lines.push(...actionLines(summary));

  lines.push('');
  lines.push(`Errors: ${summary.errorTotal} total, ${summary.errors.length} distinct`);
  for (const error of summary.errors) {
    lines.push(`  [${error.source}] x${error.count} first ${formatTimestampMs(error.firstT)}: ${error.message}`);
  }

  lines.push('');
  lines.push('Timeline (notable events):');
  if (summary.timeline.length === 0) lines.push('  (empty)');
  for (const entry of summary.timeline) lines.push(`  ${entry}`);
  return lines.join('\n');
}
