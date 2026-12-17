# Voxel Sandbox

A mobile-first Minecraft-like voxel sandbox. Break and place blocks in a
procedural world - floating joystick, look-drag, tap-to-place, hold-to-break on
phones; WASD + pointer-lock mouse on desktop.

Built with **Vite** and **Three.js**, organized around SOLID principles
(see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)), and shipped with a
**hardened nginx + ngrok** hosting stack for short-lived, password-protected
public demos.

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173 (also on your LAN, host binding on)
npm run build      # -> dist/ (self-contained: index.html + assets/)
npm test           # node:test suites for world, raycast, terrain, physics
npm run preview    # serve the production build locally
```

`dist/` is portable: `base: './'` means you can copy it anywhere (nginx root,
`/hermes/data/...`, a USB stick) and open `index.html` from any static server.

## Controls

| Action | Touch | Desktop |
| --- | --- | --- |
| Move | left-half floating joystick | `WASD` / arrows |
| Look | drag on right half | mouse (click to lock pointer) |
| Jump | JUMP button | `Space` |
| Break | BREAK button / hold on the world | hold LMB |
| Place | PLACE button / tap the world | RMB |
| Select block | hotbar slots | hotbar slots |

Bedrock at `y = 0` is indestructible, and the world edges act as invisible
walls so you can never fall out.

## Secure public hosting (nginx + ngrok)

```bash
npm run build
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

* The password is generated per run if `MINECRAFT_AUTH_PASS` is empty, printed
  in the console, and deleted when the stack stops.
* Only `127.0.0.1` ports are published; nothing is reachable from your LAN.
* The tunnel **auto-shuts down after 5 minutes** (`AUTO_SHUTDOWN_MINUTES`),
  and `Ctrl+C` tears down nginx, ngrok and the credentials immediately.
* `deploy/scripts/serve-secure.sh` self-checks the deployment before printing
  the URL: anonymous request must be `401`, authenticated must be `200`, and
  the JS bundle must return `200`.

Requires Docker with the compose plugin, plus `openssl` and `curl`. If
`NGROK_AUTHTOKEN` is unset, nginx still runs locally on
`http://127.0.0.1:8081` without a public tunnel.

### Safety notes

* ngrok terminates TLS, so Basic auth credentials never cross the wire in
  clear text.
* The URL is public: treat it as a demo link, share only with people you
  trust, and let the 5-minute timer do its job.
* The stack publishes nothing but the tunnel; do not add other services to
  `deploy/docker-compose.yml` without authentication.

## Layout

```
index.html                 UI shell (HUD markup + styles)
src/
  main.js                  entry: constructs Game, surfaces fatal errors
  config/                  CONFIG tunables, block registry (extension point)
  domain/                  pure logic: world, raycast, terrain, player physics
  application/             Game orchestration + renderer factory
  infrastructure/render/   Three.js meshing adapter (WorldRenderer)
  presentation/            InputState, touch/desktop controls, DOM HUD
tests/                     node:test suites (no browser needed)
deploy/                    nginx.conf, docker-compose.yml, serve-secure.sh
docs/ARCHITECTURE.md       layering + SOLID map + extension recipes
```

## Extending

* **New block**: add an id to `src/config/blocks.js` and include it in
  `HOTBAR_IDS`. Terrain, mesher and HUD pick it up automatically.
* **New terrain**: implement `IWorldGenerator.generate(world)` and pass it to
  `Game` instead of `TerrainGenerator`.
* **New graphics backend**: change `createRenderer()` in
  `src/application/renderer-factory.js` (WebGPU notes are in the file).
