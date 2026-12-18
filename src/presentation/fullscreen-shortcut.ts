import type { FullscreenControllerApi } from './fullscreen';

export interface ShortcutEventLike {
  readonly code?: string;
  readonly altKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly repeat?: boolean;
  readonly target?: unknown;
  preventDefault(): void;
}

export interface ShortcutTargetLike {
  addEventListener(type: string, listener: (e: ShortcutEventLike) => void): void;
  removeEventListener(type: string, listener: (e: ShortcutEventLike) => void): void;
}

function isTypingTarget(target: unknown): boolean {
  if (target === null || typeof target !== 'object') return false;
  if ('isContentEditable' in target && target.isContentEditable === true) return true;
  const tag = 'tagName' in target ? target.tagName : null;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

/** Alt+Enter toggles fullscreen (F is fly, F11 is the browser's). */
export function isFullscreenShortcut(e: ShortcutEventLike): boolean {
  if (e.altKey !== true || e.ctrlKey === true || e.metaKey === true) return false;
  if (e.repeat === true) return false;
  if (e.code !== 'Enter' && e.code !== 'NumpadEnter') return false;
  return !isTypingTarget(e.target);
}

/** Install the Alt+Enter listener once (shell entry); returns an uninstaller. */
export function installFullscreenShortcut(
  controller: FullscreenControllerApi,
  target: ShortcutTargetLike = globalThis,
): () => void {
  const onKeyDown = (e: ShortcutEventLike): void => {
    if (!isFullscreenShortcut(e)) return;
    e.preventDefault();
    void controller.toggle();
  };
  target.addEventListener('keydown', onKeyDown);
  return () => target.removeEventListener('keydown', onKeyDown);
}
