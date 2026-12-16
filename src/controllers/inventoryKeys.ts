/**
 * The Local Controller's inventory keys (docs/plans/delver.md, "The inventory"), as a pure function: 1 and 2 wield the Weapon in the main and the
 * secondary Weapon slot, 3, 4 and 5 use the Consumable in belt slots 0, 1 and 2, and I opens the inventory screen (render only, `src/game.ts`), where items are
 * dragged between slots (Intent `place`) and a Consumable is used by a right-click (Intent `use`). None clashes with the movement, combat or Ctrl keys, and the Escape of the menu. The Simulation refuses a
 * wield mid-Action, in the air or fallen, so a press then does nothing.
 */
import type { InventoryRef } from '../sim';

/** The keys that wield a Weapon slot, by `KeyboardEvent.code`. */
export const WIELD_KEYS: Readonly<Record<string, number>> = Object.freeze({ Digit1: 0, Digit2: 1 });

/** The keys that use a belt slot's Consumable, by `KeyboardEvent.code`. */
export const BELT_KEYS: Readonly<Record<string, number>> = Object.freeze({ Digit3: 0, Digit4: 1, Digit5: 2 });

/** The key that opens or closes the inventory screen. */
export const INVENTORY_LIST_KEY = 'KeyI';

/** What a key press asks of the inventory: the Intent field it fills. */
export interface InventoryKey {
  readonly wield?: number;
  readonly use?: InventoryRef;
}

/** What pressing `code` does: wield a Weapon slot or use a belt slot. Null for any other key. */
export function inventoryKey(code: string): InventoryKey | null {
  const wield = WIELD_KEYS[code];
  if (wield !== undefined) return { wield };
  const use = BELT_KEYS[code];
  return use === undefined ? null : { use: { kind: 'belt', slot: use } };
}
