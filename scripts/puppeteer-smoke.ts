/**
 * Puppeteer smoke check (companion to the Playwright e2e suite): builds are
 * served by `vite preview`, the page must boot the game with no console/page
 * errors, and a screenshot must contain a real rendered scene (size + byte
 * diversity check, so a blank/black canvas fails).
 *
 * Run via `bun run smoke:puppeteer` (expects dist/ to exist; the script
 * starts and stops its own preview server on port 4174).
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { launch } from 'puppeteer';

const PORT = 4174;
const URL = `http://127.0.0.1:${PORT}/`;
const SCREENSHOT_DIR = join(process.cwd(), 'test-results');
const SCREENSHOT_PATH = join(SCREENSHOT_DIR, 'puppeteer-smoke.png');

function fail(message: string): never {
  throw new Error(`puppeteer-smoke: ${message}`);
}

async function waitForServer(server: ChildProcess): Promise<void> {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null)
      fail(`preview server exited early (code ${server.exitCode}) - did you run \`bun run build\` first?`);
    try {
      const res = await fetch(URL);
      if (res.ok) return;
    } catch {
      // Server not up yet; keep polling.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  fail(`preview server did not answer at ${URL} within 30s`);
}

async function main(): Promise<void> {
  // Spawn Vite directly (not via `bun run`) so SIGTERM cleanup is quiet.
  const viteBin = join(process.cwd(), 'node_modules', '.bin', 'vite');
  const server = spawn(viteBin, ['preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
    stdio: 'inherit',
  });
  try {
    await waitForServer(server);

    const browser = await launch({
      headless: true,
      args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    });
    try {
      const page = await browser.newPage();
      await page.setViewport({ width: 412, height: 915, isMobile: true, hasTouch: true });

      const errors: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(msg.text());
      });
      page.on('pageerror', (err) => errors.push(err instanceof Error ? err.message : String(err)));

      await page.goto(`${URL}?webgl`, { waitUntil: 'load', timeout: 30_000 });
      // Title -> Play -> Create & play -> in-game HUD.
      await page.waitForFunction(() => document.body.textContent?.includes('Voxel Sandbox'), { timeout: 10_000 });
      await page.evaluate(() => {
        const link = Array.from(document.querySelectorAll('a')).find((a) => a.textContent?.trim() === 'Play');
        link?.click();
      });
      await page.waitForFunction(() => document.body.textContent?.includes('Create & play'), { timeout: 10_000 });
      await page.evaluate(() => {
        const btn = Array.from(document.querySelectorAll('button')).find((b) =>
          b.textContent?.includes('Create & play'),
        );
        btn?.click();
      });
      await page.waitForSelector('#c', { visible: true, timeout: 15_000 });
      await page.waitForSelector('.hotbar__slot', { visible: true, timeout: 15_000 });
      await page.waitForFunction(() => window.__voxel !== undefined, { timeout: 15_000 });

      const state = await page.evaluate(() => ({
        booted: window.__voxel !== undefined,
        slots: document.querySelectorAll('.hotbar__slot').length,
        fatalHidden: document.getElementById('fatal')?.hidden ?? true,
      }));
      if (!state.booted && state.slots < 4) fail('game did not boot (no window.__voxel, hotbar not populated)');
      if (state.slots < 4) fail(`expected at least 4 hotbar slots, found ${state.slots}`);
      if (!state.fatalHidden) fail('#fatal overlay is visible');

      // Let a few frames render before capturing.
      await new Promise((resolve) => setTimeout(resolve, 500));

      const screenshot = await page.screenshot({ type: 'png' });
      await mkdir(SCREENSHOT_DIR, { recursive: true });
      await writeFile(SCREENSHOT_PATH, screenshot);

      // A rendered voxel scene + HUD compresses to far more than a blank
      // frame and uses many distinct byte values; a black canvas does not.
      const distinctBytes = new Set(screenshot).size;
      if (screenshot.length < 10_000)
        fail(`screenshot suspiciously small (${screenshot.length} bytes) - blank render?`);
      if (distinctBytes < 100) fail(`screenshot has only ${distinctBytes} distinct byte values - blank render?`);

      if (errors.length > 0) fail(`console/page errors:\n${errors.join('\n')}`);

      console.log(
        `puppeteer-smoke: OK (booted, ${state.slots} hotbar slots, screenshot ${screenshot.length} bytes, ${distinctBytes} distinct byte values -> ${SCREENSHOT_PATH})`,
      );
    } finally {
      await browser.close();
    }
  } finally {
    server.kill('SIGTERM');
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
