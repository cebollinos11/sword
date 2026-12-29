/**
 * Casts (docs/plans/specials.md, Stage 3): when one starts and what breaks it off; whom a shock fells and whom not; what shots do. Each part of a cast is data, so
 * most of these are played with a cast of their own, over the standard data. That both casts run with every Weapon from the press to its end is special.test.ts's.
 */
import { describe, expect, it } from 'vitest';
import { loadTuningData, withWeapon, type ArenaGeometry, type CastSpecial, type TuningData } from '../tuning';
import {
  absorbs, attack, castTimings, createInitialState, createMatch, disarmFighter, arenaOf, fighterPose, hashState, hold, IDLE_INTENT, NO_MODS, restore, runScript, secondsToTicks, snapshot, step, stepMatch, storedMods, wait,
  type CastAction, type FighterState, type Intent, type MatchState, type Placement, type ScriptRun, type SimEvent, type SimState, type Track,
} from './index';
import { knockdown } from './actions';
import { shockGround } from './shock';
import { wholeSpecials } from './wholeSpecials.testdata';

const base = wholeSpecials(loadTuningData());
const corner = (x: number, z: number, y = 0) => ({ x, y, z });
const square = (id: string, x0: number, z0: number, x1: number, z1: number, y = 0) => ({ id, points: [corner(x0, z0, y), corner(x0, z1, y), corner(x1, z1, y), corner(x1, z0, y)] });
const FLOOR = square('floor', -30, -30, 30, 30);
const place = (name: string, more: Partial<ArenaGeometry>): ArenaGeometry => ({ name, walk: [FLOOR], walls: [], spawns: [], ...more });
const arenas: Record<string, ArenaGeometry> = {
  open: place('open', {}),
  wall: place('wall', { walls: [{ id: 'w', a: { x: -9, z: 1.2 }, b: { x: 9, z: 1.2 }, bottom: 0, top: 3 }] }),
  // A second storey over everything from z = 1 on, a step up from the ground at z = 1, and a ledge too high for a step at x = 2.
  storey: place('storey', { walk: [FLOOR, square('upper', -30, -30, 30, 30, 3)] }),
  ledge: place('ledge', { walk: [square('low', -30, -30, 30, 1), square('high', -30, 1, 30, 30, 0.6)] }),
  step: place('step', { walk: [square('low', -30, -30, 30, 1), square('high', -30, 1, 30, 30, 0.3)] }),
  gap: place('gap', { walk: [square('near', -30, -30, 30, 1), square('far', -30, 1.6, 30, 30)] }),
};
const both = (t: TuningData): TuningData => withWeapon(withWeapon(t, { special: 'Fan of Knives' }, 'Longsword'), { special: 'Earthshaker' }, 'Sledge Hammer');
const tuning = both({ ...base, arenas: { ...base.arenas, ...arenas } });
const QUAKE = tuning.specials.specials.Earthshaker as CastSpecial;
const FAN = tuning.specials.specials['Fan of Knives'] as CastSpecial;
const shock = QUAKE.shock!;
const shots = FAN.shots!;
const knife = tuning.projectiles[shots.projectile]!;
const T = castTimings(tuning, 'Sledge Hammer', QUAKE);
/** The Tick (counted from the press on Tick 1) of a slam's moment, and of the knives leaving the hand. */
const MOMENT = T.releaseEnd + 1;
const LEAVES = castTimings(tuning, 'Longsword', FAN).releaseEnd + 1;
const G: Partial<Intent> = { special: true };
const press: Track = hold(1, G);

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
/** Fighter 0, a Hammer unless said, casting on the first Tick, and others about it. */
function scene({ t = tuning, weapons = ['Sledge Hammer', 'Longsword', 'Longsword', 'Longsword'], others = [at(0, 2)], tracks = [press], teams = [0, 1, 1, 1], arena = 'open', ticks = MOMENT + 30, change = (f) => f }: Scene = {}): ScriptRun {
  const placed = createInitialState(t, 1, [at(0, 0, 0), ...others], weapons.slice(0, others.length + 1), teams.slice(0, others.length + 1), arena);
  return runScript(t, { ...placed, fighters: placed.fighters.map(change) }, tracks, ticks);
}
/** The Fan of Knives in one round, that does not home: what a single throw does. */
const once: TuningData = { ...tuning, specials: { ...tuning.specials, specials: { ...tuning.specials.specials, 'Fan of Knives': { ...FAN, shots: { projectile: shots.projectile, count: shots.count, spread: shots.spread } } } }, projectiles: { ...tuning.projectiles, [shots.projectile]: { ...knife, homingCone: 0, homingRange: 0, homingTurn: 0 } } };
const fan = (more: Scene = {}): ScriptRun => scene({ t: once, weapons: ['Longsword', 'Longsword', 'Longsword', 'Longsword'], ticks: LEAVES + 60, ...more });
const of = <K extends SimEvent['type']>(run: ScriptRun, type: K) => run.events.filter((e): e is Extract<SimEvent, { type: K }> & { tick: number } => e.type === type);
const felled = (run: ScriptRun) => run.final.fighters.flatMap((_, i) => (run.states.some((s) => s.fighters[i]!.action.kind === 'Knockdown') ? [i] : []));
const reached = (run: ScriptRun) => of(run, 'ShockHit').map((e) => e.defender);

function match(t: TuningData, weapon: string, rage = 50, distance = 9): MatchState {
  return alter(createMatch(t, { bestOf: 3, arena: 'circle', distance, weapons: [weapon, 'Longsword'], metered: [0] }), 0, { rage: { points: rage } });
}
const alter = (m: MatchState, i: number, more: Partial<FighterState>): MatchState => ({ ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, k) => (k === i ? { ...f, ...more } : f)) } });
const me = (m: MatchState): FighterState => m.duel.fighters[0]!;
function run(t: TuningData, m: MatchState, ticks: number, mine: Partial<Intent>, theirs: Partial<Intent> = {}, seen: SimEvent[] = []): MatchState {
  for (let n = 0; n < ticks; n++) {
    m = stepMatch(m, [{ ...IDLE_INTENT, ...mine }, { ...IDLE_INTENT, ...theirs }], t);
    seen.push(...m.duel.events);
  }
  return m;
}

describe('a cast', () => {
  it('pays its start cost as it starts, which is spent though it is broken off', () => {
    const m = run(tuning, match(tuning, 'Sledge Hammer', 60), 1, G);
    expect(me(m).action).toEqual({ kind: 'Cast', phase: 'Wind-up', name: 'Earthshaker' });
    expect(me(m).rage!.points).toBe(60 - QUAKE.startCost!);
    const seen: SimEvent[] = [];
    const started = run(tuning, run(tuning, match(tuning, 'Sledge Hammer', 60, 1.5), 3, {}, { attack: true, direction: 'Left' }), 1, G);
    const hit = run(tuning, started, 90, {}, {}, seen);
    expect(seen.some((e) => e.type === 'Stagger' && e.fighter === 0)).toBe(true);
    expect(seen.some((e) => e.type === 'Shockwave')).toBe(false);
    // (Being hit earns it some.)
    expect(me(hit).rage!.points).toBeGreaterThanOrEqual(60 - QUAKE.startCost!);
    expect(me(hit).rage!.points).toBeLessThan(60 - QUAKE.startCost! + 10);
  });

  it('does not start without the Rage, and says so once', () => {
    const seen: SimEvent[] = [];
    const m = run(tuning, match(tuning, 'Sledge Hammer', 49), 5, G, {}, seen);
    expect(me(m).action.kind).toBe('Idle');
    expect(seen.filter((e) => e.type === 'RageDenied')).toHaveLength(1);
  });

  it('is one a press; a button held since before the Fighter could starts it as soon as it can', () => {
    // Held right through: with Rage for two, it casts once, and again on a new press.
    let m = run(tuning, match(tuning, 'Sledge Hammer', 100), T.end + 30, G);
    expect(me(m).action.kind).toBe('Idle');
    expect(me(m).rage!.points).toBe(50);
    expect(me(m).specialHeld).toBe(true);
    m = run(tuning, run(tuning, m, 1, {}), 1, G);
    expect(me(m).action.kind).toBe('Cast');
    // Pressed in a swing, which it does not cut short.
    let n = run(tuning, match(tuning, 'Sledge Hammer'), 3, { attack: true, direction: 'Left' });
    for (let k = 0; k < 200 && me(n).action.kind !== 'Cast'; k++) {
      expect(me(n).action.kind).toBe(k === 0 ? 'Attack' : me(n).action.kind);
      n = run(tuning, n, 1, G);
    }
    expect(me(n).action.kind).toBe('Cast');
  });

  it('is committed: nothing the Player presses ends it, and it walks slowly, turning', () => {
    const buttons: Partial<Intent> = { attack: true, block: true, kick: true, throw: true, sheathe: true, jump: true, crouch: true, direction: 'Left' };
    for (const weapon of ['Sledge Hammer', 'Longsword']) {
      const m = run(tuning, run(tuning, match(tuning, weapon), 1, G), 20, buttons);
      expect(me(m).action.kind).toBe('Cast');
      expect(me(m).air).toBeUndefined();
      const plain = run(tuning, match(tuning, weapon), 20, { move: { x: 0, z: 1 } });
      const cast = run(tuning, run(tuning, match(tuning, weapon), 1, G), 20, { move: { x: 0, z: 1 } });
      const speed = (s: MatchState) => Math.hypot(me(run(tuning, s, 1, { move: { x: 0, z: 1 } })).position.x - me(s).position.x, me(run(tuning, s, 1, { move: { x: 0, z: 1 } })).position.z - me(s).position.z);
      expect(speed(cast) / speed(plain)).toBeCloseTo((tuning.specials.specials[tuning.weapons[weapon]!.special!] as CastSpecial).walk, 2);
      expect(me(run(tuning, run(tuning, match(tuning, weapon), 1, G), 10, { face: 1 })).facing).not.toBeCloseTo(me(match(tuning, weapon)).facing, 1);
    }
  });

  it('does not start Sheathed, unless bare hands have it, nor while a Block or a Stagger holds the Fighter', () => {
    expect(scene({ tracks: [hold(5, G)], change: (f) => ({ ...f, sheathed: true }), ticks: 5 }).final.fighters[0]!.action).toMatchObject({ kind: 'Hold', name: 'Suplex' });
    const bare: TuningData = { ...tuning, specials: { ...tuning.specials, unarmed: 'Fan of Knives' } };
    expect(scene({ t: bare, tracks: [hold(5, G)], change: (f) => ({ ...f, sheathed: true }), ticks: 5 }).final.fighters[0]!.action).toMatchObject({ kind: 'Cast', name: 'Fan of Knives' });
    expect(scene({ tracks: [[...hold(5, { block: true }), ...hold(5, { block: true, ...G })]], ticks: 10 }).final.fighters[0]!.action.kind).toBe('Block');
  });

  it('starts from a Jump\'s fall, with shots or a shock', () => {
    for (const weapon of ['Longsword', 'Sledge Hammer']) {
      const f = scene({ weapons: [weapon, 'Longsword'], tracks: [[...hold(1, { jump: true }), ...wait(8), ...hold(3, G)]], ticks: 12 }).final.fighters[0]!;
      expect(f.action.kind).toBe('Cast');
      expect(f.air).toBeDefined();
    }
  });

  it('is broken off by a Stagger, a Knockdown and a Disarm, before its moment and not after', () => {
    const blow = (ticks: number, how: (s: SimState) => SimState): ScriptRun => {
      const before = scene({ ticks });
      return runScript(tuning, how(before.final), [], 60);
    };
    const down = (s: SimState): SimState => ({ ...s, fighters: s.fighters.map((f, i) => (i === 0 ? { ...f, ...knockdown() } : f)) });
    expect(of(blow(20, down), 'Shockwave')).toHaveLength(0);
    const disarmed = (s: SimState): SimState => ({ ...s, fighters: s.fighters.map((f, i) => (i === 0 ? disarmFighter(s.fighters, 0, 1, s.tick, arenaOf(tuning, s.arena), tuning, () => {}) : f)) });
    expect(of(blow(20, disarmed), 'Shockwave')).toHaveLength(0);
    expect(of(blow(20, (s) => s), 'Shockwave')).toHaveLength(1);
    // Struck by a real swing (Stagger) and a Kick on the move (Knockdown) in the Wind-up.
    for (const [track, distance, how] of [[attack('Left'), 1.5, 'Stagger'], [hold(1, { kick: true }), 1, 'Knockdown']] as const) {
      const run = scene({ others: [at(0, distance)], weapons: ['Sledge Hammer', 'Longsword'], tracks: [[...wait(4), ...press, ...hold(30, { move: { x: 0, z: how === 'Knockdown' ? 1 : 0 } })], track], ticks: 90 });
      expect(run.states.some((s) => s.fighters[0]!.action.kind === 'Cast')).toBe(true);
      expect(run.states.some((s) => s.fighters[0]!.action.kind === how), how).toBe(true);
      expect(of(run, 'Shockwave')).toHaveLength(0);
    }
  });

  it('goes on through what Staggers nobody: a Shove, a Hit that Poise soaks, and one an Aegis takes', () => {
    const shoved = scene({ others: [at(0, 1)], tracks: [[...wait(4), ...press], hold(1, { kick: true })], ticks: 60 });
    expect(of(shoved, 'KickLanded')).toMatchObject([{ defender: 0, outcome: 'Shove' }]);
    expect(of(shoved, 'Shockwave')).toHaveLength(1);
    const struck = (change: (f: FighterState) => FighterState, t = tuning) =>
      scene({ t, others: [at(0, 1.5)], weapons: ['Sledge Hammer', 'Longsword'], tracks: [[...wait(4), ...press], attack('Left')], ticks: 80, change: (f, i) => (i === 0 ? change(f) : f) });
    const armoured = struck((f) => ({ ...f, mods: storedMods({ ...NO_MODS, poise: 3 }) }));
    expect(of(armoured, 'Hit').some((e) => e.defender === 0 && e.damage > 0)).toBe(true);
    expect(of(armoured, 'Shockwave')).toHaveLength(1);
    const aegis = struck((f) => ({ ...f, special: { name: 'Aegis', until: 999, weapon: f.weapon } }));
    expect(of(aegis, 'Hit').some((e) => e.defender === 0 && e.absorbed)).toBe(true);
    expect(of(aegis, 'Shockwave')).toHaveLength(1);
  });
});

describe('a shock', () => {
  it('fells an enemy standing within its radius, wounds it a little, and throws it away from the wielder', () => {
    const run = scene();
    expect(of(run, 'Shockwave')).toMatchObject([{ tick: MOMENT, fighter: 0, name: 'Earthshaker', from: { x: 0, y: 0, z: 0 } }]);
    expect(of(run, 'ShockHit')).toMatchObject([{ tick: MOMENT, attacker: 0, defender: 1, damage: shock.damage }]);
    expect(felled(run)).toEqual([1]);
    const f = run.final.fighters[1]!;
    expect(f.hp).toBe(tuning.fighter.maxHp - shock.damage);
    expect(f.position.z).toBeGreaterThan(2.8);
    expect(f.position.x).toBeCloseTo(0);
  });

  it('reaches exactly its radius, all the way round, and several at once', () => {
    const r = shock.radius;
    const run = scene({ others: [at(0, r - 0.01), at(-r + 0.01, 0), at(0, -r - 0.01)], ticks: MOMENT });
    expect(reached(run).sort()).toEqual([1, 2]);
  });

  it('is no blow a Block helps against, a shield\'s neither', () => {
    for (const weapon of ['Longsword', 'Sword and Shield']) {
      const run = scene({ weapons: ['Sledge Hammer', weapon], tracks: [press, hold(MOMENT + 5, { block: true, direction: 'Overhead' })] });
      expect(run.states[MOMENT - 1]!.fighters[1]!.action.kind).toBe('Block');
      expect(felled(run)).toEqual([1]);
    }
  });

  it('ignores Poise, spends none of it, and works by both Fighters\' Mods', () => {
    const run = scene({ change: (f, i) => ({ ...f, mods: storedMods({ ...NO_MODS, ...(i === 0 ? { damage: 2 } : { poise: 5, damageTaken: 0.5 }) }) }) });
    expect(felled(run)).toEqual([1]);
    expect(of(run, 'ShockHit')[0]!.damage).toBe(shock.damage);
    expect(of(run, 'Poise')).toHaveLength(0);
  });

  it('Staggers one whose Buckler Rim keeps its feet', () => {
    const run = scene({ change: (f, i) => (i === 1 ? { ...f, mods: storedMods({ ...NO_MODS, knockdownTaken: 0 }) } : f), ticks: MOMENT });
    expect(of(run, 'KnockdownResisted')).toHaveLength(1);
    expect(run.final.fighters[1]!.action.kind).toBe('Stagger');
    expect(run.final.fighters[1]!.hp).toBe(tuning.fighter.maxHp - shock.damage);
  });

  it('leaves its wielder, teammates, the fallen and those already lying down alone', () => {
    const run = scene({ others: [at(0, 2), at(1.5, 0), at(-1.5, 0)], teams: [0, 0, 1, 1], ticks: MOMENT, change: (f, i) => (i === 2 ? { ...f, ...knockdown() } : i === 3 ? { ...f, hp: 0 } : f) });
    expect(of(run, 'Shockwave')).toHaveLength(1);
    expect(reached(run)).toEqual([]);
    expect(run.final.fighters.map((f) => f.hp)).toEqual([100, 100, 100, 0]);
  });

  it('is absorbed whole by an Aegis, and does an Aegis of its wielder no harm', () => {
    const run = scene({ change: (f) => ({ ...f, special: { name: 'Aegis', until: 999, weapon: f.weapon } }) });
    expect(of(run, 'ShockHit')).toMatchObject([{ defender: 1, damage: 0, absorbed: true }]);
    expect(absorbs(run.final.fighters[1]!, tuning)).toBeTruthy();
    expect(run.final.fighters[1]!.hp).toBe(100);
    expect(run.final.fighters[1]!.action.kind).toBe('Idle');
    expect(run.final.fighters[1]!.position).toEqual({ x: 0, z: 2 });
  });

  it('is stopped by a Wall, a ledge higher than a step and a gap, but not by a step', () => {
    for (const [arena, who] of [['wall', []], ['ledge', []], ['gap', []], ['step', [1]], ['open', [1]]] as const) expect(reached(scene({ arena, ticks: MOMENT })), arena).toEqual(who);
  });

  it('fells nobody on another storey, over it or under it', () => {
    const upstairs = (who: number) => scene({ arena: 'storey', ticks: MOMENT, change: (f, i) => (i === who ? { ...f, y: 3 } : f) });
    expect(reached(upstairs(1))).toEqual([]);
    expect(of(upstairs(0), 'Shockwave')).toMatchObject([{ from: { y: 3 } }]);
    expect(reached(upstairs(0))).toEqual([]);
    expect(reached(scene({ arena: 'storey', ticks: MOMENT, change: (f) => ({ ...f, y: 3 }) }))).toEqual([1]);
  });

  it('follows the ground: `shockGround` gives its height where it gets, and null where it does not', () => {
    const o = { x: 0, y: 0, z: 0 };
    const ground = (arena: string, x: number, z: number, y = 0) => shockGround(arenas[arena]!, { ...o, y }, x, z, tuning);
    expect(ground('open', 3, -3)).toBe(0);
    expect(ground('step', 0, 3)).toBeCloseTo(0.3);
    expect(ground('storey', 0, 3, 3)).toBe(3);
    expect(ground('ledge', 0, 3)).toBeNull();
    // Down off the ledge is as far as up it.
    expect(shockGround(arenas.ledge!, { x: 0, y: 0.6, z: 3 }, 0, 0, tuning)).toBeNull();
    expect(ground('open', 0, 31)).toBeNull();
  });

  it('is avoided by a Jump at the slam, in the air by its height, and there is time to see it and jump', () => {
    const jumped = (after: number) => reached(scene({ tracks: [press, [...wait(after), ...hold(1, { jump: true })]], ticks: MOMENT + 5 })).length === 0;
    const good = Array.from({ length: MOMENT }, (_, n) => n).filter(jumped);
    // One window without holes, open a good quarter of a second after the slam's start (a slow reaction), and wide enough to need no luck.
    expect(good).toEqual(Array.from({ length: good.length }, (_, k) => good[0]! + k));
    expect(good.length).toBeGreaterThanOrEqual(20);
    expect(good.at(-1)).toBeGreaterThanOrEqual(secondsToTicks(0.5));
    // As the blade leaves its raised hold and comes down (Release), a jump on the next Tick is just too late to be safe by much: it is the raised hold that says jump.
    expect(good.at(-1)).toBeLessThan(MOMENT);
  });

  it('Trades: a blow that lands on its very Tick breaks the wielder off, and the shock is done all the same', () => {
    // The Tick an attacker's swing meets the caster, then the same with the cast begun so that its moment is that Tick.
    const swing = (wait0: number) => scene({ others: [at(0, 1.5)], weapons: ['Sledge Hammer', 'Longsword'], tracks: [[...wait(wait0), ...press], [...wait(30), ...attack('Overhead')]], ticks: 120 });
    const hit = of(swing(119), 'Hit').find((e) => e.defender === 0)!.tick;
    const run = swing(hit - MOMENT);
    expect(of(run, 'Shockwave').map((e) => e.tick)).toEqual([hit]);
    expect(of(run, 'Hit').some((e) => e.defender === 0 && e.tick === hit)).toBe(true);
    expect(reached(run)).toEqual([1]);
    expect(run.states[hit]!.fighters.map((f) => f.action.kind)).toEqual(['Stagger', 'Knockdown']);
    // Two at once fell each other.
    const two = scene({ weapons: ['Sledge Hammer', 'Sledge Hammer'], tracks: [press, press] });
    expect(felled(two).sort()).toEqual([0, 1]);
  });

  it('is nothing from a wielder in the air, though it was cast on the ground', () => {
    const before = scene({ ticks: MOMENT - 1 }).final;
    const falling: SimState = { ...before, fighters: before.fighters.map((f, i) => (i === 0 ? { ...f, y: 1, air: { vx: 0, vz: 0, vy: 0, peakY: 1, ticks: 1, jumped: false } } : f)) };
    expect(of(runScript(tuning, falling, [], 10), 'Shockwave')).toHaveLength(0);
  });

  describe('begun in a Jump', () => {
    /** A Jump on Tick 1, held for `held` Ticks, the button pressed on Tick `at_`. */
    const leap = (at_: number, held: number, more: Scene = {}) =>
      scene({ ticks: 160, tracks: [Array.from({ length: 100 }, (_, k) => hold(1, { jump: k === 0, jumpHeld: k < held, special: k === at_ - 1 })).flat()], ...more });
    const landed = (run: ScriptRun) => of(run, 'Land').find((e) => e.fighter === 0)!.tick;
    const slammed = (run: ScriptRun) => of(run, 'Shockwave').map((e) => e.tick);

    it('comes down as its wielder lands, however long it flies: raised until then', () => {
      for (const held of [25, 40, 60]) {
        const run = leap(3, held);
        expect(landed(run) - 3).toBeGreaterThan(T.releaseEnd);
        expect(slammed(run)).toEqual([landed(run) + 1]);
        expect(of(run, 'Shockwave')[0]!.from.y).toBe(0);
        expect(reached(run)).toEqual([1]);
        // The Release is played whole, straight on into the ground.
        expect(run.states.filter((s) => s.fighters[0]!.action.kind === 'Cast' && (s.fighters[0]!.action as CastAction).phase === 'Release')).toHaveLength(T.releaseEnd - T.windUpEnd);
      }
    });

    it('gives its whole warning though it lands sooner', () => {
      for (const at_ of [10, 25, 38]) {
        const run = leap(at_, 0);
        expect(landed(run)).toBeLessThan(at_ + MOMENT - 1);
        expect(slammed(run)).toEqual([at_ + MOMENT - 1]);
        expect(reached(run)).toEqual([1]);
      }
    });

    it('waits for the ground when it drops away under it, and slams there', () => {
      // Jumping forward off the ledge (z = 1, 0.6 m high) onto the low ground.
      const run = scene({
        arena: 'ledge', ticks: 160, others: [at(0, -4)], change: (f, i) => (i === 0 ? { ...f, y: 0.6, position: { x: 0, z: 2.2 }, facing: Math.PI } : f),
        tracks: [Array.from({ length: 100 }, (_, k) => hold(1, { jump: k === 0, jumpHeld: k < 40, special: k === 2, move: { x: 0, z: -1 } })).flat()],
      });
      expect(slammed(run)).toEqual([landed(run) + 1]);
      expect(of(run, 'Shockwave')[0]!.from.y).toBe(0);
    });

    it('takes the rest of its Rage as it slams, and is broken off by a Hit in the air', () => {
      const intent = (k: number): Partial<Intent> => ({ jump: k === 0, jumpHeld: k < 40, special: k === 2 });
      let m = match(tuning, 'Sledge Hammer', 50);
      for (let k = 0; k < 40; k++) m = run(tuning, m, 1, intent(k));
      expect(me(m).air).toBeDefined();
      expect(me(m).rage!.points).toBe(50 - QUAKE.startCost!);
      expect(me(run(tuning, m, 80, {})).rage!.points).toBe(0);
      const up = leap(3, 40, { ticks: 40 }).final;
      const down: SimState = { ...up, fighters: up.fighters.map((f, i) => (i === 0 ? { ...f, ...knockdown() } : f)) };
      expect(of(runScript(tuning, down, [], 120), 'Shockwave')).toHaveLength(0);
    });
  });

  it('frees a Bind it reaches, and a felled Fighter knocks others down on its way, for the wielder', () => {
    // Fighter 1 is thrown out into Fighter 2, who stands beyond the shock.
    const run = scene({ others: [at(0, 3.5), at(0, 4.4)], teams: [0, 1, 1], ticks: MOMENT + 40 });
    expect(reached(run)).toEqual([1]);
    expect(of(run, 'ChainKnockdown')).toMatchObject([{ fighter: 2, source: 0 }]);
  });

  it('gives its wielder no Rage, by the falls it causes neither nor by a kill', () => {
    let m = run(tuning, match(tuning, 'Sledge Hammer', 50, 2), MOMENT - 1, {});
    m = run(tuning, alter(match(tuning, 'Sledge Hammer', 50, 2), 1, { hp: 5 }), 1, G);
    const seen: SimEvent[] = [];
    m = run(tuning, m, MOMENT - 1, {}, {}, seen);
    expect(seen.filter((e) => e.type === 'ShockHit')).toHaveLength(1);
    expect(seen.filter((e) => e.type === 'Death')).toMatchObject([{ fighter: 1 }]);
    expect(me(m).rage!.points).toBe(0);
  });
});

describe('shots', () => {
  const thrown = (run: ScriptRun) => run.states[LEAVES]!.daggers;

  it('leave the off hand at once, spread evenly over their angle, and are none of the Fighter\'s own', () => {
    const run = fan({ others: [at(0, 20)] });
    expect(of(run, 'DaggerThrown')).toMatchObject([{ tick: LEAVES, thrower: 0, kind: shots.projectile, shots: 5 }]);
    const flying = thrown(run);
    expect(flying.map((d) => d.shot)).toEqual([0, 1, 2, 3, 4]);
    expect(flying.map((d) => Math.round((Math.atan2(d.velocity.x, d.velocity.z) * 180) / Math.PI))).toEqual([-30, -15, 0, 15, 30]);
    for (const d of flying) expect(Math.hypot(d.velocity.x, d.velocity.y, d.velocity.z)).toBeCloseTo(knife.speed, 1);
    expect(run.final.fighters[0]!.daggers).toBe(run.states[0]!.fighters[0]!.daggers);
    // Flung with none left as well as with any.
    expect(thrown(fan({ change: (f) => ({ ...f, daggers: 0 }) }))).toHaveLength(5);
  });

  it('go straight without Homing', () => {
    const run = fan({ others: [at(1.5, 8)], ticks: LEAVES + 15 });
    const middle = (s: SimState) => s.daggers.find((d) => d.shot === 2)!;
    for (const s of run.states.slice(LEAVES, LEAVES + 14)) expect(middle(s).velocity.x).toBeCloseTo(0);
  });

  it('wound and Slow by their own data; at point blank two at most find one Fighter, the rest stop at its body', () => {
    const near = fan({ others: [at(0, 1.2)] });
    expect(of(near, 'DaggerHit')).toHaveLength(2);
    expect(near.final.fighters[1]!.hp).toBe(tuning.fighter.maxHp - 2 * knife.damage);
    const hit = near.states[of(near, 'DaggerHit')[1]!.tick]!.fighters[1]!;
    expect(hit.slow).toEqual({ ticks: knife.slow!.ticks, factor: knife.slow!.factor });
    // Far off they have spread: only the middle one finds it.
    expect(of(fan({ others: [at(0, 6)] }), 'DaggerHit')).toHaveLength(1);
    // Two standing side by side each take theirs.
    const pair = fan({ others: [at(-0.45, 1.3), at(0.45, 1.3)], teams: [0, 1, 1] });
    for (const who of [1, 2]) {
      const n = of(pair, 'DaggerHit').filter((e) => e.defender === who).length;
      expect(n).toBeGreaterThan(0);
      expect(n).toBeLessThanOrEqual(2);
    }
  });

  it('never free one of a stronger Slow, which itself starts afresh', () => {
    const slowed = (slow: FighterState['slow']) => fan({ others: [at(0, 6)], change: (f, i) => (i === 1 ? { ...f, slow } : f) });
    const run = slowed({ ticks: 300 });
    const tick = of(run, 'DaggerHit')[0]!.tick;
    expect(run.states[tick]!.fighters[1]!.slow!.factor).toBeUndefined();
    expect(run.states[tick]!.fighters[1]!.slow!.ticks).toBeGreaterThan(knife.slow!.ticks);
    const again = slowed({ ticks: 60, factor: knife.slow!.factor });
    expect(again.states[of(again, 'DaggerHit')[0]!.tick]!.fighters[1]!.slow!.ticks).toBe(knife.slow!.ticks);
  });

  it('are Blocked as a Throwing Dagger is, from the front, whatever the Block\'s Direction', () => {
    for (const direction of ['Left', 'Thrust'] as const) {
      const run = fan({ others: [at(0, 1.5)], tracks: [press, [...wait(LEAVES), ...hold(90, { block: true, direction })]] });
      expect(of(run, 'DaggerBlocked')).toHaveLength(2);
      expect(of(run, 'DaggerHit')).toHaveLength(0);
      expect(run.final.fighters[1]!.hp).toBe(tuning.fighter.maxHp);
    }
    // Its back turned, the Block is none.
    expect(of(fan({ others: [at(0, 1.5, 0)], tracks: [press, [...wait(LEAVES), ...hold(90, { block: true })]] }), 'DaggerHit')).toHaveLength(2);
  });

  it('fly through teammates, and do an Aegis nothing', () => {
    const run = fan({ others: [at(0, 1.5), at(0, 5)], teams: [0, 0, 1] });
    expect(of(run, 'DaggerHit').map((e) => e.defender)).toEqual([2]);
    const aegis = fan({ others: [at(0, 1.5)], change: (f, i) => (i === 1 ? { ...f, special: { name: 'Aegis', until: 999, weapon: f.weapon } } : f) });
    expect(of(aegis, 'DaggerHit').map((e) => [e.damage, e.absorbed])).toEqual([[0, true], [0, true]]);
    expect(aegis.final.fighters[1]!.slow).toBeUndefined();
  });

  it('give no Rage, in flight after the cast is over neither, and none is spent on them again', () => {
    const quick: TuningData = { ...tuning, projectiles: { ...tuning.projectiles, [shots.projectile]: { ...knife, speed: 6, loft: 20 } } };
    const seen: SimEvent[] = [];
    let m = run(quick, match(quick, 'Longsword', 50, 3.5), 1, G);
    m = run(quick, m, 120, {}, {}, seen);
    expect(seen.some((e) => e.type === 'DaggerHit')).toBe(true);
    expect(me(m).rage!.points).toBe(0);
  });

  it('follow the Player\'s sight up to the moment they leave', () => {
    const sight = { from: { x: 0, y: 1.6, z: 0 }, dir: { x: 0.6, y: 0, z: 0.8 } } as unknown as NonNullable<Intent['sight']>;
    const run = fan({ others: [at(0, 20)], tracks: [[...press, ...hold(LEAVES, { sight })]], ticks: LEAVES + 1 });
    const middle = thrown(run).find((d) => d.shot === 2)!;
    expect(Math.atan2(middle.velocity.x, middle.velocity.z)).toBeGreaterThan(0.4);
    expect('sight' in run.final.fighters[0]!.action).toBe(true);
    expect('sight' in (scene({ tracks: [hold(9, { ...G, sight })], ticks: 9 }).final.fighters[0]!.action as CastAction)).toBe(false);
  });

  describe('in rounds', () => {
    const { rounds, roundTicks } = shots as Required<typeof shots>;
    const LAST = LEAVES + (rounds - 1) * roundTicks;
    const volley = (more: Scene = {}) => fan({ t: tuning, ticks: LAST + 40, ...more });

    it('leave one round after another, each a throw of its own, for one Rage', () => {
      const run = volley({ others: [at(0, 20)] });
      expect(of(run, 'DaggerThrown').map((e) => [e.tick, e.shots])).toEqual(Array.from({ length: rounds }, (_, k) => [LEAVES + k * roundTicks, shots.count]));
      const near = volley({ others: [at(0, 1.2)] });
      expect(of(near, 'DaggerHit')).toHaveLength(2 * rounds);
    });

    it('follow the sight, or the facing, from round to round', () => {
      const look = (x: number, z: number) => ({ from: { x: 0, y: 1.6, z: 0 }, dir: { x, y: 0, z } }) as unknown as NonNullable<Intent['sight']>;
      const run = volley({ others: [at(0, 20)], tracks: [[...press, ...hold(LEAVES, { sight: look(0, 1) }), ...hold(60, { sight: look(0.8, 0.6) })]] });
      const yaw = (tick: number) => { const v = run.states[tick]!.daggers.at(-3)!.velocity; return Math.atan2(v.x, v.z); };
      expect(yaw(LEAVES)).toBeCloseTo(0, 1);
      expect(yaw(LAST)).toBeGreaterThan(0.8);
    });

    it('are stopped by what breaks the cast off, those still to come', () => {
      const before = volley({ others: [at(0, 20)], ticks: LEAVES + 2 }).final;
      const down = { ...before, fighters: before.fighters.map((f, i) => (i === 0 ? { ...f, ...knockdown() } : f)) };
      expect(of(runScript(tuning, down, [], 60), 'DaggerThrown')).toHaveLength(0);
      expect(of(runScript(tuning, before, [], 60), 'DaggerThrown')).toHaveLength(rounds - 1);
    });

    it('are all stopped by one Block, raised as the first leaves; not by one from before', () => {
      const blocked = (from: number) => volley({ others: [at(0, 1.5)], tracks: [press, [...wait(from), ...hold(200, { block: true, direction: 'Left' })]] });
      expect(of(blocked(LEAVES), 'DaggerHit')).toHaveLength(0);
      expect(of(blocked(LEAVES), 'DaggerBlocked')).toHaveLength(2 * rounds);
      expect(of(blocked(5), 'DaggerHit').length).toBeGreaterThan(0);
    });
  });

  describe('thrown at a sight on no enemy', () => {
    const level = { from: { x: 0, y: 1.6, z: 0 }, dir: { x: 0, y: 0, z: 1 } } as unknown as NonNullable<Intent['sight']>;
    const looking = (more: Scene) => fan({ tracks: [[...press, ...hold(LEAVES, { sight: level })]], ...more });
    const beside = (d: number, deg = 15) => at(Math.sin((deg * Math.PI) / 180) * d, Math.cos((deg * Math.PI) / 180) * d);

    it('reach an enemy beside the crosshair, near or far, and not over its head', () => {
      for (const d of [2, 4, 6, 8]) expect(of(looking({ others: [beside(d)] }), 'DaggerHit').length, `${d} m`).toBeGreaterThan(0);
    });

    it('are levelled on the nearest enemy, no teammate, and none outside the fan or behind a Wall', () => {
      const up = (run: ScriptRun) => thrown(run)[2]!.velocity.y;
      const alone = up(looking({ others: [at(0, -5)] }));
      expect(alone).toBeCloseTo(knife.speed * Math.sin((knife.loft * Math.PI) / 180), 1);
      const near = up(looking({ others: [beside(2)] }));
      expect(near).toBeLessThan(alone);
      expect(up(looking({ others: [beside(9, -15), beside(2)] }))).toBeCloseTo(near, 1);
      expect(up(looking({ others: [beside(2), at(0, -5)], teams: [0, 0, 1] }))).toBeCloseTo(alone, 6);
      expect(up(looking({ others: [beside(3, 60)] }))).toBeCloseTo(alone, 6);
      expect(up(looking({ others: [beside(4)], arena: 'wall' }))).toBeCloseTo(alone, 6);
    });
  });

  it('home a little: onto one between two knives, and never the whole fan onto one', () => {
    const between = at(Math.sin(0.13) * 8, Math.cos(0.13) * 8);
    expect(of(fan({ others: [between] }), 'DaggerHit')).toHaveLength(0);
    const homing: TuningData = { ...once, projectiles: tuning.projectiles };
    expect(of(fan({ t: homing, others: [between] }), 'DaggerHit').length).toBeGreaterThan(0);
    const flying = fan({ t: homing, others: [between], ticks: LEAVES + 15 }).final.daggers;
    const yaw = (shot: number) => { const d = flying.find((k) => k.shot === shot)!; return Math.round((Math.atan2(d.velocity.x, d.velocity.z) * 180) / Math.PI); };
    expect([yaw(0), yaw(4)]).toEqual([-30, 30]);
  });
});

describe('casts and the rest of the game', () => {
  it('the ground is met by the blade at a slam\'s moment, with every Weapon', () => {
    for (const weapon of Object.keys(tuning.weapons)) {
      const t = withWeapon(tuning, { special: 'Earthshaker' }, weapon);
      const f = scene({ t, weapons: [weapon, 'Longsword'], ticks: castTimings(t, weapon, QUAKE).releaseEnd + 1 }).final.fighters[0]!;
      expect(f.action).toMatchObject({ kind: 'Cast', phase: 'Recovery' });
      const { tip } = fighterPose(f, t).blade;
      expect(tip.y, weapon).toBeGreaterThan(-0.05);
      expect(tip.y, weapon).toBeLessThan(0.15);
    }
  });

  it('a cast with both a shock and shots does both at its moment', () => {
    const special: CastSpecial = { name: 'Both', kind: 'cast', cost: 50, aiRestSeconds: 0, motion: 'Earthshaker', walk: 0.5, shock, shots };
    const t = withWeapon({ ...tuning, specials: { ...tuning.specials, specials: { ...tuning.specials.specials, Both: special } } }, { special: 'Both' }, 'Halberd');
    const run = scene({ t, weapons: ['Halberd', 'Longsword'], ticks: MOMENT });
    expect(of(run, 'Shockwave')).toHaveLength(1);
    expect(run.final.daggers).toHaveLength(5);
  });

  it('leave nothing in the state of a Fighter that has not cast, nor once one is over', () => {
    const run = fan({ others: [at(0, 20)], ticks: 200 });
    const plain = fan({ others: [at(0, 20)], tracks: [], ticks: 200 });
    expect(Object.keys(run.final.fighters[0]!).sort()).toEqual(Object.keys(plain.final.fighters[0]!).sort());
    expect(run.final.daggers).toEqual([]);
  });

  it('come back the same from any snapshot, and play the same twice', () => {
    for (const weapon of ['Sledge Hammer', 'Longsword']) {
      const start = createInitialState(tuning, 1, [at(0, 0, 0), at(0, 2)], [weapon, 'Longsword'], undefined, 'open');
      const intents = (n: number) => [{ ...IDLE_INTENT, special: n < 40 }, { ...IDLE_INTENT, move: { x: 0.3, z: 0 }, block: n > 20 && n < 30 }];
      const hashes: string[] = [];
      let s = start;
      for (let n = 0; n < 110; n++) {
        s = step(n % 7 === 0 ? restore(snapshot(s)) : s, intents(n), tuning);
        hashes.push(String(hashState(s)));
      }
      let again = start;
      const second = Array.from({ length: 110 }, (_, n) => String(hashState((again = step(again, intents(n), tuning)))));
      expect(second).toEqual(hashes);
    }
  });
});
