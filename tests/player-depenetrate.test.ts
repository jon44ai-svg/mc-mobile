import { describe, expect, it } from 'vitest';

import type { ISolidityProbe } from '../src/domain/contracts';
import { Player, type PlayerConfig } from '../src/domain/player';

/**
 * Regression companion to Jo's 2026-12-19 screenshots: the player was
 * embedded in solid terrain at y=10 with the surface at y=17.
 * moveBodyAxis snapping assumes a free start position, so an embedded
 * player could not move in any direction — a softlock. Depenetration
 * existed only on save load; normal updates must rescue too.
 */

const CFG: PlayerConfig = Object.freeze({
  width: 0.6,
  height: 1.8,
  eye: 1.62,
  speed: 4.5,
  jump: 8.2,
  gravity: 24,
});

const SURFACE_Y = 17;
const solidBelowSurface: ISolidityProbe = (_x, y, _z) => y < SURFACE_Y;
const floorPlusFeetBlock: ISolidityProbe = (x, y, z) => y < 10 || (x === 0 && y === 10 && z === 0);

function runFrames(player: Player, frames: number): void {
  for (let i = 0; i < frames; i++) player.update(1 / 60, { x: 0, z: 0 }, false);
}

describe('embedded player rescue', () => {
  it('deep inside terrain (feet y=10, surface y=17): pushed up to the surface', () => {
    const player = new Player(CFG, solidBelowSurface);
    player.pos = { x: -8.5, y: 10, z: 8.5 };
    expect(player.embedded).toBe(true);
    runFrames(player, 120);
    expect(player.embedded).toBe(false);
    expect(player.pos.y).toBeGreaterThanOrEqual(SURFACE_Y - 0.01);
    expect(player.pos.y).toBeLessThan(SURFACE_Y + 1);
    expect(player.onGround).toBe(true);
  });

  it('shallow embed (block fallen into the feet cell): nudged free', () => {
    const player = new Player(CFG, floorPlusFeetBlock);
    player.pos = { x: 0.5, y: 10, z: 0.5 };
    expect(player.embedded).toBe(true);
    runFrames(player, 120);
    expect(player.embedded).toBe(false);
    expect(player.pos.y).toBeGreaterThanOrEqual(10.99);
    expect(player.pos.y).toBeLessThan(12);
  });

  it('normal fall/land is untouched by the rescue', () => {
    const player = new Player(CFG, solidBelowSurface);
    player.pos = { x: 0.5, y: 25, z: 0.5 };
    runFrames(player, 180);
    expect(player.embedded).toBe(false);
    expect(player.onGround).toBe(true);
    expect(player.pos.y).toBeGreaterThanOrEqual(SURFACE_Y - 0.01);
    expect(player.pos.y).toBeLessThan(SURFACE_Y + 0.5);
  });
});
