/**
 * GPU identity seam for the metrics snapshot: WebGPU adapter info and
 * unmasked WebGL vendor/renderer, where the platform exposes them.
 * Browsers deliberately mask these on some platforms; absent or empty
 * values become null, never a guess. GPU usage % is not exposed to
 * web pages at all, so it is reported unavailable by the snapshot.
 */

export interface GpuMetrics {
  readonly webgpuAvailable: boolean;
  readonly adapterVendor: string | null;
  readonly adapterArchitecture: string | null;
  readonly adapterDevice: string | null;
  readonly adapterDescription: string | null;
  readonly webglVendor: string | null;
  readonly webglRenderer: string | null;
}

interface AdapterInfoLike {
  readonly vendor?: string;
  readonly architecture?: string;
  readonly device?: string;
  readonly description?: string;
}

export interface GpuLike {
  requestAdapter(): Promise<{ readonly info?: AdapterInfoLike } | null>;
}

interface GlLike {
  getExtension(name: 'WEBGL_debug_renderer_info'): {
    UNMASKED_VENDOR_WEBGL: number;
    UNMASKED_RENDERER_WEBGL: number;
  } | null;
  getExtension(name: 'WEBGL_lose_context'): { loseContext(): void } | null;
  getParameter(parameter: number): unknown;
}

function nonEmpty(value: string | undefined): string | null {
  return value !== undefined && value.length > 0 ? value : null;
}

function glString(gl: GlLike, parameter: number): string | null {
  const value: unknown = gl.getParameter(parameter);
  return typeof value === 'string' ? nonEmpty(value) : null;
}

/** Unmasked WebGL vendor/renderer via a throwaway context, released after. */
function readWebglIdentity(): { vendor: string | null; renderer: string | null } {
  if (typeof document === 'undefined') return { vendor: null, renderer: null };
  try {
    const canvas = document.createElement('canvas');
    const gl: GlLike | null = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    if (gl === null) return { vendor: null, renderer: null };
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    const identity =
      debugInfo === null
        ? { vendor: null, renderer: null }
        : {
            vendor: glString(gl, debugInfo.UNMASKED_VENDOR_WEBGL),
            renderer: glString(gl, debugInfo.UNMASKED_RENDERER_WEBGL),
          };
    const loseContext = gl.getExtension('WEBGL_lose_context');
    if (loseContext !== null) loseContext.loseContext();
    return identity;
  } catch {
    return { vendor: null, renderer: null };
  }
}

export async function readGpuMetrics(gpu: GpuLike | undefined): Promise<GpuMetrics> {
  const webgl = readWebglIdentity();
  const base: GpuMetrics = {
    webgpuAvailable: false,
    adapterVendor: null,
    adapterArchitecture: null,
    adapterDevice: null,
    adapterDescription: null,
    webglVendor: webgl.vendor,
    webglRenderer: webgl.renderer,
  };
  if (gpu === undefined) return base;
  try {
    const adapter = await gpu.requestAdapter();
    if (adapter === null) return { ...base, webgpuAvailable: true };
    const info = adapter.info;
    return {
      ...base,
      webgpuAvailable: true,
      adapterVendor: nonEmpty(info?.vendor),
      adapterArchitecture: nonEmpty(info?.architecture),
      adapterDevice: nonEmpty(info?.device),
      adapterDescription: nonEmpty(info?.description),
    };
  } catch {
    return base;
  }
}
