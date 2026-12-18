import * as THREE from 'three/webgpu';

import { CONFIG } from '../config/config';
import type { ActionHooks } from '../domain/contracts';
import { MobSystem } from '../domain/entities';
import { FluidSim } from '../domain/fluids';
import { Player } from '../domain/player';
import { MobRenderer } from '../infrastructure/render/mob-renderer';
import { Particles } from '../infrastructure/render/particles';
import { Sky } from '../infrastructure/render/sky';
import { ViewModel } from '../infrastructure/render/viewmodel';
import { WorldRenderer } from '../infrastructure/render/world-renderer';
import { DesktopControls } from '../presentation/desktop-controls';
import { TouchControls } from '../presentation/touch-controls';
import { isSolid } from './aiming';
import { selectSlotAction } from './bag-actions';
import { breakOnce } from './break-block';
import { bindHudButtons, bindResize, claimWebglFallback, joystickElements, reloadWithWebgl } from './browser-seams';
import { attackOrStartBreak, fireBow } from './combat-actions';
import { emitHud, logEvent, syncViewModel } from './events';
import { frameStep } from './frame-loop';
import type { GameState } from './game-state';
import { resize, toggleFly } from './lifecycle';
import { loadSave } from './load-save';
import { placeOnce } from './place-block';
import type { Settings } from './ports';
import { AdaptiveDpr, createRenderer } from './renderer-factory';
import { saveNow } from './save-game';
import { bootstrapWorld } from './world-bootstrap';

const GPU_ERROR_FALLBACK_THRESHOLD = 3;

export async function startGame(state: GameState): Promise<void> {
  if (!state.session.send({ type: 'start' })) return;
  state.save.beginLoad();
  const { meta, callbacks } = state.args;

  const boot = bootstrapWorld(meta);
  state.world = boot.world;
  state.logic = boot.logic;
  state.chunked = boot.chunked;
  state.windowOrigin = boot.windowOrigin;
  state.spawn = boot.spawn;
  state.fluids = new FluidSim(boot.logic, state.entities);
  const player = new Player(CONFIG.player, (x, y, z) => isSolid(state, x, y, z));
  state.player = player;
  player.pos = { x: boot.spawn.x, y: boot.spawn.y + 0.01, z: boot.spawn.z };
  player.yaw = boot.spawn.yaw;

  const load = await loadSave(state, boot.world);
  if (!load) return; // disposed mid-load; existing save untouched
  // Load settled: only now may saves write, and play/death begin. A
  // pause requested during loading was rejected by the session FSM;
  // the shell re-applies it after start() if its overlay is still open.
  state.save.settleLoad(load.saveBlocked);
  state.session.send({ type: 'load-settled', dead: load.restoredDead });

  const rendererHandle = await createRenderer(state.args.canvas, {
    backend: state.settings.backend,
    quality: state.settings.quality,
    onDeviceLost: (deviceLostInfo) => {
      if (!state.session.send({ type: 'device-lost' })) return;
      logEvent(state, { kind: 'error', source: 'gpu', message: `graphics device lost (${deviceLostInfo.api})` });
      state.actions.clear();
      void saveNow(state);
      callbacks.onFatal(new Error(`Graphics device lost (${deviceLostInfo.api}). World saved — reload to continue.`));
    },
    onError: () => {
      logEvent(state, { kind: 'error', source: 'gpu', message: `uncaptured GPU error #${state.gpuErrors + 1}` });
      // Uncaptured GPU errors otherwise black-screen silently. After a
      // threshold on WebGPU, save and reload once with ?webgl.
      state.gpuErrors++;
      if (state.gpuErrors < GPU_ERROR_FALLBACK_THRESHOLD || state.rendererHandle?.backend !== 'webgpu') return;
      if (!claimWebglFallback()) return;
      void (async () => {
        await saveNow(state);
        reloadWithWebgl();
      })();
    },
  });
  if (state.session.disposed) {
    await rendererHandle.dispose();
    return;
  }
  state.rendererHandle = rendererHandle;
  if (rendererHandle.deviceLost) state.session.send({ type: 'device-lost' });
  state.backend = rendererHandle.backend;
  logEvent(state, { kind: 'renderer-ready', backend: rendererHandle.backend });
  const renderer = rendererHandle.renderer;
  state.dpr = new AdaptiveDpr(renderer, state.settings.quality);

  const scene = new THREE.Scene();
  state.scene = scene;
  const camera = new THREE.PerspectiveCamera(state.settings.fov, 1, 0.05, 400);
  state.camera = camera;
  scene.add(camera);

  // Single-file build: module workers cannot load from file://, mesh synchronously.
  state.worldRenderer = new WorldRenderer(boot.world, scene, {
    useWorkers: import.meta.env.VITE_SINGLE_FILE !== '1',
  });
  state.worldRenderer.group.position.set(state.windowOrigin.x, 0, state.windowOrigin.z);
  state.sky = new Sky(scene);
  state.particles = new Particles(scene);
  state.viewModel = new ViewModel(camera);
  state.mobRenderer = new MobRenderer();
  scene.add(state.mobRenderer.group);
  state.highlight = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(1.002, 1.002, 1.002)),
    new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.55 }),
  );
  state.highlight.visible = false;
  scene.add(state.highlight);

  state.mobs = new MobSystem({ seed: meta.seed, hostilesEnabled: state.policy.hostilesEnabled, passivesEnabled: true });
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
      if (selectedId === 'bow' && state.session.playing) {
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
    cycleSlot: (delta) => selectSlotAction(state, (state.bag.selectedSlot + delta + 9) % 9),
    attack: () => attackOrStartBreak(state, 'attack'),
  };
  const currentSettings = (): Settings => state.settings;
  const joystick = joystickElements();
  state.touch = new TouchControls(state.args.layer, state.input, actions, CONFIG.interact, {
    settings: currentSettings,
    joystickBase: joystick.base,
    joystickKnob: joystick.knob,
  });
  state.desktop = new DesktopControls(state.args.layer, state.input, actions, CONFIG.interact, {
    settings: currentSettings,
    onPause: () => {
      if (state.session.playing) callbacks.onPauseRequest();
    },
    onToggleFly: () => toggleFly(state),
    onInventory: () => undefined, // shell owns the E key overlay
  });
  state.disposers.push(
    bindHudButtons(actions, {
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
    if (!state.chunked || state.mirroring) return;
    state.mirroring = true;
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
      state.mirroring = false;
    }
  });

  callbacks.onReady(state.backend);
  emitHud(state);
  state.lastFrameAt = performance.now();
  renderer.setAnimationLoop((t) => frameStep(state, t));
  if (!load.loadedFromSave) void saveNow(state); // rejected by the gate when blocked
}
