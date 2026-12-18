/**
 * Spike B: Expo + react-native-webgpu (Dawn) + three WebGPURenderer.
 *
 * Renders 3x3 voxel chunks (16^3 each) with a procedural atlas,
 * per-vertex AO + day tint, touch-drag orbit, and an fps / frame-time
 * / Hermes meshing-time overlay. Device-creation failure lands on an
 * error screen with the exact message (go/no-go evidence for Jo's
 * realme RMX3741), never a silent black screen.
 */

import 'fast-text-encoding';

import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import {
  AppState,
  PanResponder,
  PixelRatio,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { GestureResponderEvent, LayoutChangeEvent, PanResponderGestureState } from 'react-native';
import {
  Canvas,
  cancelAnimationFrame as cancelGpuFrame,
  requestAnimationFrame as requestGpuFrame,
} from 'react-native-webgpu';
import type { CanvasRef } from 'react-native-webgpu';
import * as THREE from 'three/webgpu';

import { meshAllChunks } from './src/mesher';
import { applyPinch, endPinch, pinchSeparation } from './src/pinch';
import type { PinchState } from './src/pinch';
import { buildVoxelScene, placeOrbitCamera } from './src/scene';
import { generateWorld } from './src/world';

type Status =
  | { readonly kind: 'boot'; readonly step: string }
  | { readonly kind: 'running' }
  | { readonly kind: 'error'; readonly message: string };

interface OverlayStats {
  readonly fps: number;
  readonly frameMs: number;
  readonly meshTotalMs: number;
  readonly meshChunkMaxMs: number;
  readonly quads: number;
  readonly adapter: string;
  readonly canvasPx: string;
}

const DPR_CAP = 2;
const DEVICE_TIMEOUT_MS = 15000;

function errorText(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return String(error);
}

async function requestDawnDevice(): Promise<{ device: GPUDevice; adapterInfo: string }> {
  const gpu = (globalThis as { navigator?: { gpu?: GPU } }).navigator?.gpu;
  if (gpu === undefined) {
    throw new Error('navigator.gpu is undefined — react-native-webgpu native module did not install');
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
      setTimeout(() => reject(new Error(`requestDevice() timed out after ${DEVICE_TIMEOUT_MS}ms`)), DEVICE_TIMEOUT_MS);
    }),
  ]);
  return { device, adapterInfo };
}

export default function App(): React.JSX.Element {
  const canvasRef = useRef<CanvasRef | null>(null);
  const [status, setStatus] = useState<Status>({ kind: 'boot', step: 'requesting Dawn device…' });
  const [stats, setStats] = useState<OverlayStats | null>(null);
  const [layout, setLayout] = useState<{ width: number; height: number } | null>(null);

  // Orbit state lives in refs: gesture updates must not re-render.
  const orbit = useRef<{ yaw: number; pitch: number; touched: boolean; pinch: PinchState }>({
    yaw: 0.7,
    pitch: 0.62,
    touched: false,
    pinch: { distance: 62, separation: 0 },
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
    let voxelScene: ReturnType<typeof buildVoxelScene> | null = null;
    let device: GPUDevice | null = null;
    let appStateSub: { remove(): void } | null = null;

    const start = async (): Promise<void> => {
      try {
        const context = canvasRef.current?.getContext('webgpu');
        if (context === null || context === undefined) {
          throw new Error('Canvas.getContext("webgpu") returned null after layout');
        }
        const { device: dawnDevice, adapterInfo } = await requestDawnDevice();
        device = dawnDevice;
        if (cancelled) return;
        setStatus({ kind: 'boot', step: 'meshing 3x3 chunks on Hermes…' });

        const world = generateWorld();
        const meshed = meshAllChunks(world);
        voxelScene = buildVoxelScene(meshed.chunks);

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
        if (cancelled) return;

        dawnDevice.lost.then((info) => {
          if (!cancelled) {
            setStatus({
              kind: 'error',
              message: `GPUDevice lost: ${info.reason} — ${info.message}`,
            });
          }
        }).catch(() => undefined);

        setStatus({ kind: 'running' });

        let lastFrameAt = performance.now();
        let fpsEma = 0;
        let frameMsEma = 0;
        let lastStatsAt = 0;
        let running = AppState.currentState === 'active';

        const frame = (): void => {
          if (cancelled || renderer === null || voxelScene === null) return;
          const now = performance.now();
          const deltaMs = now - lastFrameAt;
          lastFrameAt = now;
          if (deltaMs > 0 && deltaMs < 1000) {
            fpsEma = fpsEma === 0 ? 1000 / deltaMs : fpsEma * 0.92 + (1000 / deltaMs) * 0.08;
            frameMsEma = frameMsEma === 0 ? deltaMs : frameMsEma * 0.92 + deltaMs * 0.08;
          }

          if (sizeRef.current.dirty && sizeRef.current.width > 0) {
            sizeRef.current.dirty = false;
            nativeCanvas.width = Math.round(sizeRef.current.width * dpr);
            nativeCanvas.height = Math.round(sizeRef.current.height * dpr);
            renderer.setSize(sizeRef.current.width, sizeRef.current.height, false);
            voxelScene.camera.aspect = sizeRef.current.width / sizeRef.current.height;
            voxelScene.camera.updateProjectionMatrix();
          }

          if (!orbit.current.touched) orbit.current.yaw += deltaMs * 0.00006;
          placeOrbitCamera(
            voxelScene.camera,
            orbit.current.yaw,
            orbit.current.pitch,
            orbit.current.pinch.distance,
          );

          const renderStart = performance.now();
          renderer.render(voxelScene.scene, voxelScene.camera);
          context.present();
          const renderMs = performance.now() - renderStart;

          if (now - lastStatsAt > 500) {
            lastStatsAt = now;
            setStats({
              fps: fpsEma,
              frameMs: frameMsEma,
              meshTotalMs: meshed.totalMs,
              meshChunkMaxMs: Math.max(...meshed.chunkMs),
              quads: meshed.quadCount,
              adapter: adapterInfo,
              canvasPx: `${nativeCanvas.width}x${nativeCanvas.height} @dpr${dpr.toFixed(2)} render ${renderMs.toFixed(1)}ms`,
            });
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
      prev !== null && prev.width === width && prev.height === height ? prev : { width, height },
    );
  };

  return (
    <View style={styles.root} onLayout={onLayout}>
      <StatusBar style="light" />
      <Canvas ref={canvasRef} style={styles.canvas} android={{ opaque: true }} />
      <View style={styles.touchLayer} {...panResponder.panHandlers} />
      <View style={styles.overlay} pointerEvents="none">
        <Text style={styles.title}>Voxel Spike Native — Dawn/WebGPU</Text>
        {status.kind === 'boot' && <Text style={styles.line}>{status.step}</Text>}
        {status.kind === 'running' && stats !== null && (
          <>
            <Text style={styles.line}>
              {stats.fps.toFixed(0)} fps · frame {stats.frameMs.toFixed(1)}ms · {stats.canvasPx}
            </Text>
            <Text style={styles.line}>
              mesh 9 chunks {stats.meshTotalMs.toFixed(1)}ms (max chunk{' '}
              {stats.meshChunkMaxMs.toFixed(1)}ms) · {stats.quads} quads
            </Text>
            <Text style={styles.line}>adapter: {stats.adapter}</Text>
            <Text style={styles.line}>drag to orbit · pinch to zoom · rotate / background me</Text>
          </>
        )}
        {status.kind === 'error' && (
          <View style={styles.errorBox}>
            <Text style={styles.errorTitle}>WebGPU device failed (go/no-go evidence)</Text>
            <Text style={styles.errorText}>{status.message}</Text>
            <Text style={styles.errorText}>
              Screenshot this screen — it is the Spike B result if Dawn cannot start here.
            </Text>
          </View>
        )}
      </View>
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
});
