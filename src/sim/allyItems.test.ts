/**
 * The AI allies' inventories (docs/plans/ally-inventory.md): who holds one, a Player's moves in and out of an ally's from any distance, what is refused
 * (another Player's, a fallen ally's, an equipped slot mid-Action), an ally's Weapon taken in hand, its potions used, its Upgrades bought with the
 * Player's XP, and a Companion's gear left where it falls. On flat Floors.
 */
import { describe, expect, it } from 'vitest';
import { loadTuningData, type TuningData } from '../tuning';
import { flatFloors } from './delver/flat.testdata';
import { arenaTuning, floorOf, onlyPrisoner } from './delver';
import { companionFighter, companionInventory, companionSlot, COMPANION_HP, prisonerTroop } from './delverPrisoner';
import { runSeed } from './dungeon';
import { hashValue } from './hash';
import { IDLE_INTENT, type Intent, type InventoryRef } from './intent';
import { allItems, EXIT_KEY, gradeOneItem, holdInventory, startingInventory, upgradeRank, xpSpent, type Inventory, type Item } from './inventory';
import { createMatch, stepMatch, takeOverFighter, type MatchState } from './match';
import { restore, snapshot } from './snapshot';
import type { FighterState } from './state';

const tuning: TuningData = onlyPrisoner(flatFloors(loadTuningData()));
const ARENA = 'gen:greybox:1';
const RELIC = tuning.relics.find((r) => r.name === 'Vital Charm')!.name;
const POTION = 'Health Potion';
const ALLY = 2;

/** Two Players (0 and 1) and two AI allies (2 and 3), on Floor 2. */
const start = (): MatchState => createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: ARENA, teams: [0, 0, 0, 0], humans: 2, players: [0, 1], weapons: ['Longsword', 'Dagger', 'Arming Sword', 'Arming Sword'], delverStart: 2 });
const edit = (m: MatchState, i: number, f: (g: FighterState) => FighterState): MatchState => ({ ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((g, k) => (k === i ? f(g) : g)) } });
const give = (m: MatchState, i: number, more: Partial<Inventory>): MatchState => edit(m, i, (f) => holdInventory(f, { ...f.inventory!, ...more }, tuning));
const step = (m: MatchState, asked: Readonly<Record<number, Partial<Intent>>> = {}): MatchState => stepMatch(m, m.duel.fighters.map((_, i) => ({ ...IDLE_INTENT, ...asked[i] })), tuning);
const inv = (m: MatchState, i: number): Inventory => m.duel.fighters[i]!.inventory!;
const slot = (kind: InventoryRef['kind'], k: number, of?: number): InventoryRef => ({ kind, slot: k, ...(of !== undefined && { of }) });
const fell = (f: FighterState): FighterState => ({ ...f, hp: 0, death: { tick: 0, cause: 'Fall', blow: null } });
const [axe, charm, potion]: Item[] = [{ name: 'Longsword', grade: 3 }, { name: RELIC, grade: 1 }, { name: POTION, grade: 1 }];

/** A Companion standing beside Player 0, as its cage frees it. */
function withCompanion(m: MatchState, unarmed = false): MatchState {
  const t = arenaTuning(tuning, m.arena);
  const troop = prisonerTroop(t, runSeed(ARENA), 2);
  const p = m.duel.fighters[0]!;
  const held = companionInventory(t, troop);
  const f = companionFighter(t, m.arena, troop, { position: { x: p.position.x + 1, z: p.position.z }, y: p.y, facing: 0 }, COMPANION_HP, unarmed ? { ...held, weapons: [] } : held);
  const companion = { troop };
  return edit({ ...m, delver: { ...m.delver!, companion }, duel: { ...m.duel, delver: { ...m.duel.delver!, companion } } }, companionSlot(m.config), () => f);
}

describe("an AI ally's inventory", () => {
  it('starts as its Weapon alone, a Player its potion too', () => {
    const m = start();
    expect(inv(m, ALLY)).toEqual(startingInventory('Arming Sword'));
    expect(inv(m, 0).belt).toEqual([gradeOneItem(POTION)]);
  });

  it('takes an Item from a Player at any distance, straight into a slot that equips it, and its Mods follow', () => {
    let m = give(start(), 0, { bag: [charm!, axe!] });
    m = edit(m, ALLY, (f) => ({ ...f, position: { x: f.position.x + 3, z: f.position.z } }));
    m = step(m, { 0: { place: { from: slot('bag', 0), to: slot('relic', 0, ALLY) } } });
    expect(inv(m, 0).bag).toEqual([null, axe]);
    expect(inv(m, ALLY).relics).toEqual([charm]);
    expect(m.duel.fighters[ALLY]!.maxHp).toBeCloseTo(120);
    // A Weapon swapped with the one in its hand, which goes to the Player's bag.
    m = step(m, { 0: { place: { from: slot('bag', 1), to: slot('weapon', 0, ALLY) } } });
    expect([m.duel.fighters[ALLY]!.weapon, inv(m, 0).bag]).toEqual(['Longsword', [null, gradeOneItem('Arming Sword')]]);
    // And back again: a Relic from its slot to the Player's.
    m = step(m, { 1: { place: { from: slot('relic', 0, ALLY), to: slot('relic', 0) } } });
    expect([inv(m, ALLY).relics, inv(m, 1).relics]).toEqual([[], [charm]]);
    expect(m.duel.fighters[ALLY]!.maxHp).toBe(100);
  });

  it('is moved about within, and from one ally to another', () => {
    let m = give(start(), ALLY, { bag: [charm!] });
    m = step(m, { 0: { place: { from: slot('bag', 0, ALLY), to: slot('relic', 1, ALLY) } } });
    expect([inv(m, ALLY).bag, inv(m, ALLY).relics]).toEqual([[], [null, charm]]);
    m = step(m, { 0: { place: { from: slot('relic', 1, ALLY), to: slot('bag', 0, 3) } } });
    expect([inv(m, ALLY).relics, inv(m, 3).bag]).toEqual([[], [charm]]);
  });

  it('goes to the lower Player when two ask for one Item on one Tick, and no Item is made or lost', () => {
    let m = give(start(), ALLY, { bag: [charm!] });
    const place = { from: slot('bag', 0, ALLY), to: slot('bag', 4) };
    m = step(m, { 0: { place }, 1: { place } });
    expect([inv(m, 0).bag, inv(m, 1).bag, inv(m, ALLY).bag]).toEqual([[null, null, null, null, charm], [], []]);
  });

  it("refuses another Player's slots, an Item in the wrong slot, a fallen ally's and a fallen Player's asking", () => {
    const m = give(give(start(), 0, { bag: [charm!] }), ALLY, { bag: [axe!] });
    const same = (a: MatchState, asked: Partial<Intent>) => {
      const b = step(a, { 0: asked });
      expect([0, 1, 2, 3].map((i) => inv(b, i))).toEqual([0, 1, 2, 3].map((i) => inv(a, i)));
    };
    same(m, { place: { from: slot('bag', 0), to: slot('bag', 0, 1) } });
    same(m, { place: { from: slot('belt', 0, 1), to: slot('bag', 1) } });
    same(m, { place: { from: slot('bag', 0), to: slot('weapon', 0, ALLY) } });
    same(m, { place: { from: slot('bag', 0), to: slot('bag', 1, 99) } });
    same(m, { combine: { a: slot('bag', 0, ALLY), b: slot('bag', 0) } });
    const take = { place: { from: slot('bag', 0, ALLY), to: slot('bag', 1) } };
    same(edit(m, ALLY, fell), take);
    same(edit(m, 0, fell), take);
    // An AI ally asking for itself has no say over another's.
    expect(inv(step(m, { 3: take }), ALLY)).toEqual(inv(m, ALLY));
  });

  it('changes an equipped slot only while the ally is Idle on the ground, its bag any time', () => {
    let m = give(start(), 0, { bag: [charm!, axe!] });
    m = step(m, { [ALLY]: { sheathe: true } });
    expect(m.duel.fighters[ALLY]!.action.kind).not.toBe('Idle');
    m = step(m, { 0: { place: { from: slot('bag', 0), to: slot('relic', 0, ALLY) } } });
    expect(inv(m, ALLY).relics).toEqual([]);
    m = step(m, { 0: { place: { from: slot('bag', 0), to: slot('bag', 0, ALLY) } } });
    expect(inv(m, ALLY).bag).toEqual([charm]);
  });

  it("drops at the ally's feet, and destroys for the Player's XP", () => {
    let m = give(start(), ALLY, { bag: [charm!, axe!] });
    m = step(m, { 0: { place: { from: slot('bag', 0, ALLY), to: 'drop' } } });
    const f = m.duel.fighters[ALLY]!;
    expect(m.delver!.pickups.at(-1)).toMatchObject({ item: charm, owner: null, at: { x: f.position.x, z: f.position.z } });
    m = step(m, { 0: { place: { from: slot('bag', 1, ALLY), to: 'destroy' } } });
    expect(inv(m, ALLY)).toEqual(startingInventory('Arming Sword'));
    expect(inv(m, 0).salvage).toBe(tuning.upgrades.xp.destroy[2]);
    expect(m.events).toContainEqual({ type: 'ItemDestroyed', fighter: 0, item: axe, xp: tuning.upgrades.xp.destroy[2] });
  });

  it("takes its other Weapon in hand when a Player asks, not the Player's", () => {
    let m = give(give(start(), 0, { weapons: [gradeOneItem('Longsword'), gradeOneItem('Dagger')] }), ALLY, { weapons: [gradeOneItem('Arming Sword'), axe!] });
    m = step(m, { 0: { wield: 1, wieldFor: ALLY } });
    expect([m.duel.fighters[ALLY]!.weapon, inv(m, ALLY).weapon, inv(m, 0).weapon]).toEqual(['Longsword', 1, 0]);
  });

  it('uses its Consumables when a Player asks, on itself, and by its own Intent', () => {
    const hurt = edit(give(start(), ALLY, { belt: [potion!] }), ALLY, (f) => ({ ...f, hp: 40 }));
    const asks: Readonly<Record<number, Partial<Intent>>>[] = [{ 0: { use: slot('belt', 0, ALLY) } }, { [ALLY]: { use: slot('belt', 0) } }];
    for (const asked of asks) {
      const m = step(hurt, asked);
      expect([m.duel.fighters[ALLY]!.hp, inv(m, ALLY).belt]).toEqual([100, [{ ...potion, hp: 40 }]]);
      expect(m.events).toContainEqual(expect.objectContaining({ type: 'ItemUsed', fighter: ALLY }));
      expect(inv(m, 0).belt).toEqual([potion]);
    }
  });

  it("raises its Upgrades for the Player's XP, with either of them at the fire", () => {
    const vigour = tuning.upgrades.upgrades.findIndex((u) => u.name === 'Vigour');
    const cost = tuning.upgrades.upgrades[vigour]!.costs[0]!;
    const base = start();
    const fire = floorOf(tuning, base.arena)!.plan.markers.fires[0]!;
    const at = (m: MatchState, i: number) => edit(m, i, (f) => ({ ...f, position: { x: fire.x + 0.5, z: fire.z }, y: fire.y }));
    const rich: MatchState = { ...base, delver: { ...base.delver!, xp: cost } };
    const buy = { 0: { buy: vigour, buyFor: ALLY } };
    expect(upgradeRank(inv(step(rich, buy), ALLY), vigour)).toBe(0);
    for (const who of [0, ALLY]) {
      let m = step(at(rich, who), buy);
      expect([upgradeRank(inv(m, ALLY), vigour), upgradeRank(inv(m, 0), vigour), xpSpent(tuning, inv(m, 0)), xpSpent(tuning, inv(m, 1))]).toEqual([1, 0, cost, 0]);
      expect(m.duel.fighters[ALLY]!.maxHp).toBeCloseTo(110);
      expect(m.events).toContainEqual({ type: 'UpgradeBought', fighter: 0, upgrade: vigour, rank: 1, cost, of: ALLY });
      // Its XP is gone: no second rank.
      m = step(m, buy);
      expect(upgradeRank(inv(m, ALLY), vigour)).toBe(1);
    }
  });

  it('is never sold Fury, for it has no Rage; Special Power it is, and a Player may buy both', () => {
    const base = [0, 1].reduce((m, i) => edit(m, i, (f) => ({ ...f, rage: { points: 0 } })), start());
    const fire = floorOf(tuning, base.arena)!.plan.markers.fires[0]!;
    const rich: MatchState = { ...edit(base, 0, (f) => ({ ...f, position: { x: fire.x + 0.5, z: fire.z }, y: fire.y })), delver: { ...base.delver!, xp: 10_000 } };
    const k = (name: string) => tuning.upgrades.upgrades.findIndex((u) => u.name === name);
    const rankAfter = (name: string, more: Partial<Intent>, who: number) => upgradeRank(inv(step(rich, { 0: { buy: k(name), ...more } }), who), k(name));
    expect([rankAfter('Fury', { buyFor: ALLY }, ALLY), rankAfter('Special Power', { buyFor: ALLY }, ALLY)]).toEqual([0, 1]);
    expect([rankAfter('Fury', {}, 0), rankAfter('Special Power', {}, 0)]).toEqual([1, 1]);
  });

  it('goes down the Stairs with it; a taken-over Player becomes an ally the rest manage', () => {
    let m = give(start(), ALLY, { relics: [charm!], bag: [gradeOneItem(EXIT_KEY)] });
    const held = inv(m, ALLY);
    m = step({ ...m, nextDuelTick: m.tick + 1 });
    expect(m.delver!.floor).toBe(3);
    expect([inv(m, ALLY), m.duel.fighters[ALLY]!.maxHp]).toEqual([held, 120]);
    m = takeOverFighter(m, 0);
    m = step(m, { 1: { place: { from: slot('belt', 0, 0), to: slot('belt', 1) } } });
    expect([inv(m, 0).belt, inv(m, 1).belt]).toEqual([[], [potion, potion]]);
  });
});

describe("a Companion's inventory", () => {
  it('holds its Troop\'s Weapon, which may be taken, and keeps its own nature whatever it holds, down the Stairs too', () => {
    let m = withCompanion(start());
    const c = companionSlot(m.config);
    const born = inv(m, c).born!;
    const own = inv(m, c).weapons[0]!;
    m = step(m, { 0: { place: { from: slot('weapon', 0, c), to: slot('bag', 0) } } });
    expect(inv(m, 0).bag).toEqual([own]);
    expect([inv(m, c).weapons, inv(m, c).born, m.duel.fighters[c]!.sheathed]).toEqual([[], born, true]);
    m = give(m, 0, { bag: [charm!, axe!] });
    m = step(m, { 0: { place: { from: slot('bag', 0), to: slot('relic', 0, c) } } });
    m = step(m, { 0: { place: { from: slot('bag', 1), to: slot('weapon', 0, c) } } });
    const f = m.duel.fighters[c]!;
    expect([f.weapon, f.maxHp]).toEqual(['Longsword', COMPANION_HP * 1.2]);
    m = step({ ...m, nextDuelTick: m.tick + 1 });
    const down = m.duel.fighters[c]!;
    expect([down.weapon, down.maxHp, down.mods, down.inventory]).toEqual([f.weapon, f.maxHp, f.mods, f.inventory]);
  });

  it('arms an unarmed one', () => {
    let m = give(withCompanion(start(), true), 0, { bag: [axe!] });
    const c = companionSlot(m.config);
    m = step(m, { 0: { place: { from: slot('bag', 0), to: slot('weapon', 0, c) } } });
    expect([m.duel.fighters[c]!.weapon, inv(m, c).weapons]).toEqual(['Longsword', [axe]]);
  });

  it('lies where it fell, all of it, once, for any Player', () => {
    let m = withCompanion(start());
    const c = companionSlot(m.config);
    m = give(m, c, { relics: [null, charm!], belt: [potion!], bag: [axe!, gradeOneItem(EXIT_KEY)] });
    const all = allItems(inv(m, c)).map((i) => i.name).sort();
    const before = m.delver!.pickups.length;
    // Clear of the Players, who would take what lies at their feet.
    const from = m.duel.fighters[c]!.position;
    m = [0, 1].reduce((s, i) => edit(s, i, (f) => ({ ...f, inventory: { ...f.inventory!, bag: Array(8).fill(charm), belt: Array(3).fill(potion), weapons: [axe!, axe!], relics: Array(3).fill(charm) } })), m);
    m = step(edit(m, c, fell));
    const laid = m.delver!.pickups.slice(before);
    expect(laid.map((p) => p.item.name).sort()).toEqual(all);
    expect(laid.every((p) => p.owner === null && Math.hypot(p.at.x - from.x, p.at.z - from.z) < 12)).toBe(true);
    expect(laid.map((p) => p.id)).toEqual(laid.map((_, k) => before + k));
    expect([m.delver!.companion, m.duel.fighters[c]!.inventory]).toEqual([undefined, undefined]);
    expect(step(m).delver!.pickups).toHaveLength(before + laid.length);
    // A Lobby ally that falls keeps its own.
    const held = inv(m, ALLY);
    expect(inv(step(edit(m, ALLY, fell)), ALLY)).toEqual(held);
  });

  it('is the same on every peer: a snapshot re-simulates to the same hash', () => {
    const m = give(withCompanion(start()), 0, { bag: [charm!] });
    const play = (s: MatchState) => step(step(s, { 0: { place: { from: slot('bag', 0), to: slot('relic', 0, companionSlot(s.config)) } } }));
    expect(hashValue(play(restore(snapshot(m))))).toBe(hashValue(play(m)));
  });
});
