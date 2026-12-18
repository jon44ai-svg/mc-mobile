import { describe, expect, it } from 'vitest';

import {
  arrowDamage,
  bodyTarget,
  bowCanFire,
  bowDrawPower,
  createArrow,
  createArrowFromLook,
  damageAfterArmor,
  damageArmorSet,
  damageTool,
  emptyArmorSet,
  equipArmor,
  facingFromYaw,
  maxDurability,
  planDeathDrops,
  planRespawn,
  remainingDurability,
  repairCombine,
  repairMaterialFor,
  repairWithMaterial,
  resolveShieldBlock,
  stepArrow,
  totalArmorPoints,
  unequipArmor,
  type ArmorSet,
  type ArrowProjectile,
} from '../src/domain/combat';
import type { ISolidityProbe, Vec3 } from '../src/domain/contracts';
import { MobSystem, type MobUpdateContext } from '../src/domain/entities';
import type { ItemStack } from '../src/domain/inventory';
import { Rng } from '../src/domain/rng';

const stack = (itemId: string, count = 1, durability?: number): ItemStack => ({
  itemId,
  count,
  ...(durability !== undefined ? { durability } : {}),
});

function fullSet(prefix: 'iron' | 'diamond'): ArmorSet {
  let set = emptyArmorSet();
  for (const slot of ['helmet', 'chestplate', 'leggings', 'boots'] as const) {
    const result = equipArmor(set, stack(`${prefix}-${slot}`));
    if (!result.ok) throw new Error('equip failed');
    set = result.armor;
  }
  return set;
}

const noSolid: ISolidityProbe = () => false;
const floorProbe: ISolidityProbe = (_x, y) => y < 0;

function fly(arrow: ArrowProjectile, isSolid: ISolidityProbe, targets = [] as ReturnType<typeof bodyTarget>[]) {
  let current = arrow;
  for (let i = 0; i < 600; i++) {
    const result = stepArrow(current, 1 / 60, { isSolid, targets });
    current = result.arrow;
    if (result.hit) return { arrow: current, hit: result.hit };
  }
  return { arrow: current, hit: null };
}

describe('#8 armor', () => {
  it('equips into the matching slot and displaces the old piece', () => {
    const first = equipArmor(emptyArmorSet(), stack('iron-helmet'));
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.displaced).toBeNull();
    expect(first.armor.helmet?.itemId).toBe('iron-helmet');

    const second = equipArmor(first.armor, stack('diamond-helmet', 1, 100));
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.displaced?.itemId).toBe('iron-helmet');
    expect(second.armor.helmet).toEqual({ itemId: 'diamond-helmet', count: 1, durability: 100 });
    // Input set untouched.
    expect(first.armor.helmet?.itemId).toBe('iron-helmet');
  });

  it('rejects non-armor, stacked and broken pieces', () => {
    expect(equipArmor(emptyArmorSet(), stack('iron-sword'))).toEqual({ ok: false, reason: 'not-armor' });
    expect(equipArmor(emptyArmorSet(), stack('iron-boots', 2))).toEqual({ ok: false, reason: 'invalid-stack' });
    expect(equipArmor(emptyArmorSet(), stack('iron-boots', 1, 0))).toEqual({ ok: false, reason: 'broken' });
  });

  it('unequips and totals points (iron 15, diamond 20)', () => {
    expect(totalArmorPoints(fullSet('iron'))).toBe(15);
    expect(totalArmorPoints(fullSet('diamond'))).toBe(20);
    const { armor, removed } = unequipArmor(fullSet('iron'), 'chestplate');
    expect(removed?.itemId).toBe('iron-chestplate');
    expect(totalArmorPoints(armor)).toBe(9);
    expect(unequipArmor(armor, 'chestplate').removed).toBeNull();
  });

  it('wrong-slot or worn-out pieces contribute no points', () => {
    const set = emptyArmorSet();
    set.helmet = stack('iron-boots'); // corrupt state
    set.boots = stack('iron-boots', 1, 0);
    expect(totalArmorPoints(set)).toBe(0);
  });

  it('damageAfterArmor: 4%/point, 80% cap, minimum chip', () => {
    expect(damageAfterArmor(10, 0)).toBe(10);
    expect(damageAfterArmor(10, 15)).toBeCloseTo(4); // full iron: -60%
    expect(damageAfterArmor(10, 20)).toBeCloseTo(2); // full diamond: -80%
    expect(damageAfterArmor(10, 40)).toBeCloseTo(2); // cap holds past 20
    expect(damageAfterArmor(3, 20)).toBe(1); // chip: never fully negated
    expect(damageAfterArmor(0.5, 20)).toBe(0.5); // chip never amplifies
    expect(damageAfterArmor(0, 20)).toBe(0);
    expect(damageAfterArmor(-5, 20)).toBe(0);
  });

  it('damageArmorSet wears every piece and reports breaks', () => {
    const set = fullSet('iron');
    set.boots = stack('iron-boots', 1, 1);
    const { armor, broken } = damageArmorSet(set, 1);
    expect(broken).toEqual(['boots']);
    expect(armor.boots).toBeNull();
    expect(armor.helmet?.durability).toBe(299);
    expect(set.helmet?.durability).toBeUndefined(); // input untouched
  });
});

describe('#13 shield & blocking', () => {
  const base = {
    amount: 6,
    blocking: true,
    shield: stack('shield'),
    defenderPos: { x: 0, y: 0, z: 0 },
    defenderFacing: facingFromYaw(0), // facing -z
    attackerPos: { x: 0, y: 0, z: -3 },
  };

  it('blocks a frontal hit: no damage, durability cost = ceil(amount)', () => {
    expect(resolveShieldBlock(base)).toEqual({
      blocked: true,
      damage: 0,
      shieldDurabilityCost: 6,
      cooldownSeconds: 0,
      reason: 'blocked',
    });
    expect(resolveShieldBlock({ ...base, amount: 2.2 }).shieldDurabilityCost).toBe(3);
  });

  it('does not block from behind or side-on', () => {
    expect(resolveShieldBlock({ ...base, attackerPos: { x: 0, y: 0, z: 3 } }).reason).toBe('behind');
    const side = resolveShieldBlock({ ...base, attackerPos: { x: 3, y: 0, z: 0 } });
    expect(side.blocked).toBe(false);
    expect(side.damage).toBe(6);
  });

  it('requires blocking, a live shield, and no cooldown', () => {
    expect(resolveShieldBlock({ ...base, blocking: false }).reason).toBe('not-blocking');
    expect(resolveShieldBlock({ ...base, shield: null }).reason).toBe('no-shield');
    expect(resolveShieldBlock({ ...base, shield: stack('shield', 1, 0) }).reason).toBe('no-shield');
    expect(resolveShieldBlock({ ...base, cooldownRemaining: 2 }).reason).toBe('on-cooldown');
    expect(resolveShieldBlock({ ...base, amount: 0 }).reason).toBe('no-damage');
  });

  it('axe hits are blocked but disable the shield', () => {
    const decision = resolveShieldBlock({ ...base, attackerTool: 'axe' });
    expect(decision.blocked).toBe(true);
    expect(decision.cooldownSeconds).toBe(5);
  });
});

describe('#9 bow & arrows', () => {
  it('draw power follows the vanilla curve and fizzles when tapped', () => {
    expect(bowDrawPower(0)).toBe(0);
    expect(bowDrawPower(0.5)).toBeCloseTo((0.25 + 1) / 3);
    expect(bowDrawPower(1)).toBe(1);
    expect(bowDrawPower(5)).toBe(1);
    expect(bowCanFire(bowDrawPower(0.05))).toBe(false);
    expect(bowCanFire(bowDrawPower(0.2))).toBe(true);
  });

  it('arrow damage scales with power', () => {
    expect(arrowDamage(1)).toBe(9);
    expect(arrowDamage(0.5)).toBe(5);
    expect(arrowDamage(0.1)).toBe(2);
    expect(arrowDamage(0)).toBe(1);
  });

  it('arrow arcs under gravity and sticks in the floor', () => {
    const { hit, arrow } = fly(createArrow({ x: 0, y: 2, z: 0 }, { x: 1, y: 0.1, z: 0 }, 1), floorProbe);
    expect(hit).toMatchObject({ kind: 'block', block: { y: -1 } });
    expect(arrow.pos.x).toBeGreaterThan(10);
  });

  it('arrow hits a mob AABB and reports power damage; owner is exempt', () => {
    const zombie = bodyTarget(7, { x: 10, y: 0, z: 0 }, 0.6, 1.95);
    const shooter = bodyTarget(1, { x: 0, y: 0, z: 0 }, 0.6, 1.8);
    const arrow = createArrow({ x: 0, y: 1.6, z: 0 }, { x: 1, y: 0.05, z: 0 }, 1, 1);
    const { hit } = fly(arrow, floorProbe, [shooter, zombie]);
    expect(hit).toMatchObject({ kind: 'target', targetId: 7, damage: 9 });
  });

  it('arrow does not tunnel through a wall at full draw', () => {
    const { hit, arrow } = fly(
      createArrow({ x: 0, y: 1.6, z: 0 }, { x: 1, y: 0, z: 0 }, 1),
      (x, y) => y < 0 || x === 5,
    );
    expect(hit?.kind).toBe('block');
    expect(arrow.pos.x).toBeLessThan(6);
  });

  it('look-direction arrows fly where the player aims; drag slows them', () => {
    const arrow = createArrowFromLook({ x: 0, y: 1.6, z: 0 }, 0, 0, 1); // yaw 0 -> -z
    expect(arrow.vel.z).toBeLessThan(-30);
    const stepped = stepArrow(arrow, 1, { isSolid: noSolid });
    expect(Math.hypot(stepped.arrow.vel.x, stepped.arrow.vel.z)).toBeLessThan(32);
    expect(stepped.arrow.vel.y).toBeLessThan(0);
    expect(stepped.hit).toBeNull();
  });
});

describe('#16 durability & repair', () => {
  it('damageTool wears finite items and breaks at zero', () => {
    expect(maxDurability('iron-pickaxe')).toBe(520);
    expect(maxDurability('stick')).toBeNull();
    const worn = damageTool(stack('iron-pickaxe'), 20);
    expect(worn).toMatchObject({ broken: false, remaining: 500 });
    expect(worn.stack?.durability).toBe(500);
    expect(damageTool(stack('iron-pickaxe', 1, 3), 3)).toEqual({ stack: null, broken: true, remaining: 0 });
    // Unbreakable items pass through; input never mutated.
    const stick = stack('stick', 5);
    expect(damageTool(stick, 10).stack).toEqual(stick);
    expect(remainingDurability(stack('bow'))).toBe(240);
    expect(remainingDurability(stack('stick'))).toBeNull();
  });

  it('applies to armor, shield and bow alike', () => {
    expect(damageTool(stack('diamond-chestplate'), 1).remaining).toBe(899);
    expect(damageTool(stack('shield', 1, 1), 1).broken).toBe(true);
    expect(damageTool(stack('bow', 1, 10), 4).stack?.durability).toBe(6);
  });

  it('repairCombine adds durabilities plus 5% bonus, capped at full', () => {
    // stone pickaxe max 260, bonus 13: 100 + 100 + 13 = 213
    expect(repairCombine(stack('stone-pickaxe', 1, 100), stack('stone-pickaxe', 1, 100))?.durability).toBe(213);
    // Cap: result is full -> durability omitted (inventory convention).
    expect(repairCombine(stack('stone-pickaxe', 1, 200), stack('stone-pickaxe', 1, 200))).toEqual({
      itemId: 'stone-pickaxe',
      count: 1,
    });
    expect(repairCombine(stack('stone-pickaxe', 1, 100), stack('wood-pickaxe', 1, 100))).toBeNull();
    expect(repairCombine(stack('stone-pickaxe'), stack('stone-pickaxe', 1, 100))).toBeNull(); // one full
    expect(repairCombine(stack('stick'), stack('stick'))).toBeNull(); // unbreakable
  });

  it('material repair restores 25% per unit and only spends what is needed', () => {
    expect(repairMaterialFor('iron-sword')).toBe('iron');
    expect(repairMaterialFor('diamond-helmet')).toBe('diamond');
    expect(repairMaterialFor('wood-axe')).toBe('block:planks');
    expect(repairMaterialFor('shield')).toBe('block:planks');
    expect(repairMaterialFor('bow')).toBe('string');
    expect(repairMaterialFor('stick')).toBeNull();

    // iron pickaxe max 520, 130/unit: 100 -> 4 units would overfill, 4 needed? (520-100)/130=3.23 -> 4
    const result = repairWithMaterial(stack('iron-pickaxe', 1, 100), 10);
    expect(result?.materialsUsed).toBe(4);
    expect(result?.stack.durability).toBeUndefined();
    const partial = repairWithMaterial(stack('iron-pickaxe', 1, 100), 1);
    expect(partial).toMatchObject({ materialsUsed: 1, restored: 130 });
    expect(partial?.stack.durability).toBe(230);
    expect(repairWithMaterial(stack('iron-pickaxe'), 3)).toBeNull(); // already full
    expect(repairWithMaterial(stack('iron-pickaxe', 1, 100), 0)).toBeNull();
  });
});

describe('#17 death drops & respawn', () => {
  const slots: (ItemStack | null)[] = [stack('iron-sword', 1, 200), null, stack('block:dirt', 32), stack('stick', 0)];
  const armor = fullSet('iron');
  const extra = [stack('shield', 1, 120)];

  it('keep mode drops nothing and preserves everything live', () => {
    const plan = planDeathDrops(slots, armor, 'keep', extra);
    expect(plan.dropped).toEqual([]);
    expect(plan.keptSlots[0]).toEqual({ itemId: 'iron-sword', count: 1, durability: 200 });
    expect(plan.keptSlots[3]).toBeNull(); // dead stack discarded
    expect(totalArmorPoints(plan.keptArmor)).toBe(15);
    expect(plan.keptExtra[0]?.itemId).toBe('shield');
  });

  it('drop mode drops inventory, armor and offhand; respawns empty', () => {
    const plan = planDeathDrops(slots, armor, 'drop', extra);
    expect(plan.dropped.map((s) => s.itemId)).toEqual([
      'iron-sword',
      'block:dirt',
      'iron-helmet',
      'iron-chestplate',
      'iron-leggings',
      'iron-boots',
      'shield',
    ]);
    expect(plan.keptSlots).toEqual([null, null, null, null]);
    expect(totalArmorPoints(plan.keptArmor)).toBe(0);
    expect(plan.keptExtra).toEqual([null]);
    // Inputs untouched.
    expect(slots[0]?.itemId).toBe('iron-sword');
    expect(armor.helmet?.itemId).toBe('iron-helmet');
  });

  it('respawn prefers a valid bed, else world spawn, vitals full', () => {
    const worldSpawn: Vec3 = { x: 24, y: 20, z: 24 };
    expect(planRespawn({ bedSpawn: { x: 1, y: 12, z: 2 }, bedValid: true, worldSpawn })).toEqual({
      pos: { x: 1, y: 12, z: 2 },
      source: 'bed',
      health: 20,
      hunger: 20,
    });
    expect(planRespawn({ bedSpawn: { x: 1, y: 12, z: 2 }, bedValid: false, worldSpawn }).source).toBe('world');
    expect(planRespawn({ bedSpawn: null, bedValid: false, worldSpawn }).pos).toEqual(worldSpawn);
  });
});

function mobCtx(overrides: Partial<MobUpdateContext> = {}): MobUpdateContext {
  return {
    isSolid: floorProbe,
    surfaceY: () => 0,
    surfaceBlockId: () => 1,
    playerPos: { x: 0, y: 0, z: 0 },
    isNight: true,
    rng: new Rng(7),
    ...overrides,
  };
}

describe('skeleton ranged attack (#9 integration in MobSystem)', () => {
  it('skeleton looses arrows at range instead of meleeing', () => {
    const system = new MobSystem({ despawnDistance: 1000, hostileCap: 1 });
    const skeleton = system.spawn('skeleton', { x: 10, y: 0, z: 0 });
    const arrows: ArrowProjectile[] = [];
    let melee = 0;
    const context = mobCtx({
      shootArrow: (arrow) => arrows.push(arrow),
      damagePlayer: () => melee++,
    });
    for (let i = 0; i < 100; i++) system.update(0.05, context); // 5s
    expect(arrows.length).toBeGreaterThanOrEqual(2);
    expect(melee).toBe(0);
    expect(arrows[0]?.ownerId).toBe(skeleton.id);
    expect(arrows[0]?.vel.x).toBeLessThan(0); // toward the player at origin
  });

  it('skeleton arrows actually hit a stationary player', () => {
    const system = new MobSystem({ despawnDistance: 1000, hostileCap: 1 });
    system.spawn('skeleton', { x: 10, y: 0, z: 0 });
    const arrows: ArrowProjectile[] = [];
    const context = mobCtx({ shootArrow: (arrow) => arrows.push(arrow) });
    for (let i = 0; i < 20 && arrows.length === 0; i++) system.update(0.05, context);
    expect(arrows.length).toBe(1);
    let arrow = arrows[0] as ArrowProjectile;
    const player = bodyTarget('player', { x: 0, y: 0, z: 0 }, 0.6, 1.8);
    let hit = null as ReturnType<typeof stepArrow>['hit'];
    for (let i = 0; i < 300 && !hit; i++) {
      const result = stepArrow(arrow, 1 / 60, { isSolid: floorProbe, targets: [player] });
      arrow = result.arrow;
      hit = result.hit;
    }
    expect(hit).toMatchObject({ kind: 'target', targetId: 'player' });
  });

  it('without a shootArrow sink the skeleton still melees (back-compat)', () => {
    const system = new MobSystem({ despawnDistance: 1000, hostileCap: 1 });
    system.spawn('skeleton', { x: 1, y: 0, z: 0 });
    let melee = 0;
    const context = mobCtx({ damagePlayer: () => melee++ });
    for (let i = 0; i < 40; i++) system.update(0.05, context);
    expect(melee).toBeGreaterThan(0);
  });
});
