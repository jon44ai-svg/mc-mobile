import { Rng } from '../../domain/rng';

/**
 * Named RNG streams from the world seed, built once at construction.
 * Child streams hash from the pristine seed state, so create them
 * before any draw; splitting by feature prevents reshuffles.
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
