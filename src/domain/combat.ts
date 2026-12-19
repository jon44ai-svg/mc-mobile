/** Combat rules: armor, shield, bow/arrows, durability/repair, death/respawn. Pure; inputs never mutated. */
export {
  ARMOR_MAX_REDUCTION,
  ARMOR_MIN_CHIP,
  ARMOR_REDUCTION_PER_POINT,
  ARMOR_SLOTS,
  type ArmorSet,
  type ArmorSlot,
  armorSlotFor,
  damageAfterArmor,
  damageArmorSet,
  emptyArmorSet,
  equipArmor,
  type EquipResult,
  totalArmorPoints,
  unequipArmor,
} from './combat/armor';
export { type ArrowHit, type ArrowStepEnv, type ArrowTarget, bodyTarget, stepArrow } from './combat/arrows';
export {
  ARROW_DRAG_PER_TICK,
  ARROW_GRAVITY,
  ARROW_MAX_AGE_SECONDS,
  ARROW_MAX_SPEED,
  arrowDamage,
  type ArrowProjectile,
  arrowSpeed,
  BOW_FULL_DRAW_SECONDS,
  BOW_MIN_POWER,
  bowCanFire,
  bowDrawPower,
  createArrow,
  createArrowFromLook,
} from './combat/bow';
export {
  type DeathDropMode,
  type DeathDropPlan,
  deathCauseText,
  planDeathDrops,
  planRespawn,
  RESPAWN_HEALTH,
  RESPAWN_HUNGER,
  type RespawnPlan,
} from './combat/death';
export {
  damageTool,
  type DamageToolResult,
  isDamageable,
  type MaterialRepairResult,
  maxDurability,
  remainingDurability,
  REPAIR_COMBINE_BONUS,
  REPAIR_PER_MATERIAL,
  repairCombine,
  repairMaterialFor,
  repairWithMaterial,
} from './combat/durability';
export {
  facingFromYaw,
  resolveShieldBlock,
  SHIELD_AXE_DISABLE_SECONDS,
  type ShieldBlockDecision,
  type ShieldBlockInput,
} from './combat/shield';
export { cloneStack, isLiveStack } from './combat/stack';
export {
  type CameraView,
  mobDisplayName,
  mobHealthBarVisible,
  type MobHealthVisibilityInput,
  mobDamageNumberVisible,
  type MobDamageNumberInput,
  mobHealthFraction,
  projectToScreen,
  type ScreenPoint,
} from './combat/mob-health';
