/**
 * The ring round the crosshair that fills while the local Player holds a move that must be held until it is ready (a Whirlwind's coil, a Crescent
 * Wave's charge, a Hook and Fling's) and flashes as it is: letting go before that does nothing. Render only: it reads the state each frame, so a Rollback just redraws it.
 */
import { holdOf, holdTimings, inDuel, waveArmTicks, whirlwindTimings, type FighterState } from '../sim';
import type { TuningData } from '../tuning';

/** How far along (0 to 1, 1 once armed) the move Fighter `f` holds until it is ready is; null while it holds none. */
export function heldCharge(f: FighterState | undefined, tuning: TuningData): number | null {
  if (!f || !inDuel(f) || f.death) return null;
  const a = f.action;
  if (a.kind === 'Whirlwind' && a.phase === 'Wind-up') return a.armed ? 1 : Math.min(1, a.ticks / whirlwindTimings(tuning).armTicks);
  if (a.kind === 'Attack' && a.phase === 'Wind-up' && a.wave) return Math.min(1, a.wave.ticks / waveArmTicks(tuning, f.weapon, a.wave));
  if (a.kind === 'Hold' && a.role === 'Holder' && (a.phase === 'Charge' || a.phase === 'Wind-up')) {
    const { chargeEnd } = holdTimings(tuning, f.weapon, holdOf(a, tuning));
    // Full, it goes on by itself: the ring flashes on until it reaches out.
    return chargeEnd > 0 ? Math.min(1, f.motion.tick / chargeEnd) : null;
  }
  return null;
}

const SVG = 'http://www.w3.org/2000/svg';

export class ChargeRing {
  readonly root = document.createElement('div');
  private readonly fill: SVGCircleElement;

  constructor() {
    this.root.className = 'hud-charge';
    this.root.hidden = true;
    const svg = document.createElementNS(SVG, 'svg');
    // One unit is one `--px`; the ring is clear of the aiming cross's arms, which reach 8.5 out.
    svg.setAttribute('viewBox', '-16 -16 32 32');
    const circle = (name: string): SVGCircleElement => {
      const c = document.createElementNS(SVG, 'circle');
      c.setAttribute('class', name);
      c.setAttribute('r', '12');
      c.setAttribute('pathLength', '1');
      svg.append(c);
      return c;
    };
    circle('hud-charge-track');
    this.fill = circle('hud-charge-fill');
    this.root.append(svg);
  }

  update(f: FighterState | undefined, tuning: TuningData): void {
    const charge = heldCharge(f, tuning);
    this.root.hidden = charge === null;
    this.fill.style.strokeDashoffset = String(1 - (charge ?? 0));
    // Its flash plays once, as the class comes on.
    this.root.classList.toggle('ready', charge === 1);
  }
}

export const CHARGE_RING_CSS = `
.hud-charge { position: absolute; top: 50%; left: 50%; width: calc(var(--px) * 32); height: calc(var(--px) * 32); margin: calc(var(--px) * -16) 0 0 calc(var(--px) * -16); pointer-events: none; }
.hud-charge[hidden], .hud-cinematic .hud-charge { display: none; }
.hud-charge svg { display: block; width: 100%; height: 100%; overflow: visible; transform: rotate(-90deg); }
.hud-charge circle { fill: none; }
.hud-charge-track { stroke: #000a; stroke-width: 4; }
.hud-charge-fill { stroke: #f3e6c8; stroke-width: 2; stroke-dasharray: 1 1; }
.hud-charge.ready .hud-charge-fill { stroke: #ffd56a; stroke-dasharray: none; animation: hud-charge-flash 0.4s steps(6, end); }
.hud-charge.ready svg { animation: hud-charge-pop 0.4s steps(6, end); }
@keyframes hud-charge-flash { 0%, 35% { stroke: #fff; stroke-width: 5; filter: drop-shadow(0 0 3px #ffd56a); } 100% { stroke: #ffd56a; stroke-width: 2; filter: none; } }
@keyframes hud-charge-pop { 0% { transform: rotate(-90deg) scale(1.35); } 100% { transform: rotate(-90deg) scale(1); } }
@media (prefers-reduced-motion: reduce) { .hud-charge.ready svg { animation: none; } }
`;
