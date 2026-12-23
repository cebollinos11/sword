import { describe, expect, it } from 'vitest';
import { gradeOneItem, holdInventory, inventoryMods, startingInventory } from './inventory';
import { loadTuningData } from '../tuning';
import { NO_MODS, setMods } from './mods';
import { createInitialState, hashState, IDLE_INTENT, punchTimings, restore, secondsToTicks, snapshot, step, TICK_SECONDS, type FighterState, type Intent, type SimEvent, type SimState } from './index';

const tuning = loadTuningData();
const { punch, fighter, hitZones } = tuning;
const T = punchTimings(tuning, 'Arming Sword');

/** Fighter 0, Sheathed, `gap` in front of Fighter 1, who faces it (or turns its back). */
function facing(gap = 0.85, { weapon = 'Arming Sword', teams = [0, 1], sheathed = true }: { weapon?: string; teams?: number[]; sheathed?: boolean } = {}): SimState {
  const s = createInitialState(tuning, 1, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: gap }, facing: Math.PI }], [weapon, 'Longsword'], teams);
  return patch(s, 0, { sheathed });
}
const patch = (s: SimState, i: number, p: Partial<FighterState>): SimState => ({ ...s, fighters: s.fighters.map((f, j) => (j === i ? { ...f, ...p } : f)) });
const tick = (s: SimState, a: Partial<Intent> = {}, b: Partial<Intent> = {}): SimState => step(s, [{ ...IDLE_INTENT, ...a }, { ...IDLE_INTENT, ...b }], tuning);
/** Run `n` Ticks, collecting events. */
function run(s: SimState, n: number, a: (t: number) => Partial<Intent> = () => ({}), b: Partial<Intent> = {}): { s: SimState; events: SimEvent[]; states: SimState[] } {
  const events: SimEvent[] = [];
  const states: SimState[] = [];
  for (let t = 0; t < n; t++) {
    s = tick(s, a(t), b);
    events.push(...s.events);
    states.push(s);
  }
  return { s, events, states };
}
const press = (direction: Intent['direction'] = 'Right') => (t: number): Partial<Intent> => ({ attack: t === 0, direction });
const landed = (events: readonly SimEvent[]) => events.filter((e) => e.type === 'PunchLanded');
const hands = (events: readonly SimEvent[]) => events.flatMap((e) => (e.type === 'PunchPhase' && e.phase === 'Wind-up' ? [e.hand] : []));

describe('Punch', () => {
  it('attack while Sheathed Punches and leaves the Weapon in its slot; Block still Draws', () => {
    const { s, events } = run(facing(3), T.end + 3, press());
    expect(events.flatMap((e) => (e.type === 'PunchPhase' ? [e.phase] : []))).toEqual(['Wind-up', 'Release', 'Recovery']);
    expect(events.some((e) => e.type === 'AttackPhase' || e.type === 'Drawn')).toBe(false);
    expect(s.fighters[0]).toMatchObject({ action: { kind: 'Idle' }, sheathed: true });
    expect(tick(facing(3), { block: true }).fighters[0]!.action.kind).toBe('Draw');
  });

  it('an armed Fighter still Attacks', () => {
    expect(tick(facing(3, { sheathed: false }), { attack: true }).fighters[0]!.action.kind).toBe('Attack');
  });

  it('holds its Wind-up while attack is held, and Block then pulls it back into a Draw', () => {
    const held = run(facing(3), 60, () => ({ attack: true })).s;
    expect(held.fighters[0]!.action).toMatchObject({ kind: 'Punch', phase: 'Wind-up' });
    expect(tick(held).fighters[0]!.action).toMatchObject({ kind: 'Punch', phase: 'Release' });
    expect(tick(held, { attack: true, block: true }).fighters[0]!.action.kind).toBe('Draw');
  });

  it('a Left is the left fist, a Right the right, an Overhead or a Thrust the other one from the last', () => {
    let s = facing(3);
    const thrown: string[] = [];
    for (const d of ['Overhead', 'Thrust', 'Overhead', 'Left', 'Left', 'Thrust', 'Right', 'Overhead'] as const) {
      const r = run(s, T.end + 3, press(d));
      thrown.push(...hands(r.events));
      s = r.s;
    }
    expect(thrown).toEqual(['right', 'left', 'right', 'left', 'left', 'right', 'right', 'left']);
  });

  for (const direction of ['Left', 'Right'] as const) {
    for (const guard of ['Left', 'Right', 'Overhead', 'Thrust'] as const) {
      it(`a ${direction} lands through a ${guard} Block: damage only, the Block still up, the puncher not Staggered`, () => {
        const { s, events } = run(run(facing(), 20, undefined, { block: true, direction: guard }).s, T.end, press(direction), { block: true, direction: guard });
        const [hit, ...more] = landed(events);
        expect(more).toEqual([]);
        expect(hit).toMatchObject({ attacker: 0, defender: 1 });
        if (hit?.type !== 'PunchLanded') throw new Error('no Punch landed');
        expect(hit.damage).toBeCloseTo(punch.damage * hitZones[hit.zone].multiplier, 9);
        expect(s.fighters[1]!.hp).toBeCloseTo(fighter.maxHp - hit.damage, 9);
        expect(s.fighters[1]!.action).toMatchObject({ kind: 'Block', direction: guard });
        expect(events.some((e) => e.type === 'Block' || e.type === 'Stagger')).toBe(false);
      });
    }
  }

  it('goes through a shield too', () => {
    let s = createInitialState(tuning, 1, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: 0.85 }, facing: Math.PI }], ['Dagger', 'Sword and Shield']);
    s = run(patch(s, 0, { sheathed: true }), 40, undefined, { block: true }).s;
    const { s: end, events } = run(s, T.end, press(), { block: true });
    expect(landed(events)).toHaveLength(1);
    expect(end.fighters[1]!.action.kind).toBe('Block');
  });

  it("does not interrupt an Attack, which hits the puncher; nor can the Attack be a Chamber of it", () => {
    let s = facing();
    const events: SimEvent[] = [];
    for (let t = 0; t < 60; t++) {
      s = tick(s, { attack: t === 0, direction: 'Right' }, { attack: t === 5, direction: 'Left' });
      events.push(...s.events);
    }
    const at = (type: string) => events.findIndex((e) => e.type === type);
    expect(at('PunchLanded')).toBeGreaterThan(-1);
    expect(at('Hit')).toBeGreaterThan(at('PunchLanded'));
    expect(events.some((e) => e.type === 'Chamber')).toBe(false);
  });

  it('passes a teammate by, and whiffs at an enemy out of reach', () => {
    expect(landed(run(facing(0.85, { teams: [0, 0] }), T.end, press()).events)).toEqual([]);
    expect(landed(run(facing(1.6), T.end, press()).events)).toEqual([]);
  });

  it('every Weapon punches with the same reach, from either fist', () => {
    for (const weapon of Object.keys(tuning.weapons)) for (const d of ['Left', 'Right'] as const) expect(landed(run(facing(0.95, { weapon }), T.end, press(d)).events), `${weapon} ${d}`).toHaveLength(1);
  });

  it('fells a Fighter at no HP', () => {
    const { s, events } = run(patch(facing(), 1, { hp: 1 }), T.end, press());
    expect(events.find((e) => e.type === 'Death')).toMatchObject({ fighter: 1, cause: 'Hit' });
    expect(s.fighters[1]!.death?.blow).toMatchObject({ direction: 'Thrust', from: { z: expect.any(Number) } });
  });

  it('slows a runner evenly from its run to its drawn speed, and a flurry stays slowed', () => {
    const forward = { move: { x: 0, z: -1 }, face: Math.PI };
    const start = run(patch(facing(3), 0, { facing: Math.PI }), 5, () => forward).s;
    const { states } = run(start, 3, () => forward);
    const running = -(states[1]!.fighters[0]!.position.z - states[0]!.fighters[0]!.position.z) / TICK_SECONDS;
    expect(running).toBeCloseTo(fighter.walkSpeed * fighter.sheathedWalkFactor, 6);
    // Attack let go for one Tick in each Wind-up's hold, so it Releases, and held through Recovery, so the next follows.
    let s = start;
    const speeds: number[] = [];
    for (let t = 0; t < T.end * 2; t++) {
      const a = s.fighters[0]!.action;
      const next = tick(s, { ...forward, attack: a.kind !== 'Punch' || a.phase === 'Recovery' });
      speeds.push(-(next.fighters[0]!.position.z - s.fighters[0]!.position.z) / TICK_SECONDS);
      s = next;
    }
    const slow = secondsToTicks(punch.slowSeconds);
    for (let t = 1; t <= slow; t++) expect(speeds[t]!, `Tick ${t}`).toBeLessThanOrEqual(speeds[t - 1]! + 1e-9);
    expect(speeds[5]!).toBeGreaterThan(fighter.walkSpeed * 1.5);
    for (const v of speeds.slice(slow + 2)) expect(v).toBeCloseTo(fighter.walkSpeed, 6);
  });

  it('only gets back up to its run after punch.restSeconds without a Punch', () => {
    const rest = secondsToTicks(punch.restSeconds);
    const slow = secondsToTicks(punch.slowSeconds);
    expect(punch.restSeconds).toBe(1);
    // Runs sideways to and fro so it stays in the Arena; `again` throws another Punch on that Tick.
    const speeds = (n: number, again = -1): number[] => {
      let s = facing(3);
      return Array.from({ length: n }, (_, t) => {
        const next = tick(s, { move: { x: t % 40 < 20 ? 1 : -1, z: 0 }, attack: t === 0 || t === again });
        const v = Math.abs(next.fighters[0]!.position.x - s.fighters[0]!.position.x) / TICK_SECONDS;
        s = next;
        return v;
      });
    };
    const run = fighter.walkSpeed * fighter.sheathedWalkFactor;
    const once = speeds(T.end + rest + slow + 5);
    for (const v of once.slice(slow + 2, T.end + rest)) expect(v).toBeCloseTo(fighter.walkSpeed, 6);
    expect(once[T.end + rest + Math.floor(slow / 2)]!).toBeGreaterThan(fighter.walkSpeed * 1.1);
    expect(once[T.end + rest + Math.floor(slow / 2)]!).toBeLessThan(run);
    expect(once.at(-1)!).toBeCloseTo(run, 6);
    // A second Punch late in the rest starts it over.
    const again = T.end + rest - 5;
    for (const v of speeds(again + T.end + rest, again).slice(slow + 2)) expect(v).toBeCloseTo(fighter.walkSpeed, 6);
  });

  it("reads the Relics' damage but nothing the Weapon in its slot gives (its Grade)", () => {
    const relic = tuning.relics.find((r) => (r.effects.damage ?? 1) > 1)!;
    const bag = startingInventory('Longsword');
    const inventory = { ...bag, weapons: [{ ...bag.weapons[0]!, grade: 5 }], relics: [gradeOneItem(relic.name)] };
    expect(inventoryMods(tuning, inventory).damage).toBeGreaterThan(relic.effects.damage!);
    const s = facing(0.85, { weapon: 'Longsword' });
    const armed = patch({ ...s, fighters: s.fighters.map((f, i) => (i === 0 ? holdInventory(f, inventory, tuning) : f)) }, 0, { sheathed: true });
    const [hit] = landed(run(armed, T.end, press()).events);
    if (hit?.type !== 'PunchLanded') throw new Error('no Punch landed');
    expect(hit.damage).toBeCloseTo(punch.damage * hitZones[hit.zone].multiplier * relic.effects.damage!, 9);
  });

  it("reads both Fighters' other mods", () => {
    let s = facing();
    s = { ...s, fighters: [setMods(s.fighters[0]!, { ...NO_MODS, damage: 2 }, 100), setMods(s.fighters[1]!, { ...NO_MODS, damageTaken: 0.5 }, 100)] };
    const [hit] = landed(run(s, T.end, press()).events);
    if (hit?.type !== 'PunchLanded') throw new Error('no Punch landed');
    expect(hit.damage).toBeCloseTo(punch.damage * hitZones[hit.zone].multiplier, 9);
  });

  it('plays on the same from a snapshot taken mid-Punch', () => {
    const mid = run(facing(), 14, press()).s;
    expect(mid.fighters[0]!.action.kind).toBe('Punch');
    expect(hashState(run(restore(snapshot(mid)), 40).s)).toBe(hashState(run(mid, 40).s));
  });
});
