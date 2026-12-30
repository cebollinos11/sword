import { describe, expect, it } from 'vitest';
import { aiDifficulty } from './ai/skill';
import { loadTuningData } from '../tuning';
import { arenaOf, createRng, deadlyGround, groundBelow, IDLE_INTENT, type FighterState, type Intent, type MatchState, stepMatch, type Vec2 } from '../sim';
import { arenaTuning } from '../sim/delver';
import type { AiContext } from './ai/context';
import { hopStep } from './ai/jumping';
import { edgeKeep } from './ai/safety';
import type { Enemy, Sighting, TeamView } from './ai/types';
import { gauntlet, partyLineup } from './testFixtures';

/**
 * An AI does not hop beside Lava with a body in its way: `jumpArc` flies as if alone, and a promoted Soldier hopping along a trough's edge to its flank
 * slot (`battle:delver9s2`, 2026-12-30) was held up in the air by a mate standing before it, seen walking on, was pushed aside and came down in the Lava.
 */
const tuning = loadTuningData();
const TARGET = 0;
const HOPPER = 1;
const MATE = 2;
/** The three as they stood on that Tick, where the hop was to land, and the trough's corner beside its way (Lava east of it and north of it). */
const AT = { x: -11.4595, z: 50.3452 };
const MATE_AT = { x: -11.546, z: 51.0663 };
const TARGET_AT = { x: -13.0186, z: 51.3578 };
const LANDS = { x: -11.2913, z: 52.0452 };
const CORNER = { x: -11, z: 51 };
const Y = 20;
/** The hopper's body, and the way the mate leant on it. */
const SIZE = { height: 1.05, thick: 1.15 };
const LEANS = { x: 0.28, z: -0.64 };
/** The same three this far (m) west, off the troughs. */
const CLEAR = -5;
const far = Math.hypot(LANDS.x - AT.x, LANDS.z - AT.z);
const heading = { x: (LANDS.x - AT.x) / far, z: (LANDS.z - AT.z) / far };

/** The three on the Floor with nobody else about, `dx` east of where they stood; the mate, if `mate`, before the hopper. */
function scene(mate = true, dx = 0): MatchState {
  const m = gauntlet(tuning, 'gen:greybox:2', partyLineup([]), { delverStart: 9 });
  const crowd = m.duel.crowd!;
  const put = (f: FighterState, position: Vec2): FighterState => ({ ...f, benched: undefined, hp: f.maxHp, position: { x: position.x + dx, z: position.z }, y: Y, facing: 0 });
  return { ...m, duel: { ...m.duel, crowd: { ...crowd, alive: crowd.alive.map(() => 0) }, fighters: m.duel.fighters.map((f, i) => (i === TARGET ? put(f, TARGET_AT) : i === HOPPER ? { ...put(f, AT), size: SIZE } : i === MATE && mate ? put(f, MATE_AT) : f)) } };
}

const seen = (m: MatchState, i: number, position: Vec2, velocity: Vec2): Sighting => {
  const f = m.duel.fighters[i]!;
  return { position, y: Y, velocity, team: f.team, weapon: f.weapon, action: { kind: 'Idle' }, crouch: 0, size: f.size, fallen: f.benched === true, airborne: false } as unknown as Sighting;
};

/** The hopper's view: the mate as seen where it stands, walking on along the hop's way at `walking` of a walk. */
function context(m: MatchState, walking: number): AiContext {
  const v = walking * (tuning.fighter.walkSpeed / 60);
  const fighters = m.duel.fighters.map((f, i) => seen(m, i, f.position, i === MATE ? { x: heading.x * v, z: heading.z * v } : { x: 0, z: 0 }));
  const strafe = { sign: 1, until: 1e9, flank: true, spacing: 0, still: false, pause: -1, hop: true, view: null };
  return { tuning, wary: false, reactionTicks: 12, skill: aiDifficulty(tuning, 'Expert'), rng: createRng(1), memory: { jumpRun: null, strafe, seen: [{ tick: m.duel.tick - 12, fighters }] } } as unknown as AiContext;
}

/** What `hopStep` makes of its flank slot lying where the hop was to land, the mate seen before it, walking on. */
function hop(m: MatchState): Intent | null {
  const ctx = context(m, 1);
  const o = ctx.memory.seen[0]!.fighters[TARGET]!;
  const flat = Math.hypot(TARGET_AT.x - AT.x, TARGET_AT.z - AT.z);
  const enemy = { o, i: TARGET, flat, dist: flat, level: true, near: true } as Enemy;
  const slot = Math.atan2(LANDS.x - TARGET_AT.x, LANDS.z - TARGET_AT.z);
  const mate = ctx.memory.seen[0]!.fighters[MATE]!;
  const team = { allies: [{ o: mate, i: MATE }], on: [HOPPER, MATE], rank: 0, slot, attacking: false, exposed: false } as TeamView;
  return hopStep(ctx, m.duel, m.duel.fighters[HOPPER]!, [enemy], enemy, team, IDLE_INTENT);
}

/** Whether the hopper, pressing Jump along the hop's way and steering on (through `edgeKeep` with `keep`), burns within 2 s. The mate leans on it. */
function burns(start: MatchState, keep: boolean): boolean {
  let m = start;
  for (let t = 0; t < 120; t++) {
    const ctx = context(m, 0);
    const self = m.duel.fighters[HOPPER]!;
    const jump = { ...IDLE_INTENT, move: heading, jump: t === 0 };
    const mine = t === 0 || (self.air && !keep) ? jump : keep ? edgeKeep(ctx, m.duel, self, jump, true) : IDLE_INTENT;
    m = stepMatch(m, m.duel.fighters.map((_, i) => (i === HOPPER ? mine : i === MATE ? edgeKeep(ctx, m.duel, m.duel.fighters[MATE]!, { ...IDLE_INTENT, move: LEANS }) : IDLE_INTENT)), tuning);
    if (m.duel.events.some((e) => e.type === 'Death' && e.fighter === HOPPER && e.cause === 'Lava')) return true;
    if (t > 0 && !m.duel.fighters[HOPPER]!.air) return false;
  }
  return false;
}

describe('a hop beside lava', () => {
  it('stands where it did: the trough lies beside the hop', () => {
    const arena = arenaOf(arenaTuning(tuning, scene(false).duel.arena), scene(false).duel.arena);
    const under = (x: number, z: number) => deadlyGround(arena, x, z, groundBelow(arena, x, z, Y + 0.3)?.y ?? NaN);
    expect(under(CORNER.x + 0.1, CORNER.z + 0.1)).toBe('Lava');
    expect(under(CORNER.x - 0.1, CORNER.z + 0.1)).toBeNull();
  });

  it('is not taken with a mate before it: held up in the air and pushed aside, it would burn', () => {
    expect(burns(scene(), false)).toBe(true);
    expect(hop(scene())).toBeNull();
  });

  it('is taken past the same mate with no lava near', () => {
    expect(hop(scene(true, CLEAR))).toMatchObject({ jump: true });
  });

  it('harms no one with nobody in the way', () => {
    expect(burns(scene(false), false)).toBe(false);
  });

  it('turns off in the air from a body in its way (`edgeKeep`)', () => {
    expect(burns(scene(), true)).toBe(false);
  });
});
