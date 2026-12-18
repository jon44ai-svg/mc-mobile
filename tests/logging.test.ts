import { describe, expect, it } from 'vitest';

import { LOG_RING_CAPACITY, NULL_LOG } from '../src/domain/logging';
import { formatSummary, summarizeLog } from '../src/infrastructure/logging/analyze';
import { summarizeUserAgent } from '../src/infrastructure/logging/browser';
import { decodeLogCode, encodeLogCode, parseLogText } from '../src/infrastructure/logging/codec';
import { EventLog } from '../src/infrastructure/logging/event-log';
import { redactText, redactValue } from '../src/infrastructure/logging/redact';
import { RingBuffer } from '../src/infrastructure/logging/ring-buffer';
import { buildSampleLogExport } from '../src/infrastructure/logging/sample';
import { parseLogExport } from '../src/infrastructure/logging/schema';

describe('RingBuffer', () => {
  it('evicts oldest past capacity and counts drops', () => {
    const ring = new RingBuffer<number>(3);
    for (const n of [1, 2, 3, 4, 5]) ring.push(n);
    expect(ring.toArray()).toEqual([3, 4, 5]);
    expect(ring.size).toBe(3);
    expect(ring.dropped).toBe(2);
    ring.clear();
    expect(ring.toArray()).toEqual([]);
    expect(ring.dropped).toBe(0);
  });

  it('rejects invalid capacity', () => {
    expect(() => new RingBuffer(0)).toThrow(RangeError);
  });
});

describe('EventLog', () => {
  it('stamps seq + relative t, exports a v1 envelope', () => {
    let now = 1_000_000;
    const log = new EventLog({ now: () => now, sessionId: 'test1234' });
    log.record({ kind: 'note', message: 'hello' });
    now += 2500;
    log.record({ kind: 'fps', fps: 60 });
    const envelope = log.exportEnvelope('0.1.0');
    expect(envelope.schema).toBe('voxel-sandbox-log');
    expect(envelope.version).toBe(1);
    expect(envelope.sessionId).toBe('test1234');
    expect(envelope.eventCount).toBe(2);
    expect(envelope.droppedCount).toBe(0);
    expect(envelope.events.map((e) => [e.seq, e.t])).toEqual([
      [0, 0],
      [1, 2500],
    ]);
  });

  it('is bounded at LOG_RING_CAPACITY by default', () => {
    const log = new EventLog({ now: () => 0 });
    for (let i = 0; i < LOG_RING_CAPACITY + 10; i++) log.record({ kind: 'fps', fps: i });
    expect(log.size).toBe(LOG_RING_CAPACITY);
    expect(log.droppedCount).toBe(10);
    expect(log.events()[0]?.seq).toBe(10);
  });

  it('disabled log records nothing; disabling clears held events', () => {
    const log = new EventLog({ now: () => 0 });
    log.record({ kind: 'note', message: 'kept?' });
    expect(log.size).toBe(1);
    log.setEnabled(false);
    expect(log.size).toBe(0);
    log.record({ kind: 'note', message: 'dropped' });
    expect(log.size).toBe(0);
    log.setEnabled(true);
    log.record({ kind: 'note', message: 'back' });
    expect(log.size).toBe(1);
  });

  it('redacts free-text fields on record', () => {
    const log = new EventLog({ now: () => 0 });
    log.record({
      kind: 'error',
      source: 'window',
      message: 'failed for jo@example.com at https://example.com/worlds/secret?token=abc123',
    });
    const event = log.events()[0];
    expect(event?.kind).toBe('error');
    const message = event?.kind === 'error' ? event.message : '';
    expect(message).not.toContain('jo@example.com');
    expect(message).not.toContain('secret');
    expect(message).toContain('https://example.com/<path>');
  });

  it('NULL_LOG is a safe no-op port', () => {
    expect(() => NULL_LOG.record({ kind: 'note', message: 'x' })).not.toThrow();
  });
});

describe('redaction', () => {
  it('strips emails, url paths, tokens, home paths, ips, long blobs', () => {
    const out = redactText(
      'mail a@b.co https://x.dev/p?q=1 Bearer abcdefghij /home/jo/secret 192.168.1.5 ' + 'a'.repeat(48),
    );
    expect(out).not.toContain('a@b.co');
    expect(out).not.toContain('/p?q=1');
    expect(out).not.toContain('abcdefghij');
    expect(out).not.toContain('/home/jo');
    expect(out).not.toContain('192.168.1.5');
    expect(out).not.toContain('a'.repeat(48));
  });

  it('redactValue drops sensitive keys and truncates', () => {
    const out = redactValue({ worldName: 'Jo house', seed: 7, nested: { email: 'a@b.co', ok: 'fine' } }) as Record<
      string,
      unknown
    >;
    expect(out).toEqual({ seed: 7, nested: { ok: 'fine' } });
  });
});

describe('schema validation', () => {
  it('round-trips a sample export', () => {
    const sample = buildSampleLogExport();
    const parsed = parseLogExport(JSON.parse(JSON.stringify(sample)) as unknown);
    expect(parsed.skippedEvents).toBe(0);
    expect(parsed.log.events).toHaveLength(sample.events.length);
  });

  it('rejects wrong schema / version with actionable errors', () => {
    expect(() => parseLogExport({ schema: 'other', version: 1, events: [] })).toThrow(/not a Voxel Sandbox log/);
    expect(() => parseLogExport({ schema: 'voxel-sandbox-log', version: 99, events: [] })).toThrow(/version 99/);
    expect(() => parseLogExport(null)).toThrow(/not a JSON object/);
  });

  it('skips malformed events instead of losing the report', () => {
    const sample = buildSampleLogExport();
    const raw = JSON.parse(JSON.stringify(sample)) as { events: unknown[] };
    raw.events.push({ kind: 'bogus', seq: 999, t: 0 }, 'junk', { kind: 'fps' });
    const parsed = parseLogExport(raw);
    expect(parsed.skippedEvents).toBe(3);
    expect(parsed.log.events).toHaveLength(sample.events.length);
  });
});

describe('export codec', () => {
  it('round-trips through a copy-paste code', async () => {
    const sample = buildSampleLogExport();
    const code = await encodeLogCode(sample);
    expect(code.startsWith('VSLOG1')).toBe(true);
    expect(code).not.toContain('\n');
    const decoded = await decodeLogCode(code);
    expect(decoded.log.sessionId).toBe('sample01');
    expect(decoded.log.events).toHaveLength(sample.events.length);
  });

  it('parseLogText accepts JSON, a bare code, and a code inside chat text', async () => {
    const sample = buildSampleLogExport();
    const code = await encodeLogCode(sample);
    expect((await parseLogText(JSON.stringify(sample))).log.sessionId).toBe('sample01');
    expect((await parseLogText(code)).log.sessionId).toBe('sample01');
    expect((await parseLogText(`hey, place is broken, log: ${code} thanks!`)).log.sessionId).toBe('sample01');
  });
});

describe('analyzer', () => {
  it('flags attempted-but-never-triggered actions and clusters errors', () => {
    const summary = summarizeLog(buildSampleLogExport());
    expect(summary.backend).toBe('webgpu');
    expect(summary.device).toContain('Android / Chrome');
    const place = summary.actions.find((a) => a.action === 'place');
    expect(place).toMatchObject({ attempts: 6, successes: 0, neverTriggered: true });
    expect(place?.failures).toEqual({ 'no-target': 6 });
    const brk = summary.actions.find((a) => a.action === 'break');
    expect(brk).toMatchObject({ attempts: 2, successes: 1, neverTriggered: false });
    expect(summary.errorTotal).toBe(2);
    expect(summary.errors).toHaveLength(1);
    expect(summary.errors[0]?.count).toBe(2);
    expect(summary.fps?.median).toBe(58);
    expect(summary.saves).toEqual({ success: 1, failure: 0 });
    expect(summary.loads).toEqual({ success: 1, fresh: 0, failure: 0 });
  });

  it('formats a human summary with the NEVER TRIGGERED callout', () => {
    const text = formatSummary(summarizeLog(buildSampleLogExport()));
    expect(text).toContain('NEVER TRIGGERED');
    expect(text).toContain('backend: webgpu');
    expect(text).toContain('no-target x6');
  });

  it('handles an empty log without crashing', () => {
    const empty = new EventLog({ now: () => 0, sessionId: 'empty' }).exportEnvelope('0.1.0');
    const summary = summarizeLog(empty);
    expect(summary.eventCount).toBe(0);
    expect(summary.backend).toBeNull();
    expect(formatSummary(summary)).toContain('no actions recorded');
  });
});

describe('summarizeUserAgent', () => {
  it('buckets Android Chrome and desktop Safari', () => {
    expect(
      summarizeUserAgent(
        'Mozilla/5.0 (Linux; Android 15; RMX3741) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36',
      ),
    ).toEqual({ os: 'Android', browser: 'Chrome', isMobile: true });
    expect(
      summarizeUserAgent(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
      ),
    ).toEqual({ os: 'macOS', browser: 'Safari', isMobile: false });
  });
});
