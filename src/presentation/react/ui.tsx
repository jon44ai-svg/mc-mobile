import { useSelector } from '@tanstack/react-store';
import { useEffect, type ReactNode } from 'react';

import { itemDef } from '../../config/items';
import type { ItemStack } from '../../domain/inventory';
import { useShell } from './deps';
import { durabilityFraction, stackName } from './inventory-model';
import { TOAST_PRUNE_INTERVAL_MS, dismissToast, pruneToasts, setFatal } from './stores';

/**
 * Item icon: procedural UI color swatch + label + count (no image assets).
 * Count 1 is hidden (Minecraft convention); count 0 is shown explicitly and
 * dimmed so an exhausted hotbar shortcut never looks stocked. Damaged
 * tools get a durability bar (green -> red).
 */
export function ItemIcon({
  stack,
  showCount = true,
  showLabel = true,
}: {
  stack: ItemStack | null;
  showCount?: boolean;
  showLabel?: boolean;
}): ReactNode {
  if (!stack) return <span className="item-icon item-icon--empty" aria-hidden="true" />;
  const def = itemDef(stack.itemId);
  const fraction = durabilityFraction(stack);
  return (
    <span className={`item-icon${stack.count <= 0 ? ' item-icon--zero' : ''}`} aria-hidden="true">
      <span className="item-icon__swatch" style={{ background: def?.ui ?? '#888888' }} />
      {showLabel ? <span className="item-icon__label">{def?.name ?? stack.itemId}</span> : null}
      {showCount && stack.count !== 1 ? <span className="item-icon__count">{Math.max(0, stack.count)}</span> : null}
      {fraction !== null ? (
        <span className="item-icon__durability">
          <span
            className="item-icon__durability-fill"
            style={{
              width: `${Math.round(fraction * 100)}%`,
              background: fraction > 0.5 ? '#7ee787' : fraction > 0.25 ? '#ffd94d' : '#ff6b5e',
            }}
          />
        </span>
      ) : null}
    </span>
  );
}

export function itemName(stack: ItemStack | null): string {
  return stackName(stack);
}

/** Toast viewport: aria-live, auto-expiring, top-right corner below the HUD.
 * Quiet toasts (autosave pill) get no dismiss button — gone in ~1s, stay tiny. */
export function ToastViewport(): ReactNode {
  const deps = useShell();
  const toasts = useSelector(deps.toasts, (s) => s.toasts);

  useEffect(() => {
    if (toasts.length === 0) return;
    const timer = window.setInterval(() => pruneToasts(deps.toasts), TOAST_PRUNE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [deps.toasts, toasts.length]);

  return (
    <div className="toast-viewport" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast--${toast.kind} toast--${toast.variant}`} role="status">
          <span className="toast__message">{toast.message}</span>
          {toast.action ? (
            <button
              type="button"
              className="toast__action"
              onClick={() => {
                dismissToast(deps.toasts, toast.id);
                toast.action?.onAction();
              }}
            >
              {toast.action.label}
            </button>
          ) : null}
          {toast.variant === 'standard' ? (
            <button
              type="button"
              className="toast__dismiss"
              aria-label={`Dismiss: ${toast.message}`}
              onClick={() => dismissToast(deps.toasts, toast.id)}
            >
              ×
            </button>
          ) : null}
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
