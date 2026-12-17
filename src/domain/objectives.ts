/**
 * Objective quest chain: pure domain (zero Three/DOM imports).
 *
 * Progress is counter-driven. Most counters advance by consuming the same
 * GameEvent stream audio/HUD already use; actions with no GameEvent (eating)
 * advance via addProgress(). Counters accumulate in parallel — the chain is
 * the presentation order, so placing blocks before chopping a log still
 * counts — while current() surfaces the first incomplete objective(s) for
 * the HUD. Completion emits a {type:'objective'} GameEvent exactly once.
 */

import type { GameEvent } from './contracts';

export type ObjectiveMetric =
  | 'logsChopped'
  | 'planksCrafted'
  | 'pickaxesCrafted'
  | 'blocksPlaced'
  | 'nightsSurvived'
  | 'hostilesKilled'
  | 'foodEaten';

export interface ObjectiveDef {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly metric: ObjectiveMetric;
  readonly target: number;
}

export const OBJECTIVES: readonly ObjectiveDef[] = Object.freeze([
  Object.freeze({
    id: 'chop-log',
    title: 'Chop a log',
    description: 'Break 3 logs from a tree.',
    metric: 'logsChopped' as const,
    target: 3,
  }),
  Object.freeze({
    id: 'craft-planks',
    title: 'Craft planks',
    description: 'Turn a log into 4 planks.',
    metric: 'planksCrafted' as const,
    target: 4,
  }),
  Object.freeze({
    id: 'craft-pickaxe',
    title: 'Craft a pickaxe',
    description: 'Craft any pickaxe to mine stone and ore.',
    metric: 'pickaxesCrafted' as const,
    target: 1,
  }),
  Object.freeze({
    id: 'place-blocks',
    title: 'Build something',
    description: 'Place 20 blocks.',
    metric: 'blocksPlaced' as const,
    target: 20,
  }),
  Object.freeze({
    id: 'survive-night',
    title: 'Survive the night',
    description: 'Stay alive from nightfall until dawn.',
    metric: 'nightsSurvived' as const,
    target: 1,
  }),
  Object.freeze({
    id: 'kill-hostile',
    title: 'Defend yourself',
    description: 'Defeat a zombie or skeleton.',
    metric: 'hostilesKilled' as const,
    target: 1,
  }),
  Object.freeze({
    id: 'eat-food',
    title: 'Eat something',
    description: 'Eat an apple, meat or egg to restore hunger.',
    metric: 'foodEaten' as const,
    target: 1,
  }),
]);

export interface ObjectiveView {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly progress: number;
  readonly target: number;
  readonly complete: boolean;
  /** True for the first incomplete objective in the chain. */
  readonly current: boolean;
}

export interface ObjectiveSave {
  readonly version: 1;
  readonly counters: Readonly<Record<ObjectiveMetric, number>>;
  readonly sawNight: boolean;
}

export interface ObjectiveTrackerOptions {
  /** Block id counted as a log (config BLOCK.log). */
  readonly logBlockId?: number;
  /** Item id counted as planks (config items). */
  readonly planksItemId?: string;
  /** Mob kinds counted as hostiles for the kill objective. */
  readonly hostileKinds?: readonly string[];
}

const METRICS: readonly ObjectiveMetric[] = Object.freeze([
  'logsChopped',
  'planksCrafted',
  'pickaxesCrafted',
  'blocksPlaced',
  'nightsSurvived',
  'hostilesKilled',
  'foodEaten',
]);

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
    this.#logBlockId = options.logBlockId ?? 6;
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

  /**
   * Advance a counter directly — for actions without a GameEvent
   * (addProgress('foodEaten') after eating). Returns completion events.
   */
  addProgress(metric: ObjectiveMetric, amount = 1): GameEvent[] {
    if (!(amount > 0)) return [];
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

  /**
   * Consume one GameEvent from the shared stream. Returns any objective
   * completion events to re-emit (toast/sound). Unrelated events are ignored.
   *
   * Mapping: block-broken(log) → logsChopped; crafted(planks/pickaxe) →
   * planksCrafted/pickaxesCrafted (by count); block-placed → blocksPlaced;
   * mob-died(hostile kind) → hostilesKilled; day-phase night → dawn/day
   * after a night → nightsSurvived.
   */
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

  /**
   * Restore from serialize() output. Tolerant of corrupt/partial saves:
   * unknown fields ignored, counters clamped to finite non-negative numbers.
   * Restoring never emits completion events.
   */
  restore(data: unknown): void {
    this.#counters = emptyCounters();
    this.#sawNight = false;
    if (data === null || typeof data !== 'object') return;
    const record = data as Record<string, unknown>;
    const counters = record['counters'];
    if (counters !== null && typeof counters === 'object') {
      const source = counters as Record<string, unknown>;
      for (const metric of METRICS) {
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
