import { describe, expect, test } from 'vitest';

import { Rng, hashSeed } from '../src/domain/rng';

const draws = (rng: Rng, n = 5): number[] => Array.from({ length: n }, () => rng.next());

describe('Rng streams', () => {
  test('stream derivation ignores parent draw count and order', () => {
    const fresh = new Rng(1337).stream('combat');
    const parent = new Rng(1337);
    draws(parent, 17);
    const afterDraws = parent.stream('combat');
    expect(draws(afterDraws)).toEqual(draws(fresh));
  });

  test('different names and seeds give different streams; nesting is stable', () => {
    expect(draws(new Rng(1).stream('a'))).not.toEqual(draws(new Rng(1).stream('b')));
    expect(draws(new Rng(1).stream('a'))).not.toEqual(draws(new Rng(2).stream('a')));
    const nested = (): number[] => draws(new Rng(7).stream('world').stream('trees'));
    expect(nested()).toEqual(nested());
  });

  test('deriving a stream does not advance the parent', () => {
    const parent = new Rng(42);
    parent.stream('mobs');
    expect(draws(parent)).toEqual(draws(new Rng(42)));
  });
});

describe('Rng serialize/restore', () => {
  test('restore continues the exact sequence, including stream identity', () => {
    const rng = new Rng(99);
    draws(rng, 3);
    const restored = Rng.deserialize(JSON.parse(JSON.stringify(rng.serialize())));
    expect(draws(restored)).toEqual(draws(rng));
    expect(draws(restored.stream('x'))).toEqual(draws(new Rng(99).stream('x')));
  });

  test('seed 0 uses the fallback and still round-trips', () => {
    const rng = new Rng(0);
    expect(rng.seed).not.toBe(0);
    expect(draws(Rng.deserialize(rng.serialize()))).toEqual(draws(new Rng(0)));
  });

  test('malformed snapshots throw instead of silently reseeding', () => {
    for (const bad of [null, 42, {}, { seed: 1 }, { seed: 1.5, state: 2 }, { seed: 1, state: 'x' }]) {
      expect(() => Rng.deserialize(bad)).toThrow('invalid Rng snapshot');
    }
  });

  test('hashSeed is stable and name-sensitive', () => {
    expect(hashSeed('trees')).toBe(hashSeed('trees'));
    expect(hashSeed('trees')).not.toBe(hashSeed('caves'));
  });
});
