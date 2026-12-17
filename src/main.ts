import { Game } from './application/game';

/** Surface unrecoverable startup errors in the page instead of a blank screen. */
function fatal(err: unknown): void {
  console.error(err);
  const el = document.getElementById('fatal');
  const msg = el?.querySelector('.msg');
  if (el && msg) {
    el.hidden = false;
    msg.textContent = err instanceof Error ? err.message : String(err);
  }
}

try {
  window.__voxel = new Game();
} catch (err) {
  fatal(err);
}

window.addEventListener('error', (e) => fatal(e.error ?? e.message));
window.addEventListener('unhandledrejection', (e) => fatal(e.reason));
