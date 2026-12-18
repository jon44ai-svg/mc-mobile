import { useSelector } from '@tanstack/react-store';
import { useEffect, type ReactNode } from 'react';

import { useShell } from './deps';
import { FullscreenButton } from './fullscreen-button';
import { mostRecentWorld, pushToast, setWorlds } from './stores';

/** Load/refresh the world list into the session store. */
export function useLoadWorlds(): void {
  const deps = useShell();
  useEffect(() => {
    setWorlds(deps.session, deps.worlds.listWorlds());
  }, [deps]);
}

// ------------------------------------------------------------------- Title

export function TitleScreen(): ReactNode {
  const deps = useShell();
  useLoadWorlds();
  const worlds = useSelector(deps.session, (s) => s.worlds);
  const recent = mostRecentWorld(worlds);

  return (
    <main className="screen screen--title">
      <div className="title-card">
        <img className="title-logo-img" src="./icons/logo-512.png" alt="" width={128} height={128} />
        <h1 tabIndex={-1}>Voxel Sandbox</h1>
        <p className="title-tagline">Break, build and explore a procedural voxel world.</p>
        {deps.isStubFactory ? (
          <p className="notice" role="note">
            Shell preview: the game engine is not wired into this build yet.
          </p>
        ) : null}
        <nav className="title-menu" aria-label="Main menu">
          {recent ? (
            <a className="btn btn--primary btn--large" href={`#/game/${recent.id}`}>
              Continue — {recent.name}
            </a>
          ) : null}
          <a className={`btn btn--large${recent ? '' : ' btn--primary'}`} href="#/worlds">
            Play
          </a>
          <a className="btn btn--large" href="#/worlds">
            Worlds{worlds.length > 0 ? ` (${worlds.length})` : ''}
          </a>
          <a className="btn btn--large" href="#/settings">
            Settings
          </a>
          <a className="btn btn--large" href="#/help">
            Help
          </a>
          <FullscreenButton onUnavailable={(hint) => pushToast(deps.toasts, hint, 'info', 6000)} />
        </nav>
        <p className="title-footnote">Creative by default · Survival is opt-in per world</p>
      </div>
    </main>
  );
}

