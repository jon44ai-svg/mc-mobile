# Voxel Sandbox — Agent Handoff

## Purpose and current state

This document hands the Minecraft-like browser game to the next coding agent so it can continue adding features without having to rediscover the project. The project is a mobile-first, first-person voxel sandbox in its own repository (package name `voxel-sandbox`; see `docs/REQUIREMENTS.md` for Jo's standing, timestamped requirements and `docs/DECISIONS.md` for the Q&A/dilemma/decision log). It is built with TypeScript, Vite and Three.js and deliberately keeps gameplay rules in small modules arranged around SOLID principles.

The toolchain migration (2026-12-17, branch `chore/toolchain-ts-bun-oxc`) moved the repo to bun + strict TypeScript + oxc (oxlint/oxfmt) + Vitest + Playwright/Puppeteer smoke tests, preserving all 21 domain tests. The verified gates are `bun run check` (typecheck, lint, format check, Vitest), `bun run build`, `bun run e2e` and `bun run smoke:puppeteer`.

The browser automation tab was `about:blank` during inspection; the source of truth is this repository, not an open live page.

## What the game currently does

- Generates one deterministic, seeded voxel world at startup: 48 × 40 × 48, seed 1337.
- Uses three octaves of bilinear value noise for a rolling terrain surface. Terrain has a solid base, stone below the surface, up to three dirt layers, and a grass surface.
- Starts the player on the highest solid voxel at the world center. Bedrock/base voxels at `y = 0` cannot be broken. World x/z boundaries are invisible collision walls; the sky above the configured world is open.
- Renders exposed voxel faces as one merged Three.js mesh. Faces have baked directional shading and deterministic per-block color variation. World mutations mark the renderer dirty; the full mesh is rebuilt on the next frame.
- Implements first-person AABB collision, axis-separated movement and sub-stepping; the domain physics code has no Three.js or DOM dependency.
- Implements DDA voxel raycasting for crosshair targeting, block breaking and placement. Reach is 6 blocks. Placement targets the adjacent face, only into air, and is rejected if it would overlap the player.
- Provides four placeable block types in the hotbar: Grass, Dirt, Stone and Planks. The block registry drives the mesher colors and HUD slots.
- Supports touch controls: floating left-side joystick, right-side look drag, tap-to-place and hold-to-break with repeat, plus on-screen jump/break/place controls.
- Supports desktop controls: WASD/arrows, Space, pointer-lock mouse look, left mouse hold to break and right mouse to place. The first click requests pointer lock.
- Provides crosshair, selected hotbar slot, FPS readout, boot overlay and a visible fatal-startup-error overlay.
- Does **not** currently persist world edits or player state. World data is in-memory and resets on reload.

## Stack and commands

- Runtime: TypeScript (strictest typing, see `tsconfig.json`), Three.js `^0.187.0` (+ `@types/three` matching the minor).
- Tooling: bun >= 1.4.4 (package manager, `bun.lock` committed), Vite `^7.3.8`, target `es2022`, portable production base path `./`, oxlint + oxfmt (oxfmt pinned exactly).
- Tests: Vitest domain suites in `tests/`; Playwright smoke in `e2e/`; Puppeteer smoke in `scripts/puppeteer-smoke.ts`.
- Run from the repo root:
  - `bun install` — install the locked dependencies (`bun.lock` is committed).
  - `bun run dev` — Vite dev server on port 5173; host binding is enabled for LAN access.
  - `bun run test` — Vitest domain tests (currently 21). Note: `bun run test`, not `bun test` (Bun's own runner).
  - `bun run build` — typecheck + production output in ignored `dist/`.
  - `bun run preview` — preview build on port 4173.
  - `bun run check` — typecheck + oxlint + oxfmt `--check` + Vitest.
  - `bun run setup:browsers` — one-time Playwright Chromium + Puppeteer Chrome download.
  - `bun run e2e` / `bun run smoke:puppeteer` — browser boot smokes.
- `dist/` is ignored by git and is self-contained for static serving. Keep `base: './'` unless intentionally changing portable deployments.

## Architecture and file map

Dependencies should flow inward: presentation → application → domain. Infrastructure adapters implement what the application needs; domain should remain independent of Three.js and the DOM. Read `docs/ARCHITECTURE.md`, `docs/REQUIREMENTS.md`, `docs/DECISIONS.md` and `src/domain/contracts.ts` before making structural changes.

- `index.html` — full-screen canvas and HUD shell; styles, touch surface, boot/fatal overlays, hotbar and buttons.
- `src/main.ts` — startup composition and fatal-error reporting; exposes the running game as `window.__voxel` for inspection.
- `src/application/game.ts` — composition root. Wires world, terrain, player, renderer, HUD and controls; owns frame loop, spawn, camera, break/place rules and target highlight.
- `src/application/renderer-factory.ts` — the renderer selection seam (currently WebGLRenderer).
- `src/config/config.ts` — world/player/interaction tunables and sky color.
- `src/config/blocks.ts` — `AIR`, immutable `BLOCKS` registry and hotbar order (`HOTBAR_IDS`). Add block definitions here rather than sprinkling colors/IDs across modules.
- `src/domain/contracts.ts` — TypeScript interface ports: `IBlockSource`, `IBlockSink`, `ISolidityProbe`, `MoveIntent`, `LookDelta`, `ActionHooks`, `IWorldGenerator`.
- `src/domain/world.ts` — flat `Uint8Array` world storage and change observer. Indexing is `(y * sz + z) * sx + x`; out-of-bounds reads return `AIR`, writes are ignored.
- `src/domain/player.ts` — player state, collision, movement, jumping and overlap checks. Receives an injected solidity probe.
- `src/domain/raycast.ts` — pure Amanatides–Woo/DDA voxel raycast; expects normalized direction.
- `src/domain/terrain/hash.ts` — deterministic 32-bit hash/noise helpers. `Math.imul` is intentional to avoid precision collapse.
- `src/domain/terrain/terrain-generator.ts` — seeded generator writing through the world sink interface.
- `src/infrastructure/render/world-renderer.ts` — Three.js adapter; emits visible quads and owns a single merged mesh.
- `src/presentation/input-state.ts` — shared move/jump/look state written by controllers and read by the game.
- `src/presentation/touch-controls.ts` — touch event translation.
- `src/presentation/desktop-controls.ts` — keyboard/mouse event translation.
- `src/presentation/hud.ts` — DOM hotbar, action buttons and FPS display.
- `tests/world.test.ts` — bounds, read/write, mutation notifications and unsubscribe.
- `tests/terrain.test.ts` — deterministic seeds, variation, layering and surface checks.
- `tests/player.test.ts` — gravity, collision, jump, overlap and eye position.
- `tests/raycast.test.ts` — directional hits, face normals, misses and reach.
- `e2e/smoke.spec.ts` — Playwright boot smoke (desktop + mobile).
- `scripts/puppeteer-smoke.ts` — Puppeteer boot/screenshot smoke.
- `deploy/` — optional short-lived nginx + ngrok hosting stack; details below.

## SOLID/extension rules for future work

1. Keep `src/domain/` pure: no imports from Three.js, browser globals or presentation code. Add or extend a domain contract when a new capability needs a seam.
2. Put orchestration and composition in `Game`, but avoid moving physics, terrain generation, meshing, input parsing or DOM construction into it. Inject collaborators where it improves substitution and testing.
3. A new terrain source should satisfy `generate(world)` and write via the world API. A new graphics backend should be introduced through `renderer-factory.ts` plus an appropriate adapter, not by leaking renderer-specific code throughout the game.
4. Add a block via `BLOCKS` and `HOTBAR_IDS`; confirm its material/color handling and tests. The current representation stores one byte per voxel, so block IDs must fit the `Uint8Array` range.
5. Keep input devices interchangeable through `InputState` and the small `ActionHooks` API. New UI should express intent, not mutate the world directly.
6. Every gameplay feature should include focused automated tests, preferably at the domain boundary. Add browser/integration tests if the feature depends on DOM wiring, rendering, persistence or cross-device behavior; the Playwright/Puppeteer smokes cover boot/HUD rendering.
7. Preserve current control behavior and the mobile full-screen/no-scroll constraints in `index.html`. Test touch and desktop separately when a change affects input.
8. Run `bun run check` and `bun run build` after feature work; run `bun run e2e` and `bun run smoke:puppeteer` for user-visible behavior. Keep each change focused and document controls or configuration changes in `README.md`.

## Current constraints and likely scaling concerns

These are observed design limits, not claims that they are already user-reported bugs:

- World generation and rendering are a single fixed-size world; no chunks, streaming, structures, caves, biomes, entities, inventory/crafting, multiplayer or persistence exist.
- Every changed voxel dirties the whole world mesh. This is simple and effective at the current size but will likely become expensive for larger worlds or rapid edits; chunked meshing is a future optimization.
- `WorldRenderer` uses one mesh and rebuilds the entire geometry. There is no explicit game teardown/dispose path for renderer resources or globally registered input listeners.
- Touch behavior on real devices and the deployment stack are not part of the automated test suite (browser boot/HUD is covered by the Playwright/Puppeteer smokes).
- `TouchControls` resolves the joystick elements from the global `document`, despite `Game` accepting a document argument. Account for that if adding DOM-injected tests or supporting multiple embedded instances.
- Block semantics are currently color-only. There is no solidity/texture/sound/tool metadata beyond the fact that every non-AIR block is solid.

Potential feature directions, only if requested: local save/load (IndexedDB or a carefully sized serialization format), chunking, selectable world seeds/world presets, richer block metadata/textures, inventory/crafting, structures/biomes, settings/accessibility, or game lifecycle/menu flows. The next agent should not assume which direction the user wants; clarify the first feature before implementing it.

## Optional deployment stack and caution

The project includes `deploy/docker-compose.yml`, `deploy/nginx.conf`, `deploy/.env.example` and `deploy/scripts/serve-secure.sh`. It can serve `dist/` locally behind HTTP Basic Auth, optionally exposing a short-lived HTTPS URL through ngrok. The nginx service only publishes loopback port 8081; the tunnel dashboard is loopback port 4040. The script generates credentials if no password is configured, prints them to its console, verifies anonymous `401`, authenticated `200` and the bundle `200`, then shuts down after five minutes by default or on Ctrl+C.

This is intended for temporary demos, not production hosting. Do not start a public tunnel unless explicitly needed. Keep `deploy/.env` and generated `.htpasswd` private; do not commit tokens/passwords. The Compose files use floating image tags (`nginx:stable-alpine`, `ngrok/ngrok:latest`), so pin and review images before any production use.

## Handoff instructions to the next agent

You are taking over a working mobile-first TypeScript + Three.js voxel sandbox. First inspect the current git status, `docs/REQUIREMENTS.md`, `docs/DECISIONS.md` and relevant source; this handoff is a map, not a substitute for reading code. The verified baseline is 21 passing Vitest tests, a successful typechecked Vite production build, and passing Playwright/Puppeteer boot smokes. No new feature has been specified in this handoff. Ask the user what feature to build if that request is not supplied separately. Once scoped, write focused tests, preserve the domain/application/infrastructure/presentation boundaries, implement the feature, run tests and build, and report what changed and what was verified. Do not claim browser/device behavior was tested unless it actually was.
