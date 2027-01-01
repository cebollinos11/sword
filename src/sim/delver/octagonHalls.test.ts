/**
 * Free Brushes, Stage 11a (docs/plans/free-brushes.md): octagonal Halls. What the planner cuts and round what, the judge's rules on an outline, the compiled Hall, what else
 * stands or lands in one (drop spots, revives, sconces, clutter), the outline helpers, and pins of shipped Floors that hold one.
 */
import { describe, expect, it } from 'vitest';
import { compileDraft, mapFileText } from '../../map/compile';
import { brushPolygon, convexOverlap, type GroundPoint, type Rect } from '../../map/source';
import { delverMapLayout } from '../../play/floorMap';
import { clutterOf } from '../../render/delverClutter';
import { sconcesOf } from '../../render/delverTorches';
import { loadTuningData, type TuningData } from '../../tuning';
import { DROP_MARGIN, dropSpots } from '../delverLoot';
import { REVIVE_MARGIN, reviveFit } from '../delverRun';
import { surfacesAt } from '../ground';
import { hashValue } from '../hash';
import { centreDry } from './edges';
import { LAVA_CENTRE, OCTAGON_CUT_MIN, OUTLINE_KEEP } from './dims';
import { noThemes, everyFloorRests, noMirror, noAngled, noFreeHalls, noRooms, noSkeleton, rarePits } from './flat.testdata';
import { flatOf, insetBy, keepsOff, octagonOutline, pullIn } from './geometry';
import { delverFloor, isBossFloor, judgePlan, onlyDais, onlyHall, onlyLava, onlyPillars, planFloor, tierOf, type DelverFloor, type DelverHall, type FloorPlan } from './index';
import { floorTuningOf } from './troops';

const shipped = noThemes(rarePits(loadTuningData()));
const planOf = (t: TuningData, seed: number, floor: number): FloorPlan => planFloor(floorTuningOf(t.delver, floor), seed, floor, 0, isBossFloor(t.delver, floor), tierOf(t.delver, floor));
const judged = (t: TuningData, p: FloorPlan): string[] => judgePlan(floorTuningOf(t.delver, p.floor), p, t.battle.field.size, t.battle);
const CASES = Array.from({ length: 20 }, (_, k) => [k + 1, (k % 9) + 1] as const);
const free = (p: FloorPlan): DelverHall[] => p.halls.filter((h) => h.outline);
const forced = onlyHall(shipped, 'octagon');
const MODES: readonly (readonly [string, TuningData])[] = [
  ['alone', forced],
  ['with lava pits', onlyHall(onlyLava(shipped, 'round'), 'octagon')],
  ['with daises', onlyHall(onlyDais(shipped, 'octagon'), 'octagon')],
  ['with pillars', onlyHall(onlyPillars(shipped, 'square'), 'octagon')],
  ['with cover', onlyHall(onlyPillars(shipped, 'cover'), 'octagon')],
];

describe('the outline helpers', () => {
  const o = octagonOutline({ x0: -7, z0: -9, x1: 7, z1: 9 }, 3);
  // A 5-sided one with two sharp corners: `pullIn` must not hang on the axes, nor on 45 degrees.
  const kite: GroundPoint[] = [{ x: 0, z: -8 }, { x: 6, z: 0 }, { x: 3, z: 5 }, { x: -3, z: 5 }, { x: -6, z: 0 }];

  it('flatOf gives the edge that faces a side, or none', () => {
    expect([flatOf(o, 'n'), flatOf(o, 'e'), flatOf(o, 's'), flatOf(o, 'w')]).toEqual([[-4, 4], [-6, 6], [-4, 4], [-6, 6]]);
    expect([flatOf(kite, 'n'), flatOf(kite, 's')]).toEqual([[-3, 3], null]);
  });

  it('keepsOff lets a box touch an edge on the axes, and holds it off a slanted one', () => {
    expect(keepsOff(o, { x0: -7, z0: -3, x1: -5, z1: 1 }, 2)).toBe(true);
    expect(keepsOff(o, { x0: -7, z0: -3, x1: -5, z1: 5 }, 2)).toBe(false);
    expect(keepsOff(o, { x0: -7, z0: -3, x1: -5, z1: 6 }, 0)).toBe(true);
    expect(keepsOff(o, { x0: -8, z0: -3, x1: -5, z1: 1 }, 0)).toBe(false);
  });

  it('pullIn stands every point the distance inside, and leaves one that is there', () => {
    for (const shape of [o, kite])
      for (let x = -12; x <= 12; x += 0.75)
        for (let z = -12; z <= 12; z += 0.75) {
          const p = pullIn(shape, x, z, 0.75);
          expect(insetBy(shape, p.x, p.z, 0.75 - 1e-5)).toBe(true);
          if (insetBy(shape, x, z, 0.75)) expect(p).toEqual({ x, z });
        }
  });
});

describe('octagonal Halls in the plan', () => {
  it('makes no pick with the weight off or at 0: a Floor is the one before byte for byte, and forcing none shapes none', () => {
    const f = shipped.delver.floor;
    const zero = { ...shipped, delver: { ...shipped.delver, floor: { ...f, shapes: { ...f.shapes, weights: { ...f.shapes.weights, octagon: [0], round: [0], cavern: [0] } } } } };
    for (const [seed, floor] of CASES) {
      const off = planOf(noFreeHalls(shipped), seed, floor);
      expect(free(off)).toEqual([]);
      // Without angled Passages (Stage 12), which `noFreeHalls` switches off too.
      expect(JSON.stringify(planOf(noAngled(noSkeleton(zero)), seed, floor))).toBe(JSON.stringify(off));
      expect(planOf(onlyHall(shipped, 'rect'), seed, floor).halls.every((h) => h.shape === 'rect')).toBe(true);
    }
  });

  it('changes nothing of a Floor but its Halls\' shapes, and what stands along their Walls', () => {
    for (const [seed, floor] of CASES) {
      const strip = (p: FloorPlan) => JSON.stringify({ ...p, markers: { ...p.markers, caches: [] }, halls: p.halls.map(({ shape: _s, outline: _o, rects: _r, solids: _b, pillars: _p, layout: _l, pillarShape: _q, cover: _c, ...h }) => h) });
      // Without the skeleton, whose wide doorways take the room a Hall's shape leaves them.
      expect(strip(planOf(noSkeleton(forced), seed, floor))).toBe(strip(planOf(noSkeleton(onlyHall(shipped, 'rect')), seed, floor)));
    }
  });

  for (const [name, t] of MODES)
    it(`${name}: cuts each corner by one odd length, round everything the Hall holds, and the judge agrees`, () => {
      let [halls, held] = [0, 0];
      for (const [seed, floor] of CASES) {
        const p = planOf(t, seed, floor);
        for (const h of free(p)) {
          halls++;
          const o = h.outline!;
          const cut = o[0]!.x - h.rect.x0;
          expect([h.shape, h.solids, h.rects]).toEqual(['octagon', [], [h.rect]]);
          expect(o).toEqual(octagonOutline(h.rect, cut));
          expect(cut).toBeGreaterThanOrEqual(OCTAGON_CUT_MIN);
          expect(cut % 2).toBe(1);
          expect(insetBy(o, h.cx, h.cz, h.lava?.kind === 'pit' ? centreDry(t.delver.floor, h.kind) : LAVA_CENTRE)).toBe(true);
          const boxes: Rect[] = [...h.pillars, ...(h.lava?.rects ?? []), ...(h.feature?.kind === 'dais' ? [h.feature.rect, ...h.feature.steps.map((s) => s.rect)] : [])];
          held += boxes.length > 0 ? 1 : 0;
          for (const q of boxes) expect(keepsOff(o, q, OUTLINE_KEEP)).toBe(true);
        }
        // No layout refused that would not be with every Hall a rect.
        const plain = judged(shipped, planOf(onlyHall(t, 'rect'), seed, floor));
        expect(judged(t, p).filter((r) => !plain.includes(r))).toEqual([]);
      }
      expect(halls).toBeGreaterThan(20);
      if (name !== 'alone') expect(held).toBeGreaterThan(1);
    });

  it('grows with depth: more on each tier than on the one before', () => {
    const per = [1, 4, 7].map((floor) => Array.from({ length: 30 }, (_, k) => free(planOf(shipped, k + 1, floor)).length).reduce((a, b) => a + b, 0));
    expect(per[0]).toBeGreaterThan(0);
    expect(per[1]).toBeGreaterThan(per[0]!);
    expect(per[2]).toBeGreaterThan(per[1]!);
  });
});

describe('the judge on an outline', () => {
  const plan = planOf(forced, 3, 1);
  const k = plan.halls.findIndex((h) => h.outline && h.kind === 'Fight');
  const hall = plan.halls[k]!;
  const r = hall.rect;
  /** The reasons of `plan` with Hall `k` changed. */
  const why = (change: Partial<DelverHall>): string => judged(forced, { ...plan, halls: plan.halls.map((h, n) => (n === k ? { ...h, ...change } : h)) }).filter((x) => !judged(forced, plan).includes(x)).join('\n');

  it('refuses a shape without its outline, and one that is not convex, not whole or not its rect\'s', () => {
    expect(k).toBeGreaterThanOrEqual(0);
    expect(why({ outline: undefined })).toMatch(/shape is octagon without an outline/);
    expect(why({ shape: 'rect' })).toMatch(/shape is rect with an outline/);
    expect(why({ outline: [...hall.outline!].reverse() })).toMatch(/not convex and anticlockwise/);
    expect(why({ outline: hall.outline!.map((c, n) => (n === 0 ? { ...c, x: c.x + 0.01 } : c)) })).toMatch(/off the vertex step/);
    expect(why({ outline: octagonOutline({ ...r, x1: r.x1 - 1 }, 3) })).toMatch(/not an edge on each side|has not an edge on each side/);
  });

  it('refuses a slanted Wall on the dots, one too near the centre, and a doorway off its flat', () => {
    expect(why({ outline: octagonOutline(r, 2) })).toMatch(/slanted Wall on the field's dots/);
    expect(why({ outline: hall.outline!, cx: r.x0 + 3 })).toMatch(/centre is within 6 m of its walls/);
    const far = plan.halls.map((h) => (h.outline ? { ...h, outline: octagonOutline(h.rect, Math.min(h.rect.x1 - h.rect.x0, h.rect.z1 - h.rect.z0) / 2 - 1) } : h));
    expect(judged(forced, { ...plan, halls: far }).join('\n')).toMatch(/doorway into .* is not on its . wall between its slanted ones/);
  });

  it('refuses a pillar by a slanted Wall, a solid, and a marker near the outline', () => {
    const q: Rect = { x0: r.x0 + 1, z0: r.z0 + 3, x1: r.x0 + 3, z1: r.z0 + 5 };
    expect(why({ pillars: [q], layout: 'grid' })).toMatch(/pillar0 is not 3 m clear of .* slanted Walls/);
    expect(why({ solids: [q] })).toMatch(/holds what only a rect Hall may/);
    const at = { x: r.x0 + 2, z: r.z0 + 2 };
    const moved: FloorPlan = { ...plan, markers: { ...plan.markers, posts: plan.markers.posts.map((p) => (p.hall === k ? { ...p, ...at } : p)) } };
    expect(judged(forced, moved).join('\n')).toMatch(/shapes: post\d+ is within 1 m of .* walls/);
  });

  it('tells two places that overlap by their outlines from two that only share their rects\' corners', () => {
    const a = hall.outline!;
    const cut = a[0]!.x - r.x0;
    const box = (d: number) => brushPolygon({ rect: { x0: r.x0 - 4, z0: r.z0 - 4, x1: r.x0 + d, z1: r.z0 + d } });
    expect(convexOverlap(a, box(cut / 2))).toBe(false);
    expect(convexOverlap(a, box(cut / 2 + 1))).toBe(true);
  });
});

describe('an octagonal Hall, built', () => {
  // Floor 9 of seed 5 has a pit and a dais on the old skeleton (`noSkeleton`); Floor 8 is a shipped one's.
  const lava = noSkeleton(onlyHall(onlyLava(shipped, 'octagon'), 'octagon'));
  const built: DelverFloor[] = [delverFloor(forced, 3, 8), delverFloor(lava, 5, 9)];
  const arena = (f: DelverFloor) => compileDraft(f.source, f.battle).map;

  it('passes the judge, with every kind of thing it holds', () => {
    for (const f of built) expect(f.judgement).toEqual({ ok: true, reasons: [] });
    expect(free(built[1]!.plan).some((h) => h.lava?.kind === 'pit')).toBe(true);
    expect(free(built[1]!.plan).some((h) => h.feature?.kind === 'dais')).toBe(true);
  });

  it('stands on its outline: a Wall along each side, floor in it and none in its cut corners', () => {
    for (const f of built)
      for (const h of free(f.plan)) {
        const e = f.source.brushes.find((b) => b.id === h.id)!;
        expect(e.kind === 'enclosure' && e.outline).toEqual(expect.arrayContaining([...h.outline!]));
        const walls = arena(f).walls.filter((w) => w.id.startsWith(`WALL_${h.id}_fd`));
        expect(walls.length).toBeGreaterThanOrEqual(4);
        const floors = (x: number, z: number) => surfacesAt(f.field.arena, x, z).map((s) => f.field.arena.walk[s]!.points[0]!.y).filter((y) => Math.abs(y - h.y) < 0.01).length;
        for (const [x, z] of [[h.rect.x0, h.rect.z0], [h.rect.x1, h.rect.z0], [h.rect.x0, h.rect.z1], [h.rect.x1, h.rect.z1]] as const) {
          const [dx, dz] = [Math.sign(h.cx - x) || 1, Math.sign(h.cz - z) || 1];
          expect(floors(x + dx * 0.5, z + dz * 0.5)).toBe(0);
        }
        expect(floors(h.cx, h.cz)).toBeGreaterThan(0);
      }
  });

  it('is drawn by its outline of eight corners on the Floor Map', () => {
    for (const f of built) {
      const { rects } = delverMapLayout(f.plan, Array.from({ length: 32 }, () => -1), [], -1, { gateOpen: true, restUsed: [], pickups: [] });
      expect(rects.flatMap((h) => (h.hall && h.outline ? [h.outline.length] : []))).toEqual(free(f.plan).map(() => 8));
    }
  });

  it('keeps every drop and every revive inside its Walls, wherever the fall', () => {
    for (const f of built)
      for (const h of free(f.plan)) {
        const o = h.outline!;
        for (let x = h.rect.x0; x <= h.rect.x1; x += 1.5)
          for (let z = h.rect.z0; z <= h.rect.z1; z += 1.5) {
            const spots = dropSpots(f.plan, f.field.arena, f.battle.levels, x, z, h.y, 6);
            expect(spots).toHaveLength(6);
            for (const s of spots) if (s.x > h.rect.x0 && s.x < h.rect.x1 && s.z > h.rect.z0 && s.z < h.rect.z1) expect(insetBy(o, s.x, s.z, DROP_MARGIN - 0.01)).toBe(true);
            const p = reviveFit(f.plan, h.cx, h.cz)({ x, z });
            expect(insetBy(o, p.x, p.z, REVIVE_MARGIN - 0.01)).toBe(true);
          }
      }
  });

  it('hangs its sconces and lays its clutter along the outline, some on its slanted Walls', () => {
    let slanted = 0;
    for (const f of built) {
      const a = f.field.arena;
      const flames = sconcesOf(f.plan, a);
      const { heaps, chains, cracks, webs } = clutterOf(f.plan, a, { fireRadius: 4, flames });
      const things = [...flames, ...heaps, ...chains, ...cracks, ...webs.map((w) => w.hub)];
      slanted += flames.filter((s) => s.nx !== 0 && s.nz !== 0).length;
      for (const h of free(f.plan)) {
        const mine = things.filter((p) => p.x > h.rect.x0 && p.x < h.rect.x1 && p.z > h.rect.z0 && p.z < h.rect.z1 && Math.abs(p.y - h.y) < 7);
        expect(mine.length).toBeGreaterThan(0);
        for (const p of mine) expect(insetBy(h.outline!, p.x, p.z, 0)).toBe(true);
      }
    }
    expect(slanted).toBeGreaterThan(0);
  });
});

/** `t` without the round Hall's weight and the cavern's (Stages 11b and 11c): these pins hold with them off. */
function noRound(t: TuningData): TuningData {
  const f = t.delver.floor;
  const { round: _, cavern: _c, ...weights } = f.shapes.weights;
  return { ...t, delver: { ...t.delver, floor: { ...f, shapes: { ...f.shapes, weights } } } };
}

/** Shipped Floors (drawn rooms off, as every golden pin) that hold octagonal Halls, at least one a tier (pillars, a lava pit, daises, a Boss's among them), pinned at `DELVER_VERSION` 33. */
const PINS: readonly { seed: number; floor: number; octagons: number; hash: string; plan: string }[] = [
  { seed: 2, floor: 2, octagons: 1, hash: '052030d7', plan: '1011e6e9' },
  { seed: 14, floor: 4, octagons: 2, hash: '9e3cb09a', plan: 'dc2f0190' },
  { seed: 6, floor: 5, octagons: 3, hash: '9480af62', plan: 'e14246b6' },
  { seed: 13, floor: 7, octagons: 6, hash: '5bffc57f', plan: '9d824382' },
  { seed: 10, floor: 9, octagons: 2, hash: '8fc96f4d', plan: 'eefd96fd' },
];

describe('golden Delver Floors with octagonal Halls (Stage 11a)', () => {
  const base = everyFloorRests(noRooms(noMirror(shipped)));
  const tuning: TuningData = { ...base, delver: { ...base.delver, floor: { ...base.delver.floor, shapes: noRound(shipped).delver.floor.shapes } } };
  for (const { seed, floor, octagons, hash, plan: planHash } of PINS)
    it(`seed ${seed}, Floor ${floor}: ${octagons} octagonal, passes the judge, map hash ${hash} and plan hash ${planHash}`, () => {
      const a = delverFloor(tuning, seed, floor);
      expect(a.judgement).toEqual({ ok: true, reasons: [] });
      expect({ octagons: free(a.plan).length, hash: hashValue(mapFileText(a.map)), plan: hashValue(JSON.stringify(a.plan)), attempts: a.attempts }).toEqual({ octagons, hash, plan: planHash, attempts: 1 });
    });
});
