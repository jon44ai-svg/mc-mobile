/// <reference types="vite/client" />

import type { Game } from './application/game';

declare global {
  interface Window {
    /** Running game instance, exposed for inspection and e2e assertions. */
    __voxel?: Game;
  }
}
