# Changelog

All notable changes to Voxel Sandbox are documented here. Versions follow
`package.json`; release process in [docs/RELEASING.md](docs/RELEASING.md).
Media for each release is actual gameplay footage (see
`release-assets/<version>/manifest.json` for provenance; capture forces the
WebGL2 backend via `?webgl`, disclosed there).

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
