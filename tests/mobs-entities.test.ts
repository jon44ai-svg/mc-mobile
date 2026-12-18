import { expect, test } from 'vitest';

import type { GameEvent, ISolidityProbe, Vec3 } from '../src/domain/contracts';
import { EntityBody, MobSystem, type MobUpdateContext } from '../src/domain/entities';
import { Rng } from '../src/domain/rng';

const flatFloor: ISolidityProbe = (_x, y, _z) => y < 0;
const stepWorld: ISolidityProbe = (x, y) => y < 0 || (x === 2 && y === 0);
const wallWorld: ISolidityProbe = (x, y) => y < 0 || (x === 2 && (y === 0 || y === 1));

function ctx(overrides: Partial<MobUpdateContext> = {}): MobUpdateContext {
  return {
    isSolid: flatFloor,
    surfaceY: () => 0,
    surfaceBlockId: () => 1, // grass
    playerPos: { x: 0, y: 0, z: 0 },
    isNight: false,
    rng: new Rng(42),
    ...overrides,
  };
}

function run(system: MobSystem, seconds: number, context: MobUpdateContext): GameEvent[] {
  const events: GameEvent[] = [];
  const dt = 0.05;
  for (let t = 0; t < seconds; t += dt) events.push(...system.update(dt, context));
  return events;
}

test('passives spawn by day on grass up to the cap, never hostiles', () => {
  const system = new MobSystem({ despawnDistance: 1000 });
  const events = run(system, 40, ctx());
  expect(system.countTemperament('passive')).toBe(10);
  expect(system.countTemperament('hostile')).toBe(0);
  expect(events.filter((e) => e.type === 'mob-spawned').length).toBeGreaterThanOrEqual(10);
  for (const mob of system.all()) expect(mob.hostile).toBe(false);
});

test('passives do not spawn off grass', () => {
  const system = new MobSystem();
  run(system, 10, ctx({ surfaceBlockId: () => 2 })); // dirt surface
  expect(system.count()).toBe(0);
});

test('hostiles spawn at night up to their cap; passives do not spawn at night', () => {
  const system = new MobSystem({ despawnDistance: 1000 });
  run(system, 30, ctx({ isNight: true }));
  expect(system.countTemperament('hostile')).toBe(6);
  expect(system.countTemperament('passive')).toBe(0);
});

test('hostilesEnabled=false (creative) suppresses night spawning', () => {
  const system = new MobSystem({ hostilesEnabled: false });
  run(system, 10, ctx({ isNight: true }));
  expect(system.count()).toBe(0);
});

test('spawn distance respects the minimum from the player', () => {
  const system = new MobSystem({ despawnDistance: 1000, minSpawnDistance: 12 });
  const events = system.update(0.05, ctx());
  expect(events.some((e) => e.type === 'mob-spawned')).toBe(true);
  const mob = system.all()[0];
  expect(mob).toBeDefined();
  expect(Math.hypot(mob?.pos.x ?? 0, mob?.pos.z ?? 0)).toBeGreaterThanOrEqual(11.9);
});

function wanderSnapshot(): string {
  const system = new MobSystem({ despawnDistance: 1000 });
  run(system, 12, ctx({ rng: new Rng(7) }));
  return system
    .all()
    .map((m) => `${m.kind}:${m.pos.x.toFixed(4)},${m.pos.y.toFixed(4)},${m.pos.z.toFixed(4)}:${m.state}`)
    .join('|');
}

test('wander is deterministic for a fixed seed', () => {
  expect(wanderSnapshot()).toBe(wanderSnapshot());
});

test('a wandering mob actually moves', () => {
  const system = new MobSystem({ passivesEnabled: false });
  const pig = system.spawn('pig', { x: 5, y: 0, z: 5 }, new Rng(3));
  const start = { ...pig.pos };
  run(system, 10, ctx({ rng: new Rng(3) }));
  expect(Math.hypot(pig.pos.x - start.x, pig.pos.z - start.z)).toBeGreaterThan(0.5);
});

test('wanderers avoid walking off a cliff', () => {
  const system = new MobSystem({ passivesEnabled: false, despawnDistance: 1000 });
  const pig = system.spawn('pig', { x: 0, y: 0, z: 0 });
  pig.dispatch({ type: 'timer-expired', idleSeconds: 0, wanderSeconds: 30, wanderYaw: -Math.PI / 2 });
  pig.faceYaw(-Math.PI / 2); // facing +x
  const cliff: Partial<MobUpdateContext> = {
    surfaceY: (x) => (x > 2 ? -12 : 0),
    playerPos: { x: -20, y: 0, z: 0 },
  };
  run(system, 4, ctx(cliff));
  expect(pig.pos.x).toBeLessThan(2.2);
});

test('hurt passive flees away from the attacker', () => {
  const system = new MobSystem({ passivesEnabled: false });
  const pig = system.spawn('pig', { x: 5, y: 0, z: 0 });
  const result = system.hurt(pig.id, 2, { x: 0, y: 0, z: 0 });
  expect(result?.died).toBe(false);
  expect(pig.state).toBe('flee');
  run(system, 1.5, ctx({ rng: new Rng(9) }));
  expect(pig.pos.x).toBeGreaterThan(6);
});

test('hostile chases the player and attacks on cooldown', () => {
  const system = new MobSystem({ hostilesEnabled: false });
  const zombie = system.spawn('zombie', { x: 9, y: 0, z: 0 });
  const hitTimes: number[] = [];
  const amounts: number[] = [];
  let now = 0;
  const context = ctx({
    isNight: true,
    rng: new Rng(11),
    damagePlayer: (amount) => {
      hitTimes.push(now);
      amounts.push(amount);
    },
  });
  const events: GameEvent[] = [];
  for (let t = 0; t < 8; t += 0.05) {
    now = t;
    events.push(...system.update(0.05, context));
  }
  expect(Math.hypot(zombie.pos.x, zombie.pos.z)).toBeLessThanOrEqual(2.1);
  expect(zombie.state).toBe('attack');
  expect(hitTimes.length).toBeGreaterThanOrEqual(2);
  expect(amounts.every((a) => a === 3)).toBe(true);
  for (let i = 1; i < hitTimes.length; i++) {
    expect((hitTimes[i] ?? 0) - (hitTimes[i - 1] ?? 0)).toBeGreaterThanOrEqual(0.95);
  }
  expect(events.filter((e) => e.type === 'hurt').length).toBe(hitTimes.length);
});

test('hurt hostile aggros even from beyond perception range', () => {
  const system = new MobSystem({ hostilesEnabled: false, despawnDistance: 1000 });
  const zombie = system.spawn('zombie', { x: 30, y: 0, z: 0 });
  system.hurt(zombie.id, 1, { x: 0, y: 0, z: 0 });
  expect(zombie.state).toBe('chase');
});

test('lethal hurt removes the mob and rolls drops', () => {
  const system = new MobSystem();
  const chicken = system.spawn('chicken', { x: 3, y: 0, z: 0 });
  const result = system.hurt(chicken.id, 99, { x: 0, y: 0, z: 0 }, new Rng(5));
  expect(result?.died).toBe(true);
  expect(result?.drops.some((d) => d.itemId === 'egg' && d.count >= 1)).toBe(true);
  expect(result?.events).toEqual([{ type: 'mob-died', kind: 'chicken' }]);
  expect(system.get(chicken.id)).toBeUndefined();
  expect(system.hurt(chicken.id, 1, { x: 0, y: 0, z: 0 })).toBeNull();
  expect(system.hurt(99999, 1, { x: 0, y: 0, z: 0 })).toBeNull();

  const pig = system.spawn('pig', { x: 3, y: 0, z: 0 });
  const pigResult = system.hurt(pig.id, 99, { x: 0, y: 0, z: 0 }, new Rng(5));
  const meat = pigResult?.drops.find((d) => d.itemId === 'meat');
  expect(meat?.count).toBeGreaterThanOrEqual(1);
});

test('hostiles despawn silently at dawn; passives remain', () => {
  const system = new MobSystem({ passivesEnabled: false, hostilesEnabled: false });
  system.spawn('zombie', { x: 5, y: 0, z: 0 });
  system.spawn('pig', { x: 6, y: 0, z: 0 });
  run(system, 0.2, ctx({ isNight: true }));
  expect(system.count()).toBe(2);
  const events = run(system, 0.2, ctx({ isNight: false }));
  expect(system.countTemperament('hostile')).toBe(0);
  expect(system.countTemperament('passive')).toBe(1);
  expect(events.some((e) => e.type === 'mob-died')).toBe(false);
});

test('mobs far from the player despawn', () => {
  const system = new MobSystem({ passivesEnabled: false, despawnDistance: 20 });
  system.spawn('pig', { x: 30, y: 0, z: 0 });
  system.update(0.05, ctx());
  expect(system.count()).toBe(0);
});

test('ambient mob sounds are emitted near the player', () => {
  const system = new MobSystem({ passivesEnabled: false });
  const pig = system.spawn('pig', { x: 4, y: 0, z: 0 });
  pig.resetSoundTimer(0.01);
  const events = system.update(0.05, ctx());
  expect(events).toContainEqual({ type: 'mob-sound', kind: 'pig' });
});

test('EntityBody falls, lands, and auto-steps one block but not two', () => {
  const falling = new EntityBody({ x: 0.5, y: 5, z: 0.5 }, { width: 0.6, height: 0.9 });
  for (let i = 0; i < 120; i++) falling.step(1 / 60, { x: 0, y: 0, z: 0 }, flatFloor);
  expect(falling.onGround).toBe(true);
  expect(falling.pos.y).toBeGreaterThanOrEqual(0);
  expect(falling.pos.y).toBeLessThan(0.5);

  const stepper = new EntityBody({ x: 0.5, y: 0, z: 0.5 }, { width: 0.6, height: 0.9 });
  stepper.state.onGround = true;
  let stepped = false;
  for (let i = 0; i < 180; i++) {
    const r = stepper.step(1 / 60, { x: 2, y: 0, z: 0 }, stepWorld);
    stepped = stepped || r.steppedUp;
  }
  expect(stepped).toBe(true);
  expect(stepper.pos.x).toBeGreaterThan(3);

  const blocked = new EntityBody({ x: 0.5, y: 0, z: 0.5 }, { width: 0.6, height: 0.9 });
  blocked.state.onGround = true;
  for (let i = 0; i < 180; i++) blocked.step(1 / 60, { x: 2, y: 0, z: 0 }, wallWorld);
  expect(blocked.pos.x).toBeLessThan(2);
});

test('EntityBody knockback moves the body away and decays', () => {
  const body = new EntityBody({ x: 5, y: 0, z: 0 }, { width: 0.6, height: 0.9 });
  body.state.onGround = true;
  body.applyKnockback({ x: 0, y: 0, z: 0 } satisfies Vec3);
  for (let i = 0; i < 60; i++) body.step(1 / 60, { x: 0, y: 0, z: 0 }, flatFloor);
  expect(body.pos.x).toBeGreaterThan(5.3);
  expect(Math.abs(body.vel.x)).toBeLessThan(0.2);
});
