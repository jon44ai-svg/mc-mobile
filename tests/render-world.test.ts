import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { initialPixelRatio, parseBackendPreference } from '../src/application/renderer-factory';
import { BLOCK } from '../src/config/blocks';
import { World } from '../src/domain/world';
import { Particles } from '../src/infrastructure/render/particles';
import { Sky } from '../src/infrastructure/render/sky';
import { ViewModel } from '../src/infrastructure/render/viewmodel';
import { WorldRenderer } from '../src/infrastructure/render/world-renderer';

function makeWorld(): World {
  const world = new World({ sizeX: 48, sizeY: 40, sizeZ: 48 });
  world.transact(() => {
    for (let z = 0; z < 48; z++) {
      for (let x = 0; x < 48; x++) {
        world.set(x, 10, z, BLOCK.grass);
        world.set(x, 9, z, BLOCK.dirt);
      }
    }
    world.set(24, 11, 24, BLOCK.glass);
    world.set(25, 11, 24, BLOCK.water);
    world.set(20, 11, 20, BLOCK.flower);
  });
  return world;
}

describe('WorldRenderer (sync fallback)', () => {
  it('meshes all chunks, splits opaque/translucent, tracks stats', () => {
    const world = makeWorld();
    const scene = new THREE.Scene();
    const renderer = new WorldRenderer(world, scene, { useWorkers: false });
    expect(renderer.stats.chunks).toBe(27); // 3 x 3 (40/16) x 3
    expect(renderer.stats.usingWorkers).toBe(false);
    renderer.rebuild(); // budgeted: drain over successive frames
    for (let i = 0; i < 60 && renderer.stats.dirtyChunks > 0; i++) renderer.update();
    const stats = renderer.stats;
    expect(stats.dirtyChunks).toBe(0);
    expect(stats.meshedChunks).toBe(27);
    expect(stats.quadsOpaque).toBeGreaterThan(48 * 48); // ground top + sides
    expect(stats.quadsTranslucent).toBeGreaterThan(0); // glass + water
    expect(scene.children).toContain(renderer.group);
    renderer.dispose();
    expect(scene.children).not.toContain(renderer.group);
  });

  it('update() respects the sync budget', () => {
    const world = makeWorld();
    const renderer = new WorldRenderer(world, new THREE.Scene(), {
      useWorkers: false,
      syncBudgetPerUpdate: 5,
    });
    renderer.update();
    // Count budget is a cap; the 4ms time budget may stop earlier.
    expect(renderer.stats.meshedChunks).toBeGreaterThanOrEqual(1);
    expect(renderer.stats.meshedChunks).toBeLessThanOrEqual(5);
    for (let i = 0; i < 60 && renderer.stats.dirtyChunks > 0; i++) renderer.update();
    expect(renderer.stats.dirtyChunks).toBe(0);
    renderer.dispose();
  });

  it('block changes dirty only the affected chunk(s)', () => {
    const world = makeWorld();
    const renderer = new WorldRenderer(world, new THREE.Scene(), { useWorkers: false });
    renderer.rebuild();
    for (let i = 0; i < 60 && renderer.stats.dirtyChunks > 0; i++) renderer.update();
    world.set(24, 12, 24, BLOCK.stone); // interior of chunk (1,0,1)
    expect(renderer.stats.dirtyChunks).toBe(1);
    renderer.update();
    expect(renderer.stats.dirtyChunks).toBe(0);
    world.set(16, 12, 16, BLOCK.stone); // chunk corner: 4 chunks in x/z
    expect(renderer.stats.dirtyChunks).toBe(4);
    renderer.dispose();
  });

  it('setDaylight clamps and dispose is idempotent', () => {
    const renderer = new WorldRenderer(makeWorld(), new THREE.Scene(), { useWorkers: false });
    renderer.setDaylight(2);
    expect(renderer.daylight).toBe(1);
    renderer.setDaylight(-1);
    expect(renderer.daylight).toBe(0);
    renderer.dispose();
    renderer.dispose();
    renderer.update(); // no throw after dispose
  });
});

describe('Sky / Particles / ViewModel', () => {
  it('sky daylight follows time of day and manages fog', () => {
    const scene = new THREE.Scene();
    const sky = new Sky(scene);
    sky.update(0.5, { x: 24, y: 20, z: 24 }); // noon
    expect(sky.daylight).toBeGreaterThan(0.9);
    const noonFog = sky.fogColor.getHex();
    sky.update(0, { x: 24, y: 20, z: 24 }); // midnight
    expect(sky.daylight).toBeLessThan(0.3);
    expect(sky.fogColor.getHex()).not.toBe(noonFog);
    expect(scene.fog).toBeInstanceOf(THREE.Fog);
    expect((scene.fog as THREE.Fog).color.getHex()).toBe(sky.fogColor.getHex());
    sky.update(0.3, { x: 0, y: 20, z: 0 }, 1); // clouds drift, no throw
    sky.dispose();
  });

  it('sky dome vertex colours are filled (not left black)', () => {
    const scene = new THREE.Scene();
    const sky = new Sky(scene);
    sky.update(0.5, { x: 24, y: 20, z: 24 }); // noon
    let domeColors: THREE.BufferAttribute | null = null;
    sky.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.geometry instanceof THREE.SphereGeometry) {
        domeColors = obj.geometry.getAttribute('color') as THREE.BufferAttribute;
      }
    });
    expect(domeColors).not.toBeNull();
    const colors = domeColors as unknown as THREE.BufferAttribute;
    let max = 0;
    for (let i = 0; i < colors.count; i++) max = Math.max(max, colors.getX(i), colors.getY(i), colors.getZ(i));
    // Day zenith/horizon are bright blues; an unfilled attribute is all 0.
    expect(max).toBeGreaterThan(0.5);
    sky.dispose();
    expect(scene.children).not.toContain(sky.group);
  });

  it('particles burst, decay and recycle', () => {
    const scene = new THREE.Scene();
    const particles = new Particles(scene, { capacity: 64, rng: () => 0.5 });
    particles.burstBlock({ x: 1, y: 2, z: 3 }, BLOCK.grass, 20);
    expect(particles.aliveCount).toBe(20);
    for (let i = 0; i < 60; i++) particles.update(1 / 30);
    expect(particles.aliveCount).toBe(0);
    particles.burst({ x: 0, y: 0, z: 0 }, 0xff0000, 100); // over capacity: wraps
    expect(particles.aliveCount).toBeLessThanOrEqual(64);
    particles.setDaylight(0.2);
    particles.dispose();
    expect(scene.children).not.toContain(particles.mesh);
  });

  it('viewmodel shows cube/cross, swings, hides on air', () => {
    const camera = new THREE.PerspectiveCamera();
    const view = new ViewModel(camera);
    expect(view.group.visible).toBe(false);
    view.setBlock(BLOCK.grass);
    expect(view.group.visible).toBe(true);
    expect(view.blockId).toBe(BLOCK.grass);
    view.setBlock(BLOCK.grass); // idempotent UV remap
    view.setBlock(BLOCK.flower);
    expect(view.blockId).toBe(BLOCK.flower);
    view.swing();
    expect(view.swinging).toBe(true);
    for (let i = 0; i < 30; i++) view.update(1 / 60);
    expect(view.swinging).toBe(false);
    view.setBlock(null);
    expect(view.group.visible).toBe(false);
    view.setBlock(250);
    expect(view.group.visible).toBe(false);
    view.dispose();
    expect(camera.children).not.toContain(view.group);
  });
});

describe('renderer factory helpers', () => {
  it('parses backend preference, ?webgl wins', () => {
    expect(parseBackendPreference('')).toBe('auto');
    expect(parseBackendPreference('?webgl')).toBe('webgl');
    expect(parseBackendPreference('?backend=webgpu')).toBe('webgpu');
    expect(parseBackendPreference('?backend=webgpu&webgl')).toBe('webgl');
    expect(parseBackendPreference('?backend=bogus', 'webgpu')).toBe('webgpu');
    expect(parseBackendPreference('backend=webgl')).toBe('webgl');
  });

  it('initial pixel ratio respects quality caps', () => {
    expect(initialPixelRatio('high', 3)).toBe(2);
    expect(initialPixelRatio('balanced', 3)).toBe(1.5);
    expect(initialPixelRatio('low', 3)).toBe(1);
    expect(initialPixelRatio('auto', 1)).toBe(1);
    expect(initialPixelRatio('low', 0.5)).toBe(0.5); // never supersample above DPR
  });
});
