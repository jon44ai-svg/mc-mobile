import type { ReactNode } from 'react';

import { deathRuleText } from './batch1-model';
import { DeathCauseLine } from './health-hud';

export function DeathOverlay(props: {
  readonly deathCause: string | null;
  readonly keepInventory: boolean;
  readonly quitArmed: boolean;
  readonly quitLabel: string;
  readonly onRespawn: () => void;
  readonly onSaveAndQuit: () => void;
}): ReactNode {
  return (
    <div className="overlay overlay--death" role="alertdialog" aria-modal="true" aria-labelledby="death-title">
      <div className="panel">
        <h2 id="death-title">You died</h2>
        <DeathCauseLine cause={props.deathCause} />
        <p>{deathRuleText(props.keepInventory)}</p>
        <div className="button-column">
          <button type="button" className="btn btn--primary btn--large" onClick={props.onRespawn}>
            Respawn
          </button>
          <button type="button" className="btn btn--large" onClick={props.onSaveAndQuit}>
            {props.quitLabel}
          </button>
        </div>
        {props.quitArmed ? (
          <p className="notice" role="alert">
            Saving failed. Quitting now may lose progress since the last successful save.
          </p>
        ) : null}
      </div>
    </div>
  );
}
