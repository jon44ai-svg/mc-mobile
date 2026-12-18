/**
 * Deterministic seeded RNG with splittable streams (per-feature worldgen).
 * Streams derive from the original seed + name only, never from how many
 * draws the parent has made, so call order cannot reshuffle other features.
 */

const FALLBACK_SEED = 0x9e3779b9;
const FNV_PRIME = 0x01000193;

function normalizeSeed(seed: number): number {
  return seed | 0 || FALLBACK_SEED | 0;
}

/** One mulberry32 step: pure, returns [value in [0,1), next state]. */
function step(state: number): readonly [number, number] {
  const nextState = (state + 0x6d2b79f5) | 0;
  let t = nextState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, nextState];
}

function hashName(seed: number, name: string): number {
  let h = seed | 0;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), FNV_PRIME);
  return h | 0;
}

export function hashSeed(text: string): number {
  return hashName(0x811c9dc5, text);
}

/** Serializable RNG position; restore continues the exact same sequence. */
export interface RngSnapshot {
  readonly seed: number;
  readonly state: number;
}

function isInt32(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= -0x80000000 && value <= 0x7fffffff;
}

export class Rng {
  #seed: number;
  #state: number;

  constructor(seed: number) {
    this.#seed = normalizeSeed(seed);
    this.#state = this.#seed;
  }

  get seed(): number {
    return this.#seed;
  }

  next(): number {
    const [value, state] = step(this.#state);
    this.#state = state;
    return value;
  }

  range(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  int(minInclusive: number, maxInclusive: number): number {
    return minInclusive + Math.floor(this.next() * (maxInclusive - minInclusive + 1));
  }

  chance(p: number): boolean {
    return this.next() < p;
  }

  pick<T>(items: readonly T[]): T | undefined {
    return items[Math.floor(this.next() * items.length)];
  }

  /** Independent child stream; adding a feature never reshuffles others. */
  stream(name: string): Rng {
    return new Rng(hashName(this.#seed, name));
  }

  serialize(): RngSnapshot {
    return { seed: this.#seed, state: this.#state };
  }

  /** Restore a serialize() snapshot. Throws on anything malformed. */
  static deserialize(snapshot: unknown): Rng {
    if (typeof snapshot !== 'object' || snapshot === null) throw new Error('invalid Rng snapshot');
    const seed: unknown = Reflect.get(snapshot, 'seed');
    const state: unknown = Reflect.get(snapshot, 'state');
    if (!isInt32(seed) || !isInt32(state)) throw new Error('invalid Rng snapshot');
    const rng = new Rng(seed);
    rng.#seed = seed;
    rng.#state = state;
    return rng;
  }
}
