/**
 * Spike B v2: Expo + react-native-webgpu (Dawn) + three WebGPURenderer
 * at render-128 equivalent load (128 sections of 16^3, 8x2x8).
 *
 * Streaming meshing, nearest-first, two modes sharing one kernel
 * (src/kernel.ts): `js` time-slices on the Hermes JS thread (default,
 * safe baseline); `worklet` dispatches to a react-native-worklets
 * worker runtime and auto-falls-back to `js` on throw/timeout.
 * Metrics (fps/frame/render/mesh percentiles, streaming vs steady)
 * are on screen and exportable via the Android share sheet.
 * Go/no-go criteria: apps/spike-native/README.md.
 */

import 'fast-text-encoding';

import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import {
  AppState,
  PanResponder,
  PixelRatio,
  Pressable,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type {
  GestureResponderEvent,
  LayoutChangeEvent,
  PanResponderGestureState,
} from 'react-native';
import {
  Canvas,
  cancelAnimationFrame as cancelGpuFrame,
  requestAnimationFrame as requestGpuFrame,
} from 'react-native-webgpu';
import type { CanvasRef } from 'react-native-webgpu';
import { createWorkletRuntime, runOnRuntimeAsync } from 'react-native-worklets';
import type { WorkletRuntime } from 'react-native-worklets';
import * as THREE from 'three/webgpu';

import { meshSection } from './src/kernel';
import type { SectionMesh } from './src/kernel';
import { buildSectionQueue, extractHalo } from './src/mesher';
import type { SectionRef } from './src/mesher';
import { SampleLog, formatReport } from './src/metrics';
import type { MeshMode, RunReport } from './src/metrics';
import { applyPinch, endPinch, pinchSeparation } from './src/pinch';
import type { PinchState } from './src/pinch';
import { createVoxelScene, placeOrbitCamera } from './src/scene';
import { SECTION_COUNT, generateWorld } from './src/world';
import type { VoxelWorld } from './src/world';

type Status =
  | { readonly kind: 'boot'; readonly step: string }
  | { readonly kind: 'running' }
  | { readonly kind: 'error'; readonly message: string };

interface Controls {
  startRun(mode: MeshMode): void;
  shareMetrics(): void;
}

const DPR_CAP = 2;
const DEVICE_TIMEOUT_MS = 15000;
const WORKLET_SECTION_TIMEOUT_MS = 3000;
const STATS_INTERVAL_MS = 500;

function errorText(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return String(error);
}

async function requestDawnDevice(): Promise<{
  device: GPUDevice;
  adapterInfo: string;
}> {
  const gpu = (globalThis as { navigator?: { gpu?: GPU } }).navigator?.gpu;
  if (gpu === undefined) {
    throw new Error(
      'navigator.gpu is undefined — react-native-webgpu native module did not install',
    );
  }
  const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (adapter === null) {
    throw new Error('navigator.gpu.requestAdapter() returned null — no Dawn/Vulkan adapter');
  }
  let adapterInfo = 'adapter info unavailable';
  try {
    const info = adapter.info;
    const backend = (info as { backend?: string }).backend;
    adapterInfo = [info.vendor, info.architecture, info.device, info.description, backend]
      .filter((part) => part !== undefined && part !== '')
      .join(' · ');
    if (adapterInfo === '') adapterInfo = 'adapter present, info fields empty';
  } catch {
    // Adapter info is diagnostic only; device creation is the gate.
  }
  const device = await Promise.race([
    adapter.requestDevice(),
    new Promise<never>((_resolve, reject) => {
      setTimeout(
        () => reject(new Error(`requestDevice() timed out after ${DEVICE_TIMEOUT_MS}ms`)),
        DEVICE_TIMEOUT_MS,
      );
    }),
  ]);
  return { device, adapterInfo };
}

export default function App(): React.JSX.Element {
  const canvasRef = useRef<CanvasRef | null>(null);
  const controlsRef = useRef<Controls | null>(null);
  const [status, setStatus] = useState<Status>({
    kind: 'boot',
    step: 'requesting Dawn device…',
  });
  const [overlayLines, setOverlayLines] = useState<readonly string[]>([]);
  const [layout, setLayout] = useState<{ width: number; height: number } | null>(null);

  // Orbit state lives in refs: gesture updates must not re-render.
  const orbit = useRef<{ yaw: number; pitch: number; touched: boolean; pinch: PinchState }>({
    yaw: 0.7,
    pitch: 0.62,
    touched: false,
    pinch: { distance: 175, separation: 0 },
  });
  const sizeRef = useRef({ width: 0, height: 0, dirty: true });

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        // Grant fires on the first finger, so a pinch baseline can
        // never be seeded here; applyPinch seeds it on the first
        // two-touch move instead (see src/pinch.ts).
        orbit.current.touched = true;
        orbit.current.pinch = endPinch(orbit.current.pinch);
      },
      onPanResponderMove: (event: GestureResponderEvent, gesture: PanResponderGestureState) => {
        const touches = event.nativeEvent.touches;
        if (touches.length === 2) {
          const [a, b] = touches;
          if (a !== undefined && b !== undefined) {
            const separation = pinchSeparation(
              { x: a.pageX, y: a.pageY },
              { x: b.pageX, y: b.pageY },
            );
            orbit.current.pinch = applyPinch(orbit.current.pinch, separation);
          }
          return;
        }
        orbit.current.pinch = endPinch(orbit.current.pinch);
        orbit.current.yaw -= gesture.vx * 0.09;
        orbit.current.pitch = Math.min(
          1.45,
          Math.max(0.08, orbit.current.pitch + gesture.vy * 0.06),
        );
      },
      onPanResponderRelease: () => {
        orbit.current.pinch = endPinch(orbit.current.pinch);
      },
      onPanResponderTerminate: () => {
        orbit.current.pinch = endPinch(orbit.current.pinch);
      },
    }),
  ).current;

  useEffect(() => {
    if (layout === null || layout.width === 0 || layout.height === 0) return;
    sizeRef.current = { width: layout.width, height: layout.height, dirty: true };
  }, [layout]);

  useEffect(() => {
    if (layout === null) return;
    let cancelled = false;
    let rafHandle = 0;
    let renderer: THREE.WebGPURenderer | null = null;
    let voxelScene: ReturnType<typeof createVoxelScene> | null = null;
    let device: GPUDevice | null = null;
    let appStateSub: { remove(): void } | null = null;
    let workletRuntime: WorkletRuntime | null = null;

    const start = async (): Promise<void> => {
      try {
        const context = canvasRef.current?.getContext('webgpu');
        if (context === null || context === undefined) {
          throw new Error('Canvas.getContext("webgpu") returned null after layout');
        }
        const { device: dawnDevice, adapterInfo } = await requestDawnDevice();
        device = dawnDevice;
        if (cancelled) return;
        setStatus({ kind: 'boot', step: 'generating 160x32x160 world (128 window + halo)…' });

        const genStart = performance.now();
        const world: VoxelWorld = generateWorld();
        const worldGenMs = performance.now() - genStart;
        voxelScene = createVoxelScene();

        const dpr = Math.min(PixelRatio.get(), DPR_CAP);
        const nativeCanvas = context.canvas as unknown as {
          width: number;
          height: number;
          clientWidth: number;
          clientHeight: number;
        };
        nativeCanvas.width = Math.round(sizeRef.current.width * dpr);
        nativeCanvas.height = Math.round(sizeRef.current.height * dpr);

        renderer = new THREE.WebGPURenderer({
          antialias: true,
          canvas: context.canvas as unknown as HTMLCanvasElement,
          context,
          device: dawnDevice,
        });
        renderer.setPixelRatio(dpr);
        renderer.setSize(sizeRef.current.width, sizeRef.current.height, false);
        await renderer.init();
        if (cancelled || voxelScene === null || renderer === null) return;
        const scene = voxelScene;
        const gpuRenderer = renderer;

        dawnDevice.lost
          .then((info) => {
            if (!cancelled) {
              setStatus({
                kind: 'error',
                message: `GPUDevice lost: ${info.reason} — ${info.message}`,
              });
            }
          })
          .catch(() => undefined);

        // --- Streaming run state (one run = one mode, remeshable) ---
        let generation = 0;
        let mode: MeshMode = 'js';
        let phase: 'streaming' | 'steady' = 'streaming';
        let queue: SectionRef[] = [];
        let nextIndex = 0;
        let sectionsDone = 0;
        let quads = 0;
        let drawMeshes = 0;
        let streamStartAt = 0;
        let streamWallMs = 0;
        let workletFallback = false;
        let fallbackReason = '';
        const meshLog = new SampleLog();
        const dispatchLog = new SampleLog();
        const streamingFrame = new SampleLog();
        const streamingRender = new SampleLog();
        const steadyFrame = new SampleLog();
        const steadyRender = new SampleLog();

        const finishIfDone = (): void => {
          if (phase === 'streaming' && sectionsDone >= SECTION_COUNT) {
            phase = 'steady';
            streamWallMs = performance.now() - streamStartAt;
            steadyFrame.reset();
            steadyRender.reset();
          }
        };

        const acceptSection = (mesh: SectionMesh): void => {
          drawMeshes += scene.addSection(mesh);
          quads += mesh.opaqueQuads + mesh.waterQuads;
          sectionsDone++;
          finishIfDone();
        };

        const meshOneOnJsThread = (): void => {
          const section = queue[nextIndex];
          if (section === undefined) return;
          nextIndex++;
          const halo = extractHalo(world, section);
          const t0 = performance.now();
          const mesh = meshSection(halo, section.originX, section.originY, section.originZ);
          meshLog.push(performance.now() - t0);
          acceptSection(mesh);
        };

        const runWorkletLoop = async (runGeneration: number): Promise<void> => {
          try {
            if (workletRuntime === null) {
              workletRuntime = createWorkletRuntime({ name: 'voxel-mesher' });
            }
            const runtime = workletRuntime;
            while (!cancelled && runGeneration === generation && nextIndex < queue.length) {
              const section = queue[nextIndex];
              if (section === undefined) break;
              const halo = extractHalo(world, section);
              const dispatchStart = performance.now();
              const mesh = await Promise.race([
                runOnRuntimeAsync(
                  runtime,
                  meshSection,
                  halo,
                  section.originX,
                  section.originY,
                  section.originZ,
                ),
                new Promise<never>((_resolve, reject) => {
                  setTimeout(
                    () =>
                      reject(
                        new Error(
                          `worklet section timed out after ${WORKLET_SECTION_TIMEOUT_MS}ms`,
                        ),
                      ),
                    WORKLET_SECTION_TIMEOUT_MS,
                  );
                }),
              ]);
              // A remesh (or fallback) may have superseded this result.
              if (cancelled || runGeneration !== generation || mode !== 'worklet') return;
              if (queue[nextIndex] !== section) return;
              nextIndex++;
              dispatchLog.push(performance.now() - dispatchStart);
              meshLog.push(mesh.meshMs);
              acceptSection(mesh);
            }
          } catch (error) {
            if (cancelled || runGeneration !== generation) return;
            // Fall back to JS-thread streaming for the remaining
            // sections; the frame loop picks them up next frame.
            workletFallback = true;
            fallbackReason = errorText(error);
            mode = 'js';
          }
        };

        const startRun = (nextMode: MeshMode): void => {
          generation++;
          mode = nextMode;
          phase = 'streaming';
          queue = buildSectionQueue();
          nextIndex = 0;
          sectionsDone = 0;
          quads = 0;
          drawMeshes = 0;
          streamWallMs = 0;
          workletFallback = false;
          fallbackReason = '';
          meshLog.reset();
          dispatchLog.reset();
          streamingFrame.reset();
          streamingRender.reset();
          steadyFrame.reset();
          steadyRender.reset();
          scene.clearSections();
          streamStartAt = performance.now();
          if (mode === 'worklet') void runWorkletLoop(generation);
        };

        const buildReport = (): RunReport => ({
          mode,
          workletFallback,
          fallbackReason,
          sectionsDone,
          sectionsTotal: SECTION_COUNT,
          quads,
          drawMeshes,
          streamWallMs:
            phase === 'steady' ? streamWallMs : performance.now() - streamStartAt,
          worldGenMs,
          mesh: meshLog.summary(),
          dispatch: dispatchLog.summary(),
          streamingFrame: streamingFrame.summary(),
          streamingRender: streamingRender.summary(),
          steadyFrame: steadyFrame.summary(),
          steadyRender: steadyRender.summary(),
          adapter: adapterInfo,
          canvasPx: `${nativeCanvas.width}x${nativeCanvas.height} @dpr${dpr.toFixed(2)}`,
        });

        controlsRef.current = {
          startRun,
          shareMetrics: () => {
            void Share.share({ message: formatReport(buildReport()) }).catch(
              () => undefined,
            );
          },
        };

        setStatus({ kind: 'running' });
        startRun('js');

        let lastFrameAt = performance.now();
        let lastStatsAt = 0;
        let prevPhase: 'streaming' | 'steady' = 'streaming';
        let running = AppState.currentState === 'active';

        const frame = (): void => {
          if (cancelled) return;
          const now = performance.now();
          const deltaMs = now - lastFrameAt;
          lastFrameAt = now;
          // Attribute the interval to the phase that produced it
          // (JS meshing in frame N delays frame N+1's start).
          if (deltaMs > 0 && deltaMs < 2000) {
            (prevPhase === 'streaming' ? streamingFrame : steadyFrame).push(deltaMs);
          }

          if (sizeRef.current.dirty && sizeRef.current.width > 0) {
            sizeRef.current.dirty = false;
            nativeCanvas.width = Math.round(sizeRef.current.width * dpr);
            nativeCanvas.height = Math.round(sizeRef.current.height * dpr);
            gpuRenderer.setSize(sizeRef.current.width, sizeRef.current.height, false);
            scene.camera.aspect = sizeRef.current.width / sizeRef.current.height;
            scene.camera.updateProjectionMatrix();
          }

          // JS mode: at most one section per frame (time-sliced
          // streaming). Its cost lands in the next frame interval,
          // which is exactly the jank being measured.
          if (phase === 'streaming' && mode === 'js') meshOneOnJsThread();
          prevPhase = phase;

          if (!orbit.current.touched) orbit.current.yaw += deltaMs * 0.00006;
          placeOrbitCamera(
            scene.camera,
            orbit.current.yaw,
            orbit.current.pitch,
            orbit.current.pinch.distance,
          );

          const renderStart = performance.now();
          gpuRenderer.render(scene.scene, scene.camera);
          context.present();
          const renderMs = performance.now() - renderStart;
          (phase === 'streaming' ? streamingRender : steadyRender).push(renderMs);

          if (now - lastStatsAt > STATS_INTERVAL_MS) {
            lastStatsAt = now;
            const report = buildReport();
            const frameSummary =
              phase === 'steady' ? report.steadyFrame : report.streamingFrame;
            const renderSummary =
              phase === 'steady' ? report.steadyRender : report.streamingRender;
            const fps = (frameMs: number): string =>
              frameMs > 0 ? (1000 / frameMs).toFixed(0) : '–';
            setOverlayLines([
              `mode ${report.mode}${report.workletFallback ? ' (worklet FALLBACK)' : ''} · ` +
                `${phase} ${sectionsDone}/${SECTION_COUNT} sections · ${quads} quads · ${drawMeshes} meshes`,
              `${phase} fps p50 ${fps(frameSummary.p50)} p95 ${fps(frameSummary.p95)} · ` +
                `frame p50 ${frameSummary.p50.toFixed(1)}ms p95 ${frameSummary.p95.toFixed(1)}ms · ` +
                `renderCpu p50 ${renderSummary.p50.toFixed(1)}ms p95 ${renderSummary.p95.toFixed(1)}ms`,
              `mesh/section p50 ${report.mesh.p50.toFixed(1)}ms p95 ${report.mesh.p95.toFixed(1)}ms ` +
                `max ${report.mesh.max.toFixed(1)}ms total ${report.mesh.total.toFixed(0)}ms · ` +
                `streamWall ${(report.streamWallMs / 1000).toFixed(1)}s`,
              `${report.canvasPx} · adapter: ${adapterInfo}`,
              phase === 'steady'
                ? 'streaming done — pinch in/out, orbit ~30s, then Share metrics'
                : 'streaming… drag to orbit, pinch to zoom',
            ]);
          }
          if (running) rafHandle = requestGpuFrame(frame);
        };

        appStateSub = AppState.addEventListener('change', (next) => {
          if (next === 'active' && !running && !cancelled) {
            running = true;
            lastFrameAt = performance.now();
            rafHandle = requestGpuFrame(frame);
          } else if (next !== 'active') {
            running = false;
            cancelGpuFrame(rafHandle);
          }
        });

        rafHandle = requestGpuFrame(frame);
      } catch (error) {
        if (!cancelled) setStatus({ kind: 'error', message: errorText(error) });
      }
    };

    void start();

    return () => {
      cancelled = true;
      controlsRef.current = null;
      cancelGpuFrame(rafHandle);
      appStateSub?.remove();
      if (renderer !== null) {
        void renderer.setAnimationLoop(null);
        void renderer.dispose();
      }
      voxelScene?.dispose();
      device?.destroy();
    };
    // Init exactly once, after first layout gives the canvas a size.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout === null]);

  const onLayout = (event: LayoutChangeEvent): void => {
    const { width, height } = event.nativeEvent.layout;
    setLayout((prev) =>
      prev !== null && prev.width === width && prev.height === height
        ? prev
        : { width, height },
    );
  };

  return (
    <View style={styles.root} onLayout={onLayout}>
      <StatusBar style="light" />
      <Canvas ref={canvasRef} style={styles.canvas} android={{ opaque: true }} />
      <View style={styles.touchLayer} {...panResponder.panHandlers} />
      <View style={styles.overlay} pointerEvents="none">
        <Text style={styles.title}>Voxel Spike Native v2 — render-128</Text>
        {status.kind === 'boot' && <Text style={styles.line}>{status.step}</Text>}
        {status.kind === 'running' &&
          overlayLines.map((line, index) => (
            <Text key={index} style={styles.line}>
              {line}
            </Text>
          ))}
        {status.kind === 'error' && (
          <View style={styles.errorBox}>
            <Text style={styles.errorTitle}>WebGPU device failed (go/no-go evidence)</Text>
            <Text style={styles.errorText}>{status.message}</Text>
            <Text style={styles.errorText}>
              Screenshot this screen — it is the Spike B v2 result if Dawn cannot start here.
            </Text>
          </View>
        )}
      </View>
      {status.kind === 'running' && (
        <View style={styles.buttonRow}>
          <Pressable
            style={styles.button}
            onPress={() => controlsRef.current?.shareMetrics()}
          >
            <Text style={styles.buttonText}>Share metrics</Text>
          </Pressable>
          <Pressable
            style={styles.button}
            onPress={() => controlsRef.current?.startRun('js')}
          >
            <Text style={styles.buttonText}>Remesh: JS</Text>
          </Pressable>
          <Pressable
            style={styles.button}
            onPress={() => controlsRef.current?.startRun('worklet')}
          >
            <Text style={styles.buttonText}>Remesh: worklet</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#87b5d9' },
  canvas: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  touchLayer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  overlay: {
    position: 'absolute',
    top: 44,
    left: 12,
    right: 12,
    backgroundColor: 'rgba(8, 24, 32, 0.72)',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  title: { color: '#ffffff', fontSize: 16, fontWeight: '700', marginBottom: 4 },
  line: { color: '#d7eef7', fontSize: 13, lineHeight: 18 },
  errorBox: { marginTop: 6 },
  errorTitle: { color: '#ffb3a7', fontSize: 15, fontWeight: '700', marginBottom: 4 },
  errorText: { color: '#ffe3dc', fontSize: 13, lineHeight: 18 },
  buttonRow: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 36,
    flexDirection: 'row',
    gap: 8,
  },
  button: {
    flex: 1,
    backgroundColor: 'rgba(8, 24, 32, 0.85)',
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
  },
  buttonText: { color: '#ffffff', fontSize: 14, fontWeight: '700' },
});
