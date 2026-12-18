import { createStore, type Store } from '@tanstack/react-store';

import type { HudState } from '../../application/ports';
import type { GameMode } from '../../domain/contracts';

/** HUD slice: throttled snapshots from the game, never per-frame. */

export function defaultHud(mode: GameMode = 'creative'): HudState {
  return {
    mode,
    selectedSlot: 0,
    hotbar: Array.from({ length: 9 }, () => null),
    inventory: Array.from({ length: 36 }, () => null),
    health: 20,
    hunger: 20,
    fps: 0,
    backend: '—',
    coords: { x: 0, y: 0, z: 0 },
    yaw: 0,
    timeOfDay: 0.32,
    targetName: null,
    targetBreakable: false,
    crackProgress: 0,
    flying: false,
    paused: false,
    dead: false,
    saveFailed: false,
    objectives: [],
    panel: null,
    // armor/armorPoints stay absent until the game reports them, so the
    // armor UI stays hidden pre-wiring instead of showing dead controls.
    bowDraw: null,
    keepInventory: false,
  };
}

export type HudStore = Store<HudState>;

export function createHudStore(mode: GameMode = 'creative'): HudStore {
  return createStore<HudState>(defaultHud(mode));
}

export function setHud(store: HudStore, hud: HudState): void {
  store.setState(() => hud);
}

