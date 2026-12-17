# Decisions

Q&A results, dilemmas (including open ones and Jewel's priors), and decisions
from both Jo and Jewel. Append-only: new entries go at the bottom with an ISO
timestamp (Asia/Jerusalem); resolutions are appended as new entries that
reference the open dilemma they close — history is never rewritten.

Entry format: Question/Dilemma, Options considered, Decision, Rationale,
Status (decided/open), Who (Jo/Jewel).

---

## 2026-12-17T20:29+02:00 — Agent name

- **Question/Dilemma:** What should the personal agent be called?
- **Options considered:** Sunny (initial choice), then Jewel.
- **Decision:** Jewel.
- **Rationale:** Jo's preference.
- **Status:** decided
- **Who:** Jo

## 2026-12-17T20:5x+02:00 — mc-mobile clone initially empty

- **Question/Dilemma:** Cloning mc-mobile produced an empty repo — retry or
  investigate?
- **Options considered:** Retry the clone; treat repo as new/empty.
- **Decision:** Jo said retry; the repo then had `main` with "Voxel Sandbox"
  (Vite + Three.js).
- **Rationale:** Transient clone/remote state.
- **Status:** decided (observed)
- **Who:** Jo + Jewel

## 2026-12-17T20:5x+02:00 — Build + 4-subagent audit

- **Question/Dilemma:** What is the state of mc-mobile and what matters most?
- **Options considered:** Four parallel audit lenses: visuals/HUD, gameplay,
  perf/deploy, code bugs.
- **Decision:** Key findings — flat colors/no textures; **no persistence is
  the biggest gap**; whole-world remesh per edit; BREAK button under the
  hotbar on phones; no desktop block select while pointer-locked; `npm test`
  broken on Node 24 but 21/21 tests pass via glob. Roadmap prioritized: P1
  bugs, chunked meshing, save/load+seeds, textures/AO/HUD, sound,
  shell/settings, richer world, inventory/crafting, mobs,
  PWA/export/multiplayer later.
- **Rationale:** Audit evidence over guessing; persistence undercuts the
  sandbox premise.
- **Status:** decided (findings recorded; roadmap input to later scope Q&A)
- **Who:** Jewel (audit), Jo (commissioned)

## 2026-12-17T23:16+02:00 / 23:21+02:00 — Standing preferences

- **Question/Dilemma:** What are Jo's standing dev/workflow preferences?
- **Options considered:** Ad-hoc per task vs recorded standing preferences.
- **Decision:** Recorded in `docs/REQUIREMENTS.md`: shorthand remember/rem =
  global memory, y = yes, . = continue; bun/pnpm > npm, uv > pip; SOLID for
  non-one-offs; TS > JS with strictest typing; oxc (oxlint/oxfmt), Vitest,
  Puppeteer, Playwright; plan first, grill Jo when unsure; 3–10 subagents
  per task; git best practices + worktrees; no destructive `rm` without
  dry-run/consequence check; timestamped requirements file per project;
  persist Q&A/dilemmas/decisions (23:26).
- **Rationale:** Avoid re-asking; make preferences durable and auditable.
- **Status:** decided
- **Who:** Jo

## 2026-12-17T23:21+02:00 — Dilemma: bun vs pnpm

- **Question/Dilemma:** Which package manager is the mc-mobile standard?
- **Options considered:** bun (installed, 1.4.4) vs pnpm (not installed).
- **Decision:** bun is the mc-mobile standard.
- **Rationale:** Jo's preference + already installed; pnpm absent.
- **Status:** decided
- **Who:** Jo

## 2026-12-17T23:21+02:00 — Dilemma: main tree vs worktree

- **Question/Dilemma:** Do the toolchain migration in the main checkout or a
  git worktree?
- **Options considered:** In place on `main`; worktree
  `~/workspace/mc-mobile-worktrees/toolchain-ts-bun` on branch
  `chore/toolchain-ts-bun-oxc`.
- **Decision:** Worktree; main tree stays clean.
- **Rationale:** Jo's git/worktree preference; isolates the migration.
- **Status:** decided
- **Who:** Jo

## 2026-12-17T23:21+02:00 — Dilemma: uncommitted vs commits

- **Question/Dilemma:** Leave migration changes uncommitted or commit?
- **Options considered:** Working tree only; commit in logical chunks, no
  push.
- **Decision:** Commit in logical chunks along the way (Jo: "commit along
  the way"), no push.
- **Rationale:** Reviewable history; stacked follow-up branch needs a clean
  base.
- **Status:** decided
- **Who:** Jo

## 2026-12-17T23:21+02:00 — Dilemma: requirements file location

- **Question/Dilemma:** `REQUIREMENTS.md` at repo root or in `docs/`?
- **Options considered:** Root; `docs/REQUIREMENTS.md`.
- **Decision:** `docs/REQUIREMENTS.md` (uppercase docs convention, linked
  from README).
- **Rationale:** Fits existing `docs/ARCHITECTURE.md` / `docs/HANDOFF.md`.
- **Status:** decided
- **Who:** Jo

## 2026-12-17T23:22+02:00 — Toolchain dilemmas (migration mechanics)

- **Question/Dilemma:** How to land oxc/Vitest/Playwright/Puppeteer/strict TS
  without footguns?
- **Options considered:** Per-tool research (advisor + subagents) vs naive
  defaults.
- **Decision:** oxfmt is 0.x beta → pin exact; bare `oxfmt` writes in place,
  so `format:check` uses `--check`. Playwright runs on Node (not
  `bun --bun`, gaps) with bun as package manager. Puppeteer browser via
  explicit `puppeteer browsers install` (bun blocks postinstall; avoid
  `trustedDependencies`, which replaces bun's default allowlist). Vitest
  `include` scoped to `tests/**` so it never swallows Playwright e2e specs.
  `skipLibCheck: true` as the pragmatic strictness line. `@types/three`
  matched to the three minor (later: both pinned exact). Headless WebGL via
  SwiftShader flags. Test parity: exactly 21 tests before adding new ones.
- **Rationale:** Each default had a concrete failure mode; research-backed
  settings avoid them.
- **Status:** decided
- **Who:** Jewel (research), Jo (toolchain mandate)

## 2026-12-17T23:21–23:25+02:00 — Main-chat Q&A: missing features + TanStack Redact

- **Question/Dilemma:** "All missing features + migrate to TanStack Redact" —
  what exactly is in scope?
- **Options considered:** Q1 TanStack scope; Q2 feature scope; Q3 base
  branch; Q4 commit policy; Q5 assets; Q6 game mode default.
- **Decision:** Q1: Redact is real (`@tanstack/redact` 0.2.0, React-runtime
  replacement via Vite plugin aliasing react/react-dom; pin exact;
  synchronous-rendering tradeoff accepted for HUD/menus, game loop outside
  React) + TanStack Router + Store, client-only, NO Start/SSR. Q2:
  everything EXCEPT multiplayer + infinite streaming world (chunked
  meshing, larger fixed worlds, export/import codes instead). Q3: stack on
  the toolchain branch. Q4: local logical commits, no push. Q5: procedural
  art/audio, no external assets/IP. Q6: creative default, survival opt-in.
- **Rationale:** Jo: "except these two, y for rest", then y.
- **Status:** decided
- **Who:** Jo

## 2026-12-17T23:25+02:00 — Dilemma (OPEN at the time): WebGPU fallback

- **Question/Dilemma:** Jo said use WebGPU. WebGPU-first with WebGL2 fallback
  vs WebGPU-only?
- **Options considered:** WebGPU-only; WebGPU-first + fallback; stay WebGL.
- **Decision:** Pending research (Three WebGPURenderer r187+, mobile
  Safari/Chrome support, bundle, headless testing, compute meshing).
- **Rationale:** Jewel prior: fallback likely needed mainly for iOS Safari.
- **Status:** open (resolved by the 23:26 resolution entry below)
- **Who:** Jo (mandate), Jewel (prior)

## 2026-12-17T23:25+02:00 — Dilemma (OPEN at the time): Phaser / other engines

- **Question/Dilemma:** Is Phaser (or another engine) relevant?
- **Options considered:** Phaser/Pixi/Excalibur (2D); Babylon/PlayCanvas/
  Godot/Bevy (3D); stay on Three.js.
- **Decision:** Pending research.
- **Rationale:** Jewel prior: Phaser is 2D, irrelevant for the voxel world;
  React covers HUD/minimap.
- **Status:** open (resolved by the 23:26 resolution entry below)
- **Who:** Jo (question), Jewel (prior)

## 2026-12-17T23:25+02:00 — Dilemma (OPEN at the time): Rust components

- **Question/Dilemma:** Should any component be Rust/WASM?
- **Options considered:** Meshing, terrain/caves, lighting/AO, physics, mob
  AI, save compression vs JS/Web Workers; boundary costs; VM toolchain.
- **Decision:** Pending research.
- **Rationale:** Jewel prior: premature at 48³; meshing/terrain are
  candidates if the world grows; want measured triggers.
- **Status:** open (resolved by the 23:27 resolution entry below)
- **Who:** Jo (question), Jewel (prior)

## 2026-12-17T23:25+02:00 — Architecture plan for stacked follow-up

- **Question/Dilemma:** How to structure the feature implementation?
- **Options considered:** React Three Fiber vs imperative Three; monolith vs
  layered; big-bang vs sequential workstreams.
- **Decision:** React shell/HUD/menus only; Three.js imperative behind a
  renderer adapter; no React Three Fiber (mesher perf); domain pure strict
  TS; SOLID layers preserved; 6 workstreams integrated sequentially with a
  commit per milestone.
- **Rationale:** Keeps the hot loop allocation-free and the domain testable.
- **Status:** decided
- **Who:** Jewel (plan), Jo (approved)

## 2026-12-17T23:26+02:00 — Resolution: engine choice (closes Phaser dilemma)

- **Question/Dilemma:** Phaser / other engines (open entry above).
- **Options considered:** Phaser/Pixi/Excalibur (2D, can't render a voxel
  world; Phaser ~345KB gzip alone); Babylon (~455KB gzip minimal vs Three
  ~135KB, GUI duplicates the Redact shell, Havok is the wrong model for a
  voxel grid); PlayCanvas (~557KB, editor value low); Godot web (WebGL2
  only, huge export, rewrite); Bevy (5–15MB web, full Rust rewrite).
- **Decision:** Stay on Three.js. Voxel meshing/raycast/physics/terrain are
  custom in every engine, so switching buys nothing. Revisit triggers:
  WebXR/PBR/editor content → Babylon; native store target → Godot/Bevy; 2D
  spin-off → Phaser/Pixi.
- **Rationale:** Research-backed; Jewel prior (Phaser irrelevant) confirmed.
- **Status:** decided
- **Who:** Jewel (research), Jo (scope)

## 2026-12-17T23:26+02:00 — Resolution: WebGPU-first with WebGL2 fallback

- **Question/Dilemma:** WebGPU fallback (open entry above).
- **Options considered:** WebGPU-only; separate hand-rolled WebGLRenderer
  path; Three `WebGPURenderer` from `three/webgpu` with automatic WebGL2
  fallback.
- **Decision:** WebGPU-first via Three `WebGPURenderer` with automatic
  WebGL2 fallback (one renderer, one TSL material path). NOT WebGPU-only
  (iOS <26, Firefox Android, WebViews, blocklisted GPUs), NOT a separate
  hand-rolled WebGL path. Async renderer-factory, await init, `?webgl`
  forceWebGL QA override, backend shown in debug HUD, both backends in
  Playwright/Puppeteer tests (headed+Xvfb/SwiftShader for WebGPU
  screenshots). Pin three + @types/three exact matching. Bundle +~70–90KB
  gzip; mitigate with named imports, lazy game chunk, bundle budget (budget
  later superseded as a gate — see 23:30 entry). CPU 16³ chunk meshing; GPU
  compute meshing deferred (breaks fallback parity; CPU chunk mesh is
  sub-ms). Device-loss watchdog + autosave recovery.
- **Rationale:** Research-backed; fallback covers real mobile gaps with one
  code path.
- **Status:** decided
- **Who:** Jewel (research), Jo (WebGPU mandate)

## 2026-12-17T23:27+02:00 — Resolution: no Rust/WASM now (closes Rust dilemma)

- **Question/Dilemma:** Rust components (open entry above).
- **Options considered:** Rust/WASM per component vs optimized JS + workers.
- **Decision:** No Rust/WASM now for any component. Measured: optimized JS
  whole-world remesh 2.8ms vs current 9.5ms desktop; 16³ chunk 0.27ms, 32³
  0.79ms; terrain gen trivial. Plan: optimized JS kernels (pure typed-array,
  no DOM/Three imports) + worker pool with transferable buffers behind a
  port — that port is the future Rust seam. Rust later only for
  binary-greedy meshing+AO+light propagation as one resident-in-WASM kernel
  (terrain/fluids same crate) if triggers fire: p95 remesh >4ms/chunk on
  target phone after optimized JS+worker+budget, or sustained streaming
  dozens of chunks/sec, roughly the 256² columns+caves+colored-light
  regime. Never Rust for physics/collision, raycasting, save compression
  (seed+edit-diff+RLE+CompressionStream), or game logic. Mob AI in JS unless
  hundreds of mobs with long-range 3D pathfinding. No SharedArrayBuffer now
  (COOP/COEP cost). Rust is not installed in the VM; adoption cost recorded.
- **Rationale:** Measurements show JS is not the bottleneck; Jewel prior
  ("Rust premature at 48³, meshing/terrain candidates if world grows")
  confirmed and quantified.
- **Status:** decided
- **Who:** Jewel (research), Jo (question)

## 2026-12-17T23:30+02:00 — Bundle size is not a decision driver yet; keep it generic

- **Question/Dilemma:** How much should gzip/bundle size weigh in choices?
- **Options considered:** Bundle budgets as gates; size as one factor among
  many; ignore size for now.
- **Decision:** Jo: "I don't really care about gzip package sizes yet. If
  you make stuff generic we can make changes later." Bundle/gzip size is
  not a decision driver or blocker yet — no bundle budgets as gates, don't
  reject libraries/features solely for size, report sizes for info only.
  Prioritize generic/reversible architecture (ports/adapters/seams around
  renderer, kernels, audio, storage, input, UI, entities, world gen) so
  choices can change later. Settled decisions (Three.js, WebGPU+fallback,
  Redact+Router+Store, no Rust now) stand, but bundle-size arguments in
  them carry lower weight now; generic seams keep alternatives revisitable.
  This supersedes the "bundle budget" mitigation note in the WebGPU
  decision (size reporting stays informational).
- **Rationale:** Reversibility beats premature size optimization.
- **Status:** decided
- **Who:** Jo

## 2026-12-17T23:38+02:00 — Mega-scope implementation start + deferrals

- **Question/Dilemma:** How to execute the approved mega-scope without fake
  breadth, and what is explicitly deferred?
- **Options considered:** Big-bang rewrite; milestone integration with green
  gates per commit; parallel workstreams with disjoint file ownership.
- **Decision:** Milestones M1-M8 in `docs/CHECKLIST.md`, integrated
  sequentially on `feat/voxel-sandbox-complete` stacked on the toolchain
  branch, commit per milestone, no push. Deferred with rationale:
  multiplayer + infinite streaming (Jo-approved exclusion; export/import
  codes instead); chests/furnace/doors/beds/farming (need per-block state +
  containers + tick scheduler; re-enter after inventory/entities stabilize);
  flowing fluids (static water first; flow needs ticking + non-solid liquid
  semantics); torch light propagation (fake emissive first; real propagation
  is the future Rust-kernel candidate). Generic ports/adapters prioritized
  over bundle size per Jo's 23:30 update.
- **Rationale:** Playable, verified increments beat unverifiable breadth.
- **Status:** decided
- **Who:** Jewel (coordinator), Jo (scope)

## 2026-12-17T23:46+02:00 — Time tracking + live kanban

- **Question/Dilemma:** How to estimate/track task durations and status?
- **Options considered:** Ad-hoc estimates; pre-registered predictions with
  Bayesian updating + live kanban.
- **Decision:** Jo: pre-register hypothesis + predicted median/p10/p90 before
  each task; record actual wall/active; explain variance + improvement;
  log(actual/predicted) ~ Normal(mu,sigma), prior mu0=0 kappa0=2, posterior
  multiplier exp(mu) per task class; retroactive estimates flagged weight
  0.5. Live kanban space `mc-mobile-kanban` updated on every status/field
  change; `docs/TIME-TRACKING.md` append-only sync source until kanban
  actions are confirmed. Tracking batches at milestones, never blocks work.
- **Rationale:** Scientific-method estimation improves with data.
- **Status:** decided
- **Who:** Jo

## 2026-12-18 ~00:05 IST — Integration landed; WebGPU headless limitation

- All seven workstreams merged into `feat/voxel-sandbox-complete`
  (input, audio, mobs, worldgen/save, render, shell, deploy), then the real
  `Game` composition root wired behind `GamePort` (`130c07c`), React shell
  entry (`src/main.tsx`, Redact plugin), lazy game chunk, PWA manifest/icons
  - service-worker registration, legacy `main.ts`/HUD and renderer-factory
    shim removed (no bare `three` imports remain).
- Runtime errors: de-duplicated dismissible toasts only; fatal overlay
  reserved for startup failure (audit P1). Repeated GPU errors collapse.
- Dilemma: headless WebGPU (SwiftShader) selects the WebGPU backend but
  fails chunk buffer uploads (`createBuffer ... too large ...
  mappedAtCreation`, 30-43 kB buffers) leaving a black canvas. Options:
  (a) accept as VM limitation, WebGL2 verified, real-device WebGPU to be
  confirmed by Jo; (b) runtime fallback to WebGL on GPU error (restart
  renderer); (c) smaller chunk buffers. Prior: (a) now, (b) is the right
  robustness seam if real devices show similar limits — device-loss
  watchdog already surfaces the failure. Not silently claiming WebGPU
  works: it is unverified on real hardware.
- Service worker behind the Basic-auth demo caches the authed shell;
  flagged by deploy workstream, accepted for now, revisit if the demo
  host becomes long-lived.
- Confirmed deferrals (unchanged): multiplayer, infinite streaming,
  chests/furnace/doors/beds/farming, flowing fluids, torch light
  propagation. Each needs per-block state / tick scheduler / liquid
  semantics; re-enter after this integration stabilizes on device.
- Deploy: compose image tags pinned exact, digests still TODO (needs
  registry access to resolve, commands in compose comments); Docker stack
  not run end-to-end in this VM.
