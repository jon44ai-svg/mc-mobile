import { SWIM } from '../config/swim';
import { viewportSize } from './browser-seams';
import { emitEvent, emitHud, logAction, logEvent, teleportToSpawn } from './events';
import type { GameState } from './game-state';
import { PORTRAIT_FOV_GAIN_DEGREES, PORTRAIT_FOV_MAX_DEGREES } from './game-tuning';
import { captureLastSessionMetrics } from './metrics-session';
import { registerWorldMetricsProvider } from './metrics-world-port';
import type { Settings } from './ports';
import { saveNow } from './save-game';

export function pauseGame(state: GameState): void {
  // Rejected unless playing: no pause over death/loading/title.
  if (!state.session.send({ type: 'pause' })) return;
  logEvent(state, { kind: 'lifecycle', phase: 'pause' });
  state.input.resetAll();
  state.controls?.touch.reset();
  state.controls?.desktop.reset();
  state.controls?.desktop.releasePointerLock();
  state.actions.clear();
  state.audio.pause();
  void saveNow(state);
  emitHud(state);
  // Bind last-session metrics so title-screen export reports this game.
  if (state.settings.diagnosticsEnabled) captureLastSessionMetrics(state.hud);
}

export function resumeGame(state: GameState): void {
  // Rejected unless paused: dead/device-lost/loading cannot resume.
  if (!state.session.send({ type: 'resume' })) return;
  state.controls?.touch.reset();
  state.controls?.desktop.reset();
  state.input.resetAll();
  state.actions.clear();
  state.audio.resume();
  logEvent(state, { kind: 'lifecycle', phase: 'resume' });
  state.hasPausedFrameRendered = false;
  state.lastFrameAt = performance.now();
  emitHud(state);
}

export function disposeGame(state: GameState): void {
  if (!state.session.send({ type: 'dispose' })) return;
  logEvent(state, { kind: 'lifecycle', phase: 'dispose' });
  state.actions.clear();
  // Gated by the save machine: during loading this is rejected and the
  // existing save survives; after load settles it persists progress.
  void saveNow(state);
  void state.rendering?.rendererHandle.renderer.setAnimationLoop(null);
  state.controls?.touch.dispose();
  state.controls?.desktop.dispose();
  state.swimOverlay?.dispose();
  state.swimOverlay = null;
  for (const dispose of state.disposers.splice(0)) dispose();
  // Capture before unregistering: afterwards world readings read null.
  if (state.settings.diagnosticsEnabled) captureLastSessionMetrics(state.hud);
  registerWorldMetricsProvider(null);
  disposeRendering(state);
  state.audio.dispose();
}

function disposeRendering(state: GameState): void {
  state.rendering?.worldRenderer.dispose();
  state.rendering?.sky.dispose();
  state.rendering?.particles.dispose();
  state.rendering?.viewModel.dispose();
  state.rendering?.mobRenderer.dispose();
  void state.rendering?.rendererHandle.dispose();
}

export function respawnPlayer(state: GameState): void {
  if (!state.session.send({ type: 'respawn' })) {
    logAction(state, 'respawn', 'blocked', state.session.kind);
    return;
  }
  logAction(state, 'respawn', 'success');
  state.actions.clear();
  state.deathCause = null;
  state.lastDamage = null;
  if (state.player) {
    state.player.swim.airSeconds = SWIM.airCapacitySeconds;
    state.player.swim.pendingDrownDamage = 0;
    state.player.swim.drownTimerSeconds = 0;
  }
  teleportToSpawn(state, true);
}

export function toggleFly(state: GameState): void {
  if (!state.session.isPlaying) {
    const outcome = state.session.isDead ? 'dead' : state.session.isPaused ? 'paused' : 'blocked';
    logAction(state, 'toggle-fly', outcome, state.session.kind);
    return;
  }
  if (!state.policy.canFly) {
    logAction(state, 'toggle-fly', 'wrong-mode', state.policy.mode);
    return;
  }
  state.isFlying = !state.isFlying;
  logAction(state, 'toggle-fly', 'success', state.isFlying ? 'on' : 'off');
  if (state.player) state.player.vel.y = 0;
  emitEvent(state, { type: 'ui-click' });
  emitHud(state);
}

export function applySettings(state: GameState, settings: Settings): void {
  state.settings = settings;
  state.audio.setVolumes(settings.sfxVolume, settings.musicVolume, settings.muted);
  state.rendering?.adaptiveDpr.setQuality(settings.quality);
  state.hasPausedFrameRendered = false;
  const camera = state.rendering?.camera;
  if (camera) {
    camera.fov = settings.fov;
    camera.updateProjectionMatrix();
  }
  resize(state);
}

export function resize(state: GameState): void {
  const { width, height } = viewportSize(state.args.canvas);
  const camera = state.rendering?.camera;
  if (camera) {
    // Portrait phones: widen FOV so horizontal view is not tunnel vision.
    const aspect = width / Math.max(1, height);
    camera.aspect = aspect;
    camera.fov =
      aspect < 1
        ? Math.min(PORTRAIT_FOV_MAX_DEGREES, state.settings.fov + (1 - aspect) * PORTRAIT_FOV_GAIN_DEGREES)
        : state.settings.fov;
    camera.updateProjectionMatrix();
  }
  state.rendering?.adaptiveDpr.resize(width, height);
}
