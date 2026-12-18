/**
 * Farming: tilling, planting, growth, harvest, farmland hydration.
 * Coordinates: till/plant address the soil/farmland block (crop at y+1);
 * tick/harvest address the crop block. Randomness is injected.
 */
export * from './farming/defs';
export * from './farming/growth';
export * from './farming/harvest';
