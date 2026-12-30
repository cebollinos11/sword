import { it } from 'vitest';
import { loadTuningData, parseArena, withWeapon, type AiDifficulty, type TuningData } from '../tuning';
import { createInitialState, IDLE_INTENT, secondsToTicks, type FighterState, type Intent, type SimState } from '../sim';
import { aiDifficulty, createAiController, runControllers, type Controller } from './index';

/**
 * How each tier fares against each Special as a Player has it (its full time), and what it does about it (docs/plans/specials.md, "The AI, a second pass"):
 * a running effect in the hands of an Expert that chases it, and a cast, a hold or a wave used at it from about its reach.
 *   MEASURE_AI_ANSWERS=1 [TIERS=Beginner,Skilled,Expert] [SEEDS=24] [READ=1] [WEAPONS=Longsword] [EFFECTS=Aegis,Hellfire] npx vitest run src/controllers/aiSpecialAnswers.measure.test.ts --silent=false
 */
const base = loadTuningData();
const flat = parseArena({ name: 'flat', walk: [{ id: 'WALK_floor', points: [[-12, 0, -12], [12, 0, -12], [12, 0, 12], [-12, 0, 12]] }], walls: [], spawns: [] }, 'flat');
const tuning: TuningData = { ...base, arenas: { ...base.arenas, flat } };
const TIERS = (process.env.TIERS ?? 'Beginner,Skilled,Expert').split(',');
const SEEDS = Number(process.env.SEEDS ?? 24);
const WEAPONS = (process.env.WEAPONS ?? 'Longsword').split(',');
/** Every tier's `specialRead` in place of its own (0: it notices nothing, 1: everything), to tell not noticing from answering badly. */
const READ: Partial<AiDifficulty> = process.env.READ === undefined ? {} : { specialRead: Number(process.env.READ), whirlwindRead: Number(process.env.READ) };
const ON = 60;

const scene = (t: TuningData, dist: number, seed: number, weapon: string, foe: Partial<FighterState>, bearer = 'Longsword'): SimState => {
  const s = createInitialState(t, seed, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: dist }, facing: Math.PI }], [bearer, weapon], [0, 1], 'flat');
  return { ...s, fighters: s.fighters.map((f, i) => (i === 0 ? { ...f, ...foe } : { ...f, hp: 1e6, maxHp: 1e6 })) };
};
/** Who has it by default: an effect is worth what its Weapon makes of it. */
const BEARER: Record<string, string> = { Aegis: 'Sword and Shield', Hellfire: 'Flail', Flurry: 'Twin Swords', 'Life Link': 'Dagger' };
const per = (n: number, of: number) => (of === 0 ? '-' : (n / of).toFixed(2));

it.skipIf(!process.env.MEASURE_AI_ANSWERS)('each tier against each Special', { timeout: 7_200_000 }, () => {
  const rows = ['| Special | tier | weapon | its blows started | landed on it | hits it took | HP lost | share of threats it stood in a Block for | effect cut short (Disarmed) |', '|---|---|---|---|---|---|---|---|---|'];
  for (const weapon of WEAPONS) {
    for (const special of (process.env.EFFECTS ?? 'none,Aegis,Hellfire,Flurry,Life Link').split(',')) {
      const t = tuning;
      const bearer = BEARER[special] ?? 'Longsword';
      const entry = special === 'none' ? null : t.specials.specials[special]!;
      const ticks = entry?.kind === 'effect' ? secondsToTicks(entry.seconds) : 480;
      for (const tier of TIERS) {
        let [swung, landed, hits, hp, threats, blocked, ended] = [0, 0, 0, 0, 0, 0, 0];
        for (let seed = 1; seed <= SEEDS; seed++) {
          const chaser: AiDifficulty = { ...aiDifficulty(t, 'Expert'), specialRate: 0, specialRead: 0, whirlwindRate: 0, throwRate: 0, caution: 0, pressure: 1 };
          const s = scene(t, 1.8, seed, weapon, { hp: 1e6, maxHp: 1e6, ...(entry && { special: { name: special, until: ON + ticks, weapon: bearer } }) }, bearer);
          const run = runControllers(t, s, [createAiController(t, chaser), createAiController(t, { ...aiDifficulty(t, tier), specialRate: 0, whirlwindRate: 0, primeRate: 0, ...READ })], ON + ticks);
          for (const e of run.events) {
            if (e.type === 'AttackPhase' && e.fighter === 1 && e.phase === 'Release') swung++;
            if (e.type === 'Hit' && e.attacker === 1) landed++;
            if (e.type === 'Effect' && e.fighter === 0 && !e.on && e.tick < ON + ticks) ended++;
            if (e.type === 'Hit' && e.defender === 1) hits++;
            if (e.type === 'AttackPhase' && e.fighter === 0 && e.phase === 'Release') {
              const st = run.states.find((x) => x.tick === e.tick)!;
              const [a, b] = st.fighters;
              if (entry && !a!.special) continue;
              if (Math.hypot(a!.position.x - b!.position.x, a!.position.z - b!.position.z) > 2) continue;
              threats++;
              if (b!.action.kind === 'Block') blocked++;
            }
          }
          hp += 1e6 - run.final.fighters[1]!.hp;
        }
        rows.push(`| ${special} | ${tier} | ${weapon} | ${per(swung, SEEDS)} | ${per(landed, SEEDS)} | ${per(hits, SEEDS)} | ${per(hp, SEEDS)} | ${per(blocked, threats)} | ${per(ended, SEEDS)} |`);
      }
    }
  }
  rows.push('', '| Special used at it | tier | weapon | dist | caught |', '|---|---|---|---|---|');
  for (const weapon of WEAPONS) {
    for (const [special, dist] of [['Earthshaker', 2], ['Fleche', 3.5], ['Fan of Knives', 3], ['Hook and Fling', 1.7], ['Suplex', 1.3], ['Crescent Wave', 6], ['Whirlwind', 2.2]] as const) {
      if (process.env.EFFECTS) continue;
      const t = withWeapon(tuning, { special }, 'Longsword');
      for (const tier of TIERS) {
        let caught = 0;
        for (let seed = 1; seed <= SEEDS; seed++) {
          const user: Controller = {
            intent: (s, i): Intent => {
              const [me, o] = [s.fighters[i]!, s.fighters[1 - i]!];
              const hold = special === 'Crescent Wave' || special === 'Whirlwind' ? 65 : 3;
              return { ...IDLE_INTENT, face: Math.atan2(o.position.x - me.position.x, o.position.z - me.position.z), special: s.tick >= ON && s.tick < ON + hold };
            },
          };
          const s = scene(t, dist, seed, weapon, { hp: 1e6, maxHp: 1e6 });
          // It stands where it is until the button goes down, so every tier meets it from the same place.
          const ai = createAiController(t, { ...aiDifficulty(t, tier), specialRate: 0, whirlwindRate: 0, primeRate: 0, throwRate: 0, aggression: 0, kickRate: 0, ...READ });
          const run = runControllers(t, s, [user, ai], ON + 200);
          if (run.events.some((e) => e.type === 'ShockHit' || e.type === 'DaggerHit' || e.type === 'Grab' || (e.type === 'Hit' && e.attacker === 0))) caught++;
        }
        rows.push(`| ${special} | ${tier} | ${weapon} | ${dist} | ${per(caught, SEEDS)} |`);
      }
    }
  }
  console.log(rows.join('\n'));
});
