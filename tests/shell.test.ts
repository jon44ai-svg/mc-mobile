import { createMemoryHistory } from '@tanstack/react-router';
import { describe, expect, it } from 'vitest';

import { DEFAULT_SETTINGS } from '../src/application/ports';
import { gameModePolicy as capabilitiesForMode } from '../src/config/game-mode';
import { RECIPES } from '../src/config/items';
import { decodeSave, encodeSave, snapshotFromWorld } from '../src/domain/save';
import { World } from '../src/domain/world';
import { compassLabel } from '../src/presentation/react/compass';
import { canCraftRecipe, countInInventory, recipeStatus } from '../src/presentation/react/crafting';
import { createShellDeps } from '../src/presentation/react/deps';
import { ROUTE_PATHS, createShellRouter } from '../src/presentation/react/router';
import {
  createHudStore,
  createSessionStore,
  createToastsStore,
  dismissToast,
  mostRecentWorld,
  pruneToasts,
  pushToast,
  removeWorldFromSession,
  setHud,
  upsertWorld,
  defaultHud,
} from '../src/presentation/react/stores';
import {
  MemoryWorldStore,
  WorldsRepository,
  createWorldMeta,
  decodeWorldExport,
  encodeWorldExport,
} from '../src/presentation/react/worlds';
import {
  SETTINGS_STORAGE_KEY,
  SETTINGS_VERSION,
  createSettingsStore,
  loadSettings,
  migrateSettings,
  resetSettings,
  sanitizeSettings,
  serializeSettings,
  updateSettings,
  type KeyValueStorage,
} from '../src/presentation/settings-store';

// Component rendering tests are intentionally absent: vitest runs in the
// node environment and no DOM/testing-library dependency is approved.
// Logic that components depend on is covered here; layout/a11y is e2e.

function memoryStorage(initial: Record<string, string> = {}): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

describe('settings store', () => {
  it('defaults when storage is empty or absent', () => {
    expect(loadSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(createSettingsStore(memoryStorage()).get()).toEqual(DEFAULT_SETTINGS);
  });

  it('persists versioned JSON on every update and reloads it', () => {
    const storage = memoryStorage();
    const store = createSettingsStore(storage);
    updateSettings(store, { fov: 90, leftHanded: true, muted: true });
    const raw = storage.data.get(SETTINGS_STORAGE_KEY);
    expect(raw).toBeDefined();
    expect(JSON.parse(raw ?? '{}')).toMatchObject({
      version: SETTINGS_VERSION,
      settings: { fov: 90, leftHanded: true },
    });
    expect(createSettingsStore(storage).get()).toMatchObject({ fov: 90, leftHanded: true, muted: true });
  });

  it('migrates a legacy flat (v0) payload', () => {
    const migrated = migrateSettings({ sensitivity: 1.5, invertY: true, unknownField: 'x' });
    expect(migrated.sensitivity).toBe(1.5);
    expect(migrated.invertY).toBe(true);
    expect(migrated.fov).toBe(DEFAULT_SETTINGS.fov);
  });

  it('sanitizes corrupt values field-by-field and clamps ranges', () => {
    const settings = sanitizeSettings({
      sensitivity: 99,
      fov: 'wide',
      quality: 'ultra',
      backend: 'metal',
      buttonOpacity: -1,
      sfxVolume: Number.NaN,
      muted: 'yes',
    });
    expect(settings.sensitivity).toBe(3);
    expect(settings.fov).toBe(DEFAULT_SETTINGS.fov);
    expect(settings.quality).toBe('auto');
    expect(settings.backend).toBe('auto');
    expect(settings.buttonOpacity).toBe(0.3);
    expect(settings.sfxVolume).toBe(DEFAULT_SETTINGS.sfxVolume);
    expect(settings.muted).toBe(false);
  });

  it('survives corrupt JSON and throwing storage', () => {
    expect(loadSettings(memoryStorage({ [SETTINGS_STORAGE_KEY]: '{nope' }))).toEqual(DEFAULT_SETTINGS);
    const throwing: KeyValueStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => undefined,
    };
    const store = createSettingsStore(throwing);
    expect(() => updateSettings(store, { fov: 80 })).not.toThrow();
    expect(store.get().fov).toBe(80);
  });

  it('reset restores defaults and serialize round-trips', () => {
    const store = createSettingsStore(null);
    updateSettings(store, { fov: 100 });
    resetSettings(store);
    expect(store.get()).toEqual(DEFAULT_SETTINGS);
    expect(migrateSettings(JSON.parse(serializeSettings(store.get())) as unknown)).toEqual(DEFAULT_SETTINGS);
  });
});

describe('session / hud / toast stores', () => {
  const meta = createWorldMeta(
    { name: 'Alpha', seed: 42, size: 72, preset: 'island', mode: 'survival' },
    1000,
    'w-alpha',
  );

  it('upserts, sorts by recency and removes worlds', () => {
    const session = createSessionStore();
    const older = createWorldMeta({ name: 'Old', seed: 1, size: 48, preset: 'normal', mode: 'creative' }, 500, 'w-old');
    upsertWorld(session, older);
    upsertWorld(session, meta);
    expect(session.get().worlds.map((w) => w.id)).toEqual(['w-alpha', 'w-old']);
    expect(mostRecentWorld(session.get().worlds)?.id).toBe('w-alpha');
    removeWorldFromSession(session, 'w-alpha');
    expect(session.get().worlds.map((w) => w.id)).toEqual(['w-old']);
  });

  it('hud store holds snapshots', () => {
    const hud = createHudStore('survival');
    expect(hud.get().mode).toBe('survival');
    expect(hud.get().hotbar).toHaveLength(9);
    setHud(hud, { ...defaultHud('survival'), health: 7 });
    expect(hud.get().health).toBe(7);
  });

  it('toasts dedupe, cap, dismiss and prune', () => {
    const toasts = createToastsStore();
    pushToast(toasts, 'Saved', 'success', 1000, 0);
    pushToast(toasts, 'Saved', 'success', 1000, 10);
    expect(toasts.get().toasts).toHaveLength(1);
    for (let i = 0; i < 6; i++) pushToast(toasts, `msg ${i}`, 'info', 1000, 20 + i);
    expect(toasts.get().toasts.length).toBeLessThanOrEqual(4);
    const first = toasts.get().toasts[0];
    if (first) dismissToast(toasts, first.id);
    pruneToasts(toasts, 10_000);
    expect(toasts.get().toasts).toHaveLength(0);
  });
});

describe('crafting helpers', () => {
  const planks = RECIPES.find((r) => r.id === 'planks');
  const pickaxe = RECIPES.find((r) => r.id === 'wood-pickaxe');

  it('counts inventory across stacks', () => {
    const inventory = [{ itemId: 'block:log', count: 2 }, null, { itemId: 'block:log', count: 3 }];
    expect(countInInventory(inventory, 'block:log')).toBe(5);
    expect(countInInventory(inventory, 'diamond')).toBe(0);
  });

  it('canCraft respects inputs in survival; creative uses the palette, not crafting', () => {
    expect(planks).toBeDefined();
    expect(pickaxe).toBeDefined();
    if (!planks || !pickaxe) return;
    expect(canCraftRecipe(planks, [{ itemId: 'block:log', count: 1 }], capabilitiesForMode('survival'))).toBe(true);
    expect(canCraftRecipe(planks, [], capabilitiesForMode('survival'))).toBe(false);
    expect(canCraftRecipe(planks, [{ itemId: 'block:log', count: 9 }], capabilitiesForMode('creative'))).toBe(false);
    // Full inventory: output has nowhere to go -> disabled, not fail-on-click.
    expect(canCraftRecipe(planks, [{ itemId: 'block:log', count: 2 }], capabilitiesForMode('survival'))).toBe(false);
    expect(
      canCraftRecipe(
        pickaxe,
        [
          { itemId: 'block:planks', count: 3 },
          { itemId: 'stick', count: 1 },
        ],
        capabilitiesForMode('survival'),
      ),
    ).toBe(false);
  });

  it('recipeStatus reports have/need per ingredient', () => {
    if (!pickaxe) return;
    const status = recipeStatus(pickaxe, [{ itemId: 'block:planks', count: 5 }], capabilitiesForMode('survival'));
    expect(status.outputName).toBe('Wood Pickaxe');
    expect(status.canCraft).toBe(false);
    expect(status.ingredients).toContainEqual(expect.objectContaining({ itemId: 'stick', have: 0, need: 2 }));
  });

  it('compass labels match facing (-sin yaw, -cos yaw) and the minimap arrow', () => {
    // North = -Z, east = +X. Label and minimap needle share the
    // bearing (-yaw, canvas clockwise-positive) from compass.ts, so
    // yaw -PI/2 points the needle right = east. Needle vectors for
    // all eight headings are pinned in tests/compass.test.ts.
    expect(compassLabel(0)).toBe('N');
    expect(compassLabel(-Math.PI / 4)).toBe('NE');
    expect(compassLabel(-Math.PI / 2)).toBe('E');
    expect(compassLabel(-Math.PI)).toBe('S');
    expect(compassLabel(Math.PI)).toBe('S');
    expect(compassLabel(Math.PI / 2)).toBe('W');
    expect(compassLabel(Math.PI / 4)).toBe('NW');
    expect(compassLabel(Math.PI * 4)).toBe('N');
    expect(compassLabel(-Math.PI * 4)).toBe('N');
  });
});

describe('worlds repository + export/import', () => {
  it('creates meta with defaults and size/mode validation', () => {
    const meta = createWorldMeta({ name: '  ', seed: 1.9, size: 999, preset: 'normal', mode: 'creative' }, 5, 'w1');
    expect(meta).toMatchObject({ name: 'New World', seed: 1, size: 1024, id: 'w1' });
  });

  it('export code round-trips and rejects garbage', () => {
    const meta = createWorldMeta({ name: 'Beta', seed: 7, size: 96, preset: 'mountains', mode: 'creative' }, 9, 'w2');
    const decoded = decodeWorldExport(encodeWorldExport(meta, 'save-data'));
    expect(decoded?.meta).toEqual(meta);
    expect(decoded?.data).toBe('save-data');
    expect(decodeWorldExport('not json')).toBeNull();
    expect(decodeWorldExport('{"kind":"other"}')).toBeNull();
    expect(decodeWorldExport('{"kind":"voxel-sandbox-world","meta":{"id":1}}')).toBeNull();
  });

  it('persists the index, exports save data, imports with collision rename, deletes', async () => {
    const storage = memoryStorage();
    const worldStore = new MemoryWorldStore();
    const repo = new WorldsRepository(storage, worldStore);
    const meta = createWorldMeta({ name: 'Gamma', seed: 3, size: 48, preset: 'flat', mode: 'survival' }, 10, 'w3');
    repo.upsert(meta);
    const saveData = encodeSave(
      snapshotFromWorld(new World({ sizeX: 48, sizeY: 40, sizeZ: 48 }), {
        meta,
        player: { pos: { x: 1, y: 2, z: 3 }, yaw: 0, pitch: 0 },
        selectedSlot: 0,
        hotbar: [],
        inventory: [],
        health: 20,
        hunger: 20,
        timeOfDay: 0.3,
      }),
    );
    await worldStore.save('w3', saveData);

    // A fresh repository over the same storage sees the index.
    const repo2 = new WorldsRepository(storage, worldStore);
    expect(repo2.listWorlds().map((w) => w.id)).toEqual(['w3']);

    const code = await repo2.exportWorld(meta);
    expect(code.startsWith('VOXEL1.')).toBe(true); // canonical format
    const imported = await repo2.importWorld(code, 20);
    expect(imported?.id).not.toBe('w3');
    expect(imported?.name).toContain('imported');
    // Stored snapshot is re-encoded under the final meta (ids agree).
    const stored = decodeSave((await worldStore.load(imported?.id ?? '')) ?? '');
    expect(stored?.meta.id).toBe(imported?.id);
    expect(stored?.meta.name).toContain('imported');
    expect(stored?.dataRle).toBe(decodeSave(saveData)?.dataRle);
    // Corrupt save payload inside an otherwise valid export is rejected.
    expect(await repo2.importWorld(encodeWorldExport(meta, 'blocks!'))).toBeNull();

    await repo2.deleteWorld('w3');
    expect(await worldStore.load('w3')).toBeNull();
    expect(repo2.listWorlds().map((w) => w.id)).toEqual([imported?.id]);
    expect(await repo2.importWorld('garbage')).toBeNull();
  });
});

describe('router', () => {
  it('defines the five shell routes', () => {
    expect(ROUTE_PATHS).toEqual(['/', '/worlds', '/game/$worldId', '/settings', '/help']);
    const deps = createShellDeps({ storage: null, worldStore: new MemoryWorldStore() });
    const router = createShellRouter(deps, createMemoryHistory({ initialEntries: ['/'] }));
    const paths = Object.values(router.routesByPath).map((route) => route.fullPath);
    for (const path of ROUTE_PATHS) expect(paths).toContain(path);
  });

  it('deps default to the stub factory and accept an injected one', () => {
    expect(createShellDeps({ storage: null }).isStubFactory).toBe(true);
    const factory = createShellDeps({ storage: null }).gameFactory;
    expect(createShellDeps({ storage: null, gameFactory: factory }).isStubFactory).toBe(false);
  });
});

describe('stub game factory', () => {
  it('drives hud state through the GamePort surface', async () => {
    const deps = createShellDeps({ storage: null, worldStore: new MemoryWorldStore() });
    const meta = createWorldMeta({ name: 'Stub', seed: 1, size: 48, preset: 'normal', mode: 'survival' }, 1, 'w-stub');
    const hudSnapshots: number[] = [];
    let readyBackend = '';
    const canvas = {
      clientWidth: 0,
      clientHeight: 0,
      width: 0,
      height: 0,
      getContext: () => null,
    } as unknown as HTMLCanvasElement;
    const game = await deps.gameFactory({
      canvas,
      layer: {} as HTMLElement,
      controls: {
        joystickBase: null,
        joystickKnob: null,
        place: null,
        break: null,
        jump: null,
        down: null,
      },
      log: deps.log,
      meta,
      settings: deps.settings.get(),
      callbacks: {
        onEvent: () => undefined,
        onHud: (state) => hudSnapshots.push(state.selectedSlot),
        onPauseRequest: () => undefined,
        onReady: (backend) => {
          readyBackend = backend;
        },
        onFatal: () => undefined,
      },
    });
    await game.start();
    expect(readyBackend).toBe('stub');
    expect(game.hud.hotbar).toHaveLength(9);
    game.selectSlot(3);
    expect(game.hud.selectedSlot).toBe(3);
    expect(hudSnapshots).toContain(3);
    expect(game.craft('planks')).toBe(true);
    game.assignHotbar(0, 'apple');
    expect(game.hud.hotbar[0]?.itemId).toBe('apple');
    expect(game.eatSelected()).toBe(true);
    game.pause();
    expect(game.hud.paused).toBe(true);
    game.resume();
    game.toggleFly();
    expect(game.hud.flying).toBe(true);
    expect(await game.saveNow()).toBe(true);
    game.dispose();
    game.dispose(); // idempotent
  });
});
