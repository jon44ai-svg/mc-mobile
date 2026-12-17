# Voxel Sandbox — mega-scope checklist

Branch `feat/voxel-sandbox-complete`, stacked on `chore/toolchain-ts-bun-oxc`.
Local logical commits, no push. Green gate per milestone:
`bun run check` (typecheck + oxlint + oxfmt:check + Vitest) and `bun run build`;
Playwright/Puppeteer at integration points. Bundle sizes reported for info
only (Jo, 2026-12-17: not a decision driver yet; generic/reversible first).

- [x] M0 Toolchain baseline (bun, strict TS, oxc, Vitest, Playwright+Puppeteer) — 21 tests
- [x] M1 Foundation: block/item metadata, world events+validation, player
      auto-step/fly/swim/sprint, RNG, clock, inventory, vitals, contracts
- [ ] M2 Renderer: WebGPU-first/WebGL2 fallback TSL, chunked worker mesher,
      procedural atlas, AO, transparency, sky/day-night, particles/viewmodel
- [ ] M3 Shell: React + TanStack Redact/Router/Store, menus/settings/pause/help,
      input bug fixes, HUD, accessibility
- [ ] M4 Save/load, seeds, presets, world sizes, export/import
- [ ] M5 Worldgen: biomes, trees, water, ores, caves, structures
- [ ] M6 Progression: inventory/tools/crafting/objectives, audio/haptics
- [ ] M7 Mobs + opt-in survival
- [ ] M8 PWA, deploy hardening, CI, e2e consolidation, final build for Jo

Deferred explicitly (see DECISIONS.md): multiplayer, infinite streaming,
chests/furnace/doors/beds/farming, flowing fluids, torch light propagation.
