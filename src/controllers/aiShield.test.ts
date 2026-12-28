/**
 * The AI with and against a shield (docs/plans/sword-and-shield.md, section 6; Stage 5).
 */
import { describe, expect, it } from 'vitest';
import { type AiDifficulty, hasShield, loadTuningData, spinUpChargeTicks, weaponByName } from '../tuning';
import { attack, createInitialState, duelPlacements, hold, secondsToTicks, wait, type Intent, type SimState, type Track } from '../sim';
import { aiDifficulty, createAiController, runControllers, scriptedController, type Controller } from './index';
import { immortal } from './testFixtures';

const repo = immortal(loadTuningData());
const SHIELD = 'Sword and Shield';
const SWORD = 'Arming Sword';
const SEEDS = [1, 2, 3, 4, 5, 6];
const lower = secondsToTicks(hasShield(repo, SHIELD)!.lowerSeconds);

/** Expert that never starts an Attack, a Whirlwind or a Kick of its own (so the scripted Fighter's string is never broken up), and so never counters; with no idle life, so it stands at its spacing in the scripted Fighter's reach. */
const GUARD = { ...aiDifficulty(repo, 'Expert'), aggression: 0, whirlwindRate: 0, kickRate: 0, idleLife: 0 };

/** As GUARD, but it does swing when it has a reason to (a counter, an answer to a Kick): it all but never starts one from its spacing. */
const COUNTER = { ...GUARD, aggression: 1e-9 };

/** Fighter 0 plays `track` with `weapons[0]`; Fighter 1 is the AI (`difficulty`) with `weapons[1]`. The AI's Intents and memory each Tick. */
function vsAi(difficulty: string | AiDifficulty, weapons: readonly [string, string], track: Track, ticks: number, opts: { distance?: number; seed?: number } = {}) {
  const ai = createAiController(repo, difficulty);
  const intents: Intent[] = [];
  const plans: (string | undefined)[] = [];
  const recording: Controller = {
    intent: (s: SimState, i: number) => {
      const intent = ai.intent(s, i);
      intents.push(intent);
      plans.push((ai.save() as { defencePlan: { kind: string } | null }).defencePlan?.kind);
      return intent;
    },
  };
  const initial = createInitialState(repo, opts.seed ?? 1, duelPlacements(opts.distance ?? 1.3), weapons);
  const run = runControllers(repo, initial, [facing(track), recording], ticks);
  return { run, intents, plans };
}

/** `track`, turning to face Fighter 1 every Tick (the AI circles: a plain script would swing at where it stood). */
function facing(track: Track): Controller {
  const script = scriptedController(track);
  return {
    intent: (s: SimState, i: number) => {
      const [me, it] = [s.fighters[i]!, s.fighters[1 - i]!];
      return { ...script.intent(s, i), face: Math.atan2(it.position.x - me.position.x, it.position.z - me.position.z) };
    },
  };
}

const string = (dirs: readonly ('Overhead' | 'Left' | 'Right' | 'Thrust')[]): Track => dirs.flatMap((d) => [...wait(70), ...attack(d)]);

describe('the AI with a shield', () => {
  it('keeps its shield up while an enemy stands in reach, and Blocks every Direction with it', () => {
    for (const seed of SEEDS) {
      const { run } = vsAi(GUARD, [SWORD, SHIELD], string(['Overhead', 'Left', 'Right', 'Thrust', 'Left', 'Overhead']), 600, { seed });
      // Up early, with no Attack yet to answer (`guardUp`).
      expect(run.states.slice(0, 70).some((s) => s.fighters[1]!.action.kind === 'Block'), `seed ${seed}`).toBe(true);
      const blocked = run.events.filter((e) => e.type === 'Block' && e.defender === 1).length;
      const hit = run.events.filter((e) => e.type === 'Hit' && e.defender === 1).length;
      expect(blocked, `seed ${seed}`).toBeGreaterThanOrEqual(5);
      expect(hit, `seed ${seed}`).toBe(0);
    }
  });

  it('holds its shield through a Feint: it never drops it to re-aim (which would start the raise over)', () => {
    // Overhead held, then switched to Left (a Feint), released into the shield.
    const feint: Track = [...wait(70), ...hold(8, { attack: true, direction: 'Overhead' }), ...attack('Left'), ...wait(60)];
    for (const seed of SEEDS) {
      const { run } = vsAi(GUARD, [SWORD, SHIELD], feint, 220, { seed });
      expect(run.events.some((e) => e.type === 'Feint' && e.fighter === 0), `seed ${seed}`).toBe(true);
      const blockedAt = run.events.find((e) => e.type === 'Block' && e.defender === 1)?.tick;
      expect(blockedAt, `seed ${seed}`).toBeDefined();
      // One unbroken Block from before the Feint to the blow: its age climbs a Tick at a time.
      const ages = run.states.slice(75, blockedAt).map((s) => (s.fighters[1]!.action.kind === 'Block' ? s.fighters[1]!.action.age : -1));
      expect(ages[0], `seed ${seed}`).toBeGreaterThanOrEqual(0);
      expect(ages.every((age, k) => age === ages[0]! + k), `seed ${seed}`).toBe(true);
    }
  });

  it('never plans a Chamber or a Duck, which Expert does with a sword', () => {
    const lefts = string(['Left', 'Right', 'Left', 'Right', 'Overhead', 'Left', 'Right', 'Thrust']);
    const kinds = (weapon: string) => new Set(SEEDS.flatMap((seed) => vsAi(GUARD, [SWORD, weapon], lefts, 800, { seed, distance: 1.6 }).plans));
    expect([...kinds(SHIELD)].filter((k) => k === 'Chamber' || k === 'Duck')).toEqual([]);
    expect([...kinds(SWORD)].filter((k) => k === 'Chamber' || k === 'Duck').length).toBeGreaterThan(0);
  });

  it('counters as its shield stops a blow in its reach: its Attack starts as the lowering ends', () => {
    // Its reach as the AI judges it (`swingReach`).
    const reach = repo.ai.attackRange + weaponByName(repo, SHIELD).length - weaponByName(repo, SWORD).length;
    let countered = 0;
    for (let seed = 1; seed <= 16; seed++) {
      const { run } = vsAi(COUNTER, [SWORD, SHIELD], [...wait(70), ...attack('Overhead'), ...wait(120)], 200, { seed });
      const block = run.events.find((e) => e.type === 'Block' && e.defender === 1);
      expect(block, `seed ${seed}`).toBeDefined();
      const [a, b] = run.states[block!.tick]!.fighters;
      // Stopped from beyond its own reach (pushed back, or at its spacing), it does not counter.
      if (Math.hypot(a!.position.x - b!.position.x, a!.position.z - b!.position.z) > reach) continue;
      countered++;
      const swung = run.events.find((e) => e.type === 'AttackPhase' && e.fighter === 1 && e.phase === 'Wind-up')?.tick;
      // The hit-stop, the Tick it lets go of the shield, the lowering, the Attack.
      expect(swung! - block!.tick, `seed ${seed}`).toBeLessThanOrEqual((repo.fighter.hitStop?.block ?? 0) + 1 + lower + 1);
    }
    expect(countered).toBeGreaterThanOrEqual(4);
  });

  it('answers a Kick by lowering its shield and backing away from the kicker', () => {
    // Kicked as its shield has been up a while, from just inside the Kick's reach.
    const kick: Track = [...wait(22), ...hold(1, { kick: true }), ...wait(100)];
    // It does not get clear: since the Kick's step forward grew (`kick.lungeDistance`), its reach outruns a retreat begun a Reaction Time late.
    for (const seed of SEEDS) {
      const { run, intents } = vsAi(COUNTER, [SWORD, SHIELD], kick, 160, { seed, distance: 0.9 });
      expect(run.states[22]!.fighters[1]!.action.kind, `seed ${seed}`).toBe('Block');
      // Once it sees the Kick coming it lets its shield go and walks away from the kicker.
      const [a, b] = run.states[22]!.fighters;
      const away = { x: b!.position.x - a!.position.x, z: b!.position.z - a!.position.z };
      // Until it sees the Kick (its Reaction Time) it circles with its guard up; its answer is the first Intent that lets the shield go.
      const answer = intents.slice(23, 60).find((i) => !i.block);
      expect(answer, `seed ${seed}`).toBeDefined();
      expect(answer!.move.x * away.x + answer!.move.z * away.z, `seed ${seed}`).toBeGreaterThan(0);
    }
  });
});

describe('the AI against a shield', () => {
  /** A Fighter standing still with its Block held (`weapon`'s), and the AI's events against it. */
  const turtle = (difficulty: string | AiDifficulty, weapon: string, aiWeapon: string, seed: number, distance = 1.3) =>
    vsAi(difficulty, [weapon, aiWeapon], hold(900, { block: true, direction: 'Overhead' }), 900, { seed, distance });

  it('never Feints at a shield in a Block (Expert does at a sword Block)', () => {
    // Only Feints at it while it is in its Block: a Kick can knock the shield down, and a Fighter on the ground is fair game.
    const feints = (weapon: string) =>
      SEEDS.reduce((n, seed) => {
        const { run } = turtle('Expert', weapon, SWORD, seed);
        return n + run.events.filter((e) => e.type === 'Feint' && e.fighter === 1 && e.into.kind === 'Attack' && run.states[e.tick]!.fighters[0]!.action.kind === 'Block').length;
      }, 0);
    expect(feints(SHIELD)).toBe(0);
    expect(feints(SWORD)).toBeGreaterThan(0);
  });

  it('Kicks a raised shield standing still (a Knockdown), and never a sword Block standing still', () => {
    // (Its Stomps on the one it knocked down left out.)
    const kicked = (weapon: string) => SEEDS.flatMap((seed) => turtle('Expert', weapon, SWORD, seed, 0.9).run.events.filter((e) => e.type === 'KickLanded' && e.attacker === 1 && e.outcome !== 'Stomp'));
    const atShield = kicked(SHIELD);
    expect(atShield.length).toBeGreaterThan(0);
    expect(atShield.every((e) => e.type === 'KickLanded' && e.outcome === 'Knockdown')).toBe(true);
    expect(kicked(SWORD).length).toBe(0);
  });

  it('spins a Flail all the way up at a shield, and only to its spinHold at a sword', () => {
    const full = spinUpChargeTicks(weaponByName(repo, 'Flail'));
    const most = (weapon: string) =>
      // (Its Hellfire, which spins it up at once, left out.)
      Math.max(...SEEDS.flatMap((seed) => turtle({ ...aiDifficulty(repo, 'Skilled'), specialRate: 0 }, weapon, 'Flail', seed, 2).run.states.map((s) => (s.fighters[1]!.action.kind === 'Attack' && s.fighters[1]!.action.phase === 'Release' ? (s.fighters[1]!.action.charge ?? 0) : 0))));
    expect(most(SHIELD)).toBeGreaterThanOrEqual(full);
    expect(most(SWORD)).toBeLessThan(full);
  });
});
