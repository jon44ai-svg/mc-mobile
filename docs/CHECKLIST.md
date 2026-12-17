# Voxel Sandbox — mega-scope checklist

Branch `feat/voxel-sandbox-complete`, stacked on `chore/toolchain-ts-bun-oxc`.
Local logical commits, no push. Green gate per milestone:
`bun run check` (typecheck + oxlint + oxfmt:check + Vitest) and `bun run build`;
Playwright/Puppeteer at integration points. Bundle sizes reported for info
only (Jo, 2026-12-17: not a decision driver yet; generic/reversible first).

- [x] M0 Toolchain baseline (bun, strict TS, oxc, Vitest, Playwright+Puppeteer) — 21 tests
- [x] M1 Foundation: block/item metadata, world events+validation, player
      auto-step/fly/swim/sprint, RNG, clock, inventory, vitals, contracts
- [x] M2 Renderer: WebGPU-first/WebGL2 fallback TSL, chunked worker mesher,
      procedural atlas, AO, transparency, sky/day-night, particles/viewmodel
- [x] M3 Shell: React + TanStack Redact/Router/Store, menus/settings/pause/help,
      input bug fixes, HUD, accessibility
- [x] M4 Save/load, seeds, presets, world sizes, export/import
- [x] M5 Worldgen: biomes, trees, water, ores, caves, structures
- [x] M6 Progression: inventory/tools/crafting/objectives, audio/haptics
- [x] M7 Mobs + opt-in survival
- [x] M8 PWA, deploy hardening, CI, e2e consolidation, final build for Jo

Deferred explicitly (see DECISIONS.md): multiplayer, infinite streaming,
chests/furnace/doors/beds/farming, flowing fluids, torch light propagation.

## Verification (2026-12-18 ~00:05 IST)

- `bun run check`: typecheck + oxlint + oxfmt + Vitest **207/207 tests, 19 files**.
- `bun run build`: shell 188.71 kB (65.90 gzip), lazy game chunk 918.66 kB
  (257.52 gzip), mesher worker 10.09 kB, CSS 13.56 kB (3.62 gzip). Sizes
  informational only per Jo 2026-12-17.
- Playwright (Puppeteer Chrome, SwiftShader): desktop/mobile/landscape WebGL
  projects **13 passed, 5 skipped** (portrait-only + nginx-only assertions).
  Covers title->create->HUD, portrait hotbar/button non-overlap,
  pause/inventory, persistence/continue, PWA manifest/SW registration, and
  asserts the real renderer backend matches the project.
- Puppeteer smoke: OK, 9 hotbar slots, 244,868-byte screenshot.
- WebGPU headless (SwiftShader Vulkan): backend correctly selects `webgpu`
  but chunk geometry uploads exceed SwiftShader's mappedAtCreation buffer
  limit, so the canvas stays black in this VM. Real-device WebGPU is
  unverified; WebGL2 fallback path is fully verified. See DECISIONS.md.
- Not verified: real phone (touch/audio/haptics), Docker/nginx/ngrok deploy
  stack end-to-end, image digests (TODO in compose), GitHub Pages.

## Verification pass M0-M8 (2026-12-18)

- M0 toolchain/CI hardening `7662d8e`; M1 domain+input `4769c39`,`db4a3b4`;
  M2 renderer/worker/viewmodel `887ebf5`; M3 shell+logo `3cce4ca`;
  M4 save/storage `aebbc7c`; M5 worldgen `e57bf8b`; M6 audio/PWA SW v2
  `41542ba`; M7 mobs/survival `7b40648`; M8 integration (this entry).
- `bun run check`: 220/220 Vitest, 20 files. Build: shell 186.36 kB
  (64.33 gzip), game 927.51 kB (258.05 gzip), worker 10.62 kB, CSS
  13.43 kB (3.61 gzip) — informational only.
- Playwright WebGL desktop/mobile/landscape: 13 passed, 5 skipped.
- Logo: Jo-approved generated logo on title, favicon, PWA 192/512/maskable,
  apple-touch; name stays Voxel Sandbox. SW precache v2.
- Final playable: voxel-sandbox-v3.html (single-file, sync meshing
  fallback, no PWA) + mc-mobile-dist-v3.zip refreshed for Jo.
- Deferred: multiplayer, infinite streaming, chests/furnace/doors/beds/
  farming, flowing fluids, torch light propagation, translucent face
  sorting, Rust/WASM (triggers unmet), real-device WebGPU/touch/audio
  verification, Docker/nginx/ngrok end-to-end + image digests.
- Jo approved 2026-12-18 00:36 IST: auto-merge PR #3 when M8 done and
  CI + React Doctor 100% green on final head; then verify Pages.
