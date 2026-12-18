import type { ReactNode } from 'react';

import type { HudState } from '../../application/ports';
import type { ItemStack } from '../../domain/inventory';
import type { ShellGamePort } from './game-port';
import { itemDetail, stackLabel } from './inventory-model';
import { ItemIcon } from './ui';

export interface Batch1PanelProps {
  readonly hud: HudState;
  readonly game: () => ShellGamePort;
  readonly onClose: () => void;
  readonly toast: (message: string, kind: 'info' | 'success' | 'error') => void;
}

export function SlotButton({
  stack,
  label,
  selected = false,
  onTap,
}: {
  stack: ItemStack | null;
  label: string;
  selected?: boolean;
  onTap: () => void;
}): ReactNode {
  return (
    <button
      type="button"
      className={`inventory-grid__slot b1-slot${stack ? '' : ' inventory-grid__slot--empty'}${selected ? ' inv-slot--picked' : ''}`}
      aria-label={label}
      aria-pressed={selected || undefined}
      title={stack ? `${stackLabel(stack)} — ${itemDetail(stack.itemId, stack)}` : label}
      onClick={onTap}
    >
      <ItemIcon stack={stack} showLabel={false} />
    </button>
  );
}

/** Player bag (36 slots, 6 wide so touch targets stay >=44px). */
export function BagGrid({
  hud,
  label,
  selectedIndex = null,
  onTap,
}: {
  hud: HudState;
  label: string;
  selectedIndex?: number | null;
  onTap: (index: number, stack: ItemStack | null) => void;
}): ReactNode {
  return (
    <>
      <h3 className="b1-section-title">{label}</h3>
      <div className="inventory-grid b1-grid" role="group" aria-label={label}>
        {hud.inventory.map((stack, index) => (
          <SlotButton
            key={index}
            stack={stack}
            label={`Bag slot ${index + 1}: ${stackLabel(stack)}`}
            selected={index === selectedIndex}
            onTap={() => onTap(index, stack)}
          />
        ))}
      </div>
    </>
  );
}

