import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { loadTuningData } from '../tuning';
import { CHASE, type CrowdState, type SimState } from '../sim';
import { arenaTuning, deployWarbands, floorArenaName, floorOf } from '../sim/delver';
import { flatFloors } from '../sim/delver/flat.testdata';
import { ViewCones } from './viewCones';

const tuning = flatFloors(loadTuningData());

/** Seed 1 Floor 1 with its Warbands deployed, as a state with no Fighters. */
function floor(edit: (c: CrowdState) => CrowdState = (c) => c): { duel: SimState; crowd: CrowdState } {
  const name = floorArenaName(1, 1);
  const built = floorOf(tuning, name)!;
  const crowd = edit(deployWarbands(arenaTuning(tuning, name), built.plan, built.field, 1, 1, 1));
  return { crowd, duel: { tick: 5, arena: name, rng: crowd.rng, fighters: [], daggers: [], duel: { status: 'Fighting' }, crowd, events: [] } };
}

const geometryOf = (cones: ViewCones) => (cones.root.children[0] as THREE.Mesh).geometry;

describe('view cones (dev view)', { timeout: 60_000 }, () => {
  it("draws each unaware Soldier's cone and sense disc, clipped at the Walls, and only a sense disc once its Warband chases", () => {
    const { duel, crowd } = floor();
    const rules = arenaTuning(tuning, duel.arena).delver;
    // Centred on the first Soldier: its Warband's Soldiers are drawn (all within range of it).
    const [cx, cz] = [crowd.x[0]!, crowd.z[0]!];
    const cones = new ViewCones();
    cones.update(duel, tuning, cx, cz);
    expect(cones.root.visible).toBe(true);
    const drawn = geometryOf(cones).drawRange.count / 3;
    const near = crowd.x.filter((x, i) => crowd.alive[i] && Math.hypot(x - cx, crowd.z[i]! - cz) <= 40).length;
    expect(near).toBeGreaterThan(0);
    // 24 cone and 16 disc triangles a Soldier, every Warband guarding or patrolling at the start.
    expect(drawn).toBe(Math.min(near, 48) * 40);
    // The first Soldier's cone (its first 24 triangles): no ray past `sight`, some stopped short by a Hall's wall.
    const pos = geometryOf(cones).getAttribute('position');
    const reach: number[] = [];
    for (let t = 0; t < 24; t++) {
      const o = t * 3;
      const [ox, oz] = [pos.getX(o), pos.getZ(o)];
      reach.push(Math.hypot(pos.getX(o + 2) - ox, pos.getZ(o + 2) - oz));
    }
    expect(Math.max(...reach)).toBeLessThanOrEqual(rules.sight + 1e-6);
    expect(Math.min(...reach)).toBeLessThan(rules.sight - 1);

    // Every Warband chasing: a sense disc each, no cone.
    const chasing = floor((c) => ({ ...c, warbands: { ...c.warbands!, mode: c.warbands!.mode.map(() => CHASE) } }));
    cones.update(chasing.duel, tuning, cx, cz);
    expect(geometryOf(cones).drawRange.count / 3).toBe(Math.min(near, 48) * 16);
    cones.hide();
    expect(cones.root.visible).toBe(false);
  });

  it('draws nothing where there are no Warbands', () => {
    const { duel } = floor();
    const cones = new ViewCones();
    cones.update({ ...duel, crowd: undefined }, tuning, 0, 0);
    expect(cones.root.visible).toBe(false);
  });
});
