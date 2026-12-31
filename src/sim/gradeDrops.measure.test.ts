import { it } from 'vitest';
import { carriedGrade, loadTuningData, type Grade } from '../tuning';
import { rollGrade, type LootSource } from './pickups';
import { runPick } from './runPick';

/**
 * Measures the share of each Grade a drop rolls, per tier (1 to 6) and source, before and after Stage 4 of docs/plans/item-grades.md (a base Grade by tier
 * plus a bonus in place of the three-weight odds rows). "Before" is the old rule on the same draw: tier's odds row (the last past the table), a Boss or
 * pedestal at least Grade 2, nothing above 3.
 *   MEASURE_GRADES=1 npx vitest run --project fast src/sim/gradeDrops.measure.test.ts --silent=false
 */
const grade = loadTuningData().dungeon.loot.grade;
const ODDS = [
  [80, 18, 2],
  [60, 32, 8],
  [40, 45, 15],
] as const;
const RANKS = ['Fight', 'Elite', 'Boss', 'Pedestal'] as const;
const N = 60000;

/** The Grade the pre-Stage 4 rule rolled for the same draw (salt 73, a sum of 100 either way). */
function before(seed: number, floor: number, slot: number, source: LootSource): Grade {
  const row = ODDS[Math.min(ODDS.length - 1, source.tier - 1 + (source.rank === 'Elite' ? 1 : 0))]!;
  let u = runPick(seed, floor, slot, 73, 100);
  let g = 1;
  while (g < row.length && u >= row[g - 1]!) u -= row[g++ - 1]!;
  return source.rank === 'Boss' || source.rank === 'Pedestal' ? Math.max(2, g) : g;
}

/** "G1 80.1 · G2 17.9 · …" and the mean, over N draws of `roll`. */
function shares(roll: (seed: number, floor: number, slot: number) => Grade): string {
  const counts = new Map<Grade, number>();
  let sum = 0;
  for (let i = 0; i < N; i++) {
    const g = roll(1 + (i % 97), 1 + (i % 9), i);
    counts.set(g, (counts.get(g) ?? 0) + 1);
    sum += g;
  }
  const parts = [...counts.keys()].sort((a, b) => a - b).map((g) => `G${g} ${((100 * counts.get(g)!) / N).toFixed(1)}`);
  return `${parts.join(' · ')} (mean ${(sum / N).toFixed(2)})`;
}

it.skipIf(!process.env.MEASURE_GRADES)('measure drop Grade shares per tier and source, before and after Stage 4', () => {
  const lines = ['| tier | source | before | after |', '|---|---|---|---|'];
  for (let tier = 1; tier <= 6; tier++)
    for (const rank of RANKS) {
      const source: LootSource = { tier, rank };
      lines.push(`| ${tier} | ${rank} | ${shares((s, f, slot) => before(s, f, slot, source))} | ${shares((s, f, slot) => rollGrade(grade, s, f, slot, source))} |`);
    }
  for (let tier = 1; tier <= 6; tier++) {
    const old = (boss: boolean) => Math.min(3, Math.min(tier, 3) + (boss ? 1 : 0));
    lines.push(`| ${tier} | carried (Elite / Boss) | G${old(false)} / G${old(true)} | G${carriedGrade(grade, tier, false)} / G${carriedGrade(grade, tier, true)} |`);
  }
  console.log(lines.join('\n'));
});
