import { describe, expect, it, vi, type Mock } from 'vitest';

import { downloadLogExport } from '../src/infrastructure/logging/browser';
import { copyTextToClipboard, copyTextViaTextarea, type ClipboardPorts } from '../src/infrastructure/logging/clipboard';
import { EventLog } from '../src/infrastructure/logging/event-log';
import { copyLogCode, copyLogExport, serializeLogExport } from '../src/infrastructure/logging/log-export';

function fixedClockLog(): EventLog {
  const log = new EventLog({ now: () => 1_700_000_000_000, sessionId: 'clipboard-test' });
  log.record({ kind: 'note', message: 'place did nothing' });
  log.record({ kind: 'fps', fps: 60 });
  return log;
}

function recordingPorts(overrides: Partial<ClipboardPorts> = {}): {
  ports: ClipboardPorts;
  written: string[];
  execCopied: string[];
} {
  const written: string[] = [];
  const execCopied: string[] = [];
  const ports: ClipboardPorts = {
    writeText: (text: string): Promise<void> => {
      written.push(text);
      return Promise.resolve();
    },
    copyWithExecCommand: (text: string): boolean => {
      execCopied.push(text);
      return true;
    },
    ...overrides,
  };
  return { ports, written, execCopied };
}

describe('log export payload identity', () => {
  it('copies exactly the same payload the download contains', async () => {
    const log = fixedClockLog();
    let downloaded = '';
    downloadLogExport(log, (_filename, contents) => {
      downloaded = contents;
    });
    const { ports, written, execCopied } = recordingPorts();
    const result = await copyLogExport(log, ports);
    expect(result).toEqual({ status: 'copied', method: 'clipboard-api' });
    expect(written).toEqual([downloaded]);
    expect(written[0]).toBe(serializeLogExport(log));
    expect(execCopied).toEqual([]);
    const parsed = JSON.parse(downloaded) as { sessionId: string; eventCount: number };
    expect(parsed.sessionId).toBe('clipboard-test');
    expect(parsed.eventCount).toBe(2);
  });

  it('bug-report code copy is the compact VSLOG form, not the JSON', async () => {
    const { ports, written } = recordingPorts();
    const result = await copyLogCode(fixedClockLog(), ports);
    expect(result).toEqual({ status: 'copied', method: 'clipboard-api' });
    expect(written).toHaveLength(1);
    expect(written[0]?.startsWith('VSLOG1')).toBe(true);
    expect(written[0]).not.toContain('\n');
  });
});

describe('copyTextToClipboard routing', () => {
  it('uses the Clipboard API when it succeeds', async () => {
    const { ports, written, execCopied } = recordingPorts();
    await expect(copyTextToClipboard('hello', ports)).resolves.toEqual({
      status: 'copied',
      method: 'clipboard-api',
    });
    expect(written).toEqual(['hello']);
    expect(execCopied).toEqual([]);
  });

  it('falls back to execCommand when the Clipboard API is absent (file://, WebView)', async () => {
    const { ports, execCopied } = recordingPorts({ writeText: null });
    await expect(copyTextToClipboard('hello', ports)).resolves.toEqual({
      status: 'copied',
      method: 'exec-command',
    });
    expect(execCopied).toEqual(['hello']);
  });

  it('falls back to execCommand when the Clipboard API is denied', async () => {
    const { ports, execCopied } = recordingPorts({
      writeText: () => Promise.reject(new Error('NotAllowedError')),
    });
    await expect(copyTextToClipboard('hello', ports)).resolves.toEqual({
      status: 'copied',
      method: 'exec-command',
    });
    expect(execCopied).toEqual(['hello']);
  });

  it('reports failed (the error-toast path) when both routes fail', async () => {
    const { ports } = recordingPorts({
      writeText: () => Promise.reject(new Error('NotAllowedError')),
      copyWithExecCommand: () => false,
    });
    await expect(copyTextToClipboard('hello', ports)).resolves.toEqual({ status: 'failed' });
  });

  it('reports failed instead of throwing when the fallback throws', async () => {
    const { ports } = recordingPorts({
      writeText: null,
      copyWithExecCommand: () => {
        throw new Error('no document');
      },
    });
    await expect(copyTextToClipboard('hello', ports)).resolves.toEqual({ status: 'failed' });
  });

  it('log copy falls back with the full JSON payload, not a code', async () => {
    const log = fixedClockLog();
    const { ports, execCopied } = recordingPorts({ writeText: null });
    const result = await copyLogExport(log, ports);
    expect(result).toEqual({ status: 'copied', method: 'exec-command' });
    expect(execCopied).toEqual([serializeLogExport(log)]);
  });
});

interface FakeTextarea {
  value: string;
  readOnly: boolean;
  style: Record<string, string>;
  setAttribute: Mock<(name: string, value: string) => void>;
  focus: Mock<() => void>;
  select: Mock<() => void>;
  setSelectionRange: Mock<(start: number, end: number) => void>;
  remove: Mock<() => void>;
}

function fakeDocument(
  execResult: boolean,
  withBody = true,
): {
  doc: Document;
  textarea: FakeTextarea;
  appended: unknown[];
  restoreFocus: Mock<() => void>;
  execCommand: Mock<(command: string) => boolean>;
} {
  const textarea: FakeTextarea = {
    value: '',
    readOnly: false,
    style: {},
    setAttribute: vi.fn<(name: string, value: string) => void>(),
    focus: vi.fn<() => void>(),
    select: vi.fn<() => void>(),
    setSelectionRange: vi.fn<(start: number, end: number) => void>(),
    remove: vi.fn<() => void>(),
  };
  const appended: unknown[] = [];
  const restoreFocus = vi.fn<() => void>();
  const execCommand = vi.fn<(command: string) => boolean>(() => execResult);
  const doc = {
    body: withBody
      ? {
          append: (node: unknown): void => {
            appended.push(node);
          },
        }
      : null,
    activeElement: { focus: restoreFocus },
    createElement: (): FakeTextarea => textarea,
    execCommand,
  } as unknown as Document;
  return { doc, textarea, appended, restoreFocus, execCommand };
}

describe('copyTextViaTextarea', () => {
  it('selects the full text, copies, cleans up, and restores focus', () => {
    const { doc, textarea, appended, restoreFocus, execCommand } = fakeDocument(true);
    expect(copyTextViaTextarea('full payload', doc)).toBe(true);
    expect(textarea.value).toBe('full payload');
    expect(textarea.readOnly).toBe(true);
    expect(appended).toEqual([textarea]);
    expect(textarea.select).toHaveBeenCalledTimes(1);
    expect(textarea.setSelectionRange).toHaveBeenCalledWith(0, 'full payload'.length);
    expect(execCommand).toHaveBeenCalledWith('copy');
    expect(textarea.remove).toHaveBeenCalledTimes(1);
    expect(restoreFocus).toHaveBeenCalledTimes(1);
  });

  it('still cleans up and restores focus when execCommand refuses', () => {
    const { doc, textarea, restoreFocus } = fakeDocument(false);
    expect(copyTextViaTextarea('full payload', doc)).toBe(false);
    expect(textarea.remove).toHaveBeenCalledTimes(1);
    expect(restoreFocus).toHaveBeenCalledTimes(1);
  });

  it('returns false without a body instead of throwing', () => {
    const { doc, textarea } = fakeDocument(true, false);
    expect(copyTextViaTextarea('x', doc)).toBe(false);
    expect(textarea.remove).toHaveBeenCalledTimes(1);
  });
});
