import type { LightingResult } from '../../domain/lighting';

/**
 * Chunk keys whose baked light changed between two whole-world
 * lighting results. Correct for removals too, unlike incremental
 * light removal.
 *
 * A changed cell on a chunk border also dirties the axis-neighbour
 * chunk across that border: the mesher samples face light in the
 * cell the face opens onto, so blocks on the neighbour's border are
 * lit by this cell even when no cell inside their own chunk changed.
 * Without this, a border wall keeps its stale baked light (pitch
 * black in daylight after the column across the border is opened).
 */
export function chunkKeysWithChangedLight(
  previous: LightingResult,
  next: LightingResult,
  worldSize: { readonly sx: number; readonly sz: number },
  chunkSize: number,
): string[] {
  const keys = new Set<string>();
  if (chunkSize < 1) return [];
  const count = Math.min(previous.block.length, next.block.length);
  for (let index = 0; index < count; index++) {
    if (previous.block[index] === next.block[index] && previous.sky[index] === next.sky[index]) continue;
    const x = index % worldSize.sx;
    const z = Math.floor(index / worldSize.sx) % worldSize.sz;
    const y = Math.floor(index / (worldSize.sx * worldSize.sz));
    addChunkAndBorderNeighbours(keys, { x, y, z }, chunkSize);
  }
  return [...keys];
}

interface ChangedCell {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

function addChunkAndBorderNeighbours(keys: Set<string>, cell: ChangedCell, chunkSize: number): void {
  const { x, y, z } = cell;
  const cx = Math.floor(x / chunkSize);
  const cy = Math.floor(y / chunkSize);
  const cz = Math.floor(z / chunkSize);
  keys.add(`${cx},${cy},${cz}`);
  if (x % chunkSize === 0) keys.add(`${cx - 1},${cy},${cz}`);
  if (x % chunkSize === chunkSize - 1) keys.add(`${cx + 1},${cy},${cz}`);
  if (y % chunkSize === 0) keys.add(`${cx},${cy - 1},${cz}`);
  if (y % chunkSize === chunkSize - 1) keys.add(`${cx},${cy + 1},${cz}`);
  if (z % chunkSize === 0) keys.add(`${cx},${cy},${cz - 1}`);
  if (z % chunkSize === chunkSize - 1) keys.add(`${cx},${cy},${cz + 1}`);
}
