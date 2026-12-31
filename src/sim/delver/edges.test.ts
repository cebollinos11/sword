import { describe, expect, it } from 'vitest';
import { loadTuningData, type TuningData } from '../../tuning';
import { createInitialState, IDLE_INTENT, step } from '../index';
import { deadly, groundBelow, surfaceHeight } from '../ground';
import { probeEdges } from '../levels';
import { navMesh } from '../nav';
import { DEEP_TIER, LAVA_CENTRE, LAVA_DEPTH, LEVEL_RISE, STEP_WIDTH } from './dims';
import { noEdges } from './flat.testdata';
import { apartBy } from './geometry';
import { judgeAttempt } from './judge';
import { planFloor, type DelverHall, type FloorPlan } from './plan';
import { floorTuningOf } from './troops';
import { arenaTuning, floorArenaName, floorOf } from './world';

/** Edges come to the fight (docs/plans/delver-feature-audit.md, item 2). */
const shipped = loadTuningData();
const edges = shipped.delver.floor.edges!;
const deepAll: TuningData = { ...shipped, delver: { ...shipped.delver, floor: { ...shipped.delver.floor, edges: { ...edges, deepSplit: [100] } } } };
const planOf = (t: TuningData, seed: number, floor: number): FloorPlan => planFloor(floorTuningOf(t.delver, floor), seed, floor, 0, false, Math.ceil(floor / 3));
const SEEDS = Array.from({ length: 40 }, (_, k) => k + 1);
const plans = (t: TuningData, floor: number) => SEEDS.map((s) => planOf(t, s, floor));

/** How far (m) the lava nearest Hall `h`'s centre keeps from it, along the axis it is further off on. */
const nearest = (h: DelverHall): number => Math.min(...h.lava!.rects.map((q) => Math.max(q.x0 - h.cx, h.cx - q.x1, q.z0 - h.cz, h.cz - q.z1)));
const rolled = (p: FloorPlan): DelverHall[] => p.halls.filter((h) => h.lava && h.lava.kind !== 'room' && h.lava.kind !== 'cross');

describe('lava near the fight', () => {
  const on = plans(shipped, 8);
  const off = plans(noEdges(shipped), 8);
  const mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length;

  it('comes to `dry` of a Fight or an Empty Hall\'s centre, and to LAVA_CENTRE of any other', () => {
    const near = on.flatMap(rolled);
    const open = near.filter((h) => h.kind === 'Fight' || h.kind === 'Empty');
    const shut = near.filter((h) => h.kind !== 'Fight' && h.kind !== 'Empty');
    expect(Math.min(...open.map(nearest))).toBeGreaterThanOrEqual(edges.dry);
    expect(open.some((h) => nearest(h) < LAVA_CENTRE)).toBe(true);
    expect(shut.length).toBeGreaterThan(0);
    for (const h of shut) expect(nearest(h)).toBeGreaterThanOrEqual(LAVA_CENTRE);
    expect(Math.min(...off.flatMap(rolled).map(nearest))).toBeGreaterThanOrEqual(LAVA_CENTRE);
    expect(mean(open.map(nearest))).toBeLessThan(mean(off.flatMap(rolled).map(nearest)) - 1);
  });

  it('lies `lavaDepth` under the floor everywhere, a drawn room\'s and a Lava Bridge\'s too', () => {
    for (const [list, depth] of [[on, edges.lavaDepth], [off, LAVA_DEPTH]] as const) {
      const halls = list.flatMap((p) => p.halls).filter((h) => h.lava);
      expect(new Set(halls.map((h) => h.lava!.kind))).toEqual(new Set(['pit', 'river', 'trough', 'cross', 'room']));
      for (const h of halls) expect(h.lava!.y).toBe(h.y - depth);
      for (const h of halls) if (h.feature?.kind === 'room') for (const b of h.feature.brushes) if (b.kind === 'hazard') expect(b.y).toBe(h.y - depth);
    }
  });
});

describe('a deep split', () => {
  // Twice the seeds: only about 1 of these Floors in 8 holds one.
  const halls = Array.from({ length: 80 }, (_, k) => planOf(deepAll, k + 1, 8)).flatMap((p) => p.halls).filter((h) => h.feature?.kind === 'split');
  const deep = halls.flatMap((h) => (h.feature?.kind === 'split' && h.feature.landings ? [{ h, f: h.feature }] : []));

  it('drops 4 m, down stairs that turn a corner clear of the tier\'s middle', () => {
    expect(deep.length).toBeGreaterThan(5);
    expect(deep.length).toBeLessThan(halls.length);
    for (const { h, f } of deep) {
      const outer = f.tiers.filter((t) => t.level !== h.level);
      expect(f.steps).toHaveLength(2 * outer.length);
      expect(f.landings).toHaveLength(outer.length);
      outer.forEach((t, n) => {
        expect(h.y - t.y).toBe(2 * LEVEL_RISE);
        const [long, wide] = f.axis === 'x' ? [t.rect.x1 - t.rect.x0, t.rect.z1 - t.rect.z0] : [t.rect.z1 - t.rect.z0, t.rect.x1 - t.rect.x0];
        expect(long).toBeGreaterThanOrEqual(DEEP_TIER);
        const mid = (f.axis === 'x' ? t.rect.z0 + t.rect.z1 : t.rect.x0 + t.rect.x1) / 2;
        for (const s of f.steps.slice(2 * n, 2 * n + 2)) {
          expect([s.hi - s.lo, s.rect.x1 - s.rect.x0, s.rect.z1 - s.rect.z0]).toEqual([LEVEL_RISE, STEP_WIDTH, STEP_WIDTH]);
          expect(apartBy(s.rect, t.rect, 0)).toBe(false);
          expect(f.axis === 'x' ? Math.min(Math.abs(s.rect.z0 - mid), Math.abs(s.rect.z1 - mid)) : Math.min(Math.abs(s.rect.x0 - mid), Math.abs(s.rect.x1 - mid))).toBeGreaterThanOrEqual(wide / 2 - 2 * STEP_WIDTH);
        }
      });
    }
  });

  it('is walked: the judge passes Floors that hold one', () => {
    const with4 = SEEDS.map((s) => planOf(deepAll, s, 8)).filter((p) => p.halls.some((h) => h.feature?.kind === 'split' && h.feature.landings)).slice(0, 3);
    expect(with4).toHaveLength(3);
    for (const p of with4) expect(judgeAttempt(deepAll, p).reasons.filter((r) => /split|tier|step|landing|features/.test(r))).toEqual([]);
  });
});

describe('lava 1.5 m down', () => {
  const name = floorArenaName(1, 8);
  const built = floorOf(shipped, name)!;
  const t = arenaTuning(shipped, name);
  const arena = built.field.arena;

  it('no Soldier steps or drops onto, though it lies within `levels.drop`', () => {
    const lv = built.battle.levels;
    const onto = (rule: typeof lv): number => {
      let n = 0;
      probeEdges(arena, rule, true, (from, to) => void (n += deadly(arena.walk[to]!) && !deadly(arena.walk[from]!) ? 1 : 0), () => {});
      return n;
    };
    expect(edges.lavaDepth).toBeLessThan(lv.drop);
    expect(lv.offDeadly).toBe(true);
    expect(onto(lv)).toBe(0);
    const { offDeadly: _, ...plain } = lv;
    expect(onto(plain)).toBeGreaterThan(0);
    expect(shipped.battle.levels.offDeadly).toBeUndefined();
  });

  it('no Link of the navmesh leads onto', () => {
    for (const l of navMesh(arena, t).links) expect(deadly(arena.walk[l.to]!)).toBeNull();
  });

  it('kills whoever walks off into it, jumping and steering back all the way', () => {
    const lava = built.plan.halls.filter((h) => h.lava && h.lava.kind !== 'cross' && h.lava.rects.some((q) => q.x1 - q.x0 >= 2 && q.z1 - q.z0 >= 2));
    let died = 0;
    for (const h of lava) {
      const q = h.lava!.rects[0]!;
      const at = { x: (q.x0 + q.x1) / 2, z: (q.z0 + q.z1) / 2 };
      const g = groundBelow(arena, at.x, at.z, h.y);
      if (!g || !arena.walk[g.surface]!.lava) continue;
      expect(surfaceHeight(arena, g.surface, at.x, at.z)).toBe(h.y - edges.lavaDepth);
      // From the floor beside it on each side that has some: it walks in, and once it falls it jumps and steers back all the way.
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const from = { x: at.x - dx * ((q.x1 - q.x0) / 2 + 1.2), z: at.z - dz * ((q.z1 - q.z0) / 2 + 1.2) };
        const floor = groundBelow(arena, from.x, from.z, h.y + 0.1);
        if (!floor || Math.abs(floor.y - h.y) > 0.01) continue;
        let s = createInitialState(t, 1, [{ position: from, facing: 0, y: h.y }], [], [], name);
        for (let k = 0; k < 200 && !s.fighters[0]!.death; k++) {
          const falls = s.fighters[0]!.y < h.y - 0.05;
          s = step(s, [{ ...IDLE_INTENT, move: falls ? { x: -dx, z: -dz } : { x: dx, z: dz }, jump: falls && k % 2 === 0, jumpHeld: falls }], t);
        }
        expect(s.fighters[0]!.death?.cause).toBe('Lava');
        died++;
      }
    }
    expect(died).toBeGreaterThan(0);
  });
});
