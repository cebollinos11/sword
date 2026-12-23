/**
 * The Battle Format (docs/plans/big-battle.md): two armies of Soldiers on a Battlefield (`battle:<seed>`), ending in a
 * Rout. Its Fighters are a fixed Fighter Pool: the Players' (none for an AI-vs-AI war), at their Team's spawn behind its
 * army, then slots the Bubbles bind to Soldiers near them (`stepBubbles`). Each Tick: the Bubbles, the Fighters, then
 * the Crowd, which keeps out of the full Fighters' reach and never fights them.
 */
import type { TuningData } from '../tuning';
import { secondsToTicks } from './constants';
import { stepBubbles } from './bubble';
import { crowdAlive, stepCrowd, type BattlePlayer, type CrowdFighter, type CrowdState } from './crowd';
import { battleMapOf } from './destinations';
import { inDuel } from './duel';
import type { Intent } from './intent';
import type { MatchEvent, MatchState } from './match';
import type { SimEvent } from './events';
import type { SimState } from './state';
import { step } from './step';

/** A Team routed: its Soldiers fell below `battle.rout.threshold` of the army and flee toward their edge. */
export interface RoutEvent {
  readonly type: 'Rout';
  readonly team: number;
}

/** A Battle ended, `battle.rout.seconds` after a Rout: `winner` is the Team that did not rout; `alive` each Team's living Soldiers. */
export interface BattleEndEvent {
  readonly type: 'BattleEnd';
  readonly winner: number;
  readonly alive: readonly number[];
}

/** Less than this (m) moved over a Tick is standing, to the Crowd (`CrowdFighter`). */
const TRAVEL_EPSILON = 1e-4;

/** Ticks a routed Team flees before the Battle ends (`battle.rout.seconds`, at least 1). */
export const routTicks = (tuning: TuningData): number => Math.max(1, secondsToTicks(tuning.battle.rout.seconds));

/** The Fighter whose blow this Tick last struck Fighter `fighter` (a Hit, Kick, Punch, Throwing Dagger, or the Chain Knockdown its blow started), or -1. */
export function killerOf(events: readonly SimEvent[], fighter: number): number {
  let by = -1;
  for (const b of events) {
    if ((b.type === 'Hit' || b.type === 'KickLanded' || b.type === 'PunchLanded') && b.defender === fighter) by = b.attacker;
    else if (b.type === 'ChainKnockdown' && b.fighter === fighter) by = b.source;
    else if (b.type === 'DaggerHit' && b.defender === fighter) by = b.thrower;
  }
  return by;
}

/**
 * The Players' records with this Tick's kills counted: a Fighter that fell to a Hit, Kick, Throwing Dagger or Chain Knockdown (one the
 * Player's blow started) of a Player's Fighter (one of the first `players` slots) on another Team is that Player's kill, while it plays (not once it has left);
 * so is a Soldier in the Crowd its Throwable killed (`SoldierHit.killed`; `soldierTeams` the Crowd's `team`).
 */
function countKills(records: readonly BattlePlayer[], events: readonly SimEvent[], teams: readonly number[], players: number, soldierTeams: readonly number[]): readonly BattlePlayer[] {
  let out: BattlePlayer[] | null = null;
  for (const e of events) {
    let by: number;
    let victim: number;
    if (e.type === 'Death') [by, victim] = [killerOf(events, e.fighter), teams[e.fighter]!];
    else if (e.type === 'SoldierHit' && e.killed) [by, victim] = [e.thrower, soldierTeams[e.soldier]!];
    else continue;
    if (by < 0 || by >= players || teams[by] === victim || !records[by] || records[by]!.away) continue;
    out ??= records.slice();
    out[by] = { ...out[by]!, kills: out[by]!.kills + 1 };
  }
  return out ?? records;
}

/**
 * The Tickets after this Tick's deaths outside the Crowd's own fights (those it charges itself): a Soldier the Bubbles killed this Tick (a
 * promoted Fighter that fell, or a Player's taken-over Soldier) is a living Soldier of `prev` that is not living in `bubbled`, a Soldier a
 * Throwable killed in the Crowd (`resolveSoldierHits`) one living in `bubbled` that is not in `crowd`, and a Player's own chosen Fighter that
 * fell this Tick (a Death event of a Pool slot below `players` whose record holds no Soldier). Each costs its Team 1.
 */
function chargeDeaths(crowd: CrowdState, prev: CrowdState, bubbled: CrowdState, events: readonly SimEvent[], teams: readonly number[], players: number): CrowdState {
  const lost = [0, 0];
  for (let i = 0; i < prev.alive.length; i++) if (prev.alive[i] && !bubbled.alive[i]) lost[prev.team[i]!]!++;
  for (let i = 0; i < bubbled.alive.length; i++) if (bubbled.alive[i] && !crowd.alive[i]) lost[bubbled.team[i]!]!++;
  for (const e of events) if (e.type === 'Death' && e.fighter < players && crowd.players[e.fighter]!.soldier < 0) lost[teams[e.fighter]!]!++;
  if (lost[0] === 0 && lost[1] === 0) return crowd;
  return { ...crowd, tickets: [Math.max(0, crowd.tickets[0]! - lost[0]!), Math.max(0, crowd.tickets[1]! - lost[1]!)] };
}

/**
 * The full Fighters in play as the Crowd sees them (`CrowdFighter`), after the Duel's step: each one's way of travel over the Tick (from where
 * `bubbled` had it: the Bubbles step before the Fighters), its Pool `slot`, and, for each of the first `players` slots that is not `away`, its
 * Bubble's centre (`ahead`: the way it moves, or its facing standing). A Battle passes `(k) => crowd.players[k]?.away === true`; a Floor
 * `() => false` (every party Fighter has a Bubble, an AI Takeover changing nothing). `layered` is the map's (`map.field.layered`): where it is,
 * each Fighter's feet's height goes too. Pure.
 */
export function crowdFighters(duel: SimState, bubbled: SimState, players: number, away: (k: number) => boolean, layered: boolean): CrowdFighter[] {
  return duel.fighters.flatMap((f, k) => {
    if (!inDuel(f)) return [];
    const was = bubbled.fighters[k]!.position;
    const ox = f.position.x - was.x;
    const oz = f.position.z - was.z;
    const d = Math.hypot(ox, oz);
    const moving = d > TRAVEL_EPSILON;
    const dx = moving ? ox / d : 0;
    const dz = moving ? oz / d : 0;
    return [{ x: f.position.x, z: f.position.z, ...(layered ? { y: f.y } : {}), team: f.team, dx, dz, slot: k, facing: f.facing, ...(k < players && !away(k) ? { ahead: moving ? Math.atan2(dx, dz) : f.facing } : {}) }];
  });
}

/**
 * One Tick of a Battle in progress (the Battle branch of `stepMatch`): the Bubbles promote and demote (`stepBubbles`, the
 * Players' Fighters being the Match's `teams`), the Fighters' Duel is stepped (it carries the Crowd through), then the
 * Crowd; a new Rout is reported, and `routTicks` after it the Battle is over, won by the other Team (the Duel ends with
 * it, as a Run's last Boss ends its Hall's).
 */
export function stepBattle(match: MatchState, intents: readonly Intent[], tuning: TuningData, tick: number): MatchState {
  const events: MatchEvent[] = [];
  const players = match.config.teams.length;
  const bubbled = stepBubbles(match.duel, players, match.duel.tick + 1, tuning, intents);
  let duel = step(bubbled, intents, tuning);
  const before = chargeDeaths(duel.crowd!, match.duel.crowd!, bubbled.crowd!, duel.events, duel.fighters.map((f) => f.team), players);
  const map = battleMapOf(tuning.battle, match.arena);
  const fighters = crowdFighters(duel, bubbled, players, (k) => before.players[k]?.away === true, map.field.layered);
  const stepped: CrowdState = stepCrowd(before, duel.tick, tuning.battle, fighters, map);
  const tally = countKills(stepped.players, duel.events, duel.fighters.map((f) => f.team), players, before.team);
  const crowd = tally === stepped.players ? stepped : { ...stepped, players: tally };
  duel = { ...duel, crowd };
  if (!before.rout && crowd.rout) events.push({ type: 'Rout', team: crowd.rout.team });
  let { status, score } = match;
  if (crowd.rout && duel.tick >= crowd.rout.tick + routTicks(tuning)) {
    const winner = 1 - crowd.rout.team;
    status = { status: 'Over', winner, tick };
    score = score.map((s, i) => (i === winner ? s + 1 : s));
    events.push({ type: 'BattleEnd', winner, alive: crowdAlive(crowd) });
    if (duel.duel.status === 'Fighting') duel = { ...duel, duel: { status: 'Over', winner, tick: duel.tick }, events: [...duel.events, { type: 'DuelEnd', winner }] };
  }
  return { ...match, tick, score, duel, status, events };
}
