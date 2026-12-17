import { expect, test } from '@playwright/test';

/**
 * Boot smoke: the game must actually start (canvas + HUD rendered, boot
 * overlay gone, Game instance exposed) with zero console/page errors.
 */
test('game boots, renders HUD, and logs no errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/');

  const canvas = page.locator('#c');
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  expect(box?.width ?? 0).toBeGreaterThan(0);
  expect(box?.height ?? 0).toBeGreaterThan(0);

  // Hotbar is built by Hud from the block registry (4 placeable blocks).
  await expect(page.locator('#hotbar .slot')).toHaveCount(4);
  await expect(page.locator('#hotbar')).toBeVisible();
  await expect(page.locator('#btnJump')).toBeVisible();
  await expect(page.locator('#crosshair')).toBeVisible();

  // Boot overlay is removed after the first rendered frame.
  await expect(page.locator('#boot')).toHaveCount(0);
  await expect(page.locator('#fatal')).toBeHidden();

  // The running Game is exposed for inspection (src/main.ts).
  const booted = await page.evaluate(() => window.__voxel !== undefined);
  expect(booted).toBe(true);

  // Let a few frames run so late errors (render loop) surface.
  await page.waitForTimeout(500);
  expect(errors).toEqual([]);
});
