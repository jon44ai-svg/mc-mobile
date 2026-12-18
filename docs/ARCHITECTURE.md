# Architecture

```
             +---------------------- presentation ----------------------+
             |  InputState   touch-controls   desktop-controls   hud     |
             +----------------------------+-----------------------------+
                                          | MoveIntent / ActionHooks
             +----------------------------v-----------------------------+
             |                application (Game, renderer-factory)       |
             +----+------------------------------+---------------------+
                  |                              |
     +------------v-----------+     +------------v-------------------+
     |      domain            |     |     infrastructure             |
     |  World, raycast,       |     |  WorldRenderer (three.js)      |
     |  TerrainGenerator,     |     |                                |
     |  Player (physics)      |     |                                |
     +------------------------+     +--------------------------------+
```

Dependencies point **inward**: `presentation -> application -> domain`, and
`infrastructure` implements ports declared by `domain`. The domain layer imports
nothing (no three.js, no DOM), which is why it is fully unit-testable in Node.

## SOLID map

| Principle                 | Where it lives                                                                                                                                                                                                                                                                                                         |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **S**ingle Responsibility | `World` = storage only; `TerrainGenerator` = terrain only; `WorldRenderer` = meshing only; `Player` = physics only; `TouchControls`/`DesktopControls` = event translation only; `Hud` = DOM presentation only; `Game` = composition + frame loop.                                                                      |
| **O**pen/Closed           | `src/config/blocks.ts` registry: new block = data entry, zero code changes across terrain/mesher/HUD. `IWorldGenerator`: new terrain = new class, `Game` untouched. `FACES` table in the mesher describes geometry declaratively.                                                                                      |
| **L**iskov Substitution   | `TouchControls` and `DesktopControls` are interchangeable drivers of `InputState`. `TerrainGenerator` is substitutable for any other `IWorldGenerator`. Any `ISolidityProbe` function works with `Player`.                                                                                                             |
| **I**nterface Segregation | Contracts in `src/domain/contracts.ts`: `IBlockSource` (read) and `IBlockSink` (write) are separate, so `raycastVoxel` cannot mutate and `TerrainGenerator` cannot read. `ActionHooks` exposes only `breakBlock`/`placeBlock` to input adapters.                                                                       |
| **D**ependency Inversion  | `Player` receives an injected `ISolidityProbe` instead of importing `World` - physics is testable with a fake floor. `Game` talks to the `WorldRenderer` adapter and the `createRenderer` factory, so a WebGPU backend is a one-file change. `raycastVoxel` depends on the `IBlockSource` abstraction, not on `World`. |

## Contracts (`src/domain/contracts.ts`)

- `IBlockSource` - `inBounds`, `get`
- `IBlockSink` - `set`
- `ISolidityProbe` - `(x,y,z) => boolean`
- `MoveIntent` - `{ move: {x,z}, jumpHeld }`
- `ActionHooks` - `{ breakBlock, placeBlock }`
- `IWorldGenerator` - `generate(world)`

These are real TypeScript interfaces, enforced at compile time under the
strictest tsconfig settings (see `tsconfig.json`); tests still use plain
test doubles where a seam is injected (see `tests/player.test.ts` for an
`ISolidityProbe` mock).

## Frame loop

`Game.#loop` (one `requestAnimationFrame` chain):

1. `dt` clamped to 50 ms (tab switches, slow devices)
2. consume accumulated look -> update yaw/pitch
3. `player.update(dt, move, jumpHeld)` - sub-stepped physics
4. camera follows eye position
5. `WorldRenderer.update()` - re-mesh only when the world notified a change
6. crosshair highlight via `raycastVoxel` (DDA)
7. render; throttled FPS readout; remove boot overlay on first frame

## Extension recipes

**New block**: add `{name, top, side, bottom, ui}` under a new id in
`src/config/blocks.ts`, append the id to `HOTBAR_IDS`.

**New terrain**: implement `generate(world)` (write via `world.set`) and pass
your generator where `Game` constructs `TerrainGenerator`.

**WebGPU**: replace the body of `createRenderer()`; the file documents the
`three/addons/renderers/webgpu/WebGPURenderer.js` path. Nothing else imports a
concrete renderer.

**Tests**: `bun run test` runs Vitest over `tests/`. `bun run e2e` runs the
Playwright suite (desktop + mobile projects, production build via
`vite preview`) and `bun run smoke:puppeteer` runs the Puppeteer
boot/screenshot smoke. `bun run check` is the full gate: typecheck,
type-aware oxlint, oxfmt, knip, the shrink-only lint ratchet, Vitest.
`bun run metrics` reports reproducible code-quality counts;
`bun run lint:strict` shows the strict-rule warnings whose counts the
ratchet (`lint-ratchet.json`) only allows to shrink. The three-layer
discipline map (skill, hooks, oxlint) is `docs/CODE-DISCIPLINES.md`.

## Code-quality conventions (2026-12-18)

- **State machines**: implicit boolean/nullable state is replaced by
  small hand-rolled typed FSMs (discriminated-union states and events,
  invalid transitions are no-ops): session/play, save (generation
  counter, load-settled gate so a save can never overwrite an
  unrestored world), shell UI, mob AI, fullscreen, pointer-lock.
- **Game-mode policy**: survival versus creative is one canonical
  capability record, `GameModePolicy` in `src/config/game-mode.ts`;
  layers consume `Pick<>` views instead of mode conditionals.
- **Functions over classes**: pure functions plus explicit state
  records and closures are the default. Classes remain for identity,
  lifecycle or invariant holders. Constructors take explicit
  dependencies (parameter object beyond ~3), establish invariants,
  and do no I/O, async work or DOM access.
- **DOM ownership**: React/Redact owns the DOM. Imperative DOM lives
  only at true seams (canvas mount, pointer lock, fullscreen, texture
  canvas, download/export) behind adapters with cleanup; shell and
  game exchange typed control-element refs, not DOM ids.
- **Config and literals**: semantic numbers and identifier strings
  are named constants, const objects, union types or registries in
  `src/config`; legitimate 0/1/-1, indices, local math and data
  tables stay literal. RNG streams derive deterministically from
  seed plus stream name and serialize/restore explicitly.
- **Persistence**: raw IndexedDB behind the repository port; the meta
  index is a cache reconciled against stored snapshots; saves are
  validated as applicable (seed, preset, payload shape) before they
  may be overwritten, otherwise quarantined.
- **Terrain**: bounded and chunk generators share one deterministic
  kernel (height, column, tree stages); output is golden-hash tested.
  Chunk dirty tracking is capped with an overflow latch the renderer
  reconciles against loaded chunks.
- **Comments and names**: documentation lives here and in
  `docs/DECISIONS.md` / `docs/REQUIREMENTS.md`, not in comments.
  In-code comments state local why, invariants, tradeoffs or safety
  constraints, verified against the code. Names are indicative:
  predicate booleans, verb functions, noun types, units in names, one
  term per concept across layers.
