import type { MetricsCaptureContext } from './metrics-session';
import type { MetricsSnapshot } from './metrics-snapshot';

/**
 * Human-readable rendering of a metrics snapshot, plus the single
 * export payload: summary, marker line, then pretty JSON. Clipboard
 * copy and file download share this exact text.
 */

export const METRICS_JSON_MARKER = '--- JSON ---';

const JSON_INDENT_SPACES = 2;
const BYTES_PER_KIB = 1024;
const BYTES_PER_MIB = BYTES_PER_KIB * BYTES_PER_KIB;
const DECIMAL_PLACES = 1;
const COORD_DECIMAL_PLACES = 1;

function show(value: number | string | null, unit = ''): string {
  if (value === null) return 'unavailable';
  const text = typeof value === 'number' ? value.toFixed(DECIMAL_PLACES) : value;
  return `${text}${unit}`;
}

function showInt(value: number | null, unit = ''): string {
  return value === null ? 'unavailable' : `${Math.round(value)}${unit}`;
}

function showMib(bytes: number | null): string {
  return bytes === null ? 'unavailable' : `${(bytes / BYTES_PER_MIB).toFixed(DECIMAL_PLACES)} MiB`;
}

function captureLine(snapshot: MetricsSnapshot): string {
  const capture = snapshot.capture;
  if (capture.context === 'live-game') return 'Capture: live game session';
  if (capture.context === 'last-session') {
    return (
      `Capture: last game session, captured ${show(capture.sessionCapturedAt)} ` +
      '(exported from outside the game; device/settings below are current)'
    );
  }
  return 'Capture: no game session yet — play a world, then export again for FPS/world readings';
}

function fpsLine(snapshot: MetricsSnapshot): string {
  const fps = snapshot.performance.fps;
  if (fps === null) {
    const current = snapshot.performance.fpsCurrent;
    if (current !== null) {
      return `FPS current ${show(current)} (history unavailable: FPS displays were off while playing)`;
    }
    return 'FPS: unavailable (no sampled gameplay yet)';
  }
  return (
    `FPS current ${show(fps.current)} / avg ${show(fps.average)} / min ${show(fps.minimum)} / ` +
    `1% low ${show(fps.onePercentLow)} (${fps.sampleCount} samples)`
  );
}

function memoryLine(snapshot: MetricsSnapshot): string {
  const heap = snapshot.memory.jsHeap;
  const heapText =
    heap === null
      ? 'JS heap unavailable'
      : `JS heap ${showMib(heap.usedBytes)} used / ${showMib(heap.totalBytes)} total / ${showMib(heap.limitBytes)} limit`;
  return `Memory: ${heapText}; device memory ${show(snapshot.memory.deviceMemoryGb, ' GB')}; storage usage ${showMib(snapshot.memory.storage?.usageBytes ?? null)}`;
}

function gpuLine(snapshot: MetricsSnapshot): string {
  const gpu = snapshot.gpu;
  const adapter = gpu.adapterDescription ?? gpu.adapterDevice ?? gpu.adapterVendor;
  return (
    `GPU: backend ${show(snapshot.backend.active)} (preference ${snapshot.backend.preference}), ` +
    `WebGPU ${gpu.webgpuAvailable ? 'available' : 'unavailable'}, adapter ${show(adapter)}, ` +
    `WebGL renderer ${show(gpu.webglRenderer)}, usage unavailable in browsers`
  );
}

function worldLine(snapshot: MetricsSnapshot): string {
  const world = snapshot.world;
  const coords =
    world.coords === null
      ? 'unavailable'
      : [world.coords.x, world.coords.y, world.coords.z].map((axis) => axis.toFixed(COORD_DECIMAL_PLACES)).join(', ');
  return (
    `World: ${show(world.mode)} at (${coords}), chunks loaded ${showInt(world.chunksLoaded)} / ` +
    `meshed ${showInt(world.chunksMeshed)} / pending ${showInt(world.chunksPending)}, ` +
    `quads ${showInt(world.quads)}, triangles ${showInt(world.triangles)}, entities ${showInt(world.entityCount)}, ` +
    `mesh avg ${show(world.meshMsAverage, ' ms')} / max ${show(world.meshMsMaximum, ' ms')}`
  );
}

export function formatMetricsSummary(snapshot: MetricsSnapshot): string {
  const device = snapshot.device;
  const perf = snapshot.performance;
  const longTasks = snapshot.cpu.longTasks;
  const lines = [
    `Voxel Sandbox metrics v${snapshot.appVersion} — ${snapshot.capturedAt}`,
    captureLine(snapshot),
    `Device: ${device.os} / ${device.browser}${device.isMobile ? ' (mobile)' : ''}, ` +
      `viewport ${showInt(device.viewportWidth)}x${showInt(device.viewportHeight)} @ DPR ${show(device.devicePixelRatio)}`,
    gpuLine(snapshot),
    fpsLine(snapshot),
    `Frame time (derived from FPS samples): p50 ${show(perf.frameMsP50, ' ms')} / p95 ${show(perf.frameMsP95, ' ms')}; ` +
      `render-phase CPU ${show(perf.renderMs, ' ms')} / simulation CPU ${show(perf.cpuMs, ' ms')} ` +
      '(smoothed main-thread time; GPU time and CPU/GPU usage % are not exposed by browsers)',
    memoryLine(snapshot),
    `CPU: ${showInt(snapshot.cpu.hardwareConcurrency)} logical cores; long tasks ` +
      (longTasks === null
        ? 'unavailable'
        : `${longTasks.count} (max ${show(longTasks.maxMs, ' ms')}, total ${show(longTasks.totalMs, ' ms')})`),
    worldLine(snapshot),
    `Settings: quality ${snapshot.settings.quality}, FOV ${showInt(snapshot.settings.fov)}, ` +
      `backend preference ${snapshot.settings.backend}`,
    `Unavailable fields: ${snapshot.unavailable.length > 0 ? snapshot.unavailable.join(', ') : 'none'}`,
  ];
  return lines.join('\n');
}

/** The one export payload: summary + marker + JSON, copy == download. */
export function serializeMetricsExport(snapshot: MetricsSnapshot): string {
  const json = JSON.stringify(snapshot, null, JSON_INDENT_SPACES);
  return `${formatMetricsSummary(snapshot)}\n\n${METRICS_JSON_MARKER}\n${json}\n`;
}

const SESSION_NOTES: Readonly<Record<MetricsCaptureContext, string>> = {
  'live-game': '',
  'last-session': ' (last game session)',
  'no-session': ' (no game session yet — play a world first for FPS/world readings)',
};

/** Toast text for a finished export, naming the capture context. */
export function formatMetricsExportMessage(outcome: {
  readonly copied: boolean;
  readonly downloaded: boolean;
  readonly context: MetricsCaptureContext;
}): string {
  const note = SESSION_NOTES[outcome.context];
  if (outcome.copied) return `Metrics copied and downloaded${note} — paste or attach them`;
  if (outcome.downloaded) return `Metrics downloaded${note}; copy failed — attach the file instead`;
  return 'Metrics export failed — nothing was copied or downloaded';
}
