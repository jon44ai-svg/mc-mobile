import { summarizeUserAgent } from '../logging/browser';
import { readGpuMetrics, type GpuLike, type GpuMetrics } from './gpu-identity';

export type { GpuMetrics } from './gpu-identity';

/**
 * Browser seam for the metrics snapshot: device, memory and CPU
 * readings the platform actually exposes. Non-standard APIs
 * (performance.memory, navigator.deviceMemory, longtask entries) are
 * feature-detected through narrow structural types; anything absent
 * or throwing becomes null, never a guess. Reading happens only when
 * the user presses Export metrics; nothing is sent anywhere.
 */

export interface JsHeapMetrics {
  readonly usedBytes: number;
  readonly totalBytes: number;
  readonly limitBytes: number;
}

export interface StorageMetrics {
  readonly usageBytes: number | null;
  readonly quotaBytes: number | null;
}

export interface LongTaskMetrics {
  readonly count: number;
  readonly maxMs: number;
  readonly totalMs: number;
}

export interface BrowserEnvironmentMetrics {
  readonly os: string;
  readonly browser: string;
  readonly isMobile: boolean;
  readonly language: string;
  readonly viewportWidth: number | null;
  readonly viewportHeight: number | null;
  readonly screenWidth: number | null;
  readonly screenHeight: number | null;
  readonly devicePixelRatio: number | null;
  readonly maxTouchPoints: number | null;
  readonly hardwareConcurrency: number | null;
  readonly deviceMemoryGb: number | null;
  readonly jsHeap: JsHeapMetrics | null;
  readonly storage: StorageMetrics | null;
  readonly gpu: GpuMetrics;
  readonly longTasks: LongTaskMetrics | null;
}

interface NavigatorLike {
  readonly userAgent: string;
  readonly language: string;
  readonly maxTouchPoints?: number;
  readonly hardwareConcurrency?: number;
  readonly deviceMemory?: number;
  readonly gpu?: GpuLike;
  readonly storage?: { estimate(): Promise<{ usage?: number; quota?: number }> };
}

interface PerformanceLike {
  readonly memory?: { usedJSHeapSize: number; totalJSHeapSize: number; jsHeapSizeLimit: number };
  getEntriesByType?(type: string): readonly { readonly duration: number }[];
}

function positive(value: number | undefined): number | null {
  return value !== undefined && value > 0 ? value : null;
}

function readJsHeap(): JsHeapMetrics | null {
  if (typeof performance === 'undefined') return null;
  const perf: PerformanceLike = performance;
  if (perf.memory === undefined) return null;
  return {
    usedBytes: perf.memory.usedJSHeapSize,
    totalBytes: perf.memory.totalJSHeapSize,
    limitBytes: perf.memory.jsHeapSizeLimit,
  };
}

/** Buffered longtask entries; null where unsupported or none recorded. */
function readLongTasks(): LongTaskMetrics | null {
  if (typeof performance === 'undefined') return null;
  const perf: PerformanceLike = performance;
  if (perf.getEntriesByType === undefined) return null;
  try {
    const entries = perf.getEntriesByType('longtask');
    if (entries.length === 0) return null;
    const durations = entries.map((entry) => entry.duration);
    return {
      count: durations.length,
      maxMs: Math.max(...durations),
      totalMs: durations.reduce((sum, ms) => sum + ms, 0),
    };
  } catch {
    return null;
  }
}

async function readStorage(nav: NavigatorLike): Promise<StorageMetrics | null> {
  if (nav.storage === undefined) return null;
  try {
    const estimate = await nav.storage.estimate();
    return { usageBytes: estimate.usage ?? null, quotaBytes: estimate.quota ?? null };
  } catch {
    return null;
  }
}

export async function readBrowserEnvironmentMetrics(): Promise<BrowserEnvironmentMetrics> {
  const hasNavigator = typeof navigator !== 'undefined';
  const nav: NavigatorLike = hasNavigator ? navigator : { userAgent: '', language: 'unknown' };
  const device = summarizeUserAgent(nav.userAgent);
  const hasWindow = typeof window !== 'undefined';
  return {
    os: hasNavigator ? device.os : 'unknown',
    browser: hasNavigator ? device.browser : 'unknown',
    isMobile: device.isMobile,
    language: nav.language.length > 0 ? nav.language : 'unknown',
    viewportWidth: hasWindow ? window.innerWidth : null,
    viewportHeight: hasWindow ? window.innerHeight : null,
    screenWidth: hasWindow ? window.screen.width : null,
    screenHeight: hasWindow ? window.screen.height : null,
    devicePixelRatio: hasWindow ? window.devicePixelRatio : null,
    maxTouchPoints: nav.maxTouchPoints ?? null,
    hardwareConcurrency: positive(nav.hardwareConcurrency),
    deviceMemoryGb: positive(nav.deviceMemory),
    jsHeap: readJsHeap(),
    storage: await readStorage(nav),
    gpu: await readGpuMetrics(nav.gpu),
    longTasks: readLongTasks(),
  };
}
