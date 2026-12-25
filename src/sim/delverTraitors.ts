/**
 * A Delver Run's traitors (docs/plans/delver.md, Stage 8a): Players on Team 1 who play as the Floors' Warband Soldiers. A traitor has no Fighter
 * of its own, only a Pool slot of its own right after the party's (`traitorSlot`), which the Bubbles never hand out while it plays. Watching, it
 * waits its delay (`respawnTicks`), then takes over a living Warband Soldier no party Fighter sees and at least `delver.traitor.minDistance` from
 * every one of them by walking (`traitorPick`, seeded): the Soldier leaves its Warband and is the traitor's Fighter, in its Troop's Body, Weapon,
 * Mods, HP and Size, until it falls. With no such Soldier, it takes any living non-Boss Warband Soldier instead
 * (`traitorFallback`), one already fighting the party included (its Pool slot freed). Then it dies at once, back in its Warband (whose wipe counts it), and the traitor
 * watches again for longer (the wait resets on each new Floor). While it watches it may choose the enemy type (a Prefab of `delver.troops`) it comes
 * back as (Intent `troop`, kept in `prefab` from one fall and Floor to the next): until `delver.traitor.lockSeconds` before the takeover, when the
 * Soldier it will take is locked in (`target`, which its view flies to); a Soldier of that type is taken out of sight and reach, else in sight, and
 * only with none of it left any type; of its type, the one nearest the party not already in combat (`soldierInCombat`) if any, else the nearest.
 * It may instead choose the very Soldier (Intent `soldier`, kept in `chosen`, its type in `prefab`): taken while out of sight and reach. A traitor has no Bubble, takes no pickup, fire or Stairs (those are the party Players'), and never takes the Boss.
 * Its records are plain Run state (`RunState.traitors`), hashed and rolled back. Pure.
 */
import type { TuningData } from '../tuning';
import { promotedFighter, unboundSlot } from './bubble';
import { killerOf } from './events';
import { groundOf, soldierHeight } from './battlefield';
import { secondsToTicks } from './constants';
import { walkDistance, walkField, type CrowdState } from './crowd';
import { battleMapOf, inSight } from './destinations';
import { runPick } from './runPick';
import { tierOf } from './delver/troops';
import { inDuel } from './duel';
import type { MatchConfig } from './match';
import type { SimEvent } from './events';
import type { Intent } from './intent';
import type { FighterState, RageState, SimState } from './state';
import { BOSS, CHASE } from './warband';

/** One traitor's record (`RunState.traitors`, mirrored on `SimDelver.traitors`). */
export interface TraitorState {
  /** The Soldier (Crowd index) its Fighter is, or was while it lies fallen; -1 with none yet on this Floor. */
  readonly soldier: number;
  /** That Soldier's Warband (Squad) before it left it; -1 with none. */
  readonly warband: number;
  /** Its deaths over the whole Run (the results). */
  readonly deaths: number;
  /** Its deaths on this Floor: its wait grows with these, and each new Floor starts it at 0 again. */
  readonly floorDeaths: number;
  /** Its takeovers over the whole Run (the pick's salt). */
  readonly taken: number;
  /** The Duel Tick (`SimState.tick`) from which it takes over its next Soldier, while it watches (kept while it finds none, so the HUD can say so). */
  readonly next: number;
  /** Party Fighters felled by its Fighter's blow. */
  readonly kills: number;
  /**
   * The enemy type (an index into `delver.troops`, a Prefab) it chose to come back as (Intent `troop`), kept from one fall and Floor to the next.
   * Absent: any type.
   */
  readonly prefab?: number;
  /**
   * The Soldier (Crowd index) locked in for its next takeover, from `delver.traitor.lockSeconds` before it until it takes over (or finds none to);
   * -1 when none was to be had then. Absent otherwise: while it may still choose. Taken over unless it no longer fits the pick, then picked again.
   */
  readonly target?: number;
  /**
   * The very Soldier (Crowd index) it chose to take over next (Intent `soldier`; `prefab` is then its type), while it may still choose: locked in
   * if it is still out of the party's sight and reach then (`traitorCandidates`), and taken over if it still is at the takeover; else the pick
   * for its type. Absent: none chosen. Cleared by choosing a type, by the takeover and on a new Floor.
   */
  readonly chosen?: number;
  /**
   * Set once this wait's preselection is done (`preselectNext`): at the start of each choosing window it is given a `chosen` Soldier, the legal one
   * nearest the party that is not common (of its kept type, if any). Cleared by a fall, the takeover and a new Floor, so each wait preselects again.
   */
  readonly preselected?: true;
  /** Set once an AI Takeover took it (it left): it takes over no more Soldiers. */
  readonly away?: true;
}

/** The Pool slot of traitor `j`: right after the party's. */
export const traitorSlot = (config: Pick<MatchConfig, 'teams'>, j: number): number => config.teams.length + j;

/** The traitor (index into `config.traitors`) whose slot is Fighter `k`, or -1. */
export function traitorOf(config: Pick<MatchConfig, 'teams' | 'traitors'>, k: number): number {
  const j = k - config.teams.length;
  return j >= 0 && j < (config.traitors?.length ?? 0) ? j : -1;
}

/** The salt of a traitor's pick, plus its takeover count, so each takeover draws apart. */
const PICK_SALT = 0x7a17;
/** `runPick`'s slot of traitor j: past any Fighter's. */
const PICK_SLOT = 16;
/** Seconds a traitor that found no Soldier to take waits before it looks again (its `next` stays put: it looks each whole such step past it). */
const RETRY_SECONDS = 1;

/** A traitor's Rage as it takes over a Soldier on Floor `floor`: what it had, raised to its tier's `startRage` (at most a full meter), its drain put off anew. */
export function takeoverRage(tuning: TuningData, floor: number, had: RageState): RageState {
  const { startRage } = tuning.delver.traitor;
  const start = startRage[Math.min(tierOf(tuning.delver, floor), startRage.length) - 1]!;
  return { ...had, points: Math.max(had.points, Math.min(tuning.rage.max, start)), idle: 0 };
}

/** The wait (Ticks) before a takeover, `n` the deaths before the wait began (not the fall that began it): `respawnSeconds + respawnStep × n`, at most `respawnMax`. */
export function respawnTicks(tuning: TuningData, n: number): number {
  const { respawnSeconds, respawnStep, respawnMax } = tuning.delver.traitor;
  return secondsToTicks(Math.min(respawnMax, respawnSeconds + respawnStep * n));
}

/** The traitors' records at the Run's start: one per `config.traitors`, watching its first delay; undefined with none. */
export function freshTraitors(tuning: TuningData, config: Pick<MatchConfig, 'traitors'>): readonly TraitorState[] | undefined {
  const n = config.traitors?.length ?? 0;
  if (n === 0) return undefined;
  return Array.from({ length: n }, () => ({ soldier: -1, warband: -1, deaths: 0, floorDeaths: 0, taken: 0, next: respawnTicks(tuning, 0), kills: 0 }));
}

/** The records on entering a new Floor: the Soldiers went with the old Floor; each watches its first delay again from Tick 0 (its wait resets). */
export function traitorsOnFloor(tuning: TuningData, records: readonly TraitorState[]): readonly TraitorState[] {
  return records.map(({ target: _old, chosen: _gone, preselected: _done, ...r }) => ({ ...r, soldier: -1, warband: -1, floorDeaths: 0, next: respawnTicks(tuning, 0) }));
}

/** The Prefab (an index into `delver.troops`) Soldier `s` of a Floor's Crowd is one of, or -1. */
export function soldierPrefab(battle: TuningData['battle'], crowd: Pick<CrowdState, 'troop'>, s: number): number {
  return battle.troops[crowd.troop[s] ?? 0]?.prefab ?? -1;
}

/** The Ticks before a takeover at which its Soldier is locked in (`delver.traitor.lockSeconds`). */
const lockTicks = (tuning: TuningData): number => secondsToTicks(tuning.delver.traitor.lockSeconds);

/** Whether traitor record `r`, its slot's Fighter `f`, watches (holds no Soldier standing in the Duel). */
const watches = (f: FighterState): boolean => !inDuel(f) || f.death !== undefined;

/**
 * Whether traitor `j` may still choose the enemy type it comes back as (Intent `troop`) in `duel`: it plays, watches, and its next Soldier is not
 * yet locked in (`TraitorState.target`).
 */
export function canChooseTraitorPrefab(duel: SimState, config: Pick<MatchConfig, 'teams'>, j: number): boolean {
  const r = duel.delver?.traitors?.[j];
  const f = duel.fighters[traitorSlot(config, j)];
  return !!r && !!f && !r.away && r.target === undefined && watches(f);
}

/** The slots of the traitors still playing (not away), which the Bubbles never hand out. */
export function reservedSlots(config: Pick<MatchConfig, 'teams'>, records: readonly TraitorState[] | undefined): number[] {
  return (records ?? []).flatMap((r, j) => (r.away ? [] : [traitorSlot(config, j)]));
}

/** The Soldier a traitor holds alive in its Fighter, as the Warband it left: Soldier index to Warband. For the Warbands' wipe. */
export function heldSoldiers(records: readonly TraitorState[] | undefined, crowd: Pick<CrowdState, 'alive'>): Map<number, number> {
  const out = new Map<number, number>();
  for (const r of records ?? []) if (r.soldier >= 0 && r.warband >= 0 && crowd.alive[r.soldier] === 1) out.set(r.soldier, r.warband);
  return out;
}

/** The Boss Soldier of the Floor's Crowd: the lowest index of the Warband of rank BOSS; -1 with none. */
function bossSoldier(crowd: CrowdState): number {
  const q = crowd.warbands?.rank.indexOf(BOSS) ?? -1;
  return q < 0 ? -1 : crowd.squad.indexOf(q);
}

/**
 * The Soldiers a traitor may take over on `duel` (in Crowd order): alive, in the Crowd, in a Warband, not the Boss, unseen by every party Fighter
 * (Team 0's first `party` slots, in the Duel and not fallen; a line of sight with no range) and at least `minDistance` from each by walking.
 */
export function traitorCandidates(tuning: TuningData, duel: SimState, party: number): number[] {
  const crowd = duel.crowd!;
  const battle = tuning.battle;
  const map = battleMapOf(battle, duel.arena);
  const watchers = duel.fighters.slice(0, party).filter((f) => f.team === 0 && inDuel(f) && f.death === undefined);
  const walks = watchers.map((f) => walkField(battle, map, f.position.x, f.position.z, f.y));
  const boss = bossSoldier(crowd);
  const { minDistance } = tuning.delver.traitor;
  const out: number[] = [];
  for (let s = 0; s < crowd.x.length; s++) {
    if (crowd.alive[s] !== 1 || crowd.slot[s] !== -1 || crowd.squad[s]! < 0 || s === boss) continue;
    const x = crowd.x[s]!;
    const z = crowd.z[s]!;
    const on = crowd.surface[s]!;
    const y = soldierHeight(map.field, on, x, z);
    let ok = true;
    for (let w = 0; w < watchers.length && ok; w++) {
      const f = watchers[w]!;
      if (walkDistance(walks[w]!, x, z, on) < minDistance) ok = false;
      else if (inSight(map.fields, f.position.x, f.position.z, x, z, 0, f.y, y)) ok = false;
    }
    if (ok) out.push(s);
  }
  return out;
}

/**
 * The Soldiers a traitor may take over when `traitorCandidates` has none (in Crowd order): alive, in a Warband, not the Boss, seen or near
 * or not: in the Crowd, or promoted into a Pool slot whose Fighter is bound to it and still standing.
 */
export function traitorFallback(duel: SimState): number[] {
  const crowd = duel.crowd!;
  const boss = bossSoldier(crowd);
  const out: number[] = [];
  for (let s = 0; s < crowd.x.length; s++) {
    if (crowd.alive[s] !== 1 || crowd.squad[s]! < 0 || s === boss) continue;
    const k = crowd.slot[s]!;
    if (k >= 0) {
      const f = duel.fighters[k];
      if (!f || f.soldier?.index !== s || f.death !== undefined || f.hp <= 0) continue;
    }
    out.push(s);
  }
  return out;
}

/**
 * Whether Soldier `s` of `duel`'s Crowd is already in combat: promoted into a Pool slot (fighting a party Fighter up close), or of a Warband that
 * chases the party (`CHASE`).
 */
export function soldierInCombat(duel: SimState, s: number): boolean {
  const crowd = duel.crowd!;
  if (crowd.slot[s]! >= 0) return true;
  const q = crowd.squad[s]!;
  return q >= 0 && crowd.warbands?.mode[q] === CHASE;
}

/**
 * The Soldiers a traitor who chose Prefab `prefab` (undefined: any type) picks among now, in Crowd order, and whether they are of its type: of
 * that Prefab, the first of those in `traitorCandidates` not in combat (`soldierInCombat`), those in `traitorCandidates`, those in
 * `traitorFallback` not in combat, those in `traitorFallback`; with none of it left (or none chosen), any of `traitorCandidates`, else of
 * `traitorFallback`. Empty with none at all.
 */
function traitorChoices(
  tuning: TuningData,
  duel: SimState,
  party: number,
  prefab?: number,
  candidates = traitorCandidates(tuning, duel, party),
  fallback = traitorFallback(duel),
): { readonly pool: number[]; readonly own: boolean } {
  if (prefab !== undefined) {
    const own = (list: number[]) => list.filter((s) => soldierPrefab(tuning.battle, duel.crowd!, s) === prefab);
    const calm = (list: number[]) => list.filter((s) => !soldierInCombat(duel, s));
    const hidden = own(candidates);
    const seen = own(fallback);
    for (const list of [calm(hidden), hidden, calm(seen), seen]) if (list.length > 0) return { pool: list, own: true };
  }
  return { pool: candidates.length > 0 ? candidates : fallback, own: false };
}

/** The Soldiers a traitor who chose Prefab `prefab` (undefined: any type) picks among now (`traitorChoices`), in Crowd order. */
export function traitorPool(tuning: TuningData, duel: SimState, party: number, prefab?: number): number[] {
  return traitorChoices(tuning, duel, party, prefab).pool;
}

/**
 * The Soldier of `pool` nearest the party by walking (the least walk to any standing party Fighter, Team 0's first `party` slots; the lowest index
 * on a tie, and with no party Fighter standing); -1 for an empty pool.
 */
export function nearestToParty(tuning: TuningData, duel: SimState, party: number, pool: readonly number[]): number {
  let best = -1;
  let bestD = Infinity;
  for (const s of pool) {
    const d = partyWalk(tuning, duel, party, s);
    if (best < 0 || d < bestD) {
      best = s;
      bestD = d;
    }
  }
  return best;
}

/** The least walk (m) from any standing party Fighter (Team 0's first `party` slots) to Soldier `s` (a promoted one where its Fighter is); Infinity with none. */
function partyWalk(tuning: TuningData, duel: SimState, party: number, s: number): number {
  const crowd = duel.crowd!;
  const battle = tuning.battle;
  const map = battleMapOf(battle, duel.arena);
  const k = crowd.slot[s]!;
  const g = k >= 0 ? duel.fighters[k] : undefined;
  const x = g ? g.position.x : crowd.x[s]!;
  const z = g ? g.position.z : crowd.z[s]!;
  const ground = g ? groundOf(battle, map.field, x, z, g.y) : -1;
  const on = ground >= 0 ? ground : crowd.surface[s]!;
  let d = Infinity;
  for (let i = 0; i < party; i++) {
    const f = duel.fighters[i];
    if (!f || f.team !== 0 || !inDuel(f) || f.death !== undefined) continue;
    d = Math.min(d, walkDistance(walkField(battle, map, f.position.x, f.position.z, f.y), x, z, on));
  }
  return d;
}

/**
 * The Soldier traitor `j` takes over now, from `traitorChoices` (for the Prefab it chose): of its type, the one nearest the party
 * (`nearestToParty`); else picked by (Run seed, Floor, traitor, takeover count). -1 with none.
 */
export function traitorPick(tuning: TuningData, duel: SimState, party: number, seed: number, floor: number, j: number, taken: number, prefab?: number): number {
  const { pool, own } = traitorChoices(tuning, duel, party, prefab);
  if (pool.length === 0) return -1;
  return own ? nearestToParty(tuning, duel, party, pool) : pool[runPick(seed, floor, PICK_SLOT + j, PICK_SALT + taken, pool.length)]!;
}

/**
 * The Soldiers traitor may choose to take over next (Intent `soldier`): those it could take now out of the party's sight and reach
 * (`traitorCandidates`), nearest the party by walking first (Crowd order on a tie).
 */
export function traitorChoosable(tuning: TuningData, duel: SimState, party: number): number[] {
  if (!duel.crowd) return [];
  const candidates = traitorCandidates(tuning, duel, party);
  const d = new Map(candidates.map((s) => [s, partyWalk(tuning, duel, party, s)]));
  return candidates.sort((a, b) => d.get(a)! - d.get(b)! || a - b);
}

/**
 * For each enemy type (an index into `delver.troops`, a Prefab), the Soldier a traitor who chose it would take over now (`traitorPick`'s, of its
 * type: the nearest the party, not in combat if any can be), or -1 with none of it left: for its view's cards, which show that Soldier's
 * Throwable and max HP.
 */
export function traitorPrefabPicks(tuning: TuningData, duel: SimState, party: number): number[] {
  if (!duel.crowd) return tuning.delver.troops.map(() => -1);
  const candidates = traitorCandidates(tuning, duel, party);
  const fallback = traitorFallback(duel);
  return tuning.delver.troops.map((_, p) => {
    const { pool, own } = traitorChoices(tuning, duel, party, p, candidates, fallback);
    return own ? nearestToParty(tuning, duel, party, pool) : -1;
  });
}

/**
 * The Soldier traitor `j` takes over at its takeover: the one locked in (`target`) while it is still in `traitorPool` (alive, not seen when a
 * hidden one of its type is to be had) or, chosen by the traitor itself (`chosen`), still in `traitorCandidates`; else a new `traitorPick`; -1 with none.
 */
function takeoverPick(tuning: TuningData, duel: SimState, party: number, seed: number, floor: number, j: number, r: TraitorState): number {
  if (r.target !== undefined && r.target >= 0) {
    // The Soldier it chose itself: kept while out of the party's sight and reach, whatever else of its type is nearer or calmer.
    if (r.chosen === r.target ? traitorCandidates(tuning, duel, party).includes(r.target) : traitorPool(tuning, duel, party, r.prefab).includes(r.target)) return r.target;
  }
  return traitorPick(tuning, duel, party, seed, floor, j, r.taken, r.prefab);
}

/**
 * The Soldier traitor `j` will take over, for its view (which flies to it before the takeover): the one locked in while it is still alive in the
 * pick, else the one it would take now; -1 while none is locked in (it may still choose), with none to take, or when it is no watching traitor.
 */
export function traitorTarget(duel: SimState, config: Pick<MatchConfig, 'teams' | 'arena'>, tuning: TuningData, seed: number, floor: number, j: number): number {
  const r = duel.delver?.traitors?.[j];
  const f = duel.fighters[traitorSlot(config, j)];
  if (!r || !f || r.away || r.target === undefined || !watches(f) || !duel.crowd) return -1;
  return takeoverPick(tuning, duel, config.teams.length, seed, floor, j, r);
}

/**
 * How many Soldiers of each Prefab (an index into `delver.troops`) a traitor could take over now, seen or not, the Boss never: for its view's choice.
 */
export function traitorPrefabCounts(tuning: TuningData, duel: SimState): number[] {
  const counts = tuning.delver.troops.map(() => 0);
  if (!duel.crowd) return counts;
  for (const s of traitorFallback(duel)) {
    const p = soldierPrefab(tuning.battle, duel.crowd, s);
    if (p >= 0 && p < counts.length) counts[p]!++;
  }
  return counts;
}

/**
 * Each traitor's choice of what it comes back as, taken while `canChooseTraitorPrefab`: its Intent `troop`, the enemy type (`TraitorState.prefab`,
 * -1 clearing it, an index with no Prefab ignored), which clears a Soldier it chose; then its Intent `soldier`, the very Soldier (`chosen`, and
 * `prefab` its type), taken only if it is alive in a Warband and no Boss (`traitorFallback`), -1 clearing it. Either
 * marks the wait's preselection done (`TraitorState.preselected`).
 */
function chooseNext(duel: SimState, records: readonly TraitorState[], config: Pick<MatchConfig, 'teams'>, tuning: TuningData, intents: readonly (Intent | undefined)[]): readonly TraitorState[] {
  let out: TraitorState[] | null = null;
  records.forEach((r, j) => {
    const k = traitorSlot(config, j);
    const intent = intents[k];
    const troop = intent?.troop;
    const soldier = intent?.soldier;
    if (troop === undefined && soldier === undefined) return;
    const f = duel.fighters[k];
    if (r.away || r.target !== undefined || !f || !watches(f)) return;
    let next = r;
    if (troop !== undefined && Number.isInteger(troop) && troop >= -1 && troop < tuning.delver.troops.length && ((r.prefab ?? -1) !== troop || r.chosen !== undefined)) {
      const { prefab: _old, chosen: _gone, ...rest } = next;
      next = troop < 0 ? rest : { ...rest, prefab: troop };
    }
    if (soldier !== undefined && Number.isInteger(soldier) && soldier === -1 && next.chosen !== undefined) {
      const { chosen: _gone, ...rest } = next;
      next = rest;
    } else if (soldier !== undefined && Number.isInteger(soldier) && soldier >= 0 && soldier !== next.chosen && duel.crowd && traitorFallback(duel).includes(soldier)) {
      const p = soldierPrefab(tuning.battle, duel.crowd, soldier);
      next = { ...next, chosen: soldier, ...(p >= 0 ? { prefab: p } : {}) };
    }
    if (next === r) return;
    // Its own choice: no preselection this wait (`preselectNext`).
    out ??= records.slice();
    out[j] = { ...next, preselected: true };
  });
  return out ?? records;
}

/** A mutable copy of the Crowd's arrays a traitor's step writes. */
function editable(crowd: CrowdState) {
  return { ...crowd, x: crowd.x.slice(), z: crowd.z.slice(), surface: crowd.surface.slice(), heading: crowd.heading.slice(), hp: crowd.hp.slice(), alive: crowd.alive.slice(), slot: crowd.slot.slice(), squad: crowd.squad.slice(), vx: crowd.vx.slice(), vz: crowd.vz.slice(), target: crowd.target.slice(), engage: crowd.engage.slice() };
}

/**
 * The traitors' step for the Tick about to be stepped (`duel.tick + 1`), before the Bubbles: a watching traitor's Intent `troop` chooses the enemy
 * type it comes back as (`choosePrefabs`); a traitor's Fighter that fell kills its Soldier (where it fell, back in its Warband) and starts its wait;
 * a watching traitor `lockSeconds` from its takeover locks in the Soldier `traitorPick` gives (`target`); one whose wait is over takes over that
 * Soldier, or the one `traitorPick` gives now if it no longer fits (or, finding none, looks again each second after `next`, which stays put: the HUD
 * then reads that it is looking, not a countdown stuck at 1 s). `duel` and `records` themselves when nothing changes.
 */
export function stepTraitors(
  duel: SimState,
  before: readonly TraitorState[],
  config: Pick<MatchConfig, 'teams' | 'traitors' | 'arena'>,
  tuning: TuningData,
  seed: number,
  floor: number,
  intents: readonly (Intent | undefined)[] = [],
): { duel: SimState; records: readonly TraitorState[] } {
  const records = chooseNext(duel, before, config, tuning, intents);
  const tick = duel.tick + 1;
  const lock = lockTicks(tuning);
  const party = config.teams.length;
  let fighters: FighterState[] | null = null;
  let crowd: ReturnType<typeof editable> | null = null;
  let out: TraitorState[] | null = null;
  const edit = () => {
    fighters ??= duel.fighters.slice();
    crowd ??= editable(duel.crowd!);
    return { fighters, crowd };
  };
  const field = battleMapOf(tuning.battle, duel.arena).field;
  records.forEach((r, j) => {
    if (r.away) return;
    const k = traitorSlot(config, j);
    const f = (fighters ?? duel.fighters)[k]!;
    const c = crowd ?? duel.crowd!;
    let next = r;
    if (r.soldier >= 0 && f.death !== undefined && c.alive[r.soldier] === 1) {
      // Its fall: the Soldier dies where its Fighter fell, back in its Warband (`slot` stays the traitor's: its Fighter's ragdoll is its body).
      const e = edit();
      const s = r.soldier;
      e.crowd.x[s] = f.position.x;
      e.crowd.z[s] = f.position.z;
      const on = groundOf(tuning.battle, field, f.position.x, f.position.z, f.y);
      if (on >= 0) e.crowd.surface[s] = on;
      e.crowd.heading[s] = f.facing;
      e.crowd.hp[s] = 0;
      e.crowd.alive[s] = 0;
      e.crowd.vx[s] = 0;
      e.crowd.vz[s] = 0;
      e.crowd.target[s] = -1;
      e.crowd.engage[s] = 0;
      if (r.warband >= 0) e.crowd.squad[s] = r.warband;
      const { preselected: _done, ...rest } = r;
      next = { ...rest, deaths: r.deaths + 1, floorDeaths: r.floorDeaths + 1, next: f.death.tick + respawnTicks(tuning, r.floorDeaths) };
    } else if (watches(f) && r.target === undefined && tick < r.next && tick >= r.next - lock) {
      // Watching, its takeover near: the Soldier it will take is locked in (its view flies there), the choice of type over.
      const view = fighters || crowd ? { ...duel, fighters: fighters ?? duel.fighters, crowd: crowd ?? duel.crowd! } : duel;
      // The Soldier it chose, while it is still out of the party's sight and reach; else the pick for its type.
      const mine = r.chosen !== undefined && traitorCandidates(tuning, view, party).includes(r.chosen);
      next = { ...r, target: mine ? r.chosen! : traitorPick(tuning, view, party, seed, floor, j, r.taken, r.prefab) };
    } else if (watches(f) && tick >= r.next && (tick - r.next) % secondsToTicks(RETRY_SECONDS) === 0) {
      // Watching, its wait over: a takeover, of the Soldier locked in if it still fits the pick.
      const view = fighters || crowd ? { ...duel, fighters: fighters ?? duel.fighters, crowd: crowd ?? duel.crowd! } : duel;
      const s = takeoverPick(tuning, view, party, seed, floor, j, r);
      const { target: _locked, chosen: _used, preselected: _done, ...free } = r;
      // None to take: it looks again each second, and may choose again meanwhile.
      if (s < 0 && (r.target !== undefined || r.chosen !== undefined || r.preselected)) next = free;
      if (s >= 0) {
        const e = edit();
        // A Soldier already promoted (the fallback): it stands where its Fighter is, with its HP, and that Pool slot is freed.
        const p = e.crowd.slot[s]!;
        if (p >= 0) {
          const g = e.fighters[p]!;
          e.crowd.x[s] = g.position.x;
          e.crowd.z[s] = g.position.z;
          const on = groundOf(tuning.battle, field, g.position.x, g.position.z, g.y);
          if (on >= 0) e.crowd.surface[s] = on;
          e.crowd.heading[s] = g.facing;
          e.crowd.hp[s] = g.hp;
          e.fighters[p] = unboundSlot(tuning, duel.arena);
        }
        // The Fighter has the Soldier's own Size (its height and thickness), not the traitor's.
        const { rage } = e.fighters[k]!;
        e.fighters[k] = { ...promotedFighter(tuning, duel.arena, e.crowd, s), ...(rage ? { rage: takeoverRage(tuning, floor, rage) } : {}) };
        if (r.soldier >= 0 && e.crowd.slot[r.soldier] === k) e.crowd.slot[r.soldier] = -1;
        const warband = e.crowd.squad[s]!;
        e.crowd.slot[s] = k;
        e.crowd.squad[s] = -1;
        next = { ...free, soldier: s, warband, taken: r.taken + 1 };
      }
    }
    if (next !== r) {
      out ??= records.slice();
      out[j] = next;
    }
  });
  const stepped = fighters || crowd ? { ...duel, fighters: fighters ?? duel.fighters, crowd: crowd ?? duel.crowd! } : duel;
  return { duel: stepped, records: preselectNext(stepped, out ?? records, config, tuning) };
}

/**
 * Each traitor's preselection, once per wait: a traitor that may still choose (it watches, nothing locked in, before the lock-in) and has not been
 * preselected this wait (`TraitorState.preselected`) is given as `chosen` the Soldier of `traitorChoosable` (out of the party's sight and reach) nearest
 * the party that is not common (`delver.troops[p].rarity`), one not in combat (`soldierInCombat`) first; of its kept type (`prefab`) if it has one
 * and any is to be had; with no uncommon one, the nearest of any rarity. One it chose itself already is kept. With none to be had, it looks again
 * next Tick. Its type (`prefab`) is left as it was: the traitor may still choose another Soldier, a type, or none.
 */
function preselectNext(duel: SimState, records: readonly TraitorState[], config: Pick<MatchConfig, 'teams'>, tuning: TuningData): readonly TraitorState[] {
  if (!duel.crowd) return records;
  const tick = duel.tick + 1;
  const lock = lockTicks(tuning);
  const party = config.teams.length;
  let choosable: number[] | null = null;
  let out: TraitorState[] | null = null;
  records.forEach((r, j) => {
    if (r.away || r.preselected || r.target !== undefined || tick >= r.next - lock) return;
    const f = duel.fighters[traitorSlot(config, j)];
    if (!f || !watches(f)) return;
    let next: TraitorState;
    if (r.chosen !== undefined) next = { ...r, preselected: true };
    else {
      choosable ??= traitorChoosable(tuning, duel, party);
      const s = preselectPick(tuning, duel, choosable, r.prefab);
      if (s < 0) return;
      next = { ...r, chosen: s, preselected: true };
    }
    out ??= records.slice();
    out[j] = next;
  });
  return out ?? records;
}

/** `preselectNext`'s Soldier among `choosable` (nearest the party first): of type `prefab` if any, else not common if any, else any; calm first. -1 with none. */
function preselectPick(tuning: TuningData, duel: SimState, choosable: readonly number[], prefab?: number): number {
  const crowd = duel.crowd!;
  const typeOf = (s: number) => soldierPrefab(tuning.battle, crowd, s);
  const own = prefab === undefined ? [] : choosable.filter((s) => typeOf(s) === prefab);
  const rare = choosable.filter((s) => (tuning.delver.troops[typeOf(s)]?.rarity ?? 'common') !== 'common');
  for (const list of [own, rare, choosable]) {
    if (list.length === 0) continue;
    return list.find((s) => !soldierInCombat(duel, s)) ?? list[0]!;
  }
  return -1;
}

/** The records with this Tick's kills counted: each party Fighter (Team 0, the first `party` slots) that fell to a present traitor's Fighter's blow. */
export function countTraitorKills(records: readonly TraitorState[], events: readonly SimEvent[], config: Pick<MatchConfig, 'teams'>): readonly TraitorState[] {
  let out: TraitorState[] | null = null;
  const party = config.teams.length;
  for (const e of events) {
    if (e.type !== 'Death' || e.fighter >= party) continue;
    const j = killerOf(events, e.fighter) - party;
    if (j < 0 || j >= records.length || records[j]!.away) continue;
    out ??= records.slice();
    out[j] = { ...out[j]!, kills: out[j]!.kills + 1 };
  }
  return out ?? records;
}

/**
 * A traitor who left (an AI Takeover): its record marked away, and a Soldier it holds back in its Warband as an ordinary promoted enemy (its
 * Fighter bound to it, `Attack`, since the next Tick), which the Bubbles demote or free by their usual rules. Idempotent.
 */
export function traitorLeaves(duel: SimState, records: readonly TraitorState[], config: Pick<MatchConfig, 'teams'>, j: number): { duel: SimState; records: readonly TraitorState[] } {
  const r = records[j];
  if (!r || r.away) return { duel, records };
  const k = traitorSlot(config, j);
  const out = records.slice();
  out[j] = { ...r, soldier: -1, warband: -1, away: true };
  const crowd = duel.crowd;
  if (r.soldier < 0 || !crowd || crowd.slot[r.soldier] !== k) return { duel, records: out };
  const f = duel.fighters[k]!;
  const fighters = duel.fighters.slice();
  fighters[k] = { ...f, soldier: { index: r.soldier, since: duel.tick + 1, role: 'Attack' } };
  const squad = crowd.squad.slice();
  if (r.warband >= 0) squad[r.soldier] = r.warband;
  return { duel: { ...duel, fighters, crowd: { ...crowd, squad } }, records: out };
}
