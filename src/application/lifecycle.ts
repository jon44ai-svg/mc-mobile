import { viewportSize } from './browser-seams';
import { emitEvent, emitHud, logAction, logEvent, teleportToSpawn } from './events';
import type { GameState } from './game-state';
import { PORTRAIT_FOV_GAIN_DEGREES, PORTRAIT_FOV_MAX_DEGREES } from './game-tuning';
import type { Settings } from './ports';
import { saveNow } from './save-game';

export function pauseGame(state: GameState): void {
  // Rejected unless playing: no pause over death/loading/title.
  if (!state.session.send({ type: 'pause' })) return;
  logEvent(state, { kind: 'lifecycle', phase: 'pause' });
  state.input.resetAll();
  state.touch?.reset();
  state.desktop?.reset();
  state.desktop?.releasePointerLock();
  state.actions.clear();
  void saveNow(state);
  emitHud(state);
}

export function resumeGame(state: GameState): void {
  // Rejected unless paused: dead/device-lost/loading cannot resume.
  if (!state.session.send({ type: 'resume' })) return;
  state.touch?.reset();
  state.desktop?.reset();
  state.input.resetAll();
  state.actions.clear();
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
  state.rendererHandle?.renderer.setAnimationLoop(null);
  state.touch?.dispose();
  state.desktop?.dispose();
  for (const dispose of state.disposers.splice(0)) dispose();
  state.worldRenderer?.dispose();
  state.sky?.dispose();
  state.particles?.dispose();
  state.viewModel?.dispose();
  state.mobRenderer?.dispose();
  state.audio.dispose();
  void state.rendererHandle?.dispose();
}

export function respawnPlayer(state: GameState): void {
  if (!state.session.send({ type: 'respawn' })) {
    logAction(state, 'respawn', 'blocked', state.session.kind);
    return;
  }
  logAction(state, 'respawn', 'success');
  state.actions.clear();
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
  state.adaptiveDpr?.setQuality(settings.quality);
  state.hasPausedFrameRendered = false;
  if (state.camera) {
    state.camera.fov = settings.fov;
    state.camera.updateProjectionMatrix();
  }
  resize(state);
}

export function resize(state: GameState): void {
  const { width, height } = viewportSize(state.args.canvas);
  if (state.camera) {
    // Portrait phones: widen FOV so horizontal view is not tunnel vision.
    const aspect = width / Math.max(1, height);
    state.camera.aspect = aspect;
    state.camera.fov =
      aspect < 1
        ? Math.min(PORTRAIT_FOV_MAX_DEGREES, state.settings.fov + (1 - aspect) * PORTRAIT_FOV_GAIN_DEGREES)
        : state.settings.fov;
    state.camera.updateProjectionMatrix();
  }
  state.adaptiveDpr?.resize(width, height);
}
