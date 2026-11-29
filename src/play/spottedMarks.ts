/**
 * Spotted Marks: a "!" pops up for a moment over one Soldier of each Delver Warband that has just seen the party and given chase (its
 * mode turned CHASE), the one nearest the Fighter it chases. Every Warband that spots gets one, even when its "I found you" call is
 * not played (another Warband's was, just before). Render only: it reads each Tick's Crowd (like `DamageNumbers` reads events) and
 * never touches the Simulation. A Tick is read once however often rollback re-simulates it; `seek` when the loop jumps.
 */
import { CHASE, groundHeight, battlefieldOf, type CrowdState, type SimState } from '../sim';
import { arenaTuning } from '../sim/delver';
import type { TuningData } from '../tuning';

type Point = { readonly x: number; readonly y: number; readonly z: number };

/** Seconds a mark shows, and metres above a standard Soldier's height it floats. */
export const SPOTTED_LIFE = 0.4;
const STANDARD_HEIGHT = 1.8;
const ABOVE = 0.45;

export const SPOTTED_MARKS_CSS = `
.spotted-marks { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
.spotted-mark { position: absolute; left: 0; top: 0; font-family: var(--font-body); font-size: 3.4rem; line-height: 1; color: #ffd24a; text-shadow: var(--px) var(--px) 0 #000, calc(var(--px) * -1) var(--px) 0 #000, var(--px) calc(var(--px) * -1) 0 #000, calc(var(--px) * -1) calc(var(--px) * -1) 0 #000; will-change: transform; }
`;

/** Where Soldier `i` stands now: in the Crowd, or as the Fighter it is promoted into. Null once it is gone. */
function soldierAt(crowd: CrowdState, fighters: SimState['fighters'], i: number): { x: number; z: number; feet?: number; height: number } | null {
  if (!crowd.alive[i]) return null;
  const slot = crowd.slot[i]!;
  if (slot >= 0) {
    const f = fighters[slot];
    return f ? { x: f.position.x, z: f.position.z, feet: f.y, height: f.size?.height ?? 1 } : null;
  }
  return { x: crowd.x[i]!, z: crowd.z[i]!, height: crowd.sizeHeight[i] ?? 1 };
}

/**
 * The Soldiers to mark between two Crowd states (`prev` the last one read): for each Warband that took up the chase since, its living
 * Soldier (in the Crowd or promoted) nearest the Fighter it chases (nearest its anchor if that Fighter is not found). Pure.
 */
export function spottersFor(prev: CrowdState | undefined, now: CrowdState | undefined, fighters: SimState['fighters']): number[] {
  const was = prev?.warbands?.mode;
  const w = now?.warbands;
  if (!now || !was || !w || was.length !== w.mode.length) return [];
  const out: number[] = [];
  for (let q = 0; q < w.mode.length; q++) {
    if (w.mode[q] !== CHASE || was[q] === CHASE) continue;
    const quarry = fighters[w.chased[q]!];
    const tx = quarry ? quarry.position.x : now.squads.x[q]!;
    const tz = quarry ? quarry.position.z : now.squads.z[q]!;
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < now.squad.length; i++) {
      if (now.squad[i] !== q) continue;
      const at = soldierAt(now, fighters, i);
      if (!at) continue;
      const d = (at.x - tx) ** 2 + (at.z - tz) ** 2;
      if (d < bestD) [best, bestD] = [i, d];
    }
    if (best >= 0) out.push(best);
  }
  return out;
}

interface Live {
  readonly el: HTMLElement;
  readonly soldier: number;
  /** The Floor it was spotted on: a new Floor's Crowd is another, so its marks go. */
  readonly arena: string;
  age: number;
}

export class SpottedMarks {
  readonly root = document.createElement('div');
  private live: Live[] = [];
  private lastTick = -Infinity;
  private lastCrowd: CrowdState | undefined;

  constructor(container: HTMLElement) {
    this.root.className = 'spotted-marks';
    container.append(this.root);
  }

  /** After each Tick's step: marks the Warbands that spotted the party that Tick (once per Tick). */
  onTick(tick: number, duel: Pick<SimState, 'crowd' | 'fighters' | 'arena'>): void {
    if (tick <= this.lastTick) return;
    this.lastTick = tick;
    for (const soldier of spottersFor(this.lastCrowd, duel.crowd, duel.fighters)) {
      const el = document.createElement('div');
      el.className = 'spotted-mark';
      el.textContent = '!';
      el.hidden = true;
      this.root.append(el);
      this.live.push({ el, soldier, arena: duel.arena, age: 0 });
    }
    this.lastCrowd = duel.crowd;
  }

  /** The loop jumped (a new Match, a Final Blow Shot): drop the marks and read from `tick` on. */
  seek(tick: number): void {
    this.lastTick = tick;
    this.lastCrowd = undefined;
    this.clear();
  }

  /** Each frame, `seconds` of play (0 while paused): ages the marks and keeps each over its Soldier as it moves; `project` is `Renderer.toScreen`. */
  update(seconds: number, state: Pick<SimState, 'crowd' | 'fighters' | 'arena'>, tuning: TuningData, project: (p: Point) => { x: number; y: number } | null): void {
    if (this.live.length === 0) return;
    const crowd = state.crowd;
    const heights = crowd ? battlefieldOf(arenaTuning(tuning, state.arena).battle, state.arena)?.heights : undefined;
    this.live = this.live.filter((m) => {
      m.age += seconds;
      const at = crowd && m.arena === state.arena && m.soldier < crowd.alive.length ? soldierAt(crowd, state.fighters, m.soldier) : null;
      if (m.age >= SPOTTED_LIFE || !at) {
        m.el.remove();
        return false;
      }
      const feet = at.feet ?? (heights ? groundHeight(heights, crowd!.surface[m.soldier] ?? -1, at.x, at.z) : 0);
      const screen = project({ x: at.x, y: feet + STANDARD_HEIGHT * at.height + ABOVE, z: at.z });
      m.el.hidden = !screen;
      if (screen) {
        // A quick pop: it springs up a little larger, then settles.
        const t = m.age / SPOTTED_LIFE;
        const scale = t < 0.25 ? 0.6 + 1.8 * t : 1.05 - 0.05 * Math.min(1, (t - 0.25) / 0.25);
        m.el.style.transform = `translate(${screen.x.toFixed(1)}px, ${screen.y.toFixed(1)}px) translate(-50%, -100%) scale(${scale.toFixed(3)})`;
      }
      return true;
    });
  }

  clear(): void {
    for (const m of this.live) m.el.remove();
    this.live = [];
  }

  dispose(): void {
    this.root.remove();
  }
}
