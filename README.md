# Voxel Sandbox

A mobile-first Minecraft-like voxel sandbox. Break and place blocks in a
procedural world - floating joystick, look-drag, tap-to-place, hold-to-break on
phones; WASD + pointer-lock mouse on desktop.

Features: title/worlds/settings/help shell (React on TanStack Redact +
Router + Store), multiple saved worlds (IndexedDB autosave, seeds, presets
normal/flat/island/mountains, sizes 48/72/96, export/import codes), 22 block
types with procedural textures, biomes/trees/caves/ores/structures, day/night
cycle, chunked worker meshing with AO, WebGPU-first rendering with automatic
WebGL2 fallback (`?webgl` forces WebGL), procedural WebAudio SFX/music,
particles, inventory + tap-to-craft + tools, objectives, passive and hostile
mobs, creative mode by default with opt-in survival (health/hunger/food),
PWA manifest/service worker for offline play. All art and audio are
procedural; no external assets.

Built with **TypeScript** (strictest typing), **Vite** and **Three.js**,
organized around SOLID principles (see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md),
the three-layer code disciplines in
[docs/CODE-DISCIPLINES.md](docs/CODE-DISCIPLINES.md), Jo's standing
requirements in [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md) and the
decision log in [docs/DECISIONS.md](docs/DECISIONS.md)),
and shipped with a
**hardened nginx + ngrok** hosting stack for short-lived, password-protected
public demos.

## Quick start

Prerequisites: [bun](https://bun.sh) >= 1.4.4 (package manager + script
runner; `bun.lock` is committed) and Node ^22.12 || ^24 || >=26 (Playwright/Vite tooling).

```bash
bun install
bun run setup:hooks  # one-time per clone: enable .githooks pre-commit/pre-push
bun run dev        # http://localhost:5173 (also on your LAN, host binding on)
bun run build      # typecheck + vite build -> dist/ (index.html + assets/)
bun run test       # Vitest suites for world, raycast, terrain, physics
                   # (note: `bun run test`, not `bun test` - that is Bun's own runner)
bun run preview    # serve the production build locally
bun run check      # typecheck + oxlint + oxfmt --check + knip + lint ratchet + Vitest
bun run setup:browsers  # one-time: Playwright Chromium + Puppeteer Chrome
bun run e2e        # Playwright smoke (desktop + mobile viewports)
bun run smoke:puppeteer # Puppeteer boot + screenshot smoke
```

`dist/` is portable: `base: './'` means you can copy it anywhere (nginx root,
`/hermes/data/...`, a USB stick) and open `index.html` from any static server.

## Controls

| Action         | Touch                            | Desktop                       |
| -------------- | -------------------------------- | ----------------------------- |
| Move           | left-half floating joystick      | `WASD` / arrows               |
| Look           | drag on right half               | mouse (click to lock pointer) |
| Jump           | JUMP button                      | `Space`                       |
| Break          | BREAK button / hold on the world | hold LMB                      |
| Place          | PLACE button / tap the world     | RMB                           |
| Select block   | hotbar slots                     | `1`-`9` / mouse wheel         |
| Sprint         | push joystick to full tilt       | `Shift` / `Ctrl`              |
| Fly (creative) | Fly button                       | `F` (Space up, Shift down)    |
| Inventory      | Bag button                       | `E`                           |
| Pause          | pause button                     | `Esc`                         |

Bedrock at `y = 0` is indestructible, and the world edges act as invisible
walls so you can never fall out.

## Secure public hosting (nginx + ngrok)

```bash
bun run build
cp deploy/.env.example deploy/.env     # put your ngrok token in NGROK_AUTHTOKEN

deploy/scripts/serve-secure.sh                    # uses ./dist
deploy/scripts/serve-secure.sh /hermes/data/cache/scratch/hermes_agent_planning/minecraft-webapp/dist
```

What you get:

```
internet --HTTPS--> ngrok TLS edge --> nginx :8081 --> dist/
                                       |-- HTTP Basic auth (per-run password)
                                       |-- CSP, X-Frame-Options DENY, nosniff, ...
                                       |-- per-IP rate limit, dotfiles denied
```

- The password is generated per run if `MINECRAFT_AUTH_PASS` is empty, printed
  in the console, stored only as a SHA-512-crypt hash, and deleted when the
  stack stops - including on failure (EXIT-trap teardown).
- Only `127.0.0.1` ports are published; nothing is reachable from your LAN.
- The tunnel **auto-shuts down after 5 minutes** (`AUTO_SHUTDOWN_MINUTES`,
  integer 1-1440), and `Ctrl+C` tears down nginx, ngrok and the credentials
  immediately.
- Configuration precedence: CLI argument > environment > `deploy/.env` >
  default. `deploy/.env` is parsed as literal `KEY=value` lines, never
  executed as shell.
- `deploy/scripts/serve-secure.sh` self-checks the deployment before printing
  the URL: anonymous `401`, authenticated `200`, missing asset `404`, CSP /
  nosniff headers, JS bundle `200`, and the public URL answering `200`
  through the ngrok tunnel.
- Images are pinned to exact version tags (`nginx:1.30.9-alpine`,
  `ngrok/ngrok:3.39.13-alpine`); digest pinning is a recorded TODO in
  `deploy/docker-compose.yml`. Containers run with dropped capabilities and
  memory/pids/cpu limits.

Requires Docker with the compose plugin, plus `openssl` and `curl`. If
`NGROK_AUTHTOKEN` is unset, nginx still runs locally on
`http://127.0.0.1:8081` without a public tunnel.

### Safety notes

- ngrok terminates TLS, so Basic auth credentials never cross the wire in
  clear text.
- The URL is public: treat it as a demo link, share only with people you
  trust, and let the 5-minute timer do its job.
- The ngrok dashboard on `127.0.0.1:4040` has no authentication of its own
  and can inspect/replay requests (including the Basic `Authorization`
  header). It is loopback-only; never publish it further.
- The stack publishes nothing but the tunnel; do not add other services to
  `deploy/docker-compose.yml` without authentication.

## Layout

```
index.html                 shell entry (#root + fatal overlay)
src/
  main.tsx                 entry: React shell + lazy real Game factory
  config/                  CONFIG tunables, block/item registries
  domain/                  pure logic: world, raycast, terrain, physics,
                           inventory, vitals, clock, entities, objectives, save
  application/             Game composition root, GamePort, renderer factory
  infrastructure/          Three.js render adapters, procedural audio,
                           IndexedDB/localStorage world store
  presentation/            InputState, touch/desktop controls, React shell
tests/                     Vitest suites (no browser needed)
e2e/                       Playwright smoke specs (desktop + mobile)
scripts/                   Puppeteer smoke check
deploy/                    nginx.conf, docker-compose.yml, serve-secure.sh
docs/ARCHITECTURE.md       layering + SOLID map + extension recipes
docs/REQUIREMENTS.md       Jo's standing requirements (timestamped, append-only)
docs/DECISIONS.md          Q&A, dilemmas and decisions (timestamped, append-only)
```

## Extending

- **New block**: add an id to `src/config/blocks.ts` and include it in
  `HOTBAR_IDS`. Terrain, mesher and HUD pick it up automatically.
- **New terrain**: implement `IWorldGenerator.generate(world)` and pass it to
  `Game` instead of `TerrainGenerator`.
- **New graphics backend**: change `createRenderer()` in
  `src/application/renderer-factory.ts` (WebGPU notes are in the file).
