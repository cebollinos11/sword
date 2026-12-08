import { describe, expect, it } from 'vitest';
import { canChangeInventory, commonItem, createMatch, holdInventory, IDLE_INTENT, inDuel, MAX_TEAM_SIZE, stepMatch, type BuyRefusal, type DelverPhase, type FighterState, type Inventory, type Item, type MatchState } from '../sim';
import { floorOf } from '../sim/delver';
import { flatFloors } from '../sim/delver/flat.testdata';
import { loadTuningData, type TuningData } from '../tuning';
import { relicWords } from './loot';
import { arrowWords, buyRefusalWords, delverContextOf, inventoryLock, inventoryView, inventoryViewKey, itemInfo, pickupInfoLines, upgradesView, upgradesViewKey, type DelverContext, type ItemView } from './inventoryView';

const tuning = loadTuningData();
const [W0, W1, W2] = Object.keys(tuning.weapons) as [string, string, string];
/** Common Items by name. */
const commons = (...names: string[]) => names.map(commonItem);

const newRun = (): MatchState => createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:4242', teams: [0, 0, ...Array<number>(MAX_TEAM_SIZE).fill(1)] });

/** A Player's Fighter in a Run, holding `inv` (its Mods folded), Idle and on the ground. */
function fighter(inv: Partial<Inventory> = {}): FighterState {
  const f = newRun().duel.fighters[0]!;
  return holdInventory(f, { ...f.inventory!, weapons: commons(W0, W1), relics: commons('Whetstone', 'Iron Plate'), weapon: 0, equipped: [1], ...inv }, tuning);
}

/** A Run's phases as the screen gets them (`DelverContext`). */
const EXPLORING = { phase: 'Exploring' } as const;
const DESCENDING = { phase: 'Descending' } as const;

const items = (list: readonly { item: ItemView | null }[]): ItemView[] => list.flatMap((s) => (s.item ? [s.item] : []));

describe('the inventory view', () => {
  it('has a slot per size in the Tuning Data, filled in the order picked up, the rest empty', () => {
    const v = inventoryView(fighter(), tuning, EXPLORING)!;
    const sizes = tuning.dungeon.inventory;
    expect(v.weapons).toHaveLength(sizes.weapons);
    expect(v.relics).toHaveLength(sizes.relics);
    expect(v.weapons.map((s) => s.item?.name ?? null)).toEqual([W0, W1, null]);
    expect(v.relics.map((s) => s.item?.name ?? null)).toEqual(['Whetstone', 'Iron Plate', null, null, null, null]);
    expect(v.weapons.map((s) => s.ref)).toEqual([0, 1, 2].map((slot) => ({ kind: 'weapon', slot })));
    expect(v.relics[5]!.ref).toEqual({ kind: 'relic', slot: 5 });
    expect(v.relicsEquipped).toBe('1 / 3 equipped');
  });

  it('is null for a Fighter with no inventory (outside a Run)', () => {
    const { inventory: _gone, ...bare } = fighter();
    expect(inventoryView(bare, tuning, EXPLORING)).toBeNull();
    expect(inventoryView(undefined, tuning, EXPLORING)).toBeNull();
  });

  it('marks the Weapon wielded and the Relics equipped, and gives each item its icon and each Relic its effects in words', () => {
    const v = inventoryView(fighter(), tuning, EXPLORING)!;
    const [w0, w1] = items(v.weapons);
    const [whetstone, plate] = items(v.relics);
    expect([w0!.marked, w1!.marked]).toEqual([true, false]);
    expect([whetstone!.marked, plate!.marked]).toEqual([false, true]);
    expect(whetstone!.words).toBe('+10% damage');
    expect(plate!.words).toBe('-10% damage taken');
    expect(w0!.words).toBe(relicWords(tuning.weapons[W0]!.loot?.effects ?? {}));
    for (const item of [w0!, w1!, whetstone!, plate!]) expect(item.icon).toContain('<svg');
  });

  it("shows the Fighter's numbers: damage and damage taken as factors, max HP, daggers held of daggers carried", () => {
    const v = inventoryView(fighter({ equipped: [0, 1] }), tuning, EXPLORING)!;
    expect(v.numbers).toEqual([
      { label: 'Damage', value: '×1.1' },
      { label: 'Damage taken', value: '×0.9' },
      { label: 'Max HP', value: String(Math.round(tuning.fighter.maxHp)) },
      { label: 'Daggers', value: `${tuning.dagger.count} / ${tuning.dagger.count}` },
    ]);
    const bare = inventoryView(fighter({ equipped: [] }), tuning, EXPLORING)!;
    expect(bare.numbers[0]!.value).toBe('×1');
    expect(bare.numbers[1]!.value).toBe('×1');
  });

  it('shows the numbers the equipped Relics give: more max HP and more daggers', () => {
    const hp = tuning.relics.find((r) => r.effects.maxHp)!;
    const dag = tuning.relics.find((r) => r.effects.daggers)!;
    const f = fighter({ relics: commons(hp.name, dag.name), equipped: [0, 1] });
    const v = inventoryView(f, tuning, EXPLORING)!;
    expect(v.numbers[2]!.value).toBe(String(Math.round(tuning.fighter.maxHp * (1 + hp.effects.maxHp!))));
    expect(v.numbers[3]!.value).toBe(`${f.daggers} / ${tuning.dagger.count + dag.effects.daggers!}`);
  });

  it('offers a carried Weapon to wield and to drop, the wielded Weapon to neither', () => {
    const [wielded, carried] = items(inventoryView(fighter(), tuning, EXPLORING)!.weapons);
    expect(wielded!.drop).toBeNull();
    expect(wielded!.equip).toBeNull();
    expect(carried!.equip).toEqual({ label: 'Wield', available: true, reason: null });
    expect(carried!.drop).toEqual({ label: 'Drop', available: true, reason: null });
  });

  it('never offers the wielded Weapon for a drop, whichever slot it is in', () => {
    for (const weapon of [0, 1, 2]) {
      for (const phase of [EXPLORING, DESCENDING]) {
        const v = inventoryView(fighter({ weapons: commons(W0, W1, W2), weapon }), tuning, phase)!;
        expect(v.weapons.map((s) => s.item!.drop === null)).toEqual([0, 1, 2].map((s) => s === weapon));
        expect(v.weapons[weapon]!.item!.marked).toBe(true);
      }
    }
  });

  it('a Relic toggles: Equip when off, Unequip when on, both droppable', () => {
    const [off, on] = items(inventoryView(fighter(), tuning, EXPLORING)!.relics);
    expect(off!.equip).toEqual({ label: 'Equip', available: true, reason: null });
    expect(on!.equip).toEqual({ label: 'Unequip', available: true, reason: null });
    expect(off!.drop!.available && on!.drop!.available).toBe(true);
  });

  it('a Relic cannot be equipped with every equipped slot taken, but one equipped can come off', () => {
    const v = inventoryView(fighter({ relics: commons('Whetstone', 'Iron Plate', 'Whetstone', 'Whetstone'), equipped: [0, 1, 2] }), tuning, EXPLORING)!;
    const [a, , , d] = items(v.relics);
    expect(d!.equip).toEqual({ label: 'Equip', available: false, reason: 'Relic slots full (3 / 3)' });
    expect(a!.equip!.available).toBe(true);
    expect(d!.drop!.available).toBe(true);
  });

  it('every action is available while Exploring, a Warband near or not', () => {
    const v = inventoryView(fighter({ weapons: commons(W0, W1, W2), relics: commons('Whetstone', 'Iron Plate') }), tuning, EXPLORING)!;
    expect(v.lock).toBeNull();
    const all = [...items(v.weapons), ...items(v.relics)];
    expect(all.length).toBe(5);
    for (const item of all) for (const action of [item.equip, item.drop]) if (action) expect(action).toMatchObject({ available: true, reason: null });
  });

  it('every action is unavailable while the party Descends, the Fighter has fallen, is mid-Action or is in the air', () => {
    const f = fighter();
    const airborne = { ...f, air: { vy: 1 } } as unknown as FighterState;
    expect(inventoryView(f, tuning, EXPLORING)!.lock).toBeNull();
    expect(inventoryView(f, tuning, DESCENDING)!.lock).toBe('Descending');
    expect(inventoryView({ ...f, hp: 0 }, tuning, EXPLORING)!.lock).toBe('You have fallen');
    expect(inventoryView({ ...f, action: { kind: 'Kick' } } as unknown as FighterState, tuning, EXPLORING)!.lock).toBe('Finish your move');
    const v = inventoryView(airborne, tuning, EXPLORING)!;
    expect(v.lock).toBe('Land first');
    for (const item of [...items(v.weapons), ...items(v.relics)]) for (const action of [item.equip, item.drop]) expect(action?.available ?? false).toBe(false);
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
});

describe('what the view offers is what the Simulation acts on', () => {
  /** A Run for Player 0 with these items, stepped once. */
  function run(): MatchState {
    const m = newRun();
    const stocked = { ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === 0 ? holdInventory(f, { ...f.inventory!, weapons: commons(W0, W1), relics: commons('Whetstone', 'Iron Plate'), weapon: 0, equipped: [] }, tuning) : f)) } };
    return stepMatch(stocked, stocked.duel.fighters.map(() => IDLE_INTENT), tuning);
  }
  const send = (m: MatchState, intent: Partial<typeof IDLE_INTENT>) => stepMatch(m, m.duel.fighters.map((_, i) => (i === 0 ? { ...IDLE_INTENT, ...intent } : IDLE_INTENT)), tuning).duel.fighters[0]!;

  it('an action the view offers is acted on, while Exploring', () => {
    const m = run();
    expect(m.delver!.phase).toBe('Exploring');
    const v = inventoryView(m.duel.fighters[0], tuning, { phase: m.delver!.phase })!;
    const equipRelic = v.relics[0]!.item!.equip!;
    const wield = v.weapons[1]!.item!.equip!;
    const drop = v.relics[1]!.item!.drop!;
    expect([equipRelic.available, wield.available, drop.available]).toEqual([true, true, true]);
    expect(send(m, { equip: v.relics[0]!.ref }).inventory!.equipped).toEqual([0]);
    expect(send(m, { equip: v.weapons[1]!.ref }).inventory!.weapon).toBe(1);
    expect(send(m, { drop: v.relics[1]!.ref }).inventory!.relics.map((r) => r.name)).toEqual(['Whetstone']);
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

  it('changes with the items, the marks, the availability and its reason, and the numbers', () => {
    const key = inventoryViewKey(view(fighter()));
    expect(inventoryViewKey(view(fighter({ weapons: commons(W0, W2) })))).not.toBe(key);
    expect(inventoryViewKey(view(fighter({ weapon: 1 })))).not.toBe(key);
    expect(inventoryViewKey(view(fighter({ equipped: [0] })))).not.toBe(key);
    expect(inventoryViewKey(view(fighter({ relics: commons('Whetstone'), equipped: [] })))).not.toBe(key);
    expect(inventoryViewKey(view(fighter(), 'Descending'))).not.toBe(key);
    expect(inventoryViewKey(view(fighter(), undefined))).not.toBe(inventoryViewKey(view(fighter(), 'Descending')));
    expect(inventoryViewKey(view({ ...fighter(), daggers: 1 }))).not.toBe(key);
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
    const second = holdInventory(f1, { ...f1.inventory!, weapons: commons(W2), relics: commons('Iron Plate'), weapon: 0, equipped: [0] }, tuning);
    const v = inventoryView(second, tuning, EXPLORING)!;
    expect(v.weapons[0]!.item!.name).toBe(W2);
    expect(v.relics[0]!.item).toMatchObject({ name: 'Iron Plate', marked: true });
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

  it('gives each item its action the reason of the lock', () => {
    const v = inventoryView(fighter(), tuning, DESCENDING)!;
    expect(v.lock).toBe('Descending');
    expect(items(v.relics)[0]!.drop!.available).toBe(false);
    expect(items(v.relics)[0]!.drop!.reason).toBe('Descending');
    const at = inventoryView(fighter(), tuning, EXPLORING)!;
    expect(at.lock).toBeNull();
    expect(items(at.relics)[0]!.drop!.available).toBe(true);
  });
});

describe('the inventory view of a Consumable (Stage 10)', () => {
  const held = () => fighter({ relics: commons('Whetstone', 'Health Potion', 'Map', 'Resurrection Stone'), equipped: [0] });
  const consumables = (v: ReturnType<typeof inventoryView>) => items(v!.relics).filter((item) => item.use);

  it('sits in a Relic slot, unmarked, with a Use control and no Equip, its effect in words and its own icon', () => {
    const v = inventoryView({ ...held(), hp: 10 }, tuning, { ...EXPLORING, fallen: true })!;
    const [potion, map, stone] = consumables(v);
    expect([potion, map, stone].map((item) => item!.name)).toEqual(['Health Potion', 'Map', 'Resurrection Stone']);
    for (const item of [potion!, map!, stone!]) {
      expect(item.equip).toBeNull();
      expect(item.marked).toBe(false);
      expect(item.use).toEqual({ label: 'Use', available: true, reason: null });
      expect(item.drop!.available).toBe(true);
      expect(item.words).toMatch(/^Use once: /);
      expect(item.icon).toContain('<svg');
    }
    expect(potion!.words).toBe('Use once: heal to full HP');
    expect(items(v.relics)[0]!.use).toBeNull();
  });

  it('is usable mid-Action and in the air, where nothing can be equipped', () => {
    const busy = { ...held(), hp: 10, action: { kind: 'Kick' }, air: { vy: 1 } } as unknown as FighterState;
    const v = inventoryView(busy, tuning, { ...EXPLORING, fallen: true })!;
    expect(v.lock).not.toBeNull();
    for (const item of consumables(v)) expect(item.use!.available).toBe(true);
  });

  it('says why a use would be refused: full HP, the Floor mapped, nobody fallen, Descending, fallen', () => {
    const reasons = (f: FighterState, ctx: Parameters<typeof inventoryView>[2]) => consumables(inventoryView(f, tuning, ctx)).map((item) => item.use!.reason);
    expect(reasons(held(), { ...EXPLORING, mapped: true })).toEqual(['Already at full HP', 'Floor already mapped', 'Nobody has fallen']);
    expect(reasons(held(), DESCENDING)).toEqual(['Descending', 'Descending', 'Descending']);
    expect(reasons({ ...held(), hp: 0 }, { ...EXPLORING, fallen: true })).toEqual(['You have fallen', 'You have fallen', 'You have fallen']);
  });

  it('changes the view key when a use becomes available', () => {
    expect(inventoryViewKey(inventoryView(held(), tuning, EXPLORING))).not.toBe(inventoryViewKey(inventoryView({ ...held(), hp: 10 }, tuning, EXPLORING)));
  });
});

describe('Rarity in the inventory view', () => {
  const rare = (name: string): Item => ({ name, rarity: 'Rare' });
  const legendary = (name: string): Item => ({ name, rarity: 'Legendary' });
  const relicOf = (item: Item) => items(inventoryView(fighter({ relics: [item], equipped: [] }), tuning, EXPLORING)!.relics)[0]!;
  const weaponOf = (item: Item) => items(inventoryView(fighter({ weapons: [item], weapon: 0 }), tuning, EXPLORING)!.weapons)[0]!;

  it('scales a Relic\'s words and labels it with its Rarity', () => {
    const v = relicOf(rare('Whetstone'));
    expect([v.words, v.label, v.rarity]).toEqual(['+15% damage', 'Whetstone · Rare', 'Rare']);
  });

  it('scales an upside and leaves a downside as it is', () => {
    expect(relicOf(legendary('Glass Cannon')).words).toBe('+60% damage, +25% damage taken');
  });

  it("lists a Weapon's scaled effects, then its Rarity damage, apart from the Weapon's own damage effect", () => {
    expect(weaponOf(rare('Longsword')).words).toBe('+15% damage, +15% damage (Rare)');
    expect(weaponOf(legendary('Arming Sword')).words).toBe('-30% block impact taken, +30% damage (Legendary)');
    expect(weaponOf(commonItem('Arming Sword')).words).toBe('-15% block impact taken');
  });

  it('labels a Common item with its bare name', () => {
    const v = weaponOf(commonItem('Arming Sword'));
    expect([v.label, v.rarity]).toEqual(['Arming Sword', 'Common']);
    expect(relicOf(commonItem('Whetstone')).label).toBe('Whetstone');
  });

  it('puts the Rarity in the key', () => {
    const key = (item: Item) => inventoryViewKey(inventoryView(fighter({ relics: [item], equipped: [] }), tuning, EXPLORING));
    expect(key(commonItem('Whetstone'))).not.toBe(key(rare('Whetstone')));
  });
});

describe('a pickup\'s info (issue #159: see an item before picking it up)', () => {
  it('names a Relic\'s kind and its effects scaled by its Rarity, as the inventory screen reads them', () => {
    expect(pickupInfoLines(tuning, 'relic', 'Whetstone', 'Common')).toEqual(['Relic', '+10% damage']);
    expect(pickupInfoLines(tuning, 'relic', 'Whetstone', 'Legendary')).toEqual(['Legendary Relic', '+20% damage']);
  });

  it('names a Consumable as one, with what it does once used', () => {
    expect(pickupInfoLines(tuning, 'relic', 'Health Potion', 'Common')).toEqual(['Consumable', 'Use once: heal to full HP']);
  });

  it('gives a Weapon\'s base damage, and its Rarity\'s extra damage', () => {
    const weapon = tuning.weapons['Arming Sword']!;
    const [what, words] = pickupInfoLines(tuning, 'weapon', 'Arming Sword', 'Rare');
    expect(what).toBe(`Rare Weapon · ${weapon.damage} damage`);
    expect(words).toContain('+15% damage (Rare)');
  });

  it('says the same as the inventory screen\'s slot for the item', () => {
    const v = inventoryView(fighter(), tuning, EXPLORING)!;
    for (const s of [...v.weapons, ...v.relics]) {
      if (s.item) expect(itemInfo(tuning, s.ref.kind, s.item.name, s.item.rarity).words).toBe(s.item.words);
    }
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
    expect(v.rows.map((r) => r.words)).toEqual(['+1 Relic equipped', '+1 Relic slot', '+10% damage', '-10% damage taken', '+10% max HP', '+1 Throwable', 'heal 5 HP on a kill']);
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
    expect(next('Relic Slot', 0)).toBe(`${tuning.dungeon.inventory.equippedRelics} → ${tuning.dungeon.inventory.equippedRelics + 1} Relics equipped`);
    expect(next('Pack Slot', 1)).toBe(`${tuning.dungeon.inventory.relics + 1} → ${tuning.dungeon.inventory.relics + 2} Relic slots`);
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

  it('shows the Throwing Daggers equipped, never taken off or dropped, and their count', () => {
    const v = inventoryView(fighter(), tuning, EXPLORING)!;
    expect(v.throwable.ref).toEqual({ kind: 'throwable', slot: 0 });
    expect(v.throwable.item).toMatchObject({ name: 'Throwing Daggers', marked: true, equip: null, drop: null });
    expect(v.numbers.find((n) => n.label === 'Daggers')!.value).toBe(`${tuning.dagger.count} / ${tuning.dagger.count}`);
  });

  it('shows an equipped Spear with its Rarity damage, to take off or drop; a Fuma carried in a Relic slot, to equip (a swap)', () => {
    const f = fighter({ throwable: { name: SPEAR, rarity: 'Rare' }, relics: commons(FUMA), equipped: [] });
    const v = inventoryView(f, tuning, EXPLORING)!;
    expect(v.throwable.item).toMatchObject({ name: SPEAR, label: `${SPEAR} · Rare`, marked: true, equip: { label: 'Unequip', available: true }, drop: { label: 'Drop', available: true } });
    expect(v.throwable.item!.words).toMatch(/knocks down.*only a shield Blocks it.*\+15% damage \(Rare\)/);
    expect(v.relics[0]!.item).toMatchObject({ name: FUMA, marked: false, equip: { label: 'Equip', available: true }, use: null });
    expect(v.relics[0]!.item!.words).toMatch(/cuts through everyone in its path/);
    expect(v.numbers.find((n) => n.label === SPEAR)).toBeDefined();
  });

  it('greys taking a Throwable off while every Relic slot is taken', () => {
    const f = fighter({ throwable: commonItem(SPEAR), relics: commons(...Array.from({ length: tuning.dungeon.inventory.relics }, () => 'Whetstone')), equipped: [] });
    expect(inventoryView(f, tuning, EXPLORING)!.throwable.item!.equip).toEqual({ label: 'Unequip', available: false, reason: 'Relic slots full' });
  });

  it("labels a Throwable pickup as a Throwable, with its damage and rules", () => {
    expect(itemInfo(tuning, 'relic', FUMA, 'Common')).toMatchObject({ kind: 'Throwable', damage: tuning.throwables[FUMA]!.damage });
    expect(pickupInfoLines(tuning, 'relic', SPEAR, 'Legendary')[0]).toBe(`Legendary Throwable · ${tuning.throwables[SPEAR]!.damage} damage`);
  });
});
