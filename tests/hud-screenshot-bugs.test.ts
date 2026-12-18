import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { buildHud, type HudSnapshotInput } from '../src/application/hud-builder';
import { GAME_MODE_POLICY, type GameMode } from '../src/config/game-mode';
import { emptyArmorSet } from '../src/domain/combat';
import { Inventory } from '../src/domain/inventory';
import { ObjectiveTracker } from '../src/domain/objectives';
import { hotbarShortLabel, stockedStack } from '../src/presentation/react/hotbar-slot-model';
import { ALL_ITEMS } from '../src/presentation/react/inventory-model';

/** Jo's 2026-12-19 phone screenshots: toast/objective overlap, Clay x0, "Wo...". */

function hudInput(mode: GameMode): HudSnapshotInput {
  const inventory = new Inventory();
  inventory.add('wood-pickaxe', 1);
  inventory.add('apple', 3);
  inventory.add('block:dirt', 10);
  // block:clay was assigned to the hotbar, then its last unit was placed:
  // the inventory stack is gone, only the shortcut assignment remains.
  return {
    policy: GAME_MODE_POLICY[mode],
    selectedSlot: 3,
    hotbar: ['wood-pickaxe', 'apple', 'block:clay', 'block:dirt', null, null, null, null, null],
    inventory,
    health: 20,
    hunger: 19,
    fps: 60,
    backend: 'webgpu',
    playerPos: { x: -9, y: 10, z: 8 },
    yaw: 0,
    timeOfDay: 0.3,
    target: null,
    crackProgress: 0,
    isFlying: false,
    isPaused: false,
    isDead: false,
    hasSaveFailed: false,
    objectives: new ObjectiveTracker(),
    panel: null,
    armor: emptyArmorSet(),
    bowDrawStart: null,
    keepInventory: false,
    now: 0,
  };
}

const shellCss = readFileSync(join(process.cwd(), 'src/presentation/react/shell.css'), 'utf8');

function cssRule(selector: string): string {
  const escaped = selector.replaceAll('.', '\\.');
  const match = shellCss.match(new RegExp(`${escaped} \\{([^}]*)\\}`));
  if (!match?.[1]) throw new Error(`CSS rule not found: ${selector}`);
  return match[1];
}

describe('zero-count hotbar slot (Clay x0 in screenshot)', () => {
  it('survival HUD clears a shortcut whose stock ran out', () => {
    const hud = buildHud(hudInput('survival'));
    expect(hud.hotbar[2]).toBeNull();
    expect(hud.hotbar[0]?.itemId).toBe('wood-pickaxe');
    expect(hud.hotbar[1]).toEqual({ itemId: 'apple', count: 3 });
    expect(hud.hotbar[3]).toEqual({ itemId: 'block:dirt', count: 10 });
    expect(hud.hotbar.every((stack) => stack === null || stack.count > 0)).toBe(true);
  });

  it('creative unlimited shortcuts still show without owned stock', () => {
    const hud = buildHud(hudInput('creative'));
    expect(hud.hotbar[2]?.itemId).toBe('block:clay');
    expect(hud.hotbar[2]?.count).toBeGreaterThan(0);
  });

  it('presentation treats any zero-count stack as empty, whatever produced it', () => {
    expect(stockedStack({ itemId: 'block:clay', count: 0 })).toBeNull();
    expect(stockedStack(null)).toBeNull();
    expect(stockedStack({ itemId: 'block:dirt', count: 10 })?.count).toBe(10);
  });
});

describe('hotbar labels legible at phone width (no "Wo...")', () => {
  it('abbreviates multi-word tool names instead of truncating them', () => {
    expect(hotbarShortLabel('Wood Pickaxe')).toBe('Wood Pick');
    expect(hotbarShortLabel('Diamond Chestplate')).toBe('Diam. Chest');
    expect(hotbarShortLabel('Crafting Table')).toBe('Craft Table');
    expect(hotbarShortLabel('Apple')).toBe('Apple');
    expect(hotbarShortLabel('Clay')).toBe('Clay');
  });

  it('every item label fits two short lines with no ellipsis', () => {
    const violations: string[] = [];
    for (const def of ALL_ITEMS) {
      const label = hotbarShortLabel(def.name);
      const words = label.split(' ');
      const fits = !label.includes('…') && !label.includes('...') && words.length <= 2;
      if (!fits || words.some((word) => word.length > 7)) violations.push(`${def.name} -> ${label}`);
    }
    expect(violations).toEqual([]);
  });

  it('hotbar label CSS wraps to two lines instead of ellipsizing', () => {
    const label = cssRule('.hotbar__label');
    expect(label).not.toContain('ellipsis');
    expect(label).not.toContain('nowrap');
    expect(label).toContain('line-clamp: 2');
  });
});

describe('toast stacks below the HUD top block, never over the objective', () => {
  it('toast viewport top follows the measured HUD height, not a fixed offset', () => {
    expect(cssRule('.toast-viewport')).toContain('var(--hud-toast-top');
    const widgets = readFileSync(join(process.cwd(), 'src/presentation/react/game-hud-widgets.tsx'), 'utf8');
    expect(widgets).toContain('--hud-toast-top');
    expect(widgets).toContain('ResizeObserver');
  });

  it('toast background is opaque so objective text cannot bleed through', () => {
    const background = cssRule('.toast').match(/background: ([^;]+);/)?.[1] ?? '';
    expect(background).not.toContain('rgba');
    expect(background).not.toBe('');
  });

  it('target label is anchored below the crosshair, not pushed up by the dock', () => {
    const target = cssRule('.hud__target');
    expect(target).toContain('position: absolute');
    expect(target).toContain('top: calc(50% +');
  });
});
