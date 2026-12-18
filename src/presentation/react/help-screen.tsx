import { useSelector } from '@tanstack/react-store';
import type { ReactNode } from 'react';

import { useShell } from './deps';
import { ScreenShell } from './ui';

// -------------------------------------------------------------------- Help

const DEFAULT_OBJECTIVES: readonly string[] = [
  'Break a block and pick it up',
  'Place blocks to build a shelter',
  'Craft planks, sticks and a pickaxe',
  'Survive the night (survival mode)',
];

export function HelpPanel(): ReactNode {
  const deps = useShell();
  const objectives = useSelector(deps.hud, (s) => s.objectives);
  const shown =
    objectives.length > 0 ? objectives : DEFAULT_OBJECTIVES.map((text) => ({ id: text, text, done: false }));

  return (
    <div className="help-panel">
      <section className="panel" aria-labelledby="help-touch">
        <h2 id="help-touch">Touch controls</h2>
        <ul className="help-list">
          <li>
            <strong>Left thumb</strong> — floating joystick to move
          </li>
          <li>
            <strong>Right thumb drag</strong> — look around
          </li>
          <li>
            <strong>Tap</strong> — place the selected block (anywhere on the game view)
          </li>
          <li>
            <strong>Hold</strong> — break the targeted block (or hold BREAK)
          </li>
          <li>
            <strong>JUMP / BREAK / PLACE</strong> buttons — same actions, big targets
          </li>
          <li>
            <strong>Hotbar</strong> — tap a slot to select; open the Bag to move stacks and reassign slots
          </li>
          <li>
            <strong>Bag</strong> — tap a stack to pick it up, tap a slot to move/merge/swap (All/Half/One in the bar
            above); drag works too. Creative has an <strong>All items</strong> palette with search; survival has{' '}
            <strong>Crafting</strong> with missing ingredients and Craft Max
          </li>
          <li>
            <strong>⛶ button</strong> (top right) — fullscreen on/off
          </li>
        </ul>
      </section>
      <section className="panel" aria-labelledby="help-desktop">
        <h2 id="help-desktop">Desktop controls</h2>
        <ul className="help-list">
          <li>
            <strong>Click the game</strong> — capture the mouse; <strong>Esc</strong> pauses
          </li>
          <li>
            <strong>W A S D</strong> move · <strong>Space</strong> jump · <strong>Shift</strong> sprint / descend
          </li>
          <li>
            <strong>Left click</strong> break · <strong>Right click</strong> place
          </li>
          <li>
            <strong>1–9</strong> select hotbar slot (in the Bag: assign/swap the picked-up stack) · <strong>E</strong>{' '}
            inventory · <strong>F</strong> toggle fly (creative)
          </li>
          <li>
            <strong>In the Bag</strong> — drag stacks, right-click picks up half, Shift+click assigns to the hotbar,
            arrow keys move between slots, Esc cancels a pick-up
          </li>
          <li>
            <strong>Alt+Enter</strong> — toggle fullscreen · <strong>Esc</strong> exits fullscreen / pauses
          </li>
        </ul>
      </section>
      <section className="panel" aria-labelledby="help-objectives">
        <h2 id="help-objectives">Objectives</h2>
        <ul className="help-list">
          {shown.map((objective) => (
            <li key={objective.id}>
              {objective.done ? '✓ ' : '○ '}
              {objective.text}
            </li>
          ))}
        </ul>
        <p>
          Creative mode is the default: fly and build with unlimited blocks. Survival worlds add health, hunger,
          crafting and respawning. The 3D view itself is not screen-reader playable; menus and settings are fully
          keyboard accessible.
        </p>
      </section>
    </div>
  );
}

export function HelpScreen(): ReactNode {
  return (
    <ScreenShell title="Help">
      <HelpPanel />
    </ScreenShell>
  );
}

export function NotFoundScreen(): ReactNode {
  return (
    <ScreenShell title="Not found">
      <p className="notice">That screen does not exist.</p>
      <a className="btn btn--primary" href="#/">
        Back to title
      </a>
    </ScreenShell>
  );
}
