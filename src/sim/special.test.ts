import { describe, expect, it } from 'vitest';
import { rageGauge } from '../play/rageBar';
import { NO_MODS, storedMods } from './mods';
import { loadTuningData, parseTuningData, withWeapon, type CastSpecial, type EffectSpecial, type HoldSpecial, type SpecialKind, type TuningData, type WeaponTuning } from '../tuning';
import { castTimings, createMatch, holdTimings, IDLE_INTENT, mirrorDirection, secondsToTicks, specialOf, stepMatch, waveArmTicks, whirlwindTimings, type FighterState, type Intent, type MatchState, type SimEvent } from './index';

const tuning = loadTuningData();
const G: Intent = { ...IDLE_INTENT, special: true };
/** `weapon` without a Special. */
const unspecial = ({ special: _special, ...weapon }: WeaponTuning): WeaponTuning => weapon;
/** Bare hands with a Special of their own, whose cost tells it from the Weapons', and a Flail without one. */
const bare: TuningData = { ...tuning, weapons: { ...tuning.weapons, Flail: unspecial(tuning.weapons.Flail!) }, specials: { unarmed: 'Fists', specials: { ...tuning.specials.specials, Fists: { name: 'Fists', kind: 'whirlwind', cost: 20, aiRestSeconds: 0 } } } };

const start = (t: TuningData, weapon: string, rage: number, distance = 9): MatchState => set(createMatch(t, { bestOf: 3, arena: 'circle', distance, weapons: [weapon, 'Longsword'], metered: [0] }), { rage: { points: rage } });
const set = (m: MatchState, more: Partial<FighterState>): MatchState => ({ ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === 0 ? { ...f, ...more } : f)) } });
const me = (m: MatchState): FighterState => m.duel.fighters[0]!;
function run(t: TuningData, m: MatchState, ticks: number, mine: Intent, theirs: Intent, seen: SimEvent[]): MatchState {
  for (let n = 0; n < ticks; n++) {
    m = stepMatch(m, [mine, theirs], t);
    seen.push(...m.duel.events);
  }
  return m;
}

/** The repo's Tuning Data with no Special for bare hands. */
const handless: TuningData = { ...tuning, specials: { specials: tuning.specials.specials } };

describe('specialOf', () => {
  it("is the Weapon's, in hand or not, and null for a Weapon without one, while bare hands have none", () => {
    const none = { ...handless, weapons: { ...tuning.weapons, Flail: unspecial(tuning.weapons.Flail!) } };
    const of = (weapon: string, sheathed: boolean) => specialOf({ weapon, sheathed }, none)?.name ?? null;
    expect([of('Longsword', false), of('Arming Sword', false), of('Flail', false)]).toEqual(['Crescent Wave', 'Primed Blade', null]);
    expect([of('Longsword', true), of('Arming Sword', true), of('Flail', true)]).toEqual(['Crescent Wave', 'Primed Blade', null]);
  });

  it("is the bare hands' with no Weapon in hand once they have one, with its cost and its meter", () => {
    const of = (weapon: string, sheathed: boolean) => specialOf({ weapon, sheathed }, bare)?.name ?? null;
    expect([of('Longsword', false), of('Flail', false)]).toEqual(['Crescent Wave', null]);
    expect([of('Longsword', true), of('Flail', true)]).toEqual(['Fists', 'Fists']);
    const drawn = me(start(bare, 'Longsword', 30));
    expect(rageGauge(drawn, bare)).toMatchObject({ special: 'Crescent Wave', notch: 0.5, ready: false });
    expect(rageGauge({ ...drawn, sheathed: true }, bare)).toMatchObject({ special: 'Fists', notch: 0.2, ready: true });
  });

  it('leaves a Primed Blade on while Sheathed, where a press then goes to the bare hands', () => {
    const on = set(start(bare, 'Arming Sword', 100), { sheathed: true, special: { name: 'Primed Blade' } });
    const m = run(bare, on, 5, G, IDLE_INTENT, []);
    expect(me(m).special).toEqual({ name: 'Primed Blade' });
    // While bare hands have none, the press still switches it.
    expect(me(run(handless, set(start(handless, 'Arming Sword', 100), { sheathed: true, special: { name: 'Primed Blade' } }), 5, G, IDLE_INTENT, [])).special).toBeUndefined();
  });

  it('is named in the data: `unarmed` is read, checked and kept', () => {
    // (A Troop of its own data has no Special of the bare hands, so the roster here names none.)
    const troops = tuning.delver.troops.map((p) => ({ ...p, variants: p.variants.map(({ special: _s, ...v }) => v) }));
    const raw = { ...tuning, delver: { ...tuning.delver, troops }, weapons: Object.values(tuning.weapons), motions: Object.values(tuning.motions), motionOverrides: Object.fromEntries(Object.entries(tuning.motionOverrides).map(([w, m]) => [w, Object.values(m)])) };
    expect(parseTuningData({ ...raw, specials: { ...tuning.specials, unarmed: 'Royal Flush' } }).specials.unarmed).toBe('Royal Flush');
    expect(parseTuningData(raw).specials.unarmed).toBe('Suplex');
    expect('unarmed' in parseTuningData({ ...raw, specials: handless.specials }).specials).toBe(false);
  });
});

/**
 * How each kind of Special is played from the press to its end, and seen to do what it does, by Fighter 0 with `weapon` against a Longsword. A new
 * kind needs its own here before anything compiles.
 */
const PLAYS: Readonly<Record<SpecialKind, (t: TuningData, weapon: string, cost: number) => void>> = {
  whirlwind: (standard, weapon, cost) => {
    // More HP than a whole Spin takes, so the victim lives to go through its Knockdown.
    const t = { ...standard, fighter: { ...standard.fighter, maxHp: 1000 } };
    const { armTicks, spinTicks, recoveryTicks } = whirlwindTimings(t);
    const seen: SimEvent[] = [];
    let m = run(t, start(t, weapon, cost, 1.6), armTicks + 2, { ...G, direction: 'Right' }, IDLE_INTENT, seen);
    expect(me(m).action).toMatchObject({ kind: 'Whirlwind', phase: 'Wind-up', armed: true });
    m = run(t, m, 1, IDLE_INTENT, IDLE_INTENT, seen);
    expect(me(m).action).toMatchObject({ kind: 'Whirlwind', phase: 'Spin' });
    expect(me(m).rage!.points).toBe(0);
    m = run(t, m, spinTicks + recoveryTicks + 1, IDLE_INTENT, IDLE_INTENT, seen);
    const hits = seen.filter((e) => e.type === 'Hit' && e.attacker === 0 && e.defender === 1 && e.whirlwind && e.damage > 0);
    expect(hits.length).toBeGreaterThan(0);
    expect(m.duel.fighters[1]!.hp).toBeLessThan(m.duel.fighters[1]!.maxHp ?? t.fighter.maxHp);
    expect(seen.some((e) => e.type === 'KnockdownPhase' && e.fighter === 1)).toBe(true);
    expect(me(m).action.kind).toBe('Idle');
  },
  primed: (t, weapon, cost) => {
    const seen: SimEvent[] = [];
    let m = run(t, run(t, start(t, weapon, cost, 1.5), 3, G, IDLE_INTENT, seen), 1, IDLE_INTENT, IDLE_INTENT, seen);
    expect(me(m).special).toEqual({ name: t.weapons[weapon]!.special });
    const guard: Intent = { ...IDLE_INTENT, block: true, direction: mirrorDirection('Left') };
    m = run(t, m, 20, guard, IDLE_INTENT, seen);
    m = run(t, m, 40, guard, { ...IDLE_INTENT, attack: true, direction: 'Left' }, seen);
    m = run(t, m, 80, guard, IDLE_INTENT, seen);
    expect(seen.filter((e) => e.type === 'Bind')).toMatchObject([{ fighter: 0, caught: 1 }]);
    expect(seen.filter((e) => e.type === 'Disarmed')).toMatchObject([{ fighter: 1, by: 0, primed: true, wrenched: true }]);
    expect(m.duel.fighters[1]!.lost).toBeDefined();
    expect(me(m).special).toBeUndefined();
    expect(me(m).rage!.points).toBeCloseTo(t.rage.gains.block);
    m = run(t, m, 60, IDLE_INTENT, IDLE_INTENT, seen);
    expect(me(m).action.kind).toBe('Idle');
  },
  // (What each flag does, with which Weapon: effect.test.ts.)
  effect: (standard, weapon, cost) => {
    // More HP than a whole Flurry takes, so the Duel outlasts it.
    const t = { ...standard, fighter: { ...standard.fighter, maxHp: 1000 } };
    const special = specialOf({ weapon, sheathed: false }, t) as EffectSpecial;
    const seen: SimEvent[] = [];
    let m = run(t, start(t, weapon, cost, 1.6), 3, G, IDLE_INTENT, seen);
    expect(me(m).special).toEqual({ name: special.name, weapon, until: 1 + secondsToTicks(special.seconds) });
    expect(me(m).rage!.points).toBe(0);
    m = run(t, m, secondsToTicks(special.seconds) - 3, { ...IDLE_INTENT, attack: true, direction: 'Left' }, IDLE_INTENT, seen);
    expect(me(m).special).toBeDefined();
    expect(me(m).rage!.points).toBe(0);
    m = run(t, m, 1, IDLE_INTENT, IDLE_INTENT, seen);
    expect(me(m).special).toBeUndefined();
    expect(seen.filter((e) => e.type === 'Effect')).toEqual([true, false].map((on) => ({ type: 'Effect', fighter: 0, name: special.name, on })));
    m = run(t, m, 120, IDLE_INTENT, IDLE_INTENT, seen);
    expect(me(m).action.kind).toBe('Idle');
    expect('special' in me(m)).toBe(false);
  },
  // (Where it flies, what it cuts and what stops it: wave.test.ts.)
  wave: (t, weapon, cost) => {
    const seen: SimEvent[] = [];
    // Out of any Weapon's reach: only the wave gets there.
    let m = run(t, start(t, weapon, cost, 6), waveArmTicks(t, weapon, { name: t.weapons[weapon]!.special! }) + 1, G, IDLE_INTENT, seen);
    expect(me(m).action).toMatchObject({ kind: 'Attack', direction: 'Right', phase: 'Wind-up' });
    expect(me(m).rage!.points).toBe(cost);
    m = run(t, m, 120, IDLE_INTENT, IDLE_INTENT, seen);
    expect(seen.filter((e) => e.type === 'WaveSent')).toMatchObject([{ fighter: 0, swing: 'Right', low: false }]);
    expect(seen.filter((e) => e.type === 'DaggerHit')).toMatchObject([{ thrower: 0, defender: 1 }]);
    expect(m.duel.fighters[1]!.hp).toBeLessThan(t.fighter.maxHp);
    expect(me(m).rage!.points).toBe(0);
    expect(me(m).action.kind).toBe('Idle');
  },
  // (What it catches, what breaks it and where the bodies go: hold.test.ts.)
  hold: (t, weapon, cost) => {
    const special = t.specials.specials[t.weapons[weapon]!.special!] as HoldSpecial;
    // (A giant's own: a giant does it, and it reaches further.)
    const giant = special.giantOnly;
    const { windUpEnd, liftEnd, carry, letGo } = holdTimings(t, weapon, special);
    const seen: SimEvent[] = [];
    // Held from the press on: one press is one hold, and does not throw at once either.
    let m = run(t, giant ? set(start(t, weapon, cost, 1.7), { size: { height: 2, thick: 2 } }) : start(t, weapon, cost, 1), windUpEnd + 1, G, IDLE_INTENT, seen);
    expect(me(m).action).toMatchObject({ kind: 'Hold', role: 'Holder', name: special.name, phase: 'Lift', with: 1 });
    expect(m.duel.fighters[1]!.action).toEqual({ kind: 'Hold', role: 'Held', name: special.name, with: 0 });
    expect(me(m).rage!.points).toBe(0);
    m = run(t, m, t.fighter.hitStop!.block + liftEnd + carry + letGo, G, IDLE_INTENT, seen);
    expect(me(m).action).toMatchObject({ kind: 'Hold', phase: 'Recovery' });
    m = run(t, m, 300, G, IDLE_INTENT, seen);
    expect(seen.filter((e) => e.type === 'HoldPhase').map((e) => e.phase)).toEqual(['Wind-up', 'Release', 'Lift', ...(carry > 0 ? ['Carry'] : []), 'Throw', 'Recovery']);
    expect(seen.filter((e) => e.type === 'HoldEnd')).toEqual([{ type: 'HoldEnd', fighter: 0, released: 1, dropped: false }]);
    expect(seen.filter((e) => e.type === 'Slam')).toMatchObject([{ attacker: 0, defender: 1, damage: expect.closeTo(special.landDamage, 5) as number }]);
    expect(m.duel.fighters[1]!.hp).toBeCloseTo(t.fighter.maxHp - special.landDamage, 5);
    expect(m.duel.fighters.map((f) => f.action.kind)).toEqual(['Idle', 'Idle']);
    expect(me(m).rage!.points).toBe(0);
    expect('thrown' in m.duel.fighters[1]!).toBe(false);
    expect('specialHeld' in me(run(t, m, 1, IDLE_INTENT, IDLE_INTENT, seen))).toBe(false);
  },
  // (What a shock and shots do, and what breaks a cast off: cast.test.ts.)
  cast: (t, weapon, cost) => {
    const special = specialOf({ weapon, sheathed: false }, t) as CastSpecial;
    const { releaseEnd, end } = castTimings(t, weapon, special);
    const seen: SimEvent[] = [];
    // Held from the press on: one press is one cast.
    let m = run(t, start(t, weapon, cost, 2.5), releaseEnd, G, IDLE_INTENT, seen);
    expect(me(m).action).toMatchObject({ kind: 'Cast', name: special.name, phase: 'Release' });
    expect(me(m).rage!.points).toBe(cost - (special.startCost ?? cost));
    m = run(t, m, 1, G, IDLE_INTENT, seen);
    expect(me(m).action).toMatchObject({ kind: 'Cast', phase: 'Recovery' });
    expect(me(m).rage!.points).toBe(0);
    expect(m.duel.daggers).toHaveLength(special.shots?.count ?? 0);
    m = run(t, m, end - releaseEnd, G, IDLE_INTENT, seen);
    expect(me(m).action.kind).toBe('Idle');
    m = run(t, m, 60, G, IDLE_INTENT, seen);
    expect(me(m).action.kind).toBe('Idle');
    expect(seen.filter((e) => e.type === 'CastPhase')).toEqual((['Wind-up', 'Release', 'Recovery'] as const).map((phase) => ({ type: 'CastPhase', fighter: 0, name: special.name, phase })));
    expect(m.duel.fighters[1]!.hp).toBeLessThan(t.fighter.maxHp);
    expect(seen.some((e) => e.type === 'KnockdownPhase' && e.fighter === 1)).toBe(special.shock !== undefined);
    expect(me(m).daggers).toBe(t.dagger.count);
    expect('specialHeld' in me(run(t, m, 1, IDLE_INTENT, IDLE_INTENT, seen))).toBe(false);
  },
};

describe('every Special with every Weapon, from the press to its end', () => {
  const cases = Object.values(tuning.specials.specials).flatMap((special) => Object.keys(tuning.weapons).map((weapon) => ({ special, weapon })));
  it.each(cases)('$special.name with the $weapon', ({ special, weapon }) => {
    const { kind, name, cost } = special;
    PLAYS[kind](withWeapon(tuning, { special: name }, weapon), weapon, cost);
  });
});

describe("an AI's Specials (no Rage meter)", () => {
  const unmetered = (m: MatchState): MatchState => ({ ...m, duel: { ...m.duel, fighters: m.duel.fighters.map(({ rage: _rage, ...f }) => f) } });
  /** What Fighter 1 lost to Fighter 0's `name`, a Player's or an AI's. */
  const lost = (name: string, weapon: string, player: boolean, ticks: number, distance: number, held = 200): number => {
    const t = withWeapon({ ...tuning, fighter: { ...tuning.fighter, maxHp: 1000 } }, { special: name }, weapon);
    const s = start(t, weapon, 100, distance);
    const m = player ? s : unmetered(s);
    return 1000 - run(t, run(t, m, held, G, IDLE_INTENT, []), ticks, IDLE_INTENT, IDLE_INTENT, []).duel.fighters[1]!.hp;
  };

  it.each([
    ['Earthshaker', 'Sledge Hammer', 2.5],
    ['Fleche', 'Rapier', 2.5],
    ['Hook and Fling', 'Halberd', 1.5],
    ['Crescent Wave', 'Longsword', 6],
  ] as const)('%s does an enemy 60 from a Player and half of it from an AI', (name, weapon, distance) => {
    expect(lost(name, weapon, true, 200, distance)).toBeCloseTo(60, 5);
    expect(lost(name, weapon, false, 200, distance)).toBeCloseTo(60 * tuning.specials.aiDamage!, 5);
  });

  // The Royal Flush does 60 only if all its cards land in full: one card a round meets the same Fighter (`perVictim`), three in all.
  it.each([
    ['Whirlwind', 'Quarterstaff', 1.6, 60],
    ['Royal Flush', 'Dagger', 2.5, 40],
  ] as const)('%s wounds an enemy from a Player (the Whirlwind kills an average one), and does half of it from an AI', (name, weapon, distance, least) => {
    const whole = lost(name, weapon, true, 200, distance, 90);
    expect(whole).toBeGreaterThanOrEqual(least);
    expect(lost(name, weapon, false, 200, distance, 90)).toBeCloseTo(whole * tuning.specials.aiDamage!, 5);
  });

  it.each([['Flurry', 10], ['Life Link', 16], ['Aegis', 8], ['Hellfire', 16]] as const)('%s lasts a Player %d s and an AI half of it', (name, seconds) => {
    const t = withWeapon(tuning, { special: name }, 'Longsword');
    const m = start(t, 'Longsword', 50, 3);
    const until = (s: typeof m) => me(run(t, s, 1, G, IDLE_INTENT, [])).special!.until;
    expect(until(m)).toBe(1 + secondsToTicks(seconds));
    expect(until(unmetered(m))).toBe(1 + secondsToTicks(seconds / 2));
  });
});

describe('Special Power (the `specialPower` Mod, docs/plans/delver-xp.md)', () => {
  const mods = storedMods({ ...NO_MODS, specialPower: 1.45 });

  it.each([
    ['Earthshaker', 'Sledge Hammer', 2.5, 200],
    ['Fleche', 'Rapier', 2.5, 200],
    ['Hook and Fling', 'Halberd', 1.5, 200],
    ['Suplex', 'Longsword', 1, 200],
    ['Crescent Wave', 'Longsword', 6, 200],
    ['Whirlwind', 'Quarterstaff', 1.6, 90],
    ['Royal Flush', 'Dagger', 2.5, 90],
  ] as const)('raises the damage of %s, and no plain swing', (name, weapon, distance, held) => {
    const t = withWeapon({ ...tuning, fighter: { ...tuning.fighter, maxHp: 1000 } }, { special: name }, weapon);
    const lost = (more: Partial<FighterState>, intent: Intent) =>
      1000 - run(t, run(t, set(start(t, weapon, 100, distance), more), held, intent, IDLE_INTENT, []), 200, IDLE_INTENT, IDLE_INTENT, []).duel.fighters[1]!.hp;
    const plain = lost({}, G);
    expect(plain).toBeGreaterThan(0);
    expect(lost({ mods }, G)).toBeCloseTo(plain * 1.45, 5);
    const swing: Intent = { ...IDLE_INTENT, attack: true, attackDirection: 'Right' } as Intent;
    expect(lost({ mods }, swing)).toBe(lost({}, swing));
  });

  it.each([['Flurry', 10], ['Life Link', 16], ['Aegis', 8], ['Hellfire', 16]] as const)('makes %s last longer', (name, seconds) => {
    const t = withWeapon(tuning, { special: name }, 'Longsword');
    const m = run(t, set(start(t, 'Longsword', 50, 3), { mods }), 1, G, IDLE_INTENT, []);
    expect(me(m).special!.until).toBe(1 + secondsToTicks(seconds * 1.45));
    // The Rage bar drains over the longer time: full as it starts.
    expect(rageGauge(me(m), t)!.running!.left).toBeCloseTo(1, 2);
  });
});
