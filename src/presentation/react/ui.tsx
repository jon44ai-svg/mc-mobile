import { useSelector } from '@tanstack/react-store';
import { useEffect, type ReactNode } from 'react';

import { itemDef } from '../../config/items';
import type { ItemStack } from '../../domain/inventory';
import { useShell } from './deps';
import { dismissToast, pruneToasts, setFatal } from './stores';

/** Item icon: procedural UI color swatch + label + count (no image assets). */
export function ItemIcon({ stack, showCount = true }: { stack: ItemStack | null; showCount?: boolean }): ReactNode {
  if (!stack) return <span className="item-icon item-icon--empty" aria-hidden="true" />;
  const def = itemDef(stack.itemId);
  return (
    <span className="item-icon" aria-hidden="true">
      <span className="item-icon__swatch" style={{ background: def?.ui ?? '#888888' }} />
      <span className="item-icon__label">{def?.name ?? stack.itemId}</span>
      {showCount && stack.count !== 1 ? <span className="item-icon__count">{stack.count}</span> : null}
    </span>
  );
}

export function itemName(stack: ItemStack | null): string {
  if (!stack) return 'Empty slot';
  return itemDef(stack.itemId)?.name ?? stack.itemId;
}

/** Toast viewport: aria-live announcements, dismissible, auto-expiring. */
export function ToastViewport(): ReactNode {
  const deps = useShell();
  const toasts = useSelector(deps.toasts, (s) => s.toasts);

  useEffect(() => {
    if (toasts.length === 0) return;
    const timer = window.setInterval(() => pruneToasts(deps.toasts), 500);
    return () => window.clearInterval(timer);
  }, [deps.toasts, toasts.length]);

  return (
    <div className="toast-viewport" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast--${toast.kind}`} role="status">
          <span className="toast__message">{toast.message}</span>
          <button
            type="button"
            className="toast__dismiss"
            aria-label={`Dismiss: ${toast.message}`}
            onClick={() => dismissToast(deps.toasts, toast.id)}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}

/** Fatal overlay driven by the session store; dismissible for runtime errors. */
export function FatalOverlay(): ReactNode {
  const deps = useShell();
  const fatal = useSelector(deps.session, (s) => s.fatal);
  if (!fatal) return null;
  return (
    <div className="overlay overlay--fatal" role="alertdialog" aria-modal="true" aria-labelledby="fatal-title">
      <div className="panel panel--fatal">
        <h2 id="fatal-title">Something went wrong</h2>
        <p className="fatal-message">{fatal}</p>
        <div className="button-row">
          <button type="button" className="btn btn--primary" onClick={() => setFatal(deps.session, null)}>
            Dismiss
          </button>
          <a className="btn" href="#/" onClick={() => setFatal(deps.session, null)}>
            Back to title
          </a>
        </div>
      </div>
    </div>
  );
}

export function ScreenShell({
  title,
  children,
  backHref = '#/',
  backLabel = 'Back',
}: {
  title: string;
  children: ReactNode;
  backHref?: string | null;
  backLabel?: string;
}): ReactNode {
  return (
    <main className="screen">
      <header className="screen__header">
        {backHref ? (
          <a className="btn btn--ghost" href={backHref}>
            ← {backLabel}
          </a>
        ) : (
          <span />
        )}
        <h1 tabIndex={-1}>{title}</h1>
        <span aria-hidden="true" />
      </header>
      <div className="screen__body">{children}</div>
    </main>
  );
}
