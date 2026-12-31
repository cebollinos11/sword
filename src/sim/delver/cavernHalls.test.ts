/** Cavern Halls (docs/plans/free-brushes.md, Stage 11c): the corners they are walked from, the Halls that take one, the judge's refusals, one built and walked, and the shipped pins. */
import { describe, expect, it } from 'vitest';
import { checkMap } from '../../mapEditor/checks';
import { walkAll } from '../../mapEditor/navWalk';
import type { NavTarget } from '../../mapEditor/navProbe';
import { area2 } from '../../map/pieces';
import { compileDraft, mapFileText } from '../../map/compile';
import { edgeSide, type EnclosureBrush, type GroundPoint, type Rect } from '../../map/source';
import { delverMapLayout } from '../../play/floorMap';
import { clutterOf } from '../../render/delverClutter';
import { sconcesOf } from '../../render/delverTorches';
import { loadTuningData, type TuningData } from '../../tuning';
import { DROP_MARGIN, dropSpots } from '../delverLoot';
import { REVIVE_MARGIN, reviveFit } from '../delverRun';
import { cellAt, destinationFields, distanceTo, nodeIn } from '../destinations';
import { surfaceHeight, surfacesAt } from '../ground';
import { hashValue } from '../hash';
import { floorNear } from '../levels';
import { CAVERN_FLAT, HALL_SIDES, OUTLINE_KEEP, SEAM_KEEP } from './dims';
import { noThemedRooms, everyFloorRests, noFreeHalls, noRoomCount, noRooms, noSkeleton, rarePits } from './flat.testdata';
import { arrives, floorPoints, segGap, slanted } from './freeHalls.testdata';
import { cavernOutline, CAVERN_CORNERS, flatOf, inPolygon, insetBy, isConvex, keepsOff, octagonOutline, offSeams, outlinePieces, pullIn, turnsLeft } from './geometry';
import { delverFloor, isBossFloor, judgePlan, onlyDais, onlyHall, onlyLava, onlyPillars, planFloor, tierOf, type DelverFloor, type DelverHall, type FloorPlan } from './index';
import { floorTuningOf } from './troops';
import { floorWalker } from './walkers.testdata';

/** Fewer drawn rooms (`noRoomCount`), so the pinned Floors hold what these tests look for. */
const shipped = noRoomCount(noThemedRooms(rarePits(loadTuningData())));
const planOf = (t: TuningData, seed: number, floor: number): FloorPlan => planFloor(floorTuningOf(t.delver, floor), seed, floor, 0, isBossFloor(t.delver, floor), tierOf(t.delver, floor));
const judged = (t: TuningData, p: FloorPlan): string[] => judgePlan(floorTuningOf(t.delver, p.floor), p, t.battle.field.size, t.battle);
const CASES = Array.from({ length: 30 }, (_, k) => [k + 1, (k % 9) + 1] as const);
const caverns = (p: FloorPlan): DelverHall[] => p.halls.filter((h) => h.shape === 'cavern');
const forced = onlyHall(shipped, 'cavern');
/** The points `d` m into each nook of outline `o`, on the middle line of its corner. */
const nooks = (o: readonly GroundPoint[], d: number): GroundPoint[] =>
  o.flatMap((c, i) => {
    if (!turnsLeft(o, i)) return [];
    const unit = (p: GroundPoint) => ({ x: (p.x - c.x) / Math.hypot(p.x - c.x, p.z - c.z), z: (p.z - c.z) / Math.hypot(p.x - c.x, p.z - c.z) });
    const [a, b] = [unit(o[(i + 1) % o.length]!), unit(o[(i + o.length - 1) % o.length]!)];
    const mid = Math.hypot(a.x + b.x, a.z + b.z);
    return [{ x: c.x + ((a.x + b.x) / mid) * d, z: c.z + ((a.z + b.z) / mid) * d }];
  });

describe('the corners of a cavern', () => {
  it('each: a rock and a nook, no angle under 100 degrees inside, no side under 1.8 m, on an axis or within 0.5 m of a dot, whichever corner of whichever Hall', () => {
    for (const c of CAVERN_CORNERS)
      for (const r of [{ x0: -13, z0: -13, x1: 13, z1: 13 }, { x0: 11, z0: -33, x1: 39, z1: -11 }]) {
        const o = cavernOutline(r, [c, c, c, c]);
        expect(o).toHaveLength(HALL_SIDES);
        expect(area2(o)).toBeGreaterThan(0);
        o.forEach((p, i) => {
          const [q, s] = [o[(i + 1) % 16]!, o[(i + 2) % 16]!];
          const turn = (Math.atan2((q.x - p.x) * (s.z - q.z) - (q.z - p.z) * (s.x - q.x), (q.x - p.x) * (s.x - q.x) + (q.z - p.z) * (s.z - q.z)) * 180) / Math.PI;
          expect(180 - turn).toBeGreaterThan(100);
          expect(180 - turn).toBeLessThan(243);
          expect([p.x * 2, p.z * 2].every(Number.isInteger)).toBe(true);
        });
        for (let k = 0; k < 4; k++) expect([1, 2].filter((v) => !turnsLeft(o, 4 * k + v))).toHaveLength(1);
        expect(slanted(o)).toHaveLength(12);
        for (const [a, b] of slanted(o)) {
          expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeGreaterThanOrEqual(1.8);
          for (let x = 2 * Math.floor(r.x0 / 2); x <= r.x1 + 2; x += 2) for (let z = 2 * Math.floor(r.z0 / 2); z <= r.z1 + 2; z += 2) expect(segGap(a, b, x, z)).toBeGreaterThanOrEqual(0.5 - 1e-12);
        }
      }
  });
});

describe('the outline helpers on a concave outline', () => {
  const [a, b, c, d] = [0, 9, 24, 31].map((k) => CAVERN_CORNERS[k]!);
  const o = cavernOutline({ x0: -13, z0: -13, x1: 13, z1: 13 }, [a!, b!, c!, d!]);
  /** The truth, by distance to every side. */
  const depth = (x: number, z: number) => (inPolygon(o, x, z) ? 1 : -1) * Math.min(...o.map((p, i) => segGap(p, o[(i + 1) % 16]!, x, z)));

  it('insetBy and keepsOff go by the sides themselves', () => {
    expect(isConvex(o)).toBe(false);
    for (let x = -13.9; x <= 14; x += 0.7) for (let z = -13.9; z <= 14; z += 0.7) for (const m of [0.35, 1, 3]) expect(insetBy(o, x, z, m), `${x} ${z} ${m}`).toBe(depth(x, z) >= m);
    // A box: against every point of its rim, a tenth of a metre apart.
    for (let x = -12.05; x <= 10; x += 1.5)
      for (let z = -12.05; z <= 10; z += 1.5) {
        const q: Rect = { x0: x, z0: z, x1: x + 2, z1: z + 3 };
        const rim = Array.from({ length: 31 }, (_, k) => k / 10).flatMap((t) => [[x + Math.min(2, t), z], [x + Math.min(2, t), z + 3], [x, z + t], [x + 2, z + t]] as const);
        const near = Math.min(...rim.map(([px, pz]) => (inPolygon(o, px, pz) ? 1 : -1) * Math.min(...slanted(o).map(([p, s]) => segGap(p, s, px, pz)))));
        const out = rim.some(([px, pz]) => !inPolygon(o, px, pz));
        // The rim's points are a tenth of a metre apart: leave the ones too close to call.
        if (Math.abs(near - 1) > 0.06) expect(keepsOff(o, q, 1), JSON.stringify(q)).toBe(!out && near > 1);
      }
  });

  it('pullIn stands every point the distance inside, and leaves one that is there', () => {
    for (let x = -18; x <= 18; x += 0.75)
      for (let z = -18; z <= 18; z += 0.75) {
        const p = pullIn(o, x, z, 0.75);
        expect(insetBy(o, p.x, p.z, 0.75 - 1e-5), `${x} ${z}`).toBe(true);
        if (insetBy(o, x, z, 0.75)) expect(p).toEqual({ x, z });
      }
  });

  it('outlinePieces cuts it into a middle and four pieces round it that tile it, and leaves a convex one whole', () => {
    const pieces = outlinePieces(o);
    expect(pieces).toHaveLength(5);
    expect(pieces.every(isConvex)).toBe(true);
    expect(pieces.reduce((t, p) => t + area2(p), 0)).toBeCloseTo(area2(o), 9);
    const octagon = octagonOutline({ x0: -7, z0: -7, x1: 7, z1: 7 }, 3);
    expect(outlinePieces(octagon)).toEqual([octagon]);
  });
});

describe('cavern Halls in the plan', () => {
  it('makes no pick with the weight off or at 0, nor as shipped on the first two tiers: a Floor is the one of 11b byte for byte', () => {
    const f = shipped.delver.floor;
    const { cavern: _, ...weights } = f.shapes.weights;
    const off: TuningData = { ...shipped, delver: { ...shipped.delver, floor: { ...f, shapes: { ...f.shapes, weights } } } };
    const zero: TuningData = { ...shipped, delver: { ...shipped.delver, floor: { ...f, shapes: { ...f.shapes, weights: { ...weights, cavern: [0] } } } } };
    for (const [seed, floor] of CASES) {
      const p = planOf(off, seed, floor);
      expect(caverns(p)).toEqual([]);
      expect(JSON.stringify(planOf(zero, seed, floor))).toBe(JSON.stringify(p));
      if (tierOf(shipped.delver, floor) < 2) expect(JSON.stringify(planOf(shipped, seed, floor))).toBe(JSON.stringify(p));
      expect(caverns(planOf(noFreeHalls(shipped), seed, floor))).toEqual([]);
    }
    expect([7, 8, 9].map((floor) => Array.from({ length: 10 }, (_, k) => caverns(planOf(shipped, k + 1, floor)).length).reduce((a, b) => a + b, 0)).every((n) => n > 0)).toBe(true);
  });

  const MODES: readonly (readonly [string, TuningData])[] = [
    ['alone', forced],
    ['with lava pits', onlyHall(onlyLava(shipped, 'round'), 'cavern')],
    ['with daises', onlyHall(onlyDais(shipped, 'octagon'), 'cavern')],
    ['with pillars', onlyHall(onlyPillars(shipped, 'square'), 'cavern')],
    ['with cover', onlyHall(onlyPillars(shipped, 'cover'), 'cavern')],
  ];
  for (const [name, t] of MODES)
    it(`${name}: four walked corners, not all alike, round everything the Hall holds, and the judge agrees`, () => {
      let [halls, held, mixed] = [0, 0, 0];
      const used = new Set<string>();
      for (const [seed, floor] of CASES) {
        const p = planOf(t, seed, floor);
        for (const h of caverns(p)) {
          halls++;
          const o = h.outline!;
          expect([o.length, h.solids, h.rects, h.gallery]).toEqual([HALL_SIDES, [], [h.rect], undefined]);
          expect(outlinePieces(o).every(isConvex)).toBe(true);
          const flats = (['n', 'e', 's', 'w'] as const).map((d) => flatOf(o, d)!);
          for (const [lo, hi] of flats) expect(hi - lo).toBeGreaterThanOrEqual(CAVERN_FLAT);
          // Each corner as the table has it, by its shape in from its corner of the rect.
          const corners = [0, 1, 2, 3].map((k) => CAVERN_CORNERS.findIndex((c) => JSON.stringify(cavernOutline(h.rect, [c, c, c, c]).slice(4 * k, 4 * k + 4)) === JSON.stringify(o.slice(4 * k, 4 * k + 4))));
          expect(corners).not.toContain(-1);
          corners.forEach((c) => used.add(String(c)));
          mixed += new Set(corners).size > 1 ? 1 : 0;
          const boxes: Rect[] = [...h.pillars, ...(h.lava?.rects ?? []), ...(h.feature?.kind === 'dais' ? [h.feature.rect, ...h.feature.steps.map((s) => s.rect)] : [])];
          held += boxes.length > 0 ? 1 : 0;
          for (const q of boxes) expect([keepsOff(o, q, OUTLINE_KEEP), offSeams(o, q, SEAM_KEEP)]).toEqual([true, true]);
        }
        // No layout refused that would not be with every Hall a rect.
        const plain = judged(shipped, planOf(onlyHall(t, 'rect'), seed, floor));
        expect(judged(t, p).filter((r) => !plain.includes(r))).toEqual([]);
      }
      expect(halls).toBeGreaterThan(20);
      expect(mixed).toBeGreaterThan(halls * 0.8);
      if (name === 'alone') expect(used.size).toBeGreaterThan(20);
      if (name !== 'alone' && name !== 'with daises') expect(held).toBeGreaterThan(3);
    });
});

describe('the judge on a cavern', () => {
  const plan = planOf(forced, 1, 9);
  const why = (k: number, change: (h: DelverHall) => Partial<DelverHall>): string => judged(forced, { ...plan, halls: plan.halls.map((h, n) => (n === k ? { ...h, ...change(h) } : h)) }).filter((x) => !judged(forced, plan).includes(x)).join('\n');
  const k = plan.halls.findIndex((h) => h.shape === 'cavern');
  const o = plan.halls[k]!.outline!;
  const moved = (i: number, p: GroundPoint) => o.map((q, n) => (n === i ? p : q));

  it('refuses an outline that is no cavern: convex, clockwise, crossing itself, off the step, of too many sides, out of its rect, its pieces not convex', () => {
    expect(why(k, (h) => ({ outline: octagonOutline(h.rect, 3) }))).toMatch(/is a cavern of one piece/);
    expect(why(k, () => ({ outline: [...o].reverse() }))).toMatch(/crosses itself or is not anticlockwise/);
    expect(why(k, () => ({ outline: o.map((q, n) => (n === 1 ? o[2]! : n === 2 ? o[1]! : q)) }))).toMatch(/crosses itself|not convex/);
    expect(why(k, () => ({ outline: moved(1, { x: o[1]!.x + 0.01, z: o[1]!.z }) }))).toMatch(/off the vertex step/);
    expect(why(k, () => ({ outline: [...o, ...o.slice(0, 1)] }))).toMatch(/has 17 corners/);
    expect(why(k, (h) => ({ outline: moved(1, { x: h.rect.x1 + 1, z: o[1]!.z }) }))).toMatch(/leaves its rect/);
    // A nook pushed in past the line from one rock to the next.
    const n = o.findIndex((_, i) => turnsLeft(o, i) && edgeSide(o[(i + 15) % 16]!, o[i]!) === null && edgeSide(o[i]!, o[(i + 1) % 16]!) === null);
    const mid = { x: Math.round((plan.halls[k]!.cx * 0.4 + o[n]!.x * 0.6) * 2) / 2, z: Math.round((plan.halls[k]!.cz * 0.4 + o[n]!.z * 0.6) * 2) / 2 };
    expect(why(k, () => ({ outline: moved(n, mid) }))).not.toBe('');
  });

  it('refuses one that crowds what the Hall is for: its centre, a doorway, a box, a gallery', () => {
    const { cx, cz, rect: r } = plan.halls[k]!;
    const rock = o.findIndex((_, i) => !turnsLeft(o, i));
    expect(why(k, () => ({ outline: moved(rock, { x: Math.round((cx + o[rock]!.x) / 2), z: Math.round((cz + o[rock]!.z) / 2) }) }))).toMatch(/centre is within 6 m|not convex/);
    expect(why(k, () => ({ pillars: [{ x0: r.x0 + 0.5, z0: r.z0 + 0.5, x1: r.x0 + 2.5, z1: r.z0 + 2.5 }] }))).toMatch(/m clear of .* slanted Walls/);
    expect(why(k, () => ({ outline: undefined }))).toMatch(/without an outline/);
    // A pillar on the middle of a seam between two pieces.
    const [a, b] = outlinePieces(o)[0]!;
    const [x, z] = [Math.round((a!.x + b!.x) / 2), Math.round((a!.z + b!.z) / 2)];
    expect(why(k, () => ({ pillars: [{ x0: x - 1, z0: z - 1, x1: x + 1, z1: z + 1 }] }))).toMatch(/m clear of the seams between/);
  });

  it('refuses a Passage that slopes down from it off the middle of its flat', () => {
    // A flat Passage at a flat off its middle, made to slope.
    let found = 0;
    plan.passages.forEach((p, n) => {
      const h = plan.halls[p.a]!;
      const flat = h.shape === 'cavern' ? flatOf(h.outline!, p.sideA) : null;
      const q = p.pieces[0]!;
      const [a, b] = p.sideA === 'n' || p.sideA === 's' ? [q.rect.x0, q.rect.x1] : [q.rect.z0, q.rect.z1];
      if (!flat || flat[0] + flat[1] === a + b) return;
      found++;
      const down = { ...plan, passages: plan.passages.map((w, i) => (i === n ? { ...w, pieces: [{ ...q, y0: q.y1 + 1 }, ...w.pieces.slice(1)] } : w)) };
      expect(judged(forced, down).join('\n')).toMatch(new RegExp(`${p.id} slopes down from ${h.id} off the middle`));
    });
    expect(found).toBeGreaterThan(0);
  });
});

describe('a cavern, built', () => {
  const built: DelverFloor[] = [delverFloor(forced, 1, 1), delverFloor(onlyHall(onlyLava(shipped, 'round'), 'cavern'), 5, 9), delverFloor(onlyHall(onlyPillars(shipped, 'square'), 'cavern'), 6, 2)];

  it('is five Enclosures of one group, in one ring of Walls: none inside it, none missing, every doorway open', () => {
    let sloped = 0;
    for (const f of built) {
      expect(f.judgement).toEqual({ ok: true, reasons: [] });
      const draft = compileDraft(f.source, f.battle);
      expect(draft.warnings.map((w) => `${w.brush} ${w.message}`)).toEqual([]);
      f.plan.halls.forEach((h, k) => {
        if (h.shape !== 'cavern') return;
        const pieces = f.source.brushes.filter((b): b is EnclosureBrush => b.kind === 'enclosure' && b.group === h.id);
        expect(pieces.map((b) => b.id)).toEqual([h.id, 1, 2, 3, 4].map((n) => (typeof n === 'string' ? n : `${h.id}-cave${n}`)));
        const o = h.outline!;
        const walls = f.field.arena.walls.filter((w) => w.bottom < h.y + 1 && w.top > h.y + 1);
        // Not one a body in it could meet: a pillar's are its Blocks', a pool's edge is open.
        for (const w of walls) {
          const [x, z] = [(w.a.x + w.b.x) / 2, (w.a.z + w.b.z) / 2];
          if (inPolygon(o, x, z) && insetBy(o, x, z, 0.05)) expect(h.pillars.length, w.id).toBeGreaterThan(0);
        }
        // Its line, every 0.25 m: a Wall, or a Passage's doorway.
        const ways = f.plan.passages.flatMap((p) => [...(p.a === k ? [p.pieces[0]!] : []), ...(p.b === k ? [p.pieces[p.pieces.length - 1]!] : [])]);
        sloped += f.plan.passages.filter((p) => (p.a === k && p.pieces[0]!.y0 > p.pieces[0]!.y1) || (p.b === k && p.pieces.at(-1)!.y1 > p.pieces.at(-1)!.y0)).length;
        o.forEach((a, i) => {
          const b = o[(i + 1) % 16]!;
          const len = Math.hypot(b.x - a.x, b.z - a.z);
          for (let t = 0.12; t < len; t += 0.25) {
            const [x, z] = [a.x + ((b.x - a.x) * t) / len, a.z + ((b.z - a.z) * t) / len];
            const open = ways.some((q) => x > q.rect.x0 - 0.01 && x < q.rect.x1 + 0.01 && z > q.rect.z0 - 0.01 && z < q.rect.z1 + 0.01);
            if (ways.some((q) => [q.rect.x0, q.rect.x1].some((e) => Math.abs(x - e) < 0.1) || [q.rect.z0, q.rect.z1].some((e) => Math.abs(z - e) < 0.1))) continue;
            expect(walls.some((w) => segGap(w.a, w.b, x, z) < 1e-6), `Floor ${built.indexOf(f)} ${h.id} (${x}, ${z}) ${i}`).toBe(!open);
          }
        });
      });
    }
    // A Passage that slopes down from one, its doorway the Hall's own, is among them.
    expect(sloped).toBeGreaterThan(0);
    expect(caverns(built[1]!.plan).some((h) => h.lava?.kind === 'pit')).toBe(true);
    expect(caverns(built[2]!.plan).some((h) => h.pillars.length > 0)).toBe(true);
  });

  it('is refused for no sliver its pieces leave round its pillars: Floors that were, before `SEAM_KEEP`', () => {
    for (const [seed, floor] of [[3, 4], [11, 9], [12, 7], [17, 2], [23, 4]] as const) {
      const f = delverFloor(forced, seed, floor, { maxAttempts: 1 });
      expect(f.judgement).toEqual({ ok: true, reasons: [] });
      expect(compileDraft(f.source, f.battle).warnings.filter((w) => /sliver|navmesh/.test(w.message) && caverns(f.plan).some((h) => h.id === w.brush?.split('-')[0]))).toEqual([]);
    }
  }, 60000);

  it('stands on its outline: floor in every nook, none outside a rock', () => {
    for (const f of built)
      for (const h of caverns(f.plan)) {
        const floors = (x: number, z: number) => surfacesAt(f.field.arena, x, z).filter((s) => Math.abs(surfaceHeight(f.field.arena, s, x, z) - h.y) < 0.01).length;
        for (let x = h.rect.x0 + 0.31; x < h.rect.x1; x += 0.71)
          for (let z = h.rect.z0 + 0.33; z < h.rect.z1; z += 0.73) {
            if (h.outline!.some((a, i) => segGap(a, h.outline![(i + 1) % 16]!, x, z) < 0.05)) continue;
            if (!inPolygon(h.outline!, x, z)) expect(floors(x, z), `${h.id} (${x}, ${z})`).toBe(0);
            else if (!h.lava && !h.feature && h.pillars.length === 0) expect(floors(x, z), `${h.id} (${x}, ${z})`).toBeGreaterThan(0);
          }
      }
  });

  it('leaves no dead spot: the field to every point of its floor reaches the Entrance', () => {
    for (const f of built) {
      const F = destinationFields(f.battle, f.field);
      const sp = f.plan.markers.spawns[0]!;
      const from = { x: sp.x, z: sp.z, s: floorNear(f.field.arena, sp.x, sp.z, sp.y) };
      const node = nodeIn(F, cellAt(F, from.x, from.z), from.s);
      for (const h of caverns(f.plan)) for (const p of floorPoints(f, h, 0.35)) expect(distanceTo(F, p.x, p.z, p.s)[node], `${h.id} (${p.x}, ${p.z})`).toBeGreaterThanOrEqual(0);
    }
  }, 300000);

  it('sticks no walker down the fields: from the centre, each Passage and each nook to the points by the slanted Walls, and back', () => {
    let walked = 0;
    for (const f of built) {
      const F = destinationFields(f.battle, f.field);
      f.plan.halls.forEach((h, k) => {
        if (h.shape !== 'cavern') return;
        const at = (x: number, z: number, y: number) => ({ x, z, s: floorNear(f.field.arena, x, z, y) });
        const starts = [at(h.cx, h.cz, h.y), ...nooks(h.outline!, 0.6).filter((_, i) => i % 5 === 0).map((p) => at(p.x, p.z, h.y))];
        for (const p of f.plan.passages) {
          if (p.a !== k && p.b !== k) continue;
          const q = p.pieces[p.a === k ? 0 : p.pieces.length - 1]!;
          starts.push(at((q.rect.x0 + q.rect.x1) / 2, (q.rect.z0 + q.rect.z1) / 2, (q.y0 + q.y1) / 2));
        }
        const near = floorPoints(f, h, 0.35).filter((p) => slanted(h.outline!).some(([a, b]) => segGap(a, b, p.x, p.z) < 0.6));
        const beyond = near.filter((p) => nodeIn(F, cellAt(F, p.x, p.z), p.s) < 0);
        for (const p of [...beyond.filter((_, i) => i % 7 === 0), ...near.filter((_, i) => i % 40 === 0)])
          for (const from of starts) {
            walked++;
            expect(arrives(f, F, from, p), `${h.id} (${p.x}, ${p.z}) from (${from.x}, ${from.z})`).toBe(true);
            expect(arrives(f, F, p, from), `${h.id} (${p.x}, ${p.z}) back to (${from.x}, ${from.z})`).toBe(true);
          }
      });
    }
    expect(walked).toBeGreaterThan(200);
  }, 300000);

  it('sticks no Fighter: the AI walks into every nook and to the middle of every slanted Wall, one after another', () => {
    for (const f of built) {
      for (const h of caverns(f.plan).slice(0, 2)) {
        const targets: NavTarget[] = [
          ...slanted(h.outline!).map(([a, b], n) => {
            const len = Math.hypot(b.x - a.x, b.z - a.z);
            return { label: `side ${n}`, x: (a.x + b.x) / 2 - ((b.z - a.z) / len) * 0.45, z: (a.z + b.z) / 2 + ((b.x - a.x) / len) * 0.45, y: h.y };
          }),
          ...nooks(h.outline!, 0.6).map((p, n) => ({ label: `nook ${n}`, ...p, y: h.y })),
        ];
        const legs = walkAll({ ...shipped, battle: f.battle }, f.field.arena, { x: h.cx, z: h.cz, y: h.y }, targets);
        expect(legs.map((l) => `${l.target.label}: ${l.outcome}`).sort()).toEqual(targets.map((t) => `${t.label}: arrived`).sort());
      }
    }
  }, 300000);

  it('sticks no Warband: a real one chases a Fighter from every nook to the farthest one and to the middle', () => {
    for (const [seed, floor] of [[1, 1], [2, 9]] as const) {
      // Seeds found before the skeleton. This distance is tighter than `chases`' own, and about 1 chase in 25 stops short of it on either skeleton, none stuck.
      const w = floorWalker(noSkeleton(forced), seed, floor);
      const halls = caverns(w.built.plan).slice(0, 2);
      expect(halls.length).toBeGreaterThan(0);
      for (const h of halls) {
        // The four deep ones, between a rock and the next side: each corner's own.
        const deep = nooks(h.outline!, 0.8).filter((p) => insetBy(h.outline!, p.x, p.z, 0.5)).map((p) => w.spot(p.x, p.z, h.y));
        expect(deep.length).toBeGreaterThanOrEqual(8);
        const centre = w.spot(h.cx, h.cz, h.y);
        for (const p of deep.filter((_, i) => i % 2 === 0)) {
          const far = deep.reduce((a, q) => (Math.hypot(q.x - p.x, q.z - p.z) > Math.hypot(a.x - p.x, a.z - p.z) ? q : a));
          expect(w.chases(p, far, w.t.delver.closeIn + 2.5), `${h.id} (${p.x}, ${p.z}) to (${far.x}, ${far.z})`).toBe(true);
          expect(w.chases(centre, p, w.t.delver.closeIn + 2.5), `${h.id} centre to (${p.x}, ${p.z})`).toBe(true);
        }
      }
    }
  }, 600000);

  it('passes the Map Editor\'s Warbands-reach and unreachable checks, and its text reads back', () => {
    for (const f of built) expect(checkMap(f.source, { ...shipped, battle: f.battle }).issues.filter((i) => i.kind === 'warbands' || i.kind === 'unreachable')).toEqual([]);
  }, 300000);

  it('is drawn by its 16 corners on the Floor Map, keeps every drop and revive inside its Walls, and hangs its sconces and heaps on them', () => {
    for (const f of built) {
      const { rects } = delverMapLayout(f.plan, Array.from({ length: 32 }, () => -1), [], -1, { gateOpen: true, restUsed: [], pickups: [] });
      expect(rects.flatMap((h) => (h.hall && h.outline ? [h.outline.length] : []))).toEqual(caverns(f.plan).map(() => 16));
      const flames = sconcesOf(f.plan, f.field.arena);
      const { heaps } = clutterOf(f.plan, f.field.arena, { fireRadius: 4, flames });
      for (const h of caverns(f.plan)) {
        const o = h.outline!;
        for (let x = h.rect.x0; x <= h.rect.x1; x += 1.5)
          for (let z = h.rect.z0; z <= h.rect.z1; z += 1.5) {
            for (const s of dropSpots(f.plan, f.field.arena, f.battle.levels, x, z, h.y, 6)) if (s.x > h.rect.x0 && s.x < h.rect.x1 && s.z > h.rect.z0 && s.z < h.rect.z1) expect(insetBy(o, s.x, s.z, DROP_MARGIN - 0.01)).toBe(true);
            const p = reviveFit(f.plan, h.cx, h.cz)({ x, z });
            expect(insetBy(o, p.x, p.z, REVIVE_MARGIN - 0.01)).toBe(true);
          }
        const inHere = (p: { x: number; y: number; z: number }) => p.x > h.rect.x0 && p.x < h.rect.x1 && p.z > h.rect.z0 && p.z < h.rect.z1 && Math.abs(p.y - h.y) < 7;
        const mine = flames.filter(inHere);
        expect(mine.length).toBeGreaterThan(0);
        for (const p of [...mine, ...heaps.filter(inHere)]) expect(insetBy(o, p.x, p.z, 0)).toBe(true);
      }
    }
  });
});

/** Shipped Floors (drawn rooms off, as every golden pin) that hold caverns (an Entrance's, a Rest's, a Treasure's, the Stairs', one with a lava pit and one with pillars among them), pinned at `DELVER_VERSION` 35. */
const PINS: readonly { seed: number; floor: number; caverns: number; hash: string; plan: string }[] = [
  { seed: 5, floor: 9, caverns: 2, hash: '7eba7f49', plan: '90da3727' },
  { seed: 8, floor: 8, caverns: 2, hash: 'bbb794b7', plan: 'ffea3c7a' },
  { seed: 10, floor: 7, caverns: 4, hash: '633517bd', plan: '558c423f' },
  { seed: 16, floor: 9, caverns: 1, hash: '3e411977', plan: '35ac825b' },
  { seed: 21, floor: 8, caverns: 2, hash: 'e23ab41b', plan: '1d965ecc' },
];

describe('golden Delver Floors with caverns (Stage 11c)', () => {
  const base = everyFloorRests(noRooms(shipped));
  const tuning: TuningData = { ...base, delver: { ...base.delver, floor: { ...base.delver.floor, shapes: shipped.delver.floor.shapes, galleries: shipped.delver.floor.galleries } } };
  for (const { seed, floor, caverns: count, hash, plan: planHash } of PINS)
    it(`seed ${seed}, Floor ${floor}: ${count} caverns, passes the judge, map hash ${hash} and plan hash ${planHash}`, () => {
      const a = delverFloor(tuning, seed, floor);
      expect(a.judgement).toEqual({ ok: true, reasons: [] });
      expect({ caverns: caverns(a.plan).length, hash: hashValue(mapFileText(a.map)), plan: hashValue(JSON.stringify(a.plan)), attempts: a.attempts }).toEqual({ caverns: count, hash, plan: planHash, attempts: 1 });
    });
});
