import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { createMatch, MAX_TEAM_SIZE } from './match';
import { addItem, bagOnly, combineItems, combineRefusal, commonItem, holdInventory, inventoryMods, inventorySees, isEnchant, itemKind, placeItem, relicMods, spendConsumable, startingInventory, useCombine, useInventory, wieldSlot, withStartingRelics, xpSpent, type Inventory, type Item } from './inventory';
import type { InventoryCombine, InventoryPlace } from './intent';

const tuning = loadTuningData();
const sizes = tuning.dungeon.inventory;
const rare = (name: string): Item => ({ name, rarity: 'Rare' });
/** An inventory with `relics` in its Relic slots (the `equipped` ones; the others in the bag). */
const held = (relics: readonly Item[], equipped: readonly number[]): Inventory => ({
  ...startingInventory('Arming Sword'),
  relics: relics.filter((_, k) => equipped.includes(k)),
  bag: relics.filter((_, k) => !equipped.includes(k)),
});
const POTION = tuning.consumables[0]!.name;

describe('inventorySees', () => {
  it("sees view cones only while Thief's Goggles are equipped, and they change no Mod", () => {
    const goggles = commonItem("Thief's Goggles");
    expect(inventorySees(tuning, held([goggles], [0]), 'viewCones')).toBe(true);
    expect(inventorySees(tuning, held([goggles], []), 'viewCones')).toBe(false);
    expect(inventorySees(tuning, held([commonItem('Whetstone')], [0]), 'viewCones')).toBe(false);
    expect(inventoryMods(tuning, held([goggles], [0]))).toEqual(inventoryMods(tuning, held([], [])));
  });
});

describe('inventoryMods', () => {
  it('stacks two Whetstones of different Rarity: Common 1.1 times Rare 1.15', () => {
    const mods = inventoryMods(tuning, held([commonItem('Whetstone'), rare('Whetstone')], [0, 1]));
    expect(mods.damage).toBeCloseTo(1.1 * 1.15, 12);
  });

  it('equals relicMods of the names for an all-Common inventory, bit for bit, plus the Common Arming Sword\'s own effect', () => {
    const names = tuning.relics.slice(0, 3).map((r) => r.name);
    const relics = relicMods(tuning, names);
    expect(inventoryMods(tuning, held(names.map(commonItem), [0, 1, 2]))).toEqual({ ...relics, blockImpactTaken: relics.blockImpactTaken * 0.85 });
  });

  it('scales a Rare Vital Charm: holdInventory raises max HP by 30%', () => {
    const f = createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:4242', teams: [0, 0, ...Array<number>(MAX_TEAM_SIZE).fill(1)] }).duel.fighters[0]!;
    const armed = holdInventory(f, held([rare('Vital Charm')], [0]), tuning);
    expect(armed.maxHp).toBeCloseTo(tuning.fighter.maxHp * 1.3, 9);
  });
});

describe('a Weapon in hand', () => {
  const fighter = () => createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:4242', teams: [0, 0, ...Array<number>(MAX_TEAM_SIZE).fill(1)] }).duel.fighters[0]!;
  const weaponsOf = (...weapons: Item[]): Inventory => ({ ...startingInventory('Arming Sword'), weapons, weapon: 0 });
  const dagger = tuning.dagger.count;

  it('gives a Dagger its effects and a Throwing Dagger more; equipping the Arming Sword takes them away and gives Block Impact', () => {
    const f = fighter();
    expect(f.daggers).toBe(dagger);
    const inv = weaponsOf(commonItem('Dagger'), commonItem('Arming Sword'));
    const holding = holdInventory(f, inv, tuning);
    expect(holding.mods).toMatchObject({ daggers: 1, daggerDamage: 1.25, damage: 1, blockImpactTaken: 1 });
    expect(holding.daggers).toBe(dagger + 1);
    const { fighter: swapped } = useInventory(holding, { wield: 1 }, tuning);
    expect(swapped.weapon).toBe('Arming Sword');
    expect(swapped.mods).toMatchObject({ daggers: 0, daggerDamage: 1, blockImpactTaken: 0.85 });
    expect(swapped.daggers).toBe(dagger);
  });

  it('scales a Rare Longsword: its own effect by 1.5, then the Rarity damage 1.15', () => {
    expect(inventoryMods(tuning, weaponsOf(rare('Longsword'))).damage).toBeCloseTo(1.15 * 1.15, 12);
    expect(inventoryMods(tuning, weaponsOf({ name: 'Longsword', rarity: 'Legendary' })).damage).toBeCloseTo(1.2 * 1.3, 12);
    expect(inventoryMods(tuning, weaponsOf(commonItem('Longsword'))).damage).toBe(1.1);
  });

  it('puts the Rarity damage on damage only: a Rare Dagger\'s daggerDamage is 1.375', () => {
    const mods = inventoryMods(tuning, weaponsOf(rare('Dagger')));
    expect(mods.daggerDamage).toBeCloseTo(1 + 0.25 * 1.5, 12);
    expect(mods.damage).toBe(1.15);
    expect(mods.daggers).toBe(2);
  });

  it('folds the Relics first, then the Weapon: a Whetstone and a Longsword multiply to the same bits in the fixed order', () => {
    const inv: Inventory = { ...held([commonItem('Whetstone')], [0]), weapons: [commonItem('Longsword')], weapon: 0 };
    expect(inventoryMods(tuning, inv).damage).toBe(1.1 * 1.1 * 1);
  });
});

describe('withStartingRelics', () => {
  it('holds the names as Common Items', () => {
    expect(withStartingRelics(startingInventory('Halberd'), ['Whetstone'], tuning).relics).toEqual([commonItem('Whetstone')]);
    const many = withStartingRelics(startingInventory('Halberd'), ['Whetstone', 'Whetstone', 'Whetstone', 'Iron Plate', POTION], tuning);
    expect(many).toMatchObject({ relics: [commonItem('Whetstone'), commonItem('Whetstone'), commonItem('Whetstone')], bag: [commonItem('Iron Plate')], belt: [commonItem(POTION)] });
  });
});

describe('addItem', () => {
  it('refuses a Rare Consumable and puts a Common one on the belt', () => {
    const inv = startingInventory('Arming Sword');
    expect(addItem(inv, { kind: 'consumable', item: rare(POTION) }, sizes)).toBeNull();
    expect(addItem(inv, { kind: 'consumable', item: commonItem(POTION) }, sizes)!.belt).toEqual([commonItem(POTION)]);
  });

  it('equips into the first empty slot, then fills the bag, then refuses', () => {
    let inv: Inventory | null = startingInventory('Arming Sword');
    for (let k = 0; k < sizes.relics; k++) inv = addItem(inv!, { kind: 'relic', item: rare('Whetstone') }, sizes);
    expect(inv!.relics).toHaveLength(sizes.relics);
    expect(inv!.bag).toEqual([]);
    for (let k = 0; k < sizes.bag; k++) inv = addItem(inv!, { kind: 'relic', item: commonItem('Iron Plate') }, sizes);
    expect(inv!.bag).toHaveLength(sizes.bag);
    expect(addItem(inv!, { kind: 'relic', item: commonItem('Iron Plate') }, sizes)).toBeNull();
  });

  it('puts a second Weapon in the secondary slot, a third in the bag, and anything in the bag when it may not equip', () => {
    const two = addItem(startingInventory('Arming Sword'), { kind: 'weapon', item: commonItem('Halberd') }, sizes)!;
    expect(two.weapons).toEqual([commonItem('Arming Sword'), commonItem('Halberd')]);
    expect(addItem(two, { kind: 'weapon', item: commonItem('Dagger') }, sizes)!.bag).toEqual([commonItem('Dagger')]);
    expect(addItem(startingInventory('Arming Sword'), { kind: 'relic', item: commonItem('Whetstone') }, sizes, false)).toMatchObject({ relics: [], bag: [commonItem('Whetstone')] });
  });
});

describe('placeItem', () => {
  const kindOf = (name: string) => itemKind(tuning, name);
  const base: Inventory = { ...startingInventory('Arming Sword'), weapons: [commonItem('Arming Sword'), rare('Halberd')], bag: [commonItem('Whetstone'), null, commonItem(POTION), commonItem('Dagger')] };
  const place = (inv: Inventory, p: InventoryPlace) => placeItem(inv, p, sizes, kindOf);

  it('moves an item to an empty slot that takes it, and swaps with a full one', () => {
    const r = place(base, { from: { kind: 'bag', slot: 0 }, to: { kind: 'relic', slot: 1 } })!;
    expect(r.inventory.relics).toEqual([null, commonItem('Whetstone')]);
    expect(r.inventory.bag).toEqual([null, null, commonItem(POTION), commonItem('Dagger')]);
    const swapped = place(base, { from: { kind: 'bag', slot: 3 }, to: { kind: 'weapon', slot: 1 } })!.inventory;
    expect(swapped.weapons).toEqual([commonItem('Arming Sword'), commonItem('Dagger')]);
    expect(swapped.bag[3]).toEqual(rare('Halberd'));
  });

  it('refuses an item a slot does not take, either way of a swap', () => {
    expect(place(base, { from: { kind: 'bag', slot: 0 }, to: { kind: 'weapon', slot: 1 } })).toBeNull();
    expect(place(base, { from: { kind: 'bag', slot: 2 }, to: { kind: 'relic', slot: 0 } })).toBeNull();
    expect(place(base, { from: { kind: 'weapon', slot: 1 }, to: { kind: 'bag', slot: 0 } })).toBeNull();
    expect(place(base, { from: { kind: 'bag', slot: 2 }, to: { kind: 'belt', slot: 0 } })!.inventory.belt).toEqual([commonItem(POTION)]);
  });

  it('refuses an empty source, the slot itself, and a slot past its size', () => {
    expect(place(base, { from: { kind: 'bag', slot: 1 }, to: { kind: 'bag', slot: 0 } })).toBeNull();
    expect(place(base, { from: { kind: 'bag', slot: 0 }, to: { kind: 'bag', slot: 0 } })).toBeNull();
    expect(place(base, { from: { kind: 'bag', slot: 0 }, to: { kind: 'bag', slot: sizes.bag } })).toBeNull();
  });

  it('keeps the wielded Weapon in hand when the two Weapon slots swap', () => {
    const r = place(base, { from: { kind: 'weapon', slot: 0 }, to: { kind: 'weapon', slot: 1 } })!.inventory;
    expect(r.weapons).toEqual([rare('Halberd'), commonItem('Arming Sword')]);
    expect(r.weapons[r.weapon]).toEqual(commonItem('Arming Sword'));
  });

  it('wields the other Weapon when the wielded one leaves, and refuses to leave none', () => {
    const r = place(base, { from: { kind: 'weapon', slot: 0 }, to: { kind: 'bag', slot: 1 } })!.inventory;
    expect(r.weapon).toBe(1);
    expect(r.weapons).toEqual([null, rare('Halberd')]);
    expect(place(r, { from: { kind: 'weapon', slot: 1 }, to: 'drop' })).toBeNull();
    expect(place(startingInventory('Arming Sword'), { from: { kind: 'weapon', slot: 0 }, to: 'destroy' })).toBeNull();
  });

  it('takes an item out to drop or destroy it, the trailing empty slots cut', () => {
    const r = place(base, { from: { kind: 'bag', slot: 3 }, to: 'drop' })!;
    expect(r.removed).toEqual(commonItem('Dagger'));
    expect(r.inventory.bag).toEqual([commonItem('Whetstone'), null, commonItem(POTION)]);
  });

  it('swaps a Throwable into the Throwable slot, and takes it out back to the Throwing Daggers', () => {
    const spear = Object.keys(tuning.throwables).find((n) => itemKind(tuning, n) === 'throwable')!;
    const inv: Inventory = { ...base, bag: [rare(spear)] };
    const on = place(inv, { from: { kind: 'bag', slot: 0 }, to: { kind: 'throwable', slot: 0 } })!.inventory;
    expect(on.throwable).toEqual(rare(spear));
    expect(on.bag).toEqual([]);
    expect(place(on, { from: { kind: 'throwable', slot: 0 }, to: { kind: 'bag', slot: 2 } })!.inventory).not.toHaveProperty('throwable');
  });
});

describe('wieldSlot and bagOnly', () => {
  it('wields a filled slot not already wielded', () => {
    const inv: Inventory = { ...startingInventory('Arming Sword'), weapons: [commonItem('Arming Sword'), commonItem('Halberd')] };
    expect(wieldSlot(inv, 1)!.weapon).toBe(1);
    expect(wieldSlot(inv, 0)).toBeNull();
    expect(wieldSlot(startingInventory('Arming Sword'), 1)).toBeNull();
  });

  it('says a move stays in the bag only bag to bag or bag to destroy', () => {
    const bag = { kind: 'bag', slot: 0 } as const;
    expect(bagOnly({ from: bag, to: { kind: 'bag', slot: 1 } })).toBe(true);
    expect(bagOnly({ from: bag, to: 'destroy' })).toBe(true);
    expect(bagOnly({ from: bag, to: 'drop' })).toBe(false);
    expect(bagOnly({ from: bag, to: { kind: 'relic', slot: 0 } })).toBe(false);
  });
});

describe('useInventory', () => {
  const fighter = () => createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:4242', teams: [0, 0, ...Array<number>(MAX_TEAM_SIZE).fill(1)] }).duel.fighters[0]!;

  it('equips a Relic dragged from the bag: its effects follow', () => {
    const f = holdInventory(fighter(), { ...startingInventory('Arming Sword'), bag: [rare('Vital Charm')] }, tuning);
    const { fighter: on } = useInventory(f, { place: { from: { kind: 'bag', slot: 0 }, to: { kind: 'relic', slot: 0 } } }, tuning);
    expect(on.maxHp).toBeCloseTo(tuning.fighter.maxHp * 1.3, 9);
  });

  it('destroys an item for its Rarity\'s XP, counted as salvage against the XP spent', () => {
    const f = holdInventory(fighter(), { ...startingInventory('Arming Sword'), bag: [rare('Whetstone')] }, tuning);
    const used = useInventory(f, { place: { from: { kind: 'bag', slot: 0 }, to: 'destroy' } }, tuning);
    expect(used.destroyed).toEqual({ item: rare('Whetstone'), xp: tuning.upgrades.xp.destroy.Rare });
    expect(used.dropped).toBeNull();
    expect(used.fighter.inventory!.bag).toEqual([]);
    expect(xpSpent(tuning, used.fighter.inventory!)).toBe(-tuning.upgrades.xp.destroy.Rare);
  });

  it('drops an item with its kind; a busy Fighter may still move inside the bag but not equip', () => {
    const f = holdInventory(fighter(), { ...startingInventory('Arming Sword'), bag: [commonItem('Halberd')] }, tuning);
    expect(useInventory(f, { place: { from: { kind: 'bag', slot: 0 }, to: 'drop' } }, tuning).dropped).toEqual({ kind: 'weapon', item: commonItem('Halberd') });
    const busy = { ...f, action: { kind: 'Kick' } } as unknown as typeof f;
    expect(useInventory(busy, { place: { from: { kind: 'bag', slot: 0 }, to: { kind: 'bag', slot: 3 } } }, tuning).fighter.inventory!.bag).toEqual([null, null, null, commonItem('Halberd')]);
    expect(useInventory(busy, { place: { from: { kind: 'bag', slot: 0 }, to: { kind: 'weapon', slot: 1 } } }, tuning).fighter).toBe(busy);
    expect(useInventory(busy, { place: { from: { kind: 'bag', slot: 0 }, to: 'drop' } }, tuning).fighter).toBe(busy);
  });
});

describe('combining two identical Items', () => {
  const kindOf = (name: string) => itemKind(tuning, name);
  const bag = (slot: number) => ({ kind: 'bag', slot }) as const;
  const legendary = (name: string): Item => ({ name, rarity: 'Legendary' });
  const inv: Inventory = {
    ...startingInventory('Arming Sword'),
    weapons: [commonItem('Arming Sword'), commonItem('Halberd')],
    relics: [rare('Whetstone')],
    throwable: commonItem('Throwing Spear'),
    bag: [commonItem('Whetstone'), commonItem('Whetstone'), rare('Whetstone'), commonItem(POTION), commonItem(POTION), commonItem('Arming Sword'), legendary('Vital Charm'), legendary('Vital Charm')],
  };
  const why = (c: InventoryCombine) => combineRefusal(inv, c, { ...sizes, bag: 8 }, kindOf);

  it('accepts two identical Weapons, Relics or Throwables below Legendary, in the bag or one equipped', () => {
    expect(why({ a: bag(0), b: bag(1) })).toBeNull();
    expect(why({ a: bag(2), b: { kind: 'relic', slot: 0 } })).toBeNull();
    const spears: Inventory = { ...inv, bag: [commonItem('Throwing Spear')] };
    expect(combineRefusal(spears, { a: bag(0), b: { kind: 'throwable', slot: 0 } }, sizes, kindOf)).toBeNull();
    const swords: Inventory = { ...inv, bag: [commonItem('Halberd'), commonItem('Halberd')] };
    expect(combineRefusal(swords, { a: bag(0), b: bag(1) }, sizes, kindOf)).toBeNull();
  });

  it('refuses differing Items, Consumables, Legendaries, and an empty or repeated slot', () => {
    expect(why({ a: bag(0), b: bag(2) })).toBe('different');
    expect(why({ a: bag(3), b: bag(4) })).toBe('consumable');
    expect(why({ a: bag(6), b: bag(7) })).toBe('legendary');
    expect(why({ a: bag(0), b: bag(0) })).toBe('slot');
    expect(why({ a: bag(0), b: { kind: 'belt', slot: 0 } })).toBe('slot');
    expect(why({ a: bag(0), b: bag(99) })).toBe('slot');
  });

  it('makes one Item a Rarity higher in the first slot, or in the equipped one; failing loses both', () => {
    const made = combineItems(inv, { a: bag(0), b: bag(1) }, false, kindOf);
    expect(made.result).toEqual(rare('Whetstone'));
    expect(made.inventory.bag.slice(0, 2)).toEqual([rare('Whetstone'), null]);
    const equipped = combineItems(inv, { a: bag(2), b: { kind: 'relic', slot: 0 } }, false, kindOf);
    expect(equipped.inventory.relics).toEqual([legendary('Whetstone')]);
    expect(equipped.inventory.bag[2]).toBeNull();
    const lost = combineItems(inv, { a: bag(2), b: { kind: 'relic', slot: 0 } }, true, kindOf);
    expect(lost.result).toBeNull();
    expect(lost.item).toEqual(rare('Whetstone'));
    expect(lost.inventory.relics).toEqual([]);
    expect(lost.inventory.bag[2]).toBeNull();
  });

  it('useCombine: an equipped Relic made Legendary moves the Mods; a busy Fighter is refused', () => {
    const f = holdInventory(createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:4242', teams: [0, 0, ...Array<number>(MAX_TEAM_SIZE).fill(1)] }).duel.fighters[0]!, { ...startingInventory('Arming Sword'), relics: [rare('Vital Charm')], bag: [rare('Vital Charm')] }, tuning);
    const c: InventoryCombine = { a: bag(0), b: { kind: 'relic', slot: 0 } };
    const used = useCombine(f, c, tuning, false);
    expect(used.combined).toEqual({ item: rare('Vital Charm'), result: legendary('Vital Charm') });
    expect(used.fighter.maxHp).toBeCloseTo(tuning.fighter.maxHp * 1.4, 9);
    const busy = { ...f, action: { kind: 'Kick' } } as unknown as typeof f;
    expect(useCombine(busy, c, tuning, false)).toEqual({ fighter: busy, combined: null });
    expect(useCombine(f, undefined, tuning, false).combined).toBeNull();
  });
});

describe('combining an equipped Weapon (docs/plans/delver.md, "Combining equipped Weapons")', () => {
  const kindOf = (name: string) => itemKind(tuning, name);
  const bag = (slot: number) => ({ kind: 'bag', slot }) as const;
  const main = { kind: 'weapon', slot: 0 } as const;
  const second = { kind: 'weapon', slot: 1 } as const;
  const big = { ...sizes, bag: 8 };
  const both: Inventory = { ...startingInventory('Arming Sword'), weapons: [commonItem('Arming Sword'), commonItem('Halberd')], bag: [commonItem('Arming Sword'), commonItem('Halberd'), rare('Iron Plate')] };
  const f = () => createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:4242', teams: [0, 0, ...Array<number>(MAX_TEAM_SIZE).fill(1)] }).duel.fighters[0]!;

  it('takes a Weapon slot\'s Weapon, wielded or not, only while the other Weapon slot holds one', () => {
    expect(combineRefusal(both, { a: bag(0), b: main }, big, kindOf)).toBeNull();
    expect(combineRefusal(both, { a: second, b: bag(1) }, big, kindOf)).toBeNull();
    expect(combineRefusal(both, { a: main, b: bag(2) }, big, kindOf)).toBeNull();
    const alone: Inventory = { ...both, weapons: [commonItem('Arming Sword')] };
    expect(combineRefusal(alone, { a: bag(0), b: main }, big, kindOf)).toBe('noSpareWeapon');
    expect(combineRefusal(alone, { a: main, b: bag(2) }, big, kindOf)).toBe('noSpareWeapon');
  });

  it('never combines the two Weapon slots together', () => {
    const twins: Inventory = { ...both, weapons: [commonItem('Halberd'), commonItem('Halberd')] };
    expect(combineRefusal(twins, { a: main, b: second }, big, kindOf)).toBe('bothWeaponSlots');
  });

  it('keeps the Weapon wielded when it is made anew, and wields the other one when the wielded one is lost', () => {
    const made = combineItems(both, { a: bag(0), b: main }, false, kindOf);
    expect(made.inventory.weapons).toEqual([rare('Arming Sword'), commonItem('Halberd')]);
    expect(made.inventory.weapon).toBe(0);
    const enchanted = combineItems(both, { a: main, b: bag(2) }, false, kindOf);
    expect(enchanted.inventory.weapons[0]).toEqual({ ...commonItem('Arming Sword'), enchants: [rare('Iron Plate')] });
    expect(enchanted.inventory.weapon).toBe(0);
    const lost = combineItems(both, { a: bag(0), b: main }, true, kindOf);
    expect(lost.result).toBeNull();
    expect(lost.inventory.weapons).toEqual([null, commonItem('Halberd')]);
    expect(lost.inventory.weapon).toBe(1);
    // The secondary lost: the main stays wielded.
    const spare = combineItems(both, { a: second, b: bag(1) }, true, kindOf);
    expect(spare.inventory.weapons).toEqual([commonItem('Arming Sword')]);
    expect(spare.inventory.weapon).toBe(0);
  });

  it('useCombine: a failure on the wielded Weapon puts the other in the Fighter\'s hand', () => {
    const fighter = holdInventory(f(), both, tuning);
    const used = useCombine(fighter, { a: bag(0), b: main }, tuning, true);
    expect(used.combined?.result).toBeNull();
    expect(used.fighter.weapon).toBe('Halberd');
    expect(useCombine(fighter, { a: bag(0), b: main }, tuning, false).fighter.weapon).toBe('Arming Sword');
  });
});

describe('enchanting a Weapon with a Relic', () => {
  const kindOf = (name: string) => itemKind(tuning, name);
  const bag = (slot: number) => ({ kind: 'bag', slot }) as const;
  const enchanted = (name: string, rarity: Item['rarity'], ...enchants: Item[]): Item => ({ name, rarity, enchants });
  const big = { ...sizes, bag: 8 };
  const inv: Inventory = {
    ...startingInventory('Arming Sword'),
    relics: [rare('Whetstone')],
    bag: [commonItem('Halberd'), rare('Iron Plate'), enchanted('Halberd', 'Common', commonItem('Whetstone')), enchanted('Halberd', 'Rare', commonItem('Whetstone')), commonItem("Thief's Goggles")],
  };
  const why = (c: InventoryCombine) => combineRefusal(inv, c, big, kindOf);
  const f = () => createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:4242', teams: [0, 0, ...Array<number>(MAX_TEAM_SIZE).fill(1)] }).duel.fighters[0]!;

  it('takes a bag Weapon and a bag Relic, either way round, whatever their Rarities', () => {
    expect(isEnchant(inv, { a: bag(0), b: bag(1) }, kindOf)).toBe(true);
    expect(isEnchant(inv, { a: bag(1), b: bag(0) }, kindOf)).toBe(true);
    expect(isEnchant(inv, { a: bag(0), b: bag(2) }, kindOf)).toBe(false);
    expect(why({ a: bag(0), b: bag(1) })).toBeNull();
    expect(why({ a: bag(1), b: bag(0) })).toBeNull();
    // A Rare Weapon holds two: one more fits.
    expect(why({ a: bag(3), b: bag(1) })).toBeNull();
    // Every Relic, a render-only one too.
    expect(why({ a: bag(0), b: bag(4) })).toBeNull();
  });

  it('refuses the only equipped Weapon (an equipped Relic is fine), and a Weapon at its cap', () => {
    expect(why({ a: { kind: 'weapon', slot: 0 }, b: bag(1) })).toBe('noSpareWeapon');
    expect(why({ a: bag(0), b: { kind: 'relic', slot: 0 } })).toBeNull();
    expect(why({ a: bag(2), b: bag(1) })).toBe('full');
  });

  it('adds the Relic, at its own Rarity, to the Weapon in its slot; failing loses both', () => {
    const made = combineItems(inv, { a: bag(1), b: bag(0) }, false, kindOf);
    expect(made.item).toEqual(commonItem('Halberd'));
    expect(made.enchant).toEqual(rare('Iron Plate'));
    expect(made.result).toEqual(enchanted('Halberd', 'Common', rare('Iron Plate')));
    expect(made.inventory.bag.slice(0, 2)).toEqual([enchanted('Halberd', 'Common', rare('Iron Plate')), null]);
    const more = combineItems(inv, { a: bag(3), b: bag(1) }, false, kindOf);
    expect(more.result).toEqual(enchanted('Halberd', 'Rare', commonItem('Whetstone'), rare('Iron Plate')));
    const lost = combineItems(inv, { a: bag(0), b: bag(1) }, true, kindOf);
    expect(lost.result).toBeNull();
    expect(lost.inventory.bag.slice(0, 2)).toEqual([null, null]);
  });

  it('a Rarity combine keeps both Weapons\' enchantments, and is refused past the higher Rarity\'s cap', () => {
    const two: Inventory = { ...inv, bag: [enchanted('Halberd', 'Common', commonItem('Whetstone')), enchanted('Halberd', 'Common', rare('Iron Plate'))] };
    expect(combineRefusal(two, { a: bag(0), b: bag(1) }, big, kindOf)).toBeNull();
    expect(combineItems(two, { a: bag(0), b: bag(1) }, false, kindOf).result).toEqual(enchanted('Halberd', 'Rare', commonItem('Whetstone'), rare('Iron Plate')));
    const plain: Inventory = { ...inv, bag: [commonItem('Halberd'), commonItem('Halberd')] };
    expect(combineItems(plain, { a: bag(0), b: bag(1) }, false, kindOf).result).toEqual(rare('Halberd'));
    const full = enchanted('Halberd', 'Rare', commonItem('Whetstone'), commonItem('Iron Plate'));
    const over: Inventory = { ...inv, bag: [full, full] };
    expect(combineRefusal(over, { a: bag(0), b: bag(1) }, big, kindOf)).toBe('overEnchanted');
  });

  it('folds the wielded Weapon\'s enchantments into its Mods, each at its own Rarity, and only while wielded', () => {
    const sword = enchanted('Arming Sword', 'Common', rare('Vital Charm'));
    const held = holdInventory(f(), { ...startingInventory('Arming Sword'), weapons: [sword] }, tuning);
    expect(held.maxHp).toBeCloseTo(tuning.fighter.maxHp * 1.3, 9);
    const away = holdInventory(f(), { ...startingInventory('Arming Sword'), weapons: [commonItem('Halberd'), sword], weapon: 0 }, tuning);
    expect(away.maxHp).toBeCloseTo(tuning.fighter.maxHp, 9);
    const goggles = { ...startingInventory('Arming Sword'), weapons: [enchanted('Arming Sword', 'Common', commonItem("Thief's Goggles"))] };
    expect(inventorySees(tuning, goggles, 'viewCones')).toBe(true);
    expect(inventorySees(tuning, startingInventory('Arming Sword'), 'viewCones')).toBe(false);
  });

  it('useCombine reports the Relic put in', () => {
    const start = holdInventory(f(), { ...startingInventory('Arming Sword'), bag: [commonItem('Halberd'), commonItem('Whetstone')] }, tuning);
    const used = useCombine(start, { a: bag(0), b: bag(1) }, tuning, false);
    expect(used.combined).toEqual({ item: commonItem('Halberd'), result: enchanted('Halberd', 'Common', commonItem('Whetstone')), enchant: commonItem('Whetstone') });
  });
});

describe('spendConsumable', () => {
  it('spends a belt or bag slot\'s Consumable only', () => {
    const inv: Inventory = { ...startingInventory('Arming Sword'), belt: [null, commonItem(POTION)], bag: [commonItem(POTION), commonItem('Whetstone')] };
    expect(spendConsumable(inv, { kind: 'belt', slot: 0 }, tuning)).toBeNull();
    expect(spendConsumable(inv, { kind: 'belt', slot: 1 }, tuning)).toEqual({ item: commonItem(POTION), inventory: { ...inv, belt: [] } });
    expect(spendConsumable(inv, { kind: 'bag', slot: 0 }, tuning)).toEqual({ item: commonItem(POTION), inventory: { ...inv, bag: [null, commonItem('Whetstone')] } });
    expect(spendConsumable(inv, { kind: 'bag', slot: 1 }, tuning)).toBeNull();
    expect(spendConsumable({ ...inv, relics: [commonItem(POTION)] }, { kind: 'relic', slot: 0 }, tuning)).toBeNull();
  });
});
