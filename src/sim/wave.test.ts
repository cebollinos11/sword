/**
 * Waves (docs/plans/specials.md, Stage 6): what charging one takes and what comes of it, how it is aimed and flies, what it cuts and what stops it. That every
 * Weapon sends one from the press to its end is special.test.ts's; the look of it `waveView.test.ts`'s.
 */
import { describe, expect, it } from 'vitest';
import { loadTuningData, withWeapon, type ArenaGeometry, type TuningData } from '../tuning';
import {
  attack, attackTimings, createInitialState, createMatch, hashState, hold, IDLE_INTENT, NO_MODS, restore, runScript, snapshot, step, stepMatch, storedMods, wait, waveLineCount, waveOffset,
  type DaggerState, type FighterState, type Intent, type MatchState, type Placement, type ScriptRun, type SimEvent, type Track,
} from './index';
import { length, sub } from './vec';
import { wholeSpecials } from './wholeSpecials.testdata';

const base = wholeSpecials(loadTuningData());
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
  long: place('long', { walk: [square('floor', -30, -30, 30, 60)] }),
  cliff: place('cliff', { walk: stairs(0.6) }),
  ledge: place('ledge', { walk: [square('high', -30, -30, 30, 2, 1.5), square('low', -30, 2, 30, 30)] }),
};
const tuning: TuningData = { ...base, arenas: { ...base.arenas, ...arenas } };
const kind = 'Crescent';
const wave = tuning.projectiles[kind]!;
const arc = wave.arc!;
const at = (x: number, z: number, facing = Math.PI, y?: number): Placement => ({ position: { x, z }, facing, ...(y !== undefined && { y }) });
const T = attackTimings(tuning, 'Longsword', 'Right');
const SECOND = 60;
/** The Tick (counted from the press on Tick 1) the swing of one held just long enough is let go on, its wave with it. */
const LEAVES = SECOND + 2;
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
/** The button held from the first Tick until "LEAVES", with whatever else goes with it. */
const charge = (more: Partial<Intent> = {}, held = SECOND + 1): Track => seq(hold(held, { special: true, ...more }), hold(1, more));
const CHARGE = charge();
/** A low swing: crouched for long enough first, and through it. */
const lowSwing: Track = seq(charge({ crouch: true }), hold(60, { crouch: true }));
/** Fighter 0 charging a wave from the first Tick, and others in its way. */
function scene({ t = tuning, weapons = [], others = [at(0, 5)], tracks = [CHARGE], teams = [0, 1, 1, 1], arena = 'open', ticks = 180, y = 0, change = (f) => f }: Scene = {}): ScriptRun {
  const names = [0, ...others].map((_, i) => weapons[i] ?? 'Longsword');
  const placed = createInitialState(t, 1, [at(0, 0, 0, y), ...others], names, teams.slice(0, names.length), arena);
  return runScript(t, { ...placed, fighters: placed.fighters.map((f, i) => change(f, i)) }, tracks, ticks);
}
const of = <K extends SimEvent['type']>(run: ScriptRun, type: K) => run.events.filter((e): e is Extract<SimEvent, { type: K }> & { tick: number } => e.type === type);
const waves = (run: ScriptRun): DaggerState[] => run.states.flatMap((s) => s.daggers);
const cut = (run: ScriptRun) => of(run, 'DaggerHit').map((e) => e.defender);
const HP = tuning.fighter.maxHp;
const lost = (run: ScriptRun, i = 1) => HP - run.final.fighters[i]!.hp;

describe('charging it', () => {
  const me = (run: ScriptRun, tick: number) => run.states[tick]!.fighters[0]!;

  it('winds up a Right swing for as long as the button is held, armed after a second; let go, the swing sends it on the first Tick of its Release', () => {
    for (const held of [SECOND + 1, SECOND + 60]) {
      const run = scene({ tracks: [charge({}, held)], ticks: 260 });
      expect(me(run, held).action).toMatchObject({ kind: 'Attack', direction: 'Right', phase: 'Wind-up', wave: { ticks: SECOND } });
      expect(of(run, 'WaveCharge')).toMatchObject([{ phase: 'Charging', tick: 1 }, { phase: 'Armed', tick: SECOND + 1 }]);
      expect(of(run, 'WaveSent')).toEqual([{ type: 'WaveSent', fighter: 0, name: 'Crescent Wave', kind, swing: 'Right', low: false, tick: held + 1 }]);
      expect(of(run, 'AttackPhase').find((e) => e.phase === 'Release')!.tick).toBe(held + 1);
      const [first] = waves(run);
      expect(first).toMatchObject({ kind, owner: 0, team: 0, wave: { swing: 'Right' } });
      expect(first!.position.y).toBeCloseTo(arc.high);
      expect(first!.velocity.z).toBeCloseTo(wave.speed);
      expect(cut(run)).toEqual([1]);
      expect(run.final.fighters[0]!.action.kind).toBe('Idle');
    }
  });

  it('let go sooner than that does nothing, and costs nothing', () => {
    for (const held of [1, 30, SECOND]) {
      const run = scene({ tracks: [charge({}, held)], others: [at(0, 1.5)], change: (f, i) => (i === 0 ? { ...f, rage: { points: 60 } } : f) });
      expect(of(run, 'WaveCharge').map((e) => e.phase), `${held}`).toEqual(['Charging', 'Cancelled']);
      expect(run.events.some((e) => e.type === 'WaveSent' || e.type === 'Hit')).toBe(false);
      expect(me(run, held + 1).action.kind).toBe('Idle');
      expect(run.final.fighters[0]!.rage!.points).toBe(60);
    }
  });

  it('is committed: attack, block, a kick and a Feint do nothing to it', () => {
    for (const more of [{ attack: true, direction: 'Overhead' }, { block: true, direction: 'Left' }, { kick: true }] as const) {
      const run = scene({ tracks: [seq(hold(20, { special: true }), hold(1, { special: true, ...more }), hold(40, { special: true }), wait(1))] });
      expect(of(run, 'WaveSent').map((e) => e.tick), JSON.stringify(more)).toEqual([LEAVES]);
    }
  });

  it('a blow breaks it off, unspent; one Blocked or Chambered as it swings has sent it already', () => {
    const hit = scene({ others: [at(0, 1.4)], tracks: [charge(), attack('Overhead')], change: (f, i) => (i === 0 ? { ...f, rage: { points: 60 } } : f) });
    expect(of(hit, 'Stagger')[0]).toMatchObject({ fighter: 0 });
    expect(hit.states[LEAVES]!.fighters[0]!.rage!.points).toBeGreaterThanOrEqual(60);
    expect(of(hit, 'WaveSent').some((e) => e.tick <= LEAVES)).toBe(false);
    const blocked = scene({ others: [at(0, 1.5)], tracks: [CHARGE, hold(180, { block: true, direction: 'Left' })] });
    expect(of(blocked, 'Block').length).toBe(1);
    expect(of(blocked, 'WaveSent').length).toBe(1);
    // The wave cuts one who Blocks the blade, whose Block holds.
    expect(cut(blocked)).toEqual([1]);
    expect(lost(blocked)).toBeCloseTo(wave.damage);
    expect(of(blocked, 'Stagger').map((e) => e.fighter)).toEqual([0]);
  });

  it('costs its Rage as it leaves, and earns none by the swing or what it cuts; without the Rage it does not begin', () => {
    const { cost } = tuning.specials.specials['Crescent Wave']!;
    const run = scene({ others: [at(0, 1.4), at(0, 4)], change: (f, i) => (i === 0 ? { ...f, rage: { points: cost + 10 } } : f) });
    expect(me(run, LEAVES - 1).rage!.points).toBe(cost + 10);
    expect(me(run, LEAVES).rage!.points).toBe(10);
    expect(of(run, 'Hit').length).toBe(1);
    expect(cut(run)).toEqual([1, 2]);
    expect(run.final.fighters[0]!.rage!.points).toBe(10);
    const poor = scene({ change: (f, i) => (i === 0 ? { ...f, rage: { points: cost - 1 } } : f) });
    expect(of(poor, 'WaveCharge')).toEqual([]);
    expect(of(poor, 'RageDenied').length).toBe(1);
  });
});

describe('aiming it', () => {
  /** A sight from behind and over the shoulder of Fighter 0, through `target`. */
  const sight = (x: number, y: number, z: number, from = { x: -0.5, y: 2, z: -2.5 }) => {
    const d = sub({ x, y, z }, from);
    const l = length(d);
    return { from, dir: { x: d.x / l, y: d.y / l, z: d.z / l } };
  };

  it('flies at what the crosshair is on, up, down and to a side, whatever way its Fighter faces', () => {
    for (const [x, z, y] of [[0, 12, 0], [3, 9, 0], [0, 8, 2.5], [-2, 10, -1.5]] as const) {
      const t: TuningData = { ...tuning, arenas: { ...tuning.arenas, perch: place('perch', { walk: [square('mine', -30, -30, 30, 4), square('theirs', -30, 6, 30, 30, y)] }) } };
      const run = scene({ t, arena: 'perch', others: [at(x, z, Math.PI, y)], tracks: [charge({ sight: sight(x, y + 1.1, z) })], ticks: 260 });
      expect(cut(run), `${x}, ${y}, ${z}`).toEqual([1]);
    }
  });

  it('follows the sight until it is let go: the last one counts', () => {
    const run = scene({ others: [at(-4, 9), at(4, 9)], tracks: [seq(hold(SECOND + 1, { special: true, sight: sight(-4, 1.1, 9) }), hold(1, { sight: sight(4, 1.1, 9) }))] });
    expect(cut(run)).toEqual([2]);
  });

  it('without a sight it flies along its facing and pitch', () => {
    const run = scene({ others: [at(20, 20)], tracks: [seq(hold(SECOND + 1, { special: true, pitch: 0.3 }), hold(1, { pitch: 0.3 }))] });
    const { velocity: v } = waves(run)[0]!;
    expect(Math.atan2(v.y, v.z)).toBeCloseTo(0.3, 2);
    expect(length(v)).toBeCloseTo(wave.speed);
  });

  it('aimed at the ground it breaks there', () => {
    const run = scene({ others: [at(9, 9)], tracks: [charge({ sight: sight(0, 0, 6) })] });
    const [end] = of(run, 'WaveBroken').filter((e) => e.ended);
    expect(end!.point).toMatchObject({ x: expect.closeTo(0, 1) as number, y: expect.closeTo(0, 1) as number, z: expect.closeTo(6, 0) as number });
    expect(run.final.daggers).toEqual([]);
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

  it('straight on, for 40 m and more, and out', () => {
    const run = scene({ arena: 'long', others: [at(9, 9)], ticks: 320 });
    const all = waves(run);
    expect(all.at(-1)!.position.z).toBeGreaterThan(40);
    for (const d of all) {
      expect(d.position.x).toBeCloseTo(0);
      expect(d.position.y).toBeCloseTo(arc.high);
    }
    expect(of(run, 'WaveBroken')).toEqual([]);
    expect(run.final.daggers).toEqual([]);
  });

  it('flies on level off a ledge, and breaks on a slope or a step that rises into it', () => {
    const off = waves(scene({ arena: 'ledge', others: [at(20, 20)], y: 1.5 }));
    expect(off.at(-1)!.position.z).toBeGreaterThan(9);
    for (const d of off) expect(d.position.y).toBeCloseTo(1.5 + arc.high);
    for (const arena of ['slope', 'cliff']) {
      const run = scene({ arena, others: [at(20, 20)], tracks: [lowSwing] });
      const [end] = of(run, 'WaveBroken').filter((e) => e.ended);
      expect(end!.point.z, arena).toBeGreaterThan(1.8);
      expect(end!.point.z, arena).toBeLessThan(3.2);
      expect(run.final.daggers).toEqual([]);
    }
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
      let s = scene({ others: [at(0, 4)], ticks: 1, tracks: [wait(1)] }).states[0]!;
      let hit = false;
      for (let k = 0; k < LEAVES + 60; k++) {
        s = step(s, [{ ...IDLE_INTENT, special: k < LEAVES - 1 }, IDLE_INTENT], tuning, shut ? [wall('door', -2, 3, 2, 3)] : []);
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
      const run = scene({ others: [at(0, z)], ticks: 240 });
      const free = run.states.findIndex((s, i) => i > LEAVES && s.fighters[1]!.action.kind === 'Idle' && run.states[i - 1]!.fighters[1]!.action.kind === 'Stagger');
      const ready = run.states.findIndex((s, i) => i > LEAVES && s.fighters[0]!.action.kind === 'Idle');
      expect(free - ready, `at ${z} m`).toBeLessThan(T.windUpEnd);
    }
  });

  it('cuts one its swing cuts too: more than either, but no kill from full health by a blow to the body', () => {
    for (const weapon of Object.keys(tuning.weapons)) {
      const t = withWeapon(tuning, { special: 'Crescent Wave' }, weapon);
      for (const z of [1, 1.4]) {
        const run = scene({ t, weapons: [weapon], others: [at(0, z)] });
        expect(cut(run), weapon).toEqual([1]);
        expect(lost(run), weapon).toBeGreaterThanOrEqual(wave.damage);
        expect(run.final.fighters[1]!.death, weapon).toBeUndefined();
        expect(run.final.fighters[1]!.hp, weapon).toBeGreaterThan(0);
      }
    }
  });

  it('fells one in the air, as a blow does', () => {
    const leap = seq(wait(LEAVES + 10), hold(1, { jump: true }));
    const run = scene({ others: [at(0, 5)], tracks: [CHARGE, leap] });
    expect(cut(run)).toEqual([1]);
    expect(run.states.some((s) => s.fighters[1]!.action.kind === 'Knockdown')).toBe(true);
  });

  it('is on its way whatever becomes of its sender', () => {
    const run = scene({ others: [at(0, 7), at(0, -1.5, 0)], tracks: [CHARGE, wait(1), seq(wait(LEAVES - 18), attack('Overhead'))] });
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
    expect(cut(scene({ tracks: [CHARGE, duck] }))).toEqual([]);
    expect(cut(scene({ tracks: [lowSwing, duck] }))).toEqual([1]);
    expect(of(scene({ tracks: [lowSwing] }), 'WaveSent')).toMatchObject([{ low: true }]);
    expect(cut(scene({ tracks: [CHARGE, from(0, { crouch: true })], others: [at(0, 1.6)] }))).toEqual([]);
  });

  it('says so, once, when a high one was ducked; not of one it cut, one off to its side, or one who Jumped a low one', () => {
    const ducked = (s: Scene) => of(scene(s), 'Ducked').map((e) => [e.fighter, e.by]);
    const duck = from(LEAVES, { crouch: true });
    expect(ducked({ tracks: [CHARGE, duck] })).toEqual([[1, 0]]);
    expect(ducked({ tracks: [CHARGE, duck, duck], others: [at(0, 5), at(0, 7)] })).toEqual([[1, 0], [2, 0]]);
    expect(ducked({ tracks: [CHARGE] })).toEqual([]);
    expect(ducked({ tracks: [lowSwing, duck] })).toEqual([]);
    expect(ducked({ tracks: [CHARGE, duck], others: [at(6, 5)] })).toEqual([]);
    expect(ducked({ tracks: [CHARGE, duck], teams: [0, 0] })).toEqual([]);
  });

  it('a low one passes under a Jump, a high one does not', () => {
    const jump = (before: number, z = 5): Track => { const on = Math.round(LEAVES + flight(z) - before); return from(on, { jump: true }, on + 1); };
    expect(cut(scene({ tracks: [lowSwing, jump(16)] }))).toEqual([]);
    expect(cut(scene({ tracks: [CHARGE, jump(16)] }))).toEqual([1]);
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
    const table = [3, 5, 7].map((z) => [z, latest(z, duck, CHARGE), latest(z, jump, lowSwing)]);
    // At 3 m the charge must be read; at 5 m a quick eye, and at 7 m anyone's, has seen it fly.
    expect(table).toEqual([[3, 7, 3], [5, 18, 14], [7, 28, 25]]);
  });

  it('only a shield Blocks it, and it goes no further than that', () => {
    const guard = hold(180, { block: true, direction: 'Left' });
    expect(cut(scene({ tracks: [CHARGE, guard] }))).toEqual([1]);
    for (const tracks of [[CHARGE, guard], [lowSwing, guard]]) {
      const run = scene({ weapons: ['Longsword', 'Sword and Shield'], others: [at(0, 4), at(0, 6)], tracks });
      expect(of(run, 'DaggerBlocked')).toMatchObject([{ defender: 1, thrower: 0 }]);
      expect(cut(run)).toEqual([]);
      expect(run.final.fighters.slice(1).map((f) => f.hp)).toEqual([HP, HP]);
    }
    // Not from behind.
    expect(cut(scene({ weapons: ['Longsword', 'Sword and Shield'], others: [at(0, 4, 0)], tracks: [CHARGE, guard] }))).toEqual([1]);
  });
});

describe('with other Specials, armour and mods', () => {
  it('an Aegis takes it, a Life Link heals nothing by it, and Hellfire does not get it past a shield', () => {
    const until = 1000;
    const aegis = scene({ change: (f, i) => (i === 1 ? { ...f, special: { name: 'Aegis', weapon: f.weapon, until } } : f) });
    expect(lost(aegis)).toBe(0);
    // (One Special at a time: what it sent before may still be flying.)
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
    const killed = scene({ change: (f, i) => (i === 1 ? { ...f, hp: 5 } : { ...f, rage: { points: 60 } }) });
    expect(of(killed, 'Death')).toMatchObject([{ fighter: 1 }]);
    expect(killed.states[LEAVES + 40]!.fighters[0]!.rage!.points).toBeLessThanOrEqual(60 - tuning.specials.specials['Crescent Wave']!.cost);
  });
});

describe('state, rollback and a new Duel', () => {
  const begin = (): MatchState => createMatch(tuning, { bestOf: 3, arena: 'circle', distance: 6, weapons: ['Longsword', 'Longsword'], metered: [0] });
  const rich = (m: MatchState): MatchState => ({ ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === 0 ? { ...f, rage: { points: 60 } } : f)) } });
  const play = (m: MatchState, tick: number): MatchState => stepMatch(m, [{ ...IDLE_INTENT, ...(tick < LEAVES && { special: true }) }, IDLE_INTENT], tuning);

  it('leaves no trace of itself when unused', () => {
    expect(JSON.stringify(rich(begin()))).not.toContain('wave');
  });

  it('comes out the same from any Tick it is restored at', () => {
    const states = [rich(begin())];
    for (let tick = 1; tick <= 130; tick++) states.push(play(states.at(-1)!, tick));
    expect(states.some((s) => s.duel.daggers.some((d) => d.wave))).toBe(true);
    for (const from of [3, 30, 61, 62, 75, 100]) {
      let m = restore(snapshot(states[from]!)) as MatchState;
      m = JSON.parse(JSON.stringify(m)) as MatchState;
      for (let tick = from + 1; tick <= 130; tick++) m = play(m, tick);
      expect(hashState(m.duel), `from ${from}`).toBe(hashState(states[130]!.duel));
    }
  });
});
