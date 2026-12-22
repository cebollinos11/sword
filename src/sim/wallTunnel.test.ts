import { describe, expect, it } from 'vitest';
import { loadTuningData, type ArenaGeometry, type TuningData } from '../tuning';
import { createInitialState, IDLE_INTENT, step, type FighterState, type Intent, type SimState } from './index';
import { NO_MODS, setMods } from './mods';
import { startSlide } from './slide';

/**
 * No push carries a Fighter through a Wall (ADR 0035): a Kick's Knockdown or Shove, however hard its Steel Boots' `kickPush`,
 * a bare Slide or a flight stops at a thin Wall's face. The Wall is one segment (no thickness) across the way, at z = WALL.
 */
const base = loadTuningData();
const R = base.fighter.radius;
const WALL = 3;
const corner = (x: number, z: number) => ({ x, y: 0, z });

const tuning: TuningData = (() => {
  const geometry: ArenaGeometry = {
    name: 'thinWall',
    walk: [{ id: 'floor', points: [corner(-40, -40), corner(-40, 40), corner(40, 40), corner(40, -40)] }],
    walls: [{ id: 'thin', a: { x: -50, z: WALL }, b: { x: 50, z: WALL }, bottom: 0, top: 3 }],
    spawns: [],
  };
  return { ...base, arenas: { ...base.arenas, thinWall: geometry } };
})();

/** How far a centre is on the near side of the Wall's face: never below 0 for a body that kept out of it. */
const clearance = (f: FighterState) => WALL - R - f.position.z;

/** The kicker 0.95 m behind the victim, `gap` m between the victim's body and the Wall, both facing it; the kicker kicks with `kickPush`. */
function kicked(push: number, gap: number, knockdown: boolean): { least: number; outcome: string | undefined; final: FighterState } {
  const victim = { x: 0.4, z: WALL - R - gap };
  const kicker = { x: 0.4, z: victim.z - 0.95 };
  let s: SimState = createInitialState(tuning, 1, [{ position: kicker, facing: 0 }, { position: victim, facing: 0 }], [], [], 'thinWall');
  s = { ...s, fighters: [setMods(s.fighters[0]!, { ...NO_MODS, kickPush: push }, base.fighter.maxHp), s.fighters[1]!] };
  let least = Infinity;
  let outcome: string | undefined;
  for (let t = 0; t < 150; t++) {
    const intents: Intent[] = [
      { ...IDLE_INTENT, kick: t === 0 },
      // Any movement input as the Kick lands is a Knockdown; none, a Shove. It walks sideways, along the Wall.
      { ...IDLE_INTENT, move: knockdown && t < 40 ? { x: 0.2, z: 0 } : { x: 0, z: 0 } },
    ];
    s = step(s, intents, tuning);
    for (const e of s.events) if (e.type === 'KickLanded' && e.defender === 1) outcome = e.outcome;
    least = Math.min(least, clearance(s.fighters[1]!));
  }
  return { least, outcome, final: s.fighters[1]! };
}

const PUSHES = [1, 3, 4, 10, 100];
const GAPS = [0.05, 0.3, 0.7, 1.2, 2.5];

describe('a push never carries a Fighter through a thin Wall', () => {
  for (const knockdown of [true, false])
    for (const push of PUSHES)
      it(`a Kick's ${knockdown ? 'Knockdown' : 'Shove'} at ×${push} kickPush stops at the Wall from every start`, () => {
        for (const gap of GAPS) {
          const r = kicked(push, gap, knockdown);
          expect(r.outcome, `gap ${gap}`).toBe(knockdown ? 'Knockdown' : 'Shove');
          expect(r.least, `gap ${gap}`).toBeGreaterThan(-1e-9);
          // A push long enough to reach it leaves the body at the Wall's face.
          if (push >= 10) expect(r.final.position.z, `gap ${gap}`).toBeCloseTo(WALL - R, 6);
        }
      });

  for (const speed of [10, 50, 500, 5000])
    it(`a bare Slide or flight at ${speed} m/s stops at the Wall, head on and at a slant`, () => {
      for (const angle of [0, 30, 60]) {
        const a = (angle * Math.PI) / 180;
        const d = { x: Math.sin(a), z: Math.cos(a) };
        for (const airborne of [false, true]) {
          const s0 = createInitialState(tuning, 1, [{ position: { x: 0, z: WALL - 1.5 }, facing: 0 }], [], [], 'thinWall');
          const f = s0.fighters[0]!;
          const pushed: FighterState = airborne
            ? { ...f, air: { vx: d.x * speed, vz: d.z * speed, vy: 2, peakY: 0, ticks: 0, jumped: false } }
            : { ...f, slide: startSlide(d.x, d.z, (speed * 12 * (1 / 60)) / 2, 12) };
          let s: SimState = { ...s0, fighters: [pushed] };
          let least = Infinity;
          for (let t = 0; t < 60; t++) {
            s = step(s, [IDLE_INTENT], tuning);
            least = Math.min(least, clearance(s.fighters[0]!));
          }
          expect(least, `${angle}° ${airborne ? 'flying' : 'sliding'}`).toBeGreaterThan(-1e-9);
        }
      }
    });

  it('a slanted push slides along the Wall rather than stopping dead', () => {
    const a = (45 * Math.PI) / 180;
    const s0 = createInitialState(tuning, 1, [{ position: { x: 0, z: WALL - 1 }, facing: 0 }], [], [], 'thinWall');
    let s: SimState = { ...s0, fighters: [{ ...s0.fighters[0]!, slide: startSlide(Math.sin(a), Math.cos(a), 4, 6) }] };
    for (let t = 0; t < 10; t++) s = step(s, [IDLE_INTENT], tuning);
    const f = s.fighters[0]!;
    expect(f.position.z).toBeCloseTo(WALL - R, 6);
    // Along the Wall it went most of the push's 4·sin 45° ≈ 2.8 m.
    expect(f.position.x).toBeGreaterThan(2);
  });
});
