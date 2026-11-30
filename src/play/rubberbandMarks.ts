/**
 * Rubberband Marks (dev mode): a character pops up for a moment over an AI Fighter when its rubberbanding (`ai.rubberband`) changes:
 * "−" it dropped to its easier difficulty, "+" the downgrade ran out and it is back to its own, "=" a Hit ended its downgrade or cleared
 * its streak, or the streak decayed. Render only: it hears the AI Controllers (`onRubberbandMark`), never the Simulation. A Rollback
 * re-deciding a Tick tells it again, so it keeps one mark per Fighter per Tick; `seek` when the loop jumps.
 */
import { onRubberbandMark, type RubberbandMark } from '../controllers';
import type { SimState } from '../sim';

type Point = { readonly x: number; readonly y: number; readonly z: number };

/** Seconds a mark shows, and metres above a standard Fighter's height it floats. */
export const RUBBERBAND_LIFE = 0.8;
const STANDARD_HEIGHT = 1.8;
const ABOVE = 0.45;

const GLYPH: Readonly<Record<RubberbandMark['kind'], string>> = { down: '−', up: '+', reset: '=' };

export const RUBBERBAND_MARKS_CSS = `
.rubberband-marks { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
.rubberband-mark { position: absolute; left: 0; top: 0; font-family: var(--font-body); font-size: 3.4rem; line-height: 1; text-shadow: var(--px) var(--px) 0 #000, calc(var(--px) * -1) var(--px) 0 #000, var(--px) calc(var(--px) * -1) 0 #000, calc(var(--px) * -1) calc(var(--px) * -1) 0 #000; will-change: transform; }
.rubberband-mark.down { color: #ff6a5a; }
.rubberband-mark.up { color: #6ee07a; }
.rubberband-mark.reset { color: #e8e8e8; }
`;

interface Live {
  readonly el: HTMLElement;
  readonly fighter: number;
  age: number;
}

export class RubberbandMarks {
  readonly root = document.createElement('div');
  private live: Live[] = [];
  /** The newest Tick marked, per Fighter: a Rollback telling it again is ignored. */
  private marked = new Map<number, number>();
  /** Marks for Ticks before this one (the loop jumped past them) are ignored. */
  private floor = -Infinity;
  private readonly off: () => void;

  constructor(container: HTMLElement, enabled: boolean) {
    this.root.className = 'rubberband-marks';
    container.append(this.root);
    this.off = enabled ? onRubberbandMark((m) => this.add(m)) : () => undefined;
  }

  private add(m: RubberbandMark): void {
    if (m.tick < this.floor || m.tick <= (this.marked.get(m.fighter) ?? -Infinity)) return;
    this.marked.set(m.fighter, m.tick);
    // A newer mark over the same Fighter replaces the one still showing.
    this.live = this.live.filter((l) => (l.fighter === m.fighter ? (l.el.remove(), false) : true));
    const el = document.createElement('div');
    el.className = `rubberband-mark ${m.kind}`;
    el.textContent = GLYPH[m.kind];
    el.hidden = true;
    this.root.append(el);
    this.live.push({ el, fighter: m.fighter, age: 0 });
  }

  /** The loop jumped (a new Match, a Final Blow Shot): drop the marks and hear from `tick` on. */
  seek(tick: number): void {
    this.clear();
    this.marked = new Map();
    this.floor = tick;
  }

  /** Each frame, `seconds` of play (0 while paused): ages the marks and keeps each over its Fighter; `project` is `Renderer.toScreen`. */
  update(seconds: number, state: Pick<SimState, 'fighters'>, project: (p: Point) => { x: number; y: number } | null): void {
    if (this.live.length === 0) return;
    this.live = this.live.filter((m) => {
      m.age += seconds;
      const f = state.fighters[m.fighter];
      if (m.age >= RUBBERBAND_LIFE || !f || f.death) {
        m.el.remove();
        return false;
      }
      const screen = project({ x: f.position.x, y: f.y + STANDARD_HEIGHT * (f.size?.height ?? 1) + ABOVE, z: f.position.z });
      m.el.hidden = !screen;
      if (screen) {
        // A quick pop, then it rises a little and fades.
        const t = m.age / RUBBERBAND_LIFE;
        const scale = t < 0.12 ? 0.6 + 3.8 * t : 1.05 - 0.05 * Math.min(1, (t - 0.12) / 0.12);
        const rise = 18 * t;
        m.el.style.opacity = t < 0.7 ? '1' : ((1 - t) / 0.3).toFixed(3);
        m.el.style.transform = `translate(${screen.x.toFixed(1)}px, ${(screen.y - rise).toFixed(1)}px) translate(-50%, -100%) scale(${scale.toFixed(3)})`;
      }
      return true;
    });
  }

  clear(): void {
    for (const m of this.live) m.el.remove();
    this.live = [];
  }

  dispose(): void {
    this.off();
    this.root.remove();
  }
}
