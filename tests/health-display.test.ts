import { describe, expect, it } from 'vitest';

import { GAME_MODE_POLICY } from '../src/config/game-mode';
import { MOB_HEALTH_BAR_VISIBLE_MS } from '../src/config/health';
import { deathCauseText, mobHealthBarVisible, mobHealthFraction, projectToScreen } from '../src/domain/combat';
import { damageBearingRad, damageFlashOpacity, isLowHealth, pipFills, pipKind, regenState } from '../src/domain/vitals';

const survival = GAME_MODE_POLICY.survival;
const creative = GAME_MODE_POLICY.creative;

describe('half-heart pip mapping', () => {
  it('1 HP is a half heart, 2 HP a full heart, 0 empty', () => {
    expect(pipFills(1, 20)[0]).toBe(0.5);
    expect(pipKind(pipFills(1, 20)[0] ?? -1)).toBe('half');
    expect(pipFills(2, 20)).toEqual([1, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(pipFills(0, 20).every((fill) => fill === 0)).toBe(true);
    expect(pipFills(20, 20).every((fill) => fill === 1)).toBe(true);
  });

  it('odd health leaves exactly one half pip; fractional damage shows a sliver', () => {
    const fills = pipFills(13, 20);
    expect(fills.filter((fill) => fill === 1)).toHaveLength(6);
    expect(fills[6]).toBe(0.5);
    expect(pipFills(12.4, 20)[6]).toBeCloseTo(0.2);
  });

  it('hunger half pips work the same (regen drains 0.5 hunger)', () => {
    expect(pipFills(17.5, 20)[8]).toBe(0.75);
    expect(pipFills(19, 20)[9]).toBe(0.5);
  });

  it('clamps out-of-range and non-finite values', () => {
    expect(pipFills(99, 20).every((fill) => fill === 1)).toBe(true);
    expect(pipFills(Number.NaN, 20).every((fill) => fill === 0)).toBe(true);
  });
});

describe('regen / hunger interplay state', () => {
  it('regenerating only at hunger >= 18 with health missing', () => {
    expect(regenState(10, 18, survival)).toBe('regenerating');
    expect(regenState(10, 17.5, survival)).toBe('blocked-by-hunger');
    expect(regenState(20, 20, survival)).toBe('full');
    expect(regenState(20, 10, survival)).toBe('full');
  });

  it('starving at zero hunger, dead at zero health', () => {
    expect(regenState(10, 0, survival)).toBe('starving');
    expect(regenState(0, 0, survival)).toBe('dead');
  });

  it('creative never regenerates or starves (vitals hidden anyway)', () => {
    expect(regenState(10, 0, creative)).toBe('blocked-by-hunger');
    expect(regenState(20, 20, creative)).toBe('full');
  });
});

describe('low health + damage flash', () => {
  it('low at <= 6 HP, not when dead or healthy', () => {
    expect(isLowHealth(6)).toBe(true);
    expect(isLowHealth(1)).toBe(true);
    expect(isLowHealth(7)).toBe(false);
    expect(isLowHealth(0)).toBe(false);
  });

  it('flash is strongest immediately, decays to zero, scales with amount', () => {
    expect(damageFlashOpacity(4, 0)).toBeGreaterThan(damageFlashOpacity(1, 0));
    expect(damageFlashOpacity(4, 250)).toBeLessThan(damageFlashOpacity(4, 0));
    expect(damageFlashOpacity(4, 500)).toBe(0);
    expect(damageFlashOpacity(0, 0)).toBe(0);
    expect(damageFlashOpacity(4, -1)).toBe(0);
  });

  it('bearing: ahead 0, right +PI/2, behind PI (yaw 0 faces -z)', () => {
    const player = { x: 0, y: 64, z: 0 };
    expect(damageBearingRad(player, { x: 0, y: 64, z: -5 }, 0)).toBeCloseTo(0);
    expect(damageBearingRad(player, { x: 5, y: 64, z: 0 }, 0)).toBeCloseTo(Math.PI / 2);
    expect(damageBearingRad(player, { x: -5, y: 64, z: 0 }, 0)).toBeCloseTo(-Math.PI / 2);
    expect(Math.abs(damageBearingRad(player, { x: 0, y: 64, z: 5 }, 0) ?? 0)).toBeCloseTo(Math.PI);
    // Facing +x (yaw -PI/2): a source at +x is ahead.
    expect(damageBearingRad(player, { x: 5, y: 64, z: 0 }, -Math.PI / 2)).toBeCloseTo(0);
  });

  it('no bearing for directionless damage at the player (fall/lava)', () => {
    expect(damageBearingRad({ x: 1, y: 2, z: 3 }, { x: 1, y: 2, z: 3 }, 0)).toBeNull();
  });
});

describe('mob health bar visibility window', () => {
  const base = { health: 10, aimed: false, lastDamagedAtMs: 1000, nowMs: 1000 };

  it('shows on damage, hides after the window, shows while aimed', () => {
    expect(mobHealthBarVisible(base)).toBe(true);
    expect(mobHealthBarVisible({ ...base, nowMs: 1000 + MOB_HEALTH_BAR_VISIBLE_MS })).toBe(true);
    expect(mobHealthBarVisible({ ...base, nowMs: 1001 + MOB_HEALTH_BAR_VISIBLE_MS })).toBe(false);
    expect(mobHealthBarVisible({ ...base, aimed: true, lastDamagedAtMs: null })).toBe(true);
    expect(mobHealthBarVisible({ ...base, lastDamagedAtMs: null })).toBe(false);
  });

  it('never shows for a dead mob (death clarity is particles/drops, not a 0 bar)', () => {
    expect(mobHealthBarVisible({ ...base, health: 0, aimed: true })).toBe(false);
  });

  it('fraction clamps', () => {
    expect(mobHealthFraction(5, 20)).toBe(0.25);
    expect(mobHealthFraction(-3, 20)).toBe(0);
    expect(mobHealthFraction(5, 0)).toBe(0);
  });
});

describe('mob bar projection', () => {
  const view = { eye: { x: 0, y: 65, z: 0 }, yaw: 0, pitch: 0, fovRad: Math.PI / 2, aspect: 1 };

  it('point ahead centers; right/up offset correctly; behind is null', () => {
    expect(projectToScreen({ x: 0, y: 65, z: -10 }, view)).toMatchObject({ x: 0.5, y: 0.5 });
    const right = projectToScreen({ x: 10, y: 65, z: -10 }, view);
    expect(right?.x).toBeCloseTo(1);
    const above = projectToScreen({ x: 0, y: 75, z: -10 }, view);
    expect(above?.y).toBeCloseTo(0);
    expect(projectToScreen({ x: 0, y: 65, z: 10 }, view)).toBeNull();
  });
});

describe('death cause text', () => {
  it('known causes read as sentences; unknown/null stay readable', () => {
    expect(deathCauseText('fall')).toContain('fell');
    expect(deathCauseText('zombie')).toContain('zombie');
    expect(deathCauseText('cactus')).toBe('Killed by cactus.');
    expect(deathCauseText(null)).toBe('You died.');
  });
});
