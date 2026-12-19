import { describe, expect, test } from 'vitest';

import { DEFAULT_SETTINGS } from '../src/application/ports';
import { BLOCK, isSolidBlock } from '../src/config/blocks';
import { MobSystem } from '../src/domain/entities';
import { Rng } from '../src/domain/rng';
import {
  MAX_EXPORT_CODE_CHARS,
  MAX_SAVE_CHARS,
  classifySave,
  decodeSave,
  encodeSave,
  quarantineKey,
  snapshotFromWorld,
} from '../src/domain/save';
import { TerrainGenerator, minimumDiamondOre } from '../src/domain/terrain/terrain-generator';
import { World } from '../src/domain/world';
import {
  MemoryWorldStore,
  WorldsRepository,
  createWorldMeta,
  encodeWorldExport,
  parseWorldImport,
} from '../src/presentation/react/worlds';

/**
 * Wave-2 residuals group A regression tests (2026-12-18):
 * ambient mob spawn, save quarantine, export unification, diamond/flat
 * worldgen, settings restore + checksum coverage.
 */

function grassWorld(): World {
  const world = new World({ sizeX: 48, sizeY: 40, sizeZ: 48 });
  world.transact(() => {
    for (let x = 0; x < 48; x++) {
      for (let z = 0; z < 48; z++) {
        world.set(x, 11, z, BLOCK.dirt);
        world.set(x, 12, z, BLOCK.grass);
      }
    }
  });
  return world;
}

describe('ambient mob spawn against a real World (float-coord defect)', () => {
  test('World.surfaceY/surfaceBlockId floor float world coordinates', () => {
    const world = grassWorld();
    expect(world.get(10.7, 12, 10.2)).toBe(0); // integer-only lookup: the old trap
    expect(world.surfaceY(10.7, 10.2)).toBe(13);
    expect(world.surfaceBlockId(10.7, 10.2)).toBe(BLOCK.grass);
    expect(world.surfaceY(-0.5, 10)).toBeNull();
    expect(world.surfaceY(48.1, 10)).toBeNull();
  });

  test('passives actually spawn with integer-only world probes (game wiring shape)', () => {
    const world = grassWorld();
    // Deliberately the pre-fix game wiring: probes that only work for
    // integer columns because World.get rejects floats. The spawner must
    // floor candidates before calling them.
    const surfaceY = (x: number, z: number): number | null => {
      if (x < 0 || x >= world.sx || z < 0 || z >= world.sz) return null;
      for (let y = world.sy - 1; y >= 0; y--) {
        if (isSolidBlock(world.get(x, y, z))) return y + 1;
      }
      return null;
    };
    const system = new MobSystem({ grassBlockId: BLOCK.grass, despawnDistance: 1000 });
    const context = {
      isSolid: (x: number, y: number, z: number) =>
        y < 0 || x < 0 || x >= world.sx || z < 0 || z >= world.sz ? y < 13 : isSolidBlock(world.get(x, y, z)),
      surfaceY,
      surfaceBlockId: (x: number, z: number) => {
        const y = surfaceY(x, z);
        return y === null ? null : world.get(x, y - 1, z);
      },
      playerPos: { x: 24.5, y: 13, z: 24.5 },
      isNight: false,
      rng: new Rng(1234),
    };
    let spawned = 0;
    for (let t = 0; t < 30; t += 0.05) {
      spawned += system.update(0.05, context).filter((e) => e.type === 'mob-spawned').length;
    }
    expect(spawned).toBeGreaterThan(0);
    expect(system.countTemperament('passive')).toBeGreaterThan(0);
    for (const mob of system.all()) {
      expect(world.surfaceBlockId(mob.pos.x, mob.pos.z)).toBe(BLOCK.grass);
      expect(mob.pos.y).toBeGreaterThanOrEqual(12.9);
    }
  });

  test('hostiles spawn at night on the same real world', () => {
    const world = grassWorld();
    const system = new MobSystem({ grassBlockId: BLOCK.grass, despawnDistance: 1000 });
    const context = {
      isSolid: (x: number, y: number, z: number) =>
        y < 0 || x < 0 || x >= world.sx || z < 0 || z >= world.sz ? y < 13 : isSolidBlock(world.get(x, y, z)),
      surfaceY: (x: number, z: number) => world.surfaceY(x, z),
      surfaceBlockId: (x: number, z: number) => world.surfaceBlockId(x, z),
      playerPos: { x: 24.5, y: 13, z: 24.5 },
      isNight: true,
      rng: new Rng(99),
    };
    for (let t = 0; t < 30; t += 0.05) system.update(0.05, context);
    expect(system.countTemperament('hostile')).toBeGreaterThan(0);
  });
});

describe('diamond availability + flat progression (worldgen)', () => {
  test('every seed/size/preset meets the diamond floor, in the depth band', () => {
    const presets = ['normal', 'flat', 'island', 'mountains'] as const;
    const cases: { seed: number; preset: (typeof presets)[number]; size: number }[] = [];
    for (let seed = 0; seed < 20; seed++) cases.push({ seed: seed * 7919 + 13, preset: 'normal', size: 48 });
    for (const preset of presets) {
      for (let seed = 0; seed < 6; seed++) cases.push({ seed: seed * 104729 + 7, preset, size: 48 });
      cases.push({ seed: 4242, preset, size: 72 }, { seed: 4242, preset, size: 96 });
    }
    for (const { seed, preset, size } of cases) {
      const world = new World({ sizeX: size, sizeY: 40, sizeZ: size });
      new TerrainGenerator({ seed, preset, waterLevel: 11, size }).generate(world);
      let diamond = 0;
      let aboveBand = 0;
      const layer = size * size;
      for (let i = 0; i < world.data.length; i++) {
        if (world.data[i] === BLOCK.diamondOre) {
          diamond++;
          if (Math.floor(i / layer) > 6) aboveBand++;
        }
      }
      expect(diamond, `${preset} seed=${seed} size=${size}`).toBeGreaterThanOrEqual(minimumDiamondOre(size, size));
      expect(aboveBand).toBe(0);
    }
  }, 60_000);

  test('flat survival can progress: wood, food leaves, coal, iron, diamond', () => {
    for (const seed of [1, 42, 1337, 2024, 555]) {
      const world = new World({ sizeX: 48, sizeY: 40, sizeZ: 48 });
      new TerrainGenerator({ seed, preset: 'flat', waterLevel: 11, size: 48 }).generate(world);
      const count = (id: number) => world.data.reduce((n, v) => n + (v === id ? 1 : 0), 0);
      expect(count(BLOCK.log)).toBeGreaterThanOrEqual(20);
      expect(count(BLOCK.leaves)).toBeGreaterThan(50);
      expect(count(BLOCK.coalOre)).toBeGreaterThan(0);
      expect(count(BLOCK.ironOre)).toBeGreaterThan(0);
      expect(count(BLOCK.diamondOre)).toBeGreaterThanOrEqual(6);
    }
  });
});

function settingsFixture() {
  const world = new World({ sizeX: 48, sizeY: 40, sizeZ: 48 });
  world.set(1, 12, 1, BLOCK.grass);
  const settings = { ...DEFAULT_SETTINGS, fov: 90, muted: true, quality: 'low' as const };
  const snapshot = snapshotFromWorld(world, {
    meta: {
      id: 'w-settings',
      name: 'Settings',
      seed: 1,
      size: 48,
      preset: 'normal',
      mode: 'creative',
      createdAt: 1,
      updatedAt: 2,
    },
    player: { pos: { x: 1, y: 13, z: 1 }, yaw: 0, pitch: 0 },
    selectedSlot: 0,
    hotbar: [],
    inventory: [],
    health: 20,
    hunger: 20,
    timeOfDay: 0.3,
    settings,
    objectives: { done: ['break'] },
    savedAt: 12345,
  });
  return { snapshot, settings };
}

describe('settings restore + checksum coverage', () => {
  test('snapshot settings round-trip (the restore source)', () => {
    const { snapshot, settings } = settingsFixture();
    expect(decodeSave(encodeSave(snapshot))?.settings).toEqual(settings);
  });

  test('junk/partial settings in a save are sanitized, not cast', () => {
    const { snapshot } = settingsFixture();
    const parsed = JSON.parse(encodeSave(snapshot)) as Record<string, unknown>;
    const { checksum: _c, ...rest } = parsed;
    const decoded = decodeSave(
      JSON.stringify({ ...rest, settings: { fov: 9999, muted: 'yes', quality: 'ultra', backend: 'webgl' } }),
    );
    expect(decoded?.settings?.fov).toBe(110);
    expect(decoded?.settings?.muted).toBe(DEFAULT_SETTINGS.muted);
    expect(decoded?.settings?.quality).toBe(DEFAULT_SETTINGS.quality);
    expect(decoded?.settings?.backend).toBe('webgl');
    expect(decoded?.settings?.sensitivity).toBe(DEFAULT_SETTINGS.sensitivity);
  });

  test('checksum now covers settings, objectives and savedAt', () => {
    const { snapshot } = settingsFixture();
    const parsed = JSON.parse(encodeSave(snapshot)) as Record<string, unknown>;
    const tamperSettings = {
      ...parsed,
      settings: { ...(parsed['settings'] as object), fov: 51 },
    };
    expect(decodeSave(JSON.stringify(tamperSettings))).toBeNull();
    expect(decodeSave(JSON.stringify({ ...parsed, objectives: { done: [] } }))).toBeNull();
    expect(decodeSave(JSON.stringify({ ...parsed, savedAt: 999 }))).toBeNull();
  });

  test('legacy-checksum saves still load and upgrade on re-encode', () => {
    const { snapshot } = settingsFixture();
    const parsed = JSON.parse(encodeSave(snapshot)) as Record<string, unknown>;
    // Reproduce the pre-widening checksum (settings/objectives/savedAt excluded).
    const legacyText = JSON.stringify([
      parsed['version'],
      parsed['meta'],
      parsed['player'],
      parsed['selectedSlot'],
      parsed['hotbar'],
      parsed['inventory'],
      parsed['health'],
      parsed['hunger'],
      parsed['timeOfDay'],
      parsed['edits'] ?? null,
      parsed['dataRle'] ?? null,
    ]);
    let h = 0x811c9dc5;
    for (let i = 0; i < legacyText.length; i++) h = Math.imul(h ^ legacyText.charCodeAt(i), 0x01000193);
    const legacy = { ...parsed, checksum: (h >>> 0).toString(16).padStart(8, '0') };
    const decoded = decodeSave(JSON.stringify(legacy));
    expect(decoded?.settings?.fov).toBe(90);
    // Re-encoding upgrades: now settings tampering is caught.
    const upgraded = JSON.parse(encodeSave(decoded as NonNullable<typeof decoded>)) as Record<string, unknown>;
    expect(
      decodeSave(JSON.stringify({ ...upgraded, settings: { ...(upgraded['settings'] as object), fov: 51 } })),
    ).toBeNull();
  });
});

describe('save classification + quarantine (never conflate invalid with absent)', () => {
  const meta = createWorldMeta({ name: 'Q', seed: 5, size: 48, preset: 'normal', mode: 'creative' }, 10, 'wq');
  const validText = () =>
    encodeSave(
      snapshotFromWorld(new World({ sizeX: 48, sizeY: 40, sizeZ: 48 }), {
        meta,
        player: { pos: { x: 1, y: 13, z: 1 }, yaw: 0, pitch: 0 },
        selectedSlot: 0,
        hotbar: [],
        inventory: [],
        health: 20,
        hunger: 20,
        timeOfDay: 0.3,
      }),
    );

  test('absent vs ok vs corrupt vs newer-version vs size/id mismatch vs too-large', () => {
    expect(classifySave(null).status).toBe('absent');
    expect(classifySave(undefined).status).toBe('absent');
    expect(classifySave(validText(), { id: 'wq', size: 48, sizeY: 40 }).status).toBe('ok');
    expect(classifySave('').status).toBe('invalid'); // present-but-empty is not absent
    expect(classifySave('{not json')).toMatchObject({ status: 'invalid', reason: 'corrupt' });
    const parsed = JSON.parse(validText()) as Record<string, unknown>;
    expect(classifySave(JSON.stringify({ ...parsed, version: 2 }))).toMatchObject({
      status: 'invalid',
      reason: 'newer-version',
    });
    expect(classifySave(JSON.stringify({ ...parsed, health: 1 }))).toMatchObject({
      status: 'invalid',
      reason: 'corrupt',
    }); // checksum
    expect(classifySave(validText(), { id: 'other' })).toMatchObject({ status: 'invalid', reason: 'id-mismatch' });
    expect(classifySave(validText(), { size: 72 })).toMatchObject({ status: 'invalid', reason: 'size-mismatch' });
    expect(classifySave(validText(), { size: 48, sizeY: 41 })).toMatchObject({
      status: 'invalid',
      reason: 'size-mismatch',
    });
    expect(classifySave('x'.repeat(MAX_SAVE_CHARS + 1))).toMatchObject({ status: 'invalid', reason: 'too-large' });
  });

  test('repository: quarantine keeps original, export/delete/fresh are explicit choices', async () => {
    const store = new MemoryWorldStore();
    const repo = new WorldsRepository(null, store);
    repo.upsert(meta);
    await store.save(meta.id, '{corrupt!!');

    const inspected = await repo.inspectWorldSave(meta);
    expect(inspected.classification).toMatchObject({ status: 'invalid', reason: 'corrupt' });
    expect(inspected.hasQuarantine).toBe(true);
    expect(await store.load(meta.id)).toBe('{corrupt!!'); // original untouched
    expect(await store.load(quarantineKey(meta.id))).toBe('{corrupt!!');
    expect(await repo.exportQuarantinedWorld(meta)).toBe('{corrupt!!');

    // Deleting the quarantine alone does not touch the original.
    await repo.deleteQuarantinedWorld(meta);
    expect(await store.load(quarantineKey(meta.id))).toBeNull();
    expect(await store.load(meta.id)).toBe('{corrupt!!');

    // Start fresh: original removed, quarantine re-created and kept.
    const fresh = await repo.startFreshWorld(meta);
    expect(fresh.status).toBe('invalid');
    expect(await store.load(meta.id)).toBeNull();
    expect(await repo.exportQuarantinedWorld(meta)).toBe('{corrupt!!');
    expect((await repo.inspectWorldSave(meta)).classification.status).toBe('absent');
    expect((await repo.inspectWorldSave(meta)).hasQuarantine).toBe(true);

    // Deleting the world removes the quarantine too.
    await repo.deleteWorld(meta.id);
    expect(await store.load(quarantineKey(meta.id))).toBeNull();
  });

  test('repository: a valid save is never quarantined or discarded as fresh', async () => {
    const store = new MemoryWorldStore();
    const repo = new WorldsRepository(null, store);
    repo.upsert(meta);
    await store.save(meta.id, validText());
    const inspected = await repo.inspectWorldSave(meta);
    expect(inspected.classification.status).toBe('migratable');
    expect(inspected.hasQuarantine).toBe(false);
  });
});

describe('export format unification (canonical VOXEL1., legacy import)', () => {
  const meta = createWorldMeta({ name: 'X', seed: 9, size: 48, preset: 'normal', mode: 'survival' }, 10, 'wx');
  const playedText = () => {
    const world = new World({ sizeX: 48, sizeY: 40, sizeZ: 48 });
    world.set(3, 12, 3, BLOCK.brick);
    return encodeSave(
      snapshotFromWorld(world, {
        meta,
        player: { pos: { x: 3.5, y: 13, z: 3.5 }, yaw: 1, pitch: 0 },
        selectedSlot: 1,
        hotbar: [],
        inventory: [{ itemId: 'apple', count: 2 }],
        health: 18,
        hunger: 15,
        timeOfDay: 0.4,
      }),
    );
  };

  test('export is always VOXEL1. and round-trips voxels/meta; legacy shapes still import', async () => {
    const store = new MemoryWorldStore();
    const repo = new WorldsRepository(null, store);
    repo.upsert(meta);
    await store.save(meta.id, playedText());

    const code = await repo.exportWorld(meta);
    expect(code.startsWith('VOXEL1.')).toBe(true);
    const parsed = parseWorldImport(code);
    expect(parsed?.meta).toEqual(meta);
    expect(parsed?.snapshot?.health).toBe(18);

    // Legacy shell wrapper and raw stored-save JSON import to the same world.
    await Promise.all(
      [encodeWorldExport(meta, playedText()), playedText()].map(async (legacyCode) => {
        const fresh = new WorldsRepository(null, new MemoryWorldStore());
        const imported = await fresh.importWorld(legacyCode, 99);
        expect(imported?.id).toBe('wx');
        const stored = decodeSave((await fresh.worldStore.load('wx')) ?? '');
        expect(stored?.meta.id).toBe('wx');
        expect(stored?.dataRle).toBe(parsed?.snapshot?.dataRle);
      }),
    );
    // Legacy meta-only wrapper (never played) imports without a save.
    const metaOnly = new WorldsRepository(null, new MemoryWorldStore());
    expect((await metaOnly.importWorld(encodeWorldExport(meta, null), 99))?.id).toBe('wx');
    expect(await metaOnly.worldStore.load('wx')).toBeNull();
  });

  test('never-played world exports canonical edits-only code that imports', async () => {
    const repo = new WorldsRepository(null, new MemoryWorldStore());
    repo.upsert(meta);
    const code = await repo.exportWorld(meta);
    expect(code.startsWith('VOXEL1.')).toBe(true);
    const fresh = new WorldsRepository(null, new MemoryWorldStore());
    expect((await fresh.importWorld(code, 99))?.name).toBe('X');
    expect(decodeSave((await fresh.worldStore.load('wx')) ?? '')?.edits).toEqual([]);
  });

  test('corrupt / oversized / size-mismatched imports are rejected whole', async () => {
    const repo = new WorldsRepository(null, new MemoryWorldStore());
    expect(await repo.importWorld('VOXEL1.!!!')).toBeNull();
    expect(await repo.importWorld(encodeWorldExport(meta, 'blocks!'))).toBeNull();
    expect(await repo.importWorld('x'.repeat(MAX_SAVE_CHARS + 1))).toBeNull();
    expect(parseWorldImport(`VOXEL1.${'A'.repeat(MAX_EXPORT_CODE_CHARS)}`)).toBeNull();
    // Snapshot voxels for 48 but meta claims 72: reject, do not coerce.
    const mismatched = JSON.parse(playedText()) as Record<string, unknown>;
    const { checksum: _c, ...rest } = mismatched;
    const bad = JSON.stringify({ ...rest, meta: { ...(rest['meta'] as object), size: 72 } });
    expect(await repo.importWorld(bad)).toBeNull();
    expect(repo.listWorlds()).toEqual([]);
  });

  test('exporting a corrupt save quarantines and throws instead of exporting empty', async () => {
    const store = new MemoryWorldStore();
    const repo = new WorldsRepository(null, store);
    repo.upsert(meta);
    await store.save(meta.id, '{corrupt');
    await expect(repo.exportWorld(meta)).rejects.toThrow(/quarantined/);
    expect(await store.load(meta.id)).toBe('{corrupt');
    expect(await repo.exportQuarantinedWorld(meta)).toBe('{corrupt');
  });
});
