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

  it('parses grade.effectStep and damageStep, and refuses a missing, negative or non-finite step or a retired per-Grade table', () => {
    expect(tuning.dungeon.loot.grade.effectStep).toBe(0.5);
    expect(tuning.dungeon.loot.grade.damageStep).toBe(0.15);
    const with_ = (patch: object) => {
      const d = raw() as unknown as { loot: Record<string, unknown> };
      return parse({ ...d, loot: { ...d.loot, grade: { ...tuning.dungeon.loot.grade, ...patch } } }).loot.grade;
    };
    expect(with_({ effectStep: 0, damageStep: 0 })).toMatchObject({ effectStep: 0, damageStep: 0 });
    expect(() => with_({ effectStep: undefined })).toThrow(/effectStep must be a finite number, 0 or more/);
    expect(() => with_({ effectStep: -0.5 })).toThrow(/effectStep/);
    expect(() => with_({ damageStep: Infinity })).toThrow(/damageStep must be a finite number/);
    expect(() => with_({ damageStep: '0.15' })).toThrow(/damageStep/);
    expect(() => with_({ multipliers: [1, 1.5, 2] })).toThrow(/multipliers is retired: .*effectStep/);
    expect(() => with_({ weaponDamage: [1, 1.15, 1.3] })).toThrow(/weaponDamage is retired: .*damageStep/);
    expect(() => with_({ combineFail: 10 })).toThrow(/combineFail is retired: .*strike/);
    expect(() => with_({ enchantFail: 10 })).toThrow(/enchantFail is retired: .*strike/);
  });

  it('parses the hammer strikes, and refuses a bad window or shrink or a retired fail curve', () => {
    const g = tuning.dungeon.loot.grade;
    expect(g.strike).toEqual({ window: 300, shrink: 0.91 });
    const with_ = (patch: object) => {
      const d = raw() as unknown as { loot: Record<string, unknown> };
      return parse({ ...d, loot: { ...d.loot, grade: { ...g, ...patch } } }).loot.grade;
    };
    expect(with_({ strike: { window: 400, shrink: 1 } }).strike).toEqual({ window: 400, shrink: 1 });
    expect(() => with_({ strike: undefined })).toThrow(/strike/);
    for (const window of [0, -1, 401, '300', undefined]) expect(() => with_({ strike: { window, shrink: 1 } }), String(window)).toThrow(/strike\.window must be/);
    for (const shrink of [0, 1.1, '1', undefined]) expect(() => with_({ strike: { window: 300, shrink } }), String(shrink)).toThrow(/strike\.shrink must be/);
    for (const key of ['failBase', 'failPerGrade', 'failCap', 'enchantFailBase', 'enchantFailPerGrade', 'enchantFailCap']) expect(() => with_({ [key]: 5 }), key).toThrow(/is retired: .*strike/);
  });

  it('parses grade.drop, the steps, the minimum bonuses and carried, and refuses each bad one', () => {
    const r = tuning.dungeon.loot.grade;
    expect([r.drop, r.eliteTierStep, r.bossMinBonus, r.pedestalMinBonus, r.carried, r.bossCarriedStep]).toEqual([{ base: [1, 1, 1], perTierPast: 1, bonus: [[80, 18, 2], [60, 32, 8], [40, 45, 15]] }, 1, 1, 1, [1, 2, 3], 1]);
    const with_ = (patch: object) => {
      const d = raw() as unknown as { loot: Record<string, unknown> };
      return parse({ ...d, loot: { ...d.loot, grade: { ...r, ...patch } } }).loot.grade;
    };
    const drop = (patch: object) => with_({ drop: { ...r.drop, ...patch } });
    expect(with_({ drop: { base: [1, 2, 3], perTierPast: 0, bonus: [[70, 22, 8]] }, eliteTierStep: 0, bossMinBonus: 0, pedestalMinBonus: 3, carried: [7], bossCarriedStep: 0 })).toMatchObject({ drop: { base: [1, 2, 3], perTierPast: 0, bonus: [[70, 22, 8]] }, eliteTierStep: 0, bossMinBonus: 0, pedestalMinBonus: 3, carried: [7] });
    // A bonus row of any length, from one weight.
    expect(drop({ bonus: [[1], [0, 0, 0, 0, 0, 1]] }).drop.bonus).toEqual([[1], [0, 0, 0, 0, 0, 1]]);
    expect(() => drop({ bonus: [[80, -1, 2]] })).toThrow(/drop\.bonus\[0\]\[1\] must be a whole number, 0 or more/);
    expect(() => drop({ bonus: [[0, 0, 0]] })).toThrow(/drop\.bonus\[0\] must have a weight above 0/);
    expect(() => drop({ bonus: [[80, 1.5, 2]] })).toThrow(/drop\.bonus\[0\]\[1\] must be a whole number/);
    expect(() => drop({ bonus: [[]] })).toThrow(/drop\.bonus\[0\] must hold at least one weight/);
    expect(() => drop({ bonus: [] })).toThrow(/drop\.bonus must hold at least one row/);
    expect(() => drop({ bonus: undefined })).toThrow(/drop\.bonus must be an array/);
    expect(() => drop({ base: [1, 0] })).toThrow(/drop\.base\[1\] must be a Grade/);
    expect(() => drop({ base: [1.5] })).toThrow(/drop\.base\[0\] must be a Grade/);
    expect(() => drop({ base: [] })).toThrow(/drop\.base must hold at least one Grade/);
    expect(() => drop({ perTierPast: -1 })).toThrow(/drop\.perTierPast must be a whole number, 0 or more/);
    expect(() => drop({ perTierPast: 0.5 })).toThrow(/drop\.perTierPast must be a whole number/);
    expect(() => with_({ drop: undefined })).toThrow(/grade\.drop/);
    expect(() => with_({ bossMinBonus: -1 })).toThrow(/bossMinBonus must be a whole number, 0 or more/);
    expect(() => with_({ bossMinBonus: 'Rare' })).toThrow(/bossMinBonus must be a whole number/);
    expect(() => with_({ pedestalMinBonus: undefined })).toThrow(/pedestalMinBonus/);
    expect(() => with_({ carried: [1, 0] })).toThrow(/carried\[1\] must be a Grade/);
    expect(() => with_({ carried: [1, 1.5] })).toThrow(/carried\[1\]/);
    expect(() => with_({ eliteTierStep: 1.5 })).toThrow(/eliteTierStep must be a whole number/);
    expect(() => with_({ eliteTierStep: -1 })).toThrow(/eliteTierStep must be a whole number/);
    expect(() => with_({ bossCarriedStep: 0.5 })).toThrow(/bossCarriedStep must be a whole number/);
    expect(() => with_({ bossCarriedStep: -1 })).toThrow(/bossCarriedStep/);
    expect(() => with_({ enchanted: [0, 120] })).toThrow(/enchanted\[1\] must be at most 100/);
    expect(with_({ enchanted: undefined }).enchanted).toEqual([]);
  });

  it('refuses the drop keys Stage 4 retired, pointing to the plan', () => {
    const d = raw() as unknown as { loot: { grade: Record<string, unknown> } };
    const old = (patch: object) => () => parse({ ...d, loot: { ...d.loot, grade: { ...d.loot.grade, ...patch } } });
    expect(old({ odds: [[80, 18, 2], [60, 32, 8], [40, 45, 15]] })).toThrow(/grade\.odds is retired: .*use drop\.base and drop\.bonus \(docs\/plans\/item-grades\.md, Stage 4/);
    expect(old({ bossMin: 2 })).toThrow(/grade\.bossMin is retired: .*use bossMinBonus \(docs\/plans\/item-grades\.md, Stage 4/);
    expect(old({ pedestalMin: 2 })).toThrow(/grade\.pedestalMin is retired: .*use pedestalMinBonus \(docs\/plans\/item-grades\.md, Stage 4/);
  });

  it('loads the repo file: the Run numbers, the inventory sizes and the loot', () => {
    const d = tuning.dungeon;
    expect([d.stairsSeconds, d.fadeSeconds, d.revive, d.restRevive, d.restHeal]).toEqual([1.5, 1, 0.25, 0.75, 1]);
    // Tuning Data from before restRevive: a fire revives at `revive`.
    const { restRevive: _, ...old } = raw() as Record<string, unknown>;
    expect(parse(old).restRevive).toBe(0.25);
    expect(d.inventory).toEqual({ weapons: 2, relics: 3, belt: 3, bag: 8 });
    expect(d.loot).toEqual({ weights: { Relic: 4, Weapon: 1.5, Consumable: 1.2, Potion: 0.8, Throwable: 0.5 }, drops: { Fight: 1, Elite: 1, Boss: 2 }, pedestals: 3, otherSpecial: 50, ownWeapon: { Fight: 25, Elite: 50, Boss: 100 }, grade: { effectStep: 0.5, damageStep: 0.15, drop: { base: [1, 1, 1], perTierPast: 1, bonus: [[80, 18, 2], [60, 32, 8], [40, 45, 15]] }, eliteTierStep: 1, bossMinBonus: 1, pedestalMinBonus: 1, carried: [1, 2, 3], bossCarriedStep: 1, strike: { window: 300, shrink: 0.91 }, enchanted: [0, 5, 12] } });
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
    expect(parse(raw()).loot.otherSpecial).toBe(50);
    expect(() => parse({ ...raw(), loot: { ...tuning.dungeon.loot, otherSpecial: 101 } })).toThrow(/otherSpecial/);
    // How often a rank's first drop is a rare enemy's own Weapon: absent, never.
    expect(() => parse({ ...raw(), loot: { ...tuning.dungeon.loot, ownWeapon: { Fight: 1, Elite: 2 } } })).toThrow(/ownWeapon\.Boss/);
    expect(() => parse({ ...raw(), loot: { ...tuning.dungeon.loot, ownWeapon: { Fight: 1, Elite: 101, Boss: 1 } } })).toThrow(/ownWeapon\.Elite/);
    const { ownWeapon: _own, ...bare } = tuning.dungeon.loot;
    expect(parse({ ...raw(), loot: bare }).loot.ownWeapon).toEqual({ Fight: 0, Elite: 0, Boss: 0 });
    const loot = (patch: object) => ({ ...raw(), loot: { weights: { Relic: 4, Weapon: 1 }, drops: { Fight: 1, Elite: 0, Boss: 2 }, pedestals: 3, grade: tuning.dungeon.loot.grade, ...patch } });
    expect(() => parse({ ...raw(), loot: undefined })).toThrow(/dungeon\.loot/);
    expect(() => parse(loot({ weights: { Relic: 0, Weapon: 0 } }))).toThrow(/weights/);
    expect(() => parse(loot({ weights: { Relic: -1, Weapon: 1 } }))).toThrow(/weights\.Relic/);
    expect(() => parse(loot({ weights: { Relic: 1 } }))).toThrow(/weights\.Weapon/);
    // A Consumable weight left out is 0 (Tuning Data from before Consumables); one alone is enough.
    expect(parse(loot({ weights: { Relic: 0, Weapon: 2 } })).loot.weights).toEqual({ Relic: 0, Weapon: 2, Consumable: 0, Potion: 0, Throwable: 0 });
    expect(parse(loot({ weights: { Relic: 0, Weapon: 0, Consumable: 1 } })).loot.weights).toEqual({ Relic: 0, Weapon: 0, Consumable: 1, Potion: 0, Throwable: 0 });
    expect(parse(loot({ weights: { Relic: 0, Weapon: 0, Potion: 1 } })).loot.weights).toEqual({ Relic: 0, Weapon: 0, Consumable: 0, Potion: 1, Throwable: 0 });
    expect(() => parse(loot({ weights: { Relic: 1, Weapon: 1, Potion: -1 } }))).toThrow(/weights\.Potion/);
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
