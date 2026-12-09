import { describe, expect, it } from 'vitest';
import { loadTuningData, type TuningData } from '../../tuning';
import { flatRooms } from './flat.testdata';
import { planFloor, type FloorPlan } from './plan';
import { floorTuningOf, isBossFloor, tierOf } from './troops';
import { emptyReveal, isRevealed, revealBits, revealPlace, withReveal } from './reveal';

/** The data as shipped (7a's Floors); the cases written before turning Passages run on `tuning`, Stage 6's lattice (`flatRooms`). */
const bundled = loadTuningData();
const tuning = flatRooms(bundled);
/**
 * The first attempt's plan of Floor `floor` of `seed` under `t`, without building the Floor (milliseconds, not a second): `revealPlace` reads
 * the plan alone. It is the built Floor's plan whenever that passes the judge first try, as nearly every Floor does.
 */
const planOf = (t: TuningData, seed: number, floor: number): FloorPlan =>
  planFloor(floorTuningOf(t.delver, floor), seed, floor, 0, isBossFloor(t.delver, floor), tierOf(t.delver, floor));

const plan = planOf(tuning, 4242, 1);

describe('the Reveal bitset', () => {
  it('has a bit per Hall and Passage, in ceil(bits / 32) zero words', () => {
    expect(revealBits(plan)).toBe(plan.halls.length + plan.passages.length);
    const r = emptyReveal(plan);
    expect(r).toHaveLength(Math.ceil(revealBits(plan) / 32));
    expect(r.every((w) => w === 0)).toBe(true);
    expect(isRevealed(r, 0)).toBe(false);
    expect(isRevealed(r, -1)).toBe(false);
  });

  it('sets a bit without touching the input, as an unsigned word, across word edges', () => {
    const r = emptyReveal(plan);
    for (const bit of [0, 31, 32, revealBits(plan) - 1]) {
      const w = withReveal(r, bit);
      expect(w).not.toBe(r);
      expect(r.every((x) => x === 0)).toBe(true);
      expect(isRevealed(w, bit)).toBe(true);
      expect(w.every((x) => Number.isInteger(x) && x >= 0 && x <= 0xffffffff)).toBe(true);
    }
    expect(withReveal(r, 31)[0]).toBe(0x80000000);
  });

  it('returns the same array when the bit is set already (or is -1), so nothing is allocated', () => {
    const w = withReveal(emptyReveal(plan), 3);
    expect(withReveal(w, 3)).toBe(w);
    expect(withReveal(w, -1)).toBe(w);
  });
});

describe('revealPlace', () => {
  it('finds the Hall whose rect holds the point, by its index', () => {
    plan.halls.forEach((h, i) => expect(revealPlace(plan, h.cx, h.cz)).toBe(i));
  });

  it('finds the Passage whose rect holds the point, after the Halls', () => {
    plan.passages.forEach((p, k) => {
      const x = (p.rect.x0 + p.rect.x1) / 2;
      const z = (p.rect.z0 + p.rect.z1) / 2;
      const bit = revealPlace(plan, x, z);
      // A Passage's rect may touch a Hall's; its middle is in the Passage unless the Hall covers it.
      expect([plan.halls.length + k, ...plan.halls.keys()]).toContain(bit);
    });
    const p = plan.passages[0]!;
    const mid = { x: (p.rect.x0 + p.rect.x1) / 2, z: (p.rect.z0 + p.rect.z1) / 2 };
    expect(plan.halls.some((h) => revealPlace(plan, mid.x, mid.z) === plan.halls.indexOf(h))).toBe(false);
    expect(revealPlace(plan, mid.x, mid.z)).toBe(plan.halls.length);
  });

  it('is -1 outside every rect', () => {
    expect(revealPlace(plan, 1e6, 1e6)).toBe(-1);
  });

  it('gives a seam to exactly one place: inclusive on x0 and z0, exclusive on x1 and z1', () => {
    const h = plan.halls[0]!;
    const { x0, x1, z0, z1 } = h.rect;
    const zm = (z0 + z1) / 2;
    expect(revealPlace(plan, x0, zm)).toBe(0);
    expect(revealPlace(plan, x1, zm)).not.toBe(0);
    const xm = (x0 + x1) / 2;
    expect(revealPlace(plan, xm, z0)).toBe(0);
    expect(revealPlace(plan, xm, z1)).not.toBe(0);
  });

  it('breaks a tie by the lower index (Halls before Passages)', () => {
    const twin = { halls: [plan.halls[0]!, plan.halls[0]!], passages: [] };
    expect(revealPlace(twin, plan.halls[0]!.cx, plan.halls[0]!.cz)).toBe(0);
    const hallAndPassage = { halls: [plan.halls[0]!], passages: [{ ...plan.passages[0]!, rect: plan.halls[0]!.rect }] };
    expect(revealPlace(hallAndPassage, plan.halls[0]!.cx, plan.halls[0]!.cz)).toBe(0);
  });
});

describe('revealPlace on turning Passages', () => {
  const t7 = bundled;
  const inBox = (r: { x0: number; x1: number; z0: number; z1: number }, x: number, z: number) => x >= r.x0 && x < r.x1 && z >= r.z0 && z < r.z1;
  const plans = Array.from({ length: 12 }, (_, i) => planOf(t7, i + 1, 1));

  it('reveals a Passage by a point in its corner piece', () => {
    let found = 0;
    for (const p of plans)
      p.passages.forEach((pass, k) => {
        if (pass.shape !== 'L' && pass.shape !== 'S') return;
        for (const piece of pass.pieces.filter((q) => q.corner)) {
          const x = (piece.rect.x0 + piece.rect.x1) / 2;
          const z = (piece.rect.z0 + piece.rect.z1) / 2;
          if (p.halls.some((h) => inBox(h.rect, x, z))) continue;
          const earlier = p.passages.findIndex((o) => o.pieces.some((q) => inBox(q.rect, x, z)));
          expect(revealPlace(p, x, z)).toBe(p.halls.length + earlier);
          if (earlier === k) found++;
        }
      });
    expect(found).toBeGreaterThan(0);
  });

  it('reveals nothing for a point in a turning Passage\'s bounding rect but in none of its pieces nor any Hall', () => {
    let found = 0;
    for (const p of plans)
      p.passages.forEach((pass) => {
        if (pass.shape === 'straight') return;
        const { x0, x1, z0, z1 } = pass.rect;
        for (let x = x0 + 0.5; x < x1; x += 1)
          for (let z = z0 + 0.5; z < z1; z += 1) {
            if (p.halls.some((h) => inBox(h.rect, x, z)) || p.passages.some((o) => o.pieces.some((q) => inBox(q.rect, x, z)))) continue;
            expect(revealPlace(p, x, z)).toBe(-1);
            found++;
          }
      });
    expect(found).toBeGreaterThan(0);
  });
});

describe('revealPlace on shaped Halls (Stage 7b)', () => {
  const shaped = bundled;
  const inBox = (r: { x0: number; x1: number; z0: number; z1: number }, x: number, z: number) => x >= r.x0 && x < r.x1 && z >= r.z0 && z < r.z1;
  const plans = Array.from({ length: 40 }, (_, i) => planOf(shaped, i + 1, 1 + (i % 3)));
  const halls = (shape: string) => plans.flatMap((p) => p.halls.map((h, i) => ({ p, h, i })).filter((e) => e.h.shape === shape));

  it('gives the Hall\'s bit for a point in each band of an L and of a ring', () => {
    for (const shape of ['L', 'ring']) {
      const found = halls(shape);
      expect(found.length).toBeGreaterThan(0);
      for (const { p, h, i } of found) {
        expect(h.rects.length).toBeGreaterThan(1);
        for (const r of h.rects) expect(revealPlace(p, (r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2)).toBe(i);
      }
    }
  });

  it('never gives a Hall\'s bit for a point in the middle of one of its solids', () => {
    let found = 0;
    for (const p of plans)
      p.halls.forEach((h, i) =>
        h.solids.forEach((q) => {
          const x = (q.x0 + q.x1) / 2;
          const z = (q.z0 + q.z1) / 2;
          const bit = revealPlace(p, x, z);
          expect(bit).not.toBe(i);
          // Another place holding the point is a Passage, or a Hall whose floor does.
          if (bit >= 0 && bit < p.halls.length) expect(p.halls[bit]!.rects.some((r) => inBox(r, x, z))).toBe(true);
          else expect(bit === -1 || bit >= p.halls.length).toBe(true);
          found++;
        }),
      );
    expect(found).toBeGreaterThan(0);
  });

  it('leaves a rect Hall as it was: its whole rect is its bit', () => {
    let found = 0;
    for (const p of plans)
      p.halls.forEach((h, i) => {
        // A Prisoner Hall's cage notches it (docs/plans/prisoner.md), so its rect is not whole.
        if (h.shape !== 'rect' || h.kind === 'Prisoner') return;
        expect(h.rects).toEqual([h.rect]);
        expect(revealPlace(p, h.rect.x0, h.rect.z0)).toBe(i);
        expect(revealPlace(p, h.cx, h.cz)).toBe(i);
        found++;
      });
    expect(found).toBeGreaterThan(0);
  });
});

describe('revealPlace on a Hall\'s floor parts (Stage 7c)', () => {
  const real = loadTuningData();
  it('gives the Hall for a point on a main tier, an outer tier, a pit\'s floor, its rim and a dais', () => {
    const seen = new Set<string>();
    const mid = (r: { x0: number; z0: number; x1: number; z1: number }) => ({ x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 });
    for (let seed = 1; seed <= 30; seed++) {
      for (const floor of [1, 2, 4, 5]) {
        const p = planOf(real, seed, floor);
        p.halls.forEach((h, i) => {
          const f = h.feature;
          if (!f) return;
          const parts: { name: string; x: number; z: number }[] = [];
          if (f.kind === 'split') f.tiers.forEach((q) => parts.push({ name: q.y === h.y ? 'main' : 'outer', ...mid(q.rect) }));
          else if (f.kind === 'pit') parts.push({ name: 'pit', ...mid(f.pit) }, { name: 'rim', ...mid(f.rims[0]!) });
          else if (f.kind === 'dais') parts.push({ name: 'dais', ...mid(f.rect) });
          for (const q of parts) {
            expect(revealPlace(p, q.x, q.z), `${q.name} of hall${i}`).toBe(i);
            seen.add(q.name);
          }
        });
      }
    }
    expect([...seen].sort()).toEqual(['dais', 'main', 'outer', 'pit', 'rim']);
  }, 120_000);
});
