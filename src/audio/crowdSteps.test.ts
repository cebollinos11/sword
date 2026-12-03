import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { CHASE, GUARD, PATROL, runDuel, TICK_SECONDS, walk, type CrowdState, type MatchState, type WarbandState } from '../sim';
import type { FootstepCue, SoundCue } from './cues';
import { CROWD_WALK_MIN, crowdSteps, type CrowdStrides } from './crowdSteps';
import { SimAudio } from './listener';
import type { Ears } from './spatial';

const tuning = loadTuningData();
const steps = tuning.audio.steps;
const { stride, range, perWarband, mass, hurry } = steps.crowd;
const ears: Ears = { position: { x: 0, y: 1.2, z: 0 }, right: { x: 1, z: 0 }, fighter: 0, team: 0 };

interface Soldier {
  x: number;
  z: number;
  vx?: number;
  vz?: number;
  squad?: number;
  slot?: number;
  alive?: number;
}
/** A Crowd of just what the footsteps read: the Soldiers (Team 1) and each Warband's mode. Absent `modes`: a Battle (no Warbands). */
const crowdOf = (soldiers: readonly Soldier[], modes?: readonly number[]): CrowdState =>
  ({
    x: soldiers.map((s) => s.x),
    z: soldiers.map((s) => s.z),
    vx: soldiers.map((s) => s.vx ?? 0),
    vz: soldiers.map((s) => s.vz ?? 0),
    squad: soldiers.map((s) => s.squad ?? 0),
    slot: soldiers.map((s) => s.slot ?? -1),
    alive: soldiers.map((s) => s.alive ?? 1),
    team: soldiers.map(() => 1),
    hp: soldiers.map(() => 50),
    sizeHeight: soldiers.map(() => 1),
    sizeThick: soldiers.map(() => 1),
    ...(modes && { warbands: { mode: modes } as unknown as WarbandState }),
  }) as unknown as CrowdState;
/** The Crowd one Tick on: each Soldier moved by its velocity. */
const advance = (c: CrowdState): CrowdState => ({ ...c, x: c.x.map((x, i) => x + c.vx[i]! * TICK_SECONDS), z: c.z.map((z, i) => z + c.vz[i]! * TICK_SECONDS) });

/** `ticks` Ticks of the Crowd moving on from `start` (`change` alters it each Tick); every footfall heard, with its Tick. */
function listen(start: CrowdState, ticks: number, change: (c: CrowdState, t: number) => CrowdState = (c) => c, at: Ears | null = ears) {
  let prev = start;
  let carry: CrowdStrides | null = null;
  const heard: { t: number; cue: FootstepCue }[] = [];
  for (let t = 0; t < ticks; t++) {
    const now = change(advance(prev), t);
    const out = crowdSteps(prev, now, carry, at, steps);
    carry = out.carry;
    for (const cue of out.cues) heard.push({ t, cue });
    prev = now;
  }
  return heard;
}
const WALK = tuning.battle.crowd.walkSpeed;

describe('Crowd footsteps: from distance walked', () => {
  it("a Soldier's stride is a Fighter's at the Crowd's walk speed", () => {
    const run = runDuel(tuning, { placements: [{ position: { x: 0, z: -10 }, facing: 0 }, { position: { x: 8, z: 0 }, facing: 0 }], a: walk(240, { x: 0, z: 1 }), ticks: 240 });
    const at = run.events.filter((e) => e.type === 'Step' && e.fighter === 0 && e.tick > 60).map((e) => run.states[e.tick]!.fighters[0]!.position.z);
    const gap = (at[at.length - 1]! - at[0]!) / (at.length - 1);
    expect(tuning.fighter.walkSpeed).toBe(WALK);
    expect(stride).toBeCloseTo(gap, 2);
  });

  it('a walking Soldier steps once a stride, left and right in turn, from where it is', () => {
    const ticks = Math.round(10 / WALK / TICK_SECONDS);
    const heard = listen(crowdOf([{ x: 3, z: 0, vz: WALK }], [PATROL]), ticks);
    expect(heard.length).toBeGreaterThanOrEqual(Math.floor(10 / stride) - 1);
    expect(heard.length).toBeLessThanOrEqual(Math.ceil(10 / stride));
    heard.forEach(({ cue }, k) => {
      expect(cue).toMatchObject({ sound: 'Footstep', soldier: 0, team: 1, pace: 'walk', stride, flat: true });
      if (k > 0) expect(cue.foot).not.toBe(heard[k - 1]!.cue.foot);
    });
    expect(heard[heard.length - 1]!.cue.at!.z).toBeGreaterThan(8);
  });

  it('a faster Soldier steps more often', () => {
    const slow = listen(crowdOf([{ x: 3, z: 0, vz: WALK * 0.5 }], [PATROL]), 240).length;
    const fast = listen(crowdOf([{ x: 3, z: 0, vz: WALK }], [PATROL]), 240).length;
    expect(fast).toBeGreaterThan(slow * 1.7);
  });

  it('a Soldier standing (a guard at its post, or nudged slower than a walk) is silent', () => {
    expect(listen(crowdOf([{ x: 3, z: 0 }], [GUARD]), 240)).toEqual([]);
    expect(listen(crowdOf([{ x: 3, z: 0, vx: CROWD_WALK_MIN * 0.9 }], [GUARD]), 600)).toEqual([]);
  });

  it('a Warband in Formation does not step in lock-step', () => {
    const rank = crowdOf([0, 1, 2].map((k) => ({ x: k - 1, z: 4, vz: WALK })), [PATROL]);
    const first = [0, 1, 2].map((i) => listen(rank, 60).find((h) => h.cue.soldier === i)!.t);
    expect(new Set(first).size).toBe(3);
  });

  it('in a Battle (no Warbands) the Crowd makes no footsteps: the din carries it', () => {
    expect(listen(crowdOf([{ x: 3, z: 0, vz: WALK }]), 240)).toEqual([]);
  });

  it('fallen and promoted Soldiers make none; one back in the Crowd starts its stride afresh', () => {
    expect(listen(crowdOf([{ x: 3, z: 0, vz: WALK, alive: 0 }], [PATROL]), 240)).toEqual([]);
    expect(listen(crowdOf([{ x: 3, z: 0, vz: WALK, slot: 2 }], [PATROL]), 240)).toEqual([]);
    // Promoted for its first 100 Ticks, then demoted (put back where its Fighter was: a jump in place): no step on the way back in.
    const back = listen(crowdOf([{ x: 3, z: 0, vz: WALK }], [PATROL]), 200, (c, t) => (t < 100 ? { ...c, slot: [1] } : t === 100 ? { ...c, slot: [-1], z: [c.z[0]! + 5] } : c));
    expect(back.length).toBeGreaterThan(0);
    expect(back[0]!.t).toBeGreaterThan(101);
  });

  it('nothing is heard with no ears, or beyond range', () => {
    expect(listen(crowdOf([{ x: 3, z: 0, vz: WALK }], [PATROL]), 240, undefined, null)).toEqual([]);
    expect(listen(crowdOf([{ x: range + 3, z: 0, vz: WALK }], [PATROL]), 240)).toEqual([]);
  });
});

describe('Crowd footsteps: only the ones that tell the Player something', () => {
  /** A 12-Soldier Warband walking across in front of the ears, in a column 1 m apart, the first 4 m off. */
  const column = (mode: number) => crowdOf(Array.from({ length: 12 }, (_, k) => ({ x: -3, z: 4 + k, vx: WALK })), [mode]);

  it('of a big Warband, only its nearest few step, louder for the many moving behind them', () => {
    const heard = listen(column(PATROL), 240);
    const who = new Set(heard.map((h) => h.cue.soldier));
    expect(who).toEqual(new Set([0, 1, 2].slice(0, perWarband)));
    const louder = Math.min(mass, 1 + Math.log2(12 / perWarband));
    for (const { cue } of heard) expect(cue.level).toBeCloseTo(louder, 9);
  });

  it('a small Warband is not made louder', () => {
    const pair = crowdOf([{ x: 3, z: 0, vz: WALK }, { x: 4, z: 0, vz: WALK }], [PATROL]);
    for (const { cue } of listen(pair, 240)) expect(cue.level).toBeUndefined();
  });

  it('each Warband is heard apart: two Warbands give up to twice as many steppers', () => {
    const two = crowdOf(
      [...Array.from({ length: 6 }, (_, k) => ({ x: -3, z: 4 + k, vx: WALK, squad: 0 })), ...Array.from({ length: 6 }, (_, k) => ({ x: 5, z: -4 - k, vx: WALK, squad: 1 }))],
      [PATROL, GUARD],
    );
    const who = new Set(listen(two, 240).map((h) => h.cue.soldier));
    expect(who.size).toBe(2 * perWarband);
  });

  it('a chasing Warband sounds as a run, louder: a hunt, not a patrol', () => {
    const hunt = listen(column(CHASE), 240);
    expect(hunt.length).toBeGreaterThan(0);
    const louder = Math.min(mass, 1 + Math.log2(12 / perWarband)) * hurry;
    for (const { cue } of hunt) {
      expect(cue.pace).toBe('run');
      expect(cue.level).toBeCloseTo(louder, 9);
    }
    // The same Soldiers, the same rate: only how it sounds changes.
    expect(hunt.length).toBe(listen(column(PATROL), 240).length);
  });

  it("a Tick's footfalls come nearest first", () => {
    const wide = crowdOf(Array.from({ length: 24 }, (_, k) => ({ x: (k % 2 ? -1 : 1) * (2 + k), z: 0, vz: WALK, squad: k })), new Array<number>(24).fill(PATROL));
    let prev = wide;
    let carry: CrowdStrides | null = null;
    let checked = 0;
    for (let t = 0; t < 120; t++) {
      const now = advance(prev);
      const out = crowdSteps(prev, now, carry, ears, steps);
      carry = out.carry;
      const d = out.cues.map((c) => Math.hypot(c.at!.x, c.at!.z));
      for (let k = 1; k < d.length; k++, checked++) expect(d[k]).toBeGreaterThanOrEqual(d[k - 1]!);
      prev = now;
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe('Crowd footsteps through SimAudio', () => {
  /** A Match whose Duel holds only `crowd` (all the listener reads of it here). */
  const matchAt = (tick: number, crowd: CrowdState): MatchState => ({ tick, events: [], duel: { events: [], fighters: [], crowd, arena: 'library' } }) as unknown as MatchState;

  it('a Floor heard Tick by Tick plays its Warbands walking', () => {
    const played: SoundCue[] = [];
    const audio = new SimAudio({ play: (cue) => played.push(cue) }, tuning);
    audio.setEars(ears);
    let c = crowdOf([{ x: 3, z: 0, vz: WALK }], [PATROL]);
    for (let t = 1; t <= 120; t++) {
      c = advance(c);
      audio.onMatchTick(matchAt(t, c));
    }
    const footsteps = played.filter((p): p is FootstepCue => p.sound === 'Footstep');
    expect(footsteps.length).toBeGreaterThan(5);
    expect(footsteps.every((f) => f.soldier === 0)).toBe(true);
  });
});

describe("Crowd footsteps: a Warband's promoted Soldiers count in its few", () => {
  /** A Fighter for Soldier `index`, standing at (x, z). */
  const fighterAt = (x: number, z: number, index: number) => ({ position: { x, z }, soldier: { index } }) as unknown as MatchState['duel']['fighters'][number];

  it('of a Warband with Soldiers promoted near the ears, only its nearest few step, Fighters or not', () => {
    // Soldiers 0 to 4 promoted (Fighters 1 to 5, near), 5 to 9 in the Crowd (further), all one Warband, all moving.
    const soldiers: Soldier[] = Array.from({ length: 10 }, (_, i) => ({ x: 2 + i, z: 0, vz: WALK, slot: i < 5 ? i + 1 : -1 }));
    const fighters = [fighterAt(0, 0, -1), ...soldiers.slice(0, 5).map((s, i) => fighterAt(s.x, s.z, i))];
    const before = crowdOf(soldiers, [PATROL]);
    const out = crowdSteps(before, advance(before), null, ears, steps, undefined, { fighters, moving: () => true });
    expect([...out.heardFighters.keys()].sort()).toEqual([1, 2, 3].slice(0, perWarband));
    // Ten moving in range: louder, as a big Warband is.
    for (const level of out.heardFighters.values()) expect(level).toBeCloseTo(Math.min(mass, 1 + Math.log2(10 / perWarband)));
    // The Crowd's own Soldiers are all further than the promoted: none of them steps.
    expect(out.cues).toEqual([]);
    // Promoted Fighters standing still leave the nearest Crowd Soldiers to be heard.
    const still = crowdSteps(before, advance(before), null, ears, steps, undefined, { fighters, moving: () => false });
    expect(still.heardFighters.size).toBe(0);
  });
});

describe('SimAudio: a Fighter steps only while its body moves', () => {
  /** A Match state of one Duel with these Fighters' positions and actions, and these Step events. */
  const matchOf = (tick: number, at: readonly { x: number; z: number; kind?: string }[], stepping: readonly number[]): MatchState =>
    ({
      tick,
      events: [],
      duel: {
        tick,
        arena: 'library',
        fighters: at.map((p, i) => ({ position: { x: p.x, z: p.z }, y: 0, team: i, action: { kind: p.kind ?? 'Idle' } })),
        events: stepping.map((fighter) => ({ type: 'Step', fighter, foot: 'left', position: { x: at[fighter]!.x, z: at[fighter]!.z }, pace: 'walk', stride: 0.6 })),
      },
    }) as unknown as MatchState;

  it('a Fighter turning on the spot or settling after a stop is not heard; walking, it is; in a fight only at a stride’s pace', () => {
    const played: SoundCue[] = [];
    const audio = new SimAudio({ play: (c) => played.push(c) }, tuning);
    const { speed, fighting } = steps.moving;
    const per = (v: number) => v * TICK_SECONDS;
    let x0 = 0;
    let x1 = 0;
    const tickOf = (t: number, v0: number, v1: number, kind1: string, stepping: number[]) => {
      x0 += per(v0);
      x1 += per(v1);
      audio.onMatchTick(matchOf(t, [{ x: x0, z: 0 }, { x: x1, z: 5, kind: kind1 }], stepping), tuning);
    };
    // Standing (a turn in place): the steps are silent.
    for (let t = 1; t <= 10; t++) tickOf(t, 0, 0, 'Idle', t === 10 ? [0, 1] : []);
    expect(played.filter((c) => c.sound === 'Footstep')).toEqual([]);
    // Fighter 0 walks slowly, above `speed`; Fighter 1 shuffles at that pace in an Attack, under `fighting`: only Fighter 0 is heard.
    const slow = (speed + fighting) / 2;
    for (let t = 11; t <= 20; t++) tickOf(t, slow, slow, 'Attack', t === 20 ? [0, 1] : []);
    expect(played.filter((c) => c.sound === 'Footstep').map((c) => (c.sound === 'Footstep' ? c.fighter : -1))).toEqual([0]);
    // Fighter 1 lunges: heard.
    for (let t = 21; t <= 30; t++) tickOf(t, 0, fighting * 2, 'Attack', t === 30 ? [1] : []);
    expect(played.filter((c) => c.sound === 'Footstep')).toHaveLength(2);
    // Both stopped for longer than `seconds`: the feet settling are not heard.
    for (let t = 31; t <= 45; t++) tickOf(t, 0, 0, 'Idle', t === 45 ? [0, 1] : []);
    expect(played.filter((c) => c.sound === 'Footstep')).toHaveLength(2);
  });

  it("of the listener's allies only the nearest moving one is heard", () => {
    const played: SoundCue[] = [];
    const audio = new SimAudio({ play: (c) => played.push(c) }, tuning);
    audio.setEars({ position: { x: 0, y: 1.2, z: 0 }, right: { x: 1, z: 0 }, fighter: 0, team: 0 });
    const at = (t: number) => [0, 3, 6].map((z) => ({ x: t * WALK * TICK_SECONDS, z }));
    const state = (t: number, stepping: number[]) => {
      const m = matchOf(t, at(t), stepping);
      // All three on Team 0: Fighter 0 is the listener, 1 and 2 its allies, 1 the nearer.
      return { ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f) => ({ ...f, team: 0 })) } } as MatchState;
    };
    for (let t = 1; t <= 10; t++) audio.onMatchTick(state(t, t === 10 ? [1, 2] : []), tuning);
    expect(steps.allies).toBe(1);
    expect(played.filter((c) => c.sound === 'Footstep').map((c) => (c.sound === 'Footstep' ? c.fighter : -1))).toEqual([1]);
  });
});
