/** The Prisoner Hall in the Floor generator (docs/plans/prisoner.md, Stage 1). */
import { describe, expect, it } from 'vitest';
import { loadTuningData, type TuningData } from '../../tuning';
import { CAGE_DEEP, CAGE_EXIT, CAGE_WIDE, onlyPrisoner, planFloor, type FloorPlan } from './plan';
import { solidId } from './source';
import { judgePlan } from './judge';
import { delverFloor } from './generate';
import { floorTuningOf, isBossFloor, tierOf } from './troops';

const shipped = loadTuningData();
const forced = onlyPrisoner(shipped);

/** Floor `floor` of `seed`'s first layout attempt under `tuning`, as `delverFloor` plans it. */
const planOf = (tuning: TuningData, seed: number, floor: number): FloorPlan =>
  planFloor(floorTuningOf(tuning.delver, floor), seed, floor, 0, isBossFloor(tuning.delver, floor), tierOf(tuning.delver, floor));

const SEEDS = Array.from({ length: 40 }, (_, k) => k + 1);
const FLOORS = [1, 2, 3, 4, 5, 6, 7, 8, 9];

describe('the Prisoner Hall (docs/plans/prisoner.md)', () => {
  it('ships on (Stage 5): about one Floor in three that may hold one does, on each tier, and none on Floor 1, a Boss Floor or the Mirror Hall\'s', { timeout: 60_000 }, () => {
    // [80, 40, 33]: a rolled Floor gets its Hall about 44 %, 76 % and 99 % of the time on tiers 1, 2 and 3 (Floor 2 often has no free Hall off the main path).
    expect(shipped.delver.floor.prisoners.percent).toEqual([80, 40, 33]);
    const by = new Map<number, { eligible: number; held: number }>();
    for (const seed of Array.from({ length: 120 }, (_, k) => k + 1))
      for (const floor of FLOORS) {
        const plan = planOf(shipped, seed, floor);
        const held = plan.halls.some((h) => h.kind === 'Prisoner');
        if (floor === 1 || isBossFloor(shipped.delver, floor) || shipped.delver.floor.mirror!.floors.includes(floor)) {
          expect(held).toBe(false);
          continue;
        }
        const n = by.get(tierOf(shipped.delver, floor)) ?? { eligible: 0, held: 0 };
        by.set(tierOf(shipped.delver, floor), { eligible: n.eligible + 1, held: n.held + (held ? 1 : 0) });
      }
    for (const [tier, { eligible, held }] of by) {
      expect(held / eligible, `tier ${tier}`).toBeGreaterThan(0.2);
      expect(held / eligible, `tier ${tier}`).toBeLessThan(0.46);
    }
  });

  it('is never on the first Floor or a Boss Floor, and is on most of the others when rolled', () => {
    let eligible = 0;
    let held = 0;
    for (const seed of SEEDS)
      for (const floor of FLOORS) {
        const plan = planOf(forced, seed, floor);
        const n = plan.halls.filter((h) => h.kind === 'Prisoner').length;
        expect(n).toBeLessThanOrEqual(1);
        expect(plan.markers.prisoners?.length ?? 0).toBe(n);
        if (floor === 1 || isBossFloor(forced.delver, floor)) {
          expect(n).toBe(0);
          continue;
        }
        eligible++;
        held += n;
      }
    // About 75 % (84 % before the drawn rooms were placed by count, which take some of the Halls it could have); the rest have no free Hall off the main path.
    expect(held / eligible).toBeGreaterThan(0.7);
  });

  it('stands off the main path, its cage its one solid against a wall no Passage leaves by, its exit in front of the door and its post at the centre', () => {
    for (const seed of SEEDS)
      for (const floor of [2, 4, 5, 7, 8]) {
        const plan = planOf(forced, seed, floor);
        expect(judgePlan(floorTuningOf(forced.delver, floor), plan).filter((r) => r.startsWith('prisoners') || r.startsWith('shapes'))).toEqual([]);
        for (const pr of plan.markers.prisoners ?? []) {
          const h = plan.halls[pr.hall]!;
          expect(h.kind).toBe('Prisoner');
          expect(plan.mainPath).not.toContain(pr.hall);
          expect(h.solids).toEqual([pr.cage]);
          expect(h.pillars).toEqual([]);
          expect(h.gallery ?? h.feature ?? h.lava).toBeUndefined();
          expect(h.doors[pr.wall]).toBeUndefined();
          const c = pr.cage;
          const along = pr.wall === 'n' || pr.wall === 's' ? c.x1 - c.x0 : c.z1 - c.z0;
          const deep = pr.wall === 'n' || pr.wall === 's' ? c.z1 - c.z0 : c.x1 - c.x0;
          expect([along, deep]).toEqual([CAGE_WIDE, CAGE_DEEP]);
          const r = h.rect;
          expect(pr.wall === 'n' ? c.z1 : pr.wall === 's' ? c.z0 : pr.wall === 'e' ? c.x1 : c.x0).toBe(pr.wall === 'n' ? r.z1 : pr.wall === 's' ? r.z0 : pr.wall === 'e' ? r.x1 : r.x0);
          const face = pr.wall === 'n' ? c.z0 - pr.exit.z : pr.wall === 's' ? pr.exit.z - c.z1 : pr.wall === 'e' ? c.x0 - pr.exit.x : pr.exit.x - c.x1;
          expect(face).toBe(CAGE_EXIT);
          expect(pr.post).toEqual({ hall: pr.hall, x: h.cx, y: h.y, z: h.cz });
          expect(pr.exit.y).toBe(h.y);
        }
      }
  });

  it('is the same plan every time', () => {
    expect(planOf(forced, 7, 5)).toEqual(planOf(forced, 7, 5));
  });

  it('builds: the judge passes the Floors, and the cage is a Block to the Hall ceiling', () => {
    let seen = 0;
    for (const seed of [1, 3, 6])
      for (const floor of [5, 8]) {
        const f = delverFloor(forced, seed, floor);
        expect(f.judgement.reasons).toEqual([]);
        for (const pr of f.plan.markers.prisoners ?? []) {
          const h = f.plan.halls[pr.hall]!;
          const block = f.source.brushes.find((b) => b.id === solidId(h, 0));
          expect(block).toMatchObject({ kind: 'block', rect: pr.cage, top: h.top });
          seen++;
        }
      }
    expect(seen).toBeGreaterThan(3);
  });

  it('is refused by the judge when out of place', () => {
    let plan: FloorPlan | null = null;
    for (const seed of SEEDS) {
      const p = planOf(forced, seed, 5);
      if (p.markers.prisoners) {
        plan = p;
        break;
      }
    }
    const t = floorTuningOf(forced.delver, 5);
    const ok = plan!;
    const pr = ok.markers.prisoners![0]!;
    const rule = (p: FloorPlan) => judgePlan(t, p).filter((r) => r.startsWith('prisoners'));
    expect(rule(ok)).toEqual([]);
    expect(rule({ ...ok, floor: 1 })).toEqual(['prisoners: a Prisoner Hall on the first Floor']);
    expect(rule({ ...ok, mainPath: [...ok.mainPath, pr.hall] })).toEqual([`prisoners: ${ok.halls[pr.hall]!.id} is on the main path`]);
    expect(rule({ ...ok, markers: { ...ok.markers, prisoners: [] } })).toEqual(['prisoners: the cage markers do not match the Prisoner Halls']);
    expect(rule({ ...ok, markers: { ...ok.markers, prisoners: [{ ...pr, exit: { ...pr.exit, x: (pr.cage.x0 + pr.cage.x1) / 2, z: (pr.cage.z0 + pr.cage.z1) / 2 } }] } })).toEqual([
      `prisoners: ${ok.halls[pr.hall]!.id}'s exit is within 1 m of its cage`,
    ]);
  });
});
