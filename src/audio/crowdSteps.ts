/**
 * The footsteps of a Delver Floor's Crowd Soldiers (docs/plans/footsteps.md, Stage 2). A Soldier in the Crowd has no Gait and emits no `Step`,
 * so its footfalls are made up here from how far it walks: one each `audio.steps.crowd.stride`, left and right in turn, each Soldier starting
 * at its own point in the stride so a Warband in Formation does not march in lock-step. A Soldier standing is silent.
 *
 * Only the steps that tell the Player something play: of each Warband only its few moving Soldiers nearest the ears, louder the more of it
 * moves (a big patrol sounds heavier, not like a crowd), and only within `range`. A chasing Warband's steps sound as a run: a hunt, not a
 * patrol. Promoted Soldiers are Fighters and step with their own Gait, but count in their Warband's few (given `promoted`): of a patrol
 * half promoted near the Player, still only its nearest few are heard, Fighters or not (`heardFighters`). In a Battle (no Warbands) nothing steps here: the din carries the army.
 *
 * `heightOf` (Soldier index to the height of its feet), where the Floor's ground is known, places each step on its Soldier's level.
 *
 * Pure: the Crowd before and after a Tick and what is carried from Tick to Tick in, the cues (nearest first) and the new carry out. Reads the
 * Crowd only, never the clock, so it does not depend on the frame rate. The player thins the cues out to `perSecond`.
 */
import { CHASE, type CrowdState, type FighterState } from '../sim';
import type { StepHearing } from '../tuning';
import type { FootstepCue } from './cues';
import type { Ears } from './spatial';

/** Below this speed (m/s) a Soldier stands rather than walks (the impostor's `WALK_SPEED_MIN`: it is drawn standing too). */
export const CROWD_WALK_MIN = 0.4;
/** A Soldier that moved further than this (m) in one Tick was put somewhere, not walked: it starts its stride afresh. */
const JUMPED = 2;

/** What is carried from Tick to Tick: per Soldier, how far it has left to walk to its next footfall, and which foot that is (0 left, 1 right). */
export interface CrowdStrides {
  readonly toNext: readonly number[];
  readonly foot: readonly number[];
}

/** Soldier `i`'s bulk for its footfalls: its Size's height × thickness (1 the standard body). */
const bulkOf = (crowd: CrowdState, i: number): number => (crowd.sizeHeight[i] ?? 1) * (crowd.sizeThick[i] ?? 1);

/** Soldier `i`'s own point in its stride: the distance to its first footfall, spread by the golden ratio as the impostors' clips are. */
const firstStep = (i: number, stride: number): number => stride * (1 - ((i * 0.6180339887) % 1));

/** The Match's Fighters, for a Warband's promoted Soldiers: where each is, and whether its body is moving (`BodyMotion`). */
export interface Promoted {
  readonly fighters: readonly FighterState[];
  readonly moving: (fighter: number) => boolean;
}

export interface CrowdSteps {
  /** The Crowd's footfalls this Tick, nearest first. */
  readonly cues: FootstepCue[];
  readonly carry: CrowdStrides | null;
  /** The promoted Warband Soldiers whose own steps are heard (among their Warband's nearest), by Fighter, with their Warband's level. */
  readonly heardFighters: ReadonlyMap<number, number>;
}

const NONE: ReadonlyMap<number, number> = new Map();

export function crowdSteps(
  prev: CrowdState | undefined,
  now: CrowdState | undefined,
  carry: CrowdStrides | null,
  ears: Ears | null,
  steps: StepHearing,
  heightOf?: (i: number) => number,
  promoted?: Promoted,
): CrowdSteps {
  const warbands = now?.warbands;
  if (!now || !warbands) return { cues: [], carry: null, heardFighters: NONE };
  const { stride, range, perWarband, mass, hurry } = steps.crowd;
  const n = now.alive.length;
  const fresh = !carry || carry.toNext.length !== n;
  const toNext = fresh ? Array.from({ length: n }, (_, i) => firstStep(i, stride)) : [...carry.toNext];
  const foot = fresh ? new Array<number>(n).fill(0) : [...carry.foot];
  const before = prev && prev.alive.length === n ? prev : undefined;

  /** Whether Soldier `i` is in the Crowd and walking now. */
  const walking = (i: number) => !!now.alive[i] && now.slot[i]! < 0 && Math.hypot(now.vx[i]!, now.vz[i]!) >= CROWD_WALK_MIN;
  /** The Fighter Soldier `i` was promoted to, if it is one, moving and not the listener's own. */
  const promotedMoving = (i: number): FighterState | undefined => {
    const slot = now.slot[i]!;
    if (!promoted || !now.alive[i] || slot < 0 || slot === ears?.fighter) return undefined;
    const f = promoted.fighters[slot];
    return f && !f.death && promoted.moving(slot) ? f : undefined;
  };
  const away = (i: number) => (ears ? Math.hypot(now.x[i]! - ears.position.x, now.z[i]! - ears.position.z) : Infinity);

  // 1. Every Soldier walks on through its stride; those whose foot comes down this Tick are the candidates.
  const fell: { i: number; foot: number }[] = [];
  for (let i = 0; i < n; i++) {
    if (!now.alive[i] || now.slot[i]! >= 0 || !before || !before.alive[i] || before.slot[i]! >= 0) {
      // Fallen, promoted, or just back in the Crowd: it starts afresh when it next walks here.
      toNext[i] = firstStep(i, stride);
      continue;
    }
    if (!walking(i)) continue;
    const moved = Math.hypot(now.x[i]! - before.x[i]!, now.z[i]! - before.z[i]!);
    if (moved > JUMPED) {
      toNext[i] = firstStep(i, stride);
      continue;
    }
    toNext[i]! -= moved;
    if (toNext[i]! <= 0) {
      fell.push({ i, foot: foot[i]! });
      foot[i] = 1 - foot[i]!;
      // One footfall a Tick at most: a Soldier never walks two strides in a Tick.
      toNext[i] = Math.max(toNext[i]! + stride, stride * 0.5);
    }
  }
  if (!ears || (fell.length === 0 && !promoted)) return { cues: [], carry: { toNext, foot }, heardFighters: NONE };

  // 2. Of each Warband, only its `perWarband` moving Soldiers nearest the ears are heard, in the Crowd or promoted; how many of it move in
  // range makes them louder.
  const heard = new Set<number>();
  const loud = new Map<number, number>();
  const bySquad = new Map<number, { i: number; d: number }[]>();
  for (let i = 0; i < n; i++) {
    const f = promotedMoving(i);
    if (!f && !walking(i)) continue;
    const d = f ? Math.hypot(f.position.x - ears.position.x, f.position.z - ears.position.z) : away(i);
    if (d > range) continue;
    const q = now.squad[i]!;
    // A Soldier of no Warband is heard on its own.
    const key = q >= 0 ? q : -1 - i;
    let list = bySquad.get(key);
    if (!list) bySquad.set(key, (list = []));
    list.push({ i, d });
  }
  for (const [key, list] of bySquad) {
    list.sort((a, b) => a.d - b.d);
    for (const { i } of list.slice(0, perWarband)) heard.add(i);
    loud.set(key, Math.min(mass, 1 + Math.log2(Math.max(1, list.length / perWarband))));
  }
  const heardFighters = new Map<number, number>();
  for (const i of heard) {
    if (now.slot[i]! < 0) continue;
    const q = now.squad[i]!;
    heardFighters.set(now.slot[i]!, loud.get(q >= 0 ? q : -1 - i)!);
  }

  const cues: { cue: FootstepCue; d: number }[] = [];
  for (const { i, foot: f } of fell) {
    if (!heard.has(i)) continue;
    const q = now.squad[i]!;
    const chasing = q >= 0 && q < warbands.mode.length && warbands.mode[q] === CHASE;
    const level = loud.get(q >= 0 ? q : -1 - i)! * (chasing ? hurry : 1);
    const bulk = bulkOf(now, i);
    cues.push({
      d: away(i),
      cue: {
        sound: 'Footstep',
        soldier: i,
        team: now.team[i]!,
        foot: f === 0 ? 'left' : 'right',
        pace: chasing ? 'run' : 'walk',
        stride,
        ...(level !== 1 && { level }),
        ...(bulk !== 1 && { bulk }),
        // Its height, where known (on its Walk Surface), places it on its level; else it is heard by its distance over the ground.
        ...(heightOf ? { at: { x: now.x[i]!, y: heightOf(i), z: now.z[i]! } } : { at: { x: now.x[i]!, y: 0, z: now.z[i]! }, flat: true }),
      },
    });
  }
  cues.sort((a, b) => a.d - b.d);
  return { cues: cues.map((c) => c.cue), carry: { toNext, foot }, heardFighters };
}
