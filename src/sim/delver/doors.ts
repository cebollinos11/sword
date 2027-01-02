/**
 * A Floor's Doors (docs/plans/doors.md, ADR 0037): where they stand, a pure pick from the plan (nothing of the plan, its Map Source or its fields
 * knows of them: every route runs through a Door as if it stood open), and how each opens and shuts, one `DoorState` a Door in the Run's state.
 */
import type { WallSegment } from '../../tuning';
import type { DelverDoorTuning } from '../../tuning/delver';
import { secondsToTicks } from '../constants';
import { inDuel } from '../duel';
import type { Intent } from '../intent';
import { runPick } from '../runPick';
import type { CrowdState } from '../crowd';
import type { FighterState } from '../state';
import { CHASE } from '../warbandAware';
import type { DelverHallKind, FloorPlan } from './plan';

/** How far (m) into its Passage from its Hall a Door stands. */
export const DOOR_INSET = 0.5;
/** A Door's height (m); the wall over it reaches the Passage's roof. */
export const DOOR_TALL = 3;
/** The widest (m) and shortest (m) Passage end that takes a Door: a plain 3 m Passage, with room for the leaves to swing into it. */
const WIDEST = 3;
const SHORTEST = 3;
/** The Boss Hall's only way in may be this short (m) at the Door's end (an S Passage's): the leaves, half as wide as the Door, still swing clear. */
const SHORTEST_BOSS = 2.5;
/** The salt of the Doors' picks (`runPick`), apart from every other. */
const SALT_DOOR = 9001;
/** A body this near (m) past its own radius from a shut Door touches it. */
const TOUCH = 0.12;
/** The share of a full walk a body must press against a Door to push it. */
const PRESS = 0.2;
/** How far (m) from a shut Door an AI's Fighter with an enemy just beyond opens it, and how far beyond it that enemy may stand. */
const BREACH = 2;
const BREACH_BEYOND = 4;
/** A calm enemy this near (m) a Door the party left open is walking through it. */
const TAKES = 0.5;
/** The farthest ahead (m) a Soldier of the Crowd's walk is followed to the Door it is coming to. */
const AHEAD = 3;

/** One Door: its Passage, and the segment it shuts, from jamb to jamb, as a Wall. */
export interface FloorDoor {
  readonly passage: number;
  readonly wall: WallSegment;
  /** The unit way out of its Hall, into its Passage: `DoorState.way` 1 swings this way, -1 the other. */
  readonly swing: { readonly x: number; readonly z: number };
  /** The Passage's roof (m). */
  readonly roof: number;
}

/** One Door's state. */
export interface DoorState {
  /** 0 shut; below 0 opening, counting up a Tick at a time (still solid); above 0 open, the Ticks left before it shuts (which `party` holds still). */
  readonly ticks: number;
  /** Which way it swings, away from who opened it: 1 into its Passage, -1 into its Hall. */
  readonly way: 1 | -1;
  /** A Fighter of the party opened it: it stands open until an enemy shuts it (`stepDoors`). */
  readonly party?: true;
}

export const SHUT_DOOR: DoorState = { ticks: 0, way: 1 };

const kept = new WeakMap<FloorPlan, { readonly rules: DelverDoorTuning; readonly doors: readonly FloorDoor[] }>();
const NONE: readonly FloorDoor[] = [];

/** The percent chance that a Passage to a Hall of this kind has a Door; null: never (the Entrance). */
function chance(kind: DelverHallKind, rules: DelverDoorTuning): number | null {
  if (kind === 'Entrance') return null;
  if (kind === 'Boss') return rules.percent.boss;
  if (kind === 'Mirror') return 100;
  if (kind === 'Treasure' || kind === 'Prisoner') return rules.percent.prize;
  return kind === 'Rest' ? rules.percent.rest : rules.percent.plain;
}

/**
 * The Doors of Floor `plan`, in Passage order: at most one a Passage, only a flat one 3 m wide at the Door's end, at the end of the Hall likelier to have one
 * (`b`'s on a tie). The Boss Hall's Passage goes by the Boss Hall's chance alone, its Door at that Hall, and need be flat only there; the Mirror Hall's has one always, likewise. None without `rules`, or on the Set Piece Gallery's Floors. Kept by plan; never state.
 */
export function floorDoors(plan: FloorPlan, rules: DelverDoorTuning | undefined): readonly FloorDoor[] {
  if (!rules || plan.gallery) return NONE;
  const got = kept.get(plan);
  if (got && got.rules === rules) return got.doors;
  const doors = plan.passages.flatMap((p, n): FloorDoor[] => {
    const a = chance(plan.halls[p.a]!.kind, rules);
    const b = chance(plan.halls[p.b]!.kind, rules);
    if (a === null || b === null) return [];
    const [bossA, bossB] = [p.a, p.b].map((h) => plan.halls[h]!.kind === 'Boss' || plan.halls[h]!.kind === 'Mirror');
    const boss = bossA || bossB;
    if ((!boss && p.ya !== p.yb) || runPick(plan.seed, plan.floor, n, SALT_DOOR, 100) >= (bossA ? a : bossB ? b : Math.max(a, b))) return [];
    const atB = boss ? !!bossB : b >= a;
    const piece = p.pieces[atB ? p.pieces.length - 1 : 0]!;
    if (piece.corner || piece.outline || piece.y0 !== piece.y1) return [];
    const side = atB ? p.sideB : p.sideA;
    const { x0, x1, z0, z1 } = piece.rect;
    // `side` is the Hall's side the Passage leaves by: the Passage runs on that way from it.
    const swing = { x: side === 'e' ? 1 : side === 'w' ? -1 : 0, z: side === 'n' ? 1 : side === 's' ? -1 : 0 };
    const [wide, long] = swing.x === 0 ? [x1 - x0, z1 - z0] : [z1 - z0, x1 - x0];
    if (wide > WIDEST || long < (boss ? SHORTEST_BOSS : SHORTEST)) return [];
    const x = swing.x > 0 ? x0 + DOOR_INSET : x1 - DOOR_INSET;
    const z = swing.z > 0 ? z0 + DOOR_INSET : z1 - DOOR_INSET;
    const [from, to] = swing.x === 0 ? [{ x: x0, z }, { x: x1, z }] : [{ x, z: z0 }, { x, z: z1 }];
    return [{ passage: n, wall: { id: `DOOR_${p.id}`, a: from, b: to, bottom: piece.y0, top: piece.y0 + DOOR_TALL }, swing, roof: piece.y0 + 4 }];
  });
  kept.set(plan, { rules, doors });
  return doors;
}

/** The Doors that stand in the way now, as Walls: those shut, or still opening. */
export const shutDoors = (doors: readonly FloorDoor[], state: readonly DoorState[] | undefined): WallSegment[] => (state ? doors.flatMap((d, k) => ((state[k]?.ticks ?? 0) <= 0 ? [d.wall] : [])) : []);

/** What moved on the Floor this Tick, as the Doors feel it. */
export interface DoorTick {
  /** The Fighter Pool after the Tick, the Intents it was stepped with, and the slots people play (they push Doors only by walking into them). */
  readonly fighters: readonly FighterState[];
  readonly intents: readonly Intent[];
  readonly people: readonly number[];
  readonly crowd: CrowdState;
  /** A Fighter's body radius and a level's height (m). */
  readonly radius: number;
  readonly level: number;
  /** The height (m) of the floor Soldier `i` of the Crowd stands on. */
  readonly soldierY: (i: number) => number;
  /** The Door that is locked (docs/plans/mirror.md), if any: shut, it stays shut whoever pushes. */
  readonly locked?: number;
}

/** How far (m) (x, z) is from segment `w`, seen from above. */
function apart(w: WallSegment, x: number, z: number): number {
  const ex = w.b.x - w.a.x;
  const ez = w.b.z - w.a.z;
  const t = Math.min(1, Math.max(0, ((x - w.a.x) * ex + (z - w.a.z) * ez) / (ex * ex + ez * ez)));
  return Math.hypot(x - w.a.x - ex * t, z - w.a.z - ez * t);
}

/** Whether (x, z) lies more than `m` from segment `w` along x or z alone: cheap, and true of nearly all of a Floor's Soldiers, none of which `apart` puts within `m`. */
const wellClear = (w: WallSegment, x: number, z: number, m: number): boolean =>
  x < Math.min(w.a.x, w.b.x) - m - 1e-6 || x > Math.max(w.a.x, w.b.x) + m + 1e-6 || z < Math.min(w.a.z, w.b.z) - m - 1e-6 || z > Math.max(w.a.z, w.b.z) + m + 1e-6;

/** Whether the line (x, z) to (tx, tz) crosses segment `w`, seen from above. */
function crosses(w: WallSegment, x: number, z: number, tx: number, tz: number): boolean {
  const ex = w.b.x - w.a.x;
  const ez = w.b.z - w.a.z;
  const side = (px: number, pz: number) => ex * (pz - w.a.z) - ez * (px - w.a.x);
  const across = (px: number, pz: number) => (tx - x) * (pz - z) - (tz - z) * (px - x);
  return side(x, z) * side(tx, tz) <= 0 && across(w.a.x, w.a.z) * across(w.b.x, w.b.z) <= 0;
}

/** Whether a shut Door stands between eyes over (x, z), feet at `y`, and (tx, tz), feet at `ty`. A height that is not a number is on every level. */
export function doorBetween(shut: readonly WallSegment[], x: number, z: number, y: number, tx: number, tz: number, ty: number): boolean {
  const low = Math.min(y, ty);
  return shut.some((w) => !(low < w.bottom - 1 || low > w.top) && crosses(w, x, z, tx, tz));
}

/**
 * The Doors one Tick on. A shut Door starts to open when a Fighter walks into it, when a Soldier of the Crowd (which no Door stops) is about to walk
 * through it, or when an AI's Fighter that is aware has an enemy just the other side; it swings away from them. One an enemy opened shuts
 * `holdSeconds` after the last living body left `near` (or, of an aware enemy, `fight`), so never on anyone, nor in a fight. One the party
 * opened stands open until an enemy that chases no one (a patrol on its round, a Warband going home) walks through: it then shuts behind them
 * as one they opened. The same array when nothing changed. Pure.
 */
export function stepDoors(doors: readonly FloorDoor[], state: readonly DoorState[], rules: DelverDoorTuning, tick: DoorTick): readonly DoorState[] {
  const { fighters, intents, people, crowd, radius, level } = tick;
  const opening = Math.max(1, secondsToTicks(rules.openSeconds));
  const hold = Math.max(1, secondsToTicks(rules.holdSeconds));
  /** Whether Soldier i of the Crowd belongs to a Warband that chases no one. */
  const calm = (i: number | undefined): boolean => i !== undefined && crowd.warbands !== undefined && crowd.squad[i]! >= 0 && crowd.warbands.mode[crowd.squad[i]!] !== CHASE;
  const next = doors.map(({ wall, swing }, k): DoorState => {
    const door = state[k] ?? SHUT_DOOR;
    const was = door.ticks;
    if (k === tick.locked) return SHUT_DOOR;
    if (was < 0) return { ...door, ticks: was === -1 ? hold : was + 1 };
    const here = (y: number) => Math.abs(y - wall.bottom) < level;
    const standing = fighters.flatMap((f, i) => (inDuel(f) && f.hp > 0 && here(f.y) ? [{ f, i, d: apart(wall, f.position.x, f.position.z) }] : []));
    const aware = (f: FighterState) => f.soldier?.role !== 'Unaware';
    /** The living Soldiers in the Crowd within `m` of it. */
    const crowdIn = (m: number): number[] => crowd.x.flatMap((x, i) => (crowd.alive[i] === 1 && crowd.slot[i]! < 0 && !wellClear(wall, x, crowd.z[i]!, m) && apart(wall, x, crowd.z[i]!) < m && here(tick.soldierY(i)) ? [i] : []));
    if (door.party && was > 0) {
      const taken = standing.some(({ f, d }) => f.team !== 0 && d < TAKES && calm(f.soldier?.index)) || crowdIn(TAKES).some(calm);
      return taken ? { ticks: hold, way: door.way } : door;
    }
    if (was > 0) {
      const held =
        standing.some(({ f, d }) => d < rules.near || (f.team !== 0 && aware(f) && d < rules.fight)) ||
        crowdIn(rules.near).length > 0;
      const ticks = held ? hold : was - 1;
      return ticks === was ? door : ticks === 0 ? SHUT_DOOR : { ...door, ticks };
    }
    const pushes = standing.find(({ f, i, d }) => {
      const move = intents[i]?.move;
      if (!move || d > radius * (f.size?.thick ?? 1) + TOUCH) return false;
      // Walking at it: the walk's part square to the Door, from the side it stands on.
      const nx = wall.b.z - wall.a.z;
      const nz = wall.a.x - wall.b.x;
      const l = Math.hypot(nx, nz);
      const side = Math.sign((f.position.x - wall.a.x) * nx + (f.position.z - wall.a.z) * nz);
      return (-side * (move.x * nx + move.z * nz)) / l > PRESS;
    });
    const breaches = () =>
      standing.find(({ f, i, d }) => d < BREACH && !people.includes(i) && aware(f) && standing.some((o) => o.f.team !== f.team && o.d < BREACH_BEYOND && crosses(wall, f.position.x, f.position.z, o.f.position.x, o.f.position.z)));
    // A Soldier walks through no Door: it is open by the time it gets there.
    const coming = (): number =>
      crowd.x.findIndex((x, i) => {
        if (!crowd.alive[i] || crowd.slot[i]! >= 0 || wellClear(wall, x, crowd.z[i]!, AHEAD)) return false;
        const [vx, vz] = [crowd.vx[i]!, crowd.vz[i]!];
        const speed = Math.hypot(vx, vz);
        if (speed < 1e-3) return false;
        const z = crowd.z[i]!;
        const ahead = Math.min(AHEAD, speed * (rules.openSeconds + 0.5)) / speed;
        return apart(wall, x, z) < AHEAD && crosses(wall, x, z, x + vx * ahead, z + vz * ahead) && here(tick.soldierY(i));
      });
    /** It opens for whoever stands at (x, z), away from them. */
    const open = (x: number, z: number, party: boolean): DoorState => {
      const beyond = (x - (wall.a.x + wall.b.x) / 2) * swing.x + (z - (wall.a.z + wall.b.z) / 2) * swing.z;
      return { ticks: -opening, way: beyond > 0 ? -1 : 1, ...(party ? { party: true as const } : {}) };
    };
    const opener = (pushes ?? breaches())?.f;
    if (opener) return open(opener.position.x, opener.position.z, opener.team === 0);
    const i = coming();
    return i < 0 ? door : open(crowd.x[i]!, crowd.z[i]!, false);
  });
  return next.some((n, k) => n !== state[k]) ? next : state;
}
