import { describe, expect, test } from 'vitest';

import { SWIM } from '../src/config/swim';
import type { GameEvent, ISolidityProbe } from '../src/domain/contracts';
import { updateMob, type MobSwimContext } from '../src/domain/entities/ai';
import { EntityBody } from '../src/domain/entities/entity-body';
import { Mob } from '../src/domain/entities/mob';
import { Rng } from '../src/domain/rng';

const SURFACE_Y = 10;
const floorOnly: ISolidityProbe = (_x, y, _z) => y < 0;
const still = { x: 0, y: 0, z: 0 };
/** Pond floor top at 8; bank column x>=2 top at 9; water surface at 9. */
const bankWorld: ISolidityProbe = (x, y, _z) => y < 8 || (x >= 2 && y < 9);

describe('mob body buoyancy', () => {
  test('a pig dropped deep floats to the surface equilibrium and bobs', () => {
    const pig = new EntityBody({ x: 0.5, y: SURFACE_Y - 5, z: 0.5 }, { width: 0.9, height: 0.9 });
    for (let i = 0; i < 60 * 8; i++) pig.step(1 / 60, still, floorOnly, SURFACE_Y);
    const equilibriumY = SURFACE_Y - SWIM.mobEquilibriumSubmergedFraction * 0.9;
    expect(Math.abs(pig.pos.y - equilibriumY), `y=${pig.pos.y}`).toBeLessThan(0.25);
    expect(pig.pos.y + 0.9, 'head above water').toBeGreaterThan(SURFACE_Y);
    const samples: number[] = [];
    for (let i = 0; i < 60 * 4; i++) {
      pig.step(1 / 60, still, floorOnly, SURFACE_Y);
      samples.push(pig.pos.y);
    }
    expect(Math.max(...samples) - Math.min(...samples), 'bobbing').toBeGreaterThan(0.01);
  });

  test('without a liquid surface the body still sinks (dry physics unchanged)', () => {
    const pig = new EntityBody({ x: 0.5, y: 5, z: 0.5 }, { width: 0.9, height: 0.9 });
    for (let i = 0; i < 60 * 2; i++) pig.step(1 / 60, still, floorOnly);
    expect(pig.pos.y).toBeLessThan(0.1);
    expect(pig.onGround).toBe(true);
  });

  test('swimming wish is dragged slower than walking', () => {
    const pig = new EntityBody({ x: 0.5, y: SURFACE_Y - 0.5, z: 0.5 }, { width: 0.9, height: 0.9 });
    pig.step(1 / 60, { x: 2.2, y: 0, z: 0 }, floorOnly, SURFACE_Y);
    expect(pig.vel.x).toBeCloseTo(2.2 * SWIM.mobHorizontalDragMultiplier, 5);
  });
});

function pondContext(extra: Partial<MobSwimContext> = {}): MobSwimContext {
  return {
    isSolid: floorOnly,
    surfaceY: () => 0,
    playerPos: { x: 100, y: 0, z: 100 },
    isNight: false,
    rng: new Rng(7),
    liquidAt: (_x, y, _z) => y < SURFACE_Y,
    ...extra,
  };
}

describe('mob AI swimming', () => {
  test('a pig in a pond floats instead of sinking to the floor', () => {
    const pig = new Mob({
      id: 1,
      kind: 'pig',
      pos: { x: 0.5, y: SURFACE_Y - 4, z: 0.5 },
      yaw: 0,
      initialIdleSeconds: 1,
      initialSoundSeconds: 6,
    });
    const events: GameEvent[] = [];
    const ctx = pondContext();
    for (let i = 0; i < 60 * 8; i++) updateMob(pig, 1 / 60, ctx, events);
    expect(pig.pos.y, `floating y=${pig.pos.y}`).toBeGreaterThan(SURFACE_Y - 1);
    expect(pig.health).toBe(pig.maxHealth);
  });

  test('a wandering pig climbs a 1-block bank instead of bobbing against it', () => {
    const pig = new Mob({
      id: 1,
      kind: 'pig',
      pos: { x: 0.5, y: 8.4, z: 0.5 },
      yaw: -Math.PI / 2,
      initialIdleSeconds: 1,
      initialSoundSeconds: 6,
    });
    pig.dispatch({ type: 'timer-expired', idleSeconds: 0, wanderSeconds: 30, wanderYaw: -Math.PI / 2 });
    const events: GameEvent[] = [];
    const ctx = pondContext({
      isSolid: bankWorld,
      surfaceY: (x) => (x >= 2 ? 9 : 8),
      liquidAt: (x, y, _z) => x < 2 && y >= 8 && y < 9,
    });
    for (let i = 0; i < 60 * 6; i++) updateMob(pig, 1 / 60, ctx, events);
    expect(pig.pos.x, `climbed out, x=${pig.pos.x}`).toBeGreaterThan(2.2);
    expect(pig.pos.y, `on bank, y=${pig.pos.y}`).toBeGreaterThan(8.9);
  });
});
