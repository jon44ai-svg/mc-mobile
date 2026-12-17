// Type-only (erased at runtime, no second three copy): the legacy
// synchronous overload below is typed as the old WebGLRenderer so the
// pre-integration game.ts still compiles. Delete with the shim.
import type { WebGLRenderer as LegacyWebGLRenderer } from 'three';
import * as THREE from 'three/webgpu';

/**
 * Single seam where the graphics backend is chosen (Dependency
 * Inversion: nothing downstream imports a concrete renderer, and this
 * is the only module that touches `renderer.backend`).
 *
 * WebGPU-first via WebGPURenderer from 'three/webgpu' with its
 * automatic WebGL2 fallback: `await renderer.init()` retries on the
 * WebGL2 backend if WebGPU is unavailable, so a rejected init means
 * neither backend works. `?webgl` (bare flag) or `?backend=webgl`
 * forces WebGL2 for QA; a 'webgpu' preference still falls back rather
 * than stranding the user — the returned `backend` reports reality.
 */

export type BackendKind = 'webgpu' | 'webgl';
export type BackendPreference = 'auto' | 'webgpu' | 'webgl';
export type Quality = 'auto' | 'high' | 'balanced' | 'low';

export interface DeviceLostInfo {
  readonly api: string;
  readonly message: string;
  readonly reason: string | null;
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
  if (params.has('webgl')) return 'webgl';
  const backend = params.get('backend');
  if (backend === 'webgl' || backend === 'webgpu' || backend === 'auto') return backend;
  return fallback;
}

function detectBackend(renderer: THREE.WebGPURenderer): BackendKind {
  const backend: unknown = renderer.backend;
  if (
    typeof backend === 'object' &&
    backend !== null &&
    'isWebGPUBackend' in backend &&
    (backend as { isWebGPUBackend?: unknown }).isWebGPUBackend === true
  ) {
    return 'webgpu';
  }
  return 'webgl';
}

const QUALITY_DPR_CAP: Readonly<Record<Quality, number>> = {
  auto: 2,
  high: 2,
  balanced: 1.5,
  low: 1,
};

/** Initial pixel ratio for a quality tier (adaptive controller refines it). */
export function initialPixelRatio(quality: Quality = 'auto', devicePixelRatio?: number): number {
  const dpr = devicePixelRatio ?? (typeof globalThis !== 'undefined' ? globalThis.devicePixelRatio || 1 : 1);
  return Math.max(0.75, Math.min(dpr, QUALITY_DPR_CAP[quality]));
}

/**
 * Adaptive DPR: the reliable quality lever on both backends (MSAA can
 * be a no-op in WebGPU compatibility mode). Feed it frame times; it
 * steps pixel ratio down under sustained load and back up with
 * hysteresis + cooldown so it does not oscillate.
 */
export class AdaptiveDpr {
  readonly #renderer: THREE.WebGPURenderer;
  readonly #min: number;
  readonly #max: number;
  #current: number;
  #emaMs = 16.7;
  #framesSinceChange = 0;
  #width = 0;
  #height = 0;

  constructor(renderer: THREE.WebGPURenderer, quality: Quality = 'auto') {
    this.#renderer = renderer;
    this.#max = initialPixelRatio(quality);
    this.#min = Math.min(0.75, this.#max);
    this.#current = this.#max;
    renderer.setPixelRatio(this.#current);
  }

  get current(): number {
    return this.#current;
  }

  get max(): number {
    return this.#max;
  }

  /** Call on resize instead of renderer.setSize so DPR reapplies. */
  resize(width: number, height: number): void {
    this.#width = width;
    this.#height = height;
    this.#renderer.setPixelRatio(this.#current);
    this.#renderer.setSize(width, height);
  }

  /** Feed one frame duration; returns the (possibly new) pixel ratio. */
  update(frameMs: number): number {
    if (!(frameMs > 0) || frameMs > 250) return this.#current; // tab-switch spike
    this.#emaMs = this.#emaMs * 0.92 + frameMs * 0.08;
    this.#framesSinceChange++;
    if (this.#framesSinceChange < 45) return this.#current;
    if (this.#emaMs > 19 && this.#current > this.#min) {
      this.#apply(Math.max(this.#min, this.#current - 0.25));
    } else if (this.#emaMs < 12.5 && this.#current < this.#max) {
      this.#apply(Math.min(this.#max, this.#current + 0.25));
    }
    return this.#current;
  }

  #apply(next: number): void {
    this.#current = next;
    this.#framesSinceChange = 0;
    this.#renderer.setPixelRatio(next);
    if (this.#width > 0 && this.#height > 0) this.#renderer.setSize(this.#width, this.#height);
  }
}

async function createRendererAsync(canvas: HTMLCanvasElement, options: CreateRendererOptions): Promise<RendererHandle> {
  const search = options.search ?? (typeof location !== 'undefined' ? location.search : '');
  const preference = parseBackendPreference(search, options.backend ?? 'auto');
  const forcedWebGL = preference === 'webgl';

  const renderer = new THREE.WebGPURenderer({
    canvas,
    antialias: options.antialias !== false,
    powerPreference: 'high-performance',
    forceWebGL: forcedWebGL,
  });
  renderer.setPixelRatio(initialPixelRatio(options.quality ?? 'auto'));

  // Device-loss watchdog, wired before init (a device can be lost
  // during init). Overriding onDeviceLost replaces three's default,
  // which is what stops rendering internally — so we stop the
  // animation loop ourselves first, then notify.
  const callbacks = new Set<(info: DeviceLostInfo) => void>();
  if (options.onDeviceLost) callbacks.add(options.onDeviceLost);
  let lostInfo: DeviceLostInfo | null = null;
  renderer.onDeviceLost = (info) => {
    void renderer.setAnimationLoop(null);
    lostInfo = {
      api: String(info.api ?? 'unknown'),
      message: String(info.message ?? 'Device lost'),
      reason: info.reason === null || info.reason === undefined ? null : String(info.reason),
    };
    for (const callback of Array.from(callbacks)) {
      try {
        callback(lostInfo);
      } catch {
        // A throwing listener must not block the others.
      }
    }
  };
  if (options.onError) {
    const onError = options.onError;
    renderer.onError = (message) => {
      onError(String(message));
    };
  }

  const timeoutMs = options.initTimeoutMs ?? 10_000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      renderer.init(),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`Renderer init timed out after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
  } catch (error) {
    // Do not leak a half-initialized renderer. Recovery (fresh canvas +
    // forced WebGL) is the caller's job: a canvas that vended a webgpu
    // context can never vend webgl2.
    try {
      await renderer.dispose();
    } catch {
      // Already broken; the original error is the useful one.
    }
    throw error;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }

  const handle: RendererHandle = {
    renderer,
    backend: detectBackend(renderer),
    forcedWebGL,
    canvas,
    get deviceLost() {
      return lostInfo !== null;
    },
    onDeviceLost(callback) {
      callbacks.add(callback);
      if (lostInfo !== null) callback(lostInfo);
      return () => {
        callbacks.delete(callback);
      };
    },
    async dispose() {
      await renderer.setAnimationLoop(null);
      callbacks.clear();
      await renderer.dispose();
    },
  };
  return handle;
}

/**
 * Create the renderer. With options: async, returns a RendererHandle
 * (the integrator path). Without options: legacy synchronous shim for
 * the pre-integration game.ts — returns the WebGPURenderer typed as
 * the old WebGLRenderer, with render() no-oped until init resolves.
 * Remove the shim when game.ts goes async.
 */
export function createRenderer(canvas: HTMLCanvasElement, options: CreateRendererOptions): Promise<RendererHandle>;
export function createRenderer(canvas: HTMLCanvasElement): LegacyWebGLRenderer;
export function createRenderer(
  canvas: HTMLCanvasElement,
  options?: CreateRendererOptions,
): Promise<RendererHandle> | LegacyWebGLRenderer {
  if (options !== undefined) return createRendererAsync(canvas, options);

  const search = typeof location !== 'undefined' ? location.search : '';
  const renderer = new THREE.WebGPURenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
    forceWebGL: parseBackendPreference(search) === 'webgl',
  });
  renderer.setPixelRatio(initialPixelRatio('auto'));
  let ready = false;
  const originalRender = renderer.render.bind(renderer);
  renderer.render = (scene: THREE.Object3D, camera: THREE.Camera): void => {
    if (ready) originalRender(scene, camera);
  };
  renderer
    .init()
    .then(() => {
      ready = true;
      return null;
    })
    .catch(() => {
      // Legacy path has no fatal surface; async path reports properly.
      ready = false;
      return null;
    });
  return renderer as unknown as LegacyWebGLRenderer;
}
