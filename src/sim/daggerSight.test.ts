import { describe, expect, it } from 'vitest';
import { loadTuningData, type ArenaGeometry } from '../tuning';
import { createInitialState, IDLE_INTENT, sightTarget, step, throwTimings, throwVelocity, type DaggerStuckEvent, type Intent, type Sight, type SimState, type Vec3 } from './index';

const base = loadTuningData();
const WALL_Z = 6;
const corner = (x: number, z: number) => ({ x, y: 0, z });
const flat: ArenaGeometry = {
  name: 'sight',
  walk: [{ id: 'floor', points: [corner(-40, -40), corner(-40, 40), corner(40, 40), corner(40, -40)] }],
  walls: [{ id: 'wall', a: { x: -5, z: WALL_Z }, b: { x: 5, z: WALL_Z }, bottom: 0, top: 3 }],
  spawns: [],
};
const tuning = { ...base, arenas: { ...base.arenas, sight: flat } };
const fresh = (): SimState => createInitialState(tuning, 1, undefined, [], [], 'sight');
const tick = (s: SimState, intent: Partial<Intent> = {}): SimState => step(s, [{ ...IDLE_INTENT, ...intent }], tuning);
const releaseTicks = throwTimings(tuning, { weapon: Object.keys(tuning.weapons)[0]! }).windUpEnd + 1;

/** A camera over the Fighter's shoulder, behind and above it (as the third-person camera sits), looking at `target`. */
const EYE: Vec3 = { x: 0.2, y: 2.45, z: -1.85 };
function sightAt(target: Vec3, from: Vec3 = EYE): Sight {
  const d = { x: target.x - from.x, y: target.y - from.y, z: target.z - from.z };
  const n = Math.hypot(d.x, d.y, d.z);
  return { from, dir: { x: d.x / n, y: d.y / n, z: d.z / n } };
}

/** Throw with `sight` (sent on every Tick of the Throw), and fly the throwable out: where it stuck. */
function stuckAt(sight: Sight | ((tick: number) => Sight)): Vec3 {
  const at = typeof sight === 'function' ? sight : () => sight;
  let s = tick(fresh(), { throw: true, sight: at(0) });
  for (let i = 1; i <= releaseTicks; i++) s = tick(s, { sight: at(i) });
  for (let n = 0; s.daggers.length > 0; n++) {
    s = tick(s);
    const stuck = s.events.find((e): e is DaggerStuckEvent => e.type === 'DaggerStuck');
    if (stuck) return stuck.point;
    if (n > 1000) throw new Error('never stuck');
  }
  throw new Error('dagger ended unstuck');
}

describe('Throwing at the crosshair (Intent sight)', () => {
  it('lands where the sight meets a Wall, from an over-the-shoulder camera', () => {
    for (const target of [
      { x: 0, y: 1.2, z: WALL_Z },
      { x: 1.5, y: 0.5, z: WALL_Z },
      { x: -2, y: 2.5, z: WALL_Z },
    ]) {
      const p = stuckAt(sightAt(target));
      expect(Math.hypot(p.x - target.x, p.y - target.y, p.z - target.z)).toBeLessThan(0.1);
    }
  });

  it('lands where the sight meets the floor', () => {
    const target = { x: -1, y: 0, z: 4 };
    const p = stuckAt(sightAt(target));
    expect(Math.hypot(p.x - target.x, p.z - target.z)).toBeLessThan(0.15);
  });

  it('follows the sight until the throwable leaves the hand', () => {
    const late = { x: 2, y: 1, z: WALL_Z };
    const p = stuckAt((t) => sightAt(t < releaseTicks ? { x: -3, y: 2, z: WALL_Z } : late));
    expect(Math.hypot(p.x - late.x, p.y - late.y, p.z - late.z)).toBeLessThan(0.1);
  });

  it('stops at another Fighter in the way', () => {
    const s = createInitialState(tuning, 1, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0.5, z: 4 }, facing: Math.PI }], [], [0, 1], 'sight');
    const enemy = s.fighters[1]!;
    const chest = { x: enemy.position.x, y: enemy.y + 1.2, z: enemy.position.z };
    const from = { x: chest.x, y: chest.y, z: -3 };
    const t = sightTarget(sightAt(chest, from), 0, s.fighters, flat, tuning);
    expect(Math.hypot(t.x - enemy.position.x, t.z - enemy.position.z)).toBeLessThanOrEqual(tuning.fighter.radius + 0.11);
  });

  it('takes the lower arc, and flies at the target with the loft when it is out of reach', () => {
    const kind = tuning.dagger;
    const near = throwVelocity({ x: 0, y: 1, z: 0 }, { x: 0, y: 1, z: 5 }, kind);
    expect(Math.hypot(near.x, near.y, near.z)).toBeCloseTo(kind.speed, 6);
    expect(near.y).toBeGreaterThan(0);
    expect(Math.atan2(near.y, near.z)).toBeLessThan(Math.PI / 8);
    const far = throwVelocity({ x: 0, y: 1, z: 0 }, { x: 0, y: 1, z: 500 }, kind);
    expect(Math.atan2(far.y, far.z)).toBeCloseTo((kind.loft * Math.PI) / 180, 6);
  });
});
