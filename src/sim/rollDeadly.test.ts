/** A Recovery Roll that would kill the Fighter by itself never starts (`rollIsDeadly`), whoever asks for it. */
import { describe, expect, it } from 'vitest';
import { aiDifficulty, createAiController, type Controller } from '../controllers';
import { loadTuningData, parseArena, weaponMotion, type TuningData } from '../tuning';
import { createInitialState, IDLE_INTENT, KNOCKDOWN_MOTION, ROLL_MOTIONS, secondsToTicks, step, type Intent, type RollWay, type SimState } from './index';
import { rollSlideTo } from './actions';
import { createRng, nextFloat } from './rng';
import { rollIsDeadly } from './rollPath';

const repo = loadTuningData();
const NAME = 'strip';
const box = (id: string, x0: number, x1: number, y = 0, extra: object = {}) => ({ id, points: [[x0, y, -12], [x1, y, -12], [x1, y, 12], [x0, y, 12]], ...extra });
const wallAt = (x: number) => ({ id: 'WALL_0', a: [x, -12], b: [x, 12], bottom: 0, top: 3 });
/** Tuning Data with one more Arena, `strip`; a Floor's rule on, so an AI there is wary of Lava. */
const field = (walk: object[], walls: object[] = []): TuningData => ({
  ...repo,
  battle: { ...repo.battle, levels: { ...repo.battle.levels, offDeadly: true } },
  arenas: { ...repo.arenas, [NAME]: parseArena({ name: NAME, walk, walls, spawns: [] }, NAME) },
});
/** Floor from x = -8 to `edge`, then `beyond` (none: nothing at all) from there on. */
const upTo = (edge: number, beyond?: object, y = 0, walls: object[] = []) => field([box('WALK_a', -8, edge), ...(beyond ? [box('WALK_b', edge, 20, y, beyond)] : [])], walls);

/** Fighter 1 lying at the origin, its push over, facing `facing` (-z by default: its right is +x); Fighter 0 stands at its feet's side, 1.6 m off. */
function lying(tuning: TuningData, facing = Math.PI, hp?: number): SimState {
  const s = createInitialState(tuning, 1, [{ position: { x: 0, z: -1.6 }, y: 0, facing: 0 }, { position: { x: 0, z: 0 }, y: 0, facing }], [], [0, 1], NAME);
  const f = s.fighters[1]!;
  const tick = secondsToTicks(weaponMotion(tuning, f.weapon, KNOCKDOWN_MOTION)!.duration);
  return { ...s, fighters: [s.fighters[0]!, { ...f, ...(hp !== undefined && { hp }), action: { kind: 'Knockdown', phase: 'Down', ticks: 0, guard: null }, motion: { name: KNOCKDOWN_MOTION, tick } }] };
}
const RIGHT: Intent = { ...IDLE_INTENT, roll: true, move: { x: 1, z: 0 } };
const LEFT: Intent = { ...IDLE_INTENT, roll: true, move: { x: -1, z: 0 } };
const phase = (s: SimState): string => (s.fighters[1]!.action.kind === 'Knockdown' ? s.fighters[1]!.action.phase : s.fighters[1]!.action.kind);

/** Play `ask` until Fighter 1 is up, or dead: whether it rolled, and whether it died. */
function play(tuning: TuningData, start: SimState, ask: (s: SimState) => Intent): { rolled: RollWay | null; died: boolean } {
  let s = start;
  let rolled: RollWay | null = null;
  for (let k = 0; k < 400; k++) {
    s = step(s, [IDLE_INTENT, ask(s)], tuning);
    const f = s.fighters[1]!;
    if (f.hp <= 0) return { rolled, died: true };
    if (f.action.kind === 'Knockdown' && f.action.phase === 'Roll') rolled ??= f.action.side ?? null;
    if (f.action.kind !== 'Knockdown') break;
  }
  return { rolled, died: false };
}

describe('a Recovery Roll that would kill', () => {
  it.each([
    ['Lava', upTo(1, { lava: true })],
    ['Water', upTo(1, { water: true })],
    ['an Abyss', upTo(1, { abyss: true })],
    ['Lava at the foot of a ledge', upTo(1, { lava: true }, -2)],
  ])('never starts toward %s: held all along, it lies its time out and gets up; the other way it rolls', (_, tuning) => {
    expect(play(tuning, lying(tuning), () => RIGHT)).toEqual({ rolled: null, died: false });
    expect(play(tuning, lying(tuning), () => LEFT)).toEqual({ rolled: 'Left', died: false });
  });

  it('never starts backwards into Lava either, and does onto safe ground', () => {
    const back = (facing: number): Intent => ({ ...IDLE_INTENT, roll: true, move: { x: -Math.sin(facing), z: -Math.cos(facing) } });
    const tuning = upTo(1, { lava: true });
    // Its back to the Lava (at +x), then to the safe side.
    expect(play(tuning, lying(tuning, -Math.PI / 2), () => back(-Math.PI / 2))).toEqual({ rolled: null, died: false });
    expect(play(tuning, lying(tuning, Math.PI / 2), () => back(Math.PI / 2))).toEqual({ rolled: 'Back', died: false });
  });

  it('may be asked for the other way on the very next Tick', () => {
    const tuning = upTo(1, { lava: true });
    const refused = step(lying(tuning), [IDLE_INTENT, RIGHT], tuning);
    expect(phase(refused)).toBe('Down');
    expect(refused.events.some((e) => e.type === 'KnockdownPhase')).toBe(false);
    expect(phase(step(refused, [IDLE_INTENT, LEFT], tuning))).toBe('Roll');
  });

  it('starts where the Lava lies just past its end, or behind a Wall that stops it', () => {
    const past = upTo(repo.kick.rollDistance + 0.05, { lava: true });
    expect(play(past, lying(past), () => RIGHT)).toEqual({ rolled: 'Right', died: false });
    const walled = upTo(1, { lava: true }, 0, [wallAt(0.9)]);
    expect(play(walled, lying(walled), () => RIGHT)).toEqual({ rolled: 'Right', died: false });
  });

  it('starts toward the rim of the Arena, with no ground beyond: the rim stops it', () => {
    const rim = upTo(1);
    expect(play(rim, lying(rim), () => RIGHT)).toEqual({ rolled: 'Right', died: false });
  });

  it('starts off a ledge it survives, and not off the same one at too few HP', () => {
    const ledge = upTo(1, {}, -4);
    expect(play(ledge, lying(ledge), () => RIGHT)).toEqual({ rolled: 'Right', died: false });
    expect(play(ledge, lying(ledge, Math.PI, 0.1), () => RIGHT)).toEqual({ rolled: null, died: false });
  });

  it('is foretold exactly: a roll started whatever `rollIsDeadly` says dies if and only if it said so', () => {
    let rng = createRng(11);
    const random = (): number => {
      const [value, next] = nextFloat(rng);
      rng = next;
      return value;
    };
    const said = { deadly: 0, safe: 0 };
    for (let n = 0; n < 120; n++) {
      const beyond = [{ lava: true }, { water: true }, { abyss: true }, {}][n % 4]!;
      const tuning = upTo(0.2 + random() * 1.8, beyond, random() < 0.5 ? 0 : -random() * 6, random() < 0.3 ? [wallAt(0.5 + random() * 1.5)] : []);
      const start = lying(tuning, random() * 2 * Math.PI, random() < 0.5 ? 2 : undefined);
      const side: RollWay = (['Left', 'Right', 'Back'] as const)[Math.floor(random() * 3)]!;
      const f = start.fighters[1]!;
      const slide = rollSlideTo(f, side, tuning);
      const deadly = rollIsDeadly(f, slide, tuning.arenas[NAME]!, tuning);
      // The other Fighter out of the way: only the ground is asked about.
      const away = { ...start.fighters[0]!, position: { x: -7, z: -10 } };
      const forced: SimState = { ...start, fighters: [away, { ...f, slide, action: { kind: 'Knockdown', phase: 'Roll', ticks: 0, guard: null, side }, motion: { name: ROLL_MOTIONS[side], tick: 0 } }] };
      expect(play(tuning, forced, () => IDLE_INTENT).died, `case ${n}`).toBe(deadly);
      said[deadly ? 'deadly' : 'safe']++;
    }
    expect(Math.min(said.deadly, said.safe)).toBeGreaterThan(20);
  });

  it('a wary AI (an ally) between Lava and an Abyss never rolls into either, though it turns its roll from the Lava', () => {
    // These killed it: the side it chose was safe, and keeping off the Lava turned the roll to the other one.
    for (const [left, right, facing] of [[0.63, 1.6, 2.98], [0.4, 1.89, 3.18], [0.88, 1.94, 0.22], [0.54, 1.69, 0.32]] as const) {
      const tuning = field([box('WALK_a', -left, right), box('WALK_l', -12, -left, 0, { abyss: true }), box('WALK_r', right, 12, 0, { lava: true })]);
      for (const z of [1.6, -1.6]) {
        const s = lying(tuning, facing);
        const start = { ...s, fighters: [{ ...s.fighters[0]!, position: { x: 0, z } }, s.fighters[1]!] };
        const ai: Controller = createAiController(tuning, { ...aiDifficulty(tuning, 'Expert'), rollRate: 1 }, undefined, { wary: true });
        let up = false;
        const got = play(tuning, start, (now) => ((up ||= phase(now) === 'Rising') ? IDLE_INTENT : ai.intent(now, 1)));
        expect(got.died, `${left} ${right} ${facing} ${z}`).toBe(false);
      }
    }
  });
});
