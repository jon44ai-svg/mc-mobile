# Releasing Voxel Sandbox

Releases are manual and human-decided. The tag workflow
(`.github/workflows/release.yml`) verifies the tag matches
`package.json` and is on `main`, runs checks + build, and publishes a
GitHub Release with the `dist/` zip and its SHA-256.

## Steps

1. **Bump the version** in `package.json` in a PR; merge to `main`.
2. **Capture release media** (below) from the merged `main` commit and
   review it. Commit the generated `release-assets/<version>/manifest.json`
   and `README.md` (binaries are gitignored) in a small PR, or attach
   them with the media in step 4.
3. **Tag and push**: `git tag v<version> && git push origin v<version>`.
   The Release workflow publishes the zip + checksum.
4. **Attach the media** to the GitHub Release:
   `gh release upload v<version> release-assets/<version>/screenshots/*.png release-assets/<version>/videos/* release-assets/<version>/manifest.json release-assets/<version>/README.md`
   (or drag the files into the release in the GitHub UI). Put the best
   screenshot/GIF at the top of the release notes.

## Release media (screenshots + feature videos)

Jo's requirement: every release ships screenshots and feature videos of
**actual gameplay footage — no AI-generated imagery**.

```sh
bun install --frozen-lockfile
bun run media:capture            # version from package.json
# options: -- --version 0.2.0 --seed 12345 --only shots|videos --skip-build
```

`scripts/capture-media.ts` builds the production bundle, serves it with
`vite preview`, and drives headless Chromium (Playwright, reusing
Puppeteer's Chrome when the Playwright browser download is unavailable;
needs `ffmpeg`/`ffprobe` on PATH). Worlds are deterministic (fixed seed
seeded through the shell's localStorage worlds index). Time of day, mob
placement and camera position are staged via the additive
`window.__voxel` hooks (`setTimeOfDay`/`spawnMob`); walking, breaking,
placing, gathering, crafting and fighting are real keyboard/mouse/HUD
input. Staging is disclosed in the generated manifest/README.

Output goes to `release-assets/<version>/`:

- `screenshots/` — title, desktop HUD, day, structure, biome, mobs,
  night, mobile portrait/landscape, inventory, crafting, survival night
- `videos/` — place/break, crafting, survival mobs, day–night timelapse
  (`.mp4` H.264 + `.webm` + `.gif` preview each)
- `manifest.json` + `README.md` — version, commit, date, backend, seed,
  per-shot/clip descriptions, sizes, durations, capture command

A copy is also written to
`~/workspace/your_files/mc-mobile/media/<version>/` for easy sharing
(`--no-copy` / `--copy-to <dir>` to change).

Capture forces the WebGL2 backend (`?webgl`): headless WebGPU renders a
black canvas under SwiftShader in VMs. It is the same
renderer/materials as the WebGPU path, but software-rendered, so
feature videos are sped up by a measured per-clip factor (recorded in
the manifest) to approximate real-time motion. The script fails loudly
on blank screenshots (size + luma-range check) and on clips that don't
probe as H.264, and asserts the gameplay actually happened (world
changed, sticks crafted, mobs spawned).

### Why media capture is a manual step, not a tag-workflow job

Deliberately not wired into `.github/workflows/release.yml`:

- **Footage needs human review before it represents a release.** The
  first capture run found the sky rendering black at noon (a real bug:
  dome vertex colours never filled). Auto-attaching unreviewed media to
  a published release would ship exactly that class of defect.
- **Headless software rendering is slow and variable** (single-digit
  fps under SwiftShader, multi-minute captures, browser-download
  dependency). Putting it on the release critical path risks the
  20-minute job timeout and flaky releases for a non-blocking asset.
- **Binaries don't belong in git** (see below), so CI would need an
  upload path and credentials beyond the current `contents: write`
  release job, for media nobody has looked at yet.

If this becomes routine, the safe upgrade is a separate
`workflow_dispatch` media job that uploads a workflow **artifact** for
review — still not auto-attached to the release.

### What is committed

`manifest.json` and `README.md` under `release-assets/<version>/` are
committed (provenance: which commit/seed/backend produced the media).
Media binaries (`*.png`, `*.mp4`, `*.webm`, `*.gif`, raw recordings)
are gitignored and distributed via the GitHub Release assets and the
`your_files` copy. Re-running the capture command reproduces them.
