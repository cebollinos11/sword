import { describe, expect, it } from 'vitest';
import { loadTuningData, parseBattle, parseDelver, throwableNames, type TuningData } from '../tuning';
import { arenaTuning, floorTroops, resolveTroop } from './delver';
import { flatFloors } from './delver/flat.testdata';
import { floorDuel } from './delverRun';
import { promotedFighter } from './bubble';
import { companionFighter } from './delverPrisoner';
import { addItem, commonItem, dropItem, equipItem, holdInventory, inventoryMods, slotKind, startingInventory, useInventory, withStartingRelics, type Inventory, type Item } from './inventory';
import { createMatch, MAX_TEAM_SIZE, type MatchState } from './match';
import { daggerCapacity } from './mods';
import { pickItemAt } from './pickups';
import type { FighterState } from './state';

/** Throwables in a Run and on Troops (docs/plans/throwables.md, Stage 5). */

const repo = loadTuningData();
const SPEAR = 'Throwing Spear';
const FUMA = 'Fuma Shuriken';
const sizes = repo.dungeon.inventory;
const rare = (name: string): Item => ({ name, rarity: 'Rare' });
const kindOf = (name: string) => slotKind(repo, name);
const inv = (relics: readonly Item[], equipped: readonly number[] = [], throwable?: Item): Inventory => ({ ...startingInventory('Arming Sword'), relics, equipped, ...(throwable ? { throwable } : {}) });

const tuning: TuningData = (() => {
  const base = flatFloors(repo);
  return { ...base, delver: { ...base.delver, tiers: 1, floorsPerTier: 3 } };
})();
const ARENA = 'gen:greybox:4242';
const run = (): MatchState => createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: ARENA, teams: [0, 0, ...Array<number>(MAX_TEAM_SIZE).fill(1)] });
/** The Run's first Player Fighter, holding `inventory` (through the one Mods seam), with `daggers` left. */
const holding = (inventory: Inventory, daggers?: number): FighterState => {
  const f = holdInventory(run().duel.fighters[0]!, inventory, tuning);
  return daggers === undefined ? f : { ...f, daggers };
};

describe('the Throwable slot of the Inventory', () => {
  it('equips a Throwable carried in a Relic slot: the slot closes up with the Throwing Daggers equipped, and equipped Relics keep their items', () => {
    const before = inv([commonItem('Whetstone'), rare(SPEAR), commonItem('Iron Plate')], [0, 2]);
    const after = equipItem(before, { kind: 'relic', slot: 1 }, sizes, kindOf)!;
    expect(after.throwable).toEqual(rare(SPEAR));
    expect(after.relics).toEqual([commonItem('Whetstone'), commonItem('Iron Plate')]);
    expect(after.equipped).toEqual([0, 1]);
  });

  it('swaps a Throwable carried with the one equipped, in place', () => {
    const after = equipItem(inv([commonItem('Whetstone'), commonItem(FUMA)], [0], rare(SPEAR)), { kind: 'relic', slot: 1 }, sizes, kindOf)!;
    expect(after.throwable).toEqual(commonItem(FUMA));
    expect(after.relics).toEqual([commonItem('Whetstone'), rare(SPEAR)]);
    expect(after.equipped).toEqual([0]);
  });

  it('takes the equipped Throwable off into a free Relic slot, back to the Throwing Daggers; refused with the bag full or the Throwing Daggers equipped', () => {
    const off = equipItem(inv([], [], rare(SPEAR)), { kind: 'throwable', slot: 0 }, sizes, kindOf)!;
    expect('throwable' in off).toBe(false);
    expect(off.relics).toEqual([rare(SPEAR)]);
    const full = inv(Array.from({ length: sizes.relics }, () => commonItem('Whetstone')), [], rare(SPEAR));
    expect(equipItem(full, { kind: 'throwable', slot: 0 }, sizes, kindOf)).toBeNull();
    expect(equipItem(inv([]), { kind: 'throwable', slot: 0 }, sizes, kindOf)).toBeNull();
  });

  it('drops the equipped Throwable (back to the Throwing Daggers), never the Throwing Daggers themselves', () => {
    const left = dropItem(inv([], [], rare(FUMA)), { kind: 'throwable', slot: 0 })!;
    expect(left.item).toEqual(rare(FUMA));
    expect('throwable' in left.inventory).toBe(false);
    expect(dropItem(inv([]), { kind: 'throwable', slot: 0 })).toBeNull();
  });

  it('takes a Throwable pickup into a Relic slot, of any Rarity, never equipped by being taken', () => {
    const taken = addItem(inv([]), { kind: 'throwable', item: rare(SPEAR) }, sizes)!;
    expect(taken.relics).toEqual([rare(SPEAR)]);
    expect(taken.throwable).toBeUndefined();
  });

  it('names a Throwable leaving a Relic slot as a Throwable, and the dev Relics may hold one, never equipped', () => {
    expect([slotKind(repo, SPEAR), slotKind(repo, FUMA), slotKind(repo, 'Whetstone'), slotKind(repo, 'Throwing Daggers')]).toEqual(['throwable', 'throwable', 'relic', 'relic']);
    const dev = withStartingRelics(startingInventory('Arming Sword'), [SPEAR, 'Whetstone'], repo);
    expect(dev.equipped).toEqual([1]);
  });
});

describe('a Fighter swapping Throwables in a Run', () => {
  it('carries the count it has left over, capped to the new kind: never a free refill', () => {
    // Three Throwing Daggers left: a Spear (2) takes 2; one dagger left: a Spear takes 1.
    const spear = useInventory(holding(inv([commonItem(SPEAR)])), { equip: { kind: 'relic', slot: 0 } }, tuning).fighter;
    expect([spear.throwable, spear.daggers]).toEqual([SPEAR, 2]);
    const one = useInventory(holding(inv([commonItem(SPEAR)]), 1), { equip: { kind: 'relic', slot: 0 } }, tuning).fighter;
    expect([one.throwable, one.daggers]).toEqual([SPEAR, 1]);
    // Back to the Throwing Daggers with none left: still none.
    const back = useInventory({ ...spear, daggers: 0 }, { equip: { kind: 'throwable', slot: 0 } }, tuning).fighter;
    expect([back.throwable, back.daggers, back.inventory!.relics]).toEqual([undefined, 0, [commonItem(SPEAR)]]);
  });

  it('carries the kills made toward the next one back, short of the new kind\'s `delveKills`', () => {
    // Daggers need 2 kills, the Spear 4, the Fuma 6.
    const toSpear = useInventory({ ...holding(inv([commonItem(SPEAR)]), 1), throwKills: 1 }, { equip: { kind: 'relic', slot: 0 } }, tuning).fighter;
    expect(toSpear.throwKills).toBe(1);
    const spear = useInventory({ ...holding(inv([commonItem(FUMA)], [], commonItem(SPEAR)), 0), throwKills: 3 }, { equip: { kind: 'relic', slot: 0 } }, tuning).fighter;
    expect([spear.throwable, spear.throwKills]).toEqual([FUMA, 3]);
    const daggers = useInventory(spear, { equip: { kind: 'throwable', slot: 0 } }, tuning).fighter;
    expect([daggers.throwable, daggers.daggers, daggers.throwKills]).toEqual([undefined, 0, 1]);
    // A Floor starts again from none.
    const m = run();
    const next = floorDuel(tuning, m.config, 2, { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === 0 ? { ...f, throwKills: 1 } : f)) }, m.duel.rng);
    expect(next.fighters[0]!.throwKills).toBeUndefined();
  });

  it('a Bandolier adds one of whatever is carried', () => {
    const f = holding(inv([commonItem('Dagger Bandolier'), commonItem(FUMA)], [0]));
    expect(f.daggers).toBe(repo.dagger.count + 1);
    const fuma = useInventory(f, { equip: { kind: 'relic', slot: 1 } }, tuning).fighter;
    expect([fuma.throwable, fuma.daggers, daggerCapacity(tuning, fuma)]).toEqual([FUMA, 2, 2]);
  });

  it('reports a dropped Throwable as a Throwable, from its Relic slot or equipped', () => {
    const f = holding(inv([commonItem(FUMA)], [], rare(SPEAR)));
    expect(useInventory(f, { drop: { kind: 'relic', slot: 0 } }, tuning).dropped).toEqual({ kind: 'throwable', item: commonItem(FUMA) });
    const dropped = useInventory(f, { drop: { kind: 'throwable', slot: 0 } }, tuning);
    expect(dropped.dropped).toEqual({ kind: 'throwable', item: rare(SPEAR) });
    expect(dropped.fighter.throwable).toBeUndefined();
  });

  it("scales the Throwable's damage by its Rarity, as a Weapon's; the Throwing Daggers fold as before", () => {
    const { weaponDamage } = repo.dungeon.loot.rarity;
    expect(inventoryMods(repo, inv([], [], rare(SPEAR))).daggerDamage).toBe(weaponDamage.Rare);
    expect(inventoryMods(repo, inv([], [], commonItem(SPEAR))).daggerDamage).toBe(1);
    expect(inventoryMods(repo, inv([]))).toEqual(inventoryMods(repo, { ...startingInventory('Arming Sword') }));
  });

  it("refills the equipped Throwable's count on a new Floor", () => {
    const m = run();
    const spent = { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === 0 ? { ...holdInventory(f, inv([], [], commonItem(SPEAR)), tuning), daggers: 0 } : f)) };
    const next = floorDuel(tuning, m.config, 2, spent, spent.rng);
    expect([next.fighters[0]!.throwable, next.fighters[0]!.daggers]).toEqual([SPEAR, 2]);
    expect(next.fighters[1]!.daggers).toBe(repo.dagger.count);
  });
});

describe('Throwables as loot', () => {
  it('drops a Throwing Spear or a Fuma Shuriken by the Throwable weight, each with a Rarity, never the Throwing Daggers', () => {
    const only: TuningData = { ...repo, dungeon: { ...repo.dungeon, loot: { ...repo.dungeon.loot, weights: { Relic: 0, Weapon: 0, Consumable: 0, Throwable: 1 } } } };
    const picks = Array.from({ length: 60 }, (_, k) => pickItemAt(only, 7, 3, k, [], { tier: 3, rank: 'Fight' }));
    expect(new Set(picks.map((p) => p.kind))).toEqual(new Set(['throwable']));
    expect(new Set(picks.map((p) => p.item.name))).toEqual(new Set([SPEAR, FUMA]));
    expect(picks.some((p) => p.item.rarity !== 'Common')).toBe(true);
    const none: TuningData = { ...repo, dungeon: { ...repo.dungeon, loot: { ...repo.dungeon.loot, weights: { ...repo.dungeon.loot.weights, Throwable: 0 } } } };
    expect(Array.from({ length: 200 }, (_, k) => pickItemAt(none, 7, 3, k, [], { tier: 1, rank: 'Fight' })).some((p) => p.kind === 'throwable')).toBe(false);
  });

  it('drops them in the shipped data, rarely', () => {
    const picks = Array.from({ length: 400 }, (_, k) => pickItemAt(repo, 11, 2, k, [], { tier: 1, rank: 'Fight' }));
    const share = picks.filter((p) => p.kind === 'throwable').length / picks.length;
    expect(share).toBeGreaterThan(0.02);
    expect(share).toBeLessThan(0.15);
  });
});

describe("Troops' Throwables", () => {
  const troops = floorTroops(repo.delver).troops;
  const named = (name: string) => troops.find((t) => t.name === name)!;

  it('gives the Cutthroat the Fuma and the Uruk, the Warden and the Halberdier the Spear; every other Troop the Throwing Daggers', () => {
    const carrying = troops.filter((t) => t.throwable).map((t) => `${t.name}: ${t.throwable}`);
    expect(new Set(carrying.map((c) => c.replace(/ \(.*\)(?=:)/, '')))).toEqual(new Set([`Cutthroat: ${FUMA}`, `Uruk: ${SPEAR}`, `Warden: ${SPEAR}`, `Halberdier: ${SPEAR}`]));
    expect(named('Goblin (Skilled)').throwable).toBeUndefined();
    expect(repo.battle.troops.every((t) => t.throwable === undefined)).toBe(true);
  });

  it("puts a Troop's Throwable on its Duel Fighter (a Lobby Troop), its promoted Soldier and a Companion of it, with a full count", () => {
    expect(resolveTroop(repo, { prefab: 'Cutthroat', variant: 'Cutthroat (Skilled)' }).throwable).toBe(FUMA);
    expect(resolveTroop(repo, { prefab: 'Goblin', variant: 'Goblin (Skilled)' }).throwable).toBeNull();
    const duel = createMatch(repo, { format: 'Duels', bestOf: 1, seed: 1, teams: [0, 1], throwables: [null, SPEAR] }).duel;
    expect([duel.fighters[1]!.throwable, duel.fighters[1]!.daggers]).toEqual([SPEAR, 2]);

    const m = createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: ARENA, teams: [0, ...Array<number>(MAX_TEAM_SIZE).fill(1)] });
    const t = arenaTuning(tuning, m.arena);
    const floorList = floorTroops(t.delver).troops;
    const c = m.duel.crowd!;
    const s = c.troop.findIndex((k) => floorList[k]?.throwable !== undefined);
    expect(s).toBeGreaterThanOrEqual(0);
    {
      const f = promotedFighter(t, m.arena, c, s);
      const kind = floorList[c.troop[s]!]!.throwable!;
      expect([f.throwable, f.daggers]).toEqual([kind, t.throwables[kind]!.count]);
    }
    const k = floorList.findIndex((x) => x.throwable === FUMA);
    const companion = companionFighter(t, m.arena, k, { position: { x: 0, z: 0 }, y: 0, facing: 0 });
    expect(companion.throwable).toBe(FUMA);
    expect(companion.daggers).toBe(daggerCapacity(t, companion));
  });
});

describe('Tuning Data: Throwables on Troops', () => {
  const names = {
    weapons: Object.keys(repo.weapons),
    difficulties: Object.keys(repo.ai.difficulties),
    styles: Object.keys(repo.ai.styles),
    quirks: Object.keys(repo.ai.quirks),
    relics: repo.relics.map((r) => r.name),
    throwables: throwableNames(repo),
  };
  type Raw = { troops: Record<string, unknown>[] };
  const delver = (edit: (troops: Record<string, unknown>[]) => void) => {
    const raw = structuredClone(repo.delver) as unknown as Raw;
    edit(raw.troops);
    return parseDelver(raw, repo.battle.field.size, repo.battle, names);
  };
  const battle = (edit: (troops: Record<string, unknown>[]) => void) => {
    const raw = structuredClone(repo.battle) as unknown as Raw;
    edit(raw.troops);
    return parseBattle(raw, names.weapons, names.difficulties, undefined, names.throwables);
  };
  const named = (troops: Record<string, unknown>[], name: string) => troops.find((p) => p.name === name)!;
  const variants = (p: Record<string, unknown>) => p.variants as Record<string, unknown>[];

  it('parses its own output as it was', () => {
    expect(delver(() => {}).troops).toEqual(repo.delver.troops);
  });

  it("refuses a common Prefab's Variant without NoThrow: a common Prefab's Soldiers never throw", () => {
    expect(() => delver((t) => (variants(named(t, 'Goblin'))[1]!.quirks = ['Dumb']))).toThrow(/NoThrow/);
    expect(() => delver((t) => (named(t, 'Goblin').rarity = 'uncommon'))).not.toThrow();
  });

  it("refuses an unknown Throwable on a Prefab, a Variant or a Battle Troop, and lets a Variant replace its Prefab's", () => {
    expect(() => delver((t) => (named(t, 'Cutthroat').throwable = 'Boomerang'))).toThrow(/throwable/);
    expect(() => delver((t) => (variants(named(t, 'Ork'))[0]!.throwable = 'Boomerang'))).toThrow(/throwable/);
    expect(() => battle((t) => (t[0]!.throwable = 'Boomerang'))).toThrow(/not a Throwable/);
    const own = delver((t) => (variants(named(t, 'Cutthroat'))[0]!.throwable = SPEAR));
    expect(own.troops.find((p) => p.name === 'Cutthroat')!.variants.map((v) => v.throwable)).toEqual([SPEAR, FUMA, FUMA]);
    // The Throwing Daggers are left out, as on a Fighter.
    const daggers = delver((t) => (variants(named(t, 'Cutthroat'))[0]!.throwable = 'Throwing Daggers'));
    expect('throwable' in daggers.troops.find((p) => p.name === 'Cutthroat')!.variants[0]!).toBe(false);
    expect(battle((t) => (t[0]!.throwable = SPEAR)).troops[0]!.throwable).toBe(SPEAR);
  });
});
