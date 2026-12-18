import { useSelector } from '@tanstack/react-store';
import { useEffect, useState, type ReactNode } from 'react';

import type { StoredLogEvent } from '../../domain/logging';
import { copyLogCode, downloadLogExport } from '../../infrastructure/logging/browser';
import { updateSettings } from '../settings-store';
import { useShell } from './deps';
import { TOAST_MS, pushToast } from './stores';

/**
 * Settings → Diagnostics & bug reports.
 *
 * The log lives in memory on this device only. Nothing is uploaded:
 * "Download logs" / "Copy bug-report code" are the only ways data leaves,
 * both explicit clicks, and the viewer shows exactly what would be sent.
 */

const VIEWER_LIMIT = 50;

function describe(event: StoredLogEvent): string {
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

export function LogPanel(): ReactNode {
  const deps = useShell();
  const diagnosticsEnabled = useSelector(deps.settings, (s) => s.diagnosticsEnabled);
  const [, setTick] = useState(0);
  const [filter, setFilter] = useState('');
  const [showViewer, setShowViewer] = useState(false);

  useEffect(() => deps.log.subscribe(() => setTick((n) => n + 1)), [deps.log]);

  const events = deps.log.events();
  const needle = filter.trim().toLowerCase();
  const visible = (needle ? events.filter((e) => describe(e).toLowerCase().includes(needle)) : events).slice(
    -VIEWER_LIMIT,
  );
  // oxlint-disable-next-line unicorn/no-array-reverse -- slice() copy, newest first for the viewer
  visible.reverse();

  const onCopy = (): void => {
    copyLogCode(deps.log).then(
      () => pushToast(deps.toasts, 'Bug-report code copied — paste it to us', 'success', TOAST_MS.standard),
      () => pushToast(deps.toasts, 'Copy failed — use Download logs instead', 'error', TOAST_MS.standard),
    );
  };

  return (
    <section className="panel" aria-labelledby="settings-diagnostics">
      <h2 id="settings-diagnostics">Diagnostics &amp; bug reports</h2>
      <p className="log-panel__hint">
        The game keeps a local log of actions, errors and performance so bugs can be diagnosed. It stays on this device
        (memory only, last {events.length} events
        {deps.log.droppedCount > 0 ? `, ${deps.log.droppedCount} older dropped` : ''}) and is never uploaded. It only
        leaves if you download or copy it below.
      </p>
      <label className="toggle-row">
        <input
          type="checkbox"
          checked={diagnosticsEnabled}
          onChange={(e) => updateSettings(deps.settings, { diagnosticsEnabled: e.target.checked })}
        />
        <span>Record diagnostic log (turning off clears it)</span>
      </label>
      <div className="button-row">
        <button
          type="button"
          className="btn"
          onClick={() => {
            downloadLogExport(deps.log);
            pushToast(deps.toasts, 'Log downloaded — attach it to your bug report', 'success', TOAST_MS.standard);
          }}
        >
          Report bug: download logs
        </button>
        <button type="button" className="btn" onClick={onCopy}>
          Copy bug-report code
        </button>
        <button
          type="button"
          className="btn btn--danger-ghost"
          onClick={() => {
            deps.log.clear();
            pushToast(deps.toasts, 'Diagnostic log cleared');
          }}
        >
          Clear log
        </button>
        <button type="button" className="btn btn--ghost" onClick={() => setShowViewer((v) => !v)}>
          {showViewer ? 'Hide log viewer' : 'View log'}
        </button>
      </div>
      {showViewer ? (
        <div className="log-panel__viewer">
          <label className="field">
            <span>Filter (e.g. place, error, no-target)</span>
            <input type="text" value={filter} onChange={(e) => setFilter(e.target.value)} />
          </label>
          <ol className="log-panel__list" aria-label={`Last ${visible.length} log events, newest first`}>
            {visible.map((event) => (
              <li key={event.seq}>{describe(event)}</li>
            ))}
          </ol>
          {visible.length === 0 ? <p className="log-panel__hint">No matching events.</p> : null}
        </div>
      ) : null}
    </section>
  );
}
