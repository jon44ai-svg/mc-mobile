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
  const webglFlag = params.get('webgl');
  if (webglFlag !== null && webglFlag !== '0' && webglFlag !== 'false') return 'webgl';
  const backend = params.get('backend')?.toLowerCase();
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
  const raw = devicePixelRatio ?? (typeof globalThis !== 'undefined' ? globalThis.devicePixelRatio || 1 : 1);
  const dpr = Number.isFinite(raw) && raw > 0 ? raw : 1;
  const cap = QUALITY_DPR_CAP[quality] ?? 2;
  return Math.min(cap, Math.max(Math.min(0.75, dpr), Math.min(dpr, cap)));
}

/**
 * Adaptive DPR: the reliable quality lever on both backends (MSAA can
 * be a no-op in WebGPU compatibility mode). Feed it frame times; it
 * steps pixel ratio down under sustained load and back up with
 * hysteresis + cooldown so it does not oscillate.
 */
export class AdaptiveDpr {
  readonly #renderer: THREE.WebGPURenderer;
  #quality: Quality;
  #min: number;
  #max: number;
  #current: number;
  #emaMs = 16.7;
  #baselineMs = 16.7;
  #framesSinceChange = 0;
  #width = 0;
  #height = 0;

  constructor(renderer: THREE.WebGPURenderer, quality: Quality = 'auto') {
    this.#renderer = renderer;
    this.#quality = quality;
    this.#max = initialPixelRatio(quality);
    this.#min = Math.min(0.75, this.#max);
    this.#current = this.#max;
    renderer.setPixelRatio(this.#current);
  }

  /** Apply a quality change to the running renderer. */
  setQuality(quality: Quality): void {
    this.#quality = quality;
    this.#max = initialPixelRatio(quality);
    this.#min = Math.min(0.75, this.#max);
    this.#apply(Math.min(this.#current, this.#max));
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
    // Re-read the DPR cap (zoom / fold / display change) on resize.
    this.#max = initialPixelRatio(this.#quality);
    this.#min = Math.min(0.75, this.#max);
    this.#current = Math.min(this.#current, this.#max);
    this.#renderer.setPixelRatio(this.#current);
    // updateStyle=false: CSS owns the canvas box; inline px would freeze
    // clientWidth and break every subsequent resize/rotation.
    this.#renderer.setSize(width, height, false);
  }

  /** Feed one frame duration; returns the (possibly new) pixel ratio. */
  update(frameMs: number): number {
    if (!Number.isFinite(frameMs) || frameMs <= 0) return this.#current;
    const sample = Math.min(frameMs, 100); // clamp tab-switch spikes, don't go blind
    this.#baselineMs = Math.min(this.#baselineMs * 1.001, sample);
    this.#emaMs = this.#emaMs * 0.92 + sample * 0.08;
    this.#framesSinceChange++;
    if (this.#framesSinceChange < 45) return this.#current;
    // Compare against the vsync baseline: at 60Hz frameMs can never go
    // below ~16.7, so an absolute step-up threshold is unreachable.
    if (this.#emaMs > this.#baselineMs * 1.35 && this.#current > this.#min) {
      this.#apply(Math.max(this.#min, this.#current - 0.25));
    } else if (this.#emaMs < this.#baselineMs * 1.12 && this.#current < this.#max) {
      this.#apply(Math.min(this.#max, this.#current + 0.25));
    }
    return this.#current;
  }

  #apply(next: number): void {
    this.#current = next;
    this.#framesSinceChange = 0;
    this.#renderer.setPixelRatio(next);
    if (this.#width > 0 && this.#height > 0) this.#renderer.setSize(this.#width, this.#height, false);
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
  const originalOnDeviceLost = renderer.onDeviceLost.bind(renderer);
  renderer.onDeviceLost = (info) => {
    if (lostInfo !== null) return; // notify once
    // Preserve three's invariant (_isDeviceLost gates render/compute).
    try {
      originalOnDeviceLost(info);
    } catch {
      // Still stop the loop and notify below.
    }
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
    // Never await dispose here: three's dispose awaits a hung init,
    // which is exactly the failure the watchdog exists to escape.
    void renderer.dispose().catch(() => undefined);
    throw error;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }

  let disposed = false;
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
      if (lostInfo !== null) {
        try {
          callback(lostInfo);
        } catch {
          // Listener errors stay isolated.
        }
      }
      return () => {
        callbacks.delete(callback);
      };
    },
    async dispose() {
      if (disposed) return;
      disposed = true;
      await renderer.setAnimationLoop(null);
      callbacks.clear();
      await renderer.dispose();
    },
  };
  return handle;
}

/**
 * Create the renderer: async, WebGPU-first with automatic WebGL2
 * fallback, returns a RendererHandle reporting the real backend.
 */
export function createRenderer(
  canvas: HTMLCanvasElement,
  options: CreateRendererOptions = {},
): Promise<RendererHandle> {
  return createRendererAsync(canvas, options);
}
