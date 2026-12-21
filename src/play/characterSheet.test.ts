import { describe, expect, it } from 'vitest';
import { commonItem, createMatch, foldMods, holdInventory, inventoryMods, MAX_TEAM_SIZE, MODS_KEYS, type FighterState, type Inventory } from '../sim';
import { loadTuningData } from '../tuning';
import { characterSheet, modSources } from './characterSheet';

const tuning = loadTuningData();
const [W0] = Object.keys(tuning.weapons) as [string];
const STRENGTH = tuning.upgrades.upgrades.findIndex((u) => u.name === 'Strength');

function fighter(inv: Partial<Inventory> = {}): FighterState {
  const f = createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:4242', teams: [0, 0, ...Array<number>(MAX_TEAM_SIZE).fill(1)] }).duel.fighters[0]!;
  return holdInventory(f, { ...f.inventory!, weapons: [commonItem(W0)], weapon: 0, relics: [], belt: [], bag: [], ...inv }, tuning);
}

const stat = (f: FighterState, key: string) => characterSheet(f, tuning).find((s) => s.key === key);

describe('the character sheet', () => {
  it("lists sources whose fold is the inventory's own Mods", () => {
    const upgrades = Array.from({ length: STRENGTH + 1 }, (_, k) => (k === STRENGTH ? 2 : 0));
    const inv: Inventory = {
      weapons: [{ name: W0, rarity: 'Rare', enchants: [{ name: 'Whetstone', rarity: 'Legendary' }] }],
      weapon: 0,
      relics: [commonItem('Glass Cannon'), { name: 'Vital Charm', rarity: 'Rare' }, commonItem('Steel Boots')],
      throwable: { name: 'Throwing Spear', rarity: 'Legendary' },
      belt: [],
      bag: [],
      upgrades,
    };
    const folded = foldMods(modSources(tuning, inv));
    const actual = inventoryMods(tuning, inv);
    for (const key of MODS_KEYS) expect(folded[key]).toBeCloseTo(actual[key], 9);
  });

  it('names every source of the damage: the Weapon base, Relics, the Rarity, an enchantment and an Upgrade', () => {
    const upgrades = Array.from({ length: STRENGTH + 1 }, (_, k) => (k === STRENGTH ? 1 : 0));
    const f = fighter({ weapons: [{ name: W0, rarity: 'Rare', enchants: [commonItem('Whetstone')] }], relics: [commonItem('Glass Cannon')], upgrades });
    const damage = stat(f, 'damage')!;
    const base = tuning.weapons[W0]!.damage;
    expect(damage.value).toBe(String(Number((base * f.mods!.damage).toFixed(1))));
    expect(damage.lines[0]).toBe(`Enchanted ${W0}: ${base} base`);
    expect(damage.lines).toContain('Glass Cannon: +30% damage');
    expect(damage.lines).toContain('✦ Whetstone (enchantment): +10% damage');
    expect(damage.lines.some((l) => l.startsWith(`Rare Enchanted ${W0}: +`))).toBe(true);
    expect(damage.lines).toContain(`Strength 1/${tuning.upgrades.upgrades[STRENGTH]!.costs.length} (Upgrade): +10% damage`);
    expect(damage.lines.some((l) => l.startsWith('Multiplied together: ×'))).toBe(true);
  });

  it('shows max HP from its base and each share', () => {
    const f = fighter({ relics: [commonItem('Vital Charm')] });
    const hp = stat(f, 'maxHp')!;
    expect(hp.value).toBe(String(Math.round(tuning.fighter.maxHp * 1.2)));
    expect(hp.lines).toEqual([`Base: ${tuning.fighter.maxHp}`, 'Vital Charm: +20% max HP', `${tuning.fighter.maxHp} × 1.2 = ${tuning.fighter.maxHp * 1.2}`]);
    expect(stat(fighter(), 'maxHp')!.lines).toContain('Nothing you hold changes this');
  });

  it('adds a row for another Mod only while something changes it', () => {
    expect(stat(fighter(), 'kickPush')).toBeUndefined();
    expect(stat(fighter(), 'knockdownTaken')).toBeUndefined();
    expect(stat(fighter(), 'damageTaken')).toBeUndefined();
    expect(stat(fighter({ relics: [commonItem('Iron Plate')] }), 'damageTaken')).toMatchObject({ value: '×0.9', lines: ['Iron Plate: -10% damage taken', 'Lower is better'] });
    const f = fighter({ relics: [commonItem('Steel Boots'), commonItem('Buckler Rim'), commonItem('Iron Pauldron')] });
    expect(stat(f, 'kickPush')).toMatchObject({ value: '+100%', lines: ['Steel Boots: +100% kick push', 'Higher is better'] });
    expect(stat(f, 'knockdownTaken')).toMatchObject({ label: 'Knockdown resist', value: '50%' });
    expect(stat(f, 'poise')).toMatchObject({ value: '2 hits' });
  });

  it('always shows the kick damage, a knockdown\'s, with a shove\'s in its tooltip', () => {
    const { knockdownDamage, shoveDamage } = tuning.kick;
    expect(stat(fighter(), 'kickDamage')).toMatchObject({
      value: String(knockdownDamage),
      lines: [`Kick: ${knockdownDamage} base on a knockdown, ${shoveDamage} on a shove`, 'Nothing you hold changes this'],
    });
    const boots = stat(fighter({ relics: [commonItem('Steel Boots')] }), 'kickDamage')!;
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
