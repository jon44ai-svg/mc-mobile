# Voxel Spike Native v2 (Spike B, round 2)

Throwaway spike. No production/main changes; branch `spike/native-b-v2`
off `spike/rn-webgpu` @ `46311aa` (the pinch fix). This app is
evidence for the native (Expo + `react-native-webgpu`/Dawn + three.js
`WebGPURenderer`) vs WebView decision; it is not the game.

## Why v2 (Jo, 2026-12-19)

v1 proved Dawn starts on Jo's realme RMX3741 (Mali-G68) and renders
3x3 chunks (48x16x48) at 60 fps, but two things were unproven/broken:

1. Pinch-to-zoom did nothing (fixed in `46311aa`, never shipped in an
   APK Jo could install — VM builds OOM, so v2 builds in CI).
2. Hermes meshing was the red flag: 9 chunks in 468 ms, max chunk
   117.6 ms, on the JS thread. At the game's real render distance
   that cost, unstreamed, would freeze frames.

v2 therefore tests, at **render-128 equivalent** load:

- **Scale**: 128-block diameter render window (the game's default
  `renderDistance=128` is a diameter: 8x8 chunk columns of 16 blocks),
  meshed as 128 sections of 16^3 (8 x 2 x 8; height 32, terrain +
  water + trees; a 1-chunk generation halo culls the window edge like
  the real world beyond the window does). Caveat: the game is 96 tall
  with caves/mobs/gameplay — v2 matches the *surface* render/mesh
  load, not underground or gameplay load. Orbit camera, DPR cap 2
  (same as v1, so numbers compare).
- **Streaming meshing, two modes, same kernel**:
  - `js` (default on launch): nearest-first, time-sliced on the JS
    thread (one section per frame at most), progressive GPU upload.
    This is the safe baseline — its frame p95 during streaming is the
    honest cost of Hermes meshing.
  - `worklet` (button): same pure kernel dispatched to a dedicated
    `react-native-worklets` runtime via `runOnRuntimeAsync`, one
    section in flight, results (typed arrays) serialized back. Any
    throw/timeout (3 s/section) auto-falls-back to `js` for the rest
    and flags `workletFallback` in the metrics — a failed worklet
    path is data, not a lost test. Press it only after exporting the
    `js` numbers, in case it crashes natively.
- **Metrics on screen + export**: fps p50/p95, frame ms p50/p95,
  render CPU ms p50/p95 (submit+present, not GPU time), mesh ms per
  section p50/p95/max + total, sections done/total, quads, draw
  meshes, wall time to stream-complete, adapter, canvas px. Stats are
  split into *streaming* vs *steady* (steady resets when streaming
  completes). **Share metrics** button exports all of it as text via
  the Android share sheet.

## Go / no-go criteria (pre-registered 2026-12-19, before building)

GO for the native rendering path requires **all** of:

1. Installs and launches, Dawn device created, no error screen.
   Same package `com.jon44ai.voxelsandbox.spikenative`, versionCode 3.
   CORRECTION (2026-12-19, after first CI build): installs *over v1*
   is impossible — v1 was CI-built with an ephemeral debug keystore,
   so its signing cert (sha256 2ef718a3…) differs from any new build
   and the private key no longer exists. Uninstall v1 first (spike
   has no saved data). Pin a committed throwaway debug keystore
   before v3 if in-place upgrades matter; that is a deliberate
   public-repo decision for Jo, not done silently here.
2. Pinch zooms in *and* out smoothly; drag orbits. (v1 pinch bug
   confirmed fixed on device.)
3. Streaming completes 128/128 sections, nearest-first (centre fills
   first), no crash / OOM / device-lost, in either mode.
4. Steady state after streaming, ~30 s orbiting: **fps p50 >= 50**
   and **frame p95 <= 33 ms**.
5. Meshing does not block play in at least one mode: worklet mode
   frame p95 during streaming **<= 33 ms** and wall-to-complete
   **<= 15 s**; or JS mode section mesh p95 **<= 16 ms** (one frame).
6. Share/export produces the full metrics text.

NO-GO triggers (any one): crash/OOM/device-lost; steady fps p50
< 30; streaming never completes; pinch still broken; both meshing
modes block frames (worklet fails *and* JS section p95 > 16 ms —
that combination means native needs a native/pre-meshed mesher,
which changes the port cost).

MARGINAL / data, not failure: steady fps p50 30-49; worklet fallback
triggered but JS streaming usable; heat/throttling over 1 minute;
rotate/background quirks. Record them in the export + notes.

## Estimate (pre-registered 2026-12-19 12:04 IST)

Class: throwaway spike + CI APK. Median 50 min, p10 30, p90 100.
Hypothesis: v1 pins/workflow/kernel are reused, so the work is the
generalized world, streaming scheduler, metrics, and one CI cycle;
main risks are worklet serialization behaviour (untestable without
the phone — mitigated by fallback) and CI/Gradle surprises.

## Pinned versions (exact, verified 2026-12-18, unchanged in v2)

| Package | Version | Why |
| --- | --- | --- |
| expo | 58.1.4 | SDK 58 stable (`latest`) |
| react-native | 0.88.2 | SDK 58 pin (`bundledNativeModules.json`) |
| react | 19.3.0 | SDK 58 pin |
| react-native-webgpu | 0.28.0 | Latest 0.x; Dawn `chrome-m158`, Android minSdk 26 via its config plugin |
| react-native-reanimated | 4.7.1 | SDK 58 pin; peer of react-native-webgpu (>=4.2.1) |
| react-native-worklets | 0.13.3 | SDK 58 pin; peer of react-native-webgpu (>=0.7.2); v2 meshing runtime |
| three / @types/three | 0.187.0 | Same as the web game |
| babel-preset-expo | 58.0.31 | SDK 58 |
| expo-status-bar | 58.0.6 | SDK 58 |
| fast-text-encoding | 1.0.6 | Hermes lacks `TextDecoder`, which three uses |
| typescript | 7.1.2 | Same as the web game |
| @types/react | 19.3.4 | React 19.3 types |

Notes that matter (from v1, still true):

- Import `three/webgpu` and `three/tsl` only. Metro resolves them
  through three's package `exports`; no alias is needed because no
  `three/addons/*` are used.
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
- The worklet mesher kernel (`src/kernel.ts`) is a single
  self-contained `'worklet'` function: no imports, no closure captures
  except its parameters, typed arrays in/out. The JS mode calls the
  exact same function directly, so both modes mesh identical geometry
  and their timings differ only by thread + serialization.

## Build

CI (`.github/workflows/spike-native-v2-apk.yml`) is the supported
path (the VM OOMs on Gradle): push to `spike/native-b-v2` touching
`apps/spike-native/**`, or run the workflow manually. It typechecks,
runs the pure-logic tests, runs `expo prebuild`, builds
`assembleRelease` (arm64-v8a only, R8 off), uploads an artifact, and
publishes `voxel-spike-native-v2.apk` to the `spike-native-v2`
GitHub Release.

Local JS-only checks (no Android SDK needed):

```sh
cd apps/spike-native
bun install
./node_modules/.bin/tsc --noEmit
bun test test/
```

## Install + test checklist (Jo, on the RMX3741)

1. Uninstall v1 first (signing cert changed, see criterion 1
   correction; no data to lose), then install
   `voxel-spike-native-v2.apk` (allow install from browser/files
   if asked).
2. Launch **Voxel Spike Native**. Pass = terrain streams in
   centre-first until the overlay says `streaming done 128/128`,
   dark metrics overlay on top. Fail = error screen; screenshot it
   verbatim.
3. While it streams (JS mode): drag to orbit — note any stutter.
   After done: **pinch in and out** (the v1 bug), drag orbit,
   ~30 s of orbiting, then tap **Share metrics** and send the text.
4. Tap **Remesh: worklet**. Watch it stream again; orbit during it.
   When done, **Share metrics** again and send that text too. If it
   falls back to JS or crashes, that is the result — note which.
5. Rotate both ways; background ~10 s and reopen; lock/unlock once.
   Note fps stability and any heat after ~1 minute total.

## v1 summary (2026-12-18/19, for comparison)

3x3 chunks (48x16x48), synchronous Hermes meshing at startup:
60 fps, frame 16.6 ms, render 11.6 ms, mesh 9 chunks 468 ms
(max chunk 117.6 ms), pinch broken. Adapter: ARM Mali-G68 MC4
(valhall, Vulkan) via Dawn.
