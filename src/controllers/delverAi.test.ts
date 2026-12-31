import { describe, expect, it } from 'vitest';
import { loadTuningData, type TuningData } from '../tuning';
import { holdInventory, startingInventory, IDLE_INTENT, SHEATHED_IDLE_MOTION, type Intent, inDuel, inStairs, secondsToTicks, type FighterState, type MatchState } from '../sim';
import { floorOf } from '../sim/delver';
import { BOSS } from '../sim/warband';
import { createAllyAi, DRAW_DISTANCE, FOLLOW_DISTANCE, SHEATHE_DISTANCE } from './allyAi';
import { stepMatchWith, type Controller } from './controller';
import { lineupAis, type Lineup } from './lineup';
import { flatFloors } from '../sim/delver/flat.testdata';
import { editFighter, gauntlet, gauntletControllers, partyLineup } from './testFixtures';

const base = flatFloors(loadTuningData());
/** A short Run: one tier of three Floors, with Warbands (the Tuning Data's own). */
const warbanded: TuningData = { ...base, delver: { ...base.delver, tiers: 1, floorsPerTier: 3 } };
/** The same on an empty Floor (`postFill` and `patrolFill` 0: still a Crowd, of no Soldiers), for the cases that need no enemy. */
const tuning: TuningData = { ...base, delver: { ...base.delver, tiers: 1, floorsPerTier: 3, postFill: 0, patrolFill: 0 } };
const ARENA = 'gen:greybox:4242';
/** A Player (Fighter 0), two Ally AIs, and the Gauntlet's four Team 1 slots. */
const LINEUP: Lineup = partyLineup(['Hard', 'Hard']);

const start = (): MatchState => gauntlet(tuning, ARENA, LINEUP);
/** The Controllers of the lineup: the Player's slot stands (null becomes a scripted idle). */
const controllers = (): Controller[] => gauntletControllers(tuning, LINEUP, { intent: () => IDLE_INTENT });
const edit = editFighter;
const dist = (a: FighterState, b: FighterState): number => Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z);

describe('the AI on a Delver Run Floor', { timeout: 60_000 }, () => {
  it('an Ally AI follows a Player standing 10 m off to within the follow distance', () => {
    let m = start();
    // 10 m from the ally's spawn, across the Entrance Hall's floor (the Floor is the same every time).
    const from = m.duel.fighters[1]!.position;
    m = edit(m, 0, (f) => ({ ...f, position: { x: from.x, z: from.z + 10 } }));
    expect(dist(m.duel.fighters[0]!, m.duel.fighters[1]!)).toBeCloseTo(10, 5);
    const cs = controllers();
    for (let t = 0; t < secondsToTicks(10); t++) m = stepMatchWith(m, cs, tuning);
    const [player, ally] = [m.duel.fighters[0]!, m.duel.fighters[1]!];
    expect(dist(ally, player)).toBeLessThanOrEqual(FOLLOW_DISTANCE + 1);
  });

  it('an AI with no Weapon left (a Player it took over) walks up to an enemy and Punches it', () => {
    let m = edit(start(), 1, (f) => holdInventory(f, { ...startingInventory(f.weapon), weapons: [] }, tuning));
    const me = m.duel.fighters[1]!;
    const foe = 4;
    m = edit(m, foe, () => ({ ...m.duel.fighters[2]!, team: 1, position: { x: me.position.x, z: me.position.z + 3 } }));
    m = edit(m, 0, (f) => ({ ...f, position: { x: me.position.x - 3, z: me.position.z } }));
    const cs = m.duel.fighters.map((_, i): Controller => (i === 1 ? controllers()[1]! : { intent: () => IDLE_INTENT }));
    let landed = 0;
    for (let t = 0; t < secondsToTicks(8); t++) {
      m = stepMatchWith(m, cs, tuning);
      landed += m.duel.events.filter((e) => e.type === 'PunchLanded' && e.attacker === 1 && e.defender === foe).length;
    }
    expect(landed).toBeGreaterThan(3);
  });

  it('with no Player standing, the allies walk to the Stairs and the Run takes them', () => {
    let m = edit(start(), 0, (f) => ({ ...f, hp: 0, death: { tick: 0, cause: 'Fall', blow: null } }));
    const cs = controllers();
    let taken = false;
    for (let t = 0; t < secondsToTicks(120) && !taken; t++) {
      m = stepMatchWith(m, cs, tuning);
      taken = m.events.some((e) => e.type === 'StairsTaken');
    }
    expect(taken).toBe(true);
    expect(m.delver!.phase).toBe('Descending');
    expect(m.score[0]).toBe(1);
  });

  it('with no Player standing on a Boss Floor, an ally fetches the Exit Key the Boss dropped and carries it into the Stairs zone (docs/plans/keys.md)', () => {
    // A Boss Floor (Floor 1 of two one-Floor tiers), its Boss Warband alone on it, slain at its post.
    const bossed: TuningData = { ...base, delver: { ...base.delver, tiers: 2, floorsPerTier: 1, postFill: 0, patrolFill: 0 } };
    let m = gauntlet(bossed, ARENA, LINEUP);
    const c = m.duel.crowd!;
    const q = c.warbands!.rank.indexOf(BOSS);
    const dead = (a: readonly number[]) => a.map((v, k) => (c.squad[k] === q ? 0 : v));
    m = { ...m, duel: { ...m.duel, crowd: { ...c, alive: dead(c.alive), hp: dead(c.hp) } } };
    m = edit(m, 0, (f) => ({ ...f, hp: 0, death: { tick: 0, cause: 'Fall', blow: null } }));
    const cs = gauntletControllers(bossed, LINEUP, { intent: () => IDLE_INTENT });
    let fetched = -1;
    for (let t = 0; t < secondsToTicks(120) && !m.delver!.unlocked; t++) {
      m = stepMatchWith(m, cs, bossed);
      const took = m.events.find((e) => e.type === 'ItemTaken' && e.kind === 'key');
      if (took && took.type === 'ItemTaken') fetched = took.fighter;
    }
    expect([1, 2]).toContain(fetched);
    expect(m.delver!.unlocked).toBe(true);
    expect(m.events).toContainEqual(expect.objectContaining({ type: 'KeyUsed', fighter: fetched }));
    expect(m.events).toContainEqual({ type: 'Revived', fighter: 0, fire: -1 });
  });

  it('with a Player waiting in the Stairs zone, the allies walk into it and the Run takes them', () => {
    let m = start();
    const { zone, y } = floorOf(tuning, m.arena)!.plan.markers.stairs;
    m = edit(m, 0, (f) => ({ ...f, position: { x: (zone.x0 + zone.x1) / 2, z: (zone.z0 + zone.z1) / 2 }, y }));
    const cs = controllers();
    let taken = false;
    for (let t = 0; t < secondsToTicks(120) && !taken; t++) {
      m = stepMatchWith(m, cs, tuning);
      taken = m.events.some((e) => e.type === 'StairsTaken');
    }
    expect(taken).toBe(true);
    expect(m.delver!.phase).toBe('Descending');
  });

  it('an Ally AI asks for no move while the Run is Descending', () => {
    let m = edit(start(), 0, (f) => ({ ...f, hp: 0, death: { tick: 0, cause: 'Fall', blow: null } }));
    const cs = controllers();
    while (m.delver!.phase !== 'Descending' && m.tick < secondsToTicks(120)) m = stepMatchWith(m, cs, tuning);
    expect(m.delver!.phase).toBe('Descending');
    const plan = floorOf(tuning, m.arena)!.plan;
    expect(inStairs(plan, m.duel.fighters[1]!)).toBe(true);
    for (const i of [1, 2]) expect(cs[i]!.intent(m.duel, i).move).toEqual({ x: 0, z: 0 });
  });

  it('a Delver Gauntlet lineup gives Ally AIs to the party and Pool AIs to the other Pool slots , and they step a Delver Run', () => {
    const ais = lineupAis(tuning, LINEUP, 'Gauntlet', { seed: 7 });
    expect(ais).toHaveLength(tuning.battle.bubble.poolSize);
    expect(ais[0]).toBeNull();
    expect(ais.slice(1).every((c) => c !== null)).toBe(true);
    expect(createAllyAi(tuning, 'Hard', 'Balanced', [0])).toBeDefined();
    let m = start();
    const cs = controllers();
    expect(() => {
      for (let t = 0; t < 120; t++) m = stepMatchWith(m, cs, tuning);
    }).not.toThrow();
    expect(m.duel.fighters.filter(inDuel).length).toBe(3);
  });

  describe('with Warbands about', () => {
    const wstart = (): MatchState => gauntlet(warbanded, ARENA, LINEUP);
    const wcontrollers = (): Controller[] => gauntletControllers(warbanded, LINEUP, { intent: () => IDLE_INTENT });
    /** `m` with a Pool slot bound to a Soldier, a promoted enemy standing `dx` m from Fighter `of` (in play at full HP). */
    const promoted = (m: MatchState, of: number, dx: number): MatchState => {
      const at = m.duel.fighters[of]!;
      return edit(m, 5, (f) => ({ ...f, benched: undefined, hp: f.maxHp, position: { x: at.position.x + dx, z: at.position.z }, y: at.y, soldier: { index: 0, since: 0, role: 'Attack' as const } }));
    };

    it('an Ally AI fights a promoted enemy within promote, and follows again once none is near', () => {
      const m = wstart();
      const cs = wcontrollers();
      const ally = cs[1]!;
      const player = m.duel.fighters[0]!.position;
      // The Player stands 10 m off, so the follow is a walk toward it.
      const apart = edit(m, 0, (f) => ({ ...f, position: { x: f.position.x, z: f.position.z + 10 } }));
      const follow = ally.intent(apart.duel, 1);
      expect(player).toBeDefined();
      expect(follow.move.x !== 0 || follow.move.z !== 0).toBe(true);
      const { promote } = warbanded.battle.bubble;
      const near = promoted(apart, 1, promote - 1);
      const fights = createAllyAi(warbanded, 'Hard', 'Balanced', [0]);
      const theAi = createAllyAi(warbanded, 'Hard', 'Balanced', [0]);
      // Its Intent is its AI's own: the same as an Ally AI of its kind asked of a state with nobody to follow (the follow differs).
      expect(fights.intent(near.duel, 1)).not.toEqual(createAllyAi(warbanded, 'Hard', 'Balanced', [0]).intent(apart.duel, 1));
      expect(theAi.intent(near.duel, 1)).toEqual(fights.intent(near.duel, 1));
      // Out of promote, or on another level, or not a promoted enemy: the follow again (whether it Sheathes for it is the enemy's distance).
      const walk = (i: Intent): Intent => ({ ...i, sheathe: undefined });
      const far = promoted(apart, 1, promote + 2);
      expect(walk(createAllyAi(warbanded, 'Hard', 'Balanced', [0]).intent(far.duel, 1))).toEqual(walk(follow));
      const other = edit(near, 5, (f) => ({ ...f, y: f.y + warbanded.battle.levels.height + 1 }));
      expect(walk(createAllyAi(warbanded, 'Hard', 'Balanced', [0]).intent(other.duel, 1))).toEqual(walk(follow));
      // (An unbound Team 1 Fighter in play is a traitor's, Stage 8a, and is fought: an unbound slot out of play is not.)
      const unbound = edit(near, 5, (f) => ({ ...f, soldier: undefined, benched: true as const }));
      expect(walk(createAllyAi(warbanded, 'Hard', 'Balanced', [0]).intent(unbound.duel, 1))).toEqual(walk(follow));
      const traitor = edit(near, 5, (f) => ({ ...f, soldier: undefined }));
      expect(walk(createAllyAi(warbanded, 'Hard', 'Balanced', [0]).intent(traitor.duel, 1))).not.toEqual(walk(follow));
    });

    it('an Ally AI Sheathes to follow with no enemy near, and Draws once one comes near', () => {
      const m = wstart();
      const ally = (): Controller => createAllyAi(warbanded, 'Hard', 'Balanced', [0]);
      const sheathed = (x: MatchState): MatchState => edit(x, 1, (f) => ({ ...f, sheathed: true, motion: { name: SHEATHED_IDLE_MOTION, tick: 0 } }));
      // The Entrance Hall holds no Warband: drawn, it Sheathes; Sheathed, it stays so.
      expect(ally().intent(m.duel, 1).sheathe).toBe(true);
      expect(ally().intent(sheathed(m).duel, 1).sheathe).toBeFalsy();
      // An enemy between the two distances: neither Sheathes nor Draws, so it does not flicker at the edge.
      const between = promoted(m, 1, (DRAW_DISTANCE + SHEATHE_DISTANCE) / 2);
      expect(ally().intent(between.duel, 1).sheathe).toBeFalsy();
      expect(ally().intent(sheathed(between).duel, 1).sheathe).toBeFalsy();
      // Within the Draw distance: Sheathed, it Draws; drawn, it keeps its Weapon out.
      const close = promoted(m, 1, DRAW_DISTANCE - 1);
      expect(ally().intent(sheathed(close).duel, 1).sheathe).toBe(true);
      expect(ally().intent(close.duel, 1).sheathe).toBeFalsy();
      // Mid-Action it presses nothing: a press only ever starts the Action the state lacks.
      expect(ally().intent(edit(m, 1, (f) => ({ ...f, action: { kind: 'Sheathe' } })).duel, 1).sheathe).toBeFalsy();
    });

    it('an Ally AI following a Player runs Sheathed, keeping up with them', () => {
      let m = wstart();
      const cs = wcontrollers();
      for (let t = 0; t < secondsToTicks(3); t++) m = stepMatchWith(m, cs, warbanded);
      expect(m.duel.fighters[1]!.sheathed).toBe(true);
      expect(m.duel.fighters[2]!.sheathed).toBe(true);
    });
  });
});
