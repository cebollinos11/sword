/** The Wall Slam (ADR 0041): whatever drives a knocked-down body into a Wall, the Wall hurts it, once, for whoever sent it there. */
import { describe, expect, it } from 'vitest';
import { loadTuningData, type ArenaGeometry, type HoldSpecial, type TuningData } from '../tuning';
import { knockdown } from './actions';
import { createInitialState, hold, runScript, wait, type FighterState, type Placement, type ScriptRun, type SimEvent, type Track } from './index';
import { startSlide } from './slide';
import { wholeSpecials } from './wholeSpecials.testdata';

const base = wholeSpecials(loadTuningData());
const R = base.fighter.radius;
const WALL = 3;
const MAX = base.fighter.maxHp;
const { wallSlamDamage: SLAM, knockdownDamage: KICK, wallSlamSpeed: SPEED } = base.kick;
const corner = (x: number, z: number) => ({ x, y: 0, z });
const place = (name: string, top?: number): ArenaGeometry => ({
  name,
  walk: [{ id: 'floor', points: [corner(-40, -40), corner(-40, 40), corner(40, 40), corner(40, -40)] }],
  walls: top === undefined ? [] : [{ id: 'w', a: { x: -50, z: WALL }, b: { x: 50, z: WALL }, bottom: 0, top }],
  spawns: [],
});
const tuning: TuningData = { ...base, arenas: { ...base.arenas, walled: place('walled', 3), open: place('open') } };
const at = (z: number, facing = 0, x = 0): Placement => ({ position: { x, z }, facing });
interface Scene { readonly places: readonly Placement[]; readonly tracks?: readonly Track[]; readonly teams?: readonly number[]; readonly weapons?: readonly string[]; readonly arena?: string; readonly ticks?: number; readonly change?: (f: FighterState, i: number) => FighterState }
function play({ places, tracks = [], teams = [0, 1, 1], weapons = [], arena = 'walled', ticks = 200, change = (f) => f }: Scene): ScriptRun {
  const s = createInitialState(tuning, 1, places, weapons, teams.slice(0, places.length), arena);
  return runScript(tuning, { ...s, fighters: s.fighters.map(change) }, tracks, ticks);
}
const of = <K extends SimEvent['type']>(run: ScriptRun, type: K) => run.events.filter((e): e is Extract<SimEvent, { type: K }> & { tick: number } => e.type === type);
/** Fighter 1 knocked down and pushed at `v` (by Fighter 0, far behind), `gap` from the Wall. */
const pushed = (vx: number, vz: number, gap = 0.2, more: Partial<FighterState> = {}, scene: Partial<Scene> = {}) =>
  play({ places: [at(-9), at(WALL - R - gap, Math.PI)], change: (f, i) => (i === 1 ? { ...f, ...knockdown(), slide: { vx, vz, ticks: 24 }, knockedBy: 0, ...more } : f), ...scene });
const kick = (gap: number, move = 0.2, scene: Partial<Scene> = {}) =>
  play({ places: [at(WALL - R - gap - 0.95), at(WALL - R - gap, Math.PI)], tracks: [hold(1, { kick: true }), hold(40, { move: { x: move, z: 0 } })], ...scene });

describe('a Wall Slam', () => {
  it('a Kick into a Wall: its own damage and the Wall\'s, once, and the push ends there', () => {
    for (const gap of [0, 0.05, 0.4, 0.9]) {
      const run = kick(gap);
      const slams = of(run, 'WallSlam');
      expect(slams, `gap ${gap}`).toMatchObject([{ attacker: 0, defender: 1, damage: SLAM, normal: { x: expect.closeTo(0, 6) as number, z: expect.closeTo(-1, 6) as number } }]);
      expect(slams[0]!.point.z).toBeCloseTo(WALL, 1);
      expect(run.final.fighters[1]!.hp).toBe(MAX - KICK - SLAM);
      expect(run.states.find((s) => s.tick === slams[0]!.tick)!.fighters[1]!.slide).toBeUndefined();
    }
  });

  it('not from too far off, nor in the open, nor by a Shove', () => {
    for (const run of [kick(1.45), kick(0.2, 0.2, { arena: 'open' }), kick(0.1, 0)]) {
      expect(of(run, 'KickLanded')).toHaveLength(1);
      expect(of(run, 'WallSlam')).toEqual([]);
    }
  });

  it('counts only the speed straight into the Wall', () => {
    expect(of(pushed(0, SPEED - 0.5, 0), 'WallSlam')).toEqual([]);
    expect(of(pushed(9, SPEED - 0.5, 0), 'WallSlam')).toEqual([]);
    expect(of(pushed(0, -9, 0), 'WallSlam')).toEqual([]);
    expect(of(pushed(4, SPEED + 1, 0), 'WallSlam')).toHaveLength(1);
    // However fast, it is never driven through before it slams.
    expect(of(pushed(0, 500, 1), 'WallSlam')).toHaveLength(1);
  });

  it('in the air: it drops down the Wall\'s face', () => {
    const run = pushed(0, 0, 0.3, { y: 1, slide: undefined, air: { vx: 0, vz: 5, vy: 2, peakY: 1, ticks: 0, jumped: false } });
    const [slam] = of(run, 'WallSlam');
    expect(of(run, 'WallSlam')).toHaveLength(1);
    expect(run.states.find((s) => s.tick === slam!.tick)!.fighters[1]!.air).toMatchObject({ vx: 0, vz: 0 });
    expect(run.final.fighters[1]!.position.z).toBeCloseTo(WALL - R, 2);
  });

  it('a kill by the Wall is the pusher\'s; a teammate is stopped but not hurt; an Aegis absorbs it', () => {
    const killed = pushed(0, 7, 0.2, { hp: SLAM });
    expect(killed.final.fighters[1]!.death).toMatchObject({ cause: 'Hit' });
    expect(of(killed, 'Death')[0]!.tick).toBe(of(killed, 'WallSlam')[0]!.tick);
    const mate = pushed(0, 7, 0.2, {}, { teams: [0, 0] });
    expect(of(mate, 'WallSlam')).toMatchObject([{ damage: 0 }]);
    expect(mate.final.fighters[1]!.hp).toBe(MAX);
    const aegis = pushed(0, 7, 0.2, { special: { name: 'Aegis', until: 999, weapon: 'Longsword' } }, { weapons: ['Longsword', 'Longsword'] });
    expect(of(aegis, 'WallSlam')).toMatchObject([{ damage: 0, absorbed: expect.anything() as unknown }]);
    expect(aegis.final.fighters[1]!.hp).toBe(MAX);
  });

  it('one bowled over into the Wall is slammed for whoever began it', () => {
    const run = play({ places: [at(-9), at(1.2, Math.PI), at(WALL - R - 0.3, Math.PI)], change: (f, i) => (i === 1 ? { ...f, ...knockdown(), slide: startSlide(0, 1, 2, 24), knockedBy: 0 } : f) });
    expect(of(run, 'ChainKnockdown')).toHaveLength(1);
    expect(of(run, 'WallSlam').filter((e) => e.defender === 2)).toMatchObject([{ attacker: 0, damage: SLAM }]);
  });

  it('thrown at a Wall by either hold: the Wall and the Landing both', () => {
    const cases = [['Hook and Fling', false, Math.PI], ['Suplex', true, 0]] as const;
    for (const [name, sheathed, facing] of cases) {
      const { landDamage } = tuning.specials.specials[name] as HoldSpecial;
      const z = WALL - 1.5;
      const run = play({ places: [at(z, facing), at(z + Math.cos(facing), facing + Math.PI)], weapons: ['Halberd', 'Longsword'], tracks: [[...hold(1, { special: true }), ...wait(100), ...hold(2, { attack: true })]], ticks: 420, change: (f, i) => (i === 0 ? { ...f, sheathed } : f) });
      expect(of(run, 'Grab'), name).toHaveLength(1);
      expect(of(run, 'WallSlam'), name).toMatchObject([{ attacker: 0, defender: 1, damage: SLAM, thrown: true }]);
      expect(of(run, 'Slam'), name).toHaveLength(1);
      expect(run.final.fighters[1]!.hp, name).toBe(MAX - SLAM - landDamage);
    }
  });
});
