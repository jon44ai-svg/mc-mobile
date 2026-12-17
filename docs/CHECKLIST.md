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
