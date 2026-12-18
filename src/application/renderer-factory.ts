import * as THREE from 'three/webgpu';

import { initialPixelRatio } from '../infrastructure/render/adaptive-dpr';
import type { Quality } from '../infrastructure/render/adaptive-dpr';

export { AdaptiveDpr, initialPixelRatio } from '../infrastructure/render/adaptive-dpr';
export type { Quality } from '../infrastructure/render/adaptive-dpr';

/**
 * The one seam where the graphics backend is chosen: WebGPU-first via
 * three's WebGPURenderer (which itself falls back to WebGL2 when WebGPU
 * is unavailable). If init fails, hangs past the watchdog, or the
 * device is lost during init, we retry once with WebGL2 forced on the
 * same canvas — that succeeds whenever the failed attempt never took a
 * webgpu context (the common adapter-request hang). Only a failed
 * retry rejects, so callers never start a loop on a dead device.
 */

export type BackendKind = 'webgpu' | 'webgl';

const DEFAULT_INIT_TIMEOUT_MS = 10_000;
export type BackendPreference = 'auto' | 'webgpu' | 'webgl';

export interface DeviceLostInfo {
  readonly api: string;
  readonly message: string;
  readonly reason: string | null;
}

export interface RendererParams {
  readonly canvas: HTMLCanvasElement;
  readonly antialias: boolean;
  readonly forceWebGL: boolean;
}

export interface CreateRendererOptions {
  readonly backend?: BackendPreference;
  readonly quality?: Quality;
  readonly antialias?: boolean;
  /** Query string override (tests); defaults to location.search. */
  readonly search?: string;
  readonly onDeviceLost?: (info: DeviceLostInfo) => void;
  readonly onError?: (message: string) => void;
  /** Init watchdog; some Android adapter requests hang. Default 10s. */
  readonly initTimeoutMs?: number;
  /** Injectable for tests; defaults to three's WebGPURenderer. */
  readonly createRenderer?: (params: RendererParams) => THREE.WebGPURenderer;
}

export interface RendererHandle {
  readonly renderer: THREE.WebGPURenderer;
  /** What we actually got, after any fallback. */
  readonly backend: BackendKind;
  readonly forcedWebGL: boolean;
  readonly canvas: HTMLCanvasElement;
  readonly deviceLost: boolean;
  /** Register a device/context-loss callback; returns unsubscribe. */
  onDeviceLost(callback: (info: DeviceLostInfo) => void): () => void;
  dispose(): Promise<void>;
}

/** Parse `?webgl` / `?backend=...`; unknown values fall back, never throw. */
export function parseBackendPreference(search: string, fallback: BackendPreference = 'auto'): BackendPreference {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const webglFlag = params.get('webgl');
  if (webglFlag !== null && webglFlag !== '0' && webglFlag !== 'false') return 'webgl';
  const backend = params.get('backend')?.toLowerCase();
  if (backend === 'webgl' || backend === 'webgpu' || backend === 'auto') return backend;
  return fallback;
}

function detectBackend(renderer: THREE.WebGPURenderer): BackendKind {
  const backend: unknown = renderer.backend;
  if (typeof backend === 'object' && backend !== null && 'isWebGPUBackend' in backend) {
    return backend.isWebGPUBackend === true ? 'webgpu' : 'webgl';
  }
  return 'webgl';
}

interface Attempt {
  readonly renderer: THREE.WebGPURenderer;
  readonly forcedWebGL: boolean;
  readonly lostInfo: () => DeviceLostInfo | null;
  readonly onDeviceLost: RendererHandle['onDeviceLost'];
}

/**
 * One init attempt. Device-lost/error callbacks stay buffered until
 * init succeeds: a failed attempt that is about to be retried must not
 * tell the app the device died (it would pause/fatal before recovery).
 */
async function attemptInit(
  canvas: HTMLCanvasElement,
  options: CreateRendererOptions,
  forceWebGL: boolean,
): Promise<Attempt> {
  const create =
    options.createRenderer ??
    ((params: RendererParams) => new THREE.WebGPURenderer({ ...params, powerPreference: 'high-performance' }));
  const renderer = create({ canvas, antialias: options.antialias !== false, forceWebGL });
  renderer.setPixelRatio(initialPixelRatio(options.quality ?? 'auto'));

  const callbacks = new Set<(info: DeviceLostInfo) => void>();
  if (options.onDeviceLost) callbacks.add(options.onDeviceLost);
  const state: { lost: DeviceLostInfo | null } = { lost: null };
  let live = false;
  const notify = (info: DeviceLostInfo): void => {
    // Copy: listeners may unsubscribe during notify.
    for (const callback of Array.from(callbacks)) {
      try {
        callback(info);
      } catch {
        // A throwing listener must not block the others.
      }
    }
  };
  // Overriding onDeviceLost replaces three's default, which is what
  // stops rendering internally — stop the loop ourselves, then notify.
  const originalOnDeviceLost = renderer.onDeviceLost.bind(renderer);
  renderer.onDeviceLost = (info) => {
    if (state.lost !== null) return;
    try {
      originalOnDeviceLost(info);
    } catch {
      // Still stop the loop and record the loss below.
    }
    void renderer.setAnimationLoop(null);
    state.lost = {
      api: String(info.api ?? 'unknown'),
      message: String(info.message ?? 'Device lost'),
      reason: info.reason === null || info.reason === undefined ? null : String(info.reason),
    };
    if (live) notify(state.lost);
  };
  if (options.onError) {
    const onError = options.onError;
    renderer.onError = (message) => {
      if (live) onError(String(message));
    };
  }

  const timeoutMs =
    options.initTimeoutMs !== undefined && Number.isFinite(options.initTimeoutMs) && options.initTimeoutMs > 0
      ? options.initTimeoutMs
      : DEFAULT_INIT_TIMEOUT_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      renderer.init(),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`Renderer init timed out after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
    if (state.lost !== null) {
      throw new Error(`Graphics device lost during init (${state.lost.api}): ${state.lost.message}`);
    }
  } catch (error) {
    // Never await dispose: three's dispose awaits a hung init, which is
    // exactly the failure the watchdog exists to escape.
    void renderer.setAnimationLoop(null);
    void renderer.dispose().catch(() => undefined);
    throw error;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }

  live = true;
  return {
    renderer,
    forcedWebGL: forceWebGL,
    lostInfo: () => state.lost,
    onDeviceLost: (callback) => {
      callbacks.add(callback);
      if (state.lost !== null) {
        try {
          callback(state.lost);
        } catch {
          // Listener errors stay isolated.
        }
      }
      return () => {
        callbacks.delete(callback);
      };
    },
  };
}

export async function createRenderer(
  canvas: HTMLCanvasElement,
  options: CreateRendererOptions = {},
): Promise<RendererHandle> {
  const search = options.search ?? (typeof location !== 'undefined' ? location.search : '');
  const preference = parseBackendPreference(search, options.backend ?? 'auto');
  let attempt: Attempt;
  try {
    attempt = await attemptInit(canvas, options, preference === 'webgl');
  } catch (firstError) {
    if (preference === 'webgl') throw firstError;
    try {
      attempt = await attemptInit(canvas, options, true);
    } catch (retryError) {
      const firstDetail = firstError instanceof Error ? firstError.message : String(firstError);
      throw new Error(`Renderer init failed (${firstDetail}) and WebGL2 fallback failed`, { cause: retryError });
    }
  }

  const { renderer } = attempt;
  let disposePromise: Promise<void> | null = null;
  return {
    renderer,
    backend: detectBackend(renderer),
    forcedWebGL: attempt.forcedWebGL,
    canvas,
    get deviceLost() {
      return attempt.lostInfo() !== null;
    },
    onDeviceLost: attempt.onDeviceLost,
    dispose() {
      // Concurrent callers share one disposal; a failed disposal can retry.
      disposePromise ??= (async () => {
        await renderer.setAnimationLoop(null);
        await renderer.dispose();
      })().catch((error: unknown) => {
        disposePromise = null;
        throw error;
      });
      return disposePromise;
    },
  };
}
