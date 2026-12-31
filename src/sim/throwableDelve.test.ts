import { describe, expect, it } from 'vitest';
import { loadTuningData, parseBattle, parseDelver, throwableNames, type TuningData } from '../tuning';
import { arenaTuning, floorTroops, resolveTroop, troopMods } from './delver';
import { flatFloors } from './delver/flat.testdata';
import { floorDuel } from './delverRun';
import { promotedFighter } from './bubble';
import { companionFighter } from './delverPrisoner';
import { addItem, gradeOneItem, holdInventory, inventoryMods, itemKind, placeItem, startingInventory, useInventory, withStartingRelics, type Inventory, type Item } from './inventory';
import { createMatch, MAX_TEAM_SIZE, type MatchState } from './match';
import { daggerCapacity } from './mods';
import { pickItemAt } from './pickups';
import type { FighterState } from './state';

/** Throwables in a Run and on Troops (docs/plans/throwables.md, Stage 5). */

const repo = loadTuningData();
const SPEAR = 'Throwing Spear';
const FUMA = 'Fuma Shuriken';
const sizes = repo.dungeon.inventory;
const rare = (name: string): Item => ({ name, grade: 2 });
const kindOf = (name: string) => itemKind(repo, name);
/** An inventory carrying `bag`, with `relics` in its Relic slots and `throwable` in its Throwable slot. */
const inv = (bag: readonly Item[], relics: readonly Item[] = [], throwable?: Item): Inventory => ({ ...startingInventory('Arming Sword'), bag, relics, ...(throwable ? { throwable } : {}) });
const BAG0 = { kind: 'bag', slot: 0 } as const;
const THROWN = { kind: 'throwable', slot: 0 } as const;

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
  it('equips a Throwable dragged from the bag: its bag slot empties with the Throwing Daggers equipped', () => {
    const after = placeItem(inv([gradeOneItem('Whetstone'), rare(SPEAR)]), { from: { kind: 'bag', slot: 1 }, to: THROWN }, sizes, kindOf)!.inventory;
    expect(after.throwable).toEqual(rare(SPEAR));
    expect(after.bag).toEqual([gradeOneItem('Whetstone')]);
  });

  it('swaps a Throwable carried with the one equipped, in place', () => {
    const after = placeItem(inv([gradeOneItem('Whetstone'), gradeOneItem(FUMA)], [], rare(SPEAR)), { from: { kind: 'bag', slot: 1 }, to: THROWN }, sizes, kindOf)!.inventory;
    expect(after.throwable).toEqual(gradeOneItem(FUMA));
    expect(after.bag).toEqual([gradeOneItem('Whetstone'), rare(SPEAR)]);
  });

  it('refuses a Throwable in a Relic slot and anything else in the Throwable slot', () => {
    expect(placeItem(inv([rare(SPEAR)]), { from: BAG0, to: { kind: 'relic', slot: 0 } }, sizes, kindOf)).toBeNull();
    expect(placeItem(inv([gradeOneItem('Whetstone')]), { from: BAG0, to: THROWN }, sizes, kindOf)).toBeNull();
  });

  it('drops the equipped Throwable (back to the Throwing Daggers); the empty slot holds nothing to drop', () => {
    const left = placeItem(inv([], [], rare(FUMA)), { from: THROWN, to: 'drop' }, sizes, kindOf)!;
    expect(left.removed).toEqual(rare(FUMA));
    expect('throwable' in left.inventory).toBe(false);
    expect(placeItem(inv([]), { from: THROWN, to: 'drop' }, sizes, kindOf)).toBeNull();
  });

  it('takes a Throwable pickup of any Grade into the empty Throwable slot, else into the bag', () => {
    const taken = addItem(inv([]), { kind: 'throwable', item: rare(SPEAR) }, sizes)!;
    expect(taken.throwable).toEqual(rare(SPEAR));
    expect(addItem(taken, { kind: 'throwable', item: gradeOneItem(FUMA) }, sizes)!.bag).toEqual([gradeOneItem(FUMA)]);
  });

  it('names a Throwable as a Throwable, and the dev Relics may hold one, equipped in the Throwable slot', () => {
    expect([kindOf(SPEAR), kindOf(FUMA), kindOf('Whetstone'), kindOf('Throwing Daggers')]).toEqual(['throwable', 'throwable', 'relic', 'relic']);
    const dev = withStartingRelics(startingInventory('Arming Sword'), [SPEAR, 'Whetstone'], repo);
    expect(dev).toMatchObject({ throwable: gradeOneItem(SPEAR), relics: [gradeOneItem('Whetstone')] });
  });
});

describe('a Fighter swapping Throwables in a Run', () => {
  const equip = { place: { from: BAG0, to: THROWN } } as const;
  const unequip = { place: { from: THROWN, to: BAG0 } } as const;

  it('carries the count it has left over, capped to the new kind: never a free refill', () => {
    // Three Throwing Daggers left: a Spear takes only its count; none left: a Spear takes none.
    const spear = useInventory(holding(inv([gradeOneItem(SPEAR)]), 3), equip, tuning).fighter;
    expect([spear.throwable, spear.daggers]).toEqual([SPEAR, repo.throwables[SPEAR]!.count]);
    const none = useInventory(holding(inv([gradeOneItem(SPEAR)]), 0), equip, tuning).fighter;
    expect([none.throwable, none.daggers]).toEqual([SPEAR, 0]);
    // Back to the Throwing Daggers with none left: still none.
    const back = useInventory({ ...spear, daggers: 0 }, unequip, tuning).fighter;
    expect([back.throwable, back.daggers, back.inventory!.bag]).toEqual([undefined, 0, [gradeOneItem(SPEAR)]]);
  });

  it('carries the kills made toward the next one back, short of the new kind\'s `delveKills`', () => {
    // Daggers need 1 kill, the Spear 2, the Fuma 6.
    expect([repo.dagger.delveKills, repo.throwables[SPEAR]!.delveKills, repo.throwables[FUMA]!.delveKills]).toEqual([1, 2, 6]);
    // From the Fuma with 3 toward the next: the Spear keeps 1 (short of its 2), and back to the Fuma that 1 is kept.
    const spear = useInventory({ ...holding(inv([gradeOneItem(SPEAR)], [], gradeOneItem(FUMA)), 0), throwKills: 3 }, equip, tuning).fighter;
    expect([spear.throwable, spear.throwKills]).toEqual([SPEAR, 1]);
    const fuma = useInventory(spear, equip, tuning).fighter;
    expect([fuma.throwable, fuma.throwKills]).toEqual([FUMA, 1]);
    // The Throwing Daggers need just 1, so nothing is kept toward it.
    const daggers = useInventory(fuma, { place: { from: THROWN, to: { kind: 'bag', slot: 1 } } }, tuning).fighter;
    expect([daggers.throwable, daggers.daggers, daggers.throwKills]).toEqual([undefined, 0, undefined]);
    // A Floor starts again from none.
    const m = run();
    const next = floorDuel(tuning, m.config, 2, { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === 0 ? { ...f, throwKills: 1 } : f)) }, m.duel.rng);
    expect(next.fighters[0]!.throwKills).toBeUndefined();
  });

  it('a Bandolier adds one of whatever is carried', () => {
    const f = holding(inv([gradeOneItem(FUMA)], [gradeOneItem('Throwable Bandolier')]));
    expect(f.daggers).toBe(repo.dagger.count + 1);
    const fuma = useInventory(f, equip, tuning).fighter;
    expect([fuma.throwable, fuma.daggers, daggerCapacity(tuning, fuma)]).toEqual([FUMA, 2, 2]);
  });

  it('reports a dropped Throwable as a Throwable, from the bag or equipped', () => {
    const f = holding(inv([gradeOneItem(FUMA)], [], rare(SPEAR)));
    expect(useInventory(f, { place: { from: BAG0, to: 'drop' } }, tuning).dropped).toEqual({ kind: 'throwable', item: gradeOneItem(FUMA) });
    const dropped = useInventory(f, { place: { from: THROWN, to: 'drop' } }, tuning);
    expect(dropped.dropped).toEqual({ kind: 'throwable', item: rare(SPEAR) });
    expect(dropped.fighter.throwable).toBeUndefined();
  });

  it("scales the Throwable's damage by its Grade, as a Weapon's; the Throwing Daggers fold as before", () => {
    const { damageStep } = repo.dungeon.loot.grade;
    expect(inventoryMods(repo, inv([], [], rare(SPEAR))).daggerDamage).toBe(1 + damageStep);
    expect(inventoryMods(repo, inv([], [], gradeOneItem(SPEAR))).daggerDamage).toBe(1);
    expect(inventoryMods(repo, inv([]))).toEqual(inventoryMods(repo, { ...startingInventory('Arming Sword') }));
  });

  it("refills the equipped Throwable's count on a new Floor", () => {
    const m = run();
    const spent = { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === 0 ? { ...holdInventory(f, inv([], [], gradeOneItem(SPEAR)), tuning), daggers: 0 } : f)) };
    const next = floorDuel(tuning, m.config, 2, spent, spent.rng);
    expect([next.fighters[0]!.throwable, next.fighters[0]!.daggers]).toEqual([SPEAR, repo.throwables[SPEAR]!.count]);
    expect(next.fighters[1]!.daggers).toBe(repo.dagger.count);
  });
});

describe('Throwables as loot', () => {
  it('drops a Throwing Spear, a Fuma Shuriken, a Grappling Hook, a Fireworks Cannon or an Explosive Ace by the Throwable weight, each with a Grade, never the Throwing Daggers', () => {
    const only: TuningData = { ...repo, dungeon: { ...repo.dungeon, loot: { ...repo.dungeon.loot, weights: { Relic: 0, Weapon: 0, Consumable: 0, Potion: 0, Throwable: 1 } } } };
    const picks = Array.from({ length: 60 }, (_, k) => pickItemAt(only, 7, 3, k, [], { tier: 3, rank: 'Fight' }));
    expect(new Set(picks.map((p) => p.kind))).toEqual(new Set(['throwable']));
    expect(new Set(picks.map((p) => p.item.name))).toEqual(new Set([SPEAR, FUMA, 'Grappling Hook', 'Fireworks Cannon', 'Explosive Ace']));
    expect(picks.some((p) => p.item.grade !== 1)).toBe(true);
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

  it('gives the Cutthroat and the Hamster the Fuma, the Halberdier and the Warden the Spear, the Pirate Queen and the Wraith Lord the Hook, the Jester the cannon, the Fortune Teller and the Duelists the ace; every other Troop the Throwing Daggers', () => {
    const carrying = troops.filter((t) => t.throwable).map((t) => `${t.name}: ${t.throwable}`);
    expect(new Set(carrying.map((c) => c.replace(/ \(.*\)(?=:)/, '')))).toEqual(new Set([`Cutthroat: ${FUMA}`, `Hamster: ${FUMA}`, `Halberdier: ${SPEAR}`, `Warden: ${SPEAR}`, 'Pirate Queen: Grappling Hook', 'Wraith Lord: Grappling Hook', 'Jester: Fireworks Cannon', 'Fortune Teller: Explosive Ace', 'Duelist: Explosive Ace', 'Grand Duelist: Explosive Ace']));
    expect(named('Goblin (Beginner)').throwable).toBeUndefined();
    expect(repo.battle.troops.every((t) => t.throwable === undefined)).toBe(true);
  });

  it("puts a Troop's Throwable on its Duel Fighter (a Lobby Troop), its promoted Soldier and a Companion of it, with a full count", () => {
    expect(resolveTroop(repo, { prefab: 'Cutthroat', variant: 'Cutthroat (Skilled)' }).throwable).toBe(FUMA);
    expect(resolveTroop(repo, { prefab: 'Goblin', variant: 'Goblin (Beginner)' }).throwable).toBeNull();
    const duel = createMatch(repo, { format: 'Duels', bestOf: 1, seed: 1, teams: [0, 1], throwables: [null, SPEAR] }).duel;
    expect([duel.fighters[1]!.throwable, duel.fighters[1]!.daggers]).toEqual([SPEAR, repo.throwables[SPEAR]!.count]);
    // A Duel Troop wearing a Throwable Bandolier (the Halberdier) starts with its extra one.
    const halberdier = resolveTroop(repo, { prefab: 'Halberdier', variant: 'Halberdier (Skilled)' });
    expect(halberdier.relics).toContain('Throwable Bandolier');
    const armed = createMatch(repo, { format: 'Duels', bestOf: 1, seed: 1, teams: [0, 1], throwables: [null, SPEAR], troops: [null, { body: halberdier.body, maxHp: halberdier.maxHp, mods: halberdier.mods }] }).duel.fighters[1]!;
    expect([armed.daggers, daggerCapacity(repo, armed)]).toEqual([repo.throwables[SPEAR]!.count + 1, repo.throwables[SPEAR]!.count + 1]);

    // Every Cutthroat fielded alone, so the Floor's Warbands hold one whatever its seed draws.
    const only: TuningData = { ...tuning, delver: { ...tuning.delver, troops: tuning.delver.troops.map((p) => ({ ...p, minTier: p.name === 'Cutthroat' || p.rarity !== 'uncommon' ? p.minTier : 2 })) } };
    const m = createMatch(only, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: ARENA, teams: [0, ...Array<number>(MAX_TEAM_SIZE).fill(1)] });
    const t = arenaTuning(only, m.arena);
    const floorList = floorTroops(t.delver).troops;
    const c = m.duel.crowd!;
    const s = c.troop.findIndex((k) => floorList[k]?.throwable !== undefined);
    expect(s).toBeGreaterThanOrEqual(0);
    {
      const f = promotedFighter(t, m.arena, c, s);
      const kind = floorList[c.troop[s]!]!.throwable!;
      // Its full count with its Mods: a Throwable Bandolier's one more.
      expect([f.throwable, f.daggers]).toEqual([kind, t.throwables[kind]!.count + (troopMods(t, floorList[c.troop[s]!]!).daggers ?? 0)]);
      expect(f.daggers).toBe(daggerCapacity(t, f));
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
    expect(() => delver((t) => (variants(named(t, 'Goblin'))[0]!.quirks = ['Dumb']))).toThrow(/NoThrow/);
    expect(() => delver((t) => (named(t, 'Goblin').rarity = 'uncommon'))).not.toThrow();
  });

  it("refuses an unknown Throwable on a Prefab, a Variant or a Battle Troop, and lets a Variant replace its Prefab's", () => {
    expect(() => delver((t) => (named(t, 'Cutthroat').throwable = 'Boomerang'))).toThrow(/throwable/);
    expect(() => delver((t) => (variants(named(t, 'Ork'))[0]!.throwable = 'Boomerang'))).toThrow(/throwable/);
    expect(() => battle((t) => (t[0]!.throwable = 'Boomerang'))).toThrow(/not a Throwable/);
    const own = delver((t) => (variants(named(t, 'Cutthroat'))[0]!.throwable = SPEAR));
    expect(own.troops.find((p) => p.name === 'Cutthroat')!.variants.map((v) => v.throwable)).toEqual([SPEAR]);
    // The Throwing Daggers are left out, as on a Fighter.
    const daggers = delver((t) => (variants(named(t, 'Cutthroat'))[0]!.throwable = 'Throwing Daggers'));
    expect('throwable' in daggers.troops.find((p) => p.name === 'Cutthroat')!.variants[0]!).toBe(false);
    expect(battle((t) => (t[0]!.throwable = SPEAR)).troops[0]!.throwable).toBe(SPEAR);
  });
});
