import { describe, expect, it } from 'vitest';
import { defaultWeaponName, loadTuningData } from '../tuning';
import { arenaOf } from './arena';
import { groundOf } from './battlefield';
import type { CrowdState } from './crowd';
import { arenaTuning, deployWarbands, floorArenaName, floorOf } from './delver';
import { sightTarget } from './dagger';
import { enterCylinder, soldierCylinder } from './daggerCrowd';
import { battleMapOf } from './destinations';
import { countStats, killXp, NO_STATS } from './delverRun';
import { IDLE_INTENT } from './intent';
import type { DaggerState, FighterState, SimState } from './state';
import { standingFighter, step } from './step';
import { unboundSlot } from './bubble';
import { CHASE, PLAIN } from './warband';
import { warbandUnaware } from './warbandAware';
import { flatFloors } from './delver/flat.testdata';
import { createMatch, stepMatch, type MatchState } from './match';
import type { SimEvent } from './events';
import { wholeSpecials } from './wholeSpecials.testdata';

const tuning = flatFloors(wholeSpecials(loadTuningData()));
const TIMEOUT = 120_000;

/** Floor 1 of Run 1 with its Crowd deployed, the party's one Fighter at the Entrance, the rest of the Pool unbound. */
function scene() {
  const name = floorArenaName(1, 1);
  const built = floorOf(tuning, name)!;
  const t = arenaTuning(tuning, name);
  const map = battleMapOf(t.battle, name);
  const crowd = deployWarbands(t, built.plan, built.field, 1, 1, 1);
  const spawn = built.plan.markers.spawns[0]!;
  const thrower = standingFighter(t, arenaOf(t, name), { position: { x: spawn.x, z: spawn.z }, y: spawn.y, facing: 0 }, defaultWeaponName(t), 0);
  const duel = (c: CrowdState, daggers: DaggerState[], f: FighterState = { ...thrower, daggers: 0 }): SimState => ({
    tick: 10,
    arena: name,
    rng: c.rng,
    fighters: [f, ...Array.from({ length: t.battle.bubble.poolSize - 1 }, () => unboundSlot(t, name))],
    daggers,
    duel: { status: 'Fighting' },
    crowd: c,
    events: [],
  });
  return { name, t, map, crowd, duel };
}
type Scene = ReturnType<typeof scene>;

/** `crowd` with Soldier `i` at (x, z) on the floor there, and `hp`. */
function put(s: Scene, crowd: CrowdState, i: number, x: number, z: number, hp?: number): CrowdState {
  const at = (a: readonly number[], v: number) => a.map((w, k) => (k === i ? v : w));
  const c = { ...crowd, x: at(crowd.x, x), z: at(crowd.z, z), surface: at(crowd.surface, groundOf(s.t.battle, s.map.field, x, z, 0)) };
  return hp === undefined ? c : { ...c, hp: at(c.hp, hp) };
}

/** A Throwable of `kind` from party Fighter 0, `back` m in +x of Soldier `i`'s chest, flying at it along -x. */
function at(s: Scene, crowd: CrowdState, i: number, back = 0.6, kind?: string): DaggerState {
  const c = soldierCylinder(crowd, i, s.map.field, s.t);
  return { ...(kind ? { kind } : {}), owner: 0, team: 0, thrownAt: 1, position: { x: c.x + back, y: c.y + 0.6 * c.height, z: c.z }, velocity: { x: -30, y: 0, z: 0 }, ticks: 1 };
}

const step1 = (s: Scene, state: SimState) => step(state, state.fighters.map(() => IDLE_INTENT), s.t);
const soldierHits = (state: SimState) => state.events.filter((e): e is Extract<SimEvent, { type: 'SoldierHit' }> => e.type === 'SoldierHit');
/** The Soldiers Hit over `ticks` Ticks from `state`, in order. */
function flyHits(s: Scene, state: SimState, ticks = 4): number[] {
  const out: number[] = [];
  for (let k = 0; k < ticks; k++) {
    state = step1(s, state);
    out.push(...soldierHits(state).map((e) => e.soldier));
  }
  return out;
}

describe('enterCylinder', () => {
  const c = { x: 0, z: 0, y: 0, radius: 0.3, height: 1.8 };
  it('finds where a level path enters, and misses one that passes beside, above or short of it', () => {
    expect(enterCylinder({ x: 1, y: 1, z: 0 }, { x: -1, y: 1, z: 0 }, c, 0)).toBeCloseTo(0.35);
    expect(enterCylinder({ x: 1, y: 1, z: 0.5 }, { x: -1, y: 1, z: 0.5 }, c, 0)).toBe(-1);
    expect(enterCylinder({ x: 1, y: 2.5, z: 0 }, { x: -1, y: 2.5, z: 0 }, c, 0)).toBe(-1);
    expect(enterCylinder({ x: 2, y: 1, z: 0 }, { x: 1, y: 1, z: 0 }, c, 0)).toBe(-1);
  });
  it('pads by the Throwable radius, and takes a path dropping in through the top', () => {
    expect(enterCylinder({ x: 1, y: 1, z: 0.35 }, { x: -1, y: 1, z: 0.35 }, c, 0.1)).toBeGreaterThan(0);
    expect(enterCylinder({ x: 0, y: 3, z: 0 }, { x: 0, y: 1, z: 0 }, c, 0)).toBeCloseTo(0.6);
  });
});

describe('a Throwable against the Crowd (daggerCrowd.ts)', () => {
  it(
    'Hits a Soldier in the Crowd: its HP falls, the dagger is spent, and an unaware Warband is alerted on the thrower',
    () => {
      const s = scene();
      const i = 0;
      const q = s.crowd.squad[i]!;
      expect(warbandUnaware(s.crowd, s.t.battle, q)).toBe(true);
      const next = step1(s, s.duel(s.crowd, [at(s, s.crowd, i)]));
      const [hit] = soldierHits(next);
      expect(hit).toMatchObject({ thrower: 0, soldier: i, zone: 'torso' });
      expect(hit!.killed).toBeUndefined();
      expect(next.crowd!.hp[i]).toBeCloseTo(s.crowd.hp[i]! - hit!.damage);
      expect(next.crowd!.alive[i]).toBe(1);
      expect(next.daggers).toEqual([]);
      expect(next.crowd!.warbands!.mode[q]).toBe(CHASE);
      expect(next.crowd!.warbands!.chased[q]).toBe(0);
    },
    TIMEOUT,
  );

  it(
    'alerts an unaware Warband its own side Hits, but after nobody: a Warband only ever chases the party',
    () => {
      const s = scene();
      const q = s.crowd.squad[0]!;
      const state = s.duel(s.crowd, [{ ...at(s, s.crowd, 0, 0.6, 'Fuma Shuriken'), owner: 1, team: 1 }]);
      const mate = { ...state.fighters[0]!, team: 1, position: { x: state.fighters[0]!.position.x + 1, z: state.fighters[0]!.position.z } };
      const next = step1(s, { ...state, fighters: state.fighters.map((f, i) => (i === 1 ? mate : f)) });
      expect(soldierHits(next)).toMatchObject([{ thrower: 1, soldier: 0 }]);
      expect(next.crowd!.warbands!.mode[q]).toBe(CHASE);
      expect(next.crowd!.warbands!.chased[q]).toBe(-1);
    },
    TIMEOUT,
  );

  it(
    'a Grappling Hook only hurts a Soldier in the Crowd: it is spent, and its thrower free',
    () => {
      const s = scene();
      const state = s.duel(s.crowd, [at(s, s.crowd, 0, 0.6, 'Grappling Hook')]);
      const out = { ...state.fighters[0]!, throwable: 'Grappling Hook', action: { kind: 'Throw' as const, phase: 'Release' as const, startTick: 1, rope: {} } };
      const next = step1(s, { ...state, fighters: [out as FighterState, ...state.fighters.slice(1)] });
      expect(soldierHits(next)).toHaveLength(1);
      expect(next.crowd!.alive[0]).toBe(1);
      expect(next.daggers).toEqual([]);
      expect(next.fighters[0]!.action.kind).toBe('Idle');
    },
    TIMEOUT,
  );

  it(
    'kills a Soldier at its last HP, in the Crowd, and gives the thrower a dagger back',
    () => {
      const s = scene();
      const crowd = put(s, s.crowd, 0, s.crowd.x[0]!, s.crowd.z[0]!, 1);
      const next = step1(s, s.duel(crowd, [at(s, crowd, 0)]));
      const [hit] = soldierHits(next);
      expect(hit!.killed).toBe(true);
      expect(next.crowd!.alive[0]).toBe(0);
      expect(next.crowd!.hp[0]).toBe(0);
      expect(next.fighters[0]!.daggers).toBe(1);
    },
    TIMEOUT,
  );

  it(
    'passes through a promoted Soldier (it is a Fighter) and an ally, and a Fuma cuts every Soldier on its path once',
    () => {
      const s = scene();
      const [a, b] = [0, 1];
      const c0 = soldierCylinder(s.crowd, a, s.map.field, s.t);
      // Soldier b just behind a, on the Fuma's path.
      let crowd = put(s, s.crowd, b, c0.x - 0.8, c0.z);
      const promoted = { ...crowd, slot: crowd.slot.map((v, k) => (k === a ? 5 : v)) };
      expect(flyHits(s, s.duel(promoted, [at(s, promoted, a, 0.6)]))).toEqual([b]);
      const ally = { ...crowd, team: crowd.team.map((v, k) => (k === a ? 0 : v)) };
      expect(flyHits(s, s.duel(ally, [at(s, ally, a, 0.6)]))).toEqual([b]);
      // A dagger stops at the first.
      expect(flyHits(s, s.duel(crowd, [at(s, crowd, a, 0.6)]))).toEqual([a]);
      const fuma = Object.keys(s.t.throwables).find((k) => s.t.throwables[k]!.pierces)!;
      crowd = { ...crowd, warbands: { ...crowd.warbands!, mode: crowd.warbands!.mode.map(() => CHASE) } };
      expect(flyHits(s, s.duel(crowd, [at(s, crowd, a, 0.6, fuma)]))).toEqual([a, b]);
    },
    TIMEOUT,
  );

  it(
    'a wave cuts every Soldier across its width once, for its own damage, and flies on',
    () => {
      const s = scene();
      const c = soldierCylinder(s.crowd, 0, s.map.field, s.t);
      const { arc, damage, speed } = s.t.projectiles['Crescent']!;
      const chase = { ...s.crowd, warbands: { ...s.crowd.warbands!, mode: s.crowd.warbands!.mode.map(() => CHASE) } };
      // One in its middle, one near its end, and one as far again beside it.
      const crowd = put(s, put(s, chase, 1, c.x, c.z + arc!.width * 0.45), 2, c.x, c.z - arc!.width);
      const sent = (height: number) => {
        const wave: DaggerState = { ...at(s, crowd, 0, 0.7, 'Crescent'), position: { x: c.x + 0.7, y: c.y + height, z: c.z }, velocity: { x: -speed, y: 0, z: 0 }, wave: { swing: 'Left' } };
        let state = s.duel(crowd, [wave]);
        const hits = [];
        for (let k = 0; k < 9; k++) hits.push(...soldierHits((state = step1(s, state))));
        for (const e of hits) expect(e.damage).toBeCloseTo(damage);
        expect(state.daggers).toHaveLength(1);
        return hits.map((e) => e.soldier).filter((i) => i < 3).sort();
      };
      expect(sent(arc!.low)).toEqual([0, 1]);
      // A high one passes over the second, a Levy no taller than a crouch.
      expect(soldierCylinder(crowd, 1, s.map.field, s.t).height).toBeLessThan(1.3);
      expect(sent(arc!.high)).toEqual([0]);
    },
    TIMEOUT,
  );

  it(
    'a wave a Player charges and aims at a Soldier in the Crowd, however short, far off, cuts it and the one behind',
    () => {
      const s = scene();
      const charger = { ...s.duel(s.crowd, []).fighters[0]!, weapon: 'Longsword' };
      const { x, z } = charger.position;
      // The way from the Entrance with the most room.
      const { arena } = { arena: arenaOf(s.t, s.name) };
      const eye = { x, y: charger.y + 1.2, z };
      const ways = Array.from({ length: 32 }, (_, k) => (k * Math.PI) / 16).map((a) => {
        const to = sightTarget({ from: eye, dir: { x: Math.sin(a), y: 0, z: Math.cos(a) } }, 0, [charger], arena, s.t);
        return { a, room: Math.hypot(to.x - x, to.z - z) };
      });
      const { a, room } = ways.reduce((best, w) => (w.room > best.room ? w : best));
      const far = Math.min(14, room - 2);
      expect(far).toBeGreaterThan(3);
      const still = { ...s.crowd, warbands: { ...s.crowd.warbands!, mode: s.crowd.warbands!.mode.map(() => CHASE) } };
      const crowd = put(s, put(s, still, 0, x + Math.sin(a) * far, z + Math.cos(a) * far), 1, x + Math.sin(a) * (far + 1.2), z + Math.cos(a) * (far + 1.2));
      let state = s.duel(crowd, [], { ...charger, facing: a });
      const hits: number[] = [];
      for (let k = 0; k < 62 + 90; k++) {
        // (They stand where they were put: only the wave moves.)
        state = { ...state, crowd: { ...state.crowd!, x: crowd.x, z: crowd.z } };
        const c = soldierCylinder(state.crowd!, 0, s.map.field, s.t);
        const [dx, dy, dz] = [c.x - eye.x, c.y + 0.6 * c.height - eye.y, c.z - eye.z];
        const l = Math.hypot(dx, dy, dz);
        const intent = { ...IDLE_INTENT, face: a, special: k < 61, sight: { from: eye, dir: { x: dx / l, y: dy / l, z: dz / l } } };
        state = step(state, state.fighters.map((_, i) => (i === 0 ? intent : IDLE_INTENT)), s.t);
        hits.push(...soldierHits(state).map((e) => e.soldier));
      }
      expect(hits.filter((i) => i < 2)).toEqual([0, 1]);
    },
    TIMEOUT,
  );
});

describe('a Soldier killed in the Crowd is a kill', () => {
  const m = createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:4242', teams: [0, 0], humans: 1, players: [0] });
  const crowd = { x: [3, 4], z: [5, 6], team: [1, 1], squad: [0, 0], warbands: { rank: [PLAIN] } } as unknown as CrowdState;
  const killed: SimEvent = { type: 'SoldierHit', thrower: 0, soldier: 1, zone: 'head', point: { x: 4, y: 1.5, z: 6 }, damage: 9, travel: { x: 1, y: 0, z: 0 }, ground: 0.5, killed: true };
  const wounded: SimEvent = { ...killed, killed: undefined } as SimEvent;

  it('earns XP by its rank, where it stood, and counts in the Run stats (a Boss kill for the Boss)', () => {
    const tick = { floor: 1, events: [killed, wounded], before: m.duel.fighters, after: m.duel.fighters, crowd, boss: -1, traitors: undefined };
    expect(killXp(tuning, m.config, tick)).toEqual([{ amount: tuning.upgrades.xp.kill.Plain * tuning.upgrades.xp.tier[0]!, at: { x: 4, y: 0.5, z: 6 } }]);
    expect(killXp(tuning, m.config, { ...tick, boss: 1 })[0]!.amount).toBe(tuning.upgrades.xp.kill.Boss * tuning.upgrades.xp.tier[0]!);
    const stats = countStats([NO_STATS, NO_STATS], [killed, wounded], [], m.duel.fighters, 1, crowd.team);
    expect(stats[0]).toEqual({ ...NO_STATS, kills: 1, bosses: 1 });
  });
});

describe('a Delver Run: a Throwable kills a Warband\'s last Soldier in the Crowd', () => {
  it(
    'wipes the Warband (its drops lie where it fell), earns the party its XP and counts the kill',
    () => {
      let m: MatchState = createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:4242', teams: [0], humans: 1, players: [0] });
      const t = arenaTuning(tuning, m.arena);
      const field = battleMapOf(t.battle, m.arena).field;
      const c = m.duel.crowd!;
      const last = 0;
      const q = c.squad[last]!;
      const band = c.squad.flatMap((w, i) => (w === q ? [i] : []));
      // The rest of its Warband already down; the last at 1 HP, far from the party (so in the Crowd).
      const crowd: CrowdState = { ...c, alive: c.alive.map((a, i) => (band.includes(i) && i !== last ? 0 : a)), hp: c.hp.map((h, i) => (i === last ? 1 : band.includes(i) ? 0 : h)) };
      const body = soldierCylinder(crowd, last, field, t);
      const dagger: DaggerState = { owner: 0, team: 0, thrownAt: 1, position: { x: body.x + 0.6, y: body.y + 1, z: body.z }, velocity: { x: -30, y: 0, z: 0 }, ticks: 1 };
      m = { ...m, duel: { ...m.duel, crowd, daggers: [dagger] } };
      const xp = m.delver!.xp;
      m = stepMatch(m, m.duel.fighters.map(() => IDLE_INTENT), tuning);
      expect(m.duel.events.some((e) => e.type === 'SoldierHit' && e.killed)).toBe(true);
      expect(m.delver!.wiped).toContain(q);
      expect(m.events.find((e) => e.type === 'WarbandWiped')).toMatchObject({ warband: q });
      expect(m.events.some((e) => e.type === 'XpGained')).toBe(true);
      expect(m.delver!.xp).toBeGreaterThan(xp);
      expect(m.delver!.stats[0]!.kills).toBe(1);
    },
    TIMEOUT,
  );
});

describe('a Battle: a Throwable kills an enemy Soldier in the Crowd', () => {
  it(
    'is its Player\'s kill and costs the enemy a Ticket',
    () => {
      const base = loadTuningData();
      const m0: MatchState = createMatch(base, { format: 'Battle', bestOf: 1, seed: 3, teams: [0] });
      const field = battleMapOf(base.battle, m0.arena).field;
      const c = m0.duel.crowd!;
      // The enemy Soldier farthest from the Player: never promoted this Tick.
      const me = m0.duel.fighters[0]!;
      let far = -1;
      for (let i = 0; i < c.x.length; i++) if (c.team[i] === 1 && (far < 0 || Math.hypot(c.x[i]! - me.position.x, c.z[i]! - me.position.z) > Math.hypot(c.x[far]! - me.position.x, c.z[far]! - me.position.z))) far = i;
      const crowd: CrowdState = { ...c, hp: c.hp.map((h, i) => (i === far ? 1 : h)) };
      const body = soldierCylinder(crowd, far, field, base);
      const dagger: DaggerState = { owner: 0, team: 0, thrownAt: 1, position: { x: body.x + 0.6, y: body.y + 1, z: body.z }, velocity: { x: -30, y: 0, z: 0 }, ticks: 1 };
      const idle = (m: MatchState) => m.duel.fighters.map(() => IDLE_INTENT);
      const without = stepMatch({ ...m0, duel: { ...m0.duel, crowd } }, idle(m0), base);
      const thrown = stepMatch({ ...m0, duel: { ...m0.duel, crowd, daggers: [dagger] } }, idle(m0), base);
      expect(thrown.duel.crowd!.alive[far]).toBe(0);
      expect(thrown.duel.crowd!.players[0]!.kills).toBe(without.duel.crowd!.players[0]!.kills + 1);
      expect(thrown.duel.crowd!.tickets[1]).toBe(without.duel.crowd!.tickets[1]! - 1);
    },
    TIMEOUT,
  );
});
