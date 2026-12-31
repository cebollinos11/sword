/**
 * Free Brushes, Stage 7 (docs/plans/free-brushes.md): octagonal and round lava pits, rivers that bend or cross on the diagonal, and troughs with rounded inner ends. The plan's
 * rules (each piece's outline is convex and has its rect as bounds, the keep-aways read the box), the Map Source they make, the compiled lava, and pins of shipped Floors that
 * hold each shape.
 */
import { describe, expect, it } from 'vitest';
import { compileDraft, mapFileText } from '../../map/compile';
import { loadTuningData, type TuningData } from '../../tuning';
import { hashValue } from '../hash';
import { DIAGONAL_PATH, RIVER_BEND } from './dims';
import { noThemes, everyFloorRests, noFreeLava, noRooms, rarePits } from './flat.testdata';
import { delverFloor, judgeAttempt, lavaShapesOf, onlyLava, planFloor, type FloorPlan, type LavaShape } from './index';
import { floorSource, holeId, lavaId } from './source';
import { floorTuningOf } from './troops';

const shipped = noThemes(rarePits(loadTuningData()));
const plan = (t: TuningData, seed: number, floor: number): FloorPlan => planFloor(floorTuningOf(t.delver, floor), seed, floor, 0, floor % 3 === 0, Math.ceil(floor / 3));
const CASES = [[1, 1], [2, 4], [3, 5], [4, 7], [5, 8], [6, 1], [7, 4], [8, 7], [9, 5], [10, 8], [11, 7], [12, 5]] as const;
const SHAPES: readonly LavaShape[] = ['octagon', 'round', 'bend', 'diagonal', 'curved'];
const KIND = { octagon: 'pit', round: 'pit', bend: 'river', diagonal: 'river', curved: 'trough' } as const;

/** Every free piece of every Hall of every case in mode `shape`. */
function pieces(shape: LavaShape) {
  const out: { plan: FloorPlan; hall: number; n: number }[] = [];
  for (const [seed, floor] of CASES) {
    const p = plan(onlyLava(shipped, shape), seed, floor);
    p.halls.forEach((h, k) => h.lava?.shape === shape && h.lava.outlines!.forEach((o, n) => o.length > 0 && out.push({ plan: p, hall: k, n })));
  }
  return out;
}

describe('free lava in the plan', () => {
  it('makes no pick with the knob off or at 0: a Floor is the one before byte for byte', () => {
    const off = noFreeLava(shipped);
    for (const [seed, floor] of CASES) {
      const p = plan(off, seed, floor);
      expect(p.halls.some((h) => h.lava?.shape || h.lava?.outlines || h.lava?.slants)).toBe(false);
      const zero = plan({ ...shipped, delver: { ...shipped.delver, floor: { ...shipped.delver.floor, lava: { ...shipped.delver.floor.lava, free: { percent: [0], roundPercent: 50, diagonalPercent: 50 } } } } }, seed, floor);
      expect(JSON.stringify(zero)).toBe(JSON.stringify(p));
      expect(JSON.stringify(plan(onlyLava(shipped, 'rect'), seed, floor))).toBe(JSON.stringify(plan(onlyLava(off, 'rect'), seed, floor)));
    }
  });

  for (const shape of SHAPES)
    it(`${shape}: lays its pieces inside their rects, convex, on the vertex step, in the kind that takes the shape`, () => {
      const found = pieces(shape);
      expect(found.length).toBeGreaterThan(0);
      for (const { plan: p, hall, n } of found) {
        const h = p.halls[hall]!;
        const lava = h.lava!;
        expect(lava.kind).toBe(KIND[shape]);
        const o = lava.outlines![n]!;
        const q = lava.rects[n]!;
        expect([Math.min(...o.map((c) => c.x)), Math.min(...o.map((c) => c.z)), Math.max(...o.map((c) => c.x)), Math.max(...o.map((c) => c.z))]).toEqual([q.x0, q.z0, q.x1, q.z1]);
        expect(o.every((c) => Number.isInteger(c.x * 16) && Number.isInteger(c.z * 16))).toBe(true);
        const signs = o.map((a, i) => { const b = o[(i + 1) % o.length]!; const c = o[(i + 2) % o.length]!; return Math.sign((b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x)); }).filter((v) => v !== 0);
        expect(new Set(signs).size).toBe(1);
        // Anticlockwise (x east, z north), as a Brush's outline is wound.
        expect(signs[0]).toBe(1);
        expect(o.length).toBeLessThanOrEqual(shape === 'round' ? 12 : 8);
        expect(lavaShapesOf(h)[n]).toEqual(o);
      }
    });

  it('keeps a bending river\'s shift RIVER_BEND away from the centre and a diagonal one\'s bridges at least DIAGONAL_PATH across', () => {
    let bent = 0;
    for (const { plan: p, hall } of pieces('bend')) {
      const lava = p.halls[hall]!.lava!;
      const d = lava.walls[0]!;
      const [lo, hi] = d === 'n' || d === 's' ? [Math.min(...lava.rects.map((q) => q.z0)), Math.max(...lava.rects.map((q) => q.z1))] : [Math.min(...lava.rects.map((q) => q.x0)), Math.max(...lava.rects.map((q) => q.x1))];
      const widest = Math.max(...lava.rects.map((q) => (d === 'n' || d === 's' ? q.z1 - q.z0 : q.x1 - q.x0)));
      expect(hi - lo).toBeLessThanOrEqual(widest + RIVER_BEND);
      bent++;
    }
    expect(bent).toBeGreaterThan(0);
    let slanted = 0;
    for (const { plan: p, hall } of pieces('diagonal')) {
      const lava = p.halls[hall]!.lava!;
      lava.slants!.forEach((s, n) => {
        if (s === 0) return;
        slanted++;
        const q = lava.bridges[n]!;
        const [g, w] = (lava.walls[0] === 'n' || lava.walls[0] === 's' ? [q.x1 - q.x0, q.z1 - q.z0] : [q.z1 - q.z0, q.x1 - q.x0]);
        expect((g - Math.abs(s)) ** 2 * w ** 2).toBeGreaterThanOrEqual(DIAGONAL_PATH ** 2 * (w ** 2 + s ** 2));
      });
    }
    expect(slanted).toBeGreaterThan(0);
  });

  it('passes the judge whatever the rect lava passes', () => {
    for (const shape of SHAPES)
      for (const [seed, floor] of CASES.slice(0, 3)) {
        const t = onlyLava(shipped, shape);
        const base = judgeAttempt(onlyLava(shipped, 'rect'), plan(onlyLava(shipped, 'rect'), seed, floor));
        expect(judgeAttempt(t, plan(t, seed, floor)).reasons.filter((r) => !base.reasons.includes(r))).toEqual([]);
      }
  }, 120000);

  it('refuses a free piece that is not convex, a slant under the diagonal path width, and a shape on the wrong kind', () => {
    const t = onlyLava(shipped, 'octagon');
    const found = pieces('octagon')[0]!;
    const h = found.plan.halls[found.hall]!;
    const bad = (lava: NonNullable<typeof h.lava>): FloorPlan => ({ ...found.plan, halls: found.plan.halls.map((x, k) => (k === found.hall ? { ...x, lava } : x)) });
    const o = h.lava!.outlines![0]!;
    const dented = [...o.slice(0, 2), { x: (o[0]!.x + o[3]!.x) / 2, z: (o[0]!.z + o[3]!.z) / 2 }, ...o.slice(3)];
    expect(judgeAttempt(t, bad({ ...h.lava!, outlines: [dented] })).reasons.some((r) => /outline is not convex/.test(r))).toBe(true);
    expect(judgeAttempt(t, bad({ ...h.lava!, shape: 'bend' })).reasons.some((r) => /is shaped bend/.test(r))).toBe(true);
    const dia = pieces('diagonal')[0]!;
    const dh = dia.plan.halls[dia.hall]!;
    const dl = dh.lava!;
    const k = dl.slants!.findIndex((s) => s !== 0);
    const steep = dl.slants!.map((s, n) => (n === k ? s * 3 : s));
    const worse: FloorPlan = { ...dia.plan, halls: dia.plan.halls.map((x, i) => (i === dia.hall ? { ...x, lava: { ...dl, slants: steep } } : x)) };
    expect(judgeAttempt(onlyLava(shipped, 'diagonal'), worse).reasons.some((r) => /on its diagonal|is .* m wide/.test(r))).toBe(true);
  });
});

describe('free lava in the Map Source and the compiled map', () => {
  for (const shape of SHAPES)
    it(`${shape}: a Hole and a lava Hazard on each outline, and the lava is there at each piece's corners' mean`, () => {
      const found = pieces(shape)[0]!;
      const h = found.plan.halls[found.hall]!;
      const s = floorSource(found.plan, shipped.battle.field.size);
      const o = h.lava!.outlines![found.n]!;
      for (const id of [holeId(h, found.n), lavaId(h, found.n)]) {
        const b = s.brushes.find((x) => x.id === id) as { outline?: unknown; rect: unknown } | undefined;
        expect(b?.outline).toBeDefined();
        expect(b!.rect).toEqual(h.lava!.rects[found.n]);
      }
      const d = compileDraft(s, shipped.battle);
      expect(d.warnings.filter((w) => w.brush === lavaId(h, found.n) || w.brush === holeId(h, found.n))).toEqual([]);
      const pool = d.map.walk.filter((w, i) => w.lava && d.surfaceBrush[i] === lavaId(h, found.n));
      expect(pool.length).toBeGreaterThan(0);
      const [mx, mz] = [o.reduce((a, c) => a + c.x, 0) / o.length, o.reduce((a, c) => a + c.z, 0) / o.length];
      const inside = (pts: readonly { x: number; z: number }[]) => pts.every((a, i) => { const b = pts[(i + 1) % pts.length]!; return (b.x - a.x) * (mz - a.z) - (b.z - a.z) * (mx - a.x) >= -1e-9; });
      expect(pool.some((w) => inside(w.points))).toBe(true);
    });
});

/** Shipped Floors (drawn rooms off, as every golden pin) that hold a free lava shape, pinned at `DELVER_VERSION` 29. */
const STAGE7_PINS: readonly { seed: number; floor: number; shape: LavaShape; hash: string; plan: string }[] = [
  { seed: 11, floor: 7, shape: 'octagon', hash: 'c5c4a89a', plan: '1befe0a0' },
  { seed: 3, floor: 7, shape: 'round', hash: '677073b9', plan: '3be62602' },
  { seed: 2, floor: 7, shape: 'bend', hash: 'aafc3e0a', plan: 'f2a1ac6d' },
  { seed: 10, floor: 8, shape: 'diagonal', hash: 'fe708005', plan: '1016678e' },
  { seed: 1, floor: 7, shape: 'curved', hash: '5832a62d', plan: 'd6aa5089' },
];

describe('golden Delver Floors with free lava (Stage 7)', () => {
  const base = everyFloorRests(noRooms(shipped));
  const tuning: TuningData = { ...base, delver: { ...base.delver, floor: { ...base.delver.floor, lava: shipped.delver.floor.lava } } };
  for (const { seed, floor, shape, hash, plan: planHash } of STAGE7_PINS) {
    it(`seed ${seed}, Floor ${floor}: a ${shape} lava Hall, passes the judge, map hash ${hash} and plan hash ${planHash}`, () => {
      const a = delverFloor(tuning, seed, floor);
      expect(mapFileText(delverFloor(tuning, seed, floor).map)).toBe(mapFileText(a.map));
      expect(a.judgement).toEqual({ ok: true, reasons: [] });
      expect(a.plan.halls.some((h) => h.lava?.shape === shape)).toBe(true);
      expect({ hash: hashValue(mapFileText(a.map)), plan: hashValue(JSON.stringify(a.plan)), attempts: a.attempts }).toEqual({ hash, plan: planHash, attempts: 1 });
    });
  }
});
