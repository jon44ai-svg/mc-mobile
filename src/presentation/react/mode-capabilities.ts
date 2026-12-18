import type { GameMode } from '../../domain/contracts';

/**
 * Presentation-local game-mode capabilities.
 *
 * Stream A is defining the canonical mode policy; until it lands, the
 * shell derives capabilities in exactly one place instead of scattering
 * `mode === 'creative'|'survival'` checks through components. When the
 * canonical policy arrives, replace `capabilitiesForMode`'s body (and
 * this interface if it grows) — call sites already consume capabilities,
 * not mode strings. Flagged for integration.
 */
export interface GameModeCapabilities {
  readonly mode: GameMode;
  /** Survival vitals (hearts/hunger) are meaningful. */
  readonly showVitals: boolean;
  /** Creative palette tab instead of survival crafting tab. */
  readonly creativePalette: boolean;
  /** Recipe crafting consumes/produces (survival). */
  readonly canCraft: boolean;
  /** Eating restores hunger (survival). */
  readonly canEat: boolean;
  /** Hotbar stacks are effectively unlimited (creative). */
  readonly unlimitedStacks: boolean;
  /** Giving items from the palette is allowed (creative). */
  readonly canGiveItems: boolean;
}

const CREATIVE: GameModeCapabilities = Object.freeze({
  mode: 'creative',
  showVitals: false,
  creativePalette: true,
  canCraft: false,
  canEat: false,
  unlimitedStacks: true,
  canGiveItems: true,
});

const SURVIVAL: GameModeCapabilities = Object.freeze({
  mode: 'survival',
  showVitals: true,
  creativePalette: false,
  canCraft: true,
  canEat: true,
  unlimitedStacks: false,
  canGiveItems: false,
});

export function capabilitiesForMode(mode: GameMode): GameModeCapabilities {
  return mode === 'creative' ? CREATIVE : SURVIVAL;
}
