/** `headKeep`: with a Halberd or a Sledge Hammer an AI keeps the distance its Head lands at through its own swing (docs/plans/ai-behaviour.md). */
import { describe, expect, it } from 'vitest';
import { loadTuningData, parseArena, type AiDifficulty, type TuningData } from '../tuning';
import { createInitialState, duelPlacements, hashValue, type HitEvent, IDLE_INTENT, type Placement, type SimState, step } from '../sim';
import { aiDifficulty, createAiController, runControllers, scriptedController } from './index';
import { immortal } from './testFixtures';

const repo = immortal(loadTuningData());
const SHAFTED = ['Halberd', 'Sledge Hammer'];
const expert = (extra: Partial<AiDifficulty> = {}): AiDifficulty => ({ ...aiDifficulty(repo, 'Expert'), specialRate: 0, whirlwindRate: 0, ...extra });
type Hit = HitEvent & { readonly type: 'Hit' };
const hitsOf = (events: readonly { readonly type: string }[], by: (attacker: number) => boolean): Hit[] => events.filter((e): e is Hit => e.type === 'Hit' && by((e as Hit).attacker));

/** The Hits of an Expert with `weapon` on an Expert with an Arming Sword, and the share of them its Head lands. */
function headShare(weapon: string, extra: Partial<AiDifficulty>, seeds = 6): number {
  const all = Array.from({ length: seeds }, (_, k) => k + 1).flatMap((seed) => {
    const ais = [createAiController(repo, expert(extra)), createAiController(repo, expert())];
    return hitsOf(runControllers(repo, createInitialState(repo, seed, duelPlacements(2.5), [weapon, 'Arming Sword']), ais, 1800).events, (a) => a === 0);
  });
  expect(all.length, weapon).toBeGreaterThan(20);
  return all.filter((h) => h.head).length / all.length;
}

describe('AI: keeping the distance its Weapon\'s Head lands at (headKeep)', { timeout: 120_000 }, () => {
  it('an Expert lands most of its Hits with the Head, and without the knob most of a Halberd\'s with the shaft', () => {
    expect(headShare('Halberd', {})).toBeGreaterThan(0.6);
    // (A Thrust lands the Head from near too, drawn back as it is.)
    expect(headShare('Halberd', { headKeep: 0 })).toBeLessThan(0.4);
    // It lands few Hits a Match, so its share takes more of them to settle.
    expect(headShare('Sledge Hammer', {}, 18)).toBeGreaterThan(0.75);
    expect(headShare('Sledge Hammer', { headKeep: 0 }, 18)).toBeLessThan(0.75);
  });

  it('climbs with the tiers, and is off for Easy, Normal and Hard', () => {
    const [beginner, skilled, best] = ['Beginner', 'Skilled', 'Expert'].map((t) => aiDifficulty(repo, t).headKeep!);
    expect(beginner).toBeLessThan(skilled!);
    expect(skilled).toBeLessThan(best!);
    for (const t of ['Easy', 'Normal', 'Hard']) expect(aiDifficulty(repo, t).headKeep, t).toBeUndefined();
  });

  it('changes nothing with a Weapon that has no shaft, nor with the Flail', () => {
    for (const weapon of ['Longsword', 'Quarterstaff', 'Flail']) {
      const last = (headKeep: number) => hashValue(runControllers(repo, createInitialState(repo, 3, duelPlacements(2.5), [weapon, 'Arming Sword']), [createAiController(repo, expert({ headKeep })), createAiController(repo, expert({ headKeep: 0 }))], 900).final);
      expect(last(1), weapon).toBe(last(0));
    }
  });

  it('does not shuffle to and fro: it hardly ever turns about twice in one swing', () => {
    for (const weapon of SHAFTED) {
      let swings = 0;
      let shuffles = 0;
      for (const seed of [1, 2, 3, 4, 5, 6]) {
        const ais = [createAiController(repo, expert()), createAiController(repo, expert())];
        let s = createInitialState(repo, seed, duelPlacements(2.5), [weapon, 'Arming Sword']);
        let way = 0;
        let turns = 0;
        for (let k = 0; k < 1800; k++) {
          const intents = ais.map((ai, i) => ai.intent(s, i));
          const [me, it] = s.fighters;
          const a = me!.action;
          if (a.kind !== 'Attack' || a.phase === 'Recovery') [way, turns] = [0, 0];
          else {
            if (a.phase === 'Wind-up' && me!.motion.tick === 1) swings++;
            const d = { x: it!.position.x - me!.position.x, z: it!.position.z - me!.position.z };
            const along = (intents[0]!.move.x * d.x + intents[0]!.move.z * d.z) / Math.hypot(d.x, d.z);
            const now = along > 0.25 ? 1 : along < -0.25 ? -1 : 0;
            if (now !== 0 && way !== 0 && now !== way && ++turns === 2) shuffles++;
            if (now !== 0) way = now;
          }
          s = step(s, intents, repo);
        }
      }
      expect(swings, weapon).toBeGreaterThan(40);
      expect(shuffles / swings, weapon).toBeLessThan(0.06);
    }
  });
});

describe('AI: stepping back to its Head\'s distance (headKeep) only where there is room', { timeout: 120_000 }, () => {
  /** A floor from z `south` to 12, 10 m wide, with `south` of it Lava, or the Abyss, or a Wall with floor beyond it. */
  const strip = (behind: 'lava' | 'abyss' | 'wall', wide = 5): TuningData => {
    const arena = parseArena(
      {
        name: 'strip',
        walk: [
          { id: 'WALK_floor', points: [[-wide, 0, 0], [wide, 0, 0], [wide, 0, 12], [-wide, 0, 12]] },
          ...(behind === 'lava' ? [{ id: 'WALK_lava', lava: true, points: [[-wide, 0, -8], [wide, 0, -8], [wide, 0, 0], [-wide, 0, 0]] }] : []),
          { id: 'WALK_abyss', abyss: true, points: [[-30, -8, -30], [30, -8, -30], [30, -8, 30], [-30, -8, 30]] },
        ],
        walls:
          behind === 'wall'
            ? [
                { id: 'WALL_s', a: [-wide, 0], b: [wide, 0], bottom: 0, top: 3 },
                { id: 'WALL_w', a: [-wide, 0], b: [-wide, 12], bottom: 0, top: 3 },
                { id: 'WALL_e', a: [wide, 0], b: [wide, 12], bottom: 0, top: 3 },
              ]
            : [],
      },
      'strip',
    );
    return { ...repo, arenas: { ...repo.arenas, strip: arena } };
  };

  /** An Expert at z `z`, facing +z, with an immortal enemy standing still 1 m in front of it: every state, and its Hits. */
  function crowded(tuning: TuningData, weapon: string, z: number, seed: number, extra: readonly Placement[] = []) {
    const placements = [{ position: { x: 0, z }, facing: 0 }, { position: { x: 0, z: z + 1 }, facing: Math.PI }, ...extra];
    const initial = createInitialState(tuning, seed, placements, [weapon, 'Arming Sword'], [0, 1, ...extra.map(() => 0)], 'strip');
    return runControllers(tuning, initial, [createAiController(tuning, expert({ kickRate: 0, throwRate: 0 })), scriptedController([]), ...extra.map(() => scriptedController([]))], 1200);
  }

  it('it never backs off a ledge or into Lava, and still fights there', () => {
    for (const weapon of SHAFTED) {
      for (const behind of ['lava', 'abyss'] as const) {
        const tuning = strip(behind);
        for (const seed of [1, 2, 3, 4]) {
          const run = crowded(tuning, weapon, 0.6, seed);
          const label = `${weapon}, ${behind}, seed ${seed}`;
          expect(run.states.every((s) => s.fighters[0]!.hp > 0 && s.fighters[0]!.y > -0.5), label).toBe(true);
          expect(hitsOf(run.events, (a) => a === 0).length, label).toBeGreaterThan(2);
        }
      }
    }
  });

  it('with its back to a Wall, or in a corridor 1.6 m wide, it swings on and lands its Hits', () => {
    for (const weapon of SHAFTED) {
      for (const wide of [5, 0.8]) {
        const tuning = strip('wall', wide);
        for (const seed of [1, 2]) {
          const run = crowded(tuning, weapon, 0.4, seed);
          expect(hitsOf(run.events, (a) => a === 0).length, `${weapon}, ${wide} m, seed ${seed}`).toBeGreaterThan(2);
        }
      }
    }
  });

  it('it does not push back into an ally standing close behind it as it swings', () => {
    for (const weapon of SHAFTED) {
      const tuning = strip('wall');
      const run = crowded(tuning, weapon, 5, 1, [{ position: { x: 0, z: 4.1 }, facing: 0 }]);
      // Counted at half a step back a Tick (its sidestep round its target drifts a little less).
      let backed = 0;
      for (let k = 1; k < run.states.length; k++) {
        const [me, , mate] = run.states[k]!.fighters;
        const a = me!.action;
        if (a.kind !== 'Attack' || a.phase === 'Recovery') continue;
        const gap = me!.position.z - mate!.position.z;
        if (Math.abs(me!.position.x - mate!.position.x) < 0.5 && gap > 0 && gap < 1 && me!.position.z < run.states[k - 1]!.fighters[0]!.position.z - 0.012) backed++;
      }
      expect(backed, weapon).toBe(0);
    }
  });

  it('a guard on its post does not step off it', () => {
    const ai = createAiController(repo, expert());
    let s: SimState = createInitialState(repo, 1, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: 1 }, facing: Math.PI }], ['Halberd', 'Arming Sword']);
    for (let k = 0; k < 600; k++) s = step(s, [ai.guard(s, 0, { x: 0, z: 0, face: null }), { ...IDLE_INTENT, attack: k % 50 === 0 }], repo);
    expect(Math.hypot(s.fighters[0]!.position.x, s.fighters[0]!.position.z)).toBeLessThan(0.4);
  });

  it('three on three, a team with shafts still lands Hits with the Head, and hits its own side no more than without the knob', () => {
    const fight = (headKeep: number) => {
      const teams = [0, 0, 0, 1, 1, 1];
      const weapons = ['Halberd', 'Sledge Hammer', 'Halberd', 'Arming Sword', 'Longsword', 'Twin Swords'];
      const events = [1, 2, 3, 4].flatMap((seed) => {
        const placements = teams.map((team, i) => ({ position: { x: (i % 3) * 1.5 - 1.5, z: team === 0 ? -2 : 2 }, facing: team === 0 ? 0 : Math.PI }));
        return runControllers(repo, createInitialState(repo, seed, placements, weapons, teams), teams.map((team) => createAiController(repo, expert(team === 0 ? { headKeep } : {}))), 1200).events;
      });
      const all = hitsOf(events, (a) => a < 3);
      const hits = all.filter((h) => h.defender >= 3);
      return { own: all.length - hits.length, hits: hits.length, share: hits.filter((h) => h.head).length / hits.length };
    };
    const [on, off] = [fight(expert().headKeep!), fight(0)];
    expect(on.share).toBeGreaterThan(off.share + 0.2);
    expect(on.hits).toBeGreaterThan(20);
    expect(on.own).toBeLessThanOrEqual(off.own + 2);
  });
});
