# Voxel Sandbox — next-wave plan (wave 2)

Written 2026-12-18 IST, branch `feat/w2-plan` from main `ac6dc47`
(PR #3 merged; 220/220 Vitest, Playwright 13 passed/5 skipped, Pages live).
Planning only — nothing here is implemented by this document. The vanilla
parity catalogue is being written in parallel; §2 gives priorities and
sequencing, not a duplicate catalogue, and should be reconciled with it
before any parity item is picked up.

Standing constraints carried in (REQUIREMENTS.md / DECISIONS.md): SOLID,
strict TS, bun + oxc + Vitest + Playwright/Puppeteer, generic/reversible
seams, procedural art/audio (logo excepted), creative default + opt-in
survival, bundle size informational only, plan first and grill Jo when
unsure, worktrees + logical commits.

## 0. Estimation method

Every item: **raw minutes** (unaided human-style estimate) and
**model-adjusted minutes** = raw × class multiplier from the estimation
model (~32 observations; overall ≈ ×0.31):

| Class       | Multiplier |
| ----------- | ---------- |
| research    | ×0.34      |
| bugfix      | ×0.54      |
| shell-ui    | ×0.50      |
| integration | ×0.43      |
| deploy-ci   | ×0.62      |
| (overall)   | ×0.31      |

Adjusted = expected agent wall-clock for a parallel-agent wave, not a
promise. Items with no fitting class use overall ×0.31 and say so.
Re-estimate at each phase gate; log actuals per TIME-TRACKING.md.

## 1. Sequencing at a glance

1. **Wave 2a — correctness & trust (do first, small):** the honest
   residuals from the M0–M8 verification pass (§2.1). Cheap, and two of
   them (save quarantine, offline precache) protect Jo's actual worlds —
   they get more expensive to retrofit after streaming/multiplayer change
   the save format.
2. **Wave 2b — device truth:** realme RMX3741 performance + WebGPU/WebGL
   measurement (§5) and the RN spike decision (§6). These decide where
   rendering effort goes; parity work that adds per-frame cost (lighting,
   fluids) should not land before the frame budget is measured.
3. **Wave 2c — parity depth:** block-entity/state seam, then
   chest/furnace/door/bed, torch lighting, fluids, farming (§2.2).
4. **Plan-only, gated on Jo:** infinite streaming (§4) before multiplayer
   (§3) if both are ever approved — streaming forces the chunk/save
   redesign that multiplayer sync wants anyway; doing multiplayer first
   means designing sync twice. Neither is approved; both were explicitly
   deferred 2026-12-17.
5. **Release/media** (§7) can run in parallel throughout.

Suggested first slice if Jo wants momentum without new scope decisions:
2a complete + 2b measurement harness, then stop and grill Jo with data.

## 2. Parity priorities

Current state (from CHECKLIST.md + code): 21 block types
(`src/config/blocks.ts`), tools/armour-less progression, 6 mob kinds,
biomes/ores/caves/structures, day cycle, objectives, procedural
audio/haptics, save/export, PWA. Deferred explicitly: chests, furnace,
doors, beds, farming, flowing fluids, torch light propagation,
translucent face sorting.

### 2.1 P0 — known residuals (fix before new features)

| #   | Item                                                                                                                                                                                                                                                       | Why first                                                                    | Raw | Adj. (class)   |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | --- | -------------- |
| 1   | Ambient mob spawn: float coords flow into integer lookups (`#trySpawn` in `src/domain/entities.ts` passes float `x/z` to `surfaceY`/`surfaceBlockId`/`collides`) — floor once at the seam + regression test that ambient spawns actually occur             | Top follow-up from verification pass; survival feels empty without it        | 60  | 32 (bugfix)    |
| 2   | Save safety: corrupt/incompatible save must be quarantined (renamed backup + user-visible notice), never silently overwritten by autosave; unify the two incompatible export formats behind one versioned codec (`src/domain/save.ts`, `SAVE_VERSION = 1`) | Data-loss class bug; prerequisite for any save-format v2 (streaming/MP)      | 180 | 97 (bugfix)    |
| 3   | Offline-after-first-visit: generate a precache manifest for hashed chunks at build time and feed `public/sw.js` (today PRECACHE lists only shell/icons; hashed `/assets/` are runtime-cached only if fetched) + Playwright offline-reload test             | PWA promise currently not guaranteed; also the WebView spike's offline story | 150 | 93 (deploy-ci) |
| 4   | Progression soft-locks: guarantee diamond reachable in 48-size worlds (~25% currently have none) via seeded placement fallback; flat+survival needs a resource path (starter kit / sapling drops / objective rewrite) — grill Jo on which                  | Survival mode must be completable on every preset                            | 150 | 81 (bugfix)    |
| 5   | Compass vs minimap mirroring (`GameScreen.tsx` Minimap rotates `-yaw`; `compassLabel` disagrees) — one source of truth + unit test over 8 headings                                                                                                         | Small, user-visible, erodes trust in HUD                                     | 45  | 23 (shell-ui)  |
| 6   | Death-state reload inconsistency: dying then reloading must land in one defined state (respawn screen or respawned), tested                                                                                                                                | Save/load edge Jo will hit                                                   | 60  | 32 (bugfix)    |

Wave 2a total: **raw 645m → adjusted ≈358m** (~6h agent wall-clock,
parallelisable to roughly half that across 3–4 agents; items 2+3 touch
different layers, 1/4/5/6 are independent).

### 2.2 P1 — parity depth (after 2a/2b, pending vanilla catalogue)

Order is dependency-driven, not catalogue order:

1. **Block-state / block-entity seam** (enabler, no player-visible
   feature): world is one `Uint8Array`, one byte per voxel, no per-block
   state. Chest contents, furnace progress, door open/closed, bed spawn
   point, crop growth stage all need state. Design: sparse sidecar map
   keyed by packed position, owned by domain, serialised in save v2,
   mesher reads a derived view. Keep `World` storage-only; new
   `BlockEntities` domain module + `BlockChange` extended or a sibling
   event. Raw 300 → **129 adj. (integration)**. Grill Jo: is state
   in-scope at all, or is wave 2 polish-only?
2. **Torch light propagation**: biggest single "feels like Minecraft"
   item (torches exist as blocks but emit no light). Flood-fill light
   levels per chunk in the mesher kernel (worker), baked into vertex
   colour alongside existing AO; incremental relight on block change.
   Interacts with §5 frame budget — measure first. Raw 480 →
   **206 adj. (integration)**.
3. **Chest + furnace** on the seam from (1): inventory UI reuse,
   smelting recipes extend `src/config/items.ts` recipe table, furnace
   tick in domain (deterministic, testable). Raw 420 → **210 adj.
   (shell-ui)**.
4. **Doors + beds**: door = 2-voxel state + collision toggle (physics
   probe must consult state); bed = spawn-point set + sleep-to-dawn
   (clock seam exists). Raw 300 → **150 adj. (shell-ui)**.
5. **Flowing fluids**: cellular-automaton water/lava in domain, ticked,
   mesher already handles translucent water; needs the state seam for
   fluid level and a tick budget. Highest perf risk of the P1 set.
   Raw 600 → **258 adj. (integration)**.
6. **Farming**: crops on farmland, growth ticks, drops — mostly content
   once (1) exists; wants fluids for irrigation parity but works without.
   Raw 300 → **150 adj. (shell-ui)**.
7. **Translucent face sorting** (deferred artefact, DECISIONS
   2026-12-18): per-chunk back-to-front sort of glass/water faces in
   mesher. Raw 180 → **77 adj. (integration)**. Do opportunistically
   with (2) since both touch the mesher kernel.

P1 total if all approved: **raw 2,580m → adjusted ≈1,180m** (~20h).
Realistically pick 2–3 per wave; (1)+(2) is the highest-leverage pair.

### 2.3 Explicitly not next

- Rust/WASM: triggers unmet (p95 remesh >4ms/chunk on target phone after
  optimised JS+worker, or sustained dozens-of-chunks/sec streaming).
  Revisit only with §5 device numbers or if streaming is approved.
- New engine, Phaser/Babylon/etc.: settled 2026-12-17, stay Three.js.
- Bundle-size work: not a driver (Jo, 2026-12-17).

## 3. Multiplayer — PLAN ONLY (not approved)

### 3.1 Seams already present

- **Domain purity**: `src/domain/` imports no Three/DOM; simulation is
  unit-testable headless — a server (or host peer) can run the same code.
- **Typed events**: `GameEvent` union + `BlockChange {x,y,z,prev,next}`
  (`src/domain/contracts.ts`) is already a replication-shaped payload.
- **Intent boundary**: input adapters produce `MoveIntent`/`ActionHooks`
  only; the shell calls `GamePort`. No UI code mutates the world.
- **Deterministic worldgen**: integer-hash noise (`terrain/hash.ts`),
  seeded — peers can regenerate terrain from seed and sync only diffs.
- **Validated writes**: `World.set` rejects out-of-bounds/unknown ids;
  save codec validates on decode. A host can reuse both as anti-cheat
  floor.
- **Snapshot save**: `SaveSnapshot` v1 is a join-in-progress payload
  candidate.

### 3.2 What's missing / risks

- **No command log**: break/place are direct calls inside `Game`, not
  serialisable intents with actor id + tick. This refactor is the real
  prerequisite and is worth doing only if MP is approved.
- **Non-deterministic tick**: variable `dt` (clamped 50ms), `Math.random`
  paths via `Rng` injection are mostly controlled but mob AI/physics are
  not lockstep-safe; host-authoritative (not lockstep) is the only sane
  model here.
- **Identity/presence**: no player entity abstraction for remote players
  (mob renderer is the closest analogue), no names, no chat.
- **Transport choice is a product decision**: (a) WebRTC P2P
  host-authoritative — zero server cost, NAT traversal/signalling still
  needs a tiny rendezvous, host leaves = world ends; (b) small Bun
  WebSocket server — persistent world, hosting cost/ops, auth/abuse
  surface; (c) LAN-only — simplest, least useful. Grill Jo before any
  code; do not build a transport speculatively.
- **Trust/abuse**: public server ⇒ rate limits, validation, moderation;
  P2P among friends ⇒ almost none. Scope differs by an order of
  magnitude.
- **Save ownership**: whose save is canonical, conflict on rejoin,
  version skew between clients.

### 3.3 Phases (if approved; host-authoritative assumed)

| Phase | Scope                                                                                                                                                                      | Raw   | Adj. (integration ×0.43) |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ------------------------ |
| MP0   | Command/intent refactor: serialisable `GameCommand` (actor, tick, kind), `Game` applies commands; single-player unchanged behaviourally, full test pass                    | 600   | 258                      |
| MP1   | Transport port + loopback/in-memory adapter; two simulated clients in Vitest converge on block diffs + entity snapshots                                                    | 480   | 206                      |
| MP2   | Real transport (WebRTC+signalling **or** Bun WS server, per Jo's pick), presence, remote-player rendering (reuse mob-renderer pattern), join via seed+snapshot+diff stream | 1,200 | 516                      |
| MP3   | Hardening: reconnect/resync, host migration or graceful end, rate-limit/validation, save ownership rules, e2e two-context Playwright                                       | 720   | 310                      |

Total **raw 3,000m → adjusted ≈1,290m** (~21h), excluding server ops if
(b) is chosen. Gate: Jo picks transport + audience (friends vs public)
before MP0; MP0 alone is reversible and harmless if MP is then dropped.

## 4. Infinite streaming — PLAN ONLY (not approved)

### 4.1 Seams already present

- **Chunked meshing**: 16³ chunks, worker pool, transferable buffers,
  budgeted sync fallback (`world-renderer.ts`, `mesher-kernel.ts` —
  pure typed-array kernel, the documented Rust seam).
- **Coordinate-hash worldgen**: terrain features keyed by integer hash of
  world coords (ores, trees, decor), so chunk-local generation is
  feasible; heightmap/biome are column functions.
- **Block source/sink ports**: `IBlockSource`/`IBlockSink` hide storage
  layout from raycast/physics/generator consumers.

### 4.2 What's missing / risks

- **Storage**: `World` is one flat bounded `Uint8Array` with invisible
  walls at edges; streaming needs a chunk map (negative coords,
  load/unload, dirty tracking) behind the same ports.
- **Generator shape**: `IWorldGenerator.generate(world)` writes a whole
  bounded world; needs `generateChunk(cx,cz)` with cross-chunk features
  (trees/structures straddling borders) handled by deterministic
  overhang rules — the classic correctness trap.
- **Save format v2**: seed + per-chunk edit diffs instead of full RLE
  snapshot; migration from v1 (embed old world at origin) + quarantine
  from §2.1 item 2 must land first.
- **Gameplay bounds**: mob spawn/despawn distances, minimap, objectives,
  fall-out-of-world, spawn point — all assume a 48³ box today.
- **Perf/thermal**: continuous meshing while moving is exactly the load
  §5 must characterise; render distance becomes a quality tier.
- **Float precision**: far-from-origin coordinates degrade; cap world
  radius (e.g. ±30k blocks) rather than truly infinite.

### 4.3 Phases (if approved)

| Phase | Scope                                                                                                   | Raw | Adj. (integration ×0.43) |
| ----- | ------------------------------------------------------------------------------------------------------- | --- | ------------------------ |
| ST0   | Chunk-map storage behind existing ports, bounded behaviour preserved, tests green                       | 720 | 310                      |
| ST1   | Chunk-local deterministic generation incl. border features; golden tests vs current generator at origin | 720 | 310                      |
| ST2   | Streaming loader: render-distance tiers, worker scheduling/prioritisation, unload + memory caps         | 600 | 258                      |
| ST3   | Save v2 (seed+diffs) + v1 migration + export format; gameplay bounds audit (mobs/minimap/objectives)    | 600 | 258                      |

Total **raw 2,640m → adjusted ≈1,136m** (~19h). Gate: §5 device numbers
first (streaming on a thermally throttling phone is a different product),
and Jo confirms "bigger finite world" (e.g. 256³, one-line-ish config +
meshing budget) isn't actually the want — that is ~10× cheaper.

## 5. Performance plan — realme RMX3741 (Android 15)

Device facts on record: realme RMX3741 (GT Neo5 class), Android 15,
arm64-v8a; Snapdragon/Adreno-class GPU expected, SoC unverified
(`getprop ro.soc.model` if needed). Real-device WebGPU/touch/audio are
**unverified** — headless SwiftShader WebGPU renders black in the VM
(buffer limit), WebGL2 path is the verified one. Current levers already
in code: WebGPU-first `WebGPURenderer` + automatic WebGL2 fallback +
`?webgl` override + error-threshold reload-to-WebGL guard; adaptive DPR
(caps: auto/high 2.0, balanced 1.5, low 1.0, floor 0.75, hysteresis);
worker-pool meshing (default ≤4 workers) with budgeted sync fallback;
quality setting in shell.

### 5.1 Measure first (no optimisation before data)

1. **On-device harness**: in-game debug overlay / `?perf` mode logging
   backend actually selected, DPR over time, frame-time p50/p95/p99,
   mesher queue depth + remesh ms, draw calls, JS heap; exportable JSON
   so Jo can send one file back. Raw 240 → **103 adj. (integration)**.
2. **A/B protocol on Jo's phone**: same world/seed/route, WebGPU vs
   `?webgl`, quality auto vs balanced, 3× 5-min runs + one 15-min thermal
   soak; record fps decay, surface warmth (subjective), battery %.
   Needs ~30m of Jo's time; agent-side prep raw 120 → **41 adj.
   (research)**.
3. **Budgets to adopt after measuring** (proposed, grill Jo): sustained
   ≥50fps at balanced on RMX3741 after 10 min; p95 frame ≤20ms; remesh
   p95 ≤4ms/chunk (the existing Rust trigger); no thermal cliff
   (>20% fps decay) inside 15 min.

### 5.2 Likely levers, in expected-value order

- **DPR/quality defaults per backend**: if WebGPU-on-Adreno underperforms
  WebGL2 (plausible; Dawn/Vulkan path vs mature GL), default Android to
  WebGL2 and keep WebGPU opt-in — a settings-default change, fully
  reversible. Raw 60 → **26 adj. (integration)**.
- **Worker count vs thermal**: 4 mesher workers + main + render may
  oversubscribe big cores; try 2 on Android, measure. Raw 90 →
  **39 adj. (integration)**.
- **Frame pacing**: optional 30fps cap / vsync-aligned pacing to cut
  heat on 120Hz-class panels; adaptive DPR already reacts to load but
  not to thermals directly. Raw 180 → **90 adj. (shell-ui)**.
- **Mesher kernel**: `scripts/bench-mesher.ts` exists; profile on-device
  via harness before touching. Greedy meshing only if draw/vertex bound.
  Raw 360 → **155 adj. (integration)**.
- **Particles/sky/mob renderer**: cheap wins if GPU-bound at DPR 2;
  quality tiers already exist to hang reductions on. Raw 180 →
  **77 adj. (integration)**.

Total perf wave: **raw 1,230m → adjusted ≈531m** (~9h) + Jo's device
time. Stop rule: if A/B shows WebGL2 ≥50fps sustained at balanced with
no thermal cliff, ship defaults and spend the rest of the budget on
parity instead.

## 6. React Native spike decision inputs

Jo's decision (2026-12-18 00:50 IST): spike both, then pick with data.
Spike A = Expo WebView wrapper around the web build (pred. ~60m);
Spike B = native Expo + react-native-webgpu (Dawn) + three 0.187
one-chunk scene (pred. ~120m). This section is the decision rubric the
spike results feed into — criteria fixed **before** results, per Jo's
scientific-method requirement.

### 6.1 Decision criteria (score each spike pass/fail + evidence)

| Criterion                             | Pass bar                                                                                                                       | Why it decides                              |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------- |
| Installable APK on RMX3741            | Sideloads, launches to title screen, no store needed                                                                           | The actual ask                              |
| Frame rate, same scene                | ≥50fps sustained 5 min at balanced-equivalent                                                                                  | Native must beat WebView to justify rewrite |
| Backend reality                       | WebView: WebGPU present or clean WebGL2 fallback; Native: Dawn Vulkan renders chunk + atlas                                    | §5 unknowns, per-shell                      |
| Input latency/feel                    | Touch look + joystick, no perceptible lag vs browser build (Jo judges)                                                         | Game feel is the product                    |
| Workers/IndexedDB (A) / threading (B) | A: mesher workers + IDB work from asset origin, saves survive app update; B: meshing off JS thread or proven fast enough on it | Save loss or jank kills either path         |
| Save persistence                      | World survives kill/restart **and** APK update; export code still works                                                        | §2.1 item 2 stakes                          |
| Build reproducibility                 | CI (GitHub Actions) produces APK from clean checkout; signing key + package name chosen deliberately (irreversible)            | Distribution path                           |
| Shell/HUD cost to finish              | A: ~zero (reuse React shell); B: honest estimate for HUD/menus/input rewrite                                                   | The 1–1.5h vs 30–75h fork from research     |
| APK size / cold start                 | Record both; no hard bar, Jo weighs                                                                                            | Tiebreaker only                             |

### 6.2 How results map to a decision

- **A passes all + B not clearly faster** → ship A (WebView), revisit
  native only if a criterion later fails. Expected default.
- **A fails persistence/workers, B passes** → B, with shell-rewrite
  estimate re-baselined from spike evidence before committing.
- **Both pass, B ≥20% fps or visibly lower latency** → grill Jo: is the
  feel worth 30–75h and a second shell to maintain? Prior: no, unless
  Play Store presence becomes a goal (then native review risk drops).
- **Both fail** → stay PWA + Pages; revisit after §5 device data (maybe
  the web build itself is the problem, not the wrapper).
- Either way: package name + signing key are one-way doors — Jo picks
  before first install that matters; Play later ($25 + 12-tester/14-day
  gate) is out of spike scope.

Decision meeting input pack: spike reports, §5 A/B numbers, this table
filled in. Raw 60 → **20 adj. (research)** to assemble.

## 7. Release & media process

Already in place: Pages CD on main, manual `v*.*.*` tag releases
(dist zip + sha256 + generated notes, tag must match `package.json`
version and be on main), CI + advisory React Doctor, Dependabot
(github-actions + bun + docker).

Proposed wave-2 process (lightweight, solo-dev sized):

1. **Versioning**: bump `package.json` in the wave's final PR
   (0.1.0 → 0.2.0 for wave 2), tag after merge, release workflow does
   the rest. Changelog = generated notes + a hand-written 5-line
   "what's new" in the release body. Raw 60/wave → **37 adj.
   (deploy-ci)**.
2. **Media kit per release**: scripted captures (Puppeteer, fixed
   seed/scenes: title, landscape vista, survival night, inventory) at
   phone + desktop aspect, stored under `docs/media/vX.Y.Z/`; one
   20–30s screen recording by Jo on device (only Jo can capture real
   touch/thermal truth). Raw 180 once → **112 adj. (deploy-ci)**, then
   ~30 raw/release.
3. **Playtest loop**: Pages URL is the playtest channel; each wave ends
   with Jo playing the release build on RMX3741 and filing residuals
   into CHECKLIST.md (the M0–M8 pass showed this finds what tests
   don't). No new tooling.
4. **React Doctor gate**: flip advisory → blocking only after verifying
   `reactDetected === true` assertion in CI (DECISIONS 2026-12-17);
   bundle with the plugin-react 6 merge (§8) so toolchain changes land
   together. Raw 90 → **56 adj. (deploy-ci)**.
5. **Deploy stack**: pin image digests (TODO in compose) on a
   Docker-capable machine, or explicitly retire nginx/ngrok now that
   Pages + APK exist — grill Jo; keeping an untested stack has a
   Dependabot-noise cost (§8). Raw 90 → **56 adj. (deploy-ci)**.

## 8. Dependabot triage (2026-12-18, via GitHub API)

Open PRs on `jon44ai-svg/mc-mobile`: **exactly one** (#4). The vite bump
is already merged (main has vite 8.4.3). Minor/patch group and
github-actions update runs succeeded with nothing further pending.

| Item                                                                                                                                                                            | What                                                                                                                                                                                                                                                                                     | CI                                                                                                                                  | Risk                                                                                                                                                                                                                                 | Recommendation                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **PR #4** `build(deps-dev): bump @vitejs/plugin-react from 5.2.0 to 6.3.1` (head `aff0c8e`, base current main `ac6dc47`, mergeable/clean, 2 files: `package.json` + `bun.lock`) | Major bump of the React Vite plugin. Our usage is bare `react()` in `vite.config.ts` (no compiler options), alongside `@tanstack/redact` plugin. 6.x targets Vite 8 (we're on 8.4.3); release notes are HMR/refresh fixes, incl. a Vite 8.4 `server.fs.strict` HMR fix we plausibly want | **All green**: typecheck+lint+format, Vitest, production build, Playwright e2e + Puppeteer smoke, deploy-stack checks, React Doctor | Low. Dev-only dependency; build+e2e already prove the Redact+plugin-react combination compiles and boots. Residual: dev-server HMR behaviour (not covered by CI) — 2-minute manual `bun run dev` check after merge                   | **Trivially green and safe — merge it**, ideally first, before wave-2/spike branches diverge further; it touches only `package.json`/`bun.lock`, so rebases are trivial either way. Not merged by this agent per instructions; coordinator/Jo to merge |
| **Failed run 50177745824** `docker in /deploy - Update #1799486019`                                                                                                             | Dependabot docker-ecosystem update against `/deploy` failed inside the updater (`Run Dependabot` step); no PR was created. Annotation is generic ("updater encountered one or more errors"); detailed log needs repo write access via the updates UI                                     | n/a — updater failure, not a code/CI failure; main CI/Pages/React Doctor all green on the same SHA                                  | None to the game. Cost is noise + deploy images (`nginx:1.30.9-alpine`, `ngrok/ngrok:3.39.13-alpine`, pinned exact) silently going stale. `/deploy` has compose only, no Dockerfile — a plausible cause, unconfirmed without the log | Low priority. Coordinator/Jo: open the update log (network/updates/1799486019) once; then either fix config or drop the docker ecosystem from `.github/dependabot.yml` if the stack is retired (§7 item 5). Do not block wave 2 on it                  |

Policy going forward (proposed): minor/patch groups auto-merge on green
CI once Jo approves the policy; majors (like #4) get this triage table;
docker ecosystem only if the deploy stack stays.

## 9. Risks

| Risk                                                              | Impact                         | Mitigation in this plan                                                           |
| ----------------------------------------------------------------- | ------------------------------ | --------------------------------------------------------------------------------- |
| Save-format change (streaming/MP/state seam) corrupts Jo's worlds | Highest trust cost             | Quarantine first (§2.1/2); versioned codec; migration tests with real v1 fixtures |
| WebGPU on Adreno is slow/broken; plan assumes it                  | Perf work misdirected          | §5 A/B before optimisation; WebGL2 default is a settings change                   |
| Thermal throttling makes streaming/fluids unplayable on RMX3741   | Big features, bad feel         | Device budgets as gates (§5.1, §4.3)                                              |
| RN native path chosen on spike enthusiasm, shell rewrite balloons | 30–75h sink, two shells        | Pre-registered criteria (§6); A is default                                        |
| Parity scope creep vs vanilla catalogue                           | Wave never ships               | Pick 2–3 P1 items/wave; catalogue reconciled before pickup                        |
| Multiplayer transport/audience undecided                          | Building the wrong thing       | Plan-only; grill Jo before MP0 (§3.2)                                             |
| Dependabot majors pile up during wave                             | Painful big-bang upgrade later | Merge #4 now (§8); weekly triage                                                  |
| Estimation model over-trusted (×0.31 is young, ~32 obs)           | Overcommitment                 | Raw + adjusted both shown; re-estimate at gates; log actuals                      |
| Single-device truth (only RMX3741 tested)                         | Breaks other Androids          | Keep WebGL2 fallback + quality tiers; Playwright mobile projects stay green       |

## 10. Open questions for Jo (grill list)

1. Wave 2 shape: 2a+2b only (correctness + device), or commit to P1
   parity items now? Which 2–3?
2. Flat+survival fix preference: starter kit, sapling/resource drops, or
   objectives that don't require wood?
3. Block-state seam: approve as enabler even though invisible?
4. Multiplayer/streaming: still deferred, or does one enter wave 2?
   If MP: friends-P2P or persistent server? If streaming: truly
   infinite, or bigger finite world?
5. Perf budget: is ≥50fps sustained at balanced the right bar, or is
   30fps-with-no-heat preferable?
6. RN: package name + signing-key ownership before spikes install
   anything Jo keeps?
7. Deploy stack (nginx/ngrok): keep + pin digests, or retire now that
   Pages exists? (Decides the docker Dependabot fix.)
8. Dependabot policy: auto-merge green minor/patch groups?
