/**
 * Block-entity gameplay: chests, furnace, doors, beds, ladders, signs.
 * Pure domain over BlockEntityState/Inventory values handed in; the
 * application layer wires these into use-actions and the solidity probe.
 */
export * from './interact/chest';
export * from './interact/furnace';
export * from './interact/ladder';
export * from './interact/openable';
export * from './interact/sign';
export * from './interact/sleep';
export * from './interact/spill';
export * from './interact/stacks';
export * from './interact/states';
