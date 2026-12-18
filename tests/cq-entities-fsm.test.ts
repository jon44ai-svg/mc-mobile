import { expect, test } from 'vitest';

import {
  MobSystem,
  advanceMobFsmTimer,
  initialMobFsm,
  transitionMobFsm,
  type MobFsmState,
} from '../src/domain/entities';

const wallAtX1 = (x: number, y: number, _z: number): boolean => x === 1 && y === 0;
const idle: MobFsmState = { kind: 'idle', timer: 2 };
const wander: MobFsmState = { kind: 'wander', timer: 3, targetYaw: 1 };
const flee: MobFsmState = { kind: 'flee', timer: 3, targetYaw: -1 };
const chase: MobFsmState = { kind: 'chase', lostTimer: 1 };
const attack: MobFsmState = { kind: 'attack', lostTimer: 1 };

test('FSM: hurt makes passives flee and hostiles aggro, never the reverse', () => {
  const hurt = { type: 'hurt', fleeYaw: 0.5, fleeSeconds: 3 } as const;
  expect(transitionMobFsm(idle, hurt, 'passive')).toEqual({ kind: 'flee', timer: 3, targetYaw: 0.5 });
  expect(transitionMobFsm(wander, hurt, 'passive').kind).toBe('flee');
  expect(transitionMobFsm(idle, hurt, 'hostile')).toEqual({ kind: 'chase', lostTimer: 0 });
  // A hostile already attacking keeps attacking (lost timer resets).
  expect(transitionMobFsm(attack, hurt, 'hostile')).toEqual({ kind: 'attack', lostTimer: 0 });
});

test('FSM: only hostiles perceive/chase; passives ignore perception', () => {
  expect(transitionMobFsm(idle, { type: 'perceived-player' }, 'passive')).toEqual(idle);
  expect(transitionMobFsm(wander, { type: 'perceived-player' }, 'passive')).toEqual(wander);
  expect(transitionMobFsm(idle, { type: 'perceived-player' }, 'hostile')).toEqual({ kind: 'chase', lostTimer: 0 });
  expect(transitionMobFsm(flee, { type: 'perceived-player' }, 'hostile')).toEqual(flee);
  expect(transitionMobFsm(idle, { type: 'player-in-range' }, 'hostile')).toEqual(idle);
});

test('FSM: chase ⇄ attack preserves the lost timer', () => {
  expect(transitionMobFsm(chase, { type: 'player-in-range' }, 'hostile')).toEqual({ kind: 'attack', lostTimer: 1 });
  expect(transitionMobFsm(attack, { type: 'player-out-of-range' }, 'hostile')).toEqual({
    kind: 'chase',
    lostTimer: 1,
  });
  expect(transitionMobFsm(wander, { type: 'player-in-range' }, 'passive')).toEqual(wander);
});

test('FSM: lost-player accumulates and calms to idle past the limit; saw-player resets', () => {
  const lost = transitionMobFsm(chase, { type: 'lost-player', dt: 2, idleSeconds: 9 }, 'hostile');
  expect(lost).toEqual({ kind: 'chase', lostTimer: 3 });
  expect(transitionMobFsm(lost, { type: 'saw-player' }, 'hostile')).toEqual({ kind: 'chase', lostTimer: 0 });
  expect(transitionMobFsm(attack, { type: 'lost-player', dt: 10, idleSeconds: 2 }, 'hostile')).toEqual({
    kind: 'idle',
    timer: 2,
  });
  expect(transitionMobFsm(idle, { type: 'lost-player', dt: 10, idleSeconds: 2 }, 'hostile')).toEqual(idle);
});

test('FSM: timer expiry cycles idle→wander→idle and flee→idle; chase/attack ignore it', () => {
  const expired = { type: 'timer-expired', idleSeconds: 4, wanderSeconds: 3, wanderYaw: 0.25 } as const;
  expect(transitionMobFsm(idle, expired, 'passive')).toEqual({ kind: 'wander', timer: 3, targetYaw: 0.25 });
  expect(transitionMobFsm(wander, expired, 'passive')).toEqual({ kind: 'idle', timer: 4 });
  expect(transitionMobFsm(flee, expired, 'passive')).toEqual({ kind: 'idle', timer: 4 });
  expect(transitionMobFsm(chase, expired, 'hostile')).toEqual(chase);
});

test('FSM: steer only retargets wander/flee and never shortens the timer', () => {
  expect(transitionMobFsm(wander, { type: 'steer', targetYaw: 2, minTimer: 1 }, 'passive')).toEqual({
    kind: 'wander',
    timer: 3,
    targetYaw: 2,
  });
  expect(transitionMobFsm(flee, { type: 'steer', targetYaw: 2, minTimer: 9 }, 'passive')).toEqual({
    kind: 'flee',
    timer: 9,
    targetYaw: 2,
  });
  expect(transitionMobFsm(chase, { type: 'steer', targetYaw: 2, minTimer: 9 }, 'hostile')).toEqual(chase);
});

test('FSM: timer advance is a no-op for chase/attack and NaN-safe', () => {
  expect(advanceMobFsmTimer(idle, 0.5)).toEqual({ kind: 'idle', timer: 1.5 });
  expect(advanceMobFsmTimer(chase, 0.5)).toEqual(chase);
  expect(advanceMobFsmTimer(idle, Number.NaN)).toEqual(idle);
  expect(initialMobFsm(1)).toEqual({ kind: 'idle', timer: 1 });
});

test('MobSystem.hurt rejects NaN/Infinity damage instead of making the mob immortal', () => {
  const system = new MobSystem({ passivesEnabled: false });
  const pig = system.spawn('pig', { x: 5, y: 0, z: 0 });
  expect(system.hurt(pig.id, Number.NaN, { x: 0, y: 0, z: 0 })).toBeNull();
  expect(system.hurt(pig.id, Number.POSITIVE_INFINITY, { x: 0, y: 0, z: 0 })).toBeNull();
  expect(pig.health).toBe(pig.maxHealth);
  expect(pig.dead).toBe(false);
  expect(system.hurt(pig.id, 2, { x: 0, y: 0, z: 0 })?.died).toBe(false);
  expect(pig.state).toBe('flee');
  expect(pig.fsm.kind).toBe('flee');
});

test('arrow does not hit a target through a wall corner in the same sub-step', async () => {
  const { bodyTarget, createArrow, stepArrow } = await import('../src/domain/combat');
  // Wall voxel at x=1 (only z<0 half is irrelevant; voxel is solid), target
  // just behind it. Arrow crosses the voxel boundary before the target box.
  const arrow = createArrow({ x: 0.9, y: 0.5, z: 0.5 }, { x: 1, y: 0, z: 0 }, 1, 'player');
  const target = bodyTarget(7, { x: 1.6, y: 0, z: 0.5 }, 0.6, 1.8);
  let current = arrow;
  let hit = null as ReturnType<typeof stepArrow>['hit'];
  for (let i = 0; i < 10 && !hit; i++) {
    const stepped = stepArrow(current, 1 / 60, { isSolid: wallAtX1, targets: [target] });
    current = stepped.arrow;
    hit = stepped.hit;
  }
  expect(hit?.kind).toBe('block');
});

test('moveStackBetween cannot split or merge a durability stack (wear duplication)', async () => {
  const { moveStackBetween, spillForState } = await import('../src/domain/interact');
  const worn = [{ itemId: 'iron-pickaxe', count: 2, durability: 10 }, null] as ({
    itemId: string;
    count: number;
    durability?: number;
  } | null)[];
  const dest: typeof worn = [null, null];
  expect(moveStackBetween(worn, 0, dest, 0, 1)).toBe(false); // partial split refused
  expect(moveStackBetween(worn, 0, dest, 0)).toBe(true); // whole move keeps wear
  expect(dest[0]).toEqual({ itemId: 'iron-pickaxe', count: 2, durability: 10 });
  const mergeDest: typeof worn = [{ itemId: 'iron-pickaxe', count: 1 }, null];
  expect(moveStackBetween(dest, 0, mergeDest, 0)).toBe(false);
  // Broken/fractional stacks do not spill from a broken chest.
  expect(
    spillForState({
      kind: 'chest',
      slots: [
        { itemId: 'iron-pickaxe', count: 1, durability: 0 },
        { itemId: 'coal', count: 1.5 },
        { itemId: 'coal', count: 3 },
      ],
    }),
  ).toEqual([{ itemId: 'coal', count: 3 }]);
});

test('vitals policy gates damage/hunger; eat while dead refused; timer overflow kept', async () => {
  const { Vitals } = await import('../src/domain/vitals');
  const { GAME_MODE_POLICY } = await import('../src/config/game-mode');
  const creative = new Vitals(20, 20, GAME_MODE_POLICY.creative);
  expect(creative.damage(5)).toBe(0);
  creative.tick(1000, 1);
  expect(creative.hunger).toBe(20);
  const dead = new Vitals(0, 10);
  expect(dead.eat(5)).toBe(false);
  const hungry = new Vitals(20, 20);
  hungry.tick(200, 0); // 200*0.35=70s of drain timer -> at least one hunger point, remainder kept
  expect(hungry.hunger).toBeLessThan(20);
});

test('block-entities load canonicalises keys and rejects NaN crop/fluid state', async () => {
  const { BlockEntities } = await import('../src/domain/block-entities');
  const entities = new BlockEntities();
  entities.load({
    '01,2,3': { kind: 'crop', stage: Number.NaN },
    '1e2,0,0': { kind: 'fluid', level: Number.NaN, source: false },
  });
  expect(entities.get(1, 2, 3)).toEqual({ kind: 'crop', stage: 0 });
  expect(entities.get(100, 0, 0)).toEqual({ kind: 'fluid', level: 0, source: false });
  const snapshot = entities.serialize();
  const crop = snapshot['1,2,3'];
  if (crop?.kind === 'crop') crop.stage = 3;
  expect(entities.get(1, 2, 3)).toEqual({ kind: 'crop', stage: 0 });
});
