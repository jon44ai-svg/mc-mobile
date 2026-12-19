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
import {
  CAMERA_FAR_BLOCKS,
  CAMERA_NEAR_BLOCKS,
  fogRangeForRenderDistance,
  HIGHLIGHT_BOX_SIZE,
  HIGHLIGHT_OPACITY,
} from './game-tuning';
import { registerWorldMetricsProvider } from './metrics-world-port';
import { AdaptiveDpr, createRenderer } from './renderer-factory';
import { saveNow } from './save-game';

const GPU_ERROR_FALLBACK_THRESHOLD = 3;
const TRIANGLES_PER_QUAD = 2;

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
      if (state.gpuErrors < GPU_ERROR_FALLBACK_THRESHOLD || state.rendering?.rendererHandle.backend !== 'webgpu')
        return;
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
  if (rendererHandle.deviceLost) state.session.send({ type: 'device-lost' });
  state.backend = rendererHandle.backend;
  logEvent(state, { kind: 'renderer-ready', backend: rendererHandle.backend });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(state.settings.fov, 1, CAMERA_NEAR_BLOCKS, CAMERA_FAR_BLOCKS);
  scene.add(camera);
  // Single-file build: module workers cannot load from file://, mesh synchronously.
  const worldRenderer = new WorldRenderer(world, scene, {
    useWorkers: import.meta.env.VITE_SINGLE_FILE !== '1',
  });
  worldRenderer.group.position.set(state.windowOrigin.x, 0, state.windowOrigin.z);
  const mobRenderer = new MobRenderer();
  scene.add(mobRenderer.group);
  const highlight = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(HIGHLIGHT_BOX_SIZE, HIGHLIGHT_BOX_SIZE, HIGHLIGHT_BOX_SIZE)),
    new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: HIGHLIGHT_OPACITY }),
  );
  highlight.visible = false;
  scene.add(highlight);
  state.rendering = {
    rendererHandle,
    scene,
    camera,
    worldRenderer,
    sky: new Sky(scene, {
      fogNear: fogRangeForRenderDistance(world.sx).near,
      fogFar: fogRangeForRenderDistance(world.sx).far,
    }),
    particles: new Particles(scene),
    viewModel: new ViewModel(camera),
    mobRenderer,
    highlight,
    adaptiveDpr: new AdaptiveDpr(rendererHandle.renderer, state.settings.quality),
  };
  registerWorldMetricsProvider(() => {
    const stats = worldRenderer.stats;
    const quads = stats.quadsOpaque + stats.quadsTranslucent;
    return {
      chunksLoaded: stats.chunks,
      chunksMeshed: stats.meshedChunks,
      chunksPending: stats.dirtyChunks + stats.pendingJobs,
      quads,
      triangles: quads * TRIANGLES_PER_QUAD,
      meshMsAverage: stats.meshMsAverage,
      meshMsMaximum: stats.meshMsMaximum,
      entityCount: state.mobs?.count() ?? null,
    };
  });
  return true;
}
