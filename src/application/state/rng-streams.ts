import { Rng } from '../../domain/rng';

/**
 * The game's named RNG streams, all derived from the world seed.
 *
 * Constructed once, in the Game constructor, from meta.seed — the
 * previous code initialised three throwaway `new Rng(1337)` fields
 * and replaced them in start(), so any use before start() silently
 * drew from a magic-seed stream unrelated to the world. Streams are
 * split by feature so adding a consumer never reshuffles another
 * feature's sequence. `world` is the root stream (crop/drop rolls);
 * it must be created before any draw so the child streams hash from
 * the pristine seed state, exactly as the old start() ordering did.
 */
export interface GameRng {
  readonly world: Rng;
  readonly combat: Rng;
  readonly mobs: Rng;
}

export function createGameRng(seed: number): GameRng {
  const world = new Rng(seed);
  return { world, combat: world.stream('combat'), mobs: world.stream('mobs') };
}
