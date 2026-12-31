import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { attack, attackTimings, bindPoint, bindTicks, createMatch, DIRECTIONS, fighterPose, hashValue, IDLE_INTENT, mirrorDirection, runDuel, step, stepMatch, wait, type BindAction, type Direction, type FighterState, type Intent, type MatchState, type SimEvent, type SimState } from './index';
import { resolveBinds } from './bind';
import { arenaOf } from './index';
import { bindBlocked } from './primed';
import type { Vec3 } from './vec';

const tuning = loadTuningData();
const PRIMED = { name: 'Primed Blade' };
const { lock, wrench, follow } = bindTicks(tuning);

/** Every Tick from Fighter 1 (`weapon`) swinging in `direction` at Fighter 0's Primed guard. */
function bind(weapon = 'Longsword', direction: Direction = 'Left', distance = 1.5, more: Partial<FighterState> = {}): MatchState[] {
  let m = createMatch(tuning, { bestOf: 3, arena: 'circle', distance, weapons: ['Arming Sword', weapon] });
  m = { ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === 0 ? { ...f, special: PRIMED } : { ...f, ...more })) } };
  const guard: Intent = { ...IDLE_INTENT, block: true, direction: mirrorDirection(direction) };
  const out = [m];
  for (let t = 0; t < 130; t++) out.push((m = stepMatch(m, [guard, t >= 10 && t < 50 ? { ...IDLE_INTENT, attack: true, direction } : IDLE_INTENT], tuning)));
  return out;
}
const eventsOf = (ms: readonly MatchState[], type: SimEvent['type']) => ms.flatMap((m) => m.duel.events.filter((e) => e.type === type).map((e) => ({ ...e, tick: m.duel.tick })));
const isBind = (f: FighterState): f is FighterState & { action: BindAction } => f.action.kind === 'Bind';

function gap(p: Vec3, { hilt: a, tip: b }: { hilt: Vec3; tip: Vec3 }): number {
  const d = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  const u = Math.max(0, Math.min(1, ((p.x - a.x) * d.x + (p.y - a.y) * d.y + (p.z - a.z) * d.z) / (d.x ** 2 + d.y ** 2 + d.z ** 2)));
  return Math.hypot(a.x + d.x * u - p.x, a.y + d.y * u - p.y, a.z + d.z * u - p.z);
}

/** The first state with both bound and `tick` Ticks into it, unfrozen. */
const midBind = (tick: number): SimState => bind().map((m) => m.duel).find((s) => s.fighters.every(isBind) && s.fighters[0]!.motion.tick === tick && !s.fighters[0]!.hitStop)!;

describe('the Bind of a Primed Blade', () => {
  it('locks the blades, circles, then tears the Weapon away; the winner is free first', () => {
    const run = bind();
    const [start, torn] = [eventsOf(run, 'Bind')[0]!, eventsOf(run, 'Disarmed')[0]!];
    expect(torn.tick - start.tick).toBe(tuning.fighter.hitStop!.block + lock + wrench);
    expect(torn).toMatchObject({ fighter: 1, by: 0, primed: true });
    const after = run.filter((m) => m.duel.tick > torn.tick).map((m) => m.duel);
    const free = (i: number) => after.find((s) => s.fighters[i]!.action.kind !== 'Bind' && s.fighters[i]!.action.kind !== 'Stagger')!.tick;
    expect(free(0)).toBeLessThan(free(1));
    expect(free(1) - free(0)).toBeLessThan(30);
    expect(after[0]!.fighters[1]!.action).toMatchObject({ kind: 'Stagger', cause: 'Disarmed' });
    expect(after.at(-1)!.fighters[1]!.lost).toBeDefined();
  });

  for (const weapon of Object.keys(tuning.weapons))
    for (const direction of ['Left', 'Right', 'Overhead', 'Thrust'] as const)
      it(`keeps both blades on one point all through the circle: ${weapon}, ${direction}`, () => {
        const run = [1.2, 1.5, 1.9].map((d) => bind(weapon, direction, d)).filter((r) => eventsOf(r, 'Bind').length > 0);
        // A Flail has no Thrust and a Rapier no side swings, so what comes may not be what the guard is for.
        if (!(tuning.weapons[weapon]!.attacks ?? DIRECTIONS).includes(direction)) return;
        expect(run.length).toBeGreaterThan(0);
        for (const { duel } of run.flat()) {
          const [w, c] = duel.fighters as [FighterState, FighterState];
          if (!isBind(w) || !isBind(c) || w.motion.tick < lock) continue;
          const p = bindPoint(w, c, tuning);
          for (const f of [w, c]) expect(gap(p, f.blade), `${f === w ? 'Wrench' : 'Caught'} at ${w.motion.tick}`).toBeLessThan(0.12);
        }
      });

  // A shield-bearer Chambers nothing (`src/sim/chamber.ts`).
  for (const weapon of Object.keys(tuning.weapons).filter((w) => !tuning.weapons[w]!.shield))
    it(`an early Chamber with any Weapon wrenches just the same: ${weapon}`, () => {
      // (A Rapier has no side swing to Chamber one with.)
      for (const direction of (['Left', 'Overhead'] as const).filter((d) => (tuning.weapons[weapon]!.attacks ?? DIRECTIONS).includes(mirrorDirection(d)))) {
        const press = attackTimings(tuning, 'Longsword', direction).windUpEnd + 1;
        const run = runDuel(tuning, { distance: 1.5, weapons: ['Longsword', weapon], a: attack(direction), b: [...wait(press), ...attack(mirrorDirection(direction)), ...wait(60)] });
        expect(run.events.filter((e) => e.type === 'Disarmed')).toEqual([expect.objectContaining({ fighter: 0, by: 1, wrenched: true })]);
        for (const { fighters: [c, w] } of run.states) {
          if (!isBind(w!) || !isBind(c!) || w.motion.tick < lock) continue;
          for (const f of [w, c]) expect(gap(bindPoint(w, c, tuning), f.blade), `${f.action.role} at ${w.motion.tick}`).toBeLessThan(0.12);
        }
      }
    });

  for (const weapon of Object.keys(tuning.weapons))
    it(`a Player's swing catches the guard that Blocks it, both blades on one point: ${weapon}`, () => {
      let caught = 0;
      for (const direction of DIRECTIONS)
        for (const distance of [1.2, 1.5, 1.9, 2.1]) {
          let m = createMatch(tuning, { bestOf: 3, arena: 'circle', distance, weapons: ['Arming Sword', weapon], metered: [0] });
          m = { ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === 0 ? { ...f, special: PRIMED, rage: { points: 100 } } : f)) } };
          const guard: Intent = { ...IDLE_INTENT, block: true, direction: mirrorDirection(direction) };
          const seen: SimEvent[] = [];
          for (let t = 0; t < 110; t++) {
            m = stepMatch(m, [t >= 20 && t < 50 ? { ...IDLE_INTENT, attack: true, direction } : IDLE_INTENT, guard], tuning);
            seen.push(...m.duel.events);
            const [w, c] = m.duel.fighters as [FighterState, FighterState];
            if (!isBind(w) || !isBind(c) || w.motion.tick < lock) continue;
            for (const f of [w, c]) expect(gap(bindPoint(w, c, tuning), f.blade), `${direction} ${distance} ${f.action.role} at ${w.motion.tick}`).toBeLessThan(0.12);
          }
          if (!seen.some((e) => e.type === 'Bind')) continue;
          caught++;
          expect(seen.filter((e) => e.type === 'Disarmed')).toEqual([expect.objectContaining({ fighter: 1, by: 0, wrenched: true })]);
        }
      expect(caught).toBeGreaterThan(3);
    });

  it('steps in to a short guard it caught from afar, but never over a drop', () => {
    const { duel } = createMatch(tuning, { bestOf: 3, arena: 'circle', distance: 2.1, weapons: ['Arming Sword', 'Dagger'], metered: [0] });
    const arena = arenaOf(tuning, duel.arena);
    const fs: FighterState[] = [{ ...duel.fighters[0]!, special: PRIMED, action: { kind: 'Stagger', cause: 'Blocked' } }, { ...duel.fighters[1]!, action: { kind: 'Block', direction: 'Right', age: 9 } }];
    const block = { type: 'Block', attacker: 0, defender: 1, direction: 'Left', point: { x: 0, y: 1, z: 0 }, bladeSpeed: 20, heavy: false } as SimEvent;
    const caught = (at: readonly FighterState[]) => bindBlocked(at, at, [block], 1, arena, tuning, () => undefined);
    expect(caught(fs)[0]!.slide).toBeDefined();
    // Far outside the Arena, where there is no ground.
    const drop = caught(fs.map((f) => ({ ...f, position: { x: f.position.x + 1000, z: f.position.z } })));
    expect(drop.every(isBind)).toBe(true);
    expect(drop[0]!.slide).toBeUndefined();
  });

  it('never jumps: each joint moves smoothly through the whole of it', () => {
    let worst = 0;
    for (const dir of ['Left', 'Right', 'Overhead', 'Thrust'] as const) {
      const run = bind('Longsword', dir);
      const from = eventsOf(run, 'Bind')[0]!.tick;
      const states = run.map((m) => m.duel).filter((s) => s.tick >= from && s.tick < from + lock + wrench + follow + 25);
      for (let k = 1; k < states.length; k++)
        for (const i of [0, 1]) {
          const [a, b] = [states[k - 1]!, states[k]!].map((s) => fighterPose(s.fighters[i]!, tuning).joints.rightHand);
          worst = Math.max(worst, Math.hypot(a!.x - b!.x, a!.y - b!.y, a!.z - b!.z));
        }
    }
    // The fastest is the empty hand flung up (about 10 m/s); a snap between poses would be far more.
    expect(worst).toBeLessThan(0.2);
  });

  it('a mirrored Attack circles the other way, and the Weapon flies off to the other side', () => {
    const at = (d: Direction) => (eventsOf(bind('Longsword', d), 'Disarmed')[0] as unknown as { at: Vec3 }).at.x;
    expect(Math.sign(at('Left'))).toBe(-Math.sign(at('Right')));
  });

  it("catches a Whirlwind's blade too, and ends the Spin", () => {
    const { duel } = bind()[0]!;
    const spin = { kind: 'Whirlwind', phase: 'Spin', direction: 'Left', ticks: 5, armed: true, turn: 0, heading: Math.PI } as const;
    const fs = [{ ...duel.fighters[0]!, action: { kind: 'Block', direction: 'Right', age: 9 } as const }, { ...duel.fighters[1]!, action: spin }];
    const block = { type: 'Block', attacker: 1, defender: 0, direction: 'Left', point: { x: 0, y: 1, z: 0 }, bladeSpeed: 20, heavy: false, whirlwind: true } as SimEvent;
    let s: SimState = { ...duel, fighters: bindBlocked(fs, fs, [block], 1, arenaOf(tuning, duel.arena), tuning, () => undefined) };
    expect(s.fighters.every(isBind)).toBe(true);
    for (let t = 0; t < 40; t++) s = step(s, [], tuning);
    expect(s.fighters[1]!.lost).toMatchObject({ wrenched: true });
  });

  it('is broken by a blow on the one wrenching: the other keeps its Weapon, and the Primed Blade stays on', () => {
    const s = midBind(lock + 5);
    const hit = { type: 'PunchLanded', attacker: 1, defender: 0, damage: 1 } as unknown as SimEvent;
    const seen: SimEvent[] = [];
    const out = resolveBinds(s.fighters, [hit], s.tick, arenaOf(tuning, s.arena), tuning, (e) => seen.push(e));
    expect(out.map((f) => f.action.kind)).toEqual(['Idle', 'Idle']);
    expect(out[1]!.lost).toBeUndefined();
    expect(out[1]!.sheathed).toBeFalsy();
    expect(out[0]!.special).toEqual(PRIMED);
    expect(seen).toEqual([]);
  });

  it('tears the Weapon away at once when someone else strikes the caught one', () => {
    const s = midBind(lock + 5);
    const reeling = s.fighters.map((f, i) => (i === 1 ? { ...f, action: { kind: 'Stagger', cause: 'Hit' } as const, motion: { name: 'Stagger', tick: 0 } } : f));
    const hit = { type: 'Hit', attacker: 2, defender: 1, damage: 5 } as unknown as SimEvent;
    const out = resolveBinds(reeling, [hit], s.tick, arenaOf(tuning, s.arena), tuning, () => undefined);
    expect(out[1]!.lost).toBeDefined();
    expect(out[0]!.special).toBeUndefined();
    expect(out[0]!.motion.tick).toBe(lock + wrench);
  });

  it('lets go when the other falls or is gone, and when the Duel ends', () => {
    const s = midBind(lock + 5);
    const gone = s.fighters.map((f, i) => (i === 1 ? { ...f, hp: 0 } : f));
    expect(resolveBinds(gone, [], s.tick, arenaOf(tuning, s.arena), tuning, () => undefined)[0]).toMatchObject({ special: PRIMED, action: { kind: 'Idle' } });
    let over: SimState = { ...s, duel: { status: 'Over', winner: 0, tick: s.tick } };
    for (let t = 0; t < 60; t++) over = step(over, [], tuning);
    expect(over.fighters.map((f) => f.action.kind)).toEqual(['Idle', 'Idle']);
  });

  it('cannot be switched off half way, nor acted out of', () => {
    let s = midBind(lock + 2);
    const all: Intent = { ...IDLE_INTENT, special: true, attack: true, jump: true, move: { x: 1, z: 0 }, face: 2 };
    for (let t = 0; t < 5; t++) s = step(s, [all, all], tuning);
    expect(s.fighters.every(isBind)).toBe(true);
    expect(s.fighters[0]!.special).toEqual(PRIMED);
  });

  it('plays out the same from the same state', () => {
    const s = midBind(lock + 2);
    const on = (from: SimState) => { for (let t = 0; t < 40; t++) from = step(from, [], tuning); return hashValue(from); };
    expect(on(JSON.parse(JSON.stringify(s)) as SimState)).toBe(on(s));
  });
});
