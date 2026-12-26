/** A Disarmed AI and its Weapon (`ai/fetch.ts`), and how often an AI Chambers to Disarm (`disarmRate`): docs/plans/disarm.md, "The AI". */
import { describe, expect, it } from 'vitest';
import { loadTuningData, parseArena, type TuningData } from '../tuning';
import { arenaOf, attack, createInitialState, disarmFighter, duelPlacements, IDLE_INTENT, inDuel, secondsToTicks, step, wait, type FighterState, type MatchState, type SimState } from '../sim';
import { arenaTuning } from '../sim/delver';
import { flatFloors } from '../sim/delver/flat.testdata';
import { isAiMemory } from '../net/messages';
import { aiDifficulty, createAiController, type AiControllerOptions } from './ai';
import { createPoolAi } from './poolAi';
import { runControllers, scriptedController, stepMatchWith, type Controller } from './controller';
import { editFighter, gauntlet, gauntletControllers, partyLineup } from './testFixtures';

const repo = loadTuningData();
const floor = (id: string, x0: number, z0: number, x1: number, z1: number, y = 0, extra: object = {}) => ({ id, points: [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], ...extra });
const arena = (name: string, walk: object[], walls: object[] = []) => parseArena({ name, walk, walls, spawns: [] }, name);
const tuning: TuningData = {
  ...repo,
  arenas: {
    ...repo.arenas,
    flat: arena('flat', [floor('WALK_floor', -12, -12, 12, 12)]),
    // A Wall 6 m wide along z = -1.5, a way round either end: the floor in strips, as a built Arena's is.
    wall: arena(
      'wall',
      [floor('WALK_south', -12, -12, 12, -1.6), floor('WALK_west', -12, -1.6, -3, -1.4), floor('WALK_east', 3, -1.6, 12, -1.4), floor('WALK_north', -12, -1.4, 12, 12)],
      [{ id: 'WALL_0', a: [-3, -1.5], b: [3, -1.5], bottom: 0, top: 3 }],
    ),
    // A lava pool between the two halves of the floor (x -4 to 4, z -3 to -1), and floor round either end.
    lava: arena('lava', [
      floor('WALK_south', -12, -12, 12, -3),
      floor('WALK_west', -12, -3, -4, -1),
      floor('WALK_east', 4, -3, 12, -1),
      floor('WALK_north', -12, -1, 12, 12),
      floor('WALK_lava', -4, -3, 4, -1, 0, { lava: true }),
    ]),
  },
};
const TIERS = ['Easy', 'Normal', 'Hard', 'Beginner', 'Skilled', 'Expert'] as const;
const idle: Controller = { intent: () => IDLE_INTENT };

/** Fighter 0 at the origin, Fighter 1 `foe` from it, with no Throwables; on `where`. */
function scene(where: string, foe: { x: number; z: number }, seed = 1): SimState {
  const at = (x: number, z: number, facing: number) => ({ position: { x, z }, y: 0, facing });
  const s = createInitialState(tuning, seed * 77, [at(0, 0, Math.atan2(foe.x, foe.z)), at(foe.x, foe.z, Math.atan2(-foe.x, -foe.z))], [], [0, 1], where);
  return { ...s, fighters: s.fighters.map((f) => ({ ...f, daggers: 0 })) };
}
/** Fighter `i` of `s` Disarmed by the other, its Weapon lying at `at` if given. */
function lose(s: SimState, i = 0, at?: { x: number; z: number }): SimState {
  const f = disarmFighter(s.fighters, i, 1 - i, s.tick, arenaOf(tuning, s.arena), tuning, () => {});
  return { ...s, fighters: s.fighters.map((o, k) => (k !== i ? o : at ? { ...f, lost: { ...f.lost!, at: { ...at, y: 0 } } } : f)) };
}
const edit = (s: SimState, i: number, change: (f: FighterState) => FighterState): SimState => ({ ...s, fighters: s.fighters.map((f, k) => (k === i ? change(f) : f)) });

interface Got {
  /** Seconds until Fighter 0 had its Weapon back; Infinity if it never did. */
  readonly back: number;
  readonly returned: boolean;
  /** How often Fighter 0 Punched. */
  readonly punches: number;
  readonly died: boolean;
  readonly end: SimState;
}
/** Plays `s` for `seconds`, or until Fighter 0 has its Weapon back (`on`: goes on). */
function play(s: SimState, ais: readonly Controller[], seconds: number, on = false, watch: (s: SimState) => void = () => {}): Got {
  let back = Infinity;
  let returned = false;
  let punches = 0;
  for (let k = 1; k <= secondsToTicks(seconds) && s.fighters.every(inDuel) && (on || back === Infinity); k++) {
    s = step(s, ais.map((a, i) => a.intent(s, i)), tuning);
    watch(s);
    for (const e of s.events) {
      if (e.type === 'WeaponRecovered' && e.fighter === 0) [back, returned] = [k / 60, e.returned];
      if (e.type === 'PunchPhase' && e.fighter === 0 && e.phase === 'Wind-up') punches++;
    }
  }
  return { back, returned, punches, died: s.fighters[0]!.death !== undefined, end: s };
}
const ai = (tier: string, options: AiControllerOptions = {}) => createAiController(tuning, tier, undefined, options);

describe('a Disarmed AI and its Weapon', { timeout: 60_000 }, () => {
  it.each(TIERS)('in open ground runs to it and takes it up as it lands, then fights on with it (%s)', (tier) => {
    for (let seed = 1; seed <= 4; seed++) {
      const got = play(lose(scene('flat', { x: 0, z: 1.3 }, seed), 0, { x: 0, z: -3 }), [ai(tier), idle], 5);
      expect(got.returned).toBe(false);
      expect(got.back).toBeLessThan(1.5);
      expect(got.punches).toBe(0);
      expect(got.end.fighters[0]!.sheathed).toBe(false);
    }
  });

  it.each(TIERS)('flung over the shoulder of an enemy that stands there, it boxes it, then goes round it to its Weapon (%s)', (tier) => {
    for (let seed = 1; seed <= 4; seed++) {
      const got = play(lose(scene('flat', { x: 0, z: 1.3 }, seed)), [ai(tier), idle], 8);
      expect(got.returned).toBe(false);
      expect(got.back).toBeGreaterThan(1);
      expect(got.back).toBeLessThan(5);
    }
  });

  it('with no enemy left it still takes it up', () => {
    const s = edit(lose(scene('flat', { x: 0, z: 1.3 })), 1, (f) => ({ ...f, hp: 0, death: { tick: 0, cause: 'Fall', blow: null } }));
    const c = ai('Skilled');
    let f = s;
    for (let k = 0; k < 120; k++) f = step({ ...f, duel: { status: 'Fighting' } }, [c.intent(f, 0), IDLE_INTENT], tuning);
    expect(f.fighters[0]).toMatchObject({ sheathed: false });
    expect(f.fighters[0]!.lost).toBeUndefined();
  });

  it.each(['Beginner', 'Expert', 'Hard'])('goes round a Wall to it (%s)', (tier) => {
    const got = play(lose(scene('wall', { x: 0, z: 4 }), 0, { x: 0, z: -3 }), [ai(tier), idle], 9);
    expect(got).toMatchObject({ returned: false, died: false });
    expect(got.back).toBeLessThan(4);
  });

  it.each(TIERS)('goes round lava to it, never in (%s)', (tier) => {
    for (const x of [-2, 0, 3]) {
      const got = play(lose(scene('lava', { x: 0, z: 4 }), 0, { x, z: -4 }), [ai(tier), idle], 9);
      expect(got, `x ${x}`).toMatchObject({ returned: false, died: false });
      expect(got.back).toBeLessThan(5);
    }
  });

  it('takes one up that lies at the edge of lava', () => {
    const got = play(lose(scene('lava', { x: 0, z: 4 }), 0, { x: 0, z: -0.7 }), [ai('Expert'), idle], 5);
    expect(got).toMatchObject({ returned: false, died: false });
  });

  it('wary, with an enemy near, leaves one that lies by lava until it comes back; one that is not goes for it', () => {
    const floors: TuningData = { ...tuning, battle: { ...tuning.battle, levels: { ...tuning.battle.levels, offDeadly: true } } };
    const start = edit(lose(scene('lava', { x: 0, z: 4 }), 0, { x: 0, z: -0.7 }), 1, (f) => ({ ...f, hp: 1e6, maxHp: 1e6 }));
    const go = (wary: boolean) => play(start, [createAiController(floors, 'Expert', undefined, { wary }), idle], 11);
    expect(go(true)).toMatchObject({ returned: true, died: false });
    expect(go(false)).toMatchObject({ returned: false, died: false });
  });

  it.each(TIERS)('boxes an enemy that stands in the way, then goes round it (%s)', (tier) => {
    const got = play(lose(scene('flat', { x: 0, z: 1.2 }), 0, { x: 0, z: 3 }), [ai(tier), idle], 11);
    expect(got.returned).toBe(false);
    expect(got.back).toBeLessThan(5);
    expect(got.punches).toBeGreaterThan(0);
  });

  it('boxes one that stands on it until it is back in its slot, then Draws it', () => {
    for (const tier of TIERS) {
      const start = edit(lose(scene('flat', { x: 0, z: 2 }), 0, { x: 0, z: 2 }), 1, (f) => ({ ...f, hp: 1e6, maxHp: 1e6 }));
      let drawn = -1;
      // It stands there, whatever pushes it.
      let s = start;
      // (With its fists alone: a Suplex would throw it off its Weapon, and it would be Drawn sooner.)
      const c = createAiController(tuning, { ...aiDifficulty(tuning, tier), specialRate: 0 });
      let punched = 0;
      for (let k = 0; k < secondsToTicks(14) && drawn < 0; k++) {
        s = edit(step(s, [c.intent(s, 0), IDLE_INTENT], tuning), 1, (f) => ({ ...f, position: { x: 0, z: 2 } }));
        punched += s.events.filter((e) => e.type === 'PunchLanded' && e.attacker === 0).length;
        if (!s.fighters[0]!.lost && !s.fighters[0]!.sheathed) drawn = k / 60;
      }
      expect(punched, tier).toBeGreaterThan(2);
      expect(drawn, tier).toBeGreaterThan(10);
      expect(drawn, tier).toBeLessThan(13);
    }
  });

  it('on a Floor an Ally AI takes it up before it follows on, and Draws one that came back', () => {
    const floors = flatFloors(repo);
    const empty: TuningData = { ...floors, delver: { ...floors.delver, tiers: 1, floorsPerTier: 3, postFill: 0, patrolFill: 0 } };
    const lineup = partyLineup(['Hard']);
    let m: MatchState = gauntlet(empty, 'gen:greybox:4242', lineup);
    const from = m.duel.fighters[1]!.position;
    m = editFighter(m, 0, (f) => ({ ...f, position: { x: from.x, z: from.z + 10 } }));
    m = editFighter(m, 1, () => disarmFighter(m.duel.fighters, 1, 0, m.duel.tick, arenaOf(arenaTuning(empty, m.duel.arena), m.duel.arena), empty, () => {}));
    const cs = gauntletControllers(empty, lineup, idle);
    let took = -1;
    for (let k = 0; k < secondsToTicks(3) && took < 0; k++) {
      m = stepMatchWith(m, cs, empty);
      if (m.duel.events.some((e) => e.type === 'WeaponRecovered' && !e.returned)) took = k;
    }
    expect(took).toBeGreaterThan(0);
    // Back in its slot, an enemy near.
    m = editFighter(m, 1, (f) => ({ ...f, sheathed: true }));
    const me = m.duel.fighters[1]!.position;
    m = editFighter(m, 4, () => ({ ...m.duel.fighters[1]!, team: 1, position: { x: me.x, z: me.z + 3 } }));
    for (let k = 0; k < secondsToTicks(2); k++) m = stepMatchWith(m, cs.map((c, i) => (i === 1 ? c : idle)), empty);
    expect(m.duel.fighters[1]!.sheathed).toBe(false);
  });

  it('a Pool AI takes it up too', () => {
    let s: SimState = lose(scene('flat', { x: 0, z: 1.3 }));
    s = edit(s, 0, (f) => ({ ...f, soldier: { index: 0, since: 0, role: 'Attack' } }));
    expect(play(s, [createPoolAi(tuning), idle], 5)).toMatchObject({ returned: false });
  });

  it('plays on the same from its saved memory, and the same twice', () => {
    const start = lose(scene('flat', { x: 0, z: 1.2 }), 0, { x: 0, z: 3 });
    for (const at of [10, 40, 100]) {
      const run = (): SimState[] => {
        const states: SimState[] = [];
        play(start, [ai('Expert'), ai('Expert')], 4, true, (s) => states.push(s));
        return states;
      };
      const whole = run();
      expect(run()).toEqual(whole);
      const a = ai('Expert');
      const foe = ai('Expert');
      let s = start;
      for (let k = 0; k < at; k++) s = step(s, [a.intent(s, 0), foe.intent(s, 1)], tuning);
      expect(isAiMemory(JSON.parse(JSON.stringify(a.save())))).toBe(true);
      const b = ai('Expert');
      b.load(JSON.parse(JSON.stringify(a.save())));
      for (let k = at; k < Math.min(200, whole.length); k++) {
        s = step(s, [b.intent(s, 0), foe.intent(s, 1)], tuning);
        expect(s).toEqual(whole[k]);
      }
    }
  });
});

describe('an AI and a Disarmed enemy', { timeout: 60_000 }, () => {
  it.each(['Normal', 'Skilled', 'Expert', 'Hard'])('presses it at once, without a Feint (%s)', (tier) => {
    // (An enemy that stands there, its Weapon out of its reach.)
    const first = (disarmed: boolean): number => {
      let sum = 0;
      for (let seed = 1; seed <= 12; seed++) {
        const s0 = scene('flat', { x: 0, z: 2.2 }, seed);
        let s = disarmed ? lose(s0, 1, { x: 0, z: 9 }) : s0;
        const c = ai(tier);
        let k = 0;
        for (; k < 300 && s.fighters[0]!.action.kind !== 'Attack'; k++) s = step(s, [c.intent(s, 0), IDLE_INTENT], tuning);
        sum += k;
      }
      return sum / 12;
    };
    expect(first(true)).toBeLessThan(first(false) * 0.7);
  });
});

describe('disarmRate: how many of its Chambers an AI presses early enough to Disarm', { timeout: 60_000 }, () => {
  /** An AI that always Chambers, against `n` lone swings: its Chambers and its Disarms. */
  const chambers = (disarmRate: number, n = 40, base: TuningData = tuning) => {
    const still: TuningData = { ...base, ai: { ...base.ai, aggression: 0, kickRate: 0, throwRate: 0 } };
    const skill = { reactionTime: 0.1, mistakeRate: 0, feintRate: 0, chamberRate: 1, disarmRate };
    const got = { chambers: 0, disarms: 0 };
    for (let seed = 1; seed <= n; seed++) {
      const swing = attack((['Overhead', 'Left', 'Right', 'Thrust'] as const)[seed % 4]!);
      const run = runControllers(still, createInitialState(still, seed * 77, duelPlacements(1.3)), [scriptedController([...wait(30), ...swing]), createAiController(still, skill)], 120);
      got.chambers += run.events.filter((e) => e.type === 'Chamber').length;
      got.disarms += run.events.filter((e) => e.type === 'Disarmed').length;
    }
    return got;
  };

  it('0 never Disarms, 1 always, and one between about that share; every Chamber lands all the same', () => {
    expect(chambers(0)).toEqual({ chambers: 40, disarms: 0 });
    expect(chambers(1)).toEqual({ chambers: 40, disarms: 40 });
    const some = chambers(0.25, 120);
    expect(some.chambers).toBe(120);
    expect(some.disarms / 120).toBeGreaterThan(0.12);
    expect(some.disarms / 120).toBeLessThan(0.38);
  });

  it('its timing error never makes one it did not mean to Disarm with Disarm', () => {
    const { chamber } = tuning;
    expect(chamber.disarmSeconds).toBeGreaterThan(0);
    const still: TuningData = { ...tuning, ai: { ...tuning.ai, aggression: 0, kickRate: 0, throwRate: 0 } };
    let landed = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const skill = { reactionTime: 0.1, mistakeRate: 0.45, humanMistakes: 1, feintRate: 0, chamberRate: 1, disarmRate: 0 };
      const run = runControllers(still, createInitialState(still, seed * 77, duelPlacements(1.3)), [scriptedController([...wait(30), ...attack('Overhead')]), createAiController(still, skill)], 120);
      landed += run.events.filter((e) => e.type === 'Chamber').length;
      expect(run.events.some((e) => e.type === 'Disarmed')).toBe(false);
    }
    expect(landed).toBeGreaterThan(10);
  });

  it('goes up with the tier, none at the lowest', () => {
    const rate = (t: string) => aiDifficulty(repo, t).disarmRate;
    expect([rate('Easy'), rate('Normal'), rate('Hard')]).toEqual([0, 0.1, 0.25]);
    expect([rate('Beginner'), rate('Skilled'), rate('Expert')]).toEqual([0, 0.1, 0.25]);
  });
});

describe('the Primed Blade (docs/plans/primed-blade.md)', () => {
  /** The Tick Fighter 0, a `tier` AI with `weapon`, switches it on against a standing enemy it cannot reach to swing at; -1 for never in 60 s. */
  const primes = (tier: string, weapon: string, foe = { x: 0, z: 4 }): number => {
    let s = scene('flat', foe);
    s = { ...s, fighters: s.fighters.map((f, i) => (i === 0 ? { ...f, weapon } : f)) };
    const ai = createAiController(tuning, tier);
    const still = s.fighters;
    for (let t = 0; t < 3600; t++) {
      // Held in place, so nothing but the rate decides.
      s = { ...s, fighters: s.fighters.map((f, i) => ({ ...f, position: still[i]!.position, hp: f.maxHp })) };
      s = step(s, [ai.intent(s, 0), IDLE_INTENT], tuning);
      if (s.fighters[0]!.special) return t;
    }
    return -1;
  };
  it.each(['Skilled', 'Expert'])('%s switches it on in time, with a Weapon that has it only', (tier) => {
    expect(primes(tier, 'Arming Sword')).toBeGreaterThan(0);
    expect(primes(tier, 'Halberd')).toBe(-1);
  });
  it.each(['Easy', 'Normal', 'Hard', 'Beginner'])('%s never does', (tier) => {
    expect(primes(tier, 'Arming Sword')).toBe(-1);
  });
});
