import type { GameCallbacks } from '../../application/ports';
import { itemDef } from '../../config/items';
import type { GameEvent } from '../../domain/contracts';
import { updateSettings } from '../settings-store';
import { resolvePanel } from './batch1-model';
import type { ShellDeps } from './deps';
import type { ShellUiState } from './shell-fsm';
import { dispatchShell, pushToast, setBackend, setFatal, setHud } from './stores';

// Toast durations (ms) by severity: errors linger, confirmations flash.
export const TOAST_MS = { flash: 2000, info: 2500, success: 5000, error: 8000, recovery: 12_000 } as const;

export interface GameCallbackDeps {
  readonly deps: ShellDeps;
  readonly isCancelled: () => boolean;
  readonly currentUi: () => ShellUiState;
  readonly pauseGame: () => void;
}

export function createGameCallbacks({ deps, isCancelled, currentUi, pauseGame }: GameCallbackDeps): GameCallbacks {
  return {
      onEvent(event: GameEvent): void {
        switch (event.type) {
          case 'saved':
            pushToast(deps.toasts, 'World saved', 'success', 2000);
            break;
          case 'save-failed':
            pushToast(
              deps.toasts,
              `Could not save world (${event.message}). Progress may be lost — free up storage and save again.`,
              'error',
              8000,
            );
            break;
          case 'crafted': {
            const name = itemDef(event.itemId)?.name ?? event.itemId;
            pushToast(deps.toasts, `Crafted ${event.count} × ${name}`, 'success', 2500);
            break;
          }
          case 'item-gained': {
            const name = itemDef(event.itemId)?.name ?? event.itemId;
            pushToast(deps.toasts, `+${event.count} ${name}`, 'info', 2000);
            break;
          }
          case 'objective':
            pushToast(deps.toasts, `Objective: ${event.text}`, 'success', 5000);
            break;
          case 'died':
            pushToast(deps.toasts, 'You died', 'error', 5000);
            break;
          case 'place-blocked': {
            const name = event.itemId ? (itemDef(event.itemId)?.name ?? event.itemId) : null;
            const message =
              event.reason === 'out-of-stock'
                ? `No ${name ?? 'blocks'} left — break blocks to collect more`
                : event.reason === 'no-target'
                  ? 'Aim at a block within reach to place'
                  : event.reason === 'too-close'
                    ? 'Too close to place there — step back'
                    : event.reason === 'blocked'
                      ? 'That space is occupied'
                      : event.reason === 'out-of-bounds'
                        ? "Can't place outside the world"
                        : event.reason === 'not-placeable'
                          ? `${name ?? 'That item'} can't be placed — select a block`
                          : 'Select a block in the hotbar to place';
            pushToast(deps.toasts, message, 'info', 2500);
            break;
          }
          default:
            break;
        }
      },
      onHud(state): void {
        if (isCancelled()) return;
        setHud(deps.hud, state);
        const panelOpen = resolvePanel(state) !== null;
        if (state.dead) dispatchShell(deps.session, { type: 'HUD_DEAD' });
        else if (currentUi().kind === 'dead') dispatchShell(deps.session, { type: 'HUD_ALIVE', panelOpen });
        else dispatchShell(deps.session, { type: panelOpen ? 'PANEL_OPEN' : 'PANEL_CLOSE' });
      },
      onSettingsRestored(restored): void {
        updateSettings(deps.settings, restored);
      },
      onSaveRecovery(info): void {
        pushToast(
          deps.toasts,
          `This world's save could not be loaded (${info.reason}). It was quarantined, not overwritten — ` +
            'export, delete or start fresh from the Worlds screen. Saving is paused until you choose.',
          'error',
          12_000,
        );
      },
      onPauseRequest(): void {
        if (isCancelled()) return;
        dispatchShell(deps.session, { type: 'PAUSE_REQUEST' });
        pauseGame();
      },
      onReady(backend): void {
        setBackend(deps.session, backend);
      },
      onFatal(error): void {
        setFatal(deps.session, error instanceof Error ? error.message : String(error));
      },
    };
}
