import { describe, expect, it } from 'vitest';
import { loadTuningData, parseArena, type TuningData } from '../tuning';
import { createInitialState, drawnTakeOffShare, IDLE_INTENT, step, TICK_SECONDS, type FighterState, type Intent, type SimState } from './index';

/** A Player's Jump (a Fighter with a Rage meter): it carries its whole walk and steers at `fall.playerAirControl` (ADR 0017). */

const repo = loadTuningData();
const tuning: TuningData = {
  ...repo,
  arenas: { ...repo.arenas, flat: parseArena({ name: 'flat', walk: [{ id: 'WALK_floor', points: [[-40, 0, -40], [40, 0, -40], [40, 0, 40], [-40, 0, 40]] }], walls: [] }, 'flat') },
};
const WALK = tuning.fighter.walkSpeed;
const RUN = WALK * tuning.fighter.sheathedWalkFactor;
const FORWARD = { x: 0, z: 1 };
const FULL = 30;

const me = (s: SimState): FighterState => s.fighters[0]!;
const tick = (s: SimState, intent: Partial<Intent>): SimState => step(s, [{ ...IDLE_INTENT, ...intent }], tuning);
const speed = (f: FighterState): number => Math.hypot(f.air!.vx, f.air!.vz);

function running(player: boolean, sheathed: boolean, extra: Partial<FighterState> = {}): SimState {
  const s = createInitialState(tuning, 1, undefined, [], [0], 'flat');
  let r: SimState = { ...s, fighters: [{ ...me(s), ...(sheathed ? { sheathed: true as const } : {}), ...(player ? { rage: { points: 0 } } : {}), ...extra }] };
  for (let i = 0; i < 20; i++) r = tick(r, { move: FORWARD });
  return r;
}

/** A full Jump forward out of a run, moving as `steer` says from the Tick after takeoff: the Fighter after each Tick in the air, and how far it went. */
function jump(from: SimState, steer: Intent['move'] = FORWARD, takeOffMove: Intent['move'] = FORWARD): { flight: FighterState[]; distance: number } {
  let s = tick(from, { move: takeOffMove, jump: true, jumpHeld: true });
  const flight: FighterState[] = [];
  for (let i = 1; me(s).air && i < 300; i++) {
    flight.push(me(s));
    s = tick(s, { move: steer, jumpHeld: i < FULL });
  }
  expect(me(s).air).toBeUndefined();
  return { flight, distance: me(s).position.z - me(from).position.z };
}

describe("A Player's Jump", () => {
  it('takes off with its whole Sheathed run; an AI takes off at its drawn walk', () => {
    expect(speed(jump(running(true, true)).flight[0]!)).toBeGreaterThan(RUN - 2 * tuning.fall.airControl * TICK_SECONDS);
    expect(speed(jump(running(false, true)).flight[0]!)).toBeCloseTo(WALK, 9);
  });

  it('bleeds the run off at airControl, down to the drawn walk speed and no lower', () => {
    const { flight } = jump(running(true, true));
    const speeds = flight.map(speed);
    for (let i = 1; i < speeds.length; i++) expect(speeds[i], `Tick ${i}`).toBeCloseTo(Math.max(WALK, speeds[i - 1]! - tuning.fall.airControl * TICK_SECONDS), 9);
    expect(speeds.at(-1)).toBeCloseTo(WALK, 9);
  });

  it('goes over a metre farther than an AI out of a Sheathed run, and exactly as far drawn', () => {
    const ai = jump(running(false, true)).distance;
    expect(jump(running(true, true)).distance).toBeGreaterThan(ai + 1);
    expect(jump(running(true, false)).distance).toBeCloseTo(jump(running(false, false)).distance, 9);
  });

  it('steers at playerAirControl, an AI at airControl', () => {
    const slowing = (player: boolean): number => {
      const { flight } = jump(running(player, false), { x: 0, z: -1 });
      return (flight[1]!.air!.vz - flight[2]!.air!.vz) / TICK_SECONDS;
    };
    expect(slowing(true)).toBeCloseTo(tuning.fall.playerAirControl, 6);
    expect(slowing(false)).toBeCloseTo(tuning.fall.airControl, 6);
  });

  it('pulled back in the air, never flies backward faster than its drawn walk', () => {
    const { flight } = jump(running(true, false), { x: 0, z: -1 });
    expect(Math.min(...flight.map((f) => f.air!.vz))).toBeCloseTo(-WALK, 9);
  });

  it('taking off with drawnTakeOffShare of its walk, it flies as far as an AI does (as an autopilot Jumps)', () => {
    const player = running(true, true);
    const share = drawnTakeOffShare(me(player), tuning);
    expect(share).toBeCloseTo(1 / tuning.fighter.sheathedWalkFactor, 9);
    // To within a centimetre: on the takeoff Tick it also steers by the smaller move, and has that back the Tick after.
    expect(Math.abs(jump(player, FORWARD, { x: 0, z: share }).distance - jump(running(false, true)).distance)).toBeLessThan(0.01);
    expect(drawnTakeOffShare(me(running(true, false)), tuning)).toBe(1);
    expect(drawnTakeOffShare(me(running(false, true)), tuning)).toBe(1);
  });
});
