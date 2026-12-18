import type { ReactNode } from 'react';

import type { ItemStack } from '../../domain/inventory';
import { furnaceBurn01, furnaceProgress01, furnaceStatusText, percent01, type ResolvedPanel } from './batch1-model';
import { BagGrid, SlotButton, type Batch1PanelProps } from './batch1-shared';
import { callOptional } from './game-port';
import { stackLabel } from './inventory-model';

export function ChestPanel({
  hud,
  game,
  toast,
  panel,
}: Batch1PanelProps & { panel: Extract<ResolvedPanel, { kind: 'chest' }> }): ReactNode {
  const slots = panel.chestSlots;
  const used = slots.filter((s) => s !== null && s.count > 0).length;
  return (
    <>
      <p className="b1-hint">
        Chest {used}/{slots.length} slots used. Tap a stack to move it between the chest and your bag.
      </p>
      <div className="inventory-grid b1-grid" role="group" aria-label="Chest slots">
        {slots.map((stack, index) => (
          <SlotButton
            key={index}
            stack={stack}
            label={`Chest slot ${index + 1}: ${stackLabel(stack)}${stack ? '. Tap to move to bag' : ''}`}
            onTap={() => {
              if (stack) callOptional(toast, 'Bag is full', game().quickTransferChest, 'chest', index);
            }}
          />
        ))}
      </div>
      <BagGrid
        hud={hud}
        label="Your bag — tap to store"
        onTap={(index, stack) => {
          if (stack) callOptional(toast, 'Chest is full', game().quickTransferChest, 'inventory', index);
        }}
      />
    </>
  );
}

export function FurnacePanel({
  hud,
  game,
  toast,
  panel,
}: Batch1PanelProps & { panel: Extract<ResolvedPanel, { kind: 'furnace' }> }): ReactNode {
  const furnace = panel.furnace;
  if (!furnace) return <p className="b1-hint">Furnace unavailable.</p>;
  const progress = percent01(furnaceProgress01(furnace));
  const burn = percent01(furnaceBurn01(furnace));
  const take = (slot: 'input' | 'fuel' | 'output', stack: ItemStack | null): void => {
    if (stack) callOptional(toast, 'Bag is full', game().furnaceQuickMove, slot, null);
  };
  return (
    <>
      <p className="b1-hint" aria-live="polite">
        {furnaceStatusText(furnace)}
      </p>
      <div className="b1-furnace">
        <div className="b1-furnace__col">
          <SlotButton
            stack={furnace.input}
            label={`Furnace input: ${stackLabel(furnace.input)}${furnace.input ? '. Tap to take back' : ''}`}
            onTap={() => take('input', furnace.input)}
          />
          <span className="b1-furnace__label">Input</span>
          <div
            className="b1-bar"
            role="progressbar"
            aria-label="Smelting progress"
            aria-valuenow={progress}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <span className="b1-bar__fill b1-bar__fill--smelt" style={{ width: `${progress}%` }} />
          </div>
          <SlotButton
            stack={furnace.fuel}
            label={`Furnace fuel: ${stackLabel(furnace.fuel)}${furnace.fuel ? '. Tap to take back' : ''}`}
            onTap={() => take('fuel', furnace.fuel)}
          />
          <span className="b1-furnace__label">Fuel{furnace.lit ? ' (burning)' : ''}</span>
          <div
            className="b1-bar"
            role="progressbar"
            aria-label="Fuel burn remaining"
            aria-valuenow={burn}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <span className="b1-bar__fill b1-bar__fill--burn" style={{ width: `${burn}%` }} />
          </div>
        </div>
        <span className="b1-furnace__arrow" aria-hidden="true">
          →
        </span>
        <div className="b1-furnace__col">
          <SlotButton
            stack={furnace.output}
            label={`Furnace output: ${stackLabel(furnace.output)}${furnace.output ? '. Tap to collect' : ''}`}
            onTap={() => take('output', furnace.output)}
          />
          <span className="b1-furnace__label">Output</span>
        </div>
      </div>
      <BagGrid
        hud={hud}
        label="Your bag — tap to smelt or add fuel"
        onTap={(index, stack) => {
          if (stack) {
            callOptional(
              toast,
              'That cannot be smelted or burned, or the slot is full',
              game().furnaceQuickMove,
              'inventory',
              index,
            );
          }
        }}
      />
    </>
  );
}
