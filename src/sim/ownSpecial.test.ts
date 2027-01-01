/**
 * A Weapon's own Special (docs/plans/specials.md, "A Weapon's own Special"): rolled on loot, had by whoever wields it, chosen between when two are
 * combined, and given to a Troop's Weapon by its data.
 */
import { describe, expect, it } from 'vitest';
import { EditorSession, withTroopSpecial } from '../editor/session';
import delverText from '../../data/delver.json?raw';
import { loadTuningData, parseBattle, parseDelver, checkSpecials, giantSpecialNames, weaponSpecialNames, type TuningData } from '../tuning';
import { floorTroops, resolveTroop } from './delver/troops';
import { companionFighter } from './delverPrisoner';
import { IDLE_INTENT, type Intent, type InventoryRef } from './intent';
import { combineItems, holdInventory, itemKind, slotSizes, specialChoice, startingInventory, useCombine, useInventory, withEnchants, type Inventory, type Item } from './inventory';
import { createMatch } from './match';
import { inventoryView, specialOptions } from '../play/inventoryView';
import { pickItemAt } from './pickups';
import { specialOf } from './special';
import type { FighterState } from './state';
import { createInitialState, step } from './step';

const tuning = loadTuningData();
const LS = 'Longsword';
const own: Item = { name: LS, grade: 1 };
const flurry: Item = { name: LS, grade: 2, special: 'Flurry' };
const bag = (slot: number): InventoryRef => ({ kind: 'bag', slot });
const main: InventoryRef = { kind: 'weapon', slot: 0 };
const kindOf = (name: string) => itemKind(tuning, name);
const inv = (over: Partial<Inventory>): Inventory => ({ ...startingInventory(LS), ...over });
const holding = (i: Inventory): FighterState => holdInventory(createInitialState(tuning, 1).fighters[0]!, i, tuning);

describe('loot', () => {
  const weaponsOnly: TuningData = { ...tuning, dungeon: { ...tuning.dungeon, loot: { ...tuning.dungeon.loot, weights: { Relic: 0, Weapon: 1, Consumable: 0, Potion: 0, Throwable: 0 } } } };
  const drops = (t: TuningData, tier: number, rank: 'Fight' | 'Boss') => Array.from({ length: 2000 }, (_, slot) => pickItemAt(t, 3, 2, slot, [], { tier, rank }).item);

  it('has another Special half the time on every tier, any but its kind\'s the bare hands\' and a giant\'s', () => {
    expect(tuning.dungeon.loot.otherSpecial).toBe(50);
    for (const tier of [1, 2, 3]) {
      const other = drops(weaponsOnly, tier, 'Fight').filter((d) => d.special !== undefined);
      expect(other.length / 2000).toBeGreaterThan(0.46);
      expect(other.length / 2000).toBeLessThan(0.54);
      for (const d of other) expect(d.special).not.toBe(tuning.weapons[d.name]!.special);
      expect(new Set(other.map((d) => d.special))).toEqual(new Set(Object.keys(tuning.specials.specials).filter((name) => name !== 'Suplex' && name !== 'Hurl')));
    }
  });

  it('is otherwise the drop it was, and never has one at 0 percent', () => {
    const none: TuningData = { ...weaponsOnly, dungeon: { ...weaponsOnly.dungeon, loot: { ...weaponsOnly.dungeon.loot, otherSpecial: 0 } } };
    const plain = drops(none, 3, 'Boss');
    expect(plain.every((d) => !('special' in d))).toBe(true);
    expect(drops(weaponsOnly, 3, 'Boss').map(({ special: _, ...d }) => d)).toEqual(plain);
  });
});

describe('wielding it', () => {
  it('gives its Special, and a plain one its kind\'s, with nothing on the Fighter', () => {
    const f = holding(inv({ weapons: [flurry, own] }));
    expect([f.weaponSpecial, specialOf(f, tuning)!.name]).toEqual(['Flurry', 'Flurry']);
    const swapped = useInventory(f, { wield: 1 }, tuning).fighter;
    expect(['weaponSpecial' in swapped, specialOf(swapped, tuning)!.name]).toEqual([false, 'Crescent Wave']);
    // With no Weapon in hand: the bare hands'.
    const bare = holdInventory(f, inv({ weapons: [] }), tuning);
    expect(['weaponSpecial' in bare, specialOf(bare, tuning)!.name]).toEqual([false, 'Suplex']);
  });

  it('plays it, and an effect ends as another Weapon of the same kind is wielded', () => {
    const s = createInitialState(tuning, 1, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: 6 }, facing: Math.PI }]);
    const press: Intent = { ...IDLE_INTENT, special: true };
    let state = step({ ...s, fighters: [holding(inv({ weapons: [flurry, own] })), s.fighters[1]!] }, [press, IDLE_INTENT], tuning);
    expect(state.fighters[0]!.special).toMatchObject({ name: 'Flurry', weapon: LS });
    state = step(state, [IDLE_INTENT, IDLE_INTENT], tuning);
    expect(state.fighters[0]!.special).toBeDefined();
    const swapped = useInventory(state.fighters[0]!, { wield: 1 }, tuning).fighter;
    state = step({ ...state, fighters: [swapped, state.fighters[1]!] }, [IDLE_INTENT, IDLE_INTENT], tuning);
    expect(state.fighters[0]!.special).toBeUndefined();
  });
});

describe('combining two', () => {
  const sizes = slotSizes(tuning, inv({}));
  const made = (i: Inventory, special?: 'a' | 'b') => combineItems(i, { a: bag(0), b: main, ...(special && { special }) }, false, kindOf, sizes).result;

  it('asks only when their Specials differ', () => {
    const ask = (x: Item, y: Item) => specialChoice(inv({ bag: [x, y] }), { a: bag(0), b: bag(1) });
    expect(ask(own, flurry)).toEqual({ a: own, b: flurry });
    expect(ask(flurry, { ...flurry, grade: 5 })).toBeNull();
    expect(ask(own, own)).toBeNull();
    expect(ask(flurry, { name: tuning.relics[0]!.name, grade: 1 })).toBeNull();
  });

  it('keeps the one chosen, either way round, else the main Weapon\'s', () => {
    const i = inv({ weapons: [own], bag: [flurry] });
    expect(made(i, 'a')).toEqual({ name: LS, grade: 3, special: 'Flurry' });
    expect(made(i, 'b')).toEqual({ name: LS, grade: 3 });
    expect(made(i)).toEqual({ name: LS, grade: 3 });
    expect(made(inv({ weapons: [flurry], bag: [own] }))).toEqual({ name: LS, grade: 3, special: 'Flurry' });
    // The Fighter has it at once.
    expect(useCombine(holding(i), { a: bag(0), b: main, special: 'a' }, tuning).fighter.weaponSpecial).toBe('Flurry');
  });

  it('offers the Player the two, the main Weapon\'s first, and says on the item which it has', () => {
    const f = holding(inv({ weapons: [own], bag: [flurry] }));
    expect(specialOptions(f, tuning, { a: bag(0), b: main })).toMatchObject([{ slot: 'b', name: 'Crescent Wave', from: LS }, { slot: 'a', name: 'Flurry', from: `${LS} +2` }]);
    expect(specialOptions(holding(inv({ bag: [own] })), tuning, { a: bag(0), b: main })).toBeNull();
    const lines = inventoryView(f, tuning)!.bag[0]!.item!.lines.join('\n');
    expect(lines).toContain('Flurry: ');
    expect(lines).not.toContain('Crescent Wave');
  });

  it('keeps it through an enchant', () => {
    const relic: Item = { name: tuning.relics[0]!.name, grade: 1 };
    expect(combineItems(inv({ weapons: [flurry], bag: [relic] }), { a: bag(0), b: main }, false, kindOf, sizes).result).toEqual(withEnchants(flurry, [relic]));
  });
});

describe('Troops', () => {
  const names = { weapons: Object.keys(tuning.weapons), difficulties: Object.keys(tuning.ai.difficulties), styles: Object.keys(tuning.ai.styles), quirks: Object.keys(tuning.ai.quirks), relics: tuning.relics.map((r) => r.name), specials: weaponSpecialNames(tuning.specials), giantSpecials: giantSpecialNames(tuning.specials) };
  type Raw = { troops: { name: string; special?: string; unarmed?: true; variants: { special?: string }[] }[] };
  const delver = (edit: (raw: Raw) => void) => {
    const raw = JSON.parse(delverText) as Raw;
    edit(raw);
    return parseDelver({ ...tuning.delver, troops: raw.troops }, tuning.battle.field.size, tuning.battle, names);
  };
  const sellsword = (raw: Raw) => raw.troops.find((p) => p.name === 'Sellsword')!;

  it('take a Special from their Prefab or their own Variant, on a Floor, in a Duel and as a Companion', () => {
    const t: TuningData = { ...tuning, delver: delver((raw) => { sellsword(raw).special = 'Whirlwind'; sellsword(raw).variants = ['Beginner', 'Skilled', 'Expert'].map((difficulty, i) => ({ difficulty, hp: 50, ...(i === 2 ? { special: 'Earthshaker' } : {}) })); }) };
    const specials = t.delver.troops.find((p) => p.name === 'Sellsword')!.variants.map((v) => v.special);
    expect(specials).toEqual(['Whirlwind', 'Whirlwind', 'Earthshaker']);
    const troop = floorTroops(t.delver).troops.findIndex((x) => x.name === 'Sellsword (Expert)');
    expect(specialOf(companionFighter(t, createInitialState(t, 1).arena, troop, { position: { x: 0, z: 0 }, facing: 0 }), t)!.name).toBe('Earthshaker');
    const r = resolveTroop(t, { prefab: 'Sellsword', variant: 'Sellsword (Beginner)' });
    const match = createMatch(t, { bestOf: 1, weapons: [LS, r.weapon], troops: [null, { body: r.body, maxHp: r.maxHp, special: r.special! }] });
    expect(match.duel.fighters.map((f) => specialOf(f, t)!.name)).toEqual(['Crescent Wave', 'Whirlwind']);
  });

  it('refuse an unknown one, and one on an unarmed Prefab', () => {
    expect(() => delver((raw) => { sellsword(raw).special = 'Nap'; })).toThrow(/special/);
    // The Suplex is the bare hands' alone, on a Troop's Weapon or any other.
    expect(() => delver((raw) => { sellsword(raw).special = 'Suplex'; })).toThrow(/special/);
    // And the Hurl a giant's alone.
    expect(() => delver((raw) => { sellsword(raw).special = 'Hurl'; })).toThrow(/special/);
    expect(() => checkSpecials({ ...tuning, weapons: { ...tuning.weapons, [LS]: { ...tuning.weapons[LS]!, special: 'Suplex' } } })).toThrow(/bare hands/);
    expect(() => delver((raw) => { raw.troops.find((p) => p.unarmed)!.special = 'Flurry'; })).toThrow(/unarmed/);
    const battle = { ...tuning.battle, troops: [{ ...tuning.battle.troops[0]!, special: 'Nap' }] };
    expect(() => parseBattle(battle, undefined, undefined, undefined, undefined, names.specials)).toThrow(/troops\[0\]\.special/);
  });

  it('are edited in the file\'s own text, every armed one of them', () => {
    const armed = (JSON.parse(delverText) as Raw).troops.filter((p) => !p.unarmed);
    for (const { name } of armed) {
      const set = withTroopSpecial(delverText, name, 'Aegis');
      expect((JSON.parse(set) as Raw).troops.filter((p) => p.special === 'Aegis').map((p) => p.name)).toEqual((JSON.parse(delverText) as Raw).troops.filter((p) => p.special === 'Aegis' || p.name === name).map((p) => p.name));
      expect(withTroopSpecial(withTroopSpecial(set, name, 'Flurry'), name, undefined)).toBe(delverText.replace(new RegExp(`("name": "${name}", [^{}\\n]*?), "special": "[^"]*"`), '$1'));
    }
    const session = new EditorSession(tuning);
    session.setTroopSpecial('Sellsword', 'Aegis');
    expect(session.troopSpecials()).toContainEqual({ name: 'Sellsword', weapon: 'Arming Sword', special: 'Aegis' });
    expect(session.tuning.delver.troops.find((p) => p.name === 'Sellsword')!.variants[0]!.special).toBe('Aegis');
    expect(session.delverFile().text).toBe(withTroopSpecial(delverText, 'Sellsword', 'Aegis'));
  });
});
