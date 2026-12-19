import { describe, expect, test } from 'vitest';

import { createGameState, type GameState } from '../src/application/game-state';
import { loadSave } from '../src/application/load-save';
import {
  DEFAULT_SETTINGS,
  NO_GAME_CONTROLS,
  type GameCallbacks,
  type WorldMeta,
  type WorldMigrationInfo,
} from '../src/application/ports';
import { saveNow } from '../src/application/save-game';
import { BLOCK } from '../src/config/blocks';
import { CONFIG, WORLD_HEIGHT } from '../src/config/config';
import { ChunkedWorld } from '../src/domain/chunked-world';
import type { IWorldStore } from '../src/domain/contracts';
import { NULL_LOG } from '../src/domain/logging';
import { Player } from '../src/domain/player';
import { TERRAIN_GEN_VERSION, decodeSave, encodeSave, type SaveSnapshot } from '../src/domain/save';
import { World } from '../src/domain/world';
import { createShellDeps } from '../src/presentation/react/deps';
import { createGameCallbacks } from '../src/presentation/react/game-callbacks';
import { MemoryWorldStore } from '../src/presentation/react/worlds';

/**
 * v0.4.1: migrate -> save -> reload -> save -> reload must stay at the
 * 1024x96 extent even when the shell meta still says the legacy size,
 * the pre-migration original must be backed up (never overwritten), and
 * dropped beyond-border edits must surface with their count.
 */

const chunkIndex = (lx: number, y: number, lz: number): number => (y * 16 + lz) * 16 + lx;
const LEGACY_META: WorldMeta = {
  id: 'w-roundtrip',
  name: 'Roundtrip',
  seed: 42,
  size: 48,
  preset: 'normal',
  mode: 'survival',
  createdAt: 10,
  updatedAt: 20,
};

function legacyText(): string {
  const legacy: SaveSnapshot = {
    version: 1,
    meta: LEGACY_META,
    player: { pos: { x: 10, y: 15, z: 10 }, yaw: 0, pitch: 0 },
    selectedSlot: 0,
    hotbar: [],
    inventory: [],
    health: 20,
    hunger: 20,
    timeOfDay: 0.3,
    chunkEdits: {
      version: 1,
      seed: 42,
      preset: 'normal',
      chunks: [
        { cx: 0, cz: 0, edits: [[chunkIndex(3, 14, 5), BLOCK.planks]] },
        {
          cx: 32,
          cz: 0,
          edits: [
            [chunkIndex(0, 14, 0), BLOCK.glass],
            [chunkIndex(1, 14, 0), BLOCK.glass],
          ],
        },
        { cx: -33, cz: 0, edits: [[chunkIndex(0, 14, 0), BLOCK.glass]] },
      ],
    },
  };
  return encodeSave(legacy);
}

function mapStore(data: Map<string, string>): IWorldStore {
  return {
    load: (id) => Promise.resolve(data.get(id) ?? null),
    save: (id, text) => {
      data.set(id, text);
      return Promise.resolve();
    },
    remove: (id) => {
      data.delete(id);
      return Promise.resolve();
    },
    list: () => Promise.resolve([...data.keys()]),
  };
}

interface Session {
  readonly state: GameState;
  readonly migrations: WorldMigrationInfo[];
}

function session(store: IWorldStore): Session {
  const migrations: WorldMigrationInfo[] = [];
  const callbacks: GameCallbacks = {
    onEvent: () => undefined,
    onHud: () => undefined,
    onPauseRequest: () => undefined,
    onReady: () => undefined,
    onFatal: () => undefined,
    onWorldMigrated: (info) => migrations.push(info),
  };
  const state = createGameState({
    canvas: {} as unknown as HTMLCanvasElement,
    layer: {} as unknown as HTMLElement,
    controls: NO_GAME_CONTROLS,
    log: NULL_LOG,
    meta: LEGACY_META,
    settings: DEFAULT_SETTINGS,
    callbacks,
    store,
  });
  const chunked = new ChunkedWorld({ seed: LEGACY_META.seed, preset: LEGACY_META.preset });
  state.chunked = chunked;
  state.logic = chunked;
  state.world = new World({ sizeX: 128, sizeY: WORLD_HEIGHT, sizeZ: 128 });
  state.player = new Player(CONFIG.player, () => false);
  return { state, migrations };
}

async function loadAndSave(store: IWorldStore): Promise<Session> {
  const current = session(store);
  const { state } = current;
  if (!state.world) throw new Error('harness world missing');
  state.save.beginLoad();
  const load = await loadSave(state, state.world);
  if (!load) throw new Error('load abandoned');
  state.save.settleLoad(load.isSaveBlocked);
  expect(load.isSaveBlocked).toBe(false);
  expect(load.wasLoadedFromSave).toBe(true);
  expect(await saveNow(state)).toBe(true);
  return current;
}

describe('legacy world migrate/save/reload round-trip', () => {
  test('every save writes 1024x96, backup kept, dropped count surfaced', async () => {
    const original = legacyText();
    const data = new Map([[LEGACY_META.id, original]]);
    const store = mapStore(data);

    const first = await loadAndSave(store);
    expect(first.state.worldMeta).toMatchObject({ size: 1024, sizeY: 96 });
    expect(first.migrations).toHaveLength(1);
    expect(first.migrations[0]).toMatchObject({ droppedEdits: 3, droppedChunks: 2 });
    expect(first.migrations[0]?.meta.size).toBe(1024);
    expect(data.get(`${LEGACY_META.id}:pre-migration-backup`)).toBe(original);

    const reloadAndSave = async (): Promise<void> => {
      const stored = decodeSave(data.get(LEGACY_META.id) ?? '');
      expect(stored?.meta).toMatchObject({ size: 1024, sizeY: 96 });
      expect(stored?.chunkEdits?.version).toBe(2);
      const next = await loadAndSave(store);
      expect(next.state.chunked?.get(3, 32, 5)).toBe(BLOCK.planks);
      // Backup is the untouched pre-migration original, never overwritten.
      expect(data.get(`${LEGACY_META.id}:pre-migration-backup`)).toBe(original);
    };
    await reloadAndSave();
    await reloadAndSave();
  }, 30_000);

  test('already-broken save (legacy size + v2) loads, saves repaired, reloads', async () => {
    const broken: SaveSnapshot = {
      version: 1,
      meta: LEGACY_META,
      player: { pos: { x: 583, y: 33, z: 10 }, yaw: 0, pitch: 0 },
      selectedSlot: 0,
      hotbar: [],
      inventory: [],
      health: 20,
      hunger: 20,
      timeOfDay: 0.3,
      chunkEdits: {
        version: 2,
        genVersion: TERRAIN_GEN_VERSION,
        seed: 42,
        preset: 'normal',
        chunks: [{ cx: 0, cz: 0, edits: [[chunkIndex(3, 32, 5), BLOCK.planks]] }],
      },
    };
    const data = new Map([[LEGACY_META.id, encodeSave(broken)]]);
    const store = mapStore(data);
    const recovered = await loadAndSave(store);
    // x=583 clamps inside the border (migration half-block clamp: 511.5).
    expect(recovered.state.player?.pos.x).toBeCloseTo(511.5);
    expect(decodeSave(data.get(LEGACY_META.id) ?? '')?.meta).toMatchObject({ size: 1024, sizeY: 96 });
    await loadAndSave(store);
    expect(decodeSave(data.get(LEGACY_META.id) ?? '')?.meta.size).toBe(1024);
  }, 30_000);
});

describe('shell adoption of a migrated meta', () => {
  test('index/session meta becomes 1024 and dropped edits toast with count', () => {
    const deps = createShellDeps({ storage: null, worldStore: new MemoryWorldStore() });
    deps.worlds.upsert(LEGACY_META);
    const callbacks = createGameCallbacks({
      deps,
      isCancelled: () => false,
      currentUi: () => ({ kind: 'title' }),
      pauseGame: () => undefined,
    });
    callbacks.onWorldMigrated?.({
      meta: { ...LEGACY_META, size: 1024 },
      fromSize: 48,
      droppedEdits: 3,
      droppedChunks: 2,
      backupKept: true,
    });
    expect(deps.worlds.listWorlds()[0]?.size).toBe(1024);
    expect(deps.session.state.worlds[0]?.size).toBe(1024);
    // A stale pre-migration meta upserted afterwards must not downgrade.
    deps.worlds.upsert({ ...LEGACY_META, updatedAt: 999 });
    expect(deps.worlds.listWorlds()[0]?.size).toBe(1024);
    const messages = deps.toasts.state.toasts.map((toast) => toast.message);
    expect(messages.some((message) => message.includes('3') && /outside|dropped|removed/i.test(message))).toBe(true);
  });
});
