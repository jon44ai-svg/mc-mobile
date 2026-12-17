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

**Tests**: `bun run test` runs Vitest over `tests/` (21 domain tests; no
browser, no jsdom). `bun run e2e` runs the Playwright boot smoke (desktop +
mobile projects, production build via `vite preview`) and
`bun run smoke:puppeteer` runs the Puppeteer boot/screenshot smoke.
`bun run check` is the full gate: typecheck, oxlint, oxfmt, Vitest.
