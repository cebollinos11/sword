import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { IDLE_INTENT, type FighterState, type MatchState, secondsToTicks, stepMatch } from '../sim';
import type { AiContext } from './ai/context';
import { edgeKeep } from './ai/safety';
import { gauntlet, partyLineup } from './testFixtures';

/**
 * No AI presses a Kick whose own step would carry it into Lava (`edgeKeep`). A promoted Soldier on a Lava Bridge's cross (`battle:delver6s10`, 2026-12-29)
 * pressed one at an enemy that another Soldier felled on the same Tick: a Stomp, whose two steps in followed the sliding body over the edge.
 */
const tuning = loadTuningData();
const KICKER = 1;
const BODY = 0;
/** The two as they stood on that Tick, and the body's Slide. */
const AT = { x: -78.2538, z: -46.629 };
const FELLED = { x: -78.0333, z: -45.2861 };
const SLIDE = { vx: -4.727, vz: 5.8228, ticks: 24 };
const FACE = 0.2;
const Y = 20;

function scene(slide: FighterState['slide'], felled = true, at = AT): MatchState {
  const m = gauntlet(tuning, 'gen:greybox:10', partyLineup([]), { delverStart: 6 });
  const edit = (f: FighterState, i: number): FighterState =>
    i === BODY
      ? { ...f, position: { ...FELLED }, y: Y, facing: 2.4146, ...(felled ? { action: { kind: 'Knockdown', phase: 'Falling', ticks: 0, guard: null }, motion: { name: 'Knockdown', tick: 0 }, ...(slide ? { slide } : {}) } : {}) }
      : i === KICKER
        ? { ...f, benched: undefined, hp: f.maxHp, position: { ...at }, y: Y, facing: FACE }
        : f;
  const crowd = m.duel.crowd!;
  return { ...m, duel: { ...m.duel, crowd: { ...crowd, alive: crowd.alive.map(() => 0) }, fighters: m.duel.fighters.map(edit) } };
}

const KICK = { ...IDLE_INTENT, kick: true, face: FACE };
const ctx = { tuning, wary: false, memory: { jumpRun: null, seen: [] } } as unknown as AiContext;

/** Whether the Kicker, pressing Kick once at the yaw `face`, dies in lava within 2 s. */
function burns(start: MatchState, face = FACE): boolean {
  let m = start;
  for (let t = 0; t < secondsToTicks(2); t++) {
    m = stepMatch(m, m.duel.fighters.map((_, i) => (i === KICKER && t === 0 ? { ...KICK, face } : IDLE_INTENT)), tuning);
    if (m.duel.events.some((e) => e.type === 'Death' && e.fighter === KICKER && e.cause === 'Lava')) return true;
  }
  return false;
}

describe('a Kick beside lava', () => {
  it('that would Stomp after a body sliding to the edge, and burn, is not pressed', () => {
    const m = scene(SLIDE);
    expect(burns(m)).toBe(true);
    expect(edgeKeep(ctx, m.duel, m.duel.fighters[KICKER]!, KICK).kick).toBe(false);
  });

  it('is pressed at one standing there, as its plain step stays on the bridge', () => {
    const m = scene(undefined, false);
    expect(burns(m)).toBe(false);
    expect(edgeKeep(ctx, m.duel, m.duel.fighters[KICKER]!, KICK).kick).toBe(true);
  });

  it('is not pressed right at the edge, where its plain step forward goes in', () => {
    const m = scene(undefined, false, { x: -78.9, z: -44.9 });
    const away = { ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === BODY ? { ...f, position: { x: -78, z: -47.9 } } : f)) } };
    const self = away.duel.fighters[KICKER]!;
    const turned = (facing: number): MatchState => ({ ...away, duel: { ...away.duel, fighters: away.duel.fighters.map((f, i) => (i === KICKER ? { ...f, facing } : f)) } });
    expect(burns(turned(-0.55), -0.55)).toBe(true);
    expect(burns(turned(Math.PI - 0.55), Math.PI - 0.55)).toBe(false);
    expect(edgeKeep(ctx, away.duel, self, { ...KICK, face: -0.55 }).kick).toBe(false);
    expect(edgeKeep(ctx, away.duel, self, { ...KICK, face: Math.PI - 0.55 }).kick).toBe(true);
  });
});
