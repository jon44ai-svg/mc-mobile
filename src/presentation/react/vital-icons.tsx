import type { ReactNode } from 'react';

import type { PipKind } from '../../domain/vitals';

/**
 * Procedural pixel-art vital icons (heart / drumstick / chestplate),
 * drawn from string maps as crisp-edged SVG paths — no external assets
 * and no emoji glyphs (color emoji ignore CSS color, so the old
 * half/empty hunger pips were indistinguishable). Each icon has a dark
 * outline, a highlight and a shade so full reads at phone size on any
 * background; empty keeps the silhouette in dark slate, half colors
 * only the left side (center column included, like Minecraft).
 *
 * Map legend: K outline, F fill, H highlight, S shade, B bone, . clear.
 */

export type VitalIconName = 'heart' | 'drumstick' | 'armor';

interface IconDef {
  readonly rows: readonly string[];
  readonly palette: Readonly<Record<string, string>>;
}

const ICONS: Readonly<Record<VitalIconName, IconDef>> = {
  heart: {
    rows: ['.KK...KK.', 'KHHK.KFFK', 'KHFFFFFSK', 'KFFFFFFSK', '.KFFFFSK.', '..KFFSK..', '...KSK...', '....K....'],
    palette: { K: '#20060a', F: '#e8262d', H: '#ffb3ab', S: '#9e1220' },
  },
  drumstick: {
    rows: [
      '...KKKK..',
      '..KFFFFKK',
      '.KFHHFFFK',
      '.KFFFFFFK',
      '..KFFFSK.',
      '.KKKFSK..',
      'KBBKK....',
      '.KBBBK...',
      'KKK.KKK..',
    ],
    palette: { K: '#241105', F: '#cf6d24', H: '#f6b352', S: '#8a421a', B: '#f5ead2' },
  },
  armor: {
    rows: ['.KK...KK.', 'KFFK.KFFK', 'KFFFFFFFK', '.KFFFFSK.', '.KHFFFSK.', '.KFFFFSK.', '.KFFFFSK.', '..KKKKK..'],
    palette: { K: '#10151f', F: '#b9c6d8', H: '#ffffff', S: '#71809a' },
  },
};

/** Empty interior: slate with the same light/shade structure, never transparent. */
const EMPTY_PALETTE: Readonly<Record<string, string>> = { F: '#333a47', H: '#454e5e', S: '#262b36', B: '#333a47' };

interface ColorPath {
  readonly fill: string;
  readonly d: string;
}

function pixelColor(def: IconDef, char: string, drained: boolean): string {
  if (char === 'K') return def.palette['K'] ?? '#000';
  return (drained ? EMPTY_PALETTE[char] : def.palette[char]) ?? '#000';
}

/** Half pips drain right of the center column; empty pips drain fully. */
function isDrained(state: PipKind, x: number, width: number): boolean {
  return state === 'empty' || (state === 'half' && x * 2 > width);
}

/** Merge each row's same-color runs into one path per color (few DOM nodes). */
function iconPaths(def: IconDef, state: PipKind): readonly ColorPath[] {
  const width = def.rows[0]?.length ?? 0;
  const byColor = new Map<string, string>();
  def.rows.forEach((row, y) => {
    let x = 0;
    while (x < width) {
      const char = row[x] ?? '.';
      if (char === '.') {
        x += 1;
        continue;
      }
      const fill = pixelColor(def, char, isDrained(state, x, width));
      let run = 1;
      while (
        x + run < width &&
        (row[x + run] ?? '.') !== '.' &&
        pixelColor(def, row[x + run] ?? '.', isDrained(state, x + run, width)) === fill
      ) {
        run += 1;
      }
      byColor.set(fill, `${byColor.get(fill) ?? ''}M${x} ${y}h${run}v1h${-run}Z`);
      x += run;
    }
  });
  return [...byColor].map(([fill, d]) => ({ fill, d }));
}

const PATHS: Readonly<Record<VitalIconName, Readonly<Record<PipKind, readonly ColorPath[]>>>> = {
  heart: {
    full: iconPaths(ICONS.heart, 'full'),
    half: iconPaths(ICONS.heart, 'half'),
    empty: iconPaths(ICONS.heart, 'empty'),
  },
  drumstick: {
    full: iconPaths(ICONS.drumstick, 'full'),
    half: iconPaths(ICONS.drumstick, 'half'),
    empty: iconPaths(ICONS.drumstick, 'empty'),
  },
  armor: {
    full: iconPaths(ICONS.armor, 'full'),
    half: iconPaths(ICONS.armor, 'half'),
    empty: iconPaths(ICONS.armor, 'empty'),
  },
};

export function VitalPipIcon({ icon, state }: { icon: VitalIconName; state: PipKind }): ReactNode {
  const def = ICONS[icon];
  const width = def.rows[0]?.length ?? 0;
  return (
    <svg
      className="health-pip__icon"
      viewBox={`0 0 ${width} ${def.rows.length}`}
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[icon][state].map((path) => (
        <path key={path.fill} d={path.d} fill={path.fill} />
      ))}
    </svg>
  );
}
