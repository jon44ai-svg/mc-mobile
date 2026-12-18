import { describe, expect, it } from 'vitest';

import { computeLighting } from '../src/domain/lighting';

describe('cq-domain regressions', () => {
  it('lighting flood is not dropped when the queue holds every voxel', () => {
    // Alternating bright/dim emitters seed all 64 cells: the old
    // head===tail ring read a full queue as empty and never spread,
    // leaving dim cells at 2 instead of 14 (bright neighbour - 1).
    const data = new Uint8Array(64);
    for (let i = 0; i < 64; i++) data[i] = i % 2 === 0 ? 1 : 2;
    const table = [undefined, { emissive: 15, opacity: 0 }, { emissive: 2, opacity: 0 }];
    const { block } = computeLighting({ data, sx: 4, sy: 4, sz: 4, table });
    expect(Math.min(...block)).toBe(14);
  });
});
