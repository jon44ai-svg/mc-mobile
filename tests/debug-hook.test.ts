import { describe, expect, test } from 'vitest';

import { clearDebugHook, debugHookEnabled, exposeDebugHook, type DebugHookTarget } from '../src/config/debug-hook';

describe('debug hook gate', () => {
  test('dev always, prod only with explicit opt-in', () => {
    expect(debugHookEnabled(true, '')).toBe(true);
    expect(debugHookEnabled(false, '')).toBe(false);
    expect(debugHookEnabled(false, '?webgl')).toBe(false);
    expect(debugHookEnabled(false, '?webgl&voxel-debug=1')).toBe(true);
    expect(debugHookEnabled(false, '?voxel-debug=0')).toBe(false);
  });

  test('expose respects the gate; clear only removes its own value', () => {
    const target: DebugHookTarget<object> = {};
    const a = {};
    const b = {};
    exposeDebugHook(a, target, false);
    expect(target.__voxel).toBeUndefined();
    exposeDebugHook(a, target, true);
    exposeDebugHook(b, target, true);
    clearDebugHook(a, target);
    expect(target.__voxel).toBe(b);
    clearDebugHook(b, target);
    expect(target.__voxel).toBeUndefined();
  });
});
