import type { ReactNode } from 'react';

import { downloadLogExport } from '../../infrastructure/logging/browser';
import { DeathOverlay } from './death-overlay';
import type { ShellDeps } from './deps';
import { FullscreenButton } from './fullscreen-button';
import { HelpPanel, SettingsPanel } from './screens';
import type { OpenOverlay, Overlay } from './shell-fsm';
import { TOAST_MS, pushToast } from './stores';

export interface GameOverlaysProps {
  readonly deps: ShellDeps;
  readonly worldName: string;
  readonly loading: boolean;
  readonly dead: boolean;
  readonly overlay: Overlay;
  readonly quitArmed: boolean;
  readonly saveFailed: boolean;
  readonly keepInventory: boolean;
  readonly deathCause?: string | null;
  readonly quitLabel: string;
  readonly onOpenOverlay: (overlay: OpenOverlay) => void;
  readonly onCloseOverlay: () => void;
  readonly onRespawn: () => void;
  readonly onSaveNow: () => void;
  readonly onSaveAndQuit: () => void;
}

export function GameOverlays(props: GameOverlaysProps): ReactNode {
  const {
    deps,
    worldName,
    loading,
    dead,
    overlay,
    quitArmed,
    saveFailed,
    keepInventory,
    deathCause,
    quitLabel,
    onOpenOverlay,
    onCloseOverlay,
    onRespawn,
    onSaveNow,
    onSaveAndQuit,
  } = props;
  return (
    <>
      {loading ? (
        <div className="overlay" role="status">
          <div className="panel">
            <h2>Generating world…</h2>
            <p>{worldName}</p>
          </div>
        </div>
      ) : null}

      {dead ? (
        <DeathOverlay
          deathCause={deathCause ?? null}
          keepInventory={keepInventory}
          quitArmed={quitArmed}
          quitLabel={quitLabel}
          onRespawn={onRespawn}
          onSaveAndQuit={onSaveAndQuit}
        />
      ) : null}

      {overlay === 'pause' ? (
        <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="pause-title">
          <div className="panel">
            <h2 id="pause-title">Paused</h2>
            <div className="button-column">
              <button type="button" className="btn btn--primary btn--large" onClick={onCloseOverlay}>
                Resume
              </button>
              <FullscreenButton onUnavailable={(hint) => pushToast(deps.toasts, hint, 'info', TOAST_MS.hint)} />
              <button type="button" className="btn btn--large" onClick={() => onOpenOverlay('settings')}>
                Settings
              </button>
              <button type="button" className="btn btn--large" onClick={() => onOpenOverlay('help')}>
                Help
              </button>
              <button type="button" className="btn btn--large" onClick={onSaveNow}>
                Save now
              </button>
              <button
                type="button"
                className="btn btn--large"
                onClick={() => {
                  downloadLogExport(deps.log);
                  pushToast(deps.toasts, 'Log downloaded — attach it to your bug report', 'success', TOAST_MS.standard);
                }}
              >
                Report bug / export logs
              </button>
              <button type="button" className="btn btn--large" onClick={onSaveAndQuit}>
                {quitLabel}
              </button>
            </div>
            {saveFailed || quitArmed ? (
              <p className="notice" role="alert">
                Saving failed. Quitting now may lose progress since the last successful save.
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {overlay === 'settings' || overlay === 'help' ? (
        <div
          className="overlay overlay--sheet"
          role="dialog"
          aria-modal="true"
          aria-label={overlay === 'settings' ? 'Settings' : 'Help'}
        >
          <div className="panel panel--sheet">
            <div className="sheet__header">
              <h2>{overlay === 'settings' ? 'Settings' : 'Help'}</h2>
              <button type="button" className="btn" onClick={() => onOpenOverlay('pause')}>
                Back
              </button>
              <button type="button" className="btn btn--primary" onClick={onCloseOverlay}>
                Resume game
              </button>
            </div>
            {overlay === 'settings' ? <SettingsPanel /> : <HelpPanel />}
          </div>
        </div>
      ) : null}
    </>
  );
}
