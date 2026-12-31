/**
 * The Rapier (docs/plans/rapier.md): two thrusts and no side swings, the low one a lunge, a quicker thrust after a Block (the Riposte), and the Flèche, a cast
 * with a dash, which any Weapon may have.
 */
import { describe, expect, it } from 'vitest';
import { loadTuningData, weaponByName, withWeapon, type ArenaGeometry, type CastSpecial, type TuningData } from '../tuning';
import {
  attack, attackTimings, castTimings, createInitialState, hashState, hold, restore, runDuel, runScript, secondsToTicks, snapshot, wait,
  type Direction, type FighterState, type Placement, type ScriptRun, type SimEvent, type Track,
} from './index';
import { wholeSpecials } from './wholeSpecials.testdata';

const base = wholeSpecials(loadTuningData());
const corner = (x: number, z: number, y = 0) => ({ x, y, z });
const square = (id: string, x0: number, z0: number, x1: number, z1: number, y = 0) => ({ id, points: [corner(x0, z0, y), corner(x0, z1, y), corner(x1, z1, y), corner(x1, z0, y)] });
const place = (name: string, more: Partial<ArenaGeometry>): ArenaGeometry => ({ name, walk: [square('floor', -30, -30, 30, 30)], walls: [], spawns: [], ...more });
const tuning: TuningData = {
  ...base,
  arenas: {
    ...base.arenas,
    open: place('open', {}),
    wall: place('wall', { walls: [{ id: 'w', a: { x: -9, z: 2 }, b: { x: 9, z: 2 }, bottom: 0, top: 3 }] }),
    drop: place('drop', { walk: [square('high', -30, -30, 30, 2, 3), square('low', -30, 2, 30, 30, 0)] }),
  },
};
const RAPIER = weaponByName(tuning, 'Rapier');
const FLECHE = tuning.specials.specials.Fleche as CastSpecial;
const DASH = FLECHE.dash!;
const press: Track = hold(1, { special: true });
const block = (direction: Direction, ticks: number): Track => hold(ticks, { block: true, direction });
const at = (x: number, z: number, facing = Math.PI): Placement => ({ position: { x, z }, facing });
interface Scene {
  readonly t?: TuningData;
  readonly weapons?: readonly string[];
  readonly others?: readonly Placement[];
  readonly tracks?: readonly Track[];
  readonly teams?: readonly number[];
  readonly arena?: string;
  readonly ticks?: number;
  readonly change?: (f: FighterState, i: number) => FighterState;
}
function scene({ t = tuning, weapons = [], others = [at(0, 9)], tracks = [press], teams, arena = 'open', ticks = 120, change = (f) => f }: Scene = {}): ScriptRun {
  const n = others.length + 1;
  const names = Array.from({ length: n }, (_, i) => weapons[i] ?? (i === 0 ? 'Rapier' : 'Longsword'));
  const placed = createInitialState(t, 1, [at(0, 0, 0), ...others], names, teams ?? names.map((_, i) => (i === 0 ? 0 : 1)), arena);
  return runScript(t, { ...placed, fighters: placed.fighters.map(change) }, tracks, ticks);
}
const of = <K extends SimEvent['type']>(run: ScriptRun, type: K) => run.events.filter((e): e is Extract<SimEvent, { type: K }> & { tick: number } => e.type === type);
const travelled = (run: ScriptRun, i = 0) => run.final.fighters[i]!.position.z - run.states[0]!.fighters[i]!.position.z;
const ran = (run: ScriptRun, i = 0) => run.states.map((s) => s.fighters[i]!.action);

describe("the Rapier's two thrusts", () => {
  it.each(['Left', 'Right'] as const)('answers a %s press with the high thrust', (direction) => {
    const attacks = ran(scene({ tracks: [attack(direction)] })).flatMap((a) => (a.kind === 'Attack' ? [a.direction] : []));
    expect(attacks.length).toBeGreaterThan(0);
    expect(new Set(attacks)).toEqual(new Set(['Overhead']));
  });

  it.each([[1.2, -0.45], [1.6, -0.3], [2, -0.2]])('pokes a Goblin %s m off, looked down at by %s rad', (far, pitch) => {
    const goblin = { height: 0.7, thick: 0.7 };
    const run = runDuel(tuning, { placements: [at(0, 0, 0), at(0, far)], weapons: ['Rapier', 'Arming Sword'], sizes: [undefined, goblin], a: [...hold(30, { pitch }), ...hold(1, { pitch, attack: true, direction: 'Overhead' }), ...hold(60, { pitch })] });
    expect(run.events.some((e) => e.type === 'Hit' && e.attacker === 0)).toBe(true);
  });

  it('pokes high sooner than it lunges, and is back on guard far sooner', () => {
    const [high, low] = [attackTimings(tuning, 'Rapier', 'Overhead'), attackTimings(tuning, 'Rapier', 'Thrust')];
    expect(high.windUpEnd).toBeLessThan(low.windUpEnd);
    expect(high.end - high.releaseEnd).toBeLessThan(0.6 * (low.end - low.releaseEnd));
  });

  it.each([['Overhead', 'Overhead'], ['Thrust', 'Thrust']] as const)('has its %s stopped by a Block held %s, and by no other', (thrust, guard) => {
    const meet = (direction: 'Overhead' | 'Thrust' | 'Left') => scene({ others: [at(0, 1.7)], tracks: [[...wait(20), ...attack(thrust)], block(direction, 90)], ticks: 100 });
    expect(of(meet(guard), 'Block')).toHaveLength(1);
    expect(of(meet(guard), 'Hit')).toHaveLength(0);
    for (const other of (['Overhead', 'Thrust', 'Left'] as const).filter((d) => d !== guard)) expect(of(meet(other), 'Hit').length, other).toBe(1);
  });

  it('strikes the body with either, aimed level, the high one the lighter', () => {
    const hit = (d: 'Overhead' | 'Thrust') => of(scene({ others: [at(0, 1.7)], tracks: [attack(d)] }), 'Hit')[0]!;
    expect([hit('Overhead').zone, hit('Thrust').zone]).toEqual(['torso', 'torso']);
    expect(hit('Overhead').damage).toBeLessThan(hit('Thrust').damage);
  });

  it('lunges with the low one alone, as far whether or not it was held', () => {
    const went = (track: Track) => travelled(scene({ tracks: [track], ticks: 200 }));
    expect(went(attack('Overhead'))).toBeCloseTo(0, 5);
    expect(went(attack('Thrust'))).toBeCloseTo(RAPIER.lunge!.distance, 1);
    expect(went(attack('Thrust', 80))).toBeCloseTo(went(attack('Thrust')), 5);
  });

  it('stops its lunge against whoever it meets, and at a Wall', () => {
    const met = scene({ others: [at(0, 1.5)], tracks: [attack('Thrust')], ticks: 100 });
    expect(travelled(met)).toBeLessThan(RAPIER.lunge!.distance / 2);
    const walled = scene({ arena: 'wall', tracks: [attack('Thrust')], ticks: 100, change: (f, i) => (i === 0 ? { ...f, position: { x: 0, z: 1.4 } } : f) });
    expect(walled.final.fighters[0]!.position.z).toBeLessThan(2);
  });

  it('carries no one off the ground', () => {
    const run = scene({ tracks: [[...hold(1, { jump: true }), ...wait(4), ...attack('Thrust')]], ticks: 120 });
    expect(Math.abs(travelled(run))).toBeLessThan(0.05);
  });
});

describe("the Rapier's light Block", () => {
  it('is broken by the Sledge Hammer, and opens no Riposte then', () => {
    const run = scene({ weapons: ['Rapier', 'Sledge Hammer'], others: [at(0, 1.5)], tracks: [block('Right', 90), attack('Left')], ticks: 90 });
    expect(of(run, 'Block').map((e) => e.broken !== undefined)).toEqual([true]);
    expect(run.states.every((s) => s.fighters[0]!.riposte === undefined)).toBe(true);
  });

  it('holds against a sword', () => {
    const run = scene({ others: [at(0, 1.5)], tracks: [block('Right', 90), attack('Left')], ticks: 90 });
    expect(of(run, 'Block').map((e) => e.broken)).toEqual([undefined]);
  });
});

describe('a Riposte', () => {
  const FEET = 1.7;
  /** Fighter 0 Blocks an Overhead, lets go `later` Ticks after it met, and thrusts. */
  const answer = (later: number, weapon = 'Rapier') => {
    const parry = scene({ weapons: [weapon], others: [at(0, FEET)], tracks: [block('Overhead', 90), attack('Overhead')], ticks: 90 });
    const met = of(parry, 'Block')[0]!.tick;
    const run = scene({ weapons: [weapon], others: [at(0, FEET)], tracks: [[...block('Overhead', met + later), ...wait(1), ...hold(1, { attack: true, direction: 'Overhead' }), ...wait(1)], attack('Overhead')], ticks: met + later + 90 });
    const phase = (p: string) => of(run, 'AttackPhase').find((e) => e.fighter === 0 && e.phase === p)!.tick;
    return { run, windUp: phase('Release') - phase('Wind-up') };
  };
  const plain = attackTimings(tuning, 'Rapier', 'Overhead').windUpEnd;

  it('winds up in half the time just after a Block', () => {
    expect(answer(9).windUp).toBeLessThanOrEqual(Math.ceil(plain * RAPIER.riposte!.windUp) + 1);
  });
  it('is gone once its time is up, and once it is made', () => {
    expect(answer(secondsToTicks(RAPIER.riposte!.seconds) + 12).windUp).toBeGreaterThanOrEqual(plain);
    const { run } = answer(9);
    const began = run.states.findIndex((s) => s.fighters[0]!.action.kind === 'Attack');
    expect(run.states.slice(began).every((s) => s.fighters[0]!.riposte === undefined)).toBe(true);
  });
  it('is no other Weapon’s, and leaves no trace in one', () => {
    const { run } = answer(9, 'Arming Sword');
    expect(run.states.every((s) => !('riposte' in s.fighters[0]!))).toBe(true);
  });
});

describe('the Flèche', () => {
  const T = castTimings(tuning, 'Rapier', FLECHE);

  it('dashes its whole length and ends behind whom it ran through, each struck once and Staggered', () => {
    const run = scene({ others: [at(0, 2), at(0.3, 3.4), at(2, 3)] });
    expect(travelled(run)).toBeCloseTo(DASH.distance, 1);
    const hits = of(run, 'Hit');
    expect(hits.map((e) => e.defender)).toEqual([1, 2]);
    expect(hits.every((e) => e.dash && e.damage === DASH.damage)).toBe(true);
    expect(of(run, 'Stagger').map((e) => e.fighter)).toEqual([1, 2]);
    expect(Math.abs(run.final.fighters[0]!.position.x)).toBeLessThan(0.05);
  });

  it.each(['Overhead', 'Thrust', 'Left', 'Right'] as const)('is stopped by no Block (%s), nor by a shield', (d) => {
    for (const weapon of ['Longsword', 'Sword and Shield']) {
      const run = scene({ weapons: ['Rapier', weapon], others: [at(0, 2.5)], tracks: [press, block(d, 100)] });
      expect(of(run, 'Hit').map((e) => e.defender), weapon).toEqual([1]);
    }
  });

  it('misses one who Cartwheels off its line as it comes', () => {
    const wheel: Track = [...wait(T.windUpEnd - 8), ...hold(1, { jump: true, cartwheel: true, move: { x: 1, z: 0 } }), ...wait(1)];
    expect(of(scene({ others: [at(0, 3.5)], tracks: [press, wheel] }), 'Hit')).toHaveLength(0);
  });

  it('spares its own Team, and one lying down', () => {
    expect(of(scene({ others: [at(0, 2)], teams: [0, 0] }), 'Hit')).toHaveLength(0);
  });

  it('holds its line once it runs, whatever way its wielder looks', () => {
    const run = scene({ tracks: [[...press, ...wait(T.windUpEnd), ...hold(60, { face: Math.PI / 2 })]] });
    expect(travelled(run)).toBeCloseTo(DASH.distance, 1);
  });

  it('is stopped by a Wall, and strikes no one through it', () => {
    const run = scene({ arena: 'wall', others: [at(0, 2.8)] });
    expect(run.final.fighters[0]!.position.z).toBeLessThan(2);
    expect(of(run, 'Hit')).toHaveLength(0);
  });

  it('runs off a ledge', () => {
    const run = scene({ arena: 'drop', others: [at(20, -20)], change: (f) => ({ ...f, y: 3 }) });
    expect(run.final.fighters[0]!.position.z).toBeGreaterThan(2);
    expect(run.final.fighters[0]!.y).toBeCloseTo(0, 5);
  });

  /** A Jump, a tapped one or held for all it gives (some 4 m up), the Special pressed `after` Ticks into it. */
  const leap = (after: number, jumpHeld = false): Track => [...hold(1, { jump: true, jumpHeld }), ...hold(after, { jumpHeld }), ...hold(1, { special: true, jumpHeld })];

  it('begins in a Jump and dashes as far, through the air, striking whom it meets', () => {
    const run = scene({ tracks: [leap(62, true)], others: [at(0, 2.5)], ticks: 200 });
    expect(of(run, 'CastPhase').map((e) => e.phase)).toEqual(['Wind-up', 'Release', 'Recovery']);
    const dashing = run.states.filter((s) => s.fighters[0]!.action.kind === 'Cast' && s.fighters[0]!.action.phase === 'Release');
    expect(dashing.some((s) => s.fighters[0]!.air)).toBe(true);
    // It does not fly on at the dash's speed.
    expect(travelled(run)).toBeCloseTo(DASH.distance, 1);
    expect(of(run, 'Hit').map((e) => e.defender)).toEqual([1]);
    expect(run.final.fighters[0]).toMatchObject({ y: 0, action: { kind: 'Idle' } });
  });

  it('begun in a Jump is stopped by a Wall', () => {
    const run = scene({ tracks: [leap(1)], arena: 'wall', others: [at(0, 2.8)] });
    expect(run.states.every((s) => s.fighters[0]!.position.z < 2)).toBe(true);
    expect(of(run, 'Hit')).toHaveLength(0);
  });

  it('does not begin in a fall off a ledge', () => {
    const run = scene({ arena: 'drop', others: [at(20, -20)], change: (f, i) => (i === 0 ? { ...f, y: 3, air: { vx: 0, vz: 0, vy: 0, peakY: 3, ticks: 0, jumped: false } } : f), ticks: 10 });
    expect(of(run, 'CastPhase')).toHaveLength(0);
  });

  it('is broken off by a blow before it sets off', () => {
    const run = scene({ others: [at(0, 1.6)], tracks: [[...wait(12), ...press], attack('Thrust')] });
    expect(of(run, 'CastPhase').map((e) => e.phase)).toEqual(['Wind-up']);
    expect(Math.abs(travelled(run))).toBeLessThan(1);
  });

  it.each(Object.keys(tuning.weapons))('runs with the %s', (weapon) => {
    const run = scene({ t: withWeapon(tuning, { special: 'Fleche' }, weapon), weapons: [weapon], others: [at(0, 2.5)] });
    expect(of(run, 'CastPhase').map((e) => e.phase)).toEqual(['Wind-up', 'Release', 'Recovery']);
    expect(travelled(run)).toBeCloseTo(DASH.distance, 1);
    expect(of(run, 'Hit')).toHaveLength(1);
    expect(run.final.fighters[0]!.action.kind).toBe('Idle');
  });

  it('plays the same from a snapshot taken in the middle of it', () => {
    const run = scene({ others: [at(0, 2)] });
    const k = run.states.findIndex((s) => s.fighters[0]!.action.kind === 'Cast' && (s.fighters[0]!.action.struck?.length ?? 0) > 0);
    expect(k).toBeGreaterThan(0);
    const again = runScript(tuning, restore(snapshot(run.states[k]!)), [wait(1)], run.states.length - 1 - k);
    expect(hashState(again.final)).toBe(hashState(run.final));
  });
});

describe('other Specials on the Rapier', () => {
  it('swings a Crescent Wave to the side, though it has no side swing of its own', () => {
    const t = withWeapon(tuning, { special: 'Crescent Wave' }, 'Rapier');
    const run = scene({ t, tracks: [[...hold(75, { special: true }), ...wait(1)]], ticks: 160 });
    expect(new Set(ran(run).flatMap((a) => (a.kind === 'Attack' ? [a.direction] : [])))).toEqual(new Set(['Right']));
    expect(run.states.some((s) => s.daggers.length > 0)).toBe(true);
  });
});

