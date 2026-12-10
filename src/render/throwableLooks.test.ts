import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createInitialState, fighterPose, IDLE_INTENT, step, TICK_SECONDS, withThrowable, type Intent, type SimState, type Vec3 } from '../sim';
import { loadTuningData, throwableTuning } from '../tuning';
import { DaggerViews } from './daggerView';
import { aimDirection, bodyFrame, FUMA_BANK_SETTLE_SECONDS, FUMA_HELD_BANK, fumaFlightBank, fumaFlightNormal, FUMA_REACH, fumaTilt, SPEAR_EMBED_DEPTH, spearEmbed, spearInBody, FUMA_TURNS_PER_SECOND, fromFrame, fumaSpin, heldFuma, heldSpear, orientFuma, SPEAR_TIP, STUCK_DEPTH, stuckCentre, toFrame } from './throwableLooks';

/** The Throwing Spear's and the Fuma Shuriken's looks (docs/plans/throwables.md, Stage 2). */

const tuning = loadTuningData();
const SPEAR = 'Throwing Spear';
const FUMA = 'Fuma Shuriken';
const close = (a: Vec3, b: Vec3, digits = 9) => {
  expect(a.x).toBeCloseTo(b.x, digits);
  expect(a.y).toBeCloseTo(b.y, digits);
  expect(a.z).toBeCloseTo(b.z, digits);
};
const local = (mesh: THREE.Object3D, x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyQuaternion(mesh.quaternion);

describe('the Throwables’ looks in the Tuning Data', () => {
  it('draws each kind its own way', () => {
    expect(throwableTuning(tuning).look).toBe('dagger');
    expect(throwableTuning(tuning, SPEAR).look).toBe('spear');
    expect(throwableTuning(tuning, FUMA).look).toBe('fuma');
  });
});

describe('a Spear in the hand', () => {
  it('is gripped at its centre in the left hand and points where the Fighter aims, a little up', () => {
    const pose = fighterPose(createInitialState(tuning, 1).fighters[0]!, tuning);
    const { centre, tip } = heldSpear(pose, 0.4, -0.1);
    close(centre, pose.joints.leftHand);
    const aim = aimDirection(0.4, -0.1);
    const along = tip.x * aim.x + tip.y * aim.y + tip.z * aim.z;
    expect(along).toBeGreaterThan(0.99);
    expect(tip.y).toBeGreaterThan(aim.y);
  });
});

describe('a Fuma in the hand', () => {
  it('lies level, gripped by its ring in the hand (where it leaves from), a blade back toward the body', () => {
    const pose = fighterPose(createInitialState(tuning, 1).fighters[0]!, tuning);
    const { leftHand: h, chest: c } = pose.joints;
    const { centre, toward } = heldFuma(pose);
    close(centre, h);
    expect(toward.y).toBe(0);
    expect(Math.hypot(toward.x, toward.z)).toBeCloseTo(1, 9);
    const back = { x: c.x - h.x, z: c.z - h.z };
    expect(back.x * toward.x + back.z * toward.z).toBeGreaterThan(0);
  });
});

describe('a Fuma in flight', () => {
  it('spins flat at a steady rate', () => {
    expect(fumaSpin(0)).toBe(0);
    expect(fumaSpin(Math.round(1 / TICK_SECONDS))).toBeCloseTo(2 * Math.PI * FUMA_TURNS_PER_SECOND, 9);
    expect(fumaSpin(3, 0.5)).toBeCloseTo((fumaSpin(3) + fumaSpin(4)) / 2, 9);
  });

  it('lies level in level flight, a blade leading, and tips its leading blade down as it comes down', () => {
    const mesh = new THREE.Object3D();
    orientFuma(mesh, { x: 3, y: 0, z: 4 }, 0);
    close(local(mesh, 0, 1, 0), { x: 0, y: 1, z: 0 });
    close(local(mesh, 0, 0, 1), { x: 0.6, y: 0, z: 0.8 });
    orientFuma(mesh, { x: 0, y: -1, z: 1 }, 0);
    expect(local(mesh, 0, 0, 1).y).toBeCloseTo(-Math.SQRT1_2, 9);
    // Spinning turns it about its own ring: its plane stays put.
    orientFuma(mesh, { x: 3, y: 0, z: 4 }, 1.3);
    close(local(mesh, 0, 1, 0), { x: 0, y: 1, z: 0 });
  });
});

describe('a stuck Spear or Fuma', () => {
  it('has its leading point driven into the surface along its flight', () => {
    const point = { x: 1, y: 0, z: 2 };
    const down = { x: 0, y: -0.6, z: 0.8 };
    const c = stuckCentre('spear', point, down);
    const tip = { x: c.x + down.x * SPEAR_TIP, y: c.y + down.y * SPEAR_TIP, z: c.z + down.z * SPEAR_TIP };
    expect(Math.hypot(tip.x - point.x, tip.y - point.y, tip.z - point.z)).toBeCloseTo(STUCK_DEPTH.spear, 9);
    expect(tip.y).toBeLessThan(point.y);
    const f = stuckCentre('fuma', point, { x: 1, y: 0, z: 0 });
    expect(point.x - f.x).toBeCloseTo(FUMA_REACH - STUCK_DEPTH.fuma, 9);
  });
});

describe('a body frame', () => {
  it('faces where the Fighter faces, and gives back the points and ways put in it', () => {
    const pose = fighterPose(createInitialState(tuning, 1).fighters[0]!, tuning);
    const frame = bodyFrame(pose);
    // The Fighter faces +z.
    expect(frame.forward.z).toBeGreaterThan(0.9);
    expect(frame.up.y).toBeGreaterThan(0.9);
    const p = { x: 0.3, y: 1.2, z: -0.4 };
    close(fromFrame(frame, toFrame(frame, p)), p);
    const d = { x: 0.6, y: 0, z: 0.8 };
    close(fromFrame(frame, toFrame(frame, d, true), true), d);
  });
});

describe('a Spear in a body', () => {
  it('sinks its tip in past where it went in, along its flight, and moves with the body', () => {
    const pose = fighterPose(createInitialState(tuning, 1).fighters[0]!, tuning);
    const point = { x: 0.05, y: 1.25, z: 0.12 };
    // Flying at a Spear's speed, toward the Fighter's front.
    const embed = spearEmbed(0, point, { x: 0, y: -2, z: -28 }, bodyFrame(pose));
    const { centre, way } = spearInBody(embed, pose);
    expect(Math.hypot(way.x, way.y, way.z)).toBeCloseTo(1, 9);
    const tip = { x: centre.x + way.x * SPEAR_TIP, y: centre.y + way.y * SPEAR_TIP, z: centre.z + way.z * SPEAR_TIP };
    expect(Math.hypot(tip.x - point.x, tip.y - point.y, tip.z - point.z)).toBeCloseTo(SPEAR_EMBED_DEPTH, 9);
    // The whole body 1 m along x: the Spear with it, as it was.
    const moved = { ...pose, joints: Object.fromEntries(Object.entries(pose.joints).map(([k, j]) => [k, { ...j, x: j.x + 1 }])) as typeof pose.joints };
    const after = spearInBody(embed, moved);
    close(after.centre, { ...centre, x: centre.x + 1 });
    close(after.way, way);
  });
});

/** Fighter 0, carrying `kind`, throws at Fighter 1 standing `distance` m ahead: every state from the press until the throw is long over. */
function throwAt(kind: string, distance: number, ticks = 260): SimState[] {
  const s0 = createInitialState(tuning, 1, [
    { position: { x: 0, z: 0 }, facing: 0 },
    { position: { x: 0, z: distance }, facing: Math.PI },
  ]);
  let s: SimState = { ...s0, fighters: s0.fighters.map((f, i) => (i === 0 ? withThrowable(f, kind, tuning) : f)) };
  const out = [s];
  for (let n = 0; n < ticks; n++) {
    const intents: Intent[] = [{ ...IDLE_INTENT, throw: n === 0 }, IDLE_INTENT];
    s = step(s, intents, tuning);
    out.push(s);
  }
  return out;
}

/** Every mesh the views draw, visible, as a count. */
const drawn = (scene: THREE.Scene): number => {
  let n = 0;
  scene.traverseVisible((o) => {
    if (o instanceof THREE.Mesh) n++;
  });
  return n;
};

describe('the Throwable views', () => {
  for (const kind of [SPEAR, FUMA]) {
    it(`draw a ${kind} in the hand, in flight and into its target, and clear on a restart`, () => {
      const run = throwAt(kind, 6);
      const scene = new THREE.Scene();
      const views = new DaggerViews(scene);
      let hit = false;
      let held = false;
      for (let t = 1; t < run.length; t++) {
        const prev = run[t - 1]!;
        const curr = run[t]!;
        views.update(prev, curr, 1, TICK_SECONDS, curr.fighters.map((f) => fighterPose(f, tuning)), undefined, tuning);
        if (curr.fighters[0]!.action.kind === 'Throw' && curr.fighters[0]!.action.phase === 'Wind-up') held ||= drawn(scene) > 0;
        hit ||= curr.events.some((e) => e.type === 'DaggerHit');
      }
      expect(held).toBe(true);
      expect(hit).toBe(true);
      views.update(run[0]!, run[0]!, 1, 0, run[0]!.fighters.map((f) => fighterPose(f, tuning)), undefined, tuning);
      expect(drawn(scene)).toBe(0);
    });
  }

  it('keep a Spear in its victim while it is down, and pull it out as it starts to get up', () => {
    const run = throwAt(SPEAR, 6, 600);
    const scene = new THREE.Scene();
    const views = new DaggerViews(scene);
    let down = 0;
    let up = 0;
    let gone = Infinity;
    for (let t = 1; t < run.length; t++) {
      const curr = run[t]!;
      views.update(run[t - 1]!, curr, 1, TICK_SECONDS, curr.fighters.map((f) => fighterPose(f, tuning)), undefined, tuning);
      if (curr.events.some((e) => e.type === 'DaggerHit')) gone = t;
      // Once its trail has faded.
      if (t < gone + 30) continue;
      const a = curr.fighters[1]!.action;
      if (a.kind === 'Knockdown' && a.phase !== 'Rising') down = Math.max(down, drawn(scene));
      else if (down > 0) up = drawn(scene);
    }
    expect(down).toBeGreaterThan(0);
    expect(up).toBe(0);
  });
});

describe('a Fuma held up and thrown', () => {
  const at = (hand: Vec3) => {
    const pose = fighterPose(createInitialState(tuning, 1).fighters[0]!, tuning);
    return { ...pose, joints: { ...pose.joints, leftHand: hand } };
  };

  it('faces straight up held low, and tips out away from the head held up beside it', () => {
    const low = heldFuma(fighterPose(createInitialState(tuning, 1).fighters[0]!, tuning));
    close(low.normal, { x: 0, y: 1, z: 0 });
    const pose = at({ x: 0, y: 0, z: 0 });
    const { head } = pose.joints;
    const up = heldFuma({ ...pose, joints: { ...pose.joints, leftHand: { x: head.x + 0.35, y: head.y + 0.2, z: head.z - 0.2 } } });
    expect(Math.acos(up.normal.y)).toBeCloseTo(FUMA_HELD_BANK, 6);
    // Its face tipped out away from the head: the edge by the head raised.
    expect(up.normal.x).toBeGreaterThan(0);
  });

  it('leaves the hand banked the way it was held, and levels out', () => {
    // Held facing back (-z) and up, thrown along +z: tipped against its flight.
    const n = { x: 0, y: Math.cos(1), z: -Math.sin(1) };
    const tilt = fumaTilt(n, { x: 0, y: 0, z: 5 });
    expect(tilt.bank).toBeCloseTo(1, 9);
    expect(tilt.back).toBeCloseTo(1, 9);
    expect(tilt.side).toBeCloseTo(0, 9);
    close(fumaFlightNormal({ x: 0, y: 0, z: 5 }, tilt.bank, tilt), n);
    expect(fumaFlightBank(0, 1)).toBe(1);
    expect(fumaFlightBank(FUMA_BANK_SETTLE_SECONDS, 1)).toBe(0);
    close(fumaFlightNormal({ x: 0, y: 0, z: 5 }, 0, tilt), { x: 0, y: 1, z: 0 });
    // Tipped toward its left (+x flying +z).
    expect(fumaFlightNormal({ x: 0, y: 0, z: 5 }, 0.4, { side: 1, back: 0 }).x).toBeCloseTo(Math.sin(0.4), 9);
  });
});
