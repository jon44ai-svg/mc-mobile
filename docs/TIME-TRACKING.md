# Time tracking — hypothesis vs actual (append-only)

Method (Jo, 2026-12-17T23:46+02:00): pre-register hypothesis + predicted
duration (median, p10/p90, basis) before each task/milestone; record actual
wall + active minutes; explain variance (category + concrete cause) and an
improvement action. Bayesian updating per task class:
log(actual/predicted) ~ Normal(mu, sigma), prior mu0=0, kappa0=2; posterior
multiplier exp(mu) adjusts future predictions; intervals widen for small n.
Retroactive estimates are flagged and weighted 0.5. Kanban space
`mc-mobile-kanban` mirrors this file; until its actions are confirmed
available to the coordinator, this file is the sync source. Tracking never
blocks implementation; updates batch at milestones.

## Entries

| Task                                                     | Class                   | Started (IST)        | Predicted median (p10-p90) min | Actual wall/active min          | Status               | Variance explanation                                                                                                                                            | Improvement                                                                          |
| -------------------------------------------------------- | ----------------------- | -------------------- | ------------------------------ | ------------------------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| 8 planning subagents (specs)                             | research/spec           | 23:27                | retroactive 20 (10-40)         | ~6 wall / n/a active (parallel) | done                 | Faster: parallel fan-out, plans written concurrently                                                                                                            | Keep 6-10 parallel spec agents for mega-scope                                        |
| M1 foundation domain                                     | implementation          | 23:35                | retroactive 45 (25-90)         | ~5 wall                         | done a4ad2a5         | Faster: small codebase, contracts pre-designed in plans, single-author writes                                                                                   | Pre-designed contracts cut implementation time                                       |
| Deps pin + ports                                         | implementation          | 23:37                | retroactive 15 (8-30)          | ~3 wall                         | done 7a15b88,1ebee4d | One version miss (@types/react-dom) resolved by exact-latest                                                                                                    | Verify type package versions before pinning                                          |
| Render workstream                                        | implementation-parallel | 23:38                | retroactive 60 (30-120)        | ~9 wall to clean commits        | done (branch)        | Parallel child, disjoint ownership, no conflicts                                                                                                                | Disjoint file ownership works                                                        |
| Worldgen+save                                            | implementation-parallel | 23:38                | retroactive 60 (30-120)        | ~8 wall                         | done (branch)        | Same as above                                                                                                                                                   | Same                                                                                 |
| Audio                                                    | implementation-parallel | 23:38                | retroactive 45 (25-90)         | ~5 wall                         | done (branch)        | Same                                                                                                                                                            | Same                                                                                 |
| React shell                                              | implementation-parallel | 23:38                | retroactive 75 (40-150)        | ~9 wall                         | done (branch)        | Same; integration risk remains (Redact compat unproven until wired)                                                                                             | Spike Redact early in integration                                                    |
| Input                                                    | implementation-parallel | 23:38                | retroactive 45 (25-90)         | ~5 wall                         | done (branch)        | Same                                                                                                                                                            | Same                                                                                 |
| Mobs/objectives                                          | implementation-parallel | 23:38                | retroactive 45 (25-90)         | ~5 wall                         | done (branch)        | Same                                                                                                                                                            | Same                                                                                 |
| Deploy/PWA/CI/e2e                                        | implementation-parallel | 23:38                | retroactive 45 (25-90)         | ~10 wall                        | done (branch)        | Parallel child, disjoint ownership                                                                                                                              | Same                                                                                 |
| Integration: merge 7 branches + Game wiring + main entry | integration             | pre-registered 23:47 | 90 (45-180)                    | ~15 wall (23:47-00:02)          | done 130c07c         | Hypothesis held: merges clean, seams matched pre-designed ports; faster because workstream APIs were specified before implementation (parallel_speedup + reuse) | Keep contract-first parallel workstreams; integration predictions shrink toward x0.2 |
| E2E (Playwright both backends + Puppeteer) + fixes       | verification            | pre-registered 23:47 | 45 (20-100)                    | ~12 wall                        | done c09f6d1         | WebGL 13 passed/5 skipped; WebGPU selected but SwiftShader buffer limit black-screens (unknown_unknowns, environment) — documented, not hidden                  | Assert real backend in e2e (done); verify WebGPU on real device                      |
| Final build for Jo + report                              | delivery                | pre-registered 23:47 | 20 (10-40)                     | —                               | pending              | Single-file inline may need worker/PWA adjustments                                                                                                              | Ship dist zip + single-file if feasible, else dist path                              |

Posterior note (retroactive, weight 0.5): implementation-parallel actual/
predicted ratios ~0.12-0.2 suggest coordinator predictions for parallel
child work are far too pessimistic; multiplier exp(mu) will shrink future
parallel-workstream predictions substantially, but integration (serial,
seam-heavy) is a different class and keeps wide intervals.

Update 2026-12-18 ~00:05 IST: integration + verification actual/predicted
ratios ~0.17 and ~0.27, consistent with the kanban model multiplier x0.32 —
coordinator predictions remain far too pessimistic across classes, not just
parallel work. Future predictions should use the kanban `predict` action.
Kanban `mc-mobile-kanban` actions confirmed available; statuses synced at
this milestone (workstreams done, integration done).

## Wave 2 summary (2026-12-18, from kanban tasks)

Predicted vs actual minutes per workstream. Actuals are estimates from
kanban task records; workstreams ran largely in parallel, so wall-clock
for the wave is far less than the sum of actuals, and individual actuals
overlap. Predictions were raw (pre-model-adjustment) and again ran high
for parallel-agent work, consistent with the earlier posterior.

| Workstream                    | Predicted min | Actual min (est.) |     Ratio |
| ----------------------------- | ------------: | ----------------: | --------: |
| Plan                          |            31 |                12 |      0.39 |
| Place-block fixes             |            65 |               ~40 |     ~0.62 |
| Inventory overhaul            |            90 |                34 |      0.38 |
| Vanilla catalogue             |            51 |                 3 |      0.06 |
| Diagnostic logging + analyzer |            77 |                12 |      0.16 |
| Media capture                 |            74 |                57 |      0.77 |
| Residuals (combined)          |           108 |               ~39 |     ~0.36 |
| Fullscreen                    |            25 |                13 |      0.52 |
| 1,000 ideas → top 100         |            68 |                 4 |      0.06 |
| **Total**                     |       **589** |          **~214** | **~0.36** |

Notes: catalogue/ideas work (research/writing, highly parallelizable)
came in at ~0.06 of prediction; media capture (serial, headless
software rendering, review loops) was closest to prediction at 0.77.
Improvement: apply the kanban model multiplier (~x0.285 overall at last
reconcile) to raw predictions, with a wider interval / higher multiplier
for serial capture-and-review work.
