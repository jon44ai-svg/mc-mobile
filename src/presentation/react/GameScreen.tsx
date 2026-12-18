import { useNavigate } from '@tanstack/react-router';
import { useSelector } from '@tanstack/react-store';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

import type { GameCallbacks, GamePort, WorldMeta } from '../../application/ports';
import { RECIPES, itemDef } from '../../config/items';
import type { GameEvent } from '../../domain/contracts';
import { downloadLogExport } from '../../infrastructure/logging/browser';
import { updateSettings } from '../settings-store';
import { compassLabel, formatCoords, recipeStatus } from './crafting';
import { useShell } from './deps';
import { FullscreenButton } from './fullscreen-button';
import { HelpPanel, SettingsPanel, useLoadWorlds } from './screens';
import { pushToast, setBackend, setFatal, setHud, setPhase, upsertWorld } from './stores';
import { ItemIcon, itemName } from './ui';

/** True on coarse pointers (touch); touch UI hides on fine pointers (mouse). */
function useCoarsePointer(): boolean {
  const [coarse, setCoarse] = useState<boolean>(
    () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches,
  );
  useEffect(() => {
    const query = window.matchMedia('(pointer: coarse)');
    const onChange = (event: MediaQueryListEvent): void => setCoarse(event.matches);
    setCoarse(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return coarse;
}

type Overlay = 'none' | 'pause' | 'inventory' | 'settings' | 'help';

function Vitals({ health, hunger }: { health: number; hunger: number }): ReactNode {
  const hearts = Array.from({ length: 10 }, (_, i) => (health >= (i + 1) * 2 ? '♥' : health >= i * 2 + 1 ? '½' : '♡'));
  const food = Array.from({ length: 10 }, (_, i) => (hunger >= (i + 1) * 2 ? '●' : '○'));
  return (
    <div className="vitals">
      <span
        className="vitals__row vitals__row--health"
        role="meter"
        aria-label="Health"
        aria-valuenow={health}
        aria-valuemin={0}
        aria-valuemax={20}
      >
        <span aria-hidden="true">{hearts.join('')}</span>
        <span className="visually-hidden">{health} of 20</span>
      </span>
      <span
        className="vitals__row vitals__row--hunger"
        role="meter"
        aria-label="Hunger"
        aria-valuenow={hunger}
        aria-valuemin={0}
        aria-valuemax={20}
      >
        <span aria-hidden="true">{food.join('')}</span>
        <span className="visually-hidden">{hunger} of 20</span>
      </span>
    </div>
  );
}

/** Schematic minimap: compass ring + player arrow (HudState carries no terrain). */
function Minimap({ yaw }: { yaw: number }): ReactNode {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const size = canvas.width;
    const center = size / 2;
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = 'rgba(20,32,20,0.72)';
    ctx.beginPath();
    ctx.arc(center, center, center - 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    for (const r of [center * 0.45, center * 0.75]) {
      ctx.beginPath();
      ctx.arc(center, center, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = '#fff';
    ctx.font = `700 ${Math.round(size * 0.2)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('N', center, size * 0.22);
    // Player arrow, rotated by yaw (0 = north = up).
    ctx.save();
    ctx.translate(center, center);
    ctx.rotate(-yaw);
    ctx.fillStyle = '#ffd94d';
    ctx.beginPath();
    ctx.moveTo(0, -center * 0.42);
    ctx.lineTo(center * 0.24, center * 0.3);
    ctx.lineTo(-center * 0.24, center * 0.3);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }, [yaw]);
  return (
    <canvas
      ref={canvasRef}
      className="minimap"
      width={72}
      height={72}
      role="img"
      aria-label={`Minimap, facing ${compassLabel(yaw)}`}
    />
  );
}

export function GameScreen({ worldId }: { worldId: string }): ReactNode {
  const deps = useShell();
  const navigate = useNavigate();
  useLoadWorlds();

  const worlds = useSelector(deps.session, (s) => s.worlds);
  const worldsLoaded = useSelector(deps.session, (s) => s.worldsLoaded);
  const hud = useSelector(deps.hud, (s) => s);
  const settings = useSelector(deps.settings, (s) => s);
  const coarse = useCoarsePointer();

  const meta: WorldMeta | null = worlds.find((w) => w.id === worldId) ?? null;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const layerRef = useRef<HTMLDivElement | null>(null);
  const gameRef = useRef<GamePort | null>(null);
  const [overlay, setOverlay] = useState<Overlay>('none');
  const [loading, setLoading] = useState(true);
  const [assignSlot, setAssignSlot] = useState(0);
  const [quitArmed, setQuitArmed] = useState(false);
  const overlayRef = useRef<Overlay>('none');
  overlayRef.current = overlay;
  const loadingRef = useRef(true);
  loadingRef.current = loading;
  const deadRef = useRef(false);
  deadRef.current = hud.dead;

  const openOverlay = (next: Overlay): void => {
    setOverlay(next);
    if (next !== 'none') {
      gameRef.current?.pause();
      setPhase(deps.session, 'paused', worldId);
    }
  };
  const closeOverlay = (resume = true): void => {
    setOverlay('none');
    if (resume) {
      gameRef.current?.resume();
      // Still loading: start() completion decides the final phase.
      setPhase(deps.session, loadingRef.current ? 'loading' : 'playing', worldId);
    }
  };

  // Mount the imperative game once per world. The factory owns input wiring
  // against the touch layer + legacy HUD button ids (see game-factory.ts).
  useEffect(() => {
    if (!meta) return;
    const canvas = canvasRef.current;
    const layer = layerRef.current;
    if (!canvas || !layer) return;
    let cancelled = false;
    setLoading(true);
    setPhase(deps.session, 'loading', meta.id);

    const callbacks: GameCallbacks = {
      onEvent(event: GameEvent): void {
        switch (event.type) {
          case 'saved':
            pushToast(deps.toasts, 'World saved', 'success', 2000);
            break;
          case 'save-failed':
            pushToast(
              deps.toasts,
              `Could not save world (${event.message}). Progress may be lost — free up storage and save again.`,
              'error',
              8000,
            );
            break;
          case 'crafted': {
            const name = itemDef(event.itemId)?.name ?? event.itemId;
            pushToast(deps.toasts, `Crafted ${event.count} × ${name}`, 'success', 2500);
            break;
          }
          case 'item-gained': {
            const name = itemDef(event.itemId)?.name ?? event.itemId;
            pushToast(deps.toasts, `+${event.count} ${name}`, 'info', 2000);
            break;
          }
          case 'objective':
            pushToast(deps.toasts, `Objective: ${event.text}`, 'success', 5000);
            break;
          case 'died':
            pushToast(deps.toasts, 'You died', 'error', 5000);
            break;
          default:
            break;
        }
      },
      onHud(state): void {
        setHud(deps.hud, state);
        if (state.dead) setPhase(deps.session, 'dead', meta.id);
      },
      onSettingsRestored(restored): void {
        updateSettings(deps.settings, restored);
      },
      onSaveRecovery(info): void {
        pushToast(
          deps.toasts,
          `This world's save could not be loaded (${info.reason}). It was quarantined, not overwritten — ` +
            'export, delete or start fresh from the Worlds screen. Saving is paused until you choose.',
          'error',
          12_000,
        );
      },
      onPauseRequest(): void {
        if (overlayRef.current === 'none') {
          setOverlay('pause');
          gameRef.current?.pause();
          setPhase(deps.session, 'paused', meta.id);
        }
      },
      onReady(backend): void {
        setBackend(deps.session, backend);
      },
      onFatal(error): void {
        setFatal(deps.session, error instanceof Error ? error.message : String(error));
      },
    };

    void (async (): Promise<void> => {
      try {
        const game = await deps.gameFactory({
          canvas,
          layer,
          meta,
          settings: deps.settings.get(),
          callbacks,
          log: deps.log,
        });
        if (cancelled) {
          game.dispose();
          return;
        }
        gameRef.current = game;
        setHud(deps.hud, game.hud);
        await game.start();
        if (cancelled) return;
        setLoading(false);
        // An overlay opened while the lazy game chunk was still loading
        // could not pause a game that did not exist yet; pause now so the
        // simulation does not run behind the overlay. A restored death
        // state likewise must not be overwritten as 'playing'.
        if (overlayRef.current !== 'none') game.pause();
        setPhase(deps.session, game.hud.dead ? 'dead' : overlayRef.current !== 'none' ? 'paused' : 'playing', meta.id);
        const touched: WorldMeta = { ...meta, updatedAt: Date.now() };
        deps.worlds.upsert(touched);
        upsertWorld(deps.session, touched);
      } catch (error) {
        if (!cancelled) {
          setLoading(false);
          setFatal(deps.session, error instanceof Error ? error.message : String(error));
        }
      }
    })();

    return () => {
      cancelled = true;
      gameRef.current?.dispose();
      gameRef.current = null;
      setPhase(deps.session, 'title', null);
    };
    // meta identity changes when updatedAt is touched; key on id only.
  }, [deps, meta?.id]);

  useEffect(() => {
    setQuitArmed(false);
  }, [overlay]);

  // Move focus into modal overlays (keyboard/screen-reader users).
  useEffect(() => {
    if (overlay === 'none' && !hud.dead) return;
    const el = document.querySelector<HTMLElement>('.overlay .btn--primary, .overlay button, .overlay a');
    el?.focus();
  }, [overlay, hud.dead]);

  // Live-apply settings to the running game.
  useEffect(() => {
    const sub = deps.settings.subscribe((next) => gameRef.current?.applySettings(next));
    return () => sub.unsubscribe();
  }, [deps.settings]);

  // Pause when the tab/app is hidden (autosave is the game's job on pause).
  useEffect(() => {
    const onVisibility = (): void => {
      // Even while the game chunk is still loading (no gameRef yet): the
      // pause overlay is recorded now and applied when start() resolves.
      if (document.hidden && overlayRef.current === 'none') {
        setOverlay('pause');
        gameRef.current?.pause();
        void gameRef.current?.saveNow();
        setPhase(deps.session, 'paused', worldId);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [deps.session, worldId]);

  // Shell-level keys: pause / inventory / hotbar select. Game input (WASD,
  // mouse) is the factory's; these never fire while typing in a field.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target;
      if (
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLElement && target.isContentEditable)
      ) {
        return;
      }
      if (deadRef.current) return;
      if (event.code === 'Escape') {
        if (overlayRef.current !== 'none') closeOverlay();
        else openOverlay('pause');
      } else if (event.code === 'KeyE' || event.code === 'KeyI') {
        if (overlayRef.current === 'inventory') closeOverlay();
        else if (overlayRef.current === 'none') openOverlay('inventory');
      } else if (/^Digit[1-9]$/.test(event.code) && overlayRef.current === 'none') {
        gameRef.current?.selectSlot(Number(event.code.slice(5)) - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // openOverlay/closeOverlay are stable enough for this listener's lifetime.
  }, [deps.session, worldId]);

  if (!meta) {
    return (
      <main className="screen">
        <div className="panel">
          <h1 tabIndex={-1}>{worldsLoaded ? 'World not found' : 'Loading…'}</h1>
          {worldsLoaded ? (
            <>
              <p>This world does not exist on this device.</p>
              <a className="btn btn--primary" href="#/worlds">
                Choose a world
              </a>
            </>
          ) : null}
        </div>
      </main>
    );
  }

  const saveAndQuit = async (): Promise<void> => {
    if (quitArmed) {
      void navigate({ to: '/' });
      return;
    }
    const saved = (await gameRef.current?.saveNow()) ?? true;
    if (saved) {
      void navigate({ to: '/' });
    } else {
      // Stay put and turn the quit button into an explicit
      // quit-without-saving confirmation (see pause/death overlays).
      setQuitArmed(true);
    }
  };
  const quitLabel = quitArmed ? 'Quit without saving' : 'Save & quit to title';

  const selectedStack = hud.hotbar[hud.selectedSlot] ?? null;
  const selectedDef = selectedStack ? itemDef(selectedStack.itemId) : undefined;
  const objective = hud.objectives.find((o) => !o.done);
  const crosshairClass = hud.targetName
    ? hud.targetBreakable
      ? 'crosshair crosshair--breakable'
      : 'crosshair crosshair--blocked'
    : 'crosshair';
  const hudStyle = {
    '--btn-scale': String(settings.buttonScale),
    '--btn-opacity': String(settings.buttonOpacity),
  } as CSSProperties;

  return (
    <div className={`game-screen${settings.leftHanded ? ' game-screen--left-handed' : ''}`} style={hudStyle}>
      <canvas id="c" ref={canvasRef} className="game-canvas" role="img" aria-label={`3D view of ${meta.name}`} />
      <div id="touchLayer" ref={layerRef} className="touch-layer" aria-hidden="true" />
      {/* Legacy joystick element: the input adapter positions/shows it. */}
      <div id="joyBase" className="joy-base" aria-hidden="true">
        <div id="joyKnob" className="joy-knob" />
      </div>

      <div className="hud">
        <div className="hud__top">
          <div className="hud__status panel--hud">
            <Minimap yaw={hud.yaw} />
            <div className="hud__coords">
              <span>
                {formatCoords(hud.coords)} · {compassLabel(hud.yaw)}
              </span>
              <span>{meta.name}</span>
              {settings.showFps ? (
                <span>
                  {Math.round(hud.fps)} fps · {hud.backend}
                  {hud.flying ? ' · flying' : ''}
                </span>
              ) : null}
            </div>
          </div>
          {objective ? <p className="hud__objective panel--hud">Objective: {objective.text}</p> : <span />}
          <div className="hud__top-buttons">
            <button
              type="button"
              className="btn btn--hud"
              aria-label="Inventory and crafting"
              onClick={() => openOverlay('inventory')}
            >
              Bag
            </button>
            <button
              type="button"
              className="btn btn--hud"
              aria-label={hud.flying ? 'Stop flying' : 'Toggle fly'}
              aria-pressed={hud.flying}
              onClick={() => gameRef.current?.toggleFly()}
            >
              Fly
            </button>
            <FullscreenButton
              className="btn btn--hud"
              compact
              onUnavailable={(hint) => pushToast(deps.toasts, hint, 'info', 6000)}
            />
            <button type="button" className="btn btn--hud" aria-label="Pause game" onClick={() => openOverlay('pause')}>
              ❚❚
            </button>
          </div>
        </div>

        {hud.saveFailed ? (
          <p className="hud__save-error" role="alert">
            ⚠ Save failed — progress may not persist
          </p>
        ) : null}

        <div className={crosshairClass} aria-hidden="true">
          <span className="crosshair__dot" />
          {hud.crackProgress > 0 ? (
            <span className="crack-bar">
              <span className="crack-bar__fill" style={{ width: `${Math.round(hud.crackProgress * 100)}%` }} />
            </span>
          ) : null}
        </div>

        <div className="hud__bottom">
          {hud.targetName ? (
            <p className="hud__target" aria-live="off">
              {hud.targetName}
              {hud.targetBreakable ? '' : ' (unbreakable)'}
            </p>
          ) : null}
          {hud.mode === 'survival' ? <Vitals health={hud.health} hunger={hud.hunger} /> : null}

          {coarse ? (
            <div className="touch-controls">
              <div className="joystick-zone" aria-hidden="true">
                <span className="joystick-zone__base">
                  <span className="joystick-zone__knob" />
                </span>
                <span className="joystick-zone__label">Move</span>
              </div>
              <div className="action-cluster">
                <button type="button" id="btnPlace" className="ctl ctl--place" aria-label="Place block">
                  PLACE
                </button>
                <button type="button" id="btnBreak" className="ctl ctl--break" aria-label="Break block">
                  BREAK
                </button>
                <button type="button" id="btnJump" className="ctl ctl--jump" aria-label="Jump">
                  JUMP
                </button>
                <button type="button" id="btnDown" className="ctl ctl--down" aria-label="Descend">
                  DOWN
                </button>
              </div>
            </div>
          ) : null}

          <div className="hotbar" role="toolbar" aria-label="Hotbar">
            {hud.hotbar.map((stack, index) => (
              <button
                key={index}
                type="button"
                className={`hotbar__slot${index === hud.selectedSlot ? ' hotbar__slot--selected' : ''}`}
                aria-label={`Slot ${index + 1}: ${itemName(stack)}${stack && stack.count > 1 ? `, ${stack.count}` : ''}`}
                aria-pressed={index === hud.selectedSlot}
                onClick={() => gameRef.current?.selectSlot(index)}
              >
                <ItemIcon stack={stack} />
              </button>
            ))}
          </div>
        </div>
      </div>

      {loading ? (
        <div className="overlay" role="status">
          <div className="panel">
            <h2>Generating world…</h2>
            <p>{meta.name}</p>
          </div>
        </div>
      ) : null}

      {hud.dead ? (
        <div className="overlay overlay--death" role="alertdialog" aria-modal="true" aria-labelledby="death-title">
          <div className="panel">
            <h2 id="death-title">You died</h2>
            <div className="button-column">
              <button type="button" className="btn btn--primary btn--large" onClick={() => gameRef.current?.respawn()}>
                Respawn
              </button>
              <button type="button" className="btn btn--large" onClick={() => void saveAndQuit()}>
                {quitLabel}
              </button>
            </div>
            {quitArmed ? (
              <p className="notice" role="alert">
                Saving failed. Quitting now may lose progress since the last successful save.
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {overlay === 'pause' ? (
        <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="pause-title">
          <div className="panel">
            <h2 id="pause-title">Paused</h2>
            <div className="button-column">
              <button type="button" className="btn btn--primary btn--large" onClick={() => closeOverlay()}>
                Resume
              </button>
              <FullscreenButton onUnavailable={(hint) => pushToast(deps.toasts, hint, 'info', 6000)} />
              <button type="button" className="btn btn--large" onClick={() => setOverlay('settings')}>
                Settings
              </button>
              <button type="button" className="btn btn--large" onClick={() => setOverlay('help')}>
                Help
              </button>
              <button
                type="button"
                className="btn btn--large"
                onClick={() => {
                  void gameRef.current?.saveNow();
                }}
              >
                Save now
              </button>
              <button
                type="button"
                className="btn btn--large"
                onClick={() => {
                  downloadLogExport(deps.log);
                  pushToast(deps.toasts, 'Log downloaded — attach it to your bug report', 'success', 4000);
                }}
              >
                Report bug / export logs
              </button>
              <button type="button" className="btn btn--large" onClick={() => void saveAndQuit()}>
                {quitLabel}
              </button>
            </div>
            {hud.saveFailed || quitArmed ? (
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
              <button type="button" className="btn" onClick={() => setOverlay('pause')}>
                Back
              </button>
              <button type="button" className="btn btn--primary" onClick={() => closeOverlay()}>
                Resume game
              </button>
            </div>
            {overlay === 'settings' ? <SettingsPanel /> : <HelpPanel />}
          </div>
        </div>
      ) : null}

      {overlay === 'inventory' ? (
        <div className="overlay overlay--sheet" role="dialog" aria-modal="true" aria-label="Inventory and crafting">
          <div className="panel panel--sheet">
            <div className="sheet__header">
              <h2>Inventory</h2>
              {selectedDef && selectedDef.food > 0 ? (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    if (gameRef.current?.eatSelected())
                      pushToast(deps.toasts, `Ate ${selectedDef.name}`, 'success', 2000);
                  }}
                >
                  Eat {selectedDef.name}
                </button>
              ) : null}
              <button type="button" className="btn btn--primary" onClick={() => closeOverlay()}>
                Done
              </button>
            </div>

            <p className="notice">Tap an item to assign it to hotbar slot {assignSlot + 1}. Choose the slot first:</p>
            <div className="hotbar hotbar--assign" role="toolbar" aria-label="Choose hotbar slot to assign">
              {hud.hotbar.map((stack, index) => (
                <button
                  key={index}
                  type="button"
                  className={`hotbar__slot${index === assignSlot ? ' hotbar__slot--selected' : ''}`}
                  aria-label={`Assign to slot ${index + 1}: currently ${itemName(stack)}`}
                  aria-pressed={index === assignSlot}
                  onClick={() => setAssignSlot(index)}
                >
                  <ItemIcon stack={stack} />
                </button>
              ))}
            </div>

            <div className="inventory-grid" role="list" aria-label="Inventory items">
              {hud.inventory.map((stack, index) =>
                stack ? (
                  <button
                    key={index}
                    type="button"
                    className="inventory-grid__slot"
                    aria-label={`Assign ${itemName(stack)}${stack.count > 1 ? `, ${stack.count}` : ''} to hotbar slot ${assignSlot + 1}`}
                    onClick={() => {
                      gameRef.current?.assignHotbar(assignSlot, stack.itemId);
                      pushToast(deps.toasts, `${itemName(stack)} → slot ${assignSlot + 1}`, 'success', 2000);
                    }}
                  >
                    <ItemIcon stack={stack} />
                  </button>
                ) : (
                  <span key={index} className="inventory-grid__slot inventory-grid__slot--empty" aria-hidden="true" />
                ),
              )}
            </div>

            <h3>Crafting</h3>
            <ul className="recipe-list">
              {RECIPES.map((recipe) => {
                const status = recipeStatus(recipe, hud.inventory, hud.mode);
                return (
                  <li key={recipe.id} className="recipe">
                    <span className="recipe__output">
                      <span className="item-icon__swatch" style={{ background: status.outputUi }} aria-hidden="true" />
                      <span>
                        {status.outputName} ×{recipe.count}
                        <small>{status.ingredients.map((i) => `${i.name} ${i.have}/${i.need}`).join(' · ')}</small>
                      </span>
                    </span>
                    <button
                      type="button"
                      className="btn btn--primary"
                      disabled={!status.canCraft}
                      aria-label={`Craft ${status.outputName}`}
                      onClick={() => {
                        if (!gameRef.current?.craft(recipe.id)) {
                          pushToast(deps.toasts, `Cannot craft ${status.outputName} yet`, 'error');
                        }
                      }}
                    >
                      Craft
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      ) : null}
    </div>
  );
}
