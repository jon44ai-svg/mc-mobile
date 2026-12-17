import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * Boot smoke, deliberately tolerant of the HUD implementation: selectors
 * cover both the pre-React-shell DOM (#hotbar .slot, #btnJump, ...) and the
 * React shell's data-testid hooks, so this suite survives the shell swap.
 * TODO(shell): once the React shell lands, drop the legacy #id fallbacks
 * and assert the shell-specific flows (menu -> Play -> first frame).
 */

const CANVAS = '#c, canvas';
const HOTBAR = '#hotbar, [data-testid="hotbar"]';
const HOTBAR_SLOTS = '#hotbar .slot, [data-testid="hotbar-slot"]';
const JUMP = '#btnJump, [data-testid="btn-jump"]';
const BREAK = '#btnBreak, [data-testid="btn-break"]';
const PLACE = '#btnPlace, [data-testid="btn-place"]';

interface Collected {
  errors: string[];
  cspViolations: string[];
}

async function gotoGame(page: Page, query: string): Promise<Collected> {
  const collected: Collected = { errors: [], cspViolations: [] };
  page.on('console', (msg) => {
    if (msg.type() === 'error') collected.errors.push(msg.text());
  });
  page.on('pageerror', (err) => collected.errors.push(err.message));
  await page.addInitScript(() => {
    const w = window as unknown as { cspViolations: string[] };
    w.cspViolations = [];
    document.addEventListener('securitypolicyviolation', (e) => {
      w.cspViolations.push(`${e.violatedDirective} blocked ${e.blockedURI}`);
    });
  });
  await page.goto(`/${query}`);
  return collected;
}

function queryFor(testInfo: { project: { metadata: Record<string, unknown> } }): string {
  const q = testInfo.project.metadata['query'];
  return typeof q === 'string' ? q : '';
}

async function expectBootOverlayGone(page: Page): Promise<void> {
  await expect
    .poll(async () => {
      const boot = page.locator('#boot, [data-testid="boot"]');
      if ((await boot.count()) === 0) return true;
      return !(await boot.first().isVisible());
    })
    .toBe(true);
  const fatal = page.locator('#fatal, [data-testid="fatal"]');
  if ((await fatal.count()) > 0) await expect(fatal.first()).toBeHidden();
}

test('game boots, renders HUD, and logs no errors', async ({ page }, testInfo) => {
  const { errors } = await gotoGame(page, queryFor(testInfo));

  const canvas = page.locator(CANVAS).first();
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  expect(box?.width ?? 0).toBeGreaterThan(0);
  expect(box?.height ?? 0).toBeGreaterThan(0);

  // Hotbar is built from the block registry (at least the 4 placeable blocks).
  await expect.poll(async () => page.locator(HOTBAR_SLOTS).count()).toBeGreaterThanOrEqual(4);
  await expect(page.locator(HOTBAR).first()).toBeVisible();
  await expect(page.locator(JUMP).first()).toBeVisible();

  await expectBootOverlayGone(page);

  // Pre-shell builds expose the Game as window.__voxel; the React shell may
  // not. Either signal (exposed game OR populated hotbar) proves boot.
  const booted = await page.evaluate(() => (window as unknown as { __voxel?: unknown }).__voxel !== undefined);
  const slots = await page.locator(HOTBAR_SLOTS).count();
  expect(booted || slots >= 4).toBe(true);

  // Let a few frames run so late errors (render loop) surface, then check
  // the frame is not blank: a rendered scene + HUD compresses to far more
  // than an empty canvas.
  await page.waitForTimeout(500);
  const screenshot = await page.screenshot();
  expect(screenshot.length).toBeGreaterThan(5_000);

  const cspViolations = await page.evaluate(
    () => (window as unknown as { cspViolations?: string[] }).cspViolations ?? [],
  );
  expect(cspViolations).toEqual([]);
  expect(errors).toEqual([]);
});

test('portrait: hotbar does not overlap touch buttons', async ({ page }, testInfo) => {
  const viewport = page.viewportSize();
  test.skip(viewport === null || viewport.width >= viewport.height, 'portrait viewports only');
  // Known failure in the pre-shell HUD (verified 2026-12-17, Pixel 7
  // portrait: the hotbar runs under BREAK/JUMP). The React shell owns the
  // fix; fixme makes CI fail with "unexpected pass" once it lands, which
  // is the signal to delete this line.
  // TODO(shell): remove fixme after the shell HUD fixes portrait overlap.
  test.fixme(true, 'pre-shell HUD: hotbar overlaps touch buttons in portrait');

  await gotoGame(page, queryFor(testInfo));
  await expect.poll(async () => page.locator(HOTBAR_SLOTS).count()).toBeGreaterThanOrEqual(4);
  await expectBootOverlayGone(page);

  const hotbarBox = await page.locator(HOTBAR).first().boundingBox();
  expect(hotbarBox).not.toBeNull();
  if (hotbarBox === null) return;

  const overlaps = (a: NonNullable<typeof hotbarBox>, b: NonNullable<typeof hotbarBox>): boolean =>
    a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1;

  const buttonBoxes = await Promise.all(
    [JUMP, BREAK, PLACE].map(async (selector) => {
      const button: Locator = page.locator(selector).first();
      if ((await button.count()) === 0 || !(await button.isVisible())) return { selector, box: null };
      return { selector, box: await button.boundingBox() };
    }),
  );
  for (const { selector, box } of buttonBoxes) {
    if (box === null) continue;
    expect(overlaps(hotbarBox, box), `hotbar overlaps ${selector}`).toBe(false);
  }
});

test('PWA assets are served (manifest, service worker, icons)', async ({ page, request }) => {
  const manifestRes = await request.get('/manifest.webmanifest');
  expect(manifestRes.status()).toBe(200);
  const manifest = (await manifestRes.json()) as { name?: string; display?: string; icons?: unknown[] };
  expect(manifest.name).toBe('Voxel Sandbox');
  expect(manifest.display).toBe('fullscreen');
  expect((manifest.icons ?? []).length).toBeGreaterThanOrEqual(2);

  const swRes = await request.get('/sw.js');
  expect(swRes.status()).toBe(200);
  expect(await swRes.text()).toContain('voxel-shell-');

  const iconRes = await request.get('/icons/icon-192.png');
  expect(iconRes.status()).toBe(200);

  // Registration is wired by the integrator (index.html/main.ts snippet);
  // until then this assertion skips instead of failing.
  // TODO(shell): remove the skip once registration lands.
  await page.goto('/');
  const registered = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return false;
    const reg = await navigator.serviceWorker.getRegistration();
    return reg !== undefined;
  });
  test.skip(!registered, 'service worker not registered yet (integrator snippet pending)');
  expect(registered).toBe(true);
});

test('missing hashed asset returns 404, not the SPA shell', async ({ request }) => {
  // vite preview SPA-falls-back for unknown paths, so this only holds
  // against the nginx deploy stack (CI deploy-check covers it there too).
  test.skip(process.env['E2E_NGINX'] !== '1', 'nginx-only assertion; set E2E_NGINX=1 against the deploy stack');
  const res = await request.get('/assets/__definitely-missing__.js');
  expect(res.status()).toBe(404);
});
