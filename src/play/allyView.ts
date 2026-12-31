/**
 * The AI allies on the inventory screen (docs/plans/ally-inventory.md): who the local Player may manage, and whether the Simulation would act on a drag
 * that touches an ally's slot (`InventoryRef.of`). Pure and render only (ADR 0001).
 */
import { canHandOver, companionSlot, crossesFighters, fits, buyRefusal, isAlly, itemAt, itemKind, presentPlayers, type FighterState, type InventoryPlace, type InventoryRef, type MatchState } from '../sim';
import { floorOf, floorTroops } from '../sim/delver';
import type { TuningData } from '../tuning';
import { AREA_WORDS, canPlace, inventoryLock, KIND_WORDS, placeRefusal, type DelverContext } from './inventoryView';

/** An AI ally as the screen shows it: its Fighter's index and state, its tab's name, and its context (its own reasons not to buy, the Player's XP). */
export interface AllyView {
  readonly fighter: number;
  readonly name: string;
  readonly state: FighterState;
  readonly delver: DelverContext;
}

/** The local Player's Fighter and its allies, as a drag may go between them. */
export interface Holders {
  readonly fighter: FighterState | undefined;
  readonly delver: DelverContext | undefined;
  readonly allies: readonly AllyView[];
}

type PlaceTuning = Pick<TuningData, 'dagger' | 'dungeon' | 'upgrades' | 'weapons' | 'consumables' | 'throwables'>;

/** `names`, each one given more than once numbered in order: "Hard AI 1", "Hard AI 2". */
export function numbered(names: readonly string[]): string[] {
  return names.map((name, k) => (names.filter((n) => n === name).length > 1 ? `${name} ${names.slice(0, k + 1).filter((n) => n === name).length}` : name));
}

/**
 * The AI allies whose inventories Player Fighter `me` manages, in Fighter order (`isAlly`: fallen ones too, whose slots are locked), the Companion last
 * under its Troop's name; the others named by `nameOf`. `delver` is `me`'s own context. Empty outside a Run and for anyone who is no present Player.
 */
export function alliesOf(match: MatchState, tuning: TuningData, me: number, delver: DelverContext | undefined, nameOf: (fighter: number) => string): AllyView[] {
  const run = match.delver;
  if (!run || !delver || !presentPlayers(match.config, run.away).includes(me)) return [];
  const { fighters } = match.duel;
  const companion = companionSlot(match.config);
  const plan = floorOf(tuning, match.duel.arena)?.plan;
  const allies = [...match.config.teams.keys(), companion].filter((i) => isAlly(match.config, fighters, i, run.away));
  const names = numbered(allies.map((i) => (i === companion && run.companion ? (floorTroops(tuning.delver).troops[run.companion.troop]?.name ?? 'Prisoner') : nameOf(i))));
  return allies.map((i, k) => ({
    fighter: i,
    name: names[k]!,
    state: fighters[i]!,
    delver: { ...delver, ...(plan && { buy: tuning.upgrades.upgrades.map((_, u) => buyRefusal(tuning, match.config, run, plan, fighters, me, u, i)) }) },
  }));
}

/** `ref` without whose it is: the slot as its own holder names it. */
const own = ({ kind, slot }: InventoryRef): InventoryRef => ({ kind, slot });

/** Whose slots `place` moves between: each one's Fighter and context, and the move as the holder names it when both are one Fighter's. Null: no such ally. */
function sides(h: Holders, place: InventoryPlace) {
  const side = (of: number | undefined): { readonly state: FighterState | undefined; readonly delver: DelverContext | undefined; readonly ally: boolean } | null => {
    if (of === undefined) return { state: h.fighter, delver: h.delver, ally: false };
    const a = h.allies.find((x) => x.fighter === of);
    return a ? { state: a.state, delver: a.delver, ally: true } : null;
  };
  const from = side(place.from.of);
  const to = typeof place.to === 'string' ? from : side(place.to.of);
  const same = typeof place.to === 'string' || place.to.of === place.from.of ? { from: own(place.from), to: typeof place.to === 'string' ? place.to : own(place.to) } : null;
  return from && to ? { from, to, same } : null;
}

/** Whether the Simulation would act on `place` now, whoever's slots it names: `canPlace` for one's own, else `managesAlly` and `canHandOver`. */
export const canPlaceFor = (h: Holders, tuning: PlaceTuning, place: InventoryPlace): boolean => placeForRefusal(h, tuning, place) === null;

/** `f` as it will stand once its move is over: Idle, on the ground. */
const settled = (f: FighterState): FighterState => {
  const { air: _air, ...rest } = f;
  return { ...rest, action: { kind: 'Idle' } } as FighterState;
};

/**
 * Whether `place`, which touches an ally's slot, is refused only for a move the Fighters are making: it would do once they stand Idle, so the screen
 * holds it until then. An ally in a fight is seldom Idle for long, and nobody can time a drag to it.
 */
export function waitsToPlace(h: Holders, tuning: PlaceTuning, place: InventoryPlace): boolean {
  const touches = place.from.of !== undefined || (typeof place.to !== 'string' && place.to.of !== undefined);
  if (!touches || canPlaceFor(h, tuning, place)) return false;
  return canPlaceFor({ ...h, fighter: h.fighter && settled(h.fighter), allies: h.allies.map((a) => ({ ...a, state: settled(a.state) })) }, tuning, place);
}

/** Why `canPlaceFor` would refuse `place`, in a short sentence, or null when it would not. */
export function placeForRefusal(h: Holders, tuning: PlaceTuning, place: InventoryPlace): string | null {
  const refused = (state: FighterState | undefined, delver: DelverContext | undefined, p: InventoryPlace, ally: boolean): string | null =>
    canPlace(state, tuning, delver, p) ? null : (placeRefusal(state, tuning, delver, p, ally) ?? "Can't move that there");
  if (!crossesFighters(place)) return refused(h.fighter, h.delver, place, false);
  if (h.delver?.phase !== 'Exploring') return "Can't change items now";
  if (!h.fighter || h.fighter.hp <= 0 || h.fighter.death) return 'You have fallen';
  const s = sides(h, place);
  if (!s?.from.state || !s.to.state) return 'That ally is gone';
  if (s.from.ally && (s.from.state.hp <= 0 || s.from.state.death)) return 'It has fallen';
  if (s.same) return refused(s.from.state, s.from.delver, s.same, true);
  const to = place.to as InventoryRef;
  if (canHandOver(s.from.state, own(place.from), s.to.state, own(to), tuning)) return null;
  for (const [side, ref] of [[s.from, place.from], [s.to, to]] as const) {
    const fallen = side.state!.hp <= 0 || side.state!.death !== undefined;
    const lock = fallen || ref.kind !== 'bag' ? inventoryLock(side.state!, side.delver, [own(ref)], side.ally) : null;
    if (lock !== null) return `${lock}: can't change equipment now`;
  }
  const item = itemAt(s.from.state.inventory!, own(place.from));
  const other = itemAt(s.to.state.inventory!, own(to));
  if (item && !fits(to.kind, itemKind(tuning, item.name))) return `${KIND_WORDS[itemKind(tuning, item.name)]} doesn't fit the ${AREA_WORDS[to.kind]}`;
  if (other && !fits(place.from.kind, itemKind(tuning, other.name))) return `Swapping would put ${KIND_WORDS[itemKind(tuning, other.name)].toLowerCase()} in the ${AREA_WORDS[place.from.kind]}`;
  return "Can't move that there";
}
