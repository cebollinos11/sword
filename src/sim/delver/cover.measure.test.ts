import { it } from 'vitest';
import { loadTuningData, type TuningData } from '../../tuning';
import type { DelverPillarsTuning } from '../../tuning/delver';
import { inSight } from '../destinations';
import { surfaceHeight, surfacesAt } from '../ground';
import { inView } from '../warband';
import { buildFloor } from './build';
import { planFloor, type FloorPlan } from './plan';
import { floorTuningOf } from './troops';

/**
 * Free Brushes, Stage 6 (docs/plans/free-brushes.md): what angled cover and free pillars do for stealth. For each Fight Hall with a guard post, the
 * share of its floor (a 1 m grid of points on a Walk Surface at the Hall's height, within `sight` of the post) a guard at the post does not see:
 *  - **shadow**: hidden by Walls alone (`inSight` at both bodies' heights: a pillar's faces, a cover piece, a Hall's notch);
 *  - **cone**: outside the view cone or in shadow, the mean over 8 facings (the guard wanders and turns, so no one facing is the right one).
 * Each pillar mode is forced on every Hall that may take pillars (the same Halls in every mode: those pillared in all of them); `none` is those Halls bare.
 * Then the shipped Tuning against the same with the Stage 6 knobs off, over every post Hall. Plans are attempt 0, built with no judge.
 * Skipped in the normal suite:
 *   MEASURE_FREE=1 npx vitest run src/sim/delver/cover.measure.test.ts --silent=false
 */
const base = loadTuningData();
const SEEDS = Array.from({ length: 20 }, (_, k) => k + 1);
const FLOORS = [1, 2, 4, 5, 7, 8];

const withPillars = (t: TuningData, pillars: DelverPillarsTuning): TuningData => ({ ...t, delver: { ...t.delver, floor: { ...t.delver.floor, pillars } } });
const forced = (mode: 'none' | 'square' | 'octagon' | 'diamond' | 'cover'): TuningData => {
  const p = base.delver.floor.pillars;
  return withPillars(base, {
    ...p,
    percent: mode === 'none' ? 0 : 100,
    shapes: { square: [mode === 'square' || mode === 'cover' ? 1 : 0], octagon: [mode === 'octagon' ? 1 : 0], diamond: [mode === 'diamond' ? 1 : 0] },
    cover: { percent: [mode === 'cover' ? 100 : 0], highPercent: p.cover?.highPercent ?? 40 },
  });
};
const noStage6 = (t: TuningData): TuningData => {
  const { shapes: _, cover: __, ...p } = t.delver.floor.pillars;
  return withPillars(t, p);
};

function plans(t: TuningData, floor: number, seed: number): FloorPlan {
  return planFloor(floorTuningOf(t.delver, floor), seed, floor, 0, floor % 3 === 0, Math.ceil(floor / 3));
}

/** Per post Hall `h` of the plan built with `t`: [shadow share, cone share, points]. */
function hidden(t: TuningData, plan: FloorPlan, only: (h: number) => boolean): Map<number, [number, number, number]> {
  const built = buildFloor(t, plan);
  const arena = built.field.arena;
  const rules = t.delver;
  const out = new Map<number, [number, number, number]>();
  for (const post of plan.markers.posts) {
    const h = plan.halls[post.hall]!;
    if (h.kind !== 'Fight' || !only(post.hall)) continue;
    let pts = 0;
    let shadow = 0;
    let cone = 0;
    for (let x = Math.ceil(h.rect.x0) + 0.5; x < h.rect.x1; x += 1)
      for (let z = Math.ceil(h.rect.z0) + 0.5; z < h.rect.z1; z += 1) {
        if ((x - post.x) ** 2 + (z - post.z) ** 2 > rules.sight ** 2) continue;
        const on = surfacesAt(arena, x, z).some((s) => !arena.walk[s]!.roof && !arena.walk[s]!.lava && !arena.walk[s]!.abyss && Math.abs(surfaceHeight(arena, s, x, z) - h.y) < 0.01);
        if (!on) continue;
        pts++;
        const seen = inSight(built.fields, post.x, post.z, x, z, 0, post.y, h.y);
        if (!seen) shadow++;
        let unseen = 0;
        for (let k = 0; k < 8; k++) if (!seen || !inView({ ...rules, sense: 0 }, post.x, post.z, (k * Math.PI) / 4, x, z, true)) unseen++;
        cone += unseen / 8;
      }
    if (pts > 0) out.set(post.hall, [shadow / pts, cone / pts, pts]);
  }
  return out;
}

const pct = (v: number) => `${(100 * v).toFixed(1)}%`;

it.skipIf(!process.env.MEASURE_FREE)('measure what cover and free pillars hide', () => {
  const modes = ['none', 'square', 'octagon', 'diamond', 'cover'] as const;
  const sums = Object.fromEntries(modes.map((m) => [m, { shadow: 0, cone: 0, halls: 0 }]));
  for (const seed of SEEDS)
    for (const floor of FLOORS) {
      const byMode = modes.map((m) => ({ m, t: forced(m), plan: plans(forced(m), floor, seed) }));
      // The Halls pillared in every forced mode.
      const pillared = (h: number) => byMode.every(({ m, plan }) => m === 'none' || plan.halls[h]!.pillars.length > 0);
      for (const { m, t, plan } of byMode)
        for (const [, [s, c]] of hidden(t, plan, pillared)) {
          sums[m]!.shadow += s;
          sums[m]!.cone += c;
          sums[m]!.halls++;
        }
    }
  console.log(`Forced, ${SEEDS.length} seeds x Floors ${FLOORS.join(',')}: the Fight Halls with a post pillared in every mode`);
  console.log('| Mode | Halls | Shadow (Walls) | Unseen (cone, 8 facings) |');
  console.log('|---|---|---|---|');
  for (const m of modes) console.log(`| ${m} | ${sums[m]!.halls} | ${pct(sums[m]!.shadow / sums[m]!.halls)} | ${pct(sums[m]!.cone / sums[m]!.halls)} |`);

  console.log(`\nShipped against Stage 6 off, the same seeds and Floors, every Fight Hall with a post (per tier)`);
  console.log('| Tier | Halls | Shadow before | Shadow after | Unseen before | Unseen after | Free Halls (octagon, diamond, cover) |');
  console.log('|---|---|---|---|---|---|---|');
  for (const tier of [1, 2, 3]) {
    let [s0, s1, c0, c1, n] = [0, 0, 0, 0, 0];
    let [oc, di, co] = [0, 0, 0];
    for (const seed of SEEDS)
      for (const floor of [3 * tier - 2, 3 * tier - 1]) {
        const before = plans(noStage6(base), floor, seed);
        const after = plans(base, floor, seed);
        const all = () => true;
        const hb = hidden(noStage6(base), before, all);
        const ha = hidden(base, after, all);
        for (const [h, [s, c]] of hb) {
          const a = ha.get(h);
          if (!a) continue;
          [s0, c0, s1, c1, n] = [s0 + s, c0 + c, s1 + a[0], c1 + a[1], n + 1];
        }
        for (const h of after.halls) {
          if (h.pillarShape === 'octagon') oc++;
          if (h.pillarShape === 'diamond') di++;
          if (h.cover) co++;
        }
      }
    console.log(`| ${tier} | ${n} | ${pct(s0 / n)} | ${pct(s1 / n)} | ${pct(c0 / n)} | ${pct(c1 / n)} | ${oc}, ${di}, ${co} |`);
  }
}, 3_600_000);
