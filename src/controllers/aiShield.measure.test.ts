import { it } from 'vitest';
import { hasShield, loadTuningData, withWeapon } from '../tuning';
import { createMatch, secondsToTicks, TICK_RATE, type MatchState } from '../sim';
import { createAiController, stepMatchWith } from './index';

/**
 * AI against AI with the Sword and Shield: each Weapon against it, at each tier (both AIs the same tier), over a few seeds, Fighter 0
 * the shield-bearer (FOE_TIER sets the other's tier). Prints the shield's win share and what decided the Duels.
 *   MEASURE_AI_SHIELD=1 npx vitest run src/controllers/aiShield.measure.test.ts --silent=false
 */
const repo = loadTuningData();
/** Experiments: SHIELD_TUNE='{"lowerSeconds":0.05}' overrides fields of the shield. */
const tuning = process.env.SHIELD_TUNE ? withWeapon(repo, { shield: { ...hasShield(repo, 'Sword and Shield')!, ...JSON.parse(process.env.SHIELD_TUNE) } }, 'Sword and Shield') : repo;
const SHIELD = 'Sword and Shield';
const TIERS = (process.env.TIERS ?? 'Beginner,Skilled,Expert').split(',');
const SEEDS = Array.from({ length: Number(process.env.SEEDS ?? 10) }, (_, i) => i + 1);
const MAX = TICK_RATE * 90;

it.skipIf(!process.env.MEASURE_AI_SHIELD)('AI vs AI against the Sword and Shield', { timeout: 3_600_000 }, () => {
  const raise = secondsToTicks(hasShield(tuning, SHIELD)!.raiseSeconds);
  const rows = ['| tier | foe | shield wins | draws | ticks | shield Blocks | hit in a Block (unraised) | hit | foe Blocks | shield kicked down | foe Feints | shield Chambers | shield punishes / foe Blocked | foe punishes / shield Blocked |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|'];
  const foes = (process.env.FOES?.split(',') ?? Object.keys(tuning.weapons));
  for (const tier of TIERS) {
    for (const foe of foes) {
      let wins = 0;
      let draws = 0;
      let ticks = 0;
      let blocks = 0;
      let unraised = 0;
      let hit = 0;
      let foeBlocks = 0;
      let kickedDown = 0;
      let feints = 0;
      let chambers = 0;
      const blockedAt = [-1e9, -1e9];
      const punish = [0, 0];
      const blocked = [0, 0];
      for (const seed of SEEDS) {
        let m: MatchState = createMatch(tuning, { bestOf: 1, seed, weapons: [SHIELD, foe] });
        const ais = [createAiController(tuning, tier), createAiController(tuning, process.env.FOE_TIER ?? tier)];
        let t = 0;
        for (; t < MAX && m.status.status !== 'Over'; t++) {
          const before = m.duel.fighters[0]!;
          m = stepMatchWith(m, ais, tuning);
          for (const e of m.duel.events) {
            if (e.type === 'Block' && !e.whirlwind) {
              blockedAt[e.attacker] = m.duel.tick;
              blocked[e.attacker]!++;
            }
            if (e.type === 'Hit' && m.duel.tick - blockedAt[e.defender]! < 45) {
              punish[e.attacker]!++;
              blockedAt[e.defender] = -1e9;
            }
            if (e.type === 'Block' && e.defender === 0) blocks++;
            if (e.type === 'Block' && e.defender === 1) foeBlocks++;
            if (e.type === 'Hit' && e.defender === 0) {
              hit++;
              if (before.action.kind === 'Block' && before.action.age < raise) unraised++;
            }
            if (e.type === 'KickLanded' && e.defender === 0 && e.outcome === 'Knockdown') kickedDown++;
            if (e.type === 'Feint' && e.fighter === 1) feints++;
            if (e.type === 'Chamber' && e.chamberer === 0) chambers++;
          }
        }
        ticks += t;
        if (m.status.status === 'Over') {
          if (m.status.winner === 0) wins++;
        } else draws++;
      }
      rows.push(`| ${tier} | ${foe} | ${wins}/${SEEDS.length} | ${draws} | ${Math.round(ticks / SEEDS.length)} | ${blocks} | ${unraised} | ${hit} | ${foeBlocks} | ${kickedDown} | ${feints} | ${chambers} | ${punish[0]}/${blocked[1]} | ${punish[1]}/${blocked[0]} |`);
    }
  }
  console.log(rows.join('\n'));
});
