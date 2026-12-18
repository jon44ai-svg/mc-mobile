import { BLOCK } from '../../config/blocks';
import type { GameEvent } from '../contracts';
import {
  OBJECTIVES,
  OBJECTIVE_METRICS,
  type ObjectiveMetric,
  type ObjectiveSave,
  type ObjectiveTrackerOptions,
  type ObjectiveView,
} from './defs';

function emptyCounters(): Record<ObjectiveMetric, number> {
  return {
    logsChopped: 0,
    planksCrafted: 0,
    pickaxesCrafted: 0,
    blocksPlaced: 0,
    nightsSurvived: 0,
    hostilesKilled: 0,
    foodEaten: 0,
  };
}

export class ObjectiveTracker {
  readonly #logBlockId: number;
  readonly #planksItemId: string;
  readonly #hostileKinds: ReadonlySet<string>;
  #counters: Record<ObjectiveMetric, number> = emptyCounters();
  #sawNight = false;

  constructor(options: ObjectiveTrackerOptions = {}) {
    this.#logBlockId = options.logBlockId ?? BLOCK.log;
    this.#planksItemId = options.planksItemId ?? 'block:planks';
    this.#hostileKinds = new Set(options.hostileKinds ?? ['zombie', 'skeleton']);
  }

  /** Snapshot of raw counters (for save/debug; mutate via addProgress). */
  get counters(): Readonly<Record<ObjectiveMetric, number>> {
    return { ...this.#counters };
  }

  get completedCount(): number {
    return OBJECTIVES.filter((o) => this.#counters[o.metric] >= o.target).length;
  }

  get isComplete(): boolean {
    return this.completedCount === OBJECTIVES.length;
  }

  /** All objectives in chain order, with progress clamped to target. */
  all(): ObjectiveView[] {
    let currentAssigned = false;
    return OBJECTIVES.map((def) => {
      const raw = this.#counters[def.metric];
      const complete = raw >= def.target;
      const current = !complete && !currentAssigned;
      if (current) currentAssigned = true;
      return {
        id: def.id,
        title: def.title,
        description: def.description,
        progress: Math.min(raw, def.target),
        target: def.target,
        complete,
        current,
      };
    });
  }

  /** Next incomplete objectives for the HUD (default: just the current one). */
  current(limit = 1): ObjectiveView[] {
    return this.all()
      .filter((o) => !o.complete)
      .slice(0, Math.max(0, limit));
  }

  /** /** */
  addProgress(metric: ObjectiveMetric, amount = 1): GameEvent[] {
    if (!Number.isFinite(amount) || amount <= 0) return [];
    const before = this.#counters[metric];
    this.#counters[metric] = before + amount;
    const events: GameEvent[] = [];
    for (const def of OBJECTIVES) {
      if (def.metric === metric && before < def.target && this.#counters[metric] >= def.target) {
        events.push({ type: 'objective', id: def.id, text: def.title });
      }
    }
    return events;
  }

  /** /** */
  consume(event: GameEvent): GameEvent[] {
    switch (event.type) {
      case 'block-broken':
        return event.blockId === this.#logBlockId ? this.addProgress('logsChopped') : [];
      case 'block-placed':
        return this.addProgress('blocksPlaced');
      case 'crafted':
        if (event.itemId === this.#planksItemId) return this.addProgress('planksCrafted', event.count);
        if (event.itemId.endsWith('-pickaxe')) return this.addProgress('pickaxesCrafted', event.count);
        return [];
      case 'mob-died':
        return this.#hostileKinds.has(event.kind) ? this.addProgress('hostilesKilled') : [];
      case 'day-phase':
        if (event.phase === 'night') {
          this.#sawNight = true;
          return [];
        }
        if ((event.phase === 'dawn' || event.phase === 'day') && this.#sawNight) {
          this.#sawNight = false;
          return this.addProgress('nightsSurvived');
        }
        return [];
      default:
        return [];
    }
  }

  serialize(): ObjectiveSave {
    return { version: 1, counters: { ...this.#counters }, sawNight: this.#sawNight };
  }

  /** /** */
  restore(data: unknown): void {
    this.#counters = emptyCounters();
    this.#sawNight = false;
    if (data === null || typeof data !== 'object') return;
    const record: Record<string, unknown> = Object.fromEntries(Object.entries(data));
    const counters = record['counters'];
    if (counters !== null && typeof counters === 'object') {
      const source: Record<string, unknown> = Object.fromEntries(Object.entries(counters));
      for (const metric of OBJECTIVE_METRICS) {
        const value = source[metric];
        if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
          this.#counters[metric] = Math.floor(value);
        }
      }
    }
    this.#sawNight = record['sawNight'] === true;
  }

  static deserialize(data: unknown, options: ObjectiveTrackerOptions = {}): ObjectiveTracker {
    const tracker = new ObjectiveTracker(options);
    tracker.restore(data);
    return tracker;
  }
}
