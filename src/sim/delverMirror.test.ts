/**
 * The magic mirror in the Simulation (docs/plans/mirror.md): who must stand before it, what keeps it whole, the locked Door, the Reflections and what they
 * hold, what they drop, the Door opening again, and the Run's determinism with it. On Floor 5, flat.
 */
import { describe, expect, it } from 'vitest';
import { createPoolAi } from '../controllers/poolAi';
import { loadTuningData, type TuningData } from '../tuning';
import { arenaTuning, floorOf } from './delver';
import { flatFloors } from './delver/flat.testdata';
import { mirrorDoor, type MirrorState } from './delverMirror';
import { companionFighter, companionSlot } from './delverPrisoner';
import { secondsToTicks } from './constants';
import { hashValue } from './hash';
import { IDLE_INTENT, type Intent } from './intent';
import { EXIT_KEY, gradeOneItem, holdInventory, wieldedItem } from './inventory';
import { gateOpen } from './delverRun';
import { createMatch, stepMatch, type MatchEvent, type MatchState } from './match';
import { restore, snapshot } from './snapshot';
import type { FighterState } from './state';
import { CHASE } from './warband';

const shipped = loadTuningData();
const rules = shipped.delver.floor.mirror!;
const flat = flatFloors(shipped);
const tuning: TuningData = { ...flat, delver: { ...flat.delver, floor: { ...flat.delver.floor, mirror: rules } } };
const TIMEOUT = 120_000;
const [STAND, CRACK] = [secondsToTicks(rules.standSeconds), secondsToTicks(rules.crackSeconds)];

/** A Run of `humans` Players and `allies` AI allies from Floor 5. */
const start = (humans = 1, allies = 0): MatchState =>
  createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:1', teams: Array<number>(humans + allies).fill(0), humans, players: Array.from({ length: humans }, (_, i) => i), delverStart: 5 });
const planOf = (m: MatchState) => floorOf(tuning, m.arena)!.plan;
const mirrorOf = (m: MatchState): MirrorState | undefined => m.delver!.mirror;
const withFighter = (m: MatchState, i: number, f: (g: FighterState) => FighterState): MatchState => ({ ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((g, k) => (k === i ? f(g) : g)) } });
const fell = (f: FighterState): FighterState => ({ ...f, hp: 0, death: { tick: 0, cause: 'Fall', blow: null } });
/** Fighter `i` in the zone, `side` m off its middle. */
function before(m: MatchState, i: number, side = 0): MatchState {
  const { zone, y } = planOf(m).markers.mirror!;
  const long = zone.x1 - zone.x0 > zone.z1 - zone.z0;
  return withFighter(m, i, (f) => ({ ...f, y, position: { x: (zone.x0 + zone.x1) / 2 + (long ? side : 0), z: (zone.z0 + zone.z1) / 2 + (long ? 0 : side) } }));
}
const step = (m: MatchState, intents: readonly Intent[] = m.duel.fighters.map(() => IDLE_INTENT)): MatchState => stepMatch(m, intents, tuning);
/** `n` steps, and every event of them. */
function run(m: MatchState, n: number): { m: MatchState; events: MatchEvent[] } {
  const events: MatchEvent[] = [];
  for (let k = 0; k < n; k++) events.push(...(m = step(m)).events);
  return { m, events };
}
const burst = (m: MatchState) => run(m, STAND + CRACK);
/** The Exit Keys that lie. */
const keysIn = (m: MatchState) => m.delver!.pickups.filter((p) => p.kind === 'key' && p.item.name === EXIT_KEY && !p.taken);
const shut = (m: MatchState) => !gateOpen(planOf(m), m.duel.crowd!, m.delver!.unlocked);
const doorOf = (m: MatchState) => m.delver!.doors![mirrorDoor(planOf(m), tuning)]!;

describe('the magic mirror', () => {
  it('wants the whole living party before it, the AI allies too, for a while, and not the fallen', () => {
    let m = before(start(2, 1), 0, -2);
    expect(mirrorOf(run(m, 2).m)).toBeUndefined();
    m = before(before(m, 1, 0), 2, 2);
    expect(mirrorOf(step(m))).toMatchObject({ phase: 'Whole', ticks: 1 });
    const one = step(m);
    expect(one.duel.delver!.mirror).toBe(one.delver!.mirror);
    // One steps away: it starts over.
    const away = run(m, 5).m;
    expect(mirrorOf(step(withFighter(away, 1, (f) => ({ ...f, position: start(2, 1).duel.fighters[1]!.position }))))).toBeUndefined();
    const { m: on, events } = run(m, STAND);
    expect(mirrorOf(on)?.phase).toBe('Cracking');
    expect(events.filter((e) => e.type === 'MirrorCracked')).toHaveLength(1);
    // A fallen one is not waited for, and gets no Reflection.
    const two = burst(withFighter(before(before(start(2), 0), 1, 2), 1, fell)).m;
    expect(mirrorOf(two)?.reflections?.map((r) => r.of)).toEqual([0]);
  }, TIMEOUT);

  it('stays whole while a Warband chases the party', () => {
    let m = before(start(), 0);
    const w = m.duel.crowd!.warbands!;
    m = { ...m, duel: { ...m.duel, crowd: { ...m.duel.crowd!, warbands: { ...w, mode: w.mode.map((x, q) => (q === 0 ? CHASE : x)) } } } };
    expect(mirrorOf(step(m))).toBeUndefined();
  }, TIMEOUT);

  it('locks the Door from the first crack to the last Reflection down, then opens it for good', () => {
    expect(doorOf(run(before(start(), 0), STAND).m).ticks).toBe(0);
    const m = burst(before(start(), 0)).m;
    const d = mirrorDoor(planOf(m), tuning);
    const door = m.delver!.doors!;
    const hall = planOf(m).halls[planOf(m).markers.mirror!.hall]!;
    const side = (['n', 's', 'e', 'w'] as const).find((s) => hall.doors[s] !== undefined)!;
    const { rect: r } = hall;
    const [x, z] = side === 'n' ? [(r.x0 + r.x1) / 2, r.z1 - 0.3] : side === 's' ? [(r.x0 + r.x1) / 2, r.z0 + 0.3] : side === 'e' ? [r.x1 - 0.3, (r.z0 + r.z1) / 2] : [r.x0 + 0.3, (r.z0 + r.z1) / 2];
    // Somebody pushes at it: it stays shut.
    const near = run(withFighter(m, 0, (f) => ({ ...f, position: { x, z } })), 20).m;
    expect(near.delver!.doors![d]).toEqual({ ticks: 0, way: door[d]!.way });
    const slot = mirrorOf(near)!.reflections![0]!.slot;
    const won = step(withFighter(near, slot, fell));
    expect(won.events.map((e) => e.type)).toEqual(expect.arrayContaining(['MirrorBeaten', 'DoorMoved']));
    expect(mirrorOf(won)?.phase).toBe('Beaten');
    const open = run(won, secondsToTicks(tuning.delver.doors!.openSeconds) + 2).m;
    expect(doorOf(open).ticks).toBeGreaterThan(0);
  }, TIMEOUT);

  it('burst, sends out a full copy of each party Fighter, the Companion too, as full Fighters of Team 1 and no Soldier', () => {
    let m = start(1, 1);
    const t = arenaTuning(tuning, m.arena);
    const potion = Object.values(tuning.consumables).find((c) => c.effect === 'heal')!.name;
    const stone = Object.values(tuning.consumables).find((c) => c.effect === 'reviveFallen')!.name;
    m = withFighter(m, 0, (f) => {
      const weapons = [{ ...gradeOneItem(f.weapon), grade: 3 }, null];
      const inv = { ...f.inventory!, weapons, weapon: 0, belt: [gradeOneItem(potion), gradeOneItem(stone)], bag: [gradeOneItem(potion)], relics: [gradeOneItem(tuning.relics[0]!.name)] } as unknown as NonNullable<FighterState['inventory']>;
      const held = holdInventory(f, inv, t);
      return { ...held, hp: 20, daggers: 0, rage: { points: 37 } };
    });
    const companion = companionSlot(m.config);
    const troop = 0;
    m = { ...m, delver: { ...m.delver!, companion: { troop } } as MatchState['delver'] };
    m = withFighter(m, companion, () => companionFighter(t, m.arena, troop, { position: { x: 0, z: 0 }, y: 0, facing: 0 }));
    m = before(before(before(m, 0, -2), 1, 0), companion, 2);
    const { m: now, events } = burst(m);
    expect(events.filter((e) => e.type === 'MirrorBurst')).toMatchObject([{ reflections: 3 }]);
    const copies = mirrorOf(now)!.reflections!;
    expect(copies.map((r) => r.of).sort((a, b) => a - b)).toEqual([0, 1, companion]);
    const mine = now.duel.fighters[copies.find((r) => r.of === 0)!.slot]!;
    const me = now.duel.fighters[0]!;
    expect(mine).toMatchObject({ team: 1, weapon: me.weapon, maxHp: me.maxHp, hp: me.maxHp, rage: { points: 37 } });
    expect(mine.benched).toBeUndefined();
    expect(mine.soldier).toBeUndefined();
    expect(mine.mods).toEqual(me.mods);
    expect(mine.daggers).toBeGreaterThan(0);
    expect(mine.inventory!.weapons).toEqual(me.inventory!.weapons);
    expect(mine.inventory!.relics).toEqual(me.inventory!.relics);
    expect(mine.inventory!.belt).toEqual([gradeOneItem(potion)]);
    expect(mine.inventory!.bag).toEqual([]);
    // They stay full Fighters, and nobody else is promoted.
    const later = run(now, 120).m;
    for (const { slot } of copies) expect(later.duel.fighters[slot]!.benched).toBeUndefined();
    expect(later.duel.fighters.some((f) => f.soldier)).toBe(false);
  }, TIMEOUT);

  it("drops the copied Weapon for its Player alone, once, as it was; an AI ally's Reflection drops none", () => {
    let m = burst(before(before(start(1, 1), 0, -1), 1, 1)).m;
    const held = mirrorOf(m)!.reflections!;
    const was = m.delver!.pickups.length;
    // Each dies in the Tick.
    for (const { slot } of held) m = withFighter(m, slot, (f) => ({ ...f, hp: 0 }));
    m = run(m, 3).m;
    expect(held.every(({ slot }) => m.duel.fighters[slot]!.death)).toBe(true);
    expect(keysIn(m)).toHaveLength(1);
    const dropped = m.delver!.pickups.slice(was).filter((p) => p.kind !== 'key');
    expect(dropped).toHaveLength(1);
    expect(dropped[0]).toMatchObject({ id: was, owner: 0, kind: 'weapon', item: wieldedItem(m.duel.fighters[0]!.inventory!), taken: false });
    // The bodies go in the end, and their slots are free again.
    const old = (f: FighterState): FighterState => ({ ...f, death: { ...f.death!, tick: m.duel.tick - secondsToTicks(tuning.battle.bubble.corpseSeconds) } });
    for (const { slot } of held) m = withFighter(m, slot, old);
    m = step(m);
    expect(mirrorOf(m)).toMatchObject({ phase: 'Beaten', reflections: [] });
    for (const { slot } of held) expect(m.duel.fighters[slot]!.benched).toBe(true);
    expect(m.delver!.pickups).toHaveLength(was + 2);
  }, TIMEOUT);

  it('keeps the Stairs locked until the Exit Key its last Reflection drops is brought to them, which heals the party and brings the fallen back', () => {
    let m = start(2);
    expect(shut(m)).toBe(true);
    m = burst(before(withFighter(m, 1, fell), 0)).m;
    expect(keysIn(m)).toHaveLength(0);
    m = step(withFighter(m, mirrorOf(m)!.reflections![0]!.slot, fell));
    const [key] = keysIn(m);
    expect(key).toMatchObject({ owner: null, kind: 'key' });
    expect(shut(m)).toBe(true);
    const { zone, y } = planOf(m).markers.stairs;
    const put = (at: { x: number; y: number; z: number }) => (m = step(withFighter(m, 0, (f) => ({ ...f, hp: 10, y: at.y, position: { x: at.x, z: at.z } }))));
    put(key!.at);
    expect(keysIn(m)).toHaveLength(0);
    put({ x: (zone.x0 + zone.x1) / 2, y, z: (zone.z0 + zone.z1) / 2 });
    expect(m.events).toContainEqual(expect.objectContaining({ type: 'KeyUsed', fighter: 0, key: EXIT_KEY }));
    expect(m.events).toContainEqual({ type: 'Revived', fighter: 1, fire: -1 });
    expect(m.duel.fighters[0]!.hp).toBe(m.duel.fighters[0]!.maxHp);
    expect(shut(m)).toBe(false);
  }, TIMEOUT);

  it('breaks for the AI allies alone once no Player lives, and drops the Exit Key though no Player is there for it', () => {
    let m = burst(before(before(withFighter(start(1, 2), 0, fell), 1, -1), 2, 1)).m;
    expect(mirrorOf(m)?.reflections?.map((r) => r.of).sort()).toEqual([1, 2]);
    for (const { slot } of mirrorOf(m)!.reflections!) m = withFighter(m, slot, fell);
    m = step(m);
    expect(mirrorOf(m)?.phase).toBe('Beaten');
    expect(keysIn(m)).toHaveLength(1);
  }, TIMEOUT);

  it('drops the Exit Key though no Reflection could step out', () => {
    const m = burst(before(start(), 0)).m;
    const none = step({ ...m, delver: { ...m.delver!, mirror: { ...mirrorOf(m)!, reflections: [] } } });
    expect(mirrorOf(none)?.phase).toBe('Beaten');
    expect(keysIn(none)).toHaveLength(1);
  }, TIMEOUT);

  it('lays the Exit Key on clear floor of the Hall, off the frame, wherever the last Reflection fell', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const at = burst(before(createMatch(tuning, { ...start().config, arena: `gen:greybox:${seed}` }), 0)).m;
      const { hall, frame, y } = planOf(at).markers.mirror!;
      const { rect: r } = planOf(at).halls[hall]!;
      const { slot } = mirrorOf(at)!.reflections![0]!;
      for (let x = r.x0 + 0.4; x < r.x1; x += 1.5)
        for (let z = r.z0 + 0.4; z < r.z1; z += 1.5) {
          if (x > frame.x0 - 0.3 && x < frame.x1 + 0.3 && z > frame.z0 - 0.3 && z < frame.z1 + 0.3) continue;
          const keys = keysIn(step(withFighter(at, slot, (f) => ({ ...fell(f), position: { x, z } }))));
          expect(keys).toHaveLength(1);
          const k = keys[0]!.at;
          const where = `seed ${seed}: fell ${x}, ${z}, Key ${k.x}, ${k.z}`;
          expect(k.x > r.x0 + 0.5 && k.x < r.x1 - 0.5 && k.z > r.z0 + 0.5 && k.z < r.z1 - 0.5, where).toBe(true);
          expect(k.x > frame.x0 - 0.5 && k.x < frame.x1 + 0.5 && k.z > frame.z0 - 0.5 && k.z < frame.z1 + 0.5, where).toBe(false);
          expect(k.y, where).toBeCloseTo(y, 3);
        }
    }
  }, TIMEOUT);

  it('is the same Run from a snapshot, its AIs fighting', () => {
    const play = (m: MatchState, n: number) => {
      const ais = m.duel.fighters.map(() => createPoolAi(tuning));
      const seen = new Set<string>();
      for (let k = 0; k < n; k++) {
        m = step(m, m.duel.fighters.map((_, i) => (i === 0 ? IDLE_INTENT : ais[i]!.intent(m.duel, i))));
        for (const r of mirrorOf(m)?.reflections ?? []) seen.add(m.duel.fighters[r.slot]!.action.kind);
      }
      return { m, seen };
    };
    const at = burst(before(start(), 0)).m;
    const a = play(at, 300);
    const b = play(restore(snapshot(at)), 300);
    expect(hashValue(b.m)).toBe(hashValue(a.m));
    // It woke and went for the Player.
    expect(a.seen.has('Attack')).toBe(true);
    expect(a.m.duel.fighters[0]!.hp).toBeLessThan(at.duel.fighters[0]!.hp);
  }, TIMEOUT);
});
