import { describe, expect, it } from 'vitest';
import { loadTuningData, withWeapon, type TuningData } from '../tuning';
import { swordWhirls } from '../sim/whirlwindWeapons.testdata';
import { attack, createCrowd, createInitialState, createMatch, hold, IDLE_INTENT, runDuel, step, stepMatch, whirlwindTimings, type CrowdState, type MatchState, type SimEvent, type SimState } from '../sim';
import type { SoundCue } from './cues';
import { SimAudio } from './listener';

const tuning = swordWhirls(loadTuningData());

/** A SoundPlayer that records what it was asked to play. */
function recorder() {
  const played: SoundCue['sound'][] = [];
  return { played, play: (cue: SoundCue) => played.push(cue.sound) };
}

const swingEvent: SimEvent = { type: 'AttackPhase', fighter: 0, direction: 'Overhead', phase: 'Release' };

describe('SimAudio', () => {
  it('plays the sounds of every Tick a loop steps through', () => {
    const player = recorder();
    const audio = new SimAudio(player);
    const run = runDuel(tuning, { distance: 1.3, a: attack('Overhead'), b: hold(120, { block: true, direction: 'Overhead' }) });
    for (const s of run.states) audio.onTick(s.tick, s.events);
    // (The swing's step in and back sounds as well.)
    expect(player.played.filter((s) => s !== 'Footstep')).toEqual(['Swing', 'Block']);
  });

  it('hears a flail’s whirl with the Tuning Data it was given, the same whooshes after a scrub back, and none without', () => {
    const run = runDuel(tuning, { placements: [{ position: { x: 0, z: 0 }, facing: 0 }], weapons: ['Flail'], a: attack('Left', 200) });
    const heard = (audio: SimAudio, player: ReturnType<typeof recorder>) => {
      for (const s of run.states) audio.onTick(s.tick, s.events, s);
      return player.played.filter((p) => p === 'Whirl').length;
    };
    const player = recorder();
    const audio = new SimAudio(player, tuning);
    const first = heard(audio, player);
    expect(first).toBeGreaterThan(5);
    audio.seek(-1);
    expect(heard(audio, player)).toBe(2 * first);
    const plain = recorder();
    expect(heard(new SimAudio(plain), plain)).toBe(0);
  });

  it('plays a Tick only once, even if it is simulated again (rollback re-simulation)', () => {
    const player = recorder();
    const audio = new SimAudio(player);
    audio.onTick(10, [swingEvent]);
    audio.onTick(8, []);
    audio.onTick(9, []);
    audio.onTick(10, [swingEvent]);
    audio.onTick(11, [swingEvent]);
    expect(player.played).toEqual(['Swing', 'Swing']);
  });

  it('after a seek (scrub, restart, new Duel), plays the Ticks that follow it', () => {
    const player = recorder();
    const audio = new SimAudio(player);
    audio.onTick(50, [swingEvent]);
    audio.seek(0);
    audio.onTick(1, [swingEvent]);
    expect(player.played).toEqual(['Swing', 'Swing']);
  });

  it('in a Match, plays the swings and Hits of every Duel, though each Duel counts its Ticks from 0', () => {
    const decisive: TuningData = withWeapon(tuning, { damage: 10_000 });
    const player = recorder();
    const audio = new SimAudio(player);
    let m: MatchState = createMatch(decisive, { arena: 'circle', bestOf: 3, distance: 1.3, interDuelTicks: 30 });
    audio.onMatchTick(m);
    // Fighter 0 taps attack (holding would freeze the Wind-up) until the Match is over: two Duels.
    while (m.status.status !== 'Over' && m.tick < 3000) {
      const intents = [m.tick % 2 === 0 ? { ...IDLE_INTENT, attack: true } : IDLE_INTENT];
      m = stepMatch(m, intents, decisive);
      audio.onMatchTick(m);
    }
    expect(m.status).toMatchObject({ status: 'Over', winner: 0 });
    expect(player.played.filter((s) => s === 'Hit')).toHaveLength(2);
    // Each Duel is heralded (the first by the Match's first state) and each blow that ends one is a Death;
    // the Duel that wins the Match ends on the fanfare, not the gong.
    expect(player.played.filter((s) => ['DuelStart', 'DuelEnd', 'MatchEnd', 'Death'].includes(s))).toEqual([
      'DuelStart',
      'Death',
      'DuelEnd',
      'DuelStart',
      'Death',
      'MatchEnd',
    ]);
  });

  it('is silent while muted', () => {
    const player = recorder();
    const audio = new SimAudio(player);
    audio.muted = true;
    audio.onTick(1, [swingEvent]);
    expect(player.played).toEqual([]);
  });

  it("hears a Battle's Crowd: its blows since the last Tick played, and where it fights, but not across a seek", () => {
    const crowd = createCrowd(tuning.battle, 3);
    const hurt = { ...crowd, hp: crowd.hp.map((h, i) => (i === 4 ? h - 10 : h)), target: crowd.target.map((t, i) => (i === 4 ? 7 : t)) };
    const at = (tick: number, c: CrowdState) => ({ tick, events: [], duel: { events: [], crowd: c } }) as unknown as MatchState;
    const played: SoundCue['sound'][] = [];
    const fighting: number[] = [];
    const audio = new SimAudio({ play: (cue) => played.push(cue.sound), setCrowd: (f) => fighting.push(f.length) });
    audio.onMatchTick(at(1, crowd));
    audio.onMatchTick(at(2, hurt));
    expect(played).toEqual(['CrowdBlow']);
    expect(fighting).toEqual([0, 1]);
    audio.seek(10);
    audio.onMatchTick(at(11, crowd));
    expect(played).toEqual(['CrowdBlow']);
  });
});


describe('a Whirlwind’s charge', () => {
  /** Fighter 0 holds the Whirlwind `held` Ticks, then lets go; what was played and cut off, in order. `spoil` may alter a state before it is heard. */
  const charge = (held: number, spoil: (s: SimState, i: number) => SimState = (s) => s) => {
    const log: string[] = [];
    const audio = new SimAudio({ play: (c) => void (c.sound === 'WhirlwindCharge' && log.push('charge')), stopCharge: (f) => void log.push(`stop ${f}`) }, tuning);
    let s = createInitialState(tuning, 1, [{ position: { x: 0, z: 0 }, facing: 0 }], ['Arming Sword']);
    for (let i = 0; i < held + 40; i++) {
      s = step(s, [{ ...IDLE_INTENT, direction: 'Right', special: i < held }], tuning);
      const heard = spoil(s, i);
      audio.onTick(i, heard.events, heard);
    }
    return { log, audio };
  };
  const { armTicks } = whirlwindTimings(tuning);

  it('is cut off once when the hold is let go before it arms', () => {
    expect(charge(20).log).toEqual(['charge', 'stop 0']);
  });

  it('rings on when the hold is let go into a Spin', () => {
    expect(charge(armTicks + 5).log).toEqual(['charge']);
  });

  it('is cut off when a blow breaks the hold', () => {
    const idle = createInitialState(tuning, 1, [{ position: { x: 0, z: 0 }, facing: 0 }], ['Arming Sword']).fighters[0]!.action;
    const broken = (s: SimState, i: number): SimState => (i < 20 ? s : { ...s, events: [], fighters: [{ ...s.fighters[0]!, action: idle }] });
    expect(charge(40, broken).log).toEqual(['charge', 'stop 0']);
  });

  it('is cut off by a seek', () => {
    const { log, audio } = charge(20, (s, i) => (i < 10 ? s : { ...s, events: [], fighters: [{ ...s.fighters[0]!, action: { kind: 'Whirlwind', phase: 'Wind-up', direction: 'Right', ticks: 10, armed: false, turn: 0 } }] }));
    expect(log).toEqual(['charge']);
    audio.seek(0);
    expect(log).toEqual(['charge', 'stop 0']);
  });
});
