/**
 * The inventory screen's view model (docs/plans/delver.md, "The inventory"): what the Fighter holds, slot by slot (the equipped Weapon, Relic, Throwable
 * and belt slots, and the bag), what each item is and does in words (shown on hover), and whether the Simulation would act
 * on a drag now (`canPlace`). Pure and render only (ADR 0001): the screen (`inventoryScreen.ts`) draws it, and a drag becomes the Local Controller's `place`.
 */
import { isThrowableItem } from '../sim/inventory';
import { canTransform, consumableSeconds, formByName, bagOnly, EXIT_KEY, isKey, fits, buyRefusal, canChangeSlots, canUseConsumable, consumableCapacity, consumableHp, consumableOf, potionPour, combineWindow, combineItems, combineRefusal, enchantParts, enchantsOf, mainSlot, specialChoice, inDuel, isEnchant, itemAt, itemKind, placeItem, slotSizes, TICK_RATE, upgradeEffects, upgradeRank, wieldedItem, xpSpent, type BuyRefusal, type DelverPhase, type CombineRefusal, type FighterState, type InventoryCombine, type InventoryPlace, type InventoryRef, type Item, type ItemKind, type MatchState, type SlotArea } from '../sim';
import { floorOf } from '../sim/delver';
import { fullReveal } from '../sim/delver/reveal';
import { foldMods, scaleEffects } from '../sim/mods';
import { damageMultiplier, effectMultiplier, enchantCap, RELIC_MULTIPLIERS, throwableTuning, weaponByName, type ConsumableEffect, type Grade, type TuningData, type UpgradeTuning } from '../tuning';
import { itemIcon, specialIcon, upgradeIcon } from './icons';
import { consumableWords, formWords, relicCount, relicWords, sightWords, specialWords, weaponTrait } from './loot';
import { gradedName } from '../render/gradeColours';

/** One action: its label, whether the Simulation would act on it now, and the reason when it would not (the Upgrades tab's Buy). */
export interface ActionView {
  readonly label: string;
  readonly available: boolean;
  readonly reason: string | null;
}

/** An item in a slot: what the slot shows (its icon and name), and what the tooltip next to the cursor says. */
export interface ItemView {
  readonly name: string;
  readonly grade: Grade;
  readonly kind: ItemKind;
  /** Its name and Grade, `"Longsword +7"` (plain at Grade 1), an enchanted Weapon's with its sockets used (`itemLabel`: "Longsword +7 · 3/7 Relics"). */
  readonly label: string;
  /** The name the slot shows under the icon: `name` (the Grade is the icon's badge, the sockets its pips). */
  readonly shownName: string;
  /** How many enchantments a Weapon holds (docs/plans/delver.md, "Enchanting Weapons"), its slot's pips; 0 for any other item. */
  readonly enchants: number;
  /** How many a Weapon may hold (`enchantCap`, one per Grade), shown with `enchants` once it holds any ("✦3/7"); 0 for any other item. */
  readonly sockets: number;
  /** The item's icon, an inline SVG. */
  readonly icon: string;
  /** The tooltip's lines under the label: what it is (`pickupInfoLines`), then any note (why a Consumable cannot be used now, or how to use it). */
  readonly lines: readonly string[];
  /** A Weapon's Special, whose icon stands by its line (`TRAIT_LINE`); absent for a Weapon without one and any other item. */
  readonly special?: string;
  /** The Weapon wielded. */
  readonly marked: boolean;
}

/** A slot of the inventory: where it is, what it holds (null: empty), what it takes (null: anything), and its key or caption. */
export interface SlotView {
  readonly ref: InventoryRef;
  readonly item: ItemView | null;
  readonly accepts: ItemKind | null;
  /** A short caption under the slot: "Main · 1", "Belt · 3"; empty for a bag slot. */
  readonly caption: string;
}

export interface InventoryView {
  /** The main and the secondary Weapon slot. */
  readonly weapons: readonly SlotView[];
  readonly relics: readonly SlotView[];
  /** The Throwable slot (docs/plans/throwables.md, Stage 5): empty, there is nothing to throw. */
  readonly throwable: SlotView;
  readonly belt: readonly SlotView[];
  readonly bag: readonly SlotView[];
  /** A plain inventory (`Inventory.plain`, ADR 0042): nothing may be dropped, destroyed, combined or bought, so the screen leaves those out. */
  readonly plain: boolean;
  /** XP destroying an item of each Grade gives back (`upgrades.xp.destroy`, index Grade - 1). */
  readonly destroyXp: readonly number[];
  /** Why nothing equipped can change right now, or null when it can (moves inside the bag always can). */
  readonly lock: string | null;
}

/**
 * A Delver Run's context for the inventory screen: its phase, and for a Consumable's reasons whether the Floor is all revealed (`mapped`) and whether a
 * Team 0 Fighter has fallen (`fallen`); each absent reads as "no". For the Upgrades tab (docs/plans/delver-xp.md): the party's XP (`RunState.xp`; absent
 * reads as 0) and, per Upgrade in file order, why the local Player may not buy its next rank now (`buyRefusal`, the Simulation's own rule), or null when
 * it may; `buy` absent: every Buy is greyed as outside a Run.
 */
export interface DelverContext {
  readonly phase: DelverPhase;
  readonly mapped?: boolean;
  readonly fallen?: boolean;
  readonly xp?: number;
  readonly buy?: readonly (BuyRefusal | null)[];
}

/** The inventory screen's context of a Delver Run (`match.delver`) for the local Player's Fighter `me`, or undefined outside one. Pure. */
export function delverContextOf(match: MatchState, tuning: TuningData, me = -1): DelverContext | undefined {
  const run = match.delver;
  if (!run) return undefined;
  const plan = floorOf(tuning, match.duel.arena)?.plan;
  const mapped = plan !== undefined && fullReveal(plan).every((w, k) => w === (run.revealed[k] ?? 0));
  const fallen = match.duel.fighters.some((f) => f.team === 0 && f.death !== undefined);
  const buy = plan ? tuning.upgrades.upgrades.map((_, k) => buyRefusal(tuning, match.config, run, plan, match.duel.fighters, me, k)) : undefined;
  return { phase: run.phase, mapped, fallen, xp: run.xp, ...(buy && { buy }) };
}

/**
 * Whether `f` may change what it holds at all: in a Run (`delver`), or holding a plain inventory (`Inventory.plain`, ADR 0042), which changes by the same
 * rules in a Duel and a Battle.
 */
const mayChangeItems = (f: FighterState | undefined, delver: DelverContext | undefined): boolean => delver !== undefined || f?.inventory?.plain === true;

/**
 * Why the Fighter may not use a Consumable of `effect` now, or null when it may. Mirrors the Simulation (`useConsumables`: while Exploring, a Fighter
 * that still fights and lives, in any Action; refused when the use would do nothing).
 */
export function consumableLock(f: FighterState, effect: ConsumableEffect, delver?: DelverContext, ally = false): string | null {
  if (!delver) return 'Only in a Run';
  if (delver.phase === 'Descending') return 'Descending';
  if (!canUseConsumable(f)) return ally ? 'It has fallen' : 'You have fallen';
  if (effect === 'heal' && f.hp >= f.maxHp) return 'Already at full HP';
  if (effect === 'revealFloor' && delver.mapped) return 'Floor already mapped';
  if (effect === 'reviveFallen' && !delver.fallen) return 'Nobody has fallen';
  if (effect === 'transform' && !canTransform(f)) return 'Get free first';
  return null;
}

/**
 * Why the Fighter may not change what it has equipped now, or null when it may. Mirrors the Simulation's rule (`stepDelver` acts on `wield` and
 * `place` while Exploring, not while Descending, and `canChangeSlots`: the Fighter has an inventory, still fights, lives, is Idle and on
 * the ground); the order of the reasons is the order a player would clear them in. `delver` is the Run's phase; absent outside a Run, where
 * only a plain inventory may change.
 * `slots` are the ones it would change, if any are named: with its Weapon lost, not a Weapon slot (`canChangeSlots`). `ally`: worded for an AI ally's Fighter, not the player's own.
 */
export function inventoryLock(f: FighterState, delver?: DelverContext, slots: Parameters<typeof canChangeSlots>[1] = [], ally = false): string | null {
  if (!mayChangeItems(f, delver)) return 'Only in a Run';
  if (delver?.phase === 'Descending') return 'Descending';
  if (!inDuel(f) || f.hp <= 0) return ally ? 'It has fallen' : 'You have fallen';
  if (f.action.kind !== 'Idle') return ally ? 'It is mid-move' : 'Finish your move';
  if (f.air) return ally ? 'It is in the air' : 'Land first';
  // The rule itself, should it grow a condition this list does not name yet.
  return canChangeSlots(f, slots) ? null : 'Not now';
}

/** What `itemInfo` reads of Tuning Data. */
type ItemTuning = Pick<TuningData, 'relics' | 'consumables' | 'forms' | 'dungeon' | 'weapons' | 'dagger' | 'throwables'>;

/**
 * What a Throwable does, in words, for the inventory and a pickup (the Lobby's line says it per Duel, `throwableLine`): how many it carries, what a
 * Hit does, whether it cuts through, and what Blocks it.
 */
export function throwableWords(tuning: Pick<TuningData, 'dagger' | 'throwables'>, name: string): string {
  const t = throwableTuning(tuning, name);
  const hit = t.onHit === 'knockdown' ? 'knocks down' : t.onHit === 'slow' ? 'wounds and slows' : 'staggers';
  if (t.blast?.fuse) return `carry ${t.count}, homes in, sticks and explodes ${t.blast.fuse / TICK_RATE} s later, knocking down everyone near it, you too, any Block turns it aside, but it sticks to a shield`;
  if (t.blast) return `carry ${t.count}, explodes, knocking down everyone near it, you too, a shield stops only the direct hit`;
  const blocked = t.shieldOnly ? 'only a shield Blocks it' : 'any Block stops it';
  return [`carry ${t.count}`, hit, ...(t.pierces ? ['cuts through everyone in its path'] : []), blocked].join(', ');
}

/**
 * An item's label (docs/plans/item-grades.md, "Visuals"): its name and Grade as "+N" (`gradedName`: "Longsword +7", plain at Grade 1), and a Weapon
 * holding `enchants` Relics its sockets used of its `enchantCap` ("Longsword +7 · 3/7 Relics").
 */
export const itemLabel = (name: string, grade: Grade, enchants = 0): string => `${gradedName(name, grade)}${enchants > 0 ? ` · ${relicCount(enchants, enchantCap(grade))}` : ''}`;
const labelOf = (name: string, grade: Grade): string => gradedName(name, grade);

/** An enchantment's tooltip line: the Relic's name and Grade, then its effects in words, scaled by its own Grade. */
function enchantLine(tuning: Pick<TuningData, 'relics' | 'dungeon'>, e: Item): string {
  const relic = tuning.relics.find((r) => r.name === e.name);
  const words = relic ? [relicWords(scaleEffects(relic.effects, effectMultiplier(tuning.dungeon.loot.grade, e.grade))), sightWords(relic.sees)].filter(Boolean).join(', ') : '';
  return `✦ ${labelOf(e.name, e.grade)}${words ? `: ${words}` : ''}`;
}

/** What an item is and does, for the inventory screen and a pickup's label (`itemInfo`). */
export interface ItemInfo {
  /** Its kind in words: "Weapon", "Relic", "Consumable" or "Throwable". */
  readonly kind: 'Weapon' | 'Relic' | 'Consumable' | 'Throwable' | 'Key';
  /** Its label (`itemLabel`): "Longsword +7", "Longsword +7 · 3/7 Relics", plain "Longsword" at Grade 1. */
  readonly label: string;
  /** A Weapon's or a Throwable's base damage (Tuning Data's `damage`, before its Grade); null for a Relic or Consumable. */
  readonly damage: number | null;
  /**
   * The damage it really deals by itself: the base times its Grade's and, for a Weapon, its own effects' and enchantments' (as `inventoryMods` folds
   * them); null as `damage` is. What else its holder has equipped is the character sheet's to count.
   */
  readonly realDamage: number | null;
  /** A Weapon's special move in words (`weaponTrait`); absent for any other item, empty for a Weapon without one. */
  readonly trait?: string;
  /** The Special `trait` names: the Weapon's own, or its kind's (`itemSpecial`). */
  readonly special?: string;
  /**
   * A Relic's (or Consumable's) effects in words, scaled by its Grade; a Weapon's `loot.effects` scaled, then its Grade damage (counted only
   * while wielded). Empty when it has none.
   */
  readonly words: string;
  /** A Weapon's enchantments, one line each (`✦ Whetstone +2: +15% damage`), then how many more it may take; empty for any other item. */
  readonly enchants: readonly string[];
}

/** The Special of the item `name`: a Weapon's own (`special`), or its kind's; undefined for a Weapon without one and any other item. */
export const itemSpecial = (tuning: Pick<TuningData, 'weapons'>, kind: ItemKind, name: string, special?: string): string | undefined =>
  kind === 'weapon' && !isKey(name) ? (special ?? weaponByName(tuning, name).special) : undefined;

/**
 * What the item `name` of Grade `grade` is and does: `kind` says whether it is a Weapon, a Throwable, or else a Relic or a Consumable (told apart by Tuning
 * Data); `special` a Weapon's own Special, absent for its kind's. Pure and render only.
 */
export function itemInfo(tuning: ItemTuning, kind: ItemKind, name: string, grade: Grade, enchants: readonly Item[] = [], special?: string): ItemInfo {
  const grades = tuning.dungeon.loot.grade;
  const label = itemLabel(name, grade, enchants.length);
  const damage = grade === 1 ? '' : `+${Math.round((damageMultiplier(grades, grade) - 1) * 100)}% damage (+${grade})`;
  // A Key (docs/plans/keys.md): what it unlocks.
  if (kind === 'key' || isKey(name)) return { kind: 'Key', label, damage: null, realDamage: null, words: name === EXIT_KEY ? 'Unlocks the Stairs past a beaten Boss' : "Opens a Prisoner Hall's cage", enchants: [] };
  // A Throwable in a Relic slot, on the floor or equipped (docs/plans/throwables.md, Stage 5): its rules, then its Grade damage as a Weapon's.
  if (kind === 'throwable' || (kind !== 'weapon' && isThrowableItem(tuning, name))) {
    const t = throwableTuning(tuning, name);
    return { kind: 'Throwable', label, damage: t.damage, realDamage: t.damage * damageMultiplier(grades, grade), words: [throwableWords(tuning, name), damage].filter(Boolean).join(', '), enchants: [] };
  }
  if (kind === 'weapon') {
    const weapon = weaponByName(tuning, name);
    const own = scaleEffects(weapon.loot?.effects ?? {}, effectMultiplier(grades, grade));
    const relics = enchants.map((e) => ({ effects: scaleEffects(tuning.relics.find((r) => r.name === e.name)?.effects ?? {}, effectMultiplier(grades, e.grade)) }));
    const realDamage = weapon.damage * foldMods([{ effects: own }, ...relics, { effects: { damage: damageMultiplier(grades, grade) } }]).damage;
    const room = enchantCap(grade) - enchants.length;
    const lines = [...enchants.map((e) => enchantLine(tuning, e)), ...(room > 0 && enchants.length > 0 ? [`Room for ${room} more enchantment${room === 1 ? '' : 's'}`] : [])];
    const move = itemSpecial(tuning, kind, name, special);
    return { kind: 'Weapon', label, damage: weapon.damage, realDamage, trait: weaponTrait({ ...weapon, special: move }), ...(move !== undefined && { special: move }), words: [relicWords(own), damage].filter(Boolean).join(', '), enchants: lines };
  }
  const consumable = tuning.consumables.find((c) => c.name === name);
  if (consumable) return { kind: 'Consumable', label, damage: null, realDamage: null, words: consumable.effect === 'transform' ? formWords(formByName(tuning, consumable.form!), consumableSeconds(consumable, grade)) : consumableWords(consumable.effect, consumableCapacity(tuning, { name, grade })), enchants: [] };
  const relic = tuning.relics.find((r) => r.name === name);
  const words = relic ? [relicWords(scaleEffects(relic.effects, effectMultiplier(grades, grade))), sightWords(relic.sees)].filter(Boolean).join(', ') : '';
  return { kind: 'Relic', label, damage: null, realDamage: null, words, enchants: [] };
}

/** Which of `pickupInfoLines` is a Weapon's special move, when it has a Special (`itemSpecial`): its icon stands by that line. */
export const TRAIT_LINE = 1;

/** A number of damage: at most one decimal, as on the character sheet. */
const damageNumber = (n: number): string => String(Number(n.toFixed(1)));

/** An item's damage in words: "34.5 damage (base 30)", or plain "30 damage" when nothing of its own (or, `perks` false, nothing that counts) changes it. */
function damageWords({ damage, realDamage }: ItemInfo, perks: boolean): string {
  if (damage === null || realDamage === null) return '';
  const [base, real] = [damageNumber(damage), damageNumber(perks ? realDamage : damage)];
  return real === base ? `${base} damage` : `${real} damage (base ${base})`;
}

/**
 * The lines a pickup's floating label shows under its name, so a Player can weigh an item before stepping on it: what it is (its kind, a Weapon's or Throwable's damage, `damageWords`), a Weapon's special move, then what it does, when it does anything.
 * `perks` false: a Weapon in a plain inventory, whose own effects do not count (ADR 0042), so they are not listed.
 */
export function pickupInfoLines(tuning: ItemTuning, kind: ItemKind, name: string, grade: Grade, enchants: readonly Item[] = [], special?: string, perks = true): string[] {
  const info = itemInfo(tuning, kind, name, grade, enchants, special);
  const what = [info.kind, damageWords(info, perks)].filter(Boolean).join(' · ');
  return [what, ...(info.trait ? [info.trait] : []), ...(info.words && (perks || kind !== 'weapon') ? [info.words] : []), ...info.enchants];
}

/** How much a part-drunk potion has left of what its Grade holds (docs/plans/potion-tiers.md): "70 of 100 HP left". */
export const hpLeftWords = (tuning: Pick<TuningData, 'consumables'>, item: Item & { readonly hp: number }): string => `${item.hp} of ${consumableCapacity(tuning, item)} HP left`;

/** What a combined Throwable's extra ammo (`Item.ammo`) adds up to: "+2 ammo from combining: carry 3". */
export const ammoWords = (tuning: Pick<TuningData, 'dagger' | 'throwables'>, name: string, ammo: number): string => `+${ammo} ammo from combining: carry ${throwableTuning(tuning, name).count + ammo}`;

const action = (label: string, reason: string | null): ActionView => ({ label, available: reason === null, reason });

/** The keys of the Weapon slots and the belt (`inventoryKeys.ts`), by slot. */
const WIELD_KEY_LABELS = ['1', '2'];
export const BELT_KEY_LABELS: readonly string[] = ['3', '4', '5'];

/** The kind of Item each equipped area takes (the bag: any). */
const ACCEPTS: Readonly<Record<SlotArea, ItemKind | null>> = { weapon: 'weapon', relic: 'relic', throwable: 'throwable', belt: 'consumable', bag: null };

/** The view of `item` as `kind`, its tooltip lines with `notes` after; `plain`: held in a plain inventory (`pickupInfoLines`'s `perks`). */
function itemView(tuning: ItemTuning, kind: ItemKind, item: Item, marked: boolean, notes: readonly string[], plain = false): ItemView {
  const { name, grade } = item;
  const enchants = enchantsOf(item);
  const special = itemSpecial(tuning, kind, name, item.special);
  return { name, grade, kind, label: itemLabel(name, grade, enchants.length), shownName: name, enchants: enchants.length, sockets: kind === 'weapon' ? enchantCap(grade) : 0, icon: itemIcon(tuning, name), lines: [...pickupInfoLines(tuning, kind, name, grade, enchants, item.special, !plain), ...(item.ammo === undefined || plain ? [] : [ammoWords(tuning, name, item.ammo)]), ...notes], ...(special !== undefined && { special }), marked };
}

/**
 * The inventory screen for `fighter` (the local Player's), in a Run (`delver` its phase) or with a plain inventory, or null when it holds none. Slots
 * are sized by `slotSizes` (`dungeon.inventory` and the slot Upgrades), each listed in slot order. `ally`: `fighter` is the AI ally of that Fighter index
 * (docs/plans/ally-inventory.md), so each slot is named as its (`InventoryRef.of`), with no keys, and the notes say what it does itself.
 */
export function inventoryView(
  fighter: FighterState | undefined,
  tuning: Pick<TuningData, 'relics' | 'consumables' | 'forms' | 'dungeon' | 'dagger' | 'throwables' | 'weapons' | 'upgrades'>,
  delver?: DelverContext,
  ally?: number,
): InventoryView | null {
  const inv = fighter?.inventory;
  if (!fighter || !inv) return null;
  const sizes = slotSizes(tuning, inv);
  const isAlly = ally !== undefined;
  const lock = inventoryLock(fighter, delver, [], isAlly);
  const keyed = (label: string | undefined): string => (label && !isAlly ? ` · ${label}` : '');
  const slots = (kind: SlotArea, held: readonly (Item | null)[], size: number, caption: (slot: number) => string): SlotView[] =>
    Array.from({ length: size }, (_, slot) => {
      const ref: InventoryRef = { kind, slot, ...(isAlly && { of: ally }) };
      const item = held[slot];
      const base = { ref, accepts: ACCEPTS[kind], caption: caption(slot) };
      if (!item) return { ...base, item: null };
      const k = itemKind(tuning, item.name);
      const notes: string[] = [];
      if (k === 'consumable' && (kind === 'belt' || kind === 'bag')) {
        const consumable = tuning.consumables.find((c) => c.name === item.name)!;
        const why = consumableLock(fighter, consumable.effect, delver, isAlly);
        const key = isAlly ? (consumable.effect === 'heal' ? 'Drinks it when hurt · right-click: drink now' : 'Right-click: use it now') : kind === 'belt' && BELT_KEY_LABELS[slot] ? `Press ${BELT_KEY_LABELS[slot]} or right-click to use` : 'Right-click to use';
        notes.push(why ? `Cannot use now: ${why}` : key);
        // A part-drunk potion says how much it has left (docs/plans/potion-tiers.md).
        if (item.hp !== undefined) notes.push(hpLeftWords(tuning, { ...item, hp: item.hp }));
      }
      if (isAlly && kind === 'weapon' && slot !== inv.weapon) notes.push('Right-click: take it in hand');
      if (kind === 'bag' && k === 'relic') notes.push('Not equipped, so it does nothing yet: drag it to a Relic slot');
      else if (kind === 'bag' && k !== 'consumable') notes.push('Carried: drag it to an equipped slot to use it');
      return { ...base, item: itemView(tuning, k, item, kind === 'weapon' && slot === inv.weapon, notes, inv.plain) };
    });

  const weapons = slots('weapon', inv.weapons, sizes.weapons, (k) => `${k === 0 ? 'Main' : k === 1 ? 'Secondary' : 'Weapon'}${keyed(WIELD_KEY_LABELS[k])}`);
  const relics = slots('relic', inv.relics, sizes.relics, (k) => (inv.relics[k] ? 'Equipped' : 'Empty'));
  const throwable = slots('throwable', [inv.throwable ?? null], 1, () => 'Ranged')[0]!;
  const belt = slots('belt', inv.belt, sizes.belt, (k) => `Belt${keyed(BELT_KEY_LABELS[k])}`);
  const bag = slots('bag', inv.bag, sizes.bag, () => '');

  return {
    weapons,
    relics,
    throwable,
    belt,
    bag,
    plain: inv.plain === true,
    destroyXp: tuning.upgrades.xp.destroy,
    lock,
  };
}

/** The empty equipped slot that takes the item in bag slot `slot` of `view`, for its Equip button; null for a Consumable (used, not equipped), an empty slot or no room. Pure. */
export function freeSlotFor(view: InventoryView, slot: number): InventoryRef | null {
  const kind = view.bag[slot]?.item?.kind;
  if (kind === undefined || kind === 'consumable') return null;
  return [...view.weapons, ...view.relics, view.throwable].find((s) => s.accepts === kind && !s.item)?.ref ?? null;
}

/** Whether a Relic lies in the bag of `view` while a Relic slot is empty: the screen then points at both, as a carried Relic does nothing. Pure. */
export const relicWaits = (view: InventoryView): boolean => view.bag.some((s, k) => s.item?.kind === 'relic' && freeSlotFor(view, k) !== null);

/**
 * Whether the Simulation would act on `place` now for `fighter`: the move itself (`placeItem`), and, unless it stays in the bag (`bagOnly`), that the Fighter
 * may change what it has equipped (`inventoryLock`). The screen lights the slots a dragged item may go to by it. Pure.
 */
export function canPlace(
  fighter: FighterState | undefined,
  tuning: Pick<TuningData, 'dungeon' | 'upgrades' | 'weapons' | 'consumables' | 'throwables'>,
  delver: DelverContext | undefined,
  place: InventoryPlace,
): boolean {
  const inv = fighter?.inventory;
  if (!fighter || !inv || !mayChangeItems(fighter, delver) || (delver && delver.phase !== 'Exploring')) return false;
  if (!bagOnly(place) && inventoryLock(fighter, delver, [place.from, place.to]) !== null) return false;
  return placeItem(inv, place, slotSizes(tuning, inv), (name) => itemKind(tuning, name)) !== null;
}

/** Each Slot area's name in a sentence. */
export const AREA_WORDS: Readonly<Record<InventoryRef['kind'], string>> = { weapon: 'Weapon slot', relic: 'Relic slot', throwable: 'Throwable slot', belt: 'belt', bag: 'bag' };
export const KIND_WORDS: Readonly<Record<ItemKind, string>> = { weapon: 'A Weapon', relic: 'A Relic', consumable: 'A Consumable', throwable: 'A Throwable', key: 'A Key' };

/**
 * Why `canPlace` would refuse `place`, in a short sentence, or null when it would not. The same checks, in the order a player would clear them: the
 * Run's phase and the Fighter's lock (unless the move stays in the bag), then the move itself.
 */
export function placeRefusal(
  fighter: FighterState | undefined,
  tuning: Pick<TuningData, 'dungeon' | 'upgrades' | 'weapons' | 'consumables' | 'throwables'>,
  delver: DelverContext | undefined,
  place: InventoryPlace,
  ally = false,
): string | null {
  const inv = fighter?.inventory;
  if (!fighter || !inv) return 'No inventory';
  if (!mayChangeItems(fighter, delver) || (inv.plain && typeof place.to === 'string')) return 'Only in a Run';
  if (delver && delver.phase !== 'Exploring') return "Can't change items now";
  if (!bagOnly(place)) {
    const lock = inventoryLock(fighter, delver, [place.from, place.to], ally);
    if (lock !== null) return `${lock}: can't change equipment now`;
  }
  const kindOf = (name: string): ItemKind => itemKind(tuning, name);
  if (placeItem(inv, place, slotSizes(tuning, inv), kindOf) !== null) return null;
  const item = itemAt(inv, place.from);
  if (!item) return null;
  if (place.to === 'destroy' && kindOf(item.name) === 'key') return COMBINE_WORDS.key.replace('combined', 'destroyed');
  if (typeof place.to === 'string') return null;
  const target = place.to;
  if (!fits(target.kind, kindOf(item.name))) return `${KIND_WORDS[kindOf(item.name)]} doesn't fit the ${AREA_WORDS[target.kind]}`;
  const other = itemAt(inv, target);
  if (other && !fits(place.from.kind, kindOf(other.name))) return `Swapping would put ${KIND_WORDS[kindOf(other.name)].toLowerCase()} in the ${AREA_WORDS[place.from.kind]}`;
  return null;
}

/**
 * Why the item in `ref` may not go in a Combine slot beside `other` (null: the other is empty), in a short sentence, or null when it may
 * (`canStageCombine`).
 */
export function stageRefusal(fighter: FighterState | undefined, tuning: Pick<TuningData, 'weapons' | 'consumables' | 'throwables'>, ref: InventoryRef, other: InventoryRef | null): string | null {
  const inv = fighter?.inventory;
  const item = inv && itemAt(inv, ref);
  if (!inv || !item) return null;
  if (canStageCombine(fighter, tuning, ref, other)) return null;
  const kindOf = (name: string): ItemKind => itemKind(tuning, name);
  if (kindOf(item.name) === 'consumable') return COMBINE_WORDS.consumable;
  if (kindOf(item.name) === 'key') return COMBINE_WORDS.key;
  return 'Combine two items of the same name, or put a Weapon beside a Relic';
}

/** Each combine refusal (`combineRefusal`) in words, for the Combine slot. */
const COMBINE_WORDS: Readonly<Record<CombineRefusal, string>> = {
  slot: 'Put two items of the same name, or a Weapon and a Relic, here',
  different: 'The two items differ in name',
  consumable: 'Of the Consumables, only potions can be combined',
  full: 'The Weapon holds all the enchantments it can',
  key: "Keys can't be combined",
};

/**
 * Why the Simulation would not combine the Items in `combine`'s slots now (Intent `combine`), or null when it would: the same rule as `useCombine`
 * (while Exploring, `canChangeSlots`, then `combineRefusal`). The Fighter's lock comes first, as a player would clear it first.
 */
export function combineLock(
  fighter: FighterState | undefined,
  tuning: Pick<TuningData, 'dungeon' | 'upgrades' | 'weapons' | 'consumables' | 'throwables'>,
  delver: DelverContext | undefined,
  combine: InventoryCombine,
): string | null {
  const inv = fighter?.inventory;
  if (!fighter || !inv) return 'No inventory';
  const pour = potionPour(inv, combine, tuning);
  if (pour) return inventoryLock(fighter, delver, [combine.a, combine.b]) ?? (pour.hp === 0 ? 'Both potions are full' : null);
  const why = combineRefusal(inv, combine, slotSizes(tuning, inv), (name) => itemKind(tuning, name));
  // A combine not yet put together says so before anything else.
  if (why === 'slot') return COMBINE_WORDS.slot;
  const lock = inventoryLock(fighter, delver, [combine.a, combine.b]);
  if (lock !== null) return lock;
  return why === null ? null : COMBINE_WORDS[why];
}

/**
 * Whether the item in `ref` may be put in a Combine slot, beside the item in `other` (null: the other Combine slot is empty): it holds a Weapon, Relic or
 * Throwable or a potion (poured, not forged: `potionPour`), and has the other's name (and not the same slot), at any Grades; or (an enchant, docs/plans/delver.md, "Enchanting Weapons") it is a
 * Weapon or Relic and the other an item of the other of the two kinds. Not whether the Fighter may act now: the Combine button says that (`combineLock`).
 */
export function canStageCombine(fighter: FighterState | undefined, tuning: Pick<TuningData, 'weapons' | 'consumables' | 'throwables'>, ref: InventoryRef, other: InventoryRef | null): boolean {
  const inv = fighter?.inventory;
  const item = inv && itemAt(inv, ref);
  if (!inv || !item || (itemKind(tuning, item.name) === 'consumable' && consumableOf(tuning, item.name)?.effect !== 'heal') || itemKind(tuning, item.name) === 'key') return false;
  const enchanting = ['weapon', 'relic'].includes(itemKind(tuning, item.name));
  if (!other) return true;
  const twin = itemAt(inv, other);
  if ((other.kind === ref.kind && other.slot === ref.slot) || twin === null) return false;
  if (enchanting && isEnchant(inv, { a: ref, b: other }, (name) => itemKind(tuning, name))) return true;
  return twin.name === item.name;
}

/**
 * What the Combine button makes of `combine`'s two items: its verb, the made Item's label and Grade, how tight its hammer strikes are,
 * and the slot the made Item goes to (`combineItems`), where the inventory screen marks it new.
 */
export interface CombineOutcome {
  /** `Raise`: a Relic raised in the socket of the Weapon's Relic of its name (docs/plans/item-grades.md, "Weapon Relic sockets"). `Pour`: one potion refilled from another, with no forge. */
  readonly verb: 'Combine' | 'Enchant' | 'Raise' | 'Pour';
  /** The made Item's label; for a socket raise, the Relic's as raised. */
  readonly label: string;
  /** The made Item's Grade; for a socket raise, the Relic's as raised (the Weapon's stays). */
  readonly grade: Grade;
  /** How long each hammer strike's window is, in ms (`combineWindow`): the smaller, the harder. 0 for a `Pour`: it has no strikes. */
  readonly windowMs: number;
  readonly to: InventoryRef;
  /**
   * The Weapon the Fighter would be left wielding should it fail, when the Weapon in hand is one of the two (docs/plans/delver.md, "Combining equipped
   * Weapons"), or null when it would have none left and fight with its fists; absent when the Weapon in hand is not at risk.
   */
  readonly fallback?: Item | null;
  /** A two-Weapon combine: the Relics that would overflow to the bag (`bagged`) and to the floor (`dropped`); each absent when none would. */
  readonly bagged?: readonly Item[];
  readonly dropped?: readonly Item[];
  /** Two Throwables: the extra ammo the one made has (`ammoWords`). */
  readonly ammo?: string;
  /** A `Pour`: the HP that would move, and the HP left in the potion poured from (0: used up). */
  readonly poured?: { readonly hp: number; readonly left: number };
}

/**
 * What combining the items in `combine`'s slots would make (`combineItems`, as it would succeed), with no check of whether it may (`combineLock`): an
 * enchant (`isEnchant`) names the Weapon with one more enchantment; a socket raise the Relic raised in its socket; else the item at the higher Grade + 1,
 * with the Relics a two-Weapon combine would overflow to the bag or floor; each with its strikes' window (`combineWindow`). Null when a slot is empty. Pure.
 */
export function combineOutcome(fighter: FighterState | undefined, tuning: Pick<TuningData, 'dagger' | 'dungeon' | 'upgrades' | 'weapons' | 'consumables' | 'throwables'>, combine: InventoryCombine): CombineOutcome | null {
  const inv = fighter?.inventory;
  const x = inv && itemAt(inv, combine.a);
  const y = inv && itemAt(inv, combine.b);
  if (!inv || !x || !y) return null;
  const pour = potionPour(inv, combine, tuning);
  if (pour) {
    const { result, rest, hp, to } = pour;
    const label = `${labelOf(result.name, result.grade)} ${consumableHp(tuning, result)}/${consumableCapacity(tuning, result)} HP`;
    return { verb: 'Pour', label, grade: result.grade, windowMs: 0, to, poured: { hp, left: rest ? consumableHp(tuning, rest) : 0 } };
  }
  const windowMs = combineWindow(inv, combine, tuning);
  const kindOf = (name: string): ItemKind => itemKind(tuning, name);
  // The Weapon in hand at risk: what a failure leaves wielded.
  const wieldedAtRisk = [combine.a, combine.b].some((r) => r.kind === 'weapon' && r.slot === inv.weapon);
  const fallback = wieldedAtRisk ? { fallback: wieldedItem(combineItems(inv, combine, true, kindOf, slotSizes(tuning, inv)).inventory) } : {};
  const made = combineItems(inv, combine, false, kindOf, slotSizes(tuning, inv));
  const result = made.result!;
  const parts = enchantParts(inv, combine, kindOf);
  if (parts && made.socket !== undefined) {
    const relic = enchantsOf(result)[made.socket]!;
    return { verb: 'Raise', label: labelOf(relic.name, relic.grade), grade: relic.grade, windowMs, to: parts.to, ...fallback };
  }
  if (parts) return { verb: 'Enchant', label: itemLabel(result.name, result.grade, enchantsOf(result).length), grade: result.grade, windowMs, to: parts.to, ...fallback };
  const overflow = { ...(made.bagged ? { bagged: made.bagged } : {}), ...(made.dropped ? { dropped: made.dropped } : {}) };
  return { verb: 'Combine', label: itemLabel(result.name, result.grade, enchantsOf(result).length), grade: result.grade, windowMs, to: mainSlot(combine), ...fallback, ...overflow, ...(result.ammo === undefined ? {} : { ammo: ammoWords(tuning, result.name, result.ammo) }) };
}

/** One of the two Specials a combine may keep: which slot's it is, its name, what it does, and the Weapon it is on now. */
export interface SpecialOption {
  readonly slot: 'a' | 'b';
  readonly name: string;
  /** The Special's icon, an inline SVG; absent for no special move. */
  readonly icon?: string;
  readonly words: string;
  readonly from: string;
}

/**
 * The two Specials to choose from before the Weapons in `combine`'s slots are forged into one (`InventoryCombine.special`), the main Weapon's (`mainSlot`)
 * first; null when there is nothing to choose (`specialChoice`). Pure.
 */
export function specialOptions(fighter: FighterState | undefined, tuning: Pick<TuningData, 'weapons'>, combine: InventoryCombine): readonly [SpecialOption, SpecialOption] | null {
  const choice = fighter?.inventory && specialChoice(fighter.inventory, combine);
  if (!choice) return null;
  const option = (slot: 'a' | 'b'): SpecialOption => {
    const item = choice[slot];
    const name = item.special ?? tuning.weapons[item.name]?.special;
    return { slot, name: name ?? 'No special move', ...(name !== undefined && { icon: specialIcon(name) }), words: specialWords(name), from: labelOf(item.name, item.grade) };
  };
  return mainSlot(combine) === combine.a ? [option('a'), option('b')] : [option('b'), option('a')];
}

/**
 * The Combine slot's note under the button for `outcome` (`combineOutcome`), when nothing refuses it: the strikes' window and what a miss loses (for a
 * socket raise, plainly the whole Weapon and all its Relics), with the Weapon the Fighter would switch to; then the Relics a two-Weapon combine would
 * overflow to the bag and to the floor, or the ammo of the Throwable made. Empty when there is nothing to say.
 */
export function combineNote(outcome: CombineOutcome | null): string {
  if (!outcome) return '';
  if (outcome.poured) return `Moves ${outcome.poured.hp} HP, never fails · ${outcome.poured.left > 0 ? `${outcome.poured.left} HP stays in the other` : 'the other is used up'}`;
  const lost = outcome.verb === 'Raise' ? 'the Weapon and all its Relics are lost' : 'both are lost';
  const switched = outcome.fallback ? `: you'd switch to your ${outcome.fallback.name}` : outcome.fallback === null ? ": you'd have only your fists" : '';
  const names = (items: readonly Item[]): string => items.map((r) => labelOf(r.name, r.grade)).join(', ');
  return [
    `Strike window ${(outcome.windowMs / 1000).toFixed(2)} s · miss one and ${lost}${switched}`,
    outcome.ammo ?? '',
    outcome.bagged ? `To bag: ${names(outcome.bagged)}` : '',
    outcome.dropped ? `To floor: ${names(outcome.dropped)}` : '',
  ]
    .filter((t) => t !== '')
    .join(' · ');
}

/** One row of the Upgrades tab (docs/plans/delver-xp.md, How it works 6). */
export interface UpgradeView {
  /** Its index in `upgrades.upgrades`: what `Intent.buy` sends. */
  readonly index: number;
  readonly name: string;
  /** Its icon, an inline SVG. */
  readonly icon: string;
  /** What one rank gives, in words ("+10% damage", "+1 Relic equipped"). */
  readonly words: string;
  /** The rank held of the max, "2 / 5". */
  readonly rank: string;
  readonly maxed: boolean;
  /** What the next rank makes the total ("+20% → +30% damage", "4 → 5 Relics equipped"); maxed, the total as it is. */
  readonly next: string;
  /** The next rank's XP price; null when maxed. */
  readonly cost: number | null;
  readonly buy: ActionView;
}

/** The Upgrades tab: the local Player's XP balance, the rows, and the reason every Buy is greyed when one reason greys them all (else null). */
export interface UpgradesView {
  readonly balance: number;
  readonly lock: string | null;
  readonly rows: readonly UpgradeView[];
}

/** The `slot` Upgrades' totals in words. */
const SLOT_WORDS: Readonly<Record<NonNullable<UpgradeTuning['slot']>, (n: number) => string>> = {
  relics: (n) => `${n} Relic slot${n === 1 ? '' : 's'}`,
  bag: (n) => `${n} bag slot${n === 1 ? '' : 's'}`,
};

/** The reasons that grey every Buy alike (they do not depend on the Upgrade): the tab's status line says them once. */
const SHARED_REFUSALS: readonly (BuyRefusal | 'outside')[] = ['outside', 'phase', 'player', 'ally', 'busy', 'fire'];

/** Why a Buy is greyed, in words: `balance` and `cost` for a short balance. */
export function buyRefusalWords(why: BuyRefusal | 'outside', cost: number | null, balance: number): string {
  switch (why) {
    case 'outside':
      return 'Only in a Run';
    case 'phase':
      return 'Not while descending';
    case 'player':
      return 'Only a Player at the keys can buy';
    case 'ally':
      return 'Not while either of you has fallen';
    case 'upgrade':
      return 'No such Upgrade';
    case 'rage':
      return 'No use to them: an AI has no Rage';
    case 'busy':
      return 'Not while fighting, in the air or fallen';
    case 'fire':
      return 'Rest at a fire to spend XP';
    case 'maxed':
      return 'Maxed';
    case 'xp':
      return `Not enough XP (need ${cost ?? 0}, have ${balance})`;
  }
}

/**
 * `from → to` with the words they share said once: "+20% damage" and "+30% damage" read "+20% → +30% damage", "heal 5 HP on a kill" and "heal 10 HP
 * on a kill" read "heal 5 → 10 HP on a kill". A leading "+0" (nothing yet) reads "0".
 */
export function arrowWords(from: string, to: string): string {
  const a = from.replace(/^\+0(?=%| )/, '0').split(' ');
  const b = to.split(' ');
  let p = 0;
  while (p < a.length - 1 && p < b.length - 1 && a[p] === b[p]) p++;
  let q = 0;
  while (q < a.length - p - 1 && q < b.length - p - 1 && a[a.length - 1 - q] === b[b.length - 1 - q]) q++;
  return [...a.slice(0, p), ...a.slice(p, a.length - q), '→', ...b.slice(p, b.length - q), ...a.slice(a.length - q)].join(' ');
}

/** Upgrade `k`'s total at `rank`, in words: through `slotSizes` and `upgradeEffects`, the Simulation's own folds, with only Upgrade `k` held. */
function upgradeTotalWords(tuning: Pick<TuningData, 'dungeon' | 'upgrades'>, u: UpgradeTuning, k: number, rank: number): string {
  const inv = { upgrades: tuning.upgrades.upgrades.map((_, n) => (n === k ? rank : 0)) };
  if (u.slot) return SLOT_WORDS[u.slot](slotSizes(tuning, inv)[u.slot]);
  const effect = u.effect!;
  const neutral = (RELIC_MULTIPLIERS as readonly string[]).includes(effect) ? 1 : 0;
  return relicWords({ [effect]: upgradeEffects(tuning, inv)[effect] ?? neutral });
}

/** What one rank of `u` gives, in words. */
function upgradeRankWords(tuning: Pick<TuningData, 'dungeon' | 'upgrades'>, u: UpgradeTuning, k: number): string {
  return u.slot ? `+${SLOT_WORDS[u.slot](u.perRank)}` : upgradeTotalWords(tuning, u, k, 1);
}

/**
 * The Upgrades tab for `fighter` (the local Player's), or null when it holds no inventory, or a plain one (ADR 0042). Readable anywhere; each Buy is greyed by `delver.buy` (the
 * Simulation's `buyRefusal`) with its reason in words. The balance is the Run's XP less what this Player spent (`xpSpent`). For an AI ally's ranks, `payer` is the
 * local Player's Fighter, whose balance it is (docs/plans/ally-inventory.md). Pure and render only.
 */
export function upgradesView(fighter: FighterState | undefined, tuning: Pick<TuningData, 'dungeon' | 'upgrades'>, delver?: DelverContext, payer = fighter): UpgradesView | null {
  const inv = fighter?.inventory;
  if (!fighter || !inv || inv.plain) return null;
  const balance = Math.max(0, Math.floor((delver?.xp ?? 0) - xpSpent(tuning, payer?.inventory ?? inv)));
  let lock: string | null = null;
  const rows = tuning.upgrades.upgrades.map((u, k): UpgradeView => {
    const rank = upgradeRank(inv, k);
    const max = u.costs.length;
    const maxed = rank >= max;
    const cost = maxed ? null : u.costs[rank]!;
    const why: BuyRefusal | 'outside' | null = delver?.buy ? (delver.buy[k] === undefined ? 'upgrade' : delver.buy[k]!) : 'outside';
    const reason = why === null ? null : buyRefusalWords(why, cost, balance);
    if (why !== null && SHARED_REFUSALS.includes(why)) lock ??= reason;
    return {
      index: k,
      name: u.name,
      icon: upgradeIcon(u.name),
      words: upgradeRankWords(tuning, u, k),
      rank: `${rank} / ${max}`,
      maxed,
      next: maxed ? upgradeTotalWords(tuning, u, k, rank) : arrowWords(upgradeTotalWords(tuning, u, k, rank), upgradeTotalWords(tuning, u, k, rank + 1)),
      cost,
      buy: action('Buy', reason),
    };
  });
  return { balance, lock, rows };
}

/** A cheap string that differs whenever what the Upgrades tab draws does (`inventoryViewKey`'s twin). */
export function upgradesViewKey(view: UpgradesView | null): string {
  if (!view) return 'none';
  return [view.balance, view.lock ?? '', ...view.rows.map((r) => `${r.rank}|${actionKey(r.buy)}`)].join('\n');
}

const actionKey = (a: ActionView | null): string => (a ? `${a.label}|${a.available ? 1 : 0}|${a.reason ?? ''}` : '-');

/**
 * A cheap string that differs whenever what the screen draws does, for redrawing only on change: each slot's item, Grade, mark and tooltip lines, the
 * lock (the character sheet has its own key, `characterSheetKey`). Not the icons (inline SVGs, fixed by the name).
 */
export function inventoryViewKey(view: InventoryView | null): string {
  if (!view) return 'none';
  const slot = (s: SlotView) => (s.item ? `${s.item.name}|${s.item.grade}|${s.item.enchants}|${s.item.marked ? 1 : 0}|${s.item.lines.join('/')}` : '_');
  const all = [...view.weapons, ...view.relics, view.throwable, ...view.belt, ...view.bag];
  return [view.lock ?? '', all.map(slot).join()].join('\n');
}
