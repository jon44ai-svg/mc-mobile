import * as THREE from 'three/webgpu';

import { BLOCKS } from '../../config/blocks';
import { CHUNK_SIZE } from '../../config/config';
import type { BlockChange } from '../../domain/contracts';
import {
  buildLightTable,
  computeLighting,
  countColumns,
  editRelightColumns,
  relightColumns,
} from '../../domain/lighting';
import type { LightTable, LightingResult } from '../../domain/lighting';
import {
  chunkKeysAroundVoxel,
  createChunkRecords,
  pickNextDirtyChunk,
  SECTION_CENTRE_FRACTION,
  totalChunkStats,
} from './chunk-grid';
import type { ChunkRecord } from './chunk-grid';
import { chunkKeysForChangedCells, chunkKeysWithChangedLight, shiftRelightColumns } from './chunk-lighting';
import { disposeChunkMesh, installChunkMesh, repositionChunkMesh } from './chunk-mesh';
import { planWindowShift } from './chunk-shift';
import { buildMesherJob, extractHalo } from './mesher-job';
import { buildBlockTable, meshChunk } from './mesher-kernel';
import type { BlockTable, ChunkMesh } from './mesher-kernel';
import { MesherPool } from './mesher-pool';
import type { MesherError, MesherJob, MesherResult } from './mesher-worker';
import { createAtlasTexture } from './texture-atlas';

/**
 * Chunked voxel renderer: opaque+translucent mesh per chunk, remeshed
 * in a respawning worker pool; synchronous fallback only when Workers
 * are unavailable or the pool's respawn budget is spent. Materials and
 * atlas are shared across chunks; world consumed via structural port.
 */

export interface WorldLike {
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly data: Uint8Array;
  onChange(fn: (changes: readonly BlockChange[]) => void): () => void;
}

export interface WorldRendererOptions {
  /** Chunk edge in voxels. Default 16 (bench: scripts/bench-mesher.ts). */
  readonly chunkSize?: number;
  /** Default true; false forces synchronous main-thread meshing. */
  readonly useWorkers?: boolean;
  /** Default min(4, hardwareConcurrency - 1), at least 1. */
  readonly maxWorkers?: number;
  /** Shared atlas texture; created (and owned) when omitted. */
  readonly atlas?: THREE.Texture;
  /** Sync-fallback budget: max chunks meshed per update(). Default 8. */
  readonly syncBudgetPerUpdate?: number;
}

export interface WorldRendererStats {
  readonly chunks: number;
  readonly dirtyChunks: number;
  readonly pendingJobs: number;
  readonly meshedChunks: number;
  readonly quadsOpaque: number;
  readonly quadsTranslucent: number;
  readonly workerCount: number;
  readonly usingWorkers: boolean;
  /** Duration of the most recent chunk mesh (worker or sync), ms. */
  readonly lastMeshMs: number;
  /** Mean chunk mesh duration this session, ms (0 before first mesh). */
  readonly meshMsAverage: number;
  /** Slowest chunk mesh this session, ms. */
  readonly meshMsMaximum: number;
  /** Duration of the most recent whole-world lighting recompute, ms. */
  readonly lightingMs: number;
}

export const DEFAULT_CHUNK_SIZE = CHUNK_SIZE;
const MAX_WORKERS = 4;
const DEFAULT_SYNC_BUDGET_PER_UPDATE = 8;
const SYNC_TIME_BUDGET_MS = 4;
const WORKER_JOB_TIMEOUT_MS = 5000;
/** Above this share of window columns, whole flood beats bounded relight. */
const BOUNDED_RELIGHT_MAX_COLUMN_SHARE = 0.6;
/** Pending-edit cap; beyond it the relight region is the whole window anyway. */
const MAX_PENDING_EDITS = 2048;
/** Material tint at daylight=0 (see setDaylight). */
const NIGHT_TINT = { red: 0.52, green: 0.56, blue: 0.74 } as const;

export class WorldRenderer {
  readonly group: THREE.Group;
  readonly #world: WorldLike;
  readonly #chunkSize: number;
  readonly #table: BlockTable;
  readonly #atlas: THREE.Texture;
  readonly #ownsAtlas: boolean;
  readonly #opaqueMaterial: THREE.MeshBasicNodeMaterial;
  readonly #translucentMaterial: THREE.MeshBasicNodeMaterial;
  readonly #chunks = new Map<string, ChunkRecord>();
  readonly #syncBudget: number;
  readonly #unsubscribe: () => void;
  readonly #lightTable: LightTable;
  #lighting: LightingResult;
  #lightingDirty = false;
  #pendingEdits: { x: number; z: number }[] = [];
  #forceWholeRelight = false;
  #suppressChanges = false;
  /** Player focus in window-local voxels; dirty dispatch is nearest-first. */
  #focus: { x: number; y: number; z: number };
  #lightingMs = 0;
  #pool: MesherPool | null = null;
  #jobSeq = 0;
  #lastMeshMs = 0;
  #meshMsTotal = 0;
  #meshCount = 0;
  #meshMsMaximum = 0;
  #daylight = 1;
  #disposed = false;

  constructor(world: WorldLike, scene: THREE.Scene, options: WorldRendererOptions = {}) {
    this.#world = world;
    this.#chunkSize =
      options.chunkSize !== undefined && Number.isFinite(options.chunkSize) && options.chunkSize > 0
        ? Math.floor(options.chunkSize)
        : DEFAULT_CHUNK_SIZE;
    this.#table = buildBlockTable(BLOCKS);
    this.#lightTable = buildLightTable(BLOCKS);
    this.#lighting = this.#computeLighting();
    this.#ownsAtlas = options.atlas === undefined;
    this.#atlas = options.atlas ?? createAtlasTexture();
    this.#syncBudget =
      options.syncBudgetPerUpdate !== undefined && Number.isFinite(options.syncBudgetPerUpdate)
        ? Math.max(1, Math.floor(options.syncBudgetPerUpdate))
        : DEFAULT_SYNC_BUDGET_PER_UPDATE;

    // One TSL node-material path for both backends. Vertex colours carry
    // baked shade/AO/emissive; material colour is the day/night tint.
    this.#opaqueMaterial = new THREE.MeshBasicNodeMaterial({
      map: this.#atlas,
      vertexColors: true,
      alphaTest: 0.5,
    });
    this.#translucentMaterial = new THREE.MeshBasicNodeMaterial({
      map: this.#atlas,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
    });

    this.group = new THREE.Group();
    this.group.name = 'world-chunks';
    scene.add(this.group);

    for (const [key, record] of createChunkRecords(world, this.#chunkSize)) this.#chunks.set(key, record);

    if (options.useWorkers !== false) this.#spawnPool(options.maxWorkers);

    this.#focus = {
      x: world.sx * SECTION_CENTRE_FRACTION,
      y: world.sy * SECTION_CENTRE_FRACTION,
      z: world.sz * SECTION_CENTRE_FRACTION,
    };
    this.#unsubscribe = world.onChange((changes) => {
      if (this.#suppressChanges) return; // window-shift refill, handled by shiftWindow
      for (const change of changes) this.#markDirtyAround(change.x, change.y, change.z);
      // Lighting recompute is batched into update(): a burst of edits
      // costs one bounded relight around the edited columns, not one
      // whole-window flood per edit (or per burst).
      if (changes.length > 0) {
        this.#lightingDirty = true;
        if (this.#pendingEdits.length + changes.length <= MAX_PENDING_EDITS) {
          for (const change of changes) this.#pendingEdits.push({ x: change.x, z: change.z });
        } else {
          this.#forceWholeRelight = true;
        }
      }
    });
  }

  get stats(): WorldRendererStats {
    return {
      chunks: this.#chunks.size,
      ...totalChunkStats(this.#chunks.values()),
      workerCount: this.#pool?.size ?? 0,
      usingWorkers: (this.#pool?.size ?? 0) > 0,
      lastMeshMs: this.#lastMeshMs,
      meshMsAverage: this.#meshCount === 0 ? 0 : this.#meshMsTotal / this.#meshCount,
      meshMsMaximum: this.#meshMsMaximum,
      lightingMs: this.#lightingMs,
    };
  }

  /**
   * Current baked light levels (whole-world, index `(y*sz+z)*sx+x`).
   * Refreshed in update() after edits; do not mutate the arrays.
   */
  get lighting(): LightingResult {
    return this.#lighting;
  }

  /**
   * Day/night tint (1 = daylight, 0 = night). Night floor is
   * compressed on purpose: this colour multiplies baked vertex light,
   * so a deep floor would crush torch-lit areas at night.
   */
  setDaylight(factor: number): void {
    if (this.#disposed) return;
    this.#daylight = Number.isFinite(factor) ? Math.min(1, Math.max(0, factor)) : 1;
    const daylight = this.#daylight;
    const red = NIGHT_TINT.red + (1 - NIGHT_TINT.red) * daylight;
    const green = NIGHT_TINT.green + (1 - NIGHT_TINT.green) * daylight;
    const blue = NIGHT_TINT.blue + (1 - NIGHT_TINT.blue) * daylight;
    this.#opaqueMaterial.color.setRGB(red, green, blue);
    this.#translucentMaterial.color.setRGB(red, green, blue);
  }

  get daylight(): number {
    return this.#daylight;
  }

  /** Mark every chunk dirty and dispatch/mesh immediately. */
  rebuild(): void {
    if (this.#disposed) return;
    for (const chunk of this.#chunks.values()) {
      chunk.dirty = true;
      // Invalidate in-flight results: they mesh pre-rebuild data
      // (e.g. the window before a recentre) and must not install.
      if (chunk.inFlight) chunk.version++;
    }
    this.#lightingDirty = true; // world data may have changed silently
    this.#forceWholeRelight = true;
    this.update(); // budgeted dispatch/sync, never mesh-all-in-one-frame
  }

  /**
   * Player position in window-local voxels. Dirty sections dispatch
   * nearest-first, so a shift/edit remeshes around the player before
   * the far edge. Default is the window centre.
   */
  setFocus(x: number, y: number, z: number): void {
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) this.#focus = { x, y, z };
  }

  /**
   * Window origin moved by whole chunks: remap section records so
   * in-window sections keep their meshes repositioned, and only the
   * entering strip, its kept neighbours, and the leaving-edge strip
   * remesh (see chunk-shift.ts). `refill` must refill the window
   * data with the new origin's content and move `group` to the new
   * origin; change events it fires are suppressed (the shift itself
   * accounts for them). Returns false when the shift cannot remap
   * (zero or >= window width): refill still runs, then full rebuild.
   */
  shiftWindow(dxChunks: number, dzChunks: number, refill: () => void): boolean {
    if (this.#disposed) return false;
    const plan = planWindowShift({
      current: this.#chunks,
      worldSize: this.#world,
      chunkSize: this.#chunkSize,
      dxChunks,
      dzChunks,
    });
    if (!plan) {
      refill();
      this.rebuild();
      return false;
    }
    this.#suppressChanges = true;
    try {
      refill();
    } finally {
      this.#suppressChanges = false;
    }
    for (const record of plan.dropped) disposeChunkMesh(record);
    this.#chunks.clear();
    for (const [key, record] of plan.records) {
      this.#chunks.set(key, record);
      repositionChunkMesh(record, {
        x: record.cx * this.#chunkSize,
        y: record.cy * this.#chunkSize,
        z: record.cz * this.#chunkSize,
      });
    }
    this.#focus = {
      x: this.#focus.x - dxChunks * this.#chunkSize,
      y: this.#focus.y,
      z: this.#focus.z - dzChunks * this.#chunkSize,
    };
    this.#pendingEdits = [];
    this.#forceWholeRelight = false;
    this.#lightingDirty = false;
    this.#shiftLighting(dxChunks, dzChunks);
    this.update();
    return true;
  }

  /** Shift baked light with the window, relight only invalidated strips. */
  #shiftLighting(dxChunks: number, dzChunks: number): void {
    const { sx, sy, sz } = this.#world;
    const columns = shiftRelightColumns({ dims: this.#world, chunkSize: this.#chunkSize, dxChunks, dzChunks });
    if (countColumns(columns) > BOUNDED_RELIGHT_MAX_COLUMN_SHARE * sx * sz) {
      this.#lighting = this.#computeLighting();
      return;
    }
    const t0 = performance.now();
    const shiftX = dxChunks * this.#chunkSize;
    const shiftZ = dzChunks * this.#chunkSize;
    const shifted = (source: Uint8Array): Uint8Array => {
      const target = new Uint8Array(source.length);
      const x0 = Math.max(0, -shiftX);
      const x1 = Math.min(sx, sx - shiftX);
      const z0 = Math.max(0, -shiftZ);
      const z1 = Math.min(sz, sz - shiftZ);
      for (let y = 0; y < sy; y++) {
        for (let z = z0; z < z1; z++) {
          const sourceIndex = (y * sz + z + shiftZ) * sx + x0 + shiftX;
          target.set(source.subarray(sourceIndex, sourceIndex + (x1 - x0)), (y * sz + z) * sx + x0);
        }
      }
      return target;
    };
    this.#lighting = { block: shifted(this.#lighting.block), sky: shifted(this.#lighting.sky) };
    relightColumns({ data: this.#world.data, sx, sy, sz, table: this.#lightTable }, this.#lighting, {
      columns,
      reportChanged: false,
    });
    this.#lightingMs = performance.now() - t0;
  }

  /** Called once per frame: dispatch dirty chunks to the pool / sync budget. */
  update(): void {
    if (this.#disposed) return;
    // Relight before dispatching so no chunk meshes with stale light.
    if (this.#lightingDirty) this.#recomputeLighting();
    if (this.#pool !== null && this.#pool.size > 0) {
      // Watchdog: a hung worker is retired+respawned, pool keeps going.
      this.#pool.checkWatchdog(performance.now(), WORKER_JOB_TIMEOUT_MS);
      this.#dispatch();
      if (this.#pool !== null && this.#pool.size > 0) return;
    }
    let budget = this.#syncBudget;
    const deadline = performance.now() + SYNC_TIME_BUDGET_MS; // min 1 chunk
    while (budget > 0) {
      if (budget < this.#syncBudget && performance.now() > deadline) break;
      const chunk = pickNextDirtyChunk(this.#chunks.values(), this.#chunkSize, this.#focus);
      if (!chunk) break;
      this.#meshSync(chunk);
      budget--;
    }
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#unsubscribe();
    this.#pool?.dispose();
    this.#pool = null;
    for (const chunk of this.#chunks.values()) disposeChunkMesh(chunk);
    this.#chunks.clear();
    this.group.removeFromParent();
    this.#opaqueMaterial.dispose();
    this.#translucentMaterial.dispose();
    if (this.#ownsAtlas) this.#atlas.dispose();
  }

  #computeLighting(): LightingResult {
    const t0 = performance.now();
    const result = computeLighting({
      data: this.#world.data,
      sx: this.#world.sx,
      sy: this.#world.sy,
      sz: this.#world.sz,
      table: this.#lightTable,
    });
    this.#lightingMs = performance.now() - t0;
    return result;
  }

  /**
   * Relight after edits, then dirty exactly the chunks whose light
   * changed. Bounded exact relight around the edited columns when
   * the edits are known and local (the common case: one block edit
   * relights a radius-15 diamond of columns, not 1.57M voxels);
   * whole-window flood when data changed silently (rebuild/shift
   * fallback) or edits cover most of the window. Both are correct
   * for removals, unlike incremental light removal.
   */
  #recomputeLighting(): void {
    this.#lightingDirty = false;
    const edits = this.#pendingEdits;
    this.#pendingEdits = [];
    const forceWhole = this.#forceWholeRelight;
    this.#forceWholeRelight = false;
    if (!forceWhole && edits.length > 0) {
      const columns = editRelightColumns(this.#world, edits);
      if (countColumns(columns) <= BOUNDED_RELIGHT_MAX_COLUMN_SHARE * this.#world.sx * this.#world.sz) {
        const t0 = performance.now();
        const changed = relightColumns(
          {
            data: this.#world.data,
            sx: this.#world.sx,
            sy: this.#world.sy,
            sz: this.#world.sz,
            table: this.#lightTable,
          },
          this.#lighting,
          { columns },
        );
        this.#lightingMs = performance.now() - t0;
        this.#dirtyLightChunks(chunkKeysForChangedCells(changed, this.#chunkSize));
        return;
      }
    }
    const previous = this.#lighting;
    const next = this.#computeLighting();
    this.#lighting = next;
    this.#dirtyLightChunks(chunkKeysWithChangedLight(previous, next, this.#world, this.#chunkSize));
  }

  #dirtyLightChunks(keys: readonly string[]): void {
    for (const key of keys) {
      const chunk = this.#chunks.get(key);
      if (!chunk) continue;
      chunk.dirty = true;
      if (chunk.inFlight) chunk.version++;
    }
  }

  #spawnPool(maxWorkers: number | undefined): void {
    if (typeof Worker === 'undefined') return;
    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2;
    const requested = maxWorkers !== undefined && Number.isFinite(maxWorkers) ? Math.floor(maxWorkers) : MAX_WORKERS;
    const size = Math.max(1, Math.min(requested, cores - 1, MAX_WORKERS));
    const pool = new MesherPool({
      size,
      callbacks: {
        onMessage: (message) => {
          if ('error' in message) this.#applyError(message);
          else this.#applyResult(message);
          // Same relight-before-dispatch rule as update(): an edit
          // since the last frame must not let the next job mesh with
          // pre-edit lighting arrays.
          if (this.#lightingDirty) this.#recomputeLighting();
          this.#dispatch();
        },
        onJobLost: (job) => this.#requeue(job),
        onEmpty: () => {
          if (this.#pool === pool) this.#pool = null;
        },
      },
    });
    this.#pool = pool.size > 0 ? pool : null;
  }

  /** Worker died holding a job: chunk goes back to dirty, never lost. */
  #requeue(job: MesherJob): void {
    const chunk = this.#chunks.get(job.key);
    if (!chunk || chunk.currentJobId !== job.jobId) return;
    chunk.currentJobId = 0;
    chunk.inFlight = false;
    chunk.dirty = true;
  }

  #dispatch(): void {
    if (this.#disposed) return;
    while (this.#pool !== null && this.#pool.hasIdle) {
      const chunk = this.#nextDirty();
      if (!chunk) return;
      chunk.inFlight = true;
      chunk.dirty = false;
      chunk.version++;
      const { job, transfer } = buildMesherJob({
        jobId: ++this.#jobSeq,
        chunk,
        chunkSize: this.#chunkSize,
        world: this.#world,
        lighting: this.#lighting,
      });
      chunk.currentJobId = job.jobId;
      if (!this.#pool.dispatch(job, transfer)) {
        // Post failed; that worker was retired+respawned by the pool.
        this.#requeue(job);
      }
    }
  }

  #nextDirty(): ChunkRecord | undefined {
    return pickNextDirtyChunk(this.#chunks.values(), this.#chunkSize, this.#focus);
  }

  #applyError(error: MesherError): void {
    const chunk = this.#chunks.get(error.key);
    // Stale error: a newer job owns the chunk. Quarantining here would
    // strand the chunk unmeshed until the next edit.
    if (!chunk || chunk.currentJobId !== error.jobId) return;
    chunk.currentJobId = 0;
    chunk.inFlight = false;
    // Edited since dispatch: remesh with fresh data instead of
    // quarantining. Only a current-version failure quarantines.
    chunk.dirty = error.version !== chunk.version;
  }

  #applyResult(result: MesherResult): void {
    const chunk = this.#chunks.get(result.key);
    if (!chunk || this.#disposed || chunk.currentJobId !== result.jobId) return;
    chunk.currentJobId = 0;
    chunk.inFlight = false;
    this.#lastMeshMs = result.meshMs;
    this.#meshMsTotal += result.meshMs;
    this.#meshCount++;
    this.#meshMsMaximum = Math.max(this.#meshMsMaximum, result.meshMs);
    if (result.version !== chunk.version) {
      // A newer edit landed while meshing; remesh with fresh data.
      chunk.dirty = true;
      return;
    }
    this.#install(chunk, { opaque: result.opaque, translucent: result.translucent });
  }

  #meshSync(chunk: ChunkRecord): void {
    const chunkSize = this.#chunkSize;
    const t0 = performance.now();
    let mesh: ChunkMesh;
    try {
      // Same section+halo snapshot the workers get: byte-equal mesh,
      // and the kernel reads a cache-sized 18^3 volume, not the window.
      const halo = extractHalo({
        sectionOrigin: { x: chunk.cx * chunkSize, y: chunk.cy * chunkSize, z: chunk.cz * chunkSize },
        chunkSize,
        world: this.#world,
        lighting: this.#lighting,
      });
      mesh = meshChunk({
        data: halo.data,
        sx: halo.sx,
        sy: halo.sy,
        sz: halo.sz,
        originX: halo.originX,
        originY: halo.originY,
        originZ: halo.originZ,
        sizeX: chunkSize,
        sizeY: chunkSize,
        sizeZ: chunkSize,
        table: this.#table,
        blockLight: halo.blockLight,
        skyLight: halo.skyLight,
      });
    } catch {
      chunk.dirty = false; // quarantine: never retry-loop a poison chunk
      return;
    }
    this.#lastMeshMs = performance.now() - t0;
    chunk.dirty = false;
    chunk.version++;
    this.#install(chunk, mesh);
  }

  #install(chunk: ChunkRecord, mesh: ChunkMesh): void {
    const chunkSize = this.#chunkSize;
    installChunkMesh(
      chunk,
      this.group,
      mesh,
      { opaque: this.#opaqueMaterial, translucent: this.#translucentMaterial },
      { x: chunk.cx * chunkSize, y: chunk.cy * chunkSize, z: chunk.cz * chunkSize },
    );
  }

  /**
   * A changed voxel dirties its chunk plus any neighbour chunk it can
   * affect: border voxels change neighbour faces and AO, including
   * diagonally-adjacent chunks at edges/corners.
   */
  #markDirtyAround(x: number, y: number, z: number): void {
    for (const key of chunkKeysAroundVoxel(x, y, z, this.#chunkSize)) {
      const chunk = this.#chunks.get(key);
      if (!chunk) continue;
      chunk.dirty = true;
      // Invalidate any in-flight result for this chunk.
      if (chunk.inFlight) chunk.version++;
    }
  }
}
