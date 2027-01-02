import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { loadTuningData, type WallSegment } from '../tuning';
import { createMatch, IDLE_INTENT, step, stepMatch, type SimState } from '../sim';
import { BindCamera } from './bindCamera';
import { CameraCollider } from './cameraCollider';
import { cameraForHeight, placeThirdPersonCamera } from './thirdPersonCamera';

const tuning = loadTuningData();
const setup = tuning.camera;

/** Every Tick of Fighter 1's Left caught on Fighter 0's Primed Blade, its Weapon wrenched away. */
const fight: readonly SimState[] = (() => {
  let m = createMatch(tuning, { bestOf: 3, arena: 'circle', distance: 1.5, weapons: ['Arming Sword', 'Longsword'] });
  m = { ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === 0 ? { ...f, special: { name: 'Primed Blade' } } : f)) } };
  const out = [m.duel];
  for (let t = 0; t < 140; t++) out.push((m = stepMatch(m, [{ ...IDLE_INTENT, block: true, direction: 'Right' }, t >= 10 && t < 50 ? { ...IDLE_INTENT, attack: true, direction: 'Left' } : IDLE_INTENT], tuning)).duel);
  return out;
})();

interface Shot {
  readonly state: SimState;
  readonly blend: number;
  readonly position: THREE.Vector3;
  readonly home: THREE.Vector3;
  readonly turn: THREE.Quaternion;
  readonly homeTurn: THREE.Quaternion;
}
/** The camera of Fighter `me` on every Tick of `states`, at 60 frames a second, looking at the other. */
function film(me: number, states = fight, walls: readonly WallSegment[] = [], camera = setup): Shot[] {
  const cam = new THREE.PerspectiveCamera(60, 16 / 9);
  const shot = new BindCamera();
  const collider = walls.length > 0 ? new CameraCollider({ name: 'x', walk: [], walls, spawns: [] } as never) : undefined;
  return states.slice(1).map((state, k) => {
    const f = state.fighters[me]!;
    const o = states[0]!.fighters[1 - me]!.position;
    const start = states[0]!.fighters[me]!.position;
    placeThirdPersonCamera(cam, cameraForHeight(camera, 1), { ...f.position, y: f.y }, Math.atan2(o.x - start.x, o.z - start.z));
    const [home, homeTurn] = [cam.position.clone(), cam.quaternion.clone()];
    shot.update(1 / 60, states[k]!, state, me, 1);
    shot.apply(cam, camera, collider);
    return { state, blend: shot.blend, position: cam.position.clone(), home, turn: cam.quaternion.clone(), homeTurn };
  });
}
const bound = (s: SimState) => s.fighters.every((f) => f.action.kind === 'Bind');
const best = (shots: readonly Shot[]) => shots.reduce((a, b) => (b.blend >= a.blend && bound(b.state) ? b : a));

describe('the Bind Shot', () => {
  for (const me of [0, 1]) {
    const who = me === 0 ? 'winner' : 'loser';
    it(`swings to the side of both, and is home before the ${who} can act`, () => {
      const shots = film(me);
      const top = best(shots);
      expect(top.blend).toBe(1);
      const [a, b] = top.state.fighters.map((f) => f.position) as [{ x: number; z: number }, { x: number; z: number }];
      const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
      const off = { x: top.position.x - mid.x, z: top.position.z - mid.z };
      expect(Math.hypot(off.x, off.z)).toBeCloseTo(setup.bindDistance, 5);
      // Mostly across the line between them.
      const line = Math.hypot(b.x - a.x, b.z - a.z);
      expect(Math.abs(off.x * (b.x - a.x) + off.z * (b.z - a.z)) / line / setup.bindDistance).toBeCloseTo(Math.cos((setup.bindAngle * Math.PI) / 180), 5);
      const torn = shots.findIndex((s) => s.state.events.some((e) => e.type === 'Disarmed'));
      const free = shots.findIndex((s, k) => k > torn && !['Bind', 'Stagger'].includes(s.state.fighters[me]!.action.kind));
      expect(torn).toBeGreaterThan(0);
      for (const s of shots.slice(free)) {
        expect(s.blend).toBe(0);
        expect(s.position).toEqual(s.home);
        expect(s.turn).toEqual(s.homeTurn);
      }
    });

    it(`never cuts or passes through a body (${who})`, () => {
      const shots = film(me);
      for (let k = 1; k < shots.length; k++) {
        const s = shots[k]!;
        expect(s.position.distanceTo(shots[k - 1]!.position)).toBeLessThan(0.5);
        if (s.blend > 0) for (const f of s.state.fighters) expect(Math.hypot(s.position.x - f.position.x, s.position.z - f.position.z)).toBeGreaterThan(1);
      }
    });
  }

  /** Which side of the line between the two (from Fighter 0's: + right) a point is, in metres, and a long Wall `off` metres that way. */
  const [a, b] = fight.find(bound)!.fighters.map((f) => f.position) as [{ x: number; z: number }, { x: number; z: number }];
  const d = Math.hypot(b.x - a.x, b.z - a.z);
  const along = { x: (b.x - a.x) / d, z: (b.z - a.z) / d };
  const across = (p: { x: number; z: number }) => (p.x - a.x) * -along.z + (p.z - a.z) * along.x;
  const wall = (off: number): WallSegment => {
    const w = { x: a.x - along.z * off, z: a.z + along.x * off };
    return { id: `w${off}`, a: { x: w.x - along.x * 9, z: w.z - along.z * 9 }, b: { x: w.x + along.x * 9, z: w.z + along.z * 9 }, bottom: 0, top: 4 };
  };

  it('takes the other side where a Wall stands on its own', () => {
    const side = Math.sign(across(best(film(0)).position));
    const shots = film(0, fight, [wall(side * 1.2)]);
    expect(best(shots).blend).toBe(1);
    expect(Math.sign(across(best(shots).position))).toBe(-side);
    for (const shot of shots) expect(across(shot.position) * side).toBeLessThan(1.2);
  });

  it('does not start in a corridor, and does in a wide one', () => {
    for (const me of [0, 1])
      for (const half of [0.8, 1.2, 1.8, 2.4])
        for (const s of film(me, fight, [wall(half), wall(-half)])) {
          expect(s.blend, `${half}`).toBe(0);
          expect(s.position).toEqual(s.home);
          expect(s.turn).toEqual(s.homeTurn);
        }
    expect(best(film(0, fight, [wall(4), wall(-4)])).blend).toBe(1);
  });

  it('goes straight back when either is hurt or killed in the middle of it', () => {
    const mid = fight.findIndex(bound);
    const struck = (i: number, hp: number): SimState[] => {
      // The Bind as the Simulation ends it: Fighter `i` struck from the side.
      const start = fight[mid]!;
      const events: string[] = [];
      let s: SimState = { ...start, fighters: start.fighters.map((f, k) => (k === i ? { ...f, hp } : f)) };
      const f = s.fighters[i]!;
      const from = { x: f.position.x - along.z * 1.3, z: f.position.z + along.x * 1.3 };
      s = { ...s, fighters: [...s.fighters, { ...fight[0]!.fighters[1]!, team: 2, position: from, facing: Math.atan2(f.position.x - from.x, f.position.z - from.z) }] } as SimState;
      const out: SimState[] = [];
      for (let k = 0; k < 120; k++) {
        s = step(s, [IDLE_INTENT, IDLE_INTENT, { ...IDLE_INTENT, attack: k === 0, direction: 'Overhead' }], tuning);
        events.push(...s.events.map((e) => e.type));
        out.push(s);
      }
      expect(events.join(), `${i}`).toContain('Hit');
      return out;
    };
    for (const hurt of [0, 1])
      for (const hp of [100, 1])
        for (const me of [0, 1]) {
          const states = [...fight.slice(0, mid + 1), ...struck(hurt, hp)];
          const shots = film(me, states);
          const over = shots.findIndex((s, k) => k > mid && (s.state.fighters[me]!.action.kind !== 'Bind' || (s.state.fighters[me]!.action as { torn?: boolean }).torn));
          const name = `${hurt === 0 ? 'winner' : 'loser'} ${hp === 1 ? 'killed' : 'hurt'}, seen by ${me === 0 ? 'winner' : 'loser'}`;
          expect(over, name).toBeGreaterThan(mid);
          for (const s of shots.slice(over + 19)) expect(s.blend, name).toBe(0);
          for (let k = over; k < over + 19; k++) expect(shots[k]!.blend, name).toBeLessThanOrEqual(shots[k - 1]!.blend);
        }
  });

  it('a Bind that breaks lets go of the view at once, and a distance of 0 turns it off', () => {
    const mid = fight.findIndex((s) => bound(s) && s.fighters[0]!.motion.tick === 8);
    const loose = { ...fight[mid]!, fighters: fight[mid]!.fighters.map((f) => ({ ...f, action: { kind: 'Idle' as const } })) };
    const shots = film(0, [...fight.slice(0, mid + 1), ...Array<SimState>(8).fill(loose)]);
    expect(shots.at(-9)!.blend).toBeGreaterThan(0.3);
    expect(shots.at(-1)!.blend).toBe(0);
    for (const s of film(0, fight, [], { ...setup, bindDistance: 0 })) expect(s.position).toEqual(s.home);
  });

  it('moves nobody else\'s camera', () => {
    const three = fight.map((s) => ({ ...s, fighters: [...s.fighters, { ...s.fighters[0]!, action: { kind: 'Idle' as const } }] }));
    const shot = new BindCamera();
    for (const s of three) {
      shot.update(1 / 60, s, s, 2, 1);
      expect(shot.blend).toBe(0);
    }
  });
});
