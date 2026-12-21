import { describe, expect, it } from 'vitest';
import { loadTuningData, parseDungeon, tuningDataHash, type TuningData } from './index';

const tuning = loadTuningData();
const raw = () => JSON.parse(JSON.stringify(tuning.dungeon)) as Record<string, unknown> & { inventory: Record<string, unknown> };
const parse = (d: unknown) => parseDungeon(d);

describe('Dungeon Tuning Data (data/dungeon.json)', () => {
  it('refuses a leftOutWeapons key: every Weapon is loot, with a pointer to the plan', () => {
    expect(() => parse({ ...raw(), leftOutWeapons: ['Flail'] })).toThrow(/^dungeon\.leftOutWeapons is retired: every Weapon is loot \(docs\/plans\/loot-rarity\.md\)/);
    expect('leftOutWeapons' in tuning.dungeon).toBe(false);
  });

  it('parses grade.multipliers, and refuses a missing Grade, a multiplier below 1 or multipliers that fall', () => {
    expect(tuning.dungeon.loot.grade.multipliers).toEqual([1, 1.5, 2]);
    expect(tuning.dungeon.loot.grade.weaponDamage).toEqual([1, 1.15, 1.3]);
    const grade = (multipliers: unknown) => {
      const d = raw() as unknown as { loot: Record<string, unknown> };
      return parse({ ...d, loot: { ...d.loot, grade: multipliers === undefined ? undefined : { ...tuning.dungeon.loot.grade, multipliers } } });
    };
    expect(grade([1, 1, 3]).loot.grade.multipliers).toEqual([1, 1, 3]);
    expect(() => grade(undefined)).toThrow(/dungeon\.loot\.grade/);
    expect(() => grade([1, 1.5])).toThrow(/multipliers must be 3 numbers/);
    expect(() => grade({ Common: 1, Rare: 1.5, Legendary: 2 })).toThrow(/multipliers must be an array/);
    expect(() => grade([0.9, 1.5, 2])).toThrow(/multipliers\[0\] \(Grade 1\) must be at least 1/);
    expect(() => grade([1, 1.5, 1.2])).toThrow(/multipliers must not fall as the Grade rises/);
    expect(() => grade([1, Infinity, 2])).toThrow(/multipliers\[1\]/);
  });

  it('parses grade.weaponDamage, and refuses a missing Grade, a bonus below 1 or one that falls', () => {
    const bonus = (weaponDamage: unknown) => {
      const d = raw() as unknown as { loot: Record<string, unknown> };
      return parse({ ...d, loot: { ...d.loot, grade: { ...tuning.dungeon.loot.grade, weaponDamage } } });
    };
    expect(bonus([1, 1.2, 1.2]).loot.grade.weaponDamage).toEqual([1, 1.2, 1.2]);
    expect(() => bonus(undefined)).toThrow(/weaponDamage/);
    expect(() => bonus([1, 1.15])).toThrow(/weaponDamage must be 3 numbers/);
    expect(() => bonus([0.9, 1.15, 1.3])).toThrow(/weaponDamage\[0\] \(Grade 1\) must be at least 1/);
    expect(() => bonus([1, 1.3, 1.15])).toThrow(/weaponDamage must not fall as the Grade rises/);
  });

  it('parses grade.odds, the steps, the minimums and carried, and refuses each bad one', () => {
    const r = tuning.dungeon.loot.grade;
    expect([r.odds, r.eliteTierStep, r.bossMin, r.pedestalMin, r.carried, r.bossCarriedStep]).toEqual([[[80, 18, 2], [60, 32, 8], [40, 45, 15]], 1, 2, 2, [1, 2, 3], 1]);
    const with_ = (patch: object) => {
      const d = raw() as unknown as { loot: Record<string, unknown> };
      return parse({ ...d, loot: { ...d.loot, grade: { ...r, ...patch } } }).loot.grade;
    };
    expect(with_({ odds: [[0, 0, 1]], eliteTierStep: 0, bossMin: 3, carried: [3], bossCarriedStep: 0 })).toMatchObject({ odds: [[0, 0, 1]], eliteTierStep: 0, bossMin: 3 });
    expect(() => with_({ odds: [[80, -1, 2]] })).toThrow(/odds\[0\]\[1\] must be a whole number, 0 or more/);
    expect(() => with_({ odds: [[0, 0, 0]] })).toThrow(/odds\[0\] must have a weight above 0/);
    expect(() => with_({ odds: [[80, 1.5, 2]] })).toThrow(/odds\[0\]\[1\] must be a whole number/);
    expect(() => with_({ odds: [[80, 20]] })).toThrow(/odds\[0\] must be 3 weights/);
    expect(() => with_({ odds: undefined })).toThrow(/grade\.odds must be an array/);
    expect(() => with_({ bossMin: 'Rare' })).toThrow(/bossMin must be a Grade, a whole number from 1 to 3/);
    expect(() => with_({ bossMin: 4 })).toThrow(/bossMin must be a Grade/);
    expect(() => with_({ bossMin: 0 })).toThrow(/bossMin must be a Grade/);
    expect(() => with_({ pedestalMin: undefined })).toThrow(/pedestalMin/);
    expect(() => with_({ carried: [1, 1.5] })).toThrow(/carried\[1\]/);
    expect(() => with_({ eliteTierStep: 1.5 })).toThrow(/eliteTierStep must be a whole number/);
    expect(() => with_({ eliteTierStep: -1 })).toThrow(/eliteTierStep must be a whole number/);
    expect(() => with_({ bossCarriedStep: 0.5 })).toThrow(/bossCarriedStep must be a whole number/);
    expect(() => with_({ bossCarriedStep: -1 })).toThrow(/bossCarriedStep/);
    expect(() => with_({ combineFail: 101 })).toThrow(/combineFail must be at most 100/);
    expect(() => with_({ combineFail: 2.5 })).toThrow(/combineFail must be a whole number/);
    expect(with_({ combineFail: undefined }).combineFail).toBe(0);
    expect(() => with_({ enchantFail: 101 })).toThrow(/enchantFail must be at most 100/);
    expect(with_({ enchantFail: undefined }).enchantFail).toBe(0);
    expect(() => with_({ enchanted: [0, 120] })).toThrow(/enchanted\[1\] must be at most 100/);
    expect(with_({ enchanted: undefined }).enchanted).toEqual([]);
  });

  it('loads the repo file: the Run numbers, the inventory sizes and the loot', () => {
    const d = tuning.dungeon;
    expect([d.stairsSeconds, d.fadeSeconds, d.revive, d.restRevive, d.restHeal]).toEqual([1.5, 1, 0.25, 0.75, 1]);
    // Tuning Data from before restRevive: a fire revives at `revive`.
    const { restRevive: _, ...old } = raw() as Record<string, unknown>;
    expect(parse(old).restRevive).toBe(0.25);
    expect(d.inventory).toEqual({ weapons: 2, relics: 3, belt: 3, bag: 8 });
    expect(d.loot).toEqual({ weights: { Relic: 4, Weapon: 1.5, Consumable: 2, Throwable: 0.5 }, drops: { Fight: 1, Elite: 1, Boss: 2 }, pedestals: 3, grade: { multipliers: [1, 1.5, 2], weaponDamage: [1, 1.15, 1.3], odds: [[80, 18, 2], [60, 32, 8], [40, 45, 15]], eliteTierStep: 1, bossMin: 2, pedestalMin: 2, carried: [1, 2, 3], bossCarriedStep: 1, combineFail: 10, enchantFail: 10, enchanted: [0, 5, 12] } });
    // Parsing its own output gives it back (the Editor reparses loaded Tuning Data).
    expect(parse(d)).toEqual(d);
    // The retired Hall graph's keys are gone.
    for (const key of ['floors', 'perPlayerHp', 'depthHp', 'doorSeconds', 'hallFadeSeconds']) expect(key in d, key).toBe(false);
  });

  it('refuses bad Run numbers', () => {
    expect(() => parse({ ...raw(), stairsSeconds: 0 })).toThrow(/stairsSeconds/);
    expect(() => parse({ ...raw(), fadeSeconds: -1 })).toThrow(/fadeSeconds/);
    expect(() => parse({ ...raw(), revive: 0 })).toThrow(/revive/);
    expect(() => parse({ ...raw(), revive: 1.5 })).toThrow(/revive/);
    expect(() => parse({ ...raw(), restHeal: 1.5 })).toThrow(/restHeal/);
    expect(() => parse({ ...raw(), restRevive: 0 })).toThrow(/restRevive/);
    expect(() => parse({ ...raw(), restRevive: 1.5 })).toThrow(/restRevive/);
    expect(() => parse({ ...raw(), inventory: { weapons: 0, relics: 3, belt: 2, bag: 8 } })).toThrow(/inventory\.weapons/);
    expect(() => parse({ ...raw(), inventory: { weapons: 2, relics: 3, bag: 8 } })).toThrow(/inventory\.belt/);
    expect(() => parse({ ...raw(), inventory: { weapons: 2, relics: 6.5, belt: 2, bag: 8 } })).toThrow(/inventory\.relics/);
    expect(() => parse({ ...raw(), inventory: { weapons: 2, relics: 3, belt: 2, bag: -1 } })).toThrow(/inventory\.bag/);
  });

  it('refuses a missing or bad loot: weights, drops per rank and pedestals', () => {
    const loot = (patch: object) => ({ ...raw(), loot: { weights: { Relic: 4, Weapon: 1 }, drops: { Fight: 1, Elite: 0, Boss: 2 }, pedestals: 3, grade: tuning.dungeon.loot.grade, ...patch } });
    expect(() => parse({ ...raw(), loot: undefined })).toThrow(/dungeon\.loot/);
    expect(() => parse(loot({ weights: { Relic: 0, Weapon: 0 } }))).toThrow(/weights/);
    expect(() => parse(loot({ weights: { Relic: -1, Weapon: 1 } }))).toThrow(/weights\.Relic/);
    expect(() => parse(loot({ weights: { Relic: 1 } }))).toThrow(/weights\.Weapon/);
    // A Consumable weight left out is 0 (Tuning Data from before Consumables); one alone is enough.
    expect(parse(loot({ weights: { Relic: 0, Weapon: 2 } })).loot.weights).toEqual({ Relic: 0, Weapon: 2, Consumable: 0, Throwable: 0 });
    expect(parse(loot({ weights: { Relic: 0, Weapon: 0, Consumable: 1 } })).loot.weights).toEqual({ Relic: 0, Weapon: 0, Consumable: 1, Throwable: 0 });
    expect(() => parse(loot({ weights: { Relic: 1, Weapon: 1, Consumable: -1 } }))).toThrow(/weights\.Consumable/);
    expect(() => parse(loot({ drops: { Fight: 5, Elite: 0, Boss: 2 } }))).toThrow(/drops\.Fight/);
    expect(() => parse(loot({ drops: { Fight: 1, Elite: 0.5, Boss: 2 } }))).toThrow(/drops\.Elite/);
    expect(() => parse(loot({ drops: { Fight: 1, Elite: 0 } }))).toThrow(/drops\.Boss/);
    expect(() => parse(loot({ pedestals: 0 }))).toThrow(/pedestals/);
    expect(() => parse(loot({ pedestals: 5 }))).toThrow(/pedestals/);
  });

  it('is in the Tuning Data hash: any change to it changes the hash', () => {
    const base = tuningDataHash(tuning);
    const d = tuning.dungeon;
    const changed = (dungeon: TuningData['dungeon']) => tuningDataHash({ ...tuning, dungeon });
    expect(changed({ ...d, stairsSeconds: d.stairsSeconds + 0.5 })).not.toBe(base);
    expect(changed({ ...d, restHeal: d.restHeal / 2 })).not.toBe(base);
    expect(changed({ ...d, loot: { ...d.loot, drops: { ...d.loot.drops, Boss: 1 } } })).not.toBe(base);
  });
});
