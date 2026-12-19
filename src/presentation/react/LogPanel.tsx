import { useSelector } from '@tanstack/react-store';
import { useEffect, useState, type ReactNode } from 'react';

import { readSharedFpsHistory } from '../../application/fps-history';
import { exportMetrics, type MetricsExportResult } from '../../application/metrics-export';
import { clearLastSessionMetrics } from '../../application/metrics-session';
import { formatMetricsExportMessage } from '../../application/metrics-summary';
import { downloadLogExport } from '../../infrastructure/logging/browser';
import type { ClipboardCopyResult } from '../../infrastructure/logging/clipboard';
import { copyLogCode, copyLogExport } from '../../infrastructure/logging/log-export';
import { updateSettings } from '../settings-store';
import { useShell } from './deps';
import { describeLogEvent } from './log-event-describe';
import { TOAST_MS, pushToast } from './stores';

/**
 * Settings → Diagnostics & bug reports. The log is memory-only on this
 * device; download/copy below are the only ways it leaves, by click.
 * Export metrics likewise only runs on its button press.
 */

const VIEWER_LIMIT = 50;

interface PanelButton {
  readonly label: string;
  readonly className: string;
  readonly onClick: () => void;
}

function panelButton(label: string, onClick: () => void, className = 'btn'): PanelButton {
  return { label, className, onClick };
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
  const visible = (needle ? events.filter((e) => describeLogEvent(e).toLowerCase().includes(needle)) : events).slice(
    -VIEWER_LIMIT,
  );
  // oxlint-disable-next-line unicorn/no-array-reverse -- slice() copy, newest first for the viewer
  visible.reverse();

  const reportCopyResult = (result: ClipboardCopyResult, successMessage: string): void => {
    const copied = result.status === 'copied';
    pushToast(
      deps.toasts,
      copied ? successMessage : 'Copy failed — use Download logs instead',
      copied ? 'success' : 'error',
      TOAST_MS.standard,
    );
  };

  const onCopy = (copy: () => Promise<ClipboardCopyResult>, successMessage: string): void => {
    copy().then(
      (result) => reportCopyResult(result, successMessage),
      () => reportCopyResult({ status: 'failed' }, successMessage),
    );
  };

  const reportMetricsResult = (result: MetricsExportResult): void => {
    const copied = result.copyResult.status === 'copied';
    const context = result.snapshot.capture.context;
    const message = formatMetricsExportMessage({ copied, downloaded: result.downloaded, context });
    pushToast(deps.toasts, message, copied || result.downloaded ? 'success' : 'error', TOAST_MS.standard);
  };

  const onExportMetrics = (): void => {
    const input = { fps: readSharedFpsHistory(), hud: deps.hud.get(), settings: deps.settings.get() };
    exportMetrics(input).then(reportMetricsResult, () =>
      pushToast(deps.toasts, 'Metrics export failed', 'error', TOAST_MS.standard),
    );
  };

  const buttons: readonly PanelButton[] = [
    panelButton('Report bug: download logs', () => {
      downloadLogExport(deps.log);
      pushToast(deps.toasts, 'Log downloaded — attach it to your bug report', 'success', TOAST_MS.standard);
    }),
    panelButton('Copy logs to clipboard', () =>
      onCopy(() => copyLogExport(deps.log), 'Logs copied to clipboard — paste them to us'),
    ),
    panelButton('Copy bug-report code (compact)', () =>
      onCopy(() => copyLogCode(deps.log), 'Bug-report code copied — paste it to us'),
    ),
    panelButton('Export metrics (copy + download)', onExportMetrics),
    panelButton(
      'Clear log',
      () => {
        deps.log.clear();
        pushToast(deps.toasts, 'Diagnostic log cleared');
      },
      'btn btn--danger-ghost',
    ),
    panelButton(showViewer ? 'Hide log viewer' : 'View log', () => setShowViewer((v) => !v), 'btn btn--ghost'),
  ];

  return (
    <section className="panel" aria-labelledby="settings-diagnostics">
      <h2 id="settings-diagnostics">Diagnostics &amp; bug reports</h2>
      <p className="log-panel__hint">
        The game keeps a local log of actions, errors and performance so bugs can be diagnosed. It stays on this device
        (memory only, last {events.length} events
        {deps.log.droppedCount > 0 ? `, ${deps.log.droppedCount} older dropped` : ''}) and is never uploaded. It only
        leaves if you download or copy it below. Export metrics copies + downloads a memory/GPU/CPU/FPS snapshot
        likewise — live game when running, otherwise your last game session (labelled).
      </p>
      <label className="toggle-row">
        <input
          type="checkbox"
          checked={diagnosticsEnabled}
          onChange={(e) => {
            if (!e.target.checked) clearLastSessionMetrics();
            updateSettings(deps.settings, { diagnosticsEnabled: e.target.checked });
          }}
        />
        <span>Record diagnostic log (turning off clears it)</span>
      </label>
      <div className="button-row">
        {buttons.map((button) => (
          <button key={button.label} type="button" className={button.className} onClick={button.onClick}>
            {button.label}
          </button>
        ))}
      </div>
      {showViewer ? (
        <div className="log-panel__viewer">
          <label className="field">
            <span>Filter (e.g. place, error, no-target)</span>
            <input type="text" value={filter} onChange={(e) => setFilter(e.target.value)} />
          </label>
          <ol className="log-panel__list" aria-label={`Last ${visible.length} log events, newest first`}>
            {visible.map((event) => (
              <li key={event.seq}>{describeLogEvent(event)}</li>
            ))}
          </ol>
          {visible.length === 0 ? <p className="log-panel__hint">No matching events.</p> : null}
        </div>
      ) : null}
    </section>
  );
}
