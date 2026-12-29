/**
 * The Keys (docs/plans/keys.md): a Key lives in the bag only, may be dropped but never destroyed or combined; a fallen holder drops its Keys where it
 * fell; while no Player stands the party's AI Fighters take the Exit Key into their key bag, and one carrying it into the Stairs zone unlocks them;
 * a Cell Key carried down the Stairs opens a later Floor's cage, its guard alive.
 */
import { describe, expect, it } from 'vitest';
import { loadTuningData, type TuningData } from '../tuning';
import { flatFloors } from './delver/flat.testdata';
import { floorOf, prisonerWarband } from './delver';
import { onlyPrisoner } from './delver/plan';
import { aiTakeKeys, dropFallenKeys, holdsKey, keyPickup, keysOf, spendKey } from './delverKeys';
import { companionSlot } from './delverPrisoner';
import { addItem, CELL_KEY, combineRefusal, gradeOneItem, EXIT_KEY, itemKind, placeItem, startingInventory, type Inventory } from './inventory';
import { createMatch, MAX_TEAM_SIZE, stepMatch, type MatchEvent, type MatchState } from './match';
import { IDLE_INTENT } from './intent';
import { BOSS } from './warband';
import { arenaOf } from './arena';
import { arenaTuning } from './delver/world';
import type { FighterState } from './state';
import { keyFetcher } from '../controllers/allyAi';

const base = flatFloors(loadTuningData());
const tuning: TuningData = { ...base, delver: { ...base.delver, tiers: 2, floorsPerTier: 1, postFill: 0, patrolFill: 0 } };
const kindOf = (name: string) => itemKind(tuning, name);
const sizes = tuning.dungeon.inventory;

/** A Boss Floor Run: Fighter 0 the one Player, Fighters 1 and 2 AI allies. */
const run = (): MatchState =>
  createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:4242', teams: [0, 0, 0, ...Array<number>(MAX_TEAM_SIZE).fill(1)], humans: 1, players: [0] });
const tick = (m: MatchState): MatchState => stepMatch(m, m.duel.fighters.map(() => IDLE_INTENT), tuning);
const planOf = (m: MatchState, t: TuningData = tuning) => floorOf(t, m.arena)!.plan;
const withFighters = (m: MatchState, edit: (f: FighterState, i: number) => FighterState): MatchState => ({ ...m, duel: { ...m.duel, fighters: m.duel.fighters.map(edit) } });
const fell = (f: FighterState): FighterState => ({ ...f, hp: 0, death: { tick: 0, cause: 'Fall', blow: null } });
const stand = (f: FighterState, at: { x: number; y: number; z: number }): FighterState => ({ ...f, position: { x: at.x, z: at.z }, y: at.y });
/** `m` with the Boss Warband's every Soldier dead, then a step: it drops the Exit Key. */
const slay = (m: MatchState): MatchState => {
  const c = m.duel.crowd!;
  const q = c.warbands!.rank.indexOf(BOSS);
  const dead = (a: readonly number[]) => a.map((v, s) => (c.squad[s] === q ? 0 : v));
  const fighters = m.duel.fighters.map((f) => (f.soldier !== undefined && c.squad[f.soldier.index] === q && !f.death ? fell(f) : f));
  return tick({ ...m, duel: { ...m.duel, fighters, crowd: { ...c, alive: dead(c.alive), hp: dead(c.hp) } } });
};
const exitKeyOf = (m: MatchState) => m.delver!.pickups.find((p) => p.kind === 'key' && p.item.name === EXIT_KEY && !p.taken);
const stairsAt = (m: MatchState) => {
  const { zone, y } = planOf(m).markers.stairs;
  return { x: (zone.x0 + zone.x1) / 2, y, z: (zone.z0 + zone.z1) / 2 };
};

describe('a Key in the inventory', () => {
  const inv: Inventory = startingInventory('Longsword');
  const key = { kind: 'key' as const, item: gradeOneItem(EXIT_KEY) };

  it('is a Key by name, goes to the bag only, and is never taken at a Grade', () => {
    expect([kindOf(EXIT_KEY), kindOf(CELL_KEY)]).toEqual(['key', 'key']);
    const held = addItem(inv, key, sizes)!;
    expect(held.bag).toEqual([gradeOneItem(EXIT_KEY)]);
    expect([held.relics, held.belt]).toEqual([[], []]);
    expect(addItem(inv, { kind: 'key', item: { name: EXIT_KEY, grade: 2 } }, sizes)).toBeNull();
  });

  it('is left lying by a full bag', () => {
    const full: Inventory = { ...inv, bag: Array.from({ length: sizes.bag }, () => gradeOneItem('Whetstone')) };
    expect(addItem(full, key, sizes)).toBeNull();
  });

  it('may be dropped or moved in the bag, never destroyed, equipped or combined', () => {
    const held: Inventory = { ...inv, bag: [gradeOneItem(CELL_KEY), gradeOneItem(CELL_KEY)] };
    const from = { kind: 'bag' as const, slot: 0 };
    expect(placeItem(held, { from, to: 'destroy' }, sizes, kindOf)).toBeNull();
    expect(placeItem(held, { from, to: 'drop' }, sizes, kindOf)?.removed).toEqual(gradeOneItem(CELL_KEY));
    expect(placeItem(held, { from, to: { kind: 'bag', slot: 4 } }, sizes, kindOf)).not.toBeNull();
    expect(placeItem(held, { from, to: { kind: 'relic', slot: 0 } }, sizes, kindOf)).toBeNull();
    expect(combineRefusal(held, { a: from, b: { kind: 'bag', slot: 1 } }, sizes, kindOf)).toBe('key');
  });

  it('is held and spent from the bag or the key bag', () => {
    const player = { ...run().duel.fighters[0]!, inventory: { ...inv, bag: [null, gradeOneItem(CELL_KEY)] } };
    expect(holdsKey(player, CELL_KEY)).toBe(true);
    expect(holdsKey(player, EXIT_KEY)).toBe(false);
    expect(spendKey(player, CELL_KEY).inventory!.bag).toEqual([]);
    const ally: FighterState = { ...run().duel.fighters[1]!, keyBag: [gradeOneItem(EXIT_KEY)] };
    expect(keysOf(ally)).toEqual([gradeOneItem(EXIT_KEY)]);
    expect(spendKey(ally, EXIT_KEY).keyBag).toBeUndefined();
  });
});

describe('a fallen holder', () => {
  it("drops its Keys where it fell, shared, and holds none after; the Run's step does it", () => {
    const m = run();
    const t = arenaTuning(tuning, m.arena);
    const plan = planOf(m);
    const fire = plan.markers.fires[0] ?? plan.markers.spawns[0]!;
    const holder: FighterState = fell(stand({ ...m.duel.fighters[0]!, inventory: { ...m.duel.fighters[0]!.inventory!, bag: [gradeOneItem('Whetstone'), gradeOneItem(CELL_KEY)] } }, fire));
    const ally: FighterState = fell(stand({ ...m.duel.fighters[1]!, keyBag: [gradeOneItem(EXIT_KEY)] }, fire));
    const events: MatchEvent[] = [];
    const out = dropFallenKeys([holder, ally, m.duel.fighters[2]!], [], plan, arenaOf(t, m.arena), t, events);
    expect(out.pickups.map((p) => [p.id, p.kind, p.item.name, p.owner, p.taken])).toEqual([
      [0, 'key', CELL_KEY, null, false],
      [1, 'key', EXIT_KEY, null, false],
    ]);
    for (const p of out.pickups) expect(Math.hypot(p.at.x - fire.x, p.at.z - fire.z)).toBeLessThan(4);
    expect(keysOf(out.fighters[0]!)).toEqual([]);
    expect(out.fighters[0]!.inventory!.bag).toEqual([gradeOneItem('Whetstone')]);
    expect(out.fighters[1]!.keyBag).toBeUndefined();
    expect(events.map((e) => e.type)).toEqual(['ItemDropped', 'ItemDropped']);
    // In the Run: the Player falls holding the Exit Key, and it lies again.
    const slain = slay(m);
    const key = exitKeyOf(slain)!;
    let r = tick(withFighters(slain, (f, i) => (i === 0 ? stand(f, key.at) : f)));
    expect(holdsKey(r.duel.fighters[0]!, EXIT_KEY)).toBe(true);
    r = tick(withFighters(r, (f, i) => (i === 0 ? fell(f) : f)));
    expect(holdsKey(r.duel.fighters[0]!, EXIT_KEY)).toBe(false);
    expect(exitKeyOf(r)).toMatchObject({ kind: 'key', owner: null, taken: false });
  });
});

describe('the AI and the Exit Key', { timeout: 60_000 }, () => {
  it('is left alone by the AI while a Player stands, and taken by an AI ally standing on it once none does', () => {
    const m = slay(run());
    const key = exitKeyOf(m)!;
    const onKey = withFighters(m, (f, i) => (i === 1 ? stand(f, key.at) : f));
    // The Player stands: the ally on the Key leaves it.
    let r = tick(onKey);
    expect(holdsKey(r.duel.fighters[1]!, EXIT_KEY)).toBe(false);
    expect(exitKeyOf(r)).toBeDefined();
    // The Player down: the ally takes it into its key bag.
    r = tick(withFighters(onKey, (f, i) => (i === 0 ? fell(f) : f)));
    expect(r.duel.fighters[1]!.keyBag).toEqual([gradeOneItem(EXIT_KEY)]);
    expect(r.duel.fighters[1]!.inventory!.bag).toEqual([]);
    expect(exitKeyOf(r)).toBeUndefined();
    expect(r.events).toContainEqual(expect.objectContaining({ type: 'ItemTaken', fighter: 1, kind: 'key' }));
    // It carries it into the Stairs zone: the Stairs unlock, and the fallen Player is brought back there.
    const at = stairsAt(r);
    r = tick(withFighters(r, (f) => (f.team === 0 && !f.death ? stand(f, at) : f)));
    expect(r.events).toContainEqual(expect.objectContaining({ type: 'KeyUsed', fighter: 1, key: EXIT_KEY }));
    expect(r.delver!.unlocked).toBe(true);
    expect(r.duel.fighters[1]!.keyBag).toBeUndefined();
    expect(r.events).toContainEqual({ type: 'Revived', fighter: 0, fire: -1 });
  });

  it('never takes a Cell Key', () => {
    const m = run();
    const p = keyPickup(0, CELL_KEY, { x: 0, y: 0, z: 0 });
    const fighters = m.duel.fighters.map((f, i) => (i === 0 ? fell(f) : i === 1 ? stand(f, { x: 0, y: 0, z: 0 }) : f));
    const out = aiTakeKeys([p], fighters, m.config, []);
    expect(out.pickups).toEqual([p]);
  });

  it('sends the AI Fighter nearest the Key to fetch it (keyFetcher), only with no Player alive and the Stairs locked', () => {
    const m = slay(run());
    const key = exitKeyOf(m)!;
    const near = (i: number, d: number) => (f: FighterState, k: number) => (k === i ? stand(f, { x: key.at.x + d, y: key.at.y, z: key.at.z }) : f);
    let s = withFighters(withFighters(m, near(1, 6)), near(2, 3)).duel;
    expect(keyFetcher(tuning, s, [0])).toBeNull();
    s = withFighters(withFighters(withFighters(m, near(1, 6)), near(2, 3)), (f, i) => (i === 0 ? fell(f) : f)).duel;
    expect(keyFetcher(tuning, s, [0])).toEqual({ fighter: 2, at: key.at });
    s = withFighters(withFighters(withFighters(m, near(1, 2)), near(2, 3)), (f, i) => (i === 0 ? fell(f) : f)).duel;
    expect(keyFetcher(tuning, s, [0])?.fighter).toBe(1);
  });
});

describe('a Cell Key carried down the Stairs', { timeout: 120_000 }, () => {
  const prisoner: TuningData = onlyPrisoner(flatFloors(loadTuningData()));
  const step = (m: MatchState) => stepMatch(m, m.duel.fighters.map(() => IDLE_INTENT), prisoner);

  it("stays in the bag, and opens the next Floor's cage with its guard alive; that guard's wipe then drops no Key", () => {
    // Floors 2 and 4 hold a Prisoner Hall (delverPrisoner.test.ts's Run).
    let m = createMatch(prisoner, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:1', teams: [0], humans: 1, players: [0], delverStart: 2 });
    m = withFighters(m, (f) => ({ ...f, inventory: { ...f.inventory!, bag: [gradeOneItem(CELL_KEY)] } }));
    m = step({ ...m, nextDuelTick: m.tick + 1 });
    m = step({ ...m, nextDuelTick: m.tick + 1 });
    expect(m.delver!.floor).toBe(4);
    expect(holdsKey(m.duel.fighters[0]!, CELL_KEY)).toBe(true);
    const plan = planOf(m, prisoner);
    const pr = plan.markers.prisoners![0]!;
    const q = prisonerWarband(plan, m.duel.crowd!);
    expect(m.duel.crowd!.squad.some((s, i) => s === q && m.duel.crowd!.alive[i] === 1)).toBe(true);
    m = step(withFighters(m, (f) => stand(f, pr.exit)));
    expect(m.events).toContainEqual(expect.objectContaining({ type: 'KeyUsed', fighter: 0, key: CELL_KEY }));
    expect(m.events).toContainEqual(expect.objectContaining({ type: 'PrisonerFreed', fighter: companionSlot(m.config) }));
    expect(m.delver!.cage).toBe('Opened');
    expect(holdsKey(m.duel.fighters[0]!, CELL_KEY)).toBe(false);
    // Its guard wiped after: no Cell Key.
    const c = m.duel.crowd!;
    const dead = (a: readonly number[]) => a.map((v, s) => (c.squad[s] === q ? 0 : v));
    m = step({ ...m, duel: { ...m.duel, crowd: { ...c, alive: dead(c.alive), hp: dead(c.hp) } } });
    expect(m.delver!.wiped).toContain(q);
    expect(m.delver!.pickups.some((p) => p.kind === 'key')).toBe(false);
  });
});
