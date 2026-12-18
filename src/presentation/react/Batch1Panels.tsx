import { useEffect, useState, type ReactNode } from 'react';

import {
  ARMOR_SLOTS,
  type ArmorSlot,
  type GamePort,
  type HudState,
  type OpenPanelState,
} from '../../application/ports';
import type { ItemStack } from '../../domain/inventory';
import {
  ARMOR_SLOT_LABELS,
  MAX_SIGN_CHARS,
  craftingGridFilled,
  equippableArmor,
  furnaceBurn01,
  furnaceProgress01,
  furnaceStatusText,
  hudArmorPoints,
  percent01,
  resolvePanel,
  signCharsLeft,
} from './batch1-model';
import { itemDetail, stackLabel } from './inventory-model';
import { ItemIcon } from './ui';

/**
 * Batch 1 panels: chest, furnace, 3x3 crafting table, sign editor and
 * armor. Rendered by GameScreen when hud.panel is set (game-owned
 * state); every action goes through the optional GamePort methods and
 * degrades to a toast until coordinator wiring lands. Tap-to-transfer
 * throughout (touch-first): tap a stack, it moves to the other side.
 * Slots reuse the inventory sheet's classes/styles, sized >=44px.
 */

export interface Batch1PanelProps {
  readonly hud: HudState;
  readonly game: () => GamePort | null;
  readonly onClose: () => void;
  readonly toast: (message: string, kind: 'info' | 'success' | 'error') => void;
}

type Toast = Batch1PanelProps['toast'];

/** Call an optional port method; toast instead of crashing pre-wiring. */
function callPort(toast: Toast, refused: string, fn: () => boolean | undefined): boolean {
  const result = fn();
  if (result === undefined) {
    toast('Not available yet', 'info');
    return false;
  }
  if (!result) {
    toast(refused, 'error');
    return false;
  }
  return true;
}

function SlotButton({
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
function BagGrid({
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

function ChestPanel({ hud, game, toast, panel }: Batch1PanelProps & { panel: OpenPanelState }): ReactNode {
  const slots = panel.chestSlots ?? [];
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
              if (stack) callPort(toast, 'Bag is full', () => game()?.quickTransferChest?.('chest', index));
            }}
          />
        ))}
      </div>
      <BagGrid
        hud={hud}
        label="Your bag — tap to store"
        onTap={(index, stack) => {
          if (stack) callPort(toast, 'Chest is full', () => game()?.quickTransferChest?.('inventory', index));
        }}
      />
    </>
  );
}

function FurnacePanel({ hud, game, toast, panel }: Batch1PanelProps & { panel: OpenPanelState }): ReactNode {
  const furnace = panel.furnace;
  if (!furnace) return <p className="b1-hint">Furnace unavailable.</p>;
  const progress = percent01(furnaceProgress01(furnace));
  const burn = percent01(furnaceBurn01(furnace));
  const take = (slot: 'input' | 'fuel' | 'output', stack: ItemStack | null): void => {
    if (stack) callPort(toast, 'Bag is full', () => game()?.furnaceQuickMove?.(slot));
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
            callPort(toast, 'That cannot be smelted or burned, or the slot is full', () =>
              game()?.furnaceQuickMove?.('inventory', index),
            );
          }
        }}
      />
    </>
  );
}

function CraftingGridPanel({ hud, game, toast, panel }: Batch1PanelProps & { panel: OpenPanelState }): ReactNode {
  const grid = panel.craftingGrid ?? [];
  const result = panel.craftingResult ?? null;
  const [selected, setSelected] = useState<number | null>(null);

  // Selection dies when its stack is used up.
  useEffect(() => {
    if (selected !== null && !hud.inventory[selected]) setSelected(null);
  }, [hud.inventory, selected]);

  const tapCell = (cell: number, stack: ItemStack | null): void => {
    if (selected !== null) {
      callPort(toast, 'Cannot place that there', () => game()?.placeCraftingGrid?.(cell, selected));
    } else if (stack) {
      callPort(toast, 'Bag is full', () => game()?.clearCraftingGridSlot?.(cell));
    }
  };

  return (
    <>
      <p className="b1-hint">
        Tap a bag stack, then tap grid cells to place one item in each. Tap a filled cell with nothing selected to take
        it back. {craftingGridFilled(grid)}/9 cells filled.
      </p>
      <div className="b1-crafting">
        <div className="b1-crafting__grid" role="group" aria-label="Crafting grid, 3 by 3">
          {grid.map((stack, cell) => (
            <SlotButton
              key={cell}
              stack={stack}
              label={`Grid row ${Math.floor(cell / 3) + 1} column ${(cell % 3) + 1}: ${stackLabel(stack)}`}
              onTap={() => tapCell(cell, stack)}
            />
          ))}
        </div>
        <span className="b1-furnace__arrow" aria-hidden="true">
          →
        </span>
        <div className="b1-furnace__col">
          <div className="b1-result" role="img" aria-label={`Crafting result: ${stackLabel(result)}`}>
            <ItemIcon stack={result} showLabel={false} />
          </div>
          <span className="b1-furnace__label">{result ? stackLabel(result) : 'No recipe'}</span>
          <button
            type="button"
            className="btn btn--primary b1-craft-btn"
            disabled={!result}
            aria-label={result ? `Craft ${stackLabel(result)}` : 'Craft (no matching recipe)'}
            onClick={() => callPort(toast, 'Cannot craft — bag may be full', () => game()?.craftFromGrid?.())}
          >
            Craft
          </button>
        </div>
      </div>
      <BagGrid
        hud={hud}
        label="Your bag — tap to select an ingredient"
        selectedIndex={selected}
        onTap={(index, stack) => setSelected(stack && selected !== index ? index : null)}
      />
    </>
  );
}

function SignEditor({ game, toast, panel, onClose }: Batch1PanelProps & { panel: OpenPanelState }): ReactNode {
  const [text, setText] = useState(panel.signText ?? '');
  return (
    <>
      <label className="b1-sign-label" htmlFor="b1-sign-text">
        Sign text
      </label>
      <textarea
        id="b1-sign-text"
        className="b1-sign-text"
        value={text}
        maxLength={MAX_SIGN_CHARS}
        rows={4}
        autoFocus
        placeholder="Write something…"
        onChange={(event) => setText(event.target.value.slice(0, MAX_SIGN_CHARS))}
      />
      <p className="b1-hint">{signCharsLeft(text)} characters left</p>
      <div className="button-row">
        <button
          type="button"
          className="btn btn--primary btn--large"
          onClick={() => {
            if (callPort(toast, 'Could not save the sign', () => game()?.saveSignText?.(text))) onClose();
          }}
        >
          Save sign
        </button>
        <button type="button" className="btn btn--large" onClick={onClose}>
          Cancel
        </button>
      </div>
    </>
  );
}

/** Armor slots + equip list; also embedded in the inventory sheet. */
export function ArmorPanel({
  hud,
  game,
  toast,
}: {
  hud: HudState;
  game: () => GamePort | null;
  toast: Toast;
}): ReactNode {
  const points = hudArmorPoints(hud);
  const equippable = equippableArmor(hud.inventory);
  const unequip = (slot: ArmorSlot, stack: ItemStack | null): void => {
    if (stack) callPort(toast, 'Bag is full', () => game()?.unequipArmor?.(slot));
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
                  onClick={() => callPort(toast, 'Cannot equip that', () => game()?.equipArmor?.(index))}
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

const PANEL_TITLES: Readonly<Record<OpenPanelState['kind'], string>> = {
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
