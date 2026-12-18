/// <reference types="vite/client" />

declare global {
  interface ImportMetaEnv {
    /** Set to '1' only by scripts/build-single-file.ts (file:// playable). */
    readonly VITE_SINGLE_FILE?: string;
  }
}

import type { Game } from './application/game';

declare global {
  interface Window {
    /** Debug hook: dev or ?voxel-debug=1 only (config/debug-hook); cleared on dispose. */
    __voxel?: Game;
  }
}
