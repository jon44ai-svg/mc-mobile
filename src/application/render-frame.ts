import type * as THREE from 'three/webgpu';

import { BLOCK } from '../config/blocks';
import type { Player } from '../domain/player';
import { aim, blockAt } from './aiming';
import { emitHud, logEvent } from './events';
import type { GameState } from './game-state';
import {
  FOV_LERP_RATE,
  FPS_LOG_INTERVAL_SECONDS,
  HUD_EMIT_INTERVAL_SECONDS,
  SPRINT_FOV_BOOST_DEGREES,
  VIEWMODEL_SWAY,
} from './game-tuning';
import type { RendererHandle } from './renderer-factory';

export function renderFrame(
  state: GameState,
  player: Player,
  camera: THREE.PerspectiveCamera,
  scene: THREE.Scene,
  rendererHandle: RendererHandle,
  dtSeconds: number,
): void {
  // Also while paused/dead, so overlays sit over the world.
  const eye = player.eyePosition;
  camera.position.set(eye.x, eye.y, eye.z);
  camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
  const sprinting = state.input.sprintHeld && !state.settings.reducedMotion;
  const targetFov = state.settings.fov + (sprinting ? SPRINT_FOV_BOOST_DEGREES : 0);
  if (Math.abs(camera.fov - targetFov) > 0.1 && camera.aspect >= 1) {
    camera.fov += (targetFov - camera.fov) * Math.min(1, dtSeconds * FOV_LERP_RATE);
    camera.updateProjectionMatrix();
  }

  const hit = state.session.isPaused ? null : aim(state);
  if (state.highlight) {
    if (hit) {
      state.highlight.position.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
      state.highlight.visible = true;
    } else {
      state.highlight.visible = false;
    }
  }

  state.sky?.update(state.clock.time, eye, dtSeconds);
  const daylight = state.clock.daylight;
  state.worldRenderer?.setDaylight(daylight);
  state.worldRenderer?.update();
  state.particles?.setDaylight(daylight);
  state.particles?.update(dtSeconds);
  state.viewModel?.setDaylight(daylight);
  state.viewModel?.update(dtSeconds, state.settings.reducedMotion ? 0 : VIEWMODEL_SWAY);
  state.mobRenderer?.setDaylight(daylight);
  if (state.mobs) state.mobRenderer?.sync(state.mobs.all(), dtSeconds);
  state.audio.setAmbience(state.clock.time, blockAt(state, eye) === BLOCK.water);

  rendererHandle.renderer.render(scene, camera);
  if (state.session.isPaused) state.hasPausedFrameRendered = true;

  if (!state.session.isPaused) {
    state.fpsLogTimer += dtSeconds;
    if (state.fpsLogTimer >= FPS_LOG_INTERVAL_SECONDS) {
      state.fpsLogTimer = 0;
      logEvent(state, { kind: 'fps', fps: Math.round(state.fps) });
    }
  }

  state.hudTimer += dtSeconds;
  if (state.hudTimer > HUD_EMIT_INTERVAL_SECONDS) {
    state.hudTimer = 0;
    emitHud(state, hit);
  }
}
