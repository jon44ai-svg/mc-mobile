/**
 * Dynamic block + sky lighting (Batch 1 #1).
 *
 * Pure typed-array flood fill over a whole-world voxel snapshot
 * (index `(y*sz+z)*sx+x`, matching domain/world.ts and the mesher
 * kernel). No DOM, no Three.js, no registry import: the caller passes
 * a per-block-id table, so this runs identically on the main thread,
 * in a worker, or behind a future WASM seam.
 *
 * Model (Minecraft-flavoured, deliberately simple):
 * - Block light: emissive blocks seed their emissive level (0-15);
 *   light spreads to the 6 neighbours losing at least 1 per step,
 *   plus the target cell's opacity. Opaque cubes (opacity 15) block
 *   it entirely, so walls cast real shadows.
 * - Sky light: each column starts at 15 from the top; opaque cubes
 *   cut it to 0 below them, translucent/cutout cells attenuate it
 *   (water and leaves darken with depth). A flood-fill pass then
 *   spills sky light sideways under roofs and overhangs, -1 per step.
 * - Recompute is whole-world and stateless: removing a torch and
 *   recomputing relights correctly by construction (no incremental
 *   removal bookkeeping to get wrong). Queue-based BFS with an
 *   in-queue bitmap; no per-voxel allocations in the hot loop.
 */

export const MAX_LIGHT = 15;

/** Per-block-id light behaviour, resolved to numbers by the caller. */
export interface LightBlockInfo {
  /** Emitted block-light level, 0-15. */
  readonly emissive: number;
  /**
   * Attenuation when light enters this cell, 0-15. Entering always
   * costs at least 1; 15 (opaque cube) blocks propagation entirely.
   */
  readonly opacity: number;
}

/** Indexed by block id; index 0 (air) and unknown ids are undefined. */
export type LightTable = readonly (LightBlockInfo | undefined)[];

/** Structural subset of config/blocks.ts BlockDef the builder needs. */
export interface LightTableSource {
  readonly emissive: number;
  readonly transparency: 'opaque' | 'cutout' | 'translucent' | 'invisible';
  readonly liquid: boolean;
  readonly cross: boolean;
  readonly shape?: string;
}

/**
 * Derive the light table from the block registry. Only full opaque
 * cubes fully block light; partial shapes (slab/stairs/fence/door/…)
 * let it pass, leaves and liquids attenuate, glass/cross pass freely.
 */
export function buildLightTable(blocks: Readonly<Record<number, LightTableSource>>): LightTable {
  const table: (LightBlockInfo | undefined)[] = [];
  for (const [key, def] of Object.entries(blocks)) {
    const id = Number(key);
    const shape = def.shape ?? (def.cross ? 'cross' : 'cube');
    let opacity = 0;
    if (def.transparency === 'opaque' && shape === 'cube') opacity = MAX_LIGHT;
    else if (def.liquid) opacity = 2;
    else if (def.transparency === 'cutout' && shape === 'cube') opacity = 2; // leaves canopy
    else if (shape !== 'cube' && shape !== 'cross' && shape !== 'crop') opacity = 1;
    table[id] = Object.freeze({
      emissive: Number.isFinite(def.emissive) ? Math.min(MAX_LIGHT, Math.max(0, Math.floor(def.emissive))) : 0,
      opacity,
    });
  }
  return Object.freeze(table);
}

export interface LightingInput {
  /** Whole-world voxels, index `(y*sz+z)*sx+x`. */
  readonly data: Uint8Array;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly table: LightTable;
}

export interface LightingResult {
  /** Block-light level per voxel, 0-15, same indexing as the input. */
  readonly block: Uint8Array;
  /** Sky-light level per voxel, 0-15, same indexing as the input. */
  readonly sky: Uint8Array;
}

/**
 * Brightness multiplier for a light level 0-15: a small ambient floor
 * so unlit caves are dark but never pure black, then a gamma-ish
 * ramp. The mesher kernel carries an identical curve (it must stay
 * import-free for the worker/WASM seam); keep the two in sync.
 */
export const AMBIENT_FLOOR = 0.08;

export function lightBrightness(level: number): number {
  const t = Math.min(MAX_LIGHT, Math.max(0, level)) / MAX_LIGHT;
  return AMBIENT_FLOOR + (1 - AMBIENT_FLOOR) * Math.pow(t, 1.6);
}

export function computeLighting(input: LightingInput): LightingResult {
  const sx = Math.max(0, Math.floor(input.sx) || 0);
  const sy = Math.max(0, Math.floor(input.sy) || 0);
  const sz = Math.max(0, Math.floor(input.sz) || 0);
  const n = sx * sy * sz;
  const block = new Uint8Array(n);
  const sky = new Uint8Array(n);
  if (n === 0 || input.data.length < n) return { block, sky };
  const { data, table } = input;

  // Flatten the table once; the BFS then does no object lookups.
  const emissive = new Uint8Array(256);
  const opacity = new Uint8Array(256);
  for (let id = 0; id < table.length && id < 256; id++) {
    const info = table[id];
    if (info === undefined) continue;
    emissive[id] = Math.min(MAX_LIGHT, Math.max(0, Math.floor(info.emissive) || 0));
    opacity[id] = Math.min(MAX_LIGHT, Math.max(0, Math.floor(info.opacity) || 0));
  }

  const strideZ = sx;
  const strideY = sz * sx;

  // Ring-buffer queue of voxel indices + in-queue bitmap (dedupe).
  const queue = new Int32Array(n);
  const inQueue = new Uint8Array(n);
  let head = 0;
  let tail = 0;
  const enqueue = (idx: number): void => {
    if (inQueue[idx] === 1) return;
    inQueue[idx] = 1;
    queue[tail] = idx;
    tail = tail + 1 === n ? 0 : tail + 1;
  };

  /**
   * Flood `light` from every queued cell. Entering a neighbour costs
   * max(1, opacity[neighbour]); for sky light, dropping straight down
   * at full level through a clear cell is free (sun column).
   */
  const flood = (light: Uint8Array, skyMode: boolean): void => {
    while (head !== tail) {
      const idx = queue[head] ?? 0;
      inQueue[idx] = 0;
      head = head + 1 === n ? 0 : head + 1;
      const level = light[idx] ?? 0;
      // Level <= 1 cannot raise any neighbour above 0 (the free
      // downward sky step only applies at full level).
      if (level <= 1) continue;
      const x = idx % sx;
      const z = Math.floor(idx / strideZ) % sz;
      const y = Math.floor(idx / strideY);
      // Six neighbours, unrolled via index arithmetic.
      for (let dir = 0; dir < 6; dir++) {
        let nIdx: number;
        if (dir === 0) {
          if (x === 0) continue;
          nIdx = idx - 1;
        } else if (dir === 1) {
          if (x === sx - 1) continue;
          nIdx = idx + 1;
        } else if (dir === 2) {
          if (z === 0) continue;
          nIdx = idx - strideZ;
        } else if (dir === 3) {
          if (z === sz - 1) continue;
          nIdx = idx + strideZ;
        } else if (dir === 4) {
          if (y === 0) continue;
          nIdx = idx - strideY;
        } else {
          if (y === sy - 1) continue;
          nIdx = idx + strideY;
        }
        const op = opacity[data[nIdx] ?? 0] ?? 0;
        let candidate: number;
        if (skyMode && dir === 4 && level === MAX_LIGHT && op === 0) candidate = MAX_LIGHT;
        else candidate = level - Math.max(1, op);
        if (candidate > (light[nIdx] ?? 0)) {
          light[nIdx] = candidate;
          enqueue(nIdx);
        }
      }
    }
    head = 0;
    tail = 0;
  };

  // --- Block light: seed emissive cells, flood. ---
  for (let idx = 0; idx < n; idx++) {
    const e = emissive[data[idx] ?? 0] ?? 0;
    if (e > 0) {
      block[idx] = e;
      enqueue(idx);
    }
  }
  flood(block, false);

  // --- Sky light: column pass, then sideways flood. ---
  for (let z = 0; z < sz; z++) {
    for (let x = 0; x < sx; x++) {
      let level = MAX_LIGHT;
      for (let y = sy - 1; y >= 0; y--) {
        const idx = y * strideY + z * strideZ + x;
        const op = opacity[data[idx] ?? 0] ?? 0;
        if (op >= MAX_LIGHT) {
          sky[idx] = 0;
          level = 0;
        } else {
          level = Math.max(0, level - op);
          sky[idx] = level;
        }
      }
    }
  }
  // Seed only cells that can spill into a darker neighbour: seeding
  // every lit cell is correct but wasteful in open terrain; the
  // in-queue bitmap bounds it either way. Boundary seeding keeps the
  // common case (open sky) near-free.
  for (let y = 0; y < sy; y++) {
    for (let z = 0; z < sz; z++) {
      const rowBase = y * strideY + z * strideZ;
      for (let x = 0; x < sx; x++) {
        const idx = rowBase + x;
        const level = sky[idx] ?? 0;
        if (level <= 1) continue;
        const darker =
          (x > 0 && (sky[idx - 1] ?? 0) < level - 1) ||
          (x < sx - 1 && (sky[idx + 1] ?? 0) < level - 1) ||
          (z > 0 && (sky[idx - strideZ] ?? 0) < level - 1) ||
          (z < sz - 1 && (sky[idx + strideZ] ?? 0) < level - 1) ||
          (y > 0 && (sky[idx - strideY] ?? 0) < level - 1) ||
          (y < sy - 1 && (sky[idx + strideY] ?? 0) < level - 1);
        if (darker) enqueue(idx);
      }
    }
  }
  flood(sky, true);

  return { block, sky };
}
