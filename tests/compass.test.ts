import { describe, expect, it } from 'vitest';

import { compassBearingRadians, compassLabel, compassNeedleVector } from '../src/presentation/react/compass';

/**
 * Facing convention: forward = (-sin yaw, -cos yaw) in (x, z),
 * north = -Z, east = +X. Minimap canvas space: x right (east),
 * y down (south), north up — so the needle vector must equal
 * (forward.x, forward.z). Regression: heading SE was reported with
 * the needle pointing SW (east/west mirrored).
 */
describe('compass heading math', () => {
  const diagonal = Math.SQRT1_2;
  const headings = [
    { label: 'N', yaw: 0, needleX: 0, needleY: -1 },
    { label: 'NE', yaw: -Math.PI / 4, needleX: diagonal, needleY: -diagonal },
    { label: 'E', yaw: -Math.PI / 2, needleX: 1, needleY: 0 },
    { label: 'SE', yaw: (-3 * Math.PI) / 4, needleX: diagonal, needleY: diagonal },
    { label: 'S', yaw: Math.PI, needleX: 0, needleY: 1 },
    { label: 'SW', yaw: (3 * Math.PI) / 4, needleX: -diagonal, needleY: diagonal },
    { label: 'W', yaw: Math.PI / 2, needleX: -1, needleY: 0 },
    { label: 'NW', yaw: Math.PI / 4, needleX: -diagonal, needleY: -diagonal },
  ] as const;

  it.each(headings)(
    'heading $label: label and needle agree, needle not mirrored',
    ({ label, yaw, needleX, needleY }) => {
      expect(compassLabel(yaw)).toBe(label);
      const needle = compassNeedleVector(yaw);
      expect(needle.x).toBeCloseTo(needleX);
      expect(needle.y).toBeCloseTo(needleY);
    },
  );

  it('needle vector equals facing (forward.x, forward.z) for arbitrary yaw', () => {
    for (const yaw of [0.7, -0.7, 1.9, -2.8, 5.5, -12.3]) {
      const needle = compassNeedleVector(yaw);
      expect(needle.x).toBeCloseTo(-Math.sin(yaw));
      expect(needle.y).toBeCloseTo(-Math.cos(yaw));
      expect(Math.hypot(needle.x, needle.y)).toBeCloseTo(1);
    }
  });

  it('bearing runs clockwise from north and wraps into [0, 2*PI)', () => {
    expect(compassBearingRadians(0)).toBeCloseTo(0);
    expect(compassBearingRadians(-Math.PI / 2)).toBeCloseTo(Math.PI / 2);
    expect(compassBearingRadians(Math.PI / 2)).toBeCloseTo((3 * Math.PI) / 2);
    expect(compassBearingRadians(Math.PI * 4)).toBeCloseTo(0);
    expect(compassBearingRadians(-Math.PI * 4)).toBeCloseTo(0);
    expect(compassLabel(-Math.PI)).toBe('S');
  });
});
