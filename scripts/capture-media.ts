/**
 * Release-media capture: real gameplay screenshots + feature videos.
 *
 * Jo's requirement (2026-12-18): "as part of releasing create screenshots
 * and version recording feature videos (do not use AI here but actual
 * footage)". Everything here is the actual game, built and served with
 * `vite preview`, driven in headless Chromium (Playwright, reusing
 * Puppeteer's Chrome where the Playwright download is unavailable).
 *
 * Determinism: worlds are seeded through the shell's own localStorage
 * worlds index (fixed seed/size/mode), time of day and mob placement are
 * staged through the additive Game hooks (`setTimeOfDay`/`spawnMob` via
 * `window.__voxel`), and camera placement sets the player transform.
 * The gameplay itself — walking, breaking, placing, crafting, fighting —
 * is driven through the real input paths (keyboard/mouse/HUD buttons).
 * Staging is disclosed in the generated manifest/README.
 *
 * Backend: `?webgl` is forced. Headless WebGPU in VMs renders a black
 * canvas (SwiftShader), so capture uses the WebGL2 fallback path — the
 * same renderer/materials, and the manifest says so. Software rendering
 * is slow (single-digit fps, game time dilates via the dt clamp), so
 * feature videos are sped up by a measured factor to approximate
 * real-time; the factor is recorded per clip in the manifest.
 *
 * Output: release-assets/<version>/ (screenshots/, videos/,
 * manifest.json, README.md), copied to
 * ~/workspace/your_files/mc-mobile/media/<version>/ unless --no-copy.
 * Media binaries are gitignored; manifest + README are committed.
 *
 * Usage:
 *   bun run media:capture [-- --version 0.2.0] [--seed 12345]
 *                         [--only shots|videos] [--skip-build] [--resume]
 *                         [--out <dir>] [--copy-to <dir>|--no-copy]
 */
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { copyFile, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { chromium, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { executablePath as puppeteerExecutablePath } from 'puppeteer';

import type { Game } from '../src/application/game';

const execFileAsync = promisify(execFile);
const ROOT = process.cwd();
const WORLD_NAME = 'Meadow Valley';
const WORLD_SIZE = 48;

// ---------------------------------------------------------------------------
// Types mirroring the slice of window.__voxel the capture drives.
// ---------------------------------------------------------------------------

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

type CaptureHud = Game['hud'];

interface ShotRecord {
  file: string;
  description: string;
  viewport: string;
  width: number;
  height: number;
  bytes: number;
  lumaRange: number;
}

interface ClipRecord {
  file: string;
  webm: string;
  gif: string;
  description: string;
  durationSeconds: number;
  width: number;
  height: number;
  codec: string;
  bytes: number;
  captureFps: number;
  speedup: number;
}

// ---------------------------------------------------------------------------
// CLI + small utilities
// ---------------------------------------------------------------------------

interface Options {
  version: string;
  seed: number;
  only: 'all' | 'shots' | 'videos';
  skipBuild: boolean;
  resume: boolean;
  outDir: string;
  copyDir: string | null;
}

async function parseOptions(): Promise<Options> {
  const argv = process.argv.slice(2);
  const flag = (name: string): string | undefined => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8')) as { version: string };
  const version = flag('--version') ?? pkg.version;
  const onlyRaw = flag('--only') ?? 'all';
  if (onlyRaw !== 'all' && onlyRaw !== 'shots' && onlyRaw !== 'videos')
    throw new Error(`--only must be shots|videos, got ${onlyRaw}`);
  const seed = Number.parseInt(flag('--seed') ?? '12345', 10);
  if (!Number.isFinite(seed)) throw new Error('--seed must be an integer');
  return {
    version,
    seed,
    only: onlyRaw,
    skipBuild: argv.includes('--skip-build'),
    resume: argv.includes('--resume'),
    outDir: flag('--out') ?? join(ROOT, 'release-assets', version),
    copyDir: argv.includes('--no-copy')
      ? null
      : (flag('--copy-to') ?? join(homedir(), 'workspace', 'your_files', 'mc-mobile', 'media', version)),
  };
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function log(message: string): void {
  console.log(`media:capture ${message}`);
}

async function run(command: string, args: readonly string[]): Promise<string> {
  const { stdout } = await execFileAsync(command, [...args], { cwd: ROOT, maxBuffer: 16 * 1024 * 1024 });
  return stdout;
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

function statValue(text: string, key: string): number {
  const match = new RegExp(`${key}=([0-9.]+)`).exec(text);
  return match?.[1] !== undefined ? Number.parseFloat(match[1]) : Number.NaN;
}

/** Luma range (YMAX-YMIN) via ffmpeg signalstats: blank/black frames fail. */
async function lumaRange(pngPath: string): Promise<number> {
  const { stderr } = await execFileAsync(
    'ffmpeg',
    ['-i', pngPath, '-vf', 'signalstats,metadata=print:key=lavfi.signalstats.YMIN', '-f', 'null', '-'],
    { maxBuffer: 16 * 1024 * 1024 },
  ).catch((err: unknown) => {
    // ffmpeg writes metadata to stderr and exits 0 normally; if the
    // promisified call rejects, its stderr still carries the stats.
    const e = err as { stderr?: string };
    return { stderr: e.stderr ?? '' };
  });
  const { stderr: stderrMax } = await execFileAsync(
    'ffmpeg',
    ['-i', pngPath, '-vf', 'signalstats,metadata=print:key=lavfi.signalstats.YMAX', '-f', 'null', '-'],
    { maxBuffer: 16 * 1024 * 1024 },
  ).catch((err: unknown) => ({ stderr: (err as { stderr?: string }).stderr ?? '' }));
  const ymin = statValue(stderr, 'YMIN');
  const ymax = statValue(stderrMax, 'YMAX');
  return Number.isFinite(ymin) && Number.isFinite(ymax) ? ymax - ymin : 0;
}

interface ProbeResult {
  durationSeconds: number;
  width: number;
  height: number;
  codec: string;
}

async function probeVideo(path: string): Promise<ProbeResult> {
  const out = await run('ffprobe', [
    '-v',
    'error',
    '-select_streams',
    'v:0',
    '-show_entries',
    'stream=codec_name,width,height:format=duration',
    '-of',
    'json',
    path,
  ]);
  const parsed = JSON.parse(out) as {
    streams?: { codec_name?: string; width?: number; height?: number }[];
    format?: { duration?: string };
  };
  const stream = parsed.streams?.[0];
  return {
    durationSeconds: Number.parseFloat(parsed.format?.duration ?? '0'),
    width: stream?.width ?? 0,
    height: stream?.height ?? 0,
    codec: stream?.codec_name ?? 'unknown',
  };
}

async function pngSize(path: string): Promise<{ width: number; height: number; bytes: number }> {
  const buf = await readFile(path);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), bytes: buf.length };
}

// ---------------------------------------------------------------------------
// Server + browser + world seeding
// ---------------------------------------------------------------------------

async function startPreview(): Promise<{ server: ChildProcess; baseUrl: string }> {
  // One retry: the free-port probe races other processes binding the same
  // port before vite does (seen with parallel worktrees), which makes
  // --strictPort exit immediately. Keep stderr so failures are diagnosable.
  let lastError = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const port = await freePort();
    const viteBin = join(ROOT, 'node_modules', '.bin', 'vite');
    const server = spawn(
      viteBin,
      ['preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'],
      {
        cwd: ROOT,
        stdio: ['ignore', 'ignore', 'pipe'],
      },
    );
    let stderr = '';
    server.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    const baseUrl = `http://127.0.0.1:${port}`;
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
      if (server.exitCode !== null) {
        lastError = `vite preview exited early (code ${server.exitCode}): ${stderr.trim()}`;
        break;
      }
      try {
        const res = await fetch(baseUrl);
        if (res.ok && (await res.text()).includes('Voxel Sandbox')) return { server, baseUrl };
      } catch {
        // Not up yet.
      }
      await sleep(250);
    }
    if (server.exitCode === null) {
      server.kill('SIGTERM');
      lastError = `vite preview did not answer at ${baseUrl} within 60s: ${stderr.trim()}`;
    }
  }
  throw new Error(lastError);
}

async function launchBrowser(): Promise<Browser> {
  const envExe = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH'];
  let executablePath: string | undefined = envExe;
  if (executablePath === undefined) {
    // Playwright's own browser download is unavailable in some VMs/CI
    // images; Puppeteer's Chrome is the documented fallback here.
    try {
      const candidate = await puppeteerExecutablePath();
      await stat(candidate);
      executablePath = candidate;
    } catch {
      executablePath = undefined;
    }
  }
  return chromium.launch({
    ...(executablePath !== undefined ? { executablePath } : {}),
    args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
}

type Mode = 'creative' | 'survival';

function worldIndex(seed: number): string {
  const meta = (mode: Mode): Record<string, unknown> => ({
    id: `capture-${mode}`,
    name: WORLD_NAME,
    seed,
    size: WORLD_SIZE,
    preset: 'normal',
    mode,
    createdAt: 1_766_000_000_000,
    updatedAt: 1_766_000_000_000,
  });
  return JSON.stringify({ version: 1, worlds: [meta('creative'), meta('survival')] });
}

async function seedStorage(page: Page, seed: number, quality: 'low' | 'balanced'): Promise<void> {
  await page.addInitScript(
    (args: { index: string; settings: string }) => {
      localStorage.setItem('voxel-sandbox:worlds-index', args.index);
      localStorage.setItem('voxel-sandbox:settings', args.settings);
    },
    {
      index: worldIndex(seed),
      settings: JSON.stringify({
        version: 1,
        settings: { quality, showFps: false, backend: 'webgl', muted: true },
      }),
    },
  );
}

async function enterWorld(page: Page, baseUrl: string, mode: Mode): Promise<void> {
  await page.goto(`${baseUrl}/?webgl&voxel-debug=1#/game/capture-${mode}`, { waitUntil: 'load', timeout: 60_000 });
  await page.waitForFunction(
    () =>
      window.__voxel !== undefined &&
      window.__voxel.hud.backend === 'webgl' &&
      document.querySelectorAll('.hotbar__slot').length === 9 &&
      !document.body.textContent?.includes('Generating world'),
    undefined,
    { timeout: 120_000 },
  );
  await waitFrames(page, 12);
}

/** Wait for n rendered frames (software rendering makes fixed sleeps lie). */
async function waitFrames(page: Page, frames: number): Promise<void> {
  await page.evaluate(
    (n: number) =>
      new Promise<void>((resolve) => {
        let seen = 0;
        const tick = (): void => {
          seen++;
          if (seen >= n) resolve();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    frames,
  );
}

async function hud(page: Page): Promise<CaptureHud> {
  return page.evaluate(() => {
    const game = window.__voxel;
    if (!game) throw new Error('game not booted');
    return game.hud;
  });
}

async function setTime(page: Page, time: number): Promise<void> {
  await page.evaluate((t: number) => window.__voxel?.setTimeOfDay(t), time);
  await waitFrames(page, 6);
}

interface CameraPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  fly?: boolean;
}

async function pose(page: Page, camera: CameraPose): Promise<void> {
  await page.evaluate((c: CameraPose) => {
    const game = window.__voxel;
    if (!game?.player) throw new Error('player missing');
    game.player.pos = { x: c.x, y: c.y, z: c.z };
    game.player.vel = { x: 0, y: 0, z: 0 };
    game.player.yaw = c.yaw;
    game.player.pitch = c.pitch;
    if (c.fly === true && !game.hud.flying) game.toggleFly();
    if (c.fly === false && game.hud.flying) game.toggleFly();
  }, camera);
  await waitFrames(page, 8);
}

async function playerPos(page: Page): Promise<Vec3> {
  return page.evaluate(() => {
    const pos = window.__voxel?.player?.pos;
    if (!pos) throw new Error('player missing');
    return { ...pos };
  });
}

/** Surface Y (first air above solid) at a column, scanned in-page. */
async function surfaceY(page: Page, x: number, z: number): Promise<number> {
  return page.evaluate(
    (args: { x: number; z: number }) => {
      const world = window.__voxel?.world;
      if (!world) throw new Error('world missing');
      for (let y = world.sy - 1; y >= 0; y--) {
        const id = world.get(args.x, y, args.z);
        if (id !== 0 && id !== 7 && id !== 12 && id !== 18 && id !== 19) return y + 1;
      }
      return 12;
    },
    { x, z },
  );
}

/**
 * Find a scenic column in-page: centroid of blocks matching `ids` whose
 * column surface is that block (biome/structure staging), or null.
 */
async function findCluster(
  page: Page,
  ids: readonly number[],
  minColumns: number,
): Promise<{ x: number; y: number; z: number; columns: number } | null> {
  return page.evaluate(
    (args: { ids: number[]; minColumns: number }) => {
      const world = window.__voxel?.world;
      if (!world) throw new Error('world missing');
      let sx = 0;
      let sy = 0;
      let sz = 0;
      let columns = 0;
      for (let x = 2; x < world.sx - 2; x++) {
        for (let z = 2; z < world.sz - 2; z++) {
          for (let y = world.sy - 1; y >= 0; y--) {
            const id = world.get(x, y, z);
            if (id === 0 || id === 12 || id === 18 || id === 19) continue;
            if (args.ids.includes(id)) {
              sx += x;
              sy += y;
              sz += z;
              columns++;
            }
            break;
          }
        }
      }
      if (columns < args.minColumns) return null;
      return { x: sx / columns, y: sy / columns, z: sz / columns, columns };
    },
    { ids: [...ids], minColumns },
  );
}

/** Yaw that faces from `from` toward `to` (game convention: 0 = -Z). */
function yawToward(from: Vec3, to: Vec3): number {
  return Math.atan2(-(to.x - from.x), -(to.z - from.z));
}

// ---------------------------------------------------------------------------
// Screenshots
// ---------------------------------------------------------------------------

interface ShotSpec {
  file: string;
  description: string;
  viewport: string;
}

/** --resume: keep existing shot/clip files instead of recapturing. */
let resumeExisting = false;

async function takeShot(page: Page, shotsDir: string, spec: ShotSpec, records: ShotRecord[]): Promise<void> {
  const path = join(shotsDir, spec.file);
  const exists = await stat(path).then(
    () => true,
    () => false,
  );
  if (!(resumeExisting && exists)) await page.screenshot({ path, type: 'png' });
  const { width, height, bytes } = await pngSize(path);
  const range = await lumaRange(path);
  if (bytes < 20_000 || range < 40)
    throw new Error(`screenshot ${spec.file} looks blank (bytes=${bytes}, lumaRange=${range})`);
  records.push({ ...spec, width, height, bytes, lumaRange: Math.round(range) });
  log(`shot ${spec.file} ${width}x${height} ${bytes}B lumaRange=${Math.round(range)}`);
}

async function captureScreenshots(
  browser: Browser,
  baseUrl: string,
  seed: number,
  shotsDir: string,
): Promise<ShotRecord[]> {
  const records: ShotRecord[] = [];

  // Title (fresh profile: no worlds, so no Continue button).
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();
    await page.goto(`${baseUrl}/?webgl`, { waitUntil: 'load', timeout: 60_000 });
    await page.getByRole('heading', { name: 'Voxel Sandbox' }).waitFor({ timeout: 60_000 });
    await sleep(800);
    await takeShot(
      page,
      shotsDir,
      { file: '01-title.png', description: 'Title screen', viewport: '1280x720 desktop' },
      records,
    );
    await ctx.close();
  }

  // Desktop creative session: HUD, day, structure, biome, mobs, night.
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();
    await seedStorage(page, seed, 'balanced');
    await enterWorld(page, baseUrl, 'creative');
    const spawnPos = await playerPos(page);

    await setTime(page, 0.42);
    await pose(page, { ...spawnPos, yaw: 0.7, pitch: -0.1, fly: false });
    await takeShot(
      page,
      shotsDir,
      {
        file: '02-hud-desktop.png',
        description: 'In-game HUD on desktop (creative, spawn view)',
        viewport: '1280x720 desktop',
      },
      records,
    );

    // Elevated scenic day shot over the spawn area.
    const scenic = { x: spawnPos.x - 10, y: spawnPos.y + 9, z: spawnPos.z + 10 };
    await pose(page, {
      ...scenic,
      yaw: yawToward(scenic, { x: spawnPos.x + 4, y: spawnPos.y, z: spawnPos.z - 4 }),
      pitch: -0.32,
      fly: true,
    });
    await setTime(page, 0.45);
    await takeShot(
      page,
      shotsDir,
      {
        file: '03-day.png',
        description: 'Daytime terrain from a flying camera (creative)',
        viewport: '1280x720 desktop',
      },
      records,
    );

    // Ruined structure (planks/cobble/brick cluster above terrain).
    const structure = await findCluster(page, [4, 8, 9], 8);
    if (structure !== null) {
      const cam = { x: structure.x - 9, y: structure.y + 5, z: structure.z + 9 };
      await pose(page, { ...cam, yaw: yawToward(cam, structure), pitch: -0.3, fly: true });
      await takeShot(
        page,
        shotsDir,
        {
          file: '04-structure.png',
          description: 'Procedurally placed ruined structure',
          viewport: '1280x720 desktop',
        },
        records,
      );
    } else {
      log('no structure cluster found; skipping structure shot');
    }

    // Biome shot: desert sand if present, else snow.
    const desert = await findCluster(page, [5, 21], 60);
    const biome = desert ?? (await findCluster(page, [10], 40));
    if (biome !== null) {
      const cam = { x: biome.x - 11, y: biome.y + 8, z: biome.z + 11 };
      await pose(page, { ...cam, yaw: yawToward(cam, biome), pitch: -0.34, fly: true });
      await takeShot(
        page,
        shotsDir,
        {
          file: '05-biome.png',
          description: desert !== null ? 'Desert biome (sand/sandstone)' : 'Snow biome',
          viewport: '1280x720 desktop',
        },
        records,
      );
    } else {
      log('no desert/snow cluster found; skipping biome shot');
    }

    // Passive mobs staged in an arc in front of the camera.
    await pose(page, { ...spawnPos, yaw: 0.7, pitch: -0.16, fly: false });
    await setTime(page, 0.42);
    await page.evaluate(() => {
      const game = window.__voxel;
      if (!game?.player || !game.world) throw new Error('game missing');
      const world = game.world;
      const p = game.player.pos;
      const forward = { x: -Math.sin(game.player.yaw), z: -Math.cos(game.player.yaw) };
      const right = { x: -forward.z, z: forward.x };
      const kinds = ['pig', 'sheep', 'chicken', 'bunny'] as const;
      kinds.forEach((kind, i) => {
        const side = (i - 1.5) * 1.7;
        const x = Math.floor(p.x + forward.x * 5 + right.x * side);
        const z = Math.floor(p.z + forward.z * 5 + right.z * side);
        let y = 12;
        for (let yy = world.sy - 1; yy >= 0; yy--) {
          const id = world.get(x, yy, z);
          if (id !== 0 && id !== 7 && id !== 12 && id !== 18 && id !== 19) {
            y = yy + 1;
            break;
          }
        }
        game.spawnMob(kind, { x: x + 0.5, y: y + 0.1, z: z + 0.5 });
      });
    });
    await waitFrames(page, 20);
    await takeShot(
      page,
      shotsDir,
      {
        file: '06-mobs-day.png',
        description: 'Passive mobs (pig, sheep, chicken, bunny) in daylight',
        viewport: '1280x720 desktop',
      },
      records,
    );

    // Night from the scenic viewpoint (stars/moon, dark terrain).
    await pose(page, {
      ...scenic,
      yaw: yawToward(scenic, { x: spawnPos.x + 4, y: spawnPos.y, z: spawnPos.z - 4 }),
      pitch: -0.18,
      fly: true,
    });
    await setTime(page, 0.0);
    await waitFrames(page, 10);
    await takeShot(
      page,
      shotsDir,
      { file: '07-night.png', description: 'Night with stars and moon', viewport: '1280x720 desktop' },
      records,
    );
    await ctx.close();
  }

  // Mobile portrait + landscape (touch UI), creative.
  for (const spec of [
    {
      file: '08-mobile-portrait.png',
      description: 'Mobile portrait HUD with touch controls',
      viewport: '412x915 @2x touch',
      size: { width: 412, height: 915 },
    },
    {
      file: '09-mobile-landscape.png',
      description: 'Mobile landscape HUD with touch controls',
      viewport: '915x412 @2x touch',
      size: { width: 915, height: 412 },
    },
  ]) {
    const ctx = await browser.newContext({
      viewport: spec.size,
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 2,
    });
    const page = await ctx.newPage();
    await seedStorage(page, seed, 'balanced');
    await enterWorld(page, baseUrl, 'creative');
    const spawnPos = await playerPos(page);
    await setTime(page, 0.42);
    await pose(page, { ...spawnPos, yaw: 0.7, pitch: -0.1, fly: false });
    await takeShot(page, shotsDir, spec, records);
    await ctx.close();
  }

  // Survival crafting session: chop logs, inventory + crafting shots.
  // Since the inventory overhaul, creative gets the All-items palette
  // and crafting lives in survival; logs drop by hand (harvest rule),
  // so a fresh survival world can craft planks/sticks for real.
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();
    await seedStorage(page, seed, 'balanced');
    await enterWorld(page, baseUrl, 'survival');
    await setTime(page, 0.42);
    await chopLogs(page, 2);
    await openInventory(page);
    await page.getByRole('heading', { name: 'Inventory', exact: true }).waitFor({ timeout: 30_000 });
    await sleep(600);
    // Craft first so the inventory grid actually holds items.
    // (Torch needs coal, which a fresh world has not mined yet.)
    await page.getByRole('tab', { name: 'Crafting' }).click();
    await sleep(600);
    for (const name of ['Craft Planks', 'Craft Planks', 'Craft Stick']) {
      await page.getByRole('button', { name, exact: true }).click();
      await sleep(600);
    }
    await page.getByRole('tab', { name: 'Bag' }).click();
    await sleep(600);
    await dismissToasts(page);
    await takeShot(
      page,
      shotsDir,
      {
        file: '10-inventory.png',
        description: 'Inventory after chopping logs and crafting planks/sticks (survival)',
        viewport: '1280x720 desktop',
      },
      records,
    );
    await page.getByRole('tab', { name: 'Crafting' }).click();
    await sleep(600);
    await dismissToasts(page);
    await page.evaluate(() => {
      const sheet = document.querySelector('.panel--sheet');
      if (sheet) sheet.scrollTop = sheet.scrollHeight;
    });
    await sleep(600);
    await takeShot(
      page,
      shotsDir,
      { file: '11-crafting.png', description: 'Crafting recipe list (survival)', viewport: '1280x720 desktop' },
      records,
    );
    await page.getByRole('button', { name: 'Done' }).click();
    await waitFrames(page, 8);
    await ctx.close();
  }

  // Survival night: hostiles with hearts/hunger HUD.
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();
    await seedStorage(page, seed, 'balanced');
    await enterWorld(page, baseUrl, 'survival');
    const spawnPos = await playerPos(page);
    await pose(page, { ...spawnPos, yaw: 0.7, pitch: -0.12, fly: false });
    await setTime(page, 0.92);
    await page.evaluate(() => {
      const game = window.__voxel;
      if (!game?.player || !game.world) throw new Error('game missing');
      const world = game.world;
      const p = game.player.pos;
      const forward = { x: -Math.sin(game.player.yaw), z: -Math.cos(game.player.yaw) };
      const right = { x: -forward.z, z: forward.x };
      const kinds = ['zombie', 'skeleton'] as const;
      kinds.forEach((kind, i) => {
        const side = (i - 0.5) * 3;
        const x = Math.floor(p.x + forward.x * 6 + right.x * side);
        const z = Math.floor(p.z + forward.z * 6 + right.z * side);
        let y = 12;
        for (let yy = world.sy - 1; yy >= 0; yy--) {
          const id = world.get(x, yy, z);
          if (id !== 0 && id !== 7 && id !== 12 && id !== 18 && id !== 19) {
            y = yy + 1;
            break;
          }
        }
        game.spawnMob(kind, { x: x + 0.5, y: y + 0.1, z: z + 0.5 });
      });
    });
    await waitFrames(page, 16);
    await takeShot(
      page,
      shotsDir,
      {
        file: '12-survival-night.png',
        description: 'Survival at night: zombie and skeleton approach, hearts/hunger HUD',
        viewport: '1280x720 desktop',
      },
      records,
    );
    await ctx.close();
  }

  return records;
}

/**
 * Chop tree-trunk logs through real input: stand in front of the
 * nearest trunk, aim at a log, click break (instant in creative).
 * Used by the inventory/crafting shots and the crafting video.
 * (Survival logs drop by hand — see the harvest rule.)
 */
async function chopLogs(page: Page, want: number): Promise<void> {
  const tree = await page.evaluate(() => {
    const game = window.__voxel;
    if (!game?.player || !game.world) throw new Error('game missing');
    const p = game.player.pos;
    let best: { x: number; y: number; z: number; d: number } | null = null;
    for (let x = 2; x < game.world.sx - 2; x++) {
      for (let z = 2; z < game.world.sz - 2; z++) {
        for (let y = 4; y < game.world.sy - 4; y++) {
          // Trunk base: log with log above and ground below.
          if (game.world.get(x, y, z) !== 6 || game.world.get(x, y + 1, z) !== 6) continue;
          const below = game.world.get(x, y - 1, z);
          if (below === 0 || below === 6 || below === 7) continue;
          const d = Math.hypot(x - p.x, z - p.z);
          if (best === null || d < best.d) best = { x, y, z, d };
          break;
        }
      }
    }
    return best;
  });
  if (tree === null) throw new Error('no tree trunk found for chopping');
  const stand = { x: tree.x + 0.5, y: tree.y, z: tree.z + 3.2 };
  stand.y = await surfaceY(page, Math.floor(stand.x), Math.floor(stand.z));
  const eye = { x: stand.x, y: stand.y + 1.62, z: stand.z };
  await pose(page, {
    ...stand,
    yaw: yawToward(eye, { x: tree.x + 0.5, y: tree.y + 0.5, z: tree.z + 0.5 }),
    pitch: Math.atan2(tree.y + 0.5 - eye.y, 3.2),
    fly: false,
  });
  await lockPointer(page);
  const logAt = async (dy: number): Promise<number> =>
    page.evaluate(
      (args: { x: number; y: number; z: number }) => window.__voxel?.world?.get(args.x, args.y, args.z) ?? -1,
      { x: tree.x, y: tree.y + dy, z: tree.z },
    );
  let chopped = 0;
  for (let i = 0; i < want; i++) {
    // Hold continuously: releasing the button resets crack progress,
    // and survival logs take hardness-many game-seconds (dilated under
    // software rendering), so click-cycles never finish a log.
    const deadline = Date.now() + 120_000;
    await page.mouse.down();
    try {
      while ((await logAt(i)) === 6) {
        if (Date.now() > deadline) throw new Error(`chopping log ${i} timed out`);
        await sleep(500);
      }
    } finally {
      await page.mouse.up();
    }
    await sleep(500);
    chopped++;
    // Re-aim at the next log up the trunk.
    await page.evaluate(() => {
      const game = window.__voxel;
      if (game?.player) game.player.pitch += 0.3;
    });
    await waitFrames(page, 4);
  }
  log(`chopped ${chopped} logs`);
}

/** Dismiss toast notifications so they do not obscure UI screenshots. */
async function dismissToasts(page: Page): Promise<void> {
  const buttons = page.locator('.toast__dismiss');
  for (let i = (await buttons.count()) - 1; i >= 0; i--) {
    await buttons
      .nth(i)
      .click({ force: true })
      .catch(() => undefined);
  }
  await sleep(400);
}

/** Click the canvas to take pointer lock (first click only captures). */
async function lockPointer(page: Page): Promise<void> {
  const viewport = page.viewportSize() ?? { width: 1280, height: 720 };
  await page.mouse.click(viewport.width / 2, viewport.height / 2);
  await sleep(700);
  const locked = await page.evaluate(() => document.pointerLockElement !== null);
  if (!locked) log('pointer lock not held; mouse actions may need the drag-look fallback');
}

/**
 * Open inventory via the E key. Clicking Bag would need exiting
 * pointer lock first, and losing pointer lock opens the pause menu.
 * Opening the overlay pauses the game and releases the lock, so
 * subsequent overlay buttons receive real clicks.
 */
async function openInventory(page: Page): Promise<void> {
  await page.keyboard.press('KeyE');
  await sleep(800);
}

// ---------------------------------------------------------------------------
// Feature videos (CDP screencast frames -> ffmpeg mp4/webm/gif)
// ---------------------------------------------------------------------------

interface ClipSpec {
  /** Base name without extension, e.g. "01-place-break". */
  name: string;
  description: string;
  mode: Mode;
  /** 'auto' speeds up by measured fps (software-render time dilation). */
  speedup: 'auto' | 'none';
  setup(page: Page): Promise<void>;
  act(page: Page): Promise<void>;
}

async function countBlocks(page: Page): Promise<number> {
  return page.evaluate(() => {
    const world = window.__voxel?.world;
    if (!world) throw new Error('world missing');
    let count = 0;
    for (let x = 0; x < world.sx; x++)
      for (let y = 0; y < world.sy; y++) for (let z = 0; z < world.sz; z++) if (world.get(x, y, z) !== 0) count++;
    return count;
  });
}

async function panYaw(page: Page, totalRadians: number, steps: number, stepMs: number): Promise<void> {
  for (let i = 0; i < steps; i++) {
    await page.evaluate((delta: number) => {
      const game = window.__voxel;
      if (game?.player) game.player.yaw += delta;
    }, totalRadians / steps);
    await sleep(stepMs);
  }
}

async function captureClip(
  browser: Browser,
  baseUrl: string,
  seed: number,
  videosDir: string,
  tmpDir: string,
  spec: ClipSpec,
): Promise<ClipRecord> {
  const existingMp4 = join(videosDir, `${spec.name}.mp4`);
  if (resumeExisting) {
    const exists = await stat(existingMp4).then(
      () => true,
      () => false,
    );
    if (exists) {
      const probe = await probeVideo(existingMp4);
      log(`clip ${spec.name}: resuming existing ${probe.durationSeconds.toFixed(1)}s mp4`);
      return {
        file: `videos/${spec.name}.mp4`,
        webm: `videos/${spec.name}.webm`,
        gif: `videos/${spec.name}.gif`,
        description: spec.description,
        durationSeconds: Math.round(probe.durationSeconds * 10) / 10,
        width: probe.width,
        height: probe.height,
        codec: probe.codec,
        bytes: (await stat(existingMp4)).size,
        captureFps: 0,
        speedup: 1,
      };
    }
  }
  const ctx: BrowserContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  await seedStorage(page, seed, 'low');
  await enterWorld(page, baseUrl, spec.mode);
  await spec.setup(page);
  const fpsBefore = (await hud(page)).fps;

  // CDP screencast frames -> ffmpeg. (Playwright recordVideo needs its
  // own ffmpeg download, unavailable in this VM; screencast also lets
  // recording start exactly when the action starts — no trim needed.)
  const frames: { data: Buffer; timestamp: number }[] = [];
  const cdp = await ctx.newCDPSession(page);
  cdp.on('Page.screencastFrame', (event) => {
    frames.push({ data: Buffer.from(event.data, 'base64'), timestamp: event.metadata.timestamp ?? Date.now() / 1000 });
    void cdp.send('Page.screencastFrameAck', { sessionId: event.sessionId }).catch(() => undefined);
  });
  await cdp.send('Page.startScreencast', {
    format: 'jpeg',
    quality: 82,
    maxWidth: 1280,
    maxHeight: 720,
    everyNthFrame: 1,
  });
  await spec.act(page);
  await sleep(600);
  await cdp.send('Page.stopScreencast').catch(() => undefined);
  const fpsAfter = (await hud(page)).fps;
  await ctx.close();
  if (frames.length < 30) throw new Error(`clip ${spec.name}: only ${frames.length} screencast frames`);

  const frameDir = join(tmpDir, spec.name);
  await mkdir(frameDir, { recursive: true });
  const concatLines: string[] = [];
  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    if (frame === undefined) continue;
    const file = `frame-${String(i).padStart(5, '0')}.jpg`;
    await writeFile(join(frameDir, file), frame.data);
    const next = frames[i + 1];
    const duration = next !== undefined ? Math.max(0.02, next.timestamp - frame.timestamp) : 0.25;
    concatLines.push(`file '${file}'`, `duration ${duration.toFixed(3)}`);
  }
  const lastFile = `frame-${String(frames.length - 1).padStart(5, '0')}.jpg`;
  concatLines.push(`file '${lastFile}'`);
  const concatPath = join(frameDir, 'concat.txt');
  await writeFile(concatPath, `${concatLines.join('\n')}\n`);

  // Min, not max: overlay-paused segments report inflated fps, while
  // in-world software rendering is the rate that dilates game time.
  const captureFps = Math.min(fpsBefore > 0 ? fpsBefore : fpsAfter, fpsAfter > 0 ? fpsAfter : fpsBefore);
  // Game dt clamps at 0.05s, so below 20fps game time runs at fps*0.05
  // of real time; speeding up by 20/fps restores approximately
  // real-time motion. Capped so very slow captures stay watchable.
  const speedup =
    spec.speedup === 'none' ? 1 : Math.round(Math.min(6, Math.max(1, 20 / Math.max(captureFps, 1))) * 10) / 10;
  const filter = `setpts=PTS/${speedup},fps=30`;
  const mp4Path = join(videosDir, `${spec.name}.mp4`);
  const webmPath = join(videosDir, `${spec.name}.webm`);
  const gifPath = join(videosDir, `${spec.name}.gif`);
  log(`clip ${spec.name}: ${frames.length} frames fps=${captureFps} speedup=${speedup}x encoding…`);
  const input = ['-f', 'concat', '-safe', '0', '-i', concatPath];
  await run('ffmpeg', [
    '-y',
    ...input,
    '-filter:v',
    `${filter},format=yuv420p`,
    '-an',
    '-c:v',
    'libx264',
    '-crf',
    '20',
    '-preset',
    'medium',
    '-movflags',
    '+faststart',
    mp4Path,
  ]);
  await run('ffmpeg', [
    '-y',
    ...input,
    '-filter:v',
    filter,
    '-an',
    '-c:v',
    'libvpx-vp9',
    '-b:v',
    '0',
    '-crf',
    '34',
    '-deadline',
    'realtime',
    '-cpu-used',
    '4',
    webmPath,
  ]);
  await run('ffmpeg', [
    '-y',
    '-t',
    '8',
    '-i',
    mp4Path,
    '-filter_complex',
    'fps=12,scale=480:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse',
    gifPath,
  ]);
  const probe = await probeVideo(mp4Path);
  if (probe.durationSeconds < 2 || probe.codec !== 'h264')
    throw new Error(`clip ${spec.name} probe failed: ${JSON.stringify(probe)}`);
  const bytes = (await stat(mp4Path)).size;
  log(`clip ${spec.name}.mp4 ${probe.durationSeconds.toFixed(1)}s ${probe.width}x${probe.height} ${bytes}B`);
  return {
    file: `videos/${spec.name}.mp4`,
    webm: `videos/${spec.name}.webm`,
    gif: `videos/${spec.name}.gif`,
    description: spec.description,
    durationSeconds: Math.round(probe.durationSeconds * 10) / 10,
    width: probe.width,
    height: probe.height,
    codec: probe.codec,
    bytes,
    captureFps,
    speedup,
  };
}

function clipSpecs(): ClipSpec[] {
  return [
    {
      name: '01-place-break',
      description: 'Creative: walk, break blocks, place planks/brick/glass, look around',
      mode: 'creative',
      speedup: 'auto',
      setup: async (page) => {
        const spawnPos = await playerPos(page);
        await setTime(page, 0.42);
        await pose(page, { ...spawnPos, yaw: 0.7, pitch: -0.18, fly: false });
      },
      act: async (page) => {
        const before = await countBlocks(page);
        await lockPointer(page);
        await page.keyboard.down('KeyW');
        await sleep(3000);
        await page.keyboard.up('KeyW');
        await panYaw(page, 0.7, 10, 160);
        // Aim down and break two blocks.
        await page.evaluate(() => {
          const game = window.__voxel;
          if (game?.player) game.player.pitch = -0.85;
        });
        await waitFrames(page, 6);
        for (let i = 0; i < 2; i++) {
          await page.mouse.down();
          await sleep(450);
          await page.mouse.up();
          await sleep(500);
          await panYaw(page, 0.35, 4, 140);
        }
        const afterBreaks = await countBlocks(page);
        // Place planks, brick, glass from the hotbar (Digit keys).
        for (const key of ['Digit4', 'Digit8', 'Digit7', 'Digit4']) {
          await page.keyboard.press(key);
          await sleep(400);
          await page.mouse.down({ button: 'right' });
          await sleep(500);
          await page.mouse.up({ button: 'right' });
          await sleep(500);
          await panYaw(page, 0.3, 4, 140);
        }
        await page.evaluate(() => {
          const game = window.__voxel;
          if (game?.player) game.player.pitch = -0.25;
        });
        await page.keyboard.down('KeyS');
        await sleep(2500);
        await page.keyboard.up('KeyS');
        await panYaw(page, -0.8, 12, 160);
        const after = await countBlocks(page);
        // Net count can coincidentally return to the start (break 4,
        // place 4), so assert on the dip and recovery instead.
        if (afterBreaks >= before || after <= afterBreaks)
          throw new Error(`place/break clip edits not verified (${before} -> ${afterBreaks} -> ${after})`);
        log(`place/break world blocks ${before} -> ${afterBreaks} -> ${after}`);
      },
    },
    {
      name: '02-crafting',
      description: 'Survival: chop logs, open inventory, craft planks/sticks, place a plank',
      mode: 'survival',
      speedup: 'auto',
      setup: async (page) => {
        await setTime(page, 0.42);
      },
      act: async (page) => {
        await chopLogs(page, 2);
        await openInventory(page);
        await page.getByRole('heading', { name: 'Inventory', exact: true }).waitFor({ timeout: 30_000 });
        await sleep(1500);
        await page.getByRole('tab', { name: 'Crafting' }).click();
        await sleep(1500);
        await page.getByRole('button', { name: 'Craft Planks', exact: true }).click();
        await sleep(1500);
        await page.getByRole('button', { name: 'Craft Planks', exact: true }).click();
        await sleep(1500);
        await page.getByRole('button', { name: 'Craft Stick', exact: true }).click();
        await sleep(1500);
        // Assign planks to hotbar slot 3 so they can be placed below.
        await page.getByRole('tab', { name: 'Bag' }).click();
        await sleep(1000);
        await page.getByRole('button', { name: /^Bag slot \d+: Planks/ }).click();
        await sleep(1000);
        await page.getByRole('button', { name: /^Hotbar slot 3:/ }).click();
        await sleep(1000);
        const inventory = (await hud(page)).inventory;
        const sticks = inventory.reduce((sum, s) => sum + (s?.itemId === 'stick' ? s.count : 0), 0);
        if (sticks === 0) throw new Error('crafting clip produced no sticks');
        await page.getByRole('button', { name: 'Done' }).click();
        await waitFrames(page, 8);
        await lockPointer(page);
        await page.keyboard.press('Digit3'); // planks slot (assigned above)
        await page.evaluate(() => {
          const game = window.__voxel;
          if (game?.player) game.player.pitch = -0.8;
        });
        await waitFrames(page, 6);
        await page.mouse.down({ button: 'right' });
        await sleep(600);
        await page.mouse.up({ button: 'right' });
        await sleep(1200);
        await panYaw(page, 0.6, 10, 160);
      },
    },
    {
      name: '03-survival-mobs',
      description: 'Survival at night: zombie and skeleton approach, player retreats and fights back',
      mode: 'survival',
      speedup: 'auto',
      setup: async (page) => {
        const spawnPos = await playerPos(page);
        await pose(page, { ...spawnPos, yaw: 0.7, pitch: -0.1, fly: false });
        await setTime(page, 0.9);
      },
      act: async (page) => {
        await page.evaluate(() => {
          const game = window.__voxel;
          if (!game?.player || !game.world) throw new Error('game missing');
          const world = game.world;
          const p = game.player.pos;
          const forward = { x: -Math.sin(game.player.yaw), z: -Math.cos(game.player.yaw) };
          const right = { x: -forward.z, z: forward.x };
          const kinds = ['zombie', 'skeleton', 'zombie'] as const;
          kinds.forEach((kind, i) => {
            const side = (i - 1) * 3;
            const x = Math.floor(p.x + forward.x * 8 + right.x * side);
            const z = Math.floor(p.z + forward.z * 8 + right.z * side);
            let y = 12;
            for (let yy = world.sy - 1; yy >= 0; yy--) {
              const id = world.get(x, yy, z);
              if (id !== 0 && id !== 7 && id !== 12 && id !== 18 && id !== 19) {
                y = yy + 1;
                break;
              }
            }
            game.spawnMob(kind, { x: x + 0.5, y: y + 0.1, z: z + 0.5 });
          });
        });
        const mobs = await page.evaluate(() => window.__voxel?.mobCount ?? 0);
        if (mobs < 3) throw new Error(`survival-mobs clip: only ${mobs} mobs spawned`);
        await lockPointer(page);
        // Retreat, strafe and swing at the approaching hostiles.
        for (let round = 0; round < 4; round++) {
          await page.keyboard.down('KeyS');
          await sleep(2200);
          await page.keyboard.up('KeyS');
          await page.keyboard.down(round % 2 === 0 ? 'KeyA' : 'KeyD');
          await sleep(1200);
          await page.keyboard.up(round % 2 === 0 ? 'KeyA' : 'KeyD');
          for (let swing = 0; swing < 3; swing++) {
            await page.mouse.down();
            await sleep(350);
            await page.mouse.up();
            await sleep(450);
          }
        }
        const health = (await hud(page)).health;
        log(`survival-mobs clip ended with health=${health}`);
      },
    },
    {
      name: '04-day-night-timelapse',
      description: 'Full day-night cycle timelapse from a flying camera (time stepped via staging hook)',
      mode: 'creative',
      speedup: 'auto',
      setup: async (page) => {
        const spawnPos = await playerPos(page);
        const scenic = { x: spawnPos.x - 10, y: spawnPos.y + 9, z: spawnPos.z + 10 };
        await pose(page, {
          ...scenic,
          yaw: yawToward(scenic, { x: spawnPos.x + 4, y: spawnPos.y, z: spawnPos.z - 4 }),
          pitch: -0.22,
          fly: true,
        });
        await setTime(page, 0.32);
      },
      act: async (page) => {
        const steps = 72;
        for (let i = 0; i <= steps; i++) {
          const t = 0.32 + i / steps;
          await page.evaluate((time: number) => {
            const game = window.__voxel;
            game?.setTimeOfDay(time);
            if (game?.player) game.player.yaw += 0.012;
          }, t);
          await sleep(240);
        }
        await sleep(800);
      },
    },
  ];
}

// ---------------------------------------------------------------------------
// Manifest + README + main
// ---------------------------------------------------------------------------

async function gitInfo(): Promise<{ commit: string; dirty: boolean }> {
  const commit = (await run('git', ['rev-parse', 'HEAD'])).trim();
  const status = await run('git', ['status', '--porcelain', '--', '.', ':(exclude)release-assets']);
  return { commit, dirty: status.trim().length > 0 };
}

function renderReadme(manifest: Record<string, unknown>, shots: ShotRecord[], clips: ClipRecord[]): string {
  const shotRows = shots
    .map((s) => `| \`screenshots/${s.file}\` | ${s.description} | ${s.width}×${s.height} |`)
    .join('\n');
  const clipRows = clips
    .map(
      (c) =>
        `| \`${c.file}\` (+ .webm/.gif) | ${c.description} | ${c.durationSeconds}s, ${c.width}×${c.height} ${c.codec}, ${c.speedup}× speedup |`,
    )
    .join('\n');
  return `# Voxel Sandbox ${String(manifest['version'])} — release media

Actual gameplay footage (no AI-generated imagery): the production build
served by \`vite preview\`, driven in headless Chromium by
\`scripts/capture-media.ts\`. See \`manifest.json\` for full provenance.

- Version: ${String(manifest['version'])}
- Commit: ${String(manifest['commit'])}${manifest['dirtyWorkingTree'] === true ? ' (dirty working tree at capture)' : ''}
- Captured: ${String(manifest['capturedAt'])}
- Backend: WebGL2 fallback (\`?webgl\` forced; headless WebGPU renders a
  black canvas under SwiftShader in VMs). Same renderer/materials as the
  WebGPU path; software rendering, so feature videos are sped up by the
  per-clip factor below to approximate real-time motion.
- World: seed ${String(manifest['seed'])}, ${WORLD_SIZE}×${WORLD_SIZE} normal preset,
  creative + survival worlds seeded via the shell's localStorage index.
- Staging disclosure: time of day, mob placement and camera position are
  set through additive debug hooks (\`window.__voxel\`); walking, breaking,
  placing, gathering, crafting and fighting are real input through the
  game's keyboard/mouse/HUD paths.
- Recapture: \`${String(manifest['captureCommand'])}\`

## Screenshots

| File | Description | Size |
| --- | --- | --- |
${shotRows}

## Feature videos

| File | Description | Duration / format |
| --- | --- | --- |
${clipRows}

Media binaries are not committed to git (see docs/RELEASING.md); this
manifest and README are. Attach the media files to the GitHub Release.
`;
}

async function copyTree(from: string, to: string): Promise<void> {
  await mkdir(to, { recursive: true });
  for (const entry of await readdir(from, { withFileTypes: true })) {
    const src = join(from, entry.name);
    const dst = join(to, entry.name);
    if (entry.isDirectory()) await copyTree(src, dst);
    else await copyFile(src, dst);
  }
}

async function main(): Promise<void> {
  const options = await parseOptions();
  resumeExisting = options.resume;
  const shotsDir = join(options.outDir, 'screenshots');
  const videosDir = join(options.outDir, 'videos');
  const tmpDir = join(options.outDir, '.raw-video');
  await mkdir(shotsDir, { recursive: true });
  await mkdir(videosDir, { recursive: true });
  await mkdir(tmpDir, { recursive: true });

  if (!options.skipBuild) {
    log('building production bundle…');
    await run('bun', ['run', 'build']);
  }
  const { server, baseUrl } = await startPreview();
  log(`serving ${baseUrl} (version ${options.version}, seed ${options.seed})`);
  const browser = await launchBrowser();
  let shots: ShotRecord[] = [];
  let clips: ClipRecord[] = [];
  try {
    if (options.only !== 'videos') shots = await captureScreenshots(browser, baseUrl, options.seed, shotsDir);
    if (options.only !== 'shots') {
      for (const spec of clipSpecs()) {
        clips.push(await captureClip(browser, baseUrl, options.seed, videosDir, tmpDir, spec));
      }
    }
  } finally {
    await browser.close();
    server.kill('SIGTERM');
  }

  // --only runs merge with the previous manifest so shots and clips
  // captured in separate passes both stay listed.
  if (options.only !== 'all') {
    try {
      const previous = JSON.parse(await readFile(join(options.outDir, 'manifest.json'), 'utf8')) as {
        screenshots?: (ShotRecord & { file: string })[];
        videos?: ClipRecord[];
      };
      if (shots.length === 0 && previous.screenshots !== undefined)
        shots = previous.screenshots.map((s) => ({ ...s, file: s.file.replace(/^screenshots\//, '') }));
      if (clips.length === 0 && previous.videos !== undefined) clips = previous.videos;
      else if (previous.videos !== undefined) {
        const prevByFile = new Map(previous.videos.map((c) => [c.file, c]));
        clips = clips.map((c) => (c.captureFps === 0 ? (prevByFile.get(c.file) ?? c) : c));
      }
    } catch {
      // No previous manifest; this pass is the whole record.
    }
  }

  const { commit, dirty } = await gitInfo();
  const manifest: Record<string, unknown> = {
    game: 'Voxel Sandbox',
    version: options.version,
    commit,
    dirtyWorkingTree: dirty,
    capturedAt: new Date().toISOString(),
    captureCommand: `bun run media:capture -- --version ${options.version} --seed ${options.seed}`,
    backend:
      'webgl (forced via ?webgl; headless WebGPU is a black canvas under SwiftShader in VMs — same renderer/materials, software rendering)',
    seed: options.seed,
    world: { name: WORLD_NAME, size: WORLD_SIZE, preset: 'normal', modes: ['creative', 'survival'] },
    staging:
      'Time of day, mob placement and camera position staged via window.__voxel hooks; gameplay actions driven through real keyboard/mouse/HUD input. Feature videos sped up per-clip to offset software-render time dilation.',
    screenshots: shots.map((s) => ({ ...s, file: `screenshots/${s.file}` })),
    videos: clips,
  };
  await writeFile(join(options.outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  await writeFile(join(options.outDir, 'README.md'), renderReadme(manifest, shots, clips));
  log(`manifest + README written to ${options.outDir}`);

  if (options.copyDir !== null) {
    // Copy deliverables only (not the raw Playwright webm staging dir).
    await mkdir(options.copyDir, { recursive: true });
    await copyTree(shotsDir, join(options.copyDir, 'screenshots'));
    await copyTree(videosDir, join(options.copyDir, 'videos'));
    await copyFile(join(options.outDir, 'manifest.json'), join(options.copyDir, 'manifest.json'));
    await copyFile(join(options.outDir, 'README.md'), join(options.copyDir, 'README.md'));
    log(`deliverables copied to ${options.copyDir}`);
  }
  log(`done: ${shots.length} screenshots, ${clips.length} clips`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
