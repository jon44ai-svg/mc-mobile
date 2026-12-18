import type { ReactNode } from 'react';

import { resolvePanel, type ResolvedPanel } from './batch1-model';
import { ArmorPanel } from './batch1-armor';
import { ChestPanel, FurnacePanel } from './batch1-chest-furnace';
import { CraftingGridPanel, SignEditor } from './batch1-craft-sign';
import type { Batch1PanelProps } from './batch1-shared';

export { ArmorPanel } from './batch1-armor';
export type { Batch1PanelProps } from './batch1-shared';

const PANEL_TITLES: Readonly<Record<ResolvedPanel['kind'], string>> = {
  chest: 'Chest',
  furnace: 'Furnace',
  'crafting-table': 'Crafting table',
  sign: 'Edit sign',
  armor: 'Armor',
};

/**
 * Overlay for hud.panel; renders nothing when no Batch 1 panel is open.
 * GameScreen owns close semantics (closePanel + resume).
 */
export function Batch1PanelOverlay(props: Batch1PanelProps): ReactNode {
  const panel = resolvePanel(props.hud);
  if (!panel) return null;
  const title = PANEL_TITLES[panel.kind];
  // Reseed the sign editor when a different sign opens.
  const signKey = panel.pos ? `${panel.pos.x},${panel.pos.y},${panel.pos.z}` : 'sign';
  return (
    <div className="overlay overlay--sheet" role="dialog" aria-modal="true" aria-label={title}>
      <div className="panel panel--sheet b1-sheet">
        <div className="sheet__header">
          <h2>{title}</h2>
          <button type="button" className="btn btn--primary" onClick={props.onClose}>
            Done
          </button>
        </div>
        <div className="b1-content">
          {panel.kind === 'chest' ? <ChestPanel {...props} panel={panel} /> : null}
          {panel.kind === 'furnace' ? <FurnacePanel {...props} panel={panel} /> : null}
          {panel.kind === 'crafting-table' ? <CraftingGridPanel {...props} panel={panel} /> : null}
          {panel.kind === 'sign' ? <SignEditor key={signKey} {...props} panel={panel} /> : null}
          {panel.kind === 'armor' ? <ArmorPanel hud={props.hud} game={props.game} toast={props.toast} /> : null}
        </div>
      </div>
    </div>
  );
}
