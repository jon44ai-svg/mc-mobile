import { useEffect, useState, type ReactNode } from 'react';

import type { ItemStack } from '../../domain/inventory';
import { MAX_SIGN_CHARS, craftingGridFilled, signCharsLeft, type ResolvedPanel } from './batch1-model';
import { BagGrid, SlotButton, type Batch1PanelProps } from './batch1-shared';
import { callOptional } from './game-port';
import { stackLabel } from './inventory-model';
import { ItemIcon } from './ui';

export function CraftingGridPanel({
  hud,
  game,
  toast,
  panel,
}: Batch1PanelProps & { panel: Extract<ResolvedPanel, { kind: 'crafting-table' }> }): ReactNode {
  const grid = panel.craftingGrid;
  const result = panel.craftingResult;
  const [selected, setSelected] = useState<number | null>(null);

  // Selection dies when its stack is used up.
  useEffect(() => {
    if (selected !== null && !hud.inventory[selected]) setSelected(null);
  }, [hud.inventory, selected]);

  const tapCell = (cell: number, stack: ItemStack | null): void => {
    if (selected !== null) {
      callOptional(toast, 'Cannot place that there', game().placeCraftingGrid, cell, selected);
    } else if (stack) {
      callOptional(toast, 'Bag is full', game().clearCraftingGridSlot, cell);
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
            onClick={() => callOptional(toast, 'Cannot craft — bag may be full', game().craftFromGrid)}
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

export function SignEditor({
  game,
  toast,
  panel,
  onClose,
}: Batch1PanelProps & { panel: Extract<ResolvedPanel, { kind: 'sign' }> }): ReactNode {
  const [text, setText] = useState(panel.signText);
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
            if (callOptional(toast, 'Could not save the sign', game().saveSignText, text)) onClose();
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
