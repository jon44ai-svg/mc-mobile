import { createStore, type Store } from '@tanstack/react-store';

import type { HudState } from '../../application/ports';
import { DAY_START_TIME, HOTBAR_SIZE, INVENTORY_CAPACITY } from '../../config/config';
import type { GameMode } from '../../domain/contracts';

/** HUD slice: throttled snapshots from the game, never per-frame. */

export function defaultHud(mode: GameMode = 'creative'): HudState {
  return {
    mode,
    selectedSlot: 0,
    hotbar: Array.from({ length: HOTBAR_SIZE }, () => null),
    inventory: Array.from({ length: INVENTORY_CAPACITY }, () => null),
    health: 20,
    hunger: 20,
    fps: 0,
    backend: '—',
    coords: { x: 0, y: 0, z: 0 },
    yaw: 0,
    timeOfDay: DAY_START_TIME,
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
    maxHealth: 20,
    maxHunger: 20,
    lastDamage: null,
    deathCause: null,
    mobHealth: [],
  };
}

export type HudStore = Store<HudState>;

export function createHudStore(mode: GameMode = 'creative'): HudStore {
  return createStore<HudState>(defaultHud(mode));
}

export function setHud(store: HudStore, hud: HudState): void {
  store.setState(() => hud);
}
