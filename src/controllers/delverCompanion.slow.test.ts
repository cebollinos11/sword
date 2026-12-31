import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { CELL_KEY, gradeOneItem, companionSlot, IDLE_INTENT, inDuel, runSeed, secondsToTicks, type FighterState, type MatchEvent, type MatchState } from '../sim';
import { killerOf } from '../sim/events';
import { delverFloor, floorOf, onlyPrisoner, prisonerWarband } from '../sim/delver';
import { rarePits } from '../sim/delver/flat.testdata';
import { controllerIntents } from './controller';
import { createDelverPilot } from './delverPilot';
import { gauntlet, gauntletControllers, immortalStep, partyLineup } from './testFixtures';

/**
 * The Companion in a whole autopilot Run (docs/plans/prisoner.md, Stage 4): the Player on the Delver pilot with one Hard ally, every Floor rolled
 * for a Prisoner Hall (`onlyPrisoner`), on a Run seed whose Floor 2 has one (`CAGE_SEED`). The pilot never walks to a side Hall, so on Floor 2's first Tick the
 * cage is opened by hand (the Player at its exit with a Cell Key for one Tick, then back where it stood: docs/plans/keys.md) and its guard Warband wiped: the cage opens far from the party, and the Companion's Ally AI must walk to it, follow it to every Stairs
 * and fight beside it down to Floor 9. No blow kills the living party (`immortalStep`) so the Run reaches the end on the shipped Tuning; lava still
 * can, so where the Player fell the Companion is measured at the Stairs to the party Fighter it came down with; where the Companion itself fell in
 * lava (a fair death: an enemy Kicks toward it on purpose), it is followed only up to that Floor. Prints each Floor's numbers.
 */
/** With the lava of before (`rarePits`): the Run seed was picked on those Floors, and on others the party may end in lava. */
const tuning = onlyPrisoner(rarePits(loadTuningData()));
const LINEUP = partyLineup(['Hard']);
/** The Run's budget: 60 minutes of play. */
const RUN_TICKS = secondsToTicks(60 * 60);
/** How near (m, flat) the Companion must have come to the Player after the cage frees it, and how soon (s). */
const JOINED = 4;
const JOIN_SECONDS = 90;

/**
 * Which Run seed with a cage on Floor 2 the test plays (0: the first). A whole Run is one long fixed path, so a change to the Simulation sends it
 * elsewhere; a fair lava death of the Player no longer ends it (the Companion is then measured to the nearest living party Fighter).
 */
const CAGE_SEED = 3;

/** The `CAGE_SEED`-th Run seed name (`gen:greybox:<n>`) whose Floor 2 has a Prisoner Hall under `tuning`. */
function seedWithCage(): string {
  let skip = CAGE_SEED;
  for (let n = 1; ; n++) {
    const name = `gen:greybox:${n}`;
    if (delverFloor(tuning, runSeed(name), 2).plan.markers.prisoners?.length && skip-- === 0) return name;
  }
}

/** `m` with Floor 2's cage guard Warband wiped (each of its Soldiers dead): the cage open already, it drops no Cell Key. */
function wipeCageGuard(m: MatchState): MatchState {
  const crowd = m.duel.crowd!;
  const q = prisonerWarband(floorOf(tuning, m.duel.arena)!.plan, crowd);
  expect(q).toBeGreaterThanOrEqual(0);
  const guard = (i: number) => crowd.squad[i] === q;
  return { ...m, duel: { ...m.duel, crowd: { ...crowd, alive: crowd.alive.map((a, i) => (guard(i) ? 0 : a)), hp: crowd.hp.map((h, i) => (guard(i) ? 0 : h)) } } };
}

/** `m` stepped once with Player 0 at Floor 2's cage exit holding a Cell Key, which opens the cage; then Player 0 put back where it stood. */
function openCageByHand(m: MatchState): MatchState {
  const pr = floorOf(tuning, m.duel.arena)!.plan.markers.prisoners![0]!;
  const was = m.duel.fighters[0]!;
  const bag = [...was.inventory!.bag];
  const free = bag.indexOf(null);
  bag[free < 0 ? bag.length : free] = gradeOneItem(CELL_KEY);
  const at = (f: FighterState, k: number): FighterState => (k === 0 ? { ...f, position: { x: pr.exit.x, z: pr.exit.z }, y: pr.exit.y, inventory: { ...f.inventory!, bag } } : f);
  const opened = immortalStep({ ...m, duel: { ...m.duel, fighters: m.duel.fighters.map(at) } }, m.duel.fighters.map(() => IDLE_INTENT), tuning);
  expect(opened.delver!.cage).toBe('Opened');
  return { ...opened, duel: { ...opened.duel, fighters: opened.duel.fighters.map((f, k) => (k === 0 ? { ...f, position: was.position, y: was.y } : f)) } };
}

interface FloorNumbers {
  floor: number;
  ticks: number;
  /** The Companion's Hits on Team 1 this Floor, and its kills. */
  hits: number;
  kills: number;
  /**
   * The Companion's distance (m, flat) when the Stairs were taken from the Player, or from the nearest living party Fighter if the Player had fallen
   * (null: no Companion, or the Run ended).
   */
  atStairs: number | null;
  /** The Player had fallen (in lava: no blow kills it) when the Stairs were taken. */
  playerFell: boolean;
  /** The Companion fell in lava on this Floor. */
  companionFell: boolean;
}

describe('the Companion over a whole Run (Stage 4)', () => {
  it('is freed on Floor 2, joins the party, fights and follows it down to the last Floor', () => {
    const arena = seedWithCage();
    let m = gauntlet(tuning, arena, LINEUP);
    const controllers = gauntletControllers(tuning, LINEUP, createDelverPilot(tuning));
    const slot = companionSlot(m.config);
    const floors: FloorNumbers[] = [{ floor: m.delver!.floor, ticks: 0, hits: 0, kills: 0, atStairs: null, playerFell: false, companionFell: false }];
    let freedAt = -1;
    let joinedAt = -1;
    let wiped = false;
    const events: MatchEvent[] = [];
    for (let t = 0; t < RUN_TICKS && m.status.status !== 'Over'; t++) {
      if (!wiped && m.delver!.floor === 2 && m.delver!.phase === 'Exploring') {
        m = openCageByHand(m);
        if (m.events.some((e) => e.type === 'PrisonerFreed')) freedAt = m.tick;
        m = wipeCageGuard(m);
        wiped = true;
      }
      const next = immortalStep(m, controllerIntents(m.duel, controllers), tuning);
      const floor = floors[floors.length - 1]!;
      floor.ticks++;
      for (const e of next.duel.events) {
        if (e.type === 'Death' && e.fighter === slot && e.cause === 'Lava') floor.companionFell = true;
        if (e.type === 'Hit' && e.attacker === slot && next.duel.fighters[e.defender]?.team === 1) floor.hits++;
        if (e.type === 'Death' && next.duel.fighters[e.fighter]?.team === 1 && killerOf(next.duel.events, e.fighter) === slot) floor.kills++;
      }
      for (const e of next.events as readonly MatchEvent[]) {
        events.push(e);
        if (e.type === 'PrisonerFreed') freedAt = next.tick;
        if (e.type === 'StairsTaken' || e.type === 'RunEnd') {
          const c = next.duel.fighters[slot]!;
          const standing = (f: FighterState) => f.team === 0 && f.death === undefined && inDuel(f);
          const player = next.duel.fighters[0]!;
          floor.playerFell = !standing(player);
          const to = (f: FighterState) => Math.hypot(c.position.x - f.position.x, c.position.z - f.position.z);
          const party = next.duel.fighters.filter((f, i) => i !== slot && standing(f));
          floor.atStairs = next.delver?.companion && inDuel(c) && party.length > 0 ? (floor.playerFell ? Math.min(...party.map(to)) : to(player)) : null;
        }
      }
      if (freedAt >= 0 && joinedAt < 0) {
        const c = next.duel.fighters[slot]!;
        const p = next.duel.fighters[0]!;
        if (Math.hypot(c.position.x - p.position.x, c.position.z - p.position.z) <= JOINED) joinedAt = next.tick;
      }
      if (next.delver && next.delver.floor !== m.delver!.floor) floors.push({ floor: next.delver.floor, ticks: 0, hits: 0, kills: 0, atStairs: null, playerFell: false, companionFell: false });
      m = next;
    }
    console.log(`Run seed ${arena}: ${m.status.status === 'Over' ? `over (${m.delver?.floor})` : 'out of time'}; freed at Tick ${freedAt}, joined the Player ${((joinedAt - freedAt) / secondsToTicks(1)).toFixed(1)} s later`);
    for (const f of floors) console.log(`Floor ${f.floor}: ${(f.ticks / secondsToTicks(1)).toFixed(0)} s, Companion hits ${f.hits}, kills ${f.kills}, at the Stairs ${f.atStairs?.toFixed(1) ?? '-'} m from ${f.playerFell ? 'the party (the Player fell)' : 'the Player'}${f.companionFell ? '; the Companion fell in lava' : ''}`);
    console.log(`Cages kept: ${events.filter((e) => e.type === 'PrisonerKept').length}`);

    expect(freedAt).toBeGreaterThan(0);
    expect(joinedAt).toBeGreaterThan(freedAt);
    expect((joinedAt - freedAt) / secondsToTicks(1)).toBeLessThan(JOIN_SECONDS);
    // Down to the last Floor, the Companion with the party at every Stairs from Floor 2 on, up to the Floor where it fell in lava, if it did.
    expect(floors.map((f) => f.floor)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const fell = floors.findIndex((f) => f.companionFell);
    const followed = floors.slice(1, fell < 0 ? -1 : fell);
    for (const f of followed) expect(f.atStairs, `Floor ${f.floor}`).not.toBeNull();
    for (const f of followed) expect(f.atStairs!, `Floor ${f.floor}`).toBeLessThan(8);
    // It fights: it lands Hits on most Floors (5 in 8) of those it was alive on, the one it fell in lava on among them, and kills.
    const along = floors.slice(1, fell < 0 ? undefined : fell + 1);
    expect(along.length, 'the Companion fell too soon to measure it: take another CAGE_SEED').toBeGreaterThanOrEqual(3);
    expect(along.filter((f) => f.hits > 0).length).toBeGreaterThanOrEqual(Math.ceil((along.length * 5) / 8));
    expect(floors.reduce((n, f) => n + f.kills, 0)).toBeGreaterThan(0);
  }, 3_600_000);
});
