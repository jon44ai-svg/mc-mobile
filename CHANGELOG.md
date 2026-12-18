# Changelog

All notable changes to Voxel Sandbox are documented here. Versions follow
`package.json`; release process in [docs/RELEASING.md](docs/RELEASING.md).
Media for each release is actual gameplay footage (see
`release-assets/<version>/manifest.json` for provenance; capture forces the
WebGL2 backend via `?webgl`, disclosed there).

## [0.3.2] — 2026-12-19 (flicker / mob / health / swim detail)

### Fixed

- Texture shimmer flicker: block atlas is mipmapped with gutter
  padding so distant terrain stops sparkling; adaptive DPR learns a
  ceiling instead of oscillating resolution.

### Added

- Procedural per-species mob textures (pig, sheep, bunny, chicken,
  zombie, skeleton) replace flat colours on the rigs.
- Detailed health: half-heart/half-hunger pips with numeric readout,
  armor pips, regen hint, low-health vignette, directional damage
  flash, mob health bars with floating damage numbers, death-cause
  line on the death screen.
- Detailed swimming: buoyancy + surface bobbing, drag and
  sprint-swim, shore exit assist, air supply with bubbles HUD and
  drowning, entry/exit splashes (particles + sound), underwater
  tint + fog, mobs float and bob instead of sinking.

## [0.3.1] — 2026-12-19 (screenshot/video bug wave)

### Fixed

- Chunk holes/floating slices/black masses while moving: window
  recentre loop starved sync meshing; border light changes now
  dirty neighbouring chunks; embedded player is rescued upward.
- Target label no longer reports the eye's own block; toasts stack
  below the objective; zero-count hotbar slots clear; hotbar
  labels legible (no ellipsis truncation).
- Single-file build script updated for the mesher-pool move.

### Added

- "Copy logs to clipboard" (exact export payload, fallback for
  file:// and WebViews), realtime FPS + FPS-over-time graph
  settings, and an "Export metrics" button (copy + download:
  fps/frame times, memory, GPU identity, CPU cores/long tasks,
  chunk/mesh/entity stats; unavailable fields marked honestly).

## [0.3.0] — 2026-12-18 (Batch 1: top-20)

Jo's Batch 1 press (feature-prioritization board) implemented all 20
features in milestone order M1→M6. Plan/evidence: `docs/BATCH1-PLAN.md`.

### Added

- **Dynamic lighting:** flood-fill block + sky light baked into chunk
  meshes; torches/lava light caves and nights, relight on edit.
- **Chests, furnace & smelting, crafting table 3×3 grid** (tap crafting
  retained), doors/trapdoors/fence gates, beds (sleep to dawn + spawn
  point), ladders & climbing, signs with editable text.
- **Armor & damage reduction, bow & arrows** (skeletons shoot back),
  **shield & blocking**, tool durability & repair (combine twins),
  death drops with keep-inventory option + walk-over pickups.
- **Buckets & flowing water/lava** (sources, spread, drain, cobble on
  contact), **farming** (till/plant/grow/harvest wheat/carrot/potato),
  **rivers & lakes**, **jungle/swamp/savanna biomes**.
- **Infinite chunk streaming** for normal worlds: chunk-map world,
  negative coordinates, deterministic chunk generation, edit-diff
  saves; flat/island/mountains keep bounded worlds. Legacy bounded
  normal saves migrate into streaming.
- **Stairs, slabs & fences** as partial-box shapes.
- Ore drops are now raw iron/gold, smelted in the furnace (also
  sand→glass, cobble→stone, meat/potato cooking, charcoal).

## [0.2.0] — 2026-12-18 (wave 2)

### Fixed

- **Block placement (P0):** root-caused and fixed place-block failures
  across desktop/mobile/survival, with e2e regression coverage; collected
  blocks auto-assign to the starter hotbar and the coarse-pointer toast
  no longer blocks taps through it.
- **Sky:** dome vertex colours are now filled, so the sky no longer
  renders black at noon (found by the 0.1.0 media capture review).
- **Residuals:** mob spawning, corrupt-save quarantine, unified
  export/import, service-worker precache of the full build, diamond
  availability floor + flat-preset progression, compass, death reload,
  overlay behaviour, settings restore, and save-failure surfacing.

### Changed

- **Inventory overhaul:** reworked inventory UI and interactions
  (see `tests/inventory-ui.test.ts`).
- **Fullscreen:** fullscreen play support with dedicated tests.

### Added

- **Opt-in diagnostic logging:** in-game event log with explicit
  user-triggered export (download / copy code) — never sent silently —
  plus `bun run logs:analyze` (`scripts/analyze-logs.ts`) to analyze
  exported logs, including a `--sample` round-trip. See docs/LOGGING.md.
- **Vanilla Minecraft catalogue:** parity record in
  docs/VANILLA-MINECRAFT.md.
- **Feature ideas:** 1,000-idea catalogue (docs/FEATURE-IDEAS-1000.md)
  and a ranked top 100 for the next wave (docs/NEXT-WAVE-TOP100.md,
  docs/NEXT-WAVE-PLAN.md).
- **Release media capture:** `bun run media:capture`
  (`scripts/capture-media.ts`) records screenshots and feature videos
  from actual gameplay, with a committed manifest/README per version
  (binaries gitignored; distributed via release assets).

### Dependencies

- `@vitejs/plugin-react` 5.2.0 → 6.3.1 (Dependabot PR #4).

## [0.1.0] — 2026-12-18

First release: mobile-first voxel sandbox — procedural world
(biomes/trees/caves/ores/structures), break/place, inventory + crafting +
tools, mobs, creative default with opt-in survival, day/night cycle,
WebGPU-first rendering with WebGL2 fallback, PWA offline support, and
12 screenshots + 4 feature clips captured from actual gameplay
(`release-assets/0.1.0/`).
