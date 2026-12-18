import type { GameCallbacks, GamePort, Settings, WorldMeta } from '../../application/ports';
import type { DiagnosticLogPort } from '../../domain/logging';

export { createStubGame } from './stub-game';

/**
 * The seam between the React shell and the imperative game.
 *
 * The shell owns the canvas + touch layer elements (rendered by GameScreen)
 * and hands them to the factory; the integrator's factory constructs the
 * real Game behind GamePort. Until then `createStubGame` (below) lets the
 * shell run standalone for preview/tests.
 *
 * Integration contract for the real factory:
 * - Wire input against `layer` (look/joystick) and the typed `controls`
 *   element refs. The legacy DOM ids (#btnJump etc.) are still rendered
 *   only until the application stream consumes `controls`; then the ids
 *   and its getElementById/closest lookups must be deleted together.
 * - Emit onHud throttled (discrete changes immediately, fps/coords ~4 Hz),
 *   never per frame; call onPauseRequest for Esc/pointer-lock exit.
 * - dispose() must be idempotent and remove every listener it added.
 */
/** Touch HUD elements, handed over as typed refs (null = not rendered). */
export interface GameControlElements {
  readonly joystickBase: HTMLElement | null;
  readonly joystickKnob: HTMLElement | null;
  readonly place: HTMLElement | null;
  readonly break: HTMLElement | null;
  readonly jump: HTMLElement | null;
  readonly down: HTMLElement | null;
}

export interface GameFactoryArgs {
  readonly canvas: HTMLCanvasElement;
  readonly layer: HTMLElement;
  readonly controls: GameControlElements;
  readonly meta: WorldMeta;
  readonly settings: Settings;
  readonly callbacks: GameCallbacks;
  /** Diagnostic log port (attempts/outcomes/errors). */
  readonly log: DiagnosticLogPort;
}

export type GameFactory = (args: GameFactoryArgs) => Promise<GamePort>;

