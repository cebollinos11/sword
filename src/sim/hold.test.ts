/**
 * Holds (docs/plans/specials.md, Stage 4; ADR 0039): whom one catches and whom not; what ends it; where the held body is, and that no way out of a hold leaves
 * it inside anything; what a throw does. That both holds run with every Weapon and bare hands, from the press to the end, is special.test.ts's.
 */
import { describe, expect, it } from 'vitest';
import { loadTuningData, withWeapon, type ArenaGeometry, type HoldSpecial, type TuningData } from '../tuning';
import {
  arenaOf, attack, catchable, createInitialState, createMatch, disarmFighter, gripOf, hashState, hold, holdPoint, holdTimings, IDLE_INTENT, restore, runScript, secondsToTicks, snapshot, step, stepMatch, storedMods, NO_MODS, throwDistance, wait,
  type FighterState, type Intent, type MatchState, type Placement, type ScriptRun, type SimEvent, type SimState, type Track,
} from './index';
import { knockdown } from './actions';
import { floorDoors } from './delver/doors';
import { arenaTuning, floorArenaName, floorOf } from './delver/world';
import { blockedAt, ceilingAbove, groundBelow } from './ground';
import { wholeSpecials } from './wholeSpecials.testdata';

const base = wholeSpecials(loadTuningData());
const corner = (x: number, z: number, y = 0) => ({ x, y, z });
const square = (id: string, x0: number, z0: number, x1: number, z1: number, y = 0) => ({ id, points: [corner(x0, z0, y), corner(x0, z1, y), corner(x1, z1, y), corner(x1, z0, y)] });
const FLOOR = square('floor', -30, -30, 30, 30);
const place = (name: string, more: Partial<ArenaGeometry>): ArenaGeometry => ({ name, walk: [FLOOR], walls: [], spawns: [], ...more });
const wall = (id: string, z: number, bottom = 0, top = 3) => ({ id, a: { x: -9, z }, b: { x: 9, z }, bottom, top });
const arenas: Record<string, ArenaGeometry> = {
  open: place('open', {}),
  between: place('between', { walls: [wall('w', 0.5)] }),
  behind: place('behind', { walls: [wall('w', -1)] }),
  ahead: place('ahead', { walls: [wall('w', 1.9)] }),
  // A floor over everything: not much higher than a head.
  low: place('low', { walk: [FLOOR, square('upper', -30, -30, 30, 30, 2.3)] }),
  ledge: place('ledge', { walk: [square('low', -30, -30, 30, 0.6, 0), square('high', -30, 0.6, 30, 30, 1)] }),
  cliff: place('cliff', { walk: [square('high', -30, -1.2, 30, 30, 4), square('low', -30, -30, 30, -1.2, 0)] }),
  edge: place('edge', { walk: [square('floor', -30, -1.2, 30, 30)] }),
};
const tuning: TuningData = { ...base, arenas: { ...base.arenas, ...arenas } };
const HOOK = tuning.specials.specials['Hook and Fling'] as HoldSpecial;
const SUPLEX = tuning.specials.specials.Suplex as HoldSpecial;
const T = { hook: holdTimings(tuning, 'Halberd', HOOK), suplex: holdTimings(tuning, 'Longsword', SUPLEX) };
/** The Tick (counted from the press on Tick 1) each catches on, where it can at once. */
const CATCH = { hook: T.hook.windUpEnd + 1, suplex: T.suplex.windUpEnd + 1 };
const FREEZE = tuning.fighter.hitStop!.block;
const G: Partial<Intent> = { special: true };
const block = (direction: Intent['direction'], ticks: number): Track => hold(ticks, { block: true, direction });
const press: Track = hold(1, G);
const MAX = tuning.fighter.maxHp;

const at = (x: number, z: number, facing = Math.PI): Placement => ({ position: { x, z }, facing });
interface Scene {
  readonly t?: TuningData;
  readonly weapons?: readonly string[];
  readonly others?: readonly Placement[];
  readonly tracks?: readonly Track[];
  readonly teams?: readonly number[];
  readonly arena?: string;
  /** The height everyone starts at. */
  readonly y?: number;
  readonly ticks?: number;
  readonly change?: (f: FighterState, i: number) => FighterState;
}
/** Fighter 0, a Halberd in hand, hooking on the first Tick, and others about it. */
function hook({ t = tuning, weapons = ['Halberd', 'Longsword', 'Longsword', 'Longsword'], others = [at(0, 1.8)], tracks = [press], teams = [0, 1, 1, 1], arena = 'open', y = 0, ticks = 240, change = (f) => f }: Scene = {}): ScriptRun {
  const placed = createInitialState(t, 1, [at(0, 0, 0), ...others].map((p) => ({ y, ...p })), weapons.slice(0, others.length + 1), teams.slice(0, others.length + 1), arena);
  return runScript(t, { ...placed, fighters: placed.fighters.map(change) }, tracks, ticks);
}
/** The same bare-handed: a Suplex. */
const suplex = ({ change = (f) => f, ...more }: Scene = {}): ScriptRun =>
  hook({ weapons: ['Longsword', 'Longsword', 'Longsword', 'Longsword'], others: [at(0, 1)], ticks: 420, ...more, change: (f, i) => change(i === 0 ? { ...f, sheathed: true } : f, i) });
const both = [
  ['Hook and Fling', hook, CATCH.hook, 1.8],
  ['Suplex', suplex, CATCH.suplex, 1],
] as const;
const of = <K extends SimEvent['type']>(run: ScriptRun, type: K) => run.events.filter((e): e is Extract<SimEvent, { type: K }> & { tick: number } => e.type === type);
const caught = (run: ScriptRun) => of(run, 'Grab').map((e) => [e.fighter, e.caught]);
const phases = (run: ScriptRun, i = 0) => of(run, 'HoldPhase').filter((e) => e.fighter === i).map((e) => e.phase);
const isHeld = (f: FighterState) => f.action.kind === 'Hold' && f.action.role === 'Held';

/** Every hold of `s` has both its ends, and every Fighter is somewhere it can be. */
function sound(s: SimState, t: TuningData, was?: SimState): void {
  const arena = arenaOf(t, s.arena);
  s.fighters.forEach((f, i) => {
    if (f.death || f.benched) return;
    const a = f.action;
    if (a.kind === 'Hold' && a.with !== undefined) {
      const o = s.fighters[a.with]!.action;
      expect(o).toMatchObject({ kind: 'Hold', with: i, name: a.name, role: a.role === 'Held' ? 'Holder' : 'Held' });
    }
    for (const n of [f.position.x, f.position.z, f.y, f.facing, f.hp]) expect(Number.isFinite(n)).toBe(true);
    if (isHeld(f)) {
      expect(blockedAt(arena, f.position.x, f.position.z, f.y, t)).toBe(false);
      const h = s.fighters[(a as { with: number }).with]!;
      expect(groundBelow(arena, f.position.x, f.position.z, h.y + t.fall.stepUp)).not.toBeNull();
      const ceiling = ceilingAbove(arena, f.position.x, f.position.z, h.y, f.y, t);
      if (ceiling !== null) expect(f.y + t.fighter.height).toBeLessThanOrEqual(ceiling + 1e-6);
      expect(f.air).toBeUndefined();
      expect(f.slide).toBeUndefined();
    }
    if (was?.fighters[i] && isHeld(was.fighters[i]!) && !isHeld(f)) expect(Math.hypot(f.position.x - was.fighters[i]!.position.x, f.position.z - was.fighters[i]!.position.z)).toBeLessThan(1);
  });
}
const allSound = (run: ScriptRun, t = tuning): void => run.states.forEach((s, k) => sound(s, t, run.states[k - 1]));

describe('a hold begun in a Jump', () => {
  /** A Jump, a tapped one or held for all it gives, the Special pressed `after` Ticks into it. */
  const leap = (after: number, jumpHeld = false): Track => [...hold(1, { jump: true, jumpHeld }), ...hold(after, { jumpHeld }), ...hold(1, { special: true, jumpHeld }), ...hold(40, { jumpHeld })];
  const catchState = (run: ScriptRun) => run.states[of(run, 'Grab')[0]!.tick]!;

  it.each(both)('%s: catches in the air, flies on with its victim and throws it for the same damage', (_name, play, _tick, near) => {
    const run = play({ others: [at(0, near)], tracks: [play === hook ? leap(54, true) : leap(2)] });
    expect(caught(run)).toEqual([[0, 1]]);
    expect(catchState(run).fighters[0]!.air?.jumped).toBe(true);
    expect(of(run, 'HoldEnd')).toMatchObject([{ dropped: false }]);
    expect(of(run, 'Slam')).toMatchObject([{ attacker: 0, defender: 1, damage: play === hook ? HOOK.landDamage : SUPLEX.landDamage }]);
    expect(run.final.fighters[0]).toMatchObject({ y: 0, hp: MAX, action: { kind: 'Idle' } });
    allSound(run);
  });

  it.each(both)('%s: whenever in the Jump it is pressed, it runs to its end', (_name, play, _tick, near) => {
    for (const held of [false, true]) {
      for (let after = 1; after < 40; after += 6) {
        const run = play({ others: [at(0, near)], tracks: [leap(after, held)], ticks: 520 });
        expect(phases(run)[0], `${after}`).toBe('Wind-up');
        expect(run.final.fighters.map((f) => f.action.kind)).toEqual(['Idle', 'Idle']);
        allSound(run);
      }
    }
  });

  it('drops its victim unhurt on the ground when its Holder is struck in the air', () => {
    const run = suplex({ others: [at(0, 1), at(0, -4, 0)], tracks: [leap(2), wait(1), [...wait(4), ...hold(1, { throw: true })]] });
    const end = of(run, 'HoldEnd')[0];
    expect(end).toMatchObject({ dropped: true });
    expect(run.final.fighters[1]).toMatchObject({ hp: MAX, y: 0, action: { kind: 'Idle' } });
    allSound(run);
  });

  it('is sound under a low roof and at the edge of a cliff', () => {
    for (const [arena, y] of [['low', 0], ['cliff', 4], ['ahead', 0], ['behind', 0]] as const) {
      for (const [, play, , near] of both) allSound(play({ arena, y, others: [at(0, near)], tracks: [play === hook ? leap(54, true) : leap(2)] }));
    }
  });

  it('does not begin in a fall off a ledge', () => {
    for (const [, play, , near] of both) {
      const run = play({ others: [at(0, near)], ticks: 10, change: (f, i) => (i === 0 ? { ...f, y: 2, air: { vx: 0, vz: 0, vy: 0, peakY: 2, ticks: 0, jumped: false } } : f) });
      expect(phases(run)).toEqual([]);
    }
  });
});

describe('what a hold catches', () => {
  it('can be seen coming: a Wind-up of two thirds of a second for the hook, its tell first, and a third for the hands', () => {
    expect(T.hook.windUpEnd).toBeGreaterThanOrEqual(38);
    expect(T.hook.windUpEnd - secondsToTicks(HOOK.chargeSeconds!)).toBeGreaterThanOrEqual(26);
    expect(T.suplex.windUpEnd).toBeGreaterThanOrEqual(18);
    // And a miss is open for longer than any Attack takes to land.
    expect(T.hook.missEnd - T.hook.releaseEnd).toBeGreaterThanOrEqual(34);
    expect(T.suplex.missEnd - T.suplex.releaseEnd).toBeGreaterThanOrEqual(34);
  });

  it.each(both)('%s: the nearest enemy before it, on the first Tick it reaches out', (_name, play, tick, near) => {
    const run = play({ others: [at(0.3, near), at(0, near * 0.8), at(0, -0.7)] });
    expect(caught(run)).toEqual([[0, 2]]);
    expect(of(run, 'Grab')[0]!.tick).toBe(tick);
    allSound(run);
  });

  it.each(both)('%s: whoever Blocks, whatever the Direction', (_name, play) => {
    for (const direction of ['Left', 'Right', 'Overhead', 'Thrust'] as const) {
      const run = play({ tracks: [press, block(direction, 300)] });
      expect(caught(run)).toEqual([[0, 1]]);
      expect(of(run, 'Block')).toEqual([]);
    }
  });

  it.each(both)('%s: nobody out of reach, to its side, behind it, behind a Wall, on another level or of its own team', (_name, play, _tick, near) => {
    const none = (more: Scene) => {
      const run = play(more);
      expect(caught(run)).toEqual([]);
      expect(phases(run)).toEqual(['Wind-up', 'Release', 'Recovery']);
      expect(run.final.fighters[0]!.action.kind).toBe('Idle');
    };
    none({ others: [at(0, 3)] });
    none({ others: [at(near, 0.1)] });
    none({ others: [at(0, -near)] });
    none({ others: [at(0, near)], arena: 'between' });
    none({ others: [{ ...at(0, near), y: 1 }], arena: 'ledge' });
    none({ others: [at(0, near), at(8, 8)], teams: [0, 0, 1] });
  });

  it.each(both)('%s: not whoever steps back or strikes first', (_name, play, _tick, near) => {
    // Walking away from the Wind-up's first quarter on.
    expect(caught(play({ others: [at(0, near + 0.3)], tracks: [press, [...wait(8), ...hold(100, { move: { x: 0, z: 1 } })]] }))).toEqual([]);
    // A Hit breaks the reach off, and so does a Kick at one walking into it (one that stands is only Shoved by it, as ever, and reaches on).
    const kicked = play({ others: [at(0, 1.1)], tracks: [[...press, ...hold(60, { move: { x: 0, z: 1 } })], hold(1, { kick: true })] });
    expect(caught(kicked)).toEqual([]);
    expect(of(kicked, 'KickLanded')).toHaveLength(1);
    const hit = play({ others: [at(0, 1.1)], tracks: [[...wait(16), ...press], attack('Left')] });
    expect(of(hit, 'Hit').filter((e) => e.defender === 0)).toHaveLength(1);
    expect(caught(hit)).toEqual([]);
    expect(phases(hit)).toEqual(['Wind-up']);
  });

  // Whom a hold may catch is one rule for all of them (`grabbable`): each case below is every hold's.
  /** Fighter 1 in the air, or crouched, as the reach comes. */
  const jumps = (tick: number, extra: Partial<Intent> = {}): Track => [...wait(tick - 8), ...hold(1, { jump: true, ...extra })];
  const ducks = (from: number, ticks = 200): Track => [...wait(from), ...hold(ticks, { crouch: true })];
  const damage = { 'Hook and Fling': HOOK.landDamage, Suplex: SUPLEX.landDamage };

  it.each(both)('%s: one in a Jump, a Backflip or a Cartwheel too, crouching there or not, brought down for the same damage', (name, play, tick) => {
    // (Begun a few Ticks before: a Backflip begun sooner carries it out of an arm's reach.)
    for (const extra of [{}, { crouch: true }, { backflip: true }, { cartwheel: true, move: { x: 1, z: 0 } }]) {
      const run = play({ others: [at(0, 0.9)], tracks: [press, [...jumps(tick + 4, extra), ...hold(60, { crouch: extra.crouch ?? false })]] });
      expect(run.states[tick - 1]!.fighters[1]!.air).toBeDefined();
      expect(caught(run), JSON.stringify(extra)).toEqual([[0, 1]]);
      expect(of(run, 'Slam')).toHaveLength(1);
      expect(run.final.fighters[1]!.hp).toBe(MAX - damage[name]);
      allSound(run);
    }
  });

  it.each(both)('%s: nobody more than a body above it, in the air, nor standing on a ledge', (_name, play, tick, near) => {
    const above = (y: number) => play({ others: [at(0, near)], change: (f, i) => (i === 1 ? { ...f, y, air: { vx: 0, vz: 0, vy: 0, peakY: y, ticks: 0, jumped: true } } : f), ticks: tick + 10 });
    expect(caught(above(9))).toEqual([]);
    expect(caught(above(1.5))).toEqual([[0, 1]]);
    expect(caught(play({ others: [{ ...at(0, near), y: 1 }], arena: 'ledge' }))).toEqual([]);
  });

  it('the hook: not one high up in a long Jump', () => {
    const long = hook({ others: [at(0, 1.3)], tracks: [press, hold(60, { jump: true, jumpHeld: true })] });
    expect(long.states[CATCH.hook]!.fighters[1]!.y).toBeGreaterThan(tuning.fighter.height);
    expect(caught(long)).toEqual([]);
  });

  it.each(both)('%s: over whoever is crouched for as long as it reaches out, and onto whoever ducks too late or stands up too soon', (_name, play, tick) => {
    for (const from of [0, tick - 8]) {
      const run = play({ tracks: [press, ducks(from)] });
      expect(caught(run)).toEqual([]);
      expect(phases(run)).toEqual(['Wind-up', 'Release', 'Recovery']);
    }
    expect(caught(play({ tracks: [press, ducks(tick - 2)] }))).toEqual([[0, 1]]);
    expect(caught(play({ tracks: [press, ducks(0, tick - 6)] }))).toEqual([[0, 1]]);
  });

  it.each(both)('%s: says so, once, when it was ducked, and never of one caught, out of reach or on its side', (_name, play, tick) => {
    const ducked = (run: ScriptRun) => of(run, 'Ducked').map((e) => [e.fighter, e.by]);
    const under = play({ tracks: [press, ducks(0)] });
    expect(ducked(under)).toEqual([[1, 0]]);
    expect(of(under, 'Ducked')[0]!.tick).toBe(of(under, 'HoldPhase').find((e) => e.phase === 'Recovery')!.tick);
    allSound(under);
    for (const from of [tick - 2, 999]) expect(ducked(play({ tracks: [press, ducks(from)] }))).toEqual([]);
    expect(ducked(play({ tracks: [press, ducks(0, tick - 6)] }))).toEqual([]);
    expect(ducked(play({ others: [at(0, 4)], tracks: [press, ducks(0)] }))).toEqual([]);
    expect(ducked(play({ teams: [0, 0], tracks: [press, ducks(0)] }))).toEqual([]);
  });

  it('the hook: past one crouched, onto one who stands behind', () => {
    expect(caught(hook({ others: [at(0, 1.2), at(0.3, 1.8)], tracks: [press, ducks(0)] }))).toEqual([[0, 2]]);
  });

  it('the hook: one leaping over a pit, brought in over the ground and never let fall into it', () => {
    for (const deadly of ['lava', 'water', 'abyss'] as const) {
      const pit = place('pit', { walk: [square('floor', -30, -30, 30, 0.6), { ...square('pit', -30, 0.6, 30, 30, -2), [deadly]: true }] });
      const t: TuningData = { ...tuning, arenas: { ...tuning.arenas, pit } };
      // Fighter 1 leaps back from the edge, out over the pit.
      const run = hook({ t, arena: 'pit', others: [at(0, 0.5)], tracks: [press, [...wait(CATCH.hook - 16), ...hold(16, { jump: true, move: { x: 0, z: 1 } })]] });
      expect(run.states[CATCH.hook - 1]!.fighters[1]!.position.z, deadly).toBeGreaterThan(0.6);
      expect(caught(run), deadly).toEqual([[0, 1]]);
      expect(run.final.fighters[1]!.hp, deadly).toBe(MAX - HOOK.landDamage);
    }
  });

  it('nobody in a Bind or another hold; anybody else, on its feet or off them', () => {
    const f = createInitialState(tuning, 1).fighters[0]!;
    expect(catchable(f)).toBe(true);
    expect(catchable({ ...f, action: { kind: 'Attack', direction: 'Left', phase: 'Release', landed: false } })).toBe(true);
    expect(catchable({ ...f, action: { kind: 'Hold', role: 'Holder', name: 'Suplex', phase: 'Wind-up' } })).toBe(true);
    expect(catchable({ ...f, action: { kind: 'Bind', role: 'Caught', with: 1, direction: 'Left' } })).toBe(false);
    expect(catchable({ ...f, action: { kind: 'Hold', role: 'Holder', name: 'Suplex', phase: 'Carry', with: 1, carried: 3 } })).toBe(false);
    expect(catchable({ ...f, action: { kind: 'Hold', role: 'Held', name: 'Suplex', with: 1 } })).toBe(false);
    expect(catchable({ ...f, hp: 0 })).toBe(false);
    expect(catchable({ ...f, crouch: 1 })).toBe(false);
    expect(catchable({ ...f, crouch: 1, air: { vx: 0, vz: 0, vy: 0, peakY: 0, ticks: 0, jumped: true } })).toBe(true);
    for (const phase of ['Falling', 'Down', 'Roll', 'Rising'] as const) expect(catchable({ ...f, crouch: 1, action: { kind: 'Knockdown', phase, ticks: 0, guard: null } })).toBe(true);
  });

  it.each(both)('%s: one knocked down, in every phase of it, picked up and thrown as any other', (name, play, tick) => {
    const seen = new Set<string>();
    // Knocked down on Tick `from`, so that the reach finds it further and further into it; it rolls, or lies its time out.
    for (const roll of [false, true])
      for (let from = -110; from < tick; from += 10) {
        const lead = Math.max(0, -from);
        const at0 = lead + tick;
        const run = play({
          others: [at(0, 0.9)],
          ticks: lead + 420,
          tracks: [[...wait(lead), ...press], hold(lead + tick, { roll, move: { x: roll ? 1 : 0, z: 0 } })],
          change: (f, i) => (i === 1 && from <= 0 ? { ...f, ...knockdown() } : f),
        });
        const was = run.states[at0 - 1]!.fighters[1]!.action;
        if (was.kind !== 'Knockdown') continue;
        // (A roll carries it off to the side: out of the arc, or not.)
        if (roll && caught(run).length === 0) continue;
        seen.add(was.phase);
        expect(caught(run), `${roll} ${from}`).toEqual([[0, 1]]);
        expect(of(run, 'Slam')).toHaveLength(1);
        expect(run.final.fighters[1]!.hp).toBe(MAX - damage[name]);
        allSound(run);
      }
    expect([...seen]).toEqual(expect.arrayContaining(['Down', 'Rising']));
  });

  it('the hook: one a friend has just Kicked over, still falling, heaved into the lava behind', () => {
    const pit = place('pit', { walk: [square('floor', -30, -1.2, 30, 30), { ...square('lava', -30, -30, 30, -1.2, -0.3), lava: true }] });
    const t: TuningData = { ...tuning, arenas: { ...tuning.arenas, pit } };
    // Fighter 2, a friend, Kicks Fighter 1 toward the Holder from behind it, so late that the reach meets it on its way down.
    const run = hook({ t, arena: 'pit', others: [at(0, 1.6), at(0, 2.5, Math.PI)], teams: [0, 1, 0], tracks: [press, hold(100, { move: { x: 0, z: 0.01 } }), [...wait(CATCH.hook - 24), ...hold(1, { kick: true })]] });
    const kicked = of(run, 'KickLanded')[0]!;
    expect(kicked).toMatchObject({ attacker: 2, defender: 1 });
    expect(of(run, 'Grab')[0]!.tick).toBeGreaterThan(kicked.tick);
    expect(run.states[of(run, 'Grab')[0]!.tick - 1]!.fighters[1]!.action).toMatchObject({ kind: 'Knockdown', phase: 'Falling' });
    expect(caught(run)).toEqual([[0, 1]]);
    expect(run.final.fighters[1]!.hp).toBe(0);
    expect(of(run, 'Slam')).toMatchObject([{ attacker: 0, defender: 1 }]);
  });

  it('one thrown by another, still in the air: the first throw never lands, the second does, once', () => {
    const flying = suplex({ change: (f, i) => (i === 1 ? { ...f, ...knockdown(), y: 1.2, air: { vx: 0, vz: 0, vy: 4, peakY: 1.2, ticks: 0, jumped: false }, knockedBy: 2, bowled: true, thrown: { by: 2, damage: 50, from: 0 } } : f), others: [at(0, 1), at(9, 9)], teams: [0, 1, 0] });
    expect(caught(flying)).toEqual([[0, 1]]);
    expect(of(flying, 'Slam')).toMatchObject([{ attacker: 0, defender: 1 }]);
    expect(flying.final.fighters[1]!.hp).toBe(MAX - SUPLEX.landDamage);
    allSound(flying);
  });

  it.each(both)('%s: neither of two that reach for each other, whichever comes first', (_name, play, tick, near) => {
    const weapon = play === hook ? 'Halberd' : 'Longsword';
    const mutual = play({ others: [at(0, near)], weapons: [weapon, weapon], tracks: [press, press], change: (f) => (play === hook ? f : { ...f, sheathed: true }) });
    expect(caught(mutual)).toEqual([]);
    expect(mutual.final.fighters.map((f) => [f.action.kind, f.hp])).toEqual([['Idle', MAX], ['Idle', MAX]]);
    // A Tick sooner wins it.
    const first = play({ others: [at(0, near)], weapons: [weapon, weapon], tracks: [press, [...wait(1), ...press]], change: (f) => (play === hook ? f : { ...f, sheathed: true }) });
    expect(caught(first)).toEqual([[0, 1]]);
    expect(of(first, 'Grab')[0]!.tick).toBe(tick);
  });

  it('two that reach for one: the nearer has it, neither if as near, and the order of the Fighters says nothing', () => {
    const two = (za: number, zb: number) =>
      runScript(tuning, createInitialState(tuning, 1, [at(0, -za, 0), at(0, zb, Math.PI), at(0, 0, 1)], ['Halberd', 'Halberd', 'Longsword'], [0, 0, 1], 'open'), [press, press], CATCH.hook + 3);
    expect(caught(two(1.5, 1.8))).toEqual([[0, 2]]);
    expect(caught(two(1.8, 1.5))).toEqual([[1, 2]]);
    expect(caught(two(1.6, 1.6))).toEqual([]);
  });

  it('armour with Poise left spends it in place of being lifted; an Aegis and a Buckler Rim hold their ground, and the miss costs no more Rage than its start', () => {
    const metered = (f: FighterState, i: number) => (i === 0 ? { ...f, rage: { points: 60 } } : f);
    const worn = (poise: number) => hook({ ticks: CATCH.hook + 20, change: (f, i) => (i === 1 ? { ...f, mods: storedMods({ ...NO_MODS, poise }) } : metered(f, i)) });
    const armour = worn(9);
    expect(caught(armour)).toEqual([]);
    expect(of(armour, 'Poise')).toMatchObject([{ fighter: 1, broken: false }]);
    expect(phases(armour)).toEqual(['Wind-up', 'Release', 'Recovery']);
    expect(armour.final.fighters[0]!.rage!.points).toBeCloseTo(50, 0);
    expect(caught(worn(1))).toEqual([[0, 1]]);
    const rim = hook({ change: (f, i) => (i === 1 ? { ...f, mods: storedMods({ ...NO_MODS, knockdownTaken: 0 }) } : f) });
    expect(of(rim, 'KnockdownResisted')).toHaveLength(1);
    expect(caught(rim)).toEqual([]);
    const aegis = hook({ change: (f, i) => (i === 1 ? { ...f, special: { name: 'Aegis', until: 999, weapon: f.weapon } } : f) });
    expect(caught(aegis)).toEqual([]);
    expect(phases(aegis)).toEqual(['Wind-up', 'Release', 'Recovery']);
  });
});

describe('the held body', () => {
  it.each(both)('%s: hangs from the hands or the Head, from a moment after the catch to the throw', (_name, play, tick) => {
    const run = play({ others: [at(0.2, play === hook ? 1.7 : 0.95, 2.4)], tracks: [[...press, ...wait(80), ...hold(100, { move: { x: 0.5, z: 0.5 }, face: 1 })]] });
    let ticks = 0;
    run.states.forEach((s, k) => {
      const [h, f] = [s.fighters[0]!, s.fighters[1]!];
      if (!isHeld(f) || k < tick + FREEZE + 14) return;
      ticks++;
      const special = play === hook ? HOOK : SUPLEX;
      const [p, g] = [holdPoint(h, special, tuning), gripOf(f, tuning)];
      expect(Math.hypot(p.x - g.x, p.y - g.y, p.z - g.z)).toBeLessThan(0.05);
    });
    expect(ticks).toBeGreaterThan(30);
    allSound(run);
  });

  it('whatever the Sizes, and moves smoothly', () => {
    for (const size of [{ height: 1.2, thick: 1.2 }, { height: 0.8, thick: 0.8 }])
      for (const play of [hook, suplex]) {
        const placed = createInitialState(tuning, 1, [at(0, 0, 0), at(0, play === hook ? 1.8 : 1)], [play === hook ? 'Halberd' : 'Longsword', 'Longsword'], [0, 1], 'open', [undefined, size]);
        const run = runScript(tuning, { ...placed, fighters: placed.fighters.map((f, i) => (i === 0 && play === suplex ? { ...f, sheathed: true } : f)) }, [press], 520);
        expect(caught(run)).toEqual([[0, 1]]);
        for (let k = 1; k < run.states.length; k++) {
          const [a, b] = [run.states[k - 1]!.fighters[1]!, run.states[k]!.fighters[1]!];
          expect(Math.hypot(a.position.x - b.position.x, a.y - b.y, a.position.z - b.position.z)).toBeLessThan(0.35);
        }
        expect(run.final.fighters[1]!.y).toBeCloseTo(0, 6);
        allSound(run);
      }
  });

  it('cannot be struck, by anyone, and shields nobody: a blade goes through to the Holder, who drops it', () => {
    // A friend of the held one behind it, swinging into them both as the hook has it up.
    const lifted = CATCH.hook + FREEZE + 6;
    const run = hook({ others: [at(0, 1.8), at(1.05, 0, -Math.PI / 2)], tracks: [press, wait(1), [...wait(16), ...attack('Overhead')]], ticks: 200 });
    const blow = of(run, 'Hit')[0]!;
    expect(blow).toMatchObject({ attacker: 2, defender: 0 });
    expect(blow.tick).toBeGreaterThan(CATCH.hook);
    expect(lifted).toBeGreaterThan(CATCH.hook);
    expect(of(run, 'HoldEnd')).toMatchObject([{ fighter: 0, released: 1, dropped: true, tick: blow.tick }]);
    expect(of(run, 'Slam')).toEqual([]);
    const f = run.states[blow.tick]!.fighters[1]!;
    expect(f.action.kind).toBe('Fall');
    expect(f.thrown).toBeUndefined();
    expect(run.final.fighters[1]).toMatchObject({ hp: MAX, y: 0, action: { kind: 'Idle' } });
    expect(run.events.some((e) => e.type === 'KnockdownPhase' && e.fighter === 1)).toBe(false);
    allSound(run);
  });

  it('can do nothing about it', () => {
    const wild: Intent = { ...IDLE_INTENT, attack: true, block: true, jump: true, kick: true, throw: true, sheathe: true, special: true, crouch: true, roll: true, move: { x: 1, z: 1 }, face: 2 };
    const still = suplex({ others: [at(0, 1), at(9, 9)] });
    const run = suplex({ others: [at(0, 1), at(9, 9)], tracks: [press, [...wait(CATCH.suplex), ...hold(150, wild)]] });
    for (let k = CATCH.suplex; k < CATCH.suplex + 140; k++) expect(run.states[k]!.fighters[1]!.position).toEqual(still.states[k]!.fighters[1]!.position);
  });
});

describe('the Holder', () => {
  const carrying = CATCH.suplex + FREEZE + T.suplex.liftEnd + 5;

  it('carries for its time, walking slower and turning, then throws the way it faces', () => {
    const run = suplex({ tracks: [[...press, ...wait(carrying), ...hold(60, { move: { x: 0, z: 1 }, face: 0 }), ...hold(300, { face: Math.PI / 2 })]] });
    const [a, b] = [run.states[carrying + 20]!, run.states[carrying + 50]!].map((s) => s.fighters[0]!.position.z) as [number, number];
    const walked = hook({ weapons: ['Longsword', 'Longsword'], others: [at(9, 9)], tracks: [hold(100, { move: { x: 0, z: 1 }, face: 0 })], ticks: 60 });
    const pace = walked.states[50]!.fighters[0]!.position.z - walked.states[20]!.fighters[0]!.position.z;
    expect((b - a) / pace).toBeCloseTo(SUPLEX.walk * tuning.fighter.sheathedWalkFactor, 1);
    expect((b - a) / pace).toBeLessThan(1);
    const end = of(run, 'HoldEnd')[0]!;
    expect(end.dropped).toBe(false);
    expect(end.tick).toBe(CATCH.suplex + FREEZE + T.suplex.liftEnd + T.suplex.carry + T.suplex.letGo);
    const [h, f] = run.final.fighters as [FighterState, FighterState];
    expect(f.position.x - h.position.x).toBeGreaterThan(3);
    expect(Math.abs(f.position.z - h.position.z)).toBeLessThan(0.8);
    allSound(run);
  });

  it('throws at once on a second press, or attack; not on the first one held', () => {
    const until = (track: Track) => of(suplex({ tracks: [track] }), 'HoldEnd')[0]!.tick;
    const whole = until(press);
    expect(until(hold(400, G))).toBe(whole);
    for (const again of [G, { attack: true }] as const) expect(until([...press, ...wait(carrying), ...hold(1, again)])).toBe(carrying + 2 + T.suplex.letGo);
    // Asked for before it has it up, it goes up first.
    expect(until([...press, ...wait(CATCH.suplex), ...hold(200, { attack: true })])).toBeLessThan(whole);
  });

  it('drops it upright and unhurt when wounded: by a dagger too, on the Tick it throws neither', () => {
    const throwAt = (wound: number) => suplex({ others: [at(0, 1), at(0, -4, 0)], change: (f, i) => (i === 2 ? { ...f, weapon: 'Longsword' } : f), tracks: [press, wait(1), [...wait(wound), ...hold(1, { throw: true })]] });
    const run = throwAt(carrying);
    const hit = of(run, 'DaggerHit')[0]!;
    expect(hit.defender).toBe(0);
    expect(of(run, 'HoldEnd')).toMatchObject([{ dropped: true, tick: hit.tick }]);
    expect(run.final.fighters[1]!.hp).toBe(MAX);
    expect(run.final.fighters.map((f) => f.action.kind)).toEqual(['Idle', 'Idle', 'Idle']);
    allSound(run);
  });

  it('keeps hold through what does not wound it: an Aegis', () => {
    const run = suplex({ others: [at(0, 1), at(0, -4, 0)], change: (f, i) => (i === 0 ? { ...f, special: { name: 'Aegis', until: 9999, weapon: f.weapon } } : f), tracks: [press, wait(1), [...wait(carrying), ...hold(1, { throw: true })]] });
    expect(of(run, 'DaggerHit')).toMatchObject([{ defender: 0, damage: 0, absorbed: true }]);
    expect(of(run, 'HoldEnd')).toMatchObject([{ dropped: false }]);
  });

  it('lets go as it dies, and as it is knocked down or walks off a ledge', () => {
    const dead = suplex({ others: [at(0, 1), at(0, -4, 0)], change: (f, i) => (i === 0 ? { ...f, hp: 1 } : f), tracks: [press, wait(1), [...wait(carrying), ...hold(1, { throw: true })]] });
    expect(of(dead, 'Death')).toMatchObject([{ fighter: 0 }]);
    expect(of(dead, 'HoldEnd')).toMatchObject([{ dropped: true, tick: of(dead, 'Death')[0]!.tick }]);
    expect(dead.final.fighters[1]).toMatchObject({ hp: MAX, action: { kind: 'Idle' } });
    allSound(dead);
    const off = suplex({ arena: 'cliff', y: 4, tracks: [[...press, ...wait(carrying), ...hold(200, { move: { x: 0, z: -1 }, face: Math.PI })]] });
    expect(of(off, 'HoldEnd')).toMatchObject([{ dropped: true }]);
    expect(off.final.fighters.map((f) => f.action.kind)).toEqual(['Idle', 'Idle']);
    allSound(off);
    const kicked = suplex({ others: [at(0, 1), at(0, -0.9, 0)], tracks: [press, wait(1), [...wait(carrying), ...hold(1, { kick: true })]] });
    expect(of(kicked, 'KickLanded')).toMatchObject([{ defender: 0 }]);
    expect(of(kicked, 'HoldEnd')).toMatchObject([{ dropped: true }]);
    allSound(kicked);
  });

  it('is let go of when what holds it is struck from its hand, and a Disarmed Fighter has the Suplex', () => {
    const run = hook({ ticks: CATCH.hook + FREEZE + 10 });
    const s = run.final;
    expect(isHeld(s.fighters[1]!)).toBe(true);
    const emit = () => undefined;
    const disarmed = { ...s, fighters: s.fighters.map((f, i) => (i === 0 ? disarmFighter(s.fighters, 0, 1, s.tick, arenaOf(tuning, s.arena), tuning, emit) : f)) };
    const next = step(disarmed, [IDLE_INTENT, IDLE_INTENT], tuning);
    expect(next.events.filter((e) => e.type === 'HoldEnd')).toMatchObject([{ dropped: true }]);
    sound(next, tuning, disarmed);
    let m = next;
    for (let k = 0; k < 90; k++) m = step(m, [IDLE_INTENT, IDLE_INTENT], tuning);
    expect(m.fighters.map((f) => f.action.kind)).toEqual(['Idle', 'Idle']);
    expect(step(m, [{ ...IDLE_INTENT, special: true }, IDLE_INTENT], tuning).fighters[0]!.action).toMatchObject({ kind: 'Hold', name: 'Suplex' });
  });

  it('stands Idle when its victim is taken out of the Duel from outside', () => {
    const s = suplex({ ticks: carrying, others: [at(0, 1), at(9, 9)] }).final;
    const gone = { ...s, fighters: s.fighters.map((f, i) => (i === 1 ? { ...f, benched: true as const } : f)) };
    const next = step(gone, [IDLE_INTENT, IDLE_INTENT, IDLE_INTENT], tuning);
    expect(next.fighters[0]!.action.kind).toBe('Idle');
  });
});

describe('the throw', () => {
  /** Fighter 0 heals 10 by a kill of its own. */
  const reaper = (f: FighterState, i: number): FighterState => (i === 0 ? { ...f, hp: 50, mods: storedMods({ ...NO_MODS, healOnKill: 10 }) } : f);
  const healed = (run: ScriptRun) => run.final.fighters[0]!.hp;
  it('lands them where it says, for its damage and no fall, in a Knockdown', () => {
    for (const [play, special] of [[hook, HOOK], [suplex, SUPLEX]] as const) {
      const run = play({});
      const [land, slam] = [of(run, 'Land').find((e) => e.fighter === 1)!, of(run, 'Slam')[0]!];
      expect(land.damage).toBe(0);
      expect(slam).toMatchObject({ attacker: 0, defender: 1, tick: land.tick });
      expect(slam.damage).toBeCloseTo(special.landDamage, 6);
      expect(run.final.fighters[1]!.hp).toBeCloseTo(MAX - special.landDamage, 6);
      const letGo = run.states[of(run, 'HoldEnd')[0]!.tick]!.fighters[1]!;
      const flown = run.states[slam.tick]!.fighters[1]!.position.z - letGo.position.z;
      expect(flown).toBeCloseTo(throwDistance(special, letGo.y, tuning), 0);
      // The hook throws behind, the Suplex ahead.
      expect(Math.sign(slam.point.z)).toBe(Math.sign(special.throwForward));
      expect(Math.abs(slam.point.z)).toBeGreaterThan(2);
      expect(run.states[slam.tick]!.fighters[1]!.action).toMatchObject({ kind: 'Knockdown', phase: 'Down' });
    }
  });

  it('off a height costs the fall besides, and a kill is the thrower\'s', () => {
    const run = hook({ arena: 'cliff', y: 4 });
    const slam = of(run, 'Slam')[0]!;
    expect(slam.damage).toBeGreaterThan(HOOK.landDamage + 3);
    expect(run.final.fighters[1]!.y).toBeCloseTo(0, 6);
    const kill = hook({ change: (f, i) => (i === 1 ? { ...f, hp: 5 } : reaper(f, i)) });
    expect(of(kill, 'Death')).toMatchObject([{ fighter: 1, cause: 'Hit' }]);
    expect(kill.final.fighters[1]!.death!.blow).toMatchObject({ from: { x: 0, z: 0 } });
    expect(healed(kill)).toBe(60);
  });

  it('into lava, water or an Abyss kills, and is the thrower\'s; but no hold ends with one let go over it', () => {
    for (const [ground, cause] of [['lava', 'Lava'], ['water', 'Water'], ['abyss', 'Fall']] as const) {
      const deadly: ArenaGeometry = { ...arenas.open!, walk: [square('floor', -30, -1.2, 30, 30), { ...square('deep', -30, -30, 30, -1.2, ground === 'abyss' ? -6 : 0), [ground]: true }] };
      const t = { ...tuning, arenas: { ...tuning.arenas, deadly } };
      const run = hook({ t, arena: 'deadly', ticks: 400, change: reaper });
      expect(of(run, 'Death'), ground).toMatchObject([{ fighter: 1, cause }]);
      expect(healed(run), ground).toBe(60);
      // Dropped as it hangs out over it, it comes down beside its Holder.
      const dropped = hook({ t, arena: 'deadly', others: [at(0, 1.8), at(1.05, 0, -Math.PI / 2)], tracks: [press, wait(1), [...wait(24), ...attack('Overhead')]] });
      expect(of(dropped, 'HoldEnd'), ground).toMatchObject([{ dropped: true }]);
      expect(dropped.final.fighters[1], ground).toMatchObject({ hp: MAX, action: { kind: 'Idle' } });
    }
    // Where there is no ground at all, the edge stops it, as it stops everyone.
    const edge = hook({ arena: 'edge' });
    expect(edge.final.fighters[1]!.position.z).toBeGreaterThan(-1.2);
    allSound(edge);
  });

  it('knocks down whoever it meets, not the thrower or its team, and that is the thrower\'s too', () => {
    const run = hook({ others: [at(0, 1.8), at(0.1, -3.3, 0)] });
    expect(of(run, 'ChainKnockdown')).toMatchObject([{ fighter: 2, by: 1, source: 0 }]);
    expect(run.final.fighters[2]!.hp).toBeLessThan(MAX);
    expect(run.events.some((e) => e.type === 'KnockdownPhase' && e.fighter === 0)).toBe(false);
    const far = suplex({ others: [at(0, 1), at(0, 4.2)] });
    expect(of(far, 'ChainKnockdown')).toMatchObject([{ fighter: 2, by: 1, source: 0 }]);
    allSound(run);
    allSound(far);
  });

  it('stops at a Wall, and never leaves anyone in it, under a low ceiling or off their feet', () => {
    for (const arena of ['behind', 'ahead', 'low', 'cliff'])
      for (const play of [hook, suplex]) {
        const run = play({ arena, y: arena === 'cliff' ? 4 : 0, ticks: 520 });
        expect(caught(run), arena).toEqual([[0, 1]]);
        allSound(run);
        const { fighters } = run.final;
        fighters.forEach((f) => {
          expect(f.action.kind, arena).toBe('Idle');
          expect(blockedAt(arenaOf(tuning, arena), f.position.x, f.position.z, f.y, tuning), arena).toBe(false);
        });
        if (arena === 'behind') expect(fighters[1]!.position.z).toBeGreaterThan(-1);
        if (arena === 'ahead') expect(fighters[1]!.position.z).toBeLessThan(1.9);
      }
  });

  it('is over with the Duel: a body in the air lands unhurt', () => {
    const run = hook({ ticks: CATCH.hook + FREEZE + T.hook.liftEnd + T.hook.letGo + 10 });
    let s: SimState = run.final;
    expect(s.fighters[1]!.thrown).toBeDefined();
    s = { ...s, duel: { status: 'Over', winner: 0, tick: s.tick } };
    for (let k = 0; k < 120; k++) s = step(s, [IDLE_INTENT, IDLE_INTENT], tuning);
    expect(s.fighters[1]!.hp).toBe(MAX);
    expect(s.fighters[1]!.thrown).toBeUndefined();
  });
});

describe('its Rage', () => {
  const start = (rage: number, distance: number): MatchState => {
    const m = createMatch(tuning, { bestOf: 3, arena: 'circle', distance, weapons: ['Halberd', 'Longsword'], metered: [0, 1] });
    return { ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === 0 ? { ...f, rage: { points: rage } } : f)) } };
  };
  const play = (m: MatchState, ticks: number, seen: SimEvent[] = []) => {
    for (let k = 0; k < ticks; k++) {
      m = stepMatch(m, [k === 0 ? { ...IDLE_INTENT, special: true } : IDLE_INTENT, IDLE_INTENT], tuning);
      seen.push(...m.duel.events);
    }
    return m;
  };
  it('is spent in part as it starts and the rest as it catches: a miss costs the start alone, and too little starts nothing', () => {
    const points = (m: MatchState) => m.duel.fighters[0]!.rage!.points;
    const m = play(start(80, 1.8), CATCH.hook - 1);
    expect(points(m)).toBeCloseTo(70, 1);
    expect(points(play(start(80, 1.8), CATCH.hook))).toBeCloseTo(30, 1);
    const miss = play(start(80, 4), 100);
    expect(points(miss)).toBe(70);
    const seen: SimEvent[] = [];
    expect(play(start(49, 1.8), 1, seen).duel.fighters[0]!.action.kind).toBe('Idle');
    expect(seen.some((e) => e.type === 'RageDenied')).toBe(true);
  });
  it('is not earned by what it does, while its victim earns for the damage it takes', () => {
    const seen: SimEvent[] = [];
    const m = play(start(50, 1.8), 200, seen);
    expect(seen.filter((e) => e.type === 'Slam')).toHaveLength(1);
    expect(m.duel.fighters[0]!.rage!.points).toBe(0);
    expect(m.duel.fighters[1]!.rage!.points).toBeGreaterThan(0);
  });
  it.each(['in the air', 'skidding after its Landing', 'bowled over by it'])('is not earned by a kill of the thrown body\'s: %s', (how) => {
    // The body leaves at 5 m/s ahead of its thrower, and skids on from where it lands. A tail of three stands where the case has it met.
    const spots = how === 'in the air' ? [3.2] : how === 'skidding after its Landing' ? [4.6] : [4.6, 6];
    const t = withWeapon(tuning, { special: 'Suplex' }, 'Longsword');
    const places = [at(0, 0, 0), at(0, 1), ...spots.map((z) => at(0, z))];
    const s0 = createInitialState(t, 1, places, places.map(() => 'Longsword'), places.map((_, i) => (i === 0 ? 0 : 1)), 'open');
    const last = places.length - 1;
    let s: SimState = { ...s0, fighters: s0.fighters.map((f, i) => (i === 0 ? { ...f, rage: { points: 50 } } : i === last ? { ...f, hp: 1 } : f)) };
    const seen: SimEvent[] = [];
    let landed = false;
    let metLanded = false;
    for (let k = 0; k < 420; k++) {
      s = step(s, places.map((_, i) => (i === 0 && k === 0 ? { ...IDLE_INTENT, special: true } : IDLE_INTENT)), t);
      if (s.events.some((e) => e.type === 'ChainKnockdown')) metLanded ||= landed;
      landed ||= s.events.some((e) => e.type === 'Slam');
      seen.push(...s.events);
    }
    expect(seen.filter((e) => e.type === 'ChainKnockdown').map((e) => [e.source, e.fighter])).toEqual(spots.map((_, k) => [0, k + 2]));
    expect(metLanded).toBe(how !== 'in the air');
    expect(s.fighters[last]!.death).toBeDefined();
    expect(s.fighters[0]!.rage!.points).toBe(0);
  });
});

describe('on any ground, whatever anybody does', () => {
  /** A cheap generator for the test's own choices, outside the Simulation. */
  const random = (seed: number) => () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const real = [...Object.keys(base.arenas).filter((name) => base.arenas[name]!.spawns.length > 0 || base.arenas[name]!.radius !== undefined).slice(0, 8), 'gen:greybox:3', 'gen:greybox:8', floorArenaName(3, 2), floorArenaName(11, 6)];
  it.each(real)('%s: three against each other with holds and wild hands leave no half of a hold and nobody stuck, and replay the same from any Tick', (arena) => {
    // Every Weapon the Hook, cheap and quick to try again.
    const t = arenaTuning(withWeapon(withWeapon(base, { special: 'Hook and Fling' }, 'Longsword'), { special: 'Suplex' }, 'Sledge Hammer'), arena);
    let grabs = 0;
    for (let seed = 1; seed <= 3; seed++) {
      const r = random(seed * 977);
      // On a Delver Floor, by one of its Doors: about its Passage and its Hall.
      const plan = floorOf(t, arena)?.plan;
      const door = plan && floorDoors(plan, t.delver.doors)[seed - 1]!;
      const spot = door ? { x: door.wall.a.x / 2 + door.wall.b.x / 2 - 1.5 * door.swing.x, y: door.wall.bottom, z: door.wall.a.z / 2 + door.wall.b.z / 2 - 1.5 * door.swing.z } : (arenaOf(t, arena).spawns[0]?.position ?? { x: 0, y: 0, z: 0 });
      const { y } = spot;
      const near = (dx: number, dz: number, facing: number): Placement => ({ position: { x: spot.x + dx, z: spot.z + dz }, facing, y });
      let s = createInitialState(t, seed, [near(0, 0, 0), near(0, 0.9, Math.PI), near(0.9, 0.4, -1.5)], ['Longsword', 'Sledge Hammer', 'Halberd'], [0, 1, 2], arena);
      let saved: { s: ReturnType<typeof snapshot>; at: number } | null = null;
      const intents: Intent[][] = [];
      const wants: Intent[] = [IDLE_INTENT, IDLE_INTENT, IDLE_INTENT];
      for (let k = 0; k < 900; k++) {
        s.fighters.forEach((f, i) => {
          if (r() > 0.08) return;
          const foe = s.fighters[(i + 1 + Math.floor(r() * 2)) % 3]!;
          const face = Math.atan2(foe.position.x - f.position.x, foe.position.z - f.position.z);
          const pick = r();
          wants[i] = { ...IDLE_INTENT, face, move: { x: Math.sin(face) * r(), z: Math.cos(face) * r() }, ...(pick < 0.5 ? { special: true } : pick < 0.6 ? { attack: true, direction: 'Left' } : pick < 0.65 ? { kick: true } : pick < 0.7 ? { jump: true } : pick < 0.74 ? { sheathe: true } : pick < 0.8 ? { throw: true } : {}) };
        });
        intents.push([...wants]);
        const was = s;
        s = step(s, intents[k]!, t);
        sound(s, t, was);
        grabs += s.events.filter((e) => e.type === 'Grab').length;
        if (!saved && s.fighters.some(isHeld)) saved = { s: snapshot(s), at: k };
        if (s.fighters.some((f) => f.hp < 40)) s = { ...s, fighters: s.fighters.map((f) => (f.death ? f : { ...f, hp: MAX })) };
        if (saved && k === saved.at + 90) {
          // Rolled back to a Tick with a body held, it goes the same way again. (Nobody is healed in these.)
          let again = restore(saved.s) as SimState;
          for (let n = saved.at + 1; n <= k; n++) {
            again = step(again, intents[n]!, t);
            if (again.fighters.some((f) => f.hp < 40)) again = { ...again, fighters: again.fighters.map((f) => (f.death ? f : { ...f, hp: MAX })) };
          }
          expect(hashState(again)).toBe(hashState(s));
        }
      }
    }
    expect(grabs).toBeGreaterThan(0);
  });

  it('a shut Door of a Delver Floor stops a body as a Wall does, held or thrown', () => {
    let tried = 0;
    for (const [seed, floor] of [[3, 2], [11, 6], [5, 4]] as const) {
      const arena = floorArenaName(seed, floor);
      const t = arenaTuning(base, arena);
      const doors = floorDoors(floorOf(base, arena)!.plan, base.delver.doors);
      for (const { wall, swing } of doors.slice(0, 4))
        for (const play of ['hook', 'suplex'] as const) {
          const [x, z, y] = [(wall.a.x + wall.b.x) / 2, (wall.a.z + wall.b.z) / 2, wall.bottom];
          // Its back to the Door for the one, its face to it for the other, in the Hall: against the way it swings.
          const away = Math.atan2(-swing.x, -swing.z);
          const from = (d: number): Placement => ({ position: { x: x - swing.x * d, z: z - swing.z * d }, y, facing: play === 'hook' ? away : away + Math.PI });
          const [h, f] = play === 'hook' ? [from(0.8), { ...from(2.3), facing: away + Math.PI }] : [from(2.2), { ...from(1.3), facing: away }];
          let s = createInitialState(t, 1, [h, f], ['Halberd', 'Longsword'], [0, 1], arena);
          if (play === 'suplex') s = { ...s, fighters: s.fighters.map((o, i) => (i === 0 ? { ...o, sheathed: true } : o)) };
          for (let k = 0; k < 520; k++) {
            const was = s;
            s = step(s, [k === 0 ? { ...IDLE_INTENT, special: true } : IDLE_INTENT, IDLE_INTENT], t, doors.map((d) => d.wall));
            sound(s, t, was);
            if (s.events.some((e) => e.type === 'Grab')) tried++;
            // Never through it, a body's width kept.
            s.fighters.forEach((o) => expect((o.position.x - x) * swing.x + (o.position.z - z) * swing.z).toBeLessThan(-0.2));
          }
          expect(s.fighters.map((o) => o.action.kind)).toEqual(['Idle', 'Idle']);
        }
    }
    expect(tried).toBeGreaterThan(8);
  });

  it('a Fighter that was never in one has nothing of it in its state', () => {
    const run = hook({ ticks: 400 });
    const f = run.final.fighters[1]!;
    expect('thrown' in f || 'knockedBy' in f).toBe(false);
    expect(secondsToTicks(SUPLEX.carrySeconds)).toBe(180);
  });
});
