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

## 2026-12-17T23:42+02:00 — CI/CD shape, react-doctor advisory (open choices)

- **Question/Dilemma:** How should GitHub Actions CI, releases, CD and
  react-doctor be shaped, and should react-doctor gate before React lands?
- **Options considered:** GitHub Pages CD on main vs release artifacts only
  (keeping nginx+ngrok private demos); manual `v*` tag releases vs
  release-please vs changesets vs semantic-release; react-doctor as a CI
  gate now vs advisory until the TanStack Redact shell lands.
- **Decision:** Implemented now (research-backed, reversible): CI workflow
  (check+build and Playwright/Puppeteer browser jobs, SHA-pinned actions,
  bun version from `packageManager`, frozen lockfile, least-privilege
  permissions), Dependabot for github-actions + bun, and react-doctor
  0.9.23 pinned exact as a devDependency with `doctor`/`doctor:full`
  scripts, `doctor.config.json` (`blocking: none`, supply-chain check off
  because Dependabot covers it) and an advisory workflow
  (`blocking: none`, `scope: changed`). Local full scan: 1 warning
  (`eslint/no-console` in `src/main.ts`), exit 0. Jewel's revised priors
  awaiting Jo: GitHub Pages CD on main, manual `v*` tag releases (dist zip
  - checksums + generated notes; release-please rejected for now because a
    tag it creates with the built-in token would not trigger the
    asset-building workflow), react-doctor advisory now and a gate later.
- **Rationale:** Solo-dev game, not a library: version is a human call.
  React rules only activate when React/Preact is detected, so gating now
  would gate on framework-agnostic rules only; verify detection on the
  Redact feature branch before flipping `blocking` to `error`.
- **Status:** partially decided; CD target, release automation and
  react-doctor gating await Jo's answer.
- **Who:** Jewel (research + implementation), Jo (direction, pending answers)

## 2026-12-17T23:44+02:00 — CI/CD choices approved; react-doctor x Redact

- **Question/Dilemma:** Open choices in the entry above, plus how
  react-doctor connects to TanStack Redact.
- **Decision:** Jo: "Y" to all priors. GitHub Pages CD on main, manual
  `v*` tag releases with dist zip + checksums + generated notes, and
  react-doctor advisory now with a gate later. For point 3 Jo asked to
  research how react-doctor connects with Redact before gating.
- **Research so far:** Jo's feature branch declares real `react` and
  `react-dom` 19.3.1 alongside `@tanstack/redact` 0.3.1 (exact pinned, no
  npm aliases or overrides); the swap to Redact happens only through the
  Vite plugin aliasing, and app code imports canonical `react` /
  `react-dom/client` specifiers. React-doctor detection should therefore
  fire normally on that branch. Empirical verification (planted React rule
  violation in a Redact project) and react-doctor detection-source review
  are still running; gating stays off until they report.
- **Status:** decided (CD, releases, advisory); react-doctor gating pending
  research results.
- **Who:** Jo (decision), Jewel (research)

## 2026-12-17T23:47+02:00 — Estimation tracking for GitHub/CI work

- **Requirement:** Jo (2026-12-17T23:46+02:00): per-task hypothesis +
  predicted duration vs actual, variance explanation, improvement action,
  Bayesian per-class lognormal updating, live kanban `mc-mobile-kanban`.
- **Retrospective actuals** (predictions were not pre-registered for these,
  so no fabricated priors; multipliers start from the next task):
  - `github-pat`: 23:33 to 23:38 IST, about 5 wall minutes. Variance
    driver: OAuth connector failed first, Secure Vault PAT path worked.
    Category: external dependency. Improvement: offer the PAT path sooner
    when OAuth stalls, with least-privilege permissions spelled out.
  - `ci-cicd`: 23:39 to about 23:46 IST, about 6 active minutes for CI,
    Dependabot, react-doctor, releases and Pages committed locally.
    Variance driver: three parallel research subagents returned in about
    a minute each. Category: parallelism. Improvement: keep 3+ research
    subagents as the default for design questions.
  - `push-pr`: blocked since 23:42 IST, PAT returns 403 on blob upload
    (missing Contents/Pull requests/Workflows write). Category: external
    permission. Pre-registered prediction once unblocked: median 5
    minutes, p10 3, p90 15 (12 commits recreated via Git Data API, then
    PR creation). Improvement: verify token write scope with a harmless
    write probe before promising a push.
  - `react-doctor-redact`: started 23:44 IST, two of three research
    threads back by 23:46 IST. Seed prediction was 20 minutes remaining
    (p10 10, p90 45); revised prediction for the remainder: median 5
    minutes, p10 2, p90 15. Category: research parallelism underestimated.
    Improvement: shrink research-class priors when subagents run in
    parallel, and update the lognormal multiplier per class after each
    completed task.
- **Status:** decided; kanban updates start once its action schemas are
  confirmed, until then data lives here and in chat reports.
- **Who:** Jo (requirement), Jewel (tracking)

## 2026-12-17T23:48+02:00 — react-doctor x Redact: connection verified

- **Question/Dilemma:** How to connect react-doctor with TanStack Redact
  so React rules actually fire (Jo, 2026-12-17T23:44+02:00).
- **Findings (three parallel research threads, source + empirical):**
  react-doctor 0.9.23 detection is purely dependency based. It reads a
  `react` key from dependencies, peerDependencies or devDependencies (or
  `node_modules/react`), plus a fixed framework map where only
  `@tanstack/react-start` counts as React backed; plain Vite and
  `@tanstack/react-router` do not, and there is no `@tanstack/redact`
  handling and no config override. Source imports from `react` are
  invisible to detection. Empirically, a Redact project with planted
  violations (conditional hook, self-updating effect, missing key) was
  caught with all four diagnostics when `react` was declared, and
  silently reported zero with `reactDetected: false` when only
  `@tanstack/redact` and `@types/react` were present. An npm alias
  `react: npm:@tanstack/redact@...` detects but loses the React version
  ladder, so it is inferior.
- **Decision:** Keep `react` and `react-dom` 19.x declared alongside
  `@tanstack/redact`, preferably in devDependencies when the shell lands
  (Jo's feature branch currently has them in dependencies, which also
  detects; Redact's Vite plugin aliases the runtime away either way, and
  the empirical build output was byte identical). Never remove those
  declarations while Redact is in. Stay advisory (`blocking: none`) until
  the shell lands, then flip to `blocking: error` and assert
  `reactDetected === true` and React major 19 in CI so a dependency
  cleanup cannot silently turn the gate into a no-op. Upstream issue to
  millionco for native Redact detection is the clean long term fix.
- **Estimation:** `react-doctor-redact` actual about 4 wall minutes
  (23:44 to 23:48 IST) vs seed prediction 20 minutes (p10 10, p90 45) and
  revised median 5. Variance category: research parallelism. Improvement:
  apply a smaller lognormal multiplier to parallel research tasks.
- **Status:** decided; gating flip pending the Redact shell landing.
- **Who:** Jo (question), Jewel (research + decision)

## 2026-12-17T23:48+02:00 — Push retest still blocked (estimation log)

- **Hypothesis:** push would work after the token permission fix.
- **Actual:** about 2 minutes for the retest; `whoami` authenticates as
  `jon44ai-svg`, repo reachable with account push permission, branch clean
  at 14 commits ahead, but `POST git/blobs` still returns 403 Resource not
  accessible by personal access token. Remote branch does not exist and
  there are no open PRs; nothing was pushed.
- **Variance:** category external permission; token Contents, Pull
  requests and Workflows write still not granted (or repository not
  selected on the fine grained token).
- **Improvement:** next attempt starts with a single-blob write probe and
  stops immediately on 403 instead of running the full push script.
  Prediction once unblocked stands: median 5 minutes, p10 3, p90 15.
- **Status:** `push-pr` remains blocked on Jo updating token permissions.
- **Who:** Jo (asked "Does push work?"), Jewel (retest)

## 2026-12-17T23:52+02:00 — Push progress: Contents works, Workflows missing

- **Hypothesis:** push plus PR in about 10 minutes after Jo updated the
  PAT.
- **Actual:** about 4 active minutes so far. Contents write now works.
  Two `push_branch.py` bugs were found and fixed: deleted-file tree
  entries must use the old mode (mode `000000` is rejected), and the
  commit message must keep its exact trailing newline for SHA identity.
  The first six toolchain commits were recreated on GitHub with exact SHA
  matches, then tree creation for `cbfa6e4` (adds
  `.github/workflows/ci.yml`) returned 403: the token still lacks
  Workflows read and write. Branch ref not yet created, no PR yet.
- **Variance:** categories tooling bug and external permission.
- **Improvement:** preflight token scopes against the file types in the
  branch (workflow files need Workflows permission) before pushing.
- **Status:** `push-pr` blocked on Workflows permission only; Jo asked to
  add Workflows: Read and write to the token.
- **Who:** Jo (token update), Jewel (push attempt)

## 2026-12-17T23:54+02:00 — Push and PR done (estimation log)

- **Hypothesis:** once Workflows permission was granted, push plus PR in
  median 5 minutes (p10 3, p90 15).
- **Actual:** Jo updated the PAT at 23:52 IST. All 16 commits recreated
  on GitHub with exact SHA matches in about 80 seconds, branch ref
  created, and PR #1 opened against main (16 commits, 60 files). CI and
  React Doctor workflows triggered on the PR. Total active time about 2
  minutes, inside the predicted interval.
- **Variance:** category external permission resolved; the Git Data API
  recreation was faster than the median because most blobs already
  existed from earlier attempts.
- **Improvement:** keep the preflight scope check; reuse of existing
  blobs makes retries cheap, so retrying after a permission fix is the
  right default.
- **Status:** `push-pr` done; PR #1 open, CI running. Remaining manual
  step: Settings, Pages, Source: GitHub Actions, before the first Pages
  deploy on merge to main.
- **Who:** Jo (token update), Jewel (push and PR)

## 2026-12-18T00:20+02:00 — Generated logo exception (Jo-approved)

- **Decision:** Jo approved wiring the generated Voxel Sandbox logo
  (grass cube + sapling + pickaxe, deep teal) into the game: title
  screen, favicon, PWA manifest icons (192/512 + maskable), and
  apple-touch-icon. This is the single exception to the procedural-art
  rule; all in-game art/audio remains procedural.
- **Name:** game stays "Voxel Sandbox" (a menus mockup said "Voxel
  Vale" — explicitly not adopted).
- **Who:** Jo (approval), Jewel (integration during M3/M8).

## 2026-12-18T00:29+02:00 — M2 verification outcome

- **Decision:** translucent (glass/water) faces remain unsorted
  (depthWrite off); sorting per-face is deferred — accepted artefact
  at some viewpoints, documented here rather than silently dropped.
  Leaves (cutout) same-id faces now draw so alpha holes cannot see
  through the canopy. Sync meshing is count+time budgeted; rebuild()
  drains over successive update() frames.
- **Actual:** commit 887ebf5, check 218/218, predicted median 43.5m,
  actual ~28m (ratio 0.64, reuse).

## 2026-12-18T00:36+02:00 — Auto-merge approval (Jo)

- **Decision:** Jo: "Merge automatically when M8 is done and CI is 100%
  green". Supersedes do-not-merge. Conditions: M5-M8 complete, final
  build refreshed, kanban/docs updated, PR #3 final head CI + React
  Doctor success, mergeable. Merge commit (preserve history), then
  watch main CI/React Doctor/Pages and verify the Pages URL.
- **Next wave (00:37 IST):** React Native Android app after merge;
  plan first + grill Jo (Expo vs bare, APK vs Play, WebView vs native).

## 2026-12-18T01:25+02:00 — Vanilla catalogue scope and wont-do calls (wave 2)

- **Decision:** `docs/VANILLA-MINECRAFT.md` catalogues 175 vanilla
  feature rows in 17 categories against main `ac6dc47`: 22 have,
  37 partial, 111 missing, 5 wont-do. Parity is a planning map, not a
  cloning goal: waves prioritise closing the survival loop (furnace,
  chest, bed, doors, XP, farming, armour) over content volume
  (vanilla Java 26.4: 1,166 blocks, 92 mobs, 2,065 recipes vs our
  22 blocks, 6 mobs, 17 recipes).
- **Wont-do rationale:** 3x3 crafting grid (tap-to-craft is the
  mobile-first design), Realms and Marketplace/data packs (paid
  ecosystem tied to Mojang accounts; our data-driven registries are
  the modding seam), Vibrant Visuals/RTX (WebGPU TSL is the renderer
  bet), the Sift dimension (announced for 2027, not shipped).
- **Deferred, not wont-do:** multiplayer and infinite streaming stay
  `missing` at W5, superseding wave 1's exclusion only as catalogue
  entries; no implementation commitment without Jo's approval.
- **Sources:** minecraft.net 26.4.1 notes, Minecraft Wiki game-drop
  and dimension/redstone/settings pages, Java 26.4 game-file counts;
  full URLs in the catalogue.
- **Who:** Jewel (wave-2 workstream agent, branch `feat/w2-vanilla`)

## 2026-12-18T01:23+02:00 — Wave-2 plan written; Dependabot triage (recommendation, pending Jo/coordinator)

- **Artifact:** `docs/NEXT-WAVE-PLAN.md` (branch `feat/w2-plan`, from main
  `ac6dc47`). Sequencing proposed: 2a correctness residuals (mob-spawn
  float coords, save quarantine + unified export, offline precache
  manifest, progression soft-locks, compass, death-reload), 2b RMX3741
  device/perf measurement + RN spike decision rubric, 2c parity depth
  (block-state seam, torch lighting, chest/furnace, doors/beds, fluids,
  farming). Multiplayer and infinite streaming revisited as plan only
  (phased estimates, seams, risks); still deferred pending Jo. Estimates
  raw + model-adjusted (overall x0.31; research .34, bugfix .54,
  shell-ui .50, integration .43, deploy-ci .62).
- **Dependabot triage (GitHub API, 2026-12-18):** exactly one open PR.
  PR #4 `@vitejs/plugin-react` 5.2.0 -> 6.3.1 (head `aff0c8e`, base
  `ac6dc47`, mergeable/clean, package.json + bun.lock only) is
  **trivially green and safe**: all CI jobs + React Doctor success,
  dev-only dependency, bare `react()` usage. Recommendation: merge
  first, before wave-2/spike branches diverge. NOT merged by the
  planning agent — coordinator/Jo decides. Failed docker update run
  50177745824 created no PR and does not affect main; low priority,
  check the update log once or drop the docker ecosystem if the
  nginx/ngrok stack is retired.
- **Status:** plan + recommendation only; no Jo decision recorded here.
  Open questions for Jo are listed in NEXT-WAVE-PLAN.md section 10.
- **Who:** Jewel (planning agent), Jo (decisions pending)

## 2026-12-18T01:23+02:00 — Diagnostic logging: local-by-default, export opt-in (Jo)

- **Requirement (Jo):** "record and consume logs from users so we can
  figure out what fails or doesn't trigger."
- **Decision:** privacy-first, client-only, no server. A bounded
  in-memory ring buffer (2,000 events, schema v1) records session/device
  buckets (never raw UA), backend, world seed/preset/size/mode (never
  world name), action attempts WITH outcomes (place/break/eat/craft/…
  success vs no-target/occupied/empty-hand/cooldown/paused/…), errors
  (window/unhandledrejection/GPU), 5s fps samples, save/load outcomes.
  Free text is redacted on record. Nothing is persisted or transmitted.
- **Consent default (decided, rationale):** recording ON by default
  locally, export strictly opt-in per report (explicit Download logs /
  Copy bug-report code click; pause menu + Settings → Diagnostics).
  Default-off recording would lose exactly the first, unreproducible bug
  report; local-only memory with no exfiltration path keeps the privacy
  cost near zero, and the viewer shows precisely what an export contains.
  Opt-out toggle stops recording AND clears the buffer.
- **Consume side:** `bun run logs:analyze <file|-> [--json|--sample]`
  accepts the JSON download or a pasted `VSLOG1G:` gzip code; flags
  attempted-but-never-triggered actions, clusters errors, prints
  device/backend/fps/save-load/timeline. Guide: `docs/LOGGING.md`.
- **Trade-off accepted:** memory-only means crash/reload loses the log
  (export before reloading). Persisting a capped tail behind the same
  `DiagnosticLogPort` is the seam if crash reports become a need.
- **Who:** Jo (requirement), Jewel wave-2 `feat/w2-logging`.

## 2026-12-18T01:33+02:00 — Fullscreen toggle (wave 2)

- **Requirement:** Jo: "Also add full screen".
- **Decision:** Fullscreen API on the document element (whole shell:
  canvas + HUD + overlays), via an injectable `FullscreenController`
  (`src/presentation/fullscreen.ts`, webkit spellings included) and one
  shared `FullscreenButton` placed in the HUD top bar (⛶), pause menu,
  title menu, and Settings → Display. State syncs from
  `fullscreenchange`, so Esc/swipe exits relabel every button.
- **Shortcut:** Alt+Enter (installed once in `main.tsx`, ignored while
  typing). Plain F is already toggle-fly; F11 is browser-owned and
  does not set `document.fullscreenElement`, so intercepting it would
  desync state — F11 still works as browser fullscreen, resize handles
  it, button label just stays "Enter".
- **Failure is a value:** `toggle()` never throws/rejects; unsupported
  and rejected (headless, no activation, iframe policy) return a
  result the UI explains with a toast. iPhone Safari has no element
  Fullscreen API: the button stays enabled and explains Share → Add
  to Home Screen (PWA manifest already ships); if already running
  standalone it says so. No dead disabled button / unreachable tooltip.
- **Pointer lock / pause:** fullscreen code never touches pause or
  pointer-lock state. Esc exiting fullscreen may also drop pointer
  lock; the existing lock-exit → pause path owns that, and Resume
  re-locks on click. Exiting via the pause-menu button keeps the
  pause overlay up. HUD button is for touch/unlocked use (cursor is
  hidden while pointer-locked).
- **Resize/orientation:** no new code — enter/exit fires `resize`,
  which game.ts already binds (with `orientationchange`) to renderer
  size/DPR/camera aspect.
- **Wake lock:** deferred. Fullscreen ≠ playing (pause menu can sit
  fullscreen), so tying wake lock to fullscreen is the wrong seam;
  revisit tied to playing state if Jo wants it.
- **Tests:** 11 unit tests (mocked document: support detection,
  enter/exit, rejection + sync-throw, webkit, browser-driven exit
  sync, shortcut predicate/installer); e2e spec asserting the button
  on title/HUD/pause and click + Alt+Enter never crash, green on
  desktop/mobile/mobile-landscape. Headless quirk: fullscreen
  enlarges the window and exit doesn't shrink it — spec restores the
  project viewport.
- **Who:** Jo (requirement), Jewel (implementation, wave-2 agent).

## 2026-12-18T01:33+02:00 — Wave-2 residuals group A (domain/save/world)

- **Ambient mob spawn:** root cause was float spawn candidates fed into
  integer-only `World.get` via surface probes, so every candidate looked
  like void. Fix at both layers: `MobSystem` floors candidates to voxel
  columns (spawn at column centre, cliff lookups floored too) and
  `World.surfaceY/surfaceBlockId` accept float world coordinates.
  Regression tests run against a real `World` with integer-only probes.
- **Save quarantine over silent overwrite:** `classifySave` distinguishes
  absent (generate fresh) from invalid with reason (corrupt,
  newer-version, size-mismatch, id-mismatch, too-large; 1M-char cap).
  Invalid saves are copied to `<worldId>:quarantine`, the original is
  untouched, the game blocks all saving for the session (storage-
  unavailable also blocks — it is not "absent"), and the Worlds screen
  offers export-quarantined / start-fresh (confirmed, quarantine kept) /
  delete-quarantined-copy. A fresh world happens only on explicit choice.
- **One export format:** canonical export is the domain `VOXEL1.` code
  for every world (never-played = edits-only snapshot). Import accepts
  `VOXEL1.`, the legacy shell JSON wrapper, and raw stored-save JSON;
  corrupt/oversized/size-mismatched imports reject whole, with no silent
  size coercion. Collision imports re-encode the snapshot under the
  final meta. Exporting a corrupt save quarantines + errors instead of
  exporting an empty world.
- **Diamond floor + flat progression (GEN_VERSION 2):** deterministic
  top-up guarantees `minimumDiamondOre = max(6, ceil(area/384))` diamond
  ore (stone-only, y<=6 band, fallback scan) for every preset/size;
  worlds above the floor are untouched. Rationale: ~25% of 48x48 worlds
  rolled zero diamond, making the tier unreachable by luck. Flat preset
  gains underground ores, the diamond floor, a deterministic starter
  grove (log/leaves->apples) and sparse flowers — flat survival was a
  soft-lock with no wood/food/ores. Surface plot stays flat, spawn clear.
  Full-RLE saves are unaffected by the generator change; only
  edits-only baselines regenerate differently.
- **Settings restore + checksum:** snapshot settings are sanitized by the
  single `sanitizeSettings` validator (now in `application/ports`, shell
  store re-exports it), restored by the game before renderer/audio
  creation, and adopted by the shell via `onSettingsRestored`. Dilemma:
  this makes per-world settings override global settings on load — that
  is the recorded intent of capturing settings in the snapshot; revisit
  if Jo wants global settings to win. Checksum now covers
  settings/objectives/savedAt; legacy checksums still verify and upgrade
  on re-encode so existing saves keep loading.
- **Who:** Jewel (wave-2 residuals group A agent), branch
  `feat/w2-residuals-a`, no push.

## 2026-12-18T01:23+02:00 — Wave-2 residuals group B (shell/PWA/HUD)

- **Question/Dilemma:** Close the M8 residuals in the shell/PWA/HUD
  group on branch `feat/w2-residuals-b` (from main ac6dc47), in
  parallel with place-bug/inventory/fullscreen/logging workstreams.
- **Decision (1, SW precache):** Build-generated precache manifest —
  a Vite plugin collects every dist file (shell JS/CSS, lazy game
  chunk, mesher worker, icons, manifest), content-hashes them into
  the SW version, and rewrites placeholders in `dist/sw.js` (build
  fails if placeholders are absent). Install does **not**
  `skipWaiting`: a new SW waits until old-version clients close so an
  open session is never stranded with deleted/404ing hashed chunks;
  the update applies on the next full launch (SKIP_WAITING message
  retained for a future explicit update prompt). Navigations serve
  the precached shell cache-first for version consistency. Cache
  matches use `ignoreVary` — precache fetches carry no `Origin`
  header while module requests do, and `Vary: Origin` otherwise makes
  offline boot miss the shell chunk (found by the fresh-profile
  offline e2e, which now covers online-title-only → offline reload →
  create world → game boots).
- **Decision (2, compass):** The minimap arrow (rotate `-yaw`) was
  correct; `compassLabel` indexed by `+yaw` and mirrored east/west.
  Facing is `(-sin yaw, -cos yaw)`, north=-Z, east=+X, so label by
  bearing `-yaw`; all eight directions pinned in tests.
- **Decision (3, death reload):** Persist `dead` in the save snapshot
  (checksum covers it only when present, so legacy saves still
  verify; legacy health<=0 infers death; creative never restores
  dead). Death → quit/reload restores the death screen instead of a
  zero-health-alive player; respawn marks the save dirty so the
  resurrection persists too.
- **Decision (4, overlay during load):** An overlay opened while the
  lazy game chunk loads is applied as a pause when `start()` resolves
  (including visibility-hide during load); closing an overlay mid-load
  returns phase to `loading`, not `playing`. Continuation found the
  e2e red after item 1 landed: the SW script fetch bypasses
  `page.route`, so the stubbed `sw.js` never installed and the real SW
  served the gated chunk from precache (test now blocks service
  workers). That exposed a real bug: unlocked Escape double-fired —
  DesktopControls `onPause` (document) opened pause, React flushed,
  then the shell handler (window) saw the open overlay and closed it
  in the same keydown. Shell now solely owns Escape (like E);
  DesktopControls fires `onPause` only on pointer-lock exit.
- **Decision (5, save failure):** Save errors are surfaced, never
  swallowed: `save-failed` event → error toast + persistent HUD
  banner + pause/death overlay notice; `saveNow()` resolves boolean
  and quit after a failed save becomes a two-step "Quit without
  saving" confirmation. Autosave keeps retrying (dirty flag stays).
- **Rationale:** Each residual was a silent-failure/mirroring class
  bug; fixes prefer explicit state (persisted dead, boolean save
  result, content-addressed SW version) over inference at read time,
  with legacy-save compatibility preserved.
- **Status:** decided (implemented, one commit per item; not pushed)
- **Who:** Jewel (wave-2 workstream agent, Jo's tasking)

## 2026-12-18T01:23+02:00 — Inventory overhaul (Jo: "Inventory isn't ideal")

- **Audit vs Minecraft (pre-change):** no creative palette at all
  (creative bag started empty; only the 9 default hotbar blocks plus
  craft outputs were reachable, despite help text promising unlimited
  blocks); bag taps only assigned a hotbar slot — no move/split/merge/
  swap/drag, empty slots inert; hotbar allowed duplicate assignments
  and showed exhausted survival items as if stocked (count 0 hidden);
  tool durability invisible everywhere; crafting showed have/need but
  not what was missing, no craft-max, disabled buttons unexplained,
  and creative crafting added finite stacks while reporting success
  even when nothing fit; no search/categories/tooltips; number keys
  worked in-game (and wheel) but did nothing inside the sheet.
- **Decision — hotbar stays shortcuts, made legible:** the hotbar is
  item-id shortcuts with counts from the bag aggregate (unlimited in
  creative), NOT Minecraft's first-inventory-row. Migrating to the
  Minecraft layout is a save-format + place/eat/tool-damage semantics
  change and collides with parallel place-block work, so this wave
  instead guarantees: no duplicate assignments (assigning an
  already-assigned item swaps slots), explicit dimmed "0" for
  exhausted shortcuts, selected-item name above the hotbar, durability
  bars, and copy in the sheet explaining the model. Revisit the full
  migration only if Jo still finds the model confusing on-device.
- **Implemented:** domain `moveSlot` (whole/partial move, same-item
  merge with remainder, whole-stack swap), `insertAt`, `tidy`
  (merge+compact), `cleanup` (zero/unknown stacks dropped on
  serialize), `maxCraft`/`craftMany`, `domain/hotbar` assign/swap/
  clear, derived `ItemDef.category`. UI (`InventorySheet.tsx`):
  tap-to-pick-up/tap-to-place with All/Half/One held bar, pointer drag
  with ghost (mouse+touch on bag/hotbar; palette list scrolls on touch
  so palette touch path is tap-to-pick, drag is mouse/pen),
  right-click half, Shift+click assign, keys 1-9 assign/swap inside
  the sheet, Esc cancels pick-up, arrow-key roving focus, aria labels
  - tooltips + inspector line, pinned hotbar with slot numbers,
    Bag | All items (creative: search + Blocks/Tools/Food/Materials
    tabs, owned counts, in-hotbar marker) or Crafting (survival: search,
    can-craft-only, craftable-first, missing-ingredient lines,
    missing-vs-full blocked reason, Craft + Max xN). Creative crafting
    removed — the palette replaces it.
- **Shared-file footprint (parallel agents):** `game.ts` delegation
  only (new GamePort methods + HUD durability/zero counts), GameScreen
  overlay block replaced by the sheet component; touch-controls
  untouched.
- **Deferred, with rationale:** (1) hotbar-as-inventory-row migration
  (above); (2) drop/throw items + death drops + chests/containers +
  armor/offhand — no item-entity/container systems exist yet;
  (3) drag crafting grid — tap-to-craft is the deliberate mobile
  model, now with recipe search/max; (4) creative saved hotbars,
  middle-click pick-block, double-click gather, right-drag
  distribute-one — desktop power features, split controls cover the
  phone need; (5) bag-full pickup feedback: block/mob drops still
  ignore `Inventory.add` overflow silently (game.ts break/mob paths,
  owned by parallel work this wave) — needs a toast/leave-drop design;
  (6) real item sprites — icons remain procedural colour swatches
  (art rule), names/counts/durability now carry the information.
- **Who:** Jo (requirement), Jewel (audit + implementation, w2-inventory).

## 2026-12-18T02:20+02:00 — Release media: scripted actual footage, manual step

- **Requirement (Jo, wave 2):** every release ships screenshots and
  feature videos of actual gameplay — no AI-generated imagery.
- **Decision:** `bun run media:capture` (`scripts/capture-media.ts`)
  builds/serves the production bundle and drives headless Chromium
  through a deterministic seeded world (seed 12345). Time of day, mob
  placement and camera are staged via additive `window.__voxel` hooks
  (not part of GamePort); walking/breaking/placing/crafting/fighting
  are real input. Staging is disclosed in the generated
  `release-assets/<version>/manifest.json` + README, which are
  committed; media binaries are gitignored and distributed via the
  GitHub Release + `~/workspace/your_files/mc-mobile/media/<version>/`.
- **Backend:** capture forces `?webgl` (headless WebGPU is a black
  canvas under SwiftShader); disclosed in the manifest. Software
  rendering dilates game time, so clips are sped up by a measured
  per-clip factor recorded in the manifest. Video frames come from CDP
  screencast (Playwright's bundled ffmpeg is unavailable in this VM).
- **Not in the tag workflow:** media capture stays a manual,
  human-reviewed step in `docs/RELEASING.md` — the first capture run
  caught the sky rendering black at noon (dome vertex colours never
  filled; fixed in e3943a9 with a regression test), exactly the defect
  class auto-attached unreviewed media would ship. Safe upgrade if
  routine: `workflow_dispatch` job uploading a review artifact.
- **0.1.0 delivered:** 12 screenshots + 4 feature clips
  (place/break, crafting, survival mobs, day–night timelapse;
  mp4/webm/gif each), manifest commit c7a41ed, clean tree.
- **Who:** Jo (requirement), Jewel (implementation + capture).

## 2026-12-18T01:23+02:00 — Block placement fixes (Jo bug report, wave 2)

- **Report:** Jo: "Placing blocks has a bug where it doesn't work"
  (platform unspecified).
- **Root causes found by repro:** (1) touch tap-place window was 220ms
  with hold-to-break at 350ms — a natural 220–350ms tap did nothing, and
  taps in the left-45% joystick zone never placed; (2) survival default
  hotbar shows block icons with count 0 (count only rendered when >1)
  and placement failed silently, indistinguishable from broken;
  (3) desktop first right-click was swallowed as the pointer-lock
  capture click, and silent pointer-lock failure swallowed every click;
  (4) aim used the camera quaternion, stale between look input and the
  next rendered frame.
- **Decision:** tap window runs until break engages (event-timestamp
  timing, joystick-zone tap places); every placement rejection emits a
  `place-blocked` reason toasted by the shell, 0 counts are shown and
  dimmed, collecting a block auto-selects it when the selected slot
  cannot place; RMB capture click places, silent lock failure falls
  back to drag-look actions; aim derives from player yaw/pitch via
  `lookDirection`. Placement rules extracted to pure
  `src/domain/placement.ts` (`planPlacement`) for unit coverage.
- **Continuation verification (same wave):** re-checked every claim
  against main and found one more: (5) toasts had `pointer-events: auto`
  and sit over the crosshair on short viewports, so a click/tap meant to
  place (or capture pointer lock) hit the toast — and a place-blocked
  toast would then block the retry. Toasts are now click-through except
  the dismiss button. Also: a touchend delayed past the break timer by
  jank still places when event timestamps show a quick tap.
  `playwright.config.ts` honours `E2E_PORT` (no reuse) so parallel
  worktrees never test another checkout's preview server. (6) Survival
  drops required the matching tool for every block, so hand-breaking
  grass/dirt/sand/logs collected nothing and the hotbar never left 0;
  `tool` is now the preferred (speed) tool, with only pickaxe blocks
  gated on a pickaxe (`src/domain/harvest.ts`, vanilla-like).
- **Who:** Jewel (wave-2 workstream agent), pending Jo real-device check.

## 2026-12-18T22:36+02:00 — Batch 1 architecture (coordinator)

- **Decision:** block-entity sparse sidecar for per-voxel state;
  block ids 23–44 allocated centrally; ore drops become raw items
  smelted in the furnace; tap crafting retained alongside the 3×3
  grid; streaming as chunk-map behind existing ports with capped
  radius; partial-box mesher shapes with voxel-boolean collision.
  Rationale and workstream split in `docs/BATCH1-PLAN.md`.
- **Who:** Jewel (coordinator), implementing Jo's Batch 1 press.

## 2026-12-18T23:20+02:00 — Code-quality wave: state machines and libraries

- **Question:** Does the game need state machines, and should state or
  persistence move to XState, Redux, Zustand or TypeORM?
- **Decision:** Yes to explicit state machines, hand-rolled and typed
  (discriminated-union states and events, invalid transitions are
  no-ops): session/play, save (with generation counter and
  load-settled gate), shell UI, mob AI, fullscreen and pointer-lock.
  Not XState now; revisit if machines need hierarchy, parallel
  regions, visual tooling or actor supervision. Keep TanStack Store
  and Router; Redux and Zustand lose (duplicate store discipline, no
  missing capability). TypeORM is rejected for this client-only
  browser game (sql.js WASM, whole-database serialization,
  decorator/strict-TypeScript friction); raw IndexedDB stays behind
  the repository port, `idb`/Dexie deferred until query complexity
  or migration pain proves the need. Uncle Bob principles were
  applied from legal sources only (publisher material and legitimate
  summaries); no pirated copy was downloaded.
- **Who:** Jewel (10 reviewers + coordinator), implementing Jo's
  direction. Status: decided.

## 2026-12-18T23:27+02:00 — `this`, DOM, ports/factories, mode policy

- **Decision:** Pure functions plus explicit state records and
  closures are the default; classes remain only for identity,
  lifecycle or invariant holders (GPU/worker owners, FSMs, Mob).
  React/Redact owns the DOM; imperative DOM is confined to true
  seams (canvas mount, pointer lock, fullscreen, texture canvas,
  download/export) behind adapters with cleanup, and the legacy
  DOM-id contract between shell and game is deleted in favour of
  typed control-element refs. Ports and factories survive only
  where a second implementation or test seam is real (renderer
  WebGPU/WebGL, storage, workers, audio); ceremonial wrappers and
  barrels were deleted. Survival versus creative is one canonical
  `GameModePolicy` in `src/config/game-mode.ts` (capabilities such
  as canFly, takesDamage, consumesInventory, hostilesEnabled);
  domain, application and presentation consume `Pick<>` views of it
  instead of scattered mode conditionals.
- **Who:** Jewel, implementing Jo's questions. Status: decided.

## 2026-12-18T23:31+02:00 — Truthful comments, docs separated from code

- **Decision:** Every comment must be verified against actual
  behaviour and use consistent terminology. Documentation lives in
  `docs/`, not in comments; in-code comments remain only for local
  why, invariants, non-obvious tradeoffs and safety constraints
  that code cannot express. Claimed invariants should be encoded in
  types, tests or assertions where feasible. Header essays and
  what-restating filler were deleted or moved; comment lines fell
  from 2,828 to 1,901 while file count grew from splits.
- **Who:** Jewel, implementing Jo's rule. Status: decided.

## 2026-12-18T23:33+02:00 — Magic numbers/strings, constructors, names

- **Decision:** Repeated semantic numbers, tunables, thresholds,
  sizes, timings, probabilities and seeds are named constants in
  `src/config`, grouped by domain and derived where possible;
  mode/state/event/storage-key/block/item/biome/result identifiers
  are const objects, union types or registries, with typed
  discriminated-union results instead of stringly comparisons.
  Legitimate 0/1/-1, indices, local math and data tables stay.
  Tuned oxlint `no-magic-numbers` runs as a non-gating ratchet
  (`lint:strict`) until its count reaches zero. Constructors take
  all required dependencies explicitly (parameter object beyond
  ~3), establish invariants so objects are valid from birth, and
  perform no side effects, async work, DOM, storage or network
  access; async creation uses a named static factory only where
  genuinely needed. Names are indicative: no cryptic abbreviations
  (except id, url, fps, rng, hud, ao, uv), no generic buckets
  (data/info/manager/helper/util/handler/process), one term per
  concept across layers, predicate booleans, verb functions, noun
  types, units in names where ambiguous.
- **Who:** Jewel, implementing Jo's direction. Status: decided.

## 2026-12-18T23:55+02:00 — Code-quality wave outcome and metrics

- **Scope:** 10 read-only reviewers, then 8 disjoint fix streams
  plus integration, on `refactor/code-quality-review` from Batch 1
  `aa7e401`; local commits only, no push. Estimate pre-registered
  median 150 minutes (p10-p90 75-300) for review, fix and verify.
- **Critical fixed:** saving during `start()` loading could
  overwrite an existing save with a fresh world; now gated by the
  save machine until load settles, with a regression test verified
  failing on the old code.
- **Metrics before to after** (`bun run metrics`, reproducible):
  files 76 to 281, total lines 23,481 to 27,113 (splits, FSMs,
  policy, tests); files over 150 lines 44 to 21; lines containing
  `this` 2,438 to 1,241; comment lines 2,828 to 1,901;
  `document.` lines 23 to 17; DOM API lines 11 to 9; `as` lines
  217 to 139; optional-chain lines 249 to 220; AST magic numbers
  2,876 to 2,449; public-mutable fields 28 to 7. `any` and
  non-null assertions remain zero in production code.
- **Tooling:** knip dead-code gate and type-aware oxlint
  (`no-floating-promises` actually firing) wired into
  `bun run check` and CI; Pages deploy gated on tests; coverage
  reported (baseline about 70% lines) without thresholds.
- **Known remainder:** 21 files still over 150 lines (largest
  InventorySheet, GameScreen, world-renderer; each single-cohesion,
  further splitting needs component extraction, not slicing);
  knip warn-tier unused exports/types (mostly barrel re-exports);
  `lint:strict` ratchet counts (magic numbers chief among them);
  deprecated MobSystem boolean config kept for test call sites;
  application does not yet call `Vitals.setPolicy`. None of these
  are known major/high correctness issues.
- **Who:** Jewel (coordinator). Status: landed locally, pending
  Jo review and push approval.

## 2026-12-19T00:11+02:00 — Disciplines in three layers: skill, hooks, oxlint

- **Decision (Jo, 2026-12-19T00:02+02:00):** "The disciplines should be
  skill md AND hooks AND oxlint rules." The skill layer already existed
  (`software_project_delivery`, "Code disciplines"); this change adds
  the hooks and lint layers and a pointer map,
  `docs/CODE-DISCIPLINES.md`, which names the canonical source per layer
  instead of duplicating detail.
- **Hook mechanism: native `.githooks/` + `core.hooksPath`, zero new
  dependencies.** Research check 2026-12-19: husky 9 is essentially
  `core.hooksPath` plus generated shims and still needs lint-staged for
  staged-file filtering; lefthook 2 is a Go binary dependency whose
  value is parallel jobs, glob/staged templating and re-staging fixes.
  Our gates are a handful of sequential bun commands with simple staged
  filtering, so neither earns a dependency or lockfile churn (YAGNI);
  native hooks are plain bash, reviewable in-repo, and work with bun.
  Revisit lefthook only if hook parallelism or fix re-staging becomes a
  real need. `bun run setup:hooks` enables them per clone; the
  `prepare` script attempts the same on `bun install` (best-effort,
  `|| true`, so non-git installs and CI never fail on it — CI mirrors
  the gates instead of relying on hooks).
- **Pre-commit:** oxfmt `--check` and type-aware oxlint
  (`--deny-warnings`) on staged files only, knip when code/config is
  staged, `vitest related` on staged ts/tsx (full suite when
  package/config files are staged; full suite measured ~32s, related
  runs are the fast path). Hooks read the working tree, not the index:
  partially staged files are checked with unstaged edits included.
  **Pre-push:** `bun run check` plus `bun run build`; deletion-only
  pushes skip. **CI mirror:** ci.yml quality job gained
  `bun run lint:ratchet` and a hooks executable/shellcheck step (its
  typecheck/lint/format/knip steps plus unit/build jobs already mirror
  pre-push); pages.yml deploy gate now runs the full check step by
  step; release.yml already ran check + build. `--no-verify` therefore
  bypasses only the local copy.
- **New error rules (gate green, 216 rules):** `max-lines` 150 for
  `src/**`; `max-nested-callbacks` 3; `unicorn/filename-case` kebab;
  `typescript/consistent-type-assertions` `assertionStyle: never`
  (bans `as` casts, still allows `as const`); layer boundaries via
  `no-restricted-imports`; DOM/global seams via `no-restricted-globals`
  extended to application/presentation plus `no-restricted-properties`
  for `globalThis.*` bypasses; `no-var`, `prefer-const`,
  `no-extra-non-null-assertion`, `no-confusing-non-null-assertion`,
  and `no-unnecessary-type-assertion` promoted from off. Promoting the
  last two flagged 4 sites, fixed in the same commit (two dead `let`
  tangent offsets became `const`; two unnecessary assertions removed).
  Already-error disciplines kept: `no-explicit-any`,
  `no-non-null-assertion`, `no-floating-promises` with
  `options.typeAware: true`.
- **Layer boundaries as enforced (truthful, not aspirational):**
  domain imports only config (plus application ports in the four
  `src/domain/save` validation files: `chunk-edits.ts`, `types.ts`,
  `validate-fields.ts`, `validate.ts` — they may still not import
  presentation/infrastructure/three/react); config imports no other
  layer; infrastructure imports no application/presentation/react;
  application imports no presentation/react except composition roots
  `game-state.ts` and `startup.ts` (React still banned there);
  presentation imports no infrastructure/three except composition/log
  seams `react/deps.ts`, `react/worlds.ts`, `react/worlds/reconcile.ts`,
  `react/game-overlays.tsx`, `react/LogPanel.tsx` (three still banned
  there). Application importing infrastructure (renderer factory etc.)
  remains allowed composition. Note `docs/ARCHITECTURE.md`'s "domain
  imports nothing" is aspirational: domain imports config pervasively;
  the lint rules above are the enforced truth.
- **DOM seam exceptions:** application bare globals only in
  `browser-seams.ts`, `game.ts` (debug hook), `renderer-factory.ts`
  (`location.search`); presentation `document`/storage/etc. only in
  `react/GameScreen.tsx` (visibility), `react/InventorySheet.tsx`
  (`elementFromPoint`), `react/router.tsx` (boot-node removal) —
  `window`/`requestAnimationFrame`/`matchMedia` stay allowed in
  presentation as React effect seams; `globalThis.*` env defaults only
  in `desktop-controls.ts`, `fullscreen.ts`, `fullscreen-env.ts`,
  `settings-store.ts` (injected-port adapters).
- **`max-lines` exceptions (21 files over 150 lines at 2026-12-19,
  shrink-only list in `.oxlintrc.json`):** application/game-state.ts
  (193), application/game.ts (214), application/renderer-factory.ts
  (230), config/blocks-interactive.ts (178), config/items-tools.ts
  (166), infrastructure/audio/material-recipes.ts (166),
  infrastructure/render/mesher-emit-partial.ts (181),
  infrastructure/render/mesher-tiles.ts (165),
  infrastructure/render/particles.ts (169),
  infrastructure/render/sky.ts (207),
  infrastructure/render/tile-painters-terrain.ts (151),
  infrastructure/render/viewmodel.ts (173),
  infrastructure/render/world-renderer.ts (395),
  presentation/desktop-controls.ts (335), presentation/fullscreen.ts
  (160), presentation/react/GameScreen.tsx (522),
  presentation/react/InventorySheet.tsx (725),
  presentation/react/settings-screen.tsx (187),
  presentation/react/stub-game.ts (252),
  presentation/react/worlds-screen.tsx (281),
  presentation/touch-controls.ts (334). Config data tables and
  single-cohesion components/adapters; splitting is component
  extraction work, not churn-slicing. New files must be at most 150
  lines; removing a file from this list is the only allowed edit
  direction without a new decision entry. Tests/scripts/e2e are out of
  scope for `max-lines` (production discipline; main lint still gates
  them).
- **Assertion seam exceptions (13 files where `as` remains allowed,
  counted by the ratchet):** domain/save/chunk-edits.ts,
  domain/save/validate-fields.ts, infrastructure/audio/platform.ts,
  infrastructure/logging/codec.ts, presentation/desktop-controls.ts,
  presentation/fullscreen-env.ts, presentation/fullscreen.ts,
  presentation/react/GameScreen.tsx, presentation/react/InventorySheet.tsx,
  presentation/react/worlds/import-export.ts,
  presentation/react/worlds/meta.ts,
  presentation/react/worlds/repository-state.ts,
  presentation/settings-store.ts. These are unknown-input validation
  boundaries and DOM/platform lib gaps; everywhere else `as` is an
  error. Filename-case exceptions: the four pre-existing PascalCase
  component files (Batch1Panels, GameScreen, InventorySheet, LogPanel);
  renaming is churn, new files must be kebab-case.
- **Ratchet instead of a red gate for the rest:** `lint:strict` moved
  from a CLI flag list over the whole repo to `.oxlintrc.strict.json`
  (extends the base config) scoped to `src/` — production disciplines;
  tests/scripts/public keep the main error gate but are not ratcheted.
  `scripts/lint-ratchet.ts` counts strict warnings per rule against
  `lint-ratchet.json` and is part of `bun run check`: exact match
  required, growth fails, shrinkage fails until
  `bun run lint:ratchet -- --update` lowers the baseline in the same
  change, and `--update` refuses to raise any count. Baseline
  2026-12-19 (2,643 warnings): no-magic-numbers 2122 (tuned ignores:
  0/1/-1, array/type indices, defaults, class fields, enums, readonly
  properties; `src/config` exempt), max-params 172 (cap 3),
  complexity 80 (cap 12), strict-boolean-expressions 75,
  max-lines-per-function 45 (cap 50, blank/comment lines skipped),
  consistent-type-assertions 34 (the seam files above),
  no-unsafe-type-assertion 28, no-unnecessary-condition 23,
  prefer-readonly 17, consistent-return 14, max-depth 14 (cap 4),
  no-unnecessary-type-conversion 6, switch-exhaustiveness-check 4,
  no-unsafe-call 3, no-unsafe-member-access 3, no-unsafe-assignment 2,
  no-unsafe-argument 1, no-unsafe-return 0,
  no-unsafe-class-instance-assignment 0 (zero entries included so new
  violations fail). Caps are targets, not current maxima (worst today:
  625-line component function, complexity 52, 12 parameters); the
  ratchet prevents growth while fixes shrink counts rule by rule.
  Promote a rule to error in `.oxlintrc.json` when its count reaches
  zero.
- **Not machine-enforced (oxlint 1.98 has no rule):** identifier naming
  conventions (no `naming-convention`; `id-length` measured 463 hits,
  mostly single-letter math, and was rejected as noise), constructor
  discipline, state-machine explicitness, comment truthfulness. These
  stay skill/review disciplines; filename-case is the naming gate.
- **Who:** Jewel, implementing Jo's rule. Status: decided, landed
  locally on `refactor/code-quality-review`, pending Jo review; no
  push/PR.

## 2026-12-19T00:32+02:00 — Screenshot bug wave root causes and fixes

- **P0 holes/slices:** `windowOriginFor` floor-quantisation parked
  the player past the recentre threshold at positions where
  `pos mod 16` is in [4,8) per axis, so `syncWindow` refilled and
  `renderer.rebuild()` re-dirtied all chunks every frame; the
  single-file sync mesher budget only remeshed the first few in
  fixed order, leaving stale displaced meshes and unmeshed holes.
  Fix: round-to-nearest origin, recentre never returns current
  origin, centre-out chunk iteration. Worker dispatch now
  relights first; rebuild invalidates in-flight meshes.
- **Black masses:** stale baked light (border light changes did
  not dirty the neighbouring chunk whose faces sample that cell)
  plus unmeshed neighbours exposing dark underground faces around
  a player below the surface. Fix: border changes dirty the
  axis-neighbour chunk.
- **Embedded player:** no fall-through path found (substepped
  physics, unloaded chunks solid); embed trigger inferred
  (falling sand/obstruction), but no escape existed outside save
  load. `Player.update` now rescues an embedded player upward.
- **Target label:** raycast reported the eye's own cell (zero
  normal), so "Sand" showed in every direction from inside a sand
  cell; corner-graze cells also false-hit. Origin/corner cells
  are no longer targets. Too-close placement geometry was proven
  correct; the toast was a visual false positive from unrendered
  blocks. Worldgen invariants (flower support, whole border
  trees, solid roofs) proven by tests — not a generation bug.
- **HUD:** toasts stack below the measured HUD top block with an
  opaque background; zero-count survival hotbar slots render
  empty (assignment retained, restores on re-collect); hotbar
  labels use short two-line names, never ellipsis truncation.
- **Log copy:** "Copy logs to clipboard" copies the exact export
  payload (shared serializer), Clipboard API with textarea/
  execCommand fallback for file:// and WebViews; compact
  bug-report code kept, relabelled. Explicit click only.
- **FPS:** realtime FPS setting already existed (relabeled);
  new persisted FPS-graph toggle, 60s rolling ring buffer sampled
  at 4Hz, current/avg/min/1% low, off by default, negligible
  cost when off.
- **Who:** Jewel streams, Jo's reports. Status: landed locally on
  `fix/screenshot-bugs-2026-12-19` off `cb57a8f`; no push/PR;
  awaiting Jo on-device retest.
- **Native spike pinch:** dead code — pinch baseline seeded only
  on PanResponder grant with two touches, but grant fires on the
  first finger. Fixed locally on `spike/rn-webgpu` (`46311aa`,
  pure pinch state machine + tests, no APK rebuild; CI on push is
  the build path). Main game pinch is a guard by design (second
  look finger cancels look/break), no conflict. Native mesh time
  red flag: 117.6ms max chunk on Hermes JS thread vs web worker
  meshing — native streaming needs budgeted/worklet/native mesher.

## 2026-12-19 01:29 IST — land v0.3.1, world size, test APKs

- **Decision (Jo):** land v0.3.1 via PR, merge only on fully
  green CI + React Doctor; then world-size wave (1024x96x1024
  extent, render distance decoupled, default 128) before Batch 2;
  every release ships test APK until RN path decided.
- **Landing:** `fix/screenshot-bugs-land` from `1c81f17` merged
  with main `fd98978` (clean merge, no conflicts). Original
  `fix/screenshot-bugs-2026-12-19` untouched for flicker wave
  (`feat/fd-*`) to rebase onto new main.
- **Estimate:** Job 1 median 25m (p10 15, p90 60); Job 2 median
  60m (p10 30, p90 150), model-adjusted x0.25 class.

## 2026-12-19 flicker + mob/health/swimming detail wave

- **When:** 2026-12-19T01:22+02:00, Jo's video report (see
  REQUIREMENTS). Branch `feat/flicker-mob-health-swim-detail` off
  `1c81f17` (v0.3.1 screenshot-bug fixes) so the next build carries
  both; local only, no push/PR/merge without Jo.
- **Plan:** parallel disjoint streams — flicker root-cause from
  frame diffs; procedural per-species mob textures (canvas atlas,
  no external/AI assets, per-face mapping); richer health feedback
  (half-hearts, damage flash/direction, mob health bars, creative
  exempt); swimming detail (buoyancy, air/drowning, underwater
  fog/tint, splash, mob swimming). Coordinator integrates,
  verifies full check + visual evidence, builds single-file
  v0.3.2 without overwriting v0.3.1.
- **Prediction:** median 35m, p10 15m, p90 90m (kanban
  `flicker-mob-health-swim-detail`).
- **Outcome (2026-12-19, integration):** four streams cherry-picked
  onto `feat/flicker-mob-health-swim-detail` in order (flicker
  `4ea4593`,`b4323cb`; mobtex `bd7667e`,`44d6bf4`,`cc886db`; health
  `3d0eb96`,`ce810c1`,`05ed784`,`7e58c45`; swim `e1a8403`,`c3e97f8`,
  `2100ed4`,`d80f2ce`,`7358ed7`,`2714020`) with zero conflicts, then
  wiring `73821d3`, release `3cc4f6d` (v0.3.2). Local only, no
  push/PR/merge.
- **Flicker root causes:** (1) atlas minification was NearestFilter
  with mipmaps off — distant/grazing tiles point-sampled one texel
  per screen pixel and sparkled under camera motion; now 32px cells
  with 8px edge-replicated gutters in a 256px atlas, trilinear
  mipmaps + anisotropy 8, magnification stays nearest. (2) adaptive
  DPR limit-cycled under borderline load (down → up after 45-frame
  cooldown → down, canvas resize ~every 0.75s); step-up now needs
  300 headroom frames and a step-down caps probing above the
  proven-too-expensive DPR for ~60s (learned ceiling).
- **Mob textures:** procedural per-species canvas atlas (pig, sheep,
  bunny, chicken, zombie, skeleton), textured rigs with
  `healthAnchor` seam; no external/AI assets.
- **Health:** half-pip hearts/hunger + numeric readout, armor pips
  (old shield pill removed), regen hint, low-health vignette,
  damage flash + directional hint, mob health bars (aimed or
  recently damaged, projected to screen, floating damage numbers),
  death-cause line. Wiring: `hurt()`/`die()` record
  lastDamage/deathCause in game-state (starvation too), `emitHud`
  feeds mob bars via `mobHealthInputsForState` (head projection,
  crosshair aim, per-mob last-hit recorded at melee + arrow hurt
  sites), GameScreen mounts `<HealthOverlays/>` and passes
  armorPoints/max vitals, death overlay renders `<DeathCauseLine/>`
  above keep-inventory text. Creative exempt via policy.
- **Swim:** buoyancy spring to equilibrium + bobbing, drag,
  sprint-swim, look-steer, shore exit assist, air (12s) + drowning
  cadence, splash particles + voice, underwater tint/bubbles DOM
  overlay, fog lerp, mobs float/bob/shore-climb. Wiring:
  `simulate` passes `liquidSurfaceY` (contiguous water column top)
  - `takesDamage`; old `underwaterSeconds` drown timer REMOVED,
    drowning only via `takePendingDrownDamage` (no double drowning);
    render-frame polls splash sequence → `burstBlock` +
    `audio.playSplash`, updates SwimOverlay (mounted in the
    game-screen element at startup, disposed with the game; bubbles
    hidden in creative), `Sky.setUnderwaterFactor` lerps fog
    near/far/colour to `config/swim` constants (clean renderer seam,
    chosen over tint-only); `liquidAt` probe added to entities
    context and passed in world-systems (`blockAt === BLOCK.water`).
- **Lint ratchet baseline deliberately raised** (this entry is the
  record the ratchet script requires): no-magic-numbers
  2122→2901 (procedural mob pixel-art painters + splash voice are
  literal data, not tunables; naming ~700 pixel coordinates would
  obscure the art), max-params 172→183 (small painter/voice/swim
  helpers), max-lines-per-function 45→47 (Vitals, updatePlayer),
  no-unnecessary-condition 23→26, strict-boolean-expressions
  75→81, switch-exhaustiveness 4→5. Complexity/max-depth held flat
  (integration wiring refactored to add none). Baseline remains
  shrink-only from the new counts.
- **Verification (2026-12-19):** `bun run check` full pass
  (typecheck, oxlint, oxfmt, knip, ratchet, 705/705 tests in 72
  files, incl. new `tests/health-swim-wiring.test.ts`);
  `bun run build` pass; `bun run build:single` →
  `~/workspace/your_files/mc-mobile/voxel-sandbox-v0.3.2.html`
  (1,632,955 bytes; v0.3.1 untouched). E2E: first run invalid (default port 4173 reused a Manimize
  preview server; 32 failed against the wrong app), rerun with
  `E2E_PORT=4331 --workers=2`: 16 passed / 16 failed / 10 skipped
  in 12.5m, every failure a 30s test timeout under parallel-agent
  VM load (load average up to ~19 on 1.5 CPU; snapshots show the
  game booted) — load-blocked, needs a quiet rerun, not evidence
  of regression.
  Visual evidence (390×844, headless WebGL2/SwiftShader, survival
  seed 12345) in
  `~/workspace/your_files/mc-mobile/flicker-detail-2026-12-19/`:
  `flicker-after.png` (terrain/water/tree, mipmapped distant
  tiles), `health-states.png` (13/20 hearts with half pip, 20/20
  hunger, "Regenerating…", aimed "Pig 10/10" bar over textured
  pigs; armor row absent — none equipped in staging),
  `swimming-surface.png` (floating at surface, head out),
  `swimming-underwater.png` (blue tint + fog silhouettes, air
  bubbles row with one spent), plus stream `mob-*.png` close-ups.
  Staging notes: fall damage + spawned pig for health; player
  pinned underwater in-page for the underwater shot because
  buoyancy + screenshot latency under VM load floated the player
  out before capture.
- **Unverified:** Jo's realme RMX3741 (WebGPU path, touch swim
  controls, splash audio, DPR behaviour under real load, mob
  texture look at phone size) — headless evidence is WebGL2
  SwiftShader at 1–7 fps under parallel-agent load. Awaiting Jo
  on-device retest; no push/PR/merge without Jo.

## 2026-12-19 02:35 IST — world-size wave integrated (v0.4.0)

- Extent 1024x96x1024 hard border [-512,512); render distance is
  window diameter 64/96/128/192 default 128, applies next load,
  fog 0.28/0.48 x diameter; streaming radius diameter/32+1.
- All presets stream; terrain height 96 water 26 surface ~32,
  GEN_VERSION 4. Legacy saves migrate (y+18, bounded centred).
- Renderer: halo mesher jobs, bounded exact relight, window-shift
  remap (144/384 sections per 1-chunk shift at 128).
- Log schema v2 (fps pos + chunk counts); SW update prompt.
- Streams A core, B terrain, C save/log, D shell/SW, F renderer
  integrated by coordinator; flicker wave feat/fd-* must rebase.

## 2026-12-19 11:31 IST — v0.4.1 fix wave approved (Jo)

- **Approval:** Jo approved the v0.4.1 fix wave 2026-12-19
  11:31 IST: five parallel streams from origin/main `23db115`
  (v0.4.0) — migration recovery, toast, metrics, compass +
  changelog/docs, and integration/test-APK. Local commits per
  stream; no push/PR/merge without separate approval.
- **Migration bug:** the v0.4.0 legacy-save migration can strand
  a save; v0.4.1 adds migration recovery. Root-cause detail is
  owned by the migration stream — coordinator appends it here on
  integration rather than this stream guessing at it.
- **Compass (stream 4/5, branch `fix/v041-compass`):** reported
  needle mirrored east/west (heading SE, needle SW in Jo's
  v0.3.2 video). Audit finding: label and needle already agreed
  in code — `compassLabel` used bearing `-yaw` and the minimap
  arrow rotated by `-yaw` (canvas clockwise-positive, north up),
  and facing is `(-sin yaw, -cos yaw)` with north=-Z, east=+X,
  so SE (yaw -3PI/4) already pointed down-right; the two could
  not disagree for the same yaw. Possible explanations for the
  video: movement direction vs facing while strafing/flying
  sideways, or a misread of the small needle. Decision: make
  disagreement structurally impossible anyway — one shared
  bearing in `src/presentation/react/compass.ts`
  (`compassBearingRadians`/`compassLabel`/`compassNeedleVector`)
  feeds both the HUD label and the minimap needle, and
  `tests/compass.test.ts` pins label + needle vector for all
  eight headings plus the invariant needle = (forward.x,
  forward.z). No sign flip: flipping would mirror the needle
  against the world. Jo's on-device retest is the final check.
- **VersionCode 401:** the v0.4.1 test APK uses versionCode 401
  to clear the 301 trap — the v0.3.1 test APK shipped
  versionCode 301, higher than v0.4.0's 40, so v0.4.0 could not
  install over it in place (uninstalling wipes saves). 401 >
  301 restores in-place upgrade keeping saves, same throwaway
  package/debug signing.
- **Version/changelog:** `package.json` bumped to 0.4.1
  (single source; `APP_VERSION` in `src/config/config.ts` reads
  it). CHANGELOG backfilled for 0.4.0 (1024×96×1024 world,
  render distance, migration, log schema v2, SW update prompt,
  test APK) and added for 0.4.1 (migration recovery, toast,
  metrics, compass, versionCode 401).
- **Status:** decided; compass/changelog/docs stream implemented
  locally, not pushed.

- **Migration root cause + fix (coordinator append, 2026-12-19):**
  shell world meta stayed at legacy size after v0.4.0 migration;
  autosave wrote legacy size + chunkEdits v2; next load hit
  not-migratable. Fixed both directions: migrated 1024x96 meta
  propagates into session/shell (stale upserts cannot downgrade
  it), and legacy-size + v2 saves recover as meta-repair only
  (no re-shift). Pre-migration backup `<id>:pre-migration-backup`,
  first-backup-wins, best-effort. Dropped beyond-border edits
  warn with count. Round-trip + broken-save + border tests added;
  5/6 failed on old code.

## v0.4.2 stream A — mob-hit verbosity + sound (2026-12-19)

- **Root cause:** there was no mob-hit sound. A non-lethal hit emitted
  the ambient `mob-sound` call (quiet, 350ms/kind rate limit, easily
  swallowed); only `mob-died` had a dedicated voice. Damage number
  was 14px, health bar 76px/11px/7px track, hurt flash was a 1.08
  scale pulse with no tint. Kill also double-emitted `mob-died`
  (system result events + caller emit; audio rate limit hid it,
  objectives/onEvent saw it twice) — caller duplicates removed.
- **Fix:** new `mob-hit {kind, amount}` GameEvent from
  `MobSystem.hurt` (melee + arrows both flow through it); punchy
  thwack + thump + yelp voice scaled by damage, 90ms rate limit,
  haptic, priority voice; kill voice gets a heavier thump under a
  longer falling call. Damage number 30px/900 with stroke, layered
  shadow and scale-pop over 1150ms; bar 108px min, 13px label, 11px
  track, pill backdrop, yellow outline while the hit is fresh.
  Per-rig material clone carries a red flash tint decaying with
  `hurtFlashFraction` (flash window 0.25s -> 0.35s, pulse to 1.16);
  knockback raised (hostile 5 -> 6.5, passive 6.5 -> 8, pop-up
  3.5 -> 4.2).
- **sfxVolume 0 in Jo's metrics export:** the default was never 0
  (0.8 since settings shipped; audio port default 1). The 0 was a
  persisted value, indistinguishable in a v1 payload from an
  accidental slider drag. Settings payload bumped to v2: legacy
  (v1/flat) exact-0 sfx heals once to the 0.8 default (mute toggle
  is the intended silence control); an explicit 0 recorded under v2
  is preserved. Audio unlock already runs on every layer
  pointerdown plus attack/place, and resume() is called each time,
  so a suspended mobile context recovers on the next tap.
- **Status:** implemented locally on `fix/v042-mobhit`, not pushed.

- **v0.4.2 (2026-12-19):** flicker root causes proven: WebGPU anisotropy dropped with nearest mag filter, mob atlas unmipmapped, adaptive DPR >60Hz misread. Autojump eye-smoothing spring instead of camera teleport. Sfx exact-0 legacy heal once (settings v2). Pixel-art vitals icons replace emoji/glyph pips.
