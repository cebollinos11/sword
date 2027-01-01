/**
 * The Bubble and the Fighter Pool (docs/plans/big-battle.md, Stages 3 and 4; ADR 0020): in a Battle, `SimState.fighters` is a
 * fixed Pool of `battle.bubble.poolSize` slots. The Players' Fighters hold the first (`players` of them); every other slot
 * is unbound (Benched: out of play, not dead) or bound to a Soldier (`FighterState.soldier`, and the Soldier's `crowd.slot`).
 *
 * `stepBubbles` runs at the start of each Battle Tick, before the Fighters step, and decides everything from Simulation
 * positions only, so every peer promotes alike and a Rollback re-simulates it like any other step (ADR 0019's "choices by
 * walking"). In order:
 *  - taking over an ally: a Player's Fighter that fell kills its Soldier if it had taken one over.
 *    Until `takeover.pickSeconds` after its fall it may choose the Troop it comes back as (Intent `troop`, kept in
 *    `BattlePlayer.troop`); then the Soldier it will take over is chosen (`BattlePlayer.next`): the living ally of that Troop (of any
 *    Troop if none is left, or none was chosen) nearest one of its Team's spawns (`takeoverSpawns`), in the Crowd or a promoted ally. `takeover.seconds` after
 *    its fall the Player takes it over (or, if it is gone by then, the one nearest a spawn then; a promoted ally keeps its
 *    Fighter as it stands): it becomes the Player's Fighter in the Player's slot, with the generic
 *    soldier's Weapon and `takeover.hp` HP (and max HP), whatever the Soldier had. The fallen Fighter lies on: the Player's own chosen Fighter in a free Pool
 *    slot to the Battle's end (`BattlePlayer.corpse`), a Soldier it had taken over in the Crowd. With no living ally left
 *    the Player is out: its Fighter just lies there;
 *  - a promoted Fighter that fell kills its Soldier (where it fell, facing its way, 0 HP), and `corpseSeconds` after its
 *    fall its slot frees, the Soldier lying in the Crowd;
 *  - Demotion: a promoted Fighter further than `demote` from every Player's Fighter in play, Idle on the ground, at least
 *    `minPromotedSeconds` after its Promotion, writes its position, heading and HP back to its Soldier and frees its slot;
 *  - Attack Slots: a promoted enemy holding one (`SoldierRole` `Attack`) that a promoted ally engages (one within
 *    `slots.engaged`, nearer it than any Player; each ally engages one enemy at most) lets it go (`Waiting`). Then each Bubble fills its free Attack Slots (at
 *    most `slots.enemies` held at once), nearest its Player first, from its waiting enemies within `promote`: a `Waiting`
 *    Fighter no ally engages takes one back where it stands, and a living Soldier of a Team that has not routed is promoted
 *    into a free Pool slot. A `Waiting` Fighter left with no slot and no ally on it demotes as soon as its Action allows,
 *    wherever it is (it waits at the ring as a Soldier);
 *  - on a Delver Floor (Stealth, docs/plans/delver.md, Stage 3): a Soldier of an unaware Warband (`warbandUnaware`: guarding or patrolling,
 *    not broken) is promoted `Unaware`, holding a place in its Bubble's share but no Attack Slot (aware Soldiers are promoted first). An Unaware
 *    Fighter hurt, Staggered, knocked down or felled alerts its Warband (it CHASES the nearest party Fighter); every Unaware Fighter of a Warband
 *    that is aware now (it saw the party, or was alerted) is `Waiting` and takes a free Attack Slot as any Waiting Fighter;
 *  - allies: an ally whose Bubble has no enemy full Fighter left demotes as soon as its Action allows; each Bubble with an
 *    Attack Slot held promotes its Player's allied Soldiers within `promote`, nearest the slot-holding enemies first, up to
 *    `slots.allies` (`Ally`).
 * A promoted enemy counts in the Bubble of its nearest enemy Player, an ally in its nearest Team-mate's (the lower slot on
 * a tie). Overlapping Bubbles share the Pool: while several are in use, each holds fewer Attack Slots and ally slots
 * (`slots.shared`), so their Players and slots always fit it. Past its share (more Bubbles came into use, or a Fighter
 * came nearer another Bubble's Player), a Bubble's slot-holders farthest from its Player let their Attack Slots go, and its
 * farthest allies demote as soon as they may. A Player who left an online Battle (`BattlePlayer.away`) has no Bubble: an AI
 * drives its Fighter as an ally of its Team, and it takes over no Soldier when it falls. A promoted Fighter starts at guard
 * where its Soldier stands, facing its heading, with its Team and HP, the generic soldier's Weapon (`battle.soldier`), and a
 * Soldier's max HP. On a hand-built map (docs/plans/battle-objectives.md, Stage 4a) a Soldier more than `levels.promote` above or below a
 * Player's Fighter is never promoted into its Bubble (Promotion goes by the distance across the ground, so nobody is promoted through a
 * floor), and a Demotion stands its Soldier on the Walk Surface its Fighter stood on. On a Delver Run's Floor (`crowd.warbands`; docs/plans/delver.md,
 * Stage 3) every distance to a Bubble's centre is the walk (`walkDistance`: through a Wall is a long way round, Infinity where unreached), a promoted
 * Soldier's Fighter takes its `crowd.maxHp`, and no Player takes over a Soldier. There a walk alone would send back Fighters in plain view, so:
 *  - an enemy under an open ledge, whose walk back up is long, is near while it is within reach across the ground (`bubbleReach`), and nobody
 *    is lost while it or the Player is in the air;
 *  - a slot-holder past its Bubble's share goes over to another Bubble near it with room (a fight that moves between two Players) before it lets its
 *    slot go (`shareAttackSlots`), and one that is `Waiting` never demotes inside a Player's `bubble.hold`: it backs off to the ring first;
 *  - a `Waiting` one whose Warband still chases stays a Fighter at the ring, on guard, while the Pool has a free slot for every open Attack Slot
 *    (`stayWaiting`); when it has not, the farthest go back first.
 * Pure.
 */
import * as DMath from '../detMath';
import { bubbleSlots, isGiant, sizedTuning, type BattleTuning, type BubbleSlots, type Size, type TroopTuning, type TuningData } from '../tuning';
import { ropeOut } from './actions';
import { arenaOf } from './arena';
import { battlefieldHeight, battlefieldOf, groundOf, soldierHeight } from './battlefield';
import { secondsToTicks } from './constants';
import { soldierSize, troopOf, walkDistance, walkField, type BattlePlayer, type CrowdState } from './crowd';
import { battleMapOf, inSight } from './destinations';
import type { Battlefield, MapPoint } from './battlefield';
import { inDuel } from './duel';
import { groundBelow } from './ground';
import { sameLevel, trace } from './levels';
import type { Intent } from './intent';
import { troopMods } from './delver/troops';
import { daggerCapacity, isNoMods, storedMods, withoutThrowable, withThrowable, type StoredMods } from './mods';
import { disarmed } from './pose';
import { withWeaponSpecial } from './special';
import type { FighterState, SimState, SoldierRole } from './state';
import { plainInventory, withoutInventory } from './inventory';
import { unmetered } from './rage';
import { standingFighter } from './step';
import { alertWarband, CHASE, soldierPosted, warbandStands, warbandUnaware } from './warband';

/** Whether two Sizes are the same body (absent: the standard one). */
const sameSize = (a: Size | undefined, b: Size | undefined): boolean => (a?.height ?? 1) === (b?.height ?? 1) && (a?.thick ?? 1) === (b?.thick ?? 1);

/** Whether a Pool slot is bound to a Soldier. */
export const isBound = (f: FighterState): boolean => f.soldier !== undefined;

/**
 * Whether Fighter `k` of a Battle, if in play, is a Player's with a Bubble: not bound to a Soldier, and its Player still plays (not
 * `BattlePlayer.away`). A Player's Fighter an AI took over fights on as an ally of its Team, as a promoted Soldier does.
 */
export const bubblePlayer = (duel: SimState, k: number): boolean => duel.fighters[k]?.soldier === undefined && !duel.crowd?.players[k]?.away;

/** An unbound Pool slot: Benched (0 HP, out of play) at the field's centre, wielding the generic soldier's Weapon. */
export function unboundSlot(tuning: TuningData, arena: string): FighterState {
  const geometry = arenaOf(tuning, arena);
  const y = battlefieldOf(tuning.battle, arena)?.heights;
  return { ...standingFighter(tuning, geometry, { position: { x: 0, z: 0 }, y: y ? battlefieldHeight(y, 0, 0) : 0, facing: 0 }, tuning.battle.soldier.weapon, 1), hp: 0, benched: true };
}

/** A Bubble: where its Player's Fighter stands (its feet's height too), its Team, and whether it is in the air. */
interface Centre {
  readonly x: number;
  readonly z: number;
  readonly y: number;
  readonly team: number;
  readonly air: boolean;
}

/** On a Floor, the most (m) a promoted Fighter in sight stands above or below a Player and still counts as near it (`bubbleReach`): two levels and a step. */
const KEEP_RISE = 4.5;

/**
 * Each Bubble: each Player's Fighter (the first `players` slots) still in the fight, but a Player's who left (`BattlePlayer.away`). With none,
 * Fighter `lone`'s (a Delver Run's Companion, docs/plans/prisoner.md) if it is in the fight, so enemies near it still promote and it can fight them.
 */
function bubbleCentres(fighters: readonly FighterState[], players: number, crowd: CrowdState, lone: number): Centre[] {
  const centre = (f: FighterState): Centre => ({ x: f.position.x, z: f.position.z, y: f.y, team: f.team, air: f.air !== undefined });
  const out = fighters.slice(0, players).flatMap((f, k) => (inDuel(f) && !crowd.players[k]?.away ? [centre(f)] : []));
  const alone = lone >= 0 ? fighters[lone] : undefined;
  return out.length === 0 && alone && inDuel(alone) ? [centre(alone)] : out;
}

/** Whether a promoted Fighter may demote: Idle (standing or walking) on the ground, and in no Form (a Soldier has none). */
const demotable = (f: FighterState): boolean => f.action.kind === 'Idle' && !f.air && !f.form;

/**
 * The Bubble (an index into `centres`) nearest whose Player is of Team `team` (`ally`) or of the other Team, or -1 with none. `away(i)` is the
 * distance to Bubble `i` (a Floor's is the walk, Infinity where unreached: such a Bubble is never the nearest).
 */
function nearestCentre(centres: readonly Centre[], team: number, ally: boolean, away: (i: number) => number): number {
  let best = -1;
  let bestD = Infinity;
  centres.forEach((c, i) => {
    if ((c.team === team) !== ally) return;
    const d = away(i);
    if (d < bestD) [best, bestD] = [i, d];
  });
  return best;
}

/** Whether Soldier `s` can be taken over by a Player of Team `team`: a living ally in the Crowd, or a promoted ally (`Ally`) still in the fight; never a Player's. */
function canTakeOver(fighters: readonly FighterState[], crowd: CrowdState, players: number, team: number, s: number): boolean {
  if (s < 0 || s >= crowd.x.length || !crowd.alive[s] || crowd.team[s] !== team) return false;
  const k = crowd.slot[s]!;
  return k < 0 || (k >= players && fighters[k]!.soldier?.role === 'Ally' && inDuel(fighters[k]!) && !inHold(fighters[k]!));
}

/** Whether `f` is held, holds another, was thrown and has yet to land, or is on either end of a hook's rope: each names a slot, so it keeps its own till that is over. */
const inHold = (f: FighterState): boolean => f.thrown !== undefined || f.hookedBy !== undefined || ropeOut(f) || (f.action.kind === 'Hold' && f.action.with !== undefined);

/**
 * Where a fallen Player of Team `team` comes back near: the spawn Objectives its Team owns with no enemy Soldier in their circle,
 * and its Base. A Squad respawns at the same places.
 */
export function takeoverSpawns(crowd: CrowdState, field: Battlefield, team: number): MapPoint[] {
  const out: MapPoint[] = [];
  field.objectives.forEach((site, k) => {
    if (!site.spawn || crowd.objectives.owner[k] !== team) return;
    for (let s = 0; s < crowd.x.length; s++)
      if (crowd.alive[s] && crowd.team[s] !== team && (crowd.x[s]! - site.x) ** 2 + (crowd.z[s]! - site.z) ** 2 <= site.radius * site.radius) return;
    out.push({ x: site.x, z: site.z });
  });
  out.push(field.bases[team as 0 | 1]!);
  return out;
}

/**
 * The living ally Soldier a fallen Player of Team `team` takes over: the one nearest any of `spawns` (`takeoverSpawns`), in the
 * Crowd or a promoted ally (never a Player's), the lowest index on a tie; -1 if there is none.
 */
function nearestAlly(fighters: readonly FighterState[], crowd: CrowdState, players: number, team: number, spawns: readonly MapPoint[], troop?: number): number {
  let best = -1;
  let bestD = Infinity;
  for (let s = 0; s < crowd.x.length; s++) {
    if (!canTakeOver(fighters, crowd, players, team, s)) continue;
    if (troop !== undefined && (crowd.troop[s] ?? 0) !== troop) continue;
    const k = crowd.slot[s]!;
    const at = k >= 0 ? fighters[k]!.position : { x: crowd.x[s]!, z: crowd.z[s]! };
    let d = Infinity;
    for (const p of spawns) d = Math.min(d, (at.x - p.x) ** 2 + (at.z - p.z) ** 2);
    if (d < bestD) [best, bestD] = [s, d];
  }
  return best;
}

/**
 * The ally a fallen Player of Team `team` who chose `troop` (`BattlePlayer.troop`) takes over: the one of that Troop nearest a spawn, or, with
 * none of it left (or no Troop chosen), the one of any Troop nearest a spawn; -1 if there is none.
 */
function chosenAlly(fighters: readonly FighterState[], crowd: CrowdState, players: number, team: number, spawns: readonly MapPoint[], troop: number | undefined): number {
  const own = troop === undefined ? -1 : nearestAlly(fighters, crowd, players, team, spawns, troop);
  return own >= 0 ? own : nearestAlly(fighters, crowd, players, team, spawns);
}

/**
 * How many allies of each Troop (by its index in `battle.troops`) fallen Player `p` could take over now, for the view's choice; all 0 if
 * `p` is no Player of a Battle.
 */
export function takeoverTroops(duel: SimState, p: number, battle: BattleTuning): number[] {
  const counts = battle.troops.map(() => 0);
  const crowd = duel.crowd;
  const f = duel.fighters[p];
  if (!crowd || !f || !crowd.players[p]) return counts;
  const players = crowd.players.length;
  for (let s = 0; s < crowd.x.length; s++) {
    const t = crowd.troop[s] ?? 0;
    if (t < counts.length && canTakeOver(duel.fighters, crowd, players, f.team, s)) counts[t]!++;
  }
  return counts;
}

/**
 * Whether fallen Player `p` may still choose the Troop it comes back as (Intent `troop`): it lies fallen, still plays, and the Soldier it
 * will take over is not yet chosen (`takeover.pickSeconds`), as of Tick `tick` (by default the next one to be stepped).
 */
export function canChooseTroop(duel: SimState, p: number, battle: BattleTuning, tick = duel.tick + 1): boolean {
  const f = duel.fighters[p];
  const record = duel.crowd?.players[p];
  return !!f?.death && !!record && !record.away && tick - f.death.tick < secondsToTicks(battle.takeover.pickSeconds);
}

/**
 * The Soldier fallen Player `p` will take over: the one chosen at `takeover.pickSeconds` (`BattlePlayer.next`) while it can
 * still be, else the one `stepBubbles` would pick now; -1 if there is none (or `p` is no fallen Player). For the view, which
 * flies to it before the takeover.
 */
export function takeoverTarget(duel: SimState, p: number, tuning: TuningData): number {
  const crowd = duel.crowd;
  const f = duel.fighters[p];
  const record = crowd?.players[p];
  if (!crowd || !f?.death || !record || record.away) return -1;
  const players = crowd.players.length;
  if (record.next !== undefined && canTakeOver(duel.fighters, crowd, players, f.team, record.next)) return record.next;
  return chosenAlly(duel.fighters, crowd, players, f.team, takeoverSpawns(crowd, battlefieldOf(tuning.battle, duel.arena)!, f.team), record.troop);
}

/**
 * Each fallen Player's choice of the Troop it comes back as, from its Intent `troop` for Tick `tick` (`BattlePlayer.troop`): taken while
 * `canChooseTroop`, -1 clearing it (whichever ally is nearest a spawn), an index with no Troop ignored. `duel` itself when nothing changes.
 */
function chooseTroops(duel: SimState, players: number, tick: number, tuning: TuningData, intents: readonly (Intent | undefined)[]): SimState {
  const crowd = duel.crowd;
  if (!crowd) return duel;
  let records: BattlePlayer[] | null = null;
  for (let p = 0; p < players; p++) {
    const asked = intents[p]?.troop;
    const record = crowd.players[p];
    if (asked === undefined || !record || !Number.isInteger(asked) || asked < -1 || asked >= tuning.battle.troops.length) continue;
    if ((record.troop ?? -1) === asked || !canChooseTroop(duel, p, tuning.battle, tick)) continue;
    records ??= crowd.players.slice();
    const { troop: _old, ...rest } = record;
    records[p] = asked < 0 ? rest : { ...rest, troop: asked };
  }
  return records ? { ...duel, crowd: { ...crowd, players: records } } : duel;
}

/**
 * A Boss Floor's Boss, for the Bubbles (docs/plans/delver.md, Stage 4): `soldier` is the Boss Soldier's Crowd index (-1: none), and `hold`
 * whether a Player stands in the Boss Hall, while which the Boss's Fighter is never demoted. Derived each Tick, never state.
 */
export interface BossHold {
  readonly soldier: number;
  readonly hold: boolean;
}


const modsCache = new WeakMap<BattleTuning, WeakMap<TuningData['relics'], WeakMap<TuningData['ai'], readonly ({ readonly mods?: StoredMods })[]>>>();

/**
 * A promoted Soldier's Mods per Troop (its Troop's, with its Relics' and then its Quirks' `body` parts on top, `troopMods`), when they change
 * anything: one record per Troop of `tuning.battle`. Folded once per (Battle Tuning, Relics, AI Tuning) triple of objects and kept; derived
 * from Tuning Data, never state.
 */
function troopModsOf(tuning: TuningData): readonly { readonly mods?: StoredMods }[] {
  let byRelics = modsCache.get(tuning.battle);
  if (!byRelics) modsCache.set(tuning.battle, (byRelics = new WeakMap()));
  let byAi = byRelics.get(tuning.relics);
  if (!byAi) byRelics.set(tuning.relics, (byAi = new WeakMap()));
  let made = byAi.get(tuning.ai);
  if (!made)
    byAi.set(
      tuning.ai,
      (made = tuning.battle.troops.map((t) => {
        const folded = troopMods(tuning, t);
        return isNoMods(folded) ? {} : { mods: storedMods(folded) };
      })),
    );
  return made;
}

/**
 * `f`, a Soldier of `troop` made a Fighter: with no Weapon if its Troop is `unarmed` (`disarmed`), else with its Troop's Special on it (`withWeaponSpecial`), and carrying its Troop's Throwable (if any) with a
 * full count of it (docs/plans/throwables.md, Stage 5), before its Troop's Mods: a promoted Soldier is then filled to its count with them
 * (`fullyArmed`), so a Bandolier among its Relics adds one. `f` itself for an armed Troop of the Throwing Knives.
 */
const asTroop = (f: FighterState, troop: Pick<TroopTuning, 'throwable' | 'noThrowable' | 'special' | 'unarmed'>, tuning: TuningData): FighterState => {
  const bare = troop.unarmed ? disarmed(f, tuning) : withWeaponSpecial(f, troop.special, tuning);
  return troop.noThrowable ? withoutThrowable(bare) : troop.throwable ? withThrowable(bare, troop.throwable, tuning) : bare;
};

/** The potion of a Form Soldier `s` of `troop` still carries (`FighterState.potion`). */
const carriedPotion = (troop: Pick<TroopTuning, 'potion'>, crowd: Pick<CrowdState, 'drunk'>, s: number): Pick<FighterState, 'potion'> => (troop.potion && !crowd.drunk?.includes(s) ? { potion: troop.potion } : {});

/** `f`, with its Mods, holding its full count of Throwables (`daggerCapacity`: a Bandolier among its Relics included), as a promoted Soldier starts. */
const fullyArmed = (f: FighterState, tuning: TuningData): FighterState => ({ ...f, daggers: daggerCapacity(tuning, f) });

/**
 * Soldier `s` of `crowd` as a promoted Fighter stands (unbound: the caller binds it): at guard where it stands, facing its heading, with its
 * Team, HP and max HP, its Troop's Weapon and Mods (its Relics folded in), in its own Size, or in `size` (null: the standard body). A Delver traitor
 * takes a Soldier over as this (docs/plans/delver.md, Stage 8a). Pure.
 */
export function promotedFighter(tuning: TuningData, arena: string, crowd: CrowdState, s: number, size?: Size | null): FighterState {
  const field = battlefieldOf(tuning.battle, arena)!;
  const at = { x: crowd.x[s]!, z: crowd.z[s]! };
  const troop = troopOf(tuning.battle, crowd, s);
  const f = asTroop(standingFighter(tuning, arenaOf(tuning, arena), { position: at, y: soldierHeight(field, crowd.surface[s]!, at.x, at.z), facing: crowd.heading[s]! }, troop.weapon, crowd.team[s]!, size === undefined ? soldierSize(crowd, s) : (size ?? undefined)), troop, tuning);
  const mods = troopModsOf(tuning);
  return fullyArmed({ ...f, hp: crowd.hp[s]!, maxHp: crowd.maxHp?.[s] ?? troopOf(tuning.battle, crowd, s).hp, ...(mods[crowd.troop[s] ?? 0] ?? mods[0]!), ...carriedPotion(troop, crowd, s) }, tuning);
}

/** The Crowd's columns as one step writes them: copied (or, for those only replaced whole, taken as they are) on its first edit. */
type CrowdEdit = { -readonly [K in keyof CrowdState]: CrowdState[K] extends readonly number[] ? number[] : CrowdState[K] extends readonly BattlePlayer[] ? BattlePlayer[] : CrowdState[K] };

/**
 * What the phases of one `stepBubbles` share: the state as it came in (`duel`, `before`), its copy-on-write edits (`edit` copies the Pool
 * and the Crowd on its first call; `pool` and `soldiers` read them as they stand so far), and the moves every phase makes. Made afresh each
 * step: nothing in it outlives the step.
 */
interface BubbleStep {
  readonly duel: SimState;
  readonly before: CrowdState;
  readonly players: number;
  /** The Fighter whose Bubble stands while no Player's does (`stepBubbles`' `lone`), or -1. */
  readonly lone: number;
  readonly tick: number;
  readonly tuning: TuningData;
  readonly field: Battlefield;
  readonly edit: () => { fighters: FighterState[]; crowd: CrowdEdit };
  /** The Pool and the Crowd as they stand so far in this step. */
  readonly pool: () => readonly FighterState[];
  readonly soldiers: () => CrowdState;
  /** Soldier `s` takes Fighter `f`'s place (on a hand-built map, on the Walk Surface under its feet), heading and HP, standing, engaged with no one. */
  readonly writeBack: (c: CrowdEdit, s: number, f: FighterState) => void;
  /** An unbound slot's Fighter (the same one all step). */
  readonly free: () => FighterState;
  /** How many slots are unbound and free to promote into. */
  readonly freeSlots: () => number;
  /** Slot `k`'s Fighter goes back to the Crowd: its Soldier takes its place, heading and HP, and the slot is unbound. */
  readonly demote: (k: number) => void;
  /** The Boss's Soldier, or -1. */
  readonly bossSoldier: number;
  readonly isBoss: (f: FighterState) => boolean;
  /** Whether promoted Fighter `f` goes back to the Crowd now if it should: promoted long enough, Idle on the ground and not the held Boss. */
  readonly demotesNow: (f: FighterState) => boolean;
  /** The first unbound (Benched) slot after the Players', or -1. A Player's corpse is neither bound nor Benched: never free. */
  readonly openSlot: () => number;
  /**
   * Soldier `s` as a full Fighter at guard where it stands, facing its heading, with its Team and HP and its Troop's Weapon, in
   * its own Size (`soldierSize`), or in `size` (a Player taking it over keeps the Player's own: absent for the standard body).
   */
  readonly fighterOf: (c: CrowdEdit, s: number, size?: Size | null) => FighterState;
  /** Fighter `f` (a promoted ally a Player takes over) re-made at guard where it stands, with its HP, in a body of `size`. */
  readonly resized: (f: FighterState, size: Size | undefined) => FighterState;
  /** Soldier `s`'s Troop's Mods. */
  readonly modded: (c: CrowdState, s: number) => { readonly mods?: StoredMods };
}

/**
 * The Bubbles' step for the Tick `tick` (the one about to be stepped: `duel.tick + 1`), with the first `players` slots the
 * Players' Fighters. A state without a Crowd is returned as it is. `reserved`: Pool slots no Soldier is promoted into (a Delver Run's traitors',
 * docs/plans/delver.md, Stage 8a). `lone`: a Fighter past the Players' slots (a Delver Run's Companion) whose Bubble stands only while no Player's
 * does, or -1. Its phases, in order: Players take over allies, hurt Unaware Fighters alert their Warbands, the fallen
 * and the far go back to the Crowd, then each Bubble settles its Attack Slots and its allies.
 */
export function stepBubbles(duel: SimState, players: number, tick: number, tuning: TuningData, intents: readonly (Intent | undefined)[] = [], boss?: BossHold, reserved: readonly number[] = [], lone = -1): SimState {
  const chosen = chooseTroops(duel, players, tick, tuning, intents);
  if (chosen !== duel) duel = chosen;
  if (!duel.crowd) return duel;
  const { step, done } = bubbleStep(duel, duel.crowd, players, lone, tick, tuning, boss, reserved);
  takeOverAllies(step);
  const reach = bubbleReach(step);
  if (step.before.warbands) alertHurtUnaware(step);
  settleFallen(step, reach);
  if (reach.centres.length > 0) fillBubbles(step, reach);
  return done();
}

/**
 * `duel` with every promoted Fighter back in the Crowd at once, whatever it is doing: where it stands, with its HP; a fallen one lies there. For a moment
 * nobody can see them (docs/plans/mirror.md: the party is shut in). `players` and `reserved` (the slots it leaves alone: a traitor's) as in `stepBubbles`.
 */
export function clearBubble(duel: SimState, players: number, tuning: TuningData, reserved: readonly number[] = []): SimState {
  if (!duel.crowd) return duel;
  const { step, done } = bubbleStep(duel, duel.crowd, players, -1, duel.tick, tuning, undefined, []);
  duel.fighters.forEach((f, k) => {
    if (k < players || !f.soldier || reserved.includes(k)) return;
    const s = f.soldier.index;
    step.demote(k);
    if (!f.death) return;
    const e = step.edit();
    e.crowd.hp[s] = 0;
    e.crowd.alive[s] = 0;
  });
  return done();
}

/** One `stepBubbles`' shared moves over `duel` (whose Crowd is `before`), and `done`: the state the step's edits make (`duel` if none). */
function bubbleStep(duel: SimState, before: CrowdState, players: number, lone: number, tick: number, tuning: TuningData, boss: BossHold | undefined, reserved: readonly number[]): { step: BubbleStep; done: () => SimState } {
  const { bubble } = tuning.battle;
  const minTicks = secondsToTicks(bubble.minPromotedSeconds);
  const field = battlefieldOf(tuning.battle, duel.arena)!;

  let fighters: FighterState[] | null = null;
  let crowd: CrowdEdit | null = null;
  const edit = () => {
    fighters ??= duel.fighters.slice();
    crowd ??= {
      ...before,
      x: before.x.slice(),
      z: before.z.slice(),
      surface: before.surface.slice(),
      vx: before.vx.slice(),
      vz: before.vz.slice(),
      heading: before.heading.slice(),
      hp: before.hp.slice(),
      team: before.team as number[],
      sizeHeight: before.sizeHeight as number[],
      sizeThick: before.sizeThick as number[],
      troop: before.troop as number[],
      look: before.look as number[],
      target: before.target.slice(),
      engage: before.engage.slice(),
      alive: before.alive.slice(),
      slot: before.slot.slice(),
      squad: before.squad.slice(),
      place: before.place.slice(),
      tickets: before.tickets.slice(),
      players: before.players.slice(),
    };
    return { fighters, crowd };
  };
  const pool = (): readonly FighterState[] => fighters ?? duel.fighters;
  const soldiers = (): CrowdState => crowd ?? before;
  const writeBack = (c: CrowdEdit, s: number, f: FighterState) => {
    c.x[s] = f.position.x;
    c.z[s] = f.position.z;
    const on = groundOf(tuning.battle, field, f.position.x, f.position.z, f.y);
    if (on >= 0) c.surface[s] = on;
    c.heading[s] = f.facing;
    c.hp[s] = f.hp;
    c.vx[s] = 0;
    c.vz[s] = 0;
    c.target[s] = -1;
    c.engage[s] = 0;
  };

  let unbound: FighterState | null = null;
  const free = () => (unbound ??= unboundSlot(tuning, duel.arena));
  const demote = (k: number) => {
    const e = edit();
    const f = e.fighters[k]!;
    writeBack(e.crowd, f.soldier!.index, f);
    e.crowd.slot[f.soldier!.index] = -1;
    e.fighters[k] = free();
  };
  /** Whether `f` is the Boss's Fighter, and whether it is held (a Player stands in the Boss Hall: it never demotes). */
  const bossSoldier = boss ? boss.soldier : -1;
  const isBoss = (f: FighterState) => bossSoldier >= 0 && f.soldier?.index === bossSoldier;
  const held = (f: FighterState) => boss?.hold === true && isBoss(f);
  const demotesNow = (f: FighterState) => tick - f.soldier!.since >= minTicks && demotable(f) && !held(f);
  /** Whether slot `k` is unbound (Benched), after the Players' and not reserved. A Player's corpse is neither bound nor Benched: never free. */
  const isFree = (f: FighterState, k: number): boolean => k >= players && f.benched === true && !isBound(f) && !reserved.includes(k);
  /** The first free slot, or -1. */
  const openSlot = () => pool().findIndex(isFree);
  const freeSlots = () => pool().filter(isFree).length;
  const fighterOf = (c: CrowdEdit, s: number, size?: Size | null): FighterState => {
    const at = { x: c.x[s]!, z: c.z[s]! };
    const geometry = arenaOf(tuning, duel.arena);
    const troop = troopOf(tuning.battle, c, s);
    const f = asTroop(standingFighter(tuning, geometry, { position: at, y: soldierHeight(field, c.surface[s]!, at.x, at.z), facing: c.heading[s]! }, troop.weapon, c.team[s]!, size === undefined ? soldierSize(c, s) : (size ?? undefined)), troop, tuning);
    return { ...f, hp: c.hp[s]!, maxHp: c.maxHp?.[s] ?? troopOf(tuning.battle, c, s).hp };
  };
  /** Fighter `f` (a promoted ally a Player takes over) re-made at guard where it stands, with its HP, in a body of `size`. */
  const resized = (f: FighterState, size: Size | undefined): FighterState => {
    const made = withWeaponSpecial(standingFighter(tuning, arenaOf(tuning, duel.arena), { position: f.position, y: f.y, facing: f.facing }, f.weapon, f.team, size), f.weaponSpecial, tuning);
    return { ...(f.noThrowable ? withoutThrowable(made) : f.throwable ? withThrowable(made, f.throwable, tuning) : made), hp: f.hp, maxHp: f.maxHp };
  };
  const troopMods = troopModsOf(tuning);
  const modded = (c: CrowdState, s: number) => troopMods[c.troop[s] ?? 0] ?? troopMods[0]!;
  const step: BubbleStep = { duel, before, players, lone, tick, tuning, field, edit, pool, soldiers, writeBack, free, demote, bossSoldier, isBoss, demotesNow, openSlot, freeSlots, fighterOf, resized, modded };
  return { step, done: () => (fighters ? { ...duel, fighters, crowd: crowd! } : duel) };
}

/** Taking over an ally: a Player's fallen Fighter kills its Soldier, and later the Player plays on as the nearest living ally. */
function takeOverAllies(step: BubbleStep): void {
  const { duel, before, players, tick, tuning, field, edit, pool, soldiers, writeBack, free, openSlot, fighterOf, resized } = step;
  const takeoverTicks = secondsToTicks(tuning.battle.takeover.seconds);
  const pickTicks = secondsToTicks(tuning.battle.takeover.pickSeconds);
  const takeoverHp = tuning.battle.takeover.hp;
  for (let p = 0; p < players; p++) {
    const f = duel.fighters[p]!;
    const record = before.players[p];
    if (!f.death || !record) continue;
    if (record.soldier >= 0 && soldiers().alive[record.soldier]) {
      const e = edit();
      writeBack(e.crowd, record.soldier, f);
      e.crowd.hp[record.soldier] = 0;
      e.crowd.alive[record.soldier] = 0;
    }
    // A Player who left takes over no one: an AI drives its Fighter, and it just lies there.
    if (record.away || tick - f.death.tick < pickTicks) continue;
    const chosen = record.next !== undefined && canTakeOver(pool(), soldiers(), players, f.team, record.next) ? record.next : -1;
    if (tick - f.death.tick < takeoverTicks) {
      // The Soldier to take over is chosen (and the view flies to it): kept while it can still be taken, chosen again if not.
      if (chosen >= 0) continue;
      const pick = chosenAlly(pool(), soldiers(), players, f.team, takeoverSpawns(soldiers(), field, f.team), record.troop);
      if (pick < 0 || pick === record.next) continue;
      const e = edit();
      e.crowd.players[p] = { ...record, next: pick };
      continue;
    }
    const s = chosen >= 0 ? chosen : chosenAlly(pool(), soldiers(), players, f.team, takeoverSpawns(soldiers(), field, f.team), record.troop);
    if (s < 0) continue;
    const e = edit();
    const k = e.crowd.slot[s]!;
    // The Player keeps its own Size (its fallen Fighter's), whatever the Soldier's.
    const own = f.size ?? null;
    if (k >= 0) {
      // A promoted ally: its Fighter, as it stands, becomes the Player's; its slot frees. One of another Size stands at guard where it was, re-made in the Player's.
      const { soldier: _binding, mods: _mods, ...ally } = e.fighters[k]!;
      e.fighters[p] = sameSize(ally.size, f.size) ? ally : resized(ally, f.size);
      e.fighters[k] = free();
    } else e.fighters[p] = fighterOf(e.crowd, s, own);
    // The Player comes back fresh: `takeover.hp`, whatever the Soldier had left, with the Rage it fell with, and holds what the Soldier held.
    const taken = e.fighters[p]!;
    e.fighters[p] = { ...taken, hp: takeoverHp, maxHp: takeoverHp, ...(f.rage ? { rage: f.rage } : {}), ...(f.inventory ? { inventory: plainInventory(taken) } : {}) };
    // The Soldier is the Player's body now: its impostor (once it falls) is drawn in the Player's Size too.
    e.crowd.sizeHeight = e.crowd.sizeHeight.slice();
    e.crowd.sizeThick = e.crowd.sizeThick.slice();
    e.crowd.sizeHeight[s] = f.size?.height ?? 1;
    e.crowd.sizeThick[s] = f.size?.thick ?? 1;
    e.crowd.slot[s] = p;
    // A taken-over Soldier leaves its Squad (a free agent, as Players are): the Squad goes on one short.
    e.crowd.squad[s] = -1;
    let corpse = record.corpse;
    if (record.soldier >= 0) e.crowd.slot[record.soldier] = -1;
    else {
      corpse = openSlot();
      if (corpse >= 0) e.fighters[corpse] = withoutInventory(unmetered(f));
    }
    const { next: _next, ...rest } = record;
    e.crowd.players[p] = { ...rest, soldier: s, taken: record.taken + 1, corpse } satisfies BattlePlayer;
  }
}

/** Where the Bubbles stand this step (one per Player still in the fight), each one's share of the Pool, and the distances to them. */
interface BubbleReach {
  readonly centres: readonly Centre[];
  /** Each Bubble's slots, shrunk while several are in use so they share the Pool. */
  readonly budget: BubbleSlots;
  /** Whether this is a Delver Floor (distances are walks). */
  readonly floor: boolean;
  /**
   * The distance from a promoted Fighter to Bubble `b`'s Player: the walk on a Floor (Infinity unreached), else across the ground. A walk goes down a
   * ledge but not up it, so on a Floor one in sight (or straight down a ledge) no more than `KEEP_RISE` above or below is no further than across the ground (`promote` at the
   * least: those that can walk there come first); and while either is in the air, whose floor below may be far off or lava, than the straight way.
   */
  readonly awayFighter: (b: number, f: FighterState) => number;
  /** The same for Soldier `s` in the Crowd (nobody in the air; one off the walk is near only where the Player could drop straight to it, never under its floor). A Soldier whose Warband stands on its ground (`warbandStands`), in the Crowd or promoted, is as near as the straight way: it looks and throws over a drop or lava. */
  readonly awaySoldier: (b: number, s: number) => number;
}

function bubbleReach(step: BubbleStep): BubbleReach {
  const { duel, before, players, lone, tick, tuning, field, pool, soldiers } = step;
  const { slots, bubble, levels } = tuning.battle;
  const centres = bubbleCentres(pool(), players, soldiers(), lone);
  // Each Bubble's slots, shrunk while several are in use so they share the Pool.
  const budget = bubbleSlots(slots, centres.length);
  // On a Floor (docs/plans/delver.md, Stage 3) everything the Bubble measures is by walking: each Bubble's field is built once (`fieldToward` keeps it).
  const map = before.warbands !== undefined && centres.length > 0 ? battleMapOf(tuning.battle, duel.arena) : null;
  const walks = map && centres.map((c) => walkField(tuning.battle, map, c.x, c.z, c.y));
  const away = (b: number, x: number, z: number, s: number): number => (walks ? walkDistance(walks[b]!, x, z, s) : DMath.hypot(x - centres[b]!.x, z - centres[b]!.z));
  // On a Floor each (Fighter, Bubble) walk is found once a step (a Fighter's state is replaced, never edited, so it is the key).
  const walked = new WeakMap<FighterState, number[]>();
  const stands = (s: number): boolean => walks !== null && warbandStands(soldiers(), soldiers().squad[s]!, tick);
  const straight = (b: number, x: number, z: number): number => DMath.hypot(x - centres[b]!.x, z - centres[b]!.z);
  const awaySoldier = (b: number, s: number): number => {
    const c = soldiers();
    const [x, z, on] = [c.x[s]!, c.z[s]!, c.surface[s]!];
    if (stands(s)) return straight(b, x, z);
    const d = away(b, x, z, on);
    if (!walks || d <= bubble.promote || straight(b, x, z) > bubble.promote || centres[b]!.air) return d;
    return dropsTo(b, x, z, on) ? bubble.promote : d;
  };
  /** Whether Bubble `b`'s Player could walk or drop straight to (x, z) on Walk Surface `on`. */
  const dropsTo = (b: number, x: number, z: number, on: number): boolean => {
    const c = centres[b]!;
    const from = groundOf(tuning.battle, field, c.x, c.z, c.y);
    const to = from < 0 || on < 0 ? -1 : trace(field.arena, levels, from, c.x, c.z, x, z, true);
    return to >= 0 && sameLevel(field.arena, levels, to, on, x, z);
  };
  /** `awayFighter` on a Floor, from the walk `d`. */
  const near = (b: number, f: FighterState, d: number, on: number): number => {
    const c = centres[b]!;
    const { x, z } = f.position;
    const flat = straight(b, x, z);
    if (d <= flat || flat > bubble.demote) return d;
    if (f.air || c.air) return flat;
    if (d <= bubble.promote || Math.abs(f.y - c.y) > KEEP_RISE || !(inSight(map!.fields, c.x, c.z, x, z, 0, c.y, f.y) || dropsTo(b, x, z, on))) return d;
    return Math.min(d, Math.max(flat, bubble.promote));
  };
  const awayFighter = (b: number, f: FighterState): number => {
    if (f.soldier && stands(f.soldier.index)) return straight(b, f.position.x, f.position.z);
    if (!walks) return away(b, f.position.x, f.position.z, -1);
    let row = walked.get(f);
    if (!row) walked.set(f, (row = []));
    if (row[b] !== undefined) return row[b];
    const on = groundOf(tuning.battle, field, f.position.x, f.position.z, f.y);
    return (row[b] = near(b, f, away(b, f.position.x, f.position.z, on), on));
  };
  return { centres, budget, floor: walks !== null, awayFighter, awaySoldier };
}

/**
 * On a Floor (Stealth): an Unaware promoted Soldier that was hurt (its HP below its Soldier's, kept from its Promotion), Staggered, knocked
 * down or felled alerts its Warband, which chases the nearest party Fighter to it; and so one whose Warband stands on its ground (`warbandStands`).
 */
function alertHurtUnaware(step: BubbleStep): void {
  const { duel, before, players, tick, tuning, edit, soldiers } = step;
  for (let k = players; k < duel.fighters.length; k++) {
    const f = duel.fighters[k]!;
    if (f.soldier?.role !== 'Unaware') continue;
    const s = f.soldier.index;
    const q = before.squad[s]!;
    if (!warbandUnaware(soldiers(), tuning.battle, q) && !warbandStands(soldiers(), q, tick)) continue;
    if (!(f.death !== undefined || f.hp < before.hp[s]! || f.action.kind === 'Stagger' || f.action.kind === 'Knockdown')) continue;
    let quarry = -1;
    let near = Infinity;
    duel.fighters.forEach((o, j) => {
      if (o.team === f.team || !inDuel(o)) return;
      const d = DMath.hypot(o.position.x - f.position.x, o.position.z - f.position.z);
      if (d < near) [quarry, near] = [j, d];
    });
    const e = edit();
    e.crowd.warbands = alertWarband(e.crowd.warbands!, q, quarry, tick);
  }
}

/** A promoted Soldier that fell dies in the Crowd too, and its corpse's slot frees after `corpseSeconds`; one far from every Bubble demotes. */
function settleFallen(step: BubbleStep, reach: BubbleReach): void {
  const { duel, before, players, tick, tuning, edit, writeBack, free, demote, demotesNow } = step;
  const { centres, awayFighter } = reach;
  const { bubble } = tuning.battle;
  const corpseTicks = secondsToTicks(bubble.corpseSeconds);
  const farFromAll = (f: FighterState) => centres.every((_, b) => awayFighter(b, f) > bubble.demote);
  for (let k = players; k < duel.fighters.length; k++) {
    const f = duel.fighters[k]!;
    const s = f.soldier?.index;
    if (s === undefined) continue;
    if (f.death) {
      if (before.alive[s]) {
        const e = edit();
        writeBack(e.crowd, s, f);
        e.crowd.hp[s] = 0;
        e.crowd.alive[s] = 0;
      }
      if (tick - f.death.tick >= corpseTicks) {
        const e = edit();
        e.crowd.slot[s] = -1;
        e.fighters[k] = free();
      }
    } else if (demotesNow(f) && farFromAll(f)) demote(k);
  }
}

/** What `fillBubbles`' phases share: the promoted Fighters and their roles and Bubbles, the ally pairs, and promotion into a slot. */
interface SlotStep {
  /** The promoted Fighters still fighting (bound, not fallen), as slots. */
  readonly promoted: () => number[];
  readonly roleOf: (k: number) => SoldierRole;
  /** The Bubble a promoted Fighter counts in: the one it went over to this step (`moveTo`), else an enemy's nearest enemy Player's, an ally's nearest Team-mate's. */
  readonly bubbleOf: (k: number) => number;
  /** Slot `k`'s Fighter counts in Bubble `b` for the rest of the step. */
  readonly moveTo: (k: number, b: number) => void;
  readonly engagedByAlly: (k: number) => boolean;
  /** Slot `k`'s Fighter takes `role`. */
  readonly assign: (k: number, role: SoldierRole) => void;
  /** Soldier `s` takes slot `k` as a Fighter at guard, holding `role`. */
  readonly promote: (s: number, k: number, role: SoldierRole) => void;
  /** Whether Soldier `s` may promote into Bubble `b`, as an ally of its Player or an enemy. */
  readonly promotable: (s: number, b: number, ally: boolean) => boolean;
  /** A Bubble's promoted Fighters of `role`, nearest its Player first (the lower slot on a tie). */
  readonly nearestIn: (b: number, role: SoldierRole) => number[];
}

/** Each Bubble settles its Attack Slots (the share, then the free ones filled), sends idle Waiting Fighters back, and then its allies. */
function fillBubbles(step: BubbleStep, reach: BubbleReach): void {
  const { tick, tuning, soldiers, pool, demote, demotesNow } = step;
  const ss = slotStep(step, reach);
  const { promoted, roleOf, assign, engagedByAlly } = ss;
  // An Unaware Fighter whose Warband is aware now (it saw the party, or was alerted) and does not stand on its ground waits for an Attack Slot.
  for (const k of promoted()) if (roleOf(k) === 'Unaware' && !soldierPosted(soldiers(), tuning.battle, pool()[k]!.soldier!.index, tick)) assign(k, 'Waiting');
  // A slot-holding enemy a promoted ally engages lets its Attack Slot go.
  for (const k of promoted()) if (roleOf(k) === 'Attack' && engagedByAlly(k)) assign(k, 'Waiting');
  shareAttackSlots(step, reach, ss);
  fillAttackSlots(step, reach, ss);
  // A Waiting Fighter with no slot and no ally on it goes back to the Crowd as soon as it may, to wait at the ring (on a Floor once it is out of every
  // Player's `hold`, and only where it cannot stay a Fighter there: `stayWaiting`).
  const inHold = (f: FighterState): boolean => reach.floor && reach.centres.some((c) => c.team !== f.team && DMath.hypot(c.x - f.position.x, c.z - f.position.z) < tuning.battle.bubble.hold && Math.abs(c.y - f.y) < tuning.battle.levels.height);
  const idle = promoted().filter((k) => roleOf(k) === 'Waiting' && demotesNow(pool()[k]!) && !engagedByAlly(k) && !inHold(pool()[k]!));
  const staying = new Set(stayWaiting(step, reach, ss, idle));
  for (const k of idle) if (!staying.has(k)) demote(k);
  fillAllies(step, reach, ss);
}

/** A Fighter whose walk to a Player is this much (m) longer than the straight way is round a corner from it (or a Wall is between them): it does not stay a Fighter there. */
const ROUND_ABOUT = 3;

/**
 * Which of the Waiting Fighters `idle` stay Fighters, at the ring, rather than go back to the Crowd in the party's sight: on a Floor, one whose Warband
 * still chases, within `promote` of a Player by a walk about as short as the straight way (`ROUND_ABOUT`). They only take what the Pool can spare: a
 * free slot is left for every open Attack Slot, and when there are fewer the farthest go back first (the higher slot on a tie).
 */
function stayWaiting(step: BubbleStep, reach: BubbleReach, ss: SlotStep, idle: readonly number[]): number[] {
  const { tuning, pool, soldiers, freeSlots } = step;
  const { centres, budget, floor, awayFighter } = reach;
  const { warbands, squad } = soldiers();
  if (!floor || !warbands || idle.length === 0) return [];
  const { promoted, roleOf } = ss;
  const near: { k: number; d: number }[] = [];
  for (const k of idle) {
    const f = pool()[k]!;
    if (warbands.mode[squad[f.soldier!.index]!] !== CHASE) continue;
    const b = nearestCentre(centres, f.team, false, (i) => awayFighter(i, f));
    if (b < 0) continue;
    const d = awayFighter(b, f);
    if (d <= tuning.battle.bubble.promote && d <= DMath.hypot(centres[b]!.x - f.position.x, centres[b]!.z - f.position.z) + ROUND_ABOUT) near.push({ k, d });
  }
  const held = promoted().filter((k) => roleOf(k) === 'Attack' || roleOf(k) === 'Unaware').length;
  const open = Math.max(0, budget.enemies * centres.length - held);
  // Those that do not stay leave their slots free too.
  const over = Math.max(0, open - freeSlots() - (idle.length - near.length));
  return near
    .sort((p, q) => p.d - q.d || p.k - q.k)
    .slice(0, Math.max(0, near.length - over))
    .map((n) => n.k);
}

function slotStep(step: BubbleStep, reach: BubbleReach): SlotStep {
  const { duel, players, tick, tuning, field, edit, pool, soldiers, isBoss, fighterOf, modded } = step;
  const { centres, awayFighter, awaySoldier } = reach;
  const { bubble, slots } = tuning.battle;
  const promoted = (): number[] => {
    const out: number[] = [];
    pool().forEach((f, k) => {
      if (k >= players && isBound(f) && inDuel(f)) out.push(k);
    });
    return out;
  };
  const roleOf = (k: number): SoldierRole => pool()[k]!.soldier!.role;
  const moved = new Map<number, number>();
  const moveTo = (k: number, b: number) => void moved.set(k, b);
  const bubbleOf = (k: number) => {
    const over = moved.get(k);
    if (over !== undefined) return over;
    const f = pool()[k]!;
    return nearestCentre(centres, f.team, f.soldier!.role === 'Ally', (i) => awayFighter(i, f));
  };
  const engaged = allyPairs(pool, promoted, roleOf, centres, slots);
  const engagedByAlly = (k: number) => engaged.has(k);
  const assign = (k: number, role: SoldierRole) => {
    const e = edit();
    const f = e.fighters[k]!;
    e.fighters[k] = { ...f, soldier: { ...f.soldier!, role } };
  };
  const promote = (s: number, k: number, role: SoldierRole) => {
    const e = edit();
    e.fighters[k] = { ...fullyArmed({ ...fighterOf(e.crowd, s), ...modded(e.crowd, s) }, tuning), ...carriedPotion(troopOf(tuning.battle, e.crowd, s), e.crowd, s), soldier: { index: s, since: tick, role } };
    e.crowd.slot[s] = k;
  };
  /**
   * Whether Soldier `s`'s Fighter, in its own Size, would keep its footing: a body promoted into another (on its level) is pushed apart
   * from it at once, and where that push (taken whole) would carry it off its floor (at a lava pit's edge it carried it in) it waits
   * until there is room. On open ground it promotes as it stands.
   */
  let arenaGeometry: ReturnType<typeof arenaOf> | null = null;
  const geometry = () => (arenaGeometry ??= arenaOf(tuning, duel.arena));
  const roomFor = (s: number): boolean => {
    // The open field's heightfield has no ledges.
    if (!field.heights.walk) return true;
    const c = soldiers();
    const x = c.x[s]!;
    const z = c.z[s]!;
    const y = soldierHeight(field, c.surface[s]!, x, z);
    const own = sizedTuning(tuning, soldierSize(c, s)).fighter;
    const { stepUp, snapDown } = tuning.fall;
    return pool().every((o) => {
      if (!inDuel(o)) return true;
      const other = sizedTuning(tuning, o.size).fighter;
      if (Math.abs(o.y - y) >= (o.y > y ? own.height : other.height)) return true;
      const dx = x - o.position.x;
      const dz = z - o.position.z;
      const d = DMath.hypot(dx, dz);
      const overlap = own.radius + other.radius - d;
      if (overlap <= 0) return true;
      const [ux, uz] = d > 1e-9 ? [dx / d, dz / d] : [1, 0];
      const g = groundBelow(geometry(), x + ux * overlap, z + uz * overlap, y + stepUp);
      return g !== null && g.y >= y - snapDown;
    });
  };
  /**
   * Whether Soldier `s` may promote into Bubble `b`, as an ally of its Player or an enemy: in the Crowd, living, its Team not
   * routed, within `promote` of the Player's Fighter and no nearer another Bubble of that kind; on a hand-built map, no more than
   * `levels.promote` above or below it (never through a floor), or `posts.hold.down` for one that stands on its ground; and where its Fighter has room (`roomFor`).
   */
  const upTo = (s: number): number => {
    const promote = tuning.battle.levels.promote;
    return warbandStands(soldiers(), soldiers().squad[s]!, tick) ? Math.max(promote, tuning.delver.floor.posts?.hold?.down ?? 0) : promote;
  };
  const promotable = (s: number, b: number, ally: boolean) => {
    const c = soldiers();
    const centre = centres[b]!;
    if (!c.alive[s] || c.slot[s]! >= 0 || c.rout?.team === c.team[s] || (c.team[s] === centre.team) !== ally) return false;
    // A giant (docs/plans/delver-giants.md) is a Fighter from as far as one stays promoted, its impostor being too coarse near by.
    if (awaySoldier(b, s) > (isGiant(soldierSize(c, s)) ? Math.max(bubble.promote, bubble.demote - 1) : bubble.promote)) return false;
    if (field.heights.walk && Math.abs(soldierHeight(field, c.surface[s]!, c.x[s]!, c.z[s]!) - centre.y) > upTo(s)) return false;
    if (!roomFor(s)) return false;
    return nearestCentre(centres, c.team[s]!, ally, (i) => awaySoldier(i, s)) === b;
  };
  const nearestIn = (b: number, role: SoldierRole) => {
    const far = (k: number) => awayFighter(b, pool()[k]!);
    return promoted()
      .filter((k) => roleOf(k) === role && bubbleOf(k) === b)
      .sort((p, q) => Number(!isBoss(pool()[p]!)) - Number(!isBoss(pool()[q]!)) || far(p) - far(q) || p - q);
  };
  return { promoted, roleOf, bubbleOf, moveTo, engagedByAlly, assign, promote, promotable, nearestIn };
}

/**
 * The promoted enemies a promoted ally engages, one enemy to an ally: an ally within `slots.engaged` of an enemy, nearer
 * it than any Player's Fighter, pairs with it. Pairs are made closest first, but an enemy already Waiting before one
 * still holding a slot, so a pair holds while it lasts (then the lower slots). Decided once a step, from where they stand.
 */
function allyPairs(pool: () => readonly FighterState[], promoted: () => number[], roleOf: (k: number) => SoldierRole, centres: readonly Centre[], slots: BattleTuning['slots']): Set<number> {
  const engaged = new Set<number>();
  const pairs: { k: number; a: number; d: number; held: number }[] = [];
  const live = promoted();
  for (const k of live) {
    const f = pool()[k]!;
    if (roleOf(k) === 'Ally') continue;
    let player = Infinity;
    for (const c of centres) if (c.team !== f.team) player = Math.min(player, DMath.hypot(c.x - f.position.x, c.z - f.position.z));
    for (const a of live) {
      const g = pool()[a]!;
      if (roleOf(a) !== 'Ally' || g.team === f.team) continue;
      const d = DMath.hypot(g.position.x - f.position.x, g.position.z - f.position.z);
      if (d <= slots.engaged && d < player) pairs.push({ k, a, d, held: roleOf(k) === 'Waiting' ? 0 : 1 });
    }
  }
  pairs.sort((p, q) => p.held - q.held || p.d - q.d || p.k - q.k || p.a - q.a);
  const busy = new Set<number>();
  for (const { k, a } of pairs) {
    if (engaged.has(k) || busy.has(a)) continue;
    engaged.add(k);
    busy.add(a);
  }
  return engaged;
}

/**
 * No Bubble holds more than its share (as when more Bubbles come into use, or a slot-holder comes nearer another Bubble's Player):
 * the slot-holders farthest from its Player let their Attack Slots go. Unaware Fighters count against the share too (they take an
 * Attack Slot once their Warband is alerted): those past it go back to the Crowd as soon as they may. On a Floor one past the share first goes
 * over to the nearest other Bubble within `promote` of it with room, and so does a `Waiting` one whose own Bubble is full; but no more than a lone
 * Player's share (`slots.enemies`) stay on one Player this way.
 */
function shareAttackSlots(step: BubbleStep, reach: BubbleReach, ss: SlotStep): void {
  const { tuning, pool, demote, demotesNow } = step;
  const { centres, budget, floor, awayFighter } = reach;
  const { promoted, roleOf, bubbleOf, moveTo, engagedByAlly, assign, nearestIn } = ss;
  /** Whether Bubble `b` holds fewer than its share. */
  const room = (b: number): boolean => promoted().filter((k) => (roleOf(k) === 'Attack' || roleOf(k) === 'Unaware') && bubbleOf(k) === b).length < budget.enemies;
  /** How many of each Bubble's own went over to another this step. */
  const gone = centres.map(() => 0);
  /** Whether slot `k`'s Fighter, with `others` on the same Player before it, went over to another Bubble. */
  const goesOver = (k: number, others: number): boolean => {
    if (!floor || centres.length < 2 || others >= tuning.battle.slots.enemies) return false;
    const f = pool()[k]!;
    const from = bubbleOf(k);
    const to = nearestCentre(centres, f.team, false, (b) => (b !== from && awayFighter(b, f) <= tuning.battle.bubble.promote && room(b) ? awayFighter(b, f) : Infinity));
    if (to >= 0) moveTo(k, to);
    return to >= 0;
  };
  centres.forEach((_, b) => {
    // (Those that came over from another Bubble before this one's turn are in its count, and within its share.)
    nearestIn(b, 'Attack').forEach((k, i) => {
      if (i < budget.enemies) return;
      if (goesOver(k, i)) gone[b]!++;
      else assign(k, 'Waiting');
    });
    const held = nearestIn(b, 'Attack').length;
    const left = gone[b]!;
    nearestIn(b, 'Unaware').forEach((k, i) => {
      if (held + i < budget.enemies) return;
      if (goesOver(k, held + left + i)) gone[b]!++;
      else if (demotesNow(pool()[k]!)) demote(k);
    });
  });
  if (!floor) return;
  for (const k of promoted()) {
    const b = roleOf(k) === 'Waiting' && !engagedByAlly(k) ? bubbleOf(k) : -1;
    if (b >= 0 && !room(b) && goesOver(k, budget.enemies + gone[b]!)) gone[b]!++;
  }
}

/** Each Bubble fills its free Attack Slots, nearest its Player first: a Waiting Fighter no ally engages, or a Soldier. */
function fillAttackSlots(step: BubbleStep, reach: BubbleReach, ss: SlotStep): void {
  const { tick, tuning, pool, soldiers, demote, demotesNow, bossSoldier, openSlot } = step;
  const { centres, budget, floor, awayFighter, awaySoldier } = reach;
  const { promoted, roleOf, bubbleOf, engagedByAlly, assign, promote, promotable, nearestIn } = ss;
  const { bubble } = tuning.battle;
  // A Waiting Fighter takes a slot back within `promote`; on a Floor as far out as it would stay promoted, so none demotes beside a free slot.
  const back = floor ? bubble.demote : bubble.promote;
  // On a Floor one within `promote` comes before the Soldiers in the Crowd, so they do not trade places in view.
  const first = (n: { k: number; d: number }): number => (floor && n.k >= 0 && n.d <= bubble.promote ? 0 : 1);
  centres.forEach((_, b) => {
    const mine = promoted().filter((k) => roleOf(k) !== 'Ally' && bubbleOf(k) === b);
    // On a Floor an Unaware Fighter holds a place in its Bubble's share as a slot-holder does.
    let open = budget.enemies - mine.filter((k) => roleOf(k) === 'Attack' || roleOf(k) === 'Unaware').length;
    const near: { k: number; s: number; d: number; unaware: boolean }[] = [];
    for (const k of mine) {
      const f = pool()[k]!;
      const d = awayFighter(b, f);
      if (roleOf(k) === 'Waiting' && d <= back && !engagedByAlly(k)) near.push({ k, s: f.soldier!.index, d, unaware: false });
    }
    const c0 = soldiers();
    for (let s = 0; s < c0.x.length; s++) if (promotable(s, b, false)) near.push({ k: -1, s, d: awaySoldier(b, s), unaware: soldierPosted(c0, tuning.battle, s, tick) });
    // The Boss first, then a Soldier of an aware Warband before an unaware one, then nearest first; on a tie a Fighter already promoted, then the lower Soldier.
    near.sort((p, q) => Number(p.s !== bossSoldier) - Number(q.s !== bossSoldier) || Number(p.unaware) - Number(q.unaware) || first(p) - first(q) || p.d - q.d || (p.k < 0 ? 1 : 0) - (q.k < 0 ? 1 : 0) || p.s - q.s);
    for (const n of near) {
      if (open <= 0) break;
      if (n.k >= 0) assign(n.k, 'Attack');
      else {
        const k = openSlot();
        if (k < 0) continue;
        // A Soldier of an unaware Warband (on a Floor) is promoted Unaware: it holds no Attack Slot until its Warband is alerted.
        promote(n.s, k, n.unaware ? 'Unaware' : 'Attack');
      }
      open--;
    }
    // Aware enemies left without a place while Unaware Fighters hold some: the farthest Unaware go back to the Crowd as soon as they may, one for each.
    const left = near.filter((n) => !n.unaware && (n.k >= 0 ? roleOf(n.k) === 'Waiting' : soldiers().slot[n.s]! < 0)).length;
    if (left > 0) for (const k of nearestIn(b, 'Unaware').reverse().slice(0, left)) if (demotesNow(pool()[k]!)) demote(k);
  });
}

/**
 * Allies: one with no enemy full Fighter left in its Bubble goes back to the Crowd as soon as it may; while an enemy holds an Attack
 * Slot, each Bubble promotes its Player's allied Soldiers, nearest the slot-holders first.
 */
function fillAllies(step: BubbleStep, reach: BubbleReach, ss: SlotStep): void {
  const { pool, soldiers, demote, demotesNow, openSlot } = step;
  const { centres, budget } = reach;
  const { promoted, roleOf, bubbleOf, promote, promotable, nearestIn } = ss;
  const enemiesIn = (b: number, roles: readonly SoldierRole[]) => promoted().filter((k) => roles.includes(roleOf(k)) && bubbleOf(k) === b);
  for (const k of promoted()) if (roleOf(k) === 'Ally' && demotesNow(pool()[k]!) && enemiesIn(bubbleOf(k), ['Attack', 'Waiting']).length === 0) demote(k);
  // An ally past its Bubble's share (the farthest from its Player) goes back to the Crowd as soon as it may.
  centres.forEach((_, b) => {
    for (const k of nearestIn(b, 'Ally').slice(budget.allies)) if (demotesNow(pool()[k]!)) demote(k);
  });
  centres.forEach((_, b) => {
    const holders = enemiesIn(b, ['Attack']).map((k) => pool()[k]!.position);
    let open = budget.allies - promoted().filter((k) => roleOf(k) === 'Ally' && bubbleOf(k) === b).length;
    if (holders.length === 0 || open <= 0) return;
    const c0 = soldiers();
    const near: { s: number; d: number }[] = [];
    for (let s = 0; s < c0.x.length; s++) if (promotable(s, b, true)) near.push({ s, d: Math.min(...holders.map((p) => DMath.hypot(c0.x[s]! - p.x, c0.z[s]! - p.z))) });
    near.sort((p, q) => p.d - q.d || p.s - q.s);
    for (const n of near) {
      const k = openSlot();
      if (open <= 0 || k < 0) break;
      promote(n.s, k, 'Ally');
      open--;
    }
  });
}
