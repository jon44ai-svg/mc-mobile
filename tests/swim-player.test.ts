import { describe, expect, test } from 'vitest';

import { SWIM } from '../src/config/swim';
import type { ISolidityProbe, Vec2 } from '../src/domain/contracts';
import { Player, type MoveOptions, type PlayerConfig } from '../src/domain/player';
import { takePendingDrownDamage } from '../src/domain/swim-air';

const CFG: PlayerConfig = Object.freeze({
  width: 0.6,
  height: 1.8,
  eye: 1.62,
  speed: 4.5,
  jump: 8.2,
  gravity: 24,
  swimSpeed: 3.2,
  stepHeight: 1.01,
});

const SURFACE_Y = 10;
const floorOnly: ISolidityProbe = (_x, y, _z) => y < 0;

/** Options for a body whose feet are at pos.y in a pond at SURFACE_Y. */
function pondOptions(player: Player, extra: MoveOptions = {}): MoveOptions {
  return {
    inLiquid: player.pos.y < SURFACE_Y,
    headInLiquid: player.pos.y + CFG.eye < SURFACE_Y,
    liquidSurfaceY: SURFACE_Y,
    ...extra,
  };
}

function runPond(player: Player, seconds: number, move: Vec2 = { x: 0, z: 0 }, jump = false, extra: MoveOptions = {}): void {
  const dt = 1 / 60;
  for (let i = 0; i < Math.round(seconds / dt); i++) player.update(dt, move, jump, pondOptions(player, extra));
}

describe('buoyancy and bobbing', () => {
  test('idle body floats up from depth and settles at equilibrium, eye above water', () => {
    const p = new Player(CFG, floorOnly);
    p.pos = { x: 0.5, y: SURFACE_Y - 6, z: 0.5 };
    runPond(p, 8);
    const equilibriumY = SURFACE_Y - SWIM.equilibriumSubmergedFraction * CFG.height;
    expect(Math.abs(p.pos.y - equilibriumY), `y=${p.pos.y} equilibrium=${equilibriumY}`).toBeLessThan(0.35);
    expect(p.pos.y + CFG.eye, 'eye above surface').toBeGreaterThan(SURFACE_Y);
    expect(p.swim.headInLiquid).toBe(false);
  });

  test('surface bobbing oscillates around equilibrium instead of freezing', () => {
    const p = new Player(CFG, floorOnly);
    p.pos = { x: 0.5, y: SURFACE_Y - SWIM.equilibriumSubmergedFraction * CFG.height, z: 0.5 };
    const samples: number[] = [];
    const dt = 1 / 60;
    for (let i = 0; i < 60 * 6; i++) {
      p.update(dt, { x: 0, z: 0 }, false, pondOptions(p));
      if (i > 60 * 3) samples.push(p.pos.y);
    }
    const spread = Math.max(...samples) - Math.min(...samples);
    expect(spread, `bob spread=${spread}`).toBeGreaterThan(0.03);
    expect(spread, `bob spread=${spread} stays gentle`).toBeLessThan(0.6);
  });

  test('boolean fallback (no surface Y): submerged rises, head-out bobs in place', () => {
    const p = new Player(CFG, floorOnly);
    p.pos = { x: 0.5, y: 4, z: 0.5 };
    for (let i = 0; i < 120; i++) p.update(1 / 60, { x: 0, z: 0 }, false, { inLiquid: true, headInLiquid: true });
    expect(p.pos.y, 'rose while submerged').toBeGreaterThan(5.5);
    const before = p.pos.y;
    for (let i = 0; i < 180; i++) p.update(1 / 60, { x: 0, z: 0 }, false, { inLiquid: true, headInLiquid: false });
    expect(Math.abs(p.pos.y - before), 'head-out stays near start (bob, no sink/rise)').toBeLessThan(0.5);
  });

  test('plunge entry decelerates, does not hit the pond floor hard, and splashes', () => {
    const p = new Player(CFG, floorOnly);
    p.pos = { x: 0.5, y: SURFACE_Y + 4, z: 0.5 };
    runPond(p, 3);
    expect(p.pos.y, 'floated back near surface').toBeGreaterThan(SURFACE_Y - 2.5);
    expect(p.lastLandingImpact).toBe(0);
    expect(p.swim.lastSplash?.kind).toBe('enter');
    expect(p.swim.lastSplash?.intensity ?? 0).toBeGreaterThan(0.3);
  });
});

describe('swim speed, drag, controls', () => {
  test('horizontal swim drags up to swim speed, slower than walking; sprint-swim is faster', () => {
    const swimmer = new Player(CFG, floorOnly);
    swimmer.pos = { x: 0.5, y: SURFACE_Y - 3, z: 0.5 };
    swimmer.yaw = 0;
    runPond(swimmer, 0.25, { x: 0, z: 1 });
    const earlySpeed = Math.abs(swimmer.swim.horizontalVelocity.z);
    expect(earlySpeed, 'drag: not instant full speed').toBeLessThan(SWIM.speedBlocksPerSecond * 0.85);
    runPond(swimmer, 3, { x: 0, z: 1 });
    expect(Math.abs(swimmer.swim.horizontalVelocity.z)).toBeCloseTo(SWIM.speedBlocksPerSecond, 1);
    expect(SWIM.speedBlocksPerSecond).toBeLessThan(CFG.speed);

    const sprinter = new Player(CFG, floorOnly);
    sprinter.pos = { x: 0.5, y: SURFACE_Y - 3, z: 0.5 };
    sprinter.yaw = 0;
    runPond(sprinter, 3, { x: 0, z: 1 }, false, { sprint: true });
    expect(Math.abs(sprinter.swim.horizontalVelocity.z)).toBeCloseTo(
      SWIM.speedBlocksPerSecond * SWIM.sprintMultiplier,
      1,
    );
  });

  test('jump rises, descend dives, both together cancel to buoyancy', () => {
    const riser = new Player(CFG, floorOnly);
    riser.pos = { x: 0.5, y: SURFACE_Y - 6, z: 0.5 };
    runPond(riser, 1, { x: 0, z: 0 }, true);
    expect(riser.vel.y).toBeGreaterThan(2);

    const diver = new Player(CFG, floorOnly);
    diver.pos = { x: 0.5, y: SURFACE_Y - 2, z: 0.5 };
    runPond(diver, 1, { x: 0, z: 0 }, false, { downHeld: true });
    expect(diver.vel.y).toBeLessThan(-2);
    expect(diver.pos.y).toBeLessThan(SURFACE_Y - 3.5);
  });

  test('looking down while swimming forward steers down; looking up steers up', () => {
    const down = new Player(CFG, floorOnly);
    down.pos = { x: 0.5, y: SURFACE_Y - 5, z: 0.5 };
    down.pitch = -1;
    runPond(down, 2, { x: 0, z: 1 });
    const level = new Player(CFG, floorOnly);
    level.pos = { x: 0.5, y: SURFACE_Y - 5, z: 0.5 };
    level.pitch = 0;
    runPond(level, 2, { x: 0, z: 1 });
    expect(down.pos.y, `down=${down.pos.y} level=${level.pos.y}`).toBeLessThan(level.pos.y - 0.5);
  });
});

describe('exit-water assist', () => {
  test('swimming into a 1-block bank while holding jump climbs onto it', () => {
    // Pond floor y<8 solid; bank column x>=2 solid up to y<9 (top at 9),
    // water surface at 9: bank top is 1 block above the pond floor top.
    const bankWorld: ISolidityProbe = (x, y, _z) => y < 8 || (x >= 2 && y < 9);
    const p = new Player(CFG, bankWorld);
    p.pos = { x: 0.5, y: 8.4, z: 0.5 };
    p.yaw = -Math.PI / 2; // forward = +x
    const dt = 1 / 60;
    for (let i = 0; i < 60 * 5; i++) {
      p.update(dt, { x: 0, z: 1 }, true, {
        inLiquid: p.pos.x < 2 && p.pos.y < 9,
        headInLiquid: p.pos.x < 2 && p.pos.y + CFG.eye < 9,
        liquidSurfaceY: 9,
      });
    }
    expect(p.pos.x, `climbed onto bank, x=${p.pos.x}`).toBeGreaterThan(2.2);
    expect(p.pos.y, `standing on bank top, y=${p.pos.y}`).toBeGreaterThan(8.9);
  });

  test('without jump held, the bank blocks the swimmer', () => {
    const bankWorld: ISolidityProbe = (x, y, _z) => y < 8 || (x >= 2 && y < 9);
    const p = new Player(CFG, bankWorld);
    p.pos = { x: 0.5, y: 8.4, z: 0.5 };
    p.yaw = -Math.PI / 2;
    const dt = 1 / 60;
    for (let i = 0; i < 60 * 3; i++) {
      p.update(dt, { x: 0, z: 1 }, false, { inLiquid: true, headInLiquid: false, liquidSurfaceY: 9 });
    }
    expect(p.pos.x, `still in pond, x=${p.pos.x}`).toBeLessThan(2);
  });
});

describe('air and drowning', () => {
  test('air drains submerged, refills fast above water, drowning ticks after empty', () => {
    const p = new Player(CFG, floorOnly);
    p.pos = { x: 0.5, y: SURFACE_Y - 5, z: 0.5 };
    runPond(p, SWIM.airCapacitySeconds - 1, { x: 0, z: 0 }, false, { downHeld: true });
    expect(p.swim.airSeconds).toBeGreaterThan(0.5);
    expect(takePendingDrownDamage(p.swim)).toBe(0);
    runPond(p, 1 + SWIM.drownIntervalSeconds + 0.1, { x: 0, z: 0 }, false, { downHeld: true });
    expect(p.swim.airSeconds).toBe(0);
    expect(takePendingDrownDamage(p.swim)).toBe(SWIM.drownDamage);
    runPond(p, SWIM.drownIntervalSeconds, { x: 0, z: 0 }, false, { downHeld: true });
    expect(takePendingDrownDamage(p.swim)).toBe(SWIM.drownDamage);
    // Surface: refill is much faster than drain.
    p.pos.y = SURFACE_Y + 4;
    runPond(p, 0.8);
    expect(p.swim.airSeconds).toBeGreaterThan(SWIM.airCapacitySeconds * 0.35);
  });

  test('creative (takesDamage false) never loses air or drowns', () => {
    const p = new Player(CFG, floorOnly);
    p.pos = { x: 0.5, y: SURFACE_Y - 5, z: 0.5 };
    runPond(p, SWIM.airCapacitySeconds + 10, { x: 0, z: 0 }, false, { takesDamage: false, downHeld: true });
    expect(p.swim.airSeconds).toBe(SWIM.airCapacitySeconds);
    expect(takePendingDrownDamage(p.swim)).toBe(0);
  });

  test('underwater factor eases in and out for tint/fog hooks', () => {
    const p = new Player(CFG, floorOnly);
    p.pos = { x: 0.5, y: SURFACE_Y - 5, z: 0.5 };
    runPond(p, 0.1, { x: 0, z: 0 }, false, { downHeld: true });
    expect(p.swim.underwaterFactor).toBeGreaterThan(0.2);
    expect(p.swim.underwaterFactor).toBeLessThan(1);
    runPond(p, 1, { x: 0, z: 0 }, false, { downHeld: true });
    expect(p.swim.underwaterFactor).toBe(1);
    p.pos.y = SURFACE_Y + 3;
    runPond(p, 0.5);
    expect(p.swim.underwaterFactor).toBeLessThan(0.05);
  });
});
