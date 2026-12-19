import { describe, expect, it } from 'vitest';

import { DEFAULT_SETTINGS } from '../src/application/ports';
import { MOB_DAMAGE_NUMBER_MS } from '../src/config/health';
import { mobDamageNumberVisible, mobHealthBarVisible } from '../src/domain/combat';
import { MobSystem } from '../src/domain/entities';
import { HAPTIC_PATTERNS, RATE_LIMIT_MS } from '../src/infrastructure/audio/sound-policy';
import { migrateSettings, serializeSettings, SETTINGS_VERSION } from '../src/presentation/settings-store';

/**
 * v0.4.2 stream A: mob-hit verbosity + sound (Jo 2026-12-19 video:
 * "Mob hit should be more verbose and play sound").
 */

describe('mob hit event', () => {
  it('a non-lethal hit emits mob-hit with kind + amount, not the ambient mob-sound', () => {
    const system = new MobSystem();
    const pig = system.spawn('pig', { x: 3, y: 0, z: 0 });
    const result = system.hurt(pig.id, 2, { x: 0, y: 0, z: 0 });
    expect(result?.died).toBe(false);
    expect(result?.events).toEqual([{ type: 'mob-hit', kind: 'pig', amount: 2 }]);
  });

  it('a lethal hit emits exactly one mob-died (callers must not re-emit)', () => {
    const system = new MobSystem();
    const chicken = system.spawn('chicken', { x: 3, y: 0, z: 0 });
    const result = system.hurt(chicken.id, 999, { x: 0, y: 0, z: 0 });
    expect(result?.died).toBe(true);
    expect(result?.events).toEqual([{ type: 'mob-died', kind: 'chicken' }]);
  });

  it('hit sets a full-strength flash fraction that decays, and knockback moves the mob away', () => {
    const system = new MobSystem();
    const pig = system.spawn('pig', { x: 3, y: 0, z: 0 });
    expect(pig.hurtFlashFraction).toBe(0);
    system.hurt(pig.id, 2, { x: 0, y: 0, z: 0 });
    expect(pig.hurtFlashFraction).toBe(1);
    expect(pig.body.state.knock.x).toBeGreaterThan(0); // away from the attacker at x=0
    pig.advanceTimers(0.175);
    expect(pig.hurtFlashFraction).toBeCloseTo(0.5, 1);
    pig.advanceTimers(1);
    expect(pig.hurtFlashFraction).toBe(0);
  });

  it('hit/kill sounds are rate-limited briefly and carry haptics', () => {
    expect(RATE_LIMIT_MS['mob-hit']).toBeLessThanOrEqual(120);
    expect(RATE_LIMIT_MS['mob-died']).toBeGreaterThan(RATE_LIMIT_MS['mob-hit'] ?? 0);
    expect(HAPTIC_PATTERNS['mob-hit']?.length).toBeGreaterThan(0);
    expect(HAPTIC_PATTERNS['mob-died']?.length).toBeGreaterThan(0);
  });
});

describe('damage number + health bar state', () => {
  it('damage number shows inside its window and hides after', () => {
    const base = { lastDamageAmount: 3, lastDamagedAtMs: 1000 };
    expect(mobDamageNumberVisible({ ...base, nowMs: 1000 })).toBe(true);
    expect(mobDamageNumberVisible({ ...base, nowMs: 1000 + MOB_DAMAGE_NUMBER_MS })).toBe(true);
    expect(mobDamageNumberVisible({ ...base, nowMs: 1001 + MOB_DAMAGE_NUMBER_MS })).toBe(false);
    expect(mobDamageNumberVisible({ ...base, nowMs: 999 })).toBe(false);
  });

  it('no damage number without a positive landed hit', () => {
    expect(mobDamageNumberVisible({ lastDamageAmount: null, lastDamagedAtMs: 0, nowMs: 0 })).toBe(false);
    expect(mobDamageNumberVisible({ lastDamageAmount: 0, lastDamagedAtMs: 0, nowMs: 0 })).toBe(false);
    expect(mobDamageNumberVisible({ lastDamageAmount: 3, lastDamagedAtMs: null, nowMs: 0 })).toBe(false);
  });

  it('health bar outlives the damage number after a hit', () => {
    const atMs = 1000 + MOB_DAMAGE_NUMBER_MS + 1;
    expect(mobHealthBarVisible({ health: 5, aimed: false, lastDamagedAtMs: 1000, nowMs: atMs })).toBe(true);
  });
});

describe('sfx volume default + legacy heal', () => {
  it('the shipped default is audible', () => {
    expect(DEFAULT_SETTINGS.sfxVolume).toBeGreaterThan(0.5);
    expect(DEFAULT_SETTINGS.muted).toBe(false);
  });

  it('legacy v1/flat payloads with sfxVolume 0 heal to the default once', () => {
    expect(migrateSettings({ version: 1, settings: { sfxVolume: 0 } }).sfxVolume).toBe(DEFAULT_SETTINGS.sfxVolume);
    expect(migrateSettings({ sfxVolume: 0 }).sfxVolume).toBe(DEFAULT_SETTINGS.sfxVolume);
  });

  it('an explicit 0 recorded under the current version is preserved', () => {
    const explicit = { ...DEFAULT_SETTINGS, sfxVolume: 0 };
    expect(SETTINGS_VERSION).toBe(2);
    expect(migrateSettings(JSON.parse(serializeSettings(explicit)) as unknown).sfxVolume).toBe(0);
  });

  it('non-zero legacy volumes are untouched', () => {
    expect(migrateSettings({ version: 1, settings: { sfxVolume: 0.3 } }).sfxVolume).toBe(0.3);
  });
});
