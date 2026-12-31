import { describe, expect, it } from 'vitest';
import { motionTargets } from './motion';
import { motionPose } from './pose';
import { add, length as size, scale, sub, type Vec3 } from './vec';
import { swingsAt } from '../controllers/ai/defence';
import type { AiContext } from '../controllers/ai/context';
import type { Sighting } from '../controllers/ai/types';
import { loadTuningData, weaponByName, withWeapon, type TuningData } from '../tuning';
import { attackTimings } from './actions';
import { REAR_STAB_MOTION } from './actions/attack';
import { createInitialState, hold, runDuel, runScript, wait, type AttackAction, type Intent, type ScriptRun, type Track } from './index';

const tuning = loadTuningData();
const SWORD = 'Arming Sword';

/** Fighter 0 at the origin facing +z; Fighter 1 `d` metres behind it, facing its back. */
const behind = (d: number) => [
  { position: { x: 0, z: 0 }, facing: 0 },
  { position: { x: 0, z: -d }, facing: 0 },
];
/** Fighter 1 `d` metres in front of Fighter 0, facing it. */
const ahead = (d: number) => [
  { position: { x: 0, z: 0 }, facing: 0 },
  { position: { x: 0, z: d }, facing: Math.PI },
];

const dist = (a: Vec3, b: Vec3) => size(sub(a, b));
const STAB: Partial<Intent> = { attack: true, back: true };
const duel = (placements: ReturnType<typeof behind>, a: Track, b: Track = wait(1), t: TuningData = tuning): ScriptRun =>
  runDuel(t, { placements, weapons: [SWORD, SWORD], a, b });
const actionAt = (run: ScriptRun, tick: number, fighter = 0) => run.states[tick]!.fighters[fighter]!.action as AttackAction;
const eventsOf = (run: ScriptRun, type: string) => run.events.filter((e) => e.type === type);
const rear = attackTimings(tuning, SWORD, 'Thrust', true);

describe('Rear Stab', () => {
  it('attack with back held and an enemy behind is a Rear Stab: a Thrust playing the RearStab Motion, that lands on the enemy behind', () => {
    const run = duel(behind(1.3), [...hold(1, STAB), ...wait(60)]);
    expect(actionAt(run, 1)).toEqual({ kind: 'Attack', direction: 'Thrust', phase: 'Wind-up', landed: false, rear: true });
    expect(run.states[1]!.fighters[0]!.motion).toMatchObject({ name: REAR_STAB_MOTION, tick: 0 });
    const hits = eventsOf(run, 'Hit');
    expect(hits).toEqual([expect.objectContaining({ attacker: 0, defender: 1, direction: 'Thrust' })]);
    expect((hits[0] as { damage: number }).damage).toBeGreaterThan(5);
    // It never turned round: it was straight behind, so it still faces forward.
    expect(run.states.at(-1)!.fighters[0]!.facing).toBe(0);
  });

  it('with no enemy behind, attack with back held is an ordinary Attack in the held Direction', () => {
    const run = duel(ahead(1.3), [...hold(1, { ...STAB, direction: 'Left' }), ...wait(5)]);
    expect(actionAt(run, 1)).toEqual({ kind: 'Attack', direction: 'Left', phase: 'Wind-up', landed: false });
  });

  it('an enemy behind but out of reach gives an ordinary Attack', () => {
    const run = duel(behind(3), [...hold(1, STAB), ...wait(5)]);
    expect(actionAt(run, 1).rear).toBeUndefined();
  });

  it('without back held, an enemy behind gives an ordinary Attack', () => {
    const run = duel(behind(1.3), [...hold(1, { attack: true }), ...wait(5)]);
    expect(actionAt(run, 1).rear).toBeUndefined();
  });

  it('an ally behind is no reason for a Rear Stab', () => {
    const initial = createInitialState(tuning, 1, [...behind(1.3), { position: { x: 5, z: 5 }, facing: 0 }], [SWORD, SWORD, SWORD], [0, 0, 1]);
    const run = runScript(tuning, initial, [[...hold(1, STAB), ...wait(5)], [], []]);
    expect(actionAt(run, 1).rear).toBeUndefined();
  });

  it('is quick: its Wind-up Releases as it reaches its held pose, however long attack is held', () => {
    // State N plays Motion Tick N - 1: the Wind-up reaches its held pose on state windUpEnd + 1, and Releases on the next.
    const held = duel(behind(1.3), [...hold(60, STAB)]);
    expect(actionAt(held, rear.windUpEnd + 1)).toMatchObject({ rear: true, phase: 'Wind-up' });
    expect(actionAt(held, rear.windUpEnd + 2)).toMatchObject({ rear: true, phase: 'Release' });
  });

  it('is committed: changing Direction or pressing block during its Wind-up does not Feint it', () => {
    const run = duel(behind(1.3), [...hold(1, STAB), ...hold(3, { attack: true, direction: 'Left' }), ...hold(3, { attack: true, block: true })]);
    expect(eventsOf(run, 'Feint')).toEqual([]);
    expect(actionAt(run, 7)).toMatchObject({ kind: 'Attack', rear: true });
  });

  it('a Feint of an ordinary Attack never turns into a Rear Stab', () => {
    const run = duel(behind(1.3), [...hold(1, { attack: true, direction: 'Overhead' }), ...hold(3, { ...STAB, direction: 'Left' })]);
    expect(actionAt(run, 2)).toMatchObject({ kind: 'Attack', direction: 'Left' });
    expect(actionAt(run, 2).rear).toBeUndefined();
  });

  it('is committed: it never Whiff Chains or Chains, its Recovery plays out to Idle', () => {
    // Nobody behind once it starts: the enemy steps away, so it whiffs; attack pressed in Release and held throughout.
    const run = duel(behind(1.3), [...hold(1, STAB), ...wait(rear.windUpEnd), ...hold(rear.end, { attack: true })], [...wait(1), ...hold(40, { move: { x: 0, z: -1 } })]);
    for (let t = 1; t <= rear.end; t++) {
      const a = actionAt(run, t);
      expect(a).toMatchObject({ kind: 'Attack', rear: true });
      expect(a.whiffChain).toBeUndefined();
      expect(a.chain).toBeUndefined();
    }
    expect(run.states[rear.end + 1]!.fighters[0]!.action.kind).toBe('Idle');
  });

  it('a Thrust Block by the enemy behind stops it', () => {
    const run = duel(behind(1.3), [...wait(5), ...hold(1, STAB), ...wait(60)], hold(80, { block: true, direction: 'Thrust' }));
    expect(eventsOf(run, 'Hit')).toEqual([]);
    expect(eventsOf(run, 'Block')).toEqual([expect.objectContaining({ attacker: 0, defender: 1, direction: 'Thrust' })]);
  });

  it('a Block in another Direction does not stop it', () => {
    const run = duel(behind(1.3), [...wait(5), ...hold(1, STAB), ...wait(60)], hold(80, { block: true, direction: 'Overhead' }));
    expect(eventsOf(run, 'Hit')).toEqual([expect.objectContaining({ attacker: 0, defender: 1 })]);
  });

  it('a Thrust early in its Release Chambers it', () => {
    // The enemy behind starts a Thrust on the Rear Stab's first Release Tick.
    const release = 5 + rear.windUpEnd + 1;
    const run = duel(behind(1.3), [...wait(5), ...hold(1, STAB), ...wait(60)], [...wait(release), ...hold(1, { attack: true, direction: 'Thrust' }), ...wait(60)]);
    expect(eventsOf(run, 'Chamber')).toEqual([expect.objectContaining({ chamberer: 1, attacker: 0, direction: 'Thrust' })]);
  });

  it('without fighter.rearStab there is no Rear Stab', () => {
    const { rearStab: _, ...fighter } = tuning.fighter;
    const run = duel(behind(1.3), [...hold(1, STAB), ...wait(5)], wait(1), { ...tuning, fighter });
    expect(actionAt(run, 1).rear).toBeUndefined();
  });

  it.each([0.7, 0.9, 1.1, 1.3, 1.4])('with an Arming Sword it runs through the torso of an enemy straight behind, %s m off, in a reverse grip', (d) => {
    const run = duel(behind(d), [...hold(1, STAB), ...wait(60)]);
    expect(eventsOf(run, 'Hit')).toEqual([expect.objectContaining({ attacker: 0, defender: 1, zone: 'torso' })]);
    expect(motionTargets(tuning, SWORD, REAR_STAB_MOTION, rear.windUpEnd).rightHand.reverse).toBe(1);
    expect(motionTargets(tuning, SWORD, REAR_STAB_MOTION, rear.end).rightHand.reverse ?? 0).toBe(0);
  });

  const WEAPONS = Object.keys(tuning.motionOverrides).filter((w) => tuning.motionOverrides[w]!.RearStab);
  const RAD = Math.PI / 180;
  /** Fighter 1 `d` metres from Fighter 0, `angle` degrees off straight behind it. */
  const offBehind = (d: number, angle: number) => [
    { position: { x: 0, z: 0 }, facing: 0 },
    { position: { x: d * Math.sin(angle * RAD), z: -d * Math.cos(angle * RAD) }, facing: 0 },
  ];

  it('every Weapon has its own', () => {
    expect(WEAPONS.length).toBe(10);
  });

  it.each(WEAPONS.flatMap((w) => [-65, -30, 0, 30, 65].map((angle) => [w, angle] as const)))('with the %s it lands on an enemy %d degrees off straight behind, near and far, and never on its head', (weapon, angle) => {
    const reach = weaponByName(tuning, weapon).length + tuning.fighter.rearStab!.reach + tuning.fighter.radius;
    for (const d of [0.8, reach - 0.05]) {
      const run = runDuel(tuning, { placements: offBehind(d, angle), weapons: [weapon, SWORD], a: [...hold(1, { ...STAB, face: 0 }), ...wait(50)], b: wait(1) });
      expect(eventsOf(run, 'Hit'), `${d} m`).toEqual([expect.objectContaining({ attacker: 0, defender: 1, zone: expect.not.stringMatching('head') })]);
    }
  });

  it('turns its back onto the enemy in the Wind-up, holds still from the Release, and faces where it looks again after', () => {
    const run = runDuel(tuning, { placements: offBehind(1.3, 60), weapons: [SWORD, SWORD], a: [...hold(1, { ...STAB, face: 0 }), ...hold(120, { face: 0 })], b: wait(1) });
    const facing = (t: number) => run.states[t]!.fighters[0]!.facing;
    expect(facing(rear.windUpEnd + 1)).toBeCloseTo(-60 * RAD, 6);
    expect(run.states.at(-1)!.fighters[0]!.facing).toBe(0);
  });

  it('misses an enemy that steps aside as it Releases', () => {
    // Gone from behind it between two Ticks: it stabs the way it was turned.
    const start = runDuel(tuning, { placements: offBehind(1.3, 0), weapons: [SWORD, SWORD], a: hold(1, STAB), b: wait(1) }).states[rear.windUpEnd + 2]!;
    expect(start.fighters[0]!.action).toMatchObject({ rear: true, phase: 'Release' });
    const moved = { ...start, fighters: start.fighters.map((f, i) => (i === 1 ? { ...f, position: { x: 1.2, z: 0 } } : f)) };
    const run = runScript(tuning, moved, [wait(12), wait(1)]);
    expect(eventsOf(run, 'Hit')).toEqual([]);
    expect(run.states.every((s) => (s.fighters[0]!.action as AttackAction).phase !== 'Release' || s.fighters[0]!.facing === start.fighters[0]!.facing)).toBe(true);
  });

  it('with an Arming Sword the off hand holds the pommel from the end of the Wind-up to well after the Release', () => {
    for (let tick = rear.windUpEnd; tick <= rear.releaseEnd + 15; tick++) {
      const { blade, joints } = motionPose(tuning, REAR_STAB_MOTION, tick, { position: { x: 0, z: 0 }, facing: 0 }, SWORD);
      const { length } = weaponByName(tuning, SWORD);
      const pommel = add(blade.hilt, scale(sub(blade.hilt, blade.tip), 0.11 / length));
      expect(dist(joints.leftHand, pommel), `Tick ${tick}`).toBeLessThan(0.02);
    }
  });

  it("the Rapier's lunge does not carry it forward, away from the enemy behind", () => {
    expect(weaponByName(tuning, 'Rapier').lunge).toBeDefined();
    const run = runDuel(tuning, { placements: behind(1.3), weapons: ['Rapier', SWORD], a: [...hold(1, STAB), ...wait(60)], b: wait(1) });
    expect(actionAt(run, 1).rear).toBe(true);
    expect(Math.max(...run.states.map((s) => s.fighters[0]!.position.z))).toBeLessThan(0.05);
    expect(eventsOf(run, 'Hit')).toEqual([expect.objectContaining({ attacker: 0, defender: 1 })]);
  });

  it("stays committed under an effect whose swings flow on (Flurry), at its own one speed", () => {
    const t = withWeapon(tuning, { special: 'Flurry' }, SWORD);
    const placed = createInitialState(t, 1, behind(1.3), [SWORD, SWORD]);
    const from = { ...placed, fighters: placed.fighters.map((f, i) => (i === 0 ? { ...f, special: { name: 'Flurry', until: 600, weapon: f.weapon } } : f)) };
    // Attack stays held, with back let go.
    const run = runScript(t, from, [[...hold(1, STAB), ...hold(200, { attack: true, direction: 'Left' })], wait(1)]);
    const actions = run.states.slice(1).map((s) => s.fighters[0]!.action);
    const ends = actions.findIndex((a) => !(a.kind === 'Attack' && a.rear));
    // No `pace`: it plays no faster, so the Stagger it causes is no shorter.
    expect(actions[0]).toEqual({ kind: 'Attack', direction: 'Thrust', phase: 'Wind-up', landed: false, rear: true });
    expect(actions[ends]!.kind).toBe('Idle');
  });

  it('an AI that lets be what is not aimed at it still sees one coming from an enemy with its back turned', () => {
    const run = duel(behind(1.3), [...hold(1, STAB), ...wait(5)]);
    const [stabber, self] = run.states[1]!.fighters;
    const ctx = { tuning, skill: { humanMistakes: 1 } } as unknown as AiContext;
    const seen = stabber as unknown as Sighting;
    expect(swingsAt(ctx, self!, seen, 1.3)).toBe(true);
    const { rear: _, ...plain } = stabber!.action as AttackAction;
    expect(swingsAt(ctx, self!, { ...seen, action: plain }, 1.3)).toBe(false);
  });
});
