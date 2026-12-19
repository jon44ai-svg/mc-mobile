import { CONFIG } from '../config/config';
import { HOTBAR_SIZE } from '../config/config';
import type { ActionHooks } from '../domain/contracts';
import { MobSystem } from '../domain/entities';
import { FluidSim } from '../domain/fluids';
import { Player } from '../domain/player';
import { DesktopControls } from '../presentation/desktop-controls';
import { SwimOverlay } from '../presentation/swim-overlay';
import { TouchControls } from '../presentation/touch-controls';
import { isSolid } from './aiming';
import { selectSlotAction } from './bag-actions';
import { breakOnce } from './break-block';
import { bindHudButtons, bindResize } from './browser-seams';
import { attackOrStartBreak, fireBow } from './combat-actions';
import { emitHud, syncViewModel } from './events';
import { frameStep } from './frame-loop';
import type { GameState } from './game-state';
import { SPAWN_EPSILON_BLOCKS } from './game-tuning';
import { resize, toggleFly } from './lifecycle';
import { loadSave } from './load-save';
import { placeOnce } from './place-block';
import type { Settings } from './ports';
import { setupRenderer } from './renderer-setup';
import { saveNow } from './save-game';
import { bootstrapWorld } from './world-bootstrap';

export async function startGame(state: GameState): Promise<void> {
  if (!state.session.send({ type: 'start' })) return;
  state.save.beginLoad();
  const { meta, callbacks } = state.args;

  const boot = bootstrapWorld(meta, state.settings.renderDistance);
  state.world = boot.world;
  state.logic = boot.logic;
  state.chunked = boot.chunked;
  state.windowOrigin = boot.windowOrigin;
  state.spawn = boot.spawn;
  state.fluids = new FluidSim(boot.logic, state.entities);
  const player = new Player(CONFIG.player, (x, y, z) => isSolid(state, x, y, z));
  state.player = player;
  player.pos = { x: boot.spawn.x, y: boot.spawn.y + SPAWN_EPSILON_BLOCKS, z: boot.spawn.z };
  player.yaw = boot.spawn.yaw;

  const load = await loadSave(state, boot.world);
  if (!load) return; // disposed mid-load; existing save untouched
  // Load settled: only now may saves write, and play/death begin. A
  // pause requested during loading was rejected by the session FSM;
  // the shell re-applies it after start() if its overlay is still open.
  state.save.settleLoad(load.isSaveBlocked);
  state.session.send({ type: 'load-settled', dead: load.wasRestoredDead });

  if (!(await setupRenderer(state, boot.world))) return;
  state.mobs = new MobSystem({
    seed: meta.seed,
    spawnPolicy: state.policy,
  });
  state.audio.setVolumes(state.settings.sfxVolume, state.settings.musicVolume, state.settings.muted);
  const unlockAudio = (): void => state.audio.unlock();
  state.args.layer.addEventListener('pointerdown', unlockAudio);
  state.disposers.push(() => state.args.layer.removeEventListener('pointerdown', unlockAudio));

  const actions: ActionHooks = {
    breakBlock: () => breakOnce(state),
    placeBlock: () => placeOnce(state, 'discrete'),
    setBreakHeld: (held, source = 'hud') => {
      const { wasHeld } = state.actions.setBreakHeld(source, held);
      const selectedId = state.bag.hotbar[state.bag.selectedSlot];
      if (selectedId === 'bow' && state.session.isPlaying) {
        if (held && !wasHeld) state.actions.startBowDraw(performance.now());
        if (!held && state.actions.bowDrawStart !== null) fireBow(state);
      } else if (held && !wasHeld) attackOrStartBreak(state, source);
    },
    setPlaceHeld: (held, source = 'hud') => {
      const { wasHeld } = state.actions.setPlaceHeld(source, held);
      if (held && !wasHeld) {
        placeOnce(state, source);
        state.placeTimer = CONFIG.interact.placeRepeat / 1000;
      }
    },
    selectSlot: (index) => selectSlotAction(state, index),
    cycleSlot: (delta) => selectSlotAction(state, (state.bag.selectedSlot + delta + HOTBAR_SIZE) % HOTBAR_SIZE),
    attack: () => attackOrStartBreak(state, 'attack'),
  };
  const currentSettings = (): Settings => state.settings;
  const touch = new TouchControls(state.args.layer, state.input, actions, CONFIG.interact, {
    settings: currentSettings,
    joystickBase: state.args.controls.joystickBase,
    joystickKnob: state.args.controls.joystickKnob,
  });
  const desktop = new DesktopControls(state.args.layer, state.input, actions, CONFIG.interact, {
    settings: currentSettings,
    onPause: () => {
      if (state.session.isPlaying) callbacks.onPauseRequest();
    },
    onToggleFly: () => toggleFly(state),
    onInventory: () => undefined, // shell owns the E key overlay
  });
  state.controls = { touch, desktop };
  // Underwater tint + air bubbles mount in the game-screen element
  // (touch layer's parent); render-frame updates, disposeGame removes.
  const gameScreenEl = state.args.layer.parentElement ?? state.args.layer;
  state.swimOverlay = new SwimOverlay<HTMLElement>(gameScreenEl, gameScreenEl.ownerDocument);
  state.disposers.push(
    bindHudButtons(state.args.controls, actions, {
      setJumpHeld: (held) => {
        state.input.source('hud').jumpHeld = held;
      },
      setDownHeld: (held) => {
        state.input.source('hud').downHeld = held;
      },
      unlockAudio,
    }),
  );
  state.disposers.push(bindResize(() => resize(state)));
  syncViewModel(state);
  resize(state);

  boot.world.onChange(() => state.save.markDirty());
  boot.logic.onChange((changes) => {
    state.save.markDirty();
    if (!state.chunked || state.isMirroring) return;
    state.isMirroring = true;
    try {
      for (const change of changes) {
        const localX = change.x - state.windowOrigin.x;
        const localZ = change.z - state.windowOrigin.z;
        if (localX >= 0 && localX < boot.world.sx && localZ >= 0 && localZ < boot.world.sz) {
          boot.world.set(localX, change.y, localZ, change.next);
        }
        state.fluids?.notifyChanged(change.x, change.y, change.z);
      }
    } finally {
      state.isMirroring = false;
    }
  });

  callbacks.onReady(state.backend);
  emitHud(state);
  state.lastFrameAt = performance.now();
  void state.rendering?.rendererHandle.renderer.setAnimationLoop((t) => frameStep(state, t));
  if (!load.wasLoadedFromSave) void saveNow(state); // rejected by the gate when blocked
}
