import { describe, expect, it } from 'vitest';
import { loadTuningData, parseArena, type AiDifficulty } from '../tuning';
import { swordWhirls } from '../sim/whirlwindWeapons.testdata';
import { createInitialState, hold, wait, withThrowable, type Intent, type SimEvent, type SimState } from '../sim';
import { aiDifficulty, createAiController, runControllers, scriptedController, type Controller } from './index';

/** The AI with a Throwing Spear and a Fuma Shuriken (docs/plans/throwables.md, Stage 4): throwing each by its rules, and dodging each. */

const repo = swordWhirls(loadTuningData());
const SPEAR = 'Throwing Spear';
const FUMA = 'Fuma Shuriken';
const SHIELD = 'Sword and Shield';
const CANNON = 'Fireworks Cannon';

/** `tier` with everything that could distract it from throwing or dodging off. */
const calm = (tier: string, extra: Partial<AiDifficulty> = {}): AiDifficulty => ({
  ...aiDifficulty(repo, tier),
  aggression: 0,
  kickRate: 0,
  throwRate: 0,
  kite: 0,
  rhythm: 0,
  reactionJitter: 0,
  humanMistakes: 0,
  idleLife: 0,
  jumpStep: 0,
  whirlwindRate: 0,
  ...extra,
});
/** An Expert that throws at once at anyone in range, walking or not. */
const thrower = (extra: Partial<AiDifficulty> = {}) => calm('Expert', { throwRate: 1, throwStanding: 1, ...extra });

type Run = ReturnType<typeof runControllers>;
const ofType = <T extends SimEvent['type']>(run: Run, type: T) => run.events.filter((e): e is Extract<SimEvent, { type: T }> & { tick: number } => e.type === type);

/** Records every Intent `c` sends for its own Fighter, and those sent while a Throw was under way (an enemy in a Throw, or a Throwable still coming at it). */
function recorded(c: Controller): { c: Controller; intents: Intent[]; throwing: Intent[] } {
  const intents: Intent[] = [];
  const throwing: Intent[] = [];
  const intent = (s: SimState, i: number) => {
    const it = c.intent(s, i);
    intents.push(it);
    const self = s.fighters[i]!.position;
    const coming = s.daggers.some((d) => (self.x - d.position.x) * d.velocity.x + (self.z - d.position.z) * d.velocity.z > 0);
    if (coming || s.fighters.some((f, j) => j !== i && f.action.kind === 'Throw')) throwing.push(it);
    return it;
  };
  return { c: { ...c, intent }, intents, throwing };
}

/**
 * Fighters at `at` (facing the first enemy), on `teams`, wielding `weapons`, carrying `kinds` (null: daggers), seed `seed`, played by
 * `controllers` for `ticks`.
 */
function duel(seed: number, at: readonly { x: number; z: number }[], teams: number[], weapons: string[], kinds: readonly (string | null)[], controllers: Controller[], ticks: number): Run {
  const placements = at.map((p, i) => {
    const foe = at.find((_, j) => teams[j] !== teams[i])!;
    return { position: p, facing: Math.atan2(foe.x - p.x, foe.z - p.z) };
  });
  const s = createInitialState(repo, seed, placements, weapons, teams);
  const armed: SimState = { ...s, fighters: s.fighters.map((f, i) => (kinds[i] ? withThrowable(f, kinds[i]!, repo) : f)) };
  return runControllers(repo, armed, controllers, ticks);
}

/** An AI thrower (Fighter 1, carrying `kind`) at `dist` from a dodger (Fighter 0, played by `dodger`), seed by seed: how many it threw and how many hit. */
function dodging(kind: string, dodger: AiDifficulty, dist: number, seeds: number, weapon = 'Arming Sword') {
  let thrown = 0;
  let hit = 0;
  let blocks = 0;
  let blocked = 0;
  for (let seed = 1; seed <= seeds; seed++) {
    const d = recorded(createAiController(repo, dodger));
    const run = duel(seed, [{ x: 0, z: 0 }, { x: 0, z: dist }], [0, 1], [weapon, 'Arming Sword'], [null, kind], [d.c, createAiController(repo, thrower())], 200);
    thrown += ofType(run, 'DaggerThrown').length;
    hit += ofType(run, 'DaggerHit').filter((e) => e.defender === 0).length;
    blocked += ofType(run, 'DaggerBlocked').filter((e) => e.defender === 0).length;
    blocks += d.throwing.filter((i) => i.block).length;
  }
  return { thrown, hit, blocks, blocked };
}

describe('AI: dodging a Throwable only a shield Blocks', () => {
  for (const kind of [SPEAR, FUMA]) {
    it(`an Expert sidesteps a ${kind} most of the time and never raises a Block at it; a Beginner less often; Dumb never`, () => {
      const expert = dodging(kind, calm('Expert'), 7, 10);
      const beginner = dodging(kind, calm('Beginner'), 7, 10);
      const dumb = dodging(kind, calm('Expert', { defendRate: 0 }), 7, 10);
      for (const r of [expert, beginner, dumb]) expect(r.thrown).toBeGreaterThanOrEqual(10);
      expect(expert.hit / expert.thrown).toBeLessThan(0.25);
      expect(beginner.hit / beginner.thrown).toBeGreaterThan(expert.hit / expert.thrown);
      expect(beginner.hit / beginner.thrown).toBeLessThan(dumb.hit / dumb.thrown);
      // Not 1: a Spear's second throw finds the Dumb still lying from the first (longer by its Hit-stop), and may fly over it.
      expect(dumb.hit / dumb.thrown).toBeGreaterThan(0.7);
      // While a throw is under way nothing else threatens it: a Block raised then would be at the Throwable, which no sword Blocks.
      expect(expert.blocks + beginner.blocks).toBe(0);
    });
  }

  it('a Throwable thrown from close is harder to dodge than one from far', () => {
    const near = dodging(SPEAR, calm('Normal'), 3, 10);
    const far = dodging(SPEAR, calm('Normal'), 10, 10);
    expect(near.hit / near.thrown).toBeGreaterThan(far.hit / far.thrown);
  });

  it('an Expert does not walk into a Spear it cannot reach the thrower before; in its reach it swings first', () => {
    // Its whole repertoire on (not `calm`), its own throwing off: at 4 m it used to walk in during the Wind-up, swing too late and be hit by most Spears.
    const fight = (dist: number) => {
      let hit = 0;
      let first = 0;
      for (let seed = 1; seed <= 10; seed++) {
        const own = createAiController(repo, { ...aiDifficulty(repo, 'Expert'), throwRate: 0, kite: 0 });
        const run = duel(seed, [{ x: 0, z: 0 }, { x: 0, z: dist }], [0, 1], ['Arming Sword', 'Arming Sword'], [null, SPEAR], [own, createAiController(repo, thrower())], 110);
        const speared = ofType(run, 'DaggerHit').find((e) => e.defender === 0);
        const struck = ofType(run, 'Hit').find((e) => e.defender === 1);
        if (speared) hit++;
        if (struck && (!speared || struck.tick < speared.tick)) first++;
      }
      return { hit, first };
    };
    expect(fight(4).hit).toBeLessThanOrEqual(2);
    expect(fight(1.5).first).toBeGreaterThanOrEqual(6);
  });

  it('with a shield it Blocks a Spear and a Fuma thrown at it, as it Blocks a dagger', () => {
    for (const kind of [SPEAR, FUMA]) {
      // A scripted thrower (an AI would not throw at a shield facing it), straight at it from 7 m.
      const d = recorded(createAiController(repo, calm('Expert')));
      const run = duel(1, [{ x: 0, z: 0 }, { x: 0, z: 7 }], [0, 1], [SHIELD, 'Arming Sword'], [null, kind], [d.c, scriptedController([...hold(1, { throw: true }), ...wait(200)])], 160);
      expect(ofType(run, 'DaggerThrown'), kind).toHaveLength(1);
      expect(ofType(run, 'DaggerBlocked').filter((e) => e.defender === 0), kind).toHaveLength(1);
      expect(ofType(run, 'DaggerHit'), kind).toHaveLength(0);
      expect(d.intents.some((i) => i.block), kind).toBe(true);
    }
  });
});

describe('AI: the Grappling Hook', () => {
  const HOOK = 'Grappling Hook';
  it('throws it at a standing target and drags it in, but not from past its rope, nor with another enemy close by', () => {
    const still = () => scriptedController(wait(1));
    const at = (spots: { x: number; z: number }[], teams: number[], ticks = 160) => {
      const out = { thrown: 0, hooked: 0 };
      for (let seed = 1; seed <= 6; seed++) {
        const run = duel(seed, spots, teams, spots.map(() => 'Arming Sword'), [HOOK, ...spots.slice(1).map(() => null)], [createAiController(repo, thrower()), ...spots.slice(1).map(still)], ticks);
        out.thrown += ofType(run, 'DaggerThrown').length;
        out.hooked += ofType(run, 'Hooked').length;
      }
      return out;
    };
    const near = at([{ x: 0, z: 0 }, { x: 0, z: 7 }], [0, 1]);
    expect(near.thrown).toBeGreaterThanOrEqual(5);
    expect(near.hooked).toBeGreaterThanOrEqual(near.thrown - 1);
    // (Only for its first moments: it may walk off from the near one after that.)
    expect(at([{ x: 0, z: 0 }, { x: 0, z: 7 }, { x: 2.5, z: 0 }], [0, 1, 1], 30).thrown).toBe(0);
  });

  it('strikes the victim lying at its feet', () => {
    let hooked = 0;
    let struck = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const own = createAiController(repo, { ...aiDifficulty(repo, 'Expert'), throwRate: 1, throwStanding: 1 });
      const run = duel(seed, [{ x: 0, z: 0 }, { x: 0, z: 7 }], [0, 1], ['Arming Sword', 'Arming Sword'], [HOOK, null], [own, scriptedController(wait(1))], 260);
      const end = ofType(run, 'HookEnd')[0];
      if (!end) continue;
      hooked++;
      if (ofType(run, 'Hit').some((e) => e.defender === 1 && e.tick > end.tick && e.tick < end.tick + repo.kick.knockdownTicks + 40)) struck++;
    }
    expect(hooked).toBeGreaterThanOrEqual(5);
    expect(struck / hooked).toBeGreaterThan(0.6);
  });

  it('an Expert is hooked less often than one that never defends', () => {
    const expert = dodging(HOOK, calm('Expert'), 7, 10);
    const dumb = dodging(HOOK, calm('Expert', { defendRate: 0 }), 7, 10);
    expect(dumb.hit / dumb.thrown).toBeGreaterThan(0.7);
    expect(expert.hit / expert.thrown).toBeLessThan(0.4);
  });

  it('from close it, or a dagger, beats the Block of one that sees it out only Reaction Time later; from further off it is Blocked', () => {
    // Thrown by a script from `dist`, at an AI that always defends and keeps its place.
    const thrown = (tier: string, kind: string | null, dist: number, humanMistakes = 1) => {
      const guard = createAiController(repo, calm(tier, { humanMistakes, mistakeRate: 0, cartwheelRate: 0, footwork: 0 }));
      const planted: Controller = { ...guard, intent: (s, i) => ({ ...guard.intent(s, i), move: { x: 0, z: 0 } }) };
      const run = duel(1, [{ x: 0, z: 0 }, { x: -0.2, z: dist }], [0, 1], [], [null, kind], [planted, scriptedController([...wait(30), ...hold(1, { throw: true }), ...wait(200)])], 160);
      return ofType(run, 'DaggerHit').length > 0 ? 'hit' : ofType(run, 'DaggerBlocked').length > 0 ? 'blocked' : 'missed';
    };
    for (const [tier, near, far] of [['Skilled', 4, 9], ['Expert', 2.5, 7]] as const) {
      for (const kind of [HOOK, null]) expect([thrown(tier, kind, near), thrown(tier, kind, far)], `${tier} ${kind}`).toEqual(['hit', 'blocked']);
    }
    // Without the human feel (Easy, Normal and Hard) it raises a fresh Block at once.
    for (const kind of [HOOK, null]) expect(thrown('Hard', kind, 4, 0), `Hard ${kind}`).toBe('blocked');
  });
});

describe('AI: Cartwheeling off the path of a throw', () => {
  /** `dodger` (Fighter 0) against an AI throwing `kind` from 7 m: throws, hits, and Cartwheels started. */
  const wheeling = (kind: string | null, dodger: AiDifficulty, seeds = 10, others: readonly { x: number; z: number }[] = []) => {
    const out = { thrown: 0, hit: 0, wheels: 0 };
    for (let seed = 1; seed <= seeds; seed++) {
      const d = recorded(createAiController(repo, dodger));
      const at = [{ x: 0, z: 0 }, { x: 0, z: 7 }, ...others];
      const run = duel(seed, at, [0, 1, ...others.map(() => 0)], [], [null, kind, ...others.map(() => null)], [d.c, createAiController(repo, thrower()), ...others.map(() => scriptedController(wait(1)))], 160);
      out.thrown += ofType(run, 'DaggerThrown').length;
      out.hit += ofType(run, 'DaggerHit').filter((e) => e.defender === 0).length;
      out.wheels += d.intents.filter((i) => i.cartwheel).length;
    }
    return out;
  };

  it('set to, it Cartwheels once per throw and most miss it, whatever is thrown', () => {
    for (const kind of [null, SPEAR, FUMA]) {
      const r = wheeling(kind, calm('Expert', { cartwheelRate: 1, mistakeRate: 0 }));
      expect(r.thrown, String(kind)).toBeGreaterThanOrEqual(10);
      expect(r.wheels, String(kind)).toBeGreaterThanOrEqual(r.thrown * 0.8);
      expect(r.wheels, String(kind)).toBeLessThanOrEqual(r.thrown);
      expect(r.hit / r.thrown, String(kind)).toBeLessThan(0.25);
    }
  });

  it('not from too near the thrower: it Blocks a dagger from there', () => {
    let hit = 0;
    for (let seed = 1; seed <= 5; seed++) {
      const d = recorded(createAiController(repo, calm('Expert', { cartwheelRate: 1, mistakeRate: 0, footwork: 0 })));
      const run = duel(seed, [{ x: 0, z: 0 }, { x: 0, z: 2.5 }], [0, 1], [], [], [d.c, createAiController(repo, thrower())], 110);
      expect(ofType(run, 'DaggerThrown')).toHaveLength(1);
      expect(d.intents.some((i) => i.cartwheel)).toBe(false);
      hit += ofType(run, 'DaggerHit').length;
    }
    expect(hit).toBe(0);
  });

  it('sparingly: an Expert at some throws, a Beginner at none', () => {
    const expert = wheeling(null, calm('Expert'), 30);
    expect(expert.wheels).toBeGreaterThan(0);
    expect(expert.wheels / expert.thrown).toBeLessThan(0.5);
    expect(wheeling(null, calm('Beginner'), 30).wheels).toBe(0);
  });

  it('never into somebody standing to either side of it: it Blocks instead', () => {
    const r = wheeling(null, calm('Expert', { cartwheelRate: 1, mistakeRate: 0, footwork: 0 }), 5, [{ x: 1.5, z: 0 }, { x: -1.5, z: 0 }]);
    expect(r.wheels).toBe(0);
    expect(r.hit).toBe(0);
  });
});

describe('AI: throwing a Spear and a Fuma', () => {
  const still = () => scriptedController(wait(1));

  it('it hits a target standing still with each, from 4 to 10 m', () => {
    for (const kind of [SPEAR, FUMA]) {
      for (const dist of [4, 7, 10]) {
        const run = duel(1, [{ x: 0, z: 0 }, { x: 0.5, z: dist }], [0, 1], [], [kind, null], [createAiController(repo, thrower()), still()], 200);
        const first = ofType(run, 'DaggerThrown')[0];
        expect(first, `${kind} at ${dist} m`).toBeDefined();
        expect(ofType(run, 'DaggerHit').some((e) => e.defender === 1 && e.kind === kind), `${kind} at ${dist} m`).toBe(true);
      }
    }
  });

  it('a Spear it throws at a target standing still without `throwStanding`; daggers it does not', () => {
    const standing = calm('Expert', { throwRate: 0.2, throwStanding: 0 });
    const throws = (kind: string | null) => ofType(duel(1, [{ x: 0, z: 0 }, { x: 0, z: 7 }], [0, 1], [], [kind, null], [createAiController(repo, standing), still()], 150), 'DaggerThrown').length;
    expect(throws(SPEAR)).toBeGreaterThan(0);
    expect(throws(null)).toBe(0);
  });

  it('never a Spear or a Fuma at a shield facing it; at a shield turned away, yes', () => {
    for (const kind of [SPEAR, FUMA]) {
      const facing = duel(1, [{ x: 0, z: 0 }, { x: 0, z: 7 }], [0, 1], ['Arming Sword', SHIELD], [kind, null], [createAiController(repo, thrower()), still()], 150);
      expect(ofType(facing, 'DaggerThrown'), kind).toHaveLength(0);
      const s = createInitialState(repo, 1, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: 7 }, facing: 0 }], ['Arming Sword', SHIELD], [0, 1]);
      const away = runControllers(repo, { ...s, fighters: s.fighters.map((f, i) => (i === 0 ? withThrowable(f, kind, repo) : f)) }, [createAiController(repo, thrower()), still()], 150);
      expect(ofType(away, 'DaggerThrown').length, kind).toBeGreaterThan(0);
    }
  });

  it('a Fuma never down a line an ally stands on, before or past its target; with the ally off the line, yes', () => {
    for (const ally of [{ x: 0, z: 3.5 }, { x: 0.3, z: 10 }]) {
      const run = duel(1, [{ x: 0, z: 0 }, { x: 0, z: 7 }, ally], [0, 1, 0], [], [FUMA, null, null], [createAiController(repo, thrower()), still(), still()], 150);
      expect(ofType(run, 'DaggerThrown'), JSON.stringify(ally)).toHaveLength(0);
    }
    const aside = duel(1, [{ x: 0, z: 0 }, { x: 0, z: 7 }, { x: 3, z: 4 }], [0, 1, 0], [], [FUMA, null, null], [createAiController(repo, thrower()), still(), still()], 150);
    expect(ofType(aside, 'DaggerThrown')).toHaveLength(1);
    expect(ofType(aside, 'DaggerHit').filter((e) => e.defender === 2)).toHaveLength(0);
    // A Spear passes through allies: an ally behind the target does not stop it.
    const spear = duel(1, [{ x: 0, z: 0 }, { x: 0, z: 7 }, { x: 0.3, z: 10 }], [0, 1, 0], [], [SPEAR, null, null], [createAiController(repo, thrower()), still(), still()], 150);
    expect(ofType(spear, 'DaggerThrown').length).toBeGreaterThan(0);
  });

  it('two Fuma-carriers a side, fighting it out, never wound an ally', () => {
    let thrown = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const at = [{ x: -1.5, z: 0 }, { x: 1.5, z: 0 }, { x: -1.5, z: 9 }, { x: 1.5, z: 9 }];
      const play = () => createAiController(repo, calm('Expert', { throwRate: 0.05, throwStanding: 1, teamwork: 1, aggression: 0.5 }));
      const run = duel(seed, at, [0, 0, 1, 1], [], [FUMA, FUMA, FUMA, FUMA], [play(), play(), play(), play()], 600);
      thrown += ofType(run, 'DaggerThrown').length;
      const team = (i: number) => (i < 2 ? 0 : 1);
      expect(ofType(run, 'DaggerHit').filter((e) => team(e.defender) === team(e.thrower)), `seed ${seed}`).toHaveLength(0);
    }
    expect(thrown).toBeGreaterThan(0);
  });

  it('with the NoThrow Quirk (or its old name, NoDaggers) it throws no Throwable of any kind', () => {
    for (const quirk of ['NoThrow', 'NoDaggers']) {
      for (const kind of [SPEAR, FUMA, null]) {
        const ai = createAiController(repo, thrower(), undefined, { quirks: [quirk] });
        const run = duel(1, [{ x: 0, z: 0 }, { x: 0, z: 7 }], [0, 1], [], [kind, null], [ai, still()], 150);
        expect(ofType(run, 'DaggerThrown'), `${quirk} ${kind}`).toHaveLength(0);
      }
    }
  });
});

describe('AI: the Fireworks Cannon', () => {
  const still = () => scriptedController(wait(1));
  /** What an eager thrower with a cannon at the origin does in `ticks` with `others` standing about. */
  const shots = (at: { x: number; z: number }[], teams: number[], weapons: string[] = []) => {
    let thrown = 0;
    let struck = 0;
    const caught = new Set<number>();
    for (let seed = 1; seed <= 5; seed++) {
      const run = duel(seed, [{ x: 0, z: 0 }, ...at], [0, ...teams], ['Arming Sword', ...at.map((_, i) => weapons[i] ?? 'Arming Sword')], [CANNON, ...at.map(() => null)], [createAiController(repo, thrower({ defendRate: 0 })), ...at.map(still)], 150);
      thrown += ofType(run, 'DaggerThrown').length;
      struck += ofType(run, 'DaggerHit').filter((e) => e.defender === 1).length;
      for (const e of ofType(run, 'DaggerHit')) caught.add(e.defender);
    }
    return { thrown, struck, caught: [...caught].sort() };
  };

  it('fires at a target far enough off, a shield facing it too, and hits it', () => {
    const { thrown, struck } = shots([{ x: 0, z: 9 }], [1]);
    expect(thrown).toBe(5);
    expect(struck).toBeGreaterThanOrEqual(4);
    expect(shots([{ x: 0, z: 9 }], [1], [SHIELD]).thrown).toBe(5);
  });

  it('never from so near that it might catch itself', () => {
    expect(shots([{ x: 0, z: 5 }], [1]).thrown).toBe(0);
  });

  it('never with a drop behind it that the kickback would throw it off', () => {
    /** How many of 3 it fires at a target 9 m off, standing `room` m from the edge behind it. */
    const fired = (room: number) => {
      const floor = parseArena({ name: 'edge', spawns: [], walls: [], walk: [{ id: 'WALK_floor', points: [[-20, 0, -room], [20, 0, -room], [20, 0, 20], [-20, 0, 20]] }] }, 'edge');
      const t = { ...repo, arenas: { ...repo.arenas, edge: floor } };
      let n = 0;
      for (let seed = 1; seed <= 3; seed++) {
        const s = createInitialState(t, seed, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: 9 }, facing: Math.PI }], ['Arming Sword', 'Arming Sword'], [0, 1], 'edge');
        const armed = { ...s, fighters: s.fighters.map((f, i) => (i === 0 ? withThrowable(f, CANNON, t) : f)) };
        // (Its first Ticks only: it walks on, away from the edge.)
        n += runControllers(t, armed, [createAiController(t, thrower({ defendRate: 0 })), still()], 25).states.some((x) => x.fighters[0]!.action.kind === 'Throw') ? 1 : 0;
      }
      return n;
    };
    expect(fired(1.2)).toBe(0);
    expect(fired(6)).toBe(3);
  });

  it('never with an ally by its target or in the way; with the ally well aside, yes', () => {
    expect(shots([{ x: 0, z: 9 }, { x: 2.5, z: 9 }], [1, 0]).thrown).toBe(0);
    expect(shots([{ x: 0, z: 9 }, { x: 0.3, z: 4 }], [1, 0]).thrown).toBe(0);
    const aside = shots([{ x: 0, z: 9 }, { x: 6, z: 4 }], [1, 0]);
    expect(aside.thrown).toBe(5);
    expect(aside.caught).toEqual([1]);
  });
});

describe('AI: a Throw it cannot see', () => {
  /** An Expert with the human feel on (`humanMistakes`) but never erring, so what it sees is all that decides. */
  const expert = () => calm('Expert', { humanMistakes: 1, mistakeRate: 0 });
  /** An Expert (Fighter 0) facing a scripted foe 1.5 m ahead, a scripted thrower of the foe's team at `at` throwing a dagger at once. */
  const third = (at: { x: number; z: number }) => {
    const d = recorded(createAiController(repo, expert()));
    const still = scriptedController(wait(1));
    const throws = scriptedController([...hold(1, { throw: true }), ...wait(200)]);
    const run = duel(1, [{ x: 0, z: 0 }, { x: 0, z: 1.5 }, at], [0, 1, 1], ['Arming Sword', 'Arming Sword', 'Arming Sword'], [null, null, null], [d.c, still, throws], 160);
    return { run, blocks: d.throwing.filter((i) => i.block).length };
  };

  it('a dagger thrown from behind it, as it faces its foe, it neither turns to nor Blocks: it is hit', () => {
    const { run, blocks } = third({ x: 0.3, z: -6 });
    expect(ofType(run, 'DaggerThrown')).toHaveLength(1);
    expect(blocks).toBe(0);
    expect(ofType(run, 'DaggerBlocked')).toHaveLength(0);
    expect(ofType(run, 'DaggerHit').filter((e) => e.defender === 0)).toHaveLength(1);
  });

  it('one thrown from its side, within `ai.sight`, it Blocks', () => {
    const { run, blocks } = third({ x: 6, z: 1 });
    expect(blocks).toBeGreaterThan(0);
    expect(ofType(run, 'DaggerBlocked').filter((e) => e.defender === 0)).toHaveLength(1);
  });

  it('without `ai.sight` (it sees all round) it Blocks one from behind too', () => {
    const { sight: _, ...ai } = repo.ai;
    const d = recorded(createAiController({ ...repo, ai }, expert()));
    const s = createInitialState(repo, 1, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: 1.5 }, facing: Math.PI }, { position: { x: 0.3, z: -6 }, facing: 0 }], ['Arming Sword', 'Arming Sword', 'Arming Sword'], [0, 1, 1]);
    const run = runControllers(repo, s, [d.c, scriptedController(wait(1)), scriptedController([...hold(1, { throw: true }), ...wait(200)])], 160);
    expect(ofType(run, 'DaggerBlocked').filter((e) => e.defender === 0)).toHaveLength(1);
  });

  it('Easy, Normal and Hard (no `humanMistakes`) still see all round, as they did', () => {
    const d = recorded(createAiController(repo, calm('Hard', { mistakeRate: 0 })));
    const run = duel(1, [{ x: 0, z: 0 }, { x: 0, z: 1.5 }, { x: 0.3, z: -6 }], [0, 1, 1], ['Arming Sword', 'Arming Sword', 'Arming Sword'], [null, null, null], [d.c, scriptedController(wait(1)), scriptedController([...hold(1, { throw: true }), ...wait(200)])], 160);
    expect(ofType(run, 'DaggerBlocked').filter((e) => e.defender === 0)).toHaveLength(1);
  });
});

describe('the AI and the Explosive Ace', () => {
  const ACE = 'Explosive Ace';
  const still = () => scriptedController(wait(1));

  it('throws one, but not with an ally beside the target', () => {
    const cards = (ally: { x: number; z: number }) =>
      [1, 2, 3].reduce((n, seed) => n + ofType(duel(seed, [{ x: 0, z: 0 }, { x: 0, z: 6 }, ally], [1, 0, 0], ['Arming Sword', 'Arming Sword', 'Arming Sword'], [null, ACE, null], [still(), createAiController(repo, thrower()), still()], 200), 'DaggerThrown').length, 0);
    expect(cards({ x: 9, z: 6 })).toBeGreaterThan(0);
    expect(cards({ x: 1, z: 0 })).toBe(0);
  });

  it('Blocks one coming, slow as it is, as it would a dagger', () => {
    const { thrown, hit } = dodging(ACE, calm('Expert', { defendRate: 1, mistakeRate: 0 }), 7, 8);
    expect(thrown).toBeGreaterThan(6);
    expect(hit).toBeLessThan(thrown / 3);
  });

  it('walks away from its ally with one in it, and its ally from it, before it goes off', () => {
    const at = [{ x: 0, z: 0 }, { x: 0, z: 9 }, { x: 1, z: 0 }];
    const s = createInitialState(repo, 1, at.map((position, i) => ({ position, facing: i === 1 ? Math.PI : 0 })), ['Arming Sword', 'Arming Sword', 'Arming Sword'], [0, 1, 0]);
    const armed: SimState = { ...s, fighters: s.fighters.map((f, i) => (i === 1 ? withThrowable(f, ACE, repo) : f)) };
    const gap = (ai: boolean) => {
      const run = runControllers(repo, armed, [ai ? createAiController(repo, calm('Expert', { defendRate: 0 })) : still(), scriptedController([...wait(5), ...hold(1, { throw: true }), ...wait(400)]), ai ? createAiController(repo, calm('Expert', { defendRate: 0 })) : still()], 320);
      return ofType(run, 'DaggerHit').filter((e) => e.splash).length;
    };
    expect(gap(false)).toBe(2);
    expect(gap(true)).toBe(1);
  });
});
