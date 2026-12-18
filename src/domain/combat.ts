/**
 * Combat rules: armor, shield blocking, bow/arrows, durability/repair,
 * death drops/respawn. Pure functions; inputs are never mutated.
 * Durability convention: `durability === undefined` means full.
 */
export * from './combat/arrows';
export * from './combat/armor';
export * from './combat/bow';
export * from './combat/death';
export * from './combat/durability';
export * from './combat/shield';
export * from './combat/stack';
