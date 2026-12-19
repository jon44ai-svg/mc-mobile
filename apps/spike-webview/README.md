# Voxel Spike WebView (Spike A)

Throwaway spike (2026-12-18): can the existing Voxel Sandbox **web build**
run as an installable Android APK inside an Expo shell, well enough that a
native rewrite (Spike B) is unnecessary? Jo decided "spike both on my phone
first"; this is Spike A. Criteria were pre-registered before building — see
`docs/DECISIONS.md` (2026-12-18 01:07 IST entry).

- Package: `com.jon44ai.voxelsandbox.spikewebview` (spike-only id; the
  production package name is a separate, irreversible pick)
- Stack: Expo SDK 58.1.4, React Native 0.88.2, React 19.3.0, strict TS,
  bun (hoisted linker — see `bunfig.toml`)
- Signing: Expo template debug keystore. Sideload only; not for Play.

## How it works

`file://` breaks ES-module workers and IndexedDB, both of which the game
needs (mesher worker, world saves). So the web dist is bundled into the APK
and served by a small local Expo module (`modules/asset-webview`, Kotlin)
using AndroidX `WebViewAssetLoader`:

```text
repo root: bun run build            -> dist/           (vite base './')
scripts/sync-web-dist.mjs           -> web-dist/       (gitignored)
plugins/withWebDistAssets.js        -> android/app/src/main/assets/web/
WebViewAssetLoader (/assets/ handler)
  https://appassets.androidplatform.net/assets/web/index.html
```

That https origin is stable across installs/updates, so IndexedDB saves
persist across app updates. They are still wiped by uninstall/clear-data
and live in WebView storage (evictable under storage pressure) — a known
spike limitation; a production build needs a native save backup.

Alternatives considered: `react-native-webview` (14.0.1 is the SDK 58
bundled version) with `file://` (broken origin, above) and a loopback
static server (`@dr.pogodin/react-native-static-server`, fixed port,
cleartext `127.0.0.1`, Expo not officially supported). The asset loader
gives the most stable origin with no server process, at the cost of ~200
lines of Kotlin whose first compile is CI (no Android SDK in the dev VM).

Native shell responsibilities only: loading/error screen with retry,
Android back button (web history first, then exit confirm), lifecycle
pause/resume, JS + DOM storage on, media playback without a user-gesture
gate, file/content access off, external navigation blocked. WebView
debugging is enabled for the spike (`chrome://inspect`) and must be gated
off before any production build. R8/resource shrinking are disabled via
`expo-build-properties` for the spike (SDK 58 enables R8 by default;
minification is not what this spike measures).

## Build

CI (the normal path): push to `spike/rn-webview` (path-filtered) or run
the **Spike WebView APK** workflow manually. It builds the web game,
syncs the dist, prebuilds (`expo prebuild --clean`, CNG — `android/` is
generated and gitignored), runs `gradlew assembleRelease`
(arm64-v8a only, JDK 17, ubuntu-24.04), uploads the APK as a workflow
artifact, and publishes it to the rolling **`spike-webview-v1`** GitHub
Release.

Locally (needs JDK 17 + Android SDK; not available in the dev VM):

```sh
bun install && bun run build          # repo root: web game -> dist/
cd apps/spike-webview
bun install
bun run sync-web                      # dist/ -> web-dist/
bun run typecheck
bun x expo prebuild --clean --platform android
cd android && ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
# APK: android/app/build/outputs/apk/release/app-release.apk
```

## Install on Jo's phone

1. Download `voxel-spike-webview.apk` from the `spike-webview-v1` release.
2. Sideload it (allow install-from-browser/files when Android asks).
   Updating later: install the newer APK over the old one — same debug
   signing + same package id keeps IndexedDB saves.

## Test checklist (pre-registered criteria)

Record pass/fail + notes for each; compare against Spike B before picking.

- [ ] Installs and launches **offline** (airplane mode on, cold start)
- [ ] Render backend shown in HUD: WebGPU or WebGL2? (note which)
- [ ] Title → create world → play, no fatal screen
- [ ] Touch feel: move/look/break/place responsive, no scroll/zoom fights
- [ ] Audio unlocks after first tap (procedural sounds audible)
- [ ] Save survives restart: create/edit world, force-stop, relaunch, world intact
- [ ] Worker meshing active: terrain chunks stream in without long main-thread hitches (optionally confirm the mesher worker in `chrome://inspect`)
- [ ] FPS note: rough frame rate / smoothness in a busy area, phone model + Android/WebView version
- [ ] Back button: in-game back navigates web history; at title it asks before exiting
- [ ] Background/foreground: game pauses and resumes cleanly
