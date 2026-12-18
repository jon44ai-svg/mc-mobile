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
    metric: 'logsChopped',
    target: 3,
  }),
  Object.freeze({
    id: 'craft-planks',
    title: 'Craft planks',
    description: 'Turn a log into 4 planks.',
    metric: 'planksCrafted',
    target: 4,
  }),
  Object.freeze({
    id: 'craft-pickaxe',
    title: 'Craft a pickaxe',
    description: 'Craft any pickaxe to mine stone and ore.',
    metric: 'pickaxesCrafted',
    target: 1,
  }),
  Object.freeze({
    id: 'place-blocks',
    title: 'Build something',
    description: 'Place 20 blocks.',
    metric: 'blocksPlaced',
    target: 20,
  }),
  Object.freeze({
    id: 'survive-night',
    title: 'Survive the night',
    description: 'Stay alive from nightfall until dawn.',
    metric: 'nightsSurvived',
    target: 1,
  }),
  Object.freeze({
    id: 'kill-hostile',
    title: 'Defend yourself',
    description: 'Defeat a zombie or skeleton.',
    metric: 'hostilesKilled',
    target: 1,
  }),
  Object.freeze({
    id: 'eat-food',
    title: 'Eat something',
    description: 'Eat an apple, meat or egg to restore hunger.',
    metric: 'foodEaten',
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

export const OBJECTIVE_METRICS: readonly ObjectiveMetric[] = Object.freeze([
  'logsChopped',
  'planksCrafted',
  'pickaxesCrafted',
  'blocksPlaced',
  'nightsSurvived',
  'hostilesKilled',
  'foodEaten',
]);
