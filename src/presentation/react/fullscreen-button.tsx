import { useEffect, useState, type ReactNode } from 'react';

import {
  FULLSCREEN_REJECTED_HINT,
  fullscreenUnavailableHint,
  isStandaloneDisplay,
  sharedFullscreen,
} from '../fullscreen';

/**
 * Fullscreen toggle button, shared by HUD / pause / title / settings.
 * All instances read the one shared controller, so a browser-driven
 * exit (Esc, swipe) relabels every button via fullscreenchange.
 *
 * Unsupported browsers (iPhone Safari) keep an enabled button whose
 * click explains the Add-to-Home-Screen path via onUnavailable (toast)
 * and, in settings, an inline hint — a disabled button would be a
 * dead end with an unreachable tooltip on touch.
 */
export function FullscreenButton({
  className = 'btn btn--large',
  compact = false,
  showHint = false,
  onUnavailable,
}: {
  className?: string;
  /** HUD form: glyph only, label carried by aria-label. */
  compact?: boolean;
  /** Settings form: explain availability/shortcut under the button. */
  showHint?: boolean;
  onUnavailable?: (hint: string) => void;
}): ReactNode {
  const controller = sharedFullscreen();
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => controller.isFullscreen());
  useEffect(() => controller.subscribe(setIsFullscreen), [controller]);

  const hint = fullscreenUnavailableHint(controller.supported, isStandaloneDisplay());
  const label = isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen';

  const onClick = async (): Promise<void> => {
    const result = await controller.toggle();
    if (result === 'unsupported' && hint) onUnavailable?.(hint);
    else if (result === 'rejected') onUnavailable?.(FULLSCREEN_REJECTED_HINT);
  };

  return (
    <>
      <button
        type="button"
        className={className}
        aria-label={label}
        aria-pressed={isFullscreen}
        title={hint ?? `${label} (Alt+Enter)`}
        data-testid="fullscreen-toggle"
        data-supported={controller.supported}
        onClick={() => void onClick()}
      >
        {compact ? '⛶' : isFullscreen ? '⛶ Exit fullscreen' : '⛶ Fullscreen'}
      </button>
      {showHint ? (
        hint ? (
          <p className="notice" role="note">
            {hint}
          </p>
        ) : (
          <p className="notice" role="note">
            Alt+Enter toggles fullscreen anywhere. Esc exits; on touch, use the ⛶ button in the HUD.
          </p>
        )
      ) : null}
    </>
  );
}
