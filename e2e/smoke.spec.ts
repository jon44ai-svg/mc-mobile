import { expect, test, type Page } from '@playwright/test';

/**
 * Shell + game smoke: title -> worlds -> create -> in-game HUD, on both
 * renderer backends (project metadata carries ?webgl / WebGPU flags).
 */

interface Collected {
  errors: string[];
  cspViolations: string[];
}

async function gotoTitle(page: Page, query: string): Promise<Collected> {
  const collected: Collected = { errors: [], cspViolations: [] };
  page.on('console', (msg) => {
    // Headless SwiftShader/Vulkan teardown noise from the WebGPU backend;
    // not an app error (game boots and renders). Everything else fails.
    if (msg.type() === 'error' && !msg.text().includes('Instance dropped in popErrorScope'))
      collected.errors.push(msg.text());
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
  await expect(page.getByRole('heading', { name: 'Voxel Sandbox' })).toBeVisible();
  return collected;
}

async function createAndEnterWorld(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Play', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Worlds', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Create & play/ }).click();
  await expect(page.locator('#c')).toBeVisible();
  await expect.poll(async () => page.locator('.hotbar__slot').count()).toBe(9);
  await expect.poll(async () => page.evaluate(() => window.__voxel !== undefined)).toBe(true);
  // Loading overlay clears once the game starts.
  await expect(page.getByText('Generating world…')).toHaveCount(0);
}

function queryFor(testInfo: { project: { metadata: Record<string, unknown> } }): string {
  const q = testInfo.project.metadata['query'];
  return typeof q === 'string' ? q : '';
}

test('title -> create world -> game boots with HUD and no errors', async ({ page }, testInfo) => {
  const { errors } = await gotoTitle(page, queryFor(testInfo));
  await createAndEnterWorld(page);

  const canvas = page.locator('#c');
  const box = await canvas.boundingBox();
  expect(box?.width ?? 0).toBeGreaterThan(0);
  expect(box?.height ?? 0).toBeGreaterThan(0);
  await expect(page.locator('.hotbar')).toBeVisible();
  await expect(page.locator('#fatal')).toBeHidden();
  // The debug HUD reports the real backend; a silent fallback fails here.
  const expectedBackend = testInfo.project.metadata['backend'];
  if (typeof expectedBackend === 'string') {
    await expect.poll(async () => page.evaluate(() => window.__voxel?.hud.backend)).toBe(expectedBackend);
  }

  await page.waitForTimeout(800);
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
  await gotoTitle(page, queryFor(testInfo));
  await createAndEnterWorld(page);

  const hotbarBox = await page.locator('.hotbar').boundingBox();
  expect(hotbarBox).not.toBeNull();
  if (hotbarBox === null) return;
  const overlaps = (a: NonNullable<typeof hotbarBox>, b: NonNullable<typeof hotbarBox>): boolean =>
    a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1;

  const buttonBoxes = await Promise.all(
    ['#btnJump', '#btnBreak', '#btnPlace'].map(async (selector) => {
      const button = page.locator(selector);
      if ((await button.count()) === 0 || !(await button.isVisible())) return { selector, box: null };
      return { selector, box: await button.boundingBox() };
    }),
  );
  for (const { selector, box } of buttonBoxes) {
    if (box === null) continue;
    expect(overlaps(hotbarBox, box), `hotbar overlaps ${selector}`).toBe(false);
  }
});

test('pause, inventory and settings overlays open', async ({ page }, testInfo) => {
  await gotoTitle(page, queryFor(testInfo));
  await createAndEnterWorld(page);
  await page.getByRole('button', { name: 'Inventory and crafting' }).click();
  await expect(page.getByRole('heading', { name: 'Inventory', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Pause game' }).click();
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(page.getByRole('heading', { name: 'Paused' })).toHaveCount(0);
});

test('world persists across reload (continue)', async ({ page }, testInfo) => {
  await gotoTitle(page, queryFor(testInfo));
  await createAndEnterWorld(page);
  await page.waitForTimeout(600); // autosave on start
  await page.reload();
  await page.goto('/#/');
  await expect(page.getByRole('link', { name: /Continue/ })).toBeVisible();
});

test('PWA assets are served and service worker registers', async ({ page, request }) => {
  const manifestRes = await request.get('/manifest.webmanifest');
  expect(manifestRes.status()).toBe(200);
  const manifest = (await manifestRes.json()) as { name?: string; display?: string; icons?: unknown[] };
  expect(manifest.name).toBe('Voxel Sandbox');
  expect((manifest.icons ?? []).length).toBeGreaterThanOrEqual(2);
  const swRes = await request.get('/sw.js');
  expect(swRes.status()).toBe(200);
  expect(await swRes.text()).toContain('voxel-shell-');
  const iconRes = await request.get('/icons/icon-192.png');
  expect(iconRes.status()).toBe(200);
  const iconPaths = [
    '/icons/icon-512.png',
    '/icons/maskable-512.png',
    '/icons/apple-touch-icon.png',
    '/icons/favicon-64.png',
    '/icons/logo-512.png',
  ];
  const iconStatuses = await Promise.all(iconPaths.map(async (path) => (await request.get(path)).status()));
  expect(iconStatuses).toEqual(iconPaths.map(() => 200));

  await page.goto('/');
  await expect
    .poll(async () =>
      page.evaluate(async () => {
        if (!('serviceWorker' in navigator)) return false;
        const reg = await navigator.serviceWorker.getRegistration();
        return reg !== undefined;
      }),
    )
    .toBe(true);
});

test('missing hashed asset returns 404, not the SPA shell', async ({ request }) => {
  test.skip(process.env['E2E_NGINX'] !== '1', 'nginx-only assertion; set E2E_NGINX=1 against the deploy stack');
  const res = await request.get('/assets/__definitely-missing__.js');
  expect(res.status()).toBe(404);
});

test('inventory: creative palette assign, tap-move split, drag', async ({ page }, testInfo) => {
  await gotoTitle(page, queryFor(testInfo));
  await createAndEnterWorld(page);
  await page.getByRole('button', { name: 'Inventory and crafting' }).click();
  await expect(page.getByRole('heading', { name: 'Inventory', exact: true })).toBeVisible();

  // Creative palette: search, pick up, assign to hotbar slot 1.
  await page.getByRole('tab', { name: 'All items' }).click();
  await page.getByLabel('Search items').fill('diamond pickaxe');
  await page.getByRole('button', { name: /Pick up Diamond Pickaxe/ }).click();
  await page.getByRole('button', { name: /^Hotbar slot 1:/ }).click();
  await expect(page.getByRole('button', { name: /^Hotbar slot 1: Diamond Pickaxe/ })).toBeVisible();

  // Palette -> bag stack, then tap-to-move with Half split.
  await page.getByLabel('Search items').fill('dirt');
  await page.getByRole('button', { name: /^Pick up Dirt\./ }).click();
  await page.getByRole('tab', { name: 'Bag' }).click();
  await page.getByRole('button', { name: 'Bag slot 1: Empty slot' }).click();
  await expect(page.getByRole('button', { name: 'Bag slot 1: Dirt, 64' })).toBeVisible();
  await page.getByRole('button', { name: 'Bag slot 1: Dirt, 64' }).click();
  await page.getByRole('button', { name: 'Half', exact: true }).click();
  await page.getByRole('button', { name: 'Bag slot 2: Empty slot' }).click();
  await expect(page.getByRole('button', { name: 'Bag slot 1: Dirt, 32' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Bag slot 2: Dirt, 32' })).toBeVisible();

  // Drag slot 2 onto slot 3 (pointer events).
  const from = await page.getByRole('button', { name: 'Bag slot 2: Dirt, 32' }).boundingBox();
  const to = await page.getByRole('button', { name: 'Bag slot 3: Empty slot' }).boundingBox();
  expect(from).not.toBeNull();
  expect(to).not.toBeNull();
  if (from && to) {
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
    await page.mouse.up();
  }
  await expect(page.getByRole('button', { name: 'Bag slot 3: Dirt, 32' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Bag slot 2: Empty slot' })).toBeVisible();

  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('heading', { name: 'Inventory', exact: true })).toHaveCount(0);
});
