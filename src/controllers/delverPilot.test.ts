import { describe, expect, it } from 'vitest';
import { loadTuningData, type TuningData } from '../tuning';
import { gradeOneItem, IDLE_INTENT, inStairs, secondsToTicks, type Inventory, type MatchState, type Pickup } from '../sim';
import { floorOf } from '../sim/delver';
import type { Controller } from './controller';
import { runMatch } from './controller';
import { createAiController } from './ai';
import { createDelverPilot } from './delverPilot';
import type { Lineup } from './lineup';
import { gauntlet, gauntletControllers, partyLineup } from './testFixtures';
import { flatFloors, flatRooms } from '../sim/delver/flat.testdata';

const base = flatFloors(flatRooms(loadTuningData()));
/** A short Run: one tier of three Floors, with Warbands (the Tuning Data's own). */
const warbanded: TuningData = { ...base, delver: { ...base.delver, tiers: 1, floorsPerTier: 3 } };
/** The same on an empty Floor (`postFill` and `patrolFill` 0: still a Crowd, of no Soldiers), for the cases that need no enemy. */
const tuning: TuningData = { ...base, delver: { ...base.delver, tiers: 1, floorsPerTier: 3, postFill: 0, patrolFill: 0 } };
/** `tuning` with no Treasure Hall. */
const noTreasure: TuningData = { ...tuning, delver: { ...tuning.delver, floor: { ...tuning.delver.floor, treasures: 0 } } };
const ARENA = 'gen:greybox:4242';

const LINEUP: Lineup = partyLineup([]);

/** A solo Delver Run: the Player (Fighter 0), then the four Team 1 slots. */
const start = (): MatchState => gauntlet(tuning, ARENA, LINEUP);
const controllers = (pilot: Controller): Controller[] => gauntletControllers(tuning, LINEUP, pilot);

describe('the Delver pilot', { timeout: 60_000 }, () => {
  it('visits the nearest fire first, then each other fire, then the Stairs, and the Run descends', () => {
    // Stage 4: pedestals lie from the Floor's start and the pilot now collects them first, so this fire-order case runs on a Floor with no Treasure Hall;
    // and (docs/plans/delver.md, "Dead ends") with its caches taken away, so nothing lies at the start.
    const laid = gauntlet(noTreasure, ARENA, LINEUP);
    const m0: MatchState = { ...laid, delver: { ...laid.delver!, pickups: [] }, duel: { ...laid.duel, delver: { ...laid.duel.delver!, pickups: [] } } };
    const { fires, stairs } = floorOf(noTreasure, m0.arena)!.plan.markers;
    const spawn = m0.duel.fighters[0]!.position;
    const dist = (p: { x: number; z: number }, q: { x: number; z: number }): number => Math.hypot(p.x - q.x, p.z - q.z);
    const nearest = fires.map((f, k) => ({ k, d: dist(f, spawn) })).sort((a, b) => a.d - b.d || a.k - b.k)[0]!.k;

    const run = runMatch(noTreasure, m0, gauntletControllers(noTreasure, LINEUP, createDelverPilot(noTreasure)), secondsToTicks(180));
    const order: number[] = [];
    let stairsAt = -1;
    for (const m of run.matches) {
      m.delver!.restUsed.forEach((u, k) => {
        if (u.healed.includes(0) && !order.includes(k)) order.push(k);
      });
      if (stairsAt < 0 && m.events.some((e) => e.type === 'StairsTaken')) stairsAt = m.tick;
    }
    expect(fires.length).toBeGreaterThan(1);
    expect(order[0]).toBe(nearest);
    expect([...order].sort()).toEqual(fires.map((_, k) => k));
    expect(stairsAt).toBeGreaterThan(0);
    const taken = run.matches.find((m) => m.tick === stairsAt)!;
    expect(inStairs(floorOf(noTreasure, taken.arena)!.plan, taken.duel.fighters[0]!)).toBe(true);
    expect(stairs.zone.x1).toBeGreaterThan(stairs.zone.x0);
    expect(run.final.delver!.floor).toBe(2);
  });

  it('round-trips its memory through save and load', () => {
    const pilot = createDelverPilot(tuning);
    const cs = controllers(pilot);
    const run = runMatch(tuning, start(), cs, secondsToTicks(30));
    const saved = structuredClone(pilot.save!());
    const fresh = createDelverPilot(tuning);
    fresh.load!(saved);
    expect(fresh.save!()).toEqual(saved);
    expect(fresh.intent(run.final.duel, 0)).toEqual(pilot.intent(run.final.duel, 0));
  });

  it('stands while the Run is Descending, and when its Fighter has fallen', () => {
    const m = start();
    const pilot = createDelverPilot(tuning);
    expect(pilot.intent(m.duel, 0)).not.toEqual(IDLE_INTENT);
    expect(pilot.intent({ ...m.duel, delver: { floor: 1, phase: 'Descending', pickups: [] } }, 0)).toEqual(IDLE_INTENT);
    const fallen = { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === 0 ? { ...f, hp: 0, death: { tick: 0, cause: 'Fall' as const, blow: null } } : f)) };
    expect(pilot.intent(fallen, 0)).toEqual(IDLE_INTENT);
  });

  it('fights a promoted enemy within promote with its AI, and walks its route again once none is near', () => {
    const m = gauntlet(warbanded, ARENA, LINEUP);
    const at = m.duel.fighters[0]!;
    const withEnemy = (dx: number, y = 0) => ({ ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === 3 ? { ...f, benched: undefined, hp: f.maxHp, position: { x: at.position.x + dx, z: at.position.z }, y: at.y + y, soldier: { index: 0, since: 0, role: 'Attack' as const } } : f)) });
    const { promote } = warbanded.battle.bubble;
    const route = createDelverPilot(warbanded).intent(m.duel, 0);
    const own = createAiController(warbanded, 'Hard');
    const near = withEnemy(promote - 1);
    expect(createDelverPilot(warbanded).intent(near, 0)).toEqual(own.intent(near, 0));
    expect(createDelverPilot(warbanded).intent(near, 0)).not.toEqual(route);
    expect(createDelverPilot(warbanded).intent(withEnemy(promote + 2), 0)).toEqual(route);
    expect(createDelverPilot(warbanded).intent(withEnemy(promote - 1, warbanded.battle.levels.height + 1), 0)).toEqual(route);
  });

  it('its route done, goes to a chase that keeps the Stairs shut rather than wait in the zone', () => {
    const m = gauntlet(warbanded, ARENA, LINEUP);
    const { markers } = floorOf(warbanded, m.arena)!.plan;
    const at = m.duel.fighters[0]!;
    const { promote } = warbanded.battle.bubble;
    // Every fire reached and nothing to pick up, so its route is the Stairs; a promoted enemy beyond promote, due north of it.
    const routeDone = () => {
      const pilot = createDelverPilot(warbanded);
      pilot.load!({ floor: m.delver!.floor, reached: markers.fires.map((_, k) => k), ai: createAiController(warbanded, 'Hard').save() });
      return pilot;
    };
    const crowd = m.duel.crowd!;
    const q = crowd.squad[0]!;
    // (No pickups: its loot rule comes before its route.)
    const duel = (chase: boolean) => ({
      ...m.duel,
      delver: { ...m.duel.delver!, pickups: [] },
      crowd: chase ? { ...crowd, warbands: { ...crowd.warbands!, mode: crowd.warbands!.mode.map((mode, r) => (r === q ? 2 : mode)) } } : crowd,
      fighters: m.duel.fighters.map((f, i) => (i === 3 ? { ...f, benched: undefined, hp: f.maxHp, position: { x: at.position.x, z: at.position.z + promote + 5 }, y: at.y, soldier: { index: 0, since: 0, role: 'Attack' as const } } : f)),
    });
    const stairs = routeDone().intent(duel(false), 0);
    const join = routeDone().intent(duel(true), 0);
    expect(join).not.toEqual(stairs);
    // It heads for the enemy (north), not where the Stairs lie.
    expect(join.move.z).toBeGreaterThan(0.5);
  });

  it('marks a fire reached while it fights a promoted enemy near it', () => {
    const m = gauntlet(warbanded, ARENA, LINEUP);
    const fire = floorOf(warbanded, m.arena)!.plan.markers.fires[0]!;
    const at = m.duel.fighters[0]!;
    // Standing on the first fire with a promoted enemy beside it: the pilot fights, and the fire counts.
    const duel = {
      ...m.duel,
      fighters: m.duel.fighters.map((f, i) =>
        i === 0
          ? { ...f, position: { x: fire.x, z: fire.z } }
          : i === 3
            ? { ...f, benched: undefined, hp: f.maxHp, position: { x: fire.x + 1, z: fire.z }, y: at.y, soldier: { index: 0, since: 0, role: 'Attack' as const } }
            : f,
      ),
    };
    const pilot = createDelverPilot(warbanded);
    pilot.intent(duel, 0);
    expect((pilot.save!() as { reached: number[] }).reached).toContain(0);
  });

  describe('loot', () => {
    const m = start();
    const self = m.duel.fighters[0]!;
    const withPickups = (pickups: readonly Pickup[], held?: Inventory) => ({
      ...m.duel,
      delver: { ...m.duel.delver!, pickups },
      fighters: m.duel.fighters.map((f, i) => (i === 0 && held ? { ...f, inventory: held } : f)),
    });
    const lying = (id: number, owner: number | null, dx: number, kind: 'weapon' | 'relic' = 'relic'): Pickup => ({
      id,
      owner,
      kind,
      item: gradeOneItem(kind === 'relic' ? base.relics[0]!.name : 'Halberd'),
      at: { x: self.position.x + dx, y: 0, z: self.position.z + 6 },
      taken: false,
    });
    const route = createDelverPilot(tuning).intent(withPickups([]), 0);

    it('walks to its own visible pickup, stopping 0.2 m short, before its fires', () => {
      const p = lying(0, 0, 0);
      const intent = createDelverPilot(tuning).intent(withPickups([p]), 0);
      expect(intent).toEqual(createAiController(tuning, 'Hard').walkTo(m.duel, 0, p.at, 0.2));
      expect(intent).not.toEqual(route);
    });

    it('takes a shared pickup, the nearest first, the lower id on a tie, and not one already taken', () => {
      const near = lying(1, null, 0);
      const far = lying(0, 0, 0);
      const farther = { ...far, at: { ...far.at, z: far.at.z + 3 } };
      const pilot = () => createDelverPilot(tuning);
      expect(pilot().intent(withPickups([farther, near]), 0)).toEqual(createAiController(tuning, 'Hard').walkTo(m.duel, 0, near.at, 0.2));
      expect(pilot().intent(withPickups([far, near]), 0)).toEqual(createAiController(tuning, 'Hard').walkTo(m.duel, 0, far.at, 0.2));
      expect(pilot().intent(withPickups([{ ...near, taken: true }]), 0)).toEqual(route);
    });

    // Two about as far off, whose ways led opposite ways, had it turn on the spot for ever (the Companion's Run `gen:greybox:17`, Floor 2, 2026-12-29).
    it('keeps to the pickup it chose though another comes nearer, until that is gone or a fight takes it elsewhere', () => {
      const [a, b] = [{ ...lying(0, 0, 0), at: { x: self.position.x, y: self.y, z: self.position.z + 6 } }, { ...lying(1, null, 0), at: { x: self.position.x, y: self.y, z: self.position.z - 6.1 } }];
      // A step toward b, so that b is the nearer now.
      const nudged = (d: ReturnType<typeof withPickups>) => ({ ...d, fighters: d.fighters.map((f, i) => (i === 0 ? { ...f, position: { x: f.position.x, z: f.position.z - 0.5 } } : f)) });
      const going = (pilot: Controller) => (pilot.save!() as { loot: number }).loot;
      const pilot = createDelverPilot(tuning);
      const first = pilot.intent(withPickups([a, b]), 0);
      expect(going(pilot)).toBe(0);
      expect(pilot.intent(nudged(withPickups([a, b])), 0).move.z * first.move.z).toBeGreaterThan(0);
      expect(going(pilot)).toBe(0);
      const saved = structuredClone(pilot.save!());
      pilot.intent(nudged(withPickups([{ ...a, taken: true }, b])), 0);
      expect(going(pilot)).toBe(1);
      // Its choice is in its memory, so a Rollback gives the same Intents.
      pilot.load!(saved);
      expect(going(pilot)).toBe(0);
      const near = nudged(withPickups([a, b]));
      pilot.intent({ ...near, fighters: near.fighters.map((f, i) => (i === 3 ? { ...f, benched: undefined, hp: f.maxHp, position: { x: self.position.x + 3, z: self.position.z }, y: self.y } : f)) }, 0);
      expect(going(pilot)).toBe(-1);
      pilot.intent(near, 0);
      expect(going(pilot)).toBe(1);
    });

    it('ignores another Player\'s pickup and one it has no room for', () => {
      expect(createDelverPilot(tuning).intent(withPickups([lying(0, 1, 0)]), 0)).toEqual(route);
      const { weapons, bag } = tuning.dungeon.inventory;
      const full: Inventory = { ...self.inventory!, weapons: Array.from({ length: weapons }, () => gradeOneItem('Halberd')), bag: Array.from({ length: bag }, () => gradeOneItem('Halberd')) };
      expect(createDelverPilot(tuning).intent(withPickups([lying(0, 0, 0, 'weapon')], full), 0)).toEqual(route);
      // The same pickup with room is walked to, and a Relic it has a Relic slot for despite the full Weapons and bag.
      expect(createDelverPilot(tuning).intent(withPickups([lying(0, 0, 0, 'weapon')]), 0)).not.toEqual(route);
      expect(createDelverPilot(tuning).intent(withPickups([lying(0, 0, 0, 'relic')], full), 0)).not.toEqual(route);
    });
  });
});
