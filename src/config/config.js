/**
 * Tunables for the whole game. Frozen so accidental writes fail loudly.
 * Open/closed: gameplay parameters change here, never inside systems.
 */
export const CONFIG = Object.freeze({
  world:    { sizeX: 48, sizeY: 40, sizeZ: 48, seed: 1337 },
  player:   { width: 0.6, height: 1.8, eye: 1.62, speed: 4.5, jump: 8.2, gravity: 24 },
  interact: { reach: 6, lookSens: 0.0042, breakDelay: 350, breakRepeat: 280, tapTime: 220, tapMove: 12 },
  sky:      0x8fc4e8,
});
