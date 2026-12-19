import { recordSharedFpsFrame } from './fps-history';
import type { GameState } from './game-state';
import { MAX_FRAME_DT_SECONDS } from './game-tuning';
import { recordFrameTiming } from './metrics-frame-timing';
import { renderFrame } from './render-frame';
import { simulate } from './simulate';

export function frameStep(state: GameState, frameTimeMs: number): void {
  if (state.session.isDisposed) return;
  const frameMs = frameTimeMs - state.lastFrameAt;
  const dtSeconds = Math.max(0, Math.min(frameMs / 1000, MAX_FRAME_DT_SECONDS));
  state.lastFrameAt = frameTimeMs;
  if (frameMs > 0) state.fps = state.fps * 0.92 + (1000 / Math.max(frameMs, 0.01)) * 0.08;
  // FPS graph history: sampled while either FPS display is on (so enabling
  // the graph after watching the number shows a pre-filled window), never
  // while paused (rAF rate under an overlay is not game performance).
  // Both off (default): one boolean check per frame, no sampling work.
  if ((state.settings.showFps || state.settings.showFpsGraph) && !state.session.isPaused) {
    recordSharedFpsFrame(frameMs);
  }
  state.rendering?.adaptiveDpr.update(frameMs);
  const { player, rendering } = state;
  if (!player || !rendering) return;
  if (state.session.isDeviceLost) return;
  if (state.session.isPaused && state.hasPausedFrameRendered) return; // static frame under overlay
  // Phase timings for the metrics export (renderMs/cpuMs): three
  // performance.now() reads per frame, smoothed in the recorder.
  const cpuStartedAt = performance.now();
  simulate(state, player, dtSeconds);
  const renderStartedAt = performance.now();
  renderFrame(state, player, rendering, dtSeconds);
  recordFrameTiming({ cpuMs: renderStartedAt - cpuStartedAt, renderMs: performance.now() - renderStartedAt });
}
