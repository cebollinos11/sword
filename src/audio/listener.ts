import { battleMapOf, isBattleName, soldierHeight, type BattleMap, type CrowdState, type MatchState, type SimEvent, type SimState, type Vec3 } from '../sim';
import type { StepHearing, TuningData } from '../tuning';
import { arenaTuning } from '../sim/delver';
import { crowdCues, crowdFighting, matchCues, soundCues, type FootstepCue, type SoundCue, type SpotterTroop } from './cues';
import { BodyMotion } from './bodyMotion';
import { crowdSteps, type CrowdSteps, type CrowdStrides } from './crowdSteps';
import { stepOcclusion } from './footsteps';
import { footstepsEnabled } from './footstepsSetting';
import type { Ears } from './spatial';
import type { HeardStep } from './stepGate';

/** Something that can make a sound for a cue (WebAudio in the browser, a recorder in tests). */
export interface SoundPlayer {
  play(cue: SoundCue): void;
  /** Cuts off Fighter `fighter`'s Whirlwind charge (`WhirlwindCharge`), if it still sounds. */
  stopCharge?(fighter: number): void;
  /** How fast time runs (1 = real time, below 1 = slow motion): sounds deepen and stretch to match. Optional. */
  setSpeed?(speed: number): void;
  /** Where the Player hears from, for sounds placed in the world (null: every sound as if at the ears). Optional. */
  setEars?(ears: Ears | null): void;
  /** Where a Battle's Crowd is fighting this Tick (`crowdFighting`), for its din; empty outside a Battle. Optional. */
  setCrowd?(fighting: readonly Vec3[]): void;
  /** Tells `watch` of each audible footstep, played or dropped by the budget (the `StepGate`, for the dev view's rings). Optional. */
  watchSteps?(watch: ((step: HeardStep) => void) | null): void;
}

/**
 * The Body each speaker is drawn as, for its Voice (docs/plans/voices.md) and its footing (docs/plans/footsteps.md): a Fighter by its index, a Crowd Soldier by its own. Undefined for
 * one drawn as a bare Skeleton, or not known: it speaks with the default Voice.
 */
export interface Bodies {
  fighter(i: number): string | undefined;
  soldier(i: number): string | undefined;
}

/** An Arena's Walls and levels as the footsteps hear them past (`stepOcclusion`), and what they were built from. */
interface Walls {
  readonly arena: string;
  readonly tuning: TuningData;
  readonly map: BattleMap;
  /** Feet this far apart (m) or more are on different levels (`battle.levels.height`). */
  readonly levelHeight: number;
}

/** Who speaks a cue, if it is voiced: a Fighter or a Soldier, by index. */
function speakerOf(cue: SoundCue): { fighter: number } | { soldier: number } | null {
  switch (cue.sound) {
    case 'Death':
    case 'WhirlwindCry':
    case 'FumaCry':
    case 'EarthshakerCry':
    case 'PickUp':
    case 'PrisonerFreed':
    case 'ReviveCry':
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

/** Whose foot a footstep is: a Fighter's or a Crowd Soldier's, by index. */
function stepperOf(cue: FootstepCue): { fighter: number } | { soldier: number } | null {
  if (cue.fighter !== undefined) return { fighter: cue.fighter };
  return cue.soldier !== undefined ? { soldier: cue.soldier } : null;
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
  /** The Fighters of the Tick being played, to tell which Soldier each is promoted from (none after a seek). */
  private fighters: SimState['fighters'] = [];
  /** Where the Player hears from (as last set), and each Crowd Soldier's place in its stride, for the Crowd's footsteps (`crowdSteps`). */
  private ears: Ears | null = null;
  private strides: CrowdStrides | null = null;
  /** How many items each Fighter has taken up since the last seek, to speak of one in every `pickupEvery`. */
  private readonly taken = new Map<number, number>();
  /** The last Arena's Walls and levels, kept while the Arena and its Tuning Data stay the same. */
  private walls: Walls | null = null;
  /** Where each Fighter's body was over the last Ticks played: a step is heard only while its body moves. */
  private readonly motion = new BodyMotion();
  /** The Fighters holding a Whirlwind whose charge was played, to cut it off if the hold comes to nothing. */
  private readonly charging = new Set<number>();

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
    this.fighters = state?.fighters ?? [];
    const steps = tuning?.audio.steps;
    if (state && steps) this.motion.observe(state.fighters, steps.moving);
    this.play(this.thinSteps(soundCues(events, state, tuning), state, steps, null));
    if (state) this.endCharges(state);
  }

  /**
   * For a loop driving a Match: the Match Tick keeps counting across Duels, the Duel's own Tick does not. `floorTuning` (the Tuning Data the
   * Match is played with) gives a Delver Floor's Troops, so a Warband calls out from its Boss or its most skilled Soldier (`warbandSpotter`).
   * `me` is the local Player's Fighter: only its own `RageDenied` and `RageReady` are heard.
   */
  onMatchTick(match: MatchState, floorTuning?: TuningData, me?: number): void {
    if (!this.reach(match.tick)) return;
    this.fighters = match.duel.fighters;
    const tuning = floorTuning ?? this.tuning;
    const own = this.thinPickUps(matchCues(match.events, match.duel.fighters, tuning), tuning?.audio.voices.pickupEvery ?? 1);
    const won = own.filter((c) => c.sound === 'MatchEnd');
    const walls = this.wallsOf(match.duel.arena, tuning);
    const steps = tuning?.audio.steps;
    if (steps) this.motion.observe(match.duel.fighters, steps.moving);
    const walked = this.walkCrowd(match.duel, steps, walls);
    let cues = this.thinSteps(soundCues(match.duel.events, match.duel, this.tuning), match.duel, steps, walked).map((c) => this.occluded(c, walls));
    cues = cues.filter((c) => (c.sound !== 'RageDenied' && c.sound !== 'RageReady') || c.fighter === me);
    // A Match won this Tick plays its fanfare instead of the Duel's gong.
    if (won.length > 0) cues = cues.filter((c) => c.sound !== 'DuelEnd');
    this.play([...own.filter((c) => c.sound !== 'MatchEnd'), ...cues, ...won]);
    this.endCharges(match.duel);
    this.hearCrowd(match.duel.crowd, match.duel.fighters, floorTuning ? arenaTuning(floorTuning, match.duel.arena).battle.troops : [], walked, walls);
  }

  /** `cues` with only one in `every` of each Fighter's `PickUp`s kept (its `every`th, twice that, …). */
  private thinPickUps(cues: readonly SoundCue[], every: number): SoundCue[] {
    return cues.filter((c) => {
      if (c.sound !== 'PickUp') return true;
      const n = (this.taken.get(c.fighter) ?? 0) + 1;
      this.taken.set(c.fighter, n);
      return n % every === 0;
    });
  }

  /**
   * The Fighters' steps worth hearing: only while the stepper's body moves (not a turn in place, the feet settling after a stop), and in a
   * fight only while it moves at a stride's pace (a lunge, not the feet shifting under a blow, `audio.steps.moving`); of the listener's allies
   * only the nearest moving few (`audio.steps.allies`); and of a Delver Warband's promoted Soldiers, only those among their Warband's nearest few (`walked.heardFighters`), at
   * their Warband's level and in the Crowd's budget, as its unpromoted Soldiers are.
   */
  private thinSteps(cues: readonly SoundCue[], state: SimState | undefined, steps: StepHearing | undefined, walked: CrowdSteps | null): SoundCue[] {
    if (!steps) return [...cues];
    const crowd = state?.crowd;
    const allies = this.nearestAllies(state, steps);
    const out: SoundCue[] = [];
    for (const c of cues) {
      if (c.sound !== 'Footstep' || c.fighter === undefined) {
        out.push(c);
        continue;
      }
      if (!this.motion.moving(c.fighter, state?.fighters[c.fighter], steps.moving)) continue;
      if (allies && c.team === this.ears?.team && c.fighter !== this.ears?.fighter && !allies.has(c.fighter)) continue;
      const soldier = state?.fighters[c.fighter]?.soldier?.index;
      const ofWarband = walked && crowd?.warbands && soldier !== undefined && crowd.squad[soldier]! >= 0 && c.fighter !== this.ears?.fighter;
      if (!ofWarband) {
        out.push(c);
        continue;
      }
      const level = walked.heardFighters.get(c.fighter);
      if (level === undefined) continue;
      out.push({ ...c, soldier, ...(level !== 1 && { level: (c.level ?? 1) * level }) });
    }
    return out;
  }

  /** The listener's allies whose steps are heard: its `steps.allies` nearest moving ones (null: no listener, or none of a Team). */
  private nearestAllies(state: SimState | undefined, steps: StepHearing): ReadonlySet<number> | null {
    const ears = this.ears;
    if (!state || !ears || ears.team === undefined) return null;
    const moving: { i: number; d: number }[] = [];
    state.fighters.forEach((f, i) => {
      if (i === ears.fighter || f.team !== ears.team || f.death || f.benched || !this.motion.moving(i, f, steps.moving)) return;
      moving.push({ i, d: Math.hypot(f.position.x - ears.position.x, f.position.z - ears.position.z) });
    });
    moving.sort((a, b) => a.d - b.d);
    return new Set(moving.slice(0, steps.allies).map((a) => a.i));
  }

  /** A Delver Floor's Warbands walking this Tick (`crowdSteps`): their Soldiers' footfalls, and which promoted ones are heard. */
  private walkCrowd(duel: SimState, steps: StepHearing | undefined, walls: Walls | null): CrowdSteps | null {
    const crowd = duel.crowd;
    if (!steps || (!crowd && !this.lastCrowd)) return null;
    const field = walls?.map.field;
    const heightOf = field && crowd ? (i: number) => soldierHeight(field, crowd.surface[i]!, crowd.x[i]!, crowd.z[i]!) : undefined;
    const walked = crowdSteps(this.lastCrowd, crowd, this.strides, this.ears, steps, heightOf, { fighters: duel.fighters, moving: (f) => this.motion.moving(f, duel.fighters[f], steps.moving) });
    this.strides = walked.carry;
    return walked;
  }

  /**
   * The map of `arena`'s Walls and levels, for the footsteps heard past them (`stepOcclusion`): a Battle's or a Delver Floor's (`battleMapOf`
   * builds it once). Null for any other Arena (a Duel's is small and open enough to hear across), or with no Tuning Data.
   */
  private wallsOf(arena: string, tuning: TuningData | undefined): Walls | null {
    if (!tuning || !isBattleName(arena)) return null;
    if (this.walls?.arena === arena && this.walls.tuning === tuning) return this.walls;
    const battle = arenaTuning(tuning, arena).battle;
    let map: BattleMap;
    try {
      map = battleMapOf(battle, arena);
    } catch {
      return null;
    }
    this.walls = { arena, tuning, map, levelHeight: battle.levels.height };
    return this.walls;
  }

  /** `cue`, marked if it is a step heard past a Wall or from another level (never one's own: that is at the ears). */
  private occluded(cue: SoundCue, walls: Walls | null): SoundCue {
    if (cue.sound !== 'Footstep' || !walls || !this.ears || !cue.at) return cue;
    if (cue.fighter !== undefined && cue.fighter === this.ears.fighter) return cue;
    const occluded = stepOcclusion(walls.map, this.ears, cue.at, !!cue.flat, walls.levelHeight);
    return occluded ? { ...cue, occluded } : cue;
  }

  /** A Battle's Crowd this Tick: its blows and falls since the last Tick played, its Warbands' footfalls (`walked`), and where it fights now. */
  private hearCrowd(crowd: CrowdState | undefined, fighters: SimState['fighters'], troops: readonly SpotterTroop[], walked: CrowdSteps | null, walls: Walls | null = null): void {
    if (!crowd && !this.lastCrowd) return;
    this.play(crowdCues(this.lastCrowd, crowd, fighters, troops));
    // A Delver Floor's Warbands walking (nothing in a Battle): their footfalls, the nearest first.
    if (walked) this.play(walked.cues.map((c) => this.occluded(c, walls)));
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
    this.taken.clear();
    this.motion.clear();
    this.fighters = [];
    for (const i of this.charging) this.player.stopCharge?.(i);
    this.charging.clear();
  }

  /** Tells `watch` of each footstep heard (played, or dropped by the Crowd's budget), for the dev view; null stops. A player with no gate tells nothing. */
  watchSteps(watch: ((step: HeardStep) => void) | null): void {
    this.player.watchSteps?.(watch);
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

  /** `cue` with its speaker's or stepper's Body filled in, if it is voiced or a footstep and the Body is known, and a promoted Fighter's Soldier, if it speaks. */
  private embodied(cue: SoundCue): SoundCue {
    const who = cue.sound === 'Footstep' ? stepperOf(cue) : speakerOf(cue);
    if (!who) return cue;
    const body = 'fighter' in who ? this.bodies?.fighter(who.fighter) : this.bodies?.soldier(who.soldier);
    const soldier = 'fighter' in who && cue.sound !== 'Footstep' ? this.fighters[who.fighter]?.soldier?.index : undefined;
    if (body === undefined && soldier === undefined) return cue;
    // Only voiced cues and footsteps have one, and each of them takes a `body` (and a voiced one a `soldier`).
    return { ...cue, ...(body !== undefined && { body }), ...(soldier !== undefined && { soldier }) } as SoundCue;
  }

  /**
   * Cuts off the charge of each Fighter whose hold ended without a Spin: let go early, or broken by a blow or its Death (which raise no event of
   * the Whirlwind's, so it is read from the state). One that Spins rings on.
   */
  private endCharges(state: SimState): void {
    for (const i of this.charging) {
      const f = state.fighters[i];
      const whirling = f && !f.death && f.action.kind === 'Whirlwind' ? f.action.phase : null;
      if (whirling === 'Wind-up') continue;
      this.charging.delete(i);
      if (whirling === null) this.player.stopCharge?.(i);
    }
  }

  /** Whether `tick` is new (not yet played); if so it becomes the last one played. */
  private reach(tick: number): boolean {
    if (tick <= this.lastTick) return false;
    this.lastTick = tick;
    return true;
  }

  private play(cues: readonly SoundCue[]): void {
    if (this.muted) return;
    const steps = footstepsEnabled();
    for (const cue of cues) {
      if (cue.sound === 'WhirlwindCharge') this.charging.add(cue.fighter);
      if (steps || cue.sound !== 'Footstep') this.player.play(this.embodied(cue));
    }
  }
}
