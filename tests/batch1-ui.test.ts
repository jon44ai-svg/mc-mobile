import { describe, expect, it } from 'vitest';

import { DEFAULT_SETTINGS, sanitizeSettings, type FurnaceHudState, type HudState } from '../src/application/ports';
import {
  MAX_SIGN_CHARS,
  armorPointsTotal,
  bowDraw01,
  craftingGridFilled,
  deathRuleText,
  equippableArmor,
  furnaceBurn01,
  furnaceProgress01,
  furnaceStatusText,
  hudArmorPoints,
  percent01,
  resolvePanel,
  signCharsLeft,
} from '../src/presentation/react/batch1-model';
import { durabilityFraction, itemDetail, paletteItems } from '../src/presentation/react/inventory-model';
import { defaultHud } from '../src/presentation/react/stores';

const furnace = (patch: Partial<FurnaceHudState> = {}): FurnaceHudState => ({
  input: { itemId: 'raw-iron', count: 3 },
  fuel: { itemId: 'coal', count: 2 },
  output: null,
  progressSeconds: 5,
  smeltTotalSeconds: 10,
  burnLeftSeconds: 40,
  burnTotalSeconds: 80,
  lit: true,
  ...patch,
});

describe('resolvePanel: derivation + normalisation', () => {
  it('no panel / unknown kind renders nothing', () => {
    expect(resolvePanel({ panel: null })).toBeNull();
    expect(resolvePanel({ panel: { kind: 'anvil', pos: null } as never })).toBeNull();
  });

  it('chest slots padded/truncated to 27', () => {
    const short = resolvePanel({
      panel: { kind: 'chest', pos: { x: 0, y: 0, z: 0 }, chestSlots: [{ itemId: 'block:dirt', count: 1 }] },
    });
    expect(short?.kind === 'chest' ? short.chestSlots : []).toHaveLength(27);
    expect(short?.kind === 'chest' ? short.chestSlots[0]?.itemId : null).toBe('block:dirt');
    expect(short?.kind === 'chest' ? short.chestSlots[26] : 'x').toBeNull();
    const long = resolvePanel({
      panel: { kind: 'chest', pos: { x: 0, y: 0, z: 0 }, chestSlots: Array.from({ length: 40 }, () => null) },
    });
    expect(long?.kind === 'chest' ? long.chestSlots : []).toHaveLength(27);
    const emptyChest = resolvePanel({ panel: { kind: 'chest', pos: { x: 0, y: 0, z: 0 }, chestSlots: [] } });
    expect(emptyChest?.kind === 'chest' ? emptyChest.chestSlots : []).toHaveLength(27);
  });

  it('crafting grid padded to 9, result defaults null', () => {
    const panel = resolvePanel({
      panel: { kind: 'crafting-table', pos: null, craftingGrid: [null, null], craftingResult: null },
    });
    expect(panel?.kind === 'crafting-table' ? panel.craftingGrid : []).toHaveLength(9);
    expect(panel?.kind === 'crafting-table' ? panel.craftingResult : 'x').toBeNull();
  });

  it('furnace payload passes through, sign text clamped', () => {
    const furnacePanel = resolvePanel({ panel: { kind: 'furnace', pos: { x: 0, y: 0, z: 0 }, furnace: furnace() } });
    expect(furnacePanel?.kind === 'furnace' ? furnacePanel.furnace.lit : false).toBe(true);
    const long = resolvePanel({ panel: { kind: 'sign', pos: { x: 0, y: 0, z: 0 }, signText: 'x'.repeat(500) } });
    expect(long?.kind === 'sign' ? long.signText : '').toHaveLength(MAX_SIGN_CHARS);
  });

  it('armor panel passes through', () => {
    expect(resolvePanel({ panel: { kind: 'armor', pos: null } })?.kind).toBe('armor');
  });
});

describe('furnace progress/burn percents', () => {
  it('progress is progress/total clamped, 0 without input', () => {
    expect(percent01(furnaceProgress01(furnace()))).toBe(50);
    expect(furnaceProgress01(furnace({ progressSeconds: 99 }))).toBe(1);
    expect(furnaceProgress01(furnace({ input: null }))).toBe(0);
    expect(furnaceProgress01(furnace({ smeltTotalSeconds: 0 }))).toBe(0);
    expect(furnaceProgress01(furnace({ progressSeconds: Number.NaN }))).toBe(0);
  });

  it('burn is remaining/total clamped', () => {
    expect(percent01(furnaceBurn01(furnace()))).toBe(50);
    expect(furnaceBurn01(furnace({ burnLeftSeconds: 999 }))).toBe(1);
    expect(furnaceBurn01(furnace({ burnTotalSeconds: 0 }))).toBe(0);
  });

  it('status text covers lit / needs-fuel / done / idle', () => {
    expect(furnaceStatusText(furnace())).toContain('50%');
    expect(furnaceStatusText(furnace({ lit: false, fuel: null, burnLeftSeconds: 0 }))).toBe('Needs fuel');
    expect(furnaceStatusText(furnace({ lit: false, input: null, output: { itemId: 'iron', count: 1 } }))).toContain(
      'collect',
    );
    expect(furnaceStatusText(furnace({ lit: false, input: null, fuel: null }))).toContain('Tap');
  });
});

describe('armor totals + equip list', () => {
  const armor: HudState['armor'] = {
    helmet: { itemId: 'iron-helmet', count: 1 },
    chestplate: { itemId: 'diamond-chestplate', count: 1 },
    leggings: null,
    boots: { itemId: 'iron-boots', count: 1 },
  };

  it('sums points only for pieces in their own slot', () => {
    expect(armorPointsTotal(armor)).toBe(2 + 8 + 2);
    expect(armorPointsTotal(undefined)).toBe(0);
    expect(
      armorPointsTotal({ helmet: { itemId: 'iron-boots', count: 1 }, chestplate: null, leggings: null, boots: null }),
    ).toBe(0);
    expect(
      armorPointsTotal({ helmet: { itemId: 'iron-helmet', count: 0 }, chestplate: null, leggings: null, boots: null }),
    ).toBe(0);
  });

  it('hudArmorPoints prefers the game number, else derives', () => {
    expect(hudArmorPoints({ armor, armorPoints: 15 })).toBe(15);
    expect(hudArmorPoints({ armor })).toBe(12);
    expect(hudArmorPoints({})).toBe(0);
    expect(hudArmorPoints({ armorPoints: -3 })).toBe(0);
  });

  it('equippableArmor finds bag armor with indices', () => {
    const found = equippableArmor([null, { itemId: 'block:dirt', count: 5 }, { itemId: 'iron-leggings', count: 1 }]);
    expect(found).toEqual([{ index: 2, stack: { itemId: 'iron-leggings', count: 1 }, slot: 'leggings' }]);
  });
});

describe('bow, sign, grid, death rule helpers', () => {
  it('bowDraw01 null when not drawing, clamped otherwise', () => {
    expect(bowDraw01({ bowDraw: null })).toBeNull();
    expect(bowDraw01({ bowDraw: 0.5 })).toBe(0.5);
    expect(bowDraw01({ bowDraw: 2 })).toBe(1);
  });

  it('signCharsLeft and craftingGridFilled', () => {
    expect(signCharsLeft('hello')).toBe(MAX_SIGN_CHARS - 5);
    expect(signCharsLeft('x'.repeat(999))).toBe(0);
    expect(craftingGridFilled([null, { itemId: 'stick', count: 1 }, { itemId: 'stick', count: 0 }])).toBe(1);
    expect(craftingGridFilled(undefined)).toBe(0);
  });

  it('death rule copy matches the toggle', () => {
    expect(deathRuleText(true)).toContain('Keep inventory is on');
    expect(deathRuleText(false)).toContain('dropped');
  });
});

describe('keep-inventory setting (default: drop, vanilla)', () => {
  it('defaults false and sanitizes field-by-field', () => {
    expect(DEFAULT_SETTINGS.keepInventory).toBe(false);
    expect(sanitizeSettings({}).keepInventory).toBe(false);
    expect(sanitizeSettings({ keepInventory: true }).keepInventory).toBe(true);
    expect(sanitizeSettings({ keepInventory: 'yes' }).keepInventory).toBe(false);
  });

  it('defaultHud carries Batch 1 fields, armor absent pre-wiring', () => {
    const hud = defaultHud('survival');
    expect(hud.panel).toBeNull();
    expect(hud.bowDraw).toBeNull();
    expect(hud.keepInventory).toBe(false);
    expect(hud.armor).toBeUndefined();
  });
});

describe('armor/shield/bow in the inventory sheet model', () => {
  it('they live in the tools palette tab with sensible details', () => {
    const tools = paletteItems('', 'tools').map((d) => d.id);
    for (const id of ['iron-helmet', 'diamond-chestplate', 'shield', 'bow']) expect(tools).toContain(id);
    expect(itemDetail('iron-helmet')).toContain('Helmet armor · +2 armor points');
    expect(itemDetail('bow')).toContain('ranged');
    expect(itemDetail('shield')).toContain('block');
  });

  it('durability bars apply to damaged armor/bow/shield', () => {
    expect(durabilityFraction({ itemId: 'iron-helmet', count: 1, durability: 10 })).not.toBeNull();
    expect(durabilityFraction({ itemId: 'bow', count: 1, durability: 120 })).toBe(0.5);
    expect(durabilityFraction({ itemId: 'shield', count: 1, durability: 150 })).toBe(0.5);
    expect(durabilityFraction({ itemId: 'shield', count: 1 })).toBeNull(); // undamaged: no bar
  });
});
