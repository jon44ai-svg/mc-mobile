/**
 * Spawn capabilities injected by the application layer (creative mode =
 * hostiles disabled). The domain never checks a game-mode string itself.
 */
export interface MobSpawnPolicy {
  readonly hostilesEnabled: boolean;
  readonly passivesEnabled: boolean;
}

export const SURVIVAL_SPAWN_POLICY: MobSpawnPolicy = Object.freeze({ hostilesEnabled: true, passivesEnabled: true });
export const CREATIVE_SPAWN_POLICY: MobSpawnPolicy = Object.freeze({ hostilesEnabled: false, passivesEnabled: true });
