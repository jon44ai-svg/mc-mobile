import { describe, expect, it } from 'vitest';

import { formatSummary, summarizeLog } from '../src/infrastructure/logging/analyze';
import { decodeLogCode, encodeLogCode, parseLogText } from '../src/infrastructure/logging/codec';
import { EventLog } from '../src/infrastructure/logging/event-log';
import { buildSampleLogExport } from '../src/infrastructure/logging/sample';
import { parseLogExport } from '../src/infrastructure/logging/schema';

/**
 * Log schema v2 (world-size wave): fps samples carry pos + chunk counts,
 * the parser accepts v1 and v2, and the analyzer reports chunk deficit.
 */

const v1Export = {
  schema: 'voxel-sandbox-log',
  version: 1,
  appVersion: '0.3.1',
  sessionId: 'legacy01',
  sessionStartedAt: '2026-12-18T00:00:00.000Z',
  exportedAt: '2026-12-18T00:05:00.000Z',
  eventCount: 2,
  droppedCount: 0,
  events: [
    { seq: 0, t: 0, kind: 'fps', fps: 60 },
    { seq: 1, t: 5000, kind: 'fps', fps: 55 },
  ],
};

describe('log schema v2', () => {
  it('new exports are v2 and round-trip through codes', async () => {
    const sample = buildSampleLogExport();
    expect(sample.version).toBe(2);
    const decoded = await decodeLogCode(await encodeLogCode(sample));
    expect(decoded.log.version).toBe(2);
    expect(decoded.skippedEvents).toBe(0);
  });

  it('parser accepts v1 exports and preserves their version', async () => {
    const parsed = parseLogExport(JSON.parse(JSON.stringify(v1Export)) as unknown);
    expect(parsed.log.version).toBe(1);
    expect(parsed.log.events).toHaveLength(2);
    const summary = summarizeLog(parsed.log);
    expect(summary.fps?.samples).toBe(2);
    expect(summary.chunks).toBeNull();
    expect((await parseLogText(JSON.stringify(v1Export))).log.version).toBe(1);
  });

  it('parser rejects unsupported versions naming the supported set', () => {
    expect(() => parseLogExport({ ...v1Export, version: 3 })).toThrow(/version 3.*reads v1 and v2/);
    expect(() => parseLogExport({ ...v1Export, version: '2' })).toThrow(/unsupported log schema version/);
  });

  it('malformed v2 fps extras are stripped, the sample is kept', () => {
    const parsed = parseLogExport({
      ...v1Export,
      version: 2,
      events: [
        { seq: 0, t: 0, kind: 'fps', fps: 50, pos: { x: 'east', y: 34, z: 0 }, chunksExpected: 81, chunksRendered: -3 },
        { seq: 1, t: 1000, kind: 'fps', fps: 52, pos: { x: 1, y: 34, z: 2 }, chunksExpected: 81, chunksRendered: 81 },
      ],
    });
    expect(parsed.skippedEvents).toBe(0);
    const [first, second] = parsed.log.events;
    expect(first?.kind === 'fps' && first.pos).toBeUndefined();
    expect(first?.kind === 'fps' && first.chunksRendered).toBeUndefined();
    expect(first?.kind === 'fps' && first.chunksExpected).toBe(81);
    expect(second?.kind === 'fps' && second.pos).toEqual({ x: 1, y: 34, z: 2 });
    // Only the complete sample counts toward deficit stats.
    expect(summarizeLog(parsed.log).chunks).toMatchObject({ samples: 1, deficitSamples: 0, maxDeficit: 0 });
  });

  it('recording rounds pos to whole blocks and clamps chunk counts', () => {
    const log = new EventLog({ now: () => 0, sessionId: 'round01' });
    log.record({ kind: 'fps', fps: 47, pos: { x: 10.6, y: 33.4, z: -2.5 }, chunksExpected: 80.6, chunksRendered: -1 });
    const event = log.events()[0];
    expect(event?.kind === 'fps' && event.pos).toEqual({ x: 11, y: 33, z: -2 });
    expect(event?.kind === 'fps' && event.chunksExpected).toBe(81);
    expect(event?.kind === 'fps' && event.chunksRendered).toBe(0);
  });

  it('analyzer reports chunk deficit with worst sample + timeline entry', () => {
    const summary = summarizeLog(buildSampleLogExport());
    expect(summary.chunks).toMatchObject({ samples: 2, deficitSamples: 1, maxDeficit: 12, meanDeficit: 6 });
    expect(summary.chunks?.worst).toMatchObject({
      pos: { x: 20, y: 35, z: 20 },
      chunksExpected: 81,
      chunksRendered: 69,
      deficit: 12,
    });
    const text = formatSummary(summary);
    expect(text).toContain('chunks:  deficit in 1/2 samples, max 12 missing');
    expect(text).toContain('CHUNK DEFICIT at (20, 35, 20): rendered 69/81 chunks (12 missing)');
  });

  it('fully-rendered sessions report no deficit', () => {
    const log = new EventLog({ now: () => 0, sessionId: 'full01' });
    log.record({ kind: 'fps', fps: 60, pos: { x: 0, y: 34, z: 0 }, chunksExpected: 49, chunksRendered: 49 });
    const summary = summarizeLog(log.exportEnvelope('0.4.0'));
    expect(summary.chunks).toMatchObject({ samples: 1, deficitSamples: 0, maxDeficit: 0, worst: null });
    expect(formatSummary(summary)).toContain('chunks:  all 1 samples fully rendered');
  });
});
