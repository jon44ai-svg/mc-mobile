import { describe, expect, it } from 'vitest';

import { damageDrop, formatVital, regenHintText } from '../src/presentation/react/health-hud-model';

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
