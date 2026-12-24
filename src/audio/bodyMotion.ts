/**
 * How fast each Fighter's body has been moving lately, as the footsteps need it (docs/plans/footsteps.md): the Gait steps whenever a foot is
 * out of place, so it also steps while a Fighter turns on the spot, as its feet settle after it stops, and as Motions shift its feet under a
 * blow, a Block or a Stagger. Those steps are not heard: a step plays only while its body moves (`audio.steps.moving`). The Simulation keeps no
 * velocity, so the audio remembers where each body was over the last few Ticks it played. Pure, so it is tested headlessly.
 */
import { TICK_SECONDS, type FighterState } from '../sim';
import type { StepMoving } from '../tuning';

/** Actions in which a Fighter's feet shift under its pose: its steps need its body to move at `moving.fighting`, not just `moving.speed`. */
const FIGHTING: ReadonlySet<FighterState['action']['kind']> = new Set(['Attack', 'Block', 'Bind', 'Stagger', 'Kick', 'Punch', 'Throw', 'Whirlwind', 'Cast', 'Hold', 'Backflip', 'Cartwheel', 'Knockdown', 'Fall']);

export class BodyMotion {
  /** The last Ticks' positions, oldest first: per Tick, each Fighter's (x, z), or null where it had none. */
  private readonly seen: ({ x: number; z: number } | null)[][] = [];

  /** One Tick played: where each Fighter's body is now. */
  observe(fighters: readonly FighterState[], moving: StepMoving): void {
    const ticks = Math.max(1, Math.round(moving.seconds / TICK_SECONDS));
    this.seen.push(fighters.map((f) => (f.death || f.benched ? null : { x: f.position.x, z: f.position.z })));
    while (this.seen.length > ticks + 1) this.seen.shift();
  }

  /** Fighter `i`'s speed over the ground (m/s) over the Ticks remembered, or null when not known (fewer than two Ticks of it). */
  speed(i: number): number | null {
    const now = this.seen[this.seen.length - 1]?.[i];
    if (!now) return null;
    for (let k = 0; k < this.seen.length - 1; k++) {
      const then = this.seen[k]![i];
      if (then) return Math.hypot(now.x - then.x, now.z - then.z) / ((this.seen.length - 1 - k) * TICK_SECONDS);
    }
    return null;
  }

  /** Whether Fighter `f` (index `i`) is moving enough for its step to be heard: `moving.fighting` in a fighting action (not known: it is). */
  moving(i: number, f: FighterState | undefined, moving: StepMoving): boolean {
    const v = this.speed(i);
    return v === null || v >= (f && FIGHTING.has(f.action.kind) ? moving.fighting : moving.speed);
  }

  /** The loop jumped: nothing remembered. */
  clear(): void {
    this.seen.length = 0;
  }
}
