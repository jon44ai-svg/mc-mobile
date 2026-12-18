# Voxel Sandbox 0.2.0 — release media

Actual gameplay footage (no AI-generated imagery): the production build
served by `vite preview`, driven in headless Chromium by
`scripts/capture-media.ts`. See `manifest.json` for full provenance.

- Version: 0.2.0
- Commit: aca5a3d137f1dd5f5232ee125d2eb8517d5712c8201140061b8dba058a905d26
- Captured: 2026-12-18T01:17:30.649Z
- Backend: WebGL2 fallback (`?webgl` forced; headless WebGPU renders a
  black canvas under SwiftShader in VMs). Same renderer/materials as the
  WebGPU path; software rendering, so feature videos are sped up by the
  per-clip factor below to approximate real-time motion.
- World: seed 12345, 48×48 normal preset,
  creative + survival worlds seeded via the shell's localStorage index.
- Staging disclosure: time of day, mob placement and camera position are
  set through additive debug hooks (`window.__voxel`); walking, breaking,
  placing, gathering, crafting and fighting are real input through the
  game's keyboard/mouse/HUD paths.
- Recapture: `bun run media:capture -- --version 0.2.0 --seed 12345`

## Screenshots

| File | Description | Size |
| --- | --- | --- |
| `screenshots/01-title.png` | Title screen | 1280×720 |
| `screenshots/02-hud-desktop.png` | In-game HUD on desktop (creative, spawn view) | 1280×720 |
| `screenshots/03-day.png` | Daytime terrain from a flying camera (creative) | 1280×720 |
| `screenshots/04-structure.png` | Procedurally placed ruined structure | 1280×720 |
| `screenshots/05-biome.png` | Desert biome (sand/sandstone) | 1280×720 |
| `screenshots/06-mobs-day.png` | Passive mobs (pig, sheep, chicken, bunny) in daylight | 1280×720 |
| `screenshots/07-night.png` | Night with stars and moon | 1280×720 |
| `screenshots/08-mobile-portrait.png` | Mobile portrait HUD with touch controls | 824×1830 |
| `screenshots/09-mobile-landscape.png` | Mobile landscape HUD with touch controls | 1830×824 |
| `screenshots/10-inventory.png` | Inventory after chopping logs and crafting planks/sticks (survival) | 1280×720 |
| `screenshots/11-crafting.png` | Crafting recipe list (survival) | 1280×720 |
| `screenshots/12-survival-night.png` | Survival at night: zombie and skeleton approach, hearts/hunger HUD | 1280×720 |

## Feature videos

| File | Description | Duration / format |
| --- | --- | --- |
| `videos/01-place-break.mp4` (+ .webm/.gif) | Creative: walk, break blocks, place planks/brick/glass, look around | 5.7s, 1280×720 h264, 5× speedup |
| `videos/02-crafting.mp4` (+ .webm/.gif) | Survival: chop logs, open inventory, craft planks/sticks, place a plank | 15.9s, 1280×720 h264, 3.3× speedup |
| `videos/03-survival-mobs.mp4` (+ .webm/.gif) | Survival at night: zombie and skeleton approach, player retreats and fights back | 4.2s, 1280×720 h264, 6× speedup |
| `videos/04-day-night-timelapse.mp4` (+ .webm/.gif) | Full day-night cycle timelapse from a flying camera (time stepped via staging hook) | 3.8s, 1280×720 h264, 6× speedup |

Media binaries are not committed to git (see docs/RELEASING.md); this
manifest and README are. Attach the media files to the GitHub Release.
