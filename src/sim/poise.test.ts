/**
 * Poise (docs/plans/poise.md): an armoured Fighter's armour soaks Hits that would Stagger it, `poise` of them, then breaks; it comes back in
 * full after `fighter.poise.resetSeconds` with no Hit, and once broken, `resetSeconds` after the break. A Heavy Blow spends `heavyCost` and knocks down only when it breaks it.
 */
import { describe, expect, it } from 'vitest';
import { loadTuningData, type TuningData } from '../tuning';
import { secondsToTicks } from './constants';
import { NO_MODS, storedMods } from './mods';
import { poiseLeft } from './poise';
import { attack, runScript, wait, type ScriptRun, type Track } from './script';
import type { HitEvent, PoiseEvent, StaggerEvent } from './events';
import { createInitialState, duelPlacements } from './step';
import type { FighterState } from './state';

const tuning = loadTuningData();
const rule = tuning.fighter.poise!;

/** Fighter 1 (the defender) with `poise` (0: none) and HP enough to take every blow; `team` puts it on a side. */
function fight(t: TuningData, poise: number, a: Track, b: Track = [], options: { weapon?: string; distance?: number; team?: number } = {}): ScriptRun {
  const initial = createInitialState(t, 1, duelPlacements(options.distance ?? 1.5), [options.weapon ?? 'Arming Sword', 'Arming Sword']);
  const armour = (f: FighterState): FighterState => ({
    ...f,
    hp: 10_000,
    maxHp: 10_000,
    ...(poise > 0 ? { mods: storedMods({ ...NO_MODS, poise }) } : {}),
    ...(options.team === undefined ? {} : { team: options.team }),
  });
  return runScript(t, { ...initial, fighters: initial.fighters.map((f, i) => (i === 1 ? armour(f) : f)) }, [a, b]);
}

/** `n` swings in `direction`, each from Idle, `gap` Ticks apart. */
const swings = (n: number, direction: 'Left' | 'Right' | 'Overhead' = 'Left', gap = 120): Track => Array.from({ length: n }, () => [...attack(direction), ...wait(gap)]).flat();

const hits = (run: ScriptRun) => run.events.filter((e): e is HitEvent & { tick: number } => e.type === 'Hit' && e.defender === 1);
const poises = (run: ScriptRun) => run.events.filter((e): e is PoiseEvent & { tick: number } => e.type === 'Poise');
const staggers = (run: ScriptRun) => run.events.filter((e): e is StaggerEvent & { tick: number } => e.type === 'Stagger' && e.fighter === 1);
/** The defender's Action on the Tick of `event`. */
const actionAt = (run: ScriptRun, tick: number) => run.states[tick]!.fighters[1]!.action.kind;

describe('Poise', () => {
  it('is off for a Fighter without armour: every Hit Staggers, and no Poise is spent', () => {
    const run = fight(tuning, 0, swings(3));
    expect(hits(run)).toHaveLength(3);
    expect(staggers(run)).toHaveLength(3);
    expect(poises(run)).toEqual([]);
    expect(run.final.fighters[1]!.poise).toBeUndefined();
  });

  it('soaks Hits while it has points left, and the one that spends the last breaks it: that one Staggers, and so does every Hit until the reset', () => {
    const run = fight(tuning, 3, swings(5));
    const h = hits(run);
    expect(h).toHaveLength(5);
    expect(poises(run).map(({ left, max, broken }) => ({ left, max, broken }))).toEqual([
      { left: 2, max: 3, broken: false },
      { left: 1, max: 3, broken: false },
      { left: 0, max: 3, broken: true },
    ]);
    // The soaked Hits still wound; the third breaks the Poise and Staggers, and so do the two after it, inside the reset time.
    expect(staggers(run).map((s) => s.tick)).toEqual([h[2]!.tick, h[3]!.tick, h[4]!.tick]);
    for (const k of [0, 1]) expect(actionAt(run, h[k]!.tick)).not.toBe('Stagger');
    expect(run.final.fighters[1]!.hp).toBeCloseTo(10_000 - h.reduce((n, e) => n + e.damage, 0), 6);
  });

  it(`once broken, comes back in full ${rule.resetSeconds} s after the break, however it was hit meanwhile`, () => {
    const reset = secondsToTicks(rule.resetSeconds);
    // Three quick Hits break it, a fourth lands inside the reset time (Staggers, spends nothing), a fifth after the reset from the break.
    const track: Track = [...swings(4), ...wait(reset), ...attack('Left'), ...wait(60)];
    const run = fight(tuning, 3, track);
    const h = hits(run);
    expect(h).toHaveLength(5);
    const brokeAt = h[2]!.tick;
    expect(h[3]!.tick - brokeAt).toBeLessThan(reset);
    expect(h[4]!.tick - brokeAt).toBeGreaterThanOrEqual(reset);
    expect(poises(run).map((p) => p.left)).toEqual([2, 1, 0, 2]);
    expect(actionAt(run, h[3]!.tick)).toBe('Stagger');
    expect(actionAt(run, h[4]!.tick)).not.toBe('Stagger');
  });

  it('lets an armoured Fighter carry on with its own Attack through a soaked Hit', () => {
    // The defender holds a Wind-up the whole time; the Hit lands in it.
    const run = fight(tuning, 3, swings(1), attack('Right', 120));
    const [hit] = hits(run);
    expect(hit).toBeDefined();
    expect(run.states[hit!.tick - 1]!.fighters[1]!.action.kind).toBe('Attack');
    expect(actionAt(run, hit!.tick)).toBe('Attack');
    // Unarmoured, the same Hit cancels it.
    const plain = fight(tuning, 0, swings(1), attack('Right', 120));
    expect(actionAt(plain, hits(plain)[0]!.tick)).toBe('Stagger');
  });

  it(`comes back in full ${rule.resetSeconds} s after the last Hit, not sooner`, () => {
    const reset = secondsToTicks(rule.resetSeconds);
    const late = fight(tuning, 3, swings(2, 'Left', reset + 30));
    expect(poises(late).map((p) => p.left)).toEqual([2, 2]);
    const soon = fight(tuning, 3, swings(2, 'Left', reset - 120));
    expect(poises(soon).map((p) => p.left)).toEqual([2, 1]);
  });

  it(`spends ${rule.heavyCost} on a Heavy Blow, which knocks down only when it breaks the Poise`, () => {
    const run = fight(tuning, 3, swings(2, 'Overhead', 150), [], { weapon: 'Sledge Hammer', distance: 1.4 });
    const h = hits(run);
    expect(h.map((e) => e.heavy)).toEqual([true, true]);
    expect(poises(run).map(({ left, broken }) => ({ left, broken }))).toEqual([
      { left: 3 - rule.heavyCost, broken: false },
      { left: 0, broken: true },
    ]);
    expect(actionAt(run, h[0]!.tick)).not.toBe('Knockdown');
    expect(actionAt(run, h[1]!.tick)).toBe('Knockdown');
  });

  it("never Staggers at a teammate's blade, and spends nothing on it", () => {
    const run = fight(tuning, 3, swings(2), [], { team: 0 });
    expect(hits(run)).toHaveLength(2);
    expect(hits(run).every((h) => h.damage === 0)).toBe(true);
    expect(staggers(run)).toEqual([]);
    expect(poises(run)).toEqual([]);
    // An unarmoured teammate is Staggered as ever.
    expect(staggers(fight(tuning, 0, swings(2), [], { team: 0 }))).toHaveLength(2);
  });

  it('is a closed form of the Tick (poiseLeft): full without a record, less what was spent until the reset, and 0 without armour or the rule', () => {
    const f = { mods: storedMods({ ...NO_MODS, poise: 5 }), poise: { spent: 3, tick: 100 } };
    const reset = secondsToTicks(rule.resetSeconds);
    expect(poiseLeft({ mods: f.mods }, 100, tuning)).toBe(5);
    expect(poiseLeft(f, 100, tuning)).toBe(2);
    expect(poiseLeft(f, 100 + reset - 1, tuning)).toBe(2);
    expect(poiseLeft(f, 100 + reset, tuning)).toBe(5);
    expect(poiseLeft({ poise: f.poise }, 100, tuning)).toBe(0);
    const { poise: _off, ...fighter } = tuning.fighter;
    expect(poiseLeft(f, 100, { fighter })).toBe(0);
  });
});
