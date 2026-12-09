/**
 * A Player's inventory in a Run (docs/plans/dungeon.md): the Items (Weapons and Relics) its Fighter holds, equipped or carried, and the Consumables it
 * carries in Relic slots (docs/plans/delver.md, Stage 10; never equipped, used once by the Intent's `use`). It changes only through the Intent's
 * `equip`, `drop` and `use`, and `equip` and `drop` in a fight too, but only while its Fighter is Idle on the ground (`stepMatch` asks
 * `canChangeInventory`), so a Weapon swap is never mid-Action. Everything here is pure.
 */
import { RELIC_COUNTS, RELIC_GOOD_LOW, RELIC_MULTIPLIERS, THROWING_DAGGERS, throwableTuning, weaponByName, type Rarity, type RelicEffect, type RelicEffects, type RelicSight, type TuningData } from '../tuning';
import { inDuel } from './duel';
import type { InventoryRef } from './intent';
import { daggerCapacity, foldMods, scaleEffects, setMods, type Mods } from './mods';
import { withPose } from './pose';
import type { FighterState } from './state';

/** One thing held or lying on a Floor (docs/plans/loot-rarity.md): the Tuning Data name of a Weapon, Relic, Consumable or Throwable, and its Rarity. */
export interface Item {
  readonly name: string;
  readonly rarity: Rarity;
}

/** The Common Item named `name`: every drop is Common until Rarity is rolled. */
export const commonItem = (name: string): Item => ({ name, rarity: 'Common' });

/**
 * What a Fighter holds. `weapons` and `relics` are Items (`relics` holds Consumables too: they take Relic slots, always Common), in the order they were picked up; `weapon` indexes the
 * Weapon it wields (always a valid index: it keeps at least that one) and `equipped` the Relics whose effects it has (ascending,
 * distinct, so the fold of Mods has one order on every peer). Sizes come from `dungeon.inventory`.
 */
export interface Inventory {
  readonly weapons: readonly Item[];
  readonly relics: readonly Item[];
  readonly weapon: number;
  readonly equipped: readonly number[];
  /**
   * The Throwable equipped (docs/plans/throwables.md, Stage 5): a Throwing Spear or a Fuma Shuriken, as an Item whose Rarity scales its damage.
   * Absent: the Throwing Daggers, which are never an Item, so an inventory without one hashes as it always did. A Throwable not equipped is
   * carried in a Relic slot (`relics`), and equipping it swaps it with this one.
   */
  readonly throwable?: Item;
  /**
   * The rank bought of each Upgrade (docs/plans/delver-xp.md), in `upgrades.upgrades` file order; absent while nothing is bought, so an inventory with no
   * Upgrades hashes as it always did. A rank never falls: there is no refund.
   */
  readonly upgrades?: readonly number[];
}

/** The rank `inv` holds of Upgrade `k` (0 when none is bought). */
export const upgradeRank = (inv: Pick<Inventory, 'upgrades'>, k: number): number => inv.upgrades?.[k] ?? 0;

/** The XP `inv`'s Upgrades cost: the sum of the costs of every rank held. A Player's balance is the Run's XP less this. */
export function xpSpent(tuning: Pick<TuningData, 'upgrades'>, inv: Pick<Inventory, 'upgrades'>): number {
  let spent = 0;
  tuning.upgrades.upgrades.forEach((u, k) => {
    for (let r = 0; r < upgradeRank(inv, k); r++) spent += u.costs[r] ?? 0;
  });
  return spent;
}

/** The inventory's slot sizes: `dungeon.inventory` with each `slot` Upgrade's ranks added (`perRank` slots a rank). Every equip, pickup and the inventory screen read this. */
export function slotSizes(tuning: Pick<TuningData, 'dungeon' | 'upgrades'>, inv: Pick<Inventory, 'upgrades'>): TuningData['dungeon']['inventory'] {
  const base = tuning.dungeon.inventory;
  if (!inv.upgrades) return base;
  const sizes = { ...base };
  tuning.upgrades.upgrades.forEach((u, k) => {
    if (u.slot) sizes[u.slot] += u.perRank * upgradeRank(inv, k);
  });
  return sizes;
}

/**
 * The effects of `inv`'s `effect` Upgrades (docs/plans/delver-xp.md, How it works 3), Upgrade `k` at rank n: a factor good above 1 is `1 + perRank × n`; one good
 * below 1 (`RELIC_GOOD_LOW`) is `1 - perRank` multiplied n times, by a loop so every peer gets the same bits; a share or a count is `perRank × n`. Rank 0 adds nothing.
 */
export function upgradeEffects(tuning: Pick<TuningData, 'upgrades'>, inv: Pick<Inventory, 'upgrades'>): RelicEffects {
  const out: Partial<Record<RelicEffect, number>> = {};
  tuning.upgrades.upgrades.forEach((u, k) => {
    const n = upgradeRank(inv, k);
    if (!u.effect || n === 0) return;
    let v: number;
    if ((RELIC_GOOD_LOW as readonly string[]).includes(u.effect)) {
      v = 1;
      for (let r = 0; r < n; r++) v *= 1 - u.perRank;
    } else if ((RELIC_MULTIPLIERS as readonly string[]).includes(u.effect)) v = 1 + u.perRank * n;
    else v = (RELIC_COUNTS as readonly string[]).includes(u.effect) ? Math.round(u.perRank * n) : u.perRank * n;
    // Two Upgrades of one effect fold as one: multipliers multiply, additions add.
    const had = out[u.effect];
    out[u.effect] = had === undefined ? v : (RELIC_MULTIPLIERS as readonly string[]).includes(u.effect) ? had * v : had + v;
  });
  return out;
}

/** The inventory of a Player's Fighter at the Run's start: the Weapon the Lineup chose, wielded, and nothing else. */
export const startingInventory = (weapon: string): Inventory => ({ weapons: [commonItem(weapon)], relics: [], weapon: 0, equipped: [] });

/**
 * `inv` holding `relics` (Relics, Consumables or Throwables carried, by name, held Common), the first `equippedRelics` Relics of them equipped. Throws on a name Tuning Data lacks or more than
 * `dungeon.inventory.relics`.
 */
export function withStartingRelics(inv: Inventory, relics: readonly string[], tuning: Pick<TuningData, 'relics' | 'consumables' | 'dungeon' | 'throwables'>): Inventory {
  const sizes = tuning.dungeon.inventory;
  if (relics.length > sizes.relics) throw new RangeError(`A Fighter carries at most ${sizes.relics} Relics, got ${relics.length}`);
  for (const name of relics)
    if (!tuning.relics.some((r) => r.name === name) && !isConsumable(tuning, name) && !isThrowableItem(tuning, name))
      throw new RangeError(`Unknown Relic "${name}" (have: ${[...tuning.relics, ...tuning.consumables].map((r) => r.name).concat(Object.keys(tuning.throwables)).join(', ')})`);
  const equipped = relics.flatMap((name, k) => (slotKind(tuning, name) === 'relic' ? [k] : [])).slice(0, sizes.equippedRelics);
  return { ...inv, relics: relics.map(commonItem), equipped };
}

/** The Consumable of Tuning Data named `name`, or undefined when it names none (a Relic, say). */
export const consumableOf = (tuning: Pick<TuningData, 'consumables'>, name: string): TuningData['consumables'][number] | undefined => tuning.consumables.find((c) => c.name === name);

/** Whether `name` is a Consumable's (which a Relic slot may hold, but never equips). */
export const isConsumable = (tuning: Pick<TuningData, 'consumables'>, name: string): boolean => consumableOf(tuning, name) !== undefined;

/** Whether `name` is a Throwable's that is an Item (a Throwing Spear or a Fuma Shuriken: data/throwables.json; never the Throwing Daggers), which a Relic slot may carry. */
export const isThrowableItem = (tuning: Pick<TuningData, 'throwables'>, name: string): boolean => name !== THROWING_DAGGERS && Object.hasOwn(tuning.throwables, name);

/** What a Relic slot may hold: a Relic, a Consumable or a Throwable not equipped. */
export type SlotKind = 'relic' | 'consumable' | 'throwable';

/** What kind of item a Relic slot's name is, as it leaves the slot: a Consumable's, a Throwable's or a Relic's. */
export const slotKind = (tuning: Pick<TuningData, 'consumables' | 'throwables'>, name: string): SlotKind =>
  isConsumable(tuning, name) ? 'consumable' : isThrowableItem(tuning, name) ? 'throwable' : 'relic';

/** The name of the Weapon the inventory has wielded. */
export const wieldedWeapon = (inv: Inventory): string => inv.weapons[inv.weapon]!.name;

/** The Relic of Tuning Data named `name`. Throws on a Relic Tuning Data lacks. */
export function relicOf(tuning: Pick<TuningData, 'relics'>, name: string): TuningData['relics'][number] {
  const relic = tuning.relics.find((r) => r.name === name);
  if (!relic) throw new RangeError(`Unknown Relic "${name}" (have: ${tuning.relics.map((r) => r.name).join(', ')})`);
  return relic;
}

/** The Mods of the Relics named, folded (`foldMods`) in order, unscaled (an enemy's Relics are Common). Throws on a Relic Tuning Data lacks. */
export function relicMods(tuning: Pick<TuningData, 'relics'>, names: readonly string[]): Mods {
  return foldMods(names.map((name) => relicOf(tuning, name)));
}

/** Whether an equipped Relic of `inv` lets its wearer see `sight` (`RelicTuning.sees`). Render only: the Simulation never asks. A Relic Tuning Data lacks sees nothing. */
export function inventorySees(tuning: Pick<TuningData, 'relics'>, inv: Inventory, sight: RelicSight): boolean {
  return inv.equipped.some((slot) => {
    const item = inv.relics[slot];
    return item !== undefined && (tuning.relics.find((r) => r.name === item.name)?.sees ?? []).includes(sight);
  });
}

/**
 * The Mods of an inventory, folded (`foldMods`) in one fixed order so every peer multiplies the same way: the equipped Relics in `equipped` order, each scaled by
 * its Rarity (`scaleEffects`); then the wielded Weapon's `loot.effects`, scaled by its Rarity; then the Weapon's Rarity damage (`weaponDamage`, on `damage` only, so
 * a Common Weapon adds exactly 1); then the Upgrades (`upgradeEffects`, docs/plans/delver-xp.md), only when some are bought, so a Fighter without folds bit-for-bit as before
 * them. Throws on a Relic or Weapon Tuning Data lacks.
 */
export function inventoryMods(tuning: Pick<TuningData, 'relics' | 'dungeon' | 'weapons' | 'upgrades'>, inv: Inventory): Mods {
  const { multipliers, weaponDamage } = tuning.dungeon.loot.rarity;
  const weapon = inv.weapons[inv.weapon]!;
  return foldMods([
    ...inv.equipped.map((slot) => {
      const item = inv.relics[slot]!;
      return { effects: scaleEffects(relicOf(tuning, item.name).effects, multipliers[item.rarity]) };
    }),
    { effects: scaleEffects(weaponByName(tuning, weapon.name).loot?.effects ?? {}, multipliers[weapon.rarity]) },
    { effects: { damage: weaponDamage[weapon.rarity] } },
    // A Throwable's Rarity scales its damage as a Weapon's does (docs/plans/throwables.md, Stage 5); only with one equipped, so the Throwing Daggers fold as before.
    ...(inv.throwable ? [{ effects: { daggerDamage: weaponDamage[inv.throwable.rarity] } }] : []),
    ...(inv.upgrades ? [{ effects: upgradeEffects(tuning, inv) }] : []),
  ]);
}

/** A slot of `list`: a whole number inside it. */
const inside = (slot: number, list: readonly unknown[]): boolean => Number.isInteger(slot) && slot >= 0 && slot < list.length;

/**
 * The inventory after equipping `ref`, or null when it is refused. A Weapon in a slot not wielded becomes the wielded one. A Relic
 * not equipped is equipped if fewer than `sizes.equippedRelics` are; one already equipped is unequipped, which is how a Relic comes off.
 * A Consumable (`kindOf` says what each name is) is never equipped. A Throwable in a Relic slot is swapped with the one equipped (docs/plans/throwables.md,
 * Stage 5): the equipped one takes its slot, or, with the Throwing Daggers equipped, the slot closes up (as a drop's). The `throwable` ref takes the
 * equipped Throwable off, back to the Throwing Daggers, into a free Relic slot (refused when there is none, or the Throwing Daggers are already equipped).
 */
export function equipItem(inv: Inventory, ref: InventoryRef, sizes: TuningData['dungeon']['inventory'], kindOf: (name: string) => SlotKind = () => 'relic'): Inventory | null {
  if (ref.kind === 'weapon') return inside(ref.slot, inv.weapons) && ref.slot !== inv.weapon ? { ...inv, weapon: ref.slot } : null;
  if (ref.kind === 'throwable') {
    if (!inv.throwable || inv.relics.length >= sizes.relics) return null;
    const { throwable, ...rest } = inv;
    return { ...rest, relics: [...inv.relics, throwable] };
  }
  if (!inside(ref.slot, inv.relics)) return null;
  const kind = kindOf(inv.relics[ref.slot]!.name);
  if (kind === 'consumable') return null;
  if (kind === 'throwable') {
    const taken = inv.relics[ref.slot]!;
    if (inv.throwable) return { ...inv, relics: inv.relics.map((item, s) => (s === ref.slot ? inv.throwable! : item)), throwable: taken };
    return { ...dropItem(inv, ref)!.inventory, throwable: taken };
  }
  if (inv.equipped.includes(ref.slot)) return { ...inv, equipped: inv.equipped.filter((s) => s !== ref.slot) };
  if (inv.equipped.length >= sizes.equippedRelics) return null;
  return { ...inv, equipped: [...inv.equipped, ref.slot].sort((a, b) => a - b) };
}

/**
 * The inventory after dropping `ref`, and the Item, or null when it is refused: the Weapon wielded is never dropped (a Fighter
 * keeps one). Dropping a Relic equipped unequips it. Later slots close up, and the wielded Weapon and the equipped Relics keep their items.
 */
export function dropItem(inv: Inventory, ref: InventoryRef): { readonly inventory: Inventory; readonly item: Item } | null {
  // The equipped Throwable dropped: back to the Throwing Daggers, which are never dropped.
  if (ref.kind === 'throwable') {
    if (!inv.throwable) return null;
    const { throwable, ...inventory } = inv;
    return { item: throwable, inventory };
  }
  if (ref.kind === 'weapon') {
    if (!inside(ref.slot, inv.weapons) || ref.slot === inv.weapon) return null;
    return { item: inv.weapons[ref.slot]!, inventory: { ...inv, weapons: inv.weapons.filter((_, s) => s !== ref.slot), weapon: inv.weapon - (ref.slot < inv.weapon ? 1 : 0) } };
  }
  if (!inside(ref.slot, inv.relics)) return null;
  return {
    item: inv.relics[ref.slot]!,
    inventory: { ...inv, relics: inv.relics.filter((_, s) => s !== ref.slot), equipped: inv.equipped.flatMap((s) => (s === ref.slot ? [] : [s - (s > ref.slot ? 1 : 0)])) },
  };
}

/**
 * The Fighter holding `inventory`: its wielded Weapon (the pose follows it), and its Mods and max HP from the equipped Relics and the Weapon in hand (`inventoryMods`, `setMods`,
 * the seam: HP kept but never above the new max HP, Throwing Daggers moved by the change in `mods.daggers`. Every change of Weapon, a drop, a use and a Floor's start come here, so the Mods follow the Weapon in hand. A Fighter whose Weapon
 * and Relics are the ones it had comes back as it was, inventory aside.
 */
export function holdInventory(f: FighterState, inventory: Inventory, tuning: TuningData): FighterState {
  const weapon = wieldedWeapon(inventory);
  const modded = setMods({ ...carryThrowable(f, inventory.throwable?.name, tuning), inventory, weapon }, inventoryMods(tuning, inventory), tuning.fighter.maxHp);
  return weapon === f.weapon ? modded : withPose(modded, tuning);
}

/**
 * `f` carrying Throwable `kind` (undefined: the Throwing Daggers) in place of its own: the count it has left kept, capped to the new kind's
 * (`daggerCapacity`, by its Mods as they stand), so a swap is never a free refill (docs/plans/throwables.md, Decisions). The same Fighter when the
 * kind is the one it carries. Its kills toward the next one back (`throwKills`) are kept too, short of the new kind's `delveKills`. `holdInventory`'s Mods then move the count by any change in `mods.daggers`, as for any Fighter.
 */
function carryThrowable(f: FighterState, kind: string | undefined, tuning: Pick<TuningData, 'dagger' | 'throwables'>): FighterState {
  if (kind === f.throwable) return f;
  const { throwable: _old, ...rest } = f;
  const { throwKills: _kills, ...kept } = kind === undefined ? rest : { ...rest, throwable: kind };
  // Kills made toward the next one back carry over too, short of the new kind's `delveKills` (a swap never pays one out).
  const throwKills = Math.min(f.throwKills ?? 0, throwableTuning(tuning, kind).delveKills - 1);
  const carried: FighterState = throwKills > 0 ? { ...kept, throwKills } : kept;
  return { ...carried, daggers: Math.min(f.daggers, daggerCapacity(tuning, carried)) };
}

/**
 * The inventory after a Consumable in `ref`'s slot leaves it by being used, and the Item, or null when the slot holds no Consumable. Later slots close
 * up, and the equipped Relics keep their items (as a drop leaves them).
 */
export function spendConsumable(inv: Inventory, ref: InventoryRef, tuning: Pick<TuningData, 'consumables'>): { readonly inventory: Inventory; readonly item: Item } | null {
  if (ref.kind !== 'relic' || !inside(ref.slot, inv.relics) || !isConsumable(tuning, inv.relics[ref.slot]!.name)) return null;
  return dropItem(inv, ref);
}

/** Whether the Fighter may use a Consumable this Tick (the Run's phase is the caller's to say): it has an inventory, still fights and lives. No Action, the air included, stops it. */
export const canUseConsumable = (f: FighterState): boolean => f.inventory !== undefined && inDuel(f) && f.hp > 0;

/**
 * Whether the Fighter may change its inventory this Tick (the Run's phase is the caller's to say): it has an inventory, still fights,
 * and is Idle on the ground, never mid-Action.
 */
export const canChangeInventory = (f: FighterState): boolean => f.inventory !== undefined && inDuel(f) && f.hp > 0 && f.action.kind === 'Idle' && !f.air;

/** An item that left a Fighter's inventory by a drop (or lies as a pickup): a Weapon, a Relic, a Consumable or a Throwable (both take a Relic slot when carried). */
export interface Dropped {
  readonly kind: 'weapon' | SlotKind;
  readonly item: Item;
}

/**
 * The inventory after taking `item` up (a pickup), or null when it is full or it is a Consumable that is not Common (Consumables have no Rarity): `sizes.weapons` Weapons held (the wielded one counts) or
 * `sizes.relics` Relics and Consumables (they share the Relic slots), equipped or carried. A new item goes last, so no slot moves; nothing is equipped or wielded by being taken, so
 * the Fighter's Mods and Weapon stay as they were. Pure.
 */
export function addItem(inv: Inventory, item: Dropped, sizes: TuningData['dungeon']['inventory']): Inventory | null {
  if (item.kind === 'consumable' && item.item.rarity !== 'Common') return null;
  if (item.kind === 'weapon') return inv.weapons.length < sizes.weapons ? { ...inv, weapons: [...inv.weapons, item.item] } : null;
  return inv.relics.length < sizes.relics ? { ...inv, relics: [...inv.relics, item.item] } : null;
}

/**
 * Act on a Fighter's Intent `equip` then `drop`: the Fighter after them (the same Fighter when both are absent or refused) and what
 * it dropped, if anything. Refused when `canChangeInventory` says no, or the item or slot is not there.
 */
export function useInventory(
  f: FighterState,
  intent: { readonly equip?: InventoryRef; readonly drop?: InventoryRef },
  tuning: TuningData,
): { readonly fighter: FighterState; readonly dropped: Dropped | null } {
  if ((!intent.equip && !intent.drop) || !canChangeInventory(f)) return { fighter: f, dropped: null };
  let fighter = f;
  if (intent.equip) {
    const next = equipItem(fighter.inventory!, intent.equip, slotSizes(tuning, fighter.inventory!), (name) => slotKind(tuning, name));
    if (next) fighter = holdInventory(fighter, next, tuning);
  }
  let dropped: Dropped | null = null;
  if (intent.drop) {
    const left = dropItem(fighter.inventory!, intent.drop);
    if (left) {
      fighter = holdInventory(fighter, left.inventory, tuning);
      dropped = { kind: intent.drop.kind === 'relic' ? slotKind(tuning, left.item.name) : intent.drop.kind, item: left.item };
    }
  }
  return { fighter, dropped };
}
