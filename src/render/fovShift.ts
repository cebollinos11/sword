import type { FighterState } from '../sim';
import type { CameraTuning, TuningData } from '../tuning';
import { reducedMotion } from './cameraShake';

/** How fast the view eases into a shift, and (quicker, so a throw let go snaps back) out of one: the share left shrinks e-fold this many times a second. */
const EASE_IN = 7;
const EASE_OUT = 12;
/** A shift this near (degrees) its target is there. */
const THERE = 0.02;

/** What a Fighter's Action asks of its player's field of view: narrowed to aim, narrowed on a Bind, widened by a burst of power, or nothing. */
export type FovCue = 'aim' | 'bind' | 'power' | null;

/** The cue of Fighter `f`, from its Action alone. */
export function fovCue(f: FighterState | undefined, tuning: Pick<TuningData, 'specials'>): FovCue {
  if (!f || f.death || f.benched) return null;
  const a = f.action;
  switch (a.kind) {
    case 'Throw':
      return a.phase === 'Wind-up' ? 'aim' : null;
    case 'Attack':
      return a.wave && a.phase === 'Wind-up' ? 'aim' : null;
    case 'Cast': {
      if (a.phase === 'Recovery') return null;
      const special = tuning.specials.specials[a.name];
      return special?.kind === 'cast' && special.shots ? 'aim' : 'power';
    }
    case 'Whirlwind':
      return a.phase === 'Wind-up' ? 'aim' : a.phase === 'Spin' ? 'power' : null;
    case 'Hold':
      // A body on its shoulders or over its head, to be flung where it faces.
      return a.role === 'Holder' && (a.phase === 'Lift' || a.phase === 'Carry') ? 'aim' : null;
    case 'Bind':
      return a.torn ? null : 'bind';
    default:
      return null;
  }
}

/** How many degrees `cue` adds to the vertical field of view (negative: narrower). */
export function fovShiftFor(cue: FovCue, setup: Pick<CameraTuning, 'fovAim' | 'fovBind' | 'fovPower'>): number {
  if (cue === null) return 0;
  return cue === 'aim' ? -setup.fovAim : cue === 'bind' ? -setup.fovBind : setup.fovPower;
}

/**
 * The FOV Shift: the player's view narrows a little while its own Fighter aims something and widens while it bursts with power. Render only, read
 * from the state every frame, so a Rollback just eases it back. The screen's middle, where a Throw is aimed, stays put.
 */
export class FovShift {
  /** Degrees added to the vertical field of view now. */
  degrees = 0;

  /** Straight back to the plain view (a cut to another camera). */
  reset(): number {
    return (this.degrees = 0);
  }

  /** `seconds` on, toward what Fighter `f` (the player's own) asks for; the degrees to add. None for a player whose system asks for reduced motion. */
  update(seconds: number, f: FighterState | undefined, tuning: Pick<TuningData, 'specials'>, setup: CameraTuning): number {
    const target = reducedMotion() ? 0 : fovShiftFor(fovCue(f, tuning), setup);
    const rate = target === 0 ? EASE_OUT : EASE_IN;
    const next = target + (this.degrees - target) * Math.exp(-rate * Math.max(0, seconds));
    return (this.degrees = Math.abs(next - target) < THERE ? target : next);
  }
}
