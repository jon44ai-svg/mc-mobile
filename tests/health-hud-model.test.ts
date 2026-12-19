import { describe, expect, it } from 'vitest';

import {
  damageDrop,
  formatVital,
  hungerDisplayStates,
  pipStates,
  regenHintText,
} from '../src/presentation/react/health-hud-model';

describe('health HUD model', () => {
  it('formats whole, half and fractional vitals', () => {
    expect(formatVital(13)).toBe('13');
    expect(formatVital(12.5)).toBe('12.5');
    expect(formatVital(12.44)).toBe('12.4');
    expect(formatVital(Number.NaN)).toBe('0');
  });

  it('damage drop only on health loss (not mount/heal/respawn)', () => {
    expect(damageDrop(null, 20)).toBeNull();
    expect(damageDrop(20, 17)).toBe(3);
    expect(damageDrop(3, 0)).toBe(3);
    expect(damageDrop(10, 20)).toBeNull();
    expect(damageDrop(10, 10)).toBeNull();
  });

  it('regen hint teaches the hunger threshold only when relevant', () => {
    expect(regenHintText('blocked-by-hunger')).toContain('18+');
    expect(regenHintText('starving')).toContain('Starving');
    expect(regenHintText('regenerating')).toContain('Regenerating');
    expect(regenHintText('full')).toBe('');
    expect(regenHintText('dead')).toBe('');
  });
});

const pipCounts = (states: readonly string[]) => ({
  full: states.filter((state) => state === 'full').length,
  half: states.filter((state) => state === 'half').length,
  empty: states.filter((state) => state === 'empty').length,
});

describe('pip state mapping (full/half/empty counts)', () => {
  it('maps health to 10 pips: even = fulls only, odd = one half', () => {
    expect(pipCounts(pipStates(20, 20))).toEqual({ full: 10, half: 0, empty: 0 });
    expect(pipCounts(pipStates(13, 20))).toEqual({ full: 6, half: 1, empty: 3 });
    expect(pipCounts(pipStates(12, 20))).toEqual({ full: 6, half: 0, empty: 4 });
    expect(pipCounts(pipStates(1, 20))).toEqual({ full: 0, half: 1, empty: 9 });
    expect(pipCounts(pipStates(0, 20))).toEqual({ full: 0, half: 0, empty: 10 });
    expect(pipStates(13, 20)).toEqual([
      'full',
      'full',
      'full',
      'full',
      'full',
      'full',
      'half',
      'empty',
      'empty',
      'empty',
    ]);
  });

  it('fractional values show as a half pip, never a sliver or a full', () => {
    expect(pipCounts(pipStates(12.4, 20))).toEqual({ full: 6, half: 1, empty: 3 });
    expect(pipCounts(pipStates(19.9, 20))).toEqual({ full: 9, half: 1, empty: 0 });
    expect(pipCounts(pipStates(17.5, 20))).toEqual({ full: 8, half: 1, empty: 1 });
  });

  it('clamps out-of-range and non-finite values', () => {
    expect(pipCounts(pipStates(99, 20))).toEqual({ full: 10, half: 0, empty: 0 });
    expect(pipCounts(pipStates(-5, 20))).toEqual({ full: 0, half: 0, empty: 10 });
    expect(pipCounts(pipStates(Number.NaN, 20))).toEqual({ full: 0, half: 0, empty: 10 });
  });

  it('hunger display is mirrored: drains toward the HUD center', () => {
    expect(hungerDisplayStates(13, 20)).toEqual([
      'empty',
      'empty',
      'empty',
      'half',
      'full',
      'full',
      'full',
      'full',
      'full',
      'full',
    ]);
    expect(pipCounts(hungerDisplayStates(13, 20))).toEqual(pipCounts(pipStates(13, 20)));
    expect(hungerDisplayStates(20, 20).every((state) => state === 'full')).toBe(true);
    expect(hungerDisplayStates(0, 20).every((state) => state === 'empty')).toBe(true);
  });
});
