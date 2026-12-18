import type * as THREE from 'three/webgpu';

import { BLOCK } from '../config/blocks';
import type { Player } from '../domain/player';
import { aim, blockAt } from './aiming';
import { emitHud, logEvent } from './events';
import type { GameState } from './game-state';
import type { RendererHandle } from './renderer-factory';

export function renderFrame(
  state: GameState,
  player: Player,
  camera: THREE.PerspectiveCamera,
  scene: THREE.Scene,
  rendererHandle: RendererHandle,
  dt: number,
): void {
  // Also while paused/dead, so overlays sit over the world.
  const eye = player.eyePosition;
  camera.position.set(eye.x, eye.y, eye.z);
  camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
  const sprinting = state.input.sprintHeld && !state.settings.reducedMotion;
  const targetFov = state.settings.fov + (sprinting ? 6 : 0);
  if (Math.abs(camera.fov - targetFov) > 0.1 && camera.aspect >= 1) {
    camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 8);
    camera.updateProjectionMatrix();
  }

  const hit = state.session.paused ? null : aim(state);
  if (state.highlight) {
    if (hit) {
      state.highlight.position.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
      state.highlight.visible = true;
    } else {
      state.highlight.visible = false;
    }
  }

  state.sky?.update(state.clock.time, eye, dt);
  const daylight = state.clock.daylight;
  state.worldRenderer?.setDaylight(daylight);
  state.worldRenderer?.update();
  state.particles?.setDaylight(daylight);
  state.particles?.update(dt);
  state.viewModel?.setDaylight(daylight);
  state.viewModel?.update(dt, state.settings.reducedMotion ? 0 : 0.35);
  state.mobRenderer?.setDaylight(daylight);
  if (state.mobs) state.mobRenderer?.sync(state.mobs.all(), dt);
  state.audio.setAmbience(state.clock.time, blockAt(state, eye) === BLOCK.water);

  rendererHandle.renderer.render(scene, camera);
  if (state.session.paused) state.pausedRendered = true;

  if (!state.session.paused) {
    state.fpsLogTimer += dt;
    if (state.fpsLogTimer >= 5) {
      state.fpsLogTimer = 0;
      logEvent(state, { kind: 'fps', fps: Math.round(state.fps) });
    }
  }

  state.hudTimer += dt;
  if (state.hudTimer > 0.25) {
    state.hudTimer = 0;
    emitHud(state, hit);
  }
}
