import { describe, expect, it } from 'vitest';
import { BONES, createInitialState, duelPlacements, fighterPose, IDLE_INTENT, step, TICK_SECONDS, type Intent, type SimEvent, type SimState, type SkeletonPose, type Vec3 } from '../sim';
import { loadTuningData, SWAY_FIELDS, type Size, type SwayTuning } from '../tuning';
import { applySway, BodySways, joltsOf, MAX_DROP, MAX_TILT, MAX_YAW, stilled } from './bodySway';
import { drawnPose } from './fighterView';

const tuning = loadTuningData();
/** The strengths the sway was designed at, which the measures below are for: `data/sway.json` may be tuned to taste. */
const on: SwayTuning = { strength: 1, lean: 1, bank: 1, trail: 1, breath: 1, strain: 1, jolt: 1, carry: 0.6 };
/** The strengths the game ships. */
const shipped = tuning.sway;
const weapons = Object.keys(tuning.weapons);
const far = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const push = () => ({ x: 0, z: 1 });

/** A Duel of two Fighters wielding `weapon`, `apart` (m), the first driven by `intent(tick)`: every Tick's state. */
function duel(weapon: string, intent: (t: number) => Partial<Intent>, ticks: number, apart = 6, other: (t: number) => Partial<Intent> = () => ({}), size?: Size): SimState[] {
  const states = [createInitialState(tuning, 1, duelPlacements(apart), [weapon, weapon], [], undefined, [size])];
  for (let t = 0; t < ticks; t++) states.push(step(states[t]!, [{ ...IDLE_INTENT, ...intent(t) }, { ...IDLE_INTENT, ...other(t) }], tuning));
  return states;
}

interface Frame {
  readonly tick: number;
  readonly from: SimState;
  readonly to: SimState;
  readonly plain: SkeletonPose;
  readonly pose: SkeletonPose;
}

/** `states` drawn at `fps` with sway `s`, as the game loop does: Fighter `who`'s pose each frame, without and with it. */
function draw(states: readonly SimState[], fps = 60, s: SwayTuning = on, who = 0): Frame[] {
  const sways = new BodySways();
  const out: Frame[] = [];
  let heard = 0;
  for (let k = 0; ; k++) {
    const tick = (k * 60) / fps;
    const n = Math.floor(tick + 1e-9);
    if (n + 1 >= states.length) return out;
    const [from, to] = [states[n]!, states[n + 1]!];
    for (; heard < n + 1; heard++) sways.onTick(states[heard + 1]!.events, push);
    sways.step(from, to, tick - n, tuning);
    const plain = drawnPose(from, to, who, tick - n, tuning);
    out.push({ tick, from, to, plain, pose: drawnPose(from, to, who, tick - n, tuning, false, (p) => sways.apply(who, from, to, p, s)) });
  }
}

/** Metres the chest is drawn off its place. */
const off = (f: Frame) => far(f.pose.joints.chest, f.plain.joints.chest);
/** How much further ahead over the pelvis the chest is drawn (m), along the Fighter's facing. */
const leant = (f: Frame) => {
  const face = f.to.fighters[0]!.facing;
  const over = (p: SkeletonPose) => (p.joints.chest.x - p.joints.pelvis.x) * Math.sin(face) + (p.joints.chest.z - p.joints.pelvis.z) * Math.cos(face);
  return over(f.pose) - over(f.plain);
};
const ahead = (s: SimState): Intent['move'] => ({ x: Math.sin(s.fighters[0]!.facing), z: Math.cos(s.fighters[0]!.facing) });
const start = createInitialState(tuning, 1, duelPlacements(6));
const forward = ahead(start);
const sideways = { x: -forward.z, z: forward.x };
const still: SwayTuning = { ...on, breath: 0, strain: 0 };

/** Everything at once: walks, strafes, turns, a Block, an Attack held and let go, a Kick, with every Weapon. */
const busy = (t: number): Partial<Intent> => ({
  move: t % 90 < 30 ? forward : t % 90 < 60 ? sideways : { x: 0, z: 0 },
  face: start.fighters[0]!.facing + Math.sin(t / 15),
  block: t > 60 && t < 110,
  attack: t > 130 && t < 180,
  kick: t === 260,
  direction: t < 200 ? 'Left' : 'Overhead',
});

describe('a body swaying on top of its Motions', () => {
  it('is drawn exactly as it was at strength 0', () => {
    for (const f of draw(duel('Longsword', busy, 120), 60, { ...on, strength: 0 })) expect(f.pose).toEqual(f.plain);
  });

  it('keeps every bone its length and the feet where they are, with every Weapon', () => {
    let hurt = false;
    const loud = Object.fromEntries(Object.entries(SWAY_FIELDS).map(([k, { max }]) => [k, max])) as unknown as SwayTuning;
    for (const [k, weapon] of weapons.entries()) {
      let most = 0;
      // A short, wide or a tall, thin Fighter now and then.
      const size = [undefined, { height: 0.75, thick: 1.3 }, { height: 1.35, thick: 0.8 }][k % 3];
      for (const f of draw(duel(weapon, busy, 320, 1.6, (t) => ({ attack: t % 80 < 30 }), size), 60, loud)) {
        const [p, q] = [f.plain.joints, f.pose.joints];
        for (const [a, b] of BONES) expect(Math.abs(far(q[a], q[b]) - far(p[a], p[b])), `${weapon} ${a}-${b} at ${f.tick}`).toBeLessThan(1e-6);
        for (const n of ['leftAnkle', 'leftToe', 'rightAnkle', 'rightToe'] as const) expect(q[n]).toEqual(p[n]);
        // The Weapon stays in its hand, as long as it is.
        expect(far(f.pose.blade.hilt, q.rightHand)).toBeCloseTo(far(f.plain.blade.hilt, p.rightHand), 9);
        expect(far(f.pose.blade.hilt, f.pose.blade.tip)).toBeCloseTo(far(f.plain.blade.hilt, f.plain.blade.tip), 9);
        most = Math.max(most, off(f));
        hurt ||= f.to.events.some((e) => (e.type === 'Hit' || e.type === 'Block') && e.defender === 0);
      }
      expect(most, weapon).toBeGreaterThan(0.02);
    }
    expect(hurt).toBe(true);
  });

  it('leaves the hands and blade where the Simulation has them through every Release, and is gone soon into it', () => {
    for (const weapon of weapons) {
      const frames = draw(duel(weapon, (t) => ({ move: forward, attack: t > 20 && t < 40 }), 120), 144).filter((f) => {
        const a = f.to.fighters[0]!.action;
        return a.kind === 'Attack' && a.phase === 'Release';
      });
      // The Rapier's poke is over in 5 Ticks, some 10 frames.
      expect(frames.length).toBeGreaterThan(8);
      for (const f of frames) {
        expect(f.pose.blade).toEqual(f.plain.blade);
        expect(f.pose.offBlade).toEqual(f.plain.offBlade);
        expect(f.pose.joints.rightHand).toEqual(f.plain.joints.rightHand);
        expect(f.pose.joints.leftHand).toEqual(f.plain.joints.leftHand);
      }
      // The Rapier's poke is over before the last of the sway is.
      if (weapon === 'Rapier') expect(off(frames.at(-1)!)).toBeLessThan(0.003);
      else expect(frames.at(-1)!.pose).toEqual(frames.at(-1)!.plain);
    }
  });

  it('takes a Sheathed Weapon, and a shield on the back, along with the body', () => {
    for (const weapon of ['Longsword', 'Sword and Shield', 'Twin Swords', 'Flail']) {
      const f = draw(duel(weapon, (t) => ({ sheathe: t === 5, move: t > 80 ? forward : { x: 0, z: 0 } }), 100)).at(-1)!;
      expect(f.to.fighters[0]!.sheathed).toBe(true);
      expect(off(f)).toBeGreaterThan(0.02);
      const slot = (p: SkeletonPose) => far(p.blade.hilt, p.joints.chest);
      expect(slot(f.pose)).toBeCloseTo(slot(f.plain), 1);
      expect(f.pose.blade).not.toEqual(f.plain.blade);
    }
  });

  it('leans into a start, rocks back at a stop, and comes to rest', () => {
    const frames = draw(duel('Arming Sword', (t) => ({ move: t >= 10 && t < 60 ? forward : { x: 0, z: 0 } }), 200), 60, still);
    const over = (a: number, b: number) => frames.filter((f) => f.tick >= a && f.tick < b).map(leant);
    expect(Math.max(...over(0, 30))).toBeGreaterThan(0.02);
    expect(Math.min(...over(60, 90))).toBeLessThan(-0.015);
    for (const f of frames.filter((g) => g.tick > 170)) expect(off(f)).toBeLessThan(0.0005);
  });

  it('tips into a strafe, and leaves the chest behind a turn', () => {
    const strafe = draw(duel('Arming Sword', () => ({ move: sideways }), 100), 60, still).at(-1)!;
    const d = { x: strafe.pose.joints.chest.x - strafe.plain.joints.chest.x, z: strafe.pose.joints.chest.z - strafe.plain.joints.chest.z };
    expect(d.x * sideways.x + d.z * sideways.z).toBeGreaterThan(0.01);
    const facing = start.fighters[0]!.facing;
    const turn = draw(duel('Arming Sword', () => ({ face: facing + 2 }), 12), 60, still).at(-1)!;
    const way = (p: SkeletonPose) => Math.atan2(p.joints.leftShoulder.x - p.joints.rightShoulder.x, p.joints.leftShoulder.z - p.joints.rightShoulder.z);
    const behind = way(turn.pose) - way(turn.plain);
    expect(behind).toBeLessThan(-0.03);
    expect(behind).toBeGreaterThanOrEqual(-MAX_YAW - 1e-9);
  });

  it('breathes in Idle, a held Block and a held Wind-up, and strains under a heavy Weapon', () => {
    const range = (frames: Frame[], from: number) => {
      const l = frames.filter((f) => f.tick > from).map(leant);
      return Math.max(...l) - Math.min(...l);
    };
    expect(range(draw(duel('Arming Sword', () => ({}), 300)), 60)).toBeGreaterThan(0.01);
    expect(range(draw(duel('Arming Sword', () => ({ block: true }), 300)), 60)).toBeGreaterThan(0.01);
    expect(range(draw(duel('Arming Sword', () => ({ attack: true }), 300)), 60)).toBeGreaterThan(0.01);
    const strain = { ...on, breath: 0 };
    expect(range(draw(duel('Sledge Hammer', () => ({ attack: true }), 300), 60, strain), 60)).toBeGreaterThan(0.003);
    expect(range(draw(duel('Arming Sword', () => ({ attack: true }), 300), 60, strain), 60)).toBeLessThan(0.0005);
  });

  it('is the same at any frame rate', () => {
    const states = duel('Longsword', busy, 260);
    const at = (fps: number) => new Map(draw(states, fps).map((f) => [f.tick, f.pose.joints]));
    const [slow, fast] = [at(30), at(240)];
    let compared = 0;
    for (const [tick, joints] of slow) {
      const other = fast.get(tick);
      if (!other) continue;
      compared++;
      expect(far(joints.chest, other.chest), `at ${tick}`).toBeLessThan(0.006);
    }
    expect(compared).toBeGreaterThan(100);
  });

  it.each([['as designed', on, 0.03], ['as shipped', shipped, 0.05]] as const)('does not jump from frame to frame, %s', (_, s, limit) => {
    for (const weapon of weapons) {
      const frames = draw(duel(weapon, busy, 320), 60, s);
      for (let k = 1; k < frames.length; k++) {
        // How far the sway has each joint off its place changes smoothly.
        for (const n of ['chest', 'head', 'leftElbow', 'rightElbow', 'leftHand', 'rightHand', 'leftKnee', 'rightKnee'] as const) {
          const sway = (f: Frame) => ({ x: f.pose.joints[n].x - f.plain.joints[n].x, y: f.pose.joints[n].y - f.plain.joints[n].y, z: f.pose.joints[n].z - f.plain.joints[n].z });
          expect(far(sway(frames[k]!), sway(frames[k - 1]!)), `${weapon} ${n} at ${frames[k]!.tick}`).toBeLessThan(limit);
        }
      }
    }
  });

  it('settles at once after a jump in Ticks, and is not flung by a body put elsewhere', () => {
    const states = duel('Arming Sword', () => ({ move: forward }), 60);
    const sways = new BodySways();
    const chest = (a: SimState, b: SimState) => {
      sways.step(a, b, 0, tuning);
      const p = fighterPose(a.fighters[0]!, tuning);
      return far(sways.apply(0, a, b, p, still).joints.chest, p.joints.chest);
    };
    chest(states[0]!, states[1]!);
    // Walking steadily on: only the lean its speed holds it in.
    expect(chest(states[40]!, states[41]!)).toBeLessThan(0.015);
    const f = states[41]!.fighters[0]!;
    const moved: SimState = { ...states[42]!, fighters: [{ ...f, position: { x: f.position.x + 5, z: f.position.z } }, states[42]!.fighters[1]!] };
    expect(chest(states[41]!, moved)).toBeLessThan(0.015);
  });
});

describe('a jolted torso', () => {
  const block = { type: 'Block', attacker: 1, defender: 0, direction: 'Left', point: { x: 0, y: 1, z: 0 }, bladeSpeed: 20, heavy: false } as SimEvent;

  it('is knocked away by a Block, on both sides of it, and springs back', () => {
    const [mine, theirs] = joltsOf([block], (a) => ({ x: 0, z: a === 1 ? 1 : -1 }));
    expect(mine).toMatchObject({ fighter: 0 });
    expect(mine!.jolt.z).toBeGreaterThan(0);
    expect(mine!.jolt.drop).toBeGreaterThan(0);
    expect(theirs).toMatchObject({ fighter: 1 });
    expect(theirs!.jolt.z).toBeLessThan(0);
  });

  it('waits for the Hit-stop to end, and comes out as the Fighter thaws', () => {
    const states = duel('Arming Sword', () => ({ block: true }), 90);
    const sways = new BodySways();
    const chest = (n: number, frozen: boolean) => {
      const [a, b] = [states[n]!, states[n + 1]!];
      const to: SimState = frozen ? { ...b, fighters: [{ ...b.fighters[0]!, hitStop: { ticks: 5 } }, b.fighters[1]!] } : b;
      sways.step(a, to, 1, tuning);
      const p = fighterPose(b.fighters[0]!, tuning);
      return far(sways.apply(0, a, to, p, still).joints.chest, p.joints.chest);
    };
    for (let n = 0; n < 30; n++) chest(n, false);
    sways.onTick([block], push);
    for (let n = 30; n < 40; n++) expect(chest(n, true)).toBeLessThan(1e-6);
    const after = Array.from({ length: 48 }, (_, k) => chest(40 + k, false));
    expect(Math.max(...after)).toBeGreaterThan(0.015);
    expect(after.at(-1)).toBeLessThan(0.002);
  });

  it.each([['as designed', on], ['as shipped', shipped]] as const)('stays within its limits however many blows land, and never lifts the hips, %s', (_, s) => {
    const states = duel('Arming Sword', () => ({}), 40);
    const sways = new BodySways();
    for (let n = 0; n < 38; n++) {
      sways.onTick([block, block, block], push);
      sways.step(states[n]!, states[n + 1]!, 1, tuning);
      const p = fighterPose(states[n + 1]!.fighters[0]!, tuning);
      const q = sways.apply(0, states[n]!, states[n + 1]!, p, s);
      const drop = p.joints.pelvis.y - q.joints.pelvis.y;
      expect(drop).toBeGreaterThanOrEqual(0);
      expect(drop).toBeLessThanOrEqual(MAX_DROP + 1e-9);
      const spine = far(p.joints.chest, p.joints.pelvis);
      expect(far(q.joints.chest, p.joints.chest)).toBeLessThan(spine * MAX_TILT + MAX_DROP + 1e-6);
    }
  });
});

describe('a committed body', () => {
  it('is still in a Kick and a Release, and not in Idle, a Block, a Wind-up or a Stagger', () => {
    const seen = new Map<string, boolean>();
    for (const s of duel('Arming Sword', busy, 320)) {
      const f = s.fighters[0]!;
      seen.set(f.action.kind + ('phase' in f.action ? ` ${f.action.phase}` : ''), stilled(f));
    }
    expect(seen.get('Idle')).toBe(false);
    expect(seen.get('Block')).toBe(false);
    expect(seen.get('Attack Wind-up')).toBe(false);
    expect(seen.get('Attack Release')).toBe(true);
    expect(seen.get('Kick Release')).toBe(true);
  });

  it('is not swayed by no sway', () => {
    const p = fighterPose(start.fighters[0]!, tuning);
    expect(applySway(p, { x: 0, z: 0, yaw: 0, drop: 0 }, 0)).toBe(p);
    expect(TICK_SECONDS).toBeCloseTo(1 / 60);
  });
});
