import { describe, expect, it } from 'vitest';
import { hasShield, loadTuningData, throwableTuning, type ArenaGeometry } from '../tuning';
import type { SimEvent } from './events';
import { createInitialState, IDLE_INTENT, step, withThrowable, type Intent, type Placement, type SimState } from './index';
import { sinceBeat } from './lodged';

/** The Explosive Ace (docs/plans/explosive-ace.md): a slow homing card that sticks where it lands, counts down and explodes. */

const base = loadTuningData();
const corner = (x: number, z: number) => ({ x, y: 0, z });
const field = (walls: ArenaGeometry['walls'] = []): ArenaGeometry => ({ name: 'contact', walk: [{ id: 'floor', points: [corner(-60, -60), corner(-60, 60), corner(60, 60), corner(60, -60)] }], walls, spawns: [] });
const on = (arena: ArenaGeometry) => ({ ...base, arenas: { ...base.arenas, contact: arena } });
const tuning = on(field());
const ACE = 'Explosive Ace';
const kind = throwableTuning(tuning, ACE);
const { radius, fuse } = kind.blast!;
const SHIELD = Object.keys(tuning.weapons).find((w) => hasShield(tuning, w))!;

interface At {
  readonly x: number;
  readonly z: number;
  readonly team: number;
  readonly weapon?: string;
}
type Acts = (s: SimState) => Record<number, Partial<Intent>>;

/** The thrower (Fighter 0, team 0) at the origin facing +z, and the `others`, facing back. */
function lineup(others: readonly At[], t = tuning): SimState {
  const placements: Placement[] = [{ position: { x: 0, z: 0 }, facing: 0 }, ...others.map(({ x, z }) => ({ position: { x, z }, facing: Math.PI }))];
  const s = createInitialState(t, 1, placements, ['Arming Sword', ...others.map((o) => o.weapon ?? 'Arming Sword')], [0, ...others.map((o) => o.team)], 'contact');
  return { ...s, fighters: s.fighters.map((f, i) => (i === 0 ? withThrowable(f, ACE, t) : f)) };
}
/** Step until `done` (or throw), with every event on the way. */
function until(s: SimState, done: (s: SimState) => boolean, acts: Acts = () => ({}), t = tuning, most = 600): { s: SimState; events: SimEvent[]; ticks: number } {
  const events: SimEvent[] = [];
  for (let ticks = 1; ticks <= most; ticks++) {
    const extra = acts(s);
    s = step(s, s.fighters.map((_, i) => ({ ...IDLE_INTENT, ...extra[i] })), t);
    events.push(...s.events);
    if (done(s)) return { s, events, ticks };
  }
  throw new Error('it never came');
}
const of = <T extends SimEvent['type']>(events: readonly SimEvent[], type: T) => events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);
const thrown = (others: readonly At[], t = tuning) => until(lineup(others, t), (s) => s.daggers.length > 0, () => ({ 0: { throw: true } }), t).s;
const has = (type: SimEvent['type']) => (s: SimState) => s.events.some((e) => e.type === type);
const stuck = (s: SimState) => s.lodged !== undefined;
const blocking: Acts = () => ({ 1: { block: true, direction: 'Overhead' } });

describe('the Explosive Ace', () => {
  it('sticks in whom it Hits, who stays on its feet, goes along with it, and knocks down all near it when its time is up', () => {
    const hit = until(thrown([{ x: 0, z: 5, team: 1 }, { x: 0.9, z: 6.2, team: 1 }, { x: 8, z: 8, team: 1 }]), stuck);
    expect(of(hit.events, 'DaggerHit')).toHaveLength(1);
    expect(of(hit.events, 'Blast')).toHaveLength(0);
    expect(hit.s.fighters[1]!.action.kind).toBe('Idle');
    expect(hit.s.fighters[1]!.hp).toBeLessThan(hit.s.fighters[1]!.maxHp);
    // Walking off aside, it takes the card with it.
    const walked = until(hit.s, (s) => s.tick === hit.s.tick + 60, () => ({ 1: { move: { x: -1, z: 0 } } })).s;
    const { position: p } = walked.fighters[1]!;
    expect(p.x).toBeLessThan(-0.5);
    expect(Math.hypot(walked.lodged![0]!.dagger.position.x - p.x, walked.lodged![0]!.dagger.position.z - p.z)).toBeLessThan(0.6);
    const off = until(hit.s, has('Blast'));
    expect(off.ticks).toBe(fuse);
    expect(off.s.lodged).toBeUndefined();
    expect(off.s.fighters.map((f) => f.action.kind === 'Knockdown')).toEqual([false, true, true, false]);
    expect(of(off.events, 'DaggerHit').every((e) => e.splash)).toBe(true);
  });

  it('spares neither its thrower nor its teammates, though it flies past them', () => {
    const hit = until(thrown([{ x: 0, z: 4, team: 1 }, { x: 0, z: 2, team: 0 }]), stuck);
    expect(of(hit.events, 'DaggerHit').map((e) => e.defender)).toEqual([1]);
    const off = until(hit.s, has('Blast'), (s) => ({ 1: { move: { x: 0, z: s.fighters[1]!.position.z > 1 ? -1 : 0 } } }));
    expect(of(off.events, 'DaggerHit').map((e) => e.defender).sort()).toEqual([0, 1, 2]);
  });

  it('lodges in a Wall, and explodes there', () => {
    const t = on(field([{ id: 'w', a: { x: -5, z: 6 }, b: { x: 5, z: 6 }, bottom: 0, top: 3 }]));
    const hit = until(thrown([{ x: 40, z: 0, team: 1 }], t), stuck, undefined, t);
    expect(hit.s.lodged![0]!.on).toBeUndefined();
    expect(hit.s.lodged![0]!.dagger.position.z).toBeCloseTo(5.9, 3);
    expect(until(hit.s, has('Blast'), undefined, t).ticks).toBe(fuse);
  });

  it('is turned aside for good by a Block raised since it was thrown', () => {
    const met = until(thrown([{ x: 0, z: 5, team: 1 }]), has('DaggerBlocked'), blocking);
    expect(met.s.lodged).toBeUndefined();
    expect(met.s.daggers).toHaveLength(0);
    expect(of(until(met.s, (s) => s.tick === met.s.tick + fuse! + 5).events, 'Blast')).toHaveLength(0);
  });

  it('goes through a Block up since before it was thrown', () => {
    const up = until(lineup([{ x: 0, z: 5, team: 1 }]), (s) => s.daggers.length > 0, () => ({ 0: { throw: true }, ...blocking(lineup([])) })).s;
    expect(of(until(up, stuck, blocking).events, 'DaggerHit')).toHaveLength(1);
  });

  describe('Blocked by a shield', () => {
    const shielded = () => until(thrown([{ x: 0, z: 5, team: 1, weapon: SHIELD }]), stuck, blocking);

    it('sticks in it, and explodes as usual on its bearer', () => {
      const met = shielded();
      expect(of(met.events, 'DaggerBlocked')[0]).toMatchObject({ defender: 1, lodged: true });
      expect(met.s.fighters[1]!.hp).toBe(met.s.fighters[1]!.maxHp);
      expect(met.s.lodged![0]!.on).toMatchObject({ fighter: 1, shield: SHIELD });
      const off = until(met.s, has('Blast'), blocking);
      expect(off.ticks).toBe(fuse);
      expect(off.s.fighters[1]!.action.kind).toBe('Knockdown');
    });

    it('explodes at once as the shield is put away, or another Weapon taken up', () => {
      const met = until(shielded().s, (s) => s.fighters[1]!.action.kind === 'Idle');
      const off = until(met.s, has('Blast'), () => ({ 1: { sheathe: true } }));
      expect(off.ticks).toBeLessThanOrEqual(2);
      const swapped = { ...met.s, fighters: met.s.fighters.map((f, i) => (i === 1 ? { ...f, weapon: 'Longsword' } : f)) };
      expect(until(swapped, has('Blast')).ticks).toBe(1);
    });
  });

  it('homes on an enemy who sidesteps', () => {
    const met = until(thrown([{ x: 0, z: 7, team: 1 }]), stuck, () => ({ 1: { move: { x: 1, z: 0 } } }));
    expect(met.s.lodged![0]!.on).toMatchObject({ fighter: 1 });
    expect(Math.abs(met.s.fighters[1]!.position.x)).toBeGreaterThan(0.5);
  });

  it('explodes in mid-air if it meets nothing', () => {
    const off = until(thrown([{ x: 0, z: 50, team: 1 }]), has('Blast'));
    expect(off.s.lodged).toBeUndefined();
    expect(Math.hypot(off.s.fighters[0]!.position.x, of(off.events, 'Blast')[0]!.point.z)).toBeGreaterThan(20);
  });

  it('beats faster as it runs out, and reaches no further than its radius', () => {
    const beats = Array.from({ length: fuse! }, (_, k) => fuse! - k).filter((left) => sinceBeat(left) === 0);
    const gaps = beats.slice(1).map((b, k) => beats[k]! - b);
    expect(beats[0]).toBe(fuse);
    expect(gaps).toEqual([...gaps].sort((a, b) => b - a));
    const near = until(thrown([{ x: 0, z: 5, team: 1 }, { x: radius + 1.5, z: 5, team: 1 }]), stuck);
    expect(until(near.s, has('Blast')).s.fighters[2]!.hp).toBe(near.s.fighters[2]!.maxHp);
  });
});
