import type { MesherError, MesherJob, MesherResult } from './mesher-worker';

/**
 * Mesher worker pool with per-worker recovery: a crashed/hung worker is
 * retired and respawned (bounded), its in-flight job is handed back for
 * requeue, and the rest of the pool keeps meshing. Only when respawns
 * keep failing does the pool drain to empty and the caller falls back
 * to synchronous meshing. Owns worker lifetime; job routing policy
 * (which chunk, stale results) stays with the caller.
 */

export interface WorkerLike {
  postMessage(message: MesherJob, transfer: Transferable[]): void;
  terminate(): void;
  addEventListener(type: 'message', fn: (event: MessageEvent<MesherResult | MesherError>) => void): void;
  addEventListener(type: 'error' | 'messageerror', fn: () => void): void;
}

export interface MesherPoolCallbacks {
  onMessage(message: MesherResult | MesherError): void;
  /** A worker died holding this job; requeue it. */
  onJobLost(job: MesherJob): void;
  /** Pool drained (respawn budget spent); caller should go sync. */
  onEmpty(): void;
}

export interface MesherPoolOptions {
  readonly size: number;
  readonly callbacks: MesherPoolCallbacks;
  /** Injectable for tests; defaults to the real mesher worker. */
  readonly createWorker?: () => WorkerLike;
  /** Consecutive worker deaths tolerated before draining. */
  readonly maxConsecutiveFailures?: number;
}

interface PoolEntry {
  readonly worker: WorkerLike;
  job: MesherJob | null;
  dispatchedAt: number;
}

const createRealWorker = (): WorkerLike =>
  new Worker(new URL('./mesher-worker.ts', import.meta.url), { type: 'module' });

export class MesherPool {
  readonly #callbacks: MesherPoolCallbacks;
  readonly #createWorker: () => WorkerLike;
  readonly #maxFailures: number;
  #entries: PoolEntry[] = [];
  #failures = 0;
  #disposed = false;

  constructor(options: MesherPoolOptions) {
    this.#callbacks = options.callbacks;
    this.#createWorker = options.createWorker ?? createRealWorker;
    this.#maxFailures = options.maxConsecutiveFailures ?? Math.max(4, options.size * 2);
    for (let i = 0; i < options.size; i++) this.#spawn();
  }

  get size(): number {
    return this.#entries.length;
  }

  get hasIdle(): boolean {
    return this.#entries.some((entry) => entry.job === null);
  }

  /** Hand a job to an idle worker. False when none idle / post failed. */
  dispatch(job: MesherJob, transfer: Transferable[]): boolean {
    const entry = this.#entries.find((candidate) => candidate.job === null);
    if (!entry || this.#disposed) return false;
    entry.job = job;
    entry.dispatchedAt = performance.now();
    try {
      entry.worker.postMessage(job, transfer);
      return true;
    } catch {
      // Detach the job first: the caller still owns it and requeues it;
      // onJobLost would double-report.
      entry.job = null;
      this.#retire(entry);
      return false;
    }
  }

  /** Retire+respawn workers whose job exceeded the budget. */
  checkWatchdog(now: number, budgetMs: number): void {
    // Copy: retire() splices #entries during iteration.
    for (const entry of this.#entries.slice()) {
      if (entry.job !== null && now - entry.dispatchedAt > budgetMs) this.#retire(entry);
    }
  }

  dispose(): void {
    this.#disposed = true;
    for (const entry of this.#entries) entry.worker.terminate();
    this.#entries = [];
  }

  #spawn(): boolean {
    let worker: WorkerLike;
    try {
      worker = this.#createWorker();
    } catch {
      return false;
    }
    const entry: PoolEntry = { worker, job: null, dispatchedAt: 0 };
    worker.addEventListener('message', (event) => {
      if (!this.#entries.includes(entry)) return; // retired worker, stale reply
      entry.job = null;
      this.#failures = 0;
      if (!this.#disposed) this.#callbacks.onMessage(event.data);
    });
    const onDeath = (): void => this.#retire(entry);
    worker.addEventListener('error', onDeath);
    worker.addEventListener('messageerror', onDeath);
    this.#entries.push(entry);
    return true;
  }

  #retire(entry: PoolEntry): void {
    const index = this.#entries.indexOf(entry);
    if (index === -1) return; // already retired (error after watchdog)
    this.#entries.splice(index, 1);
    entry.worker.terminate();
    const lost = entry.job;
    entry.job = null;
    if (this.#disposed) return;
    if (lost) this.#callbacks.onJobLost(lost);
    this.#failures++;
    if (this.#failures <= this.#maxFailures) this.#spawn();
    if (this.#entries.length === 0) this.#callbacks.onEmpty();
  }
}
