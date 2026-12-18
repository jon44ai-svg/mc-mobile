import { chunkKey } from './chunk-edits';

export interface DirtyChunk {
  readonly cx: number;
  readonly cz: number;
  /** False when unloaded: the renderer should drop its mesh. */
  readonly loaded: boolean;
}

/**
 * Bounded dirty set. Without a cap, travelling without draining grew
 * one entry per chunk ever touched. At the cap the oldest entry is
 * evicted and `overflowed` latches: the renderer must then reconcile
 * against loadedChunks() instead of trusting the drained list.
 * (Cap is domain-local; no config constant exists yet.)
 */
export const MAX_DIRTY_CHUNKS = 4096;

export interface DirtyState {
  readonly map: Map<string, DirtyChunk>;
  overflowed: boolean;
}

export const createDirtyState = (): DirtyState => ({ map: new Map(), overflowed: false });

export function markDirty(state: DirtyState, cx: number, cz: number, loaded: boolean): void {
  const key = chunkKey(cx, cz);
  state.map.delete(key); // refresh recency
  state.map.set(key, { cx, cz, loaded });
  while (state.map.size > MAX_DIRTY_CHUNKS) {
    const oldest = state.map.keys().next().value;
    if (oldest === undefined) break;
    state.map.delete(oldest);
    state.overflowed = true;
  }
}

export function drainDirty(state: DirtyState): DirtyChunk[] {
  const out = Array.from(state.map.values());
  state.map.clear();
  return out;
}

/** True (once) if entries were evicted since the last check. */
export function consumeDirtyOverflow(state: DirtyState): boolean {
  const was = state.overflowed;
  state.overflowed = false;
  return was;
}
