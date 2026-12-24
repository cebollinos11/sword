/**
 * Heavy Blows: a Head contact at or above a Weapon's `heavyBlow.speed` × its reference Blade Speed knocks the
 * defender down and pushes it away; Blocked, it pushes the defender back and the Block holds.
 */
import { describe, expect, it } from 'vitest';
import { isHeavyHit, loadTuningData, withWeapon, type TuningData } from '../tuning';
import { attack, hold, mirrorDirection, runDuel, type BlockEvent, type Direction, type HitEvent, type ScriptRun } from './index';

const tuning = loadTuningData();

const events = <T extends HitEvent | BlockEvent>(run: ScriptRun, type: T['type']): T[] =>
  run.states.flatMap((s) => s.events).filter((e): e is T => e.type === type);

/** How far Fighter 1 moved (m) along the ground from where the Duel placed it to its last Tick. */
const moved = (run: ScriptRun): number => {
  const [from, to] = [run.states[0]!.fighters[1]!.position, run.final.fighters[1]!.position];
  return Math.hypot(to.x - from.x, to.z - from.z);
};

/** `weapon` attacks in `d` from `distance` at an unarmoured, idle Arming Sword. */
const swing = (t: TuningData, weapon: string, d: Direction, distance: number) =>
  runDuel(t, { distance, weapons: [weapon, 'Arming Sword'], a: attack(d), b: [] });

/** The same, into a Block held in the matching Direction. */
const blocked = (t: TuningData, weapon: string, d: Direction, distance: number) =>
  runDuel(t, { distance, weapons: [weapon, 'Arming Sword'], a: attack(d), b: hold(150, { block: true, direction: mirrorDirection(d) }) });

describe('Heavy Hit', () => {
  it('a Sledge Hammer Head Hit at or above its Heavy Blow speed knocks the defender down and pushes it away by `knockdownSlide`', () => {
    const run = swing(tuning, 'Sledge Hammer', 'Overhead', 1.4);
    const [hit] = events<HitEvent>(run, 'Hit');
    const hammer = tuning.weapons['Sledge Hammer']!;
    expect(hit).toMatchObject({ head: true, heavy: true });
    expect(hit!.bladeSpeed).toBeGreaterThanOrEqual(hammer.heavyBlow.speed * hammer.speed);
    const at = run.states.findIndex((s) => s.events.includes(hit!));
    expect(run.states[at]!.fighters[1]!.action.kind).toBe('Knockdown');
    expect(moved(run)).toBeCloseTo(hammer.heavyBlow.knockdownSlide, 1);
  });

  it('the Halberd has a Heavy Blow too', () => {
    // At full damage its Head hit at this speed fells the defender outright, leaving nothing to push.
    const run = swing(withWeapon(tuning, { damage: 20 }, 'Halberd'), 'Halberd', 'Left', 1.7);
    expect(events<HitEvent>(run, 'Hit')[0]).toMatchObject({ head: true, heavy: true });
    expect(moved(run)).toBeCloseTo(tuning.weapons.Halberd!.heavyBlow.knockdownSlide, 1);
  });

  it('the same Hit below the Heavy Blow speed only Staggers', () => {
    const hammer = tuning.weapons['Sledge Hammer']!;
    const slower = withWeapon(tuning, { heavyBlow: { ...hammer.heavyBlow, speed: 3 } }, 'Sledge Hammer');
    const run = swing(slower, 'Sledge Hammer', 'Overhead', 1.4);
    const [hit] = events<HitEvent>(run, 'Hit');
    expect(hit).toMatchObject({ head: true, heavy: false });
    expect(run.states.find((s) => s.events.includes(hit!))!.fighters[1]!.action.kind).toBe('Stagger');
    expect(moved(run)).toBeLessThan(0.05);
  });

  it('a fast Hit with the shaft behind the Head is never a Heavy Blow', () => {
    const run = swing(tuning, 'Halberd', 'Right', 1.5);
    const [hit] = events<HitEvent>(run, 'Hit');
    const halberd = tuning.weapons.Halberd!;
    expect(hit!.head).toBe(false);
    expect(hit!.bladeSpeed).toBeGreaterThanOrEqual(halberd.heavyBlow.speed * halberd.speed);
    expect(hit!.heavy).toBe(false);
  });

  it('a Weapon without a Heavy Blow never knocks down, however fast', () => {
    for (const d of ['Overhead', 'Left', 'Right'] as Direction[]) {
      for (const distance of [1.2, 1.5]) expect(events<HitEvent>(swing(tuning, 'Longsword', d, distance), 'Hit').every((h) => !h.heavy)).toBe(true);
    }
  });
});

describe('Quarterstaff Heavy Blow (`legSweep`)', () => {
  const staff = tuning.weapons.Quarterstaff!;

  /** A Quarterstaff Attack in `d` from 1.8 m, looking `pitch` up (+) or down (-), at an idle Arming Sword: its first Hit, and what it did. */
  const staffHit = (d: Direction, pitch: number) => {
    const a = [...hold(40, { pitch }), ...hold(1, { attack: true, direction: d, pitch })];
    const run = runDuel(tuning, { distance: 1.8, weapons: ['Quarterstaff', 'Arming Sword'], a, b: [] });
    const hit = events<HitEvent>(run, 'Hit')[0]!;
    return { run, hit, action: run.states.find((s) => s.events.includes(hit))!.fighters[1]!.action.kind };
  };

  it('a Left or Right swing that hits the legs knocks the defender down and pushes it away', () => {
    for (const d of ['Left', 'Right'] as Direction[]) {
      const { run, hit, action } = staffHit(d, -0.6);
      expect(hit, d).toMatchObject({ zone: 'legs', head: true, heavy: true });
      expect(action, d).toBe('Knockdown');
      expect(moved(run), d).toBeCloseTo(staff.heavyBlow.knockdownSlide, 1);
    }
  });

  it('a swing as fast that hits above the legs only Staggers, from any side', () => {
    for (const d of ['Overhead', 'Left', 'Right'] as Direction[]) {
      const { run, hit, action } = staffHit(d, 0);
      expect(hit.zone, d).not.toBe('legs');
      expect(hit, d).toMatchObject({ head: true, heavy: false });
      expect(hit.bladeSpeed, d).toBeGreaterThanOrEqual(staff.heavyBlow.speed * staff.speed);
      expect(action, d).toBe('Stagger');
      expect(moved(run), d).toBeLessThan(staff.heavyBlow.knockdownSlide / 4);
    }
  });

  it('an Overhead or a Thrust on the legs is never one, however fast; nor is a side swing below the bar', () => {
    const fast = 2 * staff.speed;
    for (const d of ['Overhead', 'Thrust'] as Direction[]) expect(isHeavyHit(staff, fast, true, d, 'legs'), d).toBe(false);
    for (const d of ['Left', 'Right'] as Direction[]) {
      expect(isHeavyHit(staff, fast, true, d, 'legs'), d).toBe(true);
      expect(isHeavyHit(staff, staff.heavyBlow.speed * staff.speed * 0.9, true, d, 'legs'), d).toBe(false);
    }
  });

  it('Blocked, a fast swing still pushes the defender back', () => {
    const run = blocked(tuning, 'Quarterstaff', 'Left', 1.5);
    expect(events<BlockEvent>(run, 'Block')[0]).toMatchObject({ heavy: true });
    expect(moved(run)).toBeCloseTo(staff.heavyBlow.blockSlide, 2);
  });
});

describe('Heavy Blow Blocked', () => {
  it('pushes the defender back by `blockSlide`, its Block holding, and the attacker recoils as from any Block', () => {
    const run = blocked(tuning, 'Sledge Hammer', 'Overhead', 1.5);
    const [block] = events<BlockEvent>(run, 'Block');
    expect(block).toMatchObject({ heavy: true });
    const at = run.states.find((s) => s.events.includes(block!))!;
    expect(at.fighters[1]!.action.kind).toBe('Block');
    expect(at.fighters[0]!.action.kind).toBe('Stagger');
    expect(events<HitEvent>(run, 'Hit')).toEqual([]);
    expect(moved(run)).toBeCloseTo(tuning.weapons['Sledge Hammer']!.heavyBlow.blockSlide, 2);
  });

  it('a slower Blocked blow does not push', () => {
    const run = blocked(tuning, 'Sledge Hammer', 'Overhead', 1.0);
    expect(events<BlockEvent>(run, 'Block')[0]).toMatchObject({ heavy: false });
    expect(moved(run)).toBeLessThan(1e-9);
  });
});
