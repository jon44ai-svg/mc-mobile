import { useNavigate } from '@tanstack/react-router';
import { useSelector } from '@tanstack/react-store';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

import type { GameCallbacks, GamePort, HudState, WorldMeta } from '../../application/ports';
import { itemDef } from '../../config/items';
import type { GameEvent } from '../../domain/contracts';
import { downloadLogExport } from '../../infrastructure/logging/browser';
import { updateSettings } from '../settings-store';
import { bowDraw01, deathRuleText, hudArmorPoints, resolvePanel } from './batch1-model';
import { Batch1PanelOverlay } from './Batch1Panels';
import { compassLabel, formatCoords } from './crafting';
import { useShell } from './deps';
import { FullscreenButton } from './fullscreen-button';
import { stackLabel } from './inventory-model';
import { InventorySheet } from './InventorySheet';
import { HelpPanel, SettingsPanel, useLoadWorlds } from './screens';
import { adaptGamePort } from './game-port';
import { capabilitiesForMode } from './mode-capabilities';
import { canSave, overlayOf, panelVisible, quitArmedOf, type OpenOverlay, type Overlay } from './shell-fsm';
import { dispatchShell, pushToast, setBackend, setFatal, setHud, upsertWorld } from './stores';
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
  const ui = useSelector(deps.session, (s) => s.ui);
  // Narrow HUD selectors: re-render only for fields actually drawn.
  const hudMode = useSelector(deps.hud, (s) => s.mode);
  const selectedSlot = useSelector(deps.hud, (s) => s.selectedSlot);
  const hotbar = useSelector(deps.hud, (s) => s.hotbar);
  const inventory = useSelector(deps.hud, (s) => s.inventory);
  const health = useSelector(deps.hud, (s) => s.health);
  const hunger = useSelector(deps.hud, (s) => s.hunger);
  const fps = useSelector(deps.hud, (s) => s.fps);
  const hudBackend = useSelector(deps.hud, (s) => s.backend);
  const coords = useSelector(deps.hud, (s) => s.coords);
  const yaw = useSelector(deps.hud, (s) => s.yaw);
  const targetName = useSelector(deps.hud, (s) => s.targetName);
  const targetBreakable = useSelector(deps.hud, (s) => s.targetBreakable);
  const crackProgress = useSelector(deps.hud, (s) => s.crackProgress);
  const flying = useSelector(deps.hud, (s) => s.flying);
  const hudDead = useSelector(deps.hud, (s) => s.dead);
  const saveFailed = useSelector(deps.hud, (s) => s.saveFailed);
  const objectives = useSelector(deps.hud, (s) => s.objectives);
  const hudPanel = useSelector(deps.hud, (s) => s.panel);
  const hudArmor = useSelector(deps.hud, (s) => s.armor);
  const hudArmorPointsValue = useSelector(deps.hud, (s) => s.armorPoints);
  const bowDraw = useSelector(deps.hud, (s) => s.bowDraw);
  const hudKeepInventory = useSelector(deps.hud, (s) => s.keepInventory);
  const buttonScale = useSelector(deps.settings, (s) => s.buttonScale);
  const buttonOpacity = useSelector(deps.settings, (s) => s.buttonOpacity);
  const leftHanded = useSelector(deps.settings, (s) => s.leftHanded);
  const showFps = useSelector(deps.settings, (s) => s.showFps);
  const settingsKeepInventory = useSelector(deps.settings, (s) => s.keepInventory);
  const coarse = useCoarsePointer();
  const capabilities = capabilitiesForMode(hudMode);
  const meta: WorldMeta | null = worlds.find((w) => w.id === worldId) ?? null;
  // Snapshot rebuilt for child sheets that take a whole HudState prop;
  // optional fields stay absent (not undefined) per exactOptionalPropertyTypes.
  const hud: HudState = {
    mode: hudMode, selectedSlot, hotbar, inventory, health, hunger, fps,
    backend: hudBackend, coords, yaw, timeOfDay: deps.hud.state.timeOfDay,
    targetName, targetBreakable, crackProgress, flying, paused: ui.kind === 'paused',
    dead: hudDead, saveFailed, objectives,
    ...(hudPanel === undefined ? {} : { panel: hudPanel }),
    ...(hudArmor === undefined ? {} : { armor: hudArmor }),
    ...(hudArmorPointsValue === undefined ? {} : { armorPoints: hudArmorPointsValue }),
    ...(bowDraw === undefined ? {} : { bowDraw }),
    ...(hudKeepInventory === undefined ? {} : { keepInventory: hudKeepInventory }),
  };
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const layerRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const joyBaseRef = useRef<HTMLDivElement | null>(null);
  const joyKnobRef = useRef<HTMLDivElement | null>(null);
  const btnPlaceRef = useRef<HTMLButtonElement | null>(null);
  const btnBreakRef = useRef<HTMLButtonElement | null>(null);
  const btnJumpRef = useRef<HTMLButtonElement | null>(null);
  const btnDownRef = useRef<HTMLButtonElement | null>(null);
  const gameRef = useRef<GamePort | null>(null);
  const overlay: Overlay = overlayOf(ui);
  const loading = ui.kind === 'loading';
  const quitArmed = quitArmedOf(ui);
  const dead = ui.kind === 'dead';
  const overlayRef = useRef<Overlay>('none');
  overlayRef.current = overlay;
  const uiRef = useRef(ui);
  uiRef.current = ui;
  const deadRef = useRef(false);
  deadRef.current = dead;
  const panel = resolvePanel(hud);
  const panelRef = useRef(false);
  panelRef.current = panelVisible(ui) && panel !== null;
  const closePanel = (): void => {
    const close = adaptGamePort(gameRef.current).closePanel;
    if (close !== null) close();
    else pushToast(deps.toasts, 'Not available yet', 'info', 2200);
  };
  const openOverlay = (next: OpenOverlay): void => {
    dispatchShell(deps.session, { type: 'OPEN_OVERLAY', overlay: next });
    gameRef.current?.pause();
  };
  const closeOverlay = (resume = true): void => {
    dispatchShell(deps.session, { type: 'CLOSE_OVERLAY' });
    if (resume && uiRef.current.kind !== 'loading') gameRef.current?.resume();
  };

  // Mount the imperative game once per world. The factory owns input wiring
  // against the touch layer + legacy HUD button ids (see game-factory.ts).
  useEffect(() => {
    if (!meta) return;
    const canvas = canvasRef.current;
    const layer = layerRef.current;
    if (!canvas || !layer) return;
    let cancelled = false;
    dispatchShell(deps.session, { type: 'LOAD_START', worldId: meta.id });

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
          case 'place-blocked': {
            const name = event.itemId ? (itemDef(event.itemId)?.name ?? event.itemId) : null;
            const message =
              event.reason === 'out-of-stock'
                ? `No ${name ?? 'blocks'} left — break blocks to collect more`
                : event.reason === 'no-target'
                  ? 'Aim at a block within reach to place'
                  : event.reason === 'too-close'
                    ? 'Too close to place there — step back'
                    : event.reason === 'blocked'
                      ? 'That space is occupied'
                      : event.reason === 'out-of-bounds'
                        ? "Can't place outside the world"
                        : event.reason === 'not-placeable'
                          ? `${name ?? 'That item'} can't be placed — select a block`
                          : 'Select a block in the hotbar to place';
            pushToast(deps.toasts, message, 'info', 2500);
            break;
          }
          default:
            break;
        }
      },
      onHud(state): void {
        if (cancelled) return;
        setHud(deps.hud, state);
        const panelOpen = resolvePanel(state) !== null;
        if (state.dead) dispatchShell(deps.session, { type: 'HUD_DEAD' });
        else if (uiRef.current.kind === 'dead') dispatchShell(deps.session, { type: 'HUD_ALIVE', panelOpen });
        else dispatchShell(deps.session, { type: panelOpen ? 'PANEL_OPEN' : 'PANEL_CLOSE' });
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
        if (cancelled) return;
        dispatchShell(deps.session, { type: 'PAUSE_REQUEST' });
        gameRef.current?.pause();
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
          controls: {
            joystickBase: joyBaseRef.current,
            joystickKnob: joyKnobRef.current,
            place: btnPlaceRef.current,
            break: btnBreakRef.current,
            jump: btnJumpRef.current,
            down: btnDownRef.current,
          },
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
        // An overlay opened while the lazy game chunk was still loading
        // could not pause a game that did not exist yet; pause now so the
        // simulation does not run behind the overlay. A restored death
        // state likewise must not be overwritten as 'playing'.
        if (overlayRef.current !== 'none') game.pause();
        dispatchShell(deps.session, {
          type: 'LOAD_READY',
          dead: game.hud.dead,
          panelOpen: resolvePanel(game.hud) !== null,
        });
        const touched: WorldMeta = { ...meta, updatedAt: Date.now() };
        deps.worlds.upsert(touched);
        upsertWorld(deps.session, touched);
      } catch (error) {
        if (!cancelled) {
          dispatchShell(deps.session, {
            type: 'LOAD_FAILED',
            message: error instanceof Error ? error.message : String(error),
          });
        }
      }
    })();

    return () => {
      cancelled = true;
      gameRef.current?.dispose();
      gameRef.current = null;
      dispatchShell(deps.session, { type: 'LEAVE' });
    };
    // meta identity changes when updatedAt is touched; key on id only.
  }, [deps, meta?.id]);

  // Move focus into modal overlays (keyboard/screen-reader users).
  useEffect(() => {
    if (overlay === 'none' && !dead && !panel) return;
    const el = rootRef.current?.querySelector<HTMLElement>('.overlay .btn--primary, .overlay button, .overlay a');
    el?.focus();
  }, [overlay, dead, panel !== null]);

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
        dispatchShell(deps.session, { type: 'PAUSE_REQUEST' });
        gameRef.current?.pause();
        // Never save during load: in-memory world may not be the restored
        // save yet, and persisting it would overwrite the real one.
        if (canSave(uiRef.current)) void gameRef.current?.saveNow().catch(() => false);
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
        if (panelRef.current) closePanel();
        else if (overlayRef.current !== 'none') closeOverlay();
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
    const saved = canSave(ui) ? await adaptGamePort(gameRef.current).saveNow().catch(() => false) : true;
    if (saved) {
      void navigate({ to: '/' });
    } else {
      // Stay put and turn the quit button into an explicit
      // quit-without-saving confirmation (see pause/death overlays).
      dispatchShell(deps.session, { type: 'QUIT_ARM' });
    }
  };
  const quitLabel = quitArmed ? 'Quit without saving' : 'Save & quit to title';

  const selectedStack = hotbar[selectedSlot] ?? null;
  const objective = objectives.find((o) => !o.done);
  const crosshairClass = targetName
    ? targetBreakable
      ? 'crosshair crosshair--breakable'
      : 'crosshair crosshair--blocked'
    : 'crosshair';
  const hudStyle = {
    '--btn-scale': String(buttonScale),
    '--btn-opacity': String(buttonOpacity),
  } as CSSProperties;

  return (
    <div ref={rootRef} className={`game-screen${leftHanded ? ' game-screen--left-handed' : ''}`} style={hudStyle}>
      <canvas id="c" ref={canvasRef} className="game-canvas" role="img" aria-label={`3D view of ${meta.name}`} />
      <div id="touchLayer" ref={layerRef} className="touch-layer" aria-hidden="true" />
      {/* Legacy joystick element: the input adapter positions/shows it. */}
      <div id="joyBase" ref={joyBaseRef} className="joy-base" aria-hidden="true">
        <div id="joyKnob" ref={joyKnobRef} className="joy-knob" />
      </div>

      <div className="hud">
        <div className="hud__top">
          <div className="hud__status panel--hud">
            <Minimap yaw={yaw} />
            <div className="hud__coords">
              <span>
                {formatCoords(coords)} · {compassLabel(yaw)}
              </span>
              <span>{meta.name}</span>
              {showFps ? (
                <span>
                  {Math.round(fps)} fps · {hudBackend}
                  {flying ? ' · flying' : ''}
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
            {hudArmor ? (
              <button
                type="button"
                className="btn btn--hud"
                aria-label={`Armor, ${hudArmorPoints(hud)} points`}
                onClick={() => {
                  const open = adaptGamePort(gameRef.current).openArmorPanel;
                  if (open !== null) open();
                  else pushToast(deps.toasts, 'Not available yet', 'info', 2200);
                }}
              >
                Armor
              </button>
            ) : null}
            <button
              type="button"
              className="btn btn--hud"
              aria-label={flying ? 'Stop flying' : 'Toggle fly'}
              aria-pressed={flying}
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

        {saveFailed ? (
          <p className="hud__save-error" role="alert">
            ⚠ Save failed — progress may not persist
          </p>
        ) : null}

        <div className={crosshairClass} aria-hidden="true">
          <span className="crosshair__dot" />
          {bowDraw01(hud) !== null ? (
            <span
              className="bow-draw"
              role="progressbar"
              aria-label="Bow draw"
              aria-valuenow={Math.round((bowDraw01(hud) ?? 0) * 100)}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <span className="bow-draw__fill" style={{ width: `${Math.round((bowDraw01(hud) ?? 0) * 100)}%` }} />
            </span>
          ) : null}
          {crackProgress > 0 ? (
            <span className="crack-bar">
              <span className="crack-bar__fill" style={{ width: `${Math.round(crackProgress * 100)}%` }} />
            </span>
          ) : null}
        </div>

        <div className="hud__bottom">
          {targetName ? (
            <p className="hud__target" aria-live="off">
              {targetName}
              {targetBreakable ? '' : ' (unbreakable)'}
            </p>
          ) : null}
          {hudArmorPoints(hud) > 0 ? (
            <p
              className="hud__armor"
              role="meter"
              aria-label="Armor points"
              aria-valuenow={hudArmorPoints(hud)}
              aria-valuemin={0}
              aria-valuemax={20}
            >
              🛡 {hudArmorPoints(hud)}
            </p>
          ) : null}
          {capabilities.showVitals ? <Vitals health={health} hunger={hunger} /> : null}

          {coarse ? (
            <div className="touch-controls">
              <div className="joystick-zone" aria-hidden="true">
                <span className="joystick-zone__base">
                  <span className="joystick-zone__knob" />
                </span>
                <span className="joystick-zone__label">Move</span>
              </div>
              <div className="action-cluster">
                <button type="button" id="btnPlace" ref={btnPlaceRef} className="ctl ctl--place" aria-label="Place block">
                  PLACE
                </button>
                <button type="button" id="btnBreak" ref={btnBreakRef} className="ctl ctl--break" aria-label="Break block">
                  BREAK
                </button>
                <button type="button" id="btnJump" ref={btnJumpRef} className="ctl ctl--jump" aria-label="Jump">
                  JUMP
                </button>
                <button type="button" id="btnDown" ref={btnDownRef} className="ctl ctl--down" aria-label="Descend">
                  DOWN
                </button>
              </div>
            </div>
          ) : null}

          {selectedStack ? (
            <p className="hud__selected-name" aria-hidden="true">
              {itemName(selectedStack)}
              {selectedStack.count <= 0 ? ' (none left)' : ''}
            </p>
          ) : null}
          <div className="hotbar" role="toolbar" aria-label="Hotbar">
            {hotbar.map((stack, index) => (
              <button
                key={index}
                type="button"
                className={`hotbar__slot${index === selectedSlot ? ' hotbar__slot--selected' : ''}${stack && stack.count === 0 ? ' hotbar__slot--empty-stock' : ''}`}
                aria-label={`Slot ${index + 1}: ${stackLabel(stack)}`}
                aria-pressed={index === selectedSlot}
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

      {dead ? (
        <div className="overlay overlay--death" role="alertdialog" aria-modal="true" aria-labelledby="death-title">
          <div className="panel">
            <h2 id="death-title">You died</h2>
            <p>{deathRuleText(hudKeepInventory ?? settingsKeepInventory)}</p>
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
              <button type="button" className="btn btn--large" onClick={() => openOverlay('settings')}>
                Settings
              </button>
              <button type="button" className="btn btn--large" onClick={() => openOverlay('help')}>
                Help
              </button>
              <button
                type="button"
                className="btn btn--large"
                onClick={() => {
                  if (canSave(ui)) void adaptGamePort(gameRef.current).saveNow().catch(() => false);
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
              <button type="button" className="btn" onClick={() => openOverlay('pause')}>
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
        <InventorySheet
          hud={hud}
          game={() => adaptGamePort(gameRef.current)}
          onClose={() => closeOverlay()}
          toast={(message, kind) => pushToast(deps.toasts, message, kind, 2200)}
        />
      ) : null}

      {panel && panelVisible(ui) ? (
        <Batch1PanelOverlay
          hud={hud}
          game={() => adaptGamePort(gameRef.current)}
          onClose={closePanel}
          toast={(message, kind) => pushToast(deps.toasts, message, kind, 2200)}
        />
      ) : null}
    </div>
  );
}
