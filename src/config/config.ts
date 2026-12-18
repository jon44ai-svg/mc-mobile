/**
 * Tunables for the whole game. Deep-frozen so accidental writes fail loudly.
 * Open/closed: gameplay parameters change here, never inside systems.
 * Runtime user settings layer over these defaults (presentation/settings).
 */
function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

export const CONFIG = deepFreeze({
  world: { sizeX: 48, sizeY: 40, sizeZ: 48, seed: 1337, chunk: 16, waterLevel: 11 },
  player: {
    width: 0.6,
    height: 1.8,
    eye: 1.62,
    speed: 4.5,
    sprintMultiplier: 1.65,
    flySpeed: 10,
    swimSpeed: 3.2,
    jump: 8.2,
    gravity: 24,
    terminalVelocity: -32,
    stepHeight: 1.01,
  },
  interact: {
    reach: 6,
    lookSens: 0.0042,
    // Tap-to-place window runs right up to the hold-to-break delay: a
    // release before break engages places. The old 220ms tap / 350ms break
    // pair left a 220-350ms dead zone where a natural tap did nothing.
    breakDelay: 350,
    breakRepeat: 280,
    placeRepeat: 230,
    tapTime: 340,
    tapMove: 16,
  },
  day: { cycleSeconds: 600, startTime: 0.32 },
  sky: 0x8fc4e8,
});
