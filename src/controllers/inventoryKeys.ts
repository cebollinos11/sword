/**
 * The Local Controller's inventory keys (docs/plans/dungeon.md, "Loot and the inventory"), as a pure function. Number keys equip (1 to 3 the
 * Weapons in slots 0 to 2, 4 to 9 the Relics in slots 0 to 5: `dungeon.inventory` sizes 3 and 6; 0 the equipped Throwable, which it takes off), Shift and a number key only selects the item
 * (a Weapon equipped is the wielded one, which cannot be dropped, so a carried Weapon is dropped by selecting it this way), X drops the item last
 * selected, I opens the inventory screen (render only, `src/game.ts`), whose clicks and taps ask the same (`inventoryClick`), and whose Use control is
 * the only way to use a Consumable (no key does: a number key on a Consumable's slot asks an `equip` the Simulation refuses). None clashes with the movement, combat or Ctrl keys, and the Escape of the menu.
 * The Simulation refuses `equip` and `drop` mid-Action, in the air or fallen, so a press then does nothing (and the selection stays).
 */
import type { InventoryRef } from '../sim';

/** The keys that equip (or, with Shift, select), by `KeyboardEvent.code`. */
export const EQUIP_KEYS: Readonly<Record<string, InventoryRef>> = Object.freeze({
  Digit1: { kind: 'weapon', slot: 0 },
  Digit2: { kind: 'weapon', slot: 1 },
  Digit3: { kind: 'weapon', slot: 2 },
  Digit4: { kind: 'relic', slot: 0 },
  Digit5: { kind: 'relic', slot: 1 },
  Digit6: { kind: 'relic', slot: 2 },
  Digit7: { kind: 'relic', slot: 3 },
  Digit8: { kind: 'relic', slot: 4 },
  Digit9: { kind: 'relic', slot: 5 },
  // The equipped Throwable (docs/plans/throwables.md, Stage 5): 0 takes it off, back to the Throwing Daggers; Shift+0 then X drops it.
  Digit0: { kind: 'throwable', slot: 0 },
});

/** The key that drops the selected item. */
export const DROP_KEY = 'KeyX';

/** The key that opens or closes the inventory screen. */
export const INVENTORY_LIST_KEY = 'KeyI';

/** What a key press asks of the inventory: the Intent field it fills and the item selected afterwards (null: none). */
export interface InventoryKey {
  readonly equip?: InventoryRef;
  readonly drop?: InventoryRef;
  readonly use?: InventoryRef;
  readonly selected: InventoryRef | null;
}

/**
 * What pressing `code` does with `selected` (the item a number key picked last, or null): a number key equips its slot and selects it, or with
 * `shift` only selects it; the drop key drops the selected one, and with none selected does nothing; the selection ends with the drop (later slots
 * close up). Null for any other key.
 */
export function inventoryKey(code: string, selected: InventoryRef | null, shift = false): InventoryKey | null {
  const ref = EQUIP_KEYS[code];
  if (ref) return shift ? { selected: ref } : { equip: ref, selected: ref };
  if (code === DROP_KEY) return selected ? { drop: selected, selected: null } : { selected };
  return null;
}

/** What a click or tap on an inventory screen asks of an item. */
export type InventoryClickAction = 'equip' | 'drop' | 'use';

/**
 * What clicking `ref`'s equip, drop or use control asks: what its number key, or the drop key with it selected, would; a use (a Consumable's, which
 * leaves its slot) selects nothing.
 */
export function inventoryClick(ref: InventoryRef, action: InventoryClickAction): InventoryKey {
  if (action === 'equip') return { equip: ref, selected: ref };
  return action === 'drop' ? { drop: ref, selected: null } : { use: ref, selected: null };
}
