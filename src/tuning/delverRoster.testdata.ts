import type { DelverTuning } from './delver';

const skills = (hp: number, extra: Record<string, unknown> = {}) =>
  ['Beginner', 'Skilled', 'Expert'].map((difficulty, i) => ({ difficulty, hp: hp + 10 * i, ...extra }));
const row = (skill: string, count: number, rarity?: string) => ({ skill, count, ...(rarity ? { rarity } : {}) });
const band = (hpScale: number, ...troops: ReturnType<typeof row>[]) => ({ troops, hpScale });
const boss = (name: string, hp: number) => ({ name, boss: true, difficulty: 'Expert', hp });

/**
 * A small raw roster (docs/plans/delver-troops.md) with a Variant of each skill per Prefab and rows naming both a skill and a Troop Rarity, for
 * the parser's own tests: what the parser takes and refuses does not hang on the roster the game ships.
 */
export const RAW_ROSTER = {
  troops: [
    { name: 'Sellsword', body: 'female', weapon: 'Arming Sword', rarity: 'uncommon', style: 'Balanced', variants: skills(40) },
    { name: 'Bruiser', body: 'brawler', weapon: 'Sledge Hammer', rarity: 'uncommon', style: 'Reckless', mods: { damage: 0.53 }, variants: skills(60) },
    { name: 'Goblin', body: 'goblin', weapon: 'Arming Sword', rarity: 'common', size: [0.7, 0.7], quirks: ['NoThrow'], variants: skills(30) },
    { name: 'Uruk', body: 'uruk', weapon: 'Sledge Hammer', rarity: 'rare', style: 'Reckless', quirks: ['Slow'], variants: skills(80) },
    { name: 'Revenant', body: 'wraith', weapon: 'Longsword', rarity: 'rare', variants: [...skills(50), boss('Wraith Lord', 300)] },
    { name: 'Warden', body: 'uruk', weapon: 'Flail', rarity: 'rare', variants: [boss('Warden', 250)] },
  ],
  warbands: ['Warden', 'Warden', 'Wraith Lord'].map((troop) => ({
    guard: [band(1, row('Beginner', 2, 'common')), band(1, row('Skilled', 1, 'uncommon'), row('Beginner', 1, 'common'))],
    patrol: [band(1, row('Beginner', 3, 'common'))],
    elite: [{ relics: ['Whetstone'], ...band(1.5, row('Expert', 1, 'rare'), row('Beginner', 2, 'common')) }],
    boss: { troop, guard: [band(1, row('Skilled', 2, 'uncommon'))] },
  })),
} as unknown as Pick<DelverTuning, 'troops' | 'warbands'>;
