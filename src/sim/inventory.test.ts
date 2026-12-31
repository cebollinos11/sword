import { describe, expect, it } from 'vitest';
import { combinedGrade, enchantCap, loadTuningData, strikeWindow } from '../tuning';
import { createMatch, MAX_TEAM_SIZE } from './match';
import { addItem, bagOnly, combineItems, combineWindow, combineRefusal, potionPour, mainSlot, mergedEnchants, raisedSocket, gradeOneItem, holdInventory, inventoryMods, inventorySees, isEnchant, itemKind, placeItem, relicMods, spendConsumable, startingInventory, useCombine, useInventory, wieldedWeapon, wieldSlot, withStartingRelics, xpSpent, type Inventory, type Item } from './inventory';
import type { InventoryCombine, InventoryPlace } from './intent';
import { daggerCapacity } from './mods';

const tuning = loadTuningData();
const sizes = tuning.dungeon.inventory;
const rare = (name: string): Item => ({ name, grade: 2 });
/** An inventory with `relics` in its Relic slots (the `equipped` ones; the others in the bag). */
const held = (relics: readonly Item[], equipped: readonly number[]): Inventory => ({
  ...startingInventory('Arming Sword'),
  relics: relics.filter((_, k) => equipped.includes(k)),
  bag: relics.filter((_, k) => !equipped.includes(k)),
});
const POTION = tuning.consumables[0]!.name;

describe('inventorySees', () => {
  it("sees view cones only while Thief's Goggles are equipped, and they change no Mod", () => {
    const goggles = gradeOneItem("Thief's Goggles");
    expect(inventorySees(tuning, held([goggles], [0]), 'viewCones')).toBe(true);
    expect(inventorySees(tuning, held([goggles], []), 'viewCones')).toBe(false);
    expect(inventorySees(tuning, held([gradeOneItem('Whetstone')], [0]), 'viewCones')).toBe(false);
    expect(inventoryMods(tuning, held([goggles], [0]))).toEqual(inventoryMods(tuning, held([], [])));
  });
});

describe('inventoryMods', () => {
  it('stacks two Whetstones of different Grade: Common 1.1 times Rare 1.15', () => {
    const mods = inventoryMods(tuning, held([gradeOneItem('Whetstone'), rare('Whetstone')], [0, 1]));
    expect(mods.damage).toBeCloseTo(1.1 * 1.15, 12);
  });

  it('equals relicMods of the names for an all-Common inventory, bit for bit, plus the Common Arming Sword\'s own effect', () => {
    const names = tuning.relics.slice(0, 3).map((r) => r.name);
    const relics = relicMods(tuning, names);
    expect(inventoryMods(tuning, held(names.map(gradeOneItem), [0, 1, 2]))).toEqual({ ...relics, blockImpactTaken: relics.blockImpactTaken * 0.85 });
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
    const inv = weaponsOf(gradeOneItem('Dagger'), gradeOneItem('Arming Sword'));
    const holding = holdInventory(f, inv, tuning);
    expect(holding.mods).toMatchObject({ daggers: 1, daggerDamage: 1.25, damage: 1, blockImpactTaken: 1 });
    expect(holding.daggers).toBe(dagger + 1);
    const { fighter: swapped } = useInventory(holding, { wield: 1 }, tuning);
    expect(swapped.weapon).toBe('Arming Sword');
    expect(swapped.mods).toMatchObject({ daggers: 0, daggerDamage: 1, blockImpactTaken: 0.85 });
    expect(swapped.daggers).toBe(dagger);
  });

  it('scales a Rare Longsword: its own effect by 1.5, then the Grade damage 1.15', () => {
    expect(inventoryMods(tuning, weaponsOf(rare('Longsword'))).damage).toBeCloseTo(1.15 * 1.15, 12);
    expect(inventoryMods(tuning, weaponsOf({ name: 'Longsword', grade: 3 })).damage).toBeCloseTo(1.2 * 1.3, 12);
    expect(inventoryMods(tuning, weaponsOf(gradeOneItem('Longsword'))).damage).toBe(1.1);
  });

  it('puts the Grade damage on damage only: a Rare Dagger\'s daggerDamage is 1.375', () => {
    const mods = inventoryMods(tuning, weaponsOf(rare('Dagger')));
    expect(mods.daggerDamage).toBeCloseTo(1 + 0.25 * 1.5, 12);
    expect(mods.damage).toBe(1.15);
    expect(mods.daggers).toBe(2);
  });

  it('folds the Relics first, then the Weapon: a Whetstone and a Longsword multiply to the same bits in the fixed order', () => {
    const inv: Inventory = { ...held([gradeOneItem('Whetstone')], [0]), weapons: [gradeOneItem('Longsword')], weapon: 0 };
    expect(inventoryMods(tuning, inv).damage).toBe(1.1 * 1.1 * 1);
  });
});

describe('withStartingRelics', () => {
  it('gives Weapons too, and any Item at the Grade after its name', () => {
    const inv = withStartingRelics(startingInventory('Halberd'), ['Whetstone:7', 'Arming Sword:4', 'Arming Sword'], tuning);
    expect(inv.relics).toEqual([{ name: 'Whetstone', grade: 7 }]);
    expect(inv.weapons).toEqual([gradeOneItem('Halberd'), { name: 'Arming Sword', grade: 4 }]);
    expect(inv.bag).toEqual([gradeOneItem('Arming Sword')]);
  });

  it('holds the names as Common Items', () => {
    expect(withStartingRelics(startingInventory('Halberd'), ['Whetstone'], tuning).relics).toEqual([gradeOneItem('Whetstone')]);
    const many = withStartingRelics(startingInventory('Halberd'), ['Whetstone', 'Whetstone', 'Whetstone', 'Iron Plate', POTION], tuning);
    expect(many).toMatchObject({ relics: [gradeOneItem('Whetstone'), gradeOneItem('Whetstone'), gradeOneItem('Whetstone')], bag: [gradeOneItem('Iron Plate')], belt: [gradeOneItem(POTION)] });
  });
});

describe('addItem', () => {
  it('puts a Consumable of any Grade on the belt, as it is', () => {
    const inv = startingInventory('Arming Sword');
    expect(addItem(inv, { kind: 'consumable', item: rare(POTION) }, sizes)!.belt).toEqual([rare(POTION)]);
    expect(addItem(inv, { kind: 'consumable', item: gradeOneItem(POTION) }, sizes)!.belt).toEqual([gradeOneItem(POTION)]);
  });

  it('still refuses a Key that is not Grade 1', () => {
    expect(addItem(startingInventory('Arming Sword'), { kind: 'key', item: { name: 'Exit Key', grade: 2 } }, sizes)).toBeNull();
  });

  it('equips into the first empty slot, then fills the bag, then refuses', () => {
    let inv: Inventory | null = startingInventory('Arming Sword');
    for (let k = 0; k < sizes.relics; k++) inv = addItem(inv!, { kind: 'relic', item: rare('Whetstone') }, sizes);
    expect(inv!.relics).toHaveLength(sizes.relics);
    expect(inv!.bag).toEqual([]);
    for (let k = 0; k < sizes.bag; k++) inv = addItem(inv!, { kind: 'relic', item: gradeOneItem('Iron Plate') }, sizes);
    expect(inv!.bag).toHaveLength(sizes.bag);
    expect(addItem(inv!, { kind: 'relic', item: gradeOneItem('Iron Plate') }, sizes)).toBeNull();
  });

  it('puts a second Weapon in the secondary slot, a third in the bag, and anything in the bag when it may not equip', () => {
    const two = addItem(startingInventory('Arming Sword'), { kind: 'weapon', item: gradeOneItem('Halberd') }, sizes)!;
    expect(two.weapons).toEqual([gradeOneItem('Arming Sword'), gradeOneItem('Halberd')]);
    expect(addItem(two, { kind: 'weapon', item: gradeOneItem('Dagger') }, sizes)!.bag).toEqual([gradeOneItem('Dagger')]);
    expect(addItem(startingInventory('Arming Sword'), { kind: 'relic', item: gradeOneItem('Whetstone') }, sizes, false)).toMatchObject({ relics: [], bag: [gradeOneItem('Whetstone')] });
  });
});

describe('placeItem', () => {
  const kindOf = (name: string) => itemKind(tuning, name);
  const base: Inventory = { ...startingInventory('Arming Sword'), weapons: [gradeOneItem('Arming Sword'), rare('Halberd')], bag: [gradeOneItem('Whetstone'), null, gradeOneItem(POTION), gradeOneItem('Dagger')] };
  const place = (inv: Inventory, p: InventoryPlace) => placeItem(inv, p, sizes, kindOf);

  it('moves an item to an empty slot that takes it, and swaps with a full one', () => {
    const r = place(base, { from: { kind: 'bag', slot: 0 }, to: { kind: 'relic', slot: 1 } })!;
    expect(r.inventory.relics).toEqual([null, gradeOneItem('Whetstone')]);
    expect(r.inventory.bag).toEqual([null, null, gradeOneItem(POTION), gradeOneItem('Dagger')]);
    const swapped = place(base, { from: { kind: 'bag', slot: 3 }, to: { kind: 'weapon', slot: 1 } })!.inventory;
    expect(swapped.weapons).toEqual([gradeOneItem('Arming Sword'), gradeOneItem('Dagger')]);
    expect(swapped.bag[3]).toEqual(rare('Halberd'));
  });

  it('refuses an item a slot does not take, either way of a swap', () => {
    expect(place(base, { from: { kind: 'bag', slot: 0 }, to: { kind: 'weapon', slot: 1 } })).toBeNull();
    expect(place(base, { from: { kind: 'bag', slot: 2 }, to: { kind: 'relic', slot: 0 } })).toBeNull();
    expect(place(base, { from: { kind: 'weapon', slot: 1 }, to: { kind: 'bag', slot: 0 } })).toBeNull();
    expect(place(base, { from: { kind: 'bag', slot: 2 }, to: { kind: 'belt', slot: 0 } })!.inventory.belt).toEqual([gradeOneItem(POTION)]);
  });

  it('refuses an empty source, the slot itself, and a slot past its size', () => {
    expect(place(base, { from: { kind: 'bag', slot: 1 }, to: { kind: 'bag', slot: 0 } })).toBeNull();
    expect(place(base, { from: { kind: 'bag', slot: 0 }, to: { kind: 'bag', slot: 0 } })).toBeNull();
    expect(place(base, { from: { kind: 'bag', slot: 0 }, to: { kind: 'bag', slot: sizes.bag } })).toBeNull();
  });

  it('keeps the wielded Weapon in hand when the two Weapon slots swap', () => {
    const r = place(base, { from: { kind: 'weapon', slot: 0 }, to: { kind: 'weapon', slot: 1 } })!.inventory;
    expect(r.weapons).toEqual([rare('Halberd'), gradeOneItem('Arming Sword')]);
    expect(r.weapons[r.weapon]).toEqual(gradeOneItem('Arming Sword'));
  });

  it('wields the other Weapon when the wielded one leaves, and none when both have left', () => {
    const r = place(base, { from: { kind: 'weapon', slot: 0 }, to: { kind: 'bag', slot: 1 } })!.inventory;
    expect(r.weapon).toBe(1);
    expect(r.weapons).toEqual([null, rare('Halberd')]);
    const none = place(r, { from: { kind: 'weapon', slot: 1 }, to: 'drop' })!.inventory;
    expect(none).toMatchObject({ weapons: [], weapon: 0 });
    expect(wieldedWeapon(none)).toBeNull();
    // A Weapon taken up or placed again is wielded, whichever slot it goes to.
    expect(place(none, { from: { kind: 'bag', slot: 3 }, to: { kind: 'weapon', slot: 1 } })!.inventory).toMatchObject({ weapons: [null, gradeOneItem('Dagger')], weapon: 1 });
    expect(addItem(none, { kind: 'weapon', item: rare('Halberd') }, sizes)).toMatchObject({ weapons: [rare('Halberd')], weapon: 0 });
  });

  it('takes an item out to drop or destroy it, the trailing empty slots cut', () => {
    const r = place(base, { from: { kind: 'bag', slot: 3 }, to: 'drop' })!;
    expect(r.removed).toEqual(gradeOneItem('Dagger'));
    expect(r.inventory.bag).toEqual([gradeOneItem('Whetstone'), null, gradeOneItem(POTION)]);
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
    const inv: Inventory = { ...startingInventory('Arming Sword'), weapons: [gradeOneItem('Arming Sword'), gradeOneItem('Halberd')] };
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

  it('destroys an item for its Grade\'s XP, counted as salvage against the XP spent', () => {
    const f = holdInventory(fighter(), { ...startingInventory('Arming Sword'), bag: [rare('Whetstone')] }, tuning);
    const used = useInventory(f, { place: { from: { kind: 'bag', slot: 0 }, to: 'destroy' } }, tuning);
    expect(used.destroyed).toEqual({ item: rare('Whetstone'), xp: tuning.upgrades.xp.destroy[1]! });
    expect(used.dropped).toBeNull();
    expect(used.fighter.inventory!.bag).toEqual([]);
    expect(xpSpent(tuning, used.fighter.inventory!)).toBe(-tuning.upgrades.xp.destroy[1]!);
  });

  it('drops an item with its kind; a busy Fighter may still move inside the bag but not equip', () => {
    const f = holdInventory(fighter(), { ...startingInventory('Arming Sword'), bag: [gradeOneItem('Halberd')] }, tuning);
    expect(useInventory(f, { place: { from: { kind: 'bag', slot: 0 }, to: 'drop' } }, tuning).dropped).toEqual({ kind: 'weapon', item: gradeOneItem('Halberd') });
    const busy = { ...f, action: { kind: 'Kick' } } as unknown as typeof f;
    expect(useInventory(busy, { place: { from: { kind: 'bag', slot: 0 }, to: { kind: 'bag', slot: 3 } } }, tuning).fighter.inventory!.bag).toEqual([null, null, null, gradeOneItem('Halberd')]);
    expect(useInventory(busy, { place: { from: { kind: 'bag', slot: 0 }, to: { kind: 'weapon', slot: 1 } } }, tuning).fighter).toBe(busy);
    expect(useInventory(busy, { place: { from: { kind: 'bag', slot: 0 }, to: 'drop' } }, tuning).fighter).toBe(busy);
  });
});

describe('combining two identical Items', () => {
  const kindOf = (name: string) => itemKind(tuning, name);
  const bag = (slot: number) => ({ kind: 'bag', slot }) as const;
  const legendary = (name: string): Item => ({ name, grade: 3 });
  const inv: Inventory = {
    ...startingInventory('Arming Sword'),
    weapons: [gradeOneItem('Arming Sword'), gradeOneItem('Halberd')],
    relics: [rare('Whetstone')],
    throwable: gradeOneItem('Throwing Spear'),
    bag: [gradeOneItem('Whetstone'), gradeOneItem('Whetstone'), rare('Whetstone'), gradeOneItem(POTION), gradeOneItem(POTION), gradeOneItem('Arming Sword'), legendary('Vital Charm'), legendary('Vital Charm')],
  };
  const why = (c: InventoryCombine) => combineRefusal(inv, c, { ...sizes, bag: 8 }, kindOf);

  it('accepts two identical Weapons, Relics or Throwables below the top Grade, in the bag or one equipped', () => {
    expect(why({ a: bag(0), b: bag(1) })).toBeNull();
    expect(why({ a: bag(2), b: { kind: 'relic', slot: 0 } })).toBeNull();
    const spears: Inventory = { ...inv, bag: [gradeOneItem('Throwing Spear')] };
    expect(combineRefusal(spears, { a: bag(0), b: { kind: 'throwable', slot: 0 } }, sizes, kindOf)).toBeNull();
    const swords: Inventory = { ...inv, bag: [gradeOneItem('Halberd'), gradeOneItem('Halberd')] };
    expect(combineRefusal(swords, { a: bag(0), b: bag(1) }, sizes, kindOf)).toBeNull();
  });

  it('refuses Items of differing names, Consumables, and an empty or repeated slot; any two Grades of one name combine', () => {
    expect(why({ a: bag(0), b: bag(6) })).toBe('different');
    expect(why({ a: bag(3), b: bag(4) })).toBe('consumable');
    expect(why({ a: bag(0), b: bag(2) })).toBeNull();
    expect(why({ a: bag(6), b: bag(7) })).toBeNull();
    expect(why({ a: bag(0), b: bag(0) })).toBe('slot');
    expect(why({ a: bag(0), b: { kind: 'belt', slot: 0 } })).toBe('slot');
    expect(why({ a: bag(0), b: bag(99) })).toBe('slot');
  });

  it('makes one Item a Grade higher in the first slot, or in the equipped one; failing loses both', () => {
    const made = combineItems(inv, { a: bag(0), b: bag(1) }, false, kindOf, sizes);
    expect(made.result).toEqual(rare('Whetstone'));
    expect(made.inventory.bag.slice(0, 2)).toEqual([rare('Whetstone'), null]);
    const equipped = combineItems(inv, { a: bag(2), b: { kind: 'relic', slot: 0 } }, false, kindOf, sizes);
    expect(equipped.inventory.relics).toEqual([legendary('Whetstone')]);
    expect(equipped.inventory.bag[2]).toBeNull();
    const lost = combineItems(inv, { a: bag(2), b: { kind: 'relic', slot: 0 } }, true, kindOf, sizes);
    expect(lost.result).toBeNull();
    expect(lost.item).toEqual(rare('Whetstone'));
    expect(lost.inventory.relics).toEqual([]);
    expect(lost.inventory.bag[2]).toBeNull();
  });

  it('combines any two Grades of one name into the higher + 1, with no cap (docs/plans/item-grades.md, Stage 2)', () => {
    const at = (a: number, b: number) => combineItems({ ...inv, bag: [{ name: 'Whetstone', grade: a }, { name: 'Whetstone', grade: b }] }, { a: bag(0), b: bag(1) }, false, kindOf, sizes).result;
    expect(at(5, 1)).toEqual({ name: 'Whetstone', grade: 6 });
    expect(at(1, 5)).toEqual({ name: 'Whetstone', grade: 6 });
    expect(at(6, 6)).toEqual({ name: 'Whetstone', grade: 7 });
    expect(at(3, 3)).toEqual({ name: 'Whetstone', grade: 4 });
    expect(at(41, 2)).toEqual({ name: 'Whetstone', grade: 42 });
    expect(combinedGrade(5, 1)).toBe(6);
    expect(combinedGrade(6, 6)).toBe(7);
    // Weapons and Throwables alike.
    const weapons: Inventory = { ...inv, bag: [{ name: 'Halberd', grade: 7 }, { name: 'Halberd', grade: 2 }] };
    expect(combineRefusal(weapons, { a: bag(0), b: bag(1) }, sizes, kindOf)).toBeNull();
    expect(combineItems(weapons, { a: bag(0), b: bag(1) }, false, kindOf, sizes).result).toEqual({ name: 'Halberd', grade: 8 });
    const spears: Inventory = { ...inv, bag: [{ name: 'Throwing Spear', grade: 4 }] };
    expect(combineItems(spears, { a: bag(0), b: { kind: 'throwable', slot: 0 } }, false, kindOf, sizes).inventory.throwable).toEqual({ name: 'Throwing Spear', grade: 5, ammo: 1 });
  });

  it('gives a Throwable made the higher extra ammo + 1, whatever the Grades', () => {
    const spear = (grade: number, ammo?: number): Item => ({ name: 'Throwing Spear', grade, ...(ammo === undefined ? {} : { ammo }) });
    const made = (a: Item, b: Item) => combineItems({ ...inv, bag: [a, b] }, { a: bag(0), b: bag(1) }, false, kindOf, sizes).result;
    expect(made(spear(3), spear(1))).toEqual(spear(4, 1));
    expect(made(spear(3, 2), spear(1, 1))).toEqual(spear(4, 3));
    expect(made(spear(5), spear(2, 1))).toEqual(spear(6, 2));
  });

  it('puts the ammo gained in hand at once, and never refills by a swap', () => {
    const count = tuning.throwables['Throwing Spear']!.count;
    const slot = { kind: 'throwable', slot: 0 } as const;
    const f = createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:4242', teams: [0, 0, ...Array<number>(MAX_TEAM_SIZE).fill(1)] }).duel.fighters[0]!;
    const start = holdInventory(f, { ...startingInventory('Arming Sword'), throwable: gradeOneItem('Throwing Spear'), bag: [gradeOneItem('Throwing Spear'), gradeOneItem('Throwing Spear')] }, tuning);
    expect(start.daggers).toBe(count);
    const one = useCombine(start, { a: bag(0), b: slot }, tuning).fighter;
    expect([one.daggers, daggerCapacity(tuning, one)]).toEqual([count + 1, count + 1]);
    const two = useCombine({ ...one, daggers: 0 }, { a: bag(1), b: slot }, tuning).fighter;
    expect([two.daggers, daggerCapacity(tuning, two)]).toEqual([1, count + 2]);
    // Off and on again, spent or full: what is left stays, up to what the one in hand holds.
    const off = (g: typeof f) => useInventory(g, { place: { from: slot, to: bag(0) } }, tuning).fighter;
    const on = (g: typeof f) => useInventory(g, { place: { from: bag(0), to: slot } }, tuning).fighter;
    for (const left of [0, 1, count + 2]) expect(on(off({ ...two, daggers: left })).daggers, String(left)).toBe(Math.min(left, tuning.dagger.count));
    expect(daggerCapacity(tuning, off(two))).toBe(tuning.dagger.count);
    // A failed combine loses the ammo with the Throwable.
    const again = { ...two, inventory: { ...two.inventory!, bag: [gradeOneItem('Throwing Spear')] } };
    const lost = useCombine(again, { a: bag(0), b: slot, missed: true }, tuning).fighter;
    expect([lost.daggers, daggerCapacity(tuning, lost)]).toEqual([1, tuning.dagger.count]);
  });

  it('times the strikes by the Grade made, or the Weapon\'s Grade for an enchant, tighter each Grade with no lower limit', () => {
    const strike = { window: 300, shrink: 0.91 };
    expect([1, 2, 5, 10, 18, 30, 999].map((g) => strikeWindow(strike, g))).toEqual([300, 273, 206, 128, 60, 19, 1]);
    const at = (g: number) => strikeWindow(tuning.dungeon.loot.grade.strike, g);
    const window = (bagItems: Item[], c: InventoryCombine) => combineWindow({ ...inv, bag: bagItems }, c, tuning);
    expect(window([{ name: 'Whetstone', grade: 5 }, gradeOneItem('Whetstone')], { a: bag(0), b: bag(1) })).toBe(at(6));
    expect(window([gradeOneItem('Whetstone'), gradeOneItem('Whetstone')], { a: bag(0), b: bag(1) })).toBe(at(2));
    expect(window([gradeOneItem('Halberd'), { name: 'Whetstone', grade: 9 }], { a: bag(1), b: bag(0) })).toBe(at(1));
    expect(window([{ name: 'Halberd', grade: 4 }, gradeOneItem('Whetstone')], { a: bag(0), b: bag(1) })).toBe(at(4));
    expect(window([], { a: bag(0), b: bag(1) })).toBe(0);
  });

  it('useCombine: an equipped Relic made Grade 3 moves the Mods; a busy Fighter is refused', () => {
    const f = holdInventory(createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:4242', teams: [0, 0, ...Array<number>(MAX_TEAM_SIZE).fill(1)] }).duel.fighters[0]!, { ...startingInventory('Arming Sword'), relics: [rare('Vital Charm')], bag: [rare('Vital Charm')] }, tuning);
    const c: InventoryCombine = { a: bag(0), b: { kind: 'relic', slot: 0 } };
    const used = useCombine(f, c, tuning);
    expect(used.combined).toEqual({ item: rare('Vital Charm'), result: legendary('Vital Charm') });
    expect(used.fighter.maxHp).toBeCloseTo(tuning.fighter.maxHp * 1.4, 9);
    const busy = { ...f, action: { kind: 'Kick' } } as unknown as typeof f;
    expect(useCombine(busy, c, tuning)).toEqual({ fighter: busy, combined: null });
    expect(useCombine(f, undefined, tuning).combined).toBeNull();
  });
});

describe('combining an equipped Weapon (docs/plans/delver.md, "Combining equipped Weapons")', () => {
  const kindOf = (name: string) => itemKind(tuning, name);
  const bag = (slot: number) => ({ kind: 'bag', slot }) as const;
  const main = { kind: 'weapon', slot: 0 } as const;
  const second = { kind: 'weapon', slot: 1 } as const;
  const big = { ...sizes, bag: 8 };
  const both: Inventory = { ...startingInventory('Arming Sword'), weapons: [gradeOneItem('Arming Sword'), gradeOneItem('Halberd')], bag: [gradeOneItem('Arming Sword'), gradeOneItem('Halberd'), rare('Iron Plate')] };
  const f = () => createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:4242', teams: [0, 0, ...Array<number>(MAX_TEAM_SIZE).fill(1)] }).duel.fighters[0]!;

  it('takes a Weapon slot\'s Weapon, wielded or not, the only one too', () => {
    expect(combineRefusal(both, { a: bag(0), b: main }, big, kindOf)).toBeNull();
    expect(combineRefusal(both, { a: second, b: bag(1) }, big, kindOf)).toBeNull();
    expect(combineRefusal(both, { a: main, b: bag(2) }, big, kindOf)).toBeNull();
    const alone: Inventory = { ...both, weapons: [gradeOneItem('Arming Sword')] };
    expect(combineRefusal(alone, { a: bag(0), b: main }, big, kindOf)).toBeNull();
    expect(combineRefusal(alone, { a: main, b: bag(2) }, big, kindOf)).toBeNull();
    expect(combineItems(alone, { a: bag(0), b: main }, false, kindOf, sizes).inventory).toMatchObject({ weapons: [rare('Arming Sword')], weapon: 0 });
    expect(combineItems(alone, { a: bag(0), b: main }, true, kindOf, sizes).inventory).toMatchObject({ weapons: [], weapon: 0 });
  });

  it('combines the two Weapon slots together, the Weapon made wielded; failing leaves none', () => {
    const twins: Inventory = { ...both, weapons: [gradeOneItem('Halberd'), gradeOneItem('Halberd')] };
    for (const weapon of [0, 1])
      for (const [c, weapons, at] of [[{ a: main, b: second }, [rare('Halberd')], 0], [{ a: second, b: main }, [null, rare('Halberd')], 1]] as const) {
        expect(combineRefusal({ ...twins, weapon }, c, big, kindOf)).toBeNull();
        expect(combineItems({ ...twins, weapon }, c, false, kindOf, sizes).inventory).toMatchObject({ weapons, weapon: at });
        expect(combineItems({ ...twins, weapon }, c, true, kindOf, sizes).inventory).toMatchObject({ weapons: [], weapon: 0 });
      }
  });

  it('keeps the Weapon wielded when it is made anew, and wields the other one when the wielded one is lost', () => {
    const made = combineItems(both, { a: bag(0), b: main }, false, kindOf, sizes);
    expect(made.inventory.weapons).toEqual([rare('Arming Sword'), gradeOneItem('Halberd')]);
    expect(made.inventory.weapon).toBe(0);
    const enchanted = combineItems(both, { a: main, b: bag(2) }, false, kindOf, sizes);
    expect(enchanted.inventory.weapons[0]).toEqual({ ...gradeOneItem('Arming Sword'), enchants: [rare('Iron Plate')] });
    expect(enchanted.inventory.weapon).toBe(0);
    const lost = combineItems(both, { a: bag(0), b: main }, true, kindOf, sizes);
    expect(lost.result).toBeNull();
    expect(lost.inventory.weapons).toEqual([null, gradeOneItem('Halberd')]);
    expect(lost.inventory.weapon).toBe(1);
    // The secondary lost: the main stays wielded.
    const spare = combineItems(both, { a: second, b: bag(1) }, true, kindOf, sizes);
    expect(spare.inventory.weapons).toEqual([gradeOneItem('Arming Sword')]);
    expect(spare.inventory.weapon).toBe(0);
  });

  it('useCombine: a failure on the wielded Weapon puts the other in the Fighter\'s hand', () => {
    const fighter = holdInventory(f(), both, tuning);
    const used = useCombine(fighter, { a: bag(0), b: main, missed: true }, tuning);
    expect(used.combined?.result).toBeNull();
    expect(used.fighter.weapon).toBe('Halberd');
    expect(useCombine(fighter, { a: bag(0), b: main }, tuning).fighter.weapon).toBe('Arming Sword');
  });
});

describe('enchanting a Weapon with a Relic', () => {
  const kindOf = (name: string) => itemKind(tuning, name);
  const bag = (slot: number) => ({ kind: 'bag', slot }) as const;
  const enchanted = (name: string, grade: Item['grade'], ...enchants: Item[]): Item => ({ name, grade, enchants });
  const big = { ...sizes, bag: 8 };
  const inv: Inventory = {
    ...startingInventory('Arming Sword'),
    relics: [rare('Whetstone')],
    bag: [gradeOneItem('Halberd'), rare('Iron Plate'), enchanted('Halberd', 1, gradeOneItem('Whetstone')), enchanted('Halberd', 2, gradeOneItem('Whetstone')), gradeOneItem("Thief's Goggles")],
  };
  const why = (c: InventoryCombine) => combineRefusal(inv, c, big, kindOf);
  const f = () => createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:4242', teams: [0, 0, ...Array<number>(MAX_TEAM_SIZE).fill(1)] }).duel.fighters[0]!;

  it('takes a bag Weapon and a bag Relic, either way round, whatever their Grades', () => {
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
    expect(why({ a: { kind: 'weapon', slot: 0 }, b: bag(1) })).toBeNull();
    expect(why({ a: bag(0), b: { kind: 'relic', slot: 0 } })).toBeNull();
    expect(why({ a: bag(2), b: bag(1) })).toBe('full');
  });

  it('adds the Relic, at its own Grade, to the Weapon in its slot; failing loses both', () => {
    const made = combineItems(inv, { a: bag(1), b: bag(0) }, false, kindOf, sizes);
    expect(made.item).toEqual(gradeOneItem('Halberd'));
    expect(made.enchant).toEqual(rare('Iron Plate'));
    expect(made.result).toEqual(enchanted('Halberd', 1, rare('Iron Plate')));
    expect(made.inventory.bag.slice(0, 2)).toEqual([enchanted('Halberd', 1, rare('Iron Plate')), null]);
    const more = combineItems(inv, { a: bag(3), b: bag(1) }, false, kindOf, sizes);
    expect(more.result).toEqual(enchanted('Halberd', 2, gradeOneItem('Whetstone'), rare('Iron Plate')));
    const lost = combineItems(inv, { a: bag(0), b: bag(1) }, true, kindOf, sizes);
    expect(lost.result).toBeNull();
    expect(lost.inventory.bag.slice(0, 2)).toEqual([null, null]);
  });

  it('a Grade combine keeps both Weapons\' enchantments while they fit, and never refuses two enchanted Weapons', () => {
    const two: Inventory = { ...inv, bag: [enchanted('Halberd', 1, gradeOneItem('Whetstone')), enchanted('Halberd', 1, rare('Iron Plate'))] };
    expect(combineRefusal(two, { a: bag(0), b: bag(1) }, big, kindOf)).toBeNull();
    const merged = combineItems(two, { a: bag(0), b: bag(1) }, false, kindOf, sizes);
    expect(merged.result).toEqual(enchanted('Halberd', 2, gradeOneItem('Whetstone'), rare('Iron Plate')));
    expect(merged.bagged).toBeUndefined();
    expect(merged.dropped).toBeUndefined();
    const plain: Inventory = { ...inv, bag: [gradeOneItem('Halberd'), gradeOneItem('Halberd')] };
    expect(combineItems(plain, { a: bag(0), b: bag(1) }, false, kindOf, sizes).result).toEqual(rare('Halberd'));
    const full = enchanted('Halberd', 2, gradeOneItem('Whetstone'), gradeOneItem('Iron Plate'));
    expect(combineRefusal({ ...inv, bag: [full, full] }, { a: bag(0), b: bag(1) }, big, kindOf)).toBeNull();
    const w = (g: number, n: number) => enchanted('Halberd', g, ...Array.from({ length: n }, () => gradeOneItem('Whetstone')));
    const pair = (x: Item, y: Item): Inventory => ({ ...inv, bag: [x, y] });
    expect(combineRefusal(pair(w(5, 5), w(2, 2)), { a: bag(0), b: bag(1) }, big, kindOf)).toBeNull();
    expect(combineItems(pair(w(5, 5), w(1, 1)), { a: bag(0), b: bag(1) }, false, kindOf, sizes).result!.enchants).toHaveLength(6);
  });

  it('holds one enchantment per Grade, with no cap', () => {
    expect([1, 2, 3, 7, 50, 999].map(enchantCap)).toEqual([1, 2, 3, 7, 50, 999]);
    const full = enchanted('Halberd', 50, ...Array.from({ length: 50 }, () => gradeOneItem('Whetstone')));
    expect(combineRefusal({ ...inv, bag: [full, gradeOneItem('Iron Plate')] }, { a: bag(0), b: bag(1) }, big, kindOf)).toBe('full');
    const room = enchanted('Halberd', 50, ...Array.from({ length: 49 }, () => gradeOneItem('Whetstone')));
    expect(combineItems({ ...inv, bag: [room, gradeOneItem('Iron Plate')] }, { a: bag(0), b: bag(1) }, false, kindOf, sizes).result!.enchants).toHaveLength(50);
  });

  it('folds the wielded Weapon\'s enchantments into its Mods, each at its own Grade, and only while wielded', () => {
    const sword = enchanted('Arming Sword', 1, rare('Vital Charm'));
    const held = holdInventory(f(), { ...startingInventory('Arming Sword'), weapons: [sword] }, tuning);
    expect(held.maxHp).toBeCloseTo(tuning.fighter.maxHp * 1.3, 9);
    const away = holdInventory(f(), { ...startingInventory('Arming Sword'), weapons: [gradeOneItem('Halberd'), sword], weapon: 0 }, tuning);
    expect(away.maxHp).toBeCloseTo(tuning.fighter.maxHp, 9);
    const goggles = { ...startingInventory('Arming Sword'), weapons: [enchanted('Arming Sword', 1, gradeOneItem("Thief's Goggles"))] };
    expect(inventorySees(tuning, goggles, 'viewCones')).toBe(true);
    expect(inventorySees(tuning, startingInventory('Arming Sword'), 'viewCones')).toBe(false);
  });

  it('useCombine reports the Relic put in', () => {
    const start = holdInventory(f(), { ...startingInventory('Arming Sword'), bag: [gradeOneItem('Halberd'), gradeOneItem('Whetstone')] }, tuning);
    const used = useCombine(start, { a: bag(0), b: bag(1) }, tuning);
    expect(used.combined).toEqual({ item: gradeOneItem('Halberd'), result: enchanted('Halberd', 1, gradeOneItem('Whetstone')), enchant: gradeOneItem('Whetstone') });
  });
});

describe('Relic sockets (docs/plans/item-grades.md, "Weapon Relic sockets", Stage 3)', () => {
  const kindOf = (name: string) => itemKind(tuning, name);
  const bag = (slot: number) => ({ kind: 'bag', slot }) as const;
  const main = { kind: 'weapon', slot: 0 } as const;
  const relic0 = { kind: 'relic', slot: 0 } as const;
  const w = (name: string, grade: number, ...enchants: [string, number][]): Item => ({ name, grade, enchants: enchants.map(([n, g]) => ({ name: n, grade: g })) });
  const big = { ...sizes, bag: 8 };

  it('raises a Relic in the socket of its name to the higher Grade + 1, with no new socket, a full Weapon too, by the combine curve', () => {
    const full = w('Halberd', 2, ['Whetstone', 1], ['Iron Plate', 1]);
    const inv: Inventory = { ...startingInventory('Arming Sword'), bag: [full, { name: 'Whetstone', grade: 3 }, gradeOneItem('Vital Charm')] };
    expect(raisedSocket(full, 'Whetstone')).toBe(0);
    expect(raisedSocket(full, 'Vital Charm')).toBe(-1);
    expect(combineRefusal(inv, { a: bag(1), b: bag(0) }, big, kindOf)).toBeNull();
    // A Relic of a new name still needs a free socket.
    expect(combineRefusal(inv, { a: bag(0), b: bag(2) }, big, kindOf)).toBe('full');
    const made = combineItems(inv, { a: bag(1), b: bag(0) }, false, kindOf, sizes);
    expect(made.result).toEqual(w('Halberd', 2, ['Whetstone', 4], ['Iron Plate', 1]));
    expect(made.socket).toBe(0);
    expect(made.enchant).toEqual({ name: 'Whetstone', grade: 3 });
    expect(made.inventory.bag).toEqual([w('Halberd', 2, ['Whetstone', 4], ['Iron Plate', 1]), null, gradeOneItem('Vital Charm')]);
    // The combine curve at the Grade raised to (4): 5 + 4 × 4; an enchant of a new name keeps the enchant curve at the Weapon's Grade.
    expect(combineWindow(inv, { a: bag(1), b: bag(0) }, tuning)).toBe(strikeWindow(tuning.dungeon.loot.grade.strike, 4));
    expect(combineWindow({ ...inv, bag: [w('Halberd', 2, ['Iron Plate', 1]), gradeOneItem('Whetstone')] }, { a: bag(0), b: bag(1) }, tuning)).toBe(strikeWindow(tuning.dungeon.loot.grade.strike, 2));
  });

  it('raises the lowest-Grade socket of a name held twice or more (the first on a tie)', () => {
    const weapon = w('Halberd', 4, ['Whetstone', 3], ['Whetstone', 1], ['Iron Plate', 1], ['Whetstone', 1]);
    expect(raisedSocket(weapon, 'Whetstone')).toBe(1);
    const inv: Inventory = { ...startingInventory('Arming Sword'), bag: [weapon, { name: 'Whetstone', grade: 2 }] };
    expect(combineItems(inv, { a: bag(0), b: bag(1) }, false, kindOf, sizes).result).toEqual(w('Halberd', 4, ['Whetstone', 3], ['Whetstone', 3], ['Iron Plate', 1], ['Whetstone', 1]));
  });

  it('a failed raise loses the whole Weapon, all its Relics and the Relic, and keeps a Weapon in hand', () => {
    const inv: Inventory = { ...startingInventory('Halberd'), weapons: [w('Halberd', 2, ['Whetstone', 1], ['Iron Plate', 2]), gradeOneItem('Arming Sword')], relics: [gradeOneItem('Whetstone')] };
    const lost = combineItems(inv, { a: relic0, b: main }, true, kindOf, sizes);
    expect(lost.result).toBeNull();
    expect(lost.socket).toBe(0);
    expect(lost.inventory.weapons).toEqual([null, gradeOneItem('Arming Sword')]);
    expect(lost.inventory.weapon).toBe(1);
    expect(lost.inventory.relics).toEqual([]);
    // The only Weapon may be risked too.
    expect(combineRefusal({ ...inv, weapons: [inv.weapons[0]!] }, { a: relic0, b: main }, sizes, kindOf)).toBeNull();
  });

  it('merges two enchanted Weapons: the main\'s Relics first, then the fodder\'s highest Grade first, the rest to the bag, then the floor', () => {
    const mainW = w('Halberd', 2, ['Whetstone', 1], ['Vital Charm', 1]);
    const fodder = w('Halberd', 4, ['Iron Plate', 1], ["Thief's Goggles", 3], ['Vital Charm', 2], ['Whetstone', 3]);
    expect(mergedEnchants(mainW, fodder, 5)).toEqual({
      kept: [{ name: 'Whetstone', grade: 1 }, { name: 'Vital Charm', grade: 1 }, { name: "Thief's Goggles", grade: 3 }, { name: 'Whetstone', grade: 3 }, { name: 'Vital Charm', grade: 2 }],
      overflow: [{ name: 'Iron Plate', grade: 1 }],
    });
    expect(mergedEnchants(mainW, fodder, 9).overflow).toEqual([]);
    // The main is the equipped one of the two, else the first Combine slot (a).
    expect(mainSlot({ a: bag(0), b: main })).toEqual(main);
    expect(mainSlot({ a: bag(3), b: bag(0) })).toEqual(bag(3));
    const inv: Inventory = { ...startingInventory('Arming Sword'), bag: [mainW, fodder] };
    const made = combineItems(inv, { a: bag(0), b: bag(1) }, false, kindOf, sizes);
    expect(made.result).toEqual(w('Halberd', 5, ['Whetstone', 1], ['Vital Charm', 1], ["Thief's Goggles", 3], ['Whetstone', 3], ['Vital Charm', 2]));
    expect(made.bagged).toEqual([{ name: 'Iron Plate', grade: 1 }]);
    expect(made.dropped).toBeUndefined();
    expect(made.inventory.bag).toEqual([made.result, { name: 'Iron Plate', grade: 1 }]);
    // Either way round, the first Combine slot's is the main.
    expect(combineItems(inv, { a: bag(1), b: bag(0) }, false, kindOf, sizes).result!.enchants!.slice(0, 4)).toEqual(fodder.enchants);
    // A full bag: the fodder's freed slot takes the first, the rest go to the floor, in order.
    const three = w('Halberd', 3, ['Whetstone', 1], ['Iron Plate', 1], ['Vital Charm', 1]);
    const other = w('Halberd', 3, ["Thief's Goggles", 2], ['Whetstone', 1], ['Iron Plate', 3]);
    const tight: Inventory = { ...startingInventory('Arming Sword'), bag: [three, other] };
    const spilled = combineItems(tight, { a: bag(0), b: bag(1) }, false, kindOf, { ...sizes, bag: 2 });
    expect(spilled.result).toEqual(w('Halberd', 4, ['Whetstone', 1], ['Iron Plate', 1], ['Vital Charm', 1], ['Iron Plate', 3]));
    expect(spilled.bagged).toEqual([{ name: "Thief's Goggles", grade: 2 }]);
    expect(spilled.dropped).toEqual([{ name: 'Whetstone', grade: 1 }]);
    expect(spilled.inventory.bag).toEqual([spilled.result, { name: "Thief's Goggles", grade: 2 }]);
    // A fail overflows nothing: both Weapons and all their Relics are lost.
    const lost = combineItems(tight, { a: bag(0), b: bag(1) }, true, kindOf, { ...sizes, bag: 2 });
    expect(lost).toEqual({ inventory: { ...tight, bag: [] }, item: three, result: null });
  });

  it('useCombine reports a raise\'s socket', () => {
    const f = createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:4242', teams: [0, 0, ...Array<number>(MAX_TEAM_SIZE).fill(1)] }).duel.fighters[0]!;
    const start = holdInventory(f, { ...startingInventory('Arming Sword'), bag: [w('Halberd', 1, ['Whetstone', 1]), gradeOneItem('Whetstone')] }, tuning);
    expect(useCombine(start, { a: bag(0), b: bag(1) }, tuning).combined).toEqual({ item: w('Halberd', 1, ['Whetstone', 1]), result: w('Halberd', 1, ['Whetstone', 2]), enchant: gradeOneItem('Whetstone'), socket: 0 });
  });
});

describe('potionPour (docs/plans/potion-tiers.md, "Refilling")', () => {
  const bag = (slot: number) => ({ kind: 'bag', slot }) as const;
  const potion = (grade: number, hp?: number): Item => ({ name: POTION, grade, ...(hp === undefined ? {} : { hp }) });
  const pour = (x: Item, y: Item) => potionPour({ ...startingInventory('Halberd'), bag: [x, y] }, { a: bag(0), b: bag(1) }, tuning);

  it('fills the first from the other, which is used up or keeps the rest; a filled one carries no `hp`', () => {
    expect(pour(potion(1, 30), potion(1, 50))).toEqual({ to: bag(0), from: bag(1), result: potion(1, 80), rest: null, hp: 50 });
    expect(pour(potion(1, 70), potion(1, 50))).toEqual({ to: bag(0), from: bag(1), result: potion(1), rest: potion(1, 20), hp: 30 });
    expect(pour(potion(2, 10), potion(1))).toEqual({ to: bag(0), from: bag(1), result: potion(2, 110), rest: null, hp: 100 });
  });

  it('fills the other when the first is full, and moves nothing when both are', () => {
    expect(pour(potion(1), potion(2, 60))).toEqual({ to: bag(1), from: bag(0), result: potion(2, 160), rest: null, hp: 100 });
    expect(pour(potion(1), potion(2))!.hp).toBe(0);
  });

  it('fills the one on the belt first, and is for two potions in two slots only', () => {
    const inv: Inventory = { ...startingInventory('Halberd'), belt: [potion(1, 10)], bag: [potion(1, 20), gradeOneItem('Map'), gradeOneItem('Map')] };
    expect(potionPour(inv, { a: bag(0), b: { kind: 'belt', slot: 0 } }, tuning)!.to).toEqual({ kind: 'belt', slot: 0 });
    for (const [a, b] of [[0, 0], [0, 1], [1, 2], [0, 5]] as const) expect(potionPour(inv, { a: bag(a), b: bag(b) }, tuning)).toBeNull();
  });
});

describe('spendConsumable', () => {
  it('spends a belt or bag slot\'s Consumable only', () => {
    const inv: Inventory = { ...startingInventory('Arming Sword'), belt: [null, gradeOneItem(POTION)], bag: [gradeOneItem(POTION), gradeOneItem('Whetstone')] };
    expect(spendConsumable(inv, { kind: 'belt', slot: 0 }, tuning)).toBeNull();
    expect(spendConsumable(inv, { kind: 'belt', slot: 1 }, tuning)).toEqual({ item: gradeOneItem(POTION), inventory: { ...inv, belt: [] } });
    expect(spendConsumable(inv, { kind: 'bag', slot: 0 }, tuning)).toEqual({ item: gradeOneItem(POTION), inventory: { ...inv, bag: [null, gradeOneItem('Whetstone')] } });
    expect(spendConsumable(inv, { kind: 'bag', slot: 1 }, tuning)).toBeNull();
    expect(spendConsumable({ ...inv, relics: [gradeOneItem(POTION)] }, { kind: 'relic', slot: 0 }, tuning)).toBeNull();
  });
});
