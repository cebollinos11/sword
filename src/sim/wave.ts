/**
 * A wave (docs/plans/specials.md, kind `wave`: the Crescent Wave): a Special that is a switch, as the Primed Blade is (`primed.ts`), and what it sends. On, it
 * waits for its Fighter's next Left or Right swing. As that swing's Release begins (`waveSent`) a crescent of light leaves it, flies straight the way the
 * Fighter faces and cuts each enemy in its way once, while the swing itself cuts as any other. It goes off, and a Player pays, on that Tick and no sooner: an Overhead
 * or a Thrust, a Feint, or a swing broken off in its Wind-up leaves it on. Once it has left, nothing done to its Fighter stops it.
 *
 * It flies with the Throwables (`SimState.daggers`, `advanceDaggers`) and strikes by their rules (`resolveDaggers`), as one of data/projectiles.json with an
 * `arc`. What is its own is here: it is a row of lines across its way (`waveLines`), bowed and leaning, each swept like a Throwable's one path, and it keeps
 * its height over the ground. Up and down slopes and stairs it follows; over a ledge down it flies on level; a Wall, a shut Door or a rise too high for it
 * stops it when they meet its middle, and cut its side off there when they meet that (`WaveState.span`).
 */
import type { ArcTuning, ArenaGeometry, TuningData } from '../tuning';
import { projectileTuning } from '../tuning';
import { rightOf } from './actions/knockdown';
import { TICK_SECONDS } from './constants';
import type { DaggerSweep } from './dagger';
import type { Emit, WaveSentEvent } from './events';
import { groundBelow, wallHit } from './ground';
import { groundCrossing } from './groundCrossing';
import { hasRageFor } from './rage';
import type { Action, DaggerState, FighterState, WaveState } from './state';
import { add, length, normalize, scale, sub, type Vec3 } from './vec';

/** Its lines are no further apart than this (m): less than the thinnest limb is thick, so none slips between two. */
const LINE_SPACING = 0.15;

/** Its middle starts this far (m) before its Fighter's axis: anyone nearer than two bodies can stand is behind it. */
const STARTS = 0.55;

/** The ground is followed, and Walls met, in steps this long (m) at most. */
const STEP = 0.2;

const DEG = Math.PI / 180;

/** Past this much of a crouch a swing is a low one, and so is its wave. */
const LOW_CROUCH = 0.5;

/** The wave `f` lets go this Tick, its Action going from what it was to `now`: with one switched on and paid for, as a side swing enters its Release. Null for none. */
export function waveSent(f: FighterState, now: Action, tuning: TuningData): Omit<WaveSentEvent, 'type' | 'fighter'> | null {
  if (now.kind !== 'Attack' || now.phase !== 'Release' || f.action.kind !== 'Attack' || f.action.phase !== 'Wind-up' || (now.direction !== 'Left' && now.direction !== 'Right')) return null;
  const special = f.special && tuning.specials.specials[f.special.name];
  return special?.kind === 'wave' && hasRageFor(f, tuning) ? { name: special.name, kind: special.projectile, swing: now.direction, low: f.crouch > LOW_CROUCH } : null;
}

/** How many lines a wave of `arc` is, its middle one flying where the wave is. */
export const waveLineCount = ({ width }: Pick<ArcTuning, 'width'>): number => 2 * Math.ceil(width / 2 / LINE_SPACING) + 1;

/** Where a share `u` of the way (-1 at its thrower's left end, 1 at its right) along a wave is, from its middle: what cuts, and what is drawn. */
export function waveOffset(arc: ArcTuning, velocity: Vec3, swing: WaveState['swing'], u: number): Vec3 {
  const ahead = normalize({ x: velocity.x, y: 0, z: velocity.z });
  const right = rightOf(Math.atan2(ahead.x, ahead.z));
  const side = (u * arc.width) / 2;
  const back = arc.bow * u * u;
  // The swing comes down across the body from the side it is named for, and leans the wave with it.
  const up = -u * (arc.width / 2) * Math.tan(arc.tilt * DEG) * (swing === 'Right' ? -1 : 1);
  return { x: right.x * side - ahead.x * back, y: up, z: right.z * side - ahead.z * back };
}

/** The lines of wave `d` that still fly, from its middle, by their number. */
function waveLines(d: DaggerState, arc: ArcTuning): { readonly offsets: readonly Vec3[]; readonly span: readonly [number, number] } {
  const n = waveLineCount(arc);
  return { offsets: Array.from({ length: n }, (_, k) => waveOffset(arc, d.velocity, d.wave!.swing, (2 * k) / (n - 1) - 1)), span: d.wave!.span ?? [0, n - 1] };
}

/** Whether the ground covers `p`: a slope rising to one side of a wave. */
const buried = (p: Vec3, arena: ArenaGeometry, tuning: TuningData): boolean => {
  const over = groundBelow(arena, p.x, p.z, p.y + tuning.fall.stepUp);
  return over !== null && over.y > p.y;
};

/**
 * What is left of `span` with the wave's middle at `at` (come from `from`; null: it has just left the swing): on either side of the middle, only the lines nearer it than
 * the first that something stops, on its own way or between the middle and it. `cut` hears where.
 */
function sheared(from: Vec3 | null, at: Vec3, offsets: readonly Vec3[], [first, last]: readonly [number, number], arena: ArenaGeometry, tuning: TuningData, cut: (point: Vec3) => void): readonly [number, number] {
  const middle = (offsets.length - 1) / 2;
  const side = (end: number, step: 1 | -1): number => {
    let kept = middle;
    let inner = at;
    for (let k = middle + step; step * (end - k) >= 0; k += step) {
      const p = add(at, offsets[k]!);
      const hit = wallHit(inner, p, arena)?.point ?? (from && (wallHit(add(from, offsets[k]!), p, arena)?.point ?? groundCrossing(add(from, offsets[k]!), p, arena, tuning)?.point)) ?? (buried(p, arena, tuning) ? p : null);
      if (hit) {
        cut(hit);
        return kept;
      }
      kept = k;
      inner = p;
    }
    return kept;
  };
  return [side(first, -1), side(last, 1)];
}

/** `wave` with what is left of it: `span` only once it is not whole. */
const spanned = (wave: WaveState, [first, last]: readonly [number, number], lines: number): WaveState => (first === 0 && last === lines - 1 ? wave : { ...wave, span: [first, last] });

/**
 * The wave Fighter `index` sends on Tick `tick` (`WaveSent`): before it, over the ground it stands on, or in a Jump the ground under it, so a leap throws it over nobody's
 * head. Null when a Wall is nearer than that: it breaks there.
 */
export function launchWave(f: FighterState, index: number, tick: number, { kind, swing, low }: Pick<WaveSentEvent, 'kind' | 'swing' | 'low'>, tuning: TuningData, arena: ArenaGeometry, emit: Emit): DaggerState | null {
  const { arc, speed } = projectileTuning(tuning, kind);
  if (!arc) throw new Error(`"${kind}" has no arc`);
  const height = low ? arc.low : arc.high;
  const ground = groundBelow(arena, f.position.x, f.position.z, f.y + tuning.fall.stepUp);
  const base = ground && f.y - ground.y <= tuning.fighter.height ? ground.y : f.y;
  const ahead = { x: Math.sin(f.facing), y: 0, z: Math.cos(f.facing) };
  const body = { x: f.position.x, y: base + height, z: f.position.z };
  const position = add(body, scale(ahead, STARTS));
  const stopped = wallHit(body, position, arena)?.point ?? groundCrossing(body, position, arena, tuning)?.point;
  if (stopped) {
    emit({ type: 'WaveBroken', kind, point: stopped, direction: ahead, ended: true });
    return null;
  }
  const d: DaggerState = { kind, owner: index, team: f.team, thrownAt: tick, position, velocity: scale(ahead, speed), ticks: 0, wave: { height, swing } };
  const { offsets, span } = waveLines(d, arc);
  // (What a side of it is cut off by as it leaves is behind the swing: no sparks.)
  return { ...d, wave: spanned(d.wave!, sheared(null, position, offsets, span, arena, tuning, () => {}), offsets.length) };
}

/**
 * Fly wave `d` one Tick over the ground: where it got to, and the sweep of each of its lines still flying (`DaggerSweep.lines`), all of them cut short where its
 * middle was stopped. Event `WaveBroken` where something stopped it or cut a side off.
 */
export function flyWave(d: DaggerState, arena: ArenaGeometry, tuning: TuningData, emit: Emit): { next: DaggerState; sweep: DaggerSweep } {
  const kind = projectileTuning(tuning, d.kind);
  const wave = d.wave!;
  const { offsets, span: whole } = waveLines(d, kind.arc!);
  const direction = normalize(d.velocity);
  const move = scale(d.velocity, TICK_SECONDS);
  const steps = Math.max(1, Math.ceil(length(move) / STEP));
  const { stepUp } = tuning.fall;
  let at = d.position;
  let span = whole;
  let ended = false;
  for (let k = 1; k <= steps && !ended; k++) {
    const x = d.position.x + (move.x * k) / steps;
    const z = d.position.z + (move.z * k) / steps;
    const base = at.y - wave.height;
    const ground = groundBelow(arena, x, z, base + stepUp);
    const to = { x, y: (ground && ground.y >= base - stepUp ? ground.y : base) + wave.height, z };
    const stopped = wallHit(at, to, arena)?.point ?? groundCrossing(at, to, arena, tuning)?.point;
    if (stopped) {
      emit({ type: 'WaveBroken', kind: d.kind!, point: stopped, direction, ended: true });
      at = stopped;
      ended = true;
    } else {
      span = sheared(at, to, offsets, span, arena, tuning, (point) => emit({ type: 'WaveBroken', kind: d.kind!, point, direction, ended: false }));
      at = to;
    }
  }
  const next: DaggerState = { ...d, position: at, ticks: d.ticks + 1, wave: spanned(wave, span, offsets.length) };
  const moved = sub(at, d.position);
  const lines = offsets.slice(span[0], span[1] + 1).map((o) => {
    const from = add(d.position, o);
    return { from, to: add(from, moved) };
  });
  return { next, sweep: { from: d.position, to: at, ended: ended || next.ticks >= kind.maxTicks, dagger: d, lines } };
}
