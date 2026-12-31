import { describe, expect, it } from 'vitest';
import { defaultWeaponName, loadTuningData } from '../tuning';
import { arenaOf } from './arena';
import { groundOf, soldierHeight } from './battlefield';
import { stepBubbles, unboundSlot } from './bubble';
import { walkDistance, walkField, type CrowdState } from './crowd';
import { arenaTuning, deployWarbands, floorArenaName, floorOf } from './delver';
import { battleMapOf, clearanceAt } from './destinations';
import { sameLevel, trace } from './levels';
import { deadly } from './ground';
import type { FighterState, SimState } from './state';
import { standingFighter } from './step';
import { CHASE, RETURN } from './warband';

/** Promotions and Demotions a Player sees: nobody near one swaps to or from the Crowd for a ledge, a jump, a wall hugged or another Player near. */
const tuning = loadTuningData();

interface At {
  readonly x: number;
  readonly z: number;
  /** About the height of its floor. */
  readonly y: number;
}

function scene(seed: number, floor: number) {
  const name = floorArenaName(seed, floor);
  const built = floorOf(tuning, name)!;
  const t = arenaTuning(tuning, name);
  const b = t.battle;
  const map = battleMapOf(b, name);
  const on = (p: At) => groundOf(b, map.field, p.x, p.z, p.y);
  const height = (p: At) => soldierHeight(map.field, on(p), p.x, p.z);
  const crowd = deployWarbands(t, built.plan, built.field, seed, floor, 1);
  const fighter = (p: At): FighterState => standingFighter(t, arenaOf(t, name), { position: { x: p.x, z: p.z }, y: height(p), facing: 0 }, defaultWeaponName(t), 0);
  /** The first Soldiers standing at `at`, every other one fallen, and every Warband chasing slot 0. */
  const standing = (at: readonly At[]): CrowdState => {
    const w = crowd.warbands!;
    const put = (col: readonly number[], of: (p: At) => number) => col.map((v, i) => (at[i] ? of(at[i]!) : v));
    return {
      ...crowd,
      x: put(crowd.x, (p) => p.x),
      z: put(crowd.z, (p) => p.z),
      surface: put(crowd.surface, on),
      alive: crowd.alive.map((_, i) => (at[i] ? 1 : 0)),
      warbands: { ...w, mode: w.mode.map(() => CHASE), chased: w.chased.map(() => 0), seen: w.seen.map(() => 0) },
    };
  };
  const duel = (party: readonly At[], c: CrowdState): SimState => ({
    tick: 0,
    arena: name,
    rng: c.rng,
    fighters: [...party.map(fighter), ...Array.from({ length: b.bubble.poolSize - party.length }, () => unboundSlot(t, name))],
    daggers: [],
    duel: { status: 'Fighting' },
    crowd: c,
    events: [],
  });
  /** The walk from `from` to `to`. */
  const walk = (from: At, to: At) => walkDistance(walkField(b, map, to.x, to.z, to.y), from.x, from.z, on(from));
  return { t, b, map, plan: built.plan, on, height, fighter, standing, duel, walk };
}
type Scene = ReturnType<typeof scene>;

const roles = (s: SimState) => s.fighters.flatMap((f) => (f.soldier ? [[f.soldier.index, f.soldier.role] as const] : []));
const indices = (s: SimState) => roles(s).map(([i]) => i).sort((a, b) => a - b);
/** `s` with the party's Fighters at `party`. */
const moved = (sc: Scene, s: SimState, party: readonly At[]): SimState => ({ ...s, fighters: s.fighters.map((f, k) => (party[k] ? sc.fighter(party[k]!) : f)) });
/** A Tick well past `minPromotedSeconds`. */
const LATE = 200;

/** A spot up on a ledge and one 2 m under it, 3 to 5 m apart across the ground, a straight drop but a walk back of more than `demote`. */
function ledge(): { s: Scene; up: At; down: At } {
  for (let floor = 1; floor <= 9; floor++) {
    const s = scene(1, floor);
    const { b, map } = s;
    for (const h of s.plan.halls)
      for (let x = h.rect.x0 + 1.5; x < h.rect.x1; x += 2)
        for (let z = h.rect.z0 + 1.5; z < h.rect.z1; z += 2)
          for (const [dx, dz] of [[4, 0], [-4, 0], [0, 4], [0, -4]] as const) {
            const up = { x, z, y: h.y };
            const down = { x: x + dx, z: z + dz, y: h.y - 2 };
            const [a, c] = [s.on(up), s.on(down)];
            if (a < 0 || c < 0 || Math.abs(s.height(up) - h.y) > 0.1 || Math.abs(s.height(down) - down.y) > 0.1) continue;
            if (clearanceAt(map.fields, up.x, up.z, a) < 1 || clearanceAt(map.fields, down.x, down.z, c) < 1) continue;
            const to = trace(map.field.arena, b.levels, a, up.x, up.z, down.x, down.z, true);
            if (to < 0 || !sameLevel(map.field.arena, b.levels, to, c, down.x, down.z)) continue;
            if (s.walk(down, up) > b.bubble.demote && s.walk(up, down) <= b.bubble.promote) return { s, up, down };
          }
  }
  throw new Error('no ledge with a long way back up');
}

describe('swaps on a Floor of several levels', { timeout: 120_000 }, () => {
  const { s, up, down } = ledge();

  it('keeps an enemy that jumps down a ledge in front of its Player', () => {
    const first = stepBubbles(s.duel([up], s.standing([{ ...up, x: up.x + (up.x - down.x) / 3, z: up.z + (up.z - down.z) / 3 }])), 1, 1, s.t);
    expect(roles(first)).toEqual([[0, 'Attack']]);
    const jumped: SimState = { ...first, fighters: first.fighters.map((f) => (f.soldier ? { ...f, position: { x: down.x, z: down.z }, y: s.height(down) } : f)) };
    expect(roles(stepBubbles(jumped, 1, LATE, s.t))).toEqual([[0, 'Attack']]);
  });

  it('promotes a Soldier right under the ledge its Player stands on, after those that can walk there', () => {
    expect(roles(stepBubbles(s.duel([up], s.standing([down])), 1, 1, s.t))).toEqual([[0, 'Attack']]);
    const one = { ...s.t, battle: { ...s.b, slots: { ...s.b.slots, enemies: 1 } } };
    const level = { ...up, x: up.x + (up.x - down.x) / 3, z: up.z + (up.z - down.z) / 3 };
    expect(indices(stepBubbles(s.duel([up], s.standing([down, level])), 1, 1, one))).toEqual([1]);
  });
});

describe('swaps on a Floor', { timeout: 120_000 }, () => {
  const s = scene(1, 1);
  const hall = s.plan.halls.find((h) => h.kind !== 'Entrance' && !h.pillars.length && clearanceAt(s.map.fields, h.cx, h.cz, s.on({ x: h.cx, z: h.cz, y: h.y })) >= 5)!;
  const at = (dx: number, dz = 0): At => ({ x: hall.cx + dx, z: hall.cz + dz, y: hall.y });

  it('reaches a Player hugging the side wall of a Passage', () => {
    // Every walkable spot of the Passages, their edges too, has a field that leads to it.
    let edges = 0;
    for (const w of s.map.field.arena.walk) {
      if (!w.id.includes('pass')) continue;
      const [xs, zs] = [w.points.map((p) => p.x), w.points.map((p) => p.z)];
      const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
      if (w.points.length !== 4 || w.points.some((p) => (p.x !== x0 && p.x !== x1) || (p.z !== z0 && p.z !== z1))) continue;
      const y = w.points[0]!.y;
      if (w.points.some((p) => p.y !== y)) continue;
      const mid = { x: (x0 + x1) / 2, z: (z0 + z1) / 2, y };
      for (const p of x1 - x0 < z1 - z0 ? [{ ...mid, x: x0 + 0.4 }, { ...mid, x: x1 - 0.4 }] : [{ ...mid, z: z0 + 0.4 }, { ...mid, z: z1 - 0.4 }]) {
        edges++;
        expect(s.walk(mid, p)).toBeLessThan(6);
      }
    }
    expect(edges).toBeGreaterThan(0);
  });

  it('gives nobody the slot of an enemy in the air over lava', () => {
    // A lava pool no one walks out of, with a walkable spot for the Player 3 to 6 m off its centre and one for a second Soldier behind it.
    for (let floor = 1; floor <= 9; floor++) {
      const l = scene(1, floor);
      const one = { ...l.t, battle: { ...l.b, slots: { ...l.b.slots, enemies: 1 } } };
      for (const h of l.plan.halls)
        for (const w of l.map.field.arena.walk) {
          if (!deadly(w)) continue;
          const mean = (of: (q: { x: number; z: number }) => number) => w.points.reduce((a, q) => a + of(q), 0) / w.points.length;
          const over = { x: mean((q) => q.x), z: mean((q) => q.z), y: h.y };
          const spot = (d: number) => ({ x: over.x + d, z: over.z, y: h.y });
          const clear = (q: At) => l.on(q) >= 0 && Math.abs(l.height(q) - h.y) < 0.1 && clearanceAt(l.map.fields, q.x, q.z, l.on(q)) >= 0.9;
          const far = [3, 4, 5, 6].find((d) => clear(spot(d)) && clear(spot(d + 2)) && clear(spot(d + 4)) && l.walk(over, spot(d + 2)) === Infinity);
          if (far === undefined) continue;
          const first = stepBubbles(l.duel([spot(far + 2)], l.standing([spot(far)])), 1, 1, one);
          expect(roles(first)).toEqual([[0, 'Attack']]);
          const second = l.standing([spot(far), spot(far + 4)]);
          const crowd = { ...second, slot: first.crowd!.slot };
          const jump = first.fighters.map((f) => (f.soldier ? { ...f, position: { x: over.x, z: over.z }, y: h.y + 0.5, air: {} as NonNullable<FighterState['air']> } : f));
          expect(indices(stepBubbles({ ...first, crowd, fighters: jump }, 1, LATE, one))).toEqual([0]);
          return;
        }
    }
    throw new Error('no lava to jump over');
  });

  it('hands a slot-holder that comes nearer another Player with a full share over to one with room', () => {
    // Three on Player 0 and one on Player 1, who walks round to the other side: all four are now nearest Player 0.
    const soldiers = [at(-2), at(-2, 2), at(-2, -2), at(3)];
    const first = stepBubbles(s.duel([at(-4), at(4.5)], s.standing(soldiers)), 2, 1, s.t);
    expect(roles(first).map(([, r]) => r)).toEqual(['Attack', 'Attack', 'Attack', 'Attack']);
    const next = stepBubbles(moved(s, first, [at(0), at(-4.5)]), 2, LATE, s.t);
    expect(indices(next)).toEqual([0, 1, 2, 3]);
    expect(roles(next).every(([, r]) => r === 'Attack')).toBe(true);
  });

  const share = (enemies: number) => ({ ...s.t, battle: { ...s.b, slots: { ...s.b.slots, enemies, shared: [{ enemies, allies: 0 }] } } });
  /** Soldier 0 at 1.5 m and the others at `spots`, all promoted, then the share cut to 1: Soldier 0 holds the slot and the others wait. */
  const cut = (spots: readonly At[], party: readonly At[] = [at(0)]) => stepBubbles(s.duel(party, s.standing([at(1.5), ...spots])), party.length, 1, share(1 + spots.length));
  const back = (state: SimState): SimState => ({ ...state, crowd: { ...state.crowd!, warbands: { ...state.crowd!.warbands!, mode: state.crowd!.warbands!.mode.map(() => RETURN) } } });
  const ring = s.b.bubble.hold + 0.5;

  it('keeps Waiting Fighters as Fighters at the ring while the Pool has room, their Warband chasing', () => {
    const first = cut([at(-ring), at(0, ring), at(0, -ring)]);
    expect(roles(first).length).toBe(4);
    let state = first;
    for (let tick = LATE; tick < LATE + 120; tick++) state = stepBubbles(state, 1, tick, share(1));
    expect(roles(state).sort()).toEqual([[0, 'Attack'], [1, 'Waiting'], [2, 'Waiting'], [3, 'Waiting']]);
    // The same Fighters throughout: none was swapped out and in again.
    expect(state.fighters.flatMap((f) => (f.soldier ? [f.soldier.since] : []))).toEqual([1, 1, 1, 1]);
  });

  it('sends a Waiting Fighter whose Warband gave the chase up back to the Crowd, but never inside a Player\'s hold', () => {
    const after = (far: number) => stepBubbles(back(cut([at(-far)])), 1, LATE, share(1));
    expect(roles(after(2)).sort()).toEqual([[0, 'Attack'], [1, 'Waiting']]);
    expect(roles(after(ring))).toEqual([[0, 'Attack']]);
  });

  it('sends one that is far from the Player back to the Crowd', () => {
    const first = cut([at(-ring)]);
    const spots = Array.from({ length: 200 }, (_, k) => at(-10 + (k % 20), -10 + Math.floor(k / 20) * 2));
    const { promote, demote } = s.b.bubble;
    const far = spots.find((p) => s.on(p) >= 0 && s.walk(at(0), p) > promote + 0.5 && s.walk(at(0), p) < demote)!;
    const gone: SimState = { ...first, fighters: first.fighters.map((f) => (f.soldier?.index === 1 ? { ...f, position: { x: far.x, z: far.z }, y: s.height(far) } : f)) };
    expect(roles(stepBubbles(gone, 1, LATE, share(1)))).toEqual([[0, 'Attack']]);
  });

  it('leaves a free Pool slot for every open Attack Slot, the farthest Waiting Fighters going back first', () => {
    // A second Player far off with nobody on it: its Bubble's one Attack Slot is open.
    const other = s.plan.halls.map((h) => ({ x: h.cx, z: h.cz, y: h.y })).find((p) => s.on(p) >= 0 && s.walk(at(0), p) > 2 * s.b.bubble.demote)!;
    const first = cut([at(-ring - 1), at(0, -ring)], [at(0), other]);
    expect(roles(first).length).toBe(3);
    const unbound = first.fighters.flatMap((f, k) => (k >= 2 && !f.soldier ? [k] : []));
    const after = (reserved: readonly number[]) => indices(stepBubbles(first, 2, LATE, share(1), [], undefined, reserved));
    expect(after(unbound.slice(1))).toEqual([0, 1, 2]);
    expect(after(unbound)).toEqual([0, 2]);
  });

  it('gives a Waiting Fighter past `promote` the free slot rather than send it back', () => {
    const first = stepBubbles(s.duel([at(0)], s.standing([at(4)])), 1, 1, s.t);
    const spots = Array.from({ length: 200 }, (_, k) => at(-10 + (k % 20), -10 + Math.floor(k / 20) * 2));
    const between = spots.find((p) => s.on(p) >= 0 && s.walk(at(4), p) > s.b.bubble.promote + 0.5 && s.walk(at(4), p) < s.b.bubble.demote)!;
    const waiting: SimState = { ...moved(s, first, [between]), fighters: moved(s, first, [between]).fighters.map((f) => (f.soldier ? { ...f, soldier: { ...f.soldier, role: 'Waiting' as const } } : f)) };
    expect(roles(stepBubbles(waiting, 1, LATE, s.t))).toEqual([[0, 'Attack']]);
  });
});
