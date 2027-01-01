/**
 * The Form the local Player's Fighter has (docs/plans/forms.md), over its Rage bar: its name, the seconds it has left and a bar that drains, flickering through
 * the last of them. Nothing without one. Render only: it reads the Match state each frame.
 */
import { formOn, inDuel, TICK_SECONDS, type FighterState } from '../sim';
import type { TuningData } from '../tuning';

/** From this many seconds left on, it flickers. */
const ENDING = 3;

export interface FormGauge {
  readonly name: string;
  readonly seconds: number;
  readonly ending: boolean;
}

/** Null without a Form, and once it is over. `tick`: the Duel's. */
export function formGauge(f: Pick<FighterState, 'form'> | undefined, tuning: Pick<TuningData, 'forms'>, tick: number): FormGauge | null {
  if (!f?.form || !formOn(f, tuning)) return null;
  const seconds = Math.max(0, f.form.until - tick) * TICK_SECONDS;
  return { name: f.form.name, seconds, ending: seconds <= ENDING };
}

export class FormBar {
  readonly root = document.createElement('div');
  private readonly label = document.createElement('span');
  private readonly left = document.createElement('span');
  /** The Form shown, by its end, and its whole time (Ticks) as it was first seen: another potion starts the bar full again. */
  private until = -1;
  private whole = 1;

  constructor() {
    this.root.className = 'hud-form';
    this.root.hidden = true;
    this.left.className = 'hud-form-left';
    const track = document.createElement('div');
    track.className = 'hud-form-track';
    track.append(this.left);
    this.root.append(this.label, track);
  }

  update(f: FighterState | undefined, tuning: TuningData, tick: number): void {
    const gauge = f && inDuel(f) ? formGauge(f, tuning, tick) : null;
    this.root.hidden = gauge === null;
    if (!gauge) return;
    const until = f!.form!.until;
    if (until !== this.until) {
      this.until = until;
      this.whole = Math.max(1, until - tick);
    }
    this.root.classList.toggle('ending', gauge.ending);
    this.label.textContent = `${gauge.name} ${gauge.seconds.toFixed(gauge.ending ? 1 : 0)}`;
    this.left.style.width = `${((100 * gauge.seconds) / (this.whole * TICK_SECONDS)).toFixed(1)}%`;
  }
}
