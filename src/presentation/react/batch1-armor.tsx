import type { ReactNode } from 'react';

import { ARMOR_SLOTS, type ArmorSlot, type HudState } from '../../application/ports';
import type { ItemStack } from '../../domain/inventory';
import { ARMOR_SLOT_LABELS, equippableArmor, hudArmorPoints } from './batch1-model';
import { SlotButton, type Batch1PanelProps } from './batch1-shared';
import { callOptional, type ShellGamePort } from './game-port';
import { itemDetail, stackLabel } from './inventory-model';
import { ItemIcon } from './ui';

export function ArmorPanel({
  hud,
  game,
  toast,
}: {
  hud: HudState;
  game: () => ShellGamePort;
  toast: Batch1PanelProps['toast'];
}): ReactNode {
  const points = hudArmorPoints(hud);
  const equippable = equippableArmor(hud.inventory);
  const unequip = (slot: ArmorSlot, stack: ItemStack | null): void => {
    if (stack) callOptional(toast, 'Bag is full', game().unequipArmor, slot);
  };
  return (
    <div className="b1-armor">
      <p className="b1-hint" aria-live="polite">
        Armor points: <strong>{points}</strong> of 20. Tap a worn piece to take it off.
      </p>
      <div className="b1-armor__slots" role="group" aria-label="Equipped armor">
        {ARMOR_SLOTS.map((slot) => {
          const stack = hud.armor?.[slot] ?? null;
          return (
            <div key={slot} className="b1-armor__slot">
              <SlotButton
                stack={stack}
                label={`${ARMOR_SLOT_LABELS[slot]}: ${stackLabel(stack)}${stack ? '. Tap to unequip' : ''}`}
                onTap={() => unequip(slot, stack)}
              />
              <span className="b1-furnace__label">{ARMOR_SLOT_LABELS[slot]}</span>
            </div>
          );
        })}
      </div>
      {equippable.length > 0 ? (
        <>
          <h3 className="b1-section-title">In your bag</h3>
          <ul className="b1-equip-list">
            {equippable.map(({ index, stack, slot }) => (
              <li key={index} className="b1-equip-row">
                <span className="b1-equip-row__icon">
                  <ItemIcon stack={stack} showLabel={false} />
                </span>
                <span className="b1-equip-row__text">
                  {stackLabel(stack)}
                  <small>{itemDetail(stack.itemId, stack)}</small>
                </span>
                <button
                  type="button"
                  className="btn btn--primary b1-equip-btn"
                  aria-label={`Equip ${stackLabel(stack)} as ${ARMOR_SLOT_LABELS[slot]}`}
                  onClick={() => callOptional(toast, 'Cannot equip that', game().equipArmor, index)}
                >
                  Equip
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="b1-hint">No armor in your bag — craft iron or diamond armor pieces.</p>
      )}
    </div>
  );
}

