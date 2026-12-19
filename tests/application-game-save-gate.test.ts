import { describe, expect, it } from 'vitest';

import { Game } from '../src/application/game';
import { DEFAULT_SETTINGS, NO_GAME_CONTROLS, type WorldMeta } from '../src/application/ports';
import type { IWorldStore } from '../src/domain/contracts';
import { NULL_LOG } from '../src/domain/logging';

/**
 * Critical regression: saveNow()/pause()/dispose() landing while
 * start() is still awaiting the save load must not serialise the
 * freshly generated world over the existing save.
 */
describe('Game save gate during start() loading', () => {
  it('rejects saves until the load settles, leaving the stored save untouched', async () => {
    const existingSave = '{"existing":"save"}';
    let stored: string | null = existingSave;
    let releaseLoad: (text: string | null) => void = () => stored;
    const store: IWorldStore = {
      load: () =>
        new Promise<string | null>((resolve) => {
          releaseLoad = resolve;
        }),
      save: (_id, data) => {
        stored = data;
        return Promise.resolve();
      },
      remove: () => Promise.resolve(),
      list: () => Promise.resolve([]),
    };
    const meta: WorldMeta = {
      id: 'gate-test',
      name: 'Gate',
      seed: 42,
      size: 48,
      preset: 'flat',
      mode: 'survival',
      createdAt: 0,
      updatedAt: 0,
    };
    const game = new Game({
      // start() never reaches the renderer in this test: dispose during
      // loading abandons startup right after the load resolves.
      canvas: {} as unknown as HTMLCanvasElement,
      layer: {} as unknown as HTMLElement,
      controls: NO_GAME_CONTROLS,
      log: NULL_LOG,
      meta,
      settings: DEFAULT_SETTINGS,
      callbacks: {
        onEvent: () => undefined,
        onHud: () => undefined,
        onPauseRequest: () => undefined,
        onReady: () => undefined,
        onFatal: () => undefined,
      },
      store,
    });

    const starting = game.start();
    // Let start() build the fresh world and reach the load await.
    await Promise.resolve();
    expect(await game.saveNow()).toBe(false);
    game.pause();
    expect(await game.saveNow()).toBe(false);
    game.dispose();
    expect(stored).toBe(existingSave);

    releaseLoad(existingSave);
    await starting;
    expect(stored).toBe(existingSave);
    // Bootstrap now streams a 128-diameter window at height 96 before
    // the load await; generation alone can exceed the default timeout.
  }, 30_000);

  it('respawn/resume/pause are guarded before start', () => {
    const store: IWorldStore = {
      load: () => Promise.resolve(null),
      save: () => Promise.resolve(),
      remove: () => Promise.resolve(),
      list: () => Promise.resolve([]),
    };
    const game = new Game({
      canvas: {} as unknown as HTMLCanvasElement,
      layer: {} as unknown as HTMLElement,
      controls: NO_GAME_CONTROLS,
      log: NULL_LOG,
      meta: {
        id: 'guard-test',
        name: 'Guard',
        seed: 1,
        size: 48,
        preset: 'flat',
        mode: 'creative',
        createdAt: 0,
        updatedAt: 0,
      },
      settings: DEFAULT_SETTINGS,
      callbacks: {
        onEvent: () => undefined,
        onHud: () => undefined,
        onPauseRequest: () => undefined,
        onReady: () => undefined,
        onFatal: () => undefined,
      },
      store,
    });
    game.respawn();
    game.resume();
    game.pause();
    expect(game.hud.dead).toBe(false);
    expect(game.hud.paused).toBe(false);
  });
});
