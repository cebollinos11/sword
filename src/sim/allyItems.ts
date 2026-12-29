/**
 * What a Run's Players do with their AI allies' inventories (docs/plans/ally-inventory.md). On a Floor every party Fighter holds an inventory: a Player,
 * an AI ally of the Lobby, a Player an AI Takeover has taken, and the Companion. A present Player manages those of the Fighters no Player drives
 * (`managedAllies`) from any distance, through its own Intent: `place` and `use` name an ally's slot by `InventoryRef.of`, `wieldFor` and `buyFor` the ally
 * they are for. An ally's equipped slots change by the Player's own rule (`canChangeSlots`: Idle, on the ground, alive); its bag any time it stands. An AI
 * never asks for any of this: it only uses its own potions (`AllyAi`). Pure.
 */
import type { ArenaGeometry, TuningData } from '../tuning';
import { dropSpots } from './delverLoot';
import type { FloorPlan } from './delver/plan';
import { inDuel } from './duel';
import type { Intent } from './intent';
import { allItems, crossesFighters, handOver, holdInventory, itemKind, placeItem, slotSizes, useInventory, withoutInventory, type Dropped, type Item } from './inventory';
import type { MatchConfig } from './match';
import { presentPlayers } from './party';
import type { Pickup } from './pickups';
import type { FighterState } from './state';

/** Whether `f` stands and fights: in the Duel, HP left. */
const stands = (f: FighterState | undefined): f is FighterState => f !== undefined && inDuel(f) && f.hp > 0;

/**
 * Whether Fighter `i` is an AI ally whose inventory the present Players manage: of Team 0, holding a Run's inventory, and driven by no present Player (an
 * AI ally, a taken-over Player, the Companion). Fallen or not: a fallen one is refused by each act (`managedAllies`).
 */
export function isAlly(config: Pick<MatchConfig, 'teams' | 'humans' | 'players'>, fighters: readonly FighterState[], i: number, away?: readonly number[]): boolean {
  const f = fighters[i];
  return f !== undefined && f.team === 0 && f.inventory !== undefined && !f.inventory.plain && !presentPlayers(config, away).includes(i);
}

/** Whether Player Fighter `player` may act on Fighter `ally`'s inventory this Tick: it is present and stands, and the ally is one (`isAlly`) that stands. */
export function managesAlly(config: Pick<MatchConfig, 'teams' | 'humans' | 'players'>, fighters: readonly FighterState[], player: number, ally: number, away?: readonly number[]): boolean {
  return presentPlayers(config, away).includes(player) && stands(fighters[player]) && stands(fighters[ally]) && isAlly(config, fighters, ally, away);
}

/** What an act on an ally's inventory left behind: an Item `fighter` dropped at its feet, or one destroyed for Player `fighter`'s XP. */
export interface AllyLeft {
  readonly fighter: number;
  readonly dropped?: Dropped;
  readonly destroyed?: { readonly item: Item; readonly xp: number };
}

/**
 * `fighters` after each present Player's `wieldFor` and each `place` that names an ally's slot, Players ascending, so of two on one Item in one Tick the
 * lower has it. An Item dropped from an ally's inventory falls at the ally's feet; one destroyed gives its XP to the Player who destroyed it. `left` is told
 * of both. The same array when nobody asks for anything. Pure.
 */
export function manageAllies(
  fighters: readonly FighterState[],
  intents: readonly (Intent | undefined)[],
  config: Pick<MatchConfig, 'teams' | 'humans' | 'players'>,
  tuning: TuningData,
  away: readonly number[] | undefined,
  left: (what: AllyLeft) => void,
): readonly FighterState[] {
  let out = fighters;
  const set = (changed: ReadonlyMap<number, FighterState>): void => {
    out = out.map((f, k) => changed.get(k) ?? f);
  };
  const manages = (i: number, who: number): boolean => who === i || managesAlly(config, out, i, who, away);
  for (const i of presentPlayers(config, away)) {
    const intent = intents[i];
    if (!intent) continue;
    const { wield, wieldFor, place } = intent;
    if (wield !== undefined && wieldFor !== undefined && managesAlly(config, out, i, wieldFor, away)) {
      const f = out[wieldFor]!;
      const used = useInventory(f, { wield }, tuning).fighter;
      if (used !== f) set(new Map([[wieldFor, used]]));
    }
    if (!place || !crossesFighters(place)) continue;
    const giver = place.from.of ?? i;
    const taker = typeof place.to === 'string' ? giver : (place.to.of ?? i);
    if (!stands(out[i]) || !manages(i, giver) || !manages(i, taker)) continue;
    const from = { kind: place.from.kind, slot: place.from.slot };
    if (typeof place.to !== 'string' && giver !== taker) {
      const handed = handOver(out[giver]!, from, out[taker]!, { kind: place.to.kind, slot: place.to.slot }, tuning);
      if (handed) set(new Map([[giver, handed.giver], [taker, handed.taker]]));
      continue;
    }
    const f = out[giver]!;
    if (place.to === 'destroy') {
      // As its own would be (`useInventory`), but the XP is the Player's who destroys it: an ally has none to spend.
      const used = useInventory(f, { place: { from, to: 'destroy' } }, tuning);
      if (!used.destroyed) continue;
      const kept = placeItem(f.inventory!, { from, to: 'destroy' }, slotSizes(tuning, f.inventory!), (name) => itemKind(tuning, name))!.inventory;
      const me = out[i]!;
      set(new Map([[giver, holdInventory(f, kept, tuning)], [i, { ...me, inventory: { ...me.inventory!, salvage: (me.inventory!.salvage ?? 0) + used.destroyed.xp } }]]));
      left({ fighter: i, destroyed: used.destroyed });
      continue;
    }
    const used = useInventory(f, { place: { from, to: place.to === 'drop' ? 'drop' : { kind: place.to.kind, slot: place.to.slot } } }, tuning);
    if (used.fighter === f) continue;
    set(new Map([[giver, used.fighter]]));
    if (used.dropped) left({ fighter: giver, dropped: used.dropped });
  }
  return out;
}

/**
 * All that Fighter `f` held laid down where it fell, as shared pickups with ids from `firstId` on (`dropSpots`: in its Hall or Passage, off lava, on the
 * floor nearest its height), and the Fighter holding nothing: a Companion that has fallen, which is never revived. Null when it held no inventory. Pure.
 */
export function dropAll(f: FighterState, firstId: number, plan: FloorPlan, arena: ArenaGeometry, tuning: Pick<TuningData, 'battle' | 'weapons' | 'consumables' | 'throwables'>): { readonly fighter: FighterState; readonly pickups: readonly Pickup[] } | null {
  if (!f.inventory) return null;
  const items = allItems(f.inventory);
  const spots = dropSpots(plan, arena, tuning.battle.levels, f.position.x, f.position.z, f.y, items.length);
  const pickups = items.map((item, k): Pickup => ({ id: firstId + k, owner: null, kind: itemKind(tuning, item.name), item, at: spots[k]!, taken: false }));
  return { fighter: withoutInventory(f), pickups };
}
