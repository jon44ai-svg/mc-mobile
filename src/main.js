import { Game } from './application/game.js';

/** Surface unrecoverable startup errors in the page instead of a blank screen. */
function fatal(err) {
  console.error(err);
  const el = document.getElementById('fatal');
  const msg = el && el.querySelector('.msg');
  if (el && msg) {
    el.hidden = false;
    msg.textContent = String((err && err.message) || err);
  }
}

try {
  window.__voxel = new Game();
} catch (err) {
  fatal(err);
}

window.addEventListener('error', (e) => fatal(e.error || e.message));
window.addEventListener('unhandledrejection', (e) => fatal(e.reason));
