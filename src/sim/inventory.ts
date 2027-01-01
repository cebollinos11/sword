/**
 * A Player's inventory (outside a Run a `plain` one: its Weapon and Throwable, to swap and put away, and nothing they give; ADR 0042). In a Run (docs/plans/dungeon.md, docs/plans/delver.md "The inventory"): the Items its Fighter has in fixed slots. Equipped: two Weapon
 * slots (main and secondary, one of them wielded), the Relic slots (whose Relics give their effects), one Throwable slot (empty: nothing to throw) and the
 * belt (Consumables, used by a key). Carried: the bag, whose slots take any Item (a Consumable there is used by a right-click on the screen). It changes only through the Intent's `wield`, `place` and `use`; `wield` and a
 * `place` that touches an equipped slot or drops an item only while its Fighter is Idle on the ground (`canChangeInventory`), so a Weapon swap is never
 * mid-Action, while a `place` inside the bag (or from it to destroy) is never refused for that. Everything here is pure.
 */
import { formByName, formedMods } from './form';
import { combinedGrade, damageMultiplier, destroyXp, effectMultiplier, enchantCap, RELIC_COUNTS, RELIC_GOOD_LOW, RELIC_MULTIPLIERS, THROWING_KNIVES, throwableNames, throwableTuning, weaponByName, strikeWindow, type ConsumableTuning, type Grade, type RelicEffect, type RelicEffects, type RelicSight, type TuningData } from '../tuning';
import { inDuel } from './duel';
import type { InventoryCombine, InventoryPlace, InventoryRef, SlotArea } from './intent';
import { daggerCapacity, foldMods, modsOf, NO_MODS, scaleEffects, setMods, withoutThrowable, type Mods, type StoredMods } from './mods';
import { withPose } from './pose';
import { withWeaponSpecial } from './special';
import type { FighterState } from './state';
import type { Intent } from './intent';

/** One thing held or lying on a Floor (docs/plans/loot-rarity.md): the Tuning Data name of a Weapon, Relic, Consumable or Throwable, and its Grade (docs/plans/item-grades.md). */
export interface Item {
  readonly name: string;
  readonly grade: Grade;
  /**
   * A Weapon's enchantments (docs/plans/delver.md, "Enchanting Weapons"): the Relics put into it, as Items (name and Grade, never enchanted
   * themselves), in the order added, at most `enchantCap` of its Grade. Their effects fold into `mods` while it is wielded, each scaled by its own
   * Grade. Absent when it has none (every other Item), so an Item without any is as it always was.
   */
  readonly enchants?: readonly Item[];
  /**
   * A Weapon's own Special (a name of data/specials.json), in place of its kind's (docs/plans/specials.md, "A Weapon's own Special"). Absent when it has
   * its kind's, never that one's name.
   */
  readonly special?: string;
  /**
   * A `heal` Consumable's HP left, a whole number above 0 (docs/plans/potion-tiers.md): a drink takes only what the user is missing, and what is left stays in the slot.
   * Absent while it is full (its Grade's `hpPerGrade` × Grade), so every Item not yet drunk from is as it always was.
   */
  readonly hp?: number;
  /**
   * A Throwable's extra ammo, a whole number above 0: how many more than its kind's `count` its holder carries while it is equipped. Only combining gives it
   * (`combineItems`: the higher of the two + 1), never its Grade. Absent when it has none, so every Throwable never combined is as it always was.
   */
  readonly ammo?: number;
}

/** The extra ammo of the Throwable `inv` has equipped (`Item.ammo`): 0 without one, and in a `plain` inventory, whose Items give nothing. */
const equippedAmmo = (inv: Inventory | undefined): number => (inv && !inv.plain ? (inv.throwable?.ammo ?? 0) : 0);

/** `item`'s enchantments (none for any Item but an enchanted Weapon). */
export const enchantsOf = (item: Item): readonly Item[] => item.enchants ?? [];

/** `item` with `enchants` as its enchantments, the field left out when there are none. */
export function withEnchants(item: Item, enchants: readonly Item[]): Item {
  const { enchants: _old, ...plain } = item;
  return enchants.length > 0 ? { ...plain, enchants: enchants.map((e) => ({ name: e.name, grade: e.grade })) } : plain;
}

/** The Grade 1 Item named `name`: a Key, or a Weapon, Relic or Throwable a test names by its name. Every drop's Grade is rolled. */
export const gradeOneItem = (name: string): Item => ({ name, grade: 1 });

/** The Consumable a Player's Fighter starts a Run holding, in its first belt slot (docs/plans/potion-tiers.md). */
export const STARTING_CONSUMABLE = 'Health Potion';

/** A slot's content: an Item, or null when it is empty. */
export type Slot = Item | null;

/**
 * What a Fighter holds, slot by slot. Each list is indexed by slot and may be shorter than its size (`slotSizes`): a missing slot is empty, and a
 * list never ends in an empty slot, so one inventory has one form on every peer. `weapon` is the Weapon slot wielded: it holds a Weapon
 * whenever any Weapon slot does, and is 0 while none does (the Fighter is Weaponless, and Punches: `wieldedItem`).
 */
export interface Inventory {
  /** The Weapon slots: 0 the main, 1 the secondary (`dungeon.inventory.weapons`). */
  readonly weapons: readonly Slot[];
  readonly weapon: number;
  /** The Relic slots: every Relic here gives its effects (`inventoryMods`), in slot order. */
  readonly relics: readonly Slot[];
  /**
   * The Throwable slot (docs/plans/throwables.md, Stage 5): the Throwing Knives, a Throwing Spear and so on, as an Item whose Grade scales its damage.
   * Absent: the slot is empty, and its Fighter cannot Throw (`FighterState.noThrowable`).
   */
  readonly throwable?: Item;
  /** The belt: Consumables, each used by its key (Intent `use`). */
  readonly belt: readonly Slot[];
  /** The bag: any Item, carried and giving nothing. */
  readonly bag: readonly Slot[];
  /**
   * The rank bought of each Upgrade (docs/plans/delver-xp.md), in `upgrades.upgrades` file order; absent while nothing is bought. A rank never falls: there is no refund.
   */
  readonly upgrades?: readonly number[];
  /** The XP got back by destroying items (`upgrades.xp.destroy`); absent while none was. */
  readonly salvage?: number;
  /** The XP this Player spent on its AI allies' Upgrades (docs/plans/ally-inventory.md), whose ranks the ally's own inventory holds; absent while none was. */
  readonly gifted?: number;
  /**
   * A Companion's only (docs/plans/ally-inventory.md): what it is by birth, whatever it holds. Its max HP before Mods, and its Troop's Mods (`troopMods`),
   * folded in before its items' (`inventoryMods`). Absent for everyone else, whose max HP is `fighter.maxHp`.
   */
  readonly born?: { readonly maxHp: number; readonly mods: StoredMods };
  /**
   * Present on a Player's inventory in Duels and in a Battle (ADR 0042): its Items are plain gear. They give no Mods at all (`inventoryMods`: not even a
   * Weapon's own `loot.effects`), so a Player fights there on the same terms as everyone else, and none can be dropped or destroyed. Absent in a Run.
   */
  readonly plain?: true;
}

/** The slot sizes of an inventory: `dungeon.inventory` as `slotSizes` raises it. */
export type SlotSizes = TuningData['dungeon']['inventory'];

/** The rank `inv` holds of Upgrade `k` (0 when none is bought). */
export const upgradeRank = (inv: Pick<Inventory, 'upgrades'>, k: number): number => inv.upgrades?.[k] ?? 0;

/**
 * The XP `inv` has spent, net: the sum of the costs of every Upgrade rank held and what it spent on its allies' (`gifted`), less the XP it got back by destroying items (`salvage`). A Player's balance
 * is the Run's XP less this, so it can be negative (a Player who destroyed more than it bought).
 */
export function xpSpent(tuning: Pick<TuningData, 'upgrades'>, inv: Pick<Inventory, 'upgrades' | 'salvage' | 'gifted'>): number {
  let spent = 0;
  tuning.upgrades.upgrades.forEach((u, k) => {
    for (let r = 0; r < upgradeRank(inv, k); r++) spent += u.costs[r] ?? 0;
  });
  return spent + (inv.gifted ?? 0) - (inv.salvage ?? 0);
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

/** The inventory of a Player's Fighter at the Run's start: the Weapon the Lineup chose, wielded in the main slot, the Throwing Knives, and nothing else. */
export const startingInventory = (weapon: string): Inventory => ({ weapons: [gradeOneItem(weapon)], weapon: 0, relics: [], throwable: gradeOneItem(THROWING_KNIVES), belt: [], bag: [] });

/**
 * The `plain` inventory of a Player's Fighter outside a Run (ADR 0042): the Weapon in its hand (its own Special with it; none when `f` has no Weapon at all)
 * and its Throwable (none when it carries none), at Grade 1.
 */
export const plainInventory = (f: Pick<FighterState, 'weapon' | 'weaponSpecial' | 'noWeapon' | 'throwable' | 'noThrowable'>): Inventory => ({
  weapons: f.noWeapon ? [] : [{ ...gradeOneItem(f.weapon), ...(f.weaponSpecial === undefined ? {} : { special: f.weaponSpecial }) }],
  weapon: 0,
  relics: [],
  ...(f.noThrowable ? {} : { throwable: gradeOneItem(f.throwable ?? THROWING_KNIVES) }),
  belt: [],
  bag: [],
  plain: true,
});

/** `f` without an inventory: a body left behind, whose Player went on as another Fighter. One that had put its Weapon away stays without one. */
export function withoutInventory(f: FighterState): FighterState {
  if (!f.inventory) return f;
  const { inventory, ...rest } = f;
  return wieldedItem(inventory) || f.noWeapon ? rest : { ...rest, noWeapon: true };
}

/** What kind of Item a name is: a Weapon's, a Consumable's, a Throwable's (one that is an Item), a Key's or, else, a Relic's. */
export type ItemKind = 'weapon' | 'relic' | 'consumable' | 'throwable' | 'key';

/**
 * The Keys (docs/plans/keys.md): Items that are no Tuning Data, always Common. A Boss Floor's Boss Warband drops the Exit Key, which unlocks its
 * Stairs; a Prisoner Hall's guard Warband drops the Cell Key, which opens its cage. A Key lives in the bag only, may be dropped but never destroyed or
 * combined, and is spent when it unlocks.
 */
export const EXIT_KEY = 'Exit Key';
export const CELL_KEY = 'Cell Key';
/** The names of the Keys. */
export const KEY_NAMES: readonly string[] = [EXIT_KEY, CELL_KEY];
/** Whether `name` is a Key's. */
export const isKey = (name: string): boolean => KEY_NAMES.includes(name);

/** The Consumable of Tuning Data named `name`, or undefined when it names none (a Relic, say). */
export const consumableOf = (tuning: Pick<TuningData, 'consumables'>, name: string): TuningData['consumables'][number] | undefined => tuning.consumables.find((c) => c.name === name);

/** Whether Consumable `name` makes its drinker bigger (docs/plans/forms.md). */
export function grows(tuning: Pick<TuningData, 'consumables' | 'forms'>, name: string): boolean {
  const form = consumableOf(tuning, name)?.form;
  return form !== undefined && formByName(tuning, form).scale > 1;
}

/** How long (s) a `transform` Consumable of Grade `grade` lasts. */
export const consumableSeconds = (c: Pick<ConsumableTuning, 'seconds' | 'secondsPerGrade'>, grade: Grade): number => (c.seconds ?? 0) + (c.secondsPerGrade ?? 0) * (grade - 1);

/** The HP a `heal` Consumable of `item`'s Grade holds when full (`hpPerGrade` × Grade); 0 for any other Consumable or Item. */
export const consumableCapacity = (tuning: Pick<TuningData, 'consumables'>, item: Item): number => {
  const c = consumableOf(tuning, item.name);
  return c?.effect === 'heal' ? c.hpPerGrade! * item.grade : 0;
};

/** The HP `item` has left to drink: its `hp`, or its full capacity while it has none. */
export const consumableHp = (tuning: Pick<TuningData, 'consumables'>, item: Item): number => item.hp ?? consumableCapacity(tuning, item);

/** Whether `name` is a Consumable's. */
export const isConsumable = (tuning: Pick<TuningData, 'consumables'>, name: string): boolean => consumableOf(tuning, name) !== undefined;

/** Whether `name` is a Throwable's that is an Item (the Throwing Knives, or one of data/throwables.json). */
export const isThrowableItem = (tuning: Pick<TuningData, 'throwables'>, name: string): boolean => name === THROWING_KNIVES || Object.hasOwn(tuning.throwables, name);

/** The kind of Item `name` is. */
export const itemKind = (tuning: Pick<TuningData, 'weapons' | 'consumables' | 'throwables'>, name: string): ItemKind =>
  isKey(name) ? 'key' : Object.hasOwn(tuning.weapons, name) ? 'weapon' : isConsumable(tuning, name) ? 'consumable' : isThrowableItem(tuning, name) ? 'throwable' : 'relic';

/** The kind of Item each equipped slot takes; the bag takes any. */
const AREA_KIND: Readonly<Record<Exclude<SlotArea, 'bag'>, ItemKind>> = { weapon: 'weapon', relic: 'relic', throwable: 'throwable', belt: 'consumable' };

/** The slots an Item of each kind goes to: its equipped ones, or the bag for a Key, which is never equipped. */
const KIND_AREA: Readonly<Record<ItemKind, SlotArea>> = { weapon: 'weapon', relic: 'relic', throwable: 'throwable', consumable: 'belt', key: 'bag' };

/** Whether a slot of `area` takes an Item of `kind`. */
export const fits = (area: SlotArea, kind: ItemKind): boolean => area === 'bag' || AREA_KIND[area] === kind;

/** How many slots `area` has. */
export const areaSize = (sizes: SlotSizes, area: SlotArea): number => (area === 'weapon' ? sizes.weapons : area === 'relic' ? sizes.relics : area === 'throwable' ? 1 : sizes[area]);

/** The slots of `area`, as stored (possibly shorter than its size). */
export const areaSlots = (inv: Inventory, area: SlotArea): readonly Slot[] =>
  area === 'weapon' ? inv.weapons : area === 'relic' ? inv.relics : area === 'throwable' ? [inv.throwable ?? null] : area === 'belt' ? inv.belt : inv.bag;

/** What `ref`'s slot holds (null: empty, or no such slot). */
export const itemAt = (inv: Inventory, ref: InventoryRef): Slot => areaSlots(inv, ref.kind)[ref.slot] ?? null;

/** Whether `ref` names a slot of an inventory of `sizes`. */
export const isSlot = (ref: InventoryRef, sizes: SlotSizes): boolean => Number.isInteger(ref.slot) && ref.slot >= 0 && ref.slot < areaSize(sizes, ref.kind);

/** `list` with slot `k` set to `item`, its trailing empty slots cut. */
function setSlot(list: readonly Slot[], k: number, item: Slot): readonly Slot[] {
  const out = Array.from({ length: Math.max(list.length, k + 1) }, (_, n) => (n === k ? item : (list[n] ?? null)));
  while (out.length > 0 && out[out.length - 1] === null) out.pop();
  return out;
}

/** `inv` with `ref`'s slot set to `item`. */
function withItem(inv: Inventory, ref: InventoryRef, item: Slot): Inventory {
  switch (ref.kind) {
    case 'weapon':
      return { ...inv, weapons: setSlot(inv.weapons, ref.slot, item) };
    case 'relic':
      return { ...inv, relics: setSlot(inv.relics, ref.slot, item) };
    case 'belt':
      return { ...inv, belt: setSlot(inv.belt, ref.slot, item) };
    case 'bag':
      return { ...inv, bag: setSlot(inv.bag, ref.slot, item) };
    case 'throwable': {
      const { throwable: _old, ...rest } = inv;
      return item ? { ...rest, throwable: item } : rest;
    }
  }
}

/** The Items of `inv`'s Relic slots, in slot order (the empty ones skipped). */
export const equippedRelics = (inv: Pick<Inventory, 'relics'>): readonly Item[] => inv.relics.filter((r): r is Item => r !== null);

/**
 * `inv` holding `names` (Weapons, Relics, Consumables or Throwables, by name, at Grade 1, or at N as `name:N`), each in the first free slot it is equipped
 * in (a Weapon slot, a Relic slot, the belt), else in the bag; the first Throwable takes the place of the one `inv` came with. Throws on a name Tuning Data lacks, or when they do not fit.
 */
export function withStartingRelics(inv: Inventory, names: readonly string[], tuning: Pick<TuningData, 'relics' | 'consumables' | 'dungeon' | 'throwables' | 'weapons'>): Inventory {
  let out = inv;
  for (const given of names) {
    const [, name, grade] = /^(.*?)(?::(\d{1,3}))?$/.exec(given) as unknown as [string, string, string | undefined];
    if (!tuning.relics.some((r) => r.name === name) && !Object.hasOwn(tuning.weapons, name) && !isConsumable(tuning, name) && !isThrowableItem(tuning, name))
      throw new RangeError(`Unknown Relic "${name}" (have: ${[...tuning.relics, ...tuning.consumables].map((r) => r.name).concat(throwableNames(tuning), Object.keys(tuning.weapons)).join(', ')})`);
    const kind = itemKind(tuning, name);
    const item = { name, grade: Math.max(1, Number(grade ?? 1)) };
    const next = kind === 'throwable' && out.throwable === inv.throwable ? { ...out, throwable: item } : addItem(out, { kind, item }, tuning.dungeon.inventory);
    if (!next) throw new RangeError(`No room for "${name}": a Fighter's free slots hold at most ${names.indexOf(given)} of these ${names.length} items`);
    out = next;
  }
  return out;
}

/** The Weapon the inventory has wielded, or null when no Weapon slot holds one (Weaponless). */
export const wieldedItem = (inv: Pick<Inventory, 'weapons' | 'weapon'>): Slot => inv.weapons[inv.weapon] ?? null;

/** The name of the Weapon the inventory has wielded, or null when it has none. */
export const wieldedWeapon = (inv: Pick<Inventory, 'weapons' | 'weapon'>): string | null => wieldedItem(inv)?.name ?? null;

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

/** Whether a Relic in `inv`'s Relic slots lets its wearer see `sight` (`RelicTuning.sees`). Render only: the Simulation never asks. A Relic Tuning Data lacks sees nothing. */
export function inventorySees(tuning: Pick<TuningData, 'relics'>, inv: Inventory, sight: RelicSight): boolean {
  const weapon = wieldedItem(inv);
  return [...equippedRelics(inv), ...(weapon ? enchantsOf(weapon) : [])].some((item) => (tuning.relics.find((r) => r.name === item.name)?.sees ?? []).includes(sight));
}

/**
 * The Mods of an inventory, folded (`foldMods`) in one fixed order so every peer multiplies the same way: a Companion's own by birth (`born`); the Relics in slot order, each scaled by
 * its Grade (`scaleEffects`); then the wielded Weapon's `loot.effects`, scaled by its Grade; then its enchantments in the order added, each scaled
 * by its own Grade (docs/plans/delver.md, "Enchanting Weapons"); then the Weapon's Grade damage (`damageMultiplier`, on `damage` only, so
 * a Grade 1 Weapon adds exactly 1); then the Throwable's Grade damage and extra ammo (`Item.ammo`); then the Upgrades (`upgradeEffects`, docs/plans/delver-xp.md), only when some are bought.
 * A `plain` inventory (Duels, a Battle) gives none. Throws on a Relic or Weapon Tuning Data lacks. `bare` leaves out all the wielded Weapon gives (its effects, enchantments and Grade), as having none does.
 */
export function inventoryMods(tuning: Pick<TuningData, 'relics' | 'dungeon' | 'weapons' | 'upgrades'>, inv: Inventory, bare = false): Mods {
  if (inv.plain) return NO_MODS;
  const { grade } = tuning.dungeon.loot;
  const weapon = bare ? null : wieldedItem(inv);
  return foldMods([
    ...(inv.born ? [{ effects: inv.born.mods }] : []),
    ...equippedRelics(inv).map((item) => ({ effects: scaleEffects(relicOf(tuning, item.name).effects, effectMultiplier(grade, item.grade)) })),
    ...(!weapon
      ? []
      : [
          { effects: scaleEffects(weaponByName(tuning, weapon.name).loot?.effects ?? {}, effectMultiplier(grade, weapon.grade)) },
          ...enchantsOf(weapon).map((e) => ({ effects: scaleEffects(relicOf(tuning, e.name).effects, effectMultiplier(grade, e.grade)) })),
          { effects: { damage: damageMultiplier(grade, weapon.grade) } },
        ]),
    ...(inv.throwable ? [{ effects: { daggerDamage: damageMultiplier(grade, inv.throwable.grade), daggers: equippedAmmo(inv) } }] : []),
    ...(inv.upgrades ? [{ effects: upgradeEffects(tuning, inv) }] : []),
  ]);
}

/** The Mods a Fighter's Punch reads: its own without what the Weapon it is not holding gives. Only a Player's in a Run come from a Weapon; any other Fighter's are its `mods`. */
export const bareMods = (tuning: Pick<TuningData, 'relics' | 'dungeon' | 'weapons' | 'upgrades' | 'forms'>, f: Pick<FighterState, 'inventory' | 'mods' | 'form'>): StoredMods =>
  f.inventory ? formedMods(inventoryMods(tuning, f.inventory, true), f, tuning) : modsOf(f);

/** The inventory wielding Weapon slot `slot`, or null when it is refused: the slot is empty or already wielded. */
export function wieldSlot(inv: Inventory, slot: number): Inventory | null {
  return Number.isInteger(slot) && inv.weapons[slot] && slot !== inv.weapon ? { ...inv, weapon: slot } : null;
}

/** `inv` wielding a filled Weapon slot: its own when that is filled, else the first filled one; slot 0 when none is (Weaponless). */
function keepWielding(inv: Inventory): Inventory {
  if (inv.weapons[inv.weapon]) return inv;
  const other = inv.weapons.findIndex((w) => w !== null);
  return { ...inv, weapon: Math.max(0, other) };
}

/**
 * The inventory after `place` (Intent `place`): the item in `from` moved to the slot `to`, swapped with what that holds, or taken out to be dropped or
 * destroyed (`removed`). Null when refused: `from` is empty or no slot, `to` is no slot or `from` itself, an item does not fit the slot it would go to
 * (`fits`, by `kindOf`), it would leave a `plain` inventory, or it would destroy a Key (docs/plans/keys.md: a Key may be dropped, never destroyed). The Weapon wielded follows its item between the Weapon slots; one moved out leaves the other
 * wielded, or none: a Fighter may put every Weapon away and fight with its fists.
 */
export function placeItem(inv: Inventory, place: InventoryPlace, sizes: SlotSizes, kindOf: (name: string) => ItemKind): { readonly inventory: Inventory; readonly removed: Item | null } | null {
  const { from, to } = place;
  if (!isSlot(from, sizes)) return null;
  const a = itemAt(inv, from);
  if (!a) return null;
  if (inv.plain && typeof to === 'string') return null;
  if (to === 'destroy' && kindOf(a.name) === 'key') return null;
  if (to === 'drop' || to === 'destroy') {
    return { inventory: keepWielding(withItem(inv, from, null)), removed: a };
  }
  if (!isSlot(to, sizes) || (to.kind === from.kind && to.slot === from.slot)) return null;
  const b = itemAt(inv, to);
  if (!fits(to.kind, kindOf(a.name)) || (b && !fits(from.kind, kindOf(b.name)))) return null;
  let next = withItem(withItem(inv, from, b), to, a);
  if (from.kind === 'weapon' && to.kind === 'weapon') next = { ...next, weapon: inv.weapon === from.slot ? to.slot : inv.weapon === to.slot ? from.slot : inv.weapon };
  return { inventory: keepWielding(next), removed: null };
}

/** Whether `place` stays inside the bag (bag to bag, or bag to destroy): changing nothing the Fighter has equipped, it is never refused for being busy. */
export const bagOnly = (place: InventoryPlace): boolean => place.from.kind === 'bag' && (place.to === 'destroy' || (place.to !== 'drop' && place.to.kind === 'bag'));

/**
 * The Fighter holding `inventory`: its wielded Weapon (the pose follows it), and its Mods and max HP from the equipped Relics and the Weapon in hand, with its Form's on top (`inventoryMods`, `formedMods`, `setMods`,
 * the seam: HP kept but never above the new max HP, Throwing Knives moved by the change in `mods.daggers`. Every change of Weapon, a drop, a use and a Floor's start come here, so the Mods follow the Weapon in hand. A Fighter whose Weapon
 * and Relics are the ones it had comes back as it was, inventory aside. With no Weapon it is Sheathed, so it Punches (`unarmed`) and cannot Draw
 * (`weaponless`); its `weapon` stays the last one it held, which only names the Motions it plays. A Weapon it then equips starts in its slot, Sheathed.
 */
export function holdInventory(f: FighterState, inventory: Inventory, tuning: TuningData): FighterState {
  const held = wieldedWeapon(inventory);
  const weapon = held ?? f.weapon;
  const sheathed = held === null || f.sheathed;
  // `setMods` moves the count by the change in `mods.daggers`; the Throwable's own ammo is a swap's, no refill, so its part is taken off first.
  const extra = equippedAmmo(inventory) - equippedAmmo(f.inventory);
  const carried = carryThrowable(f, inventory.throwable?.name, extra, tuning);
  const holding = { ...carried, daggers: carried.daggers - extra, inventory, weapon, sheathed };
  const modded = inventory.plain ? holding : setMods(holding, formedMods(inventoryMods(tuning, inventory), f, tuning), inventory.born?.maxHp ?? tuning.fighter.maxHp);
  const armed = withWeaponSpecial(modded, wieldedItem(inventory)?.special, tuning);
  return weapon === f.weapon && sheathed === f.sheathed ? armed : withPose(armed, tuning);
}

/**
 * `f` carrying Throwable `kind` (undefined: none, its slot is empty, the count it has left waiting: `withoutThrowable`) in place of its own, `extra` more of it than its own Item's ammo gave (`Item.ammo`; below 0:
 * fewer): the count it has left kept, capped to the new one's (`daggerCapacity`, by its Mods as they stand, and `extra`), so a swap, or emptying the slot and filling it again, is never a free refill (docs/plans/throwables.md, Decisions). The same Fighter when the
 * kind is the one it carries and `extra` is 0. Its kills toward the next one back (`throwKills`) are kept too, short of the new kind's `delveKills`. `holdInventory`'s Mods then move the count by any change in `mods.daggers`, as for any Fighter.
 */
function carryThrowable(f: FighterState, kind: string | undefined, extra: number, tuning: Pick<TuningData, 'dagger' | 'throwables' | 'giant'>): FighterState {
  if (kind === undefined) return f.noThrowable ? f : withoutThrowable(f);
  if (!f.noThrowable && kind === (f.throwable ?? THROWING_KNIVES) && extra === 0) return f;
  const { throwable: _old, noThrowable: _none, throwKills: _kills, ...rest } = f;
  const kept: FighterState = kind === THROWING_KNIVES ? rest : { ...rest, throwable: kind };
  // Kills made toward the next one back carry over too, short of the new kind's `delveKills` (a swap never pays one out).
  const throwKills = Math.min(f.throwKills ?? 0, throwableTuning(tuning, kind).delveKills - 1);
  const carried: FighterState = throwKills > 0 ? { ...kept, throwKills } : kept;
  return { ...carried, daggers: Math.min(f.daggers, daggerCapacity(tuning, carried) + extra) };
}

/**
 * The inventory after the Consumable in `ref`'s slot (a belt or a bag slot) leaves it by being used, and the Item, or null when the slot is neither, or
 * holds no Consumable.
 */
export function spendConsumable(inv: Inventory, ref: InventoryRef, tuning: Pick<TuningData, 'consumables'>): { readonly inventory: Inventory; readonly item: Item } | null {
  if ((ref.kind !== 'belt' && ref.kind !== 'bag') || !Number.isInteger(ref.slot) || ref.slot < 0) return null;
  const item = itemAt(inv, ref);
  if (!item || !isConsumable(tuning, item.name)) return null;
  return { item, inventory: withItem(inv, ref, null) };
}

/** `inv` with `item` (a Consumable, a part-drunk one kept with its HP left) in the belt or bag slot `ref`. Pure. */
export const keepConsumable = (inv: Inventory, ref: InventoryRef, item: Item): Inventory => withItem(inv, ref, item);

/** Whether the Fighter may use a Consumable this Tick (the Run's phase is the caller's to say): it has an inventory, still fights and lives. No Action, the air included, stops it. */
export const canUseConsumable = (f: FighterState): boolean => f.inventory !== undefined && inDuel(f) && f.hp > 0;

/**
 * Whether the Fighter may change what it has equipped this Tick (the Run's phase is the caller's to say): it has an inventory, still fights,
 * and is Idle on the ground, never mid-Action.
 */
export const canChangeInventory = (f: FighterState): boolean => f.inventory !== undefined && inDuel(f) && f.hp > 0 && f.action.kind === 'Idle' && !f.air;

/**
 * Whether the Fighter may change these slots this Tick: `canChangeInventory`, and, while its Weapon is lost (`FighterState.lost`), none of them
 * a Weapon slot: the lying Weapon stays in its slot until it is had back (docs/plans/disarm.md). Every `wield`, `place` and `combine`, and the
 * inventory screen, ask this.
 */
export const canChangeSlots = (f: FighterState, slots: readonly (InventoryRef | 'drop' | 'destroy')[]): boolean =>
  canChangeInventory(f) && !(f.lost && slots.some((s) => typeof s !== 'string' && s.kind === 'weapon'));

/**
 * Whether `combine` names a Weapon and a Relic (either way round): an enchant (docs/plans/delver.md, "Enchanting Weapons") rather than a combine of two
 * identical Items. False when either slot is empty.
 */
export function isEnchant(inv: Inventory, combine: InventoryCombine, kindOf: (name: string) => ItemKind): boolean {
  const x = itemAt(inv, combine.a);
  const y = itemAt(inv, combine.b);
  if (!x || !y) return false;
  const kinds = [kindOf(x.name), kindOf(y.name)];
  return kinds.includes('weapon') && kinds.includes('relic');
}

/**
 * The socket of `weapon` a Relic named `name` is raised in (docs/plans/item-grades.md, "Weapon Relic sockets"): of its enchantments of that name, the
 * lowest-Grade one (the first of them on a tie): the raise with the lowest fail chance, since a fail loses the whole Weapon whichever socket it was. -1
 * when it holds none of that name (an enchant then takes a new socket).
 */
export function raisedSocket(weapon: Item, name: string): number {
  const enchants = enchantsOf(weapon);
  let best = -1;
  enchants.forEach((e, k) => {
    if (e.name === name && (best < 0 || e.grade < enchants[best]!.grade)) best = k;
  });
  return best;
}

/**
 * The two sides of an enchant (`isEnchant`): the Weapon, its slot, the Relic, its slot, and the socket the Relic is raised in (`raisedSocket`: the
 * Weapon already holds a Relic of its name), or -1 when it takes a new socket. Null when `combine` is no enchant.
 */
export function enchantParts(
  inv: Inventory,
  combine: InventoryCombine,
  kindOf: (name: string) => ItemKind,
): { readonly weapon: Item; readonly to: InventoryRef; readonly relic: Item; readonly from: InventoryRef; readonly socket: number } | null {
  if (!isEnchant(inv, combine, kindOf)) return null;
  const [to, from] = kindOf(itemAt(inv, combine.a)!.name) === 'weapon' ? [combine.a, combine.b] : [combine.b, combine.a];
  const weapon = itemAt(inv, to)!;
  const relic = itemAt(inv, from)!;
  return { weapon, to, relic, from, socket: raisedSocket(weapon, relic.name) };
}

/**
 * The Relics of two Weapons combined into one holding `cap` (docs/plans/item-grades.md, "Weapon Relic sockets"): the `main` Weapon's first, in their
 * order, then the fodder's, highest Grade first (a tie in the fodder's socket order), while sockets are free; `overflow` the fodder's that do not fit, in
 * that same order. The main Weapon's always fit (its Grade is below the Grade made).
 */
export function mergedEnchants(main: Item, fodder: Item, cap: number): { readonly kept: readonly Item[]; readonly overflow: readonly Item[] } {
  const own = enchantsOf(main);
  const theirs = enchantsOf(fodder)
    .map((e, k) => ({ e, k }))
    .sort((p, q) => q.e.grade - p.e.grade || p.k - q.k)
    .map(({ e }) => e);
  const room = Math.max(0, cap - own.length);
  return { kept: [...own, ...theirs.slice(0, room)], overflow: theirs.slice(room) };
}

/**
 * Of two Items combined (`combine`, not an enchant), the slot of the main one, the Item being upgraded, where the Item made goes: the equipped one of
 * the two (a Weapon slot, a Relic slot or the Throwable slot), else `a`, the first Combine slot. The other is the fodder.
 */
export const mainSlot = (combine: InventoryCombine): InventoryRef => (combine.a.kind === 'bag' && combine.b.kind !== 'bag' ? combine.b : combine.a);

/**
 * The two Weapons `combine` makes one of, when they differ in Special (`Item.special`) and so one must be chosen (`InventoryCombine.special`): the Item in `a`
 * and the one in `b`. Null when there is nothing to choose: another kind of Item, an enchant, or the same Special. Pure.
 */
export function specialChoice(inv: Inventory, combine: InventoryCombine): { readonly a: Item; readonly b: Item } | null {
  const a = itemAt(inv, combine.a);
  const b = itemAt(inv, combine.b);
  return a && b && a.name === b.name && a.special !== b.special ? { a, b } : null;
}

/**
 * Why the Items in `combine`'s two slots may not be combined, or null when they may (the Fighter's state aside: `canChangeInventory` is the caller's).
 * `slot`: a slot is no slot or empty, or both name one slot; `different`: the two differ in name (their Grades may differ: any two combine);
 * `consumable`: Consumables are never forged (two potions are poured before this is asked: `potionPour`); `key`: either is a Key (docs/plans/keys.md: Keys never combine). Two enchanted Weapons always combine: the Relics the Grade made cannot hold overflow to the bag or the
 * floor (`combineItems`). An enchant (a Weapon and a Relic, `isEnchant`) takes the Weapon from the bag or a Weapon slot. An equipped Weapon, the only one or both
 * included, may always be risked: a Fighter left with none fights with its fists;
 * `full`: the Weapon holds all the enchantments its Grade allows and none of the Relic's name (one of its name is raised in its socket, full or not).
 */
export type CombineRefusal = 'slot' | 'different' | 'consumable' | 'full' | 'key';

export function combineRefusal(inv: Inventory, combine: InventoryCombine, sizes: SlotSizes, kindOf: (name: string) => ItemKind): CombineRefusal | null {
  const { a, b } = combine;
  if (!isSlot(a, sizes) || !isSlot(b, sizes) || (a.kind === b.kind && a.slot === b.slot)) return 'slot';
  const x = itemAt(inv, a);
  const y = itemAt(inv, b);
  if (!x || !y) return 'slot';
  if (kindOf(x.name) === 'key' || kindOf(y.name) === 'key') return 'key';
  const parts = enchantParts(inv, combine, kindOf);
  if (parts) {
    // The Relic may be equipped too, and leaves its slot as it is used up. A socket raise uses no new socket, so a full Weapon takes one.
    return parts.socket < 0 && enchantsOf(parts.weapon).length >= enchantCap(parts.weapon.grade) ? 'full' : null;
  }
  if (x.name !== y.name) return 'different';
  if (kindOf(x.name) === 'consumable') return 'consumable';
  return null;
}

/**
 * What a combine did (`combineItems`): `item` the Item in slot `a` (an enchant's: the Weapon), `result` the Item made, or null when the combine failed and
 * both were lost. An enchant: `enchant` the Relic, and `socket` the index of the enchantment it raised (`raisedSocket`), absent when it took a new socket.
 * Two enchanted Weapons combined: the fodder's Relics that the Grade made cannot hold went to free bag slots (`bagged`), in order, and the rest, with no
 * bag slot left, to the floor (`dropped`, for the caller to lay down as pickups); each absent when empty.
 */
export interface Combined {
  readonly item: Item;
  readonly result: Item | null;
  readonly enchant?: Item;
  readonly socket?: number;
  readonly bagged?: readonly Item[];
  readonly dropped?: readonly Item[];
}

/**
 * The inventory after combining the Items in `combine`'s slots (checked by `combineRefusal` first: nothing is checked here), and what it did. Both slots
 * empty; unless `failed`, the Item at the higher of the two Grades + 1 (`combinedGrade`) goes to the main slot (`mainSlot`: the equipped one of the two,
 * else `a`). Two Weapons' enchantments merge (`mergedEnchants`): the main Weapon's first, then the fodder's, highest Grade first; those that do not fit
 * go to the first free bag slots (of `sizes`), then to the floor. Two Weapons of different Specials keep the one of `combine.special`, else the main
 * Weapon's. Two Throwables make one with the higher of their extra ammo + 1 (`Item.ammo`). An enchant (`isEnchant`): the Weapon with the Relic added to its enchantments goes to
 * the Weapon's slot; or, when it already holds a Relic of that name (`raisedSocket`), with that socket's Relic at the higher Grade + 1 and no socket
 * added. The Weapon wielded stays wielded when it is made anew. Failed: both are lost (an enchant or socket raise: the Weapon with every Relic in it, and
 * the Relic), `result` is null, and a wielded Weapon lost leaves the other Weapon slot's wielded, or none (`keepWielding`). Pure.
 */
export function combineItems(inv: Inventory, combine: InventoryCombine, failed: boolean, kindOf: (name: string) => ItemKind, sizes: SlotSizes): { readonly inventory: Inventory } & Combined {
  const { a, b } = combine;
  const cleared = withItem(withItem(inv, a, null), b, null);
  const parts = enchantParts(inv, combine, kindOf);
  if (parts) {
    const { weapon: item, to, socket } = parts;
    const enchant = withEnchants(parts.relic, []);
    const raised = socket >= 0 ? { socket } : {};
    if (failed) return { inventory: keepWielding(cleared), item, result: null, enchant, ...raised };
    const enchants = enchantsOf(item);
    const next = socket >= 0 ? enchants.map((e, k) => (k === socket ? { name: e.name, grade: combinedGrade(e.grade, enchant.grade) } : e)) : [...enchants, enchant];
    const result = withEnchants(item, next);
    return { inventory: withItem(cleared, to, result), item, result, enchant, ...raised };
  }
  const item = itemAt(inv, a)!;
  if (failed) return { inventory: keepWielding(cleared), item, result: null };
  const to = mainSlot(combine);
  const main = itemAt(inv, to)!;
  const fodder = itemAt(inv, to === a ? b : a)!;
  const grade = combinedGrade(main.grade, fodder.grade);
  const { kept, overflow } = mergedEnchants(main, fodder, enchantCap(grade));
  // Its Special is the one chosen, else the main one's.
  const { special } = combine.special === undefined ? main : itemAt(inv, combine[combine.special])!;
  const ammo = kindOf(item.name) === 'throwable' ? { ammo: Math.max(main.ammo ?? 0, fodder.ammo ?? 0) + 1 } : {};
  const result = withEnchants({ name: item.name, grade, ...(special === undefined ? {} : { special }), ...ammo }, kept);
  // The two Weapon slots combined leave one of them empty: the Weapon made is wielded, whichever it went to.
  let inventory = keepWielding(withItem(cleared, to, result));
  const bagged: Item[] = [];
  const dropped: Item[] = [];
  for (const relic of overflow) {
    const next = addItem(inventory, { kind: 'relic', item: relic }, sizes, false);
    if (next) {
      inventory = next;
      bagged.push(relic);
    } else dropped.push(relic);
  }
  return { inventory, item, result, ...(bagged.length > 0 ? { bagged } : {}), ...(dropped.length > 0 ? { dropped } : {}) };
}

/**
 * How long, in ms, each hammer strike's window is when combining the Items in `combine`'s slots (docs/plans/item-grades.md, "Hammer strikes";
 * `strikeWindow`): an enchant (`isEnchant`) at the Weapon's Grade; a socket raise (an enchant whose Weapon holds a Relic of its name, `raisedSocket`) at
 * the Grade the socket's Relic is raised to; else at the Grade made (`combinedGrade`). 0 when a slot is no slot or empty (the combine is refused
 * anyway). Pure; only the view reads it: the Player's own screen judges the strikes, and the Intent says whether one missed.
 */
export function combineWindow(inv: Inventory, combine: InventoryCombine, tuning: Pick<TuningData, 'dungeon' | 'weapons' | 'consumables' | 'throwables'>): number {
  const x = itemAt(inv, combine.a);
  const y = itemAt(inv, combine.b);
  if (!x || !y) return 0;
  const { strike } = tuning.dungeon.loot.grade;
  const parts = enchantParts(inv, combine, (name) => itemKind(tuning, name));
  if (parts && parts.socket >= 0) return strikeWindow(strike, combinedGrade(enchantsOf(parts.weapon)[parts.socket]!.grade, parts.relic.grade));
  if (parts) return strikeWindow(strike, parts.weapon.grade);
  return strikeWindow(strike, combinedGrade(x.grade, y.grade));
}

/** One potion poured into another (`potionPour`): the slot filled and the one poured from, what each holds after (`rest` null: emptied, its slot too), and the HP that moved. */
export interface Pour {
  readonly to: InventoryRef;
  readonly from: InventoryRef;
  readonly result: Item;
  readonly rest: Item | null;
  readonly hp: number;
}

/**
 * What combining the Items in `combine`'s slots pours, when they are two `heal` Consumables of one name (docs/plans/potion-tiers.md, "Refilling"), at any
 * Grades; else null. The main one (`mainSlot`: the belt's, else `a`) is filled from the other up to its Grade's capacity, or, when it is full already, the
 * other from it. No HP is lost and no Grade changes. `hp` is 0 when both are full: there is nothing to pour. Pure.
 */
export function potionPour(inv: Inventory, combine: InventoryCombine, tuning: Pick<TuningData, 'consumables'>): Pour | null {
  const { a, b } = combine;
  const x = itemAt(inv, a);
  const y = itemAt(inv, b);
  if (!x || !y || x.name !== y.name || (a.kind === b.kind && a.slot === b.slot) || consumableOf(tuning, x.name)?.effect !== 'heal') return null;
  const room = (item: Item): number => consumableCapacity(tuning, item) - consumableHp(tuning, item);
  const main = mainSlot(combine);
  const other = main === a ? b : a;
  const [to, from] = room(itemAt(inv, main)!) > 0 ? [main, other] : [other, main];
  const [into, source] = [itemAt(inv, to)!, itemAt(inv, from)!];
  const hp = Math.min(room(into), consumableHp(tuning, source));
  // A full potion carries no `hp`.
  const holding = (item: Item, left: number): Item => ({ name: item.name, grade: item.grade, ...(left < consumableCapacity(tuning, item) ? { hp: left } : {}) });
  const left = consumableHp(tuning, source) - hp;
  return { to, from, result: holding(into, consumableHp(tuning, into) + hp), rest: left > 0 ? holding(source, left) : null, hp };
}

/** What `useCombine` did: the Fighter after it, and what the combine did (`Combined`; null when refused, or when it was a pour: `poured`). */
export interface CombineUse {
  readonly fighter: FighterState;
  readonly combined: Combined | null;
  /** Two potions: one was poured into the other. Absent otherwise. */
  readonly poured?: Pour;
}

/**
 * Act on a Fighter's Intent `combine`, losing both Items when a hammer strike was `missed`: only when the Fighter may change its
 * inventory (`canChangeSlots`: with its Weapon lost, no Weapon slot) and `combineRefusal` has no reason. The Fighter holds the new inventory (`holdInventory`), so an equipped Relic's Mods follow.
 * An equipped Throwable combined gives the ammo it gained at once.
 * Two potions are poured one into the other (`potionPour`) instead: no strikes, so `missed` means nothing and it never fails; refused with both full.
 * Relics that overflowed a two-Weapon combine past the bag (`dropped`) are the caller's to lay down at the Fighter's feet, as for a drop.
 */
export function useCombine(f: FighterState, combine: InventoryCombine | undefined, tuning: TuningData): CombineUse {
  // (Only the Player's own Items are combined: never an ally's.)
  if (!combine || combine.a.of !== undefined || combine.b.of !== undefined || !canChangeSlots(f, [combine.a, combine.b])) return { fighter: f, combined: null };
  const inv = f.inventory!;
  const kindOf = (name: string): ItemKind => itemKind(tuning, name);
  const sizes = slotSizes(tuning, inv);
  const pour = isSlot(combine.a, sizes) && isSlot(combine.b, sizes) ? potionPour(inv, combine, tuning) : null;
  if (pour) {
    if (pour.hp === 0) return { fighter: f, combined: null };
    return { fighter: holdInventory(f, withItem(withItem(inv, pour.to, pour.result), pour.from, pour.rest), tuning), combined: null, poured: pour };
  }
  if (combineRefusal(inv, combine, sizes, kindOf) !== null) return { fighter: f, combined: null };
  const { inventory, ...combined } = combineItems(inv, combine, combine.missed === true, kindOf, sizes);
  const held = holdInventory(f, inventory, tuning);
  // Combining is no swap: the ammo the equipped Throwable gained is in hand at once.
  const gained = combined.result ? equippedAmmo(inventory) - equippedAmmo(inv) : 0;
  return { fighter: gained > 0 ? { ...held, daggers: held.daggers + gained } : held, combined };
}

/** An item that left a Fighter's inventory by a drop (or lies as a pickup): a Weapon, a Relic, a Consumable, a Throwable or a Key. */
export interface Dropped {
  readonly kind: ItemKind;
  readonly item: Item;
}

/**
 * The inventory after taking `item` up (a pickup), or null when it has no room or it is a Key that is not Grade 1 (a Key has no Grade above 1). With
 * `equip`, the item goes to the first empty slot that equips it (a Weapon slot, a Relic slot, the Throwable slot, the belt); else, or with none empty,
 * to the first empty bag slot. A Key goes to the bag only. Pure: the caller holds the inventory (`holdInventory`) so the Mods follow.
 */
export function addItem(inv: Inventory, item: Dropped, sizes: SlotSizes, equip = true): Inventory | null {
  if (item.kind === 'key' && item.item.grade !== 1) return null;
  const free = (area: SlotArea): number => {
    const slots = areaSlots(inv, area);
    for (let k = 0; k < areaSize(sizes, area); k++) if (!slots[k]) return k;
    return -1;
  };
  const area = KIND_AREA[item.kind];
  const k = equip ? free(area) : -1;
  // A Weaponless Fighter wields the Weapon it takes up, whichever slot that went to.
  if (k >= 0) return keepWielding(withItem(inv, { kind: area, slot: k }, item.item));
  const b = free('bag');
  return b < 0 ? null : withItem(inv, { kind: 'bag', slot: b }, item.item);
}

/** Whether `place` names a slot of another Fighter's: an ally's, for `manageAllies` to act on. */
export const crossesFighters = (place: InventoryPlace): boolean => place.from.of !== undefined || (typeof place.to !== 'string' && place.to.of !== undefined);

/**
 * Whether the item in slot `from` of `giver` may move to slot `to` of `taker`, swapped with what that holds: not with no such slot or item, an item that
 * does not fit where it would go (`fits`), or a Fighter that holds no inventory (or a `plain` one), has fallen, or may not change its slot now
 * (`canChangeSlots`; a bag slot may always change). Pure.
 */
export function canHandOver(giver: FighterState, from: InventoryRef, taker: FighterState, to: InventoryRef, tuning: Pick<TuningData, 'dungeon' | 'upgrades' | 'weapons' | 'consumables' | 'throwables'>): boolean {
  const open = (f: FighterState, ref: InventoryRef): boolean =>
    f.inventory !== undefined && !f.inventory.plain && inDuel(f) && f.hp > 0 && isSlot(ref, slotSizes(tuning, f.inventory)) && (ref.kind === 'bag' || canChangeSlots(f, [ref]));
  if (!open(giver, from) || !open(taker, to)) return false;
  const a = itemAt(giver.inventory!, from);
  const b = itemAt(taker.inventory!, to);
  return a !== null && fits(to.kind, itemKind(tuning, a.name)) && (b === null || fits(from.kind, itemKind(tuning, b.name)));
}

/** The two Fighters after that move, each holding what it has now (`holdInventory`), or null when it is refused (`canHandOver`). Pure. */
export function handOver(giver: FighterState, from: InventoryRef, taker: FighterState, to: InventoryRef, tuning: TuningData): { readonly giver: FighterState; readonly taker: FighterState } | null {
  if (!canHandOver(giver, from, taker, to, tuning)) return null;
  const a = itemAt(giver.inventory!, from);
  const b = itemAt(taker.inventory!, to);
  return {
    giver: holdInventory(giver, keepWielding(withItem(giver.inventory!, from, b)), tuning),
    taker: holdInventory(taker, keepWielding(withItem(taker.inventory!, to, a)), tuning),
  };
}

/** Every Item `inv` holds, equipped first: its Weapons, Relics, Throwable, belt and bag, in slot order. */
export const allItems = (inv: Inventory): readonly Item[] => [...inv.weapons, ...inv.relics, inv.throwable ?? null, ...inv.belt, ...inv.bag].filter((s): s is Item => s !== null);

/** What `useInventory` did: the Fighter after it, and the item dropped or destroyed, if any. */
export interface InventoryUse {
  readonly fighter: FighterState;
  readonly dropped: Dropped | null;
  readonly destroyed: { readonly item: Item; readonly xp: number } | null;
}

/**
 * Act on a Fighter's Intent `wield` then `place`. `wield` needs `canChangeSlots`; so does a `place`, unless it stays in the bag (`bagOnly`), which needs only
 * that the Fighter has an inventory. What is for an ally (`wieldFor`, a `place` with an `of`) is not acted on here (`manageAllies`). A drop leaves the item for the caller to lay down; a destroy adds its `upgrades.xp.destroy` XP to the inventory's `salvage`.
 */
export function useInventory(f: FighterState, intent: Pick<Intent, 'wield' | 'wieldFor' | 'place'>, tuning: TuningData): InventoryUse {
  const none: InventoryUse = { fighter: f, dropped: null, destroyed: null };
  const wields = intent.wield !== undefined && intent.wieldFor === undefined;
  const place = intent.place && !crossesFighters(intent.place) ? intent.place : undefined;
  if (!f.inventory || (!wields && !place)) return none;
  let fighter = f;
  if (wields && canChangeSlots(fighter, [{ kind: 'weapon', slot: intent.wield! }])) {
    const next = wieldSlot(fighter.inventory!, intent.wield!);
    if (next) fighter = holdInventory(fighter, next, tuning);
  }
  if (!place || !(bagOnly(place) || canChangeSlots(fighter, [place.from, place.to]))) return { ...none, fighter };
  const placed = placeItem(fighter.inventory!, place, slotSizes(tuning, fighter.inventory!), (name) => itemKind(tuning, name));
  if (!placed) return { ...none, fighter };
  const { removed } = placed;
  if (removed && place.to === 'destroy') {
    const xp = destroyXp(tuning.upgrades.xp, removed.grade);
    const salvage = (placed.inventory.salvage ?? 0) + xp;
    return { fighter: holdInventory(fighter, { ...placed.inventory, salvage }, tuning), dropped: null, destroyed: { item: removed, xp } };
  }
  fighter = holdInventory(fighter, placed.inventory, tuning);
  return { fighter, dropped: removed ? { kind: itemKind(tuning, removed.name), item: removed } : null, destroyed: null };
}

/**
 * `fighters` after each one's Intent `wield` and `place` (`useInventory`), in every Format the same: a Player changes what it holds anywhere, in a fight too
 * (refused mid-Action). `left` is told what a Fighter dropped or destroyed (never outside a Run). The same array when nobody asks for anything.
 */
export function moveItems(fighters: readonly FighterState[], intents: readonly (Intent | undefined)[], tuning: TuningData, left: (fighter: number, use: InventoryUse) => void = () => undefined): readonly FighterState[] {
  if (!fighters.some((f, i) => f.inventory && (intents[i]?.wield !== undefined || intents[i]?.place))) return fighters;
  return fighters.map((f, i) => {
    const use = useInventory(f, intents[i] ?? {}, tuning);
    if (use.dropped || use.destroyed) left(i, use);
    return use.fighter;
  });
}

/** The bag slot of `inv` holding Key `name` (`EXIT_KEY`, `CELL_KEY`), the first one, or -1 when it holds none. */
export const keySlot = (inv: Pick<Inventory, 'bag'>, name: string): number => inv.bag.findIndex((s) => s?.name === name);

/** `inv` with bag slot `k` emptied: how a Key is spent. */
export const withoutBagSlot = (inv: Inventory, k: number): Inventory => withItem(inv, { kind: 'bag', slot: k }, null);
