import { it } from 'vitest';
import { loadTuningData, type AiDifficulty } from '../tuning';
import { createMatch, TICK_RATE, type MatchState } from '../sim';
import { aiDifficulty, createAiController, stepMatchWith } from './index';

/**
 * AI against AI, every Weapon against every other over a few seeds, both of the same tier: each Weapon's win share with the Specials on (as the tier plays them)
 * and off (neither used nor answered), and how often it uses its own (docs/plans/specials.md, Stage 5).
 *   MEASURE_AI_SPECIALS=1 [TIERS=Expert] [SEEDS=6] [FROM=1] [WEAPONS=Dagger,Halberd] npx vitest run src/controllers/aiSpecials.measure.test.ts --silent=false
 */
const tuning = loadTuningData();
const TIERS = (process.env.TIERS ?? 'Expert').split(',');
const SEEDS = Number(process.env.SEEDS ?? 6);
/** The first seed: another one than the seeds a change was tuned on. */
const FROM = Number(process.env.FROM ?? 1);
const MAX = TICK_RATE * 120;
const WEAPONS = Object.keys(tuning.weapons);
const MEASURED = process.env.WEAPONS?.split(',') ?? WEAPONS;

const OFF: Partial<AiDifficulty> = { specialRate: 0, specialRead: 0, whirlwindRate: 0, whirlwindAlone: 0, whirlwindRead: 0, primeRate: 0 };

it.skipIf(!process.env.MEASURE_AI_SPECIALS)('AI vs AI with the Specials on and off', { timeout: 7_200_000 }, () => {
  const rows = ['| tier | weapon | wins off | wins on | change | draws off/on | seconds off/on | uses a Duel | what they did |', '|---|---|---|---|---|---|---|---|---|'];
  for (const tier of TIERS) {
    for (const weapon of MEASURED) {
      const did = new Map<string, number>();
      let uses = 0;
      const tally = (difficulty: AiDifficulty, count: boolean) => {
        let [wins, draws, ticks, played] = [0, 0, 0, 0];
        for (const foe of WEAPONS) {
          if (foe === weapon) continue;
          for (let seed = FROM; seed < FROM + SEEDS; seed++) {
            // Each side of the Arena in turn.
            const mine = seed % 2;
            const weapons = mine === 0 ? [weapon, foe] : [foe, weapon];
            let m: MatchState = createMatch(tuning, { bestOf: 1, seed, weapons });
            const ais = [0, 1].map(() => createAiController(tuning, difficulty));
            let t = 0;
            for (; t < MAX && m.status.status !== 'Over'; t++) {
              m = stepMatchWith(m, ais, tuning);
              if (!count) continue;
              for (const e of m.duel.events) {
                const note = (key: string) => did.set(key, (did.get(key) ?? 0) + 1);
                if ((e.type === 'Effect' && e.on && e.fighter === mine) || (e.type === 'Primed' && e.on && e.fighter === mine) || (e.type === 'CastPhase' && e.phase === 'Wind-up' && e.fighter === mine) || (e.type === 'HoldPhase' && e.phase === 'Wind-up' && e.fighter === mine) || (e.type === 'WhirlwindPhase' && e.phase === 'Spin' && e.fighter === mine)) uses++;
                if (e.type === 'Grab' && e.fighter === mine) note('grabs');
                if (e.type === 'ShockHit' && e.attacker === mine) note('shock hits');
                if ((e.type === 'DaggerHit' || e.type === 'DaggerBlocked') && 'cast' in e) note(e.type);
              }
            }
            ticks += t;
            played++;
            if (m.status.status === 'Over') {
              if (m.status.winner === mine) wins++;
              else if (m.status.winner === null) draws++;
            } else draws++;
          }
        }
        return { share: (100 * wins) / played, draws, seconds: ticks / played / TICK_RATE, played };
      };
      const on = aiDifficulty(tuning, tier);
      const off = tally({ ...on, ...OFF }, false);
      const with_ = tally(on, true);
      const per = (n: number) => (n / with_.played).toFixed(2);
      rows.push(`| ${tier} | ${weapon} | ${off.share.toFixed(0)}% | ${with_.share.toFixed(0)}% | ${(with_.share - off.share).toFixed(0)} | ${off.draws}/${with_.draws} | ${off.seconds.toFixed(0)}/${with_.seconds.toFixed(0)} | ${per(uses)} | ${[...did].map(([k, n]) => `${k} ${per(n)}`).join(', ')} |`);
      process.stderr.write(`${rows[rows.length - 1]}\n`);
    }
  }
  console.log(rows.join('\n'));
});
