import { describe, expect, it } from 'vitest';
import { loadTuningData, type TuningData } from '../tuning';
import { arenaOf, createMatch, groundBelow, IDLE_INTENT, inDuel, runSeed, secondsToTicks, stepMatch, type MatchState } from '../sim';
import { arenaTuning, floorArenaName, floorOf } from '../sim/delver';
import type { DelverHall } from '../sim/delver/plan';
import type { Rect } from '../map/source';
import { createAiController } from './ai';
import { controllerIntents, type Controller } from './controller';
import { gauntletControllers, partyLineup } from './testFixtures';

/**
 * A wary AI (`AiControllerOptions.wary`, the party's on a Delver Floor) keeps a Knockdown's Slide from Lava while it fights; an AI that is not
 * (an enemy's) keeps only a step. On the first shipped Floor (seed order) with a lava pit, an Expert AI party Fighter starts 1 m from the pit's
 * west edge, fighting an idle, unkillable Team 1 Duel Fighter that stands inboard of it, 1.5 m further west.
 */
const base = loadTuningData();
/** No Warbands: the plans, and so the lava, are the shipped ones. */
const tuning: TuningData = { ...base, delver: { ...base.delver, postFill: 0, patrolFill: 0 } };
const LINEUP = partyLineup(['Expert']);
const AI = 1;
/** The first Pool slot, fielded as the enemy. */
const ENEMY = 2;
/** Where the AI starts (m west of the pit's edge), and how much further west the enemy stands. */
const START = 1;
const APART = 1.5;
/** How long it fights (s), and from when (s) its distance to the lava is measured. */
const SECONDS = 6;
const FROM = 2;

const gap = (r: Rect, x: number, z: number): number => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));

/** The first Run seed and Floor whose plan has a pit Hall with floor west of its pit where the two Fighters stand. */
function firstPit(): { run: string; floor: number; hall: DelverHall; pit: Rect } {
  for (let n = 1; n <= 60; n++) {
    const run = `gen:greybox:${n}`;
    for (let floor = 1; floor <= 9; floor++) {
      const arena = floorArenaName(runSeed(run), floor);
      const plan = floorOf(tuning, arena)!.plan;
      const geometry = arenaOf(arenaTuning(tuning, arena), arena);
      for (const hall of plan.halls) {
        if (hall.lava?.kind !== 'pit') continue;
        const pit = hall.lava.rects[0]!;
        const z = (pit.z0 + pit.z1) / 2;
        const solid = [0.5, START, START + APART, START + APART + 1].every((d) => {
          const g = groundBelow(geometry, pit.x0 - d, z, hall.y + 0.5);
          return g !== null && Math.abs(g.y - hall.y) < 0.1;
        });
        if (solid) return { run, floor, hall, pit };
      }
    }
  }
  throw new Error('no pit Hall');
}

/** The AI's nearest to the pit (m) from FROM s on, and whether it fell. */
function fight(wary: boolean): { nearest: number; fell: boolean } {
  const c = firstPit();
  const created = createMatch(tuning, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: c.run, delverStart: c.floor, teams: LINEUP.map((s) => s.team), humans: 1, players: [0] });
  const z = (c.pit.z0 + c.pit.z1) / 2;
  const ai = { x: c.pit.x0 - START, z };
  const enemy = { x: c.pit.x0 - START - APART, z };
  let m: MatchState = {
    ...created,
    duel: {
      ...created.duel,
      fighters: created.duel.fighters.map((f, i) =>
        i === AI
          ? { ...f, position: ai, y: c.hall.y, facing: -Math.PI / 2, hp: 1e6, maxHp: 1e6 }
          : i === ENEMY
            ? { ...f, position: enemy, y: c.hall.y, facing: Math.PI / 2, benched: undefined, hp: 1e6, maxHp: 1e6 }
            : f,
      ),
    },
  };
  const controllers: Controller[] = gauntletControllers(tuning, LINEUP, { intent: () => IDLE_INTENT });
  controllers[AI] = createAiController(tuning, 'Expert', undefined, { wary });
  controllers[ENEMY] = { intent: () => IDLE_INTENT };
  let nearest = Infinity;
  for (let t = 0; t < secondsToTicks(SECONDS); t++) {
    m = stepMatch(m, controllerIntents(m.duel, controllers), tuning);
    const f = m.duel.fighters[AI]!;
    if (!inDuel(f)) return { nearest: 0, fell: true };
    if (t >= secondsToTicks(FROM)) nearest = Math.min(nearest, gap(c.pit, f.position.x, f.position.z));
  }
  return { nearest, fell: false };
}

describe('a wary AI by Lava (the party on a Delver Floor)', () => {
  it("fighting beside a lava pit, a wary AI keeps a Knockdown's Slide from it; one that is not keeps only a step", () => {
    const wary = fight(true);
    const plain = fight(false);
    expect(wary.fell).toBe(false);
    expect(wary.nearest).toBeGreaterThan(1.8);
    // (2.07 m and 1.46 m when written.)
    expect(wary.nearest - plain.nearest).toBeGreaterThan(0.4);
  }, 120_000);
});
