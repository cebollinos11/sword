/**
 * Which footsteps play (docs/plans/footsteps.md, Stage 5): every footstep cue passes through here on its way to the sound player. A step too
 * quiet to hear is dropped; of each stepper's audible steps only every `audio.steps.every`th plays; a Crowd Soldier's step past `audio.steps.crowd.perSecond` in a second is dropped by the budget (the Tick's come
 * nearest first, so the nearest are kept). What is left plays, and an optional watcher is told of each step, played or dropped by the
 * budget, with where it fell and how it was heard: the dev view's rings (`FootstepRings`) draw from it. Pure but for the clock it is given, so
 * it is tested headlessly.
 */
import type { Vec3 } from '../sim';
import type { StepHearing } from '../tuning';
import type { FootstepCue, SoundCue } from './cues';
import { footstepHearing } from './footsteps';
import type { SoundPlayer } from './listener';
import { INAUDIBLE, type Ears } from './spatial';

/** One footstep as the gate let it through or dropped it, for a watcher. */
export interface HeardStep {
  /** Where the foot fell. */
  readonly at: Vec3;
  readonly pace: FootstepCue['pace'];
  /** A turn in place or a shuffle (its stride under `audio.steps.scuff`). */
  readonly scuff: boolean;
  /** Heard past a Wall or from another level, or in the open (null). */
  readonly occluded: 'wall' | 'level' | null;
  /** Its heard level (0..1): the pace's, the distance's, the own, ally, scuff and occlusion shares (`footstepHearing`). */
  readonly gain: number;
  /** A Crowd Soldier's (budgeted), not a Fighter's. */
  readonly crowd: boolean;
  /** False when the budget dropped it. */
  readonly played: boolean;
}

/** A token bucket of `perSecond` (holding at most one second's worth), on a clock in seconds. */
export class TokenBucket {
  private n: number | null = null;
  private at = 0;

  constructor(private readonly perSecond: () => number) {}

  /** Spends a token at `now` (s) if there is one. */
  take(now: number): boolean {
    const rate = this.perSecond();
    this.n = this.n === null ? rate : Math.min(rate, this.n + Math.max(0, now - this.at) * rate);
    this.at = now;
    if (this.n < 1) return false;
    this.n--;
    return true;
  }
}

/** Seconds on the page's clock. */
const pageClock = (): number => performance.now() / 1000;

/**
 * A `SoundPlayer` in front of another: footsteps go through the gate (heard, budgeted, watched), every other cue straight on. The inner player
 * hears a footstep's placement again for itself (`footstepHearing` is pure and cheap), so it plays exactly what the gate measured.
 */
export class StepGate implements SoundPlayer {
  /** Told of each audible footstep: played, or dropped by the budget. Null: nobody watches. */
  private watch: ((step: HeardStep) => void) | null = null;
  private ears: Ears | null = null;
  private readonly budget: TokenBucket;
  /** Each stepper's audible steps so far (a Fighter's by `f<i>`, a Crowd Soldier's by `s<i>`), for `audio.steps.every`. */
  private readonly counts = new Map<string, number>();

  constructor(
    private readonly inner: SoundPlayer,
    private readonly steps: StepHearing,
    private readonly clock: () => number = pageClock,
  ) {
    this.budget = new TokenBucket(() => this.steps.crowd.perSecond);
  }

  play(cue: SoundCue): void {
    if (cue.sound !== 'Footstep') return this.inner.play(cue);
    const place = footstepHearing(cue, this.ears, this.steps);
    if (place.gain < INAUDIBLE) return;
    if (!this.thinned(cue)) return;
    const crowd = cue.soldier !== undefined;
    const played = !crowd || this.budget.take(this.clock());
    if (this.watch && cue.at) {
      this.watch({ at: cue.at, pace: cue.pace, scuff: cue.stride < this.steps.scuff, occluded: cue.occluded ?? null, gain: place.gain, crowd, played });
    }
    if (played) this.inner.play(cue);
  }

  /** Whether this audible step is one of its stepper's every `audio.steps.every`th (the first always is): fewer steps, each walker still heard. */
  private thinned(cue: FootstepCue): boolean {
    const every = this.steps.every;
    if (every <= 1) return true;
    const key = cue.soldier !== undefined ? `s${cue.soldier}` : cue.fighter !== undefined ? `f${cue.fighter}` : null;
    if (key === null) return true;
    const n = this.counts.get(key) ?? 0;
    this.counts.set(key, n + 1);
    return n % every === 0;
  }

  stopCharge(fighter: number): void {
    this.inner.stopCharge?.(fighter);
  }

  setSpeed(speed: number): void {
    this.inner.setSpeed?.(speed);
  }

  setEars(ears: Ears | null): void {
    this.ears = ears;
    this.inner.setEars?.(ears);
  }

  setCrowd(fighting: readonly Vec3[]): void {
    this.inner.setCrowd?.(fighting);
  }

  watchSteps(watch: ((step: HeardStep) => void) | null): void {
    this.watch = watch;
  }
}
