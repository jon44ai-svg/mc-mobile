/**
 * Architectural contracts (interfaces) expressed as JSDoc typedefs.
 *
 * JavaScript has no `interface` keyword, so every dependency in the domain
 * layer is typed against one of these structural contracts. Systems depend on
 * these abstractions - never on concrete implementations (Dependency
 * Inversion). Substituting an implementation that satisfies the shape is safe
 * (Liskov Substitution), which is what makes the engine testable with plain
 * mocks and the renderer backend swappable.
 */

/**
 * Read side of a voxel world.
 * @typedef {Object} IBlockSource
 * @property {(x:number,y:number,z:number)=>boolean} inBounds
 * @property {(x:number,y:number,z:number)=>number} get  - block id, AIR outside bounds
 */

/**
 * Write side of a voxel world.
 * @typedef {Object} IBlockSink
 * @property {(x:number,y:number,z:number,id:number)=>void} set
 */

/**
 * Collision oracle for the player body. Injection point that keeps physics
 * independent of world storage (and makes it trivially testable).
 * @typedef {(x:number,y:number,z:number)=>boolean} ISolidityProbe
 */

/**
 * Movement intent produced by any input controller.
 * @typedef {Object} MoveIntent
 * @property {{x:number,z:number}} move - x: strafe right, z: forward
 * @property {boolean} jumpHeld
 */

/**
 * Look delta accumulated since last consumption.
 * @typedef {Object} LookDelta
 * @property {number} dx - yaw input (radians)
 * @property {number} dy - pitch input (radians)
 */

/**
 * Gameplay actions a HUD/controls adapter may trigger.
 * Segregated: input adapters only see the actions they actually use.
 * @typedef {Object} ActionHooks
 * @property {()=>void} breakBlock
 * @property {()=>void} placeBlock
 */

/**
 * Anything that can produce a world (terrain, flat plot, imported map).
 * @typedef {Object} IWorldGenerator
 * @property {(world: import('./world.js').World) => void} generate
 */

export {};
