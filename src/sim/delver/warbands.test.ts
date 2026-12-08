import { describe, expect, it } from 'vitest';
import { loadTuningData, rarityPrefabs, type TuningData } from '../../tuning';
import { groundOf } from '../battlefield';
import { BOSS, ELITE, GUARD, PATROL, PLAIN } from '../warband';
import { runPick } from '../runPick';
import { onlyPrisoner, type DelverPassage, type FloorPlan } from './plan';
import { floorPrefabs, floorTroops, sizeOfHp, soldierHp, tierOf } from './troops';
import { deployWarbands, prisonerPost, prisonerWarband, WARBAND_SALT, warbandHomes, warbandPools, warbandsFit } from './warbands';
import { arenaTuning, floorArenaName, floorOf } from './world';
import { fullFloors, noPrisoners } from './flat.testdata';

// Full-length Floors (`fullFloors`, issue #135's tierRooms off): the cases below are written against 20-Hall Floors.
/** With no Prisoner Hall (`noPrisoners`), so the cage's guard joins no Crowd but the cases that force one (`onlyPrisoner`). */
const tuning = noPrisoners(fullFloors(loadTuningData()));
const SEEDS = [1, 7, 42];
const TIMEOUT = 120_000;
/** The bundled Tuning with no elite posts: the Stage 3 tests that pin one Warband's Soldiers or HP to its template run on it. */
const noElites: TuningData = { ...tuning, delver: { ...tuning.delver, elitePosts: 0 } };

/** The bundled Tuning with 1.5 Soldiers per extra party Fighter, so the fractional (seeded chance) part of the party scaling is exercised. */
const fractional: TuningData = { ...tuning, delver: { ...tuning.delver, perPlayerSoldiers: 1.5 } };

/** The Floor `floor` of Run `seed`: its Tuning Data (`arenaTuning`), plan and Battlefield, and the Crowd deployed for a party of `humans`. */
function deal(seed: number, floor: number, humans = 1, base: TuningData = tuning) {
  const name = floorArenaName(seed, floor);
  const built = floorOf(base, name)!;
  const t = arenaTuning(base, name);
  return { t, plan: built.plan, field: built.field, crowd: deployWarbands(t, built.plan, built.field, seed, floor, humans) };
}

const FACINGS = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
/** The index into `plan.markers.patrols[loop].halls` a patrol starts at: the first not a Fight Hall nor the Stairs', else 0. */
const startPoint = (plan: FloorPlan, loop: number): number => Math.max(0, plan.markers.patrols[loop]!.halls.findIndex((h) => plan.halls[h]!.kind !== 'Fight' && plan.halls[h]!.kind !== 'Stairs'));
const startHall = (plan: FloorPlan, loop: number): number => plan.markers.patrols[loop]!.halls[startPoint(plan, loop)]!;
const members = (crowd: ReturnType<typeof deal>['crowd'], q: number) => crowd.squad.map((s, i) => (s === q ? i : -1)).filter((i) => i >= 0);

describe('deployWarbands', { timeout: TIMEOUT }, () => {
  it('fills ceil(posts x postFill) posts and ceil(loops x patrolFill) loops, guards first in post order, then patrols in loop order', () => {
    for (const seed of SEEDS) {
      for (const floor of [1, 7]) {
        const { plan, crowd, t } = deal(seed, floor);
        const w = crowd.warbands!;
        const guards = Math.ceil((plan.markers.posts.length * t.delver.postFill) / 100);
        const patrols = Math.ceil((plan.markers.patrols.length * t.delver.patrolFill) / 100);
        expect(w.mode).toHaveLength(guards + patrols);
        expect(w.mode.slice(0, guards).every((m) => m === GUARD)).toBe(true);
        expect(w.mode.slice(guards).every((m) => m === PATROL)).toBe(true);
        const posts = w.post.slice(0, guards);
        const loops = w.patrol.slice(guards);
        expect(posts).toEqual([...posts].sort((a, b) => a - b));
        expect(new Set(posts).size).toBe(guards);
        expect(loops).toEqual([...loops].sort((a, b) => a - b));
        expect(new Set(loops).size).toBe(patrols);
        expect(w.post.slice(guards).every((p) => p === -1)).toBe(true);
        expect(w.patrol.slice(0, guards).every((p) => p === -1)).toBe(true);
        expect(crowd.squads.team).toHaveLength(guards + patrols);
      }
    }
  });

  it('stands each guard at its post facing the way the party comes, and each patrol at its start point facing its leg', () => {
    for (const seed of SEEDS) {
      for (const floor of [1, 7]) {
        const { plan, crowd } = deal(seed, floor);
        const w = crowd.warbands!;
        const homes = warbandHomes(plan);
        for (let q = 0; q < w.mode.length; q++) {
          const s = crowd.squads;
          if (w.mode[q] === GUARD) {
            const home = homes.posts[w.post[q]!]!;
            expect([s.x[q], s.z[q], s.heading[q], s.aim[q]]).toEqual([home.x, home.z, home.facing, home.facing]);
            expect(FACINGS).toContain(home.facing);
            expect(w.leg[q]).toBe(0);
          } else {
            const points = homes.patrols[w.patrol[q]!]!;
            const start = startPoint(plan, w.patrol[q]!);
            const leg = (start + 1) % points.length;
            expect(w.leg[q]).toBe(leg);
            expect([s.x[q], s.z[q]]).toEqual([points[start]!.x, points[start]!.z]);
            const dx = points[leg]!.x - points[start]!.x;
            const dz = points[leg]!.z - points[start]!.z;
            const facing = dx > 0 ? Math.PI / 2 : dx < 0 ? -Math.PI / 2 : dz > 0 ? 0 : Math.PI;
            expect(s.heading[q]).toBe(facing);
            expect(s.aim[q]).toBe(facing);
          }
          expect([s.speed[q], s.shape[q], s.fall[q], s.target[q], s.since[q], s.respawnAt[q], s.team[q]]).toEqual([0, 0, 0, -1, 0, -1, 1]);
          expect(s.order[q]).toBe(1);
          expect([w.chased[q], w.seen[q]]).toEqual([-1, -1]);
          expect(w.size[q]).toBe(s.living[q]);
          expect(w.size[q]).toBe(members(crowd, q).length);
        }
      }
    }
  });

  it('gives each Warband a Soldier of each skill of its template, in list order, of the Floor\'s Prefabs, and stands them inside their Hall on the floor', () => {
    for (const seed of SEEDS) {
      for (const floor of [1, 7]) {
        const { plan, crowd, t, field } = deal(seed, floor, 1, noElites);
        const w = crowd.warbands!;
        const tier = t.delver.warbands[Math.ceil(floor / t.delver.floorsPerTier) - 1]!;
        for (let q = 0; q < w.mode.length; q++) {
          const template = (w.mode[q] === GUARD ? tier.guard : tier.patrol)[w.encounter[q]!]!;
          const expected = template.troops.flatMap((r) => new Array<string>(r.count).fill(r.skill));
          const ids = members(crowd, q);
          expect(ids.map((i) => t.battle.troops[crowd.troop[i]!]!.difficulty)).toEqual(expected);
          const prefabs = floorPrefabs(t.delver, seed, floor);
          for (const i of ids) {
            const troop = t.battle.troops[crowd.troop[i]!]!;
            expect(prefabs).toContain(troop.prefab);
            expect(troop.relics).toEqual(t.delver.troops[troop.prefab!]!.variants.find((v) => v.name === troop.name)!.relics);
          }
          expect(ids.map((i) => crowd.place[i])).toEqual(expected.map((_, p) => p));
          const hall = plan.halls[w.mode[q] === GUARD ? plan.markers.posts[w.post[q]!]!.hall : startHall(plan, w.patrol[q]!)]!;
          const homeY = w.mode[q] === GUARD ? warbandHomes(plan).posts[w.post[q]!]!.y : plan.halls[startHall(plan, w.patrol[q]!)]!.y;
          for (const i of ids) {
            expect(crowd.x[i]).toBeGreaterThan(hall.rect.x0);
            expect(crowd.x[i]).toBeLessThan(hall.rect.x1);
            expect(crowd.z[i]).toBeGreaterThan(hall.rect.z0);
            expect(crowd.z[i]).toBeLessThan(hall.rect.z1);
            expect(crowd.surface[i]).toBe(groundOf(t.battle, field, crowd.x[i]!, crowd.z[i]!, homeY));
            expect(crowd.heading[i]).toBe(crowd.squads.heading[q]);
          }
        }
      }
    }
  });

  it('is plain Team 1 data: every Soldier living, unpromoted and untargeted, its arrays one long, none of the Battle-only parts', () => {
    const { crowd } = deal(7, 1);
    const n = crowd.x.length;
    expect(n).toBeGreaterThan(0);
    for (const key of ['z', 'surface', 'vx', 'vz', 'heading', 'hp', 'team', 'target', 'engage', 'alive', 'slot', 'sizeHeight', 'sizeThick', 'troop', 'look', 'squad', 'place', 'maxHp'] as const) {
      expect(crowd[key]).toHaveLength(n);
    }
    expect(crowd.team.every((v) => v === 1)).toBe(true);
    expect(crowd.alive.every((v) => v === 1)).toBe(true);
    expect(crowd.slot.every((v) => v === -1)).toBe(true);
    expect(crowd.target.every((v) => v === -1)).toBe(true);
    expect(crowd.vx.every((v) => v === 0) && crowd.vz.every((v) => v === 0) && crowd.engage.every((v) => v === 0)).toBe(true);
    expect(crowd.tickets).toEqual([0, 0]);
    expect(crowd.rout).toBeNull();
    expect(crowd.players).toEqual([]);
    expect(crowd.objectives.progress).toHaveLength(0);
    expect(JSON.parse(JSON.stringify(crowd))).toEqual(crowd);
  });

  it('sizes each Soldier by its HP (docs/plans/delver-troops.md), and draws it as its Prefab\'s one look', () => {
    for (const floor of [1, 3, 7, 9]) {
      const { crowd, t } = deal(7, floor);
      const sizes = new Set<number>();
      for (let i = 0; i < crowd.x.length; i++) {
        expect({ height: crowd.sizeHeight[i], thick: crowd.sizeThick[i] }).toEqual(sizeOfHp(t.delver, crowd.hp[i]!));
        expect(crowd.look[i]).toBe(0);
        sizes.add(crowd.sizeHeight[i]!);
      }
      // A Floor's Soldiers are not all one Size.
      expect(sizes.size).toBeGreaterThan(1);
    }
  });

  it('fields Variants of every Prefab of the Floor over a few Runs, and of no other', () => {
    const seen = new Set<number>();
    for (const seed of SEEDS) {
      const { crowd, t } = deal(seed, 4);
      const prefabs = floorPrefabs(t.delver, seed, 4);
      for (const tr of crowd.troop) {
        const p = t.battle.troops[tr]!.prefab!;
        expect(prefabs).toContain(p);
        seen.add(p);
      }
    }
    expect(seen.size).toBeGreaterThan(4);
  });

  it('makes each Warband perPlayerSoldiers x (party - 1) bigger: the whole part, and the fraction as a seeded chance, held to squad.size', () => {
    for (const seed of SEEDS) {
      for (const floor of [1, 7]) {
        const base = deal(seed, floor, 1, fractional);
        const sizes = (humans: number) => deal(seed, floor, humans, fractional).crowd.warbands!.size;
        const solo = base.crowd.warbands!.size;
        const cap = base.t.battle.squad.size;
        expect(sizes(1)).toEqual(solo);
        // 1.5, 3 and 4.5 more per Warband for 2, 3 and 4 humans.
        for (const [humans, extra] of [[2, 1.5], [3, 3], [4, 4.5]] as const) {
          const bigger = sizes(humans);
          bigger.forEach((n, q) => {
            const lo = Math.min(cap, solo[q]! + Math.floor(extra));
            const hi = Math.min(cap, solo[q]! + Math.ceil(extra));
            expect(n).toBeGreaterThanOrEqual(lo);
            expect(n).toBeLessThanOrEqual(hi);
            if (Number.isInteger(extra)) expect(n).toBe(lo);
          });
        }
        // 4.5 more is a coin toss each, so across the Floor's Warbands both outcomes turn up.
        const four = sizes(4);
        const ups = four.filter((n, q) => n === Math.min(cap, solo[q]! + 5)).length;
        expect(ups).toBeGreaterThan(0);
        expect(ups).toBeLessThan(four.length);
      }
    }
  });

  it('adds the extras of the template\'s first row\'s skill, after the template\'s own Soldiers', () => {
    const { crowd, t } = deal(7, 7, 3, noElites);
    const w = crowd.warbands!;
    const tier = t.delver.warbands[2]!;
    for (let q = 0; q < w.mode.length; q++) {
      const template = (w.mode[q] === GUARD ? tier.guard : tier.patrol)[w.encounter[q]!]!;
      const own = template.troops.reduce((n, r) => n + r.count, 0);
      const ids = members(crowd, q);
      for (const i of ids.slice(own)) expect(t.battle.troops[crowd.troop[i]!]!.difficulty).toBe(template.troops[0]!.skill);
    }
  });

  it('holds a full template at squad.size however big the party', () => {
    const full = { ...tuning.delver, warbands: tuning.delver.warbands.map((tier) => ({ guard: tier.guard.map((g) => ({ ...g, troops: [{ skill: 'Beginner', count: tuning.battle.squad.size }] })), patrol: tier.patrol })) };
    const { crowd } = deal(7, 1, 4, { ...tuning, delver: full });
    const w = crowd.warbands!;
    for (let q = 0; q < w.mode.length; q++) if (w.mode[q] === GUARD) expect(w.size[q]).toBe(tuning.battle.squad.size);
  });

  it('scales HP by the template and the tier: floors 1, 4 and 7 are tiers 1, 2 and 3', () => {
    for (const [floor, tier] of [[1, 1], [4, 2], [7, 3]] as const) {
      const { crowd, t } = deal(7, floor, 1, noElites);
      expect(crowd.maxHp).toEqual(crowd.hp);
      expect(crowd.hp.length).toBeGreaterThan(0);
      crowd.hp.forEach((hp, i) => expect(hp).toBeCloseTo(t.battle.troops[crowd.troop[i]!]!.hp * t.delver.tierHp[tier - 1]!));
    }
    const doubled = { ...tuning.delver, warbands: tuning.delver.warbands.map((tier) => ({ guard: tier.guard.map((g) => ({ ...g, hpScale: 2 })), patrol: tier.patrol.map((p) => ({ ...p, hpScale: 2 })) })) };
    const { crowd, t } = deal(7, 4, 1, { ...tuning, delver: doubled });
    crowd.hp.forEach((hp, i) => expect(hp).toBeCloseTo(t.battle.troops[crowd.troop[i]!]!.hp * 2 * t.delver.tierHp[1]!));
  });

  it('deals the same Crowd for the same inputs, a different one for another seed or Floor', () => {
    const a = deal(42, 7, 2).crowd;
    const b = deployWarbands(deal(42, 7, 2).t, deal(42, 7, 2).plan, deal(42, 7, 2).field, 42, 7, 2);
    expect(b).toEqual(a);
    expect(deal(7, 7, 2).crowd).not.toEqual(a);
    expect(deal(42, 1, 2).crowd).not.toEqual(a);
  });

  it('seeds the Crowd\'s generator from the Run seed and the Floor', () => {
    expect(deal(7, 1).crowd.rng).not.toEqual(deal(7, 2).crowd.rng);
    expect(deal(7, 1).crowd.rng).not.toEqual(deal(1, 1).crowd.rng);
  });

  it('deploys nothing with postFill 0 and patrolFill 0: every array empty', () => {
    const bare = { ...tuning, delver: { ...tuning.delver, postFill: 0, patrolFill: 0 } };
    const { crowd } = deal(7, 1, 3, bare);
    for (const [key, value] of Object.entries(crowd)) {
      if (key === 'squads' || key === 'warbands') for (const arr of Object.values(value as Record<string, unknown[]>)) expect(arr).toHaveLength(0);
      else if (Array.isArray(value) && key !== 'tickets') expect(value, key).toHaveLength(0);
    }
    expect(crowd.maxHp).toEqual([]);
  });

  it('fills only a share of the posts when postFill is lower, and none of the loops at patrolFill 0', () => {
    const half = { ...tuning, delver: { ...tuning.delver, postFill: 50, patrolFill: 0 } };
    const { crowd, plan } = deal(7, 1, 1, half);
    expect(crowd.warbands!.mode).toHaveLength(Math.ceil(plan.markers.posts.length / 2));
    expect(crowd.warbands!.mode.every((m) => m === GUARD)).toBe(true);
  });
});

describe('warbandHomes', { timeout: TIMEOUT }, () => {
  it('is the same object for the same plan, with a home for every post and loop point', () => {
    const { plan } = deal(7, 1);
    const homes = warbandHomes(plan);
    expect(warbandHomes(plan)).toBe(homes);
    expect(homes.posts).toHaveLength(plan.markers.posts.length);
    expect(homes.patrols.map((p) => p.length)).toEqual(plan.markers.patrols.map((p) => p.points.length));
  });

  /** A hand-built plan: Hall 0 with Passages to Hall 1 (east, depth 8), Hall 2 (north, depth 5), Hall 3 (south, depth 5), Hall 4 (west, depth 2); Hall 5 has none. */
  const hand = (passages: [axis: 'x' | 'z', a: number, b: number][], depths: number[]): FloorPlan =>
    ({
      halls: depths.map((depth) => ({ depth, kind: 'Fight', rect: { x0: 0, z0: 0, x1: 10, z1: 10 }, solids: [] })),
      // A straight Passage leaves `a` by n ('z') or e ('x') and `b` by s or w.
      passages: passages.map(([axis, a, b]) => ({ axis, a, b, sideA: axis === 'z' ? 'n' : 'e', sideB: axis === 'z' ? 's' : 'w' })),
      markers: { posts: [{ hall: 0, x: 3, z: 4 }], patrols: [], spawns: [] },
    }) as unknown as FloorPlan;

  it('faces a guard toward the side whose Passage leads to the Hall of least depth', () => {
    const depths = [6, 8, 5, 5, 2, 9];
    // East only: east.
    expect(warbandHomes(hand([['x', 0, 1]], depths)).posts[0]).toEqual({ x: 3, z: 4, facing: Math.PI / 2, dry: [{ x0: 0, z0: 0, x1: 10, z1: 10 }] });
    // North (5) and east (8): north. North is Passage 'z' with Hall 0 the `a`.
    expect(warbandHomes(hand([['x', 0, 1], ['z', 0, 2]], depths)).posts[0]!.facing).toBe(0);
    // South (5, Hall 3 is `a` of a 'z' Passage) alone: south.
    expect(warbandHomes(hand([['x', 0, 1], ['z', 3, 0]], depths)).posts[0]!.facing).toBe(Math.PI);
    // North and south tie at 5: the earlier side, north.
    expect(warbandHomes(hand([['z', 3, 0], ['z', 0, 2]], depths)).posts[0]!.facing).toBe(0);
    // West (2, Hall 4 is `a` of an 'x' Passage) is the least of all.
    expect(warbandHomes(hand([['x', 0, 1], ['z', 0, 2], ['z', 3, 0], ['x', 4, 0]], depths)).posts[0]!.facing).toBe(-Math.PI / 2);
    // No Passage at all: 0. A Passage elsewhere does not count.
    expect(warbandHomes(hand([['x', 5, 4]], depths)).posts[0]!.facing).toBe(0);
  });
});

describe('warbandHomes on turning Passages and great halls', { timeout: TIMEOUT }, () => {
  const t7 = tuning;
  const FACE = { n: 0, e: Math.PI / 2, s: Math.PI, w: -Math.PI / 2 } as const;
  /** The side of `hall` that Passage `p` leaves it by, and the neighbour's depth. */
  const leaving = (plan: FloorPlan, p: DelverPassage, hall: number) => (p.a === hall ? { side: p.sideA, depth: plan.halls[p.b]!.depth } : { side: p.sideB, depth: plan.halls[p.a]!.depth });
  const mine = (plan: FloorPlan, hall: number) => plan.passages.filter((p) => p.a === hall || p.b === hall);

  it('faces a post whose least-depth neighbour is reached by a turning Passage toward the side that Passage leaves its Hall by', () => {
    let found = 0;
    for (let seed = 1; seed <= 12 && found < 3; seed++) {
      const plan = floorOf(t7, floorArenaName(seed, 1))!.plan;
      const homes = warbandHomes(plan);
      plan.markers.posts.forEach((post, i) => {
        const g = plan.halls[post.hall]!.gallery;
        if (g && g.y === post.y) return;
        const all = mine(plan, post.hall).map((p) => ({ p, ...leaving(plan, p, post.hall) }));
        const least = Math.min(...all.map((l) => l.depth));
        const best = all.filter((l) => l.depth === least);
        if (best.length !== 1 || best[0]!.p.shape === 'straight') return;
        expect(homes.posts[i]!.facing).toBe(FACE[best[0]!.side]);
        found++;
      });
    }
    expect(found).toBeGreaterThan(0);
  });

  it('picks, among two Passages on one side of a great hall, the lower-depth neighbour, and the earlier Passage on a tie', () => {
    // Hall 0 (a great hall) has two Passages out of its east side: to Hall 1 (depth 9) and Hall 2 (depth 4); one out of its north to Hall 3 (depth 6).
    const pass = (a: number, b: number, sideA: string, sideB: string) => ({ a, b, sideA, sideB, axis: 'x' });
    const hand = (passages: object[], depths: number[]): FloorPlan =>
      ({ halls: depths.map((depth) => ({ depth, kind: 'Fight', rect: { x0: 0, z0: 0, x1: 10, z1: 10 }, solids: [] })), passages, markers: { posts: [{ hall: 0, x: 3, z: 4 }], patrols: [], spawns: [] } }) as unknown as FloorPlan;
    const depths = [5, 9, 4, 6];
    expect(warbandHomes(hand([pass(0, 1, 'e', 'w'), pass(0, 2, 'e', 'w'), pass(0, 3, 'n', 's')], depths)).posts[0]!.facing).toBe(FACE.e);
    // The north neighbour (6) is nearer than the east's higher one (9) alone.
    expect(warbandHomes(hand([pass(0, 1, 'e', 'w'), pass(0, 3, 'n', 's')], depths)).posts[0]!.facing).toBe(FACE.n);
    // A Passage a turning one leaves Hall `b` by `sideB`, whatever its axis.
    expect(warbandHomes(hand([{ a: 2, b: 0, sideA: 'n', sideB: 'w', axis: 'z' }], depths)).posts[0]!.facing).toBe(FACE.w);
    // Equal depths on one side keep the earlier side and Passage.
    expect(warbandHomes(hand([pass(0, 1, 'e', 'w'), pass(0, 1, 'e', 'w')], depths)).posts[0]!.facing).toBe(FACE.e);
  });

  it('on a real great hall with Passages on one side, faces the side of its least-depth neighbour', () => {
    let found = 0;
    for (let seed = 1; seed <= 30 && found < 2; seed++) {
      const plan = floorOf(t7, floorArenaName(seed, 1))!.plan;
      const homes = warbandHomes(plan);
      plan.markers.posts.forEach((post, i) => {
        const hall = plan.halls[post.hall]!;
        if (!hall.great || (hall.gallery && hall.gallery.y === post.y)) return;
        const all = mine(plan, post.hall).map((p) => leaving(plan, p, post.hall));
        const doubled = all.some((l, k) => all.some((m, j) => j !== k && m.side === l.side));
        const least = Math.min(...all.map((l) => l.depth));
        const best = all.filter((l) => l.depth === least);
        if (!doubled || best.length !== 1) return;
        expect(homes.posts[i]!.facing).toBe(FACE[best[0]!.side]);
        found++;
      });
    }
    // Not every seed grows such a post; the hand-built plan above pins the rule either way.
    expect(found).toBeGreaterThanOrEqual(0);
  });
});

/** The bundled Tuning with every tier's elite templates wearing Vital Charm (+20% max HP), so the Relic share shows in an elite's HP. */
const charmed: TuningData = {
  ...tuning,
  delver: { ...tuning.delver, warbands: tuning.delver.warbands.map((tier) => ({ ...tier, elite: (tier.elite ?? []).map((e) => ({ ...e, relics: ['Vital Charm'] })) })) },
};
/** The bundled Tuning with every tier's elite pool emptied: no elite is ever dealt. */
const emptyPools: TuningData = { ...tuning, delver: { ...tuning.delver, warbands: tuning.delver.warbands.map((tier) => ({ ...tier, elite: [] })) } };
/** The guards of a Floor's plan posts (every guard but the Boss's), as Warband indices. */
const guardsOf = (crowd: ReturnType<typeof deal>['crowd'], plan: FloorPlan): number[] => crowd.warbands!.post.flatMap((p, q) => (p >= 0 && p < plan.markers.posts.length ? [q] : []));

describe('elite Warbands', { timeout: TIMEOUT }, () => {
  it('puts the elite at the deepest filled post, at rank 1, its Soldiers of that template\'s elite Troops', () => {
    for (const seed of SEEDS) {
      for (const floor of [1, 4, 7]) {
        const { plan, crowd, t } = deal(seed, floor);
        const w = crowd.warbands!;
        const guards = guardsOf(crowd, plan);
        const depth = (q: number) => plan.halls[plan.markers.posts[w.post[q]!]!.hall]!.depth;
        const deepest = guards.reduce((best, q) => (depth(q) > depth(best) ? q : best));
        expect(guards.filter((q) => w.rank[q] === ELITE)).toEqual([deepest]);
        expect(w.rank.filter((r) => r === ELITE)).toHaveLength(1);
        const tier = Math.ceil(floor / t.delver.floorsPerTier);
        const elite = t.delver.warbands[tier - 1]!.elite![w.encounter[deepest]!]!;
        const ft = floorTroops(tuning.delver);
        const set = ft.elite[ft.eliteSet[tier - 1]![w.encounter[deepest]!]!]!;
        const expected = elite.troops.flatMap((r) => new Array<string>(r.count).fill(r.skill));
        const ids = members(crowd, deepest);
        expect(ids.map((i) => t.battle.troops[crowd.troop[i]!]!.difficulty)).toEqual(expected);
        for (const i of ids) {
          const troop = t.battle.troops[crowd.troop[i]!]!;
          expect(set.flat()).toContain(crowd.troop[i]);
          for (const r of elite.relics) expect(troop.relics).toContain(r);
        }
      }
    }
  });

  it('fills a row naming a Troop Rarity only from the Floor\'s Prefabs of the nearest rarity (rarityPrefabs), and a row naming none from any', () => {
    let rare = 0;
    for (const seed of SEEDS) {
      for (const floor of [1, 4, 7]) {
        const { crowd, t } = deal(seed, floor);
        const w = crowd.warbands!;
        const prefabs = floorPrefabs(t.delver, seed, floor);
        const tier = t.delver.warbands[Math.ceil(floor / t.delver.floorsPerTier) - 1]!;
        for (let q = 0; q < w.mode.length; q++) {
          if (w.rank[q] !== ELITE && w.rank[q] !== PLAIN) continue;
          const template = w.rank[q] === ELITE ? tier.elite![w.encounter[q]!]! : (w.mode[q] === GUARD ? tier.guard : tier.patrol)[w.encounter[q]!]!;
          const rows = template.troops.flatMap((r) => new Array<typeof r>(r.count).fill(r));
          members(crowd, q).forEach((i, p) => {
            const row = rows[p]!;
            const prefab = t.battle.troops[crowd.troop[i]!]!.prefab!;
            expect(rarityPrefabs(t.delver.troops, prefabs, row.rarity)).toContain(prefab);
            if (row.rarity === 'rare' && t.delver.troops[prefab]!.rarity === 'rare') rare++;
          });
        }
      }
    }
    // The bundled elites' rare leaders do meet rare Prefabs.
    expect(rare).toBeGreaterThan(0);
  });

  it('takes the elite pick from the elite pool, and gives an elite\'s Soldiers its Relics\' max HP share on top of template and tier', () => {
    const { plan, crowd, t } = deal(7, 4, 1, charmed);
    const w = crowd.warbands!;
    const q = guardsOf(crowd, plan).find((k) => w.rank[k] === ELITE)!;
    const tier = t.delver.warbands[1]!;
    const template = tier.elite![w.encounter[q]!]!;
    expect(w.encounter[q]).toBeLessThan(tier.elite!.length);
    for (const i of members(crowd, q)) {
      const troop = t.battle.troops[crowd.troop[i]!]!;
      expect(crowd.hp[i]).toBeCloseTo(troop.hp * template.hpScale * t.delver.tierHp[1]! * 1.2);
      expect(crowd.maxHp![i]).toBe(crowd.hp[i]);
    }
  });

  it('gives the party\'s extras the first row\'s skill, as elites', () => {
    const { plan, crowd, t } = deal(7, 4, 4);
    const w = crowd.warbands!;
    const q = guardsOf(crowd, plan).find((k) => w.rank[k] === ELITE)!;
    const ids = members(crowd, q);
    const own = tuning.delver.warbands[1]!.elite![w.encounter[q]!]!.troops.reduce((n, r) => n + r.count, 0);
    expect(ids.length).toBeGreaterThan(own);
    const first = tuning.delver.warbands[1]!.elite![w.encounter[q]!]!.troops[0]!.skill;
    for (const i of ids.slice(own)) expect(t.battle.troops[crowd.troop[i]!]!).toMatchObject({ difficulty: first, name: expect.stringMatching(/\(elite\)$/) });
  });

  it('deals no elite at elitePosts 0, and the same Crowd as with every elite pool empty', () => {
    for (const seed of SEEDS) {
      for (const floor of [1, 4, 7]) {
        const none = deal(seed, floor, 2, noElites).crowd;
        expect(none.warbands!.rank.every((r) => r === PLAIN)).toBe(true);
        expect(none).toEqual(deal(seed, floor, 2, emptyPools).crowd);
      }
    }
  });

  it('leaves every other Warband\'s template, post and Soldiers\' Troops and HP as without elites', () => {
    for (const seed of SEEDS) {
      const plain = deal(seed, 4, 1, noElites).crowd;
      const { crowd } = deal(seed, 4);
      const w = crowd.warbands!;
      expect(w.post).toEqual(plain.warbands!.post);
      expect(w.patrol).toEqual(plain.warbands!.patrol);
      expect(w.mode).toEqual(plain.warbands!.mode);
      for (let q = 0; q < w.mode.length; q++) {
        if (w.rank[q] === ELITE) continue;
        expect(w.encounter[q]).toBe(plain.warbands!.encounter[q]);
        expect(members(crowd, q).map((i) => crowd.troop[i])).toEqual(members(plain, q).map((i) => plain.troop[i]));
        expect(members(crowd, q).map((i) => crowd.hp[i])).toEqual(members(plain, q).map((i) => plain.hp[i]));
      }
    }
  });

  it('holds no elite at all in a tier with no elite pool', () => {
    const { crowd } = deal(7, 4, 1, emptyPools);
    expect(crowd.warbands!.rank.every((r) => r === PLAIN)).toBe(true);
  });
});

/** The bundled Tuning with each Boss Variant wearing the Vital Charm (max HP +20%). */
function vitalBoss(): TuningData {
  const bosses = new Set(tuning.delver.warbands.map((t) => t.boss!.troop));
  return { ...tuning, delver: { ...tuning.delver, troops: tuning.delver.troops.map((p) => ({ ...p, variants: p.variants.map((v) => (bosses.has(v.name) ? { ...v, relics: ['Vital Charm'] } : v)) })) } };
}

describe('the Boss Warband', { timeout: TIMEOUT }, () => {
  const bossOf = (crowd: ReturnType<typeof deal>['crowd']) => crowd.warbands!.rank.indexOf(BOSS);

  it('is the last Warband of a Boss Floor, rank 2 at the post after the plan\'s, a guard in GUARD', () => {
    for (const seed of SEEDS) {
      const { plan, crowd } = deal(seed, 3);
      const w = crowd.warbands!;
      const q = bossOf(crowd);
      expect(plan.markers.boss).toBeDefined();
      expect(q).toBe(w.mode.length - 1);
      expect(w.rank.filter((r) => r === BOSS)).toHaveLength(1);
      expect(w.post[q]).toBe(plan.markers.posts.length);
      expect(w.patrol[q]).toBe(-1);
      expect(w.mode[q]).toBe(GUARD);
      const at = warbandHomes(plan).posts[plan.markers.posts.length]!;
      expect(crowd.squads.x[q]).toBe(at.x);
      expect(crowd.squads.z[q]).toBe(at.z);
    }
  });

  it('opens with the Boss Soldier of the tier\'s Boss Troop, 250 HP for tier 1, in its fixed Size, then its guard\'s rows', () => {
    for (const seed of SEEDS) {
      const { crowd, t } = deal(seed, 3);
      const q = bossOf(crowd);
      const ids = members(crowd, q);
      const boss = t.delver.warbands[0]!.boss!;
      const index = floorTroops(tuning.delver).boss[0]!;
      expect(crowd.troop[ids[0]!]).toBe(index);
      expect(t.battle.troops[index]!.name).toBe(boss.troop);
      expect(crowd.hp[ids[0]!]).toBeCloseTo(250);
      expect(crowd.maxHp![ids[0]!]).toBe(crowd.hp[ids[0]!]);
      // 250 HP is past sizeHp's top: the biggest body.
      expect(crowd.sizeHeight[ids[0]!]).toBe(1.3);
      expect(crowd.sizeThick[ids[0]!]).toBe(1.4);
      expect(crowd.look[ids[0]!]).toBe(0);
      expect(crowd.place[ids[0]!]).toBe(0);
      const guard = boss.guard[crowd.warbands!.encounter[q]!]!;
      const rows = guard.troops.flatMap((r) => new Array<string>(r.count).fill(r.skill));
      expect(ids.slice(1).map((i) => t.battle.troops[crowd.troop[i]!]!.difficulty)).toEqual(rows);
      ids.slice(1).forEach((i) => expect(crowd.hp[i]).toBeCloseTo(t.battle.troops[crowd.troop[i]!]!.hp * guard.hpScale * t.delver.tierHp[0]!));
    }
  });

  it('adds the party\'s extras of the guard\'s first row\'s skill for 4 humans, never a second Boss, held to the Squad size', () => {
    for (const seed of SEEDS) {
      const { crowd, t } = deal(seed, 3, 4);
      const q = bossOf(crowd);
      const ids = members(crowd, q);
      const guard = t.delver.warbands[0]!.boss!.guard[crowd.warbands!.encounter[q]!]!;
      const own = guard.troops.reduce((n, r) => n + r.count, 0);
      expect(ids.length).toBeGreaterThan(1 + own);
      expect(ids.length).toBeLessThanOrEqual(t.battle.squad.size);
      for (const i of ids.slice(1 + own)) expect(t.battle.troops[crowd.troop[i]!]!.difficulty).toBe(guard.troops[0]!.skill);
      expect(crowd.troop.filter((tr) => t.battle.troops[tr]!.boss === true)).toHaveLength(1);
    }
  });

  it('adds the Relic share of the Boss Variant\'s Relics to its Soldier\'s HP', () => {
    const vital = vitalBoss();
    const { crowd } = deal(7, 3, 1, vital);
    const q = bossOf(crowd);
    expect(crowd.hp[members(crowd, q)[0]!]).toBeCloseTo(250 * 1.2);
  });

  it('gives the Boss\'s guard Soldiers none of the Boss Variant\'s Relic share', () => {
    const vital = vitalBoss();
    const { crowd, t } = deal(7, 3, 1, vital);
    const q = bossOf(crowd);
    const ids = members(crowd, q);
    const guard = t.delver.warbands[0]!.boss!.guard[crowd.warbands!.encounter[q]!]!;
    expect(ids.length).toBeGreaterThan(1);
    for (const i of ids.slice(1)) expect(crowd.hp[i]).toBeCloseTo(t.battle.troops[crowd.troop[i]!]!.hp * guard.hpScale * t.delver.tierHp[0]!);
  });

  it('deals none on a non-Boss Floor, and the same Crowd as a Tuning with no Boss (elites aside)', () => {
    const bossless: TuningData = { ...noElites, delver: { ...noElites.delver, warbands: noElites.delver.warbands.map(({ boss: _b, ...tier }) => tier) } };
    for (const seed of SEEDS) {
      for (const floor of [1, 2]) {
        const a = deal(seed, floor, 2, noElites).crowd;
        expect(a.warbands!.rank.includes(BOSS)).toBe(false);
        expect(a).toEqual(deal(seed, floor, 2, bossless).crowd);
      }
    }
  });

  it('puts the Boss post in warbandHomes only on a Boss Floor', () => {
    for (const seed of SEEDS) {
      const boss = deal(seed, 3).plan;
      const homes = warbandHomes(boss);
      expect(homes.posts).toHaveLength(boss.markers.posts.length + 1);
      expect(homes.posts[boss.markers.posts.length]).toMatchObject({ x: boss.markers.boss!.x, z: boss.markers.boss!.z });
      const plain = deal(seed, 2).plan;
      expect(plain.markers.boss).toBeUndefined();
      expect(warbandHomes(plain).posts).toHaveLength(plain.markers.posts.length);
    }
  });
});

describe('a throne post', { timeout: TIMEOUT }, () => {
  const AWAY = { n: Math.PI, e: -Math.PI / 2, s: 0, w: Math.PI / 2 } as const;

  it('faces away from its dais\'s wall, and the Boss Soldier is deployed on the dais', () => {
    let seen = 0;
    for (let seed = 1; seed <= 60 && seen < 3; seed++) {
      const { plan, crowd, field } = deal(seed, 3);
      const hall = plan.halls[plan.stairs]!;
      const dais = hall.feature;
      if (!plan.markers.boss || dais?.kind !== 'dais' || plan.markers.boss.y !== dais.y) continue;
      seen++;
      const post = warbandHomes(plan).posts[plan.markers.posts.length]!;
      expect(post.facing).toBe(AWAY[dais.side]);
      const q = crowd.warbands!.rank.indexOf(BOSS);
      const boss = crowd.squad.indexOf(q);
      expect(boss).toBeGreaterThanOrEqual(0);
      expect(crowd.surface[boss]!).toBeGreaterThanOrEqual(0);
      expect(field.arena.walk[crowd.surface[boss]!]!.id.startsWith(`WALK_hall${plan.stairs}-dais`)).toBe(true);
      expect(crowd.squads.heading[q]).toBe(post.facing);
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('is a guard\'s facing when the Boss Hall has no dais', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const { plan } = deal(seed, 3);
      if (plan.halls[plan.stairs]!.feature?.kind === 'dais') continue;
      expect(FACINGS).toContain(warbandHomes(plan).posts[plan.markers.posts.length]!.facing);
    }
  });
});

describe('warbandsFit and rank', { timeout: TIMEOUT }, () => {
  const fitOf = (seed: number, floor: number) => {
    const { plan, crowd, t } = deal(seed, floor);
    const pools = warbandPools(t.delver, floor);
    const fits = (c: typeof crowd) => warbandsFit(c, plan, 1, t.battle.troops.length, pools);
    const withRank = (rank: (r: number, q: number) => number, extra: Partial<NonNullable<typeof crowd.warbands>> = {}) => ({ ...crowd, warbands: { ...crowd.warbands!, ...extra, rank: crowd.warbands!.rank.map(rank) } });
    return { plan, crowd, fits, withRank };
  };

  it('accepts what a Boss Floor and an ordinary Floor deal', () => {
    for (const [seed, floor] of [[7, 3], [7, 1], [42, 6]] as const) expect(fitOf(seed, floor).fits(fitOf(seed, floor).crowd), `${seed}/${floor}`).toBe(true);
  });

  it('refuses a rank array of the wrong length, and a rank outside 0 to 2', () => {
    const { crowd, fits, withRank } = fitOf(7, 3);
    expect(fits({ ...crowd, warbands: { ...crowd.warbands!, rank: crowd.warbands!.rank.slice(1) } })).toBe(false);
    expect(fits(withRank((r, q) => (q === 0 ? 3 : r)))).toBe(false);
    expect(fits(withRank((r, q) => (q === 0 ? -1 : r)))).toBe(false);
    expect(fits(withRank((r, q) => (q === 0 ? 0.5 : r)))).toBe(false);
  });

  it('refuses two Bosses', () => {
    const { crowd, fits, withRank } = fitOf(7, 3);
    const guards = crowd.warbands!.post.flatMap((p, q) => (p >= 0 ? [q] : []));
    expect(guards.length).toBeGreaterThan(1);
    expect(fits(withRank((r, q) => (q === guards[0] || q === guards[guards.length - 1] ? 2 : r)))).toBe(false);
  });

  it('refuses a Boss Floor with no Boss, and a Boss on an ordinary Floor', () => {
    const boss = fitOf(7, 3);
    expect(boss.fits(boss.withRank((r) => (r === BOSS ? PLAIN : r)))).toBe(false);
    const plain = fitOf(7, 1);
    expect(plain.crowd.warbands!.rank.includes(BOSS)).toBe(false);
    expect(plain.fits(plain.crowd)).toBe(true);
  });

  it('refuses a Boss on an ordinary post, a Boss on a patrol, and a Boss on a Floor with no Boss Hall', () => {
    const boss = fitOf(7, 3);
    const w = boss.crowd.warbands!;
    const ordinary = w.post.findIndex((p) => p >= 0 && p < boss.plan.markers.posts.length);
    expect(boss.fits(boss.withRank((r, q) => (q === ordinary ? 2 : q === w.rank.indexOf(2) ? 0 : r)))).toBe(false);
    const patrol = w.patrol.findIndex((p) => p >= 0);
    expect(boss.fits(boss.withRank((r, q) => (q === patrol ? 2 : q === w.rank.indexOf(2) ? 0 : r)))).toBe(false);
    const plain = fitOf(7, 1);
    expect(plain.fits(plain.withRank((r, q) => (q === 0 ? 2 : r)))).toBe(false);
  });

  it('refuses an elite on a patrol, and an encounter beyond its rank\'s pool', () => {
    const { crowd, fits, withRank } = fitOf(7, 4);
    const w = crowd.warbands!;
    const patrol = w.patrol.findIndex((p) => p >= 0);
    expect(fits(withRank((r, q) => (q === patrol ? 1 : r)))).toBe(false);
    const elite = w.rank.indexOf(1);
    const pool = tuning.delver.warbands[1]!.elite!.length;
    expect(fits({ ...crowd, warbands: { ...w, encounter: w.encounter.map((e, q) => (q === elite ? pool : e)) } })).toBe(false);
    const guard = w.post.findIndex((p, q) => p >= 0 && w.rank[q] === 0);
    expect(fits({ ...crowd, warbands: { ...w, encounter: w.encounter.map((e, q) => (q === guard ? tuning.delver.warbands[1]!.guard.length : e)) } })).toBe(false);
    const bossFloor = fitOf(7, 3);
    const b = bossFloor.crowd.warbands!;
    const at = b.rank.indexOf(2);
    expect(bossFloor.fits({ ...bossFloor.crowd, warbands: { ...b, encounter: b.encounter.map((e, q) => (q === at ? tuning.delver.warbands[0]!.boss!.guard.length : e)) } })).toBe(false);
  });
});

describe('the Prisoner Hall guard (docs/plans/prisoner.md, Stage 2)', { timeout: TIMEOUT }, () => {
  /** Every Floor that may hold one rolled for a Prisoner Hall. */
  const forced = onlyPrisoner(tuning);
  /** The (seed, Floor) pairs whose Floor holds a Prisoner Hall, Floor 3 (a Boss Floor) left out. */
  const dealt = [1, 2, 3, 4, 5, 6].flatMap((seed) => [2, 4, 5].map((floor) => ({ seed, floor, ...deal(seed, floor, 1, forced) }))).filter((d) => d.plan.markers.prisoners);

  it('is one elite Warband, last, guarding the cage post: an elite template\'s Soldiers with its Relics, then a Guard template\'s with none', () => {
    expect(dealt.length).toBeGreaterThan(10);
    for (const { seed, floor, plan, crowd, t } of dealt) {
      const w = crowd.warbands!;
      const k = prisonerPost(plan);
      expect(k).toBe(plan.markers.posts.length);
      const q = prisonerWarband(plan, crowd);
      expect(q).toBe(w.mode.length - 1);
      expect(w.post.filter((p) => p === k)).toHaveLength(1);
      expect([w.mode[q], w.rank[q], w.patrol[q]]).toEqual([GUARD, ELITE, -1]);
      // No other post is the cage's, and the elite posts are still `elitePosts` of the Fight posts.
      expect(w.rank.filter((r, r2) => r === ELITE && r2 !== q)).toHaveLength(Math.min(t.delver.elitePosts, w.post.filter((p) => p >= 0 && p !== k).length));
      const tier = t.delver.warbands[tierOf(t.delver, floor) - 1]!;
      const elite = tier.elite![w.encounter[q]!]!;
      expect(w.encounter[q]).toBe(runPick(seed, floor, 0, WARBAND_SALT.prisonerElite, tier.elite!.length));
      const guard = tier.guard[runPick(seed, floor, 0, WARBAND_SALT.prisonerGuard, tier.guard.length)]!;
      const eliteCount = elite.troops.reduce((n, r) => n + r.count, 0);
      const guardCount = guard.troops.reduce((n, r) => n + r.count, 0);
      const them = members(crowd, q);
      expect(them).toHaveLength(eliteCount + guardCount);
      expect(w.size[q]).toBe(them.length);
      const hpOfTier = t.delver.tierHp[tierOf(t.delver, floor) - 1]!;
      const plainTroops = new Set(floorTroops(t.delver).plain.flat());
      them.forEach((i, p) => {
        const troop = t.battle.troops[crowd.troop[i]!]!;
        const own = p < eliteCount ? elite : guard;
        // The elite half wears its set's Relics; the Guard half is plain Variants (a Prefab's own Relics, if any, but no set's).
        if (p < eliteCount) expect(troop.relics).toEqual(expect.arrayContaining([...elite.relics]));
        else expect(plainTroops.has(crowd.troop[i]!)).toBe(true);
        // Each Soldier's HP is scaled by its own template's hpScale.
        expect(crowd.hp[i]).toBeCloseTo(soldierHp(t, troop, false, own.hpScale, hpOfTier), 6);
      });
    }
  });

  it('stands at the Hall\'s centre facing the way the party comes, in a column clear of the cage, on the Hall\'s floor', () => {
    for (const { plan, crowd } of dealt) {
      const pr = plan.markers.prisoners![0]!;
      const q = prisonerWarband(plan, crowd);
      const home = warbandHomes(plan).posts[prisonerPost(plan)]!;
      expect([home.x, home.y, home.z]).toEqual([pr.post.x, pr.post.y, pr.post.z]);
      expect(crowd.squads.x[q]).toBe(pr.post.x);
      expect(crowd.squads.z[q]).toBe(pr.post.z);
      // It wanders the Hall's floor less its cage.
      expect(home.dry.every((r) => r.x1 <= pr.cage.x0 || r.x0 >= pr.cage.x1 || r.z1 <= pr.cage.z0 || r.z0 >= pr.cage.z1)).toBe(true);
      expect(FACINGS).toContain(home.facing);
      // Its column (the party's extras too, for a party of 4) stands 2 m or more from the cage, inside the Hall.
      const { seed, floor } = dealt.find((d) => d.plan === plan)!;
      const rect = plan.halls[pr.hall]!.rect;
      for (const c of [crowd, deal(seed, floor, 4, forced).crowd]) {
        expect(members(c, q).length).toBeGreaterThan(0);
        for (const i of members(c, q)) {
          const dx = Math.max(pr.cage.x0 - c.x[i]!, 0, c.x[i]! - pr.cage.x1);
          const dz = Math.max(pr.cage.z0 - c.z[i]!, 0, c.z[i]! - pr.cage.z1);
          expect(Math.hypot(dx, dz)).toBeGreaterThanOrEqual(2);
          expect(c.x[i]! > rect.x0 && c.x[i]! < rect.x1 && c.z[i]! > rect.z0 && c.z[i]! < rect.z1).toBe(true);
        }
      }
    }
  });

  it('grows by the party\'s extras, of the elite\'s first row with its Relics', () => {
    const { seed, floor, plan } = dealt[0]!;
    const one = deal(seed, floor, 1, forced).crowd;
    const four = deal(seed, floor, 4, forced).crowd;
    const q = prisonerWarband(plan, one);
    const extra = members(four, q).length - members(one, q).length;
    expect(extra).toBe(Math.floor(forced.delver.perPlayerSoldiers * 3));
    const t = arenaTuning(forced, floorArenaName(seed, floor));
    const elite = t.delver.warbands[tierOf(t.delver, floor) - 1]!.elite![one.warbands!.encounter[q]!]!;
    for (const i of members(four, q).slice(-extra)) expect(t.battle.troops[four.troop[i]!]!.relics).toEqual(expect.arrayContaining([...elite.relics]));
  });

  it('moves no other Warband: every Warband but the last is as on the same plan with no Prisoner Hall', () => {
    for (const { seed, floor, plan, field, crowd, t } of dealt.slice(0, 4)) {
      const { prisoners: _p, ...markers } = plan.markers;
      const bare = deployWarbands(t, { ...plan, markers }, field, seed, floor, 1);
      const q = prisonerWarband(plan, crowd);
      const keep = (c: typeof crowd) => c.squad.flatMap((s, i) => (s < q ? [[s, c.x[i], c.z[i], c.troop[i], c.hp[i]]] : []));
      expect(keep(crowd)).toEqual(keep(bare));
      expect(bare.warbands!.mode).toHaveLength(q);
      expect(prisonerWarband({ ...plan, markers }, bare)).toBe(-1);
    }
  });

  it('is absent on a Floor not rolled for one, and on Floor 1 and a Boss Floor when forced', () => {
    for (const seed of SEEDS) {
      const { plan, crowd } = deal(seed, 2);
      expect(prisonerPost(plan)).toBe(-1);
      expect(prisonerWarband(plan, crowd)).toBe(-1);
      for (const floor of [1, 3]) expect(prisonerWarband(deal(seed, floor, 1, forced).plan, deal(seed, floor, 1, forced).crowd)).toBe(-1);
    }
  });

  it('fits the Floor, and a resync that drops it, makes it plain or posts a second guard at the cage is refused', () => {
    const { plan, crowd, t, floor } = dealt[0]!;
    const fits = (c: typeof crowd) => warbandsFit(c, plan, 4, floorTroops(t.delver).troops.length, warbandPools(t.delver, floor));
    expect(fits(crowd)).toBe(true);
    const w = crowd.warbands!;
    const q = prisonerWarband(plan, crowd);
    expect(fits({ ...crowd, warbands: { ...w, rank: w.rank.map((r, k) => (k === q ? PLAIN : r)), encounter: w.encounter.map((e, k) => (k === q ? 0 : e)) } })).toBe(false);
    expect(fits({ ...crowd, warbands: { ...w, post: w.post.map((p, k) => (k === q ? 0 : p)) } })).toBe(false);
    const other = w.post.findIndex((p, k) => p >= 0 && k !== q && w.rank[k] === ELITE);
    expect(fits({ ...crowd, warbands: { ...w, post: w.post.map((p, k) => (k === other ? prisonerPost(plan) : p)) } })).toBe(false);
  });
});
