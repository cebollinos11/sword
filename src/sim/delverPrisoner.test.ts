/**
 * The Companion in the Simulation (docs/plans/prisoner.md, Stage 3): the Prisoner's pick, the cage opening once the Cell Key its guard Warband drops (anywhere) is brought to it (docs/plans/keys.md),
 * the loot instead while a Companion lives, the Companion carried down the Stairs, healed at a fire and never revived, a later cage freeing a new one
 * after it falls, its kills' XP, and the Run's determinism with it. On flat Floors with every Floor that may hold a Prisoner Hall holding one.
 */
import { describe, expect, it } from 'vitest';
import { fieldedIn, loadTuningData, storedSize, type TuningData } from '../tuning';
import { flatFloors } from './delver/flat.testdata';
import { onlyPrisoner } from './delver/plan';
import { arenaTuning, floorOf, floorTroops, prisonerWarband, tierOf, troopMods, troopSize } from './delver';
import { killXp } from './delverRun';
import { cageFacing, companionFighter, companionSlot, COMPANION_HP, prisonerTroop, PRISONER_DIFFICULTY } from './delverPrisoner';
import { runSeed } from './dungeon';
import { hashValue } from './hash';
import { IDLE_INTENT } from './intent';
import { createMatch, stepMatch, takeOverFighter, type MatchState } from './match';
import { NO_MODS, storedMods } from './mods';
import { stairsCounters } from './party';
import { restore, snapshot } from './snapshot';
import type { CrowdState } from './crowd';
import type { FighterState } from './state';
import { CELL_KEY, inventoryMods } from './inventory';
import { holdsKey } from './delverKeys';

const tuning: TuningData = onlyPrisoner(flatFloors(loadTuningData()));
/** A Run whose Floors 2 and 4 hold a Prisoner Hall, Floor 2 a fire (Floor 3 is a Boss Floor). */
const ARENA = 'gen:greybox:1';
const SEED = runSeed(ARENA);
const TIMEOUT = 120_000;

/** A Run of `humans` Players from Floor `floor`. */
const start = (humans = 1, floor = 2): MatchState =>
  createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: ARENA, teams: Array<number>(humans).fill(0), humans, players: Array.from({ length: humans }, (_, i) => i), delverStart: floor });
const step = (m: MatchState): MatchState => stepMatch(m, m.duel.fighters.map(() => IDLE_INTENT), tuning);
const planOf = (m: MatchState) => floorOf(tuning, m.arena)!.plan;
const slotOf = (m: MatchState) => companionSlot(m.config);
const companionOf = (m: MatchState): FighterState => m.duel.fighters[slotOf(m)]!;
const fell = (f: FighterState): FighterState => ({ ...f, hp: 0, death: { tick: 0, cause: 'Fall', blow: null } });
const withFighter = (m: MatchState, i: number, f: (g: FighterState) => FighterState): MatchState => ({ ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((g, k) => (k === i ? f(g) : g)) } });
const edit = (m: MatchState, f: (c: CrowdState) => CrowdState): MatchState => ({ ...m, duel: { ...m.duel, crowd: f(m.duel.crowd!) } });

/** The cage's guard Warband killed where it stands (or, with `out`, all moved there first: a chase out of the Hall), then one step. */
function wipeGuard(m: MatchState, out?: { x: number; z: number }): MatchState {
  const q = prisonerWarband(planOf(m), m.duel.crowd!);
  expect(q).toBeGreaterThanOrEqual(0);
  const them = m.duel.crowd!.squad.flatMap((s, i) => (s === q ? [i] : []));
  m = edit(m, (c) => ({
    ...c,
    x: out ? c.x.map((x, i) => (them.includes(i) ? out.x : x)) : c.x,
    z: out ? c.z.map((z, i) => (them.includes(i) ? out.z : z)) : c.z,
    alive: c.alive.map((a, i) => (them.includes(i) ? 0 : a)),
    hp: c.hp.map((h, i) => (them.includes(i) ? 0 : h)),
  }));
  return step(m);
}

/** Player Fighter `i` at `at`, standing on its ground. */
const standAt = (m: MatchState, i: number, at: { x: number; y: number; z: number }): MatchState => withFighter(m, i, (f) => ({ ...f, position: { x: at.x, z: at.z }, y: at.y }));

/**
 * The cage opened (docs/plans/keys.md): its guard wiped (unless it is already), Player `i` stepping onto the Cell Key it dropped (a step), then onto the
 * cage's exit (a step), which spends the Key. The events are the last step's.
 */
function freeCage(m: MatchState, i = 0): MatchState {
  if (!m.delver!.wiped.includes(prisonerWarband(planOf(m), m.duel.crowd!))) m = wipeGuard(m);
  const key = m.delver!.pickups.find((p) => p.kind === 'key' && p.item.name === CELL_KEY && !p.taken);
  expect(key).toBeDefined();
  m = step(standAt(m, i, key!.at));
  expect(holdsKey(m.duel.fighters[i]!, CELL_KEY)).toBe(true);
  return step(standAt(m, i, planOf(m).markers.prisoners![0]!.exit));
}

/** Down the Stairs at once: the fade is over on the next step. */
const descend = (m: MatchState): MatchState => step({ ...m, nextDuelTick: m.tick + 1 });

describe('the Prisoner (prisonerTroop)', () => {
  it("picks a rare Prefab its tier fields, as its Expert Variant, the same for the same Run and Floor, and differs over Runs", () => {
    const { delver } = tuning;
    const troops = floorTroops(delver);
    const seen = new Set<number>();
    for (let seed = 1; seed <= 40; seed++)
      for (const floor of [2, 5, 8]) {
        const k = prisonerTroop(tuning, seed, floor);
        expect(prisonerTroop(tuning, seed, floor)).toBe(k);
        const prefab = troops.plain.findIndex((row) => row.includes(k));
        const variant = troops.plain[prefab]!.indexOf(k);
        expect(fieldedIn(delver.troops[prefab]!, tierOf(delver, floor)), `seed ${seed}, Floor ${floor}`).toBe(true);
        expect(delver.troops[prefab]!.variants[variant]!.difficulty).toBe(PRISONER_DIFFICULTY);
        expect(troops.troops[k]!.boss).toBeUndefined();
        expect(delver.troops[prefab]!.rarity).toBe('rare');
        seen.add(prefab);
      }
    expect(seen.size).toBeGreaterThan(4);
  });

  it("makes a Companion's Fighter of its Troop: Team 0, its Weapon, its Mods but max HP, 100 HP and its Troop's Size", () => {
    const t = arenaTuning(tuning, start().arena);
    for (let seed = 1; seed <= 10; seed++) {
      const k = prisonerTroop(t, seed, 5);
      const troop = floorTroops(t.delver).troops[k]!;
      const f = companionFighter(t, start().arena, k, { position: { x: 0, z: 0 }, y: 0, facing: 1 });
      expect([f.team, f.weapon, f.hp, f.maxHp, f.facing]).toEqual([0, troop.weapon, COMPANION_HP, COMPANION_HP, 1]);
      expect(f.size).toEqual(storedSize(troopSize(troop)));
      // Its Troop's Mods by birth, then what its Weapon gives, as anyone's (docs/plans/ally-inventory.md).
      expect(f.inventory!.born).toEqual({ maxHp: COMPANION_HP, mods: storedMods({ ...troopMods(t, troop), maxHp: 0 }) });
      expect(f.mods ?? NO_MODS).toEqual(storedMods(inventoryMods(t, f.inventory!)));
      expect(companionFighter(t, start().arena, k, { position: { x: 0, z: 0 }, y: 0, facing: 1 }, 40).hp).toBe(40);
    }
  });

  it('makes the Companion of an unarmed Troop one with no Weapon', () => {
    const t = arenaTuning(tuning, start().arena);
    const k = floorTroops(t.delver).troops.findIndex((x) => x.unarmed);
    expect(companionFighter(t, start().arena, k, { position: { x: 0, z: 0 }, y: 0, facing: 1 })).toMatchObject({ sheathed: true, inventory: { weapons: [] } });
  });

  it('faces out of its cage, away from the wall it stands against', () => {
    expect([cageFacing('n'), cageFacing('s'), cageFacing('e'), cageFacing('w')]).toEqual([Math.PI, 0, -Math.PI / 2, Math.PI / 2]);
  });
});

describe('the Companion in a Run (docs/plans/prisoner.md, Stage 3)', { timeout: TIMEOUT }, () => {
  const m0 = start();
  const plan = planOf(m0);
  const pr = plan.markers.prisoners![0]!;
  const hall = plan.halls[pr.hall]!;

  it('keeps its slot out of play and out of the Bubbles until the cage opens', () => {
    expect(slotOf(m0)).toBe(1);
    expect(companionOf(m0).benched).toBe(true);
    expect(m0.delver!.companion).toBeUndefined();
    expect(m0.delver!.cage).toBeUndefined();
    // The Player in the Prisoner Hall among its guards: they are promoted, never into the Companion's slot.
    let m = withFighter(m0, 0, (f) => ({ ...f, position: { x: pr.post.x + 2, z: pr.post.z }, y: hall.y }));
    let promoted = 0;
    for (let k = 0; k < 120; k++) {
      m = step(m);
      expect(companionOf(m).soldier).toBeUndefined();
      promoted = Math.max(promoted, m.duel.fighters.filter((f) => f.soldier).length);
    }
    expect(promoted).toBeGreaterThan(0);
  });

  it('frees the Prisoner once the Cell Key its guard dropped, even out of the Hall, is brought to the cage: the Companion at the cage exit, once', () => {
    // Its guards chased the party into the Passage and all fell there.
    const door = (['n', 'e', 's', 'w'] as const).find((d) => hall.doors[d] !== undefined)!;
    const out = door === 'n' ? { x: hall.cx, z: hall.rect.z1 + 3 } : door === 's' ? { x: hall.cx, z: hall.rect.z0 - 3 } : door === 'e' ? { x: hall.rect.x1 + 3, z: hall.cz } : { x: hall.rect.x0 - 3, z: hall.cz };
    const wiped = wipeGuard(m0, out);
    // The wipe frees no one: it drops the Cell Key near where its last Soldier fell.
    expect(wiped.events.some((e) => e.type === 'PrisonerFreed' || e.type === 'PrisonerKept')).toBe(false);
    expect(wiped.delver!.cage).toBeUndefined();
    const key = wiped.delver!.pickups.find((p) => p.kind === 'key');
    expect(key).toMatchObject({ owner: null, item: { name: CELL_KEY, grade: 1 }, taken: false, warband: prisonerWarband(plan, wiped.duel.crowd!) });
    expect(Math.hypot(key!.at.x - out.x, key!.at.z - out.z)).toBeLessThan(4);
    // A few steps with nobody on it: still shut.
    let shut = wiped;
    for (let k = 0; k < 5; k++) shut = step(shut);
    expect(shut.delver!.cage).toBeUndefined();
    const m = freeCage(wiped);
    expect(m.events).toContainEqual(expect.objectContaining({ type: 'KeyUsed', fighter: 0, key: CELL_KEY }));
    expect(holdsKey(m.duel.fighters[0]!, CELL_KEY)).toBe(false);
    const troop = prisonerTroop(tuning, SEED, 2);
    expect(m.events).toContainEqual({ type: 'PrisonerFreed', fighter: 1, troop, at: { x: pr.exit.x, y: pr.exit.y, z: pr.exit.z } });
    expect(m.delver!.companion).toEqual({ troop });
    expect(m.duel.delver!.companion).toBe(m.delver!.companion);
    expect(m.delver!.cage).toBe('Opened');
    const f = companionOf(m);
    expect([f.team, f.hp, f.maxHp, f.benched]).toEqual([0, COMPANION_HP, COMPANION_HP, undefined]);
    expect(Math.hypot(f.position.x - pr.exit.x, f.position.z - pr.exit.z)).toBeLessThan(0.01);
    expect(f.facing).toBe(cageFacing(pr.wall));
    // Once: the Ticks after it free no one again.
    let n = m;
    for (let k = 0; k < 30; k++) {
      n = step(n);
      expect(n.events.filter((e) => e.type === 'PrisonerFreed' || e.type === 'PrisonerKept')).toEqual([]);
    }
    expect(n.delver!.companion).toEqual({ troop });
  });

  it('comes down the Stairs with the party, its HP carried, at a spawn the party leaves free', () => {
    let m = withFighter(freeCage(m0), 1, (f) => ({ ...f, hp: 60 }));
    m = descend(m);
    expect(m.delver!.floor).toBe(3);
    expect(m.delver!.companion).toEqual({ troop: prisonerTroop(tuning, SEED, 2) });
    expect(m.delver!.cage).toBeUndefined();
    const f = companionOf(m);
    expect([f.team, f.hp, f.maxHp]).toEqual([0, 60, COMPANION_HP]);
    const spawn = planOf(m).markers.spawns[1]!;
    expect([f.position.x, f.position.z]).toEqual([spawn.x, spawn.z]);
  });

  it('is gone for the Run once it falls: cleared, not revived by the Stairs, its slot out of play on the next Floor', () => {
    let m = freeCage(m0);
    m = step(withFighter(m, 1, fell));
    expect(m.delver!.companion).toBeUndefined();
    expect(m.duel.delver!.companion).toBeUndefined();
    m = descend(m);
    expect(m.delver!.floor).toBe(3);
    expect(m.delver!.companion).toBeUndefined();
    expect(companionOf(m).benched).toBe(true);
    expect(m.events.filter((e) => e.type === 'Revived')).toEqual([]);
  });

  it('heals at a fire once, as a Player does, and is not revived by it (the fallen Player is)', () => {
    const fire = plan.markers.fires[0]!;
    const atFire = (f: FighterState, dx: number): FighterState => ({ ...f, position: { x: fire.x + dx, z: fire.z }, y: fire.y });
    let m = freeCage(m0);
    m = withFighter(withFighter(m, 1, (f) => ({ ...atFire(f, 0.5), hp: 30 })), 0, (f) => atFire(f, -0.5));
    m = step(m);
    const heal = Math.min(COMPANION_HP, 30 + tuning.dungeon.restHeal * COMPANION_HP) - 30;
    expect(heal).toBeGreaterThan(0);
    expect(m.events).toContainEqual({ type: 'Rested', fighter: 1, healed: heal });
    expect(companionOf(m).hp).toBe(30 + heal);
    expect(m.delver!.restUsed[0]!.healed).toEqual([0, 1]);
    m = step(m);
    expect(m.events.filter((e) => e.type === 'Rested')).toEqual([]);
    // Another Run: the Companion and the Player both fallen, a second Player arrives: only the Player is brought back.
    let two = freeCage(start(2));
    const slot = slotOf(two);
    expect(slot).toBe(2);
    two = withFighter(withFighter(withFighter(two, 0, fell), slot, (f) => fell(atFire(f, 0.5))), 1, (f) => atFire(f, -0.5));
    two = step(two);
    expect(two.delver!.companion).toBeUndefined();
    expect(two.events.filter((e) => e.type === 'Revived').map((e) => (e as { fighter: number }).fighter)).toEqual([0]);
    expect(two.duel.fighters[slot]!.death).toBeDefined();
  });

  it('keeps the cage shut while a Companion lives: one item per present Player at the exit instead, once', () => {
    let m = descend(descend(freeCage(start(2))));
    expect(m.delver!.floor).toBe(4);
    const plan4 = planOf(m);
    const pr4 = plan4.markers.prisoners![0]!;
    const before = m.delver!.pickups.length;
    const companion = m.delver!.companion;
    expect(companion).toBeDefined();
    m = freeCage(m);
    const kept = m.events.find((e) => e.type === 'PrisonerKept');
    expect(kept).toEqual({ type: 'PrisonerKept', items: 2, at: { x: pr4.exit.x, y: pr4.exit.y, z: pr4.exit.z } });
    expect(m.events.some((e) => e.type === 'PrisonerFreed')).toBe(false);
    expect(m.delver!.cage).toBe('Kept');
    expect(m.delver!.companion).toBe(companion);
    const drops = m.delver!.pickups.slice(before).filter((p) => Math.hypot(p.at.x - pr4.exit.x, p.at.z - pr4.exit.z) < 1);
    expect(drops.map((p) => p.owner)).toEqual([0, 1]);
    // ...and not again.
    m = step(m);
    expect(m.events.some((e) => e.type === 'PrisonerKept')).toBe(false);
  });

  it('is freed anew by a later cage after the Companion fell', () => {
    let m = freeCage(m0);
    m = descend(descend(step(withFighter(m, 1, fell))));
    expect(m.delver!.floor).toBe(4);
    m = freeCage(m);
    const troop = prisonerTroop(tuning, SEED, 4);
    expect(m.events).toContainEqual(expect.objectContaining({ type: 'PrisonerFreed', fighter: 1, troop }));
    expect(m.delver!.companion).toEqual({ troop });
    expect(companionOf(m).hp).toBe(COMPANION_HP);
  });

  it("earns the party XP with its kills, and counts at the Stairs", () => {
    const m = freeCage(m0);
    const crowd = { squad: [0], warbands: { rank: [0] } } as unknown as CrowdState;
    const enemy: FighterState = { ...m.duel.fighters[3]!, team: 1, benched: undefined, soldier: { index: 0, since: 0, role: 'Attack' } };
    const before = m.duel.fighters.map((f, i) => (i === 3 ? enemy : f));
    const p = { x: 0, y: 0, z: 0 };
    const events = [{ type: 'Hit', attacker: 1, defender: 3, direction: 'Left', zone: 'torso', point: p, bladeSpeed: 1, head: true, heavy: false, damage: 1 } as const, { type: 'Death', fighter: 3, cause: 'Hit' } as const];
    const gains = killXp(tuning, m.config, { floor: 2, events, before, after: before, crowd, boss: -1, traitors: undefined });
    expect(gains.map((g) => g.amount)).toEqual([tuning.upgrades.xp.kill.Plain * tuning.upgrades.xp.tier[0]!]);
    expect(stairsCounters(m.config, m.duel.fighters, m.delver!.away)).toContain(1);
  });

  it('has a Bubble of its own once the whole party is down, so the enemies on it promote (a chase at the Stairs it can fight)', () => {
    const freed = freeCage(m0);
    // A living Soldier of another Warband brought beside the Companion, on the guard's Walk Surface.
    const crowd = freed.duel.crowd!;
    const q = prisonerWarband(planOf(freed), crowd);
    const guard = crowd.squad.indexOf(q);
    const s = crowd.alive.findIndex((a, i) => a === 1 && crowd.team[i] === 1 && crowd.squad[i] !== q && crowd.slot[i]! < 0);
    expect(s).toBeGreaterThanOrEqual(0);
    const c = companionOf(freed);
    const near = edit(freed, (cr) => ({
      ...cr,
      x: cr.x.map((x, i) => (i === s ? c.position.x + 1.5 : x)),
      z: cr.z.map((z, i) => (i === s ? c.position.z : z)),
      surface: cr.surface.map((u, i) => (i === s ? cr.surface[guard]! : u)),
    }));
    const promotedAfter = (m: MatchState) => {
      for (let k = 0; k < 10; k++) m = step(m);
      return m.duel.fighters.some((f) => f.soldier?.index === s);
    };
    // The Player standing far off: its Bubble alone, and the Soldier by the Companion stays in the Crowd.
    const far = planOf(freed).markers.spawns[0]!;
    expect(promotedAfter(withFighter(near, 0, (f) => ({ ...f, position: { x: far.x, z: far.z }, y: far.y })))).toBe(false);
    // The Player down: the Companion's Bubble promotes it.
    expect(promotedAfter(withFighter(near, 0, fell))).toBe(true);
  });

  it('is deterministic: the same Run hashes the same, a snapshot taken before the cage opens re-simulates it, and an AI Takeover leaves it be', () => {
    const play = (m: MatchState, ticks: number) => {
      for (let k = 0; k < ticks; k++) m = step(m);
      return m;
    };
    const a = play(freeCage(play(m0, 10)), 60);
    const b = play(freeCage(play(start(), 10)), 60);
    expect(hashValue(a)).toBe(hashValue(b));
    const saved = snapshot(play(m0, 10));
    expect(hashValue(play(freeCage(restore(saved)), 60))).toBe(hashValue(a));
    // The Player leaves: the Companion stays, and the Run goes on hashing alike.
    const away = play(takeOverFighter(a, 0), 30);
    expect(away.delver!.companion).toEqual(a.delver!.companion);
    expect(hashValue(away)).toBe(hashValue(play(takeOverFighter(b, 0), 30)));
  });
});

