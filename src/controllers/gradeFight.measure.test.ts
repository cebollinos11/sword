import { it } from 'vitest';
import { loadTuningData } from '../tuning';
import { createMatch, inventoryMods, NO_MODS, setMods, storedMods, TICK_RATE, type FighterState, type Inventory, type MatchState } from '../sim';
import { createAiController, stepMatchWith } from './index';

/**
 * In-fight check of item Grades (docs/plans/item-grades.md, Stage 6): an Expert AI as a Player-like Fighter with a Grade g build against an Expert AI
 * enemy with a tier 3 Soldier's HP (`delver.tierHp`, ×1.5), one on one, the same Weapon each side. The build is the Weapon at Grade g and three equipped
 * Relics at Grade g (Whetstone, Iron Plate, Vital Charm), folded by the game's own `inventoryMods`; Grade 0 is a Fighter with no Mods at all. Prints the
 * Player's win share, the mean Duel length and the share of its max HP it lost (in Duels it won).
 *   MEASURE_GRADE_FIGHT=1 npx vitest run --project fast src/controllers/gradeFight.measure.test.ts --silent=false
 * Env: SEEDS (default 16), WEAPONS (default Longsword,Sledge Hammer,Sword and Shield).
 */
const tuning = loadTuningData();
const SEEDS = Array.from({ length: Number(process.env.SEEDS ?? 16) }, (_, i) => i + 1);
const WEAPONS = process.env.WEAPONS?.split(',') ?? ['Longsword', 'Sledge Hammer', 'Sword and Shield'];
const GRADES = [0, 1, 3, 5, 8];
const MAX = TICK_RATE * 120;
const ENEMY_HP = tuning.delver.tierHp[2]!;

function build(weapon: string, g: number): Inventory {
  return { weapons: [{ name: weapon, grade: g }], weapon: 0, relics: ['Whetstone', 'Iron Plate', 'Vital Charm'].map((name) => ({ name, grade: g })), belt: [], bag: [] };
}

function withMods(f: FighterState, mods: Parameters<typeof setMods>[1]): FighterState {
  const set = setMods(f, storedMods(mods), tuning.fighter.maxHp);
  return { ...set, hp: set.maxHp };
}

function duel(weapon: string, g: number, seed: number) {
  let m: MatchState = createMatch(tuning, { bestOf: 1, seed, weapons: [weapon, weapon] });
  const fighters = [...m.duel.fighters];
  // The Player's build (Grade 0: none at all), and the enemy's tier 3 HP and nothing else.
  if (g > 0) fighters[0] = withMods(fighters[0]!, inventoryMods(tuning, build(weapon, g)));
  fighters[1] = withMods(fighters[1]!, { ...NO_MODS, maxHp: ENEMY_HP - 1 });
  m = { ...m, duel: { ...m.duel, fighters } };
  const ais = [createAiController(tuning, 'Expert', 'Balanced'), createAiController(tuning, 'Expert', 'Balanced')];
  let t = 0;
  for (; t < MAX && m.status.status !== 'Over'; t++) m = stepMatchWith(m, ais, tuning);
  const [p, e] = m.duel.fighters;
  return { won: e!.hp <= 0 && p!.hp > 0, lost: 1 - Math.max(0, p!.hp) / p!.maxHp, ticks: t, damage: inventoryMods(tuning, build(weapon, Math.max(1, g))).damage };
}

it.skipIf(!process.env.MEASURE_GRADE_FIGHT)('measure fights at Grades 1, 3, 5 and 8', { timeout: 3_600_000 }, () => {
  const rows = ['| Weapon | Grade | damage × | damageTaken | max HP | win | mean seconds | HP lost (wins) |', '|---|---|---|---|---|---|---|---|'];
  for (const weapon of WEAPONS)
    for (const g of GRADES) {
      const rs = SEEDS.map((s) => duel(weapon, g, s));
      const wins = rs.filter((r) => r.won);
      const mods = g > 0 ? inventoryMods(tuning, build(weapon, g)) : null;
      rows.push(`| ${weapon} | ${g === 0 ? 'none' : g} | ${mods ? mods.damage.toFixed(2) : '1.00'} | ${mods ? mods.damageTaken.toFixed(2) : '1.00'} | ${mods ? (100 * (1 + mods.maxHp)).toFixed(0) : 100} | ${((100 * wins.length) / rs.length).toFixed(0)}% | ${(rs.reduce((a, r) => a + r.ticks, 0) / rs.length / TICK_RATE).toFixed(1)} | ${wins.length ? ((100 * wins.reduce((a, r) => a + r.lost, 0)) / wins.length).toFixed(0) : '-'}% |`);
    }
  console.log(`Player-like Expert with a Grade g build against an Expert with ×${ENEMY_HP} HP, ${SEEDS.length} seeds each.\n${rows.join('\n')}`);
});
