/**
 * Free Brushes, Stage 8 (docs/plans/free-brushes.md): octagonal and stepped round daises, and a gallery's half-turn Ramp round a core. The plan's rules (outlines convex, on
 * the vertex step, inside the bounds every keep-away reads; the spiral clear of the lanes and the centre), the Map Source and the compiled map they make, and pins of
 * shipped Floors that hold each.
 */
import { describe, expect, it } from 'vitest';
import { compileDraft, mapFileText } from '../../map/compile';
import { checkMap } from '../../mapEditor/checks';
import { loadTuningData, type TuningData } from '../../tuning';
import { hashValue } from '../hash';
import { DAIS_RISE, DIAGONAL_PATH, JUMP_SHORTCUT_CAP } from './dims';
import { noThemedRooms, everyFloorRests, noMirror, noFreeVerticals, noRooms, noRoundRest, rarePits } from './flat.testdata';
import { delverFloor, judgeAttempt, onlyDais, onlyGallery, planFloor, type DaisShape, type DelverDais, type FloorPlan } from './index';
import { floorSource } from './source';
import { floorTuningOf } from './troops';

const shipped = noThemedRooms(rarePits(loadTuningData()));
const plan = (t: TuningData, seed: number, floor: number): FloorPlan => planFloor(floorTuningOf(t.delver, floor), seed, floor, 0, floor % 3 === 0, Math.ceil(floor / 3));
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const FLOORS = [1, 2, 4, 5, 7, 8];

/** Every free dais of `shape` over the seeds and Floors, every Hall with room forced to one. */
function daises(shape: DaisShape) {
  const out: { plan: FloorPlan; hall: number; f: DelverDais }[] = [];
  for (const seed of SEEDS)
    for (const floor of FLOORS.slice(0, 3)) {
      const p = plan(onlyDais(shipped, shape), seed, floor);
      p.halls.forEach((h, k) => h.feature?.kind === 'dais' && h.feature.shape === shape && out.push({ plan: p, hall: k, f: h.feature }));
    }
  return out;
}

/** Every spiral gallery over the seeds and Floors, every Hall with room forced to a gallery. */
function spirals() {
  const out: { plan: FloorPlan; hall: number }[] = [];
  for (const seed of SEEDS.slice(0, 6))
    for (const floor of FLOORS.slice(0, 3)) {
      const p = plan(onlyGallery(shipped, 'spiral'), seed, floor);
      p.halls.forEach((h, k) => h.gallery?.spiral && out.push({ plan: p, hall: k }));
    }
  return out;
}

const convexAnticlockwise = (o: readonly { x: number; z: number }[]): boolean =>
  o.every((a, i) => { const b = o[(i + 1) % o.length]!; const c = o[(i + 2) % o.length]!; return (b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x) > 0; });
const onStep = (o: readonly { x: number; z: number }[]): boolean => o.every((c) => Number.isInteger(c.x * 16) && Number.isInteger(c.z * 16));
const within = (o: readonly { x: number; z: number }[], r: { x0: number; z0: number; x1: number; z1: number }): boolean => o.every((c) => c.x >= r.x0 && c.x <= r.x1 && c.z >= r.z0 && c.z <= r.z1);

describe('free daises and spiral galleries in the plan', () => {
  it('makes no pick with the knobs off or at 0: a Floor is the one before byte for byte', () => {
    const off = noFreeVerticals(shipped);
    // The remainder of Stage 8 (its own keys) off, so only this Stage's first picks are at 0.
    const f = noRoundRest(shipped).delver.floor;
    const zero: TuningData = { ...shipped, delver: { ...shipped.delver, floor: { ...f, features: { ...f.features, daisFree: { percent: [0], roundPercent: 50 } }, galleries: { ...f.galleries, spiralPercent: [0] } } } };
    for (const seed of SEEDS.slice(0, 6))
      for (const floor of [1, 3, 5, 9]) {
        const p = plan(off, seed, floor);
        expect(p.halls.some((h) => (h.feature?.kind === 'dais' && (h.feature.shape || h.feature.outline || h.feature.rings)) || h.gallery?.spiral)).toBe(false);
        expect(JSON.stringify(plan(zero, seed, floor))).toBe(JSON.stringify(p));
        expect(JSON.stringify(plan(onlyDais(zero, 'rect'), seed, floor))).toBe(JSON.stringify(plan(onlyDais(off, 'rect'), seed, floor)));
      }
  });

  it('octagon: the rect dais with its inner corners cut, convex, on the vertex step, inside its rect, its step as the rect dais\'s', () => {
    const found = daises('octagon');
    expect(found.length).toBeGreaterThan(0);
    for (const { f } of found) {
      expect(f.outline!.length).toBe(6);
      expect(convexAnticlockwise(f.outline!) && onStep(f.outline!) && within(f.outline!, f.rect)).toBe(true);
      expect(f.steps.length).toBe(1);
      expect(f.rings).toBeUndefined();
    }
  });

  it('round: a half 12-gon top and three rings each a quarter of its rise lower, no step, every outline inside its rect', () => {
    const found = daises('round');
    expect(found.length).toBeGreaterThan(0);
    for (const { plan: p, hall, f } of found) {
      const y = p.halls[hall]!.y;
      expect(f.steps).toEqual([]);
      expect(f.rings!.map((r) => r.y)).toEqual([y + DAIS_RISE / 4, y + DAIS_RISE / 2, y + (3 * DAIS_RISE) / 4]);
      for (const o of [f.outline!, ...f.rings!.map((r) => r.outline)]) {
        expect(o.length).toBe(7);
        expect(convexAnticlockwise(o) && onStep(o) && within(o, f.rect)).toBe(true);
      }
      // The lowest ring's corners give the bounds.
      const outer = f.rings![0]!.outline;
      expect([Math.min(...outer.map((c) => c.x)), Math.min(...outer.map((c) => c.z)), Math.max(...outer.map((c) => c.x)), Math.max(...outer.map((c) => c.z))]).toEqual([f.rect.x0, f.rect.z0, f.rect.x1, f.rect.z1]);
    }
  });

  it('spiral: a half turn of 8 slices, 3 m wide, round a core on its inner corners, inside its bounds, clear of the centre square, the Deck no wrap', () => {
    const found = spirals();
    expect(found.length).toBeGreaterThan(0);
    for (const { plan: p, hall } of found) {
      const h = p.halls[hall]!;
      const g = h.gallery!;
      const s = g.spiral!;
      expect(g.wrap).toBeUndefined();
      expect([s.left.length, s.right.length, s.core.length]).toEqual([9, 9, 9]);
      expect(convexAnticlockwise(s.core) && onStep([...s.left, ...s.right, ...s.core]) && within([...s.left, ...s.right], g.ramp)).toBe(true);
      // Foot and head 3 m wide (the diagonal path's width), across a radial line.
      for (const k of [0, 8]) expect(Math.hypot(s.left[k]!.x - s.right[k]!.x, s.left[k]!.z - s.right[k]!.z)).toBeCloseTo(DIAGONAL_PATH, 1);
      // The head on the pier's front edge, the pier meeting the Deck's end, a level up.
      const head = [s.left[8]!, s.right[8]!];
      expect(head.every((c) => c.x >= s.pier.x0 && c.x <= s.pier.x1 && c.z >= s.pier.z0 && c.z <= s.pier.z1)).toBe(true);
      expect(s.pier.x1 === g.deck.x0 || s.pier.x0 === g.deck.x1 || s.pier.z1 === g.deck.z0 || s.pier.z0 === g.deck.z1).toBe(true);
      expect(g.y - h.y).toBeLessThanOrEqual(JUMP_SHORTCUT_CAP);
    }
  });

  it('passes the judge whatever the rect dais and straight Ramp pass', () => {
    for (const [seed, floor] of [[1, 1], [2, 4], [3, 5], [4, 2]] as const) {
      for (const shape of ['octagon', 'round'] as const) {
        const base = judgeAttempt(onlyDais(shipped, 'rect'), plan(onlyDais(shipped, 'rect'), seed, floor));
        const t = onlyDais(shipped, shape);
        expect(judgeAttempt(t, plan(t, seed, floor)).reasons.filter((r) => !base.reasons.includes(r))).toEqual([]);
      }
      const base = judgeAttempt(onlyGallery(shipped, 'straight'), plan(onlyGallery(shipped, 'straight'), seed, floor));
      const t = onlyGallery(shipped, 'spiral');
      expect(judgeAttempt(t, plan(t, seed, floor)).reasons.filter((r) => !base.reasons.includes(r))).toEqual([]);
    }
  }, 120000);

  it('refuses a dais outline that is not convex, a round dais without its rings, and a spiral in the centre square', () => {
    const { plan: p, hall, f } = daises('round')[0]!;
    const t = onlyDais(shipped, 'round');
    const swap = (feature: DelverDais): FloorPlan => ({ ...p, halls: p.halls.map((x, k) => (k === hall ? { ...x, feature } : x)) });
    const o = f.outline!;
    const dented = [o[0]!, o[1]!, { x: (o[1]!.x + o[3]!.x) / 2, z: (o[1]!.z + o[3]!.z) / 2 }, ...o.slice(3)];
    const dentedPlan = swap({ ...f, outline: dented.map((c, n) => (n === 2 ? { x: c.x + (o[2]!.x - c.x) * -0.5, z: c.z + (o[2]!.z - c.z) * -0.5 } : c)) });
    expect(judgeAttempt(t, dentedPlan).reasons.some((r) => /outline is not convex/.test(r))).toBe(true);
    expect(judgeAttempt(t, swap({ ...f, rings: f.rings!.slice(1) })).reasons.some((r) => /has 2 rings/.test(r))).toBe(true);
    const sp = spirals()[0]!;
    const h = sp.plan.halls[sp.hall]!;
    const g = h.gallery!;
    const centred: FloorPlan = { ...sp.plan, halls: sp.plan.halls.map((x, k) => (k === sp.hall ? { ...x, gallery: { ...g, ramp: { x0: h.cx - 1, z0: h.cz - 1, x1: h.cx + 1, z1: h.cz + 1 } } } : x)) };
    expect(judgeAttempt(onlyGallery(shipped, 'spiral'), centred).reasons.some((r) => /spiral is within 4 m of its centre/.test(r))).toBe(true);
  });
});

describe('free daises and spiral galleries in the Map Source and the compiled map', () => {
  it('a round dais is its rings and its top, walked up with no Wall; an octagonal one stands its faces', () => {
    for (const shape of ['round', 'octagon'] as const) {
      const { plan: p, hall, f } = daises(shape)[0]!;
      const h = p.halls[hall]!;
      const s = floorSource(p, shipped.battle.field.size);
      const ids = s.brushes.filter((b) => b.id.startsWith(`${h.id}-dais`)).map((b) => b.id);
      expect(ids).toEqual(shape === 'round' ? [`${h.id}-dais-ring0`, `${h.id}-dais-ring1`, `${h.id}-dais-ring2`, `${h.id}-dais`] : [`${h.id}-dais`]);
      const d = compileDraft(s, shipped.battle);
      const daisWalls = d.map.walls.filter((w) => w.id.startsWith(`WALL_${h.id}-dais`));
      if (shape === 'round') expect(daisWalls).toEqual([]);
      else expect(daisWalls.length).toBeGreaterThan(0);
      // The top is floor at the dais's height at its middle along the wall, 3 m in.
      const tops = d.map.walk.filter((_, i) => d.surfaceBrush[i] === `${h.id}-dais`);
      expect(tops.length).toBeGreaterThan(0);
      expect(tops.every((w) => w.points.every((q) => Math.abs(q.y - f.y) < 1e-9))).toBe(true);
    }
  });

  it('a spiral gallery is its core at the Deck\'s height and a free Ramp of 8 slices with stairs, and compiles with no warning of its own', () => {
    const { plan: p, hall } = spirals()[0]!;
    const h = p.halls[hall]!;
    const s = floorSource(p, shipped.battle.field.size);
    const ramp = s.brushes.find((b) => b.id === `${h.id}-ramp`) as { left?: unknown[]; lo: number; hi: number } | undefined;
    expect(ramp?.left?.length).toBe(9);
    expect([ramp!.lo, ramp!.hi]).toEqual([h.y, h.gallery!.y]);
    expect(s.brushes.find((b) => b.id === `${h.id}-core`)).toMatchObject({ kind: 'platform', top: h.gallery!.y });
    expect(s.brushes.find((b) => b.id === `${h.id}-pier`)).toMatchObject({ kind: 'platform', top: h.gallery!.y, rect: h.gallery!.spiral!.pier });
    const d = compileDraft(s, shipped.battle);
    expect(d.warnings.filter((w) => w.brush === `${h.id}-ramp` || w.brush === `${h.id}-core`)).toEqual([]);
    const slices = d.map.walk.filter((_, i) => d.surfaceBrush[i] === `${h.id}-ramp`);
    expect(slices.length).toBe(16);
    expect(slices.every((w) => w.stairs)).toBe(true);
  });

  it('puts no free dais\'s or spiral\'s Wall on a 2 m destination-field cell centre (checkMap)', () => {
    const at2 = { ...shipped, battle: { ...shipped.battle, crowd: { ...shipped.battle.crowd, flowCell: 2 } } };
    const free = (id: string) => /-(dais|core|pier|ramp)/.test(id);
    const plans = [...daises('round'), ...daises('octagon'), ...spirals()].map((x) => x.plan);
    expect(plans.length).toBeGreaterThan(10);
    for (const p of new Set(plans)) {
      const issues = checkMap(floorSource(p, shipped.battle.field.size), at2).issues.filter((i) => i.kind === 'centre' && i.brushes.some(free));
      expect(issues, `${p.seed}/${p.floor}`).toEqual([]);
    }
  }, 300000);
});

/** Shipped Floors (drawn rooms off, as every golden pin) that hold a free dais or a spiral gallery, pinned at `DELVER_VERSION` 30 (the spirals' plans re-pinned at 31: a spiral's Deck holds no post). */
const STAGE8_PINS: readonly { seed: number; floor: number; what: 'octagon' | 'round' | 'spiral'; hash: string; plan: string }[] = [
  { seed: 1, floor: 4, what: 'spiral', hash: '150dbc38', plan: 'aefe88e8' },
  { seed: 1, floor: 7, what: 'spiral', hash: '708401d2', plan: 'b5acb895' },
  { seed: 1, floor: 8, what: 'round', hash: '32eb345b', plan: '426beb13' },
  { seed: 2, floor: 2, what: 'octagon', hash: '7769d21a', plan: 'ba15c1c4' },
  { seed: 2, floor: 5, what: 'round', hash: 'de3008fa', plan: '521a0701' },
  { seed: 2, floor: 7, what: 'octagon', hash: '2790c75d', plan: '928d2bfd' },
];

describe('golden Delver Floors with free daises and spiral galleries (Stage 8)', () => {
  const base = everyFloorRests(noRooms(noMirror(shipped)));
  const f = shipped.delver.floor;
  const tuning: TuningData = { ...base, delver: { ...base.delver, floor: { ...base.delver.floor, features: { ...base.delver.floor.features, daisFree: { percent: f.features.daisFree!.percent, roundPercent: f.features.daisFree!.roundPercent } }, galleries: { ...base.delver.floor.galleries, spiralPercent: f.galleries.spiralPercent! } } } };
  const holds = (p: FloorPlan, what: string) => p.halls.some((h) => (what === 'spiral' ? !!h.gallery?.spiral : h.feature?.kind === 'dais' && h.feature.shape === what));
  for (const { seed, floor, what, hash, plan: planHash } of STAGE8_PINS) {
    it(`seed ${seed}, Floor ${floor}: a ${what}, passes the judge, map hash ${hash} and plan hash ${planHash}`, () => {
      const a = delverFloor(tuning, seed, floor);
      expect(mapFileText(delverFloor(tuning, seed, floor).map)).toBe(mapFileText(a.map));
      expect(a.judgement).toEqual({ ok: true, reasons: [] });
      expect(holds(a.plan, what)).toBe(true);
      expect({ hash: hashValue(mapFileText(a.map)), plan: hashValue(JSON.stringify(a.plan)), attempts: a.attempts }).toEqual({ hash, plan: planHash, attempts: 1 });
    });
  }
});
