import { BLOCK } from '../config/blocks';
import type { Player } from '../domain/player';
import { splashParticleCount } from '../domain/swim';
import { airFraction } from '../domain/swim-air';
import { aim, blockAt, liquidSurfaceY } from './aiming';
import { emitHud, logEvent } from './events';
import type { GameState, RenderingBundle } from './game-state';
import {
  FOV_LERP_RATE,
  FPS_LOG_INTERVAL_SECONDS,
  HUD_EMIT_INTERVAL_SECONDS,
  SPRINT_FOV_BOOST_DEGREES,
  VIEWMODEL_SWAY,
} from './game-tuning';

function logFpsSample(args: { state: GameState; player: Player; rendering: RenderingBundle; dtSeconds: number }): void {
  const { state, player, rendering, dtSeconds } = args;
  state.fpsLogTimer += dtSeconds;
  if (state.fpsLogTimer < FPS_LOG_INTERVAL_SECONDS) return;
  state.fpsLogTimer = 0;
  const stats = rendering.worldRenderer.stats;
  logEvent(state, {
    kind: 'fps',
    fps: Math.round(state.fps),
    pos: { x: player.pos.x, y: player.pos.y, z: player.pos.z },
    chunksExpected: stats.chunks,
    chunksRendered: stats.meshedChunks,
  });
}

export function renderFrame(state: GameState, player: Player, rendering: RenderingBundle, dtSeconds: number): void {
  const { camera, scene, rendererHandle } = rendering;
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
  if (hit) {
    rendering.highlight.position.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
    rendering.highlight.visible = true;
  } else {
    rendering.highlight.visible = false;
  }

  swimFrameEffects(state, player, rendering);
  rendering.sky.update(state.clock.time, eye, dtSeconds);
  const daylight = state.clock.daylight;
  rendering.worldRenderer.setFocus(
    player.pos.x - state.windowOrigin.x,
    player.pos.y,
    player.pos.z - state.windowOrigin.z,
  );
  rendering.worldRenderer.setDaylight(daylight);
  rendering.worldRenderer.update();
  rendering.particles.setDaylight(daylight);
  rendering.particles.update(dtSeconds);
  rendering.viewModel.setDaylight(daylight);
  rendering.viewModel.update(dtSeconds, state.settings.reducedMotion ? 0 : VIEWMODEL_SWAY);
  rendering.mobRenderer.setDaylight(daylight);
  if (state.mobs) rendering.mobRenderer.sync(state.mobs.all(), dtSeconds);
  state.audio.setAmbience(state.clock.time, blockAt(state, eye) === BLOCK.water);

  rendererHandle.renderer.render(scene, camera);
  if (state.session.isPaused) state.hasPausedFrameRendered = true;

  if (!state.session.isPaused) logFpsSample({ state, player, rendering, dtSeconds });

  state.hudTimer += dtSeconds;
  if (state.hudTimer > HUD_EMIT_INTERVAL_SECONDS) {
    state.hudTimer = 0;
    emitHud(state, hit);
  }
}

/** Per-frame swim presentation: fog factor, tint/bubbles, splash FX. */
function swimFrameEffects(state: GameState, player: Player, rendering: RenderingBundle): void {
  rendering.sky.setUnderwaterFactor(player.swim.underwaterFactor);
  state.swimOverlay?.update(player.swim.underwaterFactor, state.policy.takesDamage ? airFraction(player.swim) : null);
  const splash = player.swim.lastSplash;
  if (!splash || splash.sequence === state.lastSplashSequence) return;
  state.lastSplashSequence = splash.sequence;
  const surfaceY = liquidSurfaceY(state.logic, player.pos) ?? player.pos.y;
  rendering.particles.burstBlock(
    { x: player.pos.x, y: surfaceY, z: player.pos.z },
    BLOCK.water,
    splashParticleCount(splash),
  );
  state.audio.playSplash(splash.kind, splash.intensity);
}
