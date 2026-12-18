import * as THREE from 'three/webgpu';

import type { World } from '../domain/world';
import { MobRenderer } from '../infrastructure/render/mob-renderer';
import { Particles } from '../infrastructure/render/particles';
import { Sky } from '../infrastructure/render/sky';
import { ViewModel } from '../infrastructure/render/viewmodel';
import { WorldRenderer } from '../infrastructure/render/world-renderer';
import { claimWebglFallback, reloadWithWebgl } from './browser-seams';
import { logEvent } from './events';
import type { GameState } from './game-state';
import { CAMERA_FAR_BLOCKS, CAMERA_NEAR_BLOCKS, HIGHLIGHT_BOX_SIZE, HIGHLIGHT_OPACITY } from './game-tuning';
import { AdaptiveDpr, createRenderer } from './renderer-factory';
import { saveNow } from './save-game';

const GPU_ERROR_FALLBACK_THRESHOLD = 3;

/** Create renderer + scene graph. False = disposed while creating. */
export async function setupRenderer(state: GameState, world: World): Promise<boolean> {
  const { callbacks } = state.args;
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
  if (state.session.isDisposed) {
    await rendererHandle.dispose();
    return false;
  }
  state.rendererHandle = rendererHandle;
  if (rendererHandle.deviceLost) state.session.send({ type: 'device-lost' });
  state.backend = rendererHandle.backend;
  logEvent(state, { kind: 'renderer-ready', backend: rendererHandle.backend });
  const renderer = rendererHandle.renderer;
  state.adaptiveDpr = new AdaptiveDpr(renderer, state.settings.quality);

  const scene = new THREE.Scene();
  state.scene = scene;
  const camera = new THREE.PerspectiveCamera(state.settings.fov, 1, CAMERA_NEAR_BLOCKS, CAMERA_FAR_BLOCKS);
  state.camera = camera;
  scene.add(camera);

  // Single-file build: module workers cannot load from file://, mesh synchronously.
  state.worldRenderer = new WorldRenderer(world, scene, {
    useWorkers: import.meta.env.VITE_SINGLE_FILE !== '1',
  });
  state.worldRenderer.group.position.set(state.windowOrigin.x, 0, state.windowOrigin.z);
  state.sky = new Sky(scene);
  state.particles = new Particles(scene);
  state.viewModel = new ViewModel(camera);
  state.mobRenderer = new MobRenderer();
  scene.add(state.mobRenderer.group);
  state.highlight = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(HIGHLIGHT_BOX_SIZE, HIGHLIGHT_BOX_SIZE, HIGHLIGHT_BOX_SIZE)),
    new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: HIGHLIGHT_OPACITY }),
  );
  state.highlight.visible = false;
  scene.add(state.highlight);
  return true;
}
