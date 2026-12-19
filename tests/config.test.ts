import { describe, expect, test } from 'vitest';

import { version } from '../package.json';
import { HOTBAR_IDS } from '../src/config/blocks';
import {
  APP_VERSION,
  CHUNK_SIZE,
  CONFIG,
  DAY_CYCLE_SECONDS,
  DAY_START_TIME,
  DEFAULT_GAME_MODE,
  DEFAULT_SEED,
  DEFAULT_RENDER_DISTANCE,
  DEFAULT_STACK_SIZE,
  GAME_MODES,
  GAME_MODE_POLICY,
  HOTBAR_SIZE,
  INVENTORY_CAPACITY,
  RENDER_DISTANCES,
  WATER_LEVEL,
  WORLD_EXTENT,
  WORLD_HEIGHT,
} from '../src/config/config';
import { ITEMS } from '../src/config/items';
import { APP_VERSION as LOGGING_APP_VERSION } from '../src/infrastructure/logging/browser';
import { buildSampleLogExport } from '../src/infrastructure/logging/sample';

describe('central config constants', () => {
  test('APP_VERSION is package.json version, everywhere it is re-exported', () => {
    expect(APP_VERSION).toBe(version);
    expect(LOGGING_APP_VERSION).toBe(version);
    expect(buildSampleLogExport().appVersion).toBe(version);
  });

  test('named constants match the CONFIG tree they feed', () => {
    expect(CONFIG.world).toEqual({
      extent: WORLD_EXTENT,
      sizeY: WORLD_HEIGHT,
      seed: DEFAULT_SEED,
      chunk: CHUNK_SIZE,
      waterLevel: WATER_LEVEL,
      renderDistance: DEFAULT_RENDER_DISTANCE,
    });
    expect(CONFIG.day).toEqual({ cycleSeconds: DAY_CYCLE_SECONDS, startTime: DAY_START_TIME });
  });

  test('world extent and render distances match the 1024x96 contract', () => {
    expect(WORLD_EXTENT).toBe(1024);
    expect(WORLD_HEIGHT).toBe(96);
    expect(RENDER_DISTANCES).toEqual([64, 96, 128, 192]);
    expect(DEFAULT_RENDER_DISTANCE).toBe(128);
    // Every render distance is a whole number of chunk columns.
    for (const distance of RENDER_DISTANCES) expect(distance % CHUNK_SIZE).toBe(0);
  });

  test('inventory geometry is internally consistent', () => {
    expect(HOTBAR_IDS).toHaveLength(HOTBAR_SIZE);
    expect(INVENTORY_CAPACITY % HOTBAR_SIZE).toBe(0);
    expect(ITEMS['stick']?.stack).toBe(DEFAULT_STACK_SIZE);
  });

  test('game-mode policy covers every mode, creative by default', () => {
    expect(DEFAULT_GAME_MODE).toBe('creative');
    for (const mode of GAME_MODES) expect(GAME_MODE_POLICY[mode]).toBeDefined();
    expect(GAME_MODE_POLICY.creative.consumesInventory).toBe(false);
    expect(GAME_MODE_POLICY.survival.hostilesEnabled).toBe(true);
  });
});
