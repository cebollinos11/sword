import { describe, expect, it } from 'vitest';
import { loadTuningData, weaponMotion, type TuningData } from '../tuning';
import { fighterPose } from './pose';
import { createInitialState, GET_UP_MOTION, IDLE_INTENT, ROLL_MOTIONS, rollWay, secondsToTicks, step, type FighterState, type Intent, type KnockdownAction, type SimState } from './index';

const tuning: TuningData = loadTuningData();
const { kick } = tuning;
const weapon = Object.keys(tuning.weapons)[0]!;
const ticksOf = (name: string): number => secondsToTicks(weaponMotion(tuning, weapon, name)!.duration);

/** Kicker (Fighter 0) at the origin facing +z, the victim (Fighter 1) in front of it facing it (-z): the victim's right is +x. */
const facing = (victimWeapon?: string): SimState =>
  createInitialState(tuning, 1, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: 0.95 }, facing: Math.PI }], victimWeapon ? [weapon, victimWeapon] : undefined);

const tick = (s: SimState, b: Partial<Intent> = {}): SimState => step(s, [IDLE_INTENT, { ...IDLE_INTENT, ...b }], tuning);
const knockedAt = (s: SimState): boolean => s.events.some((e) => e.type === 'KickLanded' && e.outcome === 'Knockdown');
const kd = (f: FighterState): KnockdownAction | null => (f.action.kind === 'Knockdown' ? f.action : null);

/** The victim kicked down (it walks away as the Kick lands); the state on the contact Tick. */
function knockedDown(victimWeapon?: string): SimState {
  let s = step(facing(victimWeapon), [{ ...IDLE_INTENT, kick: true }, IDLE_INTENT], tuning);
  for (let i = 0; i < 200 && !knockedAt(s); i++) {
    const a = s.fighters[0]!.action;
    s = tick(s, a.kind === 'Kick' && a.phase === 'Release' ? { move: { x: 0, z: 1 } } : {});
  }
  if (!knockedAt(s)) throw new Error('The victim was never knocked down');
  return s;
}

/** Run the victim with `intent` (from `s`) until it is Idle again; every state on the way, `s` first. */
function toIdle(s: SimState, intent: (s: SimState) => Partial<Intent>): SimState[] {
  const states = [s];
  for (let i = 0; i < 600 && s.fighters[1]!.action.kind !== 'Idle'; i++) states.push((s = tick(s, intent(s))));
  if (s.fighters[1]!.action.kind !== 'Idle') throw new Error('The victim never got up');
  return states;
}

const RIGHT: Partial<Intent> = { roll: true, move: { x: 1, z: 0 } };
const LEFT: Partial<Intent> = { roll: true, move: { x: -1, z: 0 } };
const BACK: Partial<Intent> = { roll: true, move: { x: 0, z: 1 } };

describe('Recovery Roll', () => {
  it('reads its way from where the walk leans from the facing, and only when asked', () => {
    const f = { facing: Math.PI };
    expect(rollWay(f, { ...IDLE_INTENT, ...RIGHT })).toBe('Right');
    expect(rollWay(f, { ...IDLE_INTENT, ...LEFT })).toBe('Left');
    expect(rollWay({ facing: 0 }, { ...IDLE_INTENT, ...RIGHT })).toBe('Left');
    // A diagonal still leans; straight ahead does not, nor a sideways walk without `roll`.
    expect(rollWay(f, { ...IDLE_INTENT, roll: true, move: { x: 0.7, z: 0.7 } })).toBe('Right');
    expect(rollWay(f, { ...IDLE_INTENT, roll: true, move: { x: 0, z: -1 } })).toBeNull();
    // More back than sideways goes back, as with the camera turned a little off the facing.
    expect(rollWay(f, { ...IDLE_INTENT, ...BACK })).toBe('Back');
    expect(rollWay(f, { ...IDLE_INTENT, roll: true, move: { x: 0.5, z: 0.8 } })).toBe('Back');
    expect(rollWay(f, { ...IDLE_INTENT, roll: true, move: { x: 0.8, z: 0.5 } })).toBe('Right');
    expect(rollWay(f, { ...IDLE_INTENT, move: { x: 0, z: 1 } })).toBeNull();
    expect(rollWay(f, { ...IDLE_INTENT, roll: true, move: { x: 0, z: 0 } })).toBeNull();
    expect(rollWay(f, { ...IDLE_INTENT, move: { x: 1, z: 0 } })).toBeNull();
  });

  it('starts only once it lies on the ground with its push over, and rolls to the side asked', () => {
    const states = toIdle(knockedDown(), () => RIGHT);
    const first = states.findIndex((s) => kd(s.fighters[1]!)?.phase === 'Roll');
    expect(first).toBeGreaterThan(0);
    const before = states[first - 1]!.fighters[1]!;
    expect(kd(before)?.phase).toBe('Down');
    expect(before.slide).toBeUndefined();
    const rolling = states[first]!;
    expect(kd(rolling.fighters[1]!)).toEqual({ kind: 'Knockdown', phase: 'Roll', ticks: 0, guard: null, side: 'Right' });
    expect(rolling.fighters[1]!.motion.name).toBe(ROLL_MOTIONS.Right);
    expect(rolling.events).toContainEqual({ type: 'KnockdownPhase', fighter: 1, phase: 'Roll' });
    // Nothing before Down rolls: Falling and its Slide run their course.
    expect(states.slice(0, first).every((s) => kd(s.fighters[1]!)?.phase !== 'Roll')).toBe(true);
  });

  it('carries it the roll distance sideways and rises from the middle of the Get-up', () => {
    const states = toIdle(knockedDown(), () => RIGHT);
    const first = states.findIndex((s) => kd(s.fighters[1]!)?.phase === 'Roll');
    const rising = states.findIndex((s) => kd(s.fighters[1]!)?.phase === 'Rising');
    expect(rising - first).toBe(ticksOf(ROLL_MOTIONS.Right));
    const getUp = states[rising]!.fighters[1]!;
    expect(getUp.motion).toEqual({ name: GET_UP_MOTION, tick: secondsToTicks(kick.rollRiseFrom) });
    const from = states[first]!.fighters[1]!.position;
    const to = states[rising]!.fighters[1]!.position;
    expect(to.x - from.x).toBeCloseTo(kick.rollDistance, 2);
    expect(to.z - from.z).toBeCloseTo(0, 6);
  });

  it('rolls the other way to the left', () => {
    const states = toIdle(knockedDown(), () => LEFT);
    const first = states.findIndex((s) => kd(s.fighters[1]!)?.phase === 'Roll');
    expect(kd(states[first]!.fighters[1]!)?.side).toBe('Left');
    expect(states[first]!.fighters[1]!.motion.name).toBe(ROLL_MOTIONS.Left);
    const end = states.at(-1)!.fighters[1]!.position;
    expect(end.x - states[first]!.fighters[1]!.position.x).toBeCloseTo(-kick.rollDistance, 2);
  });

  it('gets it up sooner than lying it out', () => {
    const rolled = toIdle(knockedDown(), () => RIGHT).length;
    const lain = toIdle(knockedDown(), () => ({})).length;
    expect(rolled).toBeLessThan(lain);
  });

  it('cannot start propped up against a Wall', () => {
    const states = toIdle(knockedDown(), () => ({}));
    const lying = states.find((s) => kd(s.fighters[1]!)?.phase === 'Down' && !s.fighters[1]!.slide)!;
    const victim = lying.fighters[1]!;
    const propped: SimState = { ...lying, fighters: [lying.fighters[0]!, { ...victim, motion: { ...victim.motion, wall: 0.5 } }] };
    expect(kd(tick(propped, RIGHT).fighters[1]!)?.phase).toBe('Down');
    expect(kd(tick(lying, RIGHT).fighters[1]!)?.phase).toBe('Roll');
  });

  it('a sideways walk without asking to roll leaves the Knockdown as it was', () => {
    const plain = toIdle(knockedDown(), () => ({}));
    const walked = toIdle(knockedDown(), () => ({ move: { x: 1, z: 0 } }));
    expect(walked.length).toBe(plain.length);
    expect(walked.every((s) => kd(s.fighters[1]!)?.phase !== 'Roll')).toBe(true);
  });

  it('rolls over about its spine, face down halfway, staying on the floor', () => {
    const states = toIdle(knockedDown(), () => RIGHT);
    const rolling = states.filter((s) => kd(s.fighters[1]!)?.phase === 'Roll');
    let faceDown = false;
    for (const s of rolling) {
      const f = s.fighters[1]!;
      const pose = fighterPose(f, tuning);
      const lowest = Math.min(...Object.values(pose.joints).map((j) => j.y));
      // Joints are bone centres: nothing sinks deeper than a limb's thickness.
      expect(lowest).toBeGreaterThan(f.y - 0.08);
      // Lying face down at some point: the hands, tucked in front of the chest, below it.
      const { chest, leftHand, rightHand } = pose.joints;
      if (Math.max(leftHand.y, rightHand.y) < chest.y - 0.05) faceDown = true;
    }
    expect(faceDown).toBe(true);
  });

  it('goes straight back heels over head onto its feet, up as soon as from a roll to the side', () => {
    const states = toIdle(knockedDown(), () => BACK);
    const first = states.findIndex((s) => kd(s.fighters[1]!)?.phase === 'Roll');
    const rising = states.findIndex((s) => kd(s.fighters[1]!)?.phase === 'Rising');
    expect(kd(states[first]!.fighters[1]!)?.side).toBe('Back');
    expect(rising - first).toBe(ticksOf(ROLL_MOTIONS.Back));
    const from = states[first - 1]!.fighters[1]!;
    const up = states[rising]!.fighters[1]!;
    expect(up.motion).toEqual({ name: GET_UP_MOTION, tick: secondsToTicks(kick.rollBackRiseFrom) });
    expect(up.position.x - from.position.x).toBeCloseTo(0, 5);
    expect(up.position.z - from.position.z).toBeCloseTo(kick.rollBackDistance, 2);
    expect(up.facing).toBe(from.facing);
    expect(states.length).toBe(toIdle(knockedDown(), () => RIGHT).length);
    let over = false;
    let last = fighterPose(from, tuning).joints;
    for (const s of states.slice(first, rising + 2)) {
      const f = s.fighters[1]!;
      const { joints } = fighterPose(f, tuning);
      expect(Math.min(...Object.values(joints).map((j) => j.y))).toBeGreaterThan(f.y - 0.08);
      if (joints.pelvis.y > joints.head.y + 0.3) over = true;
      // No jump anywhere, the hand-over to the Get-up included.
      expect(Math.hypot(joints.pelvis.x - last.pelvis.x, joints.pelvis.y - last.pelvis.y, joints.pelvis.z - last.pelvis.z)).toBeLessThan(0.15);
      last = joints;
    }
    expect(over).toBe(true);
  });

  it('comes for a Sheathed shield-bearer', () => {
    const s = knockedDown('Sword and Shield');
    const sheathed = { ...s, fighters: [s.fighters[0]!, { ...s.fighters[1]!, sheathed: true }] };
    expect(toIdle(sheathed, () => RIGHT).some((st) => kd(st.fighters[1]!)?.phase === 'Roll')).toBe(true);
  });

  it('never comes for a shield-bearer with its shield drawn: it lies its whole Knockdown, however it asks', () => {
    const shielded = toIdle(knockedDown('Sword and Shield'), () => RIGHT);
    expect(shielded.some((s) => kd(s.fighters[1]!)?.phase === 'Roll')).toBe(false);
    const down = shielded.filter((s) => kd(s.fighters[1]!)?.phase === 'Down' && !s.fighters[1]!.air).length;
    expect(down).toBeGreaterThanOrEqual(kick.knockdownTicks);
  });
});
