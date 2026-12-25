import { describe, expect, it } from 'vitest';
import { gradeOneItem, createMatch, foldMods, holdInventory, inventoryMods, MAX_TEAM_SIZE, MODS_KEYS, type FighterState, type Inventory } from '../sim';
import { damageMultiplier, effectMultiplier, loadTuningData } from '../tuning';
import { characterSheet, modSources } from './characterSheet';

const tuning = loadTuningData();
const [W0] = Object.keys(tuning.weapons) as [string];
const STRENGTH = tuning.upgrades.upgrades.findIndex((u) => u.name === 'Strength');

function fighter(inv: Partial<Inventory> = {}): FighterState {
  const f = createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:4242', teams: [0, 0, ...Array<number>(MAX_TEAM_SIZE).fill(1)] }).duel.fighters[0]!;
  return holdInventory(f, { ...f.inventory!, weapons: [gradeOneItem(W0)], weapon: 0, relics: [], belt: [], bag: [], ...inv }, tuning);
}

const stat = (f: FighterState, key: string) => characterSheet(f, tuning).find((s) => s.key === key);

describe('the character sheet', () => {
  it("lists sources whose fold is the inventory's own Mods", () => {
    const upgrades = Array.from({ length: STRENGTH + 1 }, (_, k) => (k === STRENGTH ? 2 : 0));
    const inv: Inventory = {
      weapons: [{ name: W0, grade: 2, enchants: [{ name: 'Whetstone', grade: 3 }] }],
      weapon: 0,
      relics: [gradeOneItem('Glass Cannon'), { name: 'Vital Charm', grade: 2 }, gradeOneItem('Steel Boots')],
      throwable: { name: 'Throwing Spear', grade: 3 },
      belt: [],
      bag: [],
      upgrades,
    };
    const folded = foldMods(modSources(tuning, inv));
    const actual = inventoryMods(tuning, inv);
    for (const key of MODS_KEYS) expect(folded[key]).toBeCloseTo(actual[key], 9);
  });

  it('names every source of the damage: the Weapon base, Relics, the Grade, an enchantment and an Upgrade', () => {
    const upgrades = Array.from({ length: STRENGTH + 1 }, (_, k) => (k === STRENGTH ? 1 : 0));
    const f = fighter({ weapons: [{ name: W0, grade: 2, enchants: [gradeOneItem('Whetstone')] }], relics: [gradeOneItem('Glass Cannon')], upgrades });
    const damage = stat(f, 'damage')!;
    const base = tuning.weapons[W0]!.damage;
    expect(damage.value).toBe(String(Number((base * f.mods!.damage).toFixed(1))));
    expect(damage.lines[0]).toBe(`${W0} +2: ${base} base`);
    expect(damage.lines).toContain('Glass Cannon: +30% damage');
    expect(damage.lines).toContain('✦ Whetstone (enchantment): +10% damage');
    expect(damage.lines.some((l) => l.startsWith('↳ Grade +2: +'))).toBe(true);
    expect(damage.lines).toContain(`Strength 1/${tuning.upgrades.upgrades[STRENGTH]!.costs.length} (Upgrade): +10% damage`);
    expect(damage.lines.some((l) => l.startsWith('Multiplied together: ×'))).toBe(true);
  });

  describe('names the wielded Weapon once, with its Grade', () => {
    const LONGSWORD = 'Longsword';
    const own = tuning.weapons[LONGSWORD]!.loot!.effects.damage!;
    const ownWords = (g: number) => `+${Math.round((1 + (own - 1) * effectMultiplier(tuning.dungeon.loot.grade, g) - 1) * 100)}% damage`;
    const gradeWords = (g: number) => `+${Math.round((damageMultiplier(tuning.dungeon.loot.grade, g) - 1) * 100)}% damage`;
    const base = tuning.weapons[LONGSWORD]!.damage;
    const lines = (inv: Partial<Inventory>) => stat(fighter(inv), 'damage')!.lines;

    it('at Grade 1: its plain name, its own effect under it, no Grade line', () => {
      const l = lines({ weapons: [gradeOneItem(LONGSWORD)] });
      expect(l.slice(0, 2)).toEqual([`${LONGSWORD}: ${base} base`, `↳ ${ownWords(1)}`]);
      expect(l.some((x) => x.includes('Grade'))).toBe(false);
    });

    it('at Grade 7: "Longsword +7", with its own effect and its Grade damage as sub-lines', () => {
      const l = lines({ weapons: [{ name: LONGSWORD, grade: 7 }] });
      expect(l.slice(0, 3)).toEqual([`${LONGSWORD} +7: ${base} base`, `↳ ${ownWords(7)}`, `↳ Grade +7: ${gradeWords(7)}`]);
      expect(l.filter((x) => x.startsWith(LONGSWORD))).toHaveLength(1);
    });

    it('enchanted at Grade 7: then each enchanted Relic by its own name and Grade', () => {
      const f = fighter({ weapons: [{ name: LONGSWORD, grade: 7, enchants: [{ name: 'Whetstone', grade: 3 }, gradeOneItem('Glass Cannon')] }] });
      const l = stat(f, 'damage')!.lines;
      expect(l[0]).toBe(`${LONGSWORD} +7: ${base} base`);
      expect(l[2]).toBe(`↳ Grade +7: ${gradeWords(7)}`);
      expect(l[3]).toMatch(/^✦ Whetstone \+3 \(enchantment\): \+\d+% damage$/);
      expect(l[4]).toBe('✦ Glass Cannon (enchantment): +30% damage');
      expect(l.filter((x) => x.startsWith(LONGSWORD))).toHaveLength(1);
      expect(stat(f, 'maxHp')!.lines.some((x) => x.startsWith(LONGSWORD))).toBe(false);
    });

    it('names a Throwable once too, its Grade damage under its base line', () => {
      const l = stat(fighter({ throwable: { name: 'Throwing Spear', grade: 3 } }), 'daggerDamage')!.lines;
      expect(l[0]).toMatch(/^Throwing Spear \+3: [\d.]+ base$/);
      expect(l[1]).toMatch(/^↳ Grade \+3: \+\d+% Throwable damage$/);
      expect(l.filter((x) => x.startsWith('Throwing Spear'))).toHaveLength(1);
    });
  });

  it('shows max HP from its base and each share', () => {
    const f = fighter({ relics: [gradeOneItem('Vital Charm')] });
    const hp = stat(f, 'maxHp')!;
    expect(hp.value).toBe(String(Math.round(tuning.fighter.maxHp * 1.2)));
    expect(hp.lines).toEqual([`Base: ${tuning.fighter.maxHp}`, 'Vital Charm: +20% max HP', `${tuning.fighter.maxHp} × 1.2 = ${tuning.fighter.maxHp * 1.2}`]);
    expect(stat(fighter(), 'maxHp')!.lines).toContain('Nothing you hold changes this');
  });

  it('adds a row for another Mod only while something changes it', () => {
    expect(stat(fighter(), 'kickPush')).toBeUndefined();
    expect(stat(fighter(), 'knockdownTaken')).toBeUndefined();
    expect(stat(fighter(), 'damageTaken')).toBeUndefined();
    expect(stat(fighter({ relics: [gradeOneItem('Iron Plate')] }), 'damageTaken')).toMatchObject({ value: '×0.9', lines: ['Iron Plate: -10% damage taken', 'Lower is better'] });
    const f = fighter({ relics: [gradeOneItem('Steel Boots'), gradeOneItem('Buckler Rim'), gradeOneItem('Iron Pauldron')] });
    expect(stat(f, 'kickPush')).toMatchObject({ value: '+100%', lines: ['Steel Boots: +100% kick push', 'Higher is better'] });
    expect(stat(f, 'knockdownTaken')).toMatchObject({ label: 'Knockdown resist', value: '50%' });
    expect(stat(f, 'poise')).toMatchObject({ value: '2 hits' });
    expect(stat(fighter({ relics: [gradeOneItem('Wreath of Wrath')] }), 'rageGain')).toMatchObject({ label: 'Rage gained', value: '+40%', lines: ['Wreath of Wrath: +40% Rage gained', 'Higher is better'] });
  });

  it('always shows the kick damage, a knockdown\'s, with a shove\'s in its tooltip', () => {
    const { knockdownDamage, shoveDamage } = tuning.kick;
    expect(stat(fighter(), 'kickDamage')).toMatchObject({
      value: String(knockdownDamage),
      lines: [`Kick: ${knockdownDamage} base on a knockdown, ${shoveDamage} on a shove`, 'Nothing you hold changes this'],
    });
    const boots = stat(fighter({ relics: [gradeOneItem('Steel Boots')] }), 'kickDamage')!;
    expect(boots.value).toBe(String(knockdownDamage * 1.5));
    expect(boots.lines).toEqual([
      `Kick: ${knockdownDamage} base on a knockdown, ${shoveDamage} on a shove`,
      'Steel Boots: +50% kick damage',
      `×1.5: ${knockdownDamage * 1.5} on a knockdown, ${shoveDamage * 1.5} on a shove`,
    ]);
  });

  it('is empty for a Fighter with no inventory', () => {
    const { inventory: _gone, ...bare } = fighter();
    expect(characterSheet(bare, tuning)).toEqual([]);
    expect(characterSheet(undefined, tuning)).toEqual([]);
  });
});
