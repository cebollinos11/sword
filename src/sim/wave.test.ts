/**
 * Waves (docs/plans/specials.md, Stage 6): which swing sends one and which does not, how it flies over the ground, what it cuts and what stops it. That every
 * Weapon sends one from the press to its end is special.test.ts's; the look of it `waveView.test.ts`'s.
 */
import { describe, expect, it } from 'vitest';
import { loadTuningData, withWeapon, type ArenaGeometry, type TuningData } from '../tuning';
import {
  attack, attackTimings, createInitialState, createMatch, disarmFighter, fighterPose, hitZoneCapsules, hashState, hold, IDLE_INTENT, NO_MODS, restore, runScript, snapshot, step, stepMatch, storedMods, wait, waveLineCount, waveOffset,
  type DaggerState, type FighterState, type Intent, type MatchState, type Placement, type ScriptRun, type SimEvent, type Track,
} from './index';
import { length, sub } from './vec';

const base = loadTuningData();
const corner = (x: number, z: number, y = 0) => ({ x, y, z });
const square = (id: string, x0: number, z0: number, x1: number, z1: number, y = 0, far = y) => ({ id, points: [corner(x0, z0, y), corner(x0, z1, far), corner(x1, z1, far), corner(x1, z0, y)] });
const wall = (id: string, x0: number, z0: number, x1: number, z1: number, top = 3) => ({ id, a: { x: x0, z: z0 }, b: { x: x1, z: z1 }, bottom: 0, top });
/** One script after another, and one that says what to do on each Tick. */
const seq = (...tracks: Track[]): Track => tracks.flat();
const each = (at: (tick: number) => Partial<Intent>, ticks = 300): Track => Array.from({ length: ticks }, (_, t) => ({ ticks: 1, intent: at(t) }));
const place = (name: string, more: Partial<ArenaGeometry>): ArenaGeometry => ({ name, walk: [square('floor', -30, -30, 30, 30)], walls: [], spawns: [], ...more });
const stairs = (rise: number) => [square('low', -30, -30, 30, 2), ...[1, 2, 3, 4].map((k) => square(`s${k}`, -30, 2 + (k - 1) * 0.5, 30, 2 + k * 0.5, rise * k)), square('top', -30, 4, 30, 30, rise * 4)];
const arenas: Record<string, ArenaGeometry> = {
  open: place('open', {}),
  wall: place('wall', { walls: [wall('w', -9, 3, 9, 3)] }),
  lowWall: place('lowWall', { walls: [wall('w', -9, 3, 9, 3, 0.9)] }),
  // A corner that reaches into its way from the side of -x (the right of one facing +z).
  corner: place('corner', { walls: [wall('w', -9, 3, -0.4, 3), wall('e', -0.4, 3, -0.4, 3.5)] }),
  // A post thinner than the space between two of its lines, right in its way at x = 0.6.
  post: place('post', { walls: [wall('p', 0.6, 3, 0.6, 3.05)] }),
  slope: place('slope', { walk: [square('low', -30, -30, 30, 2), square('ramp', -30, 2, 30, 6, 0, 2), square('top', -30, 6, 30, 30, 2)] }),
  descent: place('descent', { walk: [square('low', -30, -30, 30, 2, 2), square('ramp', -30, 2, 30, 6, 2, 0), square('top', -30, 6, 30, 30)] }),
  stairs: place('stairs', { walk: stairs(0.25) }),
  cliff: place('cliff', { walk: stairs(0.6) }),
  ledge: place('ledge', { walk: [square('high', -30, -30, 30, 2, 1.5), square('low', -30, 2, 30, 30)] }),
};
const tuning: TuningData = { ...base, arenas: { ...base.arenas, ...arenas } };
const kind = 'Crescent';
const wave = tuning.projectiles[kind]!;
const arc = wave.arc!;
const ON = { special: { name: 'Crescent Wave' } } as const;
const at = (x: number, z: number, facing = Math.PI, y?: number): Placement => ({ position: { x, z }, facing, ...(y !== undefined && { y }) });
const T = attackTimings(tuning, 'Longsword', 'Left');
/** The Tick (counted from the press on Tick 1) a side swing's Release begins on, its wave with it. */
const LEAVES = T.windUpEnd + 2;
/** How long (Ticks) a wave takes to be `z` m before the one who sent it. */
const flight = (z: number): number => (z - 0.55) / wave.speed / (1 / 60);

interface Scene {
  readonly t?: TuningData;
  readonly weapons?: readonly string[];
  readonly others?: readonly Placement[];
  readonly tracks?: readonly Track[];
  readonly teams?: readonly number[];
  readonly arena?: string;
  readonly ticks?: number;
  /** The ground Fighter 0 starts on. */
  readonly y?: number;
  readonly change?: (f: FighterState, i: number) => FighterState;
}
const LEFT = attack('Left');
/** A low swing: crouched for long enough first, and through it. */
const lowSwing: Track = [{ ticks: 1, intent: { crouch: true, attack: true, direction: 'Left' } }, { ticks: 60, intent: { crouch: true } }];
/** Fighter 0 with a wave on swinging on the first Tick, and others in its way. */
function scene({ t = tuning, weapons = [], others = [at(0, 5)], tracks = [LEFT], teams = [0, 1, 1, 1], arena = 'open', ticks = 120, y = 0, change = (f) => f }: Scene = {}): ScriptRun {
  const names = [0, ...others].map((_, i) => weapons[i] ?? 'Longsword');
  const placed = createInitialState(t, 1, [at(0, 0, 0, y), ...others], names, teams.slice(0, names.length), arena);
  return runScript(t, { ...placed, fighters: placed.fighters.map((f, i) => change(i === 0 ? { ...f, ...ON } : f, i)) }, tracks, ticks);
}
const of = <K extends SimEvent['type']>(run: ScriptRun, type: K) => run.events.filter((e): e is Extract<SimEvent, { type: K }> & { tick: number } => e.type === type);
const waves = (run: ScriptRun): DaggerState[] => run.states.flatMap((s) => s.daggers);
const cut = (run: ScriptRun) => of(run, 'DaggerHit').map((e) => e.defender);
const HP = tuning.fighter.maxHp;
const lost = (run: ScriptRun, i = 1) => HP - run.final.fighters[i]!.hp;

describe('which swing sends the wave', () => {
  it('a Left or a Right, on the first Tick of its Release, the way it faces, tilted as it swings', () => {
    for (const direction of ['Left', 'Right'] as const) {
      const run = scene({ tracks: [attack(direction)] });
      expect(of(run, 'WaveSent')).toEqual([{ type: 'WaveSent', fighter: 0, name: 'Crescent Wave', kind, swing: direction, low: false, tick: LEAVES }]);
      expect(of(run, 'AttackPhase').find((e) => e.phase === 'Release')!.tick).toBe(LEAVES);
      const [first] = waves(run);
      expect(first).toMatchObject({ kind, owner: 0, team: 0, wave: { height: arc.high, swing: direction } });
      expect(first!.velocity.x).toBeCloseTo(0);
      expect(first!.velocity.z).toBeCloseTo(wave.speed);
      expect(run.final.fighters[0]!.special).toBeUndefined();
      // The end the swing starts at (its left for a Left) flies the higher.
      const [left, right] = [-1, 1].map((u) => waveOffset(arc, first!.velocity, direction, u));
      expect(Math.sign(left!.y - right!.y)).toBe(direction === 'Left' ? 1 : -1);
    }
  });

  it('an Overhead or a Thrust neither sends nor spends it', () => {
    for (const direction of ['Overhead', 'Thrust'] as const) {
      const run = scene({ tracks: [attack(direction)], others: [at(0, 1.6)] });
      expect(of(run, 'Hit').length, direction).toBe(1);
      expect(of(run, 'WaveSent')).toEqual([]);
      expect(run.final.fighters[0]!.special).toEqual(ON.special);
    }
  });

  it('a Feint keeps it on, for the swing it goes into: another side swing sends it, a Block or an Overhead does not', () => {
    const into = (direction: Intent['direction'], more: Partial<Intent> = { attack: true }): Track => seq(attack('Left'), wait(7), hold(1, { ...more, direction }));
    expect(of(scene({ tracks: [into('Right')] }), 'WaveSent').map((e) => e.swing)).toEqual(['Right']);
    for (const track of [into('Overhead'), into('Left', { block: true })]) {
      const run = scene({ tracks: [track] });
      expect(of(run, 'WaveSent')).toEqual([]);
      expect(run.final.fighters[0]!.special).toEqual(ON.special);
    }
  });

  it('a Whiff Chain into a side swing sends it, after an Overhead that did not', () => {
    const chain = seq(attack('Overhead'), wait(45), hold(60, { attack: true, direction: 'Right' }));
    const run = scene({ tracks: [chain], ticks: 200 });
    const released = of(run, 'AttackPhase').filter((e) => e.fighter === 0 && e.phase === 'Release');
    expect(released.map((e) => e.direction).slice(0, 2)).toEqual(['Overhead', 'Right']);
    expect(of(run, 'WaveSent').map((e) => e.tick)).toEqual([released[1]!.tick]);
  });

  it('a swing broken off in its Wind-up keeps it on; one Blocked, Chambered or Traded has sent it already', () => {
    // Hit by a faster swing.
    const hit = scene({ weapons: ['Longsword', 'Longsword'], others: [at(0, 1.4)], tracks: [seq(wait(18), LEFT), attack('Overhead')] });
    expect(of(hit, 'Stagger')[0]).toMatchObject({ fighter: 0 });
    expect(of(hit, 'WaveSent')).toEqual([]);
    expect(hit.final.fighters[0]!.special).toEqual(ON.special);
    const blocked = scene({ others: [at(0, 1.5)], tracks: [LEFT, hold(60, { block: true, direction: 'Right' })] });
    expect(of(blocked, 'Block').length).toBe(1);
    expect(of(blocked, 'WaveSent').length).toBe(1);
    // The wave cuts one who Blocks the blade, whose Block holds.
    expect(cut(blocked)).toEqual([1]);
    expect(lost(blocked)).toBeCloseTo(wave.damage);
    expect(of(blocked, 'Stagger').map((e) => e.fighter)).toEqual([0]);
    const chambered = scene({ others: [at(0, 1.5)], tracks: [LEFT, seq(wait(LEAVES + 3), attack('Right'))] });
    expect(of(chambered, 'WaveSent').length).toBe(1);
  });

  it('costs its Rage as it leaves, and earns none by what it cuts', () => {
    const { cost } = tuning.specials.specials['Crescent Wave']!;
    const run = scene({ change: (f, i) => (i === 0 ? { ...f, rage: { points: cost + 10, idle: 0 } } : f) });
    expect(run.states[LEAVES - 1]!.fighters[0]!.rage!.points).toBe(cost + 10);
    expect(run.states[LEAVES]!.fighters[0]!.rage!.points).toBe(10);
    expect(cut(run)).toEqual([1]);
    expect(run.final.fighters[0]!.rage!.points).toBeLessThanOrEqual(10);
  });

  it('stays on without the Rage for it, and through a Sheathe, but goes with the Weapon', () => {
    const poor = scene({ change: (f, i) => (i === 0 ? { ...f, rage: { points: 5, idle: 0 } } : f) });
    expect(of(poor, 'WaveSent')).toEqual([]);
    expect(poor.final.fighters[0]!.special).toEqual(ON.special);
    const away = scene({ tracks: [hold(1, { sheathe: true })] });
    expect(away.final.fighters[0]).toMatchObject({ sheathed: true, ...ON });
    let s = createInitialState(tuning, 1, [at(0, 0, 0), at(0, 5)], ['Longsword', 'Longsword'], [0, 1], 'open');
    s = { ...s, fighters: s.fighters.map((f, i) => (i === 0 ? { ...f, ...ON } : f)) };
    s = { ...s, fighters: s.fighters.map((f, i) => (i === 0 ? disarmFighter(s.fighters, 0, 1, s.tick, arenas.open!, tuning, () => {}) : f)) };
    s = step(s, [IDLE_INTENT, IDLE_INTENT], tuning);
    expect(s.fighters[0]!.special).toBeUndefined();
    expect(s.events).toContainEqual({ type: 'Primed', fighter: 0, on: false, wave: true });
  });
});

describe('how it flies', () => {
  it('is as wide and as bowed as its arc says, its lines closer than any limb is thick', () => {
    const v = { x: 0, y: 0, z: 1 };
    const n = waveLineCount(arc);
    const points = Array.from({ length: n }, (_, k) => waveOffset(arc, v, 'Left', (2 * k) / (n - 1) - 1));
    expect(points[(n - 1) / 2]).toEqual({ x: expect.closeTo(0), y: expect.closeTo(0), z: expect.closeTo(0) });
    expect(Math.abs(points[0]!.x - points[n - 1]!.x)).toBeCloseTo(arc.width);
    expect(points[0]!.z).toBeCloseTo(-arc.bow);
    const thinnest = 2 * Math.min(...Object.values(tuning.hitZones).map((z) => z.radius));
    for (let k = 1; k < n; k++) expect(length(sub(points[k]!, points[k - 1]!))).toBeLessThan(thinnest + 2 * wave.radius);
  });

  it('straight on for its range, and out', () => {
    const run = scene({ others: [at(9, 9)] });
    const all = waves(run);
    expect(all.at(-1)!.position.z).toBeGreaterThan(9.5);
    expect(all.at(-1)!.position.z).toBeLessThan(11);
    for (const d of all) {
      expect(d.position.x).toBeCloseTo(0);
      expect(d.position.y).toBeCloseTo(arc.high);
    }
    expect(of(run, 'WaveBroken')).toEqual([]);
    expect(run.final.daggers).toEqual([]);
  });

  it('follows a slope up and down, and stairs, at its height over them', () => {
    const over = (arena: string, ground: (z: number) => number, slack: number) => {
      const run = scene({ arena, others: [at(20, 20)], y: ground(0) });
      expect(of(run, 'WaveBroken'), arena).toEqual([]);
      const flown = waves(run);
      expect(flown.at(-1)!.position.z, arena).toBeGreaterThan(9);
      for (const d of flown) expect(Math.abs(d.position.y - arc.high - ground(d.position.z)), `${arena} at ${d.position.z}`).toBeLessThanOrEqual(slack);
    };
    const ramp = (z: number) => Math.min(2, Math.max(0, (z - 2) / 2));
    over('slope', ramp, 0.02);
    over('descent', (z) => 2 - ramp(z), 0.02);
    over('stairs', (z) => 0.25 * Math.min(4, Math.max(0, Math.floor((z - 2) / 0.5) + 1)), 0.26);
  });

  it('flies on level off a ledge, and dies on a rise too high for it', () => {
    const off = waves(scene({ arena: 'ledge', others: [at(20, 20)], y: 1.5 }));
    expect(off.at(-1)!.position.z).toBeGreaterThan(9);
    for (const d of off) expect(d.position.y).toBeCloseTo(1.5 + arc.high);
    // (A step it cannot take it meets as a Wall: a low one at the first, a high one flies over that and meets a later one.)
    const low = scene({ arena: 'cliff', others: [at(20, 20)], tracks: [lowSwing] });
    const [end] = of(low, 'WaveBroken').filter((e) => e.ended);
    expect(end!.point.z).toBeCloseTo(1.9, 0);
    expect(low.final.daggers).toEqual([]);
  });

  it('dies on a Wall, on whose far side nobody is cut, a low Wall stopping only a low one', () => {
    const over = { others: [at(0, 4)] };
    const stopped = scene({ arena: 'wall', ...over });
    expect(cut(stopped)).toEqual([]);
    expect(of(stopped, 'WaveBroken').filter((e) => e.ended)).toMatchObject([{ kind, point: { z: expect.closeTo(3, 1) as number }, direction: { z: 1 } }]);
    expect(cut(scene({ arena: 'lowWall', ...over }))).toEqual([1]);
    expect(cut(scene({ arena: 'lowWall', ...over, tracks: [lowSwing] }))).toEqual([]);
    // Not even let go of with its Fighter's back to... its face to a Wall.
    const close = scene({ arena: 'wall', others: [at(0, 4)], change: (f, i) => (i === 0 ? { ...f, position: { x: 0, z: 2.6 } } : f) });
    expect(cut(close)).toEqual([]);
    expect(of(close, 'WaveBroken').some((e) => e.ended)).toBe(true);
  });

  it('dies on a shut Door, and flies through once it is open', () => {
    const cuts = (shut: boolean): boolean => {
      let s = scene({ others: [at(0, 4)], ticks: 1 }).states[0]!;
      let hit = false;
      for (let k = 0; k < 90; k++) {
        s = step(s, [{ ...IDLE_INTENT, attack: k === 0, direction: 'Left' }, IDLE_INTENT], tuning, shut ? [wall('door', -2, 3, 2, 3)] : []);
        hit ||= s.events.some((e) => e.type === 'DaggerHit');
      }
      return hit;
    };
    expect([cuts(true), cuts(false)]).toEqual([false, true]);
  });

  it('is shorn of the side a Wall meets, and flies on with the rest', () => {
    const run = scene({ arena: 'corner', others: [at(-0.9, 5), at(0.5, 5)] });
    expect(cut(run)).toEqual([2]);
    expect(of(run, 'WaveBroken').map((e) => e.ended)).toEqual([false]);
    const last = waves(run).at(-1)!;
    expect(last.position.z).toBeGreaterThan(9);
    // The right of one facing +z is -x.
    expect(last.wave!.span![0]).toBe(0);
    expect(last.wave!.span![1]).toBeLessThan(waveLineCount(arc) - 1);
    // A post thinner than the space between two lines does it too.
    expect(waves(scene({ arena: 'post', others: [at(20, 20)] })).at(-1)!.wave!.span![0]).toBeGreaterThan(0);
  });

  it('leaves over the ground under a Jump, not over everybody', () => {
    const leap = seq(hold(1, { jump: true }), attack('Left'));
    const run = scene({ tracks: [leap] });
    const sent = of(run, 'WaveSent');
    expect(sent.length).toBe(1);
    expect(run.states[sent[0]!.tick]!.fighters[0]!.y).toBeGreaterThan(0.2);
    expect(waves(run)[0]!.position.y).toBeCloseTo(arc.high);
    expect(cut(run)).toEqual([1]);
  });
});

describe('what it cuts', () => {
  it('each enemy in its way, once, and on through them; nobody beside it, and no teammate', () => {
    const others = [at(0, 3), at(0.6, 4.5), at(-0.8, 6), at(2.2, 4)];
    const run = scene({ others, teams: [0, 1, 1, 1, 1] });
    expect(cut(run)).toEqual([1, 2, 3]);
    for (const i of [1, 2, 3]) expect(lost(run, i)).toBeCloseTo(wave.damage);
    expect(lost(run, 4)).toBe(0);
    expect(cut(scene({ others: others.slice(0, 2), teams: [0, 0, 1] }))).toEqual([2]);
  });

  it('a body anywhere across its width, at every Tick of its way: nothing slips between two lines, nor past it between two Ticks', () => {
    for (let x = -1.2; x <= 1.21; x += 0.1) expect(cut(scene({ others: [at(x, 3 + (x + 1.2) / 7)] })), `at ${x.toFixed(1)}`).toEqual([1]);
    for (const x of [-1.7, 1.7]) expect(cut(scene({ others: [at(x, 4)] }))).toEqual([]);
  });

  it('does the same wherever it lands (no Hit Zone counts), staggering for half as long as a blade', () => {
    const high = scene();
    const low = scene({ tracks: [lowSwing] });
    expect(lost(high)).toBeCloseTo(wave.damage);
    expect(lost(low)).toBeCloseTo(wave.damage);
    const reeling = (run: ScriptRun) => run.states.filter((s) => s.fighters[1]!.action.kind === 'Stagger').length;
    const full = 30;
    expect(reeling(high)).toBeLessThan(full);
    // Nobody 3 m off or more follows it up: the swinger is still in its own Recovery as the victim is free again.
    for (const z of [3, 5]) {
      const run = scene({ others: [at(0, z)], ticks: 200 });
      const free = run.states.findIndex((s, i) => i > 40 && s.fighters[1]!.action.kind === 'Idle' && run.states[i - 1]!.fighters[1]!.action.kind === 'Stagger');
      const ready = run.states.findIndex((s, i) => i > 5 && s.fighters[0]!.action.kind === 'Idle');
      expect(free - ready, `at ${z} m`).toBeLessThan(T.windUpEnd);
    }
  });

  it('cuts one its swing cuts too: more than either, never a kill from full health', () => {
    for (const weapon of Object.keys(tuning.weapons)) {
      const t = withWeapon(tuning, { special: 'Crescent Wave' }, weapon);
      for (const z of [1, 1.4]) {
        const run = scene({ t, weapons: [weapon], others: [at(0, z)] });
        expect(cut(run), weapon).toEqual([1]);
        expect(lost(run), weapon).toBeGreaterThanOrEqual(wave.damage);
        expect(run.final.fighters[1]!.death, weapon).toBeUndefined();
        expect(run.final.fighters[1]!.hp, weapon).toBeGreaterThan(0.2 * HP);
      }
    }
  });

  it('fells one in the air, as a blow does', () => {
    const leap = seq(wait(LEAVES + 10), hold(1, { jump: true }));
    const run = scene({ others: [at(0, 5)], tracks: [LEFT, leap] });
    expect(cut(run)).toEqual([1]);
    expect(run.states.some((s) => s.fighters[1]!.action.kind === 'Knockdown')).toBe(true);
  });

  it('is on its way whatever becomes of its sender', () => {
    const run = scene({ others: [at(0, 7), at(0, -1.5, 0)], tracks: [LEFT, wait(1), seq(wait(6), attack('Overhead'))] });
    const [felled] = of(run, 'Hit');
    expect(felled).toMatchObject({ defender: 0 });
    expect(felled!.tick).toBeLessThan(of(run, 'DaggerHit')[0]!.tick);
    expect(felled!.tick).toBeGreaterThan(LEAVES);
    expect(cut(run)).toContain(1);
  });
});

describe('getting out of its way', () => {
  const from = (tick: number, more: Partial<Intent>, till = Infinity): Track => each((t) => (t >= tick && t < till ? more : {}));
  it('a high one passes over a crouch, a low one does not', () => {
    const duck = from(LEAVES, { crouch: true });
    expect(cut(scene({ tracks: [LEFT, duck] }))).toEqual([]);
    expect(cut(scene({ tracks: [lowSwing, duck] }))).toEqual([1]);
    expect(of(scene({ tracks: [lowSwing] }), 'WaveSent')).toMatchObject([{ low: true }]);
    expect(cut(scene({ tracks: [LEFT, from(0, { crouch: true })], others: [at(0, 1.6)] }))).toEqual([]);
  });

  it('a low one passes under a Jump, a high one does not', () => {
    const jump = (before: number, z = 5): Track => { const on = Math.round(LEAVES + flight(z) - before); return from(on, { jump: true }, on + 1); };
    expect(cut(scene({ tracks: [lowSwing, jump(16)] }))).toEqual([]);
    expect(cut(scene({ tracks: [LEFT, jump(16)] }))).toEqual([1]);
  });

  /** The latest Tick after it left, `z` m off, on which starting to crouch or tapping Jump still gets one out of its way. */
  const latest = (z: number, dodge: (tick: number) => Track, swing: Track): number => {
    let last = -LEAVES;
    for (let after = -LEAVES + 1; after <= flight(z); after++) if (cut(scene({ others: [at(0, z)], tracks: [swing, dodge(LEAVES + after)] })).length === 0) last = after;
    return last;
  };
  it('leaves time to see it at a distance: the last moments (Ticks) to Duck, or to Jump, after it left', () => {
    const duck = (tick: number) => from(tick, { crouch: true });
    const jump = (tick: number) => from(tick, { jump: true }, tick + 1);
    const table = [3, 5, 7].map((z) => [z, latest(z, duck, LEFT), latest(z, jump, lowSwing)]);
    // At 3 m the Wind-up must be read (T.windUpEnd Ticks more of it); at 5 m a quick eye, and at 7 m anyone's, has seen it fly.
    expect(table).toEqual([[3, 7, 4], [5, 18, 15], [7, 29, 26]]);
  });

  it('only a shield Blocks it, and it goes no further than that', () => {
    const guard = hold(100, { block: true, direction: 'Right' });
    expect(cut(scene({ tracks: [LEFT, guard] }))).toEqual([1]);
    for (const tracks of [[LEFT, guard], [lowSwing, guard]]) {
      const run = scene({ weapons: ['Longsword', 'Sword and Shield'], others: [at(0, 4), at(0, 6)], tracks });
      expect(of(run, 'DaggerBlocked')).toMatchObject([{ defender: 1, thrower: 0 }]);
      expect(cut(run)).toEqual([]);
      expect(run.final.fighters.slice(1).map((f) => f.hp)).toEqual([HP, HP]);
    }
    // Not from behind.
    expect(cut(scene({ weapons: ['Longsword', 'Sword and Shield'], others: [at(0, 4, 0)], tracks: [LEFT, guard] }))).toEqual([1]);
  });
});

describe('with other Specials, armour and mods', () => {
  it('an Aegis takes it, a Life Link heals nothing by it, and Hellfire does not get it past a shield', () => {
    const until = 1000;
    const aegis = scene({ change: (f, i) => (i === 1 ? { ...f, special: { name: 'Aegis', weapon: f.weapon, until } } : f) });
    expect(lost(aegis)).toBe(0);
    // (One Special at a time: with one of these running the wave is off. What it sent before may still be flying.)
    const flying = scene({ ticks: LEAVES + 2 }).final;
    const later = (name: string, weapon = 'Longsword', track: Track = wait(1)) => runScript(tuning, { ...flying, fighters: flying.fighters.map((f, i) => (i === 0 ? { ...f, hp: 40, special: { name, weapon: f.weapon, until } } : { ...f, weapon })) }, [wait(1), track], 60);
    const link = later('Life Link');
    expect(link.events.some((e) => e.type === 'DaggerHit')).toBe(true);
    expect(link.final.fighters[0]!.hp).toBe(40);
    expect(later('Hellfire', 'Sword and Shield', hold(60, { block: true, direction: 'Left' })).events.some((e) => e.type === 'DaggerBlocked')).toBe(true);
  });

  it('armour soaks it as any Hit, the more damage of its sender counts, and a kill by it earns no Rage', () => {
    const poised = scene({ change: (f, i) => (i === 1 ? { ...f, mods: storedMods({ ...NO_MODS, poise: 2 }) } : f) });
    expect(of(poised, 'Poise').length).toBe(1);
    expect(of(poised, 'Stagger')).toEqual([]);
    expect(lost(poised)).toBeCloseTo(wave.damage);
    expect(lost(scene({ change: (f, i) => (i === 0 ? { ...f, mods: storedMods({ ...NO_MODS, damage: 1.5, daggerDamage: 3 }) } : f) }))).toBeCloseTo(wave.damage * 1.5);
    const killed = scene({ change: (f, i) => (i === 1 ? { ...f, hp: 5 } : { ...f, rage: { points: 60, idle: 0 } }) });
    expect(of(killed, 'Death')).toMatchObject([{ fighter: 1 }]);
    expect(killed.states[LEAVES + 40]!.fighters[0]!.rage!.points).toBeLessThanOrEqual(60 - tuning.specials.specials['Crescent Wave']!.cost);
  });
});

describe('state, rollback and a new Duel', () => {
  const G: Partial<Intent> = { special: true };
  const begin = (): MatchState => createMatch(tuning, { bestOf: 3, arena: 'circle', distance: 6, weapons: ['Longsword', 'Longsword'], metered: [0] });
  const rich = (m: MatchState): MatchState => ({ ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === 0 ? { ...f, rage: { points: 60, idle: 0 } } : f)) } });
  const play = (m: MatchState, tick: number): MatchState => stepMatch(m, [{ ...IDLE_INTENT, ...(tick === 1 && G), ...(tick === 4 && { attack: true, direction: 'Left' as const }) }, IDLE_INTENT], tuning);

  it('leaves no trace of itself when unused, and the press that turns it on turns it off, free', () => {
    let m = rich(begin());
    expect(JSON.stringify(m)).not.toContain('wave');
    const run = (press: Partial<Intent>, n: number) => { for (let k = 0; k < n; k++) m = stepMatch(m, [{ ...IDLE_INTENT, ...press }, IDLE_INTENT], tuning); };
    run(G, 1);
    expect(m.duel.events).toContainEqual({ type: 'Primed', fighter: 0, on: true, wave: true });
    run({}, 600);
    expect(m.duel.fighters[0]!.special).toEqual(ON.special);
    run(G, 5);
    expect(m.duel.fighters[0]!.special).toBeUndefined();
    expect(m.duel.fighters[0]!.rage!.points).toBeGreaterThan(20);
  });

  it('comes out the same from any Tick it is restored at', () => {
    const states = [rich(begin())];
    for (let tick = 1; tick <= 90; tick++) states.push(play(states.at(-1)!, tick));
    expect(states.some((s) => s.duel.daggers.some((d) => d.wave))).toBe(true);
    for (const from of [3, 20, 28, 35, 45, 60]) {
      let m = restore(snapshot(states[from]!)) as MatchState;
      m = JSON.parse(JSON.stringify(m)) as MatchState;
      for (let tick = from + 1; tick <= 90; tick++) m = play(m, tick);
      expect(hashState(m.duel), `from ${from}`).toBe(hashState(states[90]!.duel));
    }
  });
});

/** What a drawn body looks like at the height of each wave: the numbers its two heights are set by. */
describe('its two heights', () => {
  it('over a crouch and under a Jump, with room for its radius and its tilt', () => {
    const tilt = (arc.width / 2) * Math.tan((arc.tilt * Math.PI) / 180);
    const crouched = scene({ tracks: [wait(1), hold(200, { crouch: true })], ticks: 60 }).final.fighters[1]!;
    const top = (f: FighterState): number => Math.max(...hitZoneCapsules(fighterPose(f, tuning), tuning).map((c) => Math.max(c.a.y, c.b.y) + c.radius));
    expect(top(crouched)).toBeLessThan(arc.high - tilt - wave.radius + 0.06);
    expect(arc.low + tilt + wave.radius).toBeLessThan(0.6);
  });
});
