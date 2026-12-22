/**
 * A Delver Run's Keys (docs/plans/keys.md). A Boss Floor's Stairs stay locked once its Boss is down, and a Prisoner Hall's cage stays shut once its
 * guards are down, until a Key unlocks them: the Boss Warband drops the Exit Key and the cage's guard Warband the Cell Key, shared pickups where their
 * last Soldier fell. A Player takes a Key into its bag (`addItem`: the bag only, so a full bag leaves it lying); a Key may be dropped, never destroyed
 * or combined. A Team 0 Fighter holding the Exit Key that stands in the Stairs zone unlocks them, and one holding the Cell Key that stands at the
 * cage's door opens it: the Key is spent. A Fighter that falls drops its Keys where it fell (on the nearest safe floor: `dropSpots`, which keeps off
 * lava). While no Player lives, an AI Fighter of the party (an AI ally, a taken-over Player or the Companion) takes the Exit Key into its `keyBag`, so
 * the Run can go on. A Cell Key left unused in a bag goes down the Stairs with it, and may open a later Floor's cage. Pure.
 */
import type { ArenaGeometry, TuningData } from '../tuning';
import { dropSpots } from './delverLoot';
import { inDuel } from './duel';
import { gradeOneItem, EXIT_KEY, isKey, keySlot, withoutBagSlot, type Item } from './inventory';
import type { MatchConfig, MatchEvent } from './match';
import { presentPlayers, standsWithin } from './party';
import { PICKUP_RADIUS, type Pickup, type PickupAt } from './pickups';
import type { FloorPlan } from './delver/plan';
import type { FighterState } from './state';

/** How near (m, across the ground) to a cage's exit a Fighter holding the Cell Key must stand to open it: the exit is `CAGE_EXIT` (1.5 m) in front of the door. */
export const CAGE_REACH = 1.5;

/** The Keys Fighter `f` holds, in its bag (a Player's) then its key bag (an AI's). */
export function keysOf(f: Pick<FighterState, 'inventory' | 'keyBag'>): Item[] {
  return [...(f.inventory?.bag.filter((s): s is Item => s !== null && isKey(s.name)) ?? []), ...(f.keyBag ?? [])];
}

/** Whether Fighter `f` holds Key `name`. */
export const holdsKey = (f: Pick<FighterState, 'inventory' | 'keyBag'>, name: string): boolean => keysOf(f).some((k) => k.name === name);

/** `keyBag` set to `bag`, the field left out when it is empty. */
function withKeyBag(f: FighterState, bag: readonly Item[]): FighterState {
  const { keyBag: _old, ...rest } = f;
  return bag.length > 0 ? { ...rest, keyBag: bag } : rest;
}

/** Fighter `f` with one Key `name` spent (its bag's first, else its key bag's); the same Fighter when it holds none. */
export function spendKey(f: FighterState, name: string): FighterState {
  if (f.inventory) {
    const k = keySlot(f.inventory, name);
    if (k >= 0) return { ...f, inventory: withoutBagSlot(f.inventory, k) };
  }
  const bag = f.keyBag ?? [];
  const k = bag.findIndex((i) => i.name === name);
  return k < 0 ? f : withKeyBag(f, bag.filter((_, n) => n !== k));
}

/** Fighter `f` holding no Key: its bag's and its key bag's gone. */
function withoutKeys(f: FighterState): FighterState {
  let inventory = f.inventory;
  if (inventory) for (let k = inventory.bag.length - 1; k >= 0; k--) if (inventory.bag[k] && isKey(inventory.bag[k]!.name)) inventory = withoutBagSlot(inventory, k);
  const out = withKeyBag(f, []);
  return inventory === f.inventory ? out : { ...out, inventory: inventory! };
}

/** A shared pickup of Key `name` at `at`, id `id`; `warband` the Warband that dropped it, if one did. */
export function keyPickup(id: number, name: string, at: PickupAt, warband?: number): Pickup {
  return { id, owner: null, kind: 'key', item: gradeOneItem(name), at: { x: at.x, y: at.y, z: at.z }, taken: false, ...(warband === undefined ? {} : { warband }) };
}

/**
 * Every fallen Team 0 Fighter's Keys laid down where it fell (`dropSpots` round it: inside its Hall or Passage, off lava and pillars, on the floor
 * nearest its height), shared, ids from `pickups.length` on, Fighters in index order, each an `ItemDropped`. The same lists when no fallen Fighter holds one. Pure.
 */
export function dropFallenKeys(
  fighters: readonly FighterState[],
  pickups: readonly Pickup[],
  plan: FloorPlan,
  arena: ArenaGeometry,
  tuning: Pick<TuningData, 'battle'>,
  events: MatchEvent[],
): { readonly fighters: readonly FighterState[]; readonly pickups: readonly Pickup[] } {
  let out = fighters;
  let laid = pickups;
  fighters.forEach((f, i) => {
    if (f.team !== 0 || f.death === undefined) return;
    const keys = keysOf(f);
    if (keys.length === 0) return;
    const spots = dropSpots(plan, arena, tuning.battle.levels, f.position.x, f.position.z, f.y, keys.length);
    keys.forEach((key, k) => {
      const p = keyPickup(laid.length, key.name, spots[k]!);
      laid = [...laid, p];
      events.push({ type: 'ItemDropped', fighter: i, kind: 'key', item: p.item, at: p.at });
    });
    out = out.map((g, n) => (n === i ? withoutKeys(g) : g));
  });
  return { fighters: out, pickups: laid };
}

/** Whether `f` stands and fights: in the Duel, not fallen, HP left. */
const stands = (f: FighterState | undefined): f is FighterState => f !== undefined && inDuel(f) && f.hp > 0;

/**
 * The AI Fighters' taking (docs/plans/keys.md): while no present Player stands (`presentPlayers`, alive), a Team 0 Fighter that is no present Player
 * (an AI ally, a taken-over Player, the Companion) standing on an Exit Key lying takes it into its `keyBag`, Fighters ascending, each an `ItemTaken`.
 * The same lists while a Player stands or nothing is taken. Pure.
 */
export function aiTakeKeys(
  pickups: readonly Pickup[],
  fighters: readonly FighterState[],
  config: Pick<MatchConfig, 'teams' | 'humans' | 'players'>,
  events: MatchEvent[],
  away?: readonly number[],
): { readonly fighters: readonly FighterState[]; readonly pickups: readonly Pickup[] } {
  const players = presentPlayers(config, away);
  if (players.some((i) => stands(fighters[i]))) return { fighters, pickups };
  let out = fighters;
  let next = pickups;
  for (const p of pickups) {
    if (p.taken || p.kind !== 'key' || p.item.name !== EXIT_KEY || p.owner !== null) continue;
    const i = out.findIndex((f, n) => f.team === 0 && !players.includes(n) && stands(f) && standsWithin(p.at, PICKUP_RADIUS, f));
    if (i < 0) continue;
    out = out.map((f, n) => (n === i ? withKeyBag(f, [...(f.keyBag ?? []), p.item]) : f));
    next = next.map((q) => (q.id === p.id ? { ...q, taken: true } : q));
    events.push({ type: 'ItemTaken', fighter: i, id: p.id, kind: p.kind, item: p.item });
  }
  return { fighters: out, pickups: next };
}

/** The lowest-index standing Team 0 Fighter holding Key `name` for which `at(f)` holds, or -1. */
export function keyHolderAt(fighters: readonly FighterState[], name: string, at: (f: FighterState) => boolean): number {
  return fighters.findIndex((f) => f.team === 0 && stands(f) && holdsKey(f, name) && at(f));
}

/** Whether `f` stands at cage exit `exit` (`CAGE_REACH`), to open it with the Cell Key. */
export const atCage = (exit: PickupAt, f: Pick<FighterState, 'position' | 'y'>): boolean => standsWithin(exit, CAGE_REACH, f);
