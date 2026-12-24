/**
 * The local Player's Rage bar (docs/plans/rage.md), at the bottom centre of the screen in every Format: the Special its Weapon does, with the
 * key for it, over a bar with a notch at the Special's cost. It heats up as it fills: the fill brightens, and a fire (`rageFire.ts`) climbs along
 * it, to gold once the Special is ready and white-hot when full. A gain flashes, a charge earned bursts, a spend burns off, and a press it cannot
 * pay for shakes it, blinks the missing part and says so. Render only: it reads the Match state each frame.
 */
import { inDuel, specialCost, type FighterState } from '../sim';
import { RageFire, fireHeat } from './rageFire';
import { weaponByName, type Special, type TuningData } from '../tuning';

/** A Special's name as the Player reads it. */
export const SPECIAL_LABELS: Readonly<Record<Special, string>> = { Whirlwind: 'Whirlwind', 'Primed Blade': 'Primed Blade' };

type RageTuningData = Pick<TuningData, 'weapons' | 'rage'>;

/** The local Fighter's Rage as drawn: `fill` and the Special's cost `notch` as parts (0 to 1) of a full bar, and whether it is `ready`. */
export interface RageGauge {
  readonly special: Special;
  readonly fill: number;
  readonly notch: number;
  readonly ready: boolean;
  /** How many times over it can pay for the Special. */
  readonly charges: number;
  /** The Special is a switch (the Primed Blade): whether it is on. Absent for one that is a move. */
  readonly on?: boolean;
  /** The Special button is held. */
  readonly held: boolean;
  /** The Special button is held with too little Rage. */
  readonly denied: boolean;
}

/** Null for a Fighter without a meter, or whose Weapon has no Special. */
export function rageGauge(f: Pick<FighterState, 'weapon' | 'rage' | 'action' | 'primed'> | undefined, tuning: RageTuningData): RageGauge | null {
  if (!f?.rage) return null;
  const { special } = weaponByName(tuning, f.weapon);
  const cost = specialCost(f, tuning);
  if (!special || cost === null) return null;
  const { max } = tuning.rage;
  const ready = f.rage.points >= cost;
  // (A Whirlwind under way was paid for.)
  return { special, fill: f.rage.points / max, notch: cost / max, ready, charges: Math.floor(f.rage.points / cost), ...(special === 'Primed Blade' ? { on: f.primed === true } : {}), held: f.rage.held === true, denied: f.rage.held === true && !ready && f.action.kind !== 'Whirlwind' };
}

/** A change (a part of a full bar) from which a gain flashes, and a drop is a spend: draining moves far less in a frame. */
const GAIN_SHOWN = 0.004;
const SPEND_SHOWN = 0.1;
/** How long (ms) the label says a press was denied. */
const DENIED_MS = 900;

const el = (className: string, tag = 'span'): HTMLElement => {
  const e = document.createElement(tag);
  e.className = className;
  return e;
};
const percent = (part: number): string => `${(100 * part).toFixed(1)}%`;

export class RageBar {
  readonly root = el('hud-rage', 'div');
  private readonly key = document.createElement('kbd');
  private readonly name = el('hud-rage-name');
  private readonly times = el('hud-rage-times');
  private readonly track = el('hud-rage-track', 'div');
  private readonly fill = el('hud-rage-fill');
  /** The part just gained or spent, flashing over the bar. */
  private readonly change = el('hud-rage-change');
  /** The part still missing for the Special, blinking on a denied press. */
  private readonly missing = el('hud-rage-missing');
  private readonly notch = el('hud-rage-notch');
  private readonly burst = el('hud-rage-burst');
  private readonly fire = new RageFire();
  private readonly still = window.matchMedia('(prefers-reduced-motion: reduce)');
  /** The last frame's gauge; null when it drew none, so a new body or a new Weapon's bar does not flash. */
  private last: RageGauge | null = null;
  private deniedUntil = 0;

  constructor() {
    this.root.hidden = true;
    const special = el('hud-rage-special', 'div');
    this.key.textContent = 'G';
    special.append(this.key, this.name, this.times);
    this.track.append(this.fill, this.change, this.missing, this.notch, this.burst);
    this.root.append(this.fire.canvas, special, this.track);
  }

  /** Draws Fighter `f`'s Rage at `now` (ms); hidden without a meter or a Special, and while it is fallen. */
  update(f: FighterState | undefined, tuning: RageTuningData, now = performance.now()): void {
    const gauge = f && inDuel(f) ? rageGauge(f, tuning) : null;
    const last = this.last;
    this.last = gauge;
    this.root.hidden = gauge === null;
    if (!gauge) return;
    // Read off the state, not the Tick's events: a frame that steps several Ticks shows only the last one's.
    if (last) this.react(last, gauge, now);
    const denied = now < this.deniedUntil && !gauge.ready;
    this.name.textContent = denied ? 'Not enough Rage' : `${SPECIAL_LABELS[gauge.special]}${gauge.on === undefined ? '' : gauge.on ? ': on' : ': off'}`;
    this.times.textContent = gauge.charges > 1 ? `×${gauge.charges}` : '';
    this.fill.style.width = percent(gauge.fill);
    this.notch.style.left = percent(gauge.notch);
    this.root.style.setProperty('--rage', gauge.fill.toFixed(3));
    this.root.classList.toggle('ready', gauge.ready);
    this.root.classList.toggle('full', gauge.fill >= 1);
    this.root.classList.toggle('denied', denied);
    this.root.classList.toggle('on', gauge.on === true);
    this.key.classList.toggle('held', gauge.held);
    if (!this.still.matches) this.fire.update(now, gauge.fill, fireHeat(gauge.fill, gauge.ready));
  }

  /** The one-off effects of what changed since the last frame. */
  private react(last: RageGauge, gauge: RageGauge, now: number): void {
    const by = gauge.fill - last.fill;
    if (by >= GAIN_SHOWN) {
      this.flash(last.fill, by, '#fff', 260);
      // The bar jolts with the blow, harder for a bigger gain.
      this.move(this.track, [{ transform: 'none' }, { transform: `scaleY(${(1.15 + Math.min(0.6, by * 8)).toFixed(2)})` }, { transform: 'none' }], 160);
    }
    if (by <= -SPEND_SHOWN) {
      this.flash(gauge.fill, -by, '#fff6d6', 520);
      this.move(this.root, [{ filter: 'brightness(2.2)' }, { filter: 'none' }], 300);
    }
    if (gauge.charges > last.charges) {
      this.burst.animate([{ opacity: 1, transform: 'scale(1, 1)' }, { opacity: 0, transform: 'scale(1.12, 4.5)' }], { duration: this.still.matches ? 0 : 420, easing: 'steps(7, end)' });
      this.move(this.key.parentElement!, [{ transform: 'scale(1)' }, { transform: 'scale(1.35)', offset: 0.25 }, { transform: 'scale(1)' }], 380);
    }
    if (gauge.denied && !last.denied) {
      this.deniedUntil = now + DENIED_MS;
      this.missing.style.left = percent(gauge.fill);
      this.missing.style.width = percent(gauge.notch - gauge.fill);
      this.missing.animate([{ opacity: 0.9 }, { opacity: 0 }, { opacity: 0.9 }, { opacity: 0 }], { duration: 600, easing: 'steps(2, end)' });
      const shake = [0, -8, 8, -6, 6, -3, 0].map((x) => ({ transform: `translateX(${x}px)` }));
      this.move(this.root, shake, 320);
    }
  }

  /** Lights the part of the bar from `at`, `width` long (parts of a full bar), and lets it fade. */
  private flash(at: number, width: number, colour: string, ms: number): void {
    Object.assign(this.change.style, { left: percent(at), width: percent(width), background: colour });
    this.change.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: 'steps(6, end)' });
  }

  /** A one-off movement, left out for a Player who asked for less motion. */
  private move(e: HTMLElement, frames: Keyframe[], duration: number): void {
    if (!this.still.matches) e.animate(frames, { duration, easing: 'steps(3, end)' });
  }
}
