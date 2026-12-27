import { expect, it } from 'vitest';
import { loadTuningData, type TuningData } from '../tuning';
import { IDLE_INTENT, PATROL, secondsToTicks, type MatchState } from '../sim';
import { flatFloors } from '../sim/delver/flat.testdata';
import { stepMatchWith } from './controller';
import { gauntlet, gauntletControllers, partyLineup } from './testFixtures';

/**
 * An unaware patrol keeps walking its loop when every one of its Soldiers is promoted (docs/plans/delver.md, "An unaware Warband walks on while
 * promoted"): its anchor once stood still for want of a Soldier in the Crowd.
 */
const flat = flatFloors(loadTuningData());
/** Warbands that all but cannot see or sense, so the patrol never notices the Player that promotes it. */
const tuning: TuningData = { ...flat, delver: { ...flat.delver, tiers: 1, floorsPerTier: 3, sight: 0.01, sense: 0.001 } };
const LINEUP = partyLineup([]);
const CONTROLLERS = gauntletControllers(tuning, LINEUP, { intent: () => IDLE_INTENT });

/** How far (m) a patrol walks in the two seconds watched, less a little for its turns and its Soldiers' keeping of places. */
const WALKED = 1.5 * tuning.battle.crowd.walkSpeed * tuning.battle.squad.speed * tuning.delver.patrolPace;

/** Floor 1's first patrol of two Soldiers or more, alone on the Floor, five seconds into its walk, the Player just put 7 m behind it. */
function followed(): { m: MatchState; q: number; members: readonly number[] } {
  let m = gauntlet(tuning, 'gen:greybox:4242', LINEUP);
  const c = m.duel.crowd!;
  const q = c.warbands!.patrol.findIndex((p, r) => p >= 0 && c.squad.filter((s) => s === r).length >= 2);
  const members = c.squad.flatMap((s, i) => (s === q ? [i] : []));
  m = { ...m, duel: { ...m.duel, crowd: { ...c, alive: c.alive.map((a, i) => (members.includes(i) ? a : 0)) } } };
  for (let t = 0; t < secondsToTicks(5); t++) m = stepMatchWith(m, CONTROLLERS, tuning);
  const d = m.duel.crowd!;
  const h = d.squads.heading[q]!;
  const at = { x: d.x[members[0]!]! - Math.sin(h) * 7, z: d.z[members[0]!]! - Math.cos(h) * 7 };
  return { m: { ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, k) => (k === 0 ? { ...f, position: at } : f)) } }, q, members };
}

const promoted = (m: MatchState, members: readonly number[]) => m.duel.fighters.filter((f) => f.soldier && members.includes(f.soldier.index));

it('a patrol that has not seen the party walks on with all its Soldiers promoted, and they with it', { timeout: 60_000 }, () => {
  let { m, q, members } = followed();
  for (let t = 0; t < secondsToTicks(1); t++) m = stepMatchWith(m, CONTROLLERS, tuning);
  const before = promoted(m, members);
  expect(before.length).toBe(members.length);
  const from = m.duel.crowd!.squads;
  for (let t = 0; t < secondsToTicks(2); t++) {
    m = stepMatchWith(m, CONTROLLERS, tuning);
    expect(promoted(m, members).length).toBe(members.length);
  }
  const to = m.duel.crowd!.squads;
  expect(m.duel.crowd!.warbands!.mode[q]).toBe(PATROL);
  expect(Math.hypot(to.x[q]! - from.x[q]!, to.z[q]! - from.z[q]!)).toBeGreaterThan(WALKED);
  for (const f of promoted(m, members)) {
    const was = before.find((g) => g.soldier!.index === f.soldier!.index)!;
    expect(Math.hypot(f.position.x - was.position.x, f.position.z - was.position.z)).toBeGreaterThan(WALKED);
  }
});

it('its anchor waits for promoted Soldiers that fall behind', { timeout: 60_000 }, () => {
  let { m, q, members } = followed();
  for (let t = 0; t < secondsToTicks(1); t++) m = stepMatchWith(m, CONTROLLERS, tuning);
  expect(promoted(m, members).length).toBe(members.length);
  // The promoted Soldiers are held where they stand: the anchor walks no farther from them than the lag and one brain step.
  const held = CONTROLLERS.map(() => ({ intent: () => IDLE_INTENT }));
  for (let t = 0; t < secondsToTicks(6); t++) {
    m = stepMatchWith(m, held, tuning);
    const s = m.duel.crowd!.squads;
    const near = Math.min(...promoted(m, members).map((f) => Math.hypot(f.position.x - s.x[q]!, f.position.z - s.z[q]!)));
    expect(near).toBeLessThan(tuning.battle.squad.lag + 2);
  }
  expect(promoted(m, members).length).toBe(members.length);
});
