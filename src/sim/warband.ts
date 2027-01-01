/**
 * Warbands (docs/plans/delver.md, Stage 3): the Squads of a Delver Run's Floor, which guard a post or patrol a loop, chase a party Fighter they
 * see and return home. This file holds their state and modes; they are deployed by `deployWarbands` (`sim/delver/warbands.ts`).
 */
import * as DMath from '../detMath';
import { MAX_DOOR_SIZE, type BattleTuning, type DelverTuning, type WallSegment } from '../tuning';
import type { Rect } from '../map/source';
import { doorBetween } from './delver/doors';
import type { DelverHoldTuning } from '../tuning/delver';
import { groundOf, soldierHeight } from './battlefield';
import { secondsToTicks } from './constants';
import { walkDistance, walkField, type CrowdFighter, type CrowdState, type SquadBrain } from './crowd';
import { clearanceAt, inSight, lineClear, steerToward, type BattleMap, type DestinationFields } from './destinations';
import type { WarbandHomes } from './delver/warbands';
import { gapBetween, inView, riseTo, seesBody, type SightBody } from './sight';
import { brainTicks, closeRanks, COLUMN, formationSpot, LINE, LOOSE, squadNarrows, walkAnchors, type SquadState, type SquadStep } from './squad';
import { BACK, CHASE, GUARD, LEASHED, PATROL, RETURN, STAND, warbandStands, warbandUnaware } from './warbandAware';

/** A Warband's mode: holding its post, walking its loop, following a party Fighter it saw, or walking home (in `warbandAware.ts`). */
export { CHASE, GUARD, PATROL, RETURN, soldierPosted, soldierUnaware, warbandStands, warbandUnaware } from './warbandAware';

/** A Warband's rank (docs/plans/delver.md, Stage 4): a plain guard or patrol, an elite guard (its Soldiers wear Relics) or the Boss Warband. */
export const PLAIN = 0;
export const ELITE = 1;
export const BOSS = 2;

/**
 * Warband q alerted (docs/plans/delver.md, Stage 3, "Stealth"): it CHASES the party Fighter in Pool slot `slot`, seen on `tick`, as if it had
 * seen it. Used when one of its `Unaware` promoted Soldiers is hurt. Pure: the Warbands' new state.
 */
export function alertWarband(w: WarbandState, q: number, slot: number, tick: number): WarbandState {
  const mode = w.mode.slice();
  const chased = w.chased.slice();
  const seen = w.seen.slice();
  const near = w.near.slice();
  mode[q] = CHASE;
  chased[q] = slot;
  seen[q] = tick;
  near[q] = -1;
  return { ...w, mode, chased, seen, near };
}

/** A guard's anchor within this (m) of its ground's post stands on it (`warbandStands`). */
const GROUND_ARRIVE = 0.5;
/** How near (m) its Formation place an Unaware Fighter stands still (`unawareStep`). */
const UNAWARE_ARRIVE = 0.4;
/** Within this (m) of its place an Unaware Fighter slows, in a line down to standing at it. */
const UNAWARE_SLOW = 1.5;

/**
 * How an `Unaware` promoted Soldier s (its Fighter standing at (x, z), feet at `y`) keeps its place in its Warband's Formation (docs/plans/delver.md,
 * Stage 3, "Stealth"): a walk (a ground vector, length at most 1: slowing within UNAWARE_SLOW of its place, standing within UNAWARE_ARRIVE)
 * straight to its place (`formationSpot`) where the line is clear, else round by the walk to its Warband's anchor; facing the way it walks,
 * or in place the way its Warband faces. A Soldier of no Warband stands. Pure.
 */
export function unawareStep(battle: BattleTuning, map: BattleMap, crowd: Pick<CrowdState, 'squads' | 'squad' | 'place' | 'team'>, s: number, x: number, z: number, y: number): { readonly x: number; readonly z: number; readonly face: number | null } {
  const q = crowd.squad[s] ?? -1;
  if (q < 0) return { x: 0, z: 0, face: null };
  const squads = crowd.squads;
  const out: [number, number] = [0, 0];
  const on = formationSpot(battle, map, squads, q, crowd.place[s]!, 0, out);
  const [tx, tz] = out;
  const d = DMath.hypot(tx - x, tz - z);
  if (d < UNAWARE_ARRIVE) return { x: 0, z: 0, face: squads.heading[q]! };
  const from = groundOf(battle, map.field, x, z, y);
  let way: number;
  if (lineClear(map.fields, x, z, tx, tz, from, on)) way = DMath.atan2(tx - x, tz - z);
  else {
    const [ax, az, as] = [squads.x[q]!, squads.z[q]!, squads.surface[q]!];
    way = steerToward(walkField(battle, map, ax, az, soldierHeight(map.field, as, ax, az)), 0, x, z, ax, az, crowd.team[s]!, from, as);
  }
  const pace = Math.min(1, d / UNAWARE_SLOW);
  return { x: DMath.sin(way) * pace, z: DMath.cos(way) * pace, face: way };
}

/**
 * The Warbands' brains as struct-of-arrays (plain data, hashed and snapshotted with the Match): entry q is Squad q of the Floor's Crowd
 * (`CrowdState.warbands`). A Warband's home is its post (`plan.markers.posts[post]`) for a guard, its loop's point `leg` for a patrol.
 */
export interface WarbandState {
  /** GUARD, PATROL, CHASE or RETURN. */
  readonly mode: readonly number[];
  /** Its post (an index into `plan.markers.posts`), or -1 for a patrol. */
  readonly post: readonly number[];
  /** Its loop (an index into `plan.markers.patrols`), or -1 for a guard. */
  readonly patrol: readonly number[];
  /** A patrol's waypoint (an index into its loop's points) it walks to or returns to; a guard's wander leg: 0 its post, k its wander spot k - 1. */
  readonly leg: readonly number[];
  /** The party Fighter (Pool slot) it chases, or -1. */
  readonly chased: readonly number[];
  /** The Tick it last saw `chased`, or -1. */
  readonly seen: readonly number[];
  /**
   * While it is unaware: the Tick a party Fighter came within `sense` of one of its Soldiers (outside the view cones), held while some party
   * Fighter stays within it; it spots that Fighter `senseSeconds` later. -1 while none is, and while it is aware, but for a guard that chases from its
   * ground (`warbandStands`): the Tick its stand, or its short leash after it, ends by (its `leg` says which).
   */
  readonly near: readonly number[];
  /** The Soldiers it deployed with (its morale counts from this). */
  readonly size: readonly number[];
  /** Its template's index in its tier's guard or patrol pool (rank PLAIN), elite pool (ELITE) or its Boss's guard pool (BOSS). */
  readonly encounter: readonly number[];
  /** PLAIN, ELITE or BOSS. */
  readonly rank: readonly number[];
}

// ------------------------------------------------------------------ the brain

/** The most wander spots round a post: a guard's `leg` is 0 at its post, k on its way to or at spot k - 1. */
export const WANDER_SPOTS = 16;
/** A wander spot keeps this far (m) from a Wall or pillar (the fields' clearance), so a guard's column fits round it. */
const WANDER_CLEAR = 1.5;
/** The longest walk (m) from a post to a wander spot: the straight line times this, plus WANDER_SLACK. A spot behind a Wall is longer. */
const WANDER_DETOUR = 1.3;
const WANDER_SLACK = 2;
/** How far (m) a wander spot is drawn in toward its post at each try, from the wander radius in. */
const WANDER_STEP = 0.5;

type Post = WarbandHomes['posts'][number];
type Spot = { readonly x: number; readonly z: number } | null;

/** Each post's wander spots, for one map and radius. Derived from the plan and the map, never state. */
const wanderKept = new WeakMap<Post, { readonly map: BattleMap; readonly radius: number; readonly spots: readonly Spot[]; readonly fit: readonly number[] }>();

/**
 * The wander spots round `post` (WANDER_SPOTS of them, null where none fits) and the indices of those that fit, ascending. Spot k < 8 lies on
 * the way k * 45 degrees from the post as far out as fits, up to `radius`; spot k + 8 halfway to it. A spot fits on its Hall's dry floor
 * (`post.dry`), on the post's own level, `WANDER_CLEAR` from any Wall or pillar, a walk from the post hardly longer than the straight line (no
 * spot behind a Wall), out of sight of every Entrance spawn, and farther than `arrive` from the post (else it would be no stroll). None at
 * radius 0 or for the Boss post (no dry floor).
 */
function wanderSpots(battle: BattleTuning, map: BattleMap, homes: WarbandHomes, post: Post, rules: DelverTuning): { readonly spots: readonly Spot[]; readonly fit: readonly number[] } {
  const radius = rules.wander.radius;
  const got = wanderKept.get(post);
  if (got && got.map === map && got.radius === radius) return got;
  const spots: Spot[] = new Array<Spot>(WANDER_SPOTS).fill(null);
  if (radius > rules.arrive && post.dry.length > 0) {
    const fromPost = walkField(battle, map, post.x, post.z, post.y);
    const fits = (x: number, z: number): boolean => {
      if (!post.dry.some((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1)) return false;
      const s = groundOf(battle, map.field, x, z, post.y);
      if (Math.abs(soldierHeight(map.field, s, x, z) - post.y) > 0.05) return false;
      if (clearanceAt(map.fields, x, z, s) < WANDER_CLEAR) return false;
      if (walkDistance(fromPost, x, z, s) > DMath.hypot(x - post.x, z - post.z) * WANDER_DETOUR + WANDER_SLACK) return false;
      return !homes.spawns.some((sp) => inSight(map.fields, sp.x, sp.z, x, z, 0, sp.y, post.y));
    };
    for (let k = 0; k < 8; k++) {
      const dx = DMath.sin((k * Math.PI) / 4);
      const dz = DMath.cos((k * Math.PI) / 4);
      for (let d = radius; d > rules.arrive; d -= WANDER_STEP) {
        if (!fits(post.x + d * dx, post.z + d * dz)) continue;
        spots[k] = { x: post.x + d * dx, z: post.z + d * dz };
        if (d / 2 > rules.arrive && fits(post.x + (d / 2) * dx, post.z + (d / 2) * dz)) spots[k + 8] = { x: post.x + (d / 2) * dx, z: post.z + (d / 2) * dz };
        break;
      }
    }
  }
  const fit = spots.flatMap((p, k) => (p ? [k] : []));
  const kept = { map, radius, spots, fit };
  wanderKept.set(post, kept);
  return kept;
}

/** A whole number from (a, b, c), well mixed, in [0, 2^32): the seeded-looking picks of the wander, from state alone. */
function mix(a: number, b: number, c: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul(c + 0x165667b1, 0x27d4eb2f);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return h >>> 0;
}

/**
 * Where guard Warband q (of post `post`) means to stand in the wander's period holding `tick`: 0 its post, k wander spot k - 1. Each guard's
 * periods (`wander.seconds`) start at its own offset, so guards never pick together; in each, it keeps to its post `wander.stay` of the time,
 * else goes to one of its fit spots. A function of the Tick, the Warband and the plan: no state but the leg it is walking.
 */
function wanderLeg(q: number, post: number, tick: number, fit: readonly number[], rules: DelverTuning): number {
  if (fit.length === 0) return 0;
  const period = Math.max(1, secondsToTicks(rules.wander.seconds));
  const phase = Math.floor((tick + Math.floor(((q * 0.6180339887) % 1) * period)) / period);
  if (mix(q, post, phase) / 2 ** 32 < rules.wander.stay) return 0;
  return fit[mix(phase, q, post + 7919) % fit.length]! + 1;
}

/** Two path lengths (m) closer than this are a tie: equal paths summed in another order differ in their last bits. */
const TIE = 1e-9;

/**
 * The Warband brain a Floor's Crowd steps its Squads with (docs/plans/delver.md, Stage 3): `stepWarbands` bound to the Floor's `homes`
 * (derived from its plan, never state) and the Tuning Data's `delver` rules, with the Doors standing shut (`doors`), which no Soldier sees through.
 */
export function warbandBrain(homes: WarbandHomes, rules: DelverTuning, doors: readonly WallSegment[] = []): SquadBrain {
  return (crowd, tick, battle, map, fighters) => stepWarbands(crowd, tick, battle, map, fighters, homes, rules, doors);
}

/**
 * The Floor's Warbands one Tick on (docs/plans/delver.md, Stage 3; `tick` is the Tick being stepped): the Warbands due (Warband q thinks on the
 * Ticks where `q` and `tick` agree modulo `brainTicks`) think from the Soldiers and `fighters` as they stood at the start of the Tick, then every
 * anchor turns and walks (`walkAnchors`). `fighters` are the full Fighters in play; those of Team 0 are the party, `slot` being their Pool slot.
 *  - A Warband with none living is wiped: it stands and never thinks again (nothing respawns on a Floor). It is `broken` below
 *    `squad.moraleThreshold` of the Soldiers it deployed with (`WarbandState.size`).
 *  - A Warband whose Soldiers lag (`squad.lag`) regroups first: its anchor is put where its nearest in-Crowd Soldier stands, on that Soldier's Walk Surface.
 *    An unaware Warband's promoted Soldiers keep their places (`unawareStep`), so they count as its in-Crowd ones do, where their Fighters stand: it walks
 *    on with all of them promoted. An aware one's fight: with all of them promoted its anchor stands.
 *  - It sees a party Fighter when one of its living Soldiers has it within `sight` (straight, up and down too) and its shoulders in sight of the Soldier's eyes
 *    past the Floor's Walls, shut Doors and floors (`seesBody`: Sizes and a crouch count);
 *    while it GUARDS or PATROLS, only inside that Soldier's view cone (`sightCone` round its heading, a promoted one's facing) (`inView`), or within `sense` all round for `senseSeconds` on end (`senseDiscs`, every Tick).
 *  - GUARD holds its post: each `wander.seconds` it picks its post or a wander spot round it (`wanderLeg`, `wanderSpots`) and strolls there at
 *    `wander.pace`, facing its guard facing at the post and out from it at a spot. PATROL walks its loop, the leg advancing at each point.
 *    Either, not broken, that sees the party CHASES the nearest it sees (to its anchor), and shouts: every other unaware Warband of its Team
 *    whose anchor is within `hearing` (flat, through Walls) CHASES that Fighter too. A broken PATROL becomes a GUARD at its point.
 *  - CHASE follows its Fighter by that Fighter's field, halting `closeIn` short of it in a LINE. A broken Warband RETURNS falling back (`fall`, LOOSE).
 *    It keeps its Fighter while it sees it, takes the nearest it sees if it loses it, and RETURNS after `forgetSeconds` unseen, once its walk from
 *    home passes the Leash, or when no one is left to chase. A patrol's home is its nearest point by walking.
 *    A guard whose post takes ground (`delver.floor.posts.hold`) CHASES from it: it stands there first, then fights on a short leash (`keepGround`).
 *    A giant's never leaves its Hall (`giantRooms`): it halts, watching, while its Fighter is out of it, and forgets it like any other.
 *  - RETURN is deaf: it walks home and, within `arrive` of it, GUARDS (a guard, or a broken patrol) or PATROLS again.
 * Pure. The result carries `lead` (the one field each anchor follows, derived from the state again each Tick); a Soldier that cannot walk to its
 * place descends it. While a Warband's Soldiers lag, its lead is the field to its anchor (its point, on its Walk Surface), so a Soldier cut off
 * from the rest (dropped off a Deck, left on another level) walks back to it and the Warband regroups; else its home's, its loop point's or its quarry's.
 */
export function stepWarbands(crowd: CrowdState, tick: number, battle: BattleTuning, map: BattleMap, fighters: readonly CrowdFighter[], homes: WarbandHomes, rules: DelverTuning, doors: readonly WallSegment[] = []): SquadStep & { readonly warbands: WarbandState } {
  const old = crowd.squads;
  const w = crowd.warbands!;
  const p = battle.squad;
  const m = old.team.length;
  const n = crowd.x.length;
  const ticks = brainTicks(battle);
  const field = map.field;

  const x = old.x.slice();
  const z = old.z.slice();
  const heading = old.heading.slice();
  const surface = old.surface.slice();
  const aim = old.aim.slice();
  const speed = old.speed.slice();
  const shape = old.shape.slice();
  const living = old.living.slice();
  const fall = old.fall.slice();
  const mode = w.mode.slice();
  const leg = w.leg.slice();
  const chased = w.chased.slice();
  const seen = w.seen.slice();
  const near = w.near.slice();
  let place = crowd.place;
  const editPlace = () => (place === crowd.place ? (place = crowd.place.slice()) : place) as number[];

  // The party: the full Fighters of Team 0, each with its Pool slot (its place in the list when the Run names none).
  const party: { f: CrowdFighter; slot: number }[] = [];
  fighters.forEach((f, j) => {
    if (f.team === 0) party.push({ f, slot: f.slot ?? j });
  });
  const partyOf = (slot: number): CrowdFighter | undefined => party.find((e) => e.slot === slot)?.f;

  /** Where Warband q calls home: its post, or its loop's point `leg`. */
  const homeOf = (q: number): { x: number; y: number; z: number } => (w.post[q]! >= 0 ? homes.posts[w.post[q]!]! : homes.patrols[w.patrol[q]!]![leg[q]!]!);
  /** Where a guarding Warband q makes for: its post, or (`leg` k > 0) its wander spot k - 1; a broken patrol's remnant, its loop point. */
  const guardGoal = (q: number): { x: number; y: number; z: number } => {
    if (w.post[q]! < 0 || leg[q] === 0) return homeOf(q);
    const post = homes.posts[w.post[q]!]!;
    // A spot that does not fit (a resync's leg the plan has no spot for): its post.
    const spot = wanderSpots(battle, map, homes, post, rules).spots[leg[q]! - 1];
    return spot ? { x: spot.x, y: post.y, z: spot.z } : post;
  };
  /** The kept field to a point on the floor (never a roof), and the point's Walk Surface. */
  /** The home field and Walk Surface at (px, pz) on the floor at height py (a home's own `y`). */
  const fieldAt = (px: number, pz: number, py: number) => ({ dest: walkField(battle, map, px, pz, py), on: groundOf(battle, field, px, pz, py) });

  const rooms = giantRooms(crowd, homes);
  const step: WarbandStep = { crowd, tick, battle, map, fighters, homes, rules, doors, rooms, x, z, surface, aim, speed, shape, living, fall, mode, leg, chased, seen, near, party, partyOf, homeOf, guardGoal, fieldAt, editPlace };

  // The sense discs, every Tick: an unaware Warband spots a party Fighter that has stayed within `sense` of its Soldiers for `senseSeconds`.
  senseDiscs(step);

  // The Warbands due, in Squad order, and each one's Soldiers by index.
  const due: number[] = [];
  for (let q = tick % ticks; q < m; q += ticks) due.push(q);
  if (due.length > 0) {
    const slotOf = new Int32Array(m).fill(-1);
    due.forEach((q, d) => (slotOf[q] = d));
    const members: number[][] = due.map(() => []);
    for (let i = 0; i < n; i++) {
      const d = crowd.squad[i]! >= 0 ? slotOf[crowd.squad[i]!]! : -1;
      if (d >= 0) members[d]!.push(i);
    }

    due.forEach((q, d) => thinkWarband(step, q, members[d]!));
  }

  /** Whether Warband q stands on its ground now (`warbandStands`): its anchor's way is home. */
  const stands = (q: number): boolean => warbandStands({ warbands: { ...w, mode, leg, near } }, q, tick);
  /** The field Warband q's anchor walks by, by its mode: its loop point's, its quarry's, else its home's (null once wiped). */
  const goalOf = (q: number): DestinationFields | null => {
    if (living[q] === 0) return null;
    if (mode[q] === PATROL) {
      const pt = homes.patrols[w.patrol[q]!]![leg[q]!]!;
      return fieldAt(pt.x, pt.z, pt.y).dest;
    }
    if (mode[q] === CHASE && !stands(q)) {
      const f = partyOf(chased[q]!);
      if (f && inRoom(rooms.get(q), f.x, f.z)) return walkField(battle, map, f.x, f.z, f.y ?? 0);
    }
    const home = mode[q] === GUARD ? guardGoal(q) : homeOf(q);
    return fieldAt(home.x, home.z, home.y).dest;
  };

  // An anchor drops off a ledge only where the field it walks by leads down.
  walkAnchors(battle, map, old.team, x, z, heading, surface, aim, speed, goalOf);
  // A giant's stays in its Hall, whichever way round its quarry's field leads.
  rooms.forEach((room, q) => {
    if (inRoom(room, x[q]!, z[q]!) || !inRoom(room, old.x[q]!, old.z[q]!)) return;
    [x[q], z[q], surface[q], speed[q]] = [old.x[q]!, old.z[q]!, old.surface[q]!, 0];
  });

  // The field each anchor follows, derived from the state again every Tick: the home field while it stands (null once wiped), found only for a Squad asked.
  const kept: (DestinationFields | null | undefined)[] = new Array(m);
  /** Each Squad's in-Crowd Soldiers' centre (x, z) and how many they are, from the Soldiers as they stood at the start of the Tick; found on first need. */
  let centres: Float64Array | null = null;
  const centreOf = (): Float64Array => {
    if (centres) return centres;
    const c = new Float64Array(m * 3);
    for (let i = 0; i < n; i++) {
      const sq = crowd.squad[i]!;
      if (sq < 0 || !crowd.alive[i] || crowd.slot[i]! >= 0) continue;
      c[sq * 3] = c[sq * 3]! + crowd.x[i]!;
      c[sq * 3 + 1] = c[sq * 3 + 1]! + crowd.z[i]!;
      c[sq * 3 + 2] = c[sq * 3 + 2]! + 1;
    }
    return (centres = c);
  };
  /** Whether Warband q's in-Crowd Soldiers, as they stood at the start of the Tick, lag its anchor as it stands now (`squad.lag`, the brain's regroup distance). */
  const lags = (q: number): boolean => {
    const c = centreOf();
    const k = c[q * 3 + 2]!;
    return k > 0 && DMath.hypot(c[q * 3]! / k - x[q]!, c[q * 3 + 1]! / k - z[q]!) > p.lag;
  };
  const leadOf = (q: number): DestinationFields | null => {
    if (living[q] === 0) return null;
    // Its Soldiers lag: the field to its anchor, so one cut off walks back to the rest (a home's or a quarry's field would lead it on alone).
    if (lags(q)) return walkField(battle, map, x[q]!, z[q]!, soldierHeight(field, surface[q]!, x[q]!, z[q]!));
    return goalOf(q);
  };
  const lead = (q: number): DestinationFields | null => (kept[q] === undefined ? (kept[q] = leadOf(q)) : kept[q]!);

  const squads: SquadState = { ...old, x, z, heading, aim, speed, shape, living, fall, surface };
  return { squads, squad: crowd.squad, place, spawned: [], narrow: squadNarrows(battle, map, squads), lead, warbands: { ...w, mode, leg, chased, seen, near } };
}

/**
 * The Hall each guard Warband with a living giant (`isGiant`) keeps to, by Warband (docs/plans/delver-giants.md): a giant fits through no doorway, and the
 * Crowd and its fields know only the standard body. Any other Warband has none. Derived from the Crowd, never state.
 */
function giantRooms(crowd: CrowdState, homes: WarbandHomes): Map<number, Rect> {
  const rooms = new Map<number, Rect>();
  crowd.sizeHeight.forEach((height, i) => {
    const q = crowd.squad[i]!;
    const post = q >= 0 ? crowd.warbands!.post[q]! : -1;
    if (height > MAX_DOOR_SIZE && crowd.alive[i] && post >= 0) rooms.set(q, homes.posts[post]!.hall);
  });
  return rooms;
}

/** Whether (x, z) is in `room` (undefined: a Warband that keeps to none, for which everywhere is). */
const inRoom = (room: Rect | undefined, x: number, z: number): boolean => room === undefined || (x >= room.x0 && x <= room.x1 && z >= room.z0 && z <= room.z1);

/** What `thinkWarband` reads and writes of one `stepWarbands`: its arguments, the Squads' and Warbands' columns it fills (copies of the old ones), and its lookups. */
interface WarbandStep {
  readonly crowd: CrowdState;
  readonly tick: number;
  readonly battle: BattleTuning;
  readonly map: BattleMap;
  readonly fighters: readonly CrowdFighter[];
  readonly homes: WarbandHomes;
  readonly rules: DelverTuning;
  /** The Doors standing shut (docs/plans/doors.md). */
  readonly doors: readonly WallSegment[];
  /** The Halls the giants' Warbands never leave (`giantRooms`). */
  readonly rooms: ReadonlyMap<number, Rect>;
  readonly x: number[];
  readonly z: number[];
  readonly surface: number[];
  readonly aim: number[];
  readonly speed: number[];
  readonly shape: number[];
  readonly living: number[];
  readonly fall: number[];
  readonly mode: number[];
  readonly leg: number[];
  readonly chased: number[];
  readonly seen: number[];
  readonly near: number[];
  /** The party: the full Fighters of Team 0, each with its Pool slot. */
  readonly party: readonly { readonly f: CrowdFighter; readonly slot: number }[];
  readonly partyOf: (slot: number) => CrowdFighter | undefined;
  readonly homeOf: (q: number) => { x: number; y: number; z: number };
  readonly guardGoal: (q: number) => { x: number; y: number; z: number };
  readonly fieldAt: (px: number, pz: number, py: number) => { dest: DestinationFields; on: number };
  /** The Crowd's places, copied on the first edit. */
  readonly editPlace: () => number[];
}

/** A party Fighter as the Warbands see it. (One with no height is on the Soldier's level, `y`.) */
const bodyOf = (f: CrowdFighter, y: number): SightBody => ({ x: f.x, y: f.y ?? y, z: f.z, tall: f.tall ?? 1, low: f.low ?? 0 });

/**
 * Where living Soldier i stands and looks, as the Warbands see from: its Fighter's place, feet, crouch and facing while promoted, else its place
 * in the Crowd, standing on its Walk Surface, and its heading. Its Size is its own. Null for a fallen Soldier, or a promoted one whose Fighter is not in `fighters`.
 */
function soldierEye(step: Pick<WarbandStep, 'crowd' | 'fighters' | 'map'>): (i: number) => (SightBody & { readonly facing: number }) | null {
  const { crowd, fighters, map } = step;
  return (i) => {
    if (!crowd.alive[i]) return null;
    if (crowd.slot[i]! >= 0) {
      const g = fighters.find((h) => h.slot === crowd.slot[i]);
      return g ? { ...bodyOf(g, soldierHeight(map.field, crowd.surface[i]!, g.x, g.z)), facing: g.facing ?? NaN } : null;
    }
    const [x, z] = [crowd.x[i]!, crowd.z[i]!];
    return { x, z, y: soldierHeight(map.field, crowd.surface[i]!, x, z), tall: crowd.sizeHeight[i] ?? 1, low: 0, facing: crowd.heading[i]! };
  };
}

/**
 * Warband q spots the party Fighter in Pool slot `slot` now: it CHASES it, and shouts: every other unaware, unbroken Warband of its Team whose
 * anchor is within `hearing` of its own comes to investigate, chasing the same Fighter. Those have not seen it, so each gives up after
 * `forgetSeconds` unless it does; a Warband that hears does not shout on.
 */
function spot(step: WarbandStep, q: number, slot: number): void {
  const { crowd, tick, battle, rules, x, z, living, mode, chased, seen, near } = step;
  const old = crowd.squads;
  const size = crowd.warbands!.size;
  mode[q] = CHASE;
  chased[q] = slot;
  seen[q] = tick;
  near[q] = -1;
  takeStand(step, q);
  for (let r = 0; r < old.team.length; r++) {
    if (r === q || old.team[r] !== old.team[q] || (mode[r] !== GUARD && mode[r] !== PATROL)) continue;
    if (living[r]! === 0 || living[r]! < battle.squad.moraleThreshold * size[r]!) continue;
    if (DMath.hypot(x[r]! - x[q]!, z[r]! - z[q]!) > rules.hearing) continue;
    mode[r] = CHASE;
    chased[r] = slot;
    seen[r] = tick;
    near[r] = -1;
    takeStand(step, r);
  }
}

/** A guard whose post takes ground, noticing the party, STANDS on it first (`delver.floor.posts.hold`; none, or any other Warband: it chases at once). */
function takeStand(step: Pick<WarbandStep, 'crowd' | 'homes' | 'rules' | 'tick' | 'near' | 'leg'>, q: number): void {
  const { crowd, homes, rules, tick, near, leg } = step;
  const hold = rules.floor.posts?.hold;
  const post = crowd.warbands!.post[q]!;
  if (!hold || post < 0 || !homes.posts[post]?.ground) return;
  near[q] = tick + secondsToTicks(hold.seconds);
  leg[q] = STAND;
}

/**
 * The sense discs (docs/plans/delver.md, "Stealth"), every Tick, from the Soldiers and the party as they stood at its start: an unaware, unbroken
 * Warband (GUARD or PATROL) one of whose living Soldiers has a party Fighter within `sense` (across the ground and any gap in height between the
 * two bodies, and in sight, `seesBody`) notes the Tick (`near`) and keeps it while some party Fighter stays so; `senseSeconds` on, it spots the Fighter
 * nearest any of its Soldiers then (`spot`). With none within, and once it is aware, `near` is -1. Its view cones are its brain's, on its Ticks.
 */
function senseDiscs(step: WarbandStep): void {
  const { crowd, tick, battle, map, rules, doors, party, living, mode, near } = step;
  const m = crowd.squads.team.length;
  const dwell = secondsToTicks(rules.senseSeconds);
  const r2 = rules.sense * rules.sense;
  const eye = soldierEye(step);
  const unaware = (q: number) => (mode[q] === GUARD || mode[q] === PATROL) && living[q]! > 0 && living[q]! >= battle.squad.moraleThreshold * crowd.warbands!.size[q]!;
  // Each Warband's party Fighter nearest one of its Soldiers within the disc (by `party` index) and how near (squared), -1 for none.
  const best = new Int32Array(m).fill(-1);
  const bestD = new Float64Array(m);
  if (r2 > 0 && party.length > 0) {
    for (let i = 0; i < crowd.x.length; i++) {
      const q = crowd.squad[i]!;
      if (q < 0 || !unaware(q)) continue;
      const at = eye(i);
      if (!at) continue;
      party.forEach(({ f }, e) => {
        const flat2 = (f.x - at.x) ** 2 + (f.z - at.z) ** 2;
        if (flat2 > r2) return;
        const body = bodyOf(f, at.y);
        const d2 = flat2 + gapBetween(at, body) ** 2;
        if (d2 > r2 || (best[q]! >= 0 && d2 >= bestD[q]!)) return;
        if (!seesBody(map.field.arena, doors, at, body)) return;
        best[q] = e;
        bestD[q] = d2;
      });
    }
  }
  for (let q = 0; q < m; q++) {
    if (!unaware(q) || best[q]! < 0) {
      // (A chase from its ground keeps its own Tick in it.)
      if (mode[q] !== CHASE) near[q] = -1;
      continue;
    }
    if (near[q]! < 0) near[q] = tick;
    if (tick - near[q]! >= dwell) spot(step, q, party[best[q]!]!.slot);
  }
}

/**
 * A chase from its ground: it stands (STAND) until a party Fighter is `hold.distance` from its post by walking or in reach of its anchor (`ax`, `az`, its feet at `ay`) on its level, then
 * fights (LEASHED) for `leashSeconds` whoever is within `hold.leash` of it, back on its ground (BACK) while no one is. Its time up, the chase is an ordinary one.
 */
function keepGround(step: WarbandStep, q: number, ground: DelverHoldTuning, ax: number, az: number, ay: number): void {
  const { tick, battle, map, rules, doors, leg, chased, seen, near, party, homeOf, fieldAt } = step;
  const { field, fields } = map;
  const lv = battle.levels;
  if (tick >= near[q]!) {
    [near[q], leg[q]] = [-1, 0];
    return;
  }
  const home = homeOf(q);
  const to = fieldAt(home.x, home.z, home.y);
  let best = -1;
  let bestD = Infinity;
  party.forEach(({ f }, e) => {
    const fy = f.y ?? home.y;
    let d = walkDistance(to.dest, f.x, f.z, groundOf(battle, field, f.x, f.z, fy));
    if (DMath.hypot(f.x - ax, f.z - az) <= rules.closeIn && Math.abs(fy - ay) < lv.height && inSight(fields, ax, az, f.x, f.z, 0, ay, fy) && !doorBetween(doors, ax, az, ay, f.x, f.z, fy)) d = 0;
    if (d < bestD) [best, bestD] = [e, d];
  });
  if (leg[q] === STAND) {
    if (bestD > ground.distance) return;
    near[q] = tick + secondsToTicks(ground.leashSeconds);
  }
  leg[q] = bestD <= ground.leash ? LEASHED : BACK;
  if (leg[q] === LEASHED) [chased[q], seen[q]] = [party[best]!.slot, tick];
}

/** Warband q, due this Tick, thinks (`stepWarbands`' rules): from `members`, its Soldiers by index, it counts the living, regroups, looks out and moves on by its mode. */
function thinkWarband(step: WarbandStep, q: number, members: readonly number[]): void {
  const { crowd, tick, battle, map, homes, rules, doors, x, z, surface, aim, speed, shape, living, fall, mode, leg, chased, seen, near, party, partyOf, homeOf, guardGoal, fieldAt, editPlace } = step;
  const eye = soldierEye(step);
  const old = crowd.squads;
  const w = crowd.warbands!;
  const p = battle.squad;
  const field = map.field;
  const lv = battle.levels;
  const forget = secondsToTicks(rules.forgetSeconds);
  let ax = old.x[q]!;
  let az = old.z[q]!;
  let as = old.surface[q]!;
  let alive = 0;
  // The Soldiers that keep their places round the anchor, and where they stand: those in the Crowd, and an unaware Warband's promoted ones.
  const unaware = warbandUnaware({ warbands: { ...w, mode }, squads: old }, battle, q);
  const keeping: { readonly x: number; readonly z: number; readonly on: number }[] = [];
  let cx = 0;
  let cz = 0;
  for (const i of members) {
    if (!crowd.alive[i]) continue;
    alive++;
    const promoted = crowd.slot[i]! >= 0;
    const at = promoted && !unaware ? null : eye(i);
    if (!at) continue;
    keeping.push({ x: at.x, z: at.z, on: promoted ? groundOf(battle, field, at.x, at.z, at.y) : crowd.surface[i]! });
    cx += at.x;
    cz += at.z;
  }
  living[q] = alive;
  speed[q] = 0;
  if (alive === 0) return;
  if (keeping.length > 0) {
    cx /= keeping.length;
    cz /= keeping.length;
  } else {
    cx = ax;
    cz = az;
  }
  closeRanks(members, crowd, alive, editPlace);
  const broken = alive < p.moraleThreshold * w.size[q]!;
  const lagging = keeping.length === 0 || DMath.hypot(cx - ax, cz - az) > p.lag;
  if (lagging && keeping.length > 0) {
    // Regroup: a Warband whose Soldiers lag has its anchor put back where the one of them nearest it stands (the lower index on a tie), on
    // that Soldier's Walk Surface, so it never leaves them behind a Wall. It still does not walk this step.
    let best = keeping[0]!;
    let bestD = Infinity;
    for (const at of keeping) {
      const d2 = (at.x - ax) ** 2 + (at.z - az) ** 2;
      if (d2 < bestD) [best, bestD] = [at, d2];
    }
    [ax, az, as] = [best.x, best.z, best.on];
    [x[q], z[q], surface[q]] = [ax, az, as];
  }
  const walk = battle.crowd.walkSpeed;
  const team = old.team[q]!;
  const ay = soldierHeight(field, as, ax, az);

  /** The party Fighters this Warband sees, by `party` index. */
  let seenNow: number[] | null = null;
  const sees = (): number[] => (seenNow ??= lookOut());
  // An unaware Warband (GUARD, PATROL) sees only inside each Soldier's view cone (its `sense` disc is `senseDiscs`', every Tick); a chasing one looks all about.
  const cone = mode[q] === GUARD || mode[q] === PATROL;
  const looks = cone ? { ...rules, sense: 0 } : rules;
  const hold = rules.floor.posts?.hold;
  const lookOut = (): number[] => {
    const out: number[] = [];
    party.forEach(({ f }, e) => {
      for (const i of members) {
        const at = eye(i);
        if (!at) continue;
        const body = bodyOf(f, at.y);
        if (inView(looks, at.x, at.z, at.facing, f.x, f.z, cone, riseTo(at, body)) && seesBody(field.arena, doors, at, body)) {
          out.push(e);
          break;
        }
      }
    });
    return out;
  };
  /** The nearest of `list` (party indices) to the anchor, flat, the lower slot on a tie. */
  const nearest = (list: readonly number[]): number => {
    let best = -1;
    let bestD = Infinity;
    for (const e of list) {
      const d2 = (party[e]!.f.x - ax) ** 2 + (party[e]!.f.z - az) ** 2;
      if (d2 < bestD || (d2 === bestD && party[e]!.slot < party[best]!.slot)) [best, bestD] = [e, d2];
    }
    return best;
  };
  /** Whether the anchor stands within `arrive` of (hx, hz), flat and on its level. */
  const arrived = (hx: number, hz: number, hs: number): boolean => DMath.hypot(hx - ax, hz - az) <= rules.arrive && Math.abs(soldierHeight(field, hs, hx, hz) - ay) < lv.height;
  /** The anchor walks on toward (hx, hz) by the field `dest`, at the Squad's pace unless its Soldiers lag. */
  const walkTo = (dest: DestinationFields, hx: number, hz: number, hs: number, pace: number): void => {
    aim[q] = steerToward(dest, 0, ax, az, hx, hz, team, as, hs);
    speed[q] = lagging ? 0 : pace;
  };
  /** Back to its loop (a patrol) or its post, or its quarry gone: CHASE ends in RETURN. A patrol rejoins its loop at the nearest point by walking. */
  const giveUp = (): void => {
    mode[q] = RETURN;
    chased[q] = -1;
    seen[q] = -1;
    if (near[q]! >= 0) [near[q], leg[q]] = [-1, 0];
    if (w.patrol[q]! >= 0) {
      const [point] = nearestPoint(q);
      if (point >= 0) leg[q] = point;
    }
  };
  /** A patrol's nearest point of its loop by walking from its anchor (the lower index on a tie), and that walk; -1 and Infinity where none is reached. */
  let pointNow: [number, number] | null = null;
  const nearestPoint = (r: number): [number, number] => (pointNow ??= walkPoint(r));
  const walkPoint = (r: number): [number, number] => {
    let best = -1;
    let bestD = Infinity;
    homes.patrols[w.patrol[r]!]!.forEach((pt, k) => {
      const to = fieldAt(pt.x, pt.z, pt.y);
      const dist = walkDistance(to.dest, ax, az, as);
      if (dist < bestD - TIE) [best, bestD] = [k, dist];
    });
    return [best, bestD];
  };

  // GUARD and PATROL: a Warband that is not broken and sees the party chases the nearest it sees.
  if (mode[q] === GUARD || mode[q] === PATROL) {
    const hit = broken ? [] : sees();
    if (hit.length > 0) spot(step, q, party[nearest(hit)]!.slot);
    else if (mode[q] === PATROL && broken) mode[q] = GUARD;
  }

  if (mode[q] === GUARD) {
    const k = w.post[q]!;
    // A guard wanders: it picks its post or one of its spots round it each period, and strolls there.
    if (k >= 0) leg[q] = wanderLeg(q, k, tick, wanderSpots(battle, map, homes, homes.posts[k]!, rules).fit, rules);
    const goal = guardGoal(q);
    const to = fieldAt(goal.x, goal.z, goal.y);
    shape[q] = fall[q] ? LOOSE : COLUMN;
    if (arrived(goal.x, goal.z, to.on)) {
      // At its post it stands, facing the post's guard facing; at a spot, facing out from the post (a broken patrol's remnant keeps the facing it has).
      if (k >= 0) {
        const post = homes.posts[k]!;
        aim[q] = leg[q] === 0 ? post.facing : DMath.atan2(goal.x - post.x, goal.z - post.z);
      }
    } else walkTo(to.dest, goal.x, goal.z, to.on, walk * p.speed * (k >= 0 ? rules.wander.pace : 1));
  } else if (mode[q] === PATROL) {
    const points = homes.patrols[w.patrol[q]!]!;
    let target = points[leg[q]!]!;
    let to = fieldAt(target.x, target.z, target.y);
    if (arrived(target.x, target.z, to.on)) {
      leg[q] = (leg[q]! + 1) % points.length;
      target = points[leg[q]!]!;
      to = fieldAt(target.x, target.z, target.y);
    }
    shape[q] = fall[q] ? LOOSE : COLUMN;
    walkTo(to.dest, target.x, target.z, to.on, walk * p.speed);
  }

  if (mode[q] === CHASE) {
    if (broken) {
      giveUp();
      fall[q] = 1;
    } else {
      const hit = sees();
      const quarry = party.findIndex((e) => e.slot === chased[q]);
      if (quarry < 0) {
        // Its Fighter has fallen (or left): the nearest it sees, else home.
        if (hit.length > 0) {
          chased[q] = party[nearest(hit)]!.slot;
          seen[q] = tick;
        } else giveUp();
      } else if (hit.includes(quarry)) seen[q] = tick;
      else if (hit.length > 0) {
        chased[q] = party[nearest(hit)]!.slot;
        seen[q] = tick;
      }
      if (mode[q] === CHASE) {
        // Forgotten, or past the Leash (its walk from home, from its nearest loop point for a patrol; unreached counts as past).
        let far: number;
        if (w.patrol[q]! >= 0) far = nearestPoint(q)[1];
        else {
          const home = homeOf(q);
          far = walkDistance(fieldAt(home.x, home.z, home.y).dest, ax, az, as);
        }
        if (tick - seen[q]! >= forget || far > rules.leash) giveUp();
      }
      if (mode[q] === CHASE && hold && near[q]! >= 0) keepGround(step, q, hold, ax, az, ay);
      if (mode[q] === CHASE && warbandStands({ warbands: { ...w, mode, leg, near } }, q, tick)) {
        // On its ground, in a line facing its quarry; back to it when it is off it.
        const home = homeOf(q);
        const to = fieldAt(home.x, home.z, home.y);
        const f = partyOf(chased[q]!)!;
        shape[q] = LINE;
        if (DMath.hypot(home.x - ax, home.z - az) <= GROUND_ARRIVE && Math.abs(home.y - ay) < lv.height) aim[q] = DMath.atan2(f.x - ax, f.z - az);
        else walkTo(to.dest, home.x, home.z, to.on, walk * rules.chaseSpeed);
      } else if (mode[q] === CHASE) {
        const f = partyOf(chased[q]!)!;
        const dest = walkField(battle, map, f.x, f.z, f.y ?? 0);
        if (walkDistance(dest, ax, az, as) <= rules.closeIn || !inRoom(step.rooms.get(q), f.x, f.z)) {
          // Close enough (or gone from the Hall a giant keeps to): it halts, facing its quarry, in a line.
          aim[q] = DMath.atan2(f.x - ax, f.z - az);
          shape[q] = LINE;
        } else {
          shape[q] = COLUMN;
          walkTo(dest, f.x, f.z, groundOf(battle, field, f.x, f.z, f.y ?? 0), walk * rules.chaseSpeed);
        }
      }
    }
  }

  if (mode[q] === RETURN) {
    // Deaf: it walks home, loose while it falls back, and guards or patrols again within `arrive` of it.
    const home = homeOf(q);
    const to = fieldAt(home.x, home.z, home.y);
    if (arrived(home.x, home.z, to.on)) {
      fall[q] = 0;
      mode[q] = w.post[q]! >= 0 || broken ? GUARD : PATROL;
      shape[q] = COLUMN;
      if (w.post[q]! >= 0) aim[q] = homes.posts[w.post[q]!]!.facing;
    } else {
      shape[q] = fall[q] ? LOOSE : COLUMN;
      walkTo(to.dest, home.x, home.z, to.on, walk * p.speed);
    }
  }
}
