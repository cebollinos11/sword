/**
 * Free Brushes, Stage 11b (docs/plans/free-brushes.md): round Halls. The outline at every radius, what the planner rounds and round what (a ring gallery among it), the judge's
 * rules, the compiled Hall, that neither a Warband nor a single Fighter sticks by its slanted Walls, what else stands or lands in one, and pins of shipped Floors that hold one.
 */
import { describe, expect, it } from 'vitest';
import { checkMap } from '../../mapEditor/checks';
import { walkAll } from '../../mapEditor/navWalk';
import type { NavTarget } from '../../mapEditor/navProbe';
import { compileDraft, mapFileText } from '../../map/compile';
import { edgeSide, type GroundPoint, type Rect } from '../../map/source';
import { delverMapLayout } from '../../play/floorMap';
import { sconcesOf } from '../../render/delverTorches';
import { loadTuningData, type TuningData } from '../../tuning';
import { DROP_MARGIN, dropSpots } from '../delverLoot';
import { REVIVE_MARGIN, reviveFit } from '../delverRun';
import { cellAt, destinationFields, distanceTo, fieldDistance, nodeIn, oneField, steerToward, type DestinationFields } from '../destinations';
import { surfaceHeight, surfacesAt } from '../ground';
import { hashValue } from '../hash';
import { floorNear, walkTo } from '../levels';
import { ROUND_MIN_PART, ROUND_PART } from './dims';
import { everyFloorRests, noFreeHalls, noRooms } from './flat.testdata';
import { flatOf, insetBy, keepsOff, octagonOutline, roundHallOutline, ROUND_NUDGE } from './geometry';
import { delverFloor, isBossFloor, judgePlan, onlyDais, onlyGallery, onlyHall, onlyLava, onlyPillars, planFloor, tierOf, type DelverFloor, type DelverHall, type FloorPlan } from './index';
import { floorTuningOf } from './troops';

const shipped = loadTuningData();
const planOf = (t: TuningData, seed: number, floor: number): FloorPlan => planFloor(floorTuningOf(t.delver, floor), seed, floor, 0, isBossFloor(t.delver, floor), tierOf(t.delver, floor));
const judged = (t: TuningData, p: FloorPlan): string[] => judgePlan(floorTuningOf(t.delver, p.floor), p, t.battle.field.size, t.battle);
const CASES = Array.from({ length: 20 }, (_, k) => [k + 1, (k % 9) + 1] as const);
const free = (p: FloorPlan): DelverHall[] => p.halls.filter((h) => h.outline);
const forced = onlyHall(shipped, 'round');
const ringed = onlyHall(onlyGallery(shipped, 'ring'), 'round');
const radiusOf = (h: DelverHall): number => Math.max(...[...ROUND_NUDGE.keys()].filter((r) => JSON.stringify(roundHallOutline(h.rect, r)) === JSON.stringify(h.outline)));
const slanted = (o: readonly GroundPoint[]) => o.map((a, i) => [a, o[(i + 1) % o.length]!] as const).filter(([a, b]) => edgeSide(a, b) === null);
const segGap = (a: GroundPoint, b: GroundPoint, x: number, z: number): number => {
  const [ex, ez] = [b.x - a.x, b.z - a.z];
  const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / (ex * ex + ez * ez)));
  return Math.hypot(a.x + t * ex - x, a.z + t * ez - z);
};

describe('the round outline', () => {
  for (const radius of ROUND_NUDGE.keys())
    it(`radius ${radius}: 16 sides, convex, on the vertex step, four flats, and no slanted side within 0.5 m of a 2 m dot`, () => {
      // Halls with walls on odd metres, of both parities of half size and off the origin.
      for (const r of [{ x0: -9, z0: -9, x1: 9, z1: 9 }, { x0: 11, z0: -33, x1: 39, z1: -13 }]) {
        const o = roundHallOutline(r, radius);
        expect(o).toHaveLength(16);
        o.forEach((a, i) => {
          const [b, c] = [o[(i + 1) % 16]!, o[(i + 2) % 16]!];
          expect((b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x)).toBeGreaterThan(0);
          expect([a.x * 16, a.z * 16].every(Number.isInteger)).toBe(true);
        });
        expect([flatOf(o, 'n'), flatOf(o, 's')]).toEqual([[r.x0 + radius, r.x1 - radius], [r.x0 + radius, r.x1 - radius]]);
        expect([flatOf(o, 'e'), flatOf(o, 'w')]).toEqual([[r.z0 + radius, r.z1 - radius], [r.z0 + radius, r.z1 - radius]]);
        for (const [a, b] of slanted(o))
          for (let x = 2 * Math.floor(r.x0 / 2); x <= r.x1 + 2; x += 2) for (let z = 2 * Math.floor(r.z0 / 2); z <= r.z1 + 2; z += 2) expect(segGap(a, b, x, z)).toBeGreaterThanOrEqual(0.5);
      }
    });
});

describe('round Halls in the plan', () => {
  it('makes no pick with the weight off or at 0: a Floor is the one of 11a byte for byte', () => {
    const f = shipped.delver.floor;
    const { round: _, ...weights } = f.shapes.weights;
    const off: TuningData = { ...shipped, delver: { ...shipped.delver, floor: { ...f, shapes: { ...f.shapes, weights } } } };
    const zero: TuningData = { ...shipped, delver: { ...shipped.delver, floor: { ...f, shapes: { ...f.shapes, weights: { ...weights, round: [0] } } } } };
    for (const [seed, floor] of CASES) {
      const p = planOf(off, seed, floor);
      expect(p.halls.some((h) => h.shape === 'round')).toBe(false);
      expect(JSON.stringify(planOf(zero, seed, floor))).toBe(JSON.stringify(p));
      expect(free(planOf(noFreeHalls(shipped), seed, floor))).toEqual([]);
    }
  });

  const MODES: readonly (readonly [string, TuningData])[] = [
    ['alone', forced],
    ['with lava pits', onlyHall(onlyLava(shipped, 'round'), 'round')],
    ['with daises', onlyHall(onlyDais(shipped, 'octagon'), 'round')],
    ['with pillars', onlyHall(onlyPillars(shipped, 'square'), 'round')],
    ['with cover', onlyHall(onlyPillars(shipped, 'cover'), 'round')],
    ['with ring galleries', ringed],
  ];
  for (const [name, t] of MODES)
    it(`${name}: a radius that reads as round, round everything the Hall holds, and the judge agrees`, () => {
      let [halls, held] = [0, 0];
      for (const [seed, floor] of CASES) {
        const p = planOf(t, seed, floor);
        for (const h of free(p)) {
          halls++;
          const o = h.outline!;
          const radius = radiusOf(h);
          const short = Math.min(h.rect.x1 - h.rect.x0, h.rect.z1 - h.rect.z0) / 2;
          expect([h.shape, h.solids, h.rects]).toEqual(['round', [], [h.rect]]);
          expect(radius).toBeGreaterThanOrEqual(ROUND_MIN_PART * short);
          expect(radius).toBeLessThanOrEqual(ROUND_PART * short);
          const boxes: Rect[] = [...h.pillars, ...(h.lava?.rects ?? []), ...(h.feature?.kind === 'dais' ? [h.feature.rect, ...h.feature.steps.map((s) => s.rect)] : [])];
          held += boxes.length + (h.gallery ? 1 : 0) > 0 ? 1 : 0;
          for (const q of boxes) expect(keepsOff(o, q, 3)).toBe(true);
          const g = h.gallery;
          if (!g) continue;
          // A ring's Decks and Ramp stand along the flats, inside the outline; its Deck in each corner turned reaches the round side.
          expect([!!g.ring, !!g.rim, !!g.spiral]).toEqual([true, true, false]);
          for (const q of [g.deck, g.ramp, ...(g.wrap?.decks ?? [])]) expect(keepsOff(o, q, 0)).toBe(true);
          for (const c of g.rim!.flat()) expect(insetBy(o, c.x, c.z, 0)).toBe(true);
          expect(g.rim!.length).toBeGreaterThanOrEqual(3 * g.wrap!.walls.length);
          expect(radius % 2).toBe(0);
        }
        // No layout refused that would not be with every Hall a rect.
        const plain = judged(shipped, planOf(onlyHall(t, 'rect'), seed, floor));
        expect(judged(t, p).filter((r) => !plain.includes(r))).toEqual([]);
      }
      expect(halls).toBeGreaterThan(name === 'with ring galleries' ? 15 : 20);
      if (name !== 'alone' && name !== 'with daises') expect(held).toBeGreaterThan(3);
    });

  it('grows with depth: more on each tier than on the one before', () => {
    const per = [1, 4, 7].map((floor) => Array.from({ length: 30 }, (_, k) => planOf(shipped, k + 1, floor).halls.filter((h) => h.shape === 'round').length).reduce((a, b) => a + b, 0));
    expect(per[0]).toBeGreaterThan(0);
    expect(per[1]).toBeGreaterThan(per[0]!);
    expect(per[2]).toBeGreaterThan(per[1]!);
  });
});

describe('the judge on a round Hall', () => {
  const plan = planOf(ringed, 3, 7);
  const k = plan.halls.findIndex((h) => h.outline && h.gallery);
  const hall = plan.halls[k]!;
  const g = hall.gallery!;
  const r = hall.rect;
  const why = (change: Partial<DelverHall>): string => judged(ringed, { ...plan, halls: plan.halls.map((h, n) => (n === k ? { ...h, ...change } : h)) }).filter((x) => !judged(ringed, plan).includes(x)).join('\n');

  it('refuses a gallery that is no ring along the round wall, and one that leaves the outline', () => {
    expect(k).toBeGreaterThanOrEqual(0);
    const { rim: _, ...square } = g;
    expect(why({ gallery: square })).toMatch(/holds what only a rect Hall may/);
    expect(why({ gallery: { ...g, deck: { ...g.deck, x0: r.x0, z0: r.z0 } } })).toMatch(/gallery leaves its outline/);
    expect(why({ gallery: { ...g, rim: [[{ x: r.x0, z: r.z0 }, { x: r.x0 + 4, z: r.z0 }, { x: r.x0 + 4, z: r.z0 + 4 }], ...g.rim!.slice(1)] } })).toMatch(/rim0 leaves its Hall's outline/);
  });

  it('refuses a side turned onto the dots', () => {
    // Its corners cut by 2 m in place of rounded: each slanted side's line runs through the dots.
    expect(why({ outline: octagonOutline(r, 2) })).toMatch(/slanted Wall on the field's dots/);
  });
});

/** The floor points of free Hall `h` a body's centre may stand at: every quarter metre, `inset` m or more inside its outline and from every Wall across it at its height. */
function floorPoints(f: DelverFloor, h: DelverHall, inset: number): { x: number; z: number; s: number }[] {
  const out: { x: number; z: number; s: number }[] = [];
  for (let x = h.rect.x0 + 0.05; x < h.rect.x1; x += 0.25)
    for (let z = h.rect.z0 + 0.05; z < h.rect.z1; z += 0.25) {
      if (!insetBy(h.outline!, x, z, inset)) continue;
      const s = floorNear(f.field.arena, x, z, h.y);
      if (s < 0) continue;
      const y = surfaceHeight(f.field.arena, s, x, z);
      const { height, stepUp } = f.battle.levels;
      if (f.field.arena.walls.some((w) => w.bottom < y + height && w.top > y + stepUp && segGap(w.a, w.b, x, z) < inset)) continue;
      if (f.field.blocks.some((b) => x > b.minX - inset && x < b.maxX + inset && z > b.minZ - inset && z < b.maxZ + inset)) continue;
      out.push({ x, z, s });
    }
  return out;
}

/** A Soldier or an anchor walking from (x, z) on `s` to (tx, tz) on `ts` as a Warband chases: straight when the way is clear, else down the field. Whether it gets within 0.3 m. */
function arrives(f: DelverFloor, F: DestinationFields, from: { x: number; z: number; s: number }, to: { x: number; z: number; s: number }): boolean {
  const field = oneField(F, distanceTo(F, to.x, to.z, to.s));
  let { x, z, s } = from;
  const out: [number, number] = [0, 0];
  for (let n = 0; n < 12000; n++) {
    const d = Math.hypot(to.x - x, to.z - z);
    if (d < 0.3) return true;
    const way = steerToward(field, 0, x, z, to.x, to.z, 0, s, to.s);
    const step = Math.min(0.2, d);
    let on = walkTo(f.field.arena, f.battle.levels, s, x, z, x + Math.sin(way) * step, z + Math.cos(way) * step, out);
    // As a Soldier does: off a ledge only where the field leads down.
    if (on !== s && surfaceHeight(f.field.arena, on, out[0], out[1]) < surfaceHeight(f.field.arena, s, x, z) - f.battle.levels.stepUp) {
      const [here, there] = [fieldDistance(field, 0, x, z, s), fieldDistance(field, 0, out[0], out[1], on)];
      if (!(there >= 0 && (here < 0 || there < here))) on = walkTo(f.field.arena, f.battle.levels, s, x, z, x + Math.sin(way) * step, z + Math.cos(way) * step, out, false);
    }
    s = on;
    [x, z] = out;
  }
  return false;
}

describe('a round Hall, built', () => {
  const built: DelverFloor[] = [delverFloor(forced, 1, 1), delverFloor(onlyHall(onlyLava(shipped, 'round'), 'round'), 5, 9), delverFloor(ringed, 3, 7)];
  const octagons = delverFloor(onlyHall(shipped, 'octagon'), 3, 8);

  it('passes the judge, with a lava pit and a ring gallery among what it holds, and no compiler warning of its own', () => {
    for (const f of built) {
      expect(f.judgement).toEqual({ ok: true, reasons: [] });
      expect(compileDraft(f.source, f.battle).warnings.filter((w) => /-(rim|ring|deck)\d*$/.test(w.brush ?? ''))).toEqual([]);
    }
    expect(free(built[1]!.plan).some((h) => h.lava?.kind === 'pit')).toBe(true);
    expect(free(built[2]!.plan).some((h) => h.gallery?.rim)).toBe(true);
  });

  it('stands on its outline: floor in it and none in its corners, its ring\'s Deck out to the round wall', () => {
    for (const f of built)
      for (const h of free(f.plan)) {
        const floors = (x: number, z: number, y: number) => surfacesAt(f.field.arena, x, z).filter((s) => Math.abs(surfaceHeight(f.field.arena, s, x, z) - y) < 0.01).length;
        for (const [x, z] of [[h.rect.x0, h.rect.z0], [h.rect.x1, h.rect.z0], [h.rect.x0, h.rect.z1], [h.rect.x1, h.rect.z1]] as const) {
          const [dx, dz] = [Math.sign((h.rect.x0 + h.rect.x1) / 2 - x), Math.sign((h.rect.z0 + h.rect.z1) / 2 - z)];
          expect(floors(x + dx * 0.5, z + dz * 0.5, h.y)).toBe(0);
        }
        expect(floors(h.cx, h.cz, h.y)).toBeGreaterThan(0);
        for (const o of h.gallery?.rim ?? []) expect(floors(o.reduce((a, c) => a + c.x, 0) / 3, o.reduce((a, c) => a + c.z, 0) / 3, h.gallery!.y)).toBeGreaterThan(0);
      }
  });

  it('leaves no dead spot: the field to every point of a free Hall\'s floor, round or octagonal, reaches the Entrance', () => {
    let beyond = 0;
    for (const f of [...built, octagons]) {
      const F = destinationFields(f.battle, f.field);
      const sp = f.plan.markers.spawns[0]!;
      const from = { x: sp.x, z: sp.z, s: floorNear(f.field.arena, sp.x, sp.z, sp.y) };
      const node = nodeIn(F, cellAt(F, from.x, from.z), from.s);
      for (const h of free(f.plan))
        for (const p of floorPoints(f, h, 0.35)) {
          if (nodeIn(F, cellAt(F, p.x, p.z), p.s) < 0) beyond++;
          expect(distanceTo(F, p.x, p.z, p.s)[node], `${h.id} (${p.x}, ${p.z})`).toBeGreaterThanOrEqual(0);
        }
    }
    // Some of them lie in a cell whose centre is beyond a slanted Wall: the case `goalNode` mends.
    expect(beyond).toBeGreaterThan(20);
  }, 300000);

  it('sticks no Warband: walking in from each Passage and from the centre reaches the points by the slanted Walls, those whose cell has its centre beyond one among them', () => {
    let [walked, stranded] = [0, 0];
    for (const f of [...built, octagons]) {
      const F = destinationFields(f.battle, f.field);
      f.plan.halls.forEach((h, k) => {
        if (!h.outline) return;
        const at = (x: number, z: number, y: number) => ({ x, z, s: floorNear(f.field.arena, x, z, y) });
        const starts = [at(h.cx, h.cz, h.y)];
        // A ring gallery's Hall: the Deck out to the round wall, reached from the centre. (Not the way back: down past the ring's inner fills, Stage 8's, this walker sticks in a rect
        // ring too: see the Stage's Result.)
        if (h.gallery) {
          for (const o of h.gallery.rim!) {
            const p = at(o.reduce((a, c) => a + c.x, 0) / 3, o.reduce((a, c) => a + c.z, 0) / 3, h.gallery.y);
            expect(arrives(f, F, starts[0]!, p), `${h.id} rim (${p.x}, ${p.z})`).toBe(true);
          }
          return;
        }
        for (const p of f.plan.passages) {
          if (p.a !== k && p.b !== k) continue;
          const q = p.pieces[p.a === k ? 0 : p.pieces.length - 1]!;
          starts.push(at((q.rect.x0 + q.rect.x1) / 2, (q.rect.z0 + q.rect.z1) / 2, q.y0));
        }
        const near = floorPoints(f, h, 0.35).filter((p) => slanted(h.outline!).some(([a, b]) => segGap(a, b, p.x, p.z) < 0.6));
        const beyond = near.filter((p) => nodeIn(F, cellAt(F, p.x, p.z), p.s) < 0);
        stranded += beyond.length;
        for (const p of [...beyond.filter((_, i) => i % 5 === 0), ...near.filter((_, i) => i % 40 === 0)])
          for (const from of starts) {
            walked++;
            expect(arrives(f, F, from, p), `${h.id} (${p.x}, ${p.z}) from (${from.x}, ${from.z})`).toBe(true);
            expect(arrives(f, F, p, from), `${h.id} (${p.x}, ${p.z}) back to (${from.x}, ${from.z})`).toBe(true);
          }
      });
    }
    expect(stranded).toBeGreaterThan(20);
    expect(walked).toBeGreaterThan(50);
  }, 300000);

  it('sticks no Fighter: the AI walks to the middle of every slanted Wall and on along them', () => {
    for (const f of [built[0]!, built[2]!]) {
      for (const h of free(f.plan).slice(0, 2)) {
        const targets: NavTarget[] = slanted(h.outline!).map(([a, b], n) => {
          // 0.45 m in from the side's middle: a body's radius and a little.
          const [ex, ez] = [b.x - a.x, b.z - a.z];
          const len = Math.hypot(ex, ez);
          return { label: `side ${n}`, x: (a.x + b.x) / 2 - (ez / len) * 0.45, z: (a.z + b.z) / 2 + (ex / len) * 0.45, y: h.y };
        });
        const legs = walkAll({ ...shipped, battle: f.battle }, f.field.arena, { x: h.cx, z: h.cz, y: h.y }, targets);
        // The legs come nearest first, not in the targets' order.
        expect(legs.map((l) => `${l.target.label}: ${l.outcome}`).sort()).toEqual(targets.map((t) => `${t.label}: arrived`).sort());
      }
    }
  }, 300000);

  it('passes the Warbands-reach check of the Map Editor', () => {
    for (const f of built) {
      const t = { ...shipped, battle: f.battle };
      expect(checkMap(f.source, t).issues.filter((i) => i.kind === 'warbands' || i.kind === 'unreachable')).toEqual([]);
    }
  }, 300000);

  it('is drawn by its 16 corners on the Floor Map, keeps every drop and revive inside its Walls and hangs its sconces on it', () => {
    for (const f of built) {
      const { rects } = delverMapLayout(f.plan, Array.from({ length: 32 }, () => -1), [], -1, { gateOpen: true, restUsed: [], pickups: [] });
      expect(rects.flatMap((h) => (h.outline ? [h.outline.length] : []))).toEqual(free(f.plan).map(() => 16));
      const flames = sconcesOf(f.plan, f.field.arena);
      for (const h of free(f.plan)) {
        const o = h.outline!;
        for (let x = h.rect.x0; x <= h.rect.x1; x += 1.5)
          for (let z = h.rect.z0; z <= h.rect.z1; z += 1.5) {
            for (const s of dropSpots(f.plan, f.field.arena, f.battle.levels, x, z, h.y, 6)) if (s.x > h.rect.x0 && s.x < h.rect.x1 && s.z > h.rect.z0 && s.z < h.rect.z1) expect(insetBy(o, s.x, s.z, DROP_MARGIN - 0.01)).toBe(true);
            const p = reviveFit(f.plan, h.cx, h.cz)({ x, z });
            expect(insetBy(o, p.x, p.z, REVIVE_MARGIN - 0.01)).toBe(true);
          }
        const mine = flames.filter((p) => p.x > h.rect.x0 && p.x < h.rect.x1 && p.z > h.rect.z0 && p.z < h.rect.z1 && Math.abs(p.y - h.y) < 7);
        expect(mine.length).toBeGreaterThan(0);
        for (const p of mine) expect(insetBy(o, p.x, p.z, 0)).toBe(true);
      }
    }
  });
});

/** Shipped Floors (drawn rooms off, as every golden pin) that hold round Halls, pinned at `DELVER_VERSION` 34. */
const PINS: readonly { seed: number; floor: number; round: number; rings: number; hash: string; plan: string }[] = [
  { seed: 1, floor: 2, round: 1, rings: 0, hash: 'fd09b1c9', plan: '8e7898bc' },
  { seed: 2, floor: 8, round: 2, rings: 0, hash: '9f705bb3', plan: '4e742c5e' },
  { seed: 8, floor: 7, round: 2, rings: 1, hash: 'c3d83457', plan: '56f1ecb5' },
  { seed: 10, floor: 8, round: 5, rings: 0, hash: '2da6540a', plan: 'be0ae306' },
  { seed: 14, floor: 9, round: 4, rings: 0, hash: '6e7ae683', plan: '0a7b829d' },
  { seed: 18, floor: 9, round: 2, rings: 1, hash: 'baf4a5da', plan: 'f5a662b5' },
];

describe('golden Delver Floors with round Halls (Stage 11b)', () => {
  const base = everyFloorRests(noRooms(shipped));
  const tuning: TuningData = { ...base, delver: { ...base.delver, floor: { ...base.delver.floor, shapes: shipped.delver.floor.shapes, galleries: shipped.delver.floor.galleries } } };
  for (const { seed, floor, round, rings, hash, plan: planHash } of PINS)
    it(`seed ${seed}, Floor ${floor}: ${round} round (${rings} with a ring gallery), passes the judge, map hash ${hash} and plan hash ${planHash}`, () => {
      const a = delverFloor(tuning, seed, floor);
      expect(a.judgement).toEqual({ ok: true, reasons: [] });
      const rounds = a.plan.halls.filter((h) => h.shape === 'round');
      expect({ round: rounds.length, rings: rounds.filter((h) => h.gallery).length, hash: hashValue(mapFileText(a.map)), plan: hashValue(JSON.stringify(a.plan)), attempts: a.attempts }).toEqual({ round, rings, hash, plan: planHash, attempts: 1 });
    });
});
