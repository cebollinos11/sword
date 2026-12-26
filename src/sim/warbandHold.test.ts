import { describe, expect, it } from 'vitest';
import { loadTuningData, type TuningData } from '../tuning';
import { createPoolAi } from '../controllers/poolAi';
import { defaultWeaponName } from '../tuning';
import { arenaOf } from './arena';
import { stepBubbles, unboundSlot } from './bubble';
import { arenaTuning, deployWarbands, floorArenaName, floorOf, warbandHomes } from './delver';
import { groundOf, soldierHeight } from './battlefield';
import { secondsToTicks } from './constants';
import { stepCrowd, walkDistance, walkField, type CrowdFighter, type CrowdState } from './crowd';
import { battleMapOf, inSight } from './destinations';
import { noHold, noRoomCount } from './delver/flat.testdata';
import type { PostGround } from './delver/plan';
import { brainTicks } from './squad';
import type { SimState } from './state';
import { IDLE_INTENT } from './intent';
import { standingFighter, step } from './step';
import { alertWarband, CHASE, GUARD, soldierUnaware, warbandBrain, warbandStands } from './warband';
import { BACK, LEASHED, STAND } from './warbandAware';

/** A guard that takes ground stands on it once it notices the party, then fights on a short leash (`delver.floor.posts.hold`). */
/** Fewer drawn rooms (`noRoomCount`), so the pinned Floors hold what these tests look for. */
const shipped = noRoomCount(loadTuningData());
const base: TuningData = { ...shipped, delver: { ...shipped.delver, floor: { ...shipped.delver.floor, posts: { ...shipped.delver.floor.posts!, percent: 100 } } } };
const hold = base.delver.floor.posts!.hold!;
const TIMEOUT = 120_000;

const kept = new Map<string, ReturnType<typeof build>>();
function build(seed: number, floor: number) {
  const name = floorArenaName(seed, floor);
  const built = floorOf(base, name)!;
  const t = arenaTuning(base, name);
  const map = battleMapOf(t.battle, name);
  const homes = warbandHomes(built.plan);
  return { name, plan: built.plan, t, battle: t.battle, map, field: map.field, homes, crowd: deployWarbands(t, built.plan, built.field, seed, floor, 1) };
}
const scene = (seed: number, floor: number) => {
  const key = `${seed}-${floor}`;
  if (!kept.has(key)) kept.set(key, build(seed, floor));
  return kept.get(key)!;
};
type Scene = ReturnType<typeof scene>;

const brainOf = (s: Scene, on = true) => warbandBrain(s.homes, (on ? s.t : noHold(s.t)).delver);
const standing = (s: Scene, x: number, z: number, y: number): CrowdFighter => ({ x, z, y: soldierHeight(s.field, groundOf(s.battle, s.field, x, z, y), x, z), team: 0, slot: 0 });
/** The Crowd with every Warband but q dead. */
const alone = (c: CrowdState, q: number): CrowdState => ({ ...c, alive: c.alive.map((a, i) => (c.squad[i] === q ? a : 0)) });
function run(s: Scene, crowd: CrowdState, from: number, ticks: number, f: CrowdFighter | null, on = true): CrowdState {
  const brain = brainOf(s, on);
  for (let t = from; t < from + ticks; t++) crowd = stepCrowd(crowd, t, s.battle, f ? [f] : [], s.map, brain);
  return crowd;
}

/** A guard on ground of `ground`'s kind and a point in its sight ahead of it, `lo` to `hi` m from its post by walking, `down` m under it. */
function met(ground: readonly PostGround[], lo: number, hi: number, down = [0, 0.5]) {
  for (const [seed, floor] of [[4, 8], [8, 8], [11, 8], [5, 8], [1, 8], [2, 8]] as const) {
    const s = scene(seed, floor);
    const w = s.crowd.warbands!;
    for (let q = 0; q < w.post.length; q++) {
      const post = s.homes.posts[w.post[q]!];
      if (!post?.ground || !ground.includes(post.ground)) continue;
      const home = walkField(s.battle, s.map, post.x, post.z, post.y);
      for (let d = 5; d < 15; d++)
        for (const turn of [0, 0.3, -0.3, 0.6, -0.6]) {
          const [x, z] = [post.x + Math.sin(post.facing + turn) * d, post.z + Math.cos(post.facing + turn) * d];
          const f = standing(s, x, z, post.y);
          const drop = post.y - f.y!;
          const on = groundOf(s.battle, s.field, x, z, f.y!);
          const walk = walkDistance(home, x, z, on);
          if (walk < lo || walk > hi || drop < down[0]! || drop > down[1]! || !inSight(s.map.fields, post.x, post.z, x, z, 0, post.y, post.y)) continue;
          return { s, q, post, f, crowd: alone(s.crowd, q), home };
        }
    }
  }
  throw new Error('no such guard');
}
/** Until Warband q chases (at most 2 s), and the Tick after. */
function noticed(m: ReturnType<typeof met>, on = true): { crowd: CrowdState; tick: number } {
  let crowd = m.crowd;
  for (let t = 1; t < secondsToTicks(2); t++) {
    crowd = run(m.s, crowd, t, 1, m.f, on);
    if (crowd.warbands!.mode[m.q] === CHASE) return { crowd, tick: t + 1 };
  }
  throw new Error('never noticed');
}
const off = (m: ReturnType<typeof met>, c: CrowdState) => Math.hypot(c.squads.x[m.q]! - m.post.x, c.squads.z[m.q]! - m.post.z);
const PERIOD = (s: Scene) => brainTicks(s.battle);

describe('a guard on its ground', { timeout: TIMEOUT }, () => {
  const far = () => met(['brink', 'bank', 'hidden'], hold.leash + 1, 14);

  it('stands on it once it notices the party, facing them, where without the hold it chases', () => {
    const m = far();
    const { crowd, tick } = noticed(m);
    expect(crowd.warbands!.leg[m.q]).toBe(STAND);
    const after = run(m.s, crowd, tick, secondsToTicks(3), m.f);
    expect(warbandStands(after, m.q, tick + secondsToTicks(3))).toBe(true);
    expect(off(m, after)).toBeLessThan(1);
    const to = Math.atan2(m.f.x - after.squads.x[m.q]!, m.f.z - after.squads.z[m.q]!);
    expect(Math.cos(after.squads.heading[m.q]! - to)).toBeGreaterThan(0.99);
    const at = noticed(m, false);
    expect(at.crowd.warbands!.near[m.q]).toBe(-1);
    expect(off(m, run(m.s, at.crowd, at.tick, secondsToTicks(3), m.f, false))).toBeGreaterThan(2);
  });

  it('chases as ever once its seconds are up', () => {
    const m = far();
    const { crowd, tick } = noticed(m);
    const after = run(m.s, crowd, tick, secondsToTicks(hold.seconds + 3), m.f);
    expect(after.warbands!.near[m.q]).toBe(-1);
    expect([after.warbands!.mode[m.q], off(m, after) > 2]).toEqual([CHASE, true]);
  });

  it('fights once the party is close, on a leash: they leave it, and it is back on its ground, then chases', () => {
    const m = far();
    const { crowd, tick } = noticed(m);
    const near = standing(m.s, m.post.x, m.post.z, m.post.y);
    let c = run(m.s, crowd, tick, PERIOD(m.s), near);
    expect(c.warbands!.leg[m.q]).toBe(LEASHED);
    let t = tick + PERIOD(m.s);
    c = run(m.s, c, t, secondsToTicks(1), near);
    t += secondsToTicks(1);
    c = run(m.s, c, t, secondsToTicks(4), m.f);
    t += secondsToTicks(4);
    expect(c.warbands!.leg[m.q]).toBe(BACK);
    expect(warbandStands(c, m.q, t)).toBe(true);
    expect(off(m, c)).toBeLessThan(1);
    c = run(m.s, c, t, secondsToTicks(hold.leashSeconds), m.f);
    expect(c.warbands!.near[m.q]).toBe(-1);
    expect(off(m, c)).toBeGreaterThan(1);
  });

  it('hurt on its ground, it chases at once', () => {
    const m = far();
    const { crowd, tick } = noticed(m);
    const hurt: CrowdState = { ...crowd, warbands: alertWarband(crowd.warbands!, m.q, 0, tick) };
    expect(warbandStands(hurt, m.q, tick)).toBe(false);
    expect(off(m, run(m.s, hurt, tick, secondsToTicks(3), m.f))).toBeGreaterThan(2);
  });

  it('with the party gone it guards again: no Warband is left standing', () => {
    const m = far();
    const { crowd, tick } = noticed(m);
    const after = run(m.s, crowd, tick, secondsToTicks(20), null);
    expect([after.warbands!.mode[m.q], after.warbands!.near[m.q], after.warbands!.chased[m.q]]).toEqual([GUARD, -1, -1]);
  });

  it('high up, it notices the party below it, beyond `levels.promote`', () => {
    const m = met(['high'], 0, 60, [base.battle.levels.promote + 0.1, hold.down]);
    const { crowd } = noticed(m);
    expect(crowd.warbands!.leg[m.q]).toBe(STAND);
    // Any guard sees down there; only one that holds its ground stands.
    const without = noticed(m, false).crowd.warbands!;
    expect([without.mode[m.q], without.near[m.q]]).toEqual([CHASE, -1]);
  });

  it('a guard at its Hall\'s centre, and a patrol, chase as without the hold', () => {
    const s = scene(4, 8);
    const w = s.crowd.warbands!;
    for (let q = 0; q < w.post.length; q++) {
      if (s.homes.posts[w.post[q]!]?.ground) continue;
      const c = alone(s.crowd, q);
      const f = standing(s, s.crowd.squads.x[q]! + 1, s.crowd.squads.z[q]! + 1, soldierHeight(s.field, s.crowd.squads.surface[q]!, s.crowd.squads.x[q]!, s.crowd.squads.z[q]!));
      expect(run(s, c, 1, 90, f)).toEqual(run(s, c, 1, 90, f, false));
    }
  });

  it('its promoted Soldiers keep their places too, facing the party, and a saved Pool AI goes on the same', () => {
    const m = far();
    const { crowd, tick } = noticed(m);
    const { s } = m;
    // The party's Fighter beside the guard's first Soldier (near enough to promote it), the brain not asked again: it stands.
    const i = crowd.squad.indexOf(m.q);
    const at = { x: (m.post.x * 2 + m.f.x) / 3, z: (m.post.z * 2 + m.f.z) / 3 };
    const y = soldierHeight(s.field, groundOf(s.battle, s.field, at.x, at.z, m.post.y), at.x, at.z);
    const player = standingFighter(s.t, arenaOf(s.t, s.name), { position: at, y, facing: 0 }, defaultWeaponName(s.t), 0);
    const duel: SimState = {
      tick, arena: s.name, rng: crowd.rng, daggers: [], duel: { status: 'Fighting' }, crowd, events: [],
      fighters: [player, ...Array.from({ length: s.battle.bubble.poolSize - 1 }, () => unboundSlot(s.t, s.name))],
    };
    let state = stepBubbles(duel, 1, tick + 1, s.t);
    const k = state.fighters.findIndex((f) => f.soldier?.index === i);
    expect(state.fighters[k]!.soldier!.role).toBe('Unaware');
    expect(soldierUnaware(state.crowd!, s.battle, i)).toBe(false);
    const [ai, other] = [createPoolAi(base), createPoolAi(base)];
    for (let n = 0; n < 120; n++) {
      const intent = ai.intent(state, k);
      expect(intent.attack || intent.jump || intent.kick).toBeFalsy();
      if (n > 90) {
        const self = state.fighters[k]!;
        expect(Math.hypot(intent.move.x, intent.move.z)).toBeLessThan(0.75);
        if (!intent.throw) expect(Math.cos(intent.face! - Math.atan2(at.x - self.position.x, at.z - self.position.z))).toBeGreaterThan(0.99);
      }
      if (n > 0) expect(other.intent(state, k)).toEqual(intent);
      other.load!(JSON.parse(JSON.stringify(ai.save!())));
      state = step(state, state.fighters.map((_, j) => (j === k ? intent : IDLE_INTENT)), s.t);
    }
  });
});
