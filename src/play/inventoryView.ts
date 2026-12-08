/**
 * The inventory screen's view model (docs/plans/dungeon.md, Stage 3): what the Fighter holds in slots, what is wielded or equipped, each Relic's
 * effects in words, a Consumable's (docs/plans/delver.md, Stage 10) in its Relic slot, the Fighter's resulting numbers, and for each action whether
 * the Simulation would act on it now, and if not why. Pure and render only (ADR 0001): the screen (`inventoryScreen.ts`) draws it, and a click becomes
 * the Local Controller's `equip`, `drop` or `use`.
 */
import { buyRefusal, canChangeInventory, canUseConsumable, inDuel, modsOf, slotSizes, upgradeEffects, upgradeRank, xpSpent, type BuyRefusal, type DelverPhase, type FighterState, type InventoryRef, type MatchState } from '../sim';
import { floorOf } from '../sim/delver';
import { fullReveal } from '../sim/delver/reveal';
import { scaleEffects } from '../sim/mods';
import { RELIC_MULTIPLIERS, throwableTuning, THROWING_DAGGERS, weaponByName, type ConsumableEffect, type Rarity, type TuningData, type UpgradeTuning } from '../tuning';
import { relicIcon, throwableIcon, upgradeIcon, weaponIcon } from './icons';
import { consumableWords, relicWords, sightWords } from './loot';
import { daggerCapacity } from './runBuilds';

/** One action on an item: its label, whether the Simulation would act on it now, and the reason when it would not. */
export interface ActionView {
  readonly label: string;
  readonly available: boolean;
  readonly reason: string | null;
}

/**
 * An item held. `marked`: the Weapon wielded or the Relic equipped. `equip` is null for the wielded Weapon, `drop` too (a Fighter keeps one).
 * `use` is a Consumable's main control (its `equip` is null: it is never equipped); null for a Weapon or Relic.
 */
export interface ItemView {
  readonly name: string;
  readonly rarity: Rarity;
  /** The name for a Common item, else `"<name> · <Rarity>"`. */
  readonly label: string;
  /** The item's icon, an inline SVG. */
  readonly icon: string;
  /** A Relic's (or Consumable's) effects in words, scaled by its Rarity; a Weapon's `loot.effects` scaled, then its Rarity damage (counted only while wielded). */
  readonly words: string;
  readonly marked: boolean;
  readonly equip: ActionView | null;
  readonly drop: ActionView | null;
  readonly use: ActionView | null;
}

/** A slot of the inventory: where it is, and what it holds (null: empty). */
export interface SlotView {
  readonly ref: InventoryRef;
  readonly item: ItemView | null;
}

export interface InventoryView {
  readonly weapons: readonly SlotView[];
  /**
   * The equipped Throwable (docs/plans/throwables.md, Stage 5), always filled: the Throwing Daggers (never dropped or taken off), or a Throwing
   * Spear or a Fuma Shuriken, which may be taken off (back to the Throwing Daggers, into a free Relic slot) or dropped.
   */
  readonly throwable: SlotView;
  readonly relics: readonly SlotView[];
  /** How many Relics are equipped of how many may be, as words. */
  readonly relicsEquipped: string;
  /** The Fighter's numbers under its Relics. */
  readonly numbers: readonly { readonly label: string; readonly value: string }[];
  /** Why no action is available right now, or null when they are (the item's own reasons aside). */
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
 * Why the Fighter may not use a Consumable of `effect` now, or null when it may. Mirrors the Simulation (`useConsumables`: while Exploring, a Fighter
 * that still fights and lives, in any Action; refused when the use would do nothing).
 */
export function consumableLock(f: FighterState, effect: ConsumableEffect, delver?: DelverContext): string | null {
  if (!delver) return 'Only in a Run';
  if (delver.phase === 'Descending') return 'Descending';
  if (!canUseConsumable(f)) return 'You have fallen';
  if (effect === 'healFull' && f.hp >= f.maxHp) return 'Already at full HP';
  if (effect === 'revealFloor' && delver.mapped) return 'Floor already mapped';
  if (effect === 'reviveFallen' && !delver.fallen) return 'Nobody has fallen';
  return null;
}

/**
 * Why the Fighter may not change its inventory now, or null when it may. Mirrors the Simulation's rule (`stepDelver` acts on `equip` and
 * `drop` while Exploring, not while Descending, and `canChangeInventory`: the Fighter has an inventory, still fights, lives, is Idle and on
 * the ground); the order of the reasons is the order a player would clear them in. `delver` is the Run's phase; absent outside a Run.
 */
export function inventoryLock(f: FighterState, delver?: DelverContext): string | null {
  if (!delver) return 'Only in a Run';
  if (delver.phase === 'Descending') return 'Descending';
  if (!inDuel(f) || f.hp <= 0) return 'You have fallen';
  if (f.action.kind !== 'Idle') return 'Finish your move';
  if (f.air) return 'Land first';
  // The rule itself, should it grow a condition this list does not name yet.
  return canChangeInventory(f) ? null : 'Not now';
}

/** What `itemInfo` reads of Tuning Data. */
type ItemTuning = Pick<TuningData, 'relics' | 'consumables' | 'dungeon' | 'weapons' | 'dagger' | 'throwables'>;

/**
 * What a Throwable does, in words, for the inventory and a pickup (the Lobby's line says it per Duel, `throwableLine`): how many it carries, what a
 * Hit does, whether it cuts through, and what Blocks it.
 */
export function throwableWords(tuning: Pick<TuningData, 'dagger' | 'throwables'>, name: string): string {
  const t = throwableTuning(tuning, name);
  const hit = t.onHit === 'knockdown' ? 'knocks down' : t.onHit === 'slow' ? 'wounds and slows' : 'staggers';
  const blocked = t.shieldOnly ? 'only a shield Blocks it' : 'any Block stops it';
  return [`carry ${t.count}`, hit, ...(t.pierces ? ['cuts through everyone in its path'] : []), blocked].join(', ');
}

const labelOf = (name: string, rarity: Rarity): string => (rarity === 'Common' ? name : `${name} · ${rarity}`);

/** What an item is and does, for the inventory screen and a pickup's label (`itemInfo`). */
export interface ItemInfo {
  /** Its kind in words: "Weapon", "Relic", "Consumable" or "Throwable". */
  readonly kind: 'Weapon' | 'Relic' | 'Consumable' | 'Throwable';
  /** The name for a Common item, else `"<name> · <Rarity>"`. */
  readonly label: string;
  /** A Weapon's or a Throwable's base damage (`damage`, before its Rarity); null for a Relic or Consumable. */
  readonly damage: number | null;
  /**
   * A Relic's (or Consumable's) effects in words, scaled by its Rarity; a Weapon's `loot.effects` scaled, then its Rarity damage (counted only
   * while wielded). Empty when it has none.
   */
  readonly words: string;
}

/**
 * What the item `name` of `rarity` is and does: `kind` says whether a pickup or a slot holds it as a Weapon or in a Relic slot (a Relic or a
 * Consumable, told apart by Tuning Data). Pure and render only.
 */
export function itemInfo(tuning: ItemTuning, kind: 'weapon' | 'relic' | 'throwable', name: string, rarity: Rarity): ItemInfo {
  const { multipliers, weaponDamage } = tuning.dungeon.loot.rarity;
  const label = labelOf(name, rarity);
  // A Throwable in a Relic slot, on the floor or equipped (docs/plans/throwables.md, Stage 5): its rules, then its Rarity damage as a Weapon's.
  if (kind === 'throwable' || (kind === 'relic' && name !== THROWING_DAGGERS && Object.hasOwn(tuning.throwables, name))) {
    const t = throwableTuning(tuning, name);
    const damage = rarity === 'Common' ? '' : `+${Math.round((weaponDamage[rarity] - 1) * 100)}% damage (${rarity})`;
    return { kind: 'Throwable', label, damage: t.damage, words: [throwableWords(tuning, name), damage].filter(Boolean).join(', ') };
  }
  if (kind === 'weapon') {
    const weapon = weaponByName(tuning, name);
    const effects = relicWords(scaleEffects(weapon.loot?.effects ?? {}, multipliers[rarity]));
    const damage = rarity === 'Common' ? '' : `+${Math.round((weaponDamage[rarity] - 1) * 100)}% damage (${rarity})`;
    return { kind: 'Weapon', label, damage: weapon.damage, words: [effects, damage].filter(Boolean).join(', ') };
  }
  const consumable = tuning.consumables.find((c) => c.name === name);
  if (consumable) return { kind: 'Consumable', label, damage: null, words: consumableWords(consumable.effect) };
  const relic = tuning.relics.find((r) => r.name === name);
  const words = relic ? [relicWords(scaleEffects(relic.effects, multipliers[rarity])), sightWords(relic.sees)].filter(Boolean).join(', ') : '';
  return { kind: 'Relic', label, damage: null, words };
}

/**
 * The lines a pickup's floating label shows under its name, so a Player can weigh an item before stepping on it: what it is (its Rarity when not
 * Common, its kind, a Weapon's base damage), then what it does, when it does anything.
 */
export function pickupInfoLines(tuning: ItemTuning, kind: 'weapon' | 'relic' | 'throwable', name: string, rarity: Rarity): string[] {
  const info = itemInfo(tuning, kind, name, rarity);
  const what = [rarity === 'Common' ? info.kind : `${rarity} ${info.kind}`, info.damage === null ? '' : `${info.damage} damage`].filter(Boolean).join(' · ');
  return info.words ? [what, info.words] : [what];
}

/** A factor as `×1.1` (trailing zeros dropped). */
const factor = (n: number): string => `×${Number(n.toFixed(2))}`;

const action = (label: string, reason: string | null): ActionView => ({ label, available: reason === null, reason });

/**
 * The inventory screen for `fighter` (the local Player's) in a Run (`delver` its phase), or null when it holds no inventory (outside a Run). Slots
 * are sized by `slotSizes` (`dungeon.inventory` and the slot Upgrades); the Weapons and Relics are listed in slot order, which is the order the keys number them.
 */
export function inventoryView(
  fighter: FighterState | undefined,
  tuning: Pick<TuningData, 'relics' | 'consumables' | 'dungeon' | 'dagger' | 'throwables' | 'weapons' | 'upgrades'>,
  delver?: DelverContext,
): InventoryView | null {
  const inv = fighter?.inventory;
  if (!fighter || !inv) return null;
  const sizes = slotSizes(tuning, inv);
  const lock = inventoryLock(fighter, delver);
  const full = inv.equipped.length >= sizes.equippedRelics;

  const weapons: SlotView[] = Array.from({ length: sizes.weapons }, (_, slot) => {
    const ref: InventoryRef = { kind: 'weapon', slot };
    const held = inv.weapons[slot];
    if (held === undefined) return { ref, item: null };
    const { name, rarity } = held;
    const wielded = slot === inv.weapon;
    const { words } = itemInfo(tuning, 'weapon', name, rarity);
    return { ref, item: { name, rarity, label: labelOf(name, rarity), icon: weaponIcon(name), words, marked: wielded, equip: wielded ? null : action('Wield', lock), drop: wielded ? null : action('Drop', lock), use: null } };
  });
  const relics: SlotView[] = Array.from({ length: sizes.relics }, (_, slot) => {
    const ref: InventoryRef = { kind: 'relic', slot };
    const held = inv.relics[slot];
    if (held === undefined) return { ref, item: null };
    const { name, rarity } = held;
    const label = labelOf(name, rarity);
    const consumable = tuning.consumables.find((c) => c.name === name);
    if (name !== THROWING_DAGGERS && Object.hasOwn(tuning.throwables, name)) {
      // A Throwable carried: equipping it swaps it with the one equipped.
      const icon = throwableIcon(throwableTuning(tuning, name).look);
      return { ref, item: { name, rarity, label, icon, words: itemInfo(tuning, 'throwable', name, rarity).words, marked: false, equip: action('Equip', lock), drop: action('Drop', lock), use: null } };
    }
    if (consumable) {
      const item: ItemView = { name, rarity, label, icon: relicIcon(consumable.icon), words: itemInfo(tuning, 'relic', name, rarity).words, marked: false, equip: null, drop: action('Drop', lock), use: action('Use', consumableLock(fighter, consumable.effect, delver)) };
      return { ref, item };
    }
    const relic = tuning.relics.find((r) => r.name === name);
    const on = inv.equipped.includes(slot);
    const equip = on ? action('Unequip', lock) : action('Equip', lock ?? (full ? `Relic slots full (${sizes.equippedRelics} / ${sizes.equippedRelics})` : null));
    return { ref, item: { name, rarity, label, icon: relicIcon(relic?.icon ?? ''), words: itemInfo(tuning, 'relic', name, rarity).words, marked: on, equip, drop: action('Drop', lock), use: null } };
  });

  const thrown = inv.throwable;
  const throwableRef: InventoryRef = { kind: 'throwable', slot: 0 };
  const carried = thrown?.name ?? THROWING_DAGGERS;
  const roomless = inv.relics.length >= sizes.relics ? 'Relic slots full' : null;
  const throwable: SlotView = {
    ref: throwableRef,
    item: {
      name: carried,
      rarity: thrown?.rarity ?? 'Common',
      label: labelOf(carried, thrown?.rarity ?? 'Common'),
      icon: throwableIcon(throwableTuning(tuning, carried).look),
      words: itemInfo(tuning, 'throwable', carried, thrown?.rarity ?? 'Common').words,
      marked: true,
      // The Throwing Daggers are always there: never taken off or dropped. Taking another off needs a free Relic slot.
      equip: thrown ? action('Unequip', lock ?? roomless) : null,
      drop: thrown ? action('Drop', lock) : null,
      use: null,
    },
  };

  const mods = modsOf(fighter);
  return {
    weapons,
    throwable,
    relics,
    relicsEquipped: `${inv.equipped.length} / ${sizes.equippedRelics} equipped`,
    numbers: [
      { label: 'Damage', value: factor(mods.damage) },
      { label: 'Damage taken', value: factor(mods.damageTaken) },
      { label: 'Max HP', value: String(Math.round(fighter.maxHp)) },
      { label: carried === THROWING_DAGGERS ? 'Daggers' : carried, value: `${fighter.daggers} / ${daggerCapacity(tuning, fighter)}` },
    ],
    lock,
  };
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
  equippedRelics: (n) => `${n} Relic${n === 1 ? '' : 's'} equipped`,
  relics: (n) => `${n} Relic slot${n === 1 ? '' : 's'}`,
};

/** The reasons that grey every Buy alike (they do not depend on the Upgrade): the tab's status line says them once. */
const SHARED_REFUSALS: readonly (BuyRefusal | 'outside')[] = ['outside', 'phase', 'player', 'busy', 'fire'];

/** Why a Buy is greyed, in words: `balance` and `cost` for a short balance. */
export function buyRefusalWords(why: BuyRefusal | 'outside', cost: number | null, balance: number): string {
  switch (why) {
    case 'outside':
      return 'Only in a Run';
    case 'phase':
      return 'Not while descending';
    case 'player':
      return 'Only a Player at the keys can buy';
    case 'upgrade':
      return 'No such Upgrade';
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
 * The Upgrades tab for `fighter` (the local Player's), or null when it holds no inventory. Readable anywhere; each Buy is greyed by `delver.buy` (the
 * Simulation's `buyRefusal`) with its reason in words. The balance is the Run's XP less what this Player spent (`xpSpent`). Pure and render only.
 */
export function upgradesView(fighter: FighterState | undefined, tuning: Pick<TuningData, 'dungeon' | 'upgrades'>, delver?: DelverContext): UpgradesView | null {
  const inv = fighter?.inventory;
  if (!fighter || !inv) return null;
  const balance = Math.max(0, Math.floor((delver?.xp ?? 0) - xpSpent(tuning, inv)));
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
 * A cheap string that differs whenever what the screen draws does, for redrawing only on change: the names, Rarities, marks, actions with their
 * availability and reasons, and the numbers. Not the icons (inline SVGs, fixed by the name) nor the effects in words (fixed by the name).
 */
export function inventoryViewKey(view: InventoryView | null): string {
  if (!view) return 'none';
  const slot = (s: SlotView) => (s.item ? `${s.item.name}|${s.item.rarity}|${s.item.marked ? 1 : 0}|${actionKey(s.item.equip)}|${actionKey(s.item.drop)}|${actionKey(s.item.use)}` : '_');
  return [view.lock ?? '', view.relicsEquipped, view.numbers.map((n) => `${n.label}=${n.value}`).join(), view.weapons.map(slot).join(), view.relics.map(slot).join()].join('\n');
}
