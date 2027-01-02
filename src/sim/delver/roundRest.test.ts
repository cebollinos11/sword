/**
 * Free Brushes, Stage 8, the remainder (docs/plans/free-brushes.md): ring galleries, round pits with a curved step and round daises with a straight step. The plan's rules,
 * the Map Source and the compiled map they make, the Floors before with the keys off, and pins of shipped Floors that hold each.
 */
import { describe, expect, it } from 'vitest';
import { compileDraft, mapFileText } from '../../map/compile';
import { checkMap } from '../../mapEditor/checks';
import { loadTuningData, type TuningData } from '../../tuning';
import { hashValue } from '../hash';
import { JUMP_SHORTCUT_CAP, LEVEL_RISE } from './dims';
import { noThemes, everyFloorRests, noMirror, noRoundRest, noRooms, rarePits } from './flat.testdata';
import { delverFloor, judgeAttempt, onlyDais, onlyGallery, onlyPit, planFloor, type DelverDais, type DelverPit, type FloorPlan } from './index';
import { floorSource } from './source';
import { floorTuningOf } from './troops';

const shipped = noThemes(rarePits(loadTuningData()));
const plan = (t: TuningData, seed: number, floor: number): FloorPlan => planFloor(floorTuningOf(t.delver, floor), seed, floor, 0, floor % 3 === 0, Math.ceil(floor / 3));
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
const FLOORS = [1, 4, 7];

function rings() {
  const out: { plan: FloorPlan; hall: number }[] = [];
  for (const seed of SEEDS) for (const floor of FLOORS) {
    const p = plan(onlyGallery(shipped, 'ring'), seed, floor);
    p.halls.forEach((h, k) => h.gallery?.ring && out.push({ plan: p, hall: k }));
  }
  return out;
}
function pits() {
  const out: { plan: FloorPlan; hall: number; f: DelverPit }[] = [];
  for (const seed of SEEDS) for (const floor of FLOORS) {
    const p = plan(onlyPit(shipped, 'round'), seed, floor);
    p.halls.forEach((h, k) => h.feature?.kind === 'pit' && h.feature.round && out.push({ plan: p, hall: k, f: h.feature }));
  }
  return out;
}
function daises() {
  const out: { plan: FloorPlan; hall: number; f: DelverDais }[] = [];
  for (const seed of SEEDS) for (const floor of FLOORS) {
    const p = plan(onlyDais(shipped, 'roundStep'), seed, floor);
    p.halls.forEach((h, k) => h.feature?.kind === 'dais' && h.feature.shape === 'roundStep' && out.push({ plan: p, hall: k, f: h.feature }));
  }
  return out;
}

const convex = (o: readonly { x: number; z: number }[]): boolean =>
  o.every((a, i) => { const b = o[(i + 1) % o.length]!; const c = o[(i + 2) % o.length]!; return (b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x) > 0; });
const onStep = (o: readonly { x: number; z: number }[]): boolean => o.every((c) => Number.isInteger(c.x * 16) && Number.isInteger(c.z * 16));

describe('ring galleries, round pits and round daises with a straight step in the plan', () => {
  it('makes no pick with the keys off or at 0: a Floor is the one of DELVER_VERSION 30 byte for byte', () => {
    const off = noRoundRest(shipped);
    const f = shipped.delver.floor;
    const zero: TuningData = {
      ...shipped,
      delver: { ...shipped.delver, floor: { ...f, features: { ...f.features, pitRound: [0], daisFree: { ...f.features.daisFree!, stepPercent: [0] } }, galleries: { ...f.galleries, ringPercent: [0] } } },
    };
    for (const seed of SEEDS.slice(0, 6))
      for (const floor of [1, 3, 5, 9]) {
        const p = plan(off, seed, floor);
        expect(p.halls.some((h) => h.gallery?.ring || (h.feature?.kind === 'pit' && h.feature.round) || (h.feature?.kind === 'dais' && h.feature.shape === 'roundStep'))).toBe(false);
        expect(JSON.stringify(plan(zero, seed, floor))).toBe(JSON.stringify(p));
      }
  });

  it('ring: three fills a corner the Decks turn, convex, on the vertex step, in the Hall, a level up', () => {
    const found = rings();
    expect(found.length).toBeGreaterThan(0);
    for (const { plan: p, hall } of found) {
      const h = p.halls[hall]!;
      const g = h.gallery!;
      expect(g.ring!.length).toBe(3 * g.wrap!.walls.length);
      for (const o of g.ring!) expect(convex(o) && onStep(o) && o.every((c) => c.x >= h.rect.x0 && c.x <= h.rect.x1 && c.z >= h.rect.z0 && c.z <= h.rect.z1)).toBe(true);
      expect(g.y - h.y).toBe(LEVEL_RISE);
      expect(g.y - h.y).toBeLessThanOrEqual(JUMP_SHORTCUT_CAP);
    }
  });

  it('round pit: 2 m deep, a 16-gon wall, 16 corner fills, a half turn of 8 slices and a pier, no straight steps', () => {
    const found = pits();
    expect(found.length).toBeGreaterThan(0);
    for (const { f } of found) {
      const o = f.round!;
      expect(f.depth).toBe(2);
      expect(f.steps).toEqual([]);
      expect([o.outline.length, o.fills.length, o.left.length, o.right.length, o.pier.length, o.middle.length]).toEqual([16, 16, 9, 9, 4, 16]);
      for (const q of [o.outline, o.pier, ...o.fills]) expect(convex(q) && onStep(q)).toBe(true);
    }
  });

  it('round dais with a straight step: a half 16-gon cut flat, convex, on the vertex step, its step as the rect dais\'s', () => {
    const found = daises();
    expect(found.length).toBeGreaterThan(0);
    for (const { f } of found) {
      expect(f.outline!.length).toBe(8);
      expect(convex(f.outline!) && onStep(f.outline!)).toBe(true);
      expect(f.steps.length).toBe(1);
      expect(f.rings).toBeUndefined();
    }
  });

  it('passes the judge whatever the plain shapes pass', () => {
    for (const [seed, floor] of [[1, 1], [2, 4], [3, 5], [4, 2]] as const) {
      const pairs: [TuningData, TuningData][] = [
        [onlyGallery(shipped, 'straight'), onlyGallery(shipped, 'ring')],
        [onlyPit(shipped, 'rect'), onlyPit(shipped, 'round')],
        [onlyDais(shipped, 'rect'), onlyDais(shipped, 'roundStep')],
      ];
      for (const [a, b] of pairs) {
        const base = judgeAttempt(a, plan(a, seed, floor));
        expect(judgeAttempt(b, plan(b, seed, floor)).reasons.filter((r) => !base.reasons.includes(r))).toEqual([]);
      }
    }
  }, 120000);

  it('refuses a round pit that keeps straight steps or a ring fill in the centre square', () => {
    const { plan: p, hall, f } = pits()[0]!;
    const swap = (feature: DelverPit): FloorPlan => ({ ...p, halls: p.halls.map((x, k) => (k === hall ? { ...x, feature } : x)) });
    expect(judgeAttempt(onlyPit(shipped, 'round'), swap({ ...f, steps: [{ rect: f.pit, lo: 0, hi: 2, up: 'n' }] })).reasons.some((r) => /1 steps, 0 wanted/.test(r))).toBe(true);
    const rg = rings()[0]!;
    const h = rg.plan.halls[rg.hall]!;
    const g = h.gallery!;
    const centred = [{ x: h.cx, z: h.cz }, { x: h.cx + 1, z: h.cz }, { x: h.cx, z: h.cz + 1 }];
    const bad: FloorPlan = { ...rg.plan, halls: rg.plan.halls.map((x, k) => (k === rg.hall ? { ...x, gallery: { ...g, ring: [centred, ...g.ring!.slice(1)] } } : x)) };
    expect(judgeAttempt(onlyGallery(shipped, 'ring'), bad).reasons.some((r) => /ring0 is within 4 m of its centre/.test(r))).toBe(true);
  });
});

describe('ring galleries, round pits and round daises in the Map Source and the compiled map', () => {
  it('a round pit is its rims, fills, pier and a free Ramp of 8 slices with stairs, compiling with no warning of its own', () => {
    const { plan: p, hall, f } = pits()[0]!;
    const h = p.halls[hall]!;
    const s = floorSource(p, shipped.battle.field.size);
    expect(s.brushes.filter((b) => b.id.startsWith(`${h.id}-rimfill`)).length).toBe(16);
    expect(s.brushes.find((b) => b.id === `${h.id}-rimpier`)).toMatchObject({ kind: 'platform', top: f.rim });
    const ramp = s.brushes.find((b) => b.id === `${h.id}-step0`) as { left?: unknown[]; lo: number; hi: number } | undefined;
    expect(ramp?.left?.length).toBe(9);
    expect([ramp!.lo, ramp!.hi]).toEqual([h.y, f.rim]);
    const d = compileDraft(s, shipped.battle);
    expect(d.warnings.filter((w) => w.brush?.startsWith(`${h.id}-`))).toEqual([]);
    const slices = d.map.walk.filter((_, i) => d.surfaceBrush[i] === `${h.id}-step0`);
    expect(slices.length).toBe(16);
    expect(slices.every((w) => w.stairs)).toBe(true);
  });

  it('a ring gallery\'s fills are free Decks at its height, compiling with no warning of their own', () => {
    const { plan: p, hall } = rings()[0]!;
    const h = p.halls[hall]!;
    const s = floorSource(p, shipped.battle.field.size);
    const fills = s.brushes.filter((b) => /-ring\d+$/.test(b.id) && b.id.startsWith(`${h.id}-`));
    expect(fills.length).toBe(h.gallery!.ring!.length);
    expect(fills.every((b) => b.kind === 'deck' && b.y === h.gallery!.y)).toBe(true);
    const d = compileDraft(s, shipped.battle);
    expect(d.warnings.filter((w) => /-ring\d+$/.test(w.brush ?? ''))).toEqual([]);
  });

  it('puts no round pit\'s or round dais\'s Wall on a 2 m destination-field cell centre (checkMap)', () => {
    const at2 = { ...shipped, battle: { ...shipped.battle, crowd: { ...shipped.battle.crowd, flowCell: 2 } } };
    const free = (id: string) => /-(rimfill|rimpier|step0|dais|ring\d)/.test(id);
    const plans = [...pits(), ...daises(), ...rings()].map((x) => x.plan);
    for (const p of new Set(plans)) {
      const issues = checkMap(floorSource(p, shipped.battle.field.size), at2).issues.filter((i) => i.kind === 'centre' && i.brushes.some(free));
      expect(issues, `${p.seed}/${p.floor}`).toEqual([]);
    }
  }, 300000);
});

/** Shipped Floors (drawn rooms off, as every golden pin) that hold each shape, pinned at `DELVER_VERSION` 31 (Floor 5's map hash at 53: the last bit of one number, `detMath.ts`). */
const PINS: readonly { seed: number; floor: number; what: 'ring' | 'pit' | 'roundStep'; hash: string; plan: string }[] = [
  { seed: 3, floor: 6, what: 'pit', hash: '2e3797f5', plan: 'd42c8f32' },
  { seed: 2, floor: 4, what: 'ring', hash: 'd0592692', plan: '3bd8e61c' },
  { seed: 2, floor: 5, what: 'roundStep', hash: '3490e377', plan: 'ac804c27' },
  { seed: 2, floor: 7, what: 'ring', hash: '0111cb9e', plan: '89503c96' },
  { seed: 2, floor: 8, what: 'roundStep', hash: '801e4fa2', plan: '1f22809c' },
  { seed: 10, floor: 4, what: 'pit', hash: 'b300a608', plan: '2ae3bba6' },
];

describe('golden Delver Floors with ring galleries, round pits and round daises with a straight step', () => {
  const base = everyFloorRests(noRooms(noMirror(shipped)));
  const f = shipped.delver.floor;
  const tuning: TuningData = {
    ...base,
    delver: { ...base.delver, floor: { ...base.delver.floor, features: { ...base.delver.floor.features, daisFree: f.features.daisFree!, pitRound: f.features.pitRound! }, galleries: { ...base.delver.floor.galleries, spiralPercent: f.galleries.spiralPercent!, ringPercent: f.galleries.ringPercent! } } },
  };
  const holds = (p: FloorPlan, what: string) =>
    p.halls.some((h) => (what === 'ring' ? !!h.gallery?.ring : what === 'pit' ? h.feature?.kind === 'pit' && !!h.feature.round : h.feature?.kind === 'dais' && h.feature.shape === 'roundStep'));
  it('has a pin of each', () => expect(new Set(PINS.map((p) => p.what)).size).toBe(3));
  for (const { seed, floor, what, hash, plan: planHash } of PINS) {
    it(`seed ${seed}, Floor ${floor}: a ${what}, passes the judge, map hash ${hash} and plan hash ${planHash}`, () => {
      const a = delverFloor(tuning, seed, floor);
      expect(a.judgement).toEqual({ ok: true, reasons: [] });
      expect(holds(a.plan, what)).toBe(true);
      expect({ hash: hashValue(mapFileText(a.map)), plan: hashValue(JSON.stringify(a.plan)), attempts: a.attempts }).toEqual({ hash, plan: planHash, attempts: 1 });
    });
  }
});
