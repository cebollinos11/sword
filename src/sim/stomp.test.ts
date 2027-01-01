/** The Stomp: a Kick started at an enemy lying in a Knockdown brings the foot down on it instead. */
import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { createInitialState, fighterPose, hashValue, IDLE_INTENT, kickTimings, step, TICK_SECONDS, type Intent, type SimState } from './index';

const tuning = loadTuningData();
const { kick } = tuning;
const REACH = 2 * tuning.fighter.radius;

const tick = (s: SimState, a: Partial<Intent> = {}, b: Partial<Intent> = {}): SimState =>
  step(s, s.fighters.map((_, i) => ({ ...IDLE_INTENT, ...(i === 0 ? a : i === 1 ? b : {}) })), tuning);

/** Fighter 0 facing +z at the origin, Fighter 1 at (x, z) lying flat on its back, its head away from Fighter 0 unless `facing` says otherwise. */
function lying(x = 0, z = 0.9, { teams = [0, 1], facing = Math.PI, more = [] as { x: number; z: number }[] } = {}): SimState {
  let s = createInitialState(tuning, 1, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x, z }, facing }, ...more.map((p) => ({ position: p, facing: Math.PI }))], [], [...teams, ...more.map(() => 1)]);
  s = { ...s, fighters: s.fighters.map((f, i) => (i === 1 ? { ...f, action: { kind: 'Knockdown' as const, phase: 'Falling' as const, ticks: 0, guard: null }, motion: { name: 'Knockdown', tick: 0 } } : f)) };
  for (let i = 0; i < 100 && (s.fighters[1]!.action as { phase?: string }).phase !== 'Down'; i++) s = tick(s);
  return s;
}
const actionOf = (s: SimState, i = 0) => s.fighters[i]!.action;
const landing = (s: SimState) => s.events.find((e) => e.type === 'KickLanded');

/** Press kick and play the whole Action, keeping every state. */
function stomp(s: SimState, victim: Partial<Intent> = {}): SimState[] {
  const states = [tick(s, { kick: true }, victim)];
  while (actionOf(states.at(-1)!).kind === 'Kick' && states.length < 300) states.push(tick(states.at(-1)!, {}, victim));
  return states;
}

describe('Stomp', () => {
  it('is what a Kick at an enemy lying down becomes, playing its own Motion', () => {
    const s = tick(lying(), { kick: true });
    expect(actionOf(s)).toMatchObject({ kind: 'Kick', stomp: true });
    expect(s.fighters[0]!.motion.name).toBe('Stomp');
  });

  it('hurts it, without pushing it or changing its Knockdown', () => {
    const start = lying();
    const states = stomp(start);
    const at = states.filter(landing);
    expect(at).toHaveLength(1);
    expect(landing(at[0]!)).toMatchObject({ attacker: 0, defender: 1, outcome: 'Stomp', damage: kick.stompDamage });
    const victim = at[0]!.fighters[1]!;
    expect(victim.hp).toBe(tuning.fighter.maxHp - kick.stompDamage);
    expect(victim.action).toMatchObject({ kind: 'Knockdown', phase: 'Down' });
    expect(victim.slide).toBeUndefined();
    expect(victim.position).toEqual(start.fighters[1]!.position);
  });

  it('lands from its feet, its head and either side, at the edge of its range too', () => {
    // Its head the other way: its body lies toward the kicker, from where its feet are.
    for (const s of [lying(0, 0.71), lying(0, 1.4), lying(0, 2.4, { facing: 0 }), lying(1, 1, { facing: Math.PI / 2 }), lying(-1, 1, { facing: -Math.PI / 2 })]) {
      const at = stomp(s).find(landing);
      expect(at && landing(at)).toMatchObject({ outcome: 'Stomp' });
    }
  });

  it('stands on the body, not through it, and steps back clear of it without a jump', () => {
    const states = stomp(lying());
    const from = states.findIndex((s) => landing(s));
    const lowest = Math.min(...states.slice(from, from + 8).map((s) => fighterPose(s.fighters[0]!, tuning).joints.rightAnkle.y));
    expect(lowest).toBeGreaterThan(kick.stompRest - 0.01);
    for (let i = 1; i < states.length; i++) {
      const [a, b] = [states[i - 1]!.fighters, states[i]!.fighters];
      for (const k of [0, 1]) expect(Math.hypot(b[k]!.position.x - a[k]!.position.x, b[k]!.position.z - a[k]!.position.z) / TICK_SECONDS).toBeLessThan(10);
    }
    const end = states.at(-1)!.fighters;
    expect(Math.hypot(end[1]!.position.x - end[0]!.position.x, end[1]!.position.z - end[0]!.position.z)).toBeGreaterThan(REACH - 0.02);
  });

  it('misses one that rolls away', () => {
    // Pressed at once: the roll carries it off to the side before the foot is down.
    const states = stomp(lying(0, 1.2), { roll: true, move: { x: 1, z: 0 } });
    expect(states[0]!.fighters[1]!.action).toMatchObject({ phase: 'Roll' });
    const hits = states.filter(landing).length;
    const recovers = states.length - 1;
    const { end } = kickTimings(tuning, states[0]!.fighters[0]!.weapon, { stomp: true });
    expect(recovers).toBe(hits ? end : end + kick.whiffRecovery);
  });

  it('is not made at a standing enemy, a teammate, one too far away, or one behind a standing enemy', () => {
    const plain = (s: SimState) => expect(actionOf(tick(s, { kick: true }))).not.toHaveProperty('stomp');
    plain(createInitialState(tuning, 1, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: 1 }, facing: Math.PI }], [], [0, 1]));
    plain(lying(0, 0.9, { teams: [0, 0] }));
    plain(lying(0, kick.stompRange + 0.1));
    plain(lying(0, -0.9, { facing: 0 }));
    plain(lying(0.3, 1.2, { more: [{ x: -0.4, z: 0.9 }] }));
  });

  it('is deterministic', () => {
    const run = () => hashValue(stomp(lying()).at(-1)!);
    expect(run()).toBe(run());
  });
});
