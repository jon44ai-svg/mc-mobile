import type { GameState } from './game-state';
import { MAX_FRAME_DT_SECONDS } from './game-tuning';
import { renderFrame } from './render-frame';
import { simulate } from './simulate';

export function frameStep(state: GameState, frameTimeMs: number): void {
  if (state.session.isDisposed) return;
  const frameMs = frameTimeMs - state.lastFrameAt;
  const dtSeconds = Math.max(0, Math.min(frameMs / 1000, MAX_FRAME_DT_SECONDS));
  state.lastFrameAt = frameTimeMs;
  if (frameMs > 0) state.fps = state.fps * 0.92 + (1000 / Math.max(frameMs, 0.01)) * 0.08;
  state.adaptiveDpr?.update(frameMs);
  const { player, camera, scene, rendererHandle } = state;
  if (!player || !camera || !scene || !rendererHandle) return;
  if (state.session.isDeviceLost) return;
  if (state.session.isPaused && state.hasPausedFrameRendered) return; // static frame under overlay
  simulate(state, player, dtSeconds);
  renderFrame(state, player, camera, scene, rendererHandle, dtSeconds);
}
