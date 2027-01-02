/**
 * A wave (docs/plans/specials.md, kind `wave`: the Crescent Wave): what a charged swing (`actions/wave.ts`) sends. As the swing's Release begins (`waveSent`) a
 * crescent of light leaves it, flies straight where its Fighter aims, and cuts each enemy in its way once, while the swing itself cuts as any other. A Player
 * pays on that Tick and no sooner. Once it has left, nothing done to its Fighter stops it.
 *
 * It flies with the Throwables (`SimState.daggers`, `advanceDaggers`) and strikes by their rules (`resolveDaggers`; Soldiers in the Crowd, `resolveSoldierHits`), as
 * one of data/projectiles.json with an `arc`. A Player's is aimed as a Throw is, at what the crosshair is on (`sightTarget`); an AI's flies along its facing and
 * pitch. What is its own is here: it is a row of lines across its way (`waveLines`), bowed and leaning, each swept like a Throwable's one path. A Wall, a shut
 * Door or the ground stops it when they meet its middle, and cut its side off there when they meet that (`WaveState.span`).
 */
import * as DMath from '../detMath';
import type { ArcTuning, ArenaGeometry, TuningData } from '../tuning';
import { projectileTuning } from '../tuning';
import { rightOf } from './actions/knockdown';
import { TICK_SECONDS } from './constants';
import type { DaggerSweep } from './dagger';
import type { Emit, WaveSentEvent } from './events';
import { groundBelow, wallHit } from './ground';
import { groundCrossing } from './groundCrossing';
import { waveSpecialOf } from './actions/wave';
import type { Sight } from './intent';
import type { Action, DaggerState, FighterState, WaveState } from './state';
import { add, length, normalize, scale, sub, type Vec3 } from './vec';

/** Its lines are no further apart than this (m): less than the thinnest limb is thick, so none slips between two. */
const LINE_SPACING = 0.15;

/** Its middle starts this far (m) before its Fighter's axis: anyone nearer than two bodies can stand is behind it. */
const STARTS = 0.55;

/** The ground and Walls are met in steps this long (m) at most. */
const STEP = 0.2;

const DEG = Math.PI / 180;

/** Past this much of a crouch a swing is a low one, and so is its wave. */
const LOW_CROUCH = 0.5;

/** The wave `f` lets go this Tick, its Action going from what it was to `now`: as a charged swing enters its Release. Null for none. */
export function waveSent(f: FighterState, now: Action, tuning: TuningData): Omit<WaveSentEvent, 'type' | 'fighter'> | null {
  if (now.kind !== 'Attack' || !now.wave || now.phase !== 'Release' || f.action.kind !== 'Attack' || f.action.phase !== 'Wind-up') return null;
  const special = waveSpecialOf(now.wave, tuning);
  return { name: special.name, kind: special.projectile, swing: now.direction === 'Left' ? 'Left' : 'Right', low: f.crouch > LOW_CROUCH };
}

/** How many lines a wave of `arc` is, its middle one flying where the wave is. */
export const waveLineCount = ({ width }: Pick<ArcTuning, 'width'>): number => 2 * Math.ceil(width / 2 / LINE_SPACING) + 1;

/** Where a share `u` of the way (-1 at its thrower's left end, 1 at its right) along a wave is, from its middle: what cuts, and what is drawn. */
export function waveOffset(arc: ArcTuning, velocity: Vec3, swing: WaveState['swing'], u: number): Vec3 {
  const ahead = normalize(velocity);
  const right = rightOf(DMath.atan2(ahead.x, ahead.z));
  const side = (u * arc.width) / 2;
  const back = arc.bow * u * u;
  // The swing comes down across the body from the side it is named for, and leans the wave with it.
  const up = -u * (arc.width / 2) * DMath.tan(arc.tilt * DEG) * (swing === 'Right' ? -1 : 1);
  return { x: right.x * side - ahead.x * back, y: up - ahead.y * back, z: right.z * side - ahead.z * back };
}

/** The lines of wave `d` that still fly, from its middle, by their number. */
function waveLines(d: DaggerState, arc: ArcTuning): { readonly offsets: readonly Vec3[]; readonly span: readonly [number, number] } {
  const n = waveLineCount(arc);
  return { offsets: Array.from({ length: n }, (_, k) => waveOffset(arc, d.velocity, d.wave!.swing, (2 * k) / (n - 1) - 1)), span: d.wave!.span ?? [0, n - 1] };
}

/** Whether the ground covers `p`: a slope rising to one side of a wave, or the lower side of one coming down. */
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

/** What is nearer its Fighter's axis than this (m, over the ground) is aimed at along the sight itself: the way from the Weapon to it would be off to a side. */
const AIM_FROM = 1;

/** The way (a unit vector) a wave leaving from `body` flies: at `target`, what its Player's `sight` meets; without a sight, along `f`'s facing and pitch. */
function aimed(f: FighterState, body: Vec3, aim: WaveAim | undefined): Vec3 {
  const level = DMath.cos(f.pitch);
  const along = { x: DMath.sin(f.facing) * level, y: DMath.sin(f.pitch), z: DMath.cos(f.facing) * level };
  if (!aim) return along;
  const to = sub(aim.target, body);
  return normalize(DMath.hypot(to.x, to.z) < AIM_FROM ? aim.sight.dir : to, along);
}

/** What a Player aims a wave by: the sight, and the point it meets. */
export interface WaveAim {
  readonly sight: Sight;
  readonly target: Vec3;
}

/**
 * The wave Fighter `index` sends on Tick `tick` (`WaveSent`), at `aim` (absent: ahead): from before its body, at the height its swing has. Null when a Wall
 * or the ground is nearer than that: it breaks there.
 */
export function launchWave(f: FighterState, index: number, tick: number, { kind, swing, low }: Pick<WaveSentEvent, 'kind' | 'swing' | 'low'>, aim: WaveAim | undefined, tuning: TuningData, arena: ArenaGeometry, emit: Emit): DaggerState | null {
  const { arc, speed } = projectileTuning(tuning, kind);
  if (!arc) throw new Error(`"${kind}" has no arc`);
  const body = { x: f.position.x, y: f.y + (low ? arc.low : arc.high), z: f.position.z };
  const direction = aimed(f, body, aim);
  const position = add(body, scale(direction, STARTS));
  const stopped = wallHit(body, position, arena)?.point ?? groundCrossing(body, position, arena, tuning)?.point;
  if (stopped) {
    emit({ type: 'WaveBroken', kind, point: stopped, direction, ended: true, ticks: 0, wave: { swing } });
    return null;
  }
  const d: DaggerState = { kind, owner: index, team: f.team, thrownAt: tick, position, velocity: scale(direction, speed), ticks: 0, wave: { swing } };
  const { offsets, span } = waveLines(d, arc);
  // (What a side of it is cut off by as it leaves is behind the swing: no sparks.)
  return { ...d, wave: spanned(d.wave!, sheared(null, position, offsets, span, arena, tuning, () => {}), offsets.length) };
}

/**
 * Fly wave `d` one Tick straight on: where it got to, and the sweep of each of its lines still flying (`DaggerSweep.lines`), all of them cut short where its
 * middle was stopped. Event `WaveBroken` where something stopped it or cut a side off.
 */
export function flyWave(d: DaggerState, arena: ArenaGeometry, tuning: TuningData, emit: Emit): { next: DaggerState; sweep: DaggerSweep } {
  const kind = projectileTuning(tuning, d.kind);
  const wave = d.wave!;
  const { offsets, span: whole } = waveLines(d, kind.arc!);
  const direction = normalize(d.velocity);
  const move = scale(d.velocity, TICK_SECONDS);
  const steps = Math.max(1, Math.ceil(length(move) / STEP));
  let at = d.position;
  let span = whole;
  let ended = false;
  for (let k = 1; k <= steps && !ended; k++) {
    const to = add(d.position, scale(move, k / steps));
    const stopped = wallHit(at, to, arena)?.point ?? groundCrossing(at, to, arena, tuning)?.point;
    if (stopped) {
      emit({ type: 'WaveBroken', kind: d.kind!, point: stopped, direction, ended: true, ticks: d.ticks, wave: spanned(wave, span, offsets.length) });
      at = stopped;
      ended = true;
    } else {
      span = sheared(at, to, offsets, span, arena, tuning, (point) => emit({ type: 'WaveBroken', kind: d.kind!, point, direction, ended: false, ticks: d.ticks, wave }));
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
