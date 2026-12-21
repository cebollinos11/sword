/**
 * The costs of a shield (docs/plans/sword-and-shield.md, section 4): the Block walk, the lowering after a Block, no Chamber, no Throw while drawn.
 */
import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { gradeOneItem, holdInventory } from './inventory';
import { attack, attackTimings, createInitialState, IDLE_INTENT, runDuel, secondsToTicks, step, wait, type Intent, type ScriptRun, type SimState } from './index';

const tuning = loadTuningData();
const SHIELD = 'Sword and Shield';
const SWORD = 'Arming Sword';
const shield = tuning.weapons[SHIELD]!.shield!;

const fresh = (weapon: string): SimState => createInitialState(tuning, 1, undefined, [weapon]);
const tick = (s: SimState, intent: Partial<Intent> = {}): SimState => step(s, [{ ...IDLE_INTENT, ...intent }], tuning);
const ticks = (s: SimState, n: number, intent: Partial<Intent> = {}): SimState => {
  for (let i = 0; i < n; i++) s = tick(s, intent);
  return s;
};
const me = (s: SimState) => s.fighters[0]!;
const eventsOf = (run: ScriptRun, type: string) => run.events.filter((e) => e.type === type);

/** How far (m, along +z) the Fighter walks forward on one Tick, after `before` Ticks of the same Intent. */
function stride(weapon: string, intent: Partial<Intent>, before = 20): number {
  const s = ticks(fresh(weapon), before, intent);
  return me(tick(s, intent)).position.z - me(s).position.z;
}

describe('Shield: Block walk', () => {
  const forward = { move: { x: 0, z: 1 } };

  it('a shield-bearer walks at shield.blockWalkFactor of its speed while it Blocks', () => {
    const sword = stride(SWORD, { ...forward, block: true });
    expect(sword).toBeGreaterThan(0);
    expect(stride(SHIELD, { ...forward, block: true }) / sword).toBeCloseTo(shield.blockWalkFactor, 6);
  });

  it('from the Block\'s first Tick, before the shield is raised', () => {
    expect(secondsToTicks(shield.raiseSeconds)).toBeGreaterThan(1);
    const sword = stride(SWORD, { ...forward, block: true }, 1);
    expect(stride(SHIELD, { ...forward, block: true }, 1) / sword).toBeCloseTo(shield.blockWalkFactor, 6);
  });

  it('walks at its full speed when not Blocking', () => {
    expect(stride(SHIELD, forward)).toBeCloseTo(stride(SWORD, forward), 9);
  });
});

describe('Shield: lowering after a Block', () => {
  const lowerTicks = secondsToTicks(shield.lowerSeconds);

  /** Block for 30 Ticks, then `then` held: the Tick the Block ended on (the first Idle state) and the first one `kind` is the Action. */
  function afterBlock(weapon: string, then: Partial<Intent>, kind: string): { ended: number; started: number; states: SimState[] } {
    const states: SimState[] = [fresh(weapon)];
    for (let i = 0; i < 30; i++) states.push(tick(states.at(-1)!, { block: true }));
    for (let i = 0; i < 30; i++) states.push(tick(states.at(-1)!, then));
    const ended = states.findIndex((s, k) => k > 0 && me(states[k - 1]!).action.kind === 'Block' && me(s).action.kind !== 'Block');
    const started = states.findIndex((s) => me(s).action.kind === kind);
    return { ended, started, states };
  }

  it('an Attack cannot start for shield.lowerSeconds after the Block ends; attack held starts it as the delay ends', () => {
    expect(lowerTicks).toBeGreaterThan(0);
    const sword = afterBlock(SWORD, { attack: true }, 'Attack');
    expect(sword.started - sword.ended).toBe(1);
    const shielded = afterBlock(SHIELD, { attack: true }, 'Attack');
    expect(shielded.started - shielded.ended).toBe(1 + lowerTicks);
  });

  it('the Tick the Block ended on is kept only while it still refuses an Attack', () => {
    const { ended, states } = afterBlock(SHIELD, {}, 'Attack');
    const loweredAt = states.map((s) => me(s).shieldLoweredAt);
    expect(loweredAt.slice(ended, ended + lowerTicks)).toEqual(Array(lowerTicks).fill(ended));
    expect(loweredAt.slice(ended + lowerTicks)).toEqual(Array(states.length - ended - lowerTicks).fill(undefined));
    expect(loweredAt.slice(0, ended)).toEqual(Array(ended).fill(undefined));
    // Nobody else ever carries it.
    expect(afterBlock(SWORD, {}, 'Attack').states.every((s) => me(s).shieldLoweredAt === undefined)).toBe(true);
  });

  it('a Kick is not delayed', () => {
    const shielded = afterBlock(SHIELD, { kick: true }, 'Kick');
    expect(shielded.started - shielded.ended).toBe(1);
  });
});

describe('Shield: no Chamber', () => {
  // Fighter 0 taps an Overhead on Tick 1; its Release starts on Tick windUpEnd + 2. Fighter 1 attacks into it then.
  const placements = [
    { position: { x: 0, z: 0 }, facing: 0 },
    { position: { x: 0, z: 1.3 }, facing: Math.PI },
  ];
  const r = attackTimings(tuning, SWORD, 'Overhead').windUpEnd + 2;
  const counter = [...wait(r - 1), ...attack('Overhead')];

  it('an Attack into an incoming one at the Chamber\'s moment Chambers with a sword, never with a shield', () => {
    const sword = runDuel(tuning, { placements, a: attack('Overhead'), b: counter });
    expect(eventsOf(sword, 'Chamber')).toHaveLength(1);
    const shielded = runDuel(tuning, { placements, weapons: [SWORD, SHIELD], a: attack('Overhead'), b: counter });
    expect(eventsOf(shielded, 'Chamber')).toEqual([]);
    expect(shielded.states.every((s) => { const a = s.fighters[0]!.action; return a.kind !== 'Attack' || a.chamberedBy === undefined; })).toBe(true);
  });
});

describe('Shield: no Throw while drawn', () => {
  it('a shield-bearer starts a Duel with its Throwing Daggers, as anyone', () => {
    expect(me(fresh(SHIELD)).daggers).toBe(tuning.dagger.count);
    expect(me(fresh(SWORD)).daggers).toBe(tuning.dagger.count);
  });

  it('cannot Throw with its shield drawn', () => {
    const s = ticks(fresh(SHIELD), 5, { throw: true, throwHeld: true });
    expect(me(s).action.kind).not.toBe('Throw');
    expect(me(s).daggers).toBe(tuning.dagger.count);
    expect(s.daggers).toEqual([]);
  });

  it('Throws once Sheathed: the off hand is free', () => {
    let s = tick(fresh(SHIELD), { sheathe: true });
    for (let i = 0; i < 200 && !(me(s).sheathed && me(s).action.kind === 'Idle'); i++) s = tick(s);
    expect(me(s).sheathed).toBe(true);
    s = ticks(s, 2, { throw: true });
    expect(me(s).action.kind).toBe('Throw');
  });

  it('taking up a shield from a Run\'s Inventory keeps the daggers', () => {
    const f = me(fresh(SWORD));
    const inventory = { weapons: [gradeOneItem(SWORD), gradeOneItem(SHIELD)], relics: [], weapon: 1, belt: [], bag: [] };
    const shielded = holdInventory(f, inventory, tuning);
    expect(shielded.weapon).toBe(SHIELD);
    expect(shielded.daggers).toBe(tuning.dagger.count);
  });
});
