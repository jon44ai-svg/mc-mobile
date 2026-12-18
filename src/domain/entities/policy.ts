import type { GameModePolicy } from '../../config/game-mode';

/**
 * Spawn capabilities injected by the application layer (creative mode =
 * hostiles disabled): a Pick of the canonical config policy. The domain
 * never checks a game-mode string itself.
 */
export type MobSpawnPolicy = Pick<GameModePolicy, 'hostilesEnabled' | 'passivesEnabled'>;
