import type { CrowdState, MatchState, SimEvent, SimState, Vec3 } from '../sim';
import type { StepHearing, TuningData } from '../tuning';
import { arenaTuning } from '../sim/delver';
import { crowdCues, crowdFighting, matchCues, soundCues, type SoundCue, type SpotterTroop } from './cues';
import { crowdSteps, type CrowdStrides } from './crowdSteps';
import type { Ears } from './spatial';

/** Something that can make a sound for a cue (WebAudio in the browser, a recorder in tests). */
export interface SoundPlayer {
  play(cue: SoundCue): void;
  /** How fast time runs (1 = real time, below 1 = slow motion): sounds deepen and stretch to match. Optional. */
  setSpeed?(speed: number): void;
  /** Where the Player hears from, for sounds placed in the world (null: every sound as if at the ears). Optional. */
  setEars?(ears: Ears | null): void;
  /** Where a Battle's Crowd is fighting this Tick (`crowdFighting`), for its din; empty outside a Battle. Optional. */
  setCrowd?(fighting: readonly Vec3[]): void;
}

/**
 * The Body each speaker is drawn as, for its Voice (docs/plans/voices.md): a Fighter by its index, a Crowd Soldier by its own. Undefined for
 * one drawn as a bare Skeleton, or not known: it speaks with the default Voice.
 */
export interface Bodies {
  fighter(i: number): string | undefined;
  soldier(i: number): string | undefined;
}

/** Who speaks a cue, if it is voiced: a Fighter or a Soldier, by index. */
function speakerOf(cue: SoundCue): { fighter: number } | { soldier: number } | null {
  switch (cue.sound) {
    case 'Death':
    case 'WhirlwindCry':
      return { fighter: cue.fighter };
    case 'Hit':
      return cue.defender >= 0 ? { fighter: cue.defender } : null;
    case 'CrowdFall':
      return { soldier: cue.soldier };
    case 'Spotted':
      return cue.soldier >= 0 ? { soldier: cue.soldier } : null;
    default:
      return null;
  }
}

/**
 * Listens to the Simulation's events, Tick by Tick, and plays their sounds.
 * Any loop that drives a Simulation (game, Match, Editor sandbox) calls
 * `onTick(tick, state.events, state)` after each step, or `onMatchTick(match)` for a Match
 * (including its first state, whose events start the first Duel).
 *
 * Each Tick sounds at most once: Ticks at or before the last one played are
 * ignored, so rollback re-simulation does not replay sounds (a corrected
 * re-simulated Tick stays silent). Call `seek(tick)` when the loop jumps
 * (scrub, restart, a fresh Duel numbered from 0).
 */
export class SimAudio {
  muted = false;
  private lastTick = -Infinity;
  /** The Crowd as of the last Tick played, to hear its blows and falls against (undefined after a seek, or outside a Battle). */
  private lastCrowd: CrowdState | undefined;
  /** What each speaker is drawn as, for its Voice (null: every one speaks with the default Voice). */
  private bodies: Bodies | null = null;
  /** Where the Player hears from (as last set), and each Crowd Soldier's place in its stride, for the Crowd's footsteps (`crowdSteps`). */
  private ears: Ears | null = null;
  private strides: CrowdStrides | null = null;

  /**
   * `tuning`: the Tuning Data the Simulation runs on, so the sounds tell the Weapons apart by their look (a flail's whirl and blows);
   * without it every Weapon sounds as a plain blade. A loop whose Tuning Data changes (the Editor) passes its own to `onTick`.
   */
  constructor(
    private readonly player: SoundPlayer,
    private readonly tuning?: TuningData,
  ) {}

  /** Plays one Tick. `state` (the state it produced) lets the sounds follow the Weapons and the floor; `tuning` overrides the constructor's. */
  onTick(tick: number, events: readonly SimEvent[], state?: SimState, tuning: TuningData | undefined = this.tuning): void {
    if (!this.reach(tick)) return;
    this.play(soundCues(events, state, tuning));
  }

  /**
   * For a loop driving a Match: the Match Tick keeps counting across Duels, the Duel's own Tick does not. `floorTuning` (the Tuning Data the
   * Match is played with) gives a Delver Floor's Troops, so a Warband calls out from its Boss or its most skilled Soldier (`warbandSpotter`).
   */
  onMatchTick(match: MatchState, floorTuning?: TuningData): void {
    if (!this.reach(match.tick)) return;
    const own = matchCues(match.events);
    const won = own.filter((c) => c.sound === 'MatchEnd');
    let cues = soundCues(match.duel.events, match.duel, this.tuning);
    // A Match won this Tick plays its fanfare instead of the Duel's gong.
    if (won.length > 0) cues = cues.filter((c) => c.sound !== 'DuelEnd');
    this.play([...own.filter((c) => c.sound !== 'MatchEnd'), ...cues, ...won]);
    const steps = (floorTuning ?? this.tuning)?.audio.steps;
    this.hearCrowd(match.duel.crowd, match.duel.fighters, floorTuning ? arenaTuning(floorTuning, match.duel.arena).battle.troops : [], steps);
  }

  /** A Battle's Crowd this Tick: its blows and falls since the last Tick played, and where it fights now. */
  private hearCrowd(crowd: CrowdState | undefined, fighters: SimState['fighters'], troops: readonly SpotterTroop[], steps: StepHearing | undefined): void {
    if (!crowd && !this.lastCrowd) return;
    this.play(crowdCues(this.lastCrowd, crowd, fighters, troops));
    if (steps) {
      // A Delver Floor's Warbands walking (nothing in a Battle): their footfalls, the nearest first.
      const walked = crowdSteps(this.lastCrowd, crowd, this.strides, this.ears, steps);
      this.strides = walked.carry;
      this.play(walked.cues);
    }
    this.player.setCrowd?.(this.muted ? [] : crowdFighting(crowd));
    this.lastCrowd = crowd;
  }

  /** Where each Fighter's and Soldier's Body comes from, so each speaks with its own Voice; null: all speak with the default one. */
  setBodies(bodies: Bodies | null): void {
    this.bodies = bodies;
  }

  /** Plays a sound that comes from outside the Simulation's events (e.g. a Renderer-only effect), unless muted. */
  playCue(cue: SoundCue): void {
    this.play([cue]);
  }

  /** The loop jumped to `tick`; Ticks after it will sound. */
  seek(tick: number): void {
    this.lastTick = tick;
    this.lastCrowd = undefined;
    this.strides = null;
  }

  /** How fast time runs (1 = real time, below 1 = slow motion, e.g. the Final Blow Shot). */
  setSpeed(speed: number): void {
    this.player.setSpeed?.(speed);
  }

  /** Where the Player hears from: the loop sets it each frame (the Fighter's position, the camera's right); null hears every sound as if at the ears. */
  setEars(ears: Ears | null): void {
    this.ears = ears;
    this.player.setEars?.(ears);
  }

  /** `cue` with its speaker's Body filled in, if it is voiced and the Body is known. */
  private voiced(cue: SoundCue): SoundCue {
    const who = this.bodies && speakerOf(cue);
    if (!who) return cue;
    const body = 'fighter' in who ? this.bodies!.fighter(who.fighter) : this.bodies!.soldier(who.soldier);
    // Only voiced cues have a speaker, and every voiced cue takes a `body`.
    return body === undefined ? cue : ({ ...cue, body } as SoundCue);
  }

  /** Whether `tick` is new (not yet played); if so it becomes the last one played. */
  private reach(tick: number): boolean {
    if (tick <= this.lastTick) return false;
    this.lastTick = tick;
    return true;
  }

  private play(cues: readonly SoundCue[]): void {
    if (this.muted) return;
    for (const cue of cues) this.player.play(this.voiced(cue));
  }
}
