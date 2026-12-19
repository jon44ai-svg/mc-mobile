# Requirements

Jo's standing requirements for this project. Append-only: add new entries at
the bottom with an ISO timestamp and timezone; never rewrite history — if a
requirement changes, append a new entry that supersedes the old one.

## Entries

- `2026-12-17T23:16+02:00` — Shorthand: "remember" (also "rem") means add to
  global memory; "y" means yes; "." means continue.
- `2026-12-17T23:16+02:00` — Package managers: prefer bun/pnpm over npm, and
  uv over pip.
- `2026-12-17T23:16+02:00` — Coding: anything that is not a one-off should
  follow SOLID principles; prefer TypeScript over JavaScript with the
  strictest typing.
- `2026-12-17T23:16+02:00` — Toolchain: use oxc (oxlint, oxfmt, etc.),
  Vitest, Puppeteer, and Playwright.
- `2026-12-17T23:21+02:00` — Workflow: plan first; grill Jo with questions
  when unsure rather than guessing.
- `2026-12-17T23:21+02:00` — Workflow: prefer using 3–10 subagents per task.
- `2026-12-17T23:21+02:00` — Git: follow git best practices and use git
  worktrees.
- `2026-12-17T23:21+02:00` — Safety: avoid destructive commands like `rm`,
  especially without a dry run or checking the consequences first. Verify
  replacements exist and list exactly what will be removed before removing;
  prefer `git rm` for tracked files so removal is recoverable from history.
- `2026-12-17T23:21+02:00` — Per project: write all of Jo's requirements in a
  file in each project, with timestamps (this file).
- `2026-12-17T23:26+02:00` — Persist Q&A results, dilemmas (including open
  ones and Jewel's priors), and decisions from both Jo and Jewel, in global
  memory and in `docs/DECISIONS.md`, timestamped and append-only.
- `2026-12-17T23:21–23:25+02:00` — Follow-up scope (stacked on the toolchain
  branch): all audit missing features except multiplayer and infinite
  streaming world; React shell/HUD/menus on TanStack Redact
  (`@tanstack/redact` Vite plugin, pin exact) + TanStack Router + TanStack
  Store, client-only (no Start/SSR); procedural art/audio only; creative
  default with opt-in survival; local logical commits, no push.
- `2026-12-17T23:26+02:00` — Engine: stay on Three.js (no Phaser/other
  engine). Rendering: WebGPU-first via Three `WebGPURenderer` with automatic
  WebGL2 fallback, both backends tested; pin three + @types/three exact
  matching. (Resolves the earlier open WebGPU/engine dilemmas; see
  `docs/DECISIONS.md`.)
- `2026-12-17T23:27+02:00` — No Rust/WASM now; optimized JS kernels + worker
  pool behind a port (the future Rust seam), with measured triggers for
  revisiting. No SharedArrayBuffer for now. (Resolves the earlier open Rust
  dilemma; see `docs/DECISIONS.md`.)
- `2026-12-17T23:30+02:00` — Architecture: make components
  generic/reversible (ports/adapters/seams) so choices can change later.
  Gzip/bundle size is not a priority yet: no bundle budgets as gates, don't
  reject libraries/features solely for size, report sizes for info only.
- `2026-12-17T23:46+02:00` — Estimation: track time per task with
  pre-registered hypothesis/prediction (median + p10/p90) vs actual,
  variance explanation + improvement; scientific method + Bayesian updating
  per task class (lognormal multiplier posterior). Maintain a live kanban
  (`mc-mobile-kanban`) updated whenever task status/fields change;
  `docs/TIME-TRACKING.md` is the append-only sync source.
- `2026-12-17T23:39+02:00` — Push the toolchain branch
  (`chore/toolchain-ts-bun-oxc`) and open a PR. This supersedes the earlier
  no-push instruction for that branch.
- `2026-12-17T23:39+02:00` — Create GitHub Actions, releases and other
  CI/CD for mc-mobile, and add react-doctor.
- `2026-12-17T23:46+02:00` — Estimation: track time per task with a
  pre-registered hypothesis and predicted duration (median/p10/p90) vs
  actual wall/active minutes, variance explanation and category, and an
  improvement action. Use the scientific method and Bayesian updating
  (per task-class lognormal multiplier posterior) to predict future task
  durations. Maintain a live kanban (space slug `mc-mobile-kanban`) with
  all requirements and their data, updated whenever status, fields or
  tasks change.
- `2026-12-18T01:25+02:00` — Wave 2 vanilla catalogue: maintain
  `docs/VANILLA-MINECRAFT.md` as the parity map against current vanilla
  Minecraft (Java 26.4.1 "Deep Freeze" at time of writing; year-based
  numbering since 26.1). Every feature row carries status
  (have/partial/missing/wont-do judged against this codebase), priority
  (P1-P3) and a proposed wave; the top-20 gaps are listed
  machine-readably at the end of the doc for kanban seeding by the
  coordinator. Update the catalogue when a gap lands or vanilla ships a
  new game drop; do not seed the kanban from it without coordinator
  review.
- `2026-12-18T01:23+02:00` — Next-wave feature planning: list 1000 features
  we can add, take the 100 best, and let Jo prioritize them across
  milestones 1-6 in the next wave (one wave, M1-M6 slices). Proposal in
  `docs/FEATURE-IDEAS-1000.md` + `docs/NEXT-WAVE-TOP100.md`; Jo does
  initial prioritization in the touch-drag UI
  (`mc-mobile-feature-prioritization`, seed
  `~/workspace/your_files/mc-mobile/top100-seed.json`). No top-100 item
  implemented by the proposal itself.
- `2026-12-18T01:23+02:00` — Diagnostic logging (Jo): "record and consume
  logs from users so we can figure out what fails or doesn't trigger."
  Privacy-first, client-only, no server/silent exfiltration/PII: local
  ring buffer (2,000 events, schema v1) with action attempts + outcomes,
  errors, backend/device buckets, world meta (no name), fps, save/load;
  export only on explicit user action (download JSON / copy code, pause
  menu + Settings → Diagnostics, toggle+clear+viewer); consume via
  `bun run logs:analyze`. Consent default + rationale in
  `docs/DECISIONS.md`; how-to in `docs/LOGGING.md`. Branch
  `feat/w2-logging`.
- `2026-12-18T01:33+02:00` — Fullscreen toggle: Jo: "Also add full
  screen". Button in HUD + pause + title + Settings → Display,
  Alt+Enter shortcut (F is fly, F11 is the browser's), graceful
  Add-to-Home-Screen hint where the API is unsupported (iPhone
  Safari). See `docs/DECISIONS.md` 2026-12-18T01:33+02:00.
- `2026-12-18T01:23+02:00` — Wave-2 residuals group A (M8 follow-ups):
  fix ambient mob-spawn float-coordinate defect with real-World
  regression test; corrupt/incompatible/newer-version/size-mismatched
  saves are quarantined with a user-visible recovery path (export /
  delete / fresh only on choice), never conflated with absent or
  overwritten; one canonical export format (`VOXEL1.`) with import
  accepting both legacy formats, round-trip + corrupt-rejection + size
  caps tested; guarantee minimum diamond availability across seeds/sizes
  and fix flat-preset survival soft-lock; restore settings from the save
  snapshot and widen save checksum coverage. Verify `bun run check`,
  logical commits per item, no push.
- `2026-12-18T01:23+02:00` — Wave-2 residuals group B requirements
  (shell/PWA/HUD, branch `feat/w2-residuals-b`): (1) offline after
  first visit must work via build-generated SW precache of hashed
  JS/CSS + lazy game chunk, with versioned caches and no
  skipWaiting-stranded sessions, proven by a fresh-profile offline
  e2e; (2) compass cardinal label must agree with the minimap arrow;
  (3) death → quit/reload must restore the death state (or respawn),
  never zero-health-alive; (4) an overlay opened during lazy game
  loading must pause the simulation until closed; (5) save failures
  must be visibly surfaced and quit must warn before discarding
  progress. Verify `bun run check` + e2e; logical commits per item;
  do not push.
- `2026-12-18T01:23+02:00` — Jo: "Inventory isn't ideal." Wave-2
  inventory workstream: audit inventory/crafting/hotbar/creative
  palette vs Minecraft UX; implement tap-to-move, drag-and-drop,
  stack split/merge, hotbar swap, creative palette search+categories,
  crafting missing-ingredients/craft-max, tooltips/counts/durability,
  zero-count cleanup; domain logic unit-tested, UI accessible;
  record deferred remainder in `docs/DECISIONS.md`. Branch
  `feat/w2-inventory`, no push (coordinator integrates).
- `2026-12-18T01:21+02:00` — Release media (wave 2): as part of
  releasing, create screenshots and version-recording feature videos
  from actual gameplay footage only — do not use AI-generated imagery.
  Implemented as `bun run media:capture` + `docs/RELEASING.md` manual
  step; see `docs/DECISIONS.md` 2026-12-18T02:20+02:00.
- `2026-12-18T01:23+02:00` — Block placement must work on every path
  (desktop RMB incl. capture click, touch tap anywhere on the game view,
  HUD PLACE after hotbar selection, creative and survival) and must
  never fail silently: rejection reasons are shown to the player, and
  survival placement consumes inventory. Regression coverage:
  `tests/placement.test.ts`, input adapter tests, `e2e/place.spec.ts`.
- `2026-12-18T22:34+02:00` — Jo pressed "Begin working on Batch 1" on the
  feature-prioritization board: implement all 20 frozen features in
  milestone order M1→M6 (dynamic lighting, chests, furnace, doors, beds,
  armor, ladders, buckets, 3×3 crafting, infinite streaming, bow,
  shield, durability/repair, death drops, farming, rivers/lakes,
  flowing water, stairs/slabs/fences, signs, jungle/swamp/savanna).
  Plan: `docs/BATCH1-PLAN.md`; kanban `batch1-*` tasks with
  pre-registered estimates.
- `2026-12-18T23:20+02:00` — Jo: TypeScript nonos — excessive `?`,
  `any`, `as`, files over 150 lines, excessive null-escaping, repeated
  `new Rng(1337)`; config belongs in config; research best practices
  first; too many globals; verify dead code with knip, async
  correctness, tiny functions; read Uncle Bob (legal sources only);
  evaluate state machines, TanStack, Redux/Zustand, TypeORM; 10
  subagents review different parts and fix all major/high problems;
  verify SOLID, DRY, YAGNI.
- `2026-12-18T23:20+02:00` — Jo: "Don't you need state machine?"
  Explicit state machines where transitions are implicit.
- `2026-12-18T23:26+02:00` — Jo approved removing the stray `150:`
  file in the code-quality worktree and continuing fixes (local
  commits, no push/PR without separate approval).
- `2026-12-18T23:27+02:00` — Jo: "Is `this` supposed to be used so
  much?" Prefer pure functions, explicit state records and closures;
  classes only where identity, lifecycle or invariants justify.
  "Why are you doing DOM manipulation?" React/Redact owns the DOM;
  imperative DOM only at true seams behind adapters with cleanup.
  "Why so much porting and render and factory and comment?" Ports and
  factories only where a real second implementation or test seam
  exists; comments keep why/invariants, not what. Survival versus
  creative logic must be centralized in a game-mode policy, not
  scattered conditionals.
- `2026-12-18T23:31+02:00` — Jo: "Verify all comments are truthful
  and keep them consistent. Separate docs from code, docs should not
  be comments."
- `2026-12-18T23:33+02:00` — Jo: "Why so much magic numbers and
  strings?" Semantic numbers and identifier strings become named
  constants, const objects, union types and registries; legitimate
  0/1/-1, indices and local math stay.
- `2026-12-18T23:33+02:00` — Jo: "Use constructor well" and "Use
  indicative names": explicit dependency injection, invariants valid
  from birth, no constructor side effects or two-phase init;
  intention-revealing names, predicate booleans, verb functions,
  noun types, units in names.

- `2026-12-19T00:02+02:00` — Jo: "The disciplines should be skill md AND
  hooks AND oxlint rules." Every code discipline must exist in three
  layers where feasible: the `software_project_delivery` skill
  (judgment), committed git hooks (pre-commit/pre-push gates), and
  oxlint rules (machine enforcement), mirrored in CI. Implemented
  2026-12-19 on `refactor/code-quality-review`; pointer map in
  `docs/CODE-DISCIPLINES.md`, rationale and exceptions in
  `docs/DECISIONS.md`.

- `2026-12-19T00:32+02:00` — Jo sent two phone screenshots
  (v0.3.0 single-file, coords -9,10,8) and said "There are some
  bugs here": hole chunks/floating terrain slices/black block
  masses, "Sand" target label over sky, "Too close to place"
  toast overlapping the objective banner, hotbar Clay count 0 and
  truncated "Wo..." label, floating flowers/sliced trunks.
- `2026-12-19T00:34+02:00` — Jo: "Log export should have option
  to copy to clipboard. Also include setting to view realtime fps
  and fps over time graph"
- `2026-12-19T00:50+02:00` — Jo sent a screen-recording video:
  "There's a bug in mc (Minecraft voxel sandbox) rendering".
  Fast eastward fly (-6,14,20 to 20,17,20) with hole chunks,
  floating slices, transparent chunk-box outlines, black masses,
  and the "World saved" toast overlapping the objective banner.
- `2026-12-19T00:59+02:00` — Jo: "B pinch to zoom doesn't work.
  Both launched. I should have a button to export metrics like
  memory, gpu, cpu usage and fps". Native spike B on Jo's realme:
  60 fps, frame 16.6ms, render 11.6ms, 720x1608 @dpr2.00, mesh
  9 chunks 468.0ms (max chunk 117.6ms), 9177 quads, adapter
  arm valhall Mali-G68 MC4 Vulkan. Both spike APKs launched.
- `2026-12-19T01:25+02:00` — Jo: "Land v0.3.1 fix branch
  (PR + merge when green)".
- `2026-12-19T01:27+02:00` — Jo clarified "one chunk": world is
  only ~48 blocks across; expected at least 1024 in x/z and 96
  in y.
- `2026-12-19T01:29+02:00` — Jo approved world-size defaults:
  playable extent 1024x96x1024 hard border; render distance
  64/96/128/192 default 128 fog matched; streaming radius =
  render distance + 1 chunk, worker meshing centre-out budgeted;
  height 96 terrain ~y32; old 48x40 saves migrate to centre with
  edits preserved; before Batch 2. Also: "Also let me test next
  apk versions" — every release ships a sideloadable test APK
  (WebView wrapper, same throwaway package/debug signing) until
  the React Native path is decided.

- `2026-12-19T01:22+02:00` — Jo sent a screen-recording video
  (title screen, seed 42 creative spawn 0,20,8, chicken/pig/sheep/
  cows, water pond) and said: "Theres a flicker and mob textures
  and health and swimming details aren't detailed enough".
- `2026-12-19T11:31+02:00` — Jo approved the v0.4.1 fix wave
  (5 parallel streams from origin/main `23db115`, v0.4.0):
  legacy-save migration recovery, toast fix, metrics fix, compass
  needle east/west mirroring (reported from Jo's v0.3.2 video:
  heading SE, needle points SW; untouched in v0.4.0), and
  changelog/docs + version bump to 0.4.1. Compass label and
  minimap needle must agree on all eight headings
  (N NE E SE S SW W NW), pinned by unit tests. Test APK
  versionCode 401 so it installs over the v0.3.1 test APK
  (versionCode 301) and v0.4.0 (40) keeping saves. Local commits
  per stream, no push without separate approval.
- `2026-12-19T12:03+02:00` — Jo (v0.4.0 new-world survival video):
  "Mob hit should be more verbose and play sound." Hit feedback must
  be unmissable on a phone: big damage number, hit flash, visible
  knockback, bigger/contrast health bar, procedural hit sound plus a
  distinct kill sound, respecting the sfx volume setting.

- 2026-12-19 12:03 IST Jo: mob hit more verbose + sound, hearts/hunger look better, flicker, mobile movement/autojump weird. 12:05 IST Jo: migration not a priority (already shipped in v0.4.1 before reprioritization; kept, non-delaying). Priority: flicker, movement, mob hit, vitals. Shipped as v0.4.2, test APK versionCode 402.
