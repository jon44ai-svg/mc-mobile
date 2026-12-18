import { cleanBlockEntityState, cloneBlockEntityState } from './clean';
import { entityKey, parseEntityKey, type BlockEntityState } from './types';

export class BlockEntities {
  readonly #map = new Map<string, BlockEntityState>();

  get size(): number {
    return this.#map.size;
  }

  get(x: number, y: number, z: number): BlockEntityState | undefined {
    return this.#map.get(entityKey(x, y, z));
  }

  set(x: number, y: number, z: number, state: BlockEntityState): void {
    if (![x, y, z].every(Number.isInteger)) return;
    this.#map.set(entityKey(x, y, z), state);
  }

  delete(x: number, y: number, z: number): boolean {
    return this.#map.delete(entityKey(x, y, z));
  }

  entries(): IterableIterator<[string, BlockEntityState]> {
    return this.#map.entries();
  }

  clear(): void {
    this.#map.clear();
  }

  serialize(): Record<string, BlockEntityState> {
    // Deep copy: callers must not alias live chest/furnace stacks.
    return Object.fromEntries([...this.#map].map(([key, state]) => [key, cloneBlockEntityState(state)]));
  }

  /** Replace contents from untrusted data; invalid entries are dropped. */
  load(raw: unknown): number {
    this.#map.clear();
    if (typeof raw !== 'object' || raw === null) return 0;
    let loaded = 0;
    for (const [key, value] of Object.entries(raw)) {
      const pos = parseEntityKey(key);
      if (!pos) continue;
      const state = cleanBlockEntityState(value);
      if (!state) continue;
      // Canonicalise: '01,0,0' / '1e2,0,0' must be findable via get(x,y,z).
      this.#map.set(entityKey(pos.x, pos.y, pos.z), state);
      loaded++;
      if (loaded >= 200_000) break;
    }
    return loaded;
  }
}
