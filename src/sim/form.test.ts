/** Forms (docs/plans/forms.md): the giant one potion makes, and the tiny one the other does. */
import { describe, expect, it } from 'vitest';
import { gauntlet, partyLineup } from '../controllers/testFixtures';
import { parseNetMessage } from '../net/messages';
import { isGiant, loadTuningData, type TuningData } from '../tuning';
import { arenaOf } from './arena';
import { flatFloors } from './delver/flat.testdata';
import { createInitialState, daggerCapacity, fighterTuning, holdInventory, IDLE_INTENT, modsOf, secondsToTicks, specialOf, step, stepMatch, takeForm, type FighterState, type Intent, type MatchState, type SimEvent, type SimState } from './index';
import { stepForms } from './transform';

const t: TuningData = flatFloors(loadTuningData());
const GIANT = t.forms.Giant!;
const CHANGE = secondsToTicks(GIANT.changeSeconds);
const POTION = 'Embiggening Potion';

/** Fighter 0 with a Longsword facing Fighter 1, `dist` metres off. */
const duel = (dist = 2): SimState => createInitialState(t, 1, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: dist }, facing: Math.PI }], ['Longsword', 'Longsword']);
const take = (s: SimState, name: string, seconds = 20): SimState => ({ ...s, fighters: s.fighters.map((f, i) => (i === 0 ? takeForm(f, name, seconds, s.tick, t) : f)) });
function play(s: SimState, ticks: number, mine: (k: number) => Partial<Intent> = () => ({})) {
  const events: SimEvent[] = [];
  const sizes: number[] = [];
  for (let k = 0; k < ticks; k++) {
    s = step(s, [{ ...IDLE_INTENT, ...mine(k) }, IDLE_INTENT], t);
    events.push(...s.events);
    sizes.push(s.fighters[0]!.size?.height ?? 1);
  }
  return { s, me: s.fighters[0]!, events, sizes };
}

/** A Run with Fighter 0 holding `names` on its belt. */
const run = (names: readonly string[], grade = 1, size?: FighterState['size']): MatchState => {
  const m = gauntlet(t, 'gen:greybox:1', partyLineup(['Hard']), {});
  return { ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === 0 ? { ...holdInventory(f, { ...f.inventory!, belt: names.map((name) => ({ name, grade })) }, t), ...(size && { size }) } : f)) } };
};
const drink = (m: MatchState, slot = 0): MatchState => stepMatch(m, m.duel.fighters.map((_, i) => (i === 0 ? { ...IDLE_INTENT, use: { kind: 'belt' as const, slot } } : IDLE_INTENT)), t);
const wait = (m: MatchState, ticks: number): MatchState => {
  for (let k = 0; k < ticks; k++) m = stepMatch(m, m.duel.fighters.map(() => IDLE_INTENT), t);
  return m;
};

describe('a Form', () => {
  it('grows its Fighter to its Size over `changeSeconds`, and back once its time is up, leaving nothing behind', () => {
    const r = play(take(duel(6), 'Giant', 2), CHANGE);
    expect(r.me.size).toEqual({ height: 2, thick: 2 });
    for (const [k, h] of r.sizes.entries()) expect(h).toBeGreaterThanOrEqual(r.sizes[k - 1] ?? 1);
    expect(new Set(r.sizes).size).toBeGreaterThan(10);
    const over = play(r.s, secondsToTicks(2));
    expect(over.events.filter((e) => e.type === 'Form')).toEqual([{ type: 'Form', fighter: 0, name: 'Giant', on: false }]);
    expect('form' in over.me || 'size' in over.me).toBe(false);
  });

  it('makes a giant of the smallest too, goes back to the Size it was born with, and has no giant\'s load of Throwables', () => {
    const size = { height: 0.7, thick: 0.9 };
    const s = duel(6);
    const small = { ...s, fighters: s.fighters.map((f) => ({ ...f, size })) };
    const r = play(take(small, 'Giant', 2), CHANGE);
    expect(isGiant(r.me.size)).toBe(true);
    expect(daggerCapacity(t, r.me)).toBe(daggerCapacity(t, s.fighters[0]!));
    expect(play(r.s, secondsToTicks(2)).me.size).toEqual(size);
  });

  it('starts its time again when taken again, and adds nothing to it', () => {
    const once = play(take(duel(6), 'Giant'), 60);
    const again = play(take(once.s, 'Giant'), 1);
    expect(again.me.size).toEqual({ height: 2, thick: 2 });
    expect(again.me.form!.until).toBe(once.s.tick + secondsToTicks(20));
  });

  it('gives way to another from the Size it has, and the Size of birth is still the one gone back to', () => {
    const big = play(take(duel(6), 'Giant'), 60);
    const r = play(take(big.s, 'Tiny', 2), CHANGE);
    expect(r.sizes[0]).toBeGreaterThan(1.8);
    expect(r.me.size).toEqual({ height: 0.5, thick: 0.5 });
    expect(play(r.s, secondsToTicks(2)).me.size).toBeUndefined();
  });

  it('kicks with the Stomp, and has the Hurl for its Special, sword in hand or not', () => {
    const big = play(take(duel(6), 'Giant'), CHANGE);
    expect(play(big.s, 1, () => ({ kick: true })).me.action).toMatchObject({ kind: 'Kick', giant: true });
    for (const sheathed of [false, true]) expect(specialOf({ ...big.me, sheathed }, t)!.name).toBe('Hurl');
    expect(specialOf(duel().fighters[0]!, t)?.name).not.toBe('Hurl');
  });

  it('fells whom it hits', () => {
    const r = play(play(take(duel(2.6), 'Giant'), CHANGE).s, 200, (k) => ({ attack: k < 2, direction: 'Left', pitch: -0.6 }));
    expect(r.events.find((e) => e.type === 'Hit')).toMatchObject({ attacker: 0, defender: 1, heavy: true });
  });

  it('neither Backflips nor Cartwheels where its Form says so, but Jumps', () => {
    const big = play(take(duel(6), 'Giant'), CHANGE).s;
    const small = play(take(duel(6), 'Tiny'), CHANGE).s;
    const back = () => ({ jump: true, backflip: true });
    expect(play(big, 1, back).me).toMatchObject({ action: { kind: 'Fall' }, air: { jumped: true } });
    expect(play(small, 1, back).me.action.kind).toBe('Backflip');
  });

  it('waits to grow under a lintel until it is out from under it', () => {
    const s = take(duel(6), 'Giant');
    const arena = { ...arenaOf(t, s.arena), walls: [{ id: 'lintel', a: { x: -1, z: 0.1 }, b: { x: 1, z: 0.1 }, bottom: 3, top: 6 }] };
    let fighters = s.fighters;
    const stepped = (from: number, ticks: number) => {
      for (let k = from; k < from + ticks; k++) fighters = stepForms(fighters, s.tick + k, arena, t, () => undefined);
    };
    stepped(1, 100);
    const tall = fighters[0]!.size!.height;
    expect(tall).toBeGreaterThan(1.4);
    expect(tall * t.fighter.height).toBeLessThanOrEqual(3);
    fighters = fighters.map((f, i) => (i === 0 ? { ...f, position: { x: 0, z: 3 } } : f));
    stepped(101, CHANGE);
    expect(fighters[0]!.size!.height).toBe(2);
  });
});

describe('the potion of a Form, in a Run', () => {
  it('is spent, and gives its effects on top of what its Fighter holds, and takes exactly them away again', () => {
    const m = run([POTION, 'Shrinking Potion']);
    const mine = (x: MatchState) => x.duel.fighters[0]!;
    const before = modsOf(mine(m));
    const big = drink(m);
    expect(mine(big).inventory!.belt[0]).toBeNull();
    expect(big.events).toContainEqual({ type: 'ItemUsed', fighter: 0, item: { name: POTION, grade: 1 }, effect: 'transform' });
    expect(modsOf(mine(big))).toMatchObject({ damage: before.damage * 1.25, damageTaken: before.damageTaken * 0.7, windUp: 1.5, walkSpeed: 0.8, poise: 5 });
    const over = wait(big, secondsToTicks(20) + CHANGE);
    expect(modsOf(mine(over))).toEqual(before);
    expect(mine(over).form ?? mine(over).size).toBeUndefined();
    const small = wait(drink(m, 1), CHANGE);
    expect(mine(small).size).toEqual({ height: 0.5, thick: 0.5 });
    expect(modsOf(mine(small)).walkSpeed).toBe(1.4);
  });

  it('lasts longer the higher its Grade', () => {
    for (const grade of [1, 3]) {
      const m = drink(run([POTION], grade));
      expect(m.duel.fighters[0]!.form!.until - m.duel.tick).toBe(secondsToTicks(20 + 5 * (grade - 1)));
    }
  });

  it('is refused, and kept, by one lying down', () => {
    const m = run([POTION]);
    const down = { ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === 0 ? { ...f, action: { kind: 'Knockdown' as const, phase: 'Down' as const, ticks: 0, guard: null } } : f)) } };
    const f = drink(down).duel.fighters[0]!;
    expect(f.form).toBeUndefined();
    expect(f.inventory!.belt[0]!.name).toBe(POTION);
  });

  it('leaves a swing under way the Wind-up it began with, and the next one its own', () => {
    const swing = (m: MatchState) => stepMatch(m, m.duel.fighters.map((_, i) => (i === 0 ? { ...IDLE_INTENT, attack: true } : IDLE_INTENT)), t);
    const windUp = (m: MatchState, change: (m: MatchState) => MatchState) => {
      let ticks = 0;
      let x = wait(swing(m), 5);
      x = change(x);
      for (; ticks < 200; ticks++) {
        const a = x.duel.fighters[0]!.action;
        if (a.kind !== 'Attack' || a.phase !== 'Wind-up') break;
        x = wait(x, 1);
      }
      return ticks;
    };
    const m = run([POTION]);
    const plain = windUp(m, (x) => wait(x, 1));
    expect(windUp(m, drink)).toBe(plain);
    const big = wait(drink(m), CHANGE);
    expect(windUp(big, (x) => wait(x, 1))).toBeGreaterThan(plain * 1.3);
    // And over in the middle of one: it goes on as it began.
    const ends = (x: MatchState): MatchState => wait({ ...x, duel: { ...x.duel, fighters: x.duel.fighters.map((f, i) => (i === 0 ? { ...f, form: { ...f.form!, until: x.duel.tick + 1 } } : f)) } }, 1);
    expect(windUp(big, ends)).toBe(windUp(big, (x) => wait(x, 1)));
  });

  it('crosses the wire whole, big, swinging and on its way back', () => {
    const sent = (match: MatchState) => JSON.parse(JSON.stringify({ type: 'resync', tick: match.tick, state: match, ai: [], streams: [] }));
    const ok = (match: MatchState) => parseNetMessage(sent(match)) !== null;
    const m = run([POTION], 1, { height: 0.7, thick: 0.7 });
    expect(ok(m)).toBe(true);
    const big = wait(drink(m), 10);
    expect(ok(big)).toBe(true);
    expect(ok(wait(drink(m), secondsToTicks(20) + 5))).toBe(true);
    const broken = sent(big);
    broken.state.duel.fighters[0].form.until = -1;
    expect(parseNetMessage(broken)).toBeNull();
  });
});

describe('the tiny Form', () => {
  const tiny = play(take(duel(6), 'Tiny'), CHANGE).me;

  it('walks faster on half the legs, and is otherwise as it was: no Mod against it, its own Special and Kick, and every evasion', () => {
    const walked = (s: SimState) => play(s, 60, () => ({ move: { x: 1, z: 0 } })).me.position.x;
    const plain = duel(6);
    expect(walked({ ...plain, fighters: [{ ...tiny, mods: { ...modsOf(tiny), walkSpeed: 1.4 } }, plain.fighters[1]!] })).toBeCloseTo(1.4 * walked(plain), 1);
    expect(t.forms.Tiny!.effects).toEqual({ walkSpeed: 1.4 });
    expect(specialOf(tiny, t)).toEqual(specialOf(plain.fighters[0]!, t));
  });

  it('pays with its reach: it hits whom it stands close to, and misses from where a man hits', () => {
    const hits = (form: boolean, dist: number) => {
      const s = form ? play(take(duel(6), 'Tiny'), CHANGE).s : duel(6);
      const near = { ...s, fighters: s.fighters.map((f, i) => (i === 1 ? { ...f, position: { x: 0, z: dist } } : f)) };
      return play(near, 150, (k) => ({ attack: k < 2, direction: 'Left' })).events.some((e) => e.type === 'Hit');
    };
    expect([hits(false, 1.6), hits(true, 1.6), hits(true, 0.9)]).toEqual([true, false, true]);
  });
});

it('poses a Fighter in a Form by its own Tuning Data', () => {
  const big = play(take(duel(6), 'Giant'), CHANGE).me;
  expect(fighterTuning(t, big).fighter.height).toBeCloseTo(2 * t.fighter.height);
});
