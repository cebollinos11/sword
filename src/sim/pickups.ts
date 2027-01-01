/**
 * A Run's pickups (docs/plans/delver.md, Stage 4): the items lying on the current Floor, `RunState.pickups`. A wiped Warband's drops lie where
 * its last Soldier fell, a Treasure Hall's pedestals stand from the Floor's start (a few a Player; taking one closes the rest for that Player),
 * and an inventory `drop` lays a shared one (`delverLoot.ts` picks and places them). A Player's Fighter takes one by standing on it with room in
 * its inventory. What each holds is a pure pick of (Run seed, Floor, slot), so every peer agrees with nothing sent. They are plain data, hashed
 * and snapshotted with the Run, and gone when the Floor changes. The AI allies never take loot: only `runPlayers`' Fighters do.
 */
import { atLeast, dropBase, dropBonusRow, throwableNames, weaponSpecialNames, type Grade, type GradeTuning, type TuningData } from '../tuning';
import { runPick } from './runPick';
import { inDuel } from './duel';
import { presentPlayers, standsWithin } from './party';
import { addItem, canChangeInventory, consumableOf, holdInventory, slotSizes, withEnchants, type Dropped, type Item } from './inventory';
import type { MatchConfig } from './match';
import type { FighterState } from './state';

/** Where a pickup lies: `y` the ground under it. */
export interface PickupAt {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * One item lying on a Floor: `kind` and `item` (the Weapon, Relic or Consumable, as an Item) as `Dropped`. `owner` is the Player Fighter (a Team 0 index) whose it
 * is, or null for a shared one, which any Player may take (all a Run lays now: a Warband's drops, the pedestals and an inventory drop). `taken` pickups stay in the list, so an `id` (its index in it) is never reused.
 */
export interface Pickup extends Dropped {
  readonly id: number;
  readonly owner: number | null;
  readonly at: PickupAt;
  readonly taken: boolean;
  /** Pedestals only: the `id` of the first of its Treasure Hall's pedestals, which they all share. Each is taken on its own. */
  readonly group?: number;
  /** A dead end's cache only (docs/plans/delver.md, "Dead ends"): it lies on a crate, as a pedestal does, but no map marks it. */
  readonly cache?: true;
  /** A wiped Warband's drop only: the Warband (q) that dropped it. */
  readonly warband?: number;
  /** A drop only: the Fighter that dropped it. It may not take it back until it has stepped off it (else the drop would be undone on the same Tick). */
  readonly by?: number;
}

/** How near (m, across the ground) a Fighter must stand to a pickup to take it: under half the 1.12 m between two spots a Floor lays its pickups on, so each is its own. */
export const PICKUP_RADIUS = 0.5;

/** `runPick` salts of a pickup's item. */
const SALT = { kind: 50, relic: 51, weapon: 52, consumable: 53, throwable: 54, grade: 73, enchanted: 74, enchant: 75, enchantGrade: 76, otherSpecial: 77, special: 78, ownWeapon: 110, ownFighter: 111 } as const;

/** Where a drop comes from: the tier (1-based) of its Floor and the rank of its source, which set how its Grade rolls (`rollGrade`). */
export interface LootSource {
  readonly tier: number;
  readonly rank: 'Fight' | 'Elite' | 'Boss' | 'Pedestal';
}

/**
 * The Grade of the drop in pick slot `slot` of Floor `floor` (docs/plans/item-grades.md, "Drops"): the base Grade of the source's tier (`dropBase`; an
 * Elite's `eliteTierStep` tiers deeper, past the table by its extension rule) plus a bonus, its tier's `drop.bonus` row (the last past the table) walked
 * by one `runPick` draw (salt 73, unused by every other pick) from its whole sum, +0 first; then a Boss's at least that base + `bossMinBonus`, a
 * Pedestal's + `pedestalMinBonus`. No upper bound. Pure.
 */
export function rollGrade(grade: GradeTuning, seed: number, floor: number, slot: number, source: LootSource): Grade {
  const tier = source.tier + (source.rank === 'Elite' ? grade.eliteTierStep : 0);
  const base = dropBase(grade, tier);
  const row = dropBonusRow(grade, tier);
  let u = runPick(seed, floor, slot, SALT.grade, row.reduce((sum, w) => sum + w, 0));
  let bonus = 0;
  while (bonus < row.length - 1 && u >= row[bonus]!) {
    u -= row[bonus]!;
    bonus++;
  }
  const rolled = base + bonus;
  return source.rank === 'Boss' ? atLeast(rolled, base + grade.bossMinBonus) : source.rank === 'Pedestal' ? atLeast(rolled, base + grade.pedestalMinBonus) : rolled;
}

/** Whether the Player Fighter `player` sees (and may take) the pickup: its own and every shared one, not yet taken. The one rule presentation draws pickups by. */
export const pickupVisibleTo = (p: Pick<Pickup, 'owner' | 'taken'>, player: number): boolean => !p.taken && (p.owner === null || p.owner === player);

/** Whether a Fighter stands on `at`: within PICKUP_RADIUS across the ground, within ZONE_HEIGHT over it. */
const standsOn = (at: PickupAt, f: Pick<FighterState, 'position' | 'y'>): boolean => standsWithin(at, PICKUP_RADIUS, f);

/** One of `names` (at least one), by its weight (`weightOf`), `share` (0 to below 1) of the way along them all. */
function weighted(names: readonly string[], weightOf: (name: string) => number, share: number): string {
  const at = share * names.reduce((sum, n) => sum + weightOf(n), 0);
  let edge = 0;
  return names.find((n) => at < (edge += weightOf(n))) ?? names[names.length - 1]!;
}

/**
 * The item for pick slot `slot` of Floor `floor` (the caller's one number for a source, an index and a k: `delverLoot.ts`'s `lootSlot`): a Relic,
 * a Consumable, a Potion (a `heal` Consumable, by its own weight), a Weapon or a Throwable by `dungeon.loot.weights` (that order along the pick, so a Tuning Data without a Consumable or Throwable weight picks as before
 * they were), then a name (a Consumable's by its `lootWeight`), both by `runPick` on (Run seed, Floor, slot); every Weapon of the roster (file order) is in the pool, and every Throwable
 * (`throwableNames`: the Throwing Knives, then data/throwables.json's order; docs/plans/throwables.md, Stage 5). A Weapon's, Relic's, Consumable's or Throwable's Grade is then `rollGrade` for `source` (a Consumable's Grade sets how much it holds, docs/plans/potion-tiers.md). Names in `avoid` (the items already picked for this Player's set)
 * are skipped while others remain. A kind with no names (no Relics, say) is never picked while another has some.
 */
export function pickItemAt(tuning: TuningData, seed: number, floor: number, slot: number, avoid: readonly Dropped[], source: LootSource): Dropped {
  const { Relic, Weapon, Consumable, Potion, Throwable } = tuning.dungeon.loot.weights;
  const pools: readonly (readonly [Exclude<Dropped['kind'], 'key'>, number, readonly string[]])[] = [
    ['relic', Relic, tuning.relics.map((r) => r.name)],
    ['consumable', Consumable, tuning.consumables.filter((c) => c.effect !== 'heal').map((c) => c.name)],
    ['consumable', Potion, tuning.consumables.filter((c) => c.effect === 'heal').map((c) => c.name)],
    ['weapon', Weapon, Object.keys(tuning.weapons)],
    ['throwable', Throwable ?? 0, throwableNames(tuning)],
  ];
  const live = pools.filter(([, weight, names]) => weight > 0 && names.length > 0);
  // Every weighted kind empty: whichever kind has names, Weapons last (the roster is never empty).
  const choices = live.length > 0 ? live : pools.filter(([kind, , names]) => names.length > 0 && kind !== 'throwable');
  const total = live.length > 0 ? live.reduce((sum, [, weight]) => sum + weight, 0) : 0;
  const u = (runPick(seed, floor, slot, SALT.kind, 0x1_0000_0000) / 0x1_0000_0000) * total;
  let edge = 0;
  const [kind, , names] = choices.find(([, weight]) => u < (edge += weight)) ?? choices[choices.length - 1]!;
  const fresh = names.filter((n) => !avoid.some((a) => a.kind === kind && a.item.name === n));
  const from = fresh.length > 0 ? fresh : names;
  const name = kind === 'consumable' ? weighted(from, (n) => consumableOf(tuning, n)?.lootWeight ?? 1, runPick(seed, floor, slot, SALT[kind], 0x1_0000_0000) / 0x1_0000_0000) : from[runPick(seed, floor, slot, SALT[kind], from.length)]!;
  const item: Item = { name, grade: rollGrade(tuning.dungeon.loot.grade, seed, floor, slot, source) };
  return { kind, item: kind === 'weapon' ? withLootSpecial(tuning, seed, floor, slot, withLootEnchant(tuning, seed, floor, slot, source, item)) : item };
}

/** The Weapon an enemy fought with: its kind, and its own Special when it had another than its kind's. */
export interface Wielded {
  readonly weapon: string;
  readonly special?: string;
}

/**
 * The Weapon that pick slot `slot` of Floor `floor` drops in place of `pickItemAt`'s item, from the Weapons `wielded` of the enemies worth it
 * (docs/plans/delver-troops.md, "Its own Weapon"): `dungeon.loot.ownWeapon` percent of the time by the source's rank (`runPick`, salt 110), one of them evenly
 * (salt 111), with the Special it had, at the slot's own Grade (`rollGrade`) and enchanted as any dropped Weapon may be. Null when the roll misses or there is none. Pure.
 */
export function ownWeaponAt(tuning: TuningData, seed: number, floor: number, slot: number, wielded: readonly Wielded[], source: LootSource & { readonly rank: 'Fight' | 'Elite' | 'Boss' }): Dropped | null {
  if (wielded.length === 0 || runPick(seed, floor, slot, SALT.ownWeapon, 100) >= tuning.dungeon.loot.ownWeapon[source.rank]) return null;
  const { weapon, special } = wielded[runPick(seed, floor, slot, SALT.ownFighter, wielded.length)]!;
  const item = withLootEnchant(tuning, seed, floor, slot, source, { name: weapon, grade: rollGrade(tuning.dungeon.loot.grade, seed, floor, slot, source) });
  // An Item names its Special only when it is not its kind's.
  return { kind: 'weapon', item: special === undefined || special === tuning.weapons[weapon]!.special ? item : { ...item, special } };
}

/**
 * A dropped Weapon `item`, with another Special than its kind's by chance (docs/plans/specials.md, "A Weapon's own Special"): `dungeon.loot.otherSpecial`
 * percent, whatever the tier (`runPick`, salt 77), any other Special a Weapon may have (`weaponSpecialNames`: never the bare hands') evenly (salt 78). Unchanged when the roll misses or there is no other. Pure.
 */
function withLootSpecial(tuning: TuningData, seed: number, floor: number, slot: number, item: Item): Item {
  if (runPick(seed, floor, slot, SALT.otherSpecial, 100) >= tuning.dungeon.loot.otherSpecial) return item;
  const own = tuning.weapons[item.name]!.special;
  const others = weaponSpecialNames(tuning.specials).filter((name) => name !== own);
  return others.length === 0 ? item : { ...item, special: others[runPick(seed, floor, slot, SALT.special, others.length)]! };
}

/**
 * A dropped Weapon `item`, enchanted with one Relic by chance (docs/plans/delver.md, "Enchanting Weapons"): `dungeon.loot.grade.enchanted` of its source's
 * tier (the last row past them; twice that for a Boss or a Pedestal, at most 100) in whole percent, drawn by `runPick` (salt 74); the Relic picked evenly from
 * every Relic (salt 75), at a Grade rolled as a drop of the same source (`rollGrade`, on the slot moved by `SALT.enchantGrade` so it is its own draw), so
 * as good as a Relic found beside it, whatever the Weapon's own Grade. One Relic always fits: a Weapon of any Grade holds at least one (`enchantCap`).
 * Unchanged when the roll misses, the table is empty or there are no Relics. Pure.
 */
function withLootEnchant(tuning: TuningData, seed: number, floor: number, slot: number, source: LootSource, item: Item): Item {
  const { enchanted } = tuning.dungeon.loot.grade;
  if (enchanted.length === 0 || tuning.relics.length === 0) return item;
  const base = enchanted[Math.min(enchanted.length - 1, source.tier - 1)]!;
  const chance = Math.min(100, source.rank === 'Boss' || source.rank === 'Pedestal' ? base * 2 : base);
  if (runPick(seed, floor, slot, SALT.enchanted, 100) >= chance) return item;
  const relic = tuning.relics[runPick(seed, floor, slot, SALT.enchant, tuning.relics.length)]!;
  const grade = rollGrade(tuning.dungeon.loot.grade, seed, floor, slot + SALT.enchantGrade * 0x1_0000, source);
  return withEnchants(item, [{ name: relic.name, grade }]);
}

/** A shared pickup for an item a Fighter dropped, at its feet, with id `id` (the next free one): the drop seam's work (`placeDrop`). */
export const droppedPickup = (id: number, drop: Dropped & { readonly fighter: number; readonly at: PickupAt }): Pickup => ({
  id,
  owner: null,
  kind: drop.kind,
  item: drop.item,
  at: { x: drop.at.x, y: drop.at.y, z: drop.at.z },
  taken: false,
  by: drop.fighter,
});

/** An item a Player's Fighter took up, from pickup `id`. */
export interface Taken extends Dropped {
  readonly fighter: number;
  readonly id: number;
}

const withoutBy = ({ by: _by, ...p }: Pickup): Pickup => p;

/**
 * One Tick of taking: a Player's Fighter (`presentPlayers` less those `away`, never an AI ally or a taken-over Fighter, which keeps its inventory but takes no more) that is alive and standing on a
 * pickup it owns or a shared one takes it if it has room (`addItem`): the item joins its inventory (equipped into an empty slot when it may be, `holdInventory` following), the pickup is `taken`. Pickups
 * are visited by `id`, the Players ascending, so two on one shared pickup go to the lower Fighter; a full inventory leaves it lying. A dropper's
 * `by` ends once it stands off its drop. Pure; the same pickups and Fighters when nothing happens.
 */
export function takePickups(
  pickups: readonly Pickup[],
  fighters: readonly FighterState[],
  config: Pick<MatchConfig, 'teams' | 'humans' | 'players'>,
  tuning: TuningData,
  away?: readonly number[],
): { readonly pickups: readonly Pickup[]; readonly fighters: readonly FighterState[]; readonly taken: readonly Taken[] } {
  if (pickups.length === 0) return { pickups, fighters, taken: [] };
  const players = presentPlayers(config, away).filter((i) => fighters[i]?.inventory !== undefined && inDuel(fighters[i]!) && fighters[i]!.hp > 0);
  let held = fighters;
  let next = pickups.map((p) => (p.by !== undefined && !(fighters[p.by] && standsOn(p.at, fighters[p.by]!)) ? withoutBy(p) : p));
  const taken: Taken[] = [];
  for (let id = 0; id < next.length; id++) {
    const p = next[id]!;
    if (p.taken) continue;
    for (const i of players) {
      const f = held[i]!;
      if ((p.owner !== null && p.owner !== i) || p.by === i || !standsOn(p.at, f)) continue;
      // Into an empty slot that equips it while the Fighter may change what it has equipped, else into the bag.
      const inventory = addItem(f.inventory!, p, slotSizes(tuning, f.inventory!), canChangeInventory(f));
      if (!inventory) continue;
      held = held.map((g, k) => (k === i ? holdInventory(g, inventory, tuning) : g));
      next = next.map((q) => (q.id === p.id ? { ...q, taken: true } : q));
      taken.push({ fighter: i, id: p.id, kind: p.kind, item: p.item });
      break;
    }
  }
  return { pickups: next, fighters: held, taken };
}

/** An item a Fighter dropped from its inventory: who, what (a Weapon or Relic Item) and where (its feet). */
export interface DroppedItem extends Dropped {
  readonly fighter: number;
  readonly at: PickupAt;
}

/**
 * THE drop seam: the one place an item a Fighter dropped (Intent `drop`, accepted by `stepDelver`)
 * becomes something in the world: a shared pickup (`owner: null`, any Player may take it) at `drop.at` in `RunState.pickups`, which the dropper
 * cannot take back until it has stepped off it. The drop has left the inventory already (and is reported as an `ItemDropped` event). Pure.
 */
export function placeDrop<R extends { readonly pickups: readonly Pickup[] }>(run: R, drop: DroppedItem): R {
  return { ...run, pickups: [...run.pickups, droppedPickup(run.pickups.length, drop)] };
}
