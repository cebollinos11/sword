/**
 * A Floor's Crowd at its start (docs/plans/delver.md, Stage 3): the plan's posts and patrol loops filled by seeded picks, a Warband
 * (a Squad of Team 1 Soldiers from a tier's template) deployed on each filled one. Pure, from (Run seed, Floor, party size): every peer deals
 * the same Crowd with nothing sent. The homes the brain walks back to are derived from the plan and cached, never stored in the Simulation.
 */
import * as DMath from '../../detMath';
import { MAX_SQUAD_PLACES, ordinaryVariant, rarityPrefabs, sizedTuning, type Size, TROOP_RARITIES, troopRarity, type DelverTuning, type BattleTuning, type TuningData, type WarbandRow } from '../../tuning';
import type { WarbandTemplate } from '../../tuning/delver';
import { groundOf, type Battlefield } from '../battlefield';
import type { CrowdState } from '../crowd';
import { inSight } from '../destinations';
import { blockedAt, deadlyGround, groundBelow, pushOutOfWalls } from '../ground';
import { trace } from '../levels';
import { runPick } from '../runPick';
import { createObjectives } from '../objectives';
import { createRng } from '../rng';
import { COLUMN, DEFEND, placeOffset, SPOKE_POINTS } from '../squad';
import { BOSS, ELITE, GUARD, PATROL, PLAIN, RETURN, WANDER_SPOTS } from '../warband';
import type { Rect } from '../../map/source';
import { LAVA_KEEP, lavaDry, type FloorPlan, type MarkerPoint, type PostGround } from './plan';
import { floorArenaName, arenaTuning, floorOf } from './world';
import { floorGiant, floorPrefabs, floorTroops, soldierHp, themedPrefabs, tierOf, troopSize } from './troops';

/** `runPick` salts for the Warbands' picks, apart from the Floor generator's (`SALT`). */
export const WARBAND_SALT = { postOrder: 20, patrolOrder: 21, guardPick: 22, patrolPick: 23, extra: 24, prefab: 25, variant: 26, elitePick: 28, bossGuard: 29, prisonerElite: 30, prisonerGuard: 31, themed: 32, stairsGuard: 33, giantPost: 34 } as const;

/**
 * The places a Warband's picks are keyed over: place p of Warband q picks as slot `q * PICK_PLACES + p`. It must be at least a Squad's
 * most places (MAX_SQUAD_PLACES), or one Warband's picks would share slots with the next's; kept above it so raising that cap moves no pick.
 */
const PICK_PLACES = 256;
if (PICK_PLACES < MAX_SQUAD_PLACES) throw new Error(`PICK_PLACES (${PICK_PLACES}) must be at least MAX_SQUAD_PLACES (${MAX_SQUAD_PLACES})`);

/** The homes the brain reads (derived from the plan, never state): each post with its guard facing, each patrol loop's points. */
export interface WarbandHomes {
  /**
   * Each post: where it stands, its guard facing, and `dry`, the floor of its Hall a guard may wander over (its rect less its solids and
   * `LAVA_KEEP` round its lava; the brain keeps its spots off Walls, pillars and other levels by the fields; a Prisoner Hall's cage is its one solid).
   * [] for the Boss post: the Boss holds it. `hall` is its Hall's rect: a giant never leaves it.
   */
  readonly posts: readonly { readonly x: number; readonly y: number; readonly z: number; readonly facing: number; readonly dry: readonly Rect[]; readonly hall: Rect; readonly ground?: PostGround }[];
  readonly patrols: readonly (readonly { readonly x: number; readonly y: number; readonly z: number }[])[];
  /** The Entrance spawns: no guard wanders into sight of one. */
  readonly spawns: readonly { readonly x: number; readonly y: number; readonly z: number }[];
}

/** The facings (radians; 0 faces +z) into a Passage on a Hall's sides, in the order n, e, s, w: the Passage's side of the Hall. */
const NORTH = 0;
const EAST = Math.PI / 2;
const SOUTH = Math.PI;
const WEST = -Math.PI / 2;

/**
 * A guard's facing at the post in Hall `hall`: the side (n, e, s, w; the earlier on a tie, and the earlier Passage within a side) whose Passage
 * leads to the neighbour Hall of least `depth`, which is the way the party comes. A Passage leaves Hall `a` by its `sideA` and Hall `b` by its
 * `sideB`, so a turning Passage counts for the side it leaves by, not its first leg's axis. 0 for a Hall with no Passage.
 */
function guardFacing(plan: FloorPlan, hall: number): number {
  const sides = [
    { side: 'n', facing: NORTH },
    { side: 'e', facing: EAST },
    { side: 's', facing: SOUTH },
    { side: 'w', facing: WEST },
  ] as const;
  let best = Infinity;
  let facing = 0;
  for (const { side, facing: face } of sides) {
    for (const p of plan.passages) {
      const neighbour = p.a === hall && p.sideA === side ? p.b : p.b === hall && p.sideB === side ? p.a : -1;
      if (neighbour < 0) continue;
      const depth = plan.halls[neighbour]!.depth;
      if (depth < best) [best, facing] = [depth, face];
    }
  }
  return facing;
}

/**
 * A Deck post's facing: along its gallery's Deck toward its Ramp (the Ramp lies at the Deck's end, so the way is constant: no trig), so the
 * guard's column lies on the Deck. On a wrap's Deck, along it toward the first one's side. Undefined when the post is not on its Hall's Deck (its `y` is not the gallery's).
 */
function deckFacing(plan: FloorPlan, { hall, x, y, z }: MarkerPoint): number | undefined {
  const g = plan.halls[hall]!.gallery;
  if (!g || g.y !== y) return undefined;
  const on = (r: Rect) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
  const wrap = on(g.deck) ? undefined : g.wrap?.decks.find(on);
  if (wrap) {
    if (wrap.x1 - wrap.x0 > wrap.z1 - wrap.z0) return g.deck.x0 + g.deck.x1 > wrap.x0 + wrap.x1 ? EAST : WEST;
    return g.deck.z0 + g.deck.z1 > wrap.z0 + wrap.z1 ? NORTH : SOUTH;
  }
  // The Ramp's high end is `up`: the Deck lies on that side of the Ramp, so the Ramp is the other way along the wall.
  return g.up === 'w' ? EAST : g.up === 's' ? NORTH : g.up === 'e' ? WEST : SOUTH;
}

/**
 * The Boss post's facing: a throne (the Boss Hall's dais, with the post on it: `y` is the dais's) faces away from its wall, so the Boss and its guard
 * stand on the dais facing the Hall (n: south, e: west, s: north, w: east); else a guard's, `guardFacing`.
 */
function bossFacing(plan: FloorPlan, hall: number, y: number): number {
  const f = plan.halls[hall]!.feature;
  if (f?.kind === 'dais' && f.y === y) return f.side === 'n' ? SOUTH : f.side === 'e' ? WEST : f.side === 's' ? NORTH : EAST;
  return guardFacing(plan, hall);
}

const homes = new WeakMap<FloorPlan, WarbandHomes>();

/** How far (m) from its post, on x and on z, a guard that takes ground (`MarkerPoint.ground`) strolls: it keeps to that ground. */
const GROUND_STROLL = 4;
/** The parts of the rects `dry` the guard of post `p` strolls over: all of them, or those by the ground it takes. */
const held = (dry: readonly Rect[], p: MarkerPoint): readonly Rect[] =>
  !p.ground ? dry : dry
    .map((r) => ({ x0: Math.max(r.x0, p.x - GROUND_STROLL), z0: Math.max(r.z0, p.z - GROUND_STROLL), x1: Math.min(r.x1, p.x + GROUND_STROLL), z1: Math.min(r.z1, p.z + GROUND_STROLL) }))
    .filter((r) => r.x1 > r.x0 && r.z1 > r.z0);

/**
 * The plan's homes (each post with its guard facing, each loop's points), derived once per plan and kept. Never state. Past the Fight Halls' posts,
 * at index `plan.markers.posts.length` (`extraPost`), a Floor may have one more post, last: a Boss Floor's Boss post, the Boss Hall's centre (its
 * throne's post on a dais), facing as a guard of that Hall does, or away from the throne's wall; or a Prisoner Hall's cage post (docs/plans/prisoner.md),
 * its centre, facing as a guard of that Hall does. A Floor never has both (no Prisoner Hall on a Boss Floor). A Floor that is no Boss Floor has the
 * Stairs post after those, last (`stairsPost`): the Stairs Hall's centre, facing as a guard of that Hall does.
 */
export function warbandHomes(plan: FloorPlan): WarbandHomes {
  let kept = homes.get(plan);
  if (!kept) {
    const posts = plan.markers.posts.map((p) => ({ x: p.x, y: p.y, z: p.z, facing: deckFacing(plan, p) ?? guardFacing(plan, p.hall), dry: held(lavaDry(plan.halls[p.hall]!, LAVA_KEEP), p), hall: plan.halls[p.hall]!.rect, ...(p.ground ? { ground: p.ground } : {}) }));
    for (const pr of plan.markers.prisoners ?? []) {
      posts.push({ x: pr.post.x, y: pr.post.y, z: pr.post.z, facing: guardFacing(plan, pr.hall), dry: lavaDry(plan.halls[pr.hall]!, LAVA_KEEP), hall: plan.halls[pr.hall]!.rect });
    }
    const st = plan.halls[plan.stairs];
    if (st?.kind === 'Stairs') posts.push({ x: st.cx, y: plan.markers.stairs.y, z: st.cz, facing: guardFacing(plan, plan.stairs), dry: lavaDry(st, LAVA_KEEP), hall: st.rect });
    const boss = plan.markers.boss;
    if (boss) posts.push({ x: boss.x, y: boss.y, z: boss.z, facing: bossFacing(plan, plan.stairs, boss.y), dry: [], hall: plan.halls[plan.stairs]!.rect });
    kept = {
      posts,
      patrols: plan.markers.patrols.map((loop) => loop.points.map((p) => ({ x: p.x, y: p.y, z: p.z }))),
      spawns: plan.markers.spawns.map((p) => ({ x: p.x, y: p.y, z: p.z })),
    };
    homes.set(plan, kept);
  }
  return kept;
}

/** The index in `warbandHomes(plan).posts` of the Prisoner Hall's cage post (docs/plans/prisoner.md): `plan.markers.posts.length`; -1 on a Floor with no Prisoner Hall. */
export function prisonerPost(plan: FloorPlan): number {
  return plan.markers.prisoners?.length ? plan.markers.posts.length : -1;
}

/** The index in `warbandHomes(plan).posts` of the Stairs post, the last one; -1 on a Boss Floor, whose Stairs the Boss Warband holds. */
export function stairsPost(plan: FloorPlan): number {
  return plan.halls[plan.stairs]?.kind === 'Stairs' ? warbandHomes(plan).posts.length - 1 : -1;
}

/**
 * The Warband that guards the Prisoner Hall's cage (docs/plans/prisoner.md): the Squad of the Floor's Crowd at the cage post (`prisonerPost`), or -1
 * on a Floor with none. The cage opens once it is in `RunState.wiped`, wherever its last Soldier fell. Pure.
 */
export function prisonerWarband(plan: FloorPlan, crowd: CrowdState): number {
  const k = prisonerPost(plan);
  return k < 0 ? -1 : crowd.warbands?.post.indexOf(k) ?? -1;
}

/**
 * Whether a Floor's Warbands, as a peer's resync sends them, fit the Floor's plan (a guard of a post of it, a patrol of one of its loops at one of
 * their points; a guard never in PATROL, its leg its post (0) or one of its wander spots; the chased a party slot, the Companion's slot `companion` or none) and the Tuning Data's Troops. `party` is the number of party slots and
 * `troops` how many Troops the Floor has. `pools` says how many templates each rank draws its `encounter` from: the tier's guard and patrol pools
 * (rank PLAIN, by guard or patrol), its elite pool (ELITE) and its Boss's guard pool (BOSS). Exactly one Warband is the Boss's (rank BOSS) on a Boss Floor, a guard
 * at the Boss post (the last); on any other Floor none is. Exactly one guards a Prisoner Hall's cage post (`prisonerPost`), an elite (a plain guard on
 * a tier with no elite pool); on a Floor with none, none does. At most one, a plain guard, holds the Stairs post (`stairsPost`). Pure; a state that fails is refused, since the brain would read past its homes.
 */
export function warbandsFit(crowd: CrowdState, plan: FloorPlan, party: number, troops: number, pools: WarbandPools, companion = -1): boolean {
  const w = crowd.warbands;
  if (!w) return true;
  const home = warbandHomes(plan);
  const squads = crowd.squads.team.length;
  const index = (v: number | undefined, below: number, from: number) => v !== undefined && Number.isInteger(v) && v >= from && v < below;
  for (const a of [w.mode, w.post, w.patrol, w.leg, w.chased, w.seen, w.near, w.size, w.encounter, w.rank]) if (a.length !== squads) return false;
  let bosses = 0;
  const cage = prisonerPost(plan);
  let cageGuards = 0;
  const exit = stairsPost(plan);
  let exitGuards = 0;
  for (let q = 0; q < squads; q++) {
    const guard = w.post[q]! >= 0;
    const rank = w.rank[q]!;
    if (!index(w.mode[q], RETURN + 1, GUARD) || !(index(w.chased[q], party, -1) || (companion >= 0 && w.chased[q] === companion)) || !index(rank, BOSS + 1, PLAIN)) return false;
    if (rank === BOSS && (++bosses > 1 || !plan.markers.boss || !guard || w.post[q] !== home.posts.length - 1)) return false;
    const pool = rank === BOSS ? pools.boss : rank === ELITE ? pools.elite : guard ? pools.guard : pools.patrol;
    if (!index(w.encounter[q], pool, 0) || (rank !== PLAIN && !guard)) return false;
    if (cage >= 0 && w.post[q] === cage && (++cageGuards > 1 || rank !== (pools.elite > 0 ? ELITE : PLAIN))) return false;
    if (exit >= 0 && w.post[q] === exit && (++exitGuards > 1 || rank !== PLAIN)) return false;
    if (guard) {
      if (!index(w.post[q], home.posts.length, 0) || w.patrol[q] !== -1 || !index(w.leg[q], WANDER_SPOTS + 1, 0) || w.mode[q] === PATROL) return false;
    } else if (w.post[q] !== -1 || !index(w.patrol[q], home.patrols.length, 0) || !index(w.leg[q], home.patrols[w.patrol[q]!]!.length, 0)) return false;
  }
  // A Boss Floor has exactly one Boss Warband, any other Floor none.
  if (bosses !== (plan.markers.boss ? 1 : 0) || cageGuards !== (cage >= 0 ? 1 : 0)) return false;
  return crowd.squad.every((q) => index(q, squads, -1)) && crowd.troop.every((t) => index(t, troops, 0));
}

/** How many templates each kind of Warband draws its `encounter` from on a Floor (`warbandPools`). */
export interface WarbandPools {
  readonly guard: number;
  readonly patrol: number;
  readonly elite: number;
  readonly boss: number;
}

/** The pool sizes of Floor `floor`'s tier, for `warbandsFit`. */
export function warbandPools(delver: DelverTuning, floor: number): WarbandPools {
  const tier = delver.warbands[tierOf(delver, floor) - 1]!;
  return { guard: tier.guard.length, patrol: tier.patrol.length, elite: tier.elite?.length ?? 0, boss: tier.boss?.guard.length ?? 0 };
}

/** The slots 0 to `count - 1` that are filled: the first `ceil(count * fill / 100)` by a seeded order (the lower index on a tie), back in slot order. */
function filled(seed: number, floor: number, count: number, fill: number, salt: number): number[] {
  const order = Array.from({ length: count }, (_, i) => ({ i, key: runPick(seed, floor, i, salt, 0x1_0000_0000) }));
  order.sort((a, b) => a.key - b.key || a.i - b.i);
  return order
    .slice(0, Math.ceil((count * fill) / 100))
    .map((o) => o.i)
    .sort((a, b) => a - b);
}

/** A facing toward `to` from `from` along the axis they differ on (the points of a loop are axis-aligned: no trig). */
function facingToward(from: { x: number; z: number }, to: { x: number; z: number }): number {
  if (to.x > from.x) return EAST;
  if (to.x < from.x) return WEST;
  if (to.z > from.z) return NORTH;
  if (to.z < from.z) return SOUTH;
  return 0;
}

interface Planned {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly facing: number;
  readonly template: WarbandTemplate;
  readonly encounter: number;
  readonly post: number;
  readonly patrol: number;
  readonly leg: number;
  readonly rank: number;
  /** Each Soldier's row in place order, before the party's extras; a Boss Warband's Boss Soldier comes before them. */
  readonly skills: readonly PlannedRow[];
  /** The row the party's extras are of: the (first) template's first. */
  readonly extra: PlannedRow;
  /** The giant that stands here alone in the template's place (docs/plans/delver-giants.md): its Troop. */
  readonly giant?: number;
}

/**
 * A Soldier's row as planned: the template's row (its skill, an AI difficulty, and its Troop Rarity, each if any), the template's `hpScale`, and its Relic set
 * (an elite's, an index into `floorTroops`' `elite`, or -1). Per row, since the Prisoner Hall's guard (docs/plans/prisoner.md) merges two templates.
 */
interface PlannedRow {
  readonly row: WarbandRow;
  readonly hpScale: number;
  readonly eliteSet: number;
}

/** How far (m) round its post a giant must find room, and how much more HP (a share) it has per party Fighter beyond the first, in place of the Soldiers other Warbands gain. */
const GIANT_ROOM = 2;
const GIANT_PARTY_HP = 0.5;

/** Whether a body of Size `size` has room at post `p` of a Hall: at it, GIANT_ROOM round it and at its own place in the column there (facing `facing`), on its level, it touches no Wall and no ceiling. */
function giantFits(tuning: TuningData, field: Battlefield, p: MarkerPoint, facing: number, size: Size): boolean {
  const own = sizedTuning(tuning, size);
  const { arena } = field;
  const d = GIANT_ROOM * Math.SQRT1_2;
  const place: [number, number] = [0, 0];
  placeOffset(tuning.battle, COLUMN, 0, facing, place);
  const around: readonly (readonly [number, number])[] = [place, [0, 0], [GIANT_ROOM, 0], [-GIANT_ROOM, 0], [0, GIANT_ROOM], [0, -GIANT_ROOM], [d, d], [d, -d], [-d, d], [-d, -d]];
  return around.every(([dx, dz]) => {
    const [x, z] = [p.x + dx, p.z + dz];
    const ground = groundBelow(arena, x, z, p.y + tuning.fall.stepUp);
    if (!ground || Math.abs(ground.y - p.y) > tuning.fall.stepUp || deadlyGround(arena, x, z, ground.y) || blockedAt(arena, x, z, ground.y, own)) return false;
    const out = pushOutOfWalls({ x, z }, ground.y, arena, own);
    return DMath.hypot(out.x - x, out.z - z) < 1e-6;
  });
}

/**
 * The post (an index into `posts`) the giant the Floor rolls takes (docs/plans/delver-giants.md), or -1: one of a great Hall's filled by a plain guard (`guards`
 * less `elites`) that fits it, never one on high ground (`ground` 'high': a ledge), the seed picking.
 */
function giantPost(tuning: TuningData, plan: FloorPlan, field: Battlefield, guards: readonly number[], elites: ReadonlySet<number>, size: Size, seed: number, floor: number): number {
  const fit = guards.filter((k) => {
    const p = plan.markers.posts[k]!;
    return !elites.has(k) && plan.halls[p.hall]!.great && p.ground !== 'high' && giantFits(tuning, field, p, warbandHomes(plan).posts[k]!.facing, size);
  });
  return fit.length === 0 ? -1 : fit[runPick(seed, floor, 0, WARBAND_SALT.giantPost, fit.length)]!;
}

/**
 * The posts of Floor `floor` held by guards (the filled ones, then a vast hall's extras), and which of them are an elite's: the deepest filled posts (their Hall's
 * `depth`, the lower post on a tie), when the tier has any. A vast hall's extra posts (docs/plans/delver-big-rooms.md, last in the list) are always filled, with plain guards, on a Floor that has guards.
 */
function guardPosts(delver: DelverTuning, plan: FloorPlan, seed: number, floor: number): { readonly guards: readonly number[]; readonly elites: ReadonlySet<number> } {
  const { posts } = plan.markers;
  const own = posts.filter((p) => !p.extra).length;
  const guards = filled(seed, floor, own, delver.postFill, WARBAND_SALT.postOrder);
  const elites = new Set<number>();
  if (delver.warbands[tierOf(delver, floor) - 1]!.elite?.length) {
    const deepest = guards.slice().sort((a, b) => plan.halls[posts[b]!.hall]!.depth - plan.halls[posts[a]!.hall]!.depth || a - b);
    for (const k of deepest.slice(0, delver.elitePosts)) elites.add(k);
  }
  if (delver.postFill > 0) posts.forEach((p, k) => void (p.extra && guards.push(k)));
  return { guards, elites };
}

/** The giant Floor `floor` has room for, whatever the Floors before it have: its Troop and its post; or null. */
function giantRoom(tuning: TuningData, plan: FloorPlan, field: Battlefield, seed: number, floor: number): { readonly troop: number; readonly post: number } | null {
  const giant = floorGiant(tuning.delver, seed, floor);
  if (!giant) return null;
  const { guards, elites } = guardPosts(tuning.delver, plan, seed, floor);
  const post = giantPost(tuning, plan, field, guards, elites, troopSize(tuning.battle.troops[giant.troop]!), seed, floor);
  return post < 0 ? null : { troop: giant.troop, post };
}

/**
 * The giant that stands on Floor `floor`, or null: of each `giantPace.floors` Floors in a row, the first with room for one has it. It is read from the seed alone, so
 * the Floors before it in its row are looked at again: they are mostly kept still (`KEPT_FLOORS`), else built, and only when this one has room.
 */
function giantOn(tuning: TuningData, plan: FloorPlan, field: Battlefield, seed: number, floor: number): { readonly troop: number; readonly post: number } | null {
  const giant = giantRoom(tuning, plan, field, seed, floor);
  const every = tuning.delver.giantPace?.floors ?? 1;
  if (!giant) return null;
  for (let before = floor - ((floor - 1) % every); before < floor; before++) {
    if (!floorGiant(tuning.delver, seed, before)) continue;
    const name = floorArenaName(seed, before);
    const built = floorOf(tuning, name)!;
    if (giantRoom(arenaTuning(tuning, name), built.plan, built.field, seed, before)) return null;
  }
  return giant;
}

/** How much of the way (in `SPOKE_POINTS` steps) from an anchor at (x, z) on Walk Surface `on` out to its offset (ox, oz) a Soldier walks clear of every block and with no drop. */
function shareHeld(field: Battlefield, battle: BattleTuning, on: number, x: number, z: number, ox: number, oz: number): number {
  for (let t = SPOKE_POINTS; t > 0; t--) {
    const [tx, tz] = [x + (ox * t) / SPOKE_POINTS, z + (oz * t) / SPOKE_POINTS];
    if (inSight({ blocks: field.blocks, levels: null }, x, z, tx, tz, battle.crowd.separation / 2) && trace(field.arena, battle.levels, on, x, z, tx, tz, false) >= 0) return t / SPOKE_POINTS;
  }
  return 0;
}

/**
 * The places (`q * PICK_PLACES + p`) whose Soldier is of another Prefab than its draw (`drawn`), so that at least one Soldier of each of the
 * Floor's `themed` Prefabs stands on it (docs/plans/delver-troops.md, "Themed Troops"). A Prefab the draws gave no place takes one, picked by the
 * seed among those whose row's Troop Rarity is nearest its own (the commoner first, so a rare leader goes last), never the only Soldier of another
 * themed Prefab. Only the templates' own Soldiers count and are swapped, not a bigger party's extras (nor a Boss), so the party's size moves no swap.
 * A Floor with too few Soldiers for them all goes without.
 */
function themedSwaps(delver: DelverTuning, themed: readonly number[], planned: readonly Planned[], drawn: (row: WarbandRow, slot: number) => number, seed: number, floor: number): Map<number, number> {
  const swaps = new Map<number, number>();
  if (themed.length === 0) return swaps;
  const soldiers = planned.flatMap((w, q) =>
    w.skills.map(({ row }, k) => {
      const slot = q * PICK_PLACES + k + (w.rank === BOSS ? 1 : 0);
      const prefab = drawn(row, slot);
      return { slot, prefab, rarity: TROOP_RARITIES.indexOf(row.rarity ?? troopRarity(delver.troops[prefab]!)) };
    }),
  );
  const count = (prefab: number): number => soldiers.filter((s) => s.prefab === prefab).length;
  for (const prefab of themed) {
    if (count(prefab) > 0) continue;
    const want = TROOP_RARITIES.indexOf(troopRarity(delver.troops[prefab]!));
    const cost = (rarity: number): number => 2 * Math.abs(rarity - want) + (rarity > want ? 1 : 0);
    const free = soldiers.filter((s) => !themed.includes(s.prefab) || count(s.prefab) > 1);
    if (free.length === 0) continue;
    const least = Math.min(...free.map((s) => cost(s.rarity)));
    const nearest = free.filter((s) => cost(s.rarity) === least);
    const taken = nearest[runPick(seed, floor, prefab, WARBAND_SALT.themed, nearest.length)]!;
    taken.prefab = prefab;
    swaps.set(taken.slot, prefab);
  }
  return swaps;
}

/**
 * The Floor's Crowd at its start (pure): the filled posts' guards in post order, then the filled loops' patrols in loop order, Warband q being
 * Squad q. `tuning` is the Floor's `arenaTuning` and `field` its Battlefield. Each Warband stands in a column at its home (a guard at its post
 * facing the way the party comes, a patrol at its loop's start facing its next point), on the floor (never a roof); `party` (the Run's party size at its start:
 * its Players and the AI allies picked for it, never a freed Prisoner) makes each bigger by `perPlayerSoldiers` per party Fighter beyond the first. With nothing filled (`postFill` and `patrolFill` 0) every array is empty.
 */
export function deployWarbands(tuning: TuningData, plan: FloorPlan, field: Battlefield, seed: number, floor: number, party: number): CrowdState {
  const { battle, delver } = tuning;
  const tier = tierOf(delver, floor);
  const pools = delver.warbands[tier - 1]!;
  const hpOfTier = delver.tierHp[tier - 1]!;
  const { posts, patrols } = plan.markers;
  const home = warbandHomes(plan);
  const indices = floorTroops(delver);
  const prefabs = floorPrefabs(delver, seed, floor);
  const rowOf = (template: WarbandTemplate, row: WarbandRow, eliteSet: number): PlannedRow => ({ row, hpScale: template.hpScale, eliteSet });
  const rows = (template: WarbandTemplate, eliteSet = -1): PlannedRow[] => template.troops.flatMap((row) => Array<PlannedRow>(row.count).fill(rowOf(template, row, eliteSet)));
  const first = (template: WarbandTemplate, eliteSet = -1): PlannedRow => rowOf(template, template.troops[0]!, eliteSet);

  const { guards, elites } = guardPosts(delver, plan, seed, floor);
  const elitePool = pools.elite ?? [];

  // A giant stands alone in the place of a great Hall's plain guard, whose picks it keeps, so no other Warband's move.
  const giant = giantOn(tuning, plan, field, seed, floor);
  const giantAt = giant?.post ?? -1;

  const planned: Planned[] = [];
  for (const k of guards) {
    const at = home.posts[k]!;
    if (elites.has(k)) {
      const encounter = runPick(seed, floor, k, WARBAND_SALT.elitePick, elitePool.length);
      const template = elitePool[encounter]!;
      const eliteSet = indices.eliteSet[tier - 1]![encounter]!;
      planned.push({ x: at.x, y: at.y, z: at.z, facing: at.facing, template, encounter, post: k, patrol: -1, leg: 0, rank: ELITE, skills: rows(template, eliteSet), extra: first(template, eliteSet) });
      continue;
    }
    const encounter = runPick(seed, floor, k, WARBAND_SALT.guardPick, pools.guard.length);
    const template = pools.guard[encounter]!;
    planned.push({ x: at.x, y: at.y, z: at.z, facing: at.facing, template, encounter, post: k, patrol: -1, leg: 0, rank: PLAIN, skills: k === giantAt ? [] : rows(template), extra: first(template), ...(k === giantAt ? { giant: giant!.troop } : {}) });
  }
  for (const k of filled(seed, floor, patrols.length, delver.patrolFill, WARBAND_SALT.patrolOrder)) {
    const encounter = runPick(seed, floor, k, WARBAND_SALT.patrolPick, pools.patrol.length);
    const loop = patrols[k]!;
    const points = home.patrols[k]!;
    // It starts at the first point whose Hall is neither a Fight Hall nor the Stairs', else the first, walking to the next.
    let start = loop.halls.findIndex((h) => plan.halls[h]!.kind !== 'Fight' && plan.halls[h]!.kind !== 'Stairs' && plan.halls[h]!.kind !== 'Boss');
    if (start < 0) start = 0;
    const leg = (start + 1) % points.length;
    const at = points[start]!;
    const template = pools.patrol[encounter]!;
    planned.push({ x: at.x, y: at.y, z: at.z, facing: facingToward(at, points[leg]!), template, encounter, post: -1, patrol: k, leg, rank: PLAIN, skills: rows(template), extra: first(template) });
  }
  // The Prisoner Hall's guard (docs/plans/prisoner.md), after the patrols, so no other Warband's picks move: one Warband at the cage post, always filled
  // and no elite post, of an elite template's Soldiers (with its Relics) then a Guard template's (with none). Its rank, drop and `encounter` are the
  // elite's; on a tier with no elite pool it is the Guard template's alone, a plain guard. The party's extras are of the elite's first row.
  const cagePost = prisonerPost(plan);
  if (cagePost >= 0) {
    const at = home.posts[cagePost]!;
    const ge = runPick(seed, floor, 0, WARBAND_SALT.prisonerGuard, pools.guard.length);
    const g = pools.guard[ge]!;
    if (elitePool.length > 0) {
      const encounter = runPick(seed, floor, 0, WARBAND_SALT.prisonerElite, elitePool.length);
      const template = elitePool[encounter]!;
      const eliteSet = indices.eliteSet[tier - 1]![encounter]!;
      planned.push({
        x: at.x, y: at.y, z: at.z, facing: at.facing, template, encounter, post: cagePost, patrol: -1, leg: 0, rank: ELITE,
        skills: [...rows(template, eliteSet), ...rows(g)], extra: first(template, eliteSet),
      });
    } else {
      planned.push({ x: at.x, y: at.y, z: at.z, facing: at.facing, template: g, encounter: ge, post: cagePost, patrol: -1, leg: 0, rank: PLAIN, skills: rows(g), extra: first(g) });
    }
  }
  // The Stairs' guard, after those, so no other Warband's picks move (but its Soldiers count for `themedSwaps`): on every Floor but a Boss Floor one plain guard Warband at the Stairs post, always
  // filled, whatever `postFill` is above 0 (a Floor with no guards at all has none here either). `delver.stairsGuard` turns it on.
  const exitPost = delver.stairsGuard && delver.postFill > 0 ? stairsPost(plan) : -1;
  if (exitPost >= 0) {
    const at = home.posts[exitPost]!;
    const encounter = runPick(seed, floor, 0, WARBAND_SALT.stairsGuard, pools.guard.length);
    const template = pools.guard[encounter]!;
    planned.push({ x: at.x, y: at.y, z: at.z, facing: at.facing, template, encounter, post: exitPost, patrol: -1, leg: 0, rank: PLAIN, skills: rows(template), extra: first(template) });
  }
  // The Boss Warband, last: the Boss Soldier first, then its guard's rows; the extras are of the guard's first row's skill, never another Boss.
  const boss = pools.boss;
  if (plan.markers.boss && boss) {
    const encounter = runPick(seed, floor, 0, WARBAND_SALT.bossGuard, boss.guard.length);
    const template = boss.guard[encounter]!;
    const at = home.posts[posts.length]!;
    planned.push({
      x: at.x, y: at.y, z: at.z, facing: at.facing, template, encounter, post: posts.length, patrol: -1, leg: 0, rank: BOSS,
      skills: rows(template), extra: first(template),
    });
  }

  const extra = delver.perPlayerSoldiers * Math.max(0, party - 1);
  const whole = Math.floor(extra);
  const out: [number, number] = [0, 0];
  const x: number[] = [];
  const z: number[] = [];
  const surface: number[] = [];
  const heading: number[] = [];
  const hp: number[] = [];
  const sizeHeight: number[] = [];
  const sizeThick: number[] = [];
  const troopOf: number[] = [];
  const look: number[] = [];
  const squad: number[] = [];
  const place: number[] = [];
  const squads = {
    team: [] as number[], x: [] as number[], z: [] as number[], heading: [] as number[], aim: [] as number[], speed: [] as number[], shape: [] as number[],
    living: [] as number[], fall: [] as number[], order: [] as number[], target: [] as number[], since: [] as number[], respawnAt: [] as number[], surface: [] as number[],
  };
  const warbands = { mode: [] as number[], post: [] as number[], patrol: [] as number[], leg: [] as number[], chased: [] as number[], seen: [] as number[], near: [] as number[], size: [] as number[], encounter: [] as number[], rank: [] as number[] };

  // The Floor's Prefabs a row of each Troop Rarity (or none) is filled from.
  const byRarity = new Map<WarbandRow['rarity'], number[]>();
  const prefabsFor = (row: WarbandRow): number[] => {
    let list = byRarity.get(row.rarity);
    if (!list) byRarity.set(row.rarity, (list = rarityPrefabs(delver.troops, prefabs, row.rarity)));
    return list;
  };
  // A Soldier's Troop: a Variant of its row's skill of one of the Floor's Prefabs of its row's rarity (an elite's wearing its set's Relics), each
  // picked from the seed by its Warband and place, so one Warband's size never moves another's picks.
  const drawn = (row: WarbandRow, slot: number): number => {
    const from = prefabsFor(row);
    return from[runPick(seed, floor, slot, WARBAND_SALT.prefab, from.length)]!;
  };
  const swaps = themedSwaps(delver, themedPrefabs(delver, seed, floor), planned, drawn, seed, floor);
  const troopFor = ({ row, eliteSet }: PlannedRow, q: number, p: number): number => {
    const { skill } = row;
    const slot = q * PICK_PLACES + p;
    const prefab = swaps.get(slot) ?? drawn(row, slot);
    const variants = delver.troops[prefab]!.variants.flatMap((v, k) => (ordinaryVariant(v) && (skill === undefined || v.difficulty === skill) ? [k] : []));
    const k = variants[runPick(seed, floor, slot, WARBAND_SALT.variant, variants.length)]!;
    return eliteSet >= 0 ? indices.elite[eliteSet]![prefab]![k]! : indices.plain[prefab]![k]!;
  };
  planned.forEach((w, q) => {
    // The Soldiers' skills in place order, then the party's extras, all of the first row's; the total held to a Squad's size.
    const lone = w.giant ?? (w.rank === BOSS ? indices.boss[tier - 1]! : -1);
    const boss = lone >= 0 ? 1 : 0;
    const skills = w.skills.slice();
    const more = whole + (runPick(seed, floor, q, WARBAND_SALT.extra, 100) < Math.round(100 * (extra - whole)) ? 1 : 0);
    if (w.giant === undefined) for (let c = 0; c < more && skills.length + boss < battle.squad.size; c++) skills.push(w.extra);

    const anchorSurface = groundOf(battle, field, w.x, w.z, w.y);
    const count = skills.length + boss;
    for (let p = 0; p < count; p++) {
      const bossSoldier = boss === 1 && p === 0;
      const row = bossSoldier ? undefined : skills[p - boss]!;
      const t = row ? troopFor(row, q, p) : lone;
      const troop = battle.troops[t]!;
      placeOffset(battle, COLUMN, p, w.facing, out);
      // The guard of a post that takes ground, or of the Stairs, stands on it: a place past its edge, over lava or behind a wall moves in toward the post (as `formationSpot`).
      const share = posts[w.post]?.ground || (exitPost >= 0 && w.post === exitPost) ? shareHeld(field, battle, anchorSurface, w.x, w.z, out[0], out[1]) : 1;
      const px = w.x + out[0] * share;
      const pz = w.z + out[1] * share;
      x.push(px);
      z.push(pz);
      surface.push(groundOf(battle, field, px, pz, w.y));
      heading.push(w.facing);
      // Its Troop's HP (a Boss's whole, every other Soldier's scaled by its row's template and its tier), with its Relics' `maxHp` share on top.
      const life = w.giant !== undefined
        ? soldierHp(tuning, troop, false, 1 + GIANT_PARTY_HP * Math.max(0, party - 1), hpOfTier)
        : soldierHp(tuning, troop, bossSoldier, row?.hpScale ?? w.template.hpScale, hpOfTier);
      hp.push(life);
      // Its Size is its Troop's (its Variant's `size`), whatever its HP.
      const size = troopSize(troop);
      sizeHeight.push(size.height);
      sizeThick.push(size.thick);
      troopOf.push(t);
      // A Prefab has one look.
      look.push(0);
      squad.push(q);
      place.push(p);
    }

    squads.team.push(1);
    squads.x.push(w.x);
    squads.z.push(w.z);
    squads.heading.push(w.facing);
    squads.aim.push(w.facing);
    squads.speed.push(0);
    squads.shape.push(COLUMN);
    squads.living.push(count);
    squads.fall.push(0);
    squads.order.push(DEFEND);
    squads.target.push(-1);
    squads.since.push(0);
    squads.respawnAt.push(-1);
    squads.surface.push(anchorSurface);
    warbands.mode.push(w.post >= 0 ? GUARD : PATROL);
    warbands.post.push(w.post);
    warbands.patrol.push(w.patrol);
    warbands.leg.push(w.leg);
    warbands.chased.push(-1);
    warbands.seen.push(-1);
    warbands.near.push(-1);
    warbands.size.push(count);
    warbands.encounter.push(w.encounter);
    warbands.rank.push(w.rank);
  });

  const n = x.length;
  return {
    x,
    z,
    surface,
    vx: new Array<number>(n).fill(0),
    vz: new Array<number>(n).fill(0),
    heading,
    hp,
    team: new Array<number>(n).fill(1),
    target: new Array<number>(n).fill(-1),
    engage: new Array<number>(n).fill(0),
    alive: new Array<number>(n).fill(1),
    slot: new Array<number>(n).fill(-1),
    sizeHeight,
    sizeThick,
    troop: troopOf,
    look,
    squad,
    place,
    squads,
    objectives: createObjectives([]),
    tickets: [0, 0],
    rng: createRng((seed ^ Math.imul(floor, 0x9e3779b9)) >>> 0),
    rout: null,
    players: [],
    maxHp: hp.slice(),
    warbands,
  };
}
