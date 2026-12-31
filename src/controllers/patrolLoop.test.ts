import { expect, it } from 'vitest';
import { loadTuningData, type TuningData } from '../tuning';
import { createMatch, IDLE_INTENT, secondsToTicks } from '../sim';
import { noBigRooms } from '../sim/delver/flat.testdata';
import { arenaTuning, floorArenaName, floorOf } from '../sim/delver/world';
import { battleMapOf } from '../sim/destinations';
import { deadly, surfaceHeight } from '../sim/ground';
import { stepMatchWith } from './controller';
import { gauntletControllers, partyLineup } from './testFixtures';

/**
 * A Floor's destination fields once led through a slanted Wall (`trace`, `sim/levels.ts`: a step ending on the Wall slipped past it), so a patrol
 * circled for ever at the foot of a baffle it could not walk through (docs/plans/doors.md).
 */
it('no join of a Floor\'s field nodes from one Walk Surface onto another goes through a Wall', { timeout: 60_000 }, () => {
  const tuning = loadTuningData();
  let joins = 0;
  const through: string[] = [];
  for (const [seed, floor] of [[1, 1], [2, 1], [4, 5], [6, 7]] as const) {
    const name = floorArenaName(seed, floor);
    floorOf(tuning, name);
    const { battle } = arenaTuning(tuning, name);
    const { fields, field } = battleMapOf(battle, name);
    const { arena } = field;
    const L = fields.levels!;
    const mid = (fields.side - 1) / 2;
    const at = (k: number) => ({ x: ((L.cell[k]! % fields.side) - mid) * fields.cell, z: (Math.floor(L.cell[k]! / fields.side) - mid) * fields.cell });
    for (let k = 0; k < L.cell.length; k++) {
      const a = at(k);
      const y = surfaceHeight(arena, L.surface[k]!, a.x, a.z);
      for (let j = 0; j < 8; j++) {
        const n = L.next[k * 8 + j]!;
        // (A surface may run on under a solid ramp, where nothing walks: only steps from one onto another, off deadly ground, are looked at.)
        if (n < 0 || L.surface[n] === L.surface[k] || deadly(arena.walk[L.surface[k]!]!)) continue;
        const b = at(n);
        // On one flat floor (a slope's or a drop's height on the way is `trace`'s own business).
        if (surfaceHeight(arena, L.surface[n]!, b.x, b.z) !== y) continue;
        joins++;
        for (const w of arena.walls) {
          if (w.bottom >= y + battle.levels.height || w.top <= y + battle.levels.stepUp) continue;
          const [dx, dz, ex, ez] = [b.x - a.x, b.z - a.z, w.b.x - w.a.x, w.b.z - w.a.z];
          const den = dx * ez - dz * ex;
          if (Math.abs(den) < 1e-9) continue;
          const t = ((w.a.x - a.x) * ez - (w.a.z - a.z) * ex) / den;
          const u = ((w.a.x - a.x) * dz - (w.a.z - a.z) * dx) / den;
          if (t > 0.01 && t < 0.99 && u > 0.01 && u < 0.99) through.push(`${name}: (${a.x}, ${a.z}) to (${b.x}, ${b.z}) through ${w.id}`);
        }
      }
    }
  }
  expect(joins).toBeGreaterThan(1_000);
  expect(through).toEqual([]);
});

it('a patrol past a slanted baffle walks its loop round again', { timeout: 120_000 }, () => {
  // The Floor that showed it, from before the big rooms (docs/plans/delver-big-rooms.md).
  const base = noBigRooms(loadTuningData());
  // The Warband soak's Run of one tier (`warbandSoak.slow.test.ts`): Run 2026, Floor 2, Warband 1, with the party left at the Entrance.
  const { tierHp, warbands } = base.delver;
  const tuning: TuningData = { ...base, delver: { ...base.delver, tiers: 1, floorsPerTier: 3, tierHp: tierHp.slice(0, 1), warbands: warbands.slice(0, 1).map(({ boss: _boss, ...tier }) => tier) } };
  const lineup = partyLineup([]);
  let m = createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: 'gen:greybox:2026', teams: lineup.map((s) => s.team), humans: 1, players: [0], delverStart: 2 });
  const controllers = gauntletControllers(tuning, lineup, { intent: () => IDLE_INTENT });
  const legs: number[] = [];
  for (let k = 0; k < secondsToTicks(170) && legs.length < 6; k++) {
    m = stepMatchWith(m, controllers, tuning);
    const leg = m.duel.crowd!.warbands!.leg[1]!;
    if (legs[legs.length - 1] !== leg) legs.push(leg);
  }
  expect(legs).toEqual([1, 2, 3, 0, 1, 2]);
});
