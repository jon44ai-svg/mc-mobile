/**
 * `window.__voxel` inspection hook: dev builds always, production only with
 * an explicit `?voxel-debug=1` opt-in (e2e/media capture run prod builds).
 * The game must clear it on dispose so a quit world is never retained.
 */
export interface DebugHookTarget<T> {
  __voxel?: T;
}

export const DEBUG_HOOK_QUERY_PARAM = 'voxel-debug';

export function debugHookEnabled(dev: boolean, search: string): boolean {
  return dev || new URLSearchParams(search).get(DEBUG_HOOK_QUERY_PARAM) === '1';
}

export function exposeDebugHook<T>(value: T, target: DebugHookTarget<T>, enabled: boolean): void {
  if (enabled) target.__voxel = value;
}

/** Clear only if it still points at `value` (a newer game may have replaced it). */
export function clearDebugHook<T>(value: T, target: DebugHookTarget<T>): void {
  if (target.__voxel === value) delete target.__voxel;
}
