/**
 * The AI and the Specials (docs/plans/specials.md, Stage 5): using its own when the moment is right, resting in between, and answering the ones it sees. The pure
 * parts are in ai/specialTable.test.ts, the Whirlwind's own in aiWhirlwind.test.ts and the Primed Blade's in aiDisarm.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { loadTuningData, parseArena, withWeapon, type AiDifficulty, type TuningData } from '../tuning';
import { createInitialState, createMatch, hashValue, IDLE_INTENT, inDuel, secondsToTicks, step, type FighterState, type Intent, type SimEvent, type SimState } from '../sim';
import { isAiMemory } from '../net/messages';
import { aiDifficulty, aiStyle, createAiController, runControllers, runMatch, type Controller } from './index';
import type { AiMemory } from './ai/types';

const floor = (id: string, x0: number, z0: number, x1: number, z1: number, extra: object = {}) => ({ id, points: [[x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1]], ...extra });
const base = loadTuningData();
const tuning: TuningData = {
  ...base,
  arenas: {
    ...base.arenas,
    flat: parseArena({ name: 'flat', walk: [floor('WALK_floor', -12, -12, 12, 12)], walls: [], spawns: [] }, 'flat'),
    // A corridor 1.6 m wide: no room to step aside in.
    lane: parseArena({ name: 'lane', walk: [floor('WALK_floor', -0.8, -12, 0.8, 12)], walls: [], spawns: [] }, 'lane'),
    // Lava along the east side, from x 3 on.
    shore: parseArena({ name: 'shore', walk: [floor('WALK_floor', -12, -12, 3, 12), floor('WALK_lava', 3, -12, 12, 12, { lava: true })], walls: [], spawns: [] }, 'shore'),
  },
};
const SPECIALS = Object.keys(tuning.specials.specials);

/** `special` for the Longsword (whatever Weapon a Special came with, any can have it), with no rest between uses unless `rest` says so. */
const armed = (special: string, rest = false, t: TuningData = tuning): TuningData => {
  const w = withWeapon(t, { special }, 'Longsword');
  return rest ? w : { ...w, specials: { ...w.specials, specials: Object.fromEntries(Object.entries(w.specials.specials).map(([k, s]) => [k, { ...s, aiRestSeconds: 0 }])) } };
};

/** An Expert that does nothing but the Special it is tested for: it sees all round, errs nowhere and takes every moment and every reading. */
const calm = (extra: Partial<AiDifficulty> = {}): AiDifficulty => ({
  ...aiDifficulty(tuning, 'Expert'), mistakeRate: 0, aggression: 0, kickRate: 0, throwRate: 0, feintRate: 0, preempt: 0, jumpAttackRate: 0, jumpStep: 0, rhythm: 0, reactionJitter: 0, humanMistakes: 0, idleLife: 0,
  cartwheelRate: 0, cartwheelAttackRate: 0, chamberRate: 0, whirlwindRate: 0, primeRate: 0, specialRate: 1, specialRead: 1, ...extra,
});

interface Spot { readonly x: number; readonly z: number; readonly team?: number; readonly weapon?: string; readonly f?: Partial<FighterState> }
/** Fighter 0 (a Longsword) at the origin, the others as placed, facing it. */
function scene(t: TuningData, others: readonly Spot[], opts: { self?: Partial<FighterState>; arena?: string; seed?: number; weapon?: string } = {}): SimState {
  const s = createInitialState(t, opts.seed ?? 1, [{ position: { x: 0, z: 0 }, facing: Math.atan2(others[0]!.x, others[0]!.z) }, ...others.map(({ x, z }) => ({ position: { x, z }, facing: Math.atan2(-x, -z) }))], [opts.weapon ?? 'Longsword', ...others.map((o) => o.weapon ?? 'Longsword')], [0, ...others.map((o) => o.team ?? 1)], opts.arena ?? 'flat');
  return { ...s, fighters: s.fighters.map((f, i) => ({ ...f, ...(i === 0 ? opts.self : others[i - 1]!.f) })) };
}
const always = (intent: Partial<Intent>): Controller => ({ intent: () => ({ ...IDLE_INTENT, ...intent }) });
const idle = always({});
const blocks = always({ block: true, direction: 'Overhead' });
/** Presses its Special on Tick `at` (and every `every` after), facing Fighter `foe`. */
const uses = (at: number, foe = 1, every = 1e9, more: (s: SimState, i: number) => Partial<Intent> = () => ({})): Controller => ({
  intent: (s, i) => {
    const [me, o] = [s.fighters[i]!, s.fighters[foe]!];
    return { ...IDLE_INTENT, face: Math.atan2(o.position.x - me.position.x, o.position.z - me.position.z), ...more(s, i), ...((s.tick - at) % every === 0 && s.tick >= at && { special: true }) };
  },
});
const began = (events: readonly SimEvent[], fighter = 0): SimEvent | undefined => events.find((e) => 'fighter' in e && e.fighter === fighter && ((e.type === 'Effect' && e.on) || ((e.type === 'CastPhase' || e.type === 'HoldPhase') && e.phase === 'Wind-up')));
/** Whether an AI with `special` uses it within three seconds of `others` doing what `foe` does. */
const usesIt = (special: string, others: readonly Spot[], foe: Controller = idle, opts: Parameters<typeof scene>[2] & { ticks?: number } = {}): boolean => {
  const t = armed(special);
  return began(runControllers(t, scene(t, others, opts), [createAiController(t, calm()), ...others.map(() => foe)], opts.ticks ?? 180).events) !== undefined;
};

describe('an AI uses its Special when the moment is right', () => {
  it('a Flurry with an enemy in reach, and swings on under it, one blow into the next', () => {
    expect(usesIt('Flurry', [{ x: 0, z: 9 }], idle, { ticks: 40 })).toBe(false);
    const t = armed('Flurry');
    const run = runControllers(t, scene(t, [{ x: 0, z: 1.3, f: { hp: 1e6, maxHp: 1e6 } }]), [createAiController(t, calm({ aggression: 0.02 })), idle], 400);
    const from = run.events.find((e) => e.type === 'Effect' && e.on)!.tick;
    const swings = run.events.filter((e) => e.type === 'AttackPhase' && e.fighter === 0 && e.phase === 'Release' && e.tick > from && e.tick <= from + secondsToTicks(5)).length;
    expect(swings).toBeGreaterThan(5);
  });

  it('a Life Link once wounded, not before', () => {
    expect(usesIt('Life Link', [{ x: 0, z: 1.3 }])).toBe(false);
    expect(usesIt('Life Link', [{ x: 0, z: 1.3 }], idle, { self: { hp: 50 } })).toBe(true);
    expect(usesIt('Life Link', [{ x: 0, z: 9 }], idle, { self: { hp: 50 }, ticks: 40 })).toBe(false);
  });

  it('an Aegis in danger: low on HP with someone on it, or outnumbered; not unhurt against one', () => {
    expect(usesIt('Aegis', [{ x: 0, z: 1.3 }])).toBe(false);
    expect(usesIt('Aegis', [{ x: 0, z: 1.3 }], idle, { self: { hp: 25 } })).toBe(true);
    expect(usesIt('Aegis', [{ x: 0, z: 1.3 }, { x: 1.2, z: 0 }], idle, { self: { hp: 60 } })).toBe(true);
    expect(usesIt('Aegis', [{ x: 0, z: 9 }], idle, { self: { hp: 25 }, ticks: 40 })).toBe(false);
  });

  it('Hellfire at one that Blocks', () => {
    expect(usesIt('Hellfire', [{ x: 0, z: 1.6 }], blocks)).toBe(true);
  });

  it('an Earthshaker at one in a Block, never at one out of its reach, a leap and all', () => {
    expect(usesIt('Earthshaker', [{ x: 0, z: 2 }], blocks)).toBe(true);
    expect(usesIt('Earthshaker', [{ x: 0, z: 11.5 }], blocks, { ticks: 40 })).toBe(false);
  });

  it('a Stomp at one in a Block or lying down, never at one out of its reach', () => {
    expect(usesIt('Stomp', [{ x: 0, z: 1.5 }], blocks)).toBe(true);
    expect(usesIt('Stomp', [{ x: 0, z: 9 }], blocks, { ticks: 40 })).toBe(false);
    const t = armed('Stomp');
    const run = runControllers(t, scene(t, [{ x: 0, z: 1.5 }]), [createAiController(t, calm()), blocks], 240);
    expect(run.events.some((e) => e.type === 'ShockHit' && e.attacker === 0 && e.defender === 1)).toBe(true);
  });

  /** What an AI with an Earthshaker does about one in a Block at `z`: its first cast, whether begun in the air, and whom it fells. */
  const slam = (z: number, seed: number) => {
    const t = armed('Earthshaker');
    const run = runControllers(t, scene(t, [{ x: 0, z }], { seed }), [createAiController(t, calm()), blocks], 180);
    const cast = run.events.find((e) => e.type === 'CastPhase' && e.phase === 'Wind-up');
    const from = cast && run.states.find((s) => s.tick === cast.tick);
    const jump = run.events.find((e) => e.type === 'Jump' && e.fighter === 0);
    return { cast, jump, inAir: from?.fighters[0]!.air !== undefined && from.fighters[0]!.action.kind === 'Cast', hit: run.events.some((e) => e.type === 'ShockHit') };
  };

  it('an Earthshaker begun in a Jump, at one it would not reach from where it stands, that comes down on it', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const { cast, jump, inAir, hit } = slam(5, seed);
      expect(jump, `seed ${seed}`).toBeDefined();
      expect(inAir, `seed ${seed}`).toBe(true);
      expect(cast!.tick - jump!.tick, `seed ${seed}`).toBeLessThanOrEqual(2);
      expect(hit, `seed ${seed}`).toBe(true);
    }
  });

  it('an Earthshaker at one within its reach now standing, now out of a Jump', () => {
    const ways = Array.from({ length: 16 }, (_, k) => slam(2, k + 1));
    expect(ways.every(({ hit }) => hit)).toBe(true);
    expect(ways.some(({ inAir }) => inAir)).toBe(true);
    expect(ways.some(({ inAir }) => !inAir)).toBe(true);
  });

  it('no Earthshaker out of a Jump that would come down in Lava', () => {
    const t = armed('Earthshaker');
    for (let seed = 1; seed <= 6; seed++) {
      const s = scene(t, [{ x: 2.5, z: 0 }], { seed, arena: 'shore' });
      const run = runControllers(t, { ...s, fighters: s.fighters.map((f, i) => (i === 0 ? { ...f, position: { x: 0.8, z: 0 } } : f)) }, [createAiController(t, calm()), blocks], 180);
      expect(run.events.some((e) => e.type === 'ShockHit'), `seed ${seed}`).toBe(true);
      expect(run.final.fighters[0]!.hp, `seed ${seed}`).toBe(100);
    }
  });

  it('a Royal Flush at a group, or at one who flees; not at a lone one standing off', () => {
    expect(usesIt('Royal Flush', [{ x: -0.8, z: 4 }, { x: 0.8, z: 4 }])).toBe(true);
    expect(usesIt('Royal Flush', [{ x: 0, z: 3 }], always({ move: { x: 0, z: 1 }, face: 0 }))).toBe(true);
    expect(usesIt('Royal Flush', [{ x: 0, z: 5 }], idle, { ticks: 30 })).toBe(false);
  });

  it('a Hook and a Suplex on one in reach, and both catch it', () => {
    for (const special of ['Hook and Fling', 'Suplex']) {
      const t = armed(special);
      const run = runControllers(t, scene(t, [{ x: 0, z: 1.3 }]), [createAiController(t, calm()), blocks], 300);
      expect(run.events.some((e) => e.type === 'Grab' && e.fighter === 0), special).toBe(true);
    }
  });

  it('a Hook and a Suplex on one lying knocked down, and both pick it up', () => {
    const down = { action: { kind: 'Knockdown', phase: 'Down', ticks: 0, guard: null }, motion: { name: 'Knockdown', tick: 40 } } as const;
    for (const special of ['Hook and Fling', 'Suplex']) {
      const t = armed(special);
      const run = runControllers(t, scene(t, [{ x: 0, z: 1.3, f: down }]), [createAiController(t, calm()), idle], 100);
      const grab = run.events.find((e) => e.type === 'Grab' && e.fighter === 0);
      expect(grab, special).toBeDefined();
      expect(run.states.find((s) => s.tick === grab!.tick - 1)!.fighters[1]!.action.kind, special).toBe('Knockdown');
    }
  });

  it('bare-handed, it has the Suplex', () => {
    const run = runControllers(tuning, scene(tuning, [{ x: 0, z: 1, f: { hp: 1e6, maxHp: 1e6 } }], { self: { noWeapon: true, sheathed: true } }), [createAiController(tuning, calm()), blocks], 900);
    expect(run.events.some((e) => e.type === 'Grab' && e.fighter === 0)).toBe(true);
  });

  it('throws into Lava when there is some, carrying its victim up to it, and never steps in itself', () => {
    for (const x of [0, -1, 1.6]) {
      const t = armed('Suplex');
      const s = scene(t, [{ x, z: 1.1 }], { arena: 'shore' });
      const run = runControllers(t, { ...s, fighters: s.fighters.map((f, i) => (i === 0 ? { ...f, position: { x, z: 0 }, facing: 0 } : f)) }, [createAiController(t, calm()), idle], 420);
      expect(run.events.some((e) => e.type === 'Grab' && e.fighter === 0), `from ${x}`).toBe(true);
      expect(run.final.fighters[1]!.hp, `from ${x}`).toBeLessThanOrEqual(0);
      expect(run.final.fighters[0]!.hp, `from ${x}`).toBe(100);
    }
  });

  it("throws at its victim's friends, and not at its own", () => {
    const t = armed('Suplex');
    const land = (mate: boolean) => {
      const run = runControllers(t, scene(t, [{ x: 0, z: 1.1 }, { x: -3, z: 0, ...(mate && { team: 0 }) }]), [createAiController(t, calm()), idle, idle], 420);
      expect(run.events.some((e) => e.type === 'Slam' && e.defender === 1), `mate ${mate}`).toBe(true);
      return { friend: run.events.some((e) => e.type === 'ChainKnockdown' && e.fighter === 2) };
    };
    expect(land(false).friend).toBe(true);
    expect(land(true).friend).toBe(false);
  });
});

describe('an AI rests between uses', () => {
  it('nobody opens a Duel with its Special, and each use comes its rest after the last was over', () => {
    for (const special of ['Flurry', 'Hellfire', 'Earthshaker', 'Suplex']) {
      const t = armed(special, true);
      const rest = secondsToTicks(t.specials.specials[special]!.aiRestSeconds);
      const s = scene(t, [{ x: 0, z: 1.3, f: { hp: 1e7, maxHp: 1e7 } }], { self: { hp: 1e7, maxHp: 1e7 } });
      const { events } = runControllers(t, s, [createAiController(t, calm({ aggression: 0.02 })), blocks], secondsToTicks(70));
      const starts = events.filter((e) => (e.type === 'Effect' && e.on) || ((e.type === 'CastPhase' || e.type === 'HoldPhase') && e.phase === 'Wind-up' && e.fighter === 0)).map((e) => e.tick);
      expect(starts.length, special).toBeGreaterThan(1);
      expect(starts[0], special).toBeGreaterThanOrEqual(rest / 2);
      for (let k = 1; k < starts.length; k++) expect(starts[k]! - starts[k - 1]!, special).toBeGreaterThan(rest);
    }
  });

  it('but one with a `startRest` of 0 (the Eager Quirk) opens with it, and a Dabbler Beginner uses one now and then', () => {
    const t = armed('Flurry', true);
    const s = scene(t, [{ x: 0, z: 1.3, f: { hp: 1e7, maxHp: 1e7 } }], { self: { hp: 1e7, maxHp: 1e7 } });
    const first = (ai: Controller) => {
      const use = began(runControllers(t, s, [ai, idle], secondsToTicks(70)).events);
      return use && 'tick' in use ? (use.tick as number) : Infinity;
    };
    const rest = secondsToTicks(t.specials.specials.Flurry!.aiRestSeconds);
    expect(first(createAiController(t, calm(), 'Balanced'))).toBeGreaterThanOrEqual(rest / 2);
    expect(first(createAiController(t, calm(), 'Balanced', { quirks: ['Eager'] }))).toBeLessThan(60);
    expect(first(createAiController(t, 'Beginner'))).toBe(Infinity);
    expect(first(createAiController(t, 'Beginner', 'Balanced', { quirks: ['Dabbler'] }))).toBeLessThan(Infinity);
  });

  it('a Beginner uses none, but notices one now and then', () => {
    const t = armed('Earthshaker', true);
    let read = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const ai = createAiController(t, 'Beginner');
      let s = scene(t, [{ x: 0, z: 2 }], { seed, self: { hp: 1e6, maxHp: 1e6 } });
      const user = uses(20);
      let noticed = false;
      for (let k = 0; k < 90; k++) {
        s = step(s, [user.intent(s, 0), ai.intent(s, 1)], t);
        noticed ||= (ai.save() as AiMemory).specialReads?.some((r) => r.read) === true;
      }
      if (noticed) read++;
      expect(ai.save()).not.toHaveProperty('special');
    }
    expect(read).toBeGreaterThan(0);
    expect(read).toBeLessThan(8);
  });

  it('an Easy, Normal or Hard one uses none, reads none and keeps nothing of either', () => {
    for (const tier of ['Easy', 'Normal', 'Hard']) {
      const t = armed('Earthshaker', true);
      const ais = [0, 1].map(() => createAiController(t, tier));
      const run = runControllers(t, scene(t, [{ x: 0, z: 2, f: { hp: 1e6, maxHp: 1e6 } }], { self: { hp: 1e6, maxHp: 1e6 } }), ais, 1500);
      expect(began(run.events), tier).toBeUndefined();
      const against = createAiController(t, tier);
      runControllers(t, scene(t, [{ x: 0, z: 2 }], { self: { hp: 1e6, maxHp: 1e6 } }), [against, uses(20, 0, 120)], 600);
      for (const ai of [...ais, against]) {
        expect(ai.save(), tier).not.toHaveProperty('special');
        expect(ai.save(), tier).not.toHaveProperty('specialReads');
      }
    }
  });
});

/** Fighter 0 uses `special` at the AI (Fighter 1), at `dist`, over some seeds: how often the AI, reading Specials at `read`, is caught by it. */
function caught(special: string, read: number, type: SimEvent['type'], dist: number, tier: AiDifficulty = calm(), user: Controller = uses(40), ticks = 140): number {
  const t = armed(special);
  let n = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const run = runControllers(t, scene(t, [{ x: 0, z: dist }], { seed }), [user, createAiController(t, { ...tier, specialRate: 0, specialRead: read })], ticks);
    if (run.events.some((e) => e.type === type)) n++;
  }
  return n;
}

describe('an AI answers the Specials it sees', () => {
  it.each([
    ['Earthshaker', 'ShockHit', 2],
    ['Stomp', 'ShockHit', 1.6],
    ['Royal Flush', 'DaggerHit', 3],
    ['Hook and Fling', 'Grab', 1.7],
    ['Suplex', 'Grab', 1.3],
  ] as const)('gets out of the way of %s', (special, type, dist) => {
    const blind = caught(special, 0, type, dist);
    expect(blind).toBeGreaterThan(6);
    expect(caught(special, 1, type, dist)).toBeLessThan(blind / 2);
  });

  it('and of an Earthshaker begun in a Jump, that comes down as its wielder lands', () => {
    const leaps = uses(43, 1, 1e9, (s) => ({ jump: s.tick === 40, jumpHeld: s.tick >= 40 && s.tick < 75 }));
    const blind = caught('Earthshaker', 0, 'ShockHit', 2, calm(), leaps, 180);
    expect(blind).toBeGreaterThan(6);
    expect(caught('Earthshaker', 1, 'ShockHit', 2, calm(), leaps, 180)).toBeLessThan(blind / 2);
  });

  it('but not every time, played as an Expert does: a person can catch it', () => {
    const expert = aiDifficulty(tuning, 'Expert');
    const hits = caught('Earthshaker', expert.specialRead!, 'ShockHit', 2, expert) + caught('Hook and Fling', expert.specialRead!, 'Grab', 1.7, expert) + caught('Suplex', expert.specialRead!, 'Grab', 1.3, expert);
    expect(hits).toBeGreaterThan(0);
  });

  it('sees it only a Reaction Time after it began', () => {
    const t = armed('Earthshaker');
    const ai = createAiController(t, calm({ specialRate: 0 }));
    let s = scene(t, [{ x: 0, z: 2 }]);
    const user = uses(30);
    let [began_, read] = [-1, -1];
    for (let k = 0; k < 80; k++) {
      s = step(s, [user.intent(s, 0), ai.intent(s, 1)], t);
      if (began_ < 0 && s.fighters[0]!.action.kind === 'Cast') began_ = s.tick;
      if (read < 0 && (ai.save() as AiMemory).specialReads) read = s.tick;
    }
    expect(read - began_).toBeGreaterThanOrEqual(Math.round(aiDifficulty(t, 'Expert').reactionTime * 60));
  });

  /** The AI (Fighter 1) against one that stands there with `special` running, near it: its events over ten seconds. */
  const against = (special: string, read: number, foe: Controller = idle, extra: Partial<AiDifficulty> = {}, arena = 'flat') => {
    const t = armed(special);
    const events: (SimEvent & { tick: number })[] = [];
    let [near, ticks] = [0, 0];
    for (let seed = 1; seed <= 6; seed++) {
      const s = scene(t, [{ x: 0, z: 1.6, f: { hp: 1e6, maxHp: 1e6 } }], { seed, arena, self: { hp: 1e6, maxHp: 1e6, special: { name: special, until: 1e6, weapon: 'Longsword' } } });
      const run = runControllers(t, s, [foe, createAiController(t, { ...aiDifficulty(t, 'Expert'), specialRate: 0, whirlwindRate: 0, mistakeRate: 0, specialRead: read, throwRate: 0, ...extra })], 600);
      events.push(...run.events);
      for (const st of run.states.slice(60)) {
        ticks++;
        if (Math.hypot(st.fighters[0]!.position.x - st.fighters[1]!.position.x, st.fighters[0]!.position.z - st.fighters[1]!.position.z) < 1.7) near++;
      }
    }
    return { events, near: near / ticks };
  };
  const swings = (events: readonly SimEvent[]) => events.filter((e) => e.type === 'AttackPhase' && e.fighter === 1 && e.phase === 'Release').length;

  it('wastes no blows on an Aegis, and keeps off it', () => {
    const [blind, reads] = [against('Aegis', 0), against('Aegis', 1)];
    expect(swings(blind.events)).toBeGreaterThan(10);
    expect(swings(reads.events)).toBeLessThan(swings(blind.events) / 5);
    expect(reads.near).toBeLessThan(blind.near);
  });

  it('comes back for one whose Aegis is over', () => {
    const t = armed('Aegis');
    const s = scene(t, [{ x: 0, z: 1.6 }], { self: { hp: 1e6, maxHp: 1e6, special: { name: 'Aegis', until: 240, weapon: 'Longsword' } } });
    const run = runControllers(t, s, [idle, createAiController(t, { ...aiDifficulty(t, 'Expert'), specialRate: 0, specialRead: 1 })], 900);
    const from = run.events.filter((e) => e.type === 'Hit' && e.attacker === 1).map((e) => e.tick);
    expect(from.filter((tick) => tick > 240).length).toBeGreaterThan(1);
  });

  it('Kicks an Aegis into the Lava behind it', () => {
    const t = armed('Aegis');
    const s = scene(t, [{ x: -1, z: 0 }], { arena: 'shore', self: { hp: 100, special: { name: 'Aegis', until: 1e6, weapon: 'Longsword' } } });
    const from = { ...s, fighters: s.fighters.map((f, i) => ({ ...f, position: { x: i === 0 ? 2.4 : 1.5, z: 0 } })) };
    // (Walking on the spot: a Kick knocks down a mover.)
    const run = runControllers(t, from, [always({ face: -Math.PI / 2 }), createAiController(t, { ...aiDifficulty(t, 'Expert'), specialRate: 0, specialRead: 1 })], 300);
    expect(run.events.some((e) => e.type === 'KickLanded' && e.attacker === 1)).toBe(true);
  });

  const swinging: Controller = { intent: (s, i) => ({ ...uses(1e9).intent(s, i), attack: s.tick % 70 < 3, direction: (['Overhead', 'Left', 'Thrust', 'Right'] as const)[Math.floor(s.tick / 70) % 4]!, move: { x: 0, z: 0 } }) };

  it('is struck less by a blade that Hellfire is on, for not Blocking it', () => {
    const hits = (r: ReturnType<typeof against>) => r.events.filter((e) => e.type === 'Hit' && e.defender === 1).length;
    const [blind, reads] = [against('Hellfire', 0, swinging), against('Hellfire', 1, swinging)];
    expect(hits(reads)).toBeLessThan(hits(blind));
  });

  /** Whether Fighter 1 of `state` stands in a Block. */
  const guards = (state: SimState) => state.fighters[1]!.action.kind === 'Block';
  /** The AI (Fighter 1) with `special` running on one that swings at it: how many of its Ticks it stands in a Block, once it could have seen it, but for the one Tick a Feint of its own swing passes through one. */
  const blocking = (special: string, extra: Partial<AiDifficulty>, weapon = 'Longsword') => {
    const t = armed(special);
    let n = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const s = scene(t, [{ x: 0, z: 1.6, weapon, f: { hp: 1e6, maxHp: 1e6 } }], { seed, self: { hp: 1e6, maxHp: 1e6, special: { name: special, until: 1e6, weapon: 'Longsword' } } });
      const run = runControllers(t, s, [swinging, createAiController(t, { ...aiDifficulty(t, 'Expert'), specialRate: 0, whirlwindRate: 0, throwRate: 0, specialRead: 1, ...extra })], 600);
      n += run.states.slice(40).filter((st, k, all) => guards(st) && k > 0 && guards(all[k - 1]!)).length;
    }
    return n;
  };

  it('never Blocks a blade that Hellfire is on, not by mistake either, nor with a shield', () => {
    expect(blocking('Hellfire', { specialRead: 0 })).toBeGreaterThan(100);
    expect(blocking('Hellfire', {})).toBe(0);
    expect(blocking('Hellfire', { mistakeRate: 1 })).toBe(0);
    expect(blocking('Hellfire', {}, 'Sword and Shield')).toBe(0);
  });

  it('begins no blow at an Aegis it has read, of any kind', () => {
    for (const extra of [{}, { aggression: 1, pressure: 1, jumpAttackRate: 1, cartwheelAttackRate: 1, punish: 1 }]) {
      const t = armed('Aegis');
      for (let seed = 1; seed <= 6; seed++) {
        const s = scene(t, [{ x: 0, z: 1.6, f: { hp: 1e6, maxHp: 1e6 } }], { seed, self: { hp: 1e6, maxHp: 1e6, special: { name: 'Aegis', until: 1e6, weapon: 'Longsword' } } });
        const ai = createAiController(t, { ...aiDifficulty(t, 'Expert'), specialRate: 0, whirlwindRate: 0, specialRead: 1, ...extra });
        const run = runControllers(t, s, [idle, ai], 600);
        expect(run.events.filter((e) => e.type === 'AttackPhase' && e.fighter === 1 && e.phase === 'Release' && e.tick > 60), `seed ${seed}`).toEqual([]);
      }
    }
  });

  it('catches on to a running effect it missed at first, as it goes on; one that reads none never does', () => {
    for (const special of ['Aegis', 'Hellfire']) {
      const t = armed(special);
      const later = (read: number) => {
        let [missed, caught] = [0, 0];
        for (let seed = 1; seed <= 16; seed++) {
          const ai = createAiController(t, { ...aiDifficulty(t, 'Skilled'), specialRate: 0, specialRead: read });
          let s = scene(t, [{ x: 0, z: 1.6, f: { hp: 1e6, maxHp: 1e6 } }], { seed, self: { hp: 1e6, maxHp: 1e6, special: { name: special, until: 1e6, weapon: 'Longsword' } } });
          let first: boolean | undefined;
          for (let k = 0; k < 480; k++) {
            s = step(s, [swinging.intent(s, 0), ai.intent(s, 1)], t);
            first ??= (ai.save() as AiMemory).specialReads?.[0]?.read;
          }
          if (first === true) continue;
          missed++;
          if ((ai.save() as AiMemory).specialReads?.[0]?.read) caught++;
        }
        return { missed, caught };
      };
      const some = later(0.4);
      expect(some.missed, special).toBeGreaterThan(3);
      expect(some.caught / some.missed, special).toBeGreaterThan(0.8);
      expect(later(0).caught, special).toBe(0);
    }
  });

  it('takes cover from a Flurry too quick for it to see coming, and is hurt less for it', () => {
    const t = tuning;
    const lost = (read: number) => {
      let [hp, covered] = [0, 0];
      for (let seed = 1; seed <= 8; seed++) {
        const s = scene(t, [{ x: 0, z: 1.8, f: { hp: 1e6, maxHp: 1e6 } }], { seed, weapon: 'Twin Swords', self: { hp: 1e6, maxHp: 1e6, special: { name: 'Flurry', until: 600, weapon: 'Twin Swords' } } });
        const chaser = createAiController(t, { ...aiDifficulty(t, 'Expert'), specialRate: 0, specialRead: 0, whirlwindRate: 0, throwRate: 0, caution: 0, pressure: 1 });
        const run = runControllers(t, s, [chaser, createAiController(t, { ...aiDifficulty(t, 'Skilled'), specialRate: 0, specialRead: read, throwRate: 0 })], 600);
        hp += 1e6 - run.states.at(-1)!.fighters[1]!.hp;
        covered += run.states.filter((st) => guards(st) && st.fighters[1]!.crouch > 0.5).length;
      }
      return { hp, covered };
    };
    const [blind, reads] = [lost(0), lost(1)];
    expect(reads.covered).toBeGreaterThan(blind.covered);
    expect(reads.hp).toBeLessThan(blind.hp * 0.9);
  });

  it('keeps off a Flurry and a Life Link while they last', () => {
    for (const special of ['Flurry', 'Life Link']) {
      const [blind, reads] = [against(special, 0), against(special, 1)];
      expect(reads.near, special).toBeLessThan(blind.near);
      expect(swings(reads.events), special).toBeLessThan(swings(blind.events));
    }
  });

  it('never strikes at one that is held, and goes for its Holder', () => {
    const t = armed('Suplex');
    // Fighter 0 holds Fighter 1, the friend of the AI (Fighter 2).
    const s = scene(t, [{ x: 0, z: 1.1 }, { x: 4, z: 0 }], { self: { hp: 1e6, maxHp: 1e6 } });
    const run = runControllers(t, s, [uses(20), idle, createAiController(t, { ...aiDifficulty(t, 'Expert'), specialRate: 0, specialRead: 1, mistakeRate: 0 })], 260);
    const grab = run.events.find((e) => e.type === 'Grab')!;
    expect(grab).toBeDefined();
    expect(run.events.some((e) => e.type === 'Hit' && e.attacker === 2 && e.defender === 0 && e.tick > grab.tick)).toBe(true);
    // Held by its own side, there is nobody left to fight: it lets its friend's victim be.
    const mine = scene(t, [{ x: 0, z: 1.1 }, { x: 4, z: 0, team: 0 }], {});
    const ai = createAiController(t, { ...aiDifficulty(t, 'Expert'), specialRate: 0, throwRate: 0 });
    let st = mine;
    let pressed = 0;
    for (let k = 0; k < 150; k++) {
      const intent = ai.intent(st, 2);
      const held = st.fighters[1]!.action;
      if (held.kind === 'Hold' && held.role === 'Held' && k > 90 && intent.attack) pressed++;
      st = step(st, [uses(20).intent(st, 0), IDLE_INTENT, intent], t);
    }
    expect(pressed).toBe(0);
  });
});

describe('the wave (Stage 6)', () => {
  const t = armed('Crescent Wave');
  type Sent = Extract<SimEvent, { type: 'WaveSent' }> & { tick: number };
  /** What an AI with one does over ten seconds against `others`, doing what `foe` does: its waves, over some seeds. */
  const sends = (others: readonly Spot[], foe: Controller = idle, ticks = 600, extra: Partial<AiDifficulty> = {}): Sent[] =>
    [1, 2, 3, 4].flatMap((seed) => runControllers(t, scene(t, others.map((o) => ({ ...o, f: { hp: 1e6, maxHp: 1e6, ...o.f } })), { seed }), [createAiController(t, calm(extra)), ...others.map(() => foe)], ticks).events.filter((e): e is Sent => e.type === 'WaveSent' && e.fighter === 0));

  it('is sent at several in a line and at one who flees out of its reach, now high, now low; never at one too far off', () => {
    const line = sends([{ x: 0.3, z: 4 }, { x: -0.3, z: 5.5 }]);
    expect(line.length).toBeGreaterThan(4);
    expect(new Set(line.map((e) => e.low)).size).toBe(2);
    const flees: Controller = { intent: (s, i) => ({ ...uses(1e9, 0).intent(s, i), move: { x: 0, z: -0.7 } }) };
    expect(sends([{ x: 0, z: 3 }], flees, 200).length).toBeGreaterThan(1);
    expect(sends([{ x: 0, z: 40 }], idle, 120)).toEqual([]);
  });

  it('is sent from afar at a lone enemy, and finds one that stands or walks across', () => {
    for (const foe of [idle, always({ move: { x: 0.4, z: 0 } })]) {
      let [sent, hit] = [0, 0];
      for (let seed = 1; seed <= 8; seed++) {
        const run = runControllers(t, scene(t, [{ x: 0, z: 14, f: { hp: 1e6, maxHp: 1e6 } }], { seed }), [createAiController(t, calm()), foe], 330);
        const first = run.events.find((e) => e.type === 'WaveSent') as Sent | undefined;
        if (!first) continue;
        const [a, b] = run.states[first.tick]!.fighters;
        if (Math.hypot(a!.position.x - b!.position.x, a!.position.z - b!.position.z) < 7) continue;
        sent++;
        if (run.events.some((e) => e.type === 'DaggerHit')) hit++;
      }
      expect(sent).toBeGreaterThan(4);
      expect(hit).toBeGreaterThan(sent / 2);
    }
  });

  it('goes low under a crouch, and at one too short for a high one to meet', () => {
    for (const [others, foe] of [[[{ x: 0.3, z: 4 }, { x: -0.3, z: 5.5 }], always({ crouch: true })], [[{ x: 0.3, z: 4, f: { size: { height: 0.7, thick: 0.8 } } }, { x: -0.3, z: 5.5, f: { size: { height: 0.7, thick: 0.8 } } }], idle]] as const) {
      // (Once it has seen them crouched, and before it stands near enough to swing its blade at them as well.)
      const waves = sends(others, foe, 260).filter((e) => e.tick > 60);
      expect(waves.length).toBeGreaterThan(2);
      expect(waves.every((e) => e.low)).toBe(true);
    }
  });

  it('is not sent at a shield held up to it', () => {
    const shield = { weapon: 'Sword and Shield' };
    expect(sends([{ x: 0.3, z: 4, ...shield }, { x: -0.3, z: 5.5, ...shield }], uses(1e9, 0, 1e9, () => ({ block: true, direction: 'Overhead' }))).filter((e) => e.tick > 60)).toEqual([]);
  });

  /** Fighter 0 sends a wave, low or not, at the AI (Fighter 1) `dist` m off, over some seeds: how often it is cut, and what the AI did about it. */
  const met = (read: number, low: boolean, dist: number, opts: { weapon?: string; walled?: boolean; tier?: AiDifficulty } = {}) => {
    const sender: Controller = { intent: (s, i) => ({ ...uses(1e9, 0).intent(s, i), ...(low && s.tick > 40 && s.tick < 130 && { crouch: true }), ...(s.tick >= 20 && s.tick < 82 && { special: true }) }) };
    let sent = 0;
    let [cut, ducked, jumped, aside, blocked] = [0, 0, 0, 0, 0];
    for (let seed = 1; seed <= 16; seed++) {
      const s = scene(t, [{ x: 0, z: dist, ...(opts.weapon && { weapon: opts.weapon }) }], { seed, ...(opts.walled && { arena: 'lane' }) });
      const run = runControllers(t, s, [sender, createAiController(t, { ...(opts.tier ?? calm()), specialRate: 0, specialRead: read })], 170);
      // (An Expert left to itself may strike first.)
      if (!run.events.some((e) => e.type === 'WaveSent' && e.low === low)) continue;
      sent++;
      if (run.events.some((e) => e.type === 'DaggerHit')) cut++;
      if (run.events.some((e) => e.type === 'DaggerBlocked')) blocked++;
      const after = run.states.slice(80);
      if (after.some((st) => st.fighters[1]!.crouch > 0.8)) ducked++;
      if (after.some((st) => st.fighters[1]!.air)) jumped++;
      if (after.some((st) => Math.abs(st.fighters[1]!.position.x) > 1.2)) aside++;
    }
    return { sent, cut, ducked, jumped, aside, blocked };
  };

  it('is stepped out of the way of, or Ducked high and Jumped low where there is no room to', () => {
    for (const low of [false, true]) {
      // (From near enough for a blade to reach, the blade is what it answers.)
      expect(met(0, low, 6).cut, `blind, ${low}`).toBeGreaterThan(9);
      const open = met(1, low, 6);
      expect(open.cut, `open, ${low}`).toBeLessThan(5);
      const lane = met(1, low, 6, { walled: true });
      expect(lane.cut, `lane, ${low}`).toBeLessThan(5);
      expect(low ? lane.jumped : lane.ducked).toBeGreaterThan(8);
      expect(low ? lane.ducked : lane.jumped).toBe(0);
    }
  });

  it('is Blocked by a shield, high or low', () => {
    for (const low of [false, true]) {
      const lane = met(1, low, 6, { walled: true, weapon: 'Sword and Shield' });
      expect(lane.blocked).toBeGreaterThan(12);
      expect(lane.cut).toBeLessThan(3);
    }
  });

  it('and by a slower one too, that has no time to wait for it to leave', () => {
    const tier = { ...aiDifficulty(tuning, 'Skilled'), throwRate: 0 };
    expect(met(1, false, 6, { tier }).cut).toBeLessThan(5);
    // (A low one it can only Jump, once it sees it fly: from 6 m that is often too late.)
    expect(met(1, true, 9, { tier }).cut).toBeLessThan(5);
  });

  it('but still catches an Expert now and then', () => {
    const tier = { ...aiDifficulty(tuning, 'Expert'), throwRate: 0 };
    const all = [false, true].map((low) => met(tier.specialRead!, low, 6, { tier }));
    const [sent, cut] = [all.reduce((n, r) => n + r.sent, 0), all.reduce((n, r) => n + r.cut, 0)];
    expect(cut).toBeGreaterThan(0);
    expect(cut).toBeLessThan(sent * 0.8);
  });
});

/** Every level, against and with every Special: it uses it or not as its level says, and is never stuck. */
describe('each AI level and each Special', { timeout: 120_000 }, () => {
  it.each(SPECIALS.flatMap((special) => (['Beginner', 'Skilled', 'Expert'] as const).map((level) => [special, level] as const)))('fights on with %s in hand and against it (%s)', (special, level) => {
    const t = armed(special, true);
    // What is wrong with the fights of `seed`, if anything. A Fighter outfought all along may never swing (about one fight in ten against an Aegis pressed
    // every four seconds), so only a level that fails at every seed is stuck.
    const wrong = (seed: number): string | undefined => {
      const from = scene(t, [{ x: 0, z: 3, f: { hp: 5000, maxHp: 5000 } }], { self: { hp: 5000, maxHp: 5000 }, seed });
      const ais = () => [0, 1].map(() => createAiController(t, level));
      const alone = runControllers(t, from, ais(), 2400);
      // The same two, the first a Player's hand on its Special every four seconds.
      const [first, second] = ais();
      const pressed: Controller = { intent: (s, i) => ({ ...first!.intent(s, i), ...(s.tick % 240 < 40 && { special: true, attack: false, block: false }) }) };
      const run = runControllers(t, from, [pressed, second!], 2400);
      for (const r of [alone, run])
        for (const i of [0, 1]) {
          if (!r.events.some((e) => e.type === 'AttackPhase' && e.fighter === i && e.phase === 'Release')) return `seed ${seed}: Fighter ${i} never swings`;
          for (const k of [300, 1500]) if (new Set(r.states.slice(k, k + 800).map((s) => s.fighters[i]!.action.kind)).size <= 2) return `seed ${seed}: Fighter ${i} does the same all along from ${k}`;
        }
      return undefined;
    };
    const failures: string[] = [];
    for (const seed of [7, 8, 9]) {
      const why = wrong(seed);
      if (!why) return;
      failures.push(why);
    }
    expect(failures).toEqual([]);
  });

  it('a Showoff shows off whichever it has, at every level', () => {
    for (const special of ['Flurry', 'Earthshaker', 'Suplex', 'Hellfire'])
      for (const level of ['Beginner', 'Expert']) {
        const t = armed(special, true);
        let used = 0;
        for (let seed = 1; seed <= 3; seed++) used += began(runControllers(t, scene(t, [{ x: 0, z: 3, f: { hp: 1e6, maxHp: 1e6 } }], { self: { hp: 1e6, maxHp: 1e6 }, seed }), [createAiController(t, level, aiStyle(t, 'Showoff')), createAiController(t, 'Beginner')], 3600).events) ? 1 : 0;
        expect(used, `${special}, ${level}`).toBeGreaterThan(0);
      }
  });
});

describe('long AI Matches, every Weapon mixed', { timeout: 300_000 }, () => {
  it('Teams: Specials get used, rests are kept, nobody gets stuck, and every memory is one the validator takes', () => {
    const weapons = Object.keys(tuning.weapons);
    const used = new Set<string>();
    for (const [seed, arena] of [[1, 'library'], [2, 'chamber'], [3, 'gen:greybox:5'], [4, 'ship']] as const) {
      const teams = Array.from({ length: 6 }, (_, i) => i % 2);
      const picks = teams.map((_, i) => weapons[(i + seed * 2) % weapons.length]!);
      const ais = teams.map((_, i) => createAiController(tuning, i % 3 === 0 ? 'Skilled' : 'Expert'));
      const { matches } = runMatch(tuning, createMatch(tuning, { bestOf: 5, seed, arena, teams, weapons: picks }), ais, 6000);
      const last = teams.map(() => -1);
      let still = teams.map(() => 0);
      for (let k = 1; k < matches.length; k++) {
        const { duel } = matches[k]!;
        if (duel.tick < matches[k - 1]!.duel.tick) last.fill(-1);
        for (const e of duel.events) {
          if (!((e.type === 'Effect' && e.on) || (e.type === 'Primed' && e.on) || ((e.type === 'CastPhase' || e.type === 'HoldPhase') && e.phase === 'Wind-up') || (e.type === 'WhirlwindPhase' && e.phase === 'Spin'))) continue;
          const f = duel.fighters[e.fighter]!;
          const name = 'name' in e ? e.name : tuning.weapons[f.weapon]!.special!;
          used.add(name);
          const rest = secondsToTicks(tuning.specials.specials[name]!.aiRestSeconds);
          expect(duel.tick - Math.max(0, last[e.fighter]!), `${name} by Fighter ${e.fighter} in ${arena}`).toBeGreaterThanOrEqual(last[e.fighter]! < 0 ? rest / 2 - 1 : rest);
          last[e.fighter] = duel.tick;
        }
        // Stuck: a living Fighter that neither moves nor changes what it does while an enemy stands.
        still = still.map((n, i) => {
          const [now, was] = [duel.fighters[i]!, matches[k - 1]!.duel.fighters[i]!];
          return !inDuel(now) || duel.duel.status !== 'Fighting' || now.action.kind !== was.action.kind || now.position.x !== was.position.x || now.position.z !== was.position.z || now.motion.tick !== was.motion.tick ? 0 : n + 1;
        });
        expect(Math.max(...still), `someone stuck in ${arena} at ${k}`).toBeLessThan(600);
      }
      for (const ai of ais) expect(isAiMemory(JSON.parse(JSON.stringify(ai.save())))).toBe(true);
    }
    expect(used.size).toBeGreaterThan(5);
  });

  it('restored mid-fight from its saved memory, it goes on exactly as it would have', () => {
    const t = tuning;
    const start = createMatch(t, { bestOf: 1, seed: 5, teams: [0, 1, 0, 1], weapons: ['Twin Swords', 'Halberd', 'Sledge Hammer', 'Sword and Shield'] }).duel;
    const from = { ...start, fighters: start.fighters.map((f) => ({ ...f, hp: 1e4, maxHp: 1e4 })) };
    const ais = from.fighters.map(() => createAiController(t, 'Expert'));
    let s: SimState = from;
    let seen = false;
    for (let k = 0; k < 1500; k++) {
      s = step(s, ais.map((ai, i) => ai.intent(s, i)), t);
      const memories = ais.map((ai) => ai.save() as AiMemory);
      if (!memories.some((m) => m.specialReads?.some((r) => r.read)) || k < 400) continue;
      seen = true;
      const again = memories.map((m) => {
        const ai = createAiController(t, 'Expert');
        ai.load(JSON.parse(JSON.stringify(m)));
        return ai;
      });
      const [a, b] = [ais, again].map((set) => runControllers(t, s, set, 300).states.map((x) => hashValue(x)));
      expect(b).toEqual(a);
      break;
    }
    expect(seen).toBe(true);
  });
});

describe('the Flèche (docs/plans/rapier.md)', () => {
  const t = armed('Fleche');

  it('is let go at several in a line, or at one in a Block, never at one out of its reach', () => {
    expect(usesIt('Fleche', [{ x: 0, z: 2.5 }, { x: 0.1, z: 4 }], idle, { ticks: 60 })).toBe(true);
    expect(usesIt('Fleche', [{ x: 0, z: 2.5 }], blocks)).toBe(true);
    expect(usesIt('Fleche', [{ x: 0, z: 10 }], blocks, { ticks: 40 })).toBe(false);
  });

  it('is never let go toward Lava', () => {
    // From 2.5 m off the shore, 5 m of dash would end in it.
    const blocker = (x: number, z: number) => runControllers(t, scene(t, [{ x, z }], { arena: 'shore' }), [createAiController(t, calm()), blocks], 40);
    expect(began(blocker(2, 0).events)).toBeUndefined();
    expect(began(blocker(-2, 0).events)).toBeDefined();
  });

  /** How many of 20 Flèches from `far` m off run through an AI of `skill`, and how many it Cartwheeled for. */
  const met = (skill: AiDifficulty, far: number, arena = 'flat', more?: Parameters<typeof uses>[3]) => {
    let [struck, wheels] = [0, 0];
    for (let seed = 1; seed <= 20; seed++) {
      const run = runControllers(t, scene(t, [{ x: 0, z: far }], { arena, seed }), [createAiController(t, skill), uses(10, 0, 1e9, more)], 120);
      if (run.events.some((e) => e.type === 'Hit' && e.dash)) struck++;
      if (run.states.some((s) => s.fighters[0]!.air?.wheel !== undefined)) wheels++;
    }
    return { struck, wheels };
  };

  // Up close there is hardly the time: it still catches one now and then.
  it.each([[2.5, 10], [3.5, 6], [5, 6]])('is Cartwheeled off the line of, from %s m off, by one that reads it', (far, most) => {
    const read = met(calm({ cartwheelRate: 1, specialRate: 0 }), far);
    expect(read.wheels).toBeGreaterThanOrEqual(15);
    expect(read.struck).toBeLessThanOrEqual(most);
    const blind = met(calm({ cartwheelRate: 1, specialRate: 0, specialRead: 0 }), far);
    expect(blind).toEqual({ struck: 20, wheels: 0 });
  });

  it('is not Cartwheeled for where there is no room', () => {
    expect(met(calm({ cartwheelRate: 1, specialRate: 0 }), 3.5, 'lane').wheels).toBe(0);
  });
});

describe("the Rapier's lunge (docs/plans/rapier.md)", () => {
  it('is never thrust toward Lava, but the high thrust is; away from it, it lunges', () => {
    /** The Directions it Attacked in from 1 m off the Lava on the east, at one on that side (`x` > 0) or inboard, and whether it died. */
    const fights = (x: number) => {
      const released = new Set<string>();
      let fell = false;
      for (let seed = 1; seed <= 6; seed++) {
        const start = scene(tuning, [{ x, z: 0, f: { hp: 1e6, maxHp: 1e6 } }], { arena: 'shore', weapon: 'Rapier', seed });
        const moved = { ...start, fighters: start.fighters.map((f) => ({ ...f, position: { x: f.position.x + 1.4, z: f.position.z } })) };
        const run = runControllers(tuning, moved, [createAiController(tuning, calm({ aggression: 1, specialRate: 0 })), idle], 400);
        for (const e of run.events) if (e.type === 'AttackPhase' && e.fighter === 0 && e.phase === 'Release') released.add(e.direction);
        fell ||= run.final.fighters[0]!.hp <= 0;
      }
      return { released, fell };
    };
    expect(fights(1.5)).toEqual({ released: new Set(['Overhead']), fell: false });
    expect(fights(-1.5)).toEqual({ released: new Set(['Overhead', 'Thrust']), fell: false });
  });

  /** Each Attack it Releases at one standing still `z` m off within `ticks`: its Direction, and how far off it was then. */
  const strikes = (z: number, ticks: number, foe: Controller = idle) => {
    const out: { direction: string; far: number }[] = [];
    for (let seed = 1; seed <= 20; seed++) {
      const start = scene(tuning, [{ x: 0, z, f: { hp: 1e6, maxHp: 1e6 } }], { weapon: 'Rapier', seed });
      const run = runControllers(tuning, start, [createAiController(tuning, calm({ aggression: 1, specialRate: 0 })), foe], ticks);
      const e = run.events.find((o) => o.type === 'AttackPhase' && o.fighter === 0 && o.phase === 'Release');
      if (e?.type !== 'AttackPhase') continue;
      const [a, b] = run.states.find((o) => o.tick === e.tick)!.fighters;
      out.push({ direction: e.direction, far: Math.hypot(a!.position.x - b!.position.x, a!.position.z - b!.position.z) });
    }
    return out;
  };

  it('covers the ground itself: from beyond a poke it lunges from there, rather than walk in first', () => {
    const from = strikes(2.4, 40);
    expect(from).toHaveLength(20);
    expect(new Set(from.map((s) => s.direction))).toEqual(new Set(['Thrust']));
    for (const { far } of from) expect(far).toBeGreaterThan(2);
  });

  it('is not thrust from out there into a Block held against it: it comes in for the high thrust', () => {
    const from = strikes(4, 150, always({ block: true, direction: 'Thrust' }));
    expect(from.length).toBeGreaterThan(0);
    expect(new Set(from.map((s) => s.direction))).toEqual(new Set(['Overhead']));
    for (const { far } of from) expect(far).toBeLessThan(2);
  });

  it('in close is the rarer of the two thrusts', () => {
    const from = strikes(1.2, 40);
    const low = from.filter((s) => s.direction === 'Thrust').length;
    expect(low).toBeGreaterThan(0);
    expect(low).toBeLessThan(from.length / 2);
  });
});
