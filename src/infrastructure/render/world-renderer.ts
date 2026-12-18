import * as THREE from 'three/webgpu';

import { BLOCKS } from '../../config/blocks';
import type { BlockChange } from '../../domain/contracts';
import { buildLightTable, computeLighting } from '../../domain/lighting';
import type { LightTable, LightingResult } from '../../domain/lighting';
import { buildBlockTable, meshChunk } from './mesher-kernel';
import type { BlockTable, ChunkMesh, MeshBuffers } from './mesher-kernel';
import { MesherPool } from './mesher-pool';
import type { MesherError, MesherJob, MesherResult } from './mesher-worker';
import { createAtlasTexture } from './texture-atlas';

/**
 * Chunked voxel renderer: 16^3 chunks, opaque+translucent mesh each,
 * remeshed in a worker pool (transferable buffers) with a synchronous
 * main-thread fallback when Workers are unavailable or fail.
 *
 * Single Responsibility: chunk mesh lifetime + dirty tracking. Meshing
 * itself is the pure kernel (mesher-kernel.ts); materials/textures are
 * shared across chunks. The world is consumed through a structural
 * port, so tests/integrators can pass the real World or a stub.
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
  /** Duration of the most recent whole-world lighting recompute, ms. */
  readonly lightingMs: number;
}

type ChunkMeshObject = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicNodeMaterial>;

interface ChunkRecord {
  readonly key: string;
  readonly cx: number;
  readonly cy: number;
  readonly cz: number;
  opaqueMesh: ChunkMeshObject | null;
  translucentMesh: ChunkMeshObject | null;
  quadsOpaque: number;
  quadsTranslucent: number;
  dirty: boolean;
  /** Bumped per dispatch/edit; stale worker results are discarded. */
  version: number;
  inFlight: boolean;
  /** Job currently owning this chunk; stale replies carry another id. */
  currentJobId: number;
  meshed: boolean;
}

export const DEFAULT_CHUNK_SIZE = 16;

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
  #lightingMs = 0;
  #pool: MesherPool | null = null;
  #jobSeq = 0;
  #lastMeshMs = 0;
  #daylight = 1;
  #disposed = false;

  constructor(world: WorldLike, scene: THREE.Scene, options: WorldRendererOptions = {}) {
    this.#world = world;
    this.#chunkSize =
      Number.isFinite(options.chunkSize) && (options.chunkSize ?? 0) > 0
        ? Math.floor(options.chunkSize as number)
        : DEFAULT_CHUNK_SIZE;
    this.#table = buildBlockTable(BLOCKS);
    this.#lightTable = buildLightTable(BLOCKS);
    this.#lighting = this.#computeLighting();
    this.#ownsAtlas = options.atlas === undefined;
    this.#atlas = options.atlas ?? createAtlasTexture();
    this.#syncBudget = Number.isFinite(options.syncBudgetPerUpdate)
      ? Math.max(1, Math.floor(options.syncBudgetPerUpdate as number))
      : 8;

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

    const cs = this.#chunkSize;
    for (let cz = 0; cz * cs < world.sz; cz++) {
      for (let cy = 0; cy * cs < world.sy; cy++) {
        for (let cx = 0; cx * cs < world.sx; cx++) {
          const key = `${cx},${cy},${cz}`;
          this.#chunks.set(key, {
            key,
            cx,
            cy,
            cz,
            opaqueMesh: null,
            translucentMesh: null,
            quadsOpaque: 0,
            quadsTranslucent: 0,
            dirty: true,
            version: 0,
            inFlight: false,
            currentJobId: 0,
            meshed: false,
          });
        }
      }
    }

    if (options.useWorkers !== false) this.#spawnPool(options.maxWorkers);

    this.#unsubscribe = world.onChange((changes) => {
      for (const change of changes) this.#markDirtyAround(change.x, change.y, change.z);
      // Lighting recompute is batched into update(): a burst of edits
      // (fluid tick, explosion) costs one flood fill, not one per edit.
      if (changes.length > 0) this.#lightingDirty = true;
    });
  }

  get stats(): WorldRendererStats {
    let dirty = 0;
    let pending = 0;
    let meshed = 0;
    let quadsOpaque = 0;
    let quadsTranslucent = 0;
    for (const chunk of this.#chunks.values()) {
      if (chunk.dirty) dirty++;
      if (chunk.inFlight) pending++;
      if (chunk.meshed) meshed++;
      quadsOpaque += chunk.quadsOpaque;
      quadsTranslucent += chunk.quadsTranslucent;
    }
    return {
      chunks: this.#chunks.size,
      dirtyChunks: dirty,
      pendingJobs: pending,
      meshedChunks: meshed,
      quadsOpaque,
      quadsTranslucent,
      workerCount: this.#pool?.size ?? 0,
      usingWorkers: (this.#pool?.size ?? 0) > 0,
      lastMeshMs: this.#lastMeshMs,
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
   * Day/night tint: 1 = full daylight (white), 0 = night (dim blue).
   * The night floor is deliberately compressed (raised from
   * 0.30/0.36/0.55): this single material colour multiplies baked
   * vertex light, so a deep floor would crush torch-lit areas at
   * night exactly when they should read. Sky-vs-torch contrast now
   * comes from the baked light itself; the tint only sets the
   * overall night mood, at the cost of brighter unlit nights.
   */
  setDaylight(factor: number): void {
    if (this.#disposed) return;
    this.#daylight = Number.isFinite(factor) ? Math.min(1, Math.max(0, factor)) : 1;
    const f = this.#daylight;
    const r = 0.52 + 0.48 * f;
    const g = 0.56 + 0.44 * f;
    const b = 0.74 + 0.26 * f;
    this.#opaqueMaterial.color.setRGB(r, g, b);
    this.#translucentMaterial.color.setRGB(r, g, b);
  }

  get daylight(): number {
    return this.#daylight;
  }

  /** Mark every chunk dirty and dispatch/mesh immediately. */
  rebuild(): void {
    if (this.#disposed) return;
    for (const chunk of this.#chunks.values()) chunk.dirty = true;
    this.#lightingDirty = true; // world data may have changed silently
    this.update(); // budgeted dispatch/sync, never mesh-all-in-one-frame
  }

  /** Called once per frame: dispatch dirty chunks to the pool / sync budget. */
  update(): void {
    if (this.#disposed) return;
    // Relight before dispatching so no chunk meshes with stale light.
    if (this.#lightingDirty) this.#recomputeLighting();
    if (this.#pool !== null && this.#pool.size > 0) {
      // Watchdog: a hung worker is retired+respawned, pool keeps going.
      this.#pool.checkWatchdog(performance.now(), 5000);
      this.#dispatch();
      if (this.#pool !== null && this.#pool.size > 0) return;
    }
    let budget = this.#syncBudget;
    const deadline = performance.now() + 4; // time budget, min 1 chunk
    for (const chunk of this.#chunks.values()) {
      if (budget <= 0) break;
      if (!chunk.dirty) continue;
      if (budget < this.#syncBudget && performance.now() > deadline) break;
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
    for (const chunk of this.#chunks.values()) {
      chunk.opaqueMesh?.geometry.dispose();
      chunk.translucentMesh?.geometry.dispose();
    }
    this.#chunks.clear();
    this.group.removeFromParent();
    this.#opaqueMaterial.dispose();
    this.#translucentMaterial.dispose();
    if (this.#ownsAtlas) this.#atlas.dispose();
  }

  // ------------------------------------------------------------ lighting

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
   * Whole-world relight, then dirty exactly the chunks whose light
   * changed (a torch near a border dirties its light radius; an edit
   * in open daylight dirties nothing extra). Correct by construction
   * for removals too, unlike incremental light removal.
   */
  #recomputeLighting(): void {
    this.#lightingDirty = false;
    const prev = this.#lighting;
    const next = this.#computeLighting();
    this.#lighting = next;
    const { sx, sz } = this.#world;
    const cs = this.#chunkSize;
    const n = Math.min(prev.block.length, next.block.length);
    for (let idx = 0; idx < n; idx++) {
      if (prev.block[idx] === next.block[idx] && prev.sky[idx] === next.sky[idx]) continue;
      const x = idx % sx;
      const z = Math.floor(idx / sx) % sz;
      const y = Math.floor(idx / (sx * sz));
      const chunk = this.#chunks.get(`${Math.floor(x / cs)},${Math.floor(y / cs)},${Math.floor(z / cs)}`);
      if (!chunk) continue;
      chunk.dirty = true;
      if (chunk.inFlight) chunk.version++;
    }
  }

  // ---------------------------------------------------------------- pool

  #spawnPool(maxWorkers: number | undefined): void {
    if (typeof Worker === 'undefined') return;
    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2;
    const requested = Number.isFinite(maxWorkers) ? Math.floor(maxWorkers as number) : 4;
    const size = Math.max(1, Math.min(requested, cores - 1, 4));
    const pool = new MesherPool({
      size,
      callbacks: {
        onMessage: (message) => {
          if ('error' in message) this.#applyError(message);
          else this.#applyResult(message);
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
      // Transferable snapshot: the whole world is ~92KB at default size,
      // cheaper than halo extraction and always border-correct.
      const snapshot = this.#world.data.slice();
      const blockLight = this.#lighting.block.slice();
      const skyLight = this.#lighting.sky.slice();
      const cs = this.#chunkSize;
      const job: MesherJob = {
        jobId: ++this.#jobSeq,
        key: chunk.key,
        version: chunk.version,
        data: snapshot,
        blockLight,
        skyLight,
        sx: this.#world.sx,
        sy: this.#world.sy,
        sz: this.#world.sz,
        originX: chunk.cx * cs,
        originY: chunk.cy * cs,
        originZ: chunk.cz * cs,
        sizeX: cs,
        sizeY: cs,
        sizeZ: cs,
      };
      chunk.currentJobId = job.jobId;
      if (!this.#pool.dispatch(job, [snapshot.buffer, blockLight.buffer, skyLight.buffer])) {
        // Post failed; that worker was retired+respawned by the pool.
        this.#requeue(job);
      }
    }
  }

  #nextDirty(): ChunkRecord | undefined {
    for (const chunk of this.#chunks.values()) {
      if (chunk.dirty && !chunk.inFlight) return chunk;
    }
    return undefined;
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
    if (result.version !== chunk.version) {
      // A newer edit landed while meshing; remesh with fresh data.
      chunk.dirty = true;
      return;
    }
    this.#installMesh(chunk, { opaque: result.opaque, translucent: result.translucent });
  }

  // ---------------------------------------------------------------- sync

  #meshSync(chunk: ChunkRecord): void {
    const cs = this.#chunkSize;
    const t0 = performance.now();
    let mesh: ChunkMesh;
    try {
      mesh = meshChunk({
        data: this.#world.data,
        sx: this.#world.sx,
        sy: this.#world.sy,
        sz: this.#world.sz,
        originX: chunk.cx * cs,
        originY: chunk.cy * cs,
        originZ: chunk.cz * cs,
        sizeX: cs,
        sizeY: cs,
        sizeZ: cs,
        table: this.#table,
        blockLight: this.#lighting.block,
        skyLight: this.#lighting.sky,
      });
    } catch {
      chunk.dirty = false; // quarantine: never retry-loop a poison chunk
      return;
    }
    this.#lastMeshMs = performance.now() - t0;
    chunk.dirty = false;
    chunk.version++;
    this.#installMesh(chunk, mesh);
  }

  // -------------------------------------------------------------- meshes

  #installMesh(chunk: ChunkRecord, mesh: ChunkMesh): void {
    chunk.meshed = true;
    chunk.quadsOpaque = mesh.opaque.quadCount;
    chunk.quadsTranslucent = mesh.translucent.quadCount;
    chunk.opaqueMesh = this.#swapMesh(chunk, chunk.opaqueMesh, mesh.opaque, this.#opaqueMaterial, 0);
    chunk.translucentMesh = this.#swapMesh(
      chunk,
      chunk.translucentMesh,
      mesh.translucent,
      this.#translucentMaterial,
      1,
    );
  }

  #swapMesh(
    chunk: ChunkRecord,
    existing: ChunkMeshObject | null,
    buffers: MeshBuffers,
    material: THREE.MeshBasicNodeMaterial,
    renderOrder: number,
  ): ChunkMeshObject | null {
    if (buffers.quadCount === 0) {
      if (existing) {
        existing.removeFromParent();
        existing.geometry.dispose();
      }
      return null;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(buffers.positions, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(buffers.uvs, 2));
    geometry.setAttribute('color', new THREE.BufferAttribute(buffers.colors, 3));
    geometry.setIndex(new THREE.BufferAttribute(buffers.indices, 1));
    geometry.computeBoundingSphere();
    if (existing) {
      existing.geometry.dispose();
      existing.geometry = geometry;
      return existing;
    }
    const cs = this.#chunkSize;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(chunk.cx * cs, chunk.cy * cs, chunk.cz * cs);
    mesh.renderOrder = renderOrder;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    this.group.add(mesh);
    return mesh;
  }

  // --------------------------------------------------------------- dirty

  /**
   * A changed voxel dirties its chunk plus any neighbour chunk it can
   * affect: border voxels change neighbour faces and AO, including
   * diagonally-adjacent chunks at edges/corners.
   */
  #markDirtyAround(x: number, y: number, z: number): void {
    const cs = this.#chunkSize;
    const axisOffsets = (v: number): number[] => {
      const local = ((v % cs) + cs) % cs;
      const offsets = [0];
      if (local === 0) offsets.push(-1);
      if (local === cs - 1) offsets.push(1);
      return offsets;
    };
    const cx = Math.floor(x / cs);
    const cy = Math.floor(y / cs);
    const cz = Math.floor(z / cs);
    for (const dx of axisOffsets(x)) {
      for (const dy of axisOffsets(y)) {
        for (const dz of axisOffsets(z)) {
          const chunk = this.#chunks.get(`${cx + dx},${cy + dy},${cz + dz}`);
          if (!chunk) continue;
          chunk.dirty = true;
          // Invalidate any in-flight result for this chunk.
          if (chunk.inFlight) chunk.version++;
        }
      }
    }
  }
}
