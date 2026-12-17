# Voxel Spike Native (Spike B)

Throwaway spike, decided by Jo 2026-12-18: does native WebGPU
(Expo + `react-native-webgpu`/Dawn + three.js `WebGPURenderer`/TSL)
work well enough on Jo's realme RMX3741 to justify a native port,
vs Spike A's WebView wrapper? This app is the evidence-gathering
half; it is not the game.

It renders 3x3 voxel chunks (16^3 each, 48x16x48 world, deterministic
seed) with a procedural 16x16-tile atlas (grass/dirt/stone/planks/
leaves/water/sand), per-vertex ambient occlusion + face shade + day
tint baked into vertex colours, sky clear colour + fog, touch-drag
orbit + pinch zoom, and an overlay with fps, frame ms, canvas size,
adapter info, and Hermes meshing time per chunk.

## Pinned versions (exact, verified 2026-12-18)

| Package | Version | Why |
| --- | --- | --- |
| expo | 58.1.4 | SDK 58 stable (`latest`) |
| react-native | 0.88.2 | SDK 58 pin (`bundledNativeModules.json`) |
| react | 19.3.0 | SDK 58 pin |
| react-native-webgpu | 0.28.0 | Latest 0.x; Dawn `chrome-m158`, Android minSdk 26 via its config plugin |
| react-native-reanimated | 4.7.1 | SDK 58 pin; peer of react-native-webgpu (>=4.2.1) |
| react-native-worklets | 0.13.3 | SDK 58 pin; peer of react-native-webgpu (>=0.7.2) |
| three / @types/three | 0.187.0 | Same as the web game |
| babel-preset-expo | 58.0.31 | SDK 58 |
| expo-status-bar | 58.0.6 | SDK 58 |
| fast-text-encoding | 1.0.6 | Hermes lacks `TextDecoder`, which three uses |
| typescript | 7.1.2 | Same as the web game |
| @types/react | 19.3.4 | React 19.3 types |

Notes that matter:

- Import `three/webgpu` and `three/tsl` only. Metro resolves them
  through three's package `exports`; no alias is needed because no
  `three/addons/*` are used (addons import bare `three` and would
  need a `resolveRequest` alias — see `metro.config.js`).
- The renderer is given `{ canvas: context.canvas, context, device }`
  and configures the context itself; do not call `context.configure()`.
- `context.present()` is called after every `render()` — React Native
  does not swap frames for you. The frame loop uses
  `react-native-webgpu`'s vsync `requestAnimationFrame`, not RN's.
- `bunfig.toml` sets the hoisted linker (Expo/Metro expect a flat
  `node_modules`).
- Android package: `com.jon44ai.voxelsandbox.spikenative`
  (spike-only; the real app package name is a separate, irreversible
  decision). Debug-signed release build: sideload only.

## Build

CI (`.github/workflows/spike-native-apk.yml`) is the supported path:
push to `spike/rn-webgpu` touching `apps/spike-native/**`, or run the
workflow manually. It typechecks, runs the pure-logic tests, runs
`expo prebuild`, builds `assembleRelease` (arm64-v8a only, R8 off),
uploads an artifact, and publishes `voxel-spike-native.apk` to the
`spike-native-v1` GitHub Release.

Local JS-only checks (no Android SDK needed):

```sh
cd apps/spike-native
bun install
./node_modules/.bin/tsc --noEmit
bun test test/
```

## Install + test checklist (Jo, on the RMX3741)

1. Download `voxel-spike-native.apk` from the `spike-native-v1`
   release and install it (allow install from browser/files if asked).
2. Launch **Voxel Spike Native**. Pass = voxel island renders
   (grass, trees, water pond, planks platform) with the dark overlay
   on top. Fail = error screen; screenshot it verbatim.
3. Read the overlay and note/screenshot: fps, frame ms, canvas px,
   `mesh 9 chunks …ms (max chunk …ms)`, quads, adapter line.
4. Drag to orbit (should track your finger), pinch to zoom.
5. Rotate the phone both ways: scene resizes, no crash, no stretch.
6. Background the app (home), wait ~10s, reopen: resumes rendering,
   no black screen, no crash.
7. Lock/unlock the screen once with the app open.
8. Leave it orbiting ~1 minute: note fps stability and any heat.

Go criteria (pre-registered 2026-12-18 01:07 IST): installs and
launches; Dawn device created on the RMX3741; 3x3 chunks with
atlas + AO + day tint visible; touch orbit works; fps overlay
updates; Hermes meshing timing shown; rotate/background without
crash. Anything else is data for the A-vs-B decision, not a failure
of the spike.
