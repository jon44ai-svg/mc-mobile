import { expect, test, type Page } from '@playwright/test';

/**
 * Regression e2e for Jo's "placing blocks doesn't work" report.
 * Scripted place attempts must actually change the world on every path:
 * desktop RMB (including the pointer-lock capture click), touch tap
 * (look zone and joystick zone), HUD PLACE button after hotbar selection,
 * and survival (blocked with feedback at 0 stock, then break -> collect ->
 * place with inventory decrement). Break must keep working throughout.
 */

function queryFor(testInfo: { project: { metadata: Record<string, unknown> } }): string {
  const q = testInfo.project.metadata['query'];
  const base = typeof q === 'string' ? q : '';
  // Prod builds only expose window.__voxel with the explicit opt-in.
  return `${base}${base.includes('?') ? '&' : '?'}voxel-debug=1`;
}

async function enterWorld(page: Page, query: string, mode: 'creative' | 'survival'): Promise<void> {
  // Headless SwiftShader frames take seconds at full device resolution;
  // shrink the render target so gameplay frames actually run in the test.
  const viewport = page.viewportSize() ?? { width: 800, height: 500 };
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setDeviceMetricsOverride', {
    width: Math.min(viewport.width, 480),
    height: Math.min(viewport.height, 360),
    deviceScaleFactor: 1,
    mobile: viewport.width < viewport.height,
  });
  await page.goto(`/${query}`);
  await expect(page.getByRole('heading', { name: 'Voxel Sandbox' })).toBeVisible();
  await page.getByRole('link', { name: 'Play', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Worlds', exact: true })).toBeVisible();
  await page.getByLabel('World seed').fill('1337');
  if (mode === 'survival') await page.getByRole('button', { name: /Survival/ }).click();
  await page.getByRole('button', { name: /Create & play/ }).click();
  await expect(page.locator('#c')).toBeVisible();
  await expect.poll(async () => page.evaluate(() => window.__voxel !== undefined), { timeout: 30_000 }).toBe(true);
  await expect(page.getByText('Generating world…')).toHaveCount(0, { timeout: 30_000 });
  // Aim steeply down at the ground; placement aim derives from yaw/pitch
  // directly, so no frame needs to run before the first attempt.
  await page.evaluate(() => {
    if (window.__voxel?.player) window.__voxel.player.pitch = -0.9;
  });
}

async function nonAir(page: Page): Promise<number> {
  return page.evaluate(() => {
    const world = window.__voxel?.world;
    if (!world) return -1;
    let count = 0;
    for (let x = 0; x < world.sx; x++)
      for (let y = 0; y < world.sy; y++) for (let z = 0; z < world.sz; z++) if (world.get(x, y, z) !== 0) count++;
    return count;
  });
}

async function syntheticTap(page: Page, x: number, y: number, identifier: number): Promise<void> {
  await page.evaluate(
    (tap) => {
      const layer = document.getElementById('touchLayer');
      if (!layer) throw new Error('no touch layer');
      const make = (type: string): TouchEvent =>
        new TouchEvent(type, {
          bubbles: true,
          cancelable: true,
          touches:
            type === 'touchend'
              ? []
              : [new Touch({ identifier: tap.identifier, target: layer, clientX: tap.x, clientY: tap.y })],
          changedTouches: [new Touch({ identifier: tap.identifier, target: layer, clientX: tap.x, clientY: tap.y })],
        });
      layer.dispatchEvent(make('touchstart'));
      layer.dispatchEvent(make('touchend'));
    },
    { x, y, identifier },
  );
}

test('desktop creative: first RMB places, LMB breaks, hotbar key + RMB places', async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.startsWith('desktop'), 'desktop project only');
  test.setTimeout(120_000);
  await enterWorld(page, queryFor(testInfo), 'creative');
  const viewport = page.viewportSize() ?? { width: 1280, height: 800 };
  const cx = Math.floor(Math.min(viewport.width, 480) / 2);
  const cy = Math.floor(Math.min(viewport.height, 360) / 2);

  // The capture click itself places (previously swallowed by pointer lock).
  const before = await nonAir(page);
  await page.mouse.click(cx, cy, { button: 'right' });
  await expect.poll(async () => nonAir(page)).toBe(before + 1);

  // Break still works.
  await page.mouse.down({ button: 'left' });
  await expect.poll(async () => nonAir(page), { timeout: 90_000 }).toBeLessThan(before + 1);
  await page.mouse.up({ button: 'left' });

  // Hotbar selection then place.
  await page.keyboard.press('Digit4');
  await expect.poll(async () => page.evaluate(() => window.__voxel?.hud.selectedSlot)).toBe(3);
  const beforeSecond = await nonAir(page);
  await page.mouse.click(cx, cy, { button: 'right' });
  await expect.poll(async () => nonAir(page)).toBe(beforeSecond + 1);
});

test('mobile creative: tap-place, joystick-zone tap, hotbar + HUD PLACE, HUD BREAK', async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.startsWith('mobile'), 'mobile projects only');
  test.setTimeout(120_000);
  await enterWorld(page, queryFor(testInfo), 'creative');
  const viewport = page.viewportSize() ?? { width: 412, height: 915 };

  // Look-zone tap places.
  let before = await nonAir(page);
  await syntheticTap(page, Math.floor(viewport.width * 0.75), Math.floor(viewport.height * 0.45), 1);
  await expect.poll(async () => nonAir(page)).toBe(before + 1);

  // Joystick-zone tap places too (left 45% used to swallow taps).
  before = await nonAir(page);
  await syntheticTap(page, Math.floor(viewport.width * 0.2), Math.floor(viewport.height * 0.45), 2);
  await expect.poll(async () => nonAir(page)).toBe(before + 1);

  // Hotbar selection, then HUD BREAK (removes the top of the stack so the
  // next placement is not legitimately too-close to the player).
  await page.locator('.hotbar__slot').nth(1).click();
  await expect.poll(async () => page.evaluate(() => window.__voxel?.hud.selectedSlot)).toBe(1);
  before = await nonAir(page);
  await page.evaluate(() => {
    document
      .querySelector('[aria-label="Break block"]')
      ?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 99 }));
  });
  await expect.poll(async () => nonAir(page), { timeout: 90_000 }).toBeLessThan(before);
  await page.evaluate(() => {
    document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 99 }));
  });

  // HUD PLACE button places the selected hotbar block.
  before = await nonAir(page);
  const placeBox = await page.getByRole('button', { name: 'Place block' }).boundingBox();
  expect(placeBox).not.toBeNull();
  if (placeBox === null) return;
  await page.touchscreen.tap(placeBox.x + placeBox.width / 2, placeBox.y + placeBox.height / 2);
  await expect.poll(async () => nonAir(page), { timeout: 30_000 }).toBeGreaterThan(before);
});

test('desktop survival: unplaceable/0-stock place explains itself, break collects, place decrements', async ({
  page,
}, testInfo) => {
  test.skip(!testInfo.project.name.startsWith('desktop'), 'desktop project only');
  test.setTimeout(240_000);
  await enterWorld(page, queryFor(testInfo), 'survival');
  const viewport = page.viewportSize() ?? { width: 1280, height: 800 };
  const cx = Math.floor(Math.min(viewport.width, 480) / 2);
  const cy = Math.floor(Math.min(viewport.height, 360) / 2);

  // Survival starter kit: wood pickaxe selected. Placing with a tool must
  // not silently fail — it explains itself and changes nothing.
  const before = await nonAir(page);
  await page.mouse.click(cx, cy, { button: 'right' });
  await expect(page.getByText(/can't be placed/)).toBeVisible();
  expect(await nonAir(page)).toBe(before);

  // Hold LMB to break the aimed block and collect its drop. Re-aim first:
  // pointer-lock mouse movement during the capture click can rotate view.
  await page.evaluate(() => {
    const player = window.__voxel?.player;
    if (player) {
      player.yaw = 0.7;
      player.pitch = -0.9;
    }
  });
  await page.mouse.down({ button: 'left' });
  await expect
    .poll(
      async () =>
        page.evaluate(
          () =>
            window.__voxel?.hud.inventory
              .filter((stack) => stack?.itemId.startsWith('block:'))
              .reduce((sum, stack) => sum + (stack?.count ?? 0), 0) ?? 0,
        ),
      { timeout: 150_000 },
    )
    .toBeGreaterThan(0);
  await page.mouse.up({ button: 'left' });

  // Collected block is auto-assigned to an empty hotbar slot and selected
  // (starter kit has no block shortcut); placing consumes one.
  const slot = await page.evaluate(() => window.__voxel?.hud.selectedSlot ?? -1);
  expect(slot).toBeGreaterThan(0);
  const countBefore = await page.evaluate((index) => window.__voxel?.hud.hotbar[index]?.count ?? -1, slot);
  expect(countBefore).toBeGreaterThan(0);
  await page.evaluate(() => {
    const player = window.__voxel?.player;
    if (player) {
      player.yaw = 0.7;
      player.pitch = -0.9;
    }
  });
  const worldBefore = await nonAir(page);
  await page.mouse.click(cx, cy, { button: 'right' });
  await expect.poll(async () => nonAir(page)).toBe(worldBefore + 1);
  // v0.3.1: a slot whose stock hits 0 clears (no Clay x0 ghost slot).
  await expect
    .poll(async () => page.evaluate((index) => window.__voxel?.hud.hotbar[index]?.count ?? -1, slot))
    .toBe(countBefore - 1 === 0 ? -1 : countBefore - 1);

  // At 0 stock the slot is empty and placing explains itself instead of
  // silently failing.
  if (countBefore - 1 === 0) {
    const worldAtZero = await nonAir(page);
    await page.mouse.click(cx, cy, { button: 'right' });
    await expect(page.getByText(/Select a block|No .* left/)).toBeVisible();
    expect(await nonAir(page)).toBe(worldAtZero);
  }
});
