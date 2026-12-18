# Batch 1 — top-20 implementation plan

Jo pressed "Begin working on Batch 1" 2026-12-18T20:34:25.473Z
(22:34 IST), verified via `getWorkStarts` on
`mc-mobile-feature-prioritization` before any work. Scope is the frozen
snapshot: 20 features, milestone order M1→M6, none excluded/held.
Target release v0.3.0 on branch `feat/batch1-top20` from v0.2.0 main
(`1f99442`, baseline 307/307 Vitest green).

## Architecture decisions (coordinator, reversible)

- **Block-entity sidecar** (`src/domain/block-entities.ts`): voxel grid
  stays 1 byte/block; chest/furnace/openable/sign/crop/fluid state is a
  sparse validated map. Save format gains additive optional fields
  (v1 saves still load; new fields default empty).
- **Block ids 23–44 allocated centrally** (append-only): chest, furnace,
  door, trapdoor, fence gate, bed, ladder, crafting table, farmland,
  wheat/carrot/potato crops, lava, stairs, slab, fence, sign, mud,
  jungle log/leaves, acacia log/leaves. Atlas grows 8×4 → 8×8 tiles.
- **Ore drops become raw-iron/raw-gold**; furnace smelts them (and
  sand→glass, cobble→stone, meat→cooked, potato→baked, log→charcoal,
  clay→brick). Tap-to-craft glass recipe removed so smelting matters.
- **Tap crafting stays** (mobile accessibility) and the 3×3 grid is
  added at a crafting table with shaped recipes — grid unlocks, tap
  does not regress.
- **Streaming**: chunk-map world behind existing block ports with
  deterministic per-chunk generation, negative coordinates, load/unload
  around the player and edit-diff preservation; bounded worlds remain
  the save-compatible default size presets, streaming is the world
  model underneath. Radius capped (float precision), not literally
  unbounded.
- **Shapes**: slab/stairs/fence/door/trapdoor/bed/ladder/sign render as
  partial boxes in the mesher; collision stays voxel-boolean (slab/
  stairs step-up via existing stepHeight), open doors/gates are
  non-solid via the solidity probe consulting sidecar state.
- **Lighting**: flood-fill block light (emissive sources, −1/step,
  opaque blocks) + sky light baked into vertex colours in the mesher
  kernel; daylight tint still applies on top.

## Workstreams (parallel worktrees, disjoint ownership)

| Kanban                     | Features                                            | Owns                                           |
| -------------------------- | --------------------------------------------------- | ---------------------------------------------- |
| batch1-foundation          | registry/seam/plan                                  | blocks/items/atlas/block-entities/docs         |
| batch1-lighting-shapes     | #1 lighting, #10 shapes                             | mesher-kernel, world-renderer, lighting domain |
| batch1-block-entities      | #2 #3 #5 #6 bed #7 ladder #11 signs                 | interact/furnace/chest domain                  |
| batch1-combat-survival     | #8 armor #9 bow #13 shield #16 durability #17 death | combat/survival domain                         |
| batch1-fluids-crafting     | #14 buckets #4 flowing #15 grid                     | fluids + grid-crafting domain                  |
| batch1-farming-worldgen    | #7 farming #19 rivers #20 biomes                    | terrain generator + farming domain             |
| batch1-streaming           | #18 streaming                                       | chunked world + chunk gen                      |
| batch1-ui                  | panels for above                                    | react shell/HUD/ports                          |
| batch1-integration-release | wiring/save/CI/PR                                   | game.ts, save.ts, merge, release               |

Estimates pre-registered on the kanban (model multipliers 2026-12-18:
integration ×0.438, renderer ×0.701, shell-ui ×0.486, worldgen-save
×0.435, mobs-survival ×0.481). Actuals logged per task at completion.

## Verification gate

`bun run check` (typecheck+oxlint+oxfmt+Vitest) green, production
build, Playwright/Puppeteer smoke where the VM allows, PR with CI +
React Doctor green before merge. Real-device (RMX3741) checks remain
Jo's; nothing here claims device verification.
