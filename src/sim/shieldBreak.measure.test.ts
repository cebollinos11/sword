import { it } from 'vitest';
import { loadTuningData } from '../tuning';
import { startBlockImpact } from './actions';
import { attack, hold, runDuel, type BlockEvent, type Direction, type HitEvent } from './index';

/**
 * Measures the Block Impact strength each Weapon's Attacks reach on a raised shield (the Sword and Shield's Block Break, `blockImpact.breakAt`),
 * over a sweep of distances, and whether each was a Heavy Blow.
 *   MEASURE_SHIELD=1 npx vitest run src/sim/shieldBreak.measure.test.ts --silent=false
 */
const tuning = loadTuningData();
const ALL: Direction[] = ['Overhead', 'Left', 'Right', 'Thrust'];
const SHIELD = 'Sword and Shield';

it.skipIf(!process.env.MEASURE_SHIELD)('measure Block Impact strength on a shield', () => {
  const rows = ['| Weapon | Direction | hold | Blocks | min | median | max | heavy | Hits |', '|---|---|---|---|---|---|---|---|---|'];
  for (const [name, w] of Object.entries(tuning.weapons)) {
    const holds = w.spinUp ? [1, Math.ceil(w.spinUp.seconds * 60) + 1] : [1];
    for (const d of (w.attacks ?? ALL) as Direction[]) {
      for (const h of holds) {
        const strengths: number[] = [];
        let heavy = 0;
        let hits = 0;
        for (let dd = 0.6; dd <= 2.6; dd += 0.05) {
          const run = runDuel(tuning, { distance: dd, weapons: [name, SHIELD], a: attack(d, h), b: hold(400, { block: true, direction: 'Overhead' }) });
          for (const s of run.states) {
            for (const e of s.events) {
              if (e.type === 'Hit' && (e as HitEvent).attacker === 0) hits++;
              if (e.type !== 'Block' || (e as BlockEvent).attacker !== 0) continue;
              const b = e as BlockEvent;
              strengths.push(startBlockImpact(s.fighters[0]!, s.fighters[1]!, 'Left', b.bladeSpeed, tuning).strength);
              if (b.heavy) heavy++;
            }
          }
        }
        strengths.sort((a, b) => a - b);
        const f = (n?: number) => (n ?? NaN).toFixed(2);
        rows.push(`| ${name} | ${d} | ${h === 1 ? 'tap' : 'full spin'} | ${strengths.length} | ${f(strengths[0])} | ${f(strengths[Math.floor(strengths.length / 2)])} | ${f(strengths.at(-1))} | ${heavy} | ${hits} |`);
      }
    }
  }
  console.log(rows.join('\n'));
}, 600_000);
