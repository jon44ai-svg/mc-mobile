import type { GameCallbacks } from '../../application/ports';
import { itemDef } from '../../config/items';
import type { GameEvent } from '../../domain/contracts';
import { updateSettings } from '../settings-store';
import { resolvePanel } from './batch1-model';
import type { ShellDeps } from './deps';
import type { ShellUiState } from './shell-fsm';
import {
  TOAST_MS,
  dispatchShell,
  pushQuietToast,
  pushToast,
  setBackend,
  setFatal,
  setHud,
  upsertWorld,
} from './stores';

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
          // Every save path emits 'saved' (5s autosave, pause, quit,
          // manual), so this is the quiet corner pill, not an
          // announcement. Manual "Save now" pushes its own standard
          // confirmation in GameScreen, which replaces this pill.
          pushQuietToast(deps.toasts, 'World saved');
          break;
        case 'save-failed':
          pushToast(
            deps.toasts,
            `Could not save world (${event.message}). Progress may be lost — free up storage and save again.`,
            'error',
            TOAST_MS.error,
          );
          break;
        case 'crafted': {
          const name = itemDef(event.itemId)?.name ?? event.itemId;
          pushToast(deps.toasts, `Crafted ${event.count} × ${name}`, 'success', TOAST_MS.info);
          break;
        }
        case 'item-gained': {
          const name = itemDef(event.itemId)?.name ?? event.itemId;
          pushToast(deps.toasts, `+${event.count} ${name}`, 'info', TOAST_MS.flash);
          break;
        }
        case 'objective':
          pushToast(deps.toasts, `Objective: ${event.text}`, 'success', TOAST_MS.success);
          break;
        case 'died':
          pushToast(deps.toasts, 'You died', 'error', TOAST_MS.success);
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
          pushToast(deps.toasts, message, 'info', TOAST_MS.info);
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
    onWorldMigrated(info): void {
      // Adopt the migrated extent into index + session; leaving the
      // legacy size there re-breaks the save on the next autosave.
      deps.worlds.upsert(info.meta);
      upsertWorld(deps.session, info.meta);
      if (info.droppedEdits > 0) {
        pushToast(
          deps.toasts,
          `World upgraded to 1024×96: ${info.droppedEdits} block edit${info.droppedEdits === 1 ? '' : 's'} ` +
            'outside the new border were removed.' +
            (info.backupKept ? ' A backup of the original save is kept.' : ''),
          'error',
          TOAST_MS.recovery,
        );
      }
    },
    onSaveRecovery(info): void {
      pushToast(
        deps.toasts,
        `This world's save could not be loaded (${info.reason}). It was quarantined, not overwritten — ` +
          'export, delete or start fresh from the Worlds screen. Saving is paused until you choose.',
        'error',
        TOAST_MS.recovery,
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
