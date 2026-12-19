import { describe, expect, it } from 'vitest';

import { aim, clampPlayerToExtent, isSolid } from '../src/application/aiming';
import { createGameState, type GameState } from '../src/application/game-state';
import { fogRangeForRenderDistance, streamChunkRadius } from '../src/application/game-tuning';
import { placeOnce } from '../src/application/place-block';
import { DEFAULT_SETTINGS, NO_GAME_CONTROLS, sanitizeSettings, type WorldMeta } from '../src/application/ports';
import { bootstrapWorld } from '../src/application/world-bootstrap';
import { applySnapshot, fillWindow, recentredOrigin, windowOriginFor } from '../src/application/world-window';
import { AIR, BLOCK } from '../src/config/blocks';
import {
  clampToWorldExtent,
  CONFIG,
  DEFAULT_RENDER_DISTANCE,
  isInsideWorldExtent,
  RENDER_DISTANCES,
  WORLD_EXTENT,
  WORLD_HEIGHT,
} from '../src/config/config';
import { ChunkedWorld } from '../src/domain/chunked-world';
import type { GameEvent, IWorldStore } from '../src/domain/contracts';
import { NULL_LOG } from '../src/domain/logging';
import { planPlacement } from '../src/domain/placement';
import { Player } from '../src/domain/player';
import { encodeRle, type SaveSnapshot } from '../src/domain/save';
import { World } from '../src/domain/world';

/**
 * World-size contract (Jo, 2026-12-19): playable extent 1024x96x1024
 * (x/z in [-512, 512)), render window diameter = Settings.renderDistance
 * (default 128), streaming radius = diameter/32 + 1 chunks.
 */

const meta = (preset: WorldMeta['preset'], size = WORLD_EXTENT): WorldMeta => ({
  id: `extent-${preset}`,
  name: 'Extent',
  seed: 1337,
  size,
  preset,
  mode: 'creative',
  createdAt: 0,
  updatedAt: 0,
});

describe('extent helpers', () => {
  it('block bounds are [-512, 512) on x/z and [0, 96) on y', () => {
    expect(isInsideWorldExtent(-512, 0, -512)).toBe(true);
    expect(isInsideWorldExtent(511, 95, 511)).toBe(true);
    expect(isInsideWorldExtent(512, 0, 0)).toBe(false);
    expect(isInsideWorldExtent(-513, 0, 0)).toBe(false);
    expect(isInsideWorldExtent(0, 96, 0)).toBe(false);
    expect(isInsideWorldExtent(0, -1, 0)).toBe(false);
  });

  it('clamp keeps a body half-width inside the border', () => {
    expect(clampToWorldExtent(10_000, 0.3)).toBeCloseTo(511.7);
    expect(clampToWorldExtent(-10_000, 0.3)).toBeCloseTo(-511.7);
    expect(clampToWorldExtent(24.5, 0.3)).toBe(24.5);
  });
});

describe('render distance settings', () => {
  it('defaults to 128 and sanitizes to the allowed diameters', () => {
    expect(DEFAULT_SETTINGS.renderDistance).toBe(DEFAULT_RENDER_DISTANCE);
    expect(sanitizeSettings({}).renderDistance).toBe(128);
    expect(sanitizeSettings({ renderDistance: 64 }).renderDistance).toBe(64);
    expect(sanitizeSettings({ renderDistance: 192 }).renderDistance).toBe(192);
    expect(sanitizeSettings({ renderDistance: 100 }).renderDistance).toBe(128);
    expect(sanitizeSettings({ renderDistance: '128' }).renderDistance).toBe(128);
    expect(sanitizeSettings(null).renderDistance).toBe(128);
  });

  it('streaming radius is half the diameter in chunks plus one ring', () => {
    expect(RENDER_DISTANCES.map((d) => streamChunkRadius(d))).toEqual([3, 4, 5, 7]);
  });

  it('fog is matched to the diameter (near 0.28x, far 0.48x)', () => {
    expect(fogRangeForRenderDistance(128)).toEqual({ near: 128 * 0.28, far: 128 * 0.48 });
    expect(fogRangeForRenderDistance(64).far).toBeLessThan(fogRangeForRenderDistance(192).far);
  });
});

describe('bootstrap window dims', () => {
  it('window is renderDistance x 96 x renderDistance for every distance', () => {
    for (const distance of RENDER_DISTANCES) {
      const boot = bootstrapWorld(meta('flat'), distance);
      expect(boot.world.sx).toBe(distance);
      expect(boot.world.sy).toBe(WORLD_HEIGHT);
      expect(boot.world.sz).toBe(distance);
      expect(boot.renderDistance).toBe(distance);
    }
  }, 30_000);

  it('every preset streams through ChunkedWorld, spawn inside the extent', () => {
    for (const preset of ['normal', 'flat', 'island', 'mountains'] as const) {
      const boot = bootstrapWorld(meta(preset), 64);
      expect(boot.chunked).toBe(boot.logic);
      expect(isInsideWorldExtent(Math.floor(boot.spawn.x), Math.floor(boot.spawn.y), Math.floor(boot.spawn.z))).toBe(
        true,
      );
    }
  }, 30_000);

  it('legacy meta.size no longer sizes the window', () => {
    const boot = bootstrapWorld(meta('normal', 48));
    expect(boot.world.sx).toBe(DEFAULT_RENDER_DISTANCE);
    expect(boot.world.sy).toBe(WORLD_HEIGHT);
  }, 30_000);
});

describe('recentring at the 128 default', () => {
  it('centres on the player and settles; border window overhangs the extent', () => {
    const world = new World({ sizeX: 128, sizeY: WORLD_HEIGHT, sizeZ: 128 });
    const origin = windowOriginFor({ x: 0, z: 0 }, 128);
    expect(origin).toEqual({ x: -64, z: -64 });
    expect(recentredOrigin(world, origin, { x: 0, z: 0 })).toBeNull();
    const walked = { x: 48, z: 0 };
    const next = recentredOrigin(world, origin, walked);
    expect(next).not.toBeNull();
    expect(recentredOrigin(world, next ?? origin, walked)).toBeNull();
    // At the east border the window extends past x=512 (masked on fill).
    expect(windowOriginFor({ x: 511.7, z: 0 }, 128).x).toBe(448);
  });

  it('fillWindow masks voxels outside the extent to AIR', () => {
    const chunked = new ChunkedWorld({ seed: 1337 });
    chunked.set(511, 40, 0, BLOCK.stone);
    chunked.set(512, 40, 0, BLOCK.stone);
    const world = new World({ sizeX: 128, sizeY: WORLD_HEIGHT, sizeZ: 128 });
    fillWindow(world, chunked, { x: 448, z: -64 });
    expect(world.get(511 - 448, 40, 64)).toBe(BLOCK.stone);
    expect(world.get(512 - 448, 40, 64)).toBe(AIR);
  }, 30_000);
});

function borderGame(events: GameEvent[]): GameState {
  const store: IWorldStore = {
    load: () => Promise.resolve(null),
    save: () => Promise.resolve(),
    remove: () => Promise.resolve(),
    list: () => Promise.resolve([]),
  };
  const state = createGameState({
    canvas: {} as unknown as HTMLCanvasElement,
    layer: {} as unknown as HTMLElement,
    controls: NO_GAME_CONTROLS,
    log: NULL_LOG,
    meta: meta('normal'),
    settings: DEFAULT_SETTINGS,
    callbacks: {
      onEvent: (event) => events.push(event),
      onHud: () => undefined,
      onPauseRequest: () => undefined,
      onReady: () => undefined,
      onFatal: () => undefined,
    },
    store,
  });
  const chunked = new ChunkedWorld({ seed: 1337 });
  state.chunked = chunked;
  state.logic = chunked;
  state.world = new World({ sizeX: 128, sizeY: WORLD_HEIGHT, sizeZ: 128 });
  state.player = new Player(CONFIG.player, () => false);
  return state;
}

describe('border enforcement', () => {
  it('aim cannot target a block outside the extent; inside border block places', () => {
    const events: GameEvent[] = [];
    const state = borderGame(events);
    const chunked = state.chunked;
    const player = state.player;
    if (!chunked || !player) throw new Error('harness');
    for (const x of [510, 511]) chunked.set(x, 41, 0, AIR);
    chunked.set(512, 41, 0, BLOCK.stone);
    player.pos = { x: 509.5, y: 40, z: 0.5 };
    player.yaw = -Math.PI / 2; // face +x
    player.pitch = 0;
    expect(aim(state)).toBeNull();
    placeOnce(state, 'discrete');
    expect(chunked.get(511, 41, 0)).toBe(AIR);
    // Positive control: the last inside column is targetable/placeable.
    chunked.set(511, 41, 0, BLOCK.stone);
    expect(aim(state)?.x).toBe(511);
    placeOnce(state, 'discrete');
    expect(chunked.get(510, 41, 0)).toBe(BLOCK.grass);
    // Outside the extent is solid for physics (invisible border wall).
    expect(isSolid(state, 512, 41, 0)).toBe(true);
    expect(isSolid(state, -513, 41, 0)).toBe(true);
  }, 30_000);

  it('clampPlayerToExtent pulls an out-of-extent player back and kills outward velocity', () => {
    const player = new Player(CONFIG.player, () => false);
    player.pos = { x: 600, y: 40, z: -600 };
    player.vel = { x: 5, y: 0, z: -5 };
    clampPlayerToExtent(player);
    expect(player.pos.x).toBeCloseTo(511.7);
    expect(player.pos.z).toBeCloseTo(-511.7);
    expect(player.vel.x).toBe(0);
    expect(player.vel.z).toBe(0);
  });

  it('a destination outside the extent is rejected out-of-bounds', () => {
    // Defence in depth: with the player clamped inside and aim filtered
    // to inside blocks, an outside destination is barely reachable in
    // play, but placeOnce computes destinationInBounds with the extent
    // check, so the plan must refuse it rather than write outside.
    const plan = planPlacement({
      itemId: 'block:grass',
      item: { blockId: BLOCK.grass, food: 0 },
      policy: { consumesInventory: false },
      ownedCount: 0,
      hit: { x: 511, y: 41, z: 0, nx: 1, ny: 0, nz: 0, blockId: BLOCK.stone, distance: 1 },
      existing: AIR,
      destinationInBounds: isInsideWorldExtent(512, 41, 0),
      overlapsPlayer: false,
    });
    expect(plan).toEqual({ ok: false, reason: 'out-of-bounds' });
  });
});

describe('legacy bounded save stamp', () => {
  it('48x40x48 dataRle stamps into the chunked world under the new window', () => {
    const size = 48;
    const legacyHeight = 40;
    const data = new Uint8Array(size * legacyHeight * size).fill(BLOCK.stone);
    const snapshot: SaveSnapshot = {
      version: 1,
      meta: meta('flat', size),
      player: { pos: { x: 24.5, y: 41, z: 24.5 }, yaw: 0, pitch: 0 },
      selectedSlot: 0,
      hotbar: [],
      inventory: [],
      health: 20,
      hunger: 20,
      timeOfDay: 0.32,
      dataRle: encodeRle(data),
    };
    const chunked = new ChunkedWorld({ seed: 1337, preset: 'flat' });
    const world = new World({ sizeX: 128, sizeY: WORLD_HEIGHT, sizeZ: 128 });
    const origin = applySnapshot(world, chunked, snapshot);
    expect(origin).not.toBeNull();
    expect(chunked.get(0, 0, 0)).toBe(BLOCK.stone);
    expect(chunked.get(47, 39, 47)).toBe(BLOCK.stone);
    expect(world.get(24 - (origin?.x ?? 0), 39, 24 - (origin?.z ?? 0))).toBe(BLOCK.stone);
  }, 30_000);
});
