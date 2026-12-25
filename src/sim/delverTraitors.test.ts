import { describe, expect, it } from 'vitest';
import { loadTuningData, type TuningData } from '../tuning';
import { secondsToTicks } from './constants';
import { flatFloors } from './delver/flat.testdata';
import { arenaTuning } from './delver/world';
import { canChooseTraitorPrefab, countTraitorKills, freshTraitors, nearestToParty, soldierInCombat, traitorFallback, traitorPick, traitorPool, traitorPrefabPicks, reservedSlots, respawnTicks, soldierPrefab, takeoverRage, traitorCandidates, traitorChoosable, traitorPrefabCounts, traitorsOnFloor, traitorSlot, traitorTarget, type TraitorState } from './delverTraitors';
import { runSeed } from './dungeon';
import { inDuel } from './duel';
import { IDLE_INTENT } from './intent';
import { createMatch, stepMatch, takeOverFighter, type MatchOptions, type MatchState } from './match';
import type { SimEvent } from './events';
import { BOSS, CHASE } from './warband';
import { promotedFighter } from './bubble';
import { soldierSize } from './crowd';
import { traitorWatchLine } from '../play/hud';
import { traitorSoldierPick } from '../play/traitorMap';

const base = flatFloors(loadTuningData());
/** One tier of two short flat Floors; a traitor waits 1 s, then 1.5 s, at most 2 s. */
const tuning: TuningData = {
  ...base,
  delver: { ...base.delver, tiers: 1, floorsPerTier: 2, tierRooms: [7], traitor: { minDistance: 20, respawnSeconds: 1, respawnStep: 0.5, respawnMax: 2, lockSeconds: 0.5, startRage: [45] } },
};
const ARENA = 'gen:greybox:4242';

const delver = (options: Partial<MatchOptions> = {}): MatchState =>
  createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: ARENA, teams: [0, 0], humans: 2, players: [0, 1], traitors: [{}], ...options });
const tick = (m: MatchState): MatchState => stepMatch(m, m.duel.fighters.map(() => IDLE_INTENT), tuning);
/** Steps `m` until `done` holds (at most `limit` Ticks), checking `each` on every state on the way. */
function until(m: MatchState, done: (m: MatchState) => boolean, limit = 2000, each?: (before: MatchState, after: MatchState) => void): MatchState {
  for (let k = 0; k < limit && !done(m); k++) {
    const next = tick(m);
    each?.(m, next);
    m = next;
  }
  return m;
}
const rec = (m: MatchState, j = 0): TraitorState => m.delver!.traitors![j]!;
const holding = (m: MatchState) => rec(m).soldier >= 0 && inDuel(m.duel.fighters[traitorSlot(m.config, 0)]!) && !m.duel.fighters[traitorSlot(m.config, 0)]!.death;

describe("a Delver Run's traitors", { timeout: 120_000 }, () => {
  it('wait respawnSeconds, plus respawnStep per earlier death, at most respawnMax', () => {
    const real = loadTuningData();
    expect(real.delver.traitor).toEqual({ minDistance: 20, respawnSeconds: 8, respawnStep: 4, respawnMax: 30, lockSeconds: 4, startRage: [45, 75, 90] });
    expect(respawnTicks(real, 0)).toBe(secondsToTicks(8));
    expect(respawnTicks(real, 1)).toBe(secondsToTicks(12));
    expect(respawnTicks(real, 10)).toBe(secondsToTicks(30));
  });

  it('have at least their tier\'s startRage at each takeover, more they had kept, and none unmetered', () => {
    const real = loadTuningData();
    const at = (floor: number, points = 0) => takeoverRage(real, floor, { points, idle: 480 });
    expect([1, 3, 4, 6, 7, 9].map((f) => at(f).points)).toEqual([45, 45, 75, 75, 90, 90]);
    expect(at(1, 60)).toEqual({ points: 60, idle: 0 });
    const metered = { metered: [0, 1, 2] };
    let m = delver(metered);
    expect(m.duel.fighters[2]!.rage?.points).toBe(0);
    m = until(m, holding, 400);
    expect(m.duel.fighters[2]!.rage?.points).toBe(45);
    // It falls with its Rage spent: the next Soldier has it again.
    const set = (x: MatchState, points: number): MatchState => ({
      ...x,
      duel: { ...x.duel, fighters: x.duel.fighters.map((f, i) => (i === 2 ? { ...f, rage: { points, idle: 0 }, hp: 0, death: { tick: x.duel.tick, cause: 'Fall' as const, blow: null } } : f)) },
    });
    for (const [had, want] of [[5, 45], [80, 80]] as const) {
      const taken = rec(m).taken;
      m = until(set(m, had), (x) => rec(x).taken > taken, 400);
      expect(m.duel.fighters[2]!.rage?.points).toBe(want);
    }
    // The party starts empty as ever, and an unmetered traitor (an AI's) gets no meter.
    expect(m.duel.fighters[0]!.rage?.points).toBe(0);
    expect(until(delver(), holding, 400).duel.fighters[2]!.rage).toBeUndefined();
  });

  it('are configured only on a Delver Run, and let the party be all AI', () => {
    const m = delver();
    expect(m.config.traitors).toEqual([{}]);
    expect(m.delver!.traitors).toEqual([{ soldier: -1, warband: -1, deaths: 0, floorDeaths: 0, taken: 0, next: respawnTicks(tuning, 0), kills: 0 }]);
    expect(m.duel.delver!.traitors).toBe(m.delver!.traitors);
    expect(delver({ traitors: [{ size: { height: 1.2, thick: 1 } }] }).config.traitors).toEqual([{ size: { height: 1.2, thick: 1 } }]);
    expect(delver({ humans: 0, players: [], traitors: [{}, {}] }).config.humans).toBe(0);
    expect(() => delver({ humans: 0, players: [], traitors: undefined })).toThrow();
    expect(() => delver({ traitors: [{}, {}, {}] })).toThrow();
    expect(() => createMatch(tuning, { bestOf: 1, arena: 'library', teams: [0, 1], traitors: [{}] })).toThrow();
    // No traitors: no record at all, so a Run without them hashes as it always did.
    const plain = delver({ traitors: undefined });
    expect(plain.config.traitors).toBeUndefined();
    expect(plain.delver!.traitors).toBeUndefined();
    expect(plain.duel.delver!.traitors).toBeUndefined();
    expect(freshTraitors(tuning, {})).toBeUndefined();
  });

  it('take over an unseen, far Warband Soldier after the delay: its Body, Weapon, HP and Size (not the traitor\'s), out of its Warband', () => {
    const size = { height: 1.2, thick: 0.9 };
    let m = delver({ traitors: [{ size }] });
    const k = traitorSlot(m.config, 0);
    expect(k).toBe(2);
    let before: MatchState | null = null;
    m = until(m, (x) => rec(x).soldier >= 0, 400, (b) => (before = b));
    const s = rec(m).soldier;
    expect(s).toBeGreaterThanOrEqual(0);
    // On the Tick its wait ran out, not before.
    expect(m.duel.tick).toBe(respawnTicks(tuning, 0));
    // It was a candidate: alive in the Crowd, in a Warband, unseen and far.
    expect(traitorCandidates(arenaTuning(tuning, m.arena), before!.duel, 2)).toContain(s);
    const c = m.duel.crowd!;
    expect(rec(m)).toMatchObject({ soldier: s, warband: before!.duel.crowd!.squad[s], taken: 1, deaths: 0 });
    expect(rec(m).warband).toBeGreaterThanOrEqual(0);
    expect(c.slot[s]).toBe(k);
    expect(c.squad[s]).toBe(-1);
    const f = m.duel.fighters[k]!;
    expect(f.team).toBe(1);
    expect(f.soldier).toBeUndefined();
    expect(f.benched).toBeUndefined();
    expect(f.size).toEqual(soldierSize(before!.duel.crowd!, s));
    expect(f.size).not.toEqual(size);
    expect(f.maxHp).toBe(c.maxHp![s]);
    expect(f.hp).toBe(c.hp[s]);
    expect(f.mods).toBeDefined();
    // The Boss is never a candidate.
    const q = c.warbands!.rank.indexOf(BOSS);
    if (q >= 0) expect(traitorCandidates(arenaTuning(tuning, m.arena), m.duel, 2)).not.toContain(c.squad.indexOf(q));
  });

  it('with no Soldier out of sight and reach, take any living non-Boss Warband Soldier, on time', () => {
    // Every Soldier too near the party: no candidate, so the fallback.
    const near: TuningData = { ...tuning, delver: { ...tuning.delver, traitor: { ...tuning.delver.traitor, minDistance: 1e6 } } };
    let m = delver();
    const next = rec(m).next;
    while (rec(m).soldier < 0 && m.duel.tick < next + 5) m = stepMatch(m, m.duel.fighters.map(() => IDLE_INTENT), near);
    expect(m.duel.tick).toBe(next);
    expect(traitorCandidates(arenaTuning(near, m.arena), m.duel, 2)).toEqual([]);
    const s = rec(m).soldier;
    expect(s).toBeGreaterThanOrEqual(0);
    expect(rec(m).warband).toBeGreaterThanOrEqual(0);
    const q = m.duel.crowd!.warbands!.rank.indexOf(BOSS);
    if (q >= 0) expect(s).not.toBe(m.duel.crowd!.squad.indexOf(q));
    expect(holding(m)).toBe(true);
  });

  it('take a Soldier already fighting the party when it is the only one, freeing its Pool slot', () => {
    let m = delver();
    const c = m.duel.crowd!;
    // Every Warband Soldier dead but one, promoted into Pool slot 4 by hand.
    const s = c.squad.findIndex((q, i) => q >= 0 && i !== c.squad.indexOf(c.warbands!.rank.indexOf(BOSS)));
    const alive = c.alive.map((v, i) => (i === s || c.squad[i]! < 0 ? v : 0));
    const slot = c.slot.map((v, i) => (i === s ? 4 : v));
    const promoted = { ...promotedFighter(arenaTuning(tuning, m.arena), m.arena, c, s), soldier: { index: s, since: 0, role: 'Attack' as const } };
    m = { ...m, duel: { ...m.duel, crowd: { ...c, alive, slot }, fighters: m.duel.fighters.map((f, i) => (i === 4 ? promoted : f)) } };
    expect(traitorFallback(m.duel)).toEqual([s]);
    m = until(m, (x) => rec(x).soldier >= 0, 400);
    expect(rec(m)).toMatchObject({ soldier: s, taken: 1 });
    expect(m.duel.crowd!.slot[s]).toBe(traitorSlot(m.config, 0));
    expect(m.duel.fighters[4]!.soldier?.index).not.toBe(s);
  });

  it('with no Warband Soldier left at all, keep their takeover Tick and keep looking, not a countdown stuck at 1 s', () => {
    let m = delver();
    const c = m.duel.crowd!;
    m = { ...m, duel: { ...m.duel, crowd: { ...c, alive: c.alive.map((v, i) => (c.squad[i]! >= 0 ? 0 : v)) } } };
    const next = rec(m).next;
    m = until(m, (x) => x.duel.tick >= next + secondsToTicks(2) + 5, 400);
    expect(rec(m)).toMatchObject({ soldier: -1, taken: 0, next });
    expect(traitorWatchLine(m, traitorSlot(m.config, 0))).toBe('Looking for a Soldier out of sight…');
  });

  it('never has its slot handed to a Promotion, dies at once when it falls and waits longer each time', () => {
    let m = delver();
    const k = traitorSlot(m.config, 0);
    expect(reservedSlots(m.config, m.delver!.traitors)).toEqual([k]);
    const check = (_: MatchState, x: MatchState) => expect(x.duel.fighters[k]!.soldier).toBeUndefined();
    m = until(m, holding, 400, check);
    const fell = (x: MatchState): MatchState => ({
      ...x,
      duel: { ...x.duel, fighters: x.duel.fighters.map((f, i) => (i === k ? { ...f, hp: 0, death: { tick: x.duel.tick, cause: 'Fall' as const, blow: null } } : f)) },
    });
    const first = rec(m);
    m = fell(m);
    const deathTick = m.duel.tick;
    m = tick(m);
    const c = m.duel.crowd!;
    expect(c.alive[first.soldier]).toBe(0);
    expect(c.hp[first.soldier]).toBe(0);
    expect(c.squad[first.soldier]).toBe(first.warband);
    expect(rec(m)).toMatchObject({ deaths: 1, floorDeaths: 1, next: deathTick + respawnTicks(tuning, 0) });
    m = until(m, holding, 400, check);
    expect(rec(m).soldier).not.toBe(first.soldier);
    expect(m.duel.crowd!.slot[first.soldier]).toBe(-1);
    expect(rec(m).taken).toBe(2);
    m = fell(m);
    const second = m.duel.tick;
    m = tick(m);
    expect(rec(m)).toMatchObject({ deaths: 2, floorDeaths: 2, next: second + respawnTicks(tuning, 1) });
    expect(respawnTicks(tuning, 1)).toBeGreaterThan(respawnTicks(tuning, 0));
  });

  it("keep a Warband from being wiped while one of it lives as a traitor, and its wipe follows the traitor's fall", () => {
    let m = until(delver(), holding, 400);
    const { soldier, warband } = rec(m);
    const c = m.duel.crowd!;
    const dead = (a: readonly number[]) => a.map((v, s) => (c.squad[s] === warband ? 0 : v));
    m = { ...m, duel: { ...m.duel, crowd: { ...c, alive: dead(c.alive), hp: dead(c.hp) } } };
    m = tick(tick(m));
    expect(m.delver!.wiped).not.toContain(warband);
    const k = traitorSlot(m.config, 0);
    m = { ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === k ? { ...f, hp: 0, death: { tick: m.duel.tick, cause: 'Fall' as const, blow: null } } : f)) } };
    const next = tick(m);
    expect(next.delver!.wiped).toContain(warband);
    expect(next.duel.crowd!.alive[soldier]).toBe(0);
    expect(next.events.some((e) => e.type === 'WarbandWiped' && e.warband === warband)).toBe(true);
  });

  it('count a party Fighter felled by its blow as a kill', () => {
    const records: TraitorState[] = [{ soldier: 5, warband: 0, deaths: 0, floorDeaths: 0, taken: 1, next: 0, kills: 0 }, { soldier: -1, warband: -1, deaths: 0, floorDeaths: 0, taken: 0, next: 0, kills: 0 }];
    const hit = { type: 'Hit', attacker: 2, defender: 0 } as unknown as SimEvent;
    const death = { type: 'Death', fighter: 0 } as unknown as SimEvent;
    const out = countTraitorKills(records, [hit, death], { teams: [0, 0] });
    expect(out.map((r) => r.kills)).toEqual([1, 0]);
    // A Warband Soldier's kill is nobody's; a traitor who left counts none.
    expect(countTraitorKills(records, [{ ...hit, attacker: 6 } as SimEvent, death], { teams: [0, 0] })).toBe(records);
    expect(countTraitorKills([{ ...records[0]!, away: true }], [hit, death], { teams: [0, 0] })[0]!.kills).toBe(0);
  });

  it('who leaves has its Soldier made an ordinary promoted enemy, back in its Warband, and takes over no more', () => {
    let m = until(delver(), holding, 400);
    const k = traitorSlot(m.config, 0);
    const { soldier, warband } = rec(m);
    m = takeOverFighter(m, k);
    expect(rec(m)).toMatchObject({ soldier: -1, warband: -1, away: true });
    expect(m.duel.delver!.traitors).toBe(m.delver!.traitors);
    expect(m.duel.fighters[k]!.soldier).toEqual({ index: soldier, since: m.duel.tick + 1, role: 'Attack' });
    expect(m.duel.crowd!.squad[soldier]).toBe(warband);
    expect(reservedSlots(m.config, m.delver!.traitors)).toEqual([]);
    expect(takeOverFighter(m, k)).toBe(m);
    m = until(m, () => false, secondsToTicks(4));
    expect(rec(m).taken).toBe(1);
  });

  it('take nothing with them down the Stairs: on the next Floor each watches its first delay again, its wait reset', () => {
    let m = until(delver(), holding, 400);
    // Down the Stairs: the fade's end starts Floor 2.
    m = { ...m, nextDuelTick: m.tick + 1, delver: { ...m.delver!, phase: 'Descending', traitors: m.delver!.traitors!.map((r) => ({ ...r, deaths: 3, floorDeaths: 3 })) } };
    m = tick(m);
    expect(m.delver!.floor).toBe(2);
    expect(rec(m)).toMatchObject({ soldier: -1, warband: -1, deaths: 3, floorDeaths: 0, taken: 1, next: respawnTicks(tuning, 0) });
    expect(m.duel.fighters[traitorSlot(m.config, 0)]!.benched).toBe(true);
  });
});

describe("a Delver traitor's choice of the enemy type it comes back as", { timeout: 120_000 }, () => {
  const t0 = (m: MatchState) => arenaTuning(tuning, m.arena);
  /** One Tick with traitor 0's Intent asking for Prefab `troop`. */
  const ask = (m: MatchState, troop: number, t: TuningData = tuning): MatchState => {
    const k = traitorSlot(m.config, 0);
    return stepMatch(m, m.duel.fighters.map((_, i) => (i === k ? { ...IDLE_INTENT, troop } : IDLE_INTENT)), t);
  };
  /** The Prefabs of the living non-Boss Warband Soldiers of `m`'s Floor, most numerous first. */
  const prefabsOn = (m: MatchState): number[] => {
    const counts = traitorPrefabCounts(t0(m), m.duel);
    return counts.flatMap((n, p) => (n > 0 ? [p] : [])).sort((a, b) => counts[b]! - counts[a]! || a - b);
  };

  it('keeps the Prefab asked while watching, and takes over a Soldier of it, locked in lockSeconds before', () => {
    let m = delver();
    const prefabs = prefabsOn(m);
    expect(prefabs.length).toBeGreaterThan(1);
    // The least numerous type, so the pick is not one by chance.
    const want = prefabs[prefabs.length - 1]!;
    expect(canChooseTraitorPrefab(m.duel, m.config, 0)).toBe(true);
    m = ask(m, want);
    expect(rec(m).prefab).toBe(want);
    expect(rec(m).target).toBeUndefined();
    const next = rec(m).next;
    const lock = next - secondsToTicks(tuning.delver.traitor.lockSeconds);
    m = until(m, (x) => x.duel.tick >= lock);
    expect(m.duel.tick).toBe(lock);
    const target = rec(m).target!;
    expect(target).toBeGreaterThanOrEqual(0);
    expect(soldierPrefab(t0(m).battle, m.duel.crowd!, target)).toBe(want);
    expect(traitorTarget(m.duel, m.config, t0(m), runSeed(m.config.arena), m.delver!.floor, 0)).toBe(target);
    // Locked in: a new ask is ignored.
    expect(canChooseTraitorPrefab(m.duel, m.config, 0)).toBe(false);
    m = ask(m, prefabs[0]!);
    expect(rec(m).prefab).toBe(want);
    m = until(m, (x) => rec(x).soldier >= 0, 400);
    expect(m.duel.tick).toBe(next);
    expect(rec(m).soldier).toBe(target);
    expect(rec(m).target).toBeUndefined();
    expect(soldierPrefab(t0(m).battle, m.duel.crowd!, target)).toBe(want);
  });

  it('of its type, takes the Soldier nearest the party not already in combat', () => {
    let m = delver();
    // None out of sight and reach (every Soldier too near the party): it picks among every one of its type.
    const near: TuningData = { ...tuning, delver: { ...tuning.delver, traitor: { ...tuning.delver.traitor, minDistance: 1e6 } } };
    const t = arenaTuning(near, m.arena);
    const want = prefabsOn(m)[0]!;
    // Every Warband Soldier of the one type (a small Floor fields few of each).
    const c0 = m.duel.crowd!;
    const one = traitorFallback(m.duel).find((s) => soldierPrefab(t.battle, c0, s) === want)!;
    m = { ...m, duel: { ...m.duel, crowd: { ...c0, troop: c0.troop.map((v, i) => (c0.squad[i]! >= 0 ? c0.troop[one]! : v)) } } };
    const c = m.duel.crowd!;
    const own = traitorPool(t, m.duel, 2, want);
    expect(own.length).toBeGreaterThan(1);
    expect(own.every((s) => soldierPrefab(t.battle, c, s) === want)).toBe(true);
    const nearest = nearestToParty(t, m.duel, 2, own);
    expect(traitorPick(t, m.duel, 2, runSeed(m.config.arena), m.delver!.floor, 0, 0, want)).toBe(nearest);
    expect(traitorPrefabPicks(t, m.duel, 2)[want]).toBe(nearest);
    // Its Warband alerted (chasing the party): in combat, so the nearest of the others.
    const q = c.squad[nearest]!;
    const mode = c.warbands!.mode.map((v, i) => (i === q ? CHASE : v));
    const chasing = { ...m.duel, crowd: { ...c, warbands: { ...c.warbands!, mode } } };
    expect(soldierInCombat(chasing, nearest)).toBe(true);
    const others = own.filter((s) => c.squad[s] !== q);
    const pool = traitorPool(t, chasing, 2, want);
    // (With every one of its type in that Warband, the nearest of them all the same.)
    expect(pool).toEqual(others.length > 0 ? others : own);
    expect(traitorPick(t, chasing, 2, runSeed(m.config.arena), m.delver!.floor, 0, 0, want)).toBe(nearestToParty(t, chasing, 2, pool));
    // A Soldier promoted (fighting a party Fighter) is in combat too.
    expect(soldierInCombat({ ...m.duel, crowd: { ...c, slot: c.slot.map((v, i) => (i === nearest ? 4 : v)) } }, nearest)).toBe(true);
    expect(soldierInCombat(m.duel, nearest)).toBe(false);
    // And taken over so.
    m = ask(m, want);
    const lock = rec(m).next - secondsToTicks(tuning.delver.traitor.lockSeconds);
    let before = m;
    m = until(m, (x) => x.duel.tick >= lock, 2000, (b) => (before = b));
    expect(rec(m).target).toBe(traitorPick(t0(m), before.duel, 2, runSeed(m.config.arena), m.delver!.floor, 0, 0, want));
  });

  it('-1 clears the choice; an index with no Prefab is ignored', () => {
    let m = ask(delver(), 0);
    expect(rec(m).prefab).toBe(0);
    m = ask(m, tuning.delver.troops.length);
    expect(rec(m).prefab).toBe(0);
    m = ask(m, -1);
    expect(rec(m)).not.toHaveProperty('prefab');
  });

  it('takes its type in the party\'s sight rather than another type out of it', () => {
    // Every Soldier too near the party: none out of sight and reach.
    const near: TuningData = { ...tuning, delver: { ...tuning.delver, traitor: { ...tuning.delver.traitor, minDistance: 1e6 } } };
    let m = delver();
    const want = prefabsOn(m).at(-1)!;
    m = ask(m, want, near);
    while (rec(m).soldier < 0 && m.duel.tick < 400) m = stepMatch(m, m.duel.fighters.map(() => IDLE_INTENT), near);
    expect(soldierPrefab(t0(m).battle, m.duel.crowd!, rec(m).soldier)).toBe(want);
  });

  it('with none of its type left, takes any type', () => {
    let m = delver();
    const want = prefabsOn(m)[0]!;
    const c = m.duel.crowd!;
    const battle = t0(m).battle;
    m = { ...m, duel: { ...m.duel, crowd: { ...c, alive: c.alive.map((v, i) => (soldierPrefab(battle, c, i) === want ? 0 : v)) } } };
    m = ask(m, want);
    m = until(m, (x) => rec(x).soldier >= 0, 400);
    expect(rec(m).soldier).toBeGreaterThanOrEqual(0);
    expect(soldierPrefab(battle, m.duel.crowd!, rec(m).soldier)).not.toBe(want);
    expect(rec(m).prefab).toBe(want);
  });

  it('picks again at the takeover when the Soldier locked in has died', () => {
    let m = delver();
    const lock = rec(m).next - secondsToTicks(tuning.delver.traitor.lockSeconds);
    m = until(m, (x) => x.duel.tick >= lock);
    const target = rec(m).target!;
    expect(target).toBeGreaterThanOrEqual(0);
    const c = m.duel.crowd!;
    m = { ...m, duel: { ...m.duel, crowd: { ...c, alive: c.alive.map((v, i) => (i === target ? 0 : v)) } } };
    m = until(m, (x) => rec(x).soldier >= 0, 400);
    expect(rec(m).soldier).toBeGreaterThanOrEqual(0);
    expect(rec(m).soldier).not.toBe(target);
  });

  /** One Tick with traitor 0's Intent asking for Soldier `soldier` (and Prefab `troop`, if given). */
  const askSoldier = (m: MatchState, soldier: number, troop?: number, t: TuningData = tuning): MatchState => {
    const k = traitorSlot(m.config, 0);
    return stepMatch(m, m.duel.fighters.map((_, i) => (i === k ? { ...IDLE_INTENT, soldier, ...(troop === undefined ? {} : { troop }) } : IDLE_INTENT)), t);
  };

  it('chooses the very Soldier, its type with it; a type, -1, a dead Soldier or the Boss clear it or are ignored', () => {
    let m = delver();
    const t = t0(m);
    const list = traitorChoosable(t, m.duel, 2);
    expect(list.length).toBeGreaterThan(1);
    // Nearest the party first.
    expect(list[0]).toBe(nearestToParty(t, m.duel, 2, list));
    const s = list[list.length - 1]!;
    m = askSoldier(m, s);
    expect(rec(m)).toMatchObject({ chosen: s, prefab: soldierPrefab(t.battle, m.duel.crowd!, s) });
    expect(traitorSoldierPick(m, 2, tuning)).toMatchObject({ chosen: s, seen: false });
    // A type clears it, keeping the type asked.
    let typed = ask(m, 0);
    expect(rec(typed)).not.toHaveProperty('chosen');
    expect(rec(typed).prefab).toBe(0);
    // A type and a Soldier on one Tick: the Soldier wins (its type with it).
    typed = askSoldier(typed, s, 0);
    expect(rec(typed).chosen).toBe(s);
    // -1 clears it, keeping its type.
    const cleared = askSoldier(m, -1);
    expect(rec(cleared)).not.toHaveProperty('chosen');
    expect(rec(cleared).prefab).toBe(rec(m).prefab);
    // The Boss, a dead Soldier, one out of range: ignored.
    const c = m.duel.crowd!;
    const q = c.warbands!.rank.indexOf(BOSS);
    if (q >= 0) expect(rec(askSoldier(m, c.squad.indexOf(q))).chosen).toBe(s);
    const dead = { ...m, duel: { ...m.duel, crowd: { ...c, alive: c.alive.map((v, i) => (i === list[0] ? 0 : v)) } } };
    expect(rec(askSoldier(dead, list[0]!)).chosen).toBe(s);
    expect(rec(askSoldier(m, c.x.length + 5)).chosen).toBe(s);
  });

  it('locks in and takes over the Soldier it chose while out of sight and reach, nearest or not, and forgets it once taken', () => {
    let m = delver();
    const list = traitorChoosable(t0(m), m.duel, 2);
    const s = list[list.length - 1]!;
    m = askSoldier(m, s);
    const next = rec(m).next;
    const lock = next - secondsToTicks(tuning.delver.traitor.lockSeconds);
    m = until(m, (x) => x.duel.tick >= lock);
    expect(rec(m).target).toBe(s);
    expect(traitorTarget(m.duel, m.config, t0(m), runSeed(m.config.arena), m.delver!.floor, 0)).toBe(s);
    m = until(m, (x) => rec(x).soldier >= 0, 400);
    expect(rec(m).soldier).toBe(s);
    expect(rec(m)).not.toHaveProperty('chosen');
    expect(rec(m)).not.toHaveProperty('target');
    expect(rec(m).prefab).toBe(soldierPrefab(t0(m).battle, m.duel.crowd!, s));
  });

  it('takes the pick for its type when the Soldier it chose is in the party\'s sight or reach at the lock-in', () => {
    const near: TuningData = { ...tuning, delver: { ...tuning.delver, traitor: { ...tuning.delver.traitor, minDistance: 1e6 } } };
    let m = delver();
    const s = traitorChoosable(t0(m), m.duel, 2)[0]!;
    m = askSoldier(m, s, undefined, near);
    expect(rec(m).chosen).toBe(s);
    const view = traitorSoldierPick(m, 2, near)!;
    expect(view).toMatchObject({ chosen: s, seen: true, list: [] });
    const lock = rec(m).next - secondsToTicks(tuning.delver.traitor.lockSeconds);
    while (m.duel.tick < lock) m = stepMatch(m, m.duel.fighters.map(() => IDLE_INTENT), near);
    const t = arenaTuning(near, m.arena);
    expect(rec(m).target).toBe(nearestToParty(t, m.duel, 2, traitorPool(t, m.duel, 2, rec(m).prefab)));
  });

  it('keeps the choice on a new Floor, and drops a Soldier locked in on the old one', () => {
    const records: TraitorState[] = [{ soldier: 3, warband: 1, deaths: 2, floorDeaths: 1, taken: 3, next: 900, kills: 0, prefab: 2, target: 5, chosen: 5, preselected: true }];
    expect(traitorsOnFloor(tuning, records)).toEqual([{ soldier: -1, warband: -1, deaths: 2, floorDeaths: 0, taken: 3, next: respawnTicks(tuning, 0), kills: 0, prefab: 2 }]);
  });
});

describe("a Delver traitor's preselected Soldier", { timeout: 120_000 }, () => {
  const t0 = (m: MatchState, t: TuningData = tuning) => arenaTuning(t, m.arena);
  /** `tuning` with only Prefab `rare` (if any) not common. */
  const rarities = (rare: number): TuningData => ({
    ...tuning,
    delver: { ...tuning.delver, troops: tuning.delver.troops.map((p, i) => ({ ...p, rarity: i === rare ? ('rare' as const) : ('common' as const) })) },
  });
  const step = (m: MatchState, t: TuningData, intent: Partial<typeof IDLE_INTENT> = {}): MatchState => {
    const k = traitorSlot(m.config, 0);
    return stepMatch(m, m.duel.fighters.map((_, i) => (i === k ? { ...IDLE_INTENT, ...intent } : IDLE_INTENT)), t);
  };
  const typeOf = (m: MatchState, s: number) => soldierPrefab(t0(m).battle, m.duel.crowd!, s);
  /** The first Soldier of `list` not in combat, else the first. */
  const calmFirst = (m: MatchState, list: readonly number[]) => list.find((s) => !soldierInCombat(m.duel, s)) ?? list[0];

  it('at the start of its wait is the legal non-common Soldier nearest the party, its type left as it was', () => {
    const m0 = delver();
    const list = traitorChoosable(t0(m0), m0.duel, 2);
    // The type of the farthest legal Soldier made the only rare one, so the nearest is not it by chance.
    const rare = typeOf(m0, list[list.length - 1]!);
    expect(list.some((s) => typeOf(m0, s) !== rare)).toBe(true);
    const t = rarities(rare);
    const m = step(m0, t);
    const want = calmFirst(m, traitorChoosable(t0(m, t), m.duel, 2).filter((s) => typeOf(m, s) === rare));
    expect(rec(m)).toMatchObject({ chosen: want, preselected: true });
    expect(rec(m)).not.toHaveProperty('prefab');
    expect(traitorSoldierPick(m, 2, t)).toMatchObject({ chosen: want, seen: false });
  });

  it('with no non-common Soldier to be had, is the nearest of any rarity', () => {
    const t = rarities(-1);
    const m = step(delver(), t);
    expect(rec(m).chosen).toBe(calmFirst(m, traitorChoosable(t0(m, t), m.duel, 2)));
  });

  it('keeps to the type it kept, and never overrides its own choice of a type, a Soldier or none', () => {
    const m0 = delver();
    const list = traitorChoosable(t0(m0), m0.duel, 2);
    const rare = typeOf(m0, list[0]!);
    const other = typeOf(m0, list.find((s) => typeOf(m0, s) !== rare)!);
    const t = rarities(rare);
    // A type kept from an earlier wait.
    const kept: MatchState = { ...m0, delver: { ...m0.delver!, traitors: [{ ...rec(m0), prefab: other }] } };
    let m = step(kept, t);
    expect(rec(m).prefab).toBe(other);
    expect(typeOf(m, rec(m).chosen!)).toBe(other);
    // A type asked as the window opens: none preselected.
    const asked = step(m0, t, { troop: other });
    expect(rec(asked)).toMatchObject({ prefab: other, preselected: true });
    expect(rec(asked)).not.toHaveProperty('chosen');
    // -1 clears it for good this wait.
    m = step(m, t, { soldier: -1 });
    expect(rec(m)).not.toHaveProperty('chosen');
    const lock = rec(m).next - secondsToTicks(tuning.delver.traitor.lockSeconds);
    while (m.duel.tick < lock - 1) {
      m = step(m, t);
      expect(rec(m)).not.toHaveProperty('chosen');
    }
    // A type asked clears the preselection, and it is not made again.
    let typed = step(m0, t);
    expect(rec(typed).chosen).toBeDefined();
    typed = step(typed, t, { troop: other });
    expect(rec(typed)).not.toHaveProperty('chosen');
    typed = step(typed, t);
    expect(rec(typed)).not.toHaveProperty('chosen');
  });

  it('is made again after each fall, and taken over unless the traitor picks another', () => {
    let m = delver();
    m = tick(m);
    const pre = rec(m).chosen!;
    expect(pre).toBeGreaterThanOrEqual(0);
    m = until(m, holding, 400);
    expect(rec(m).soldier).toBe(pre);
    expect(rec(m)).not.toHaveProperty('preselected');
    expect(rec(m)).not.toHaveProperty('chosen');
    const k = traitorSlot(m.config, 0);
    m = { ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === k ? { ...f, hp: 0, death: { tick: m.duel.tick, cause: 'Fall' as const, blow: null } } : f)) } };
    m = tick(m);
    expect(rec(m).deaths).toBe(1);
    expect(rec(m)).toMatchObject({ preselected: true });
    expect(rec(m).chosen).toBe(calmFirst(m, traitorChoosable(t0(m), m.duel, 2).filter((s) => (t0(m).delver.troops[typeOf(m, s)]?.rarity ?? 'common') !== 'common')) ?? calmFirst(m, traitorChoosable(t0(m), m.duel, 2)));
  });

  it('is made again on a new Floor', () => {
    const records: TraitorState[] = [{ soldier: -1, warband: -1, deaths: 0, floorDeaths: 0, taken: 0, next: 900, kills: 0, chosen: 4, preselected: true }];
    expect(traitorsOnFloor(tuning, records)[0]).not.toHaveProperty('preselected');
  });
});
