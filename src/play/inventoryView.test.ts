import { describe, expect, it } from 'vitest';
import { canChangeInventory, gradeOneItem, createMatch, holdInventory, IDLE_INTENT, inDuel, MAX_TEAM_SIZE, stepMatch, type BuyRefusal, type DelverPhase, type FighterState, type Inventory, type Item, type MatchState } from '../sim';
import { inventoryMods } from '../sim/inventory';
import { floorOf } from '../sim/delver';
import { flatFloors } from '../sim/delver/flat.testdata';
import { loadTuningData, type TuningData } from '../tuning';
import { characterSheet, characterSheetKey } from './characterSheet';
import { itemName, relicCount, relicWords } from './loot';
import { daggerCapacity } from './runBuilds';
import { freeSlotFor, relicWaits, placeRefusal, stageRefusal, arrowWords, buyRefusalWords, canPlace, canStageCombine, combineLock, combineNote, combineOutcome, delverContextOf, inventoryLock, inventoryView, inventoryViewKey, itemInfo, itemLabel, itemSpecial, pickupInfoLines, TRAIT_LINE, upgradesView, upgradesViewKey, type DelverContext, type ItemView } from './inventoryView';

const tuning = loadTuningData();
const [W0, W1, W2] = Object.keys(tuning.weapons) as [string, string, string];
const POTION_NAME = tuning.consumables[0]!.name;
/** Common Items by name. */
const commons = (...names: string[]) => names.map(gradeOneItem);

const newRun = (): MatchState => createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:4242', teams: [0, 0, ...Array<number>(MAX_TEAM_SIZE).fill(1)] });

/** A Player's Fighter in a Run, holding `inv` (its Mods folded), Idle and on the ground: by default two Weapons, an Iron Plate equipped and a Whetstone in the bag. */
function fighter(inv: Partial<Inventory> = {}): FighterState {
  const f = newRun().duel.fighters[0]!;
  return holdInventory(f, { ...f.inventory!, weapons: commons(W0, W1), relics: commons('Iron Plate'), weapon: 0, belt: [], bag: commons('Whetstone'), ...inv }, tuning);
}

/** A Run's phases as the screen gets them (`DelverContext`). */
const EXPLORING = { phase: 'Exploring' } as const;
const DESCENDING = { phase: 'Descending' } as const;

const items = (list: readonly { item: ItemView | null }[]): ItemView[] => list.flatMap((s) => (s.item ? [s.item] : []));
const names = (list: readonly { item: ItemView | null }[]) => list.map((s) => s.item?.name ?? null);

describe('the inventory view', () => {
  it('has a slot per size in the Tuning Data, each item in its own slot, the rest empty', () => {
    const v = inventoryView(fighter({ bag: [null, gradeOneItem('Whetstone')] }), tuning, EXPLORING)!;
    const sizes = tuning.dungeon.inventory;
    expect([v.weapons.length, v.relics.length, v.belt.length, v.bag.length]).toEqual([sizes.weapons, sizes.relics, sizes.belt, sizes.bag]);
    expect(names(v.weapons)).toEqual([W0, W1]);
    expect(names(v.relics)).toEqual(['Iron Plate', null, null]);
    expect(names(v.bag)).toEqual([null, 'Whetstone', ...Array<null>(sizes.bag - 2).fill(null)]);
    expect(v.weapons.map((s) => s.ref)).toEqual([0, 1].map((slot) => ({ kind: 'weapon', slot })));
    expect(v.bag[7]!.ref).toEqual({ kind: 'bag', slot: 7 });
  });

  it('says what each slot takes and captions the keyed ones', () => {
    const v = inventoryView(fighter(), tuning, EXPLORING)!;
    expect([v.weapons[0]!.accepts, v.relics[0]!.accepts, v.throwable.accepts, v.belt[0]!.accepts, v.bag[0]!.accepts]).toEqual(['weapon', 'relic', 'throwable', 'consumable', null]);
    expect(v.weapons.map((s) => s.caption)).toEqual(['Main · 1', 'Secondary · 2']);
    expect(v.belt.map((s) => s.caption)).toEqual(['Belt · 3', 'Belt · 4', 'Belt · 5']);
    expect(v.bag[0]!.caption).toBe('');
  });

  it('is null for a Fighter with no inventory (outside a Run)', () => {
    const { inventory: _gone, ...bare } = fighter();
    expect(inventoryView(bare, tuning, EXPLORING)).toBeNull();
    expect(inventoryView(undefined, tuning, EXPLORING)).toBeNull();
  });

  it('marks the Weapon wielded, and gives each item its icon and its tooltip lines: what it is, then what it does', () => {
    const v = inventoryView(fighter(), tuning, EXPLORING)!;
    const [w0, w1] = items(v.weapons);
    const [plate] = items(v.relics);
    const [whetstone] = items(v.bag);
    expect([w0!.marked, w1!.marked, plate!.marked]).toEqual([true, false, false]);
    expect(plate!.lines).toEqual(['Relic', '-10% damage taken']);
    expect(whetstone!.lines).toEqual(['Relic', '+10% damage', 'Not equipped, so it does nothing yet: drag it to a Relic slot']);
    expect(w0!.lines).toEqual(pickupInfoLines(tuning, 'weapon', W0, 1));
    for (const item of [w0!, w1!, whetstone!, plate!]) expect(item.icon).toContain('<svg');
  });

  it("shows the Fighter's numbers: a Hit's damage, max HP, the Throwable's damage, daggers held of daggers carried, a kick's damage, then damage taken as a factor", () => {
    const v = { stats: characterSheet(fighter({ relics: commons('Whetstone', 'Iron Plate') }), tuning) };
    const base = tuning.weapons[W0]!.damage;
    expect(v.stats.slice(0, 6).map(({ label, value }) => ({ label, value }))).toEqual([
      { label: 'Damage', value: String(Number((base * 1.1).toFixed(1))) },
      { label: 'Max HP', value: String(Math.round(tuning.fighter.maxHp)) },
      { label: 'Throwing Knives damage', value: String(tuning.dagger.damage) },
      { label: 'Knives', value: `${tuning.dagger.count} / ${tuning.dagger.count}` },
      { label: 'Kick damage', value: String(tuning.kick.knockdownDamage) },
      { label: 'Damage taken', value: '×0.9' },
    ]);
    const bare = { stats: characterSheet(fighter({ relics: [] }), tuning) };
    expect(bare.stats[0]!.value).toBe(String(base));
    // Nothing changes the damage taken: no "×1" row.
    expect(bare.stats.find((n) => n.key === 'damageTaken')).toBeUndefined();
  });

  it('shows the numbers the equipped Relics give: more max HP and more daggers', () => {
    const hp = tuning.relics.find((r) => r.effects.maxHp)!;
    const dag = tuning.relics.find((r) => r.effects.daggers)!;
    const f = fighter({ relics: commons(hp.name, dag.name) });
    const v = { stats: characterSheet(f, tuning) };
    expect(v.stats.find((n) => n.key === 'maxHp')!.value).toBe(String(Math.round(tuning.fighter.maxHp * (1 + hp.effects.maxHp!))));
    expect(v.stats.find((n) => n.key === 'daggers')!.value).toBe(`${f.daggers} / ${tuning.dagger.count + dag.effects.daggers!}`);
  });

  it('is locked while the party Descends, the Fighter has fallen, is mid-Action or is in the air', () => {
    const f = fighter();
    const airborne = { ...f, air: { vy: 1 } } as unknown as FighterState;
    expect(inventoryView(f, tuning, EXPLORING)!.lock).toBeNull();
    expect(inventoryView(f, tuning, DESCENDING)!.lock).toBe('Descending');
    expect(inventoryView({ ...f, hp: 0 }, tuning, EXPLORING)!.lock).toBe('You have fallen');
    expect(inventoryView({ ...f, action: { kind: 'Kick' } } as unknown as FighterState, tuning, EXPLORING)!.lock).toBe('Finish your move');
    expect(inventoryView(airborne, tuning, EXPLORING)!.lock).toBe('Land first');
  });

  it("is locked exactly when the Simulation would refuse: Exploring, the Fighter living, Idle and on the ground (`canChangeInventory`)", () => {
    const f = fighter();
    const states: [FighterState, DelverPhase | undefined][] = [
      [f, 'Exploring'],
      [f, 'Descending'],
      [f, undefined],
      [{ ...f, hp: 0 }, 'Exploring'],
      [{ ...f, benched: true }, 'Exploring'],
      [{ ...f, action: { kind: 'Block' } } as unknown as FighterState, 'Exploring'],
      [{ ...f, air: { vy: 0 } } as unknown as FighterState, 'Exploring'],
    ];
    for (const [state, phase] of states) {
      const accepts = phase === 'Exploring' && canChangeInventory(state) && inDuel(state);
      expect(inventoryLock(state, phase && { phase }) === null, JSON.stringify([phase, state.action, state.hp, state.benched])).toBe(accepts);
    }
  });

  it('says "Not now" for a Weapon slot while the Weapon is lost, and for nothing else', () => {
    const f: FighterState = { ...fighter(), sheathed: true, lost: { from: { x: 0, y: 1, z: 0 }, at: { x: 0, y: 0, z: 2 }, tick: 0 } };
    const drop = (kind: 'weapon' | 'relic') => ({ from: { kind, slot: 0 }, to: 'drop' }) as const;
    expect(canPlace(f, tuning, EXPLORING, drop('weapon'))).toBe(false);
    expect(placeRefusal(f, tuning, EXPLORING, drop('weapon'))).toMatch(/^Not now/);
    expect(combineLock(f, tuning, EXPLORING, { a: { kind: 'bag', slot: 0 }, b: { kind: 'weapon', slot: 0 } })).toBe('Not now');
    expect(canPlace(f, tuning, EXPLORING, drop('relic'))).toBe(true);
    expect(inventoryLock(f, EXPLORING)).toBeNull();
  });
});

describe('equipping from the bag', () => {
  const view = (inv: Partial<Inventory>) => inventoryView(fighter(inv), tuning, EXPLORING)!;

  it('finds the first empty slot that takes a carried item, and points at a Relic that has one', () => {
    const v = view({ weapons: commons(W0), bag: commons('Whetstone', W1, POTION_NAME) });
    expect([0, 1, 2, 3].map((k) => freeSlotFor(v, k))).toEqual([{ kind: 'relic', slot: 1 }, { kind: 'weapon', slot: 1 }, null, null]);
    expect(relicWaits(v)).toBe(true);
    expect(v.relics.map((s) => s.caption)).toEqual(['Equipped', 'Empty', 'Empty']);
  });

  it('finds none once the slots are full, and does not point at anything but a Relic', () => {
    const full = view({ relics: commons('Iron Plate', 'Steel Boots', 'Vital Charm'), bag: commons('Whetstone', W1) });
    expect([0, 1].map((k) => freeSlotFor(full, k))).toEqual([null, null]);
    expect(relicWaits(full)).toBe(false);
    expect(relicWaits(view({ weapons: commons(W0), bag: commons(W1) }))).toBe(false);
  });

  it("names an AI ally's slot as its", () => {
    const v = inventoryView(fighter(), tuning, EXPLORING, 2)!;
    expect(freeSlotFor(v, 0)).toEqual({ kind: 'relic', slot: 1, of: 2 });
  });
});

describe('the Combine slot', () => {
  const bag = (slot: number) => ({ kind: 'bag', slot }) as const;
  const twins = () => fighter({ bag: commons('Whetstone', 'Whetstone', POTION_NAME, POTION_NAME, W0) });

  it('takes a Weapon, Relic, Throwable or potion out of any slot, beside only its twin', () => {
    const f = twins();
    expect(canStageCombine(f, tuning, bag(0), null)).toBe(true);
    expect(canStageCombine(f, tuning, bag(1), bag(0))).toBe(true);
    expect(canStageCombine(f, tuning, bag(0), bag(0))).toBe(false);
    expect(canStageCombine(f, tuning, bag(2), null)).toBe(true);
    expect(canStageCombine(f, tuning, bag(2), bag(0))).toBe(false);
    expect(canStageCombine(f, tuning, bag(4), null)).toBe(true);
    // The wielded Weapon beside its twin from the bag, with the secondary to fall back on.
    expect(canStageCombine(f, tuning, { kind: 'weapon', slot: 0 }, bag(4))).toBe(true);
    expect(canStageCombine(f, tuning, { kind: 'relic', slot: 0 }, bag(0))).toBe(false);
  });

  it('stages an equipped Weapon, the only one too or both together, and warns of the switch or of having only fists', () => {
    const main = { kind: 'weapon', slot: 0 } as const;
    const second = { kind: 'weapon', slot: 1 } as const;
    const alone = fighter({ weapons: commons(W0), bag: commons(W0) });
    expect(canStageCombine(alone, tuning, main, null)).toBe(true);
    expect(stageRefusal(alone, tuning, main, null)).toBeNull();
    expect(combineLock(alone, tuning, EXPLORING, { a: bag(0), b: main })).toBeNull();
    const risky = combineOutcome(alone, tuning, { a: bag(0), b: main });
    expect(risky).toMatchObject({ to: main, fallback: null });
    expect(combineNote(risky)).toContain("both are lost: you'd have only your fists");
    const twins = fighter({ weapons: commons(W0, W0), bag: commons(W0) });
    expect(canStageCombine(twins, tuning, second, main)).toBe(true);
    expect(combineLock(twins, tuning, EXPLORING, { a: main, b: second })).toBeNull();
    const f = fighter({ bag: commons(W0, W1) });
    expect(combineLock(f, tuning, EXPLORING, { a: bag(0), b: main })).toBeNull();
    expect(combineOutcome(f, tuning, { a: bag(0), b: main })).toMatchObject({ to: main, fallback: gradeOneItem(W1) });
    // The secondary at risk: the Weapon in hand is not.
    expect(combineOutcome(f, tuning, { a: bag(1), b: second })!.fallback).toBeUndefined();
  });

  it('greys the Combine button with the reason the Simulation would refuse it', () => {
    const f = twins();
    expect(combineLock(f, tuning, EXPLORING, { a: bag(0), b: bag(1) })).toBeNull();
    expect(combineLock(f, tuning, DESCENDING, { a: bag(0), b: bag(1) })).toBe('Descending');
    expect(combineLock(f, tuning, EXPLORING, { a: bag(0), b: bag(9) })).toBe('Put two items of the same name, or a Weapon and a Relic, here');
    expect(combineLock(f, tuning, EXPLORING, { a: bag(2), b: bag(3) })).toBe('Both potions are full');
    expect(combineLock(fighter({ bag: commons('Map', 'Map') }), tuning, EXPLORING, { a: bag(0), b: bag(1) })).toMatch(/only potions/);
    expect(combineLock(f, tuning, EXPLORING, { a: bag(0), b: { kind: 'relic', slot: 0 } })).toBe('The two items differ in name');
    expect(combineLock({ ...f, action: { kind: 'Kick' } } as unknown as FighterState, tuning, EXPLORING, { a: bag(0), b: bag(1) })).toBe('Finish your move');
  });

  it('refills one potion from another: what it holds after, what is left, and no strikes', () => {
    const f = fighter({ bag: [{ name: POTION_NAME, grade: 1, hp: 70 }, { name: POTION_NAME, grade: 1, hp: 50 }] });
    const pour = { a: bag(0), b: bag(1) };
    expect(canStageCombine(f, tuning, bag(1), bag(0))).toBe(true);
    expect(combineLock(f, tuning, EXPLORING, pour)).toBeNull();
    expect(combineLock(f, tuning, DESCENDING, pour)).toBe('Descending');
    const outcome = combineOutcome(f, tuning, pour)!;
    expect(outcome).toMatchObject({ verb: 'Pour', label: 'Health Potion 100/100 HP', windowMs: 0, to: bag(0), poured: { hp: 30, left: 20 } });
    expect(combineNote(outcome)).toBe('Moves 30 HP, never fails · 20 HP stays in the other');
  });

  it('names what a combine makes and the slot it lands in, the equipped one of the two when there is one (as `combineItems` puts it)', () => {
    const f = fighter({ relics: commons('Whetstone'), bag: commons('Whetstone', 'Whetstone') });
    // Grade 2 made: 5 + 4 × 2.
    expect(combineOutcome(f, tuning, { a: bag(0), b: bag(1) })).toEqual({ verb: 'Combine', label: 'Whetstone +2', grade: 2, windowMs: 273, to: bag(0) });
    expect(combineOutcome(f, tuning, { a: bag(1), b: { kind: 'relic', slot: 0 } })).toMatchObject({ to: { kind: 'relic', slot: 0 } });
  });

  it('combines any two Grades of one name, past Grade 3, and names the Grade made (docs/plans/item-grades.md, Stage 2)', () => {
    const f = fighter({ bag: [{ name: 'Whetstone', grade: 3 }, { name: 'Whetstone', grade: 3 }, { name: 'Whetstone', grade: 5 }, gradeOneItem('Whetstone')] });
    expect(canStageCombine(f, tuning, bag(0), null)).toBe(true);
    expect(canStageCombine(f, tuning, bag(0), bag(1))).toBe(true);
    expect(canStageCombine(f, tuning, bag(2), bag(3))).toBe(true);
    expect(combineLock(f, tuning, EXPLORING, { a: bag(0), b: bag(1) })).toBeNull();
    expect(combineOutcome(f, tuning, { a: bag(0), b: bag(1) })).toMatchObject({ label: 'Whetstone +4', grade: 4, windowMs: 226 });
    expect(combineOutcome(f, tuning, { a: bag(2), b: bag(3) })).toMatchObject({ label: 'Whetstone +6', grade: 6, windowMs: 187 });
  });
});

describe('enchanting in the Combine slot (docs/plans/delver.md, "Enchanting Weapons")', () => {
  const bag = (slot: number) => ({ kind: 'bag', slot }) as const;
  const rare = (name: string): Item => ({ name, grade: 2 });
  const runed: Item = { name: W1, grade: 2, enchants: [gradeOneItem('Whetstone')] };
  const f = () => fighter({ bag: [gradeOneItem(W1), rare('Iron Plate'), gradeOneItem(POTION_NAME), runed] });

  it('stages a Weapon beside a Relic, either way round, an equipped Relic, and an equipped Weapon with a second to fall back on', () => {
    expect(canStageCombine(f(), tuning, bag(0), bag(1))).toBe(true);
    expect(canStageCombine(f(), tuning, bag(1), bag(0))).toBe(true);
    expect(canStageCombine(f(), tuning, bag(1), bag(3))).toBe(true);
    expect(canStageCombine(f(), tuning, bag(2), bag(0))).toBe(false);
    expect(canStageCombine(f(), tuning, { kind: 'relic', slot: 0 }, bag(0))).toBe(true);
    expect(canStageCombine(f(), tuning, { kind: 'weapon', slot: 0 }, bag(1))).toBe(true);
  });

  it('names what it makes and the enchanting risk, and the Weapon a lost one in hand leaves wielded', () => {
    expect(combineOutcome(f(), tuning, { a: bag(0), b: bag(1) })).toEqual({ verb: 'Enchant', label: `${W1} · 1/1 Relic`, grade: 1, windowMs: 300, to: bag(0) });
    expect(combineOutcome(f(), tuning, { a: bag(1), b: bag(3) })).toEqual({ verb: 'Enchant', label: `${W1} +2 · 2/2 Relics`, grade: 2, windowMs: 273, to: bag(3) });
    expect(combineLock(f(), tuning, EXPLORING, { a: bag(0), b: bag(1) })).toBeNull();
    expect(combineLock(f(), tuning, EXPLORING, { a: { kind: 'weapon', slot: 0 }, b: bag(1) })).toBeNull();
    expect(combineOutcome(f(), tuning, { a: { kind: 'weapon', slot: 0 }, b: bag(1) })).toMatchObject({ verb: 'Enchant', to: { kind: 'weapon', slot: 0 }, fallback: gradeOneItem(W1) });
  });

  it('previews a socket raise: the Relic\'s Grade made, the strikes\' window, and plainly that a miss loses the whole Weapon (docs/plans/item-grades.md, Stage 3)', () => {
    // The Grade 2 Weapon holds a Whetstone already, so a second Whetstone raises it, though a Grade 2 Weapon with room would take it in a new socket.
    const raise = combineOutcome(f(), tuning, { a: bag(3), b: bag(1) });
    expect(combineOutcome(fighter({ bag: [runed, rare('Whetstone')] }), tuning, { a: bag(0), b: bag(1) })).toEqual({ verb: 'Raise', label: 'Whetstone +3', grade: 3, windowMs: 248, to: bag(0) });
    expect(raise).toMatchObject({ verb: 'Enchant' });
    expect(combineNote(combineOutcome(fighter({ bag: [runed, rare('Whetstone')] }), tuning, { a: bag(0), b: bag(1) }))).toBe('Strike window 0.25 s · miss one and the Weapon and all its Relics are lost');
    expect(combineNote(combineOutcome(f(), tuning, { a: bag(0), b: bag(1) }))).toBe('Strike window 0.30 s · miss one and both are lost');
    expect(combineNote(null)).toBe('');
  });

  it('previews a two-Weapon combine\'s overflow to the bag and the floor (docs/plans/item-grades.md, Stage 3)', () => {
    const w = (grade: number, ...enchants: Item[]): Item => ({ name: W1, grade, enchants });
    const both = [w(1, gradeOneItem('Whetstone')), w(1, rare('Iron Plate'))];
    const fits = combineOutcome(fighter({ bag: both }), tuning, { a: bag(0), b: bag(1) })!;
    expect(fits.bagged).toBeUndefined();
    expect(fits.dropped).toBeUndefined();
    expect(fits).toMatchObject({ verb: 'Combine', grade: 2, to: bag(0) });
    const three = w(3, gradeOneItem('Whetstone'), gradeOneItem('Iron Plate'), gradeOneItem('Vital Charm'));
    const other = w(3, rare("Thief's Goggles"), gradeOneItem('Whetstone'), { name: 'Iron Plate', grade: 3 });
    const filler = Array.from({ length: tuning.dungeon.inventory.bag - 2 }, () => gradeOneItem(POTION_NAME));
    const spill = combineOutcome(fighter({ bag: [three, other, ...filler] }), tuning, { a: bag(0), b: bag(1) })!;
    expect(spill).toMatchObject({ grade: 4, bagged: [rare("Thief's Goggles")], dropped: [gradeOneItem('Whetstone')] });
    expect(combineNote(spill)).toBe(`Strike window ${(spill.windowMs / 1000).toFixed(2)} s · miss one and both are lost · To bag: Thief's Goggles +2 · To floor: Whetstone`);
  });

  it('labels an enchanted Weapon with its sockets used, lists each enchantment and the room left, and pips its slot (docs/plans/item-grades.md, "Visuals")', () => {
    expect(relicCount(3, 7)).toBe('3/7 Relics');
    expect(relicCount(1, 1)).toBe('1/1 Relic');
    expect(itemLabel('Halberd', 1)).toBe('Halberd');
    expect(itemLabel('Halberd', 7)).toBe('Halberd +7');
    expect(itemLabel('Halberd', 7, 3)).toBe('Halberd +7 · 3/7 Relics');
    expect(itemName(runed)).toBe(`${W1} +2`);
    const info = itemInfo(tuning, 'weapon', W1, 2, [gradeOneItem('Whetstone')]);
    expect(info.label).toBe(`${W1} +2 · 1/2 Relics`);
    expect(info.enchants).toEqual([`✦ Whetstone: ${relicWords({ damage: 1.1 })}`, 'Room for 1 more enchantment']);
    expect(pickupInfoLines(tuning, 'weapon', W1, 2, [gradeOneItem('Whetstone')])).toContain(`✦ Whetstone: ${relicWords({ damage: 1.1 })}`);
    const slot = inventoryView(f(), tuning, EXPLORING)!.bag[3]!.item!;
    expect(slot.shownName).toBe(W1);
    expect(slot.enchants).toBe(1);
    expect(slot.sockets).toBe(2);
  });
});

describe('canPlace: the slots a dragged item lights up', () => {
  const bag0 = { kind: 'bag', slot: 0 } as const;

  it('takes an item to a slot of its kind or the bag, and out to drop or destroy', () => {
    const f = fighter();
    expect(canPlace(f, tuning, EXPLORING, { from: bag0, to: { kind: 'relic', slot: 1 } })).toBe(true);
    expect(canPlace(f, tuning, EXPLORING, { from: bag0, to: { kind: 'relic', slot: 0 } })).toBe(true);
    expect(canPlace(f, tuning, EXPLORING, { from: bag0, to: { kind: 'weapon', slot: 1 } })).toBe(false);
    expect(canPlace(f, tuning, EXPLORING, { from: bag0, to: { kind: 'belt', slot: 0 } })).toBe(false);
    expect(canPlace(f, tuning, EXPLORING, { from: bag0, to: { kind: 'bag', slot: 4 } })).toBe(true);
    expect(canPlace(f, tuning, EXPLORING, { from: bag0, to: 'drop' })).toBe(true);
    expect(canPlace(f, tuning, EXPLORING, { from: bag0, to: 'destroy' })).toBe(true);
  });

  it('lets the only Weapon go to the bag, the floor or Destroy', () => {
    const one = fighter({ weapons: commons(W0) });
    expect(canPlace(one, tuning, EXPLORING, { from: { kind: 'weapon', slot: 0 }, to: { kind: 'bag', slot: 3 } })).toBe(true);
    for (const to of ['drop', 'destroy'] as const) expect(canPlace(one, tuning, EXPLORING, { from: { kind: 'weapon', slot: 0 }, to })).toBe(true);
    expect(canPlace(fighter(), tuning, EXPLORING, { from: { kind: 'weapon', slot: 0 }, to: { kind: 'bag', slot: 3 } })).toBe(true);
  });

  it('while busy lets the bag be rearranged and emptied into Destroy only', () => {
    const busy = { ...fighter(), action: { kind: 'Kick' } } as unknown as FighterState;
    expect(canPlace(busy, tuning, EXPLORING, { from: bag0, to: { kind: 'bag', slot: 4 } })).toBe(true);
    expect(canPlace(busy, tuning, EXPLORING, { from: bag0, to: 'destroy' })).toBe(true);
    expect(canPlace(busy, tuning, EXPLORING, { from: bag0, to: 'drop' })).toBe(false);
    expect(canPlace(busy, tuning, EXPLORING, { from: bag0, to: { kind: 'relic', slot: 1 } })).toBe(false);
  });

  it('allows nothing while Descending or outside a Run', () => {
    expect(canPlace(fighter(), tuning, DESCENDING, { from: bag0, to: { kind: 'bag', slot: 4 } })).toBe(false);
    expect(canPlace(fighter(), tuning, undefined, { from: bag0, to: { kind: 'bag', slot: 4 } })).toBe(false);
  });
});

describe('what the view allows is what the Simulation acts on', () => {
  /** A Run for Player 0 with these items, stepped once. */
  function run(): MatchState {
    const m = newRun();
    const stocked = { ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === 0 ? holdInventory(f, { ...f.inventory!, weapons: commons(W0, W1), relics: [], weapon: 0, belt: [], bag: commons('Whetstone', 'Iron Plate') }, tuning) : f)) } };
    return stepMatch(stocked, stocked.duel.fighters.map(() => IDLE_INTENT), tuning);
  }
  const send = (m: MatchState, intent: Partial<typeof IDLE_INTENT>) => stepMatch(m, m.duel.fighters.map((_, i) => (i === 0 ? { ...IDLE_INTENT, ...intent } : IDLE_INTENT)), tuning).duel.fighters[0]!;

  it('a move the view allows is acted on, while Exploring', () => {
    const m = run();
    expect(m.delver!.phase).toBe('Exploring');
    const f = m.duel.fighters[0]!;
    const ctx = { phase: m.delver!.phase };
    const equip = { from: { kind: 'bag', slot: 0 }, to: { kind: 'relic', slot: 2 } } as const;
    const drop = { from: { kind: 'bag', slot: 1 }, to: 'drop' } as const;
    expect([canPlace(f, tuning, ctx, equip), canPlace(f, tuning, ctx, drop)]).toEqual([true, true]);
    expect(send(m, { place: equip }).inventory!.relics).toEqual([null, null, gradeOneItem('Whetstone')]);
    expect(send(m, { place: drop }).inventory!.bag).toEqual([gradeOneItem('Whetstone')]);
    expect(send(m, { wield: 1 }).inventory!.weapon).toBe(1);
  });
});

describe('the key that says when to redraw', () => {
  const view = (f: FighterState, phase: DelverPhase | undefined = 'Exploring') => inventoryView(f, tuning, phase && { phase });

  it('is the same for the same view, and differs outside a Run', () => {
    expect(inventoryViewKey(view(fighter()))).toBe(inventoryViewKey(view(fighter())));
    expect(inventoryViewKey(null)).not.toBe(inventoryViewKey(view(fighter())));
    // Never the empty string the screen starts from (`shown`), or a closed-then-opened screen outside a Run would stay blank.
    expect(inventoryViewKey(null)).not.toBe('');
  });

  it('changes with the items, their slots, the mark and the lock', () => {
    const key = inventoryViewKey(view(fighter()));
    expect(inventoryViewKey(view(fighter({ weapons: commons(W0, W2) })))).not.toBe(key);
    expect(inventoryViewKey(view(fighter({ weapon: 1 })))).not.toBe(key);
    expect(inventoryViewKey(view(fighter({ bag: [null, gradeOneItem('Whetstone')] })))).not.toBe(key);
    expect(inventoryViewKey(view(fighter({ relics: [null, gradeOneItem('Iron Plate')] })))).not.toBe(key);
    expect(inventoryViewKey(view(fighter(), 'Descending'))).not.toBe(key);
    expect(inventoryViewKey(view(fighter(), undefined))).not.toBe(inventoryViewKey(view(fighter(), 'Descending')));
    // The numbers are the character sheet's: its own key changes with them.
    expect(characterSheetKey(characterSheet({ ...fighter(), daggers: 0 }, tuning))).not.toBe(characterSheetKey(characterSheet(fighter(), tuning)));
  });

  it('leaves out the icons’ SVG text', () => {
    const v = view(fighter())!;
    const plain = { ...v, weapons: v.weapons.map((s) => (s.item ? { ...s, item: { ...s.item, icon: '<svg>other</svg>' } } : s)) };
    expect(inventoryViewKey(plain)).toBe(inventoryViewKey(v));
  });
});

describe('the inventory view for the second Player (Fighter 1)', () => {
  it('shows Fighter 1’s own Inventory, not Fighter 0’s', () => {
    const m = createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:4242', humans: 2, teams: [0, 0, ...Array<number>(MAX_TEAM_SIZE).fill(1)] });
    const [f0, f1] = m.duel.fighters as [FighterState, FighterState];
    const second = holdInventory(f1, { ...f1.inventory!, weapons: commons(W2), relics: commons('Iron Plate'), weapon: 0 }, tuning);
    const v = inventoryView(second, tuning, EXPLORING)!;
    expect(v.weapons[0]!.item!.name).toBe(W2);
    expect(v.relics[0]!.item).toMatchObject({ name: 'Iron Plate' });
    expect(v.lock).toBeNull();
    expect(inventoryView(f0, tuning, EXPLORING)!.relics[0]!.item).toBeNull();
  });
});

describe('the inventory screen in a Delver Run', () => {
  it('is locked while Descending, whatever else is wrong', () => {
    expect(inventoryLock(fighter(), DESCENDING)).toBe('Descending');
    expect(inventoryLock({ ...fighter(), hp: 0 }, DESCENDING)).toBe('Descending');
  });

  it('anywhere while Exploring, the usual checks: free when Idle on the ground, else the reason', () => {
    const f = fighter();
    const at = { phase: 'Exploring' } as const;
    expect(inventoryLock(f, at)).toBeNull();
    expect(inventoryLock({ ...f, hp: 0, death: { tick: 0, cause: 'Fall', blow: null } }, at)).toBe('You have fallen');
    expect(inventoryLock({ ...f, air: { kind: 'Jump' } as unknown as FighterState['air'] }, at)).toBe('Land first');
  });
});

describe('the inventory view of a Consumable (Stage 10)', () => {
  const held = () => fighter({ belt: commons('Health Potion', 'Map'), bag: commons('Resurrection Stone') });
  const notes = (f: FighterState, ctx: Parameters<typeof inventoryView>[2]) => items(inventoryView(f, tuning, ctx)!.belt).map((item) => item.lines.at(-1));

  it('sits on the belt with its key, its effect in words and its own icon; in the bag it says to right-click it', () => {
    const v = inventoryView({ ...held(), hp: 10 }, tuning, { ...EXPLORING, fallen: true })!;
    const [potion, map] = items(v.belt);
    expect(potion!.lines).toEqual(['Consumable', 'Drink: heals up to 100 HP', 'Press 3 or right-click to use']);
    expect(map!.lines.at(-1)).toBe('Press 4 or right-click to use');
    for (const item of [potion!, map!]) expect(item.icon).toContain('<svg');
    expect(items(v.bag)[0]!.lines.at(-1)).toBe('Right-click to use');
  });

  it('is usable mid-Action and in the air, where nothing can be equipped', () => {
    const busy = { ...held(), hp: 10, action: { kind: 'Kick' }, air: { vy: 1 } } as unknown as FighterState;
    const v = inventoryView(busy, tuning, { ...EXPLORING, fallen: true })!;
    expect(v.lock).not.toBeNull();
    expect(notes(busy, { ...EXPLORING, fallen: true })).toEqual(['Press 3 or right-click to use', 'Press 4 or right-click to use']);
  });

  it('says why a use would be refused: full HP, the Floor mapped, Descending, fallen', () => {
    expect(notes(held(), { ...EXPLORING, mapped: true })).toEqual(['Cannot use now: Already at full HP', 'Cannot use now: Floor already mapped']);
    expect(notes(held(), DESCENDING)).toEqual(['Cannot use now: Descending', 'Cannot use now: Descending']);
    expect(notes({ ...held(), hp: 0 }, EXPLORING)).toEqual(['Cannot use now: You have fallen', 'Cannot use now: You have fallen']);
  });

  it('changes the view key when a use becomes available', () => {
    expect(inventoryViewKey(inventoryView(held(), tuning, EXPLORING))).not.toBe(inventoryViewKey(inventoryView({ ...held(), hp: 10 }, tuning, EXPLORING)));
  });
});

describe('Grade in the inventory view', () => {
  const rare = (name: string): Item => ({ name, grade: 2 });
  const legendary = (name: string): Item => ({ name, grade: 3 });
  const relicOf = (item: Item) => items(inventoryView(fighter({ relics: [item] }), tuning, EXPLORING)!.relics)[0]!;
  const weaponOf = (item: Item) => items(inventoryView(fighter({ weapons: [item], weapon: 0 }), tuning, EXPLORING)!.weapons)[0]!;

  it('scales a Relic\'s words and labels it with its Grade', () => {
    const v = relicOf(rare('Whetstone'));
    expect([v.lines, v.label, v.grade]).toEqual([['Relic', '+15% damage'], 'Whetstone +2', 2]);
  });

  it('scales an upside and leaves a downside as it is', () => {
    expect(relicOf(legendary('Glass Cannon')).lines[1]).toBe('+60% damage, +25% damage taken');
  });

  it("lists a Weapon's scaled effects, then its Grade damage, apart from the Weapon's own damage effect", () => {
    expect(weaponOf(rare('Longsword')).lines[2]).toBe('+15% damage, +15% damage (+2)');
    // Its Special's line comes before them (`weaponTrait`).
    expect(weaponOf(legendary('Arming Sword')).lines[1]).toContain('Primed Blade');
    expect(weaponOf(legendary('Arming Sword')).lines[2]).toBe('-28% block impact taken, +30% damage (+3)');
    expect(weaponOf(gradeOneItem('Arming Sword')).lines[2]).toBe('-15% block impact taken');
  });

  it('labels a Common item with its bare name', () => {
    const v = weaponOf(gradeOneItem('Arming Sword'));
    expect([v.label, v.grade]).toEqual(['Arming Sword', 1]);
    expect(relicOf(gradeOneItem('Whetstone')).label).toBe('Whetstone');
  });

  it('puts the Grade in the key', () => {
    const key = (item: Item) => inventoryViewKey(inventoryView(fighter({ relics: [item] }), tuning, EXPLORING));
    expect(key(gradeOneItem('Whetstone'))).not.toBe(key(rare('Whetstone')));
  });
});

describe('a pickup\'s info (issue #159: see an item before picking it up)', () => {
  it('names a Relic\'s kind and its effects scaled by its Grade, as the inventory screen reads them', () => {
    expect(pickupInfoLines(tuning, 'relic', 'Whetstone', 1)).toEqual(['Relic', '+10% damage']);
    expect(pickupInfoLines(tuning, 'relic', 'Whetstone', 3)).toEqual(['Relic', '+20% damage']);
  });

  it('names a Consumable as one, with what it does once used', () => {
    expect(pickupInfoLines(tuning, 'consumable', 'Health Potion', 1)).toEqual(['Consumable', 'Drink: heals up to 100 HP']);
    expect(pickupInfoLines(tuning, 'consumable', 'Health Potion', 3)).toEqual(['Consumable', 'Drink: heals up to 300 HP']);
  });

  it('gives a Weapon\'s real damage beside its base, and its Grade\'s extra damage', () => {
    const weapon = tuning.weapons['Arming Sword']!;
    expect(pickupInfoLines(tuning, 'weapon', 'Quarterstaff', 1).slice(0, 2)).toEqual(['Weapon · 20 damage', expect.stringMatching(/^Whirlwind: .* · Leg sweep: a left or right swing to the legs knocks down$/)]);
    const [what, trait, words] = pickupInfoLines(tuning, 'weapon', 'Arming Sword', 2);
    expect(trait).toContain('Primed Blade');
    expect(what).toBe(`Weapon · ${Number((weapon.damage * 1.15).toFixed(1))} damage (base ${weapon.damage})`);
    expect(words).toContain('+15% damage (+2)');
  });

  it("shows the damage the character sheet does, for a Weapon with its own damage effect, a Grade and an enchantment", () => {
    const item: Item = { name: 'Longsword', grade: 2, enchants: [{ name: 'Whetstone', grade: 2 }] };
    const f = fighter({ weapons: [item], weapon: 0, relics: [] });
    const sheet = characterSheet({ ...f, mods: inventoryMods(tuning, f.inventory!) }, tuning).find((s) => s.key === 'damage')!;
    expect(pickupInfoLines(tuning, 'weapon', 'Longsword', 2, item.enchants)[0]).toBe(`Weapon · ${sheet.value} damage (base ${tuning.weapons.Longsword!.damage})`);
  });

  it('names the Special whose icon stands by the special move\'s line: a Weapon\'s own, else its kind\'s, and none for another item', () => {
    expect(itemSpecial(tuning, 'weapon', 'Arming Sword')).toBe('Primed Blade');
    expect(itemSpecial(tuning, 'weapon', 'Arming Sword', 'Flurry')).toBe('Flurry');
    expect(pickupInfoLines(tuning, 'weapon', 'Arming Sword', 1, [], 'Flurry')[TRAIT_LINE]).toMatch(/^Flurry: /);
    expect(itemSpecial(tuning, 'relic', 'Whetstone')).toBeUndefined();
    expect(itemSpecial(tuning, 'key', 'Exit Key')).toBeUndefined();
  });

  it('says the same as the inventory screen\'s tooltip for the item', () => {
    const v = inventoryView(fighter(), tuning, EXPLORING)!;
    for (const s of [...v.weapons, ...v.relics, ...v.bag]) {
      if (!s.item) continue;
      const info = pickupInfoLines(tuning, s.item.kind, s.item.name, s.item.grade);
      expect(s.item.lines.slice(0, info.length)).toEqual(info);
    }
    expect(itemInfo(tuning, 'weapon', W0, 1).words).toBe(relicWords(tuning.weapons[W0]!.loot?.effects ?? {}));
  });
});

describe('the Upgrades tab (docs/plans/delver-xp.md, Stage 3)', () => {
  const names = tuning.upgrades.upgrades.map((u) => u.name);
  const K = (name: string): number => names.indexOf(name);
  /** A Player's Fighter holding Upgrade ranks by name. */
  const ranked = (ranks: Record<string, number> = {}): FighterState => fighter({ upgrades: names.map((n) => ranks[n] ?? 0) });
  /** A Run's context: `xp` earned, and every Buy refused for `why` (null: none refused). */
  const ctx = (xp: number, why: BuyRefusal | null = null, phase: DelverPhase = 'Exploring') => ({ phase, xp, buy: names.map(() => why) });
  const row = (f: FighterState, name: string, context = ctx(10_000)) => upgradesView(f, tuning, context)!.rows[K(name)]!;

  it('lists every Upgrade in file order with its icon, what one rank gives and its rank', () => {
    const v = upgradesView(ranked({ Strength: 2 }), tuning, ctx(1000))!;
    expect(v.rows.map((r) => r.name)).toEqual(names);
    expect(v.rows.map((r) => r.index)).toEqual(names.map((_, k) => k));
    expect(v.rows.map((r) => r.words)).toEqual(['+1 Relic slot', '+1 bag slot', '+10% damage', '-10% damage taken', '+10% max HP', '+1 Throwable', 'heal 5 HP on a kill', '+15% Rage gained', '+15% Special damage and duration']);
    for (const r of v.rows) expect(r.icon).toContain('<svg');
    expect(new Set(v.rows.map((r) => r.icon)).size).toBe(names.length);
    expect(row(ranked({ Strength: 2 }), 'Strength').rank).toBe('2 / 5');
    expect(row(ranked(), 'Relic Slot').rank).toBe('0 / 2');
  });

  it("says what the next rank makes the total, from the Simulation's own folds", () => {
    const next = (name: string, rank: number) => row(ranked({ [name]: rank }), name).next;
    expect(next('Strength', 2)).toBe('+20% → +30% damage');
    expect(next('Strength', 0)).toBe('0% → +10% damage');
    expect(next('Toughness', 1)).toBe('-10% → -19% damage taken');
    expect(next('Vigour', 0)).toBe('0% → +10% max HP');
    expect(next('Dagger Belt', 1)).toBe('+1 Throwable → +2 Throwables');
    expect(next('Bloodthirst', 1)).toBe('heal 5 → 10 HP on a kill');
    expect(next('Special Power', 1)).toBe('+15% → +30% Special damage and duration');
    expect(next('Relic Slot', 0)).toBe(`${tuning.dungeon.inventory.relics} → ${tuning.dungeon.inventory.relics + 1} Relic slots`);
    expect(next('Pack Slot', 1)).toBe(`${tuning.dungeon.inventory.bag + 1} → ${tuning.dungeon.inventory.bag + 2} bag slots`);
  });

  it('prices the next rank, and a maxed Upgrade shows its total, no price and "Maxed"', () => {
    expect(row(ranked({ Strength: 1 }), 'Strength').cost).toBe(160);
    const maxed = row(ranked({ Strength: 5 }), 'Strength', ctx(10_000, 'maxed'));
    expect(maxed).toMatchObject({ rank: '5 / 5', maxed: true, next: '+50% damage', cost: null, buy: { available: false, reason: 'Maxed' } });
  });

  it('shows the balance: the Run\'s XP less what this Player spent', () => {
    expect(upgradesView(ranked(), tuning, ctx(300))!.balance).toBe(300);
    expect(upgradesView(ranked({ Strength: 2, 'Dagger Belt': 1 }), tuning, ctx(400))!.balance).toBe(400 - 100 - 160 - 60);
    expect(upgradesView(ranked({ Strength: 1 }), tuning, ctx(190))!.balance).toBe(90);
  });

  it('greys each Buy with its reason in words', () => {
    const f = ranked({ Strength: 1 });
    const reason = (why: BuyRefusal) => row(f, 'Strength', ctx(190, why)).buy;
    expect(reason('fire')).toEqual({ label: 'Buy', available: false, reason: 'Rest at a fire to spend XP' });
    expect(reason('xp').reason).toBe('Not enough XP (need 160, have 90)');
    expect(reason('maxed').reason).toBe('Maxed');
    expect(reason('busy').reason).toBe('Not while fighting, in the air or fallen');
    expect(reason('phase').reason).toBe('Not while descending');
    expect(reason('player').reason).toBe('Only a Player at the keys can buy');
    expect(reason('upgrade').reason).toBe('No such Upgrade');
    expect(reason('rage').reason).toBe('No use to them: an AI has no Rage');
    expect(row(f, 'Strength', ctx(190)).buy).toEqual({ label: 'Buy', available: true, reason: null });
    // Outside a Run (no context, or one with no buy list): greyed, and still readable.
    expect(upgradesView(f, tuning)!.rows[K('Strength')]!.buy.reason).toBe('Only in a Run');
    expect(upgradesView(f, tuning, EXPLORING)!.rows[K('Strength')]!.buy.reason).toBe('Only in a Run');
  });

  it('says a reason that greys every Buy once, on the status line; a short balance or a max stays the row\'s own', () => {
    for (const why of ['fire', 'busy', 'phase', 'player'] as const) expect(upgradesView(ranked(), tuning, ctx(0, why))!.lock).toBe(buyRefusalWords(why, null, 0));
    expect(upgradesView(ranked(), tuning, ctx(0, 'xp'))!.lock).toBeNull();
    expect(upgradesView(ranked(), tuning, ctx(0, 'maxed'))!.lock).toBeNull();
    expect(upgradesView(ranked(), tuning, ctx(0))!.lock).toBeNull();
  });

  it('is null for a Fighter with no inventory', () => {
    const { inventory: _gone, ...bare } = fighter();
    expect(upgradesView(bare, tuning, ctx(0))).toBeNull();
  });

  it('changes its key with the balance, a rank, and a Buy\'s availability or reason', () => {
    const key = (f: FighterState, c: DelverContext) => upgradesViewKey(upgradesView(f, tuning, c));
    const base = key(ranked(), ctx(100));
    expect(key(ranked(), ctx(100))).toBe(base);
    expect(key(ranked(), ctx(101))).not.toBe(base);
    expect(key(ranked({ Vigour: 1 }), ctx(180))).not.toBe(base);
    expect(key(ranked(), ctx(100, 'fire'))).not.toBe(base);
    expect(key(ranked(), ctx(100, 'busy'))).not.toBe(key(ranked(), ctx(100, 'fire')));
  });

  it('joins the shared words of a change once (arrowWords)', () => {
    expect(arrowWords('+20% damage', '+30% damage')).toBe('+20% → +30% damage');
    expect(arrowWords('4 Relics equipped', '5 Relics equipped')).toBe('4 → 5 Relics equipped');
    expect(arrowWords('heal 5 HP on a kill', 'heal 10 HP on a kill')).toBe('heal 5 → 10 HP on a kill');
    expect(arrowWords('+0 daggers', '+1 dagger')).toBe('0 daggers → +1 dagger');
  });
});

describe('the Upgrades tab greys its Buys by the Simulation\'s rule (buyRefusal)', { timeout: 60_000 }, () => {
  const base = flatFloors(tuning);
  const t: TuningData = { ...base, delver: { ...base.delver, tiers: 1, floorsPerTier: 3, postFill: 0, patrolFill: 0 } };
  const STRENGTH = t.upgrades.upgrades.findIndex((u) => u.name === 'Strength');
  const start = createMatch(t, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:4242', teams: [0, 0, 0, 1, 1, 1, 1], humans: 2, players: [0, 1] });
  const fire = floorOf(t, start.arena)!.plan.markers.fires[0]!;
  const setup = (xp: number, dx: number, f: (x: FighterState) => FighterState = (x) => x): MatchState => ({
    ...start,
    delver: { ...start.delver!, xp },
    duel: { ...start.duel, fighters: start.duel.fighters.map((x, k) => (k === 0 ? f({ ...x, position: { x: fire.x + dx, z: fire.z }, y: fire.y }) : x)) },
  });
  const strength = (m: MatchState, me = 0) => upgradesView(m.duel.fighters[me], t, delverContextOf(m, t, me))!.rows[STRENGTH]!.buy;

  it('offers a Buy at a fire with the XP, and the Simulation accepts it', () => {
    const m = setup(1000, 0);
    expect(strength(m).available).toBe(true);
    const after = stepMatch(m, m.duel.fighters.map((_, k) => (k === 0 ? { ...IDLE_INTENT, buy: STRENGTH } : IDLE_INTENT)), t);
    expect(after.events.some((e) => e.type === 'UpgradeBought')).toBe(true);
  });

  it('greys it away from a fire, short of XP, in the air, for a Player taken over, and while Descending, as stepDelver would refuse', () => {
    expect(strength(setup(1000, 30)).reason).toBe('Rest at a fire to spend XP');
    expect(strength(setup(50, 0)).reason).toBe('Not enough XP (need 100, have 50)');
    expect(strength(setup(1000, 0, (f) => ({ ...f, air: {} as never }))).reason).toBe('Not while fighting, in the air or fallen');
    // A Player an AI Takeover has taken (`away`) buys no more.
    const taken = setup(1000, 0);
    expect(strength({ ...taken, delver: { ...taken.delver!, away: [0] } }).reason).toBe('Only a Player at the keys can buy');
    const descending = setup(1000, 0);
    expect(strength({ ...descending, delver: { ...descending.delver!, phase: 'Descending' } }).reason).toBe('Not while descending');
    // Each greyed reason is one the Simulation refuses for.
    const away = setup(1000, 30);
    const after = stepMatch(away, away.duel.fighters.map((_, k) => (k === 0 ? { ...IDLE_INTENT, buy: STRENGTH } : IDLE_INTENT)), t);
    expect(after.events.some((e) => e.type === 'UpgradeBought')).toBe(false);
  });

  it('can be read away from a fire: the balance, the rows and their prices', () => {
    const v = upgradesView(setup(250, 30).duel.fighters[0], t, delverContextOf(setup(250, 30), t, 0))!;
    expect(v.balance).toBe(250);
    expect(v.lock).toBe('Rest at a fire to spend XP');
    expect(v.rows.map((r) => r.cost)).toEqual(t.upgrades.upgrades.map((u) => u.costs[0]));
  });
});

describe('inventoryView: the Throwable slot (docs/plans/throwables.md, Stage 5)', () => {
  const SPEAR = 'Throwing Spear';
  const FUMA = 'Fuma Shuriken';
  const KNIVES = 'Throwing Knives';

  it('shows an empty slot as empty, with no throwing numbers on the character sheet nor pips on the HUD', () => {
    const empty = fighter({ throwable: undefined });
    const v = inventoryView(empty, tuning, EXPLORING)!;
    expect(v.throwable.ref).toEqual({ kind: 'throwable', slot: 0 });
    expect(v.throwable.item).toBeNull();
    expect(characterSheet(empty, tuning).filter((n) => n.key === 'daggers' || n.key === 'daggerDamage')).toEqual([]);
    expect(daggerCapacity(tuning, empty)).toBe(0);
  });

  it('shows the Throwing Knives equipped as any Item, with their count', () => {
    const f = fighter({ throwable: gradeOneItem(KNIVES) });
    expect(inventoryView(f, tuning, EXPLORING)!.throwable.item).toMatchObject({ name: KNIVES, kind: 'throwable' });
    expect(itemInfo(tuning, 'throwable', KNIVES, 1)).toMatchObject({ kind: 'Throwable', damage: tuning.dagger.damage });
    expect(characterSheet(f, tuning).find((n) => n.label === 'Knives')!.value).toBe(`${tuning.dagger.count} / ${tuning.dagger.count}`);
  });

  it('shows an equipped Spear with its Grade damage; a Fuma carried in the bag, which may be swapped in', () => {
    const f = fighter({ throwable: { name: SPEAR, grade: 2 }, bag: commons(FUMA) });
    const v = inventoryView(f, tuning, EXPLORING)!;
    expect(v.throwable.item).toMatchObject({ name: SPEAR, label: `${SPEAR} +2`, kind: 'throwable' });
    expect(v.throwable.item!.lines[1]).toMatch(/knocks down.*only a shield Blocks it.*\+15% damage \(\+2\)/);
    expect(v.bag[0]!.item).toMatchObject({ name: FUMA, kind: 'throwable' });
    expect(v.bag[0]!.item!.lines[1]).toMatch(/cuts through everyone in its path/);
    expect(canPlace(f, tuning, EXPLORING, { from: { kind: 'bag', slot: 0 }, to: { kind: 'throwable', slot: 0 } })).toBe(true);
    expect(characterSheet(f, tuning).find((n) => n.label === SPEAR)).toBeDefined();
  });

  it("labels a Throwable pickup as a Throwable, with its damage and rules", () => {
    expect(itemInfo(tuning, 'throwable', FUMA, 1)).toMatchObject({ kind: 'Throwable', damage: tuning.throwables[FUMA]!.damage });
    expect(itemInfo(tuning, 'relic', FUMA, 1)).toMatchObject({ kind: 'Throwable' });
    expect(pickupInfoLines(tuning, 'throwable', SPEAR, 1)[0]).toBe('Throwable · 20 damage');
    expect(pickupInfoLines(tuning, 'throwable', SPEAR, 3)[0]).toBe('Throwable · 26 damage (base 20)');
    expect(pickupInfoLines(tuning, 'throwable', FUMA, 2)[0]).toBe('Throwable · 34.5 damage (base 30)');
  });
});

describe('refusal messages', () => {
  const bag = (slot: number) => ({ kind: 'bag', slot }) as const;
  it('says why a Consumable cannot join a Combine slot, and lets the only Weapon', () => {
    const f = fighter({ bag: commons('Whetstone', POTION_NAME) });
    expect(stageRefusal(f, tuning, { kind: 'weapon', slot: 0 }, null)).toBeNull();
    expect(stageRefusal(fighter({ weapons: commons(W0) }), tuning, { kind: 'weapon', slot: 0 }, null)).toBeNull();
    expect(stageRefusal(f, tuning, bag(1), null)).toBeNull();
    expect(stageRefusal(fighter({ bag: commons('Map') }), tuning, bag(0), null)).toMatch(/only potions/);
    expect(stageRefusal(f, tuning, bag(0), null)).toBeNull();
  });
  it('says why a move is refused', () => {
    const f = fighter({ bag: commons('Whetstone', POTION_NAME) });
    expect(placeRefusal(f, tuning, EXPLORING, { from: bag(0), to: { kind: 'weapon', slot: 0 } })).toMatch(/doesn't fit/);
    const lone = fighter({ weapons: [gradeOneItem(W0)] });
    expect(placeRefusal(lone, tuning, EXPLORING, { from: { kind: 'weapon', slot: 0 }, to: 'drop' })).toBeNull();
    expect(placeRefusal(f, tuning, { phase: 'Descending' }, { from: bag(0), to: { kind: 'relic', slot: 0 } })).toMatch(/now/);
    expect(placeRefusal(f, tuning, EXPLORING, { from: bag(0), to: bag(1) })).toBeNull();
  });
});

describe('a plain inventory, held outside a Run (ADR 0042)', () => {
  const [duelist] = createMatch(tuning, { bestOf: 1, weapons: ['Longsword', W1], throwables: ['Throwing Spear', null], metered: [0] }).duel.fighters;
  const PUT_AWAY = { from: { kind: 'weapon', slot: 0 }, to: { kind: 'bag', slot: 0 } } as const;

  it("draws the same slots as a Run's, holding what the Player came with, and changes with no Run", () => {
    const v = inventoryView(duelist, tuning)!;
    const run = inventoryView(fighter(), tuning, EXPLORING)!;
    expect([v.weapons, v.relics, v.belt, v.bag].map((s) => s.length)).toEqual([run.weapons, run.relics, run.belt, run.bag].map((s) => s.length));
    expect([v.plain, run.plain]).toEqual([true, false]);
    expect([names(v.weapons), v.throwable.item!.name, v.lock]).toEqual([['Longsword', null], 'Throwing Spear', null]);
    expect(canPlace(duelist, tuning, undefined, PUT_AWAY)).toBe(true);
    expect(placeRefusal(duelist, tuning, undefined, PUT_AWAY)).toBeNull();
  });

  it('refuses to drop or destroy, and has no Upgrades', () => {
    for (const to of ['drop', 'destroy'] as const) {
      expect(canPlace(duelist, tuning, undefined, { from: PUT_AWAY.from, to })).toBe(false);
      expect(placeRefusal(duelist, tuning, undefined, { from: PUT_AWAY.from, to })).toBe('Only in a Run');
    }
    expect(upgradesView(duelist, tuning)).toBeNull();
  });

  it("does not promise a Weapon's own Run effects, which do not count: not on its tooltip, nor on the character sheet", () => {
    const perks = itemInfo(tuning, 'weapon', 'Longsword', 1).words;
    expect(perks).not.toBe('');
    expect(inventoryView(duelist, tuning)!.weapons[0]!.item!.lines).not.toContain(perks);
    expect(inventoryView(duelist, tuning)!.weapons[0]!.item!.lines[0]).toBe(`Weapon · ${tuning.weapons.Longsword!.damage} damage`);
    const damage = characterSheet(duelist, tuning).find((s) => s.key === 'damage')!;
    expect(damage.value).toBe(String(tuning.weapons.Longsword!.damage));
    expect(damage.lines.join()).not.toMatch(/%/);
  });

  it('still waits for the Fighter to finish its move', () => {
    expect(inventoryLock({ ...duelist!, air: { vy: 0 } } as unknown as FighterState)).toBe('Land first');
  });
});
