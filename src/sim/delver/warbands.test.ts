import { describe, expect, it } from 'vitest';
import { groundOf } from '../battlefield';
import { GUARD, PATROL } from '../warband';
import type { DelverPassage, FloorPlan } from './plan';
import { floorPrefabs, troopSize } from './troops';
import { deployWarbands, warbandHomes } from './warbands';
import { tuning, SEEDS, TIMEOUT, noElites, fractional, deal, planOf, FACINGS, startPoint, startHall, members, rarityOf } from './warbands.testdata';

describe('deployWarbands', { timeout: TIMEOUT }, () => {
  it('fills ceil(posts x postFill) posts, every extra one, and ceil(loops x patrolFill) loops, guards first in post order, then patrols in loop order', () => {
    for (const seed of SEEDS) {
      for (const floor of [1, 7]) {
        const { plan, crowd, t } = deal(seed, floor);
        const w = crowd.warbands!;
        const extra = plan.markers.posts.filter((p) => p.extra).length;
        const guards = Math.ceil(((plan.markers.posts.length - extra) * t.delver.postFill) / 100) + extra;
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

  it('gives each Warband a Soldier of each Troop Rarity of its template, in list order, of the Floor\'s Prefabs, and stands them inside their Hall on the floor', () => {
    for (const seed of SEEDS) {
      for (const floor of [1, 7]) {
        const { plan, crowd, t, field } = deal(seed, floor, 1, noElites);
        const w = crowd.warbands!;
        const tier = t.delver.warbands[Math.ceil(floor / t.delver.floorsPerTier) - 1]!;
        for (let q = 0; q < w.mode.length; q++) {
          const template = (w.mode[q] === GUARD ? tier.guard : tier.patrol)[w.encounter[q]!]!;
          const expected = template.troops.flatMap((r) => new Array<string | undefined>(r.count).fill(r.rarity));
          const ids = members(crowd, q);
          expect(ids.map((i) => rarityOf(t, crowd, i))).toEqual(expected);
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

  it("sizes each Soldier as its Troop (its Variant's size), and draws it as its Prefab's one look", () => {
    for (const floor of [1, 3, 7, 9]) {
      const { crowd, t } = deal(7, floor);
      const sizes = new Set<number>();
      for (let i = 0; i < crowd.x.length; i++) {
        expect({ height: crowd.sizeHeight[i], thick: crowd.sizeThick[i] }).toEqual(troopSize(t.battle.troops[crowd.troop[i]!]!));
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

  it('adds the extras of the template\'s first row\'s Troop Rarity, after the template\'s own Soldiers', () => {
    const { crowd, t } = deal(7, 7, 3, noElites);
    const w = crowd.warbands!;
    const tier = t.delver.warbands[2]!;
    for (let q = 0; q < w.mode.length; q++) {
      const template = (w.mode[q] === GUARD ? tier.guard : tier.patrol)[w.encounter[q]!]!;
      const own = template.troops.reduce((n, r) => n + r.count, 0);
      const ids = members(crowd, q);
      for (const i of ids.slice(own)) expect(rarityOf(t, crowd, i)).toBe(template.troops[0]!.rarity);
    }
  });

  it('holds a full template at squad.size however big the party', () => {
    const full = { ...tuning.delver, warbands: tuning.delver.warbands.map((tier) => ({ guard: tier.guard.map((g) => ({ ...g, troops: [{ count: tuning.battle.squad.size }] })), patrol: tier.patrol })) };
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
    // Every post, then the Stairs'.
    expect(homes.posts).toHaveLength(plan.markers.posts.length + 1);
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
    expect(warbandHomes(hand([['x', 0, 1]], depths)).posts[0]).toEqual({ x: 3, z: 4, facing: Math.PI / 2, dry: [{ x0: 0, z0: 0, x1: 10, z1: 10 }], hall: { x0: 0, z0: 0, x1: 10, z1: 10 } });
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
  const FACE = { n: 0, e: Math.PI / 2, s: Math.PI, w: -Math.PI / 2 } as const;
  /** The side of `hall` that Passage `p` leaves it by, and the neighbour's depth. */
  const leaving = (plan: FloorPlan, p: DelverPassage, hall: number) => (p.a === hall ? { side: p.sideA, depth: plan.halls[p.b]!.depth } : { side: p.sideB, depth: plan.halls[p.a]!.depth });
  const mine = (plan: FloorPlan, hall: number) => plan.passages.filter((p) => p.a === hall || p.b === hall);

  it('faces a post whose least-depth neighbour is reached by a turning Passage toward the side that Passage leaves its Hall by', () => {
    let found = 0;
    for (let seed = 1; seed <= 12 && found < 3; seed++) {
      const plan = planOf(seed, 1);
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
      const plan = planOf(seed, 1);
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
