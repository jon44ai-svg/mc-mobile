import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';

import type { HudState } from '../../application/ports';
import { RECIPES, itemDef, type ItemDef } from '../../config/items';
import { halfStackCount, type ItemStack } from '../../domain/inventory';
import { ArmorPanel } from './Batch1Panels';
import { countInInventory, visibleRecipeStatuses } from './crafting';
import type { ShellGamePort } from './game-port';
import { capabilitiesForMode } from './mode-capabilities';
import { PALETTE_TABS, itemDetail, paletteItems, stackLabel, stackName, type PaletteTab } from './inventory-model';
import { ItemIcon } from './ui';

/**
 * Inventory sheet: bag grid + pinned hotbar + (creative palette |
 * survival crafting) tabs.
 *
 * Interaction model (touch-first, Minecraft-shaped):
 * - Tap a stack to pick it up, tap a destination to move/merge/swap.
 *   The held bar offers All / Half / One before you place, plus
 *   assign-to-hotbar and cancel. Right-click picks up half directly;
 *   Shift+click quick-assigns to the hotbar.
 * - Drag (pointer events, mouse + touch) does the same in one gesture;
 *   the palette list itself scrolls on touch, so palette drag is
 *   mouse/pen and palette tap-to-pick is the touch path.
 * - Hotbar slots are shortcuts: tap one while holding a stack/item to
 *   assign (an already-assigned item swaps slots), tap a filled slot
 *   with empty hands to pick it up and swap/clear it. Keys 1-9 do the
 *   same while the sheet is open; Esc cancels a pick-up before closing.
 */

type Picked =
  | { readonly kind: 'inventory'; readonly index: number; readonly count: number }
  | { readonly kind: 'hotbar'; readonly index: number }
  | { readonly kind: 'palette'; readonly itemId: string };

type DragSource =
  | { readonly kind: 'inventory'; readonly index: number }
  | { readonly kind: 'hotbar'; readonly index: number }
  | { readonly kind: 'palette'; readonly itemId: string };

export interface InventorySheetProps {
  readonly hud: HudState;
  readonly game: () => ShellGamePort;
  readonly onClose: () => void;
  readonly toast: (message: string, kind: 'info' | 'success' | 'error') => void;
}

/** Arrow-key focus movement inside a slot grid (roving tabindex). */
const gridKeyDown =
  (cols: number, count: number, setFocus: (i: number) => void) =>
  (event: KeyboardEvent<HTMLDivElement>): void => {
    const deltas: Readonly<Record<string, number>> = {
      ArrowRight: 1,
      ArrowLeft: -1,
      ArrowDown: cols,
      ArrowUp: -cols,
    };
    const delta = deltas[event.key];
    if (delta === undefined && event.key !== 'Home' && event.key !== 'End') return;
    const current = Number((event.target as HTMLElement).dataset['index'] ?? 0);
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? count - 1
          : Math.min(count - 1, Math.max(0, current + (delta ?? 0)));
    event.preventDefault();
    setFocus(next);
    event.currentTarget.querySelector<HTMLElement>(`[data-index="${next}"]`)?.focus();
  };

export function InventorySheet({ hud, game, onClose, toast }: InventorySheetProps): ReactNode {
  const capabilities = capabilitiesForMode(hud.mode);
  const creative = capabilities.creativePalette;
  const [tab, setTab] = useState<'bag' | 'second'>('bag');
  const [picked, setPicked] = useState<Picked | null>(null);
  const [inspected, setInspected] = useState<ItemStack | null>(null);
  const [paletteQuery, setPaletteQuery] = useState('');
  const [paletteTab, setPaletteTab] = useState<PaletteTab>('all');
  const [craftQuery, setCraftQuery] = useState('');
  const [craftableOnly, setCraftableOnly] = useState(false);
  const [bagFocus, setBagFocus] = useState(0);
  const [hotFocus, setHotFocus] = useState(0);
  const [dragGhost, setDragGhost] = useState<{ x: number; y: number; stack: ItemStack } | null>(null);
  const dragRef = useRef<{ source: DragSource; stack: ItemStack; x: number; y: number; active: boolean } | null>(null);
  const suppressClickUntil = useRef(0);

  const selectedStack = hud.hotbar[hud.selectedSlot] ?? null;
  const selectedDef = selectedStack ? itemDef(selectedStack.itemId) : undefined;
  const usedSlots = hud.inventory.filter((s) => s !== null && s.count > 0).length;
  const firstEmptyHotbar = hud.hotbar.findIndex((s) => s === null);
  const assignTarget = firstEmptyHotbar >= 0 ? firstEmptyHotbar : hud.selectedSlot;

  const pickedStack: ItemStack | null =
    picked?.kind === 'inventory'
      ? (hud.inventory[picked.index] ?? null)
      : picked?.kind === 'hotbar'
        ? (hud.hotbar[picked.index] ?? null)
        : picked?.kind === 'palette'
          ? { itemId: picked.itemId, count: itemDef(picked.itemId)?.stack ?? 1 }
          : null;

  // A picked stack can vanish under us (craft/eat/damage); drop stale picks.
  useEffect(() => {
    if (picked?.kind === 'inventory' && !hud.inventory[picked.index]) setPicked(null);
    if (picked?.kind === 'hotbar' && !hud.hotbar[picked.index]) setPicked(null);
  }, [hud.inventory, hud.hotbar, picked]);

  const assignToHotbar = (slot: number, itemId: string): void => {
    const existing = hud.hotbar.findIndex((s) => s?.itemId === itemId);
    game().assignHotbar(slot, itemId);
    const name = itemDef(itemId)?.name ?? itemId;
    toast(
      existing >= 0 && existing !== slot
        ? `${name} → hotbar ${slot + 1} (swapped with slot ${existing + 1})`
        : `${name} → hotbar ${slot + 1}`,
      'success',
    );
    setPicked(null);
  };

  const placeOnInventory = (p: Picked, to: number): void => {
    if (p.kind === 'inventory') {
      if (p.index === to) {
        setPicked(null);
        return;
      }
      if (game().moveInventory(p.index, to, p.count)) {
        setPicked(null);
        return;
      }
      const source = hud.inventory[p.index];
      const dest = hud.inventory[to];
      toast(
        dest && source && dest.itemId !== source.itemId && p.count < source.count
          ? 'A split stack can only go to an empty slot or the same item'
          : 'That stack is full',
        'error',
      );
      return;
    }
    if (p.kind === 'palette') {
      if (game().giveCreative(p.itemId, to)) {
        toast(`+${itemDef(p.itemId)?.stack ?? 1} ${itemDef(p.itemId)?.name ?? p.itemId}`, 'success');
        setPicked(null); // one-shot pick, same as bag stacks
      } else {
        toast('Choose an empty slot or the same item', 'error');
      }
      return;
    }
    toast('Tap another hotbar slot to swap, or Clear in the bar above', 'info');
  };

  const placeOnHotbar = (p: Picked, to: number): void => {
    if (p.kind === 'inventory') {
      const source = hud.inventory[p.index];
      if (source) assignToHotbar(to, source.itemId);
      return;
    }
    if (p.kind === 'palette') {
      assignToHotbar(to, p.itemId);
      return;
    }
    if (p.index === to) {
      setPicked(null);
      return;
    }
    game().swapHotbar(p.index, to);
    setPicked(null);
  };

  const clickSuppressed = (): boolean => Date.now() < suppressClickUntil.current;

  const tapInventory = (index: number, shiftKey: boolean): void => {
    if (clickSuppressed()) return;
    if (picked) {
      placeOnInventory(picked, index);
      return;
    }
    const stack = hud.inventory[index];
    if (!stack) return;
    if (shiftKey) {
      assignToHotbar(assignTarget, stack.itemId);
      return;
    }
    setPicked({ kind: 'inventory', index, count: stack.count });
  };

  const tapHotbar = (index: number): void => {
    if (clickSuppressed()) return;
    setHotFocus(index);
    if (picked) {
      placeOnHotbar(picked, index);
      return;
    }
    if (hud.hotbar[index]) setPicked({ kind: 'hotbar', index });
    else game().selectSlot(index);
  };

  const tapPalette = (def: ItemDef): void => {
    if (clickSuppressed()) return;
    if (picked?.kind === 'palette' && picked.itemId === def.id) setPicked(null);
    else setPicked({ kind: 'palette', itemId: def.id });
  };

  // Keys 1-9 while open: assign/swap the pick-up, else select the slot.
  // Esc cancels a pick-up first (capture phase beats the shell's close).
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent): void => {
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
      if (event.code === 'Escape' && picked) {
        event.preventDefault();
        event.stopPropagation();
        setPicked(null);
        return;
      }
      const digit = /^(?:Digit|Numpad)([1-9])$/.exec(event.code);
      if (!digit) return;
      const slot = Number(digit[1]) - 1;
      if (picked) placeOnHotbar(picked, slot);
      else game().selectSlot(slot);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  const pickedFromSource = (source: DragSource): Picked | null => {
    if (source.kind === 'inventory') {
      const stack = hud.inventory[source.index];
      return stack ? { kind: 'inventory', index: source.index, count: stack.count } : null;
    }
    if (source.kind === 'hotbar') return hud.hotbar[source.index] ? { kind: 'hotbar', index: source.index } : null;
    return { kind: 'palette', itemId: source.itemId };
  };

  const dragHandlers = (source: DragSource, stack: ItemStack | null) => ({
    onPointerDown: (event: PointerEvent<HTMLButtonElement>): void => {
      if (!stack || (event.pointerType === 'mouse' && event.button !== 0)) return;
      // Capture so move/up keep firing here even over the drop target
      // (mouse has no implicit capture; touch does).
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // Pointer already gone; tap-to-move still works.
      }
      dragRef.current = { source, stack, x: event.clientX, y: event.clientY, active: false };
    },
    onPointerMove: (event: PointerEvent<HTMLButtonElement>): void => {
      const drag = dragRef.current;
      if (!drag) return;
      if (!drag.active && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 10) return;
      if (!drag.active) {
        drag.active = true;
        const p = pickedFromSource(drag.source);
        if (p) setPicked(p);
      }
      setDragGhost({ x: event.clientX, y: event.clientY, stack: drag.stack });
    },
    onPointerUp: (event: PointerEvent<HTMLButtonElement>): void => {
      const drag = dragRef.current;
      dragRef.current = null;
      setDragGhost(null);
      if (!drag?.active) return;
      suppressClickUntil.current = Date.now() + 350;
      const p = pickedFromSource(drag.source);
      if (!p) return;
      const el = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-drop]');
      const drop = el?.dataset['drop'];
      if (!drop) return; // dropped outside: stay picked up, tap a destination
      const [kind, raw] = drop.split(':');
      const index = Number(raw);
      if (kind === 'inv' && Number.isInteger(index)) placeOnInventory(p, index);
      else if (kind === 'hot' && Number.isInteger(index)) placeOnHotbar(p, index);
    },
    onPointerCancel: (): void => {
      dragRef.current = null;
      setDragGhost(null);
    },
  });

  const heldBar = (): ReactNode => {
    if (picked && pickedStack) {
      const name = stackName(pickedStack);
      return (
        <div className="inv-held inv-held--active">
          <span className="inv-held__icon">
            <ItemIcon stack={pickedStack} showLabel={false} />
          </span>
          <span className="inv-held__text">
            <strong>
              {picked.kind === 'inventory'
                ? `Moving ${picked.count} × ${name}`
                : picked.kind === 'hotbar'
                  ? `Hotbar ${picked.index + 1}: ${name}`
                  : name}
            </strong>
            <small>
              {picked.kind === 'inventory'
                ? 'Tap a bag slot to move/merge/swap, or a hotbar slot to assign'
                : picked.kind === 'hotbar'
                  ? 'Tap another hotbar slot to swap'
                  : 'Tap a hotbar slot to assign, or a bag slot for a full stack'}
            </small>
          </span>
          <span className="inv-held__actions">
            {picked.kind === 'inventory' && pickedStack.count > 1 ? (
              <>
                {(
                  [
                    ['All', pickedStack.count],
                    ['Half', halfStackCount(pickedStack.count)],
                    ['One', 1],
                  ] as const
                ).map(([label, count]) => (
                  <button
                    key={label}
                    type="button"
                    className="btn btn--small"
                    aria-pressed={picked.count === count}
                    onClick={() => setPicked({ ...picked, count })}
                  >
                    {label}
                  </button>
                ))}
              </>
            ) : null}
            {picked.kind === 'inventory' || picked.kind === 'palette' ? (
              <button
                type="button"
                className="btn btn--small"
                onClick={() => assignToHotbar(assignTarget, pickedStack.itemId)}
              >
                Hotbar {assignTarget + 1}
              </button>
            ) : null}
            {picked.kind === 'palette' ? (
              <button
                type="button"
                className="btn btn--small"
                onClick={() => {
                  if (game().giveCreative(picked.itemId, null)) {
                    toast(`+${name} stack in bag`, 'success');
                    setPicked(null);
                  } else toast('Bag is full', 'error');
                }}
              >
                Give stack
              </button>
            ) : null}
            {picked.kind === 'hotbar' ? (
              <button
                type="button"
                className="btn btn--small"
                onClick={() => {
                  game().clearHotbar(picked.index);
                  setPicked(null);
                }}
              >
                Clear slot
              </button>
            ) : null}
            <button
              type="button"
              className="btn btn--small"
              aria-label="Cancel pick-up"
              onClick={() => setPicked(null)}
            >
              ✕
            </button>
          </span>
        </div>
      );
    }
    return (
      <div className="inv-held">
        <span className="inv-held__text">
          {(inspected ?? selectedStack) ? (
            <>
              <strong>{stackLabel(inspected ?? selectedStack)}</strong>
              <small>
                {itemDetail((inspected ?? selectedStack)?.itemId ?? '', inspected ?? selectedStack)}
                {inspected ? '' : ' · selected'}
              </small>
            </>
          ) : (
            <>
              <strong>{creative ? 'Creative inventory' : 'Your bag'}</strong>
              <small>
                Tap a stack to pick it up, tap again to place it. Drag works too
                {creative ? '; All items has everything in the game.' : '.'}
              </small>
            </>
          )}
        </span>
      </div>
    );
  };

  const bagTab = (): ReactNode => (
    <>
      {hud.armor ? (
        <>
          <h3 className="b1-section-title">Armor</h3>
          <ArmorPanel hud={hud} game={game} toast={toast} />
        </>
      ) : null}
      <div className="inv-toolbar">
        <span>
          {usedSlots}/{hud.inventory.length} slots used
        </span>
        <button
          type="button"
          className="btn btn--small"
          onClick={() => {
            game().tidyInventory();
            toast('Bag tidied: stacks merged', 'success');
          }}
        >
          Tidy / merge stacks
        </button>
      </div>
      <div
        className="inventory-grid"
        role="group"
        aria-label="Bag slots"
        onKeyDown={gridKeyDown(9, hud.inventory.length, setBagFocus)}
      >
        {hud.inventory.map((stack, index) => {
          const isPicked = picked?.kind === 'inventory' && picked.index === index;
          return (
            <button
              key={index}
              type="button"
              data-drop={`inv:${index}`}
              data-index={index}
              tabIndex={index === bagFocus ? 0 : -1}
              className={`inventory-grid__slot${stack ? '' : ' inventory-grid__slot--empty'}${isPicked ? ' inv-slot--picked' : ''}`}
              aria-label={`Bag slot ${index + 1}: ${stackLabel(stack)}${isPicked ? ', picked up' : ''}`}
              aria-pressed={isPicked}
              title={stack ? `${stackLabel(stack)} — ${itemDetail(stack.itemId, stack)}` : 'Empty slot'}
              onFocus={() => {
                setBagFocus(index);
                setInspected(stack);
              }}
              onMouseEnter={() => setInspected(stack)}
              onClick={(event) => tapInventory(index, event.shiftKey)}
              onContextMenu={(event) => {
                event.preventDefault();
                if (stack && !picked) {
                  setPicked({ kind: 'inventory', index, count: halfStackCount(stack.count) });
                }
              }}
              {...dragHandlers({ kind: 'inventory', index }, stack)}
            >
              <ItemIcon stack={stack} showLabel={false} />
            </button>
          );
        })}
      </div>
      {usedSlots === 0 ? (
        <p className="inv-empty">
          {creative
            ? 'Bag is empty — open All items and tap anything to assign it to the hotbar or take a stack.'
            : 'Bag is empty — break blocks and pick up drops, then craft from the Crafting tab.'}
        </p>
      ) : null}
      <p className="inv-note">
        Hotbar slots are shortcuts: counts come from your bag{creative ? ' (unlimited in creative)' : ''}. Assigning an
        item that is already in the hotbar swaps the two slots. Keys 1–9 assign/select while this is open.
      </p>
    </>
  );

  const paletteTabContent = (): ReactNode => {
    const items = paletteItems(paletteQuery, paletteTab);
    return (
      <>
        <div className="inv-search-row">
          <label className="visually-hidden" htmlFor="palette-search">
            Search items
          </label>
          <input
            id="palette-search"
            className="inv-search"
            type="search"
            placeholder="Search items… (e.g. pickaxe)"
            value={paletteQuery}
            onChange={(event) => setPaletteQuery(event.target.value)}
          />
        </div>
        <div className="inv-chips" role="group" aria-label="Item categories">
          {PALETTE_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              className="btn btn--small inv-chip"
              aria-pressed={paletteTab === t.id}
              onClick={() => setPaletteTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        {items.length === 0 ? (
          <p className="inv-empty">No items match “{paletteQuery}”.</p>
        ) : (
          <div className="palette-grid" role="group" aria-label="All items">
            {items.map((def) => {
              const owned = countInInventory(hud.inventory, def.id);
              const inHotbar = hud.hotbar.some((s) => s?.itemId === def.id);
              const isPicked = picked?.kind === 'palette' && picked.itemId === def.id;
              return (
                <button
                  key={def.id}
                  type="button"
                  className={`palette-grid__item${isPicked ? ' inv-slot--picked' : ''}`}
                  aria-label={`Pick up ${def.name}. ${itemDetail(def.id)}${owned > 0 ? `. ${owned} in bag` : ''}${inHotbar ? '. In hotbar' : ''}`}
                  aria-pressed={isPicked}
                  title={`${def.name} — ${itemDetail(def.id)}`}
                  onFocus={() => setInspected({ itemId: def.id, count: Math.max(1, owned) })}
                  onMouseEnter={() => setInspected({ itemId: def.id, count: Math.max(1, owned) })}
                  onClick={() => tapPalette(def)}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    if (game().giveCreative(def.id, null)) toast(`+${def.name} stack in bag`, 'success');
                    else toast('Bag is full', 'error');
                  }}
                  {...dragHandlers({ kind: 'palette', itemId: def.id }, { itemId: def.id, count: def.stack })}
                >
                  <ItemIcon stack={{ itemId: def.id, count: owned }} showCount={owned > 0} />
                  {inHotbar ? (
                    <span className="palette-grid__marker" aria-hidden="true">
                      ★
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        )}
      </>
    );
  };

  const craftingTab = (): ReactNode => {
    const statuses = visibleRecipeStatuses(RECIPES, hud.inventory, capabilities, craftQuery, craftableOnly);
    return (
      <>
        <div className="inv-search-row">
          <label className="visually-hidden" htmlFor="craft-search">
            Search recipes
          </label>
          <input
            id="craft-search"
            className="inv-search"
            type="search"
            placeholder="Search recipes… (e.g. torch)"
            value={craftQuery}
            onChange={(event) => setCraftQuery(event.target.value)}
          />
          <label className="inv-check">
            <input
              type="checkbox"
              checked={craftableOnly}
              onChange={(event) => setCraftableOnly(event.target.checked)}
            />
            Can craft only
          </label>
        </div>
        {statuses.length === 0 ? (
          <p className="inv-empty">
            {craftableOnly ? 'Nothing craftable yet — gather more materials.' : `No recipes match “${craftQuery}”.`}
          </p>
        ) : (
          <ul className="recipe-list">
            {statuses.map((status) => (
              <li key={status.recipe.id} className={`recipe${status.canCraft ? ' recipe--ready' : ''}`}>
                <span className="recipe__output">
                  <span className="item-icon__swatch" style={{ background: status.outputUi }} aria-hidden="true" />
                  <span>
                    {status.outputName} ×{status.recipe.count}
                    <small className="recipe__ingredients">
                      {status.ingredients.map((i) => (
                        <span key={i.itemId} className={i.missing > 0 ? 'recipe__missing' : undefined}>
                          {i.name} {i.have}/{i.need}
                          {i.missing > 0 ? ` (need ${i.missing} more)` : ''}
                        </span>
                      ))}
                    </small>
                    <small className={status.canCraft ? 'recipe__ready-text' : 'recipe__blocked'}>
                      {status.canCraft
                        ? `Can craft ×${status.maxCrafts} (${status.maxCrafts * status.recipe.count} total)`
                        : status.blockedText}
                    </small>
                  </span>
                </span>
                <span className="recipe__actions">
                  <button
                    type="button"
                    className="btn btn--primary btn--small"
                    disabled={!status.canCraft}
                    aria-label={`Craft ${status.outputName}`}
                    onClick={() => {
                      if (!game().craft(status.recipe.id)) toast(status.blockedText ?? 'Cannot craft yet', 'error');
                    }}
                  >
                    Craft
                  </button>
                  {status.maxCrafts > 1 ? (
                    <button
                      type="button"
                      className="btn btn--small"
                      aria-label={`Craft maximum ${status.outputName}, ${status.maxCrafts} times`}
                      onClick={() => {
                        const done = game().craftMany(status.recipe.id, status.maxCrafts);
                        if (done === 0) toast(status.blockedText ?? 'Cannot craft yet', 'error');
                      }}
                    >
                      Max ×{status.maxCrafts}
                    </button>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        )}
      </>
    );
  };

  return (
    <div className="overlay overlay--sheet" role="dialog" aria-modal="true" aria-label="Inventory and crafting">
      <div className="panel panel--sheet inv-sheet">
        <div className="sheet__header">
          <h2>Inventory</h2>
          {selectedDef && selectedDef.food > 0 ? (
            <button
              type="button"
              className="btn"
              onClick={() => {
                if (game().eatSelected()) toast(`Ate ${selectedDef.name}`, 'success');
                else toast(`No ${selectedDef.name} left`, 'error');
              }}
            >
              Eat {selectedDef.name}
            </button>
          ) : null}
          <button type="button" className="btn btn--primary" onClick={onClose}>
            Done
          </button>
        </div>

        <div aria-live="polite">{heldBar()}</div>

        <div
          className="hotbar hotbar--assign"
          role="toolbar"
          aria-label="Hotbar slots"
          onKeyDown={gridKeyDown(9, hud.hotbar.length, setHotFocus)}
        >
          {hud.hotbar.map((stack, index) => {
            const isPicked = picked?.kind === 'hotbar' && picked.index === index;
            return (
              <button
                key={index}
                type="button"
                data-drop={`hot:${index}`}
                data-index={index}
                tabIndex={index === hotFocus ? 0 : -1}
                className={`hotbar__slot${index === hud.selectedSlot ? ' hotbar__slot--selected' : ''}${isPicked ? ' inv-slot--picked' : ''}`}
                aria-label={`Hotbar slot ${index + 1}: ${stackLabel(stack)}${index === hud.selectedSlot ? ', selected' : ''}${isPicked ? ', picked up' : ''}`}
                aria-pressed={isPicked}
                title={stack ? `${stackLabel(stack)} — ${itemDetail(stack.itemId, stack)}` : 'Empty hotbar slot'}
                onFocus={() => {
                  setHotFocus(index);
                  setInspected(stack);
                }}
                onMouseEnter={() => setInspected(stack)}
                onClick={() => tapHotbar(index)}
                {...dragHandlers({ kind: 'hotbar', index }, stack)}
              >
                <span className="hotbar__key" aria-hidden="true">
                  {index + 1}
                </span>
                <ItemIcon stack={stack} />
              </button>
            );
          })}
        </div>

        <div className="inv-tabs" role="tablist" aria-label="Inventory sections">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'bag'}
            className="btn inv-tab"
            onClick={() => setTab('bag')}
          >
            Bag
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'second'}
            className="btn inv-tab"
            onClick={() => setTab('second')}
          >
            {creative ? 'All items' : 'Crafting'}
          </button>
        </div>

        <div className="inv-content" role="tabpanel">
          {tab === 'bag' ? bagTab() : creative ? paletteTabContent() : craftingTab()}
        </div>

        {dragGhost ? (
          <span className="inv-drag-ghost" style={{ left: dragGhost.x, top: dragGhost.y }} aria-hidden="true">
            <ItemIcon stack={dragGhost.stack} showLabel={false} />
          </span>
        ) : null}
      </div>
    </div>
  );
}
