import { useNavigate } from '@tanstack/react-router';
import { useSelector } from '@tanstack/react-store';
import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';

import type { GamePort, HudState, WorldMeta } from '../../application/ports';
import { gameModePolicy } from '../../config/game-mode';
import { bowDraw01, hudArmorPoints, resolvePanel } from './batch1-model';
import { Batch1PanelOverlay } from './Batch1Panels';
import { compassLabel } from './compass';
import { formatCoords } from './crafting';
import { useShell } from './deps';
import { FpsGraph } from './fps-graph';
import { FullscreenButton } from './fullscreen-button';
import { createGameCallbacks } from './game-callbacks';
import { HealthOverlays, Minimap, Vitals, useCoarsePointer, useToastBelowHudTop } from './game-hud-widgets';
import { GameOverlays } from './game-overlays';
import { adaptGamePort } from './game-port';
import { hotbarShortLabel, stockedStack } from './hotbar-slot-model';
import { stackLabel } from './inventory-model';
import { InventorySheet } from './InventorySheet';
import { useLoadWorlds } from './screens';
import { canSave, overlayOf, panelVisible, quitArmedOf, type OpenOverlay, type Overlay } from './shell-fsm';
import { dispatchShell, TOAST_MS, pushToast, setHud, upsertWorld } from './stores';
import { ItemIcon, itemName } from './ui';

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
  const hudLastDamage = useSelector(deps.hud, (s) => s.lastDamage);
  const hudDeathCause = useSelector(deps.hud, (s) => s.deathCause);
  const hudMobHealth = useSelector(deps.hud, (s) => s.mobHealth);
  const hudMaxHealth = useSelector(deps.hud, (s) => s.maxHealth);
  const hudMaxHunger = useSelector(deps.hud, (s) => s.maxHunger);
  const buttonScale = useSelector(deps.settings, (s) => s.buttonScale);
  const buttonOpacity = useSelector(deps.settings, (s) => s.buttonOpacity);
  const leftHanded = useSelector(deps.settings, (s) => s.leftHanded);
  const showFps = useSelector(deps.settings, (s) => s.showFps);
  const settingsKeepInventory = useSelector(deps.settings, (s) => s.keepInventory);
  const coarse = useCoarsePointer();
  const capabilities = gameModePolicy(hudMode);
  const meta: WorldMeta | null = worlds.find((w) => w.id === worldId) ?? null;
  // Snapshot rebuilt for child sheets that take a whole HudState prop;
  // armor fields stay absent (not undefined) per exactOptionalPropertyTypes.
  const hud: HudState = {
    mode: hudMode,
    selectedSlot,
    hotbar,
    inventory,
    health,
    hunger,
    fps,
    backend: hudBackend,
    coords,
    yaw,
    timeOfDay: deps.hud.state.timeOfDay,
    targetName,
    targetBreakable,
    crackProgress,
    flying,
    paused: ui.kind === 'paused',
    dead: hudDead,
    saveFailed,
    objectives,
    panel: hudPanel,
    ...(hudArmor === undefined ? {} : { armor: hudArmor }),
    ...(hudArmorPointsValue === undefined ? {} : { armorPoints: hudArmorPointsValue }),
    bowDraw,
    keepInventory: hudKeepInventory,
    ...(hudMaxHealth === undefined ? {} : { maxHealth: hudMaxHealth }),
    ...(hudMaxHunger === undefined ? {} : { maxHunger: hudMaxHunger }),
    ...(hudLastDamage === undefined ? {} : { lastDamage: hudLastDamage }),
    ...(hudDeathCause === undefined ? {} : { deathCause: hudDeathCause }),
    ...(hudMobHealth === undefined ? {} : { mobHealth: hudMobHealth }),
  };
  const hudTopRef = useRef<HTMLDivElement | null>(null);
  useToastBelowHudTop(
    hudTopRef,
    `${meta !== null}:${objectives.some((o) => !o.done)}:${showFps}:${hudArmor !== undefined}`,
  );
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
    else pushToast(deps.toasts, 'Not available yet', 'info', TOAST_MS.unavailable);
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

    const callbacks = createGameCallbacks({
      deps,
      isCancelled: () => cancelled,
      currentUi: () => uiRef.current,
      pauseGame: () => gameRef.current?.pause(),
    });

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
    const saved = canSave(ui)
      ? await adaptGamePort(gameRef.current)
          .saveNow()
          .catch(() => false)
      : true;
    if (saved) {
      void navigate({ to: '/' });
    } else {
      // Stay put and turn the quit button into an explicit
      // quit-without-saving confirmation (see pause/death overlays).
      dispatchShell(deps.session, { type: 'QUIT_ARM' });
    }
  };
  const quitLabel = quitArmed ? 'Quit without saving' : 'Save & quit to title';

  const selectedStack = stockedStack(hotbar[selectedSlot] ?? null);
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
      <HealthOverlays />
      {/* Joystick element: the input adapter positions/shows it via ref. */}
      <div ref={joyBaseRef} className="joy-base" aria-hidden="true">
        <div ref={joyKnobRef} className="joy-knob" />
      </div>

      <div className="hud">
        <div className="hud__top" ref={hudTopRef}>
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
          <FpsGraph />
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
                  else pushToast(deps.toasts, 'Not available yet', 'info', TOAST_MS.unavailable);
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
              onUnavailable={(hint) => pushToast(deps.toasts, hint, 'info', TOAST_MS.hint)}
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
          {capabilities.showVitals ? (
            <Vitals
              health={health}
              hunger={hunger}
              armorPoints={hudArmorPoints(hud)}
              {...(hudMaxHealth === undefined ? {} : { maxHealth: hudMaxHealth })}
              {...(hudMaxHunger === undefined ? {} : { maxHunger: hudMaxHunger })}
            />
          ) : null}

          {coarse ? (
            <div className="touch-controls">
              <div className="joystick-zone" aria-hidden="true">
                <span className="joystick-zone__base">
                  <span className="joystick-zone__knob" />
                </span>
                <span className="joystick-zone__label">Move</span>
              </div>
              <div className="action-cluster">
                <button type="button" ref={btnPlaceRef} className="ctl ctl--place" aria-label="Place block">
                  PLACE
                </button>
                <button type="button" ref={btnBreakRef} className="ctl ctl--break" aria-label="Break block">
                  BREAK
                </button>
                <button type="button" ref={btnJumpRef} className="ctl ctl--jump" aria-label="Jump">
                  JUMP
                </button>
                <button type="button" ref={btnDownRef} className="ctl ctl--down" aria-label="Descend">
                  DOWN
                </button>
              </div>
            </div>
          ) : null}

          {selectedStack ? (
            <p className="hud__selected-name" aria-hidden="true">
              {itemName(selectedStack)}
            </p>
          ) : null}
          <div className="hotbar" role="toolbar" aria-label="Hotbar">
            {hotbar.map((rawStack, index) => {
              const stack = stockedStack(rawStack);
              return (
                <button
                  key={index}
                  type="button"
                  className={`hotbar__slot${index === selectedSlot ? ' hotbar__slot--selected' : ''}`}
                  aria-label={`Slot ${index + 1}: ${stackLabel(stack)}`}
                  aria-pressed={index === selectedSlot}
                  onClick={() => gameRef.current?.selectSlot(index)}
                >
                  <ItemIcon stack={stack} showLabel={false} />
                  {stack ? <span className="hotbar__label">{hotbarShortLabel(itemName(stack))}</span> : null}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <GameOverlays
        deps={deps}
        worldName={meta.name}
        loading={loading}
        dead={dead}
        overlay={overlay}
        quitArmed={quitArmed}
        saveFailed={saveFailed}
        keepInventory={hudKeepInventory ?? settingsKeepInventory}
        deathCause={hudDeathCause ?? null}
        quitLabel={quitLabel}
        onOpenOverlay={openOverlay}
        onCloseOverlay={() => closeOverlay()}
        onRespawn={() => gameRef.current?.respawn()}
        onSaveNow={() => {
          if (!canSave(ui)) return;
          // Manual save keeps a clear standard confirmation (the 'saved'
          // event alone only raises the quiet autosave pill, and a clean
          // world emits no event at all). Failure surfaces via the
          // save-failed error toast, so no confirmation on false.
          void adaptGamePort(gameRef.current)
            .saveNow()
            .then((saved) => {
              if (saved) pushToast(deps.toasts, 'World saved', 'success', TOAST_MS.confirm);
              return saved;
            })
            .catch(() => false);
        }}
        onSaveAndQuit={() => void saveAndQuit()}
      />

      {overlay === 'inventory' ? (
        <InventorySheet
          hud={hud}
          game={() => adaptGamePort(gameRef.current)}
          onClose={() => closeOverlay()}
          toast={(message, kind) => pushToast(deps.toasts, message, kind, TOAST_MS.unavailable)}
        />
      ) : null}

      {panel && panelVisible(ui) ? (
        <Batch1PanelOverlay
          hud={hud}
          game={() => adaptGamePort(gameRef.current)}
          onClose={closePanel}
          toast={(message, kind) => pushToast(deps.toasts, message, kind, TOAST_MS.unavailable)}
        />
      ) : null}
    </div>
  );
}
