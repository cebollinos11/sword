import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { arenaOf, createInitialState, duelPlacements, fighterPose, IDLE_INTENT, step, TICK_SECONDS, withThrowable, type SimState, type Vec3 } from '../sim';
import { loadTuningData } from '../tuning';
import { CENTRE_OF_MASS, DaggerViews, deflectRandom, deflectVelocity, placeByCentre, embedAt, embedPosition, heldDagger, holdsDagger, SPIN_TURNS_PER_SECOND, spinAngle } from './daggerView';

const tuning = loadTuningData();

describe('a dagger in the hand', () => {
  const tick = (s: SimState, intent = {}): SimState => step(s, [{ ...IDLE_INTENT, ...intent }], tuning);

  it('shows from the first Tick of a Throw until it leaves the hand', () => {
    let s = createInitialState(tuning, 1);
    expect(holdsDagger(s.fighters[0]!)).toBe(false);
    s = tick(s, { throw: true });
    expect(holdsDagger(s.fighters[0]!)).toBe(true);
    while (s.daggers.length === 0) s = tick(s);
    expect(holdsDagger(s.fighters[0]!)).toBe(false);
  });

  it('is held by its point: the tip at the wrist, pointing down the forearm, the handle out past the fingers', () => {
    const pose = fighterPose(createInitialState(tuning, 1).fighters[0]!, tuning);
    const { leftHand: h, leftElbow: e } = pose.joints;
    const { origin, tip } = heldDagger(pose);
    const toElbow = { x: e.x - h.x, y: e.y - h.y, z: e.z - h.z };
    const len = Math.hypot(toElbow.x, toElbow.y, toElbow.z);
    expect(tip.x * toElbow.x + tip.y * toElbow.y + tip.z * toElbow.z).toBeCloseTo(len, 9);
    // The blade/handle join is beyond the hand, away from the elbow.
    expect(Math.hypot(origin.x - e.x, origin.y - e.y, origin.z - e.z)).toBeGreaterThan(len + 0.2);
  });
});

describe('a dagger in flight', () => {
  it('leaves the hand handle first and spins end over end at a steady rate', () => {
    expect(spinAngle(0)).toBeCloseTo(Math.PI, 9);
    const perSecond = Math.round(1 / TICK_SECONDS);
    expect(spinAngle(perSecond) - spinAngle(0)).toBeCloseTo(2 * Math.PI * SPIN_TURNS_PER_SECOND, 9);
    expect(spinAngle(3, 0.5)).toBeCloseTo((spinAngle(3) + spinAngle(4)) / 2, 9);
  });
});

describe('a Blocked Throwable flying off', () => {
  it('flies off the same way every time the same Block is drawn, and another Block differently', () => {
    const draw = (r: () => number) => Array.from({ length: 6 }, r);
    const once = draw(deflectRandom(120, 0, 1));
    expect(draw(deflectRandom(120, 0, 1))).toEqual(once);
    expect(draw(deflectRandom(121, 0, 1))).not.toEqual(once);
    for (const x of once) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });
});

describe('a spinning dagger', () => {
  it('turns about its centre of mass, which stays where it is put', () => {
    const centre = { x: 1, y: 2, z: 3 };
    for (const angle of [0, 1, 2.5, 4]) {
      const mesh = new THREE.Object3D();
      mesh.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), angle);
      placeByCentre(mesh, centre);
      const at = new THREE.Vector3(0, 0, CENTRE_OF_MASS).applyMatrix4((mesh.updateMatrix(), mesh.matrix));
      expect(at.distanceTo(new THREE.Vector3(centre.x, centre.y, centre.z))).toBeCloseTo(0, 9);
    }
  });
});

describe('a dagger embedded in a Fighter', () => {
  it('stays at the same spot on the body as the Fighter moves and turns', () => {
    const at = { position: { x: 2, z: 3 }, y: 0, facing: 0.7 };
    const point = { x: 2.1, y: 1.2, z: 3.25 };
    const embed = embedAt(1, point, at);
    const back = embedPosition(embed, at);
    expect(back.x).toBeCloseTo(point.x, 9);
    expect(back.y).toBeCloseTo(point.y, 9);
    expect(back.z).toBeCloseTo(point.z, 9);
    // Walk 1 m along x and turn a quarter circle: it keeps its distance from the feet and its height.
    const moved = embedPosition(embed, { position: { x: 3, z: 3 }, y: 0, facing: 0.7 + Math.PI / 2 });
    expect(Math.hypot(moved.x - 3, moved.z - 3)).toBeCloseTo(Math.hypot(point.x - 2, point.z - 3), 9);
    expect(moved.y).toBeCloseTo(1.2, 9);
  });
});

describe('the dagger views', () => {
  it('clear on a restart when only a later Fighter has held a dagger', () => {
    const start = createInitialState(tuning, 1, duelPlacements(3));
    const s = step(start, [IDLE_INTENT, { ...IDLE_INTENT, throw: true }], tuning);
    const views = new DaggerViews(new THREE.Scene());
    views.update(start, s, 1, 0, s.fighters.map((f) => fighterPose(f, tuning)));
    // Back to Tick 0, as a Restart does.
    expect(() => views.update(start, start, 1, 0, start.fighters.map((f) => fighterPose(f, tuning)))).not.toThrow();
  });
});

describe('a Blocked dagger', () => {
  it('flies off back the way it came and up, to either side', () => {
    const incoming = { x: 3, y: -0.5, z: 17 };
    const sides = new Set<number>();
    for (let k = 0; k < 50; k++) {
      let seed = k + 1;
      const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
      const v = deflectVelocity(incoming, random);
      expect(v.y).toBeGreaterThan(0);
      expect(v.x * incoming.x + v.z * incoming.z).toBeLessThan(0);
      sides.add(Math.sign(v.x * incoming.z - v.z * incoming.x));
    }
    expect(sides).toEqual(new Set([-1, 1]));
  });

  it('trails, tumbles away and lands with a clatter', () => {
    const start = createInitialState(tuning, 1, duelPlacements(3));
    const views = new DaggerViews(new THREE.Scene());
    const landed: Vec3[] = [];
    views.onClatter = (p) => landed.push(p);
    const point = { x: 0, y: 1.2, z: 0 };
    const blocked: SimState = { ...start, tick: 1, events: [{ type: 'DaggerBlocked', thrower: 0, defender: 1, point }] };
    const arena = arenaOf(tuning, start.arena);
    views.update(start, blocked, 1, 0, [], arena);
    for (let k = 0; k < 60 && landed.length === 0; k++) views.update(blocked, blocked, 1, 1 / 30, [], arena);
    expect(landed).toHaveLength(1);
    expect(landed[0]!.y).toBeLessThan(point.y);
  });
});

describe('a Grappling Hook', () => {
  const HOOK = 'Grappling Hook';
  const arena = arenaOf(tuning, createInitialState(tuning, 1).arena);
  /** Every state of a throw at a Fighter `dist` away, till well after it is over. */
  const states = (dist: number): SimState[] => {
    let s = createInitialState(tuning, 1, duelPlacements(dist));
    s = { ...s, fighters: s.fighters.map((f, i) => (i === 0 ? withThrowable(f, HOOK, tuning) : f)) };
    const out = [s];
    for (let n = 0; n < 200; n++) out.push((s = step(s, [{ ...IDLE_INTENT, throw: n === 0 }, IDLE_INTENT], tuning)));
    return out;
  };
  const draw = (all: SimState[]) => {
    const scene = new THREE.Scene();
    const views = new DaggerViews(scene);
    const lodged: string[] = [];
    views.onLodge = (_, look) => lodged.push(look);
    const shown = () => {
      let n = 0;
      scene.traverseVisible((o) => void ((o as THREE.InstancedMesh).isInstancedMesh && n++));
      return n;
    };
    const ropes = all.slice(1).map((s, k) => {
      views.update(all[k]!, s, 1, 1 / 60, s.fighters.map((f) => fighterPose(f, tuning)), arena, tuning);
      return shown();
    });
    return { ropes, lodged };
  };

  it('is drawn on its rope from the Wind-up till the victim is at the thrower\u2019s feet, and only then', () => {
    const all = states(7);
    const { ropes } = draw(all);
    all.slice(1).forEach((s, k) => expect(ropes[k], `Tick ${s.tick}`).toBe(s.fighters[0]!.action.kind === 'Throw' ? 1 : 0));
    expect(all.some((s) => s.fighters[1]!.hookedBy === 0)).toBe(true);
  });

  it('falls to the floor from the end of its rope, rather than vanishing', () => {
    // Its rope lost in mid-flight.
    const all = states(7);
    const k = all.findIndex((s) => s.daggers.length > 0) + 4;
    const lost: SimState = { ...all[k]!, tick: all[k]!.tick + 1, daggers: [], events: [] };
    const after = Array.from({ length: 120 }, (_, n) => ({ ...lost, tick: lost.tick + n }));
    expect(draw([...all.slice(0, k + 1), ...after]).lodged).toEqual(['hook']);
  });
});

describe('a Throwable that runs out of Ticks in mid-air', () => {
  const FUMA = 'Fuma Shuriken';
  const max = tuning.throwables[FUMA]!.maxTicks;
  const start = createInitialState(tuning, 1, duelPlacements(3));
  const arena = arenaOf(tuning, start.arena);
  const flight = (ticks: number) => ({ kind: FUMA, owner: 0, team: 0, thrownAt: 0, position: { x: 0, y: 1.5, z: 0 }, velocity: { x: 0, y: 0, z: 15 }, ticks });
  const run = (curr: SimState) => {
    const views = new DaggerViews(new THREE.Scene());
    const lodged: { point: Vec3; look: string }[] = [];
    views.onLodge = (point, look) => lodged.push({ point, look });
    const before: SimState = { ...start, tick: 10, daggers: [flight(max - 1)] };
    views.update(before, before, 1, 0, [], arena, tuning);
    views.update(before, curr, 1, 0, [], arena, tuning);
    for (let k = 0; k < 120 && lodged.length === 0; k++) views.update(curr, curr, 1, 1 / 30, [], arena, tuning);
    return lodged;
  };

  it('falls on and lodges in the floor ahead of where it ran out, rather than vanishing', () => {
    const lodged = run({ ...start, tick: 11, daggers: [], events: [] });
    expect(lodged).toHaveLength(1);
    expect(lodged[0]!.look).toBe('fuma');
    expect(lodged[0]!.point.z).toBeGreaterThan(0);
    expect(lodged[0]!.point.y).toBeLessThan(1.5);
  });

  it('does not when the Simulation stuck it or a Block stopped it (those draw themselves)', () => {
    const point = { x: 0, y: 1.5, z: 0.25 };
    expect(run({ ...start, tick: 11, daggers: [], events: [{ type: 'DaggerStuck', kind: FUMA, point, direction: { x: 0, y: 0, z: 1 } }] })).toEqual([]);
    expect(run({ ...start, tick: 11, daggers: [], events: [{ type: 'DaggerBlocked', kind: FUMA, thrower: 0, defender: 1, point }] })).toEqual([]);
  });
});
