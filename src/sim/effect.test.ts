/**
 * Timed effects (docs/plans/specials.md, Stage 2): each flag on its own, whatever the Weapon; when one starts and every way it ends; and mixes.
 * That each effect runs with every Weapon from the press to its end is special.test.ts's.
 */
import { describe, expect, it } from 'vitest';
import { loadTuningData, spinUpChargeTicks, withWeapon, type EffectFlags, type TuningData } from '../tuning';
import {
  attack, attackTimings, createInitialState, createMatch, disarmFighter, arenaOf, hashState, hashValue, hold, IDLE_INTENT, restore, runScript, secondsToTicks, snapshot, step, stepMatch, wait,
  type AttackAction, type FighterState, type Intent, type MatchState, type ScriptRun, type SimEvent, type SimState, type Track,
} from './index';
import { wholeSpecials } from './wholeSpecials.testdata';

const tuning = wholeSpecials(loadTuningData());
const SECONDS = 8;
const G: Intent = { ...IDLE_INTENT, special: true };
/** `weapon` with a Special of these flags, called `Test`, over the standard data. */
const withEffect = (weapon: string, flags: EffectFlags, base: TuningData = tuning): TuningData =>
  withWeapon({ ...base, specials: { ...base.specials, specials: { ...base.specials.specials, Test: { name: 'Test', kind: 'effect', cost: 50, aiRestSeconds: 0, seconds: SECONDS, ...flags } } } }, { special: 'Test' }, weapon);
/** The state of an effect that has run since Tick 0, for the Fighters `who`. */
const running = (s: SimState, who: readonly number[], until = SECONDS * 60): SimState => ({ ...s, fighters: s.fighters.map((f, i) => (who.includes(i) ? { ...f, special: { name: 'Test', until, weapon: f.weapon } } : f)) });

const facing = (distance: number) => [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: distance }, facing: Math.PI }];

interface Scene {
  readonly flags: EffectFlags;
  readonly weapons: readonly [string, string];
  /** Who has the effect running: Fighter 0 unless said. */
  readonly who?: readonly number[];
  readonly distance?: number;
  readonly a?: Track;
  readonly b?: Track;
  readonly teams?: readonly number[];
  readonly ticks?: number;
  readonly change?: (f: FighterState, i: number) => FighterState;
}
/** Two Fighters face to face, one with `weapons[0]`'s effect running (every Weapon has it, so either may). */
function scene({ flags, weapons, who = [0], distance = 1.3, a = [], b = [], teams, ticks, change = (f) => f }: Scene): ScriptRun & { t: TuningData } {
  const t = withEffect(weapons[1], flags, withEffect(weapons[0], flags));
  const placed = createInitialState(t, 1, facing(distance), weapons, teams);
  const from = running(placed, who);
  return { ...runScript(t, { ...from, fighters: from.fighters.map(change) }, [a, b], ticks), t };
}
const of = <T extends SimEvent['type']>(run: ScriptRun, type: T) => run.events.filter((e): e is Extract<SimEvent, { type: T }> & { tick: number } => e.type === type);
const block = (direction: 'Overhead' | 'Left' | 'Right' | 'Thrust', ticks = 200): Track => hold(ticks, { block: true, direction });
const swinging = (direction: 'Overhead' | 'Left' | 'Right' | 'Thrust', ticks: number): Track => hold(ticks, { attack: true, direction });

/** A Match with Fighter 0 holding `weapon` whose Special is an effect with `flags`, its Rage at `rage`. */
function match(t: TuningData, weapon: string, rage = 50, distance = 9): MatchState {
  return alter(createMatch(t, { bestOf: 3, arena: 'circle', distance, weapons: [weapon, 'Longsword'], metered: [0] }), 0, { rage: { points: rage } });
}
const alter = (m: MatchState, i: number, more: Partial<FighterState>): MatchState => ({ ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, k) => (k === i ? { ...f, ...more } : f)) } });
const me = (m: MatchState): FighterState => m.duel.fighters[0]!;
function run(t: TuningData, m: MatchState, ticks: number, mine: Intent, theirs: Intent = IDLE_INTENT, seen: SimEvent[] = []): MatchState {
  for (let n = 0; n < ticks; n++) {
    m = stepMatch(m, [mine, theirs], t);
    seen.push(...m.duel.events);
  }
  return m;
}

describe('an effect', () => {
  const t = withEffect('Longsword', { lifeSteal: 0.5 });

  it('starts on a press in the middle of a swing, which goes on, and spends its cost at once', () => {
    const swung = run(t, match(t, 'Longsword', 80), 5, { ...IDLE_INTENT, attack: true });
    const m = run(t, swung, 1, { ...G, attack: true });
    expect(me(m).action).toMatchObject({ kind: 'Attack', phase: 'Wind-up' });
    expect(me(m).motion.tick).toBe(me(swung).motion.tick + 1);
    expect(me(m).special).toEqual({ name: 'Test', until: 6 + SECONDS * 60, weapon: 'Longsword' });
    expect(me(m).rage!.points).toBe(30);
  });

  it('does not start without the Rage (denied), in a Stagger, a Knockdown or a Bind, or from a button already held', () => {
    const seen: SimEvent[] = [];
    expect(me(run(t, match(t, 'Longsword', 49), 1, G, IDLE_INTENT, seen)).special).toBeUndefined();
    expect(seen.some((e) => e.type === 'RageDenied')).toBe(true);
    for (const action of [
      { kind: 'Stagger', cause: 'Hit', ticks: 10 },
      { kind: 'Knockdown', phase: 'Down', ticks: 5, total: 60 },
    ] as unknown as FighterState['action'][])
      expect(me(run(t, alter(match(t, 'Longsword', 100), 0, { action }), 1, G)).special, action.kind).toBeUndefined();
    const bound = (role: 'Wrench' | 'Caught') => ({ action: { kind: 'Bind', role, with: role === 'Caught' ? 1 : 0, direction: 'Left', ticks: 0 } }) as unknown as Partial<FighterState>;
    const locked = alter(alter(match(t, 'Longsword', 100, 1.3), 0, bound('Caught')), 1, bound('Wrench'));
    expect(me(run(t, locked, 1, G)).action.kind).toBe('Bind');
    expect(me(run(t, locked, 1, G)).special).toBeUndefined();
    // Held from before (its Tick ran out while it was held): it takes a new press.
    const m = run(t, alter(match(t, 'Longsword', 100), 0, { specialHeld: true }), 5, G);
    expect(me(m).special).toBeUndefined();
    expect(me(run(t, run(t, m, 1, IDLE_INTENT), 1, G)).special).toBeDefined();
  });

  it('ignores a press while it runs, and earns and drains no Rage then', () => {
    let m = run(t, match(t, 'Longsword', 100, 1.4), 1, G);
    const { until } = me(m).special!;
    m = run(t, run(t, m, 30, IDLE_INTENT), 3, G);
    expect(me(m).special!.until).toBe(until);
    const seen: SimEvent[] = [];
    m = run(t, m, 60, { ...IDLE_INTENT, attack: true, direction: 'Left' }, IDLE_INTENT, seen);
    m = run(t, m, 60, IDLE_INTENT, IDLE_INTENT, seen);
    expect(seen.some((e) => e.type === 'Hit' && e.attacker === 0 && e.damage > 0)).toBe(true);
    expect(seen.some((e) => e.type === 'RageDenied')).toBe(false);
    expect(me(m).rage!.points).toBe(50);
  });

  it('runs on while Sheathed, and ends with its Weapon, lost or changed for another, at its Fighter’s Death and with the Duel', () => {
    let m = run(t, match(t, 'Longsword'), 1, G);
    expect(me(run(t, alter(m, 0, { sheathed: true }), 5, IDLE_INTENT)).special).toBeDefined();
    const seen: SimEvent[] = [];
    expect(me(run(t, alter(m, 0, { weapon: 'Halberd' }), 1, IDLE_INTENT, IDLE_INTENT, seen)).special).toBeUndefined();
    const lost = disarmFighter(m.duel.fighters, 0, 1, 10, arenaOf(t, m.duel.arena), t, () => undefined);
    expect(me(run(t, alter(m, 0, lost), 1, IDLE_INTENT, IDLE_INTENT, seen)).special).toBeUndefined();
    expect(seen.filter((e) => e.type === 'Effect')).toEqual([1, 2].map(() => ({ type: 'Effect', fighter: 0, name: 'Test', on: false })));
    // Killed with it running, the last of its Tick ends it, and the next Duel starts without.
    m = run(t, alter(alter(m, 0, { hp: 1, position: { x: 0, z: 0 }, facing: 0 }), 1, { position: { x: 0, z: 1.3 }, facing: Math.PI }), 5, IDLE_INTENT, { ...IDLE_INTENT, attack: true });
    m = run(t, m, 60, IDLE_INTENT);
    expect(me(m).hp).toBe(0);
    expect(me(m).special).toBeUndefined();
    let won = run(t, match(t, 'Longsword', 100, 1.3), 1, G);
    won = run(t, alter(won, 1, { hp: 1 }), 60, { ...IDLE_INTENT, attack: true });
    const duel = won.duelNumber ?? 1;
    for (let k = 0; k < 1200 && (won.duelNumber ?? 1) === duel; k++) won = stepMatch(won, [IDLE_INTENT, IDLE_INTENT], t);
    expect(me(won).special).toBeUndefined();
  });

  it('leaves a Fighter without one hashing as before, and plays the same from a snapshot taken while it runs', () => {
    const t2 = withEffect('Flail', { swingSpeed: 1.8, noRecovery: true, fullSpinUp: true, unblockable: true, lifeSteal: 0.5 });
    const fight = (from: MatchState) => run(t2, from, 200, { ...IDLE_INTENT, attack: true, direction: 'Left' }, { ...IDLE_INTENT, attack: true, direction: 'Right' });
    const from = run(t2, run(t2, match(t2, 'Flail', 50, 1.6), 1, G), 20, { ...IDLE_INTENT, attack: true });
    expect(hashValue(fight(JSON.parse(JSON.stringify(from)) as MatchState))).toBe(hashValue(fight(from)));
    const s = scene({ flags: { swingSpeed: 2 }, weapons: ['Longsword', 'Longsword'], a: swinging('Left', 60), ticks: 30 });
    const intents = [{ ...IDLE_INTENT, attack: true }, IDLE_INTENT];
    expect(hashState(step(restore(snapshot(s.final)), intents, s.t))).toBe(hashState(step(s.final, intents, s.t)));
    const plain = runScript(tuning, createInitialState(tuning, 1), [attack('Left'), []], 90).final.fighters[0]!;
    expect(['special', 'specialHeld'].some((k) => k in plain)).toBe(false);
  });
});

describe('swingSpeed', () => {
  const timed = (weapon: string, pace: number) => {
    const base = attackTimings(tuning, weapon, 'Left');
    return { windUpEnd: base.windUpEnd / pace, end: base.end / pace };
  };
  it.each(['Twin Swords', 'Longsword', 'Dagger', 'Sledge Hammer'])('plays every phase of the %s that many times as fast', (weapon) => {
    const s = scene({ flags: { swingSpeed: 1.8 }, weapons: [weapon, 'Longsword'], distance: 6, a: attack('Left'), ticks: 150 });
    const phase = (p: string) => of(s, 'AttackPhase').find((e) => e.phase === p)!.tick;
    const { windUpEnd, end } = timed(weapon, 1.8);
    expect(Math.abs(phase('Release') - phase('Wind-up') - windUpEnd)).toBeLessThanOrEqual(1.5);
    const idle = s.states.findIndex((x, k) => k > phase('Release') && x.fighters[0]!.action.kind === 'Idle');
    expect(Math.abs(idle - phase('Wind-up') - end)).toBeLessThanOrEqual(2.5);
  });

  it('is the pace a swing starts with, to its end: the playhead never jumps as the effect starts or ends', () => {
    // It ends 6 Ticks into the swing: the swing plays on as fast.
    const start = (until: number) => {
      const s = scene({ flags: { swingSpeed: 1.8 }, weapons: ['Longsword', 'Longsword'], distance: 6, a: attack('Left'), ticks: 100, change: (f, i) => (i === 0 ? { ...f, special: { ...f.special!, until } } : f) });
      return s.states.map((x) => x.fighters[0]!.motion.tick);
    };
    expect(start(6)).toEqual(start(300));
    // And one already under way as it starts keeps the Weapon's own.
    const t = withEffect('Longsword', { swingSpeed: 1.8 });
    const m = run(t, run(t, run(t, match(t, 'Longsword'), 5, { ...IDLE_INTENT, attack: true }), 1, G), 3, IDLE_INTENT);
    expect((me(m).action as AttackAction).pace).toBeUndefined();
  });

  it('shortens the Chamber window with nothing else: one is still possible, at its start', () => {
    const { windUpEnd, releaseEnd } = attackTimings(tuning, 'Longsword', 'Left');
    let chambers = 0;
    for (let wait_ = 0; wait_ < windUpEnd + releaseEnd; wait_++) {
      const s = scene({ flags: { swingSpeed: 1.8 }, weapons: ['Longsword', 'Longsword'], who: [1], a: attack('Left'), b: [...wait(wait_), ...attack('Right')], ticks: 90 });
      if (of(s, 'Chamber').some((e) => e.chamberer === 1)) chambers++;
    }
    expect(chambers).toBeGreaterThan(0);
  });

  it('is what the Attack’s Hits read too: the body speeds up, the damage stays a swing’s', () => {
    const [plain, quick] = [[], [0]].map((who) => of(scene({ flags: { swingSpeed: 1.8 }, weapons: ['Longsword', 'Longsword'], who, a: attack('Left'), ticks: 90 }), 'Hit')[0]!);
    const speedDamage = tuning.fighter.speedDamage!;
    expect(quick!.bladeSpeed).toBeGreaterThan(plain!.bladeSpeed);
    expect(quick!.damage).toBeLessThanOrEqual(plain!.damage * speedDamage.max / speedDamage.min);
  });
});

describe('noRecovery', () => {
  const wound = (s: ScriptRun) => of(s, 'AttackPhase').filter((e) => e.fighter === 0 && e.phase === 'Wind-up').map((e) => e.tick);

  it.each([['misses', 6], ['Hits', 1.3]] as const)('starts the next Attack as the last one’s Release ends while attack is held, one that %s', (_what, distance) => {
    const s = scene({ flags: { noRecovery: true }, weapons: ['Longsword', 'Longsword'], distance, a: swinging('Left', 200), ticks: 200, change: (f) => ({ ...f, hp: 1000, maxHp: 1000 }) });
    const { releaseEnd } = attackTimings(tuning, 'Longsword', 'Left');
    const starts = wound(s);
    expect(starts.length).toBeGreaterThan(2);
    if (distance > 2) for (let k = 1; k < starts.length; k++) expect(starts[k]! - starts[k - 1]!).toBeLessThanOrEqual(releaseEnd + 2);
    // A Hit freezes both for its Hit-stop, and no more.
    else expect(of(s, 'Hit').length).toBeGreaterThan(1);
  });

  it('follows the Direction aimed, and with attack let go plays the Recovery out', () => {
    const s = scene({ flags: { noRecovery: true }, weapons: ['Longsword', 'Longsword'], distance: 6, a: [...swinging('Left', 20), ...swinging('Thrust', 200)], ticks: 80 });
    const dirs = s.states.flatMap((x) => (x.fighters[0]!.action.kind === 'Attack' ? [x.fighters[0]!.action.direction] : []));
    expect([dirs[0], dirs.at(-1)]).toEqual(['Left', 'Thrust']);
    const tapped = (flags: EffectFlags) => scene({ flags, weapons: ['Longsword', 'Longsword'], distance: 6, a: attack('Left'), ticks: 120 }).states.findIndex((x, k) => k > 3 && x.fighters[0]!.action.kind === 'Idle');
    expect(tapped({ noRecovery: true })).toBe(tapped({ lifeSteal: 1 }));
  });

  it.each(['Twin Swords', 'Longsword'])('leaves the victim of a Flurry with the %s time to Block its next swing, as its Staggers are as much shorter as it is faster', (weapon) => {
    const s = scene({ flags: { noRecovery: true, swingSpeed: 1.8 }, weapons: [weapon, 'Longsword'], a: swinging('Left', 200), b: [...wait(20), ...block('Right')], ticks: 120 });
    expect(of(s, 'Hit')).toHaveLength(1);
    expect(of(s, 'Block').length).toBeGreaterThan(0);
  });

  it('is still stopped by a Block, which Staggers it', () => {
    const s = scene({ flags: { noRecovery: true, swingSpeed: 1.8 }, weapons: ['Twin Swords', 'Longsword'], a: swinging('Overhead', 100), b: block('Overhead'), ticks: 60 });
    expect(of(s, 'Block').length).toBeGreaterThan(0);
    expect(of(s, 'Stagger')[0]).toMatchObject({ fighter: 0, cause: 'Blocked' });
  });
});

describe('lifeSteal', () => {
  it('heals by that share of the HP really taken, no overkill, up to max HP', () => {
    const hit = (hp: number, theirs: number) => scene({ flags: { lifeSteal: 0.5 }, weapons: ['Dagger', 'Longsword'], distance: 1.1, a: attack('Left'), ticks: 90, change: (f, i) => ({ ...f, hp: i === 0 ? hp : theirs }) });
    const s = hit(20, 100);
    const taken = 100 - s.final.fighters[1]!.hp;
    expect(taken).toBeGreaterThan(5);
    expect(s.final.fighters[0]!.hp).toBeCloseTo(20 + taken / 2);
    expect(of(s, 'LifeSteal')).toEqual([{ type: 'LifeSteal', fighter: 0, from: 1, amount: taken / 2, point: of(s, 'Hit')[0]!.point, tick: expect.any(Number) }]);
    expect(hit(20, 2).final.fighters[0]!.hp).toBeCloseTo(21);
    expect(hit(99, 100).final.fighters[0]!.hp).toBe(100);
    expect(of(hit(100, 100), 'LifeSteal')).toEqual([]);
  });

  it('draws nothing from a teammate, a Block, a Kick or a Throwable', () => {
    const wounded = (f: FighterState) => ({ ...f, hp: 50 });
    const from = (more: Partial<Scene>) => of(scene({ flags: { lifeSteal: 0.5 }, weapons: ['Dagger', 'Longsword'], distance: 1.1, a: attack('Left'), ticks: 120, change: wounded, ...more }), 'LifeSteal');
    expect(from({ teams: [0, 0] })).toEqual([]);
    expect(from({ b: block('Right') })).toEqual([]);
    expect(from({ a: hold(1, { kick: true }) })).toEqual([]);
    const thrown = scene({ flags: { lifeSteal: 0.5 }, weapons: ['Dagger', 'Longsword'], distance: 3, a: [...hold(30, { throw: true }), ...wait(60)], ticks: 120, change: wounded });
    expect(of(thrown, 'DaggerHit').length).toBeGreaterThan(0);
    expect(of(thrown, 'LifeSteal')).toEqual([]);
  });

  it('comes out the same for both in a Trade, whoever is judged first, and never raises the felled', () => {
    const trade = (hp: number) => scene({ flags: { lifeSteal: 0.5 }, weapons: ['Longsword', 'Longsword'], who: [0, 1], a: attack('Overhead'), b: attack('Overhead'), ticks: 100, change: (f) => ({ ...f, hp }) });
    const even = trade(60);
    expect(of(even, 'Hit')).toHaveLength(2);
    expect(even.final.fighters[0]!.hp).toBeCloseTo(even.final.fighters[1]!.hp);
    expect(trade(5).final.fighters.map((f) => f.hp)).toEqual([0, 0]);
  });
});

describe('invulnerable', () => {
  const flags = { invulnerable: true } as const;
  /** Fighter 1 has it; Fighter 0 does what it likes to it. */
  const struck = (more: Partial<Scene>) => scene({ flags, weapons: ['Longsword', 'Longsword'], who: [1], ticks: 120, ...more });
  const unharmed = (s: ScriptRun, what: string) => {
    for (const x of s.states) {
      expect(x.fighters[1]!.hp, what).toBe(100);
      expect(['Stagger', 'Knockdown', 'Bind'], what).not.toContain(x.fighters[1]!.action.kind);
      expect(x.fighters[1]!.slow, what).toBeUndefined();
    }
  };

  it('takes no damage, Stagger or Knockdown from any blade, light or Heavy, and says so', () => {
    for (const weapon of ['Longsword', 'Sledge Hammer', 'Flail']) {
      const s = struck({ weapons: [weapon, 'Longsword'], distance: 1.4, a: attack('Left'), ticks: 200 });
      unharmed(s, weapon);
      const hits = of(s, 'Hit').filter((e) => e.defender === 1);
      expect(hits.length, weapon).toBeGreaterThan(0);
      for (const e of hits) expect(e).toMatchObject({ damage: 0, absorbed: true });
    }
  });

  it('keeps swinging through a blow, and is untouched by a Punch, a Throwable and a Whirlwind', () => {
    const through = struck({ a: attack('Overhead'), b: [...wait(4), ...attack('Left')] });
    expect(of(through, 'Hit').some((e) => e.defender === 0 && e.damage > 0)).toBe(true);
    unharmed(through, 'Trade');
    const punched = struck({ distance: 0.9, a: attack('Left'), change: (f, i) => (i === 0 ? { ...f, sheathed: true } : f) });
    expect(of(punched, 'PunchLanded')[0]).toMatchObject({ damage: 0, absorbed: true });
    unharmed(punched, 'Punch');
    const thrown = struck({ weapons: ['Dagger', 'Longsword'], distance: 3, a: [...hold(30, { throw: true }), ...wait(60)] });
    expect(of(thrown, 'DaggerHit')[0]).toMatchObject({ damage: 0, absorbed: true });
    unharmed(thrown, 'Throwable');
    const t = withEffect('Longsword', flags);
    const whirls = withWeapon(t, { special: 'Whirlwind' }, 'Quarterstaff');
    const placed = createInitialState(whirls, 1, facing(1.6), ['Quarterstaff', 'Longsword']);
    const spun = runScript(whirls, running(placed, [1]), [[...hold(90, { special: true, direction: 'Right' }), ...wait(1)], []], 220);
    expect(of(spun, 'Hit').filter((e) => e.absorbed && e.whirlwind).length).toBeGreaterThan(0);
    unharmed(spun, 'Whirlwind');
  });

  it('is pushed by a Kick, as far as one that fells, and keeps its feet', () => {
    const away = (who: readonly number[], b: Track = []) => struck({ who, distance: 1, a: hold(1, { kick: true }), b });
    const s = away([1]);
    expect(of(s, 'KickLanded')[0]).toMatchObject({ outcome: 'Shove', damage: 0, absorbed: true });
    unharmed(s, 'Kick');
    expect(s.final.fighters[1]!.position.z).toBeGreaterThan(1.2);
    // Stepping, a Kick fells anyone else.
    const step: Track = [...wait(of(s, 'KickLanded')[0]!.tick - 2), ...hold(3, { move: { x: 1, z: 0 } })];
    expect(of(away([], step), 'KickLanded')[0]).toMatchObject({ outcome: 'Knockdown' });
    const stepping = away([1], step);
    unharmed(stepping, 'Kick on the move');
    expect(stepping.final.fighters[1]!.position.z).toBeGreaterThan(s.final.fighters[1]!.position.z);
  });

  it('never has its Block broken', () => {
    const broken = (who: readonly number[]) => struck({ who, weapons: ['Sledge Hammer', 'Dagger'], distance: 1.5, a: attack('Left'), b: block('Right') });
    expect(of(broken([]), 'Block')[0]).toMatchObject({ broken: true });
    const s = broken([1]);
    expect(of(s, 'Block')[0]!.broken).toBeUndefined();
    unharmed(s, 'Block Break');
  });

  it('is never caught in a Bind or Disarmed by a Primed Blade, which stays primed', () => {
    const t = withEffect('Longsword', flags);
    const caught = (who: readonly number[]) => {
      const placed = createInitialState(t, 1, facing(1.3), ['Arming Sword', 'Longsword']);
      const from = running(placed, who);
      return runScript(t, { ...from, fighters: from.fighters.map((f, i) => (i === 0 ? { ...f, special: { name: 'Primed Blade' } } : f)) }, [block('Left'), attack('Right')], 120);
    };
    expect(of(caught([]), 'Bind')).toHaveLength(1);
    const s = caught([1]);
    expect(of(s, 'Block')).toHaveLength(1);
    expect([...of(s, 'Bind'), ...of(s, 'Disarmed')]).toEqual([]);
    expect(s.final.fighters[0]!.special).toEqual({ name: 'Primed Blade' });
  });

  it('lands unhurt from any height, also lying down', () => {
    const lying = { kind: 'Knockdown', phase: 'Down', ticks: 0, total: 400 } as unknown as FighterState['action'];
    const drop = (who: readonly number[], down: boolean) =>
      struck({ who, distance: 5, change: (f, i) => (i === 1 ? { ...f, y: 9, air: { vx: 0, vz: 0, vy: 0, peakY: 9, ticks: 0, jumped: false }, ...(down && { action: lying }) } : f) });
    const landed = (s: ScriptRun) => of(s, 'Land').find((e) => e.fighter === 1)!;
    expect(landed(drop([], true)).damage).toBeGreaterThan(0);
    expect(landed(drop([1], true)).damage).toBe(0);
    expect(drop([1], true).final.fighters[1]!.hp).toBe(100);
    expect(of(drop([], false), 'Stagger').some((e) => e.fighter === 1)).toBe(true);
    unharmed(drop([1], false), 'fall');
  });

  it('shakes off a Slow as it starts, earns nobody Rage and feeds no lifeSteal', () => {
    const t = withEffect('Longsword', { invulnerable: true, lifeSteal: 0.5 });
    const m = run(t, alter(match(t, 'Longsword'), 0, { slow: { ticks: 40 } }), 1, G);
    expect(me(m).slow).toBeUndefined();
    const both = scene({ flags: { invulnerable: true, lifeSteal: 0.5 }, weapons: ['Longsword', 'Longsword'], who: [0, 1], a: attack('Left'), ticks: 90, change: (f) => ({ ...f, hp: 50, rage: { points: 0 } }) });
    expect(of(both, 'Hit').length).toBeGreaterThan(0);
    expect(of(both, 'LifeSteal')).toEqual([]);
    const rages = scene({ flags, weapons: ['Longsword', 'Longsword'], who: [1], a: attack('Left'), ticks: 90, change: (f) => ({ ...f, rage: { points: 0 } }) });
    expect(rages.final.fighters.map((f) => f.rage!.points)).toEqual([0, 0]);
  });
});

describe('unblockable', () => {
  it.each(['Longsword', 'Sword and Shield', 'Twin Swords'])('goes through the Block of a %s, which a Chamber still answers', (guard) => {
    for (const weapon of ['Flail', 'Dagger']) {
      const at = weapon === 'Flail' ? 1.6 : 1.1;
      const direction = weapon === 'Flail' ? 'Overhead' : 'Left';
      const held = block(direction === 'Left' ? 'Right' : direction, 200);
      const through = (who: readonly number[]) => scene({ flags: { unblockable: true }, weapons: [weapon, guard], who, distance: at, a: attack(direction), b: held, ticks: 100 });
      expect(of(through([]), 'Block').length, weapon).toBeGreaterThan(0);
      const s = through([0]);
      expect(of(s, 'Block'), weapon).toEqual([]);
      expect(of(s, 'Hit')[0], weapon).toMatchObject({ attacker: 0, defender: 1 });
      expect(s.final.fighters[1]!.hp).toBeLessThan(100);
    }
  });

  it('is Chambered as any Attack is, and never caught by a Primed Blade', () => {
    let chambers = 0;
    for (let late = 0; late < 40; late++) {
      const s = scene({ flags: { unblockable: true }, weapons: ['Longsword', 'Longsword'], a: attack('Left'), b: [...wait(late), ...attack('Right')], ticks: 90 });
      if (of(s, 'Chamber').some((e) => e.chamberer === 1)) chambers++;
    }
    expect(chambers).toBeGreaterThan(0);
    const t = withEffect('Longsword', { unblockable: true });
    const placed = running(createInitialState(t, 1, facing(1.3), ['Longsword', 'Arming Sword']), [0]);
    const s = runScript(t, { ...placed, fighters: placed.fighters.map((f, i) => (i === 1 ? { ...f, special: { name: 'Primed Blade' } } : f)) }, [attack('Left'), block('Right')], 90);
    expect(of(s, 'Bind')).toEqual([]);
    expect(of(s, 'Hit')).toHaveLength(1);
  });
});

describe('fullSpinUp', () => {
  const charges = (s: ScriptRun) => s.states.flatMap((x) => (x.fighters[0]!.action.kind === 'Attack' ? [x.fighters[0]!.action.charge] : []));

  it('has every Attack of a Flail at full from its first Tick: Whiff Chains, Chains and Feints too', () => {
    const full = spinUpChargeTicks(tuning.weapons.Flail!);
    const s = scene({ flags: { fullSpinUp: true }, weapons: ['Flail', 'Longsword'], distance: 7, a: [...swinging('Left', 20), ...swinging('Overhead', 20), ...wait(2), ...swinging('Right', 150)], ticks: 180 });
    expect(of(s, 'Feint').length + of(s, 'AttackPhase').filter((e) => e.phase === 'Wind-up').length).toBeGreaterThan(2);
    for (const c of charges(s)) expect(c).toBeCloseTo(full, 0);
  });

  it('means nothing to a Weapon without a Spin-up', () => {
    const s = scene({ flags: { fullSpinUp: true }, weapons: ['Longsword', 'Longsword'], distance: 7, a: attack('Left'), ticks: 60 });
    for (const c of charges(s)) expect(c).toBeUndefined();
  });
});

describe('mixes', () => {
  it('a Dagger with unblockable and lifeSteal cuts through a shield and heals', () => {
    const s = scene({ flags: { unblockable: true, lifeSteal: 0.5 }, weapons: ['Dagger', 'Sword and Shield'], distance: 1.1, a: attack('Overhead'), b: block('Overhead'), ticks: 90, change: (f) => ({ ...f, hp: 50 }) });
    expect(of(s, 'Block')).toEqual([]);
    expect(s.final.fighters[0]!.hp).toBeGreaterThan(50);
  });

  it('a Longsword with a Flurry swings twice in the time of one Attack', () => {
    const s = scene({ flags: { swingSpeed: 1.8, noRecovery: true }, weapons: ['Longsword', 'Longsword'], distance: 6, a: swinging('Left', 200), ticks: attackTimings(tuning, 'Longsword', 'Left').end });
    expect(of(s, 'AttackPhase').filter((e) => e.phase === 'Release').length).toBeGreaterThanOrEqual(2);
  });

  it('a Flail with everything at once', () => {
    const s = scene({ flags: { swingSpeed: 1.8, noRecovery: true, lifeSteal: 0.5, invulnerable: true, unblockable: true, fullSpinUp: true }, weapons: ['Flail', 'Sword and Shield'], distance: 1.6, a: swinging('Overhead', 300), b: block('Overhead'), ticks: secondsToTicks(3), change: (f, i) => ({ ...f, hp: i === 0 ? 40 : 100 }) });
    expect(s.final.fighters[0]!.hp).toBeGreaterThan(40);
    expect(of(s, 'Block')).toEqual([]);
  });
});
