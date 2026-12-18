import type { LightingResult } from '../../domain/lighting';

/**
 * Chunk keys whose baked light changed between two whole-world
 * lighting results. Correct for removals too, unlike incremental
 * light removal.
 */
export function chunkKeysWithChangedLight(
  previous: LightingResult,
  next: LightingResult,
  worldSize: { readonly sx: number; readonly sz: number },
  chunkSize: number,
): string[] {
  const keys = new Set<string>();
  const count = Math.min(previous.block.length, next.block.length);
  for (let index = 0; index < count; index++) {
    if (previous.block[index] === next.block[index] && previous.sky[index] === next.sky[index]) continue;
    const x = index % worldSize.sx;
    const z = Math.floor(index / worldSize.sx) % worldSize.sz;
    const y = Math.floor(index / (worldSize.sx * worldSize.sz));
    keys.add(`${Math.floor(x / chunkSize)},${Math.floor(y / chunkSize)},${Math.floor(z / chunkSize)}`);
  }
  return [...keys];
}
