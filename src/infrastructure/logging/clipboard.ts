/**
 * Clipboard seam for explicit, user-clicked copy actions.
 *
 * `navigator.clipboard` needs a secure context and permission, so it is
 * often absent or denied in single-file `file://` builds and mobile
 * WebViews. Fall back to a temporary selectable textarea plus
 * `execCommand('copy')`, which those contexts still allow from a click.
 * Copying only ever happens when a caller invokes this after a click;
 * nothing here transmits or sends anything on its own.
 */

type ClipboardCopyMethod = 'clipboard-api' | 'exec-command';

export type ClipboardCopyResult =
  | { readonly status: 'copied'; readonly method: ClipboardCopyMethod }
  | { readonly status: 'failed' };

/** Injectable so copy routing is testable without a real clipboard. */
export interface ClipboardPorts {
  /** `navigator.clipboard.writeText`, or null where it is unavailable. */
  readonly writeText: ((text: string) => Promise<void>) | null;
  /** Textarea + `execCommand('copy')` fallback; true when it copied. */
  readonly copyWithExecCommand: (text: string) => boolean;
}

interface ClipboardLike {
  readonly writeText?: (text: string) => Promise<void>;
}

interface NavigatorLike {
  readonly clipboard?: ClipboardLike;
}

interface FocusableElement {
  focus(): void;
}

// Below this, iOS Safari zooms the page when the textarea takes focus.
const TEXTAREA_FONT_SIZE = '16px';

function isFocusable(element: Element | null): element is Element & FocusableElement {
  return element !== null && 'focus' in element && typeof element.focus === 'function';
}

function styleOffscreen(textarea: HTMLTextAreaElement): void {
  textarea.readOnly = true;
  textarea.setAttribute('aria-hidden', 'true');
  textarea.style.position = 'fixed';
  textarea.style.top = '0';
  textarea.style.left = '0';
  textarea.style.opacity = '0';
  textarea.style.fontSize = TEXTAREA_FONT_SIZE;
}

/** Fallback copy via a temporary textarea; always removes it again. */
export function copyTextViaTextarea(text: string, doc: Document): boolean {
  const previouslyFocused = doc.activeElement;
  const textarea = doc.createElement('textarea');
  textarea.value = text;
  styleOffscreen(textarea);
  try {
    // Inside the try: a document without a body throws here, not later.
    doc.body.append(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return doc.execCommand('copy');
  } catch {
    return false;
  } finally {
    textarea.remove();
    if (isFocusable(previouslyFocused)) previouslyFocused.focus();
  }
}

function browserWriteText(): ClipboardPorts['writeText'] {
  if (typeof navigator === 'undefined') return null;
  const navigatorLike: NavigatorLike = navigator;
  const clipboard = navigatorLike.clipboard;
  if (clipboard === undefined || clipboard.writeText === undefined) return null;
  const writeText = clipboard.writeText;
  return (text: string): Promise<void> => writeText.call(clipboard, text);
}

/** Real browser ports; absent APIs become null/false, never a throw. */
function browserClipboardPorts(): ClipboardPorts {
  return {
    writeText: browserWriteText(),
    copyWithExecCommand: (text: string): boolean =>
      typeof document === 'undefined' ? false : copyTextViaTextarea(text, document),
  };
}

function copyViaExecCommand(text: string, ports: ClipboardPorts): ClipboardCopyResult {
  try {
    return ports.copyWithExecCommand(text) ? { status: 'copied', method: 'exec-command' } : { status: 'failed' };
  } catch {
    return { status: 'failed' };
  }
}

/**
 * Copy text, preferring the async Clipboard API and falling back to the
 * textarea path when it is absent or denied. Never rejects: callers get
 * a result they must surface to the user either way.
 */
export async function copyTextToClipboard(text: string, ports?: ClipboardPorts): Promise<ClipboardCopyResult> {
  const resolvedPorts = ports === undefined ? browserClipboardPorts() : ports;
  if (resolvedPorts.writeText !== null) {
    try {
      await resolvedPorts.writeText(text);
      return { status: 'copied', method: 'clipboard-api' };
    } catch {
      // Denied (insecure context, permission, unfocused WebView): the
      // click's transient activation usually still covers the fallback.
    }
  }
  return copyViaExecCommand(text, resolvedPorts);
}
