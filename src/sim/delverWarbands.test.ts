import { describe, expect, it } from 'vitest';
import { controllerIntents, type Controller } from '../controllers/controller';
import { createDelverPilot } from '../controllers/delverPilot';
import { lineupAis, type Lineup } from '../controllers/lineup';
import { loadTuningData, type TuningData } from '../tuning';
import { groundOf } from './battlefield';
import { walkDistance, walkField, type CrowdState } from './crowd';
import { arenaTuning, deployWarbands, floorOf, floorTroops, prisonerPost, prisonerWarband, warbandHomes } from './delver';
import { battleMapOf, clearanceAt, inSight } from './destinations';
import { bossHold, floorDuel, stairsBlocked } from './delverRun';
import { runSeed } from './dungeon';
import { hashValue } from './hash';
import { IDLE_INTENT, type Intent } from './intent';
import { createMatch, stairsTicksNeeded, stepMatch, takeOverFighter, type MatchState } from './match';
import { restore, snapshot } from './snapshot';
import type { FighterState } from './state';
import { BOSS, CHASE, ELITE, GUARD, PATROL } from './warband';
import { flatFloors, flatHalls, noStairsGuard } from './delver/flat.testdata';

const base = noStairsGuard(flatFloors(loadTuningData()));
/** Three Floors, one a tier (so Floor 1 is tier 1, Floor 2 tier 2, Floor 3 tier 3), with Warbands at the Tuning Data's own fill. */
const tuning: TuningData = { ...base, delver: { ...base.delver, tiers: 3, floorsPerTier: 1 } };
/** `tuning` with no Boss and no elite posts: the Stage 3 tests that count Warbands or pin their HP to a template run on it (every Floor of `tuning` is a Boss Floor). */
const plain: TuningData = { ...tuning, delver: { ...tuning.delver, elitePosts: 0, warbands: tuning.delver.warbands.map(({ boss: _b, ...tier }) => tier) } };
const ARENA = 'gen:greybox:4242';
const SEED = runSeed(ARENA);
const { attackSlots } = tuning.delver;
const { promote, demote } = tuning.battle.bubble;
const TIMEOUT = 120_000;

/** A Delver Run of `humans` Players (Team 0, the first `humans` slots), on `t`. */
const start = (humans = 1, t: TuningData = tuning): MatchState =>
  createMatch(t, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: ARENA, teams: Array<number>(humans).fill(0), humans, players: Array.from({ length: humans }, (_, i) => i) });

const idle = (m: MatchState): Intent[] => m.duel.fighters.map(() => IDLE_INTENT);
/** `m` stepped once with every Fighter idle. */
const tick = (m: MatchState): MatchState => stepMatch(m, idle(m), tuning);
const planOf = (m: MatchState) => floorOf(tuning, m.arena)!.plan;
const planOf2 = (m: MatchState, t: TuningData) => floorOf(t, m.arena)!.plan;
/** Fighter `i` stood at (x, z) on the ground. */
const put = (m: MatchState, i: number, x: number, z: number): MatchState => ({ ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, k) => (k === i ? { ...f, position: { x, z }, y: 0 } : f)) } });
const edit = (m: MatchState, f: (c: CrowdState) => CrowdState): MatchState => ({ ...m, duel: { ...m.duel, crowd: f(m.duel.crowd!) } });
/** The living Soldiers (Crowd indices) of Warband `q`. */
const members = (c: CrowdState, q: number): number[] => c.squad.flatMap((s, i) => (s === q && c.alive[i] ? [i] : []));
/** The Warbands in `mode`, by index. */
const warbandsIn = (c: CrowdState, mode: number): number[] => c.warbands!.mode.flatMap((x, q) => (x === mode ? [q] : []));
/** The Pool slots bound to a Soldier. */
const bound = (m: MatchState): number[] => m.duel.fighters.flatMap((f, k) => (f.soldier ? [k] : []));
/** A guard's post (its Hall's centre). */
const postOf = (m: MatchState, q: number) => warbandHomes(planOf(m)).posts[m.duel.crowd!.warbands!.post[q]!]!;
const maxPromoted = (m: MatchState, ticks: number, role?: string): { m: MatchState; most: number } => {
  let most = 0;
  for (let k = 0; k < ticks; k++) {
    m = tick(m);
    most = Math.max(most, m.duel.fighters.filter((f) => f.soldier && (role === undefined || f.soldier.role === role)).length);
  }
  return { m, most };
};

describe('a Floor with Warbands', { timeout: TIMEOUT }, () => {
  it('has its Warbands at their posts and patrols, a guard at each filled post and a patrol on each filled loop', () => {
    const m = start(1, plain);
    const c = m.duel.crowd!;
    const plan = planOf2(m, plain);
    const homes = warbandHomes(plan);
    const w = c.warbands!;
    expect(w.mode.length).toBe(Math.ceil((plan.markers.posts.length * plain.delver.postFill) / 100) + Math.ceil((plan.markers.patrols.length * plain.delver.patrolFill) / 100));
    expect(warbandsIn(c, GUARD).length).toBeGreaterThan(0);
    expect(warbandsIn(c, PATROL).length).toBeGreaterThan(0);
    for (let q = 0; q < w.mode.length; q++) {
      const home = w.mode[q] === GUARD ? homes.posts[w.post[q]!]! : homes.patrols[w.patrol[q]!]![(w.leg[q]! - 1 + homes.patrols[w.patrol[q]!]!.length) % homes.patrols[w.patrol[q]!]!.length]!;
      const them = members(c, q);
      expect(them.length).toBe(w.size[q]);
      for (const i of them) expect(Math.hypot(c.x[i]! - home.x, c.z[i]! - home.z)).toBeLessThan(16);
    }
  });

  it('sizes its Warbands by the humans (1 and 3), each held to the Squad size', () => {
    const one = start(1).duel.crowd!;
    const three = start(3).duel.crowd!;
    expect(three.warbands!.mode).toEqual(one.warbands!.mode);
    let bigger = 0;
    for (let q = 0; q < one.warbands!.size.length; q++) {
      expect(three.warbands!.size[q]!).toBeGreaterThanOrEqual(one.warbands!.size[q]!);
      expect(three.warbands!.size[q]!).toBeLessThanOrEqual(tuning.battle.squad.size);
      expect(members(three, q)).toHaveLength(three.warbands!.size[q]!);
      if (three.warbands!.size[q]! > one.warbands!.size[q]!) bigger++;
    }
    expect(bigger).toBeGreaterThan(0);
  });

  it('gives its Soldiers HP by tier alone: a Floor of tier 1 against tier 2 and 3', () => {
    const m = start(1, plain);
    const hpOf = (floor: number): number[] => {
      const crowd = floorDuel(plain, m.config, floor, null, m.duel.rng).crowd!;
      const tier = Math.ceil(floor / plain.delver.floorsPerTier);
      const scales = plain.delver.warbands[tier - 1]!.guard.concat(plain.delver.warbands[tier - 1]!.patrol).map((t) => t.hpScale);
      expect(crowd.warbands!.mode.length).toBeGreaterThan(0);
      return crowd.maxHp!.map((max, i) => {
        expect(crowd.hp[i]).toBe(max);
        const ratio = max / (floorTroops(plain.delver).troops[crowd.troop[i]!]!.hp * plain.delver.tierHp[tier - 1]!);
        expect(scales.some((s) => Math.abs(s - ratio) < 1e-9)).toBe(true);
        return max / floorTroops(plain.delver).troops[crowd.troop[i]!]!.hp;
      });
    };
    const [one, two, three] = [1, 2, 3].map(hpOf);
    expect(Math.max(...one!)).toBeLessThan(Math.max(...two!));
    expect(Math.max(...two!)).toBeLessThan(Math.max(...three!));
    expect(plain.delver.tierHp[1]).toBeGreaterThan(plain.delver.tierHp[0]!);
  });

  it('does not hurt a full Fighter by an unpromoted Soldier: the Player among a Warband for 600 Ticks (no Promotion possible)', () => {
    const none: TuningData = { ...tuning, battle: { ...tuning.battle, bubble: { ...tuning.battle.bubble, promote: 0 } } };
    let m = start(1, none);
    const q = warbandsIn(m.duel.crowd!, GUARD)[0]!;
    const home = warbandHomes(floorOf(none, m.arena)!.plan).posts[m.duel.crowd!.warbands!.post[q]!]!;
    m = put(m, 0, home.x, home.z);
    const full = m.duel.fighters[0]!.hp;
    let chased = false;
    for (let k = 0; k < 600; k++) {
      m = stepMatch(m, idle(m), none);
      expect(m.duel.fighters[0]!.hp).toBe(full);
      expect(bound(m)).toEqual([]);
      if (m.duel.crowd!.warbands!.mode[q] === CHASE) chased = true;
    }
    expect(chased).toBe(true);
    expect(m.status.status).toBe('InProgress');
  });

  it('promotes the Soldiers of a guarded Hall the Player walks into, at most attackSlots[0] holding Attack Slots solo and 3 each with two', () => {
    const solo = (() => {
      const m = start(1);
      const q = warbandsIn(m.duel.crowd!, GUARD).sort((a, b) => members(m.duel.crowd!, b).length - members(m.duel.crowd!, a).length)[0]!;
      const home = postOf(m, q);
      return { m: put(m, 0, home.x, home.z), q };
    })();
    const soloRun = maxPromoted(solo.m, 300, 'Attack');
    expect(soloRun.most).toBeGreaterThan(0);
    expect(soloRun.most).toBeLessThanOrEqual(attackSlots[0]!);

    const pair = start(2);
    const q = warbandsIn(pair.duel.crowd!, GUARD).sort((a, b) => members(pair.duel.crowd!, b).length - members(pair.duel.crowd!, a).length)[0]!;
    const home = postOf(pair, q);
    const two = maxPromoted(put(put(pair, 0, home.x, home.z), 1, home.x + 1, home.z + 1), 300, 'Attack');
    expect(two.most).toBeGreaterThan(0);
    expect(two.most).toBeLessThanOrEqual(2 * attackSlots[1]!);
    // Every promoted Soldier is of the Warband the party walked into (or another beside it): a bound Fighter is a Team 1 enemy.
    for (const k of bound(two.m)) expect(two.m.duel.fighters[k]!.team).toBe(1);
  });

  it('promotes nobody through a Wall: a Soldier within promote flat of the Player, a long walk away round a Wall', () => {
    const m0 = start();
    const t = arenaTuning(tuning, m0.arena);
    const map = battleMapOf(t.battle, m0.arena);
    const plan = planOf(m0);
    const spawn = plan.markers.spawns[0]!;
    const fromSpawn = walkField(t.battle, map, spawn.x, spawn.z, 0);
    // A spot P the party can walk to, and a spot S within promote flat of it, out of its sight, a long walk from it.
    let found: { p: { x: number; z: number }; s: { x: number; z: number } } | null = null;
    const xs = plan.halls.map((h) => h.rect);
    search: for (let px = Math.min(...xs.map((r) => r.x0)); px <= Math.max(...xs.map((r) => r.x1)); px += 2)
      for (let pz = Math.min(...xs.map((r) => r.z0)); pz <= Math.max(...xs.map((r) => r.z1)); pz += 2) {
        const on = groundOf(t.battle, map.field, px, pz, 0);
        if (on < 0 || clearanceAt(map.fields, px, pz, on) < 1 || !Number.isFinite(walkDistance(fromSpawn, px, pz, on))) continue;
        const from = walkField(t.battle, map, px, pz, 0);
        for (let dx = -9; dx <= 9; dx++)
          for (let dz = -9; dz <= 9; dz++) {
            const sx = px + dx;
            const sz = pz + dz;
            const at = groundOf(t.battle, map.field, sx, sz, 0);
            if (at < 0 || Math.hypot(dx, dz) > promote - 1 || clearanceAt(map.fields, sx, sz, at) < 1 || !Number.isFinite(walkDistance(fromSpawn, sx, sz, at))) continue;
            if (walkDistance(from, sx, sz, at) >= promote + 6 && !inSight(map.fields, sx, sz, px, pz, 0, 0, 0)) {
              found = { p: { x: px, z: pz }, s: { x: sx, z: sz } };
              break search;
            }
          }
      }
    expect(found).not.toBeNull();
    const { p, s } = found!;
    expect(Math.hypot(p.x - s.x, p.z - s.z)).toBeLessThanOrEqual(promote);
    // One Soldier of the first guard stands at S, the rest of its Warband fallen, so only that Soldier could be promoted (and a lone remnant never chases).
    const c = m0.duel.crowd!;
    const q = warbandsIn(c, GUARD)[0]!;
    const them = members(c, q);
    const ground = groundOf(t.battle, map.field, s.x, s.z, 0);
    let m = edit(m0, (cc) => ({
      ...cc,
      x: cc.x.map((x, i) => (i === them[0] ? s.x : x)),
      z: cc.z.map((z, i) => (i === them[0] ? s.z : z)),
      surface: cc.surface.map((v, i) => (i === them[0] ? ground : v)),
      alive: cc.alive.map((a, i) => (them.includes(i) && i !== them[0] ? 0 : a)),
      hp: cc.hp.map((h, i) => (them.includes(i) && i !== them[0] ? 0 : h)),
    }));
    m = put(m, 0, p.x, p.z);
    const toPlayer = walkField(t.battle, map, p.x, p.z, 0);
    for (let k = 0; k < 150; k++) {
      m = stepMatch(m, idle(m), tuning);
      // Promoted only by walking: a bound Fighter of that Warband is within promote of the Player by the walk, never by the ground across.
      for (const f of m.duel.fighters) {
        if (f.soldier?.index !== them[0]) continue;
        expect(walkDistance(toPlayer, f.position.x, f.position.z, groundOf(t.battle, map.field, f.position.x, f.position.z, f.y))).toBeLessThanOrEqual(promote + 1);
      }
      if (k < 20) expect(bound(m)).toEqual([]);
    }
    expect(m.status.status).toBe('InProgress');
  });

  it('demotes the promoted when the Player is far away, their HP written back to the Crowd', () => {
    let m = start();
    const plan = planOf(m);
    const t = arenaTuning(tuning, m.arena);
    const map = battleMapOf(t.battle, m.arena);
    const spawn = plan.markers.spawns[0]!;
    const fromSpawn = walkField(t.battle, map, spawn.x, spawn.z, 0);
    // The guarded Hall furthest by walking from the Entrance, so the spawn is past `demote` from all of it.
    const c0 = m.duel.crowd!;
    const q = warbandsIn(c0, GUARD).sort((a, b) => walkDistance(fromSpawn, c0.x[members(c0, b)[0]!]!, c0.z[members(c0, b)[0]!]!, 0) - walkDistance(fromSpawn, c0.x[members(c0, a)[0]!]!, c0.z[members(c0, a)[0]!]!, 0))[0]!;
    const i0 = members(c0, q)[0]!;
    expect(walkDistance(fromSpawn, c0.x[i0]!, c0.z[i0]!, c0.surface[i0]!)).toBeGreaterThan(demote + 2);
    const home = postOf(m, q);
    m = put(m, 0, home.x, home.z);
    for (let k = 0; k < 120 && bound(m).length === 0; k++) m = tick(m);
    const was = bound(m);
    expect(was.length).toBeGreaterThan(0);
    const soldiers = new Map(was.map((k) => [k, m.duel.fighters[k]!.soldier!.index]));
    m = { ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, k): FighterState => (soldiers.has(k) ? { ...f, hp: 17 } : f)) } };
    m = put(m, 0, spawn.x, spawn.z);
    for (let k = 0; k < 600 && bound(m).length > 0; k++) m = tick(m);
    expect(bound(m)).toEqual([]);
    for (const [k, i] of soldiers) {
      expect(m.duel.fighters[k]!.soldier).toBeUndefined();
      expect(m.duel.crowd!.slot[i]).toBe(-1);
      expect(m.duel.crowd!.alive[i]).toBe(1);
      expect(m.duel.crowd!.hp[i]).toBeCloseTo(17, 5);
    }
  });

  it('keeps a wiped Warband dead for the Floor, and deals the next Floor its own Warbands', () => {
    let m = start();
    const q = warbandsIn(m.duel.crowd!, GUARD)[0]!;
    const dead = members(m.duel.crowd!, q);
    m = edit(m, (c) => ({ ...c, alive: c.alive.map((a, i) => (dead.includes(i) ? 0 : a)), hp: c.hp.map((h, i) => (dead.includes(i) ? 0 : h)) }));
    const wipeTicks = 60 * 60;
    for (let k = 0; k < wipeTicks; k++) {
      m = tick(m);
      if (k % 600 === 0) for (const i of dead) expect(m.duel.crowd!.alive[i]).toBe(0);
    }
    for (const i of dead) expect(m.duel.crowd!.alive[i]).toBe(0);
    expect(m.duel.crowd!.squads.living[q]).toBe(0);
    expect(m.status.status).toBe('InProgress');
    // The next Floor: its own Crowd, every Warband alive.
    m = { ...m, nextDuelTick: m.tick + 1 };
    m = tick(m);
    expect(m.delver!.floor).toBe(2);
    const t2 = arenaTuning(tuning, m.arena);
    const built = floorOf(tuning, m.arena)!;
    expect(m.duel.crowd).toEqual(deployWarbands(t2, built.plan, built.field, SEED, 2, 1));
    expect(m.duel.crowd!.alive.every((a) => a === 1)).toBe(true);
  });

  it('sizes the Warbands by the whole party: its AI allies add Soldiers as its Players do', () => {
    const crowdOf = (party: number, humans: number) =>
      createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: ARENA, teams: Array<number>(party).fill(0), humans, players: Array.from({ length: humans }, (_, i) => i) }).duel.crowd!;
    const m = start();
    const t1 = arenaTuning(tuning, m.arena);
    const built = floorOf(tuning, m.arena)!;
    const dealt = (party: number) => deployWarbands(t1, built.plan, built.field, SEED, 1, party);
    expect(crowdOf(3, 1)).toEqual(dealt(3));
    expect(crowdOf(3, 1)).toEqual(crowdOf(3, 3));
    expect(crowdOf(3, 1).troop.length).toBeGreaterThan(crowdOf(1, 1).troop.length);
  });

  it('heals at a fire with a Warband chasing nearby', () => {
    let m = start();
    const fire = planOf(m).markers.fires[0]!;
    // The patrol whose loop passes nearest the fire, so the Leash (a walk from its loop) doesn't end the chase the moment it starts.
    const loops = warbandHomes(planOf(m)).patrols;
    const loopGap = (q: number) => Math.min(...loops[m.duel.crowd!.warbands!.patrol[q]!]!.map((p) => Math.hypot(p.x - fire.x, p.z - fire.z)));
    const q = warbandsIn(m.duel.crowd!, PATROL).sort((a, b) => loopGap(a) - loopGap(b))[0]!;
    const them = members(m.duel.crowd!, q);
    const t = arenaTuning(tuning, m.arena);
    const map = battleMapOf(t.battle, m.arena);
    const spots = [4, -4, 5, -5, 3, -3].flatMap((dx) => [0, 3, -3].map((dz) => ({ x: fire.x + dx, z: fire.z + dz }))).filter((p) => {
      const on = groundOf(t.battle, map.field, p.x, p.z, 0);
      return on >= 0 && clearanceAt(map.fields, p.x, p.z, on) >= 0.5;
    });
    expect(spots.length).toBeGreaterThanOrEqual(them.length);
    m = edit(m, (c) => ({
      ...c,
      x: c.x.map((x, i) => (them.includes(i) ? spots[them.indexOf(i)]!.x : x)),
      z: c.z.map((z, i) => (them.includes(i) ? spots[them.indexOf(i)]!.z : z)),
      surface: c.surface.map((s, i) => (them.includes(i) ? groundOf(t.battle, map.field, spots[them.indexOf(i)]!.x, spots[them.indexOf(i)]!.z, 0) : s)),
      // Facing the fire, so a view cone sees the Player there whichever way the patrol was walking.
      heading: c.heading.map((h, i) => (them.includes(i) ? Math.atan2(fire.x - spots[them.indexOf(i)]!.x, fire.z - spots[them.indexOf(i)]!.z) : h)),
    }));
    m = { ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === 0 ? { ...f, position: { x: fire.x, z: fire.z }, y: 0, hp: f.maxHp / 2 } : f)) } };
    let chased = false;
    let rested = false;
    for (let k = 0; k < 120; k++) {
      m = tick(m);
      if (m.duel.crowd!.warbands!.mode[q] === CHASE) chased = true;
      if (m.events.some((e) => e.type === 'Rested')) rested = true;
    }
    expect(chased).toBe(true);
    expect(rested).toBe(true);
    expect(m.duel.fighters[0]!.hp).toBeGreaterThan(m.duel.fighters[0]!.maxHp / 2);
    expect(m.delver!.restUsed[0]!.healed).toEqual([0]);
  });

  it('keeps the Stairs from counting while a Warband is on the party, promoted enemies beside it', () => {
    // On a Floor with no Boss: a Boss Floor's Stairs wait for its Boss (docs/plans/delver.md, Stage 4).
    // No Leash: the guard is put by the Stairs, far from its post.
    const nb: TuningData = { ...tuning, delver: { ...tuning.delver, leash: 1e9, warbands: tuning.delver.warbands.map(({ boss: _b, ...tier }) => tier) } };
    let m = start(1, nb);
    const { zone } = planOf2(m, nb).markers.stairs;
    const cx = (zone.x0 + zone.x1) / 2;
    const cz = (zone.z0 + zone.z1) / 2;
    const q = warbandsIn(m.duel.crowd!, GUARD)[0]!;
    const them = members(m.duel.crowd!, q);
    const t = arenaTuning(nb, m.arena);
    const map = battleMapOf(t.battle, m.arena);
    const at = (i: number) => ({ x: cx + 3 + (i % 3) * 0.8, z: cz + 3 + Math.floor(i / 3) * 0.8 });
    expect(groundOf(t.battle, map.field, at(0).x, at(0).z, 0)).toBeGreaterThanOrEqual(0);
    m = edit(m, (c) => ({
      ...c,
      x: c.x.map((x, i) => (them.includes(i) ? at(them.indexOf(i)).x : x)),
      z: c.z.map((z, i) => (them.includes(i) ? at(them.indexOf(i)).z : z)),
      surface: c.surface.map((s, i) => (them.includes(i) ? groundOf(t.battle, map.field, at(them.indexOf(i)).x, at(them.indexOf(i)).z, 0) : s)),
      // Facing the zone, so a view cone sees the party there whichever way the guard was looking.
      heading: c.heading.map((h, i) => (them.includes(i) ? Math.atan2(cx - at(them.indexOf(i)).x, cz - at(them.indexOf(i)).z) : h)),
    }));
    // The whole party in the zone: only the enemies keep it there.
    m = { ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f) => (f.team === 0 ? { ...f, position: { x: cx, z: cz }, y: 0 } : f)) } };
    let sawPromoted = false;
    let chased = false;
    for (let k = 0; k < stairsTicksNeeded(nb) + 5 && m.delver!.phase === 'Exploring'; k++) {
      m = stepMatch(m, idle(m), nb);
      if (bound(m).length > 0) sawPromoted = true;
      if (m.duel.crowd!.warbands!.mode[q] === CHASE) chased = true;
      if (m.duel.crowd!.warbands!.mode[q] === CHASE) expect(stairsBlocked(planOf2(m, nb), m.duel.crowd!, m.duel.fighters, t.battle, nb.delver.stairsClear)).toBe(true);
    }
    expect(sawPromoted).toBe(true);
    expect(chased).toBe(true);
    expect(m.delver!.phase).toBe('Exploring');
    expect(m.delver!.stairsTicks).toBe(0);
    expect(m.events.some((e) => e.type === 'StairsTaken')).toBe(false);
  });

  it('blocks the Stairs for a chasing Warband, or an aware enemy Fighter within delver.stairsClear of the zone', () => {
    const nb: TuningData = { ...tuning, delver: { ...tuning.delver, warbands: tuning.delver.warbands.map(({ boss: _b, ...tier }) => tier) } };
    const m = start(1, nb);
    const plan = planOf2(m, nb);
    const { zone, y } = plan.markers.stairs;
    const cx = (zone.x0 + zone.x1) / 2;
    const cz = (zone.z0 + zone.z1) / 2;
    const { battle } = arenaTuning(nb, m.arena);
    const clear = nb.delver.stairsClear;
    expect(clear).toBeGreaterThan(0);
    const crowd = m.duel.crowd!;
    const w = crowd.warbands!;
    const q = w.mode.findIndex((_, k) => crowd.squad.some((sq, s) => sq === k && crowd.alive[s] === 1));
    const withMode = (mode: number): CrowdState => ({ ...crowd, warbands: { ...w, mode: w.mode.map((v, k) => (k === q ? mode : v)) } });
    // Every Warband at home and no enemy Fighter in play: the Stairs are free.
    expect(stairsBlocked(plan, crowd, m.duel.fighters, battle, clear)).toBe(false);
    expect(stairsBlocked(plan, withMode(CHASE), m.duel.fighters, battle, clear)).toBe(true);
    // A chasing Warband with no Soldier alive blocks nothing.
    const dead = withMode(CHASE);
    expect(stairsBlocked(plan, { ...dead, alive: dead.alive.map((a, s) => (dead.squad[s] === q ? 0 : a)) }, m.duel.fighters, battle, clear)).toBe(false);
    // An enemy Fighter of no Warband (a traitor's) in play: near the zone it blocks, past stairsClear or a level away it does not.
    const e = m.duel.fighters.findIndex((f) => f.team === 1);
    const enemyAt = (x: number, z: number, fy = y) => m.duel.fighters.map((f, i) => (i === e ? { ...f, benched: undefined, death: undefined, soldier: undefined, position: { x, z }, y: fy } : f));
    expect(stairsBlocked(plan, crowd, enemyAt(cx + clear - 1, cz), battle, clear)).toBe(true);
    expect(stairsBlocked(plan, crowd, enemyAt(cx + clear + 1, cz), battle, clear)).toBe(false);
    expect(stairsBlocked(plan, crowd, enemyAt(cx, cz, y + battle.levels.height), battle, clear)).toBe(false);
    expect(stairsBlocked(plan, crowd, enemyAt(cx + clear - 1, cz), battle, 0)).toBe(false);
  });

  it('is a Defeat when promoted enemies wipe the party', () => {
    let m = start();
    const LINEUP: Lineup = [{ team: 0, pilot: { kind: 'Player', player: 0 } }, ...Array.from({ length: 4 }, () => ({ team: 1, pilot: { kind: 'AI' as const, difficulty: 'Floor' } }))];
    const idlePlayer: Controller = { intent: () => IDLE_INTENT };
    const cs = lineupAis(tuning, LINEUP, 'Gauntlet', { seed: 7 }).map((c) => c ?? idlePlayer);
    const q = warbandsIn(m.duel.crowd!, GUARD)[0]!;
    const home = postOf(m, q);
    m = put(m, 0, home.x, home.z);
    m = { ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === 0 ? { ...f, hp: 3 } : f)) } };
    const ended: string[] = [];
    for (let k = 0; k < 20 * 60 && m.status.status === 'InProgress'; k++) {
      m = stepMatch(m, controllerIntents(m.duel, cs), tuning);
      for (const e of m.events) if (e.type === 'RunEnd') ended.push(`${e.winner}`);
    }
    expect(m.status).toMatchObject({ status: 'Over', winner: 1 });
    expect(ended).toEqual(['1']);
    expect(m.duel.fighters[0]!.death).toBeDefined();
  });

  it('is deterministic across a Floor change with Warbands, and re-simulates from a snapshot taken before a Promotion', () => {
    const LINEUP: Lineup = [{ team: 0, pilot: { kind: 'Player', player: 0 } }, ...Array.from({ length: 4 }, () => ({ team: 1, pilot: { kind: 'AI' as const, difficulty: 'Floor' } }))];
    const FLOOR_CHANGE = 400;
    const TICKS = 700;
    const initial = (): MatchState => {
      let m = start();
      const q = warbandsIn(m.duel.crowd!, GUARD)[0]!;
      const home = postOf(m, q);
      m = put(m, 0, home.x, home.z);
      // A Fighter that outlasts the fight, and the Floor changing at a fixed Tick: no Descent needed.
      return { ...m, nextDuelTick: FLOOR_CHANGE, duel: { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === 0 ? { ...f, hp: 100_000, maxHp: 100_000 } : f)) } };
    };
    const states: MatchState[] = [];
    const intents: Intent[][] = [];
    {
      let m = initial();
      const cs: Controller[] = lineupAis(tuning, LINEUP, 'Gauntlet', { seed: 7 }).map((c) => c ?? createDelverPilot(tuning));
      states.push(m);
      for (let k = 0; k < TICKS; k++) {
        const these = controllerIntents(m.duel, cs);
        intents.push(these);
        m = stepMatch(m, these, tuning);
        states.push(m);
      }
    }
    expect(states.some((s) => bound(s).length > 0)).toBe(true);
    expect(states.at(-1)!.delver!.floor).toBe(2);
    expect(states.at(-1)!.duel.crowd!.warbands!.mode.length).toBeGreaterThan(0);
    // The same Intents, again: the same hash at every Tick.
    let m = initial();
    states.forEach((s, k) => {
      expect(hashValue(m)).toBe(hashValue(s));
      if (k < intents.length) m = stepMatch(m, intents[k]!, tuning);
    });
    // A snapshot restored before the first Promotion re-simulates the same hashes.
    const first = states.findIndex((s) => bound(s).length > 0);
    for (const back of [Math.max(0, first - 2), Math.max(0, first - 30), first]) {
      let r = restore(snapshot(states[back]!));
      for (let k = back; k < states.length - 1; k += 1) {
        r = stepMatch(r, intents[k]!, tuning);
        expect(hashValue(r)).toBe(hashValue(states[k + 1]!));
      }
    }
  });

  it('keeps every Warband its size across an AI Takeover, and into the next Floor', () => {
    const a = start(2);
    const b = takeOverFighter(a, 1);
    expect(b.delver!.away).toEqual([1]);
    expect(b.duel.crowd).toBe(a.duel.crowd);
    let ra = a;
    let rb = b;
    for (let k = 0; k < 120; k++) {
      ra = tick(ra);
      rb = tick(rb);
    }
    expect(rb.duel.crowd!.warbands!.size).toEqual(ra.duel.crowd!.warbands!.size);
    expect(rb.duel.crowd).toEqual(ra.duel.crowd);
    for (const m of [ra, rb]) expect(m.config.humans).toBe(2);
    const next = (m: MatchState) => tick({ ...m, nextDuelTick: m.tick + 1 });
    const [na, nb] = [next(ra), next(rb)];
    expect(nb.delver!.floor).toBe(2);
    expect(nb.duel.crowd).toEqual(na.duel.crowd);
    expect(nb.duel.crowd!.warbands!.size).toEqual(na.duel.crowd!.warbands!.size);
  });
});

describe("the Bubbles' Boss rule", { timeout: TIMEOUT }, () => {
  // `tuning` makes every Floor the last of its tier, so Floor 1 is a Boss Floor: its Boss Hall is the Stairs Hall.
  // On `flatHalls` (7b's Floors): the shipped data's throne stands the Boss Soldier on a dais, which these cases (flat ground, Players at y 0) are not about.
  const flatT = flatHalls(tuning);
  const m = start(2, flatT);
  const plan = planOf2(m, flatT);
  const hall = plan.halls[plan.stairs]!;
  const hold = (fighters = m.duel.fighters, away?: readonly number[]) => bossHold(plan, m.duel.crowd!, fighters, m.config, away);
  const standing = (i: number, x: number, z: number, hp?: number) => m.duel.fighters.map((f, k) => (k === i ? { ...f, position: { x, z }, y: 0, ...(hp === undefined ? {} : { hp }) } : f));

  it('names the lowest Crowd index of the rank 2 Warband as the Boss Soldier, and holds nothing while the party is elsewhere', () => {
    expect(hall.kind).toBe('Boss');
    const c = m.duel.crowd!;
    const q = c.warbands!.rank.indexOf(BOSS);
    expect(q).toBeGreaterThanOrEqual(0);
    const got = hold()!;
    expect(got.soldier).toBe(c.squad.findIndex((sq) => sq === q));
    expect(c.squad[got.soldier]).toBe(q);
    expect(got.hold).toBe(false);
  });

  it('holds while a present Player stands in the Boss Hall, edges included, flat', () => {
    expect(hold(standing(0, hall.cx, hall.cz))!.hold).toBe(true);
    expect(hold(standing(1, hall.cx, hall.cz))!.hold).toBe(true);
    expect(hold(standing(0, hall.rect.x0, hall.rect.z1))!.hold).toBe(true);
    expect(hold(standing(0, hall.rect.x1, hall.rect.z0))!.hold).toBe(true);
    expect(hold(standing(0, hall.rect.x0 - 0.01, hall.cz))!.hold).toBe(false);
    expect(hold(standing(0, hall.cx, hall.rect.z1 + 0.01))!.hold).toBe(false);
  });

  it('does not hold for a fallen Player, an away Player, or a Fighter out of the Duel; holds again for the other Player', () => {
    expect(hold(standing(0, hall.cx, hall.cz, 0))!.hold).toBe(false);
    expect(hold(standing(0, hall.cx, hall.cz), [0])!.hold).toBe(false);
    expect(hold(standing(0, hall.cx, hall.cz), [1])!.hold).toBe(true);
    const out = m.duel.fighters.map((f, k) => (k === 0 ? { ...f, position: { x: hall.cx, z: hall.cz }, y: 0, benched: true as const } : f));
    expect(hold(out)!.hold).toBe(false);
  });

  it('is undefined on a Floor with no Boss Warband', () => {
    const none: TuningData = { ...tuning, delver: { ...tuning.delver, warbands: tuning.delver.warbands.map(({ boss: _b, ...tier }) => tier) } };
    const plain = start(1, none);
    const p = planOf2(plain, none);
    expect(plain.duel.crowd!.warbands!.rank.includes(BOSS)).toBe(false);
    expect(bossHold(p, plain.duel.crowd!, plain.duel.fighters, plain.config)).toBeUndefined();
  });

  it('is passed to the Bubbles by a stepped Floor: the Boss Soldier stood beside a Player in the Boss Hall is promoted', () => {
    const c = m.duel.crowd!;
    const boss = bossHold(plan, c, m.duel.fighters, m.config)!.soldier;
    const moved = put(edit(m, (x) => ({ ...x, x: x.x.map((v, i) => (i === boss ? hall.cx + 1 : v)), z: x.z.map((v, i) => (i === boss ? hall.cz : v)) })), 0, hall.cx, hall.cz);
    const next = stepMatch(moved, idle(moved), flatT);
    expect(next.duel.crowd!.slot[boss]).toBeGreaterThanOrEqual(0);
  });
});

describe('the Prisoner Hall guard in a Run (docs/plans/prisoner.md, Stage 2)', { timeout: TIMEOUT }, () => {
  // The Set Piece Gallery (one Floor, the shipped Tuning Data) holds a Prisoner Hall off its path, so its guard can be played in one go.
  const full = loadTuningData();
  const gallery = (): MatchState => createMatch(full, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: ARENA, teams: [0], humans: 1, players: [0], delverGallery: true });
  const step = (m: MatchState): MatchState => stepMatch(m, idle(m), full);
  const m0 = gallery();
  const plan = floorOf(full, m0.arena)!.plan;
  const pr = plan.markers.prisoners![0]!;
  const hall = plan.halls[pr.hall]!;
  const q = prisonerWarband(plan, m0.duel.crowd!);
  /** Fighter `i` stood at (x, z) on the Prisoner Hall's floor. */
  const stand = (m: MatchState, i: number, x: number, z: number): MatchState => ({ ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, k) => (k === i ? { ...f, position: { x, z }, y: hall.y } : f)) } });
  const inCage = (x: number, z: number) => x > pr.cage.x0 && x < pr.cage.x1 && z > pr.cage.z0 && z < pr.cage.z1;

  it('is the last Warband but the guard at the Stairs, an elite guard at the cage post', () => {
    expect(hall.kind).toBe('Prisoner');
    const w = m0.duel.crowd!.warbands!;
    expect(q).toBe(w.mode.length - 2);
    expect([w.mode[q], w.rank[q], w.post[q]]).toEqual([GUARD, ELITE, prisonerPost(plan)]);
  });

  it('guards and wanders its Hall, never into the cage, while the party is away', () => {
    let m = m0;
    let far = 0;
    for (let k = 0; k < 60 * 60; k++) {
      m = step(m);
      const c = m.duel.crowd!;
      expect(c.warbands!.mode[q]).toBe(GUARD);
      far = Math.max(far, Math.hypot(c.squads.x[q]! - pr.post.x, c.squads.z[q]! - pr.post.z));
      for (const i of members(c, q)) {
        expect(inCage(c.x[i]!, c.z[i]!)).toBe(false);
        expect(c.x[i]! > hall.rect.x0 && c.x[i]! < hall.rect.x1 && c.z[i]! > hall.rect.z0 && c.z[i]! < hall.rect.z1).toBe(true);
      }
    }
    expect(far).toBeGreaterThan(full.delver.arrive + 0.5);
  });

  it('chases a Player who walks in, and is wiped (an elite drop, the cage free to open) even when its last Soldier falls out of the Hall', () => {
    // The Player at the doorway, facing the guard: it sees them and gives chase.
    const door = (['n', 'e', 's', 'w'] as const).find((d) => hall.doors[d] !== undefined)!;
    // A leaf's one Passage leaves its wall at the Hall's centre line.
    const along = door === 'n' || door === 's' ? hall.cx : hall.cz;
    const at = door === 'n' ? { x: along, z: hall.rect.z1 - 2 } : door === 's' ? { x: along, z: hall.rect.z0 + 2 } : door === 'e' ? { x: hall.rect.x1 - 2, z: along } : { x: hall.rect.x0 + 2, z: along };
    let m = stand(m0, 0, at.x, at.z);
    let chased = false;
    for (let k = 0; k < 300 && !chased; k++) {
      m = step(m);
      chased = m.duel.crowd!.warbands!.mode[q] === CHASE;
    }
    expect(chased).toBe(true);
    // Its Soldiers stood in the Passage outside, then all killed there: it is wiped where its last Soldier fell, outside the Hall.
    const out = door === 'n' ? { x: along, z: hall.rect.z1 + 3 } : door === 's' ? { x: along, z: hall.rect.z0 - 3 } : door === 'e' ? { x: hall.rect.x1 + 3, z: along } : { x: hall.rect.x0 - 3, z: along };
    m = { ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f) => (f.soldier && m.duel.crowd!.squad[f.soldier.index] === q ? { ...f, hp: 0 } : f)) } };
    const them = members(m.duel.crowd!, q);
    m = edit(m, (c) => ({
      ...c,
      x: c.x.map((x, i) => (them.includes(i) ? out.x : x)),
      z: c.z.map((z, i) => (them.includes(i) ? out.z : z)),
      alive: c.alive.map((a, i) => (them.includes(i) ? 0 : a)),
      hp: c.hp.map((h, i) => (them.includes(i) ? 0 : h)),
    }));
    m = step(m);
    expect(m.delver!.wiped).toContain(q);
    const wiped = m.events.find((e) => e.type === 'WarbandWiped');
    expect(wiped).toMatchObject({ warband: q, rank: ELITE });
    expect(m.delver!.pickups.length).toBeGreaterThan(0);
  });
});
