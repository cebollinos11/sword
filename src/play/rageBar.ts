/**
 * The local Player's Rage bar (docs/plans/rage.md), at the bottom centre of the screen in every Format: the Special its Weapon does, with the
 * key for it, over a bar with a notch at the Special's cost. Render only: it reads the Match state each frame.
 */
import { inDuel, specialCost, type FighterState } from '../sim';
import { weaponByName, type Special, type TuningData } from '../tuning';

/** A Special's name as the Player reads it. */
export const SPECIAL_LABELS: Readonly<Record<Special, string>> = { Whirlwind: 'Whirlwind' };

type RageTuningData = Pick<TuningData, 'weapons' | 'rage'>;

/** The local Fighter's Rage as drawn: `fill` and the Special's cost `notch` as parts (0 to 1) of a full bar, and whether it is `ready`. */
export interface RageGauge {
  readonly special: Special;
  readonly fill: number;
  readonly notch: number;
  readonly ready: boolean;
  /** The Special button is held with too little Rage. */
  readonly denied: boolean;
}

/** Null for a Fighter without a meter, or whose Weapon has no Special. */
export function rageGauge(f: Pick<FighterState, 'weapon' | 'rage' | 'action'> | undefined, tuning: RageTuningData): RageGauge | null {
  if (!f?.rage) return null;
  const { special } = weaponByName(tuning, f.weapon);
  const cost = specialCost(f, tuning);
  if (!special || cost === null) return null;
  const { max } = tuning.rage;
  const ready = f.rage.points >= cost;
  // (A Whirlwind under way was paid for.)
  return { special, fill: f.rage.points / max, notch: cost / max, ready, denied: f.rage.held === true && !ready && f.action.kind !== 'Whirlwind' };
}

export class RageBar {
  readonly root = document.createElement('div');
  private readonly name = document.createElement('span');
  private readonly fill = document.createElement('span');
  private readonly notch = document.createElement('span');
  /** Whether the last frame drawn showed a denied press still held, so one press shakes the bar once. */
  private denied = false;

  constructor() {
    this.root.className = 'hud-rage';
    this.root.hidden = true;
    const special = document.createElement('div');
    special.className = 'hud-rage-special';
    const key = document.createElement('kbd');
    key.textContent = 'G';
    special.append(key, this.name);
    const track = document.createElement('div');
    track.className = 'hud-rage-track';
    this.fill.className = 'hud-rage-fill';
    this.notch.className = 'hud-rage-notch';
    track.append(this.fill, this.notch);
    this.root.append(special, track);
    this.root.addEventListener('animationend', () => this.root.classList.remove('denied'));
  }

  /** Draws Fighter `f`'s Rage; hidden without a meter or a Special, and while it is fallen. */
  update(f: FighterState | undefined, tuning: RageTuningData): void {
    const gauge = f && inDuel(f) ? rageGauge(f, tuning) : null;
    this.root.hidden = gauge === null;
    // Read off the state, not the Tick's `RageDenied`: a frame that steps several Ticks shows only the last one's events.
    const shake = gauge?.denied === true && !this.denied;
    this.denied = gauge?.denied === true;
    if (!gauge) return;
    this.name.textContent = SPECIAL_LABELS[gauge.special];
    this.fill.style.width = `${(100 * gauge.fill).toFixed(1)}%`;
    this.notch.style.left = `${100 * gauge.notch}%`;
    this.root.classList.toggle('ready', gauge.ready);
    if (shake) {
      this.root.classList.remove('denied');
      void this.root.offsetWidth;
      this.root.classList.add('denied');
    }
  }
}
