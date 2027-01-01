/**
 * The navmesh (ADR 0006): the Arena's Walk Surfaces are its polygons, so it
 * needs no data of its own. Surfaces whose edges lie along each other (from
 * above) at heights within a step are joined by a walk Link through each part
 * of the shared stretch no Wall stands across. An open ledge (no Wall at its height, lower ground beyond) gets a
 * one-way drop Link to the surface below, if the drop costs no more than
 * DROP_DAMAGE_LIMIT of fall damage; its cost counts that damage. A jump Link
 * goes up onto a lid or ledge, or across a gap, onto a Walk Surface the one it
 * leaves cannot already get to by walking and dropping, or can only by a longer way
 * round (a shortcut: up onto a floor the stairs also reach): found by running Jumps
 * through `jumpArc` (the Simulation's own flight), and kept only if every
 * slightly-off version of the Jump lands there too (`jumpHolds`), so a Link
 * never hangs on a perfect Jump. Its cost is the walk to its takeoff, its
 * flight and JUMP_COST. No Link leads onto lava, water or an abyss: the AI never paths
 * into what kills it. On a shortcuts map no jump Link takes off or lands within the Delver's
 * LAVA_KEEP of lava or flies over it: walking gets there anyway.
 *
 * `findPath` runs A* over Links from the start polygon to the goal's, and
 * `steer` pulls a string through the Links' portals (a funnel) for the next
 * corner to walk to. Both are pure functions of Tuning Data and their
 * arguments, with every tie broken by index, so the AI Controller (which runs
 * on both peers, ADR 0005) paths identically everywhere. Built once per Arena
 * and cached, like the Arena's lookup grid.
 */
import * as DMath from '../detMath';
import { blockedAt, deadly, groundBelow, pushOutOfWalls, surfaceHeight, surfacesAt } from './ground';
import type { ArenaGeometry, TuningData } from '../tuning';
import { TICK_SECONDS } from './constants';
import { jumpArc, jumpHolds, ledgeReach, levelJump, type JumpPlan, type JumpResult } from './jumpArc';
import type { Vec2 } from './state';
import { LAVA_KEEP } from './delver/dims';

/** What every Link has: a way from one Walk Surface into another, through `left`..`right` (as seen walking through it) on the first's edge. */
interface LinkBase {
  readonly from: number;
  readonly to: number;
  readonly left: Vec2;
  readonly right: Vec2;
  /** The unit normal out of `from` through the portal. */
  readonly normal: Vec2;
  /** Height dropped through it (m); 0 for a walk or jump Link. */
  readonly drop: number;
}

/** Walking across a shared edge, within a step up or down. */
export interface WalkLink extends LinkBase {
  readonly kind: 'walk';
}

/** Walking off an open ledge onto lower ground. */
export interface DropLink extends LinkBase {
  readonly kind: 'drop';
}

/** A Jump from `takeoff` along `heading`, holding Jump `holdTicks`: it lands at `lands` after `airTicks`. Its portal is the stretch of takeoffs it was found from, across its heading. */
export interface JumpLink extends LinkBase {
  readonly kind: 'jump';
  readonly takeoff: Vec2;
  readonly heading: Vec2;
  readonly holdTicks: number;
  readonly airTicks: number;
  readonly lands: NavPoint;
  /** The fall damage of its Landing (none for a Jump onto ground at or above where it left). */
  readonly damage: number;
  /** Whether `to` can be got to by walking and dropping too, only by a longer way (it is a shortcut up: a floor the stairs also reach). */
  readonly shortcut: boolean;
}

export type NavLink = WalkLink | DropLink | JumpLink;

export interface NavMesh {
  /** Every Link, in build order (its index is its id). */
  readonly links: readonly NavLink[];
  /** Per Walk Surface, the ids of the Links out of it, ascending. */
  readonly out: readonly (readonly number[])[];
}

/** The deepest drop a path takes: one that deals at most this much fall damage. */
export const DROP_DAMAGE_LIMIT = 35;
/** Path cost (m) of each point of fall damage a drop deals. */
const DAMAGE_COST = 0.5;
/** Portals keep this far (m, beyond a Fighter's radius) from their ends, where Walls and pillars stand. */
const PORTAL_CLEARANCE = 0.3;
/** Ledges are probed this often (m) along an edge, and this far (m, beyond a Fighter's radius) out from it. */
const PROBE_STEP = 0.5;
const PROBE_OUT = 0.35;
/**
 * A path crosses each portal square to it for this far (m, beyond a Fighter's radius) on both
 * sides, so it never runs along a surface's edge (where Walls and rails stand) between two portals.
 */
const CROSSING = 0.15;
/** A corner closer than this (m) has been reached: steer for the next one. */
const REACHED = 0.3;
/** A jump Link takes off at least this far (m, beyond a Fighter's radius) from the edge it jumps onto, or inside the edge it jumps off. */
const MARGIN = 0.1;
/** The Ticks of Jump held a jump Link is tried with, shortest first; the first that passes the error check is kept. */
export const JUMP_HOLDS: readonly number[] = [0, 10, 15, 20, 25, 30];
/** Path cost (m) of taking a jump Link, on top of its flight: walking wins when it is about as short. */
const JUMP_COST = 1.5;
/**
 * A Jump onto somewhere walking and dropping also get to is a Link (a shortcut) only if walking there from its takeoff
 * costs at least this much (m) more than the Jump (its flight and JUMP_COST): a Jump that barely saves a step is left out.
 */
const SHORTCUT_SAVING = 1;
/** Jumps off an edge are tried along its normal and turned this far (radians) either way, so ground beyond at a slant is found too. */
const JUMP_SLANT = (20 * Math.PI) / 180;
/** Jump Links are looked for from points this far apart (m) along an edge (and at least one, in its middle). */
const JUMP_PROBE_STEP = 0.75;
/** A jump Link's takeoff is tried this much further out (m) from its target's edge each time. */
const STANDOFF_STEP = 0.25;

/**
 * A jump Link is run up to from this far (m) behind its takeoff, along its heading (the AI's run-up, `takeJump`). A shortcut's run-up point stands on the
 * Walk Surface it takes off from, or on ground level with the takeoff (a seam between level floors): one on lower or higher ground (the floor beside a Ramp's
 * side, past its foot) sends the AI off the takeoff's surface to line up, where it plans the way back onto it, and back and forth (found by Free Brushes,
 * Stage 8: a round pit's curved step, its slices' sides at a slant to the rim's edges).
 */
export const JUMP_RUNUP = 0.6;

const cache = new WeakMap<ArenaGeometry, WeakMap<TuningData, NavMesh>>();

/** The navmesh of `arena` (cached per Arena and Tuning Data). */
export function navMesh(arena: ArenaGeometry, tuning: TuningData): NavMesh {
  let byTuning = cache.get(arena);
  if (!byTuning) {
    byTuning = new WeakMap();
    cache.set(arena, byTuning);
  }
  let mesh = byTuning.get(tuning);
  if (!mesh) {
    mesh = buildNavMesh(arena, tuning);
    byTuning.set(tuning, mesh);
  }
  return mesh;
}

interface Edge {
  readonly p: Vec2;
  readonly q: Vec2;
  readonly length: number;
  /** Unit vector p → q, and the unit normal out of the surface. */
  readonly d: Vec2;
  readonly n: Vec2;
}

function edgesOf(arena: ArenaGeometry, i: number): Edge[] {
  const pts = arena.walk[i]!.points;
  let area = 0;
  pts.forEach((p, k) => {
    const q = pts[(k + 1) % pts.length]!;
    area += p.x * q.z - q.x * p.z;
  });
  const w = Math.sign(area);
  return pts.map((p, k) => {
    const q = pts[(k + 1) % pts.length]!;
    const ex = q.x - p.x;
    const ez = q.z - p.z;
    const length = DMath.hypot(ex, ez);
    const d = { x: ex / length, z: ez / length };
    // The interior lies at w·(-ez, ex); out is the other way.
    return { p: { x: p.x, z: p.z }, q: { x: q.x, z: q.z }, length, d, n: { x: w * d.z, z: -w * d.x } };
  });
}

const at = (e: Edge, u: number): Vec2 => ({ x: e.p.x + e.d.x * u, z: e.p.z + e.d.z * u });

/** Segments a–b and c–d cross (or touch), seen from above. */
function segmentsCross(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const o = (p: Vec2, q: Vec2, r: Vec2) => (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x);
  const d1 = o(c, d, a);
  const d2 = o(c, d, b);
  const d3 = o(a, b, c);
  const d4 = o(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0) || d1 === 0 || d2 === 0) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0) || d3 === 0 || d4 === 0);
}

/** Whether `p` lies inside the polygon `poly` (2D) or within `keep` of its edges. */
function near(poly: readonly Vec2[], p: Vec2, keep: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [a, b] = [poly[i]!, poly[j]!];
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
    const [dx, dz] = [b.x - a.x, b.z - a.z];
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    if ((p.x - a.x - t * dx) ** 2 + (p.z - a.z - t * dz) ** 2 < keep * keep) return true;
  }
  return inside;
}

/** A Wall stands across a → b for a body standing at `y` (the same height test as body collision). */
function walled(arena: ArenaGeometry, tuning: TuningData, a: Vec2, b: Vec2, y: number): boolean {
  return arena.walls.some((w) => w.bottom < y + tuning.fighter.height && w.top > y + tuning.fall.stepUp && segmentsCross(a, b, w.a, w.b));
}

/** The portal on edge `e` from u0 to u1, kept clear of its ends, as seen walking out through it (left, right); null if too narrow. */
function portal(e: Edge, u0: number, u1: number, tuning: TuningData): { left: Vec2; right: Vec2 } | null {
  const keep = Math.min(tuning.fighter.radius + PORTAL_CLEARANCE, (u1 - u0) / 2 - 0.1);
  if (keep < tuning.fighter.radius * 0.5) return null;
  const a = at(e, u0 + keep);
  const b = at(e, u1 - keep);
  // Facing out along n, the left-hand side is n turned anticlockwise: (-n.z, n.x).
  const leftOfB = (b.x - a.x) * -e.n.z + (b.z - a.z) * e.n.x > 0;
  return leftOfB ? { left: b, right: a } : { left: a, right: b };
}

function buildNavMesh(arena: ArenaGeometry, tuning: TuningData): NavMesh {
  const count = arena.walk.length;
  const edges = arena.walk.map((_, i) => edgesOf(arena, i));
  const links: NavLink[] = [];
  const { stepUp, safeHeight, damagePerMetre } = tuning.fall;
  const maxDrop = safeHeight + DROP_DAMAGE_LIMIT / damagePerMetre;
  const r = tuning.fighter.radius;
  const tol = 1e-3;

  for (let i = 0; i < count; i++) {
    for (const e of edges[i]!) {
      // Walk Links: another surface's edge along this one, at the same height (within a step) all along the shared stretch.
      for (let j = 0; j < count; j++) {
        if (j === i || deadly(arena.walk[j]!)) continue;
        for (const f of edges[j]!) {
          const off = (v: Vec2) => (v.x - e.p.x) * e.d.z - (v.z - e.p.z) * e.d.x;
          if (Math.abs(off(f.p)) > tol || Math.abs(off(f.q)) > tol) continue;
          const along = (v: Vec2) => (v.x - e.p.x) * e.d.x + (v.z - e.p.z) * e.d.z;
          const u0 = Math.max(0, Math.min(along(f.p), along(f.q)));
          const u1 = Math.min(e.length, Math.max(along(f.p), along(f.q)));
          if (u1 - u0 < 2 * r) continue;
          const ends = [at(e, u0), at(e, u1)];
          if (ends.some((v) => Math.abs(surfaceHeight(arena, i, v.x, v.z) - surfaceHeight(arena, j, v.x, v.z)) > stepUp)) continue;
          // Probe across the stretch every PROBE_STEP: each run of points with no Wall across is a portal.
          const runs: { u0: number; u1: number }[] = [];
          const step = (u1 - u0) / Math.max(1, Math.round((u1 - u0) / PROBE_STEP));
          for (let u = u0 + step / 2; u < u1; u += step) {
            const o = at(e, u);
            const y = surfaceHeight(arena, i, o.x, o.z);
            const inside = { x: o.x - e.n.x * 0.05, z: o.z - e.n.z * 0.05 };
            const beyond = { x: o.x + e.n.x * (r + PROBE_OUT), z: o.z + e.n.z * (r + PROBE_OUT) };
            if (walled(arena, tuning, inside, beyond, y)) continue;
            const last = runs[runs.length - 1];
            if (last && last.u1 >= u - step / 2 - 1e-9) last.u1 = Math.min(u1, u + step / 2);
            else runs.push({ u0: Math.max(u0, u - step / 2), u1: Math.min(u1, u + step / 2) });
          }
          for (const run of runs) {
            const p = portal(e, run.u0, run.u1, tuning);
            if (p) links.push({ kind: 'walk', from: i, to: j, ...p, normal: e.n, drop: 0 });
          }
        }
      }
      // Drop Links: probe out over the edge; where there is no ground within a step, but lower ground not too far down, it is a ledge.
      const runs: { to: number; u0: number; u1: number; drop: number }[] = [];
      for (let u = PROBE_STEP / 2; u < e.length; u += PROBE_STEP) {
        const o = at(e, u);
        const y = surfaceHeight(arena, i, o.x, o.z);
        const probe = { x: o.x + e.n.x * (r + PROBE_OUT), z: o.z + e.n.z * (r + PROBE_OUT) };
        const level = surfacesAt(arena, probe.x, probe.z).some((k) => Math.abs(surfaceHeight(arena, k, probe.x, probe.z) - y) <= stepUp);
        const below = level ? null : groundBelow(arena, probe.x, probe.z, y - stepUp);
        const ok = below && !deadly(arena.walk[below.surface]!) && y - below.y <= maxDrop && !walled(arena, tuning, { x: o.x - e.n.x * 0.05, z: o.z - e.n.z * 0.05 }, probe, y);
        const last = runs[runs.length - 1];
        if (!ok) continue;
        const drop = y - below.y;
        if (last && last.to === below.surface && last.u1 >= u - PROBE_STEP / 2 - 1e-9) {
          last.u1 = Math.min(e.length, u + PROBE_STEP / 2);
          last.drop = Math.max(last.drop, drop);
        } else runs.push({ to: below.surface, u0: Math.max(0, u - PROBE_STEP / 2), u1: Math.min(e.length, u + PROBE_STEP / 2), drop });
      }
      for (const run of runs) {
        const p = portal(e, run.u0, run.u1, tuning);
        if (p) links.push({ kind: 'drop', from: i, to: run.to, ...p, normal: e.n, drop: run.drop });
      }
    }
  }
  if (arena.jumpLinks !== false) links.push(...jumpLinks(arena, tuning, edges, links));
  const out: number[][] = Array.from({ length: count }, () => []);
  links.forEach((l, id) => out[l.from]!.push(id));
  return { links, out };
}

/** `v` turned by `a` radians about the vertical (same sense as facing). */
const turned = (v: Vec2, a: number): Vec2 => ({ x: v.x * DMath.cos(a) + v.z * DMath.sin(a), z: -v.x * DMath.sin(a) + v.z * DMath.cos(a) });

/** One way to Jump from one point: off Walk Surface `from` at `takeoff` (feet at `y`) along `heading`, trying the holds `holds` (indices into JUMP_HOLDS). */
interface Attempt {
  readonly from: number;
  readonly takeoff: Vec2;
  readonly y: number;
  readonly heading: Vec2;
  /** Tells apart the ways tried from one point (a standoff, or a slant): neighbouring takeoffs tried the same way can make one Link. */
  readonly key: number;
  /** The Walk Surface it must land on, or -1 for whichever it may (`eligible`). */
  readonly onto: number;
  readonly holds: readonly number[];
  /** A Jump that must land this high has failed once it comes down below this (`JumpPlan.giveUpBelow`). */
  readonly giveUpBelow: number;
}

/** A Jump found from one point along an edge (`u` along it): the way it was tried, where it lands and how long it holds Jump. */
interface FoundJump extends Attempt {
  readonly u: number;
  readonly to: number;
  readonly hold: number;
  readonly arc: JumpResult;
  /** Whether it passed the error check (else only its own Jump was run: it carries on the run of the takeoff before it). */
  readonly checked: boolean;
}

/**
 * The highest ledge (m) a shortcut jump Link climbs on a shortcuts map: a 2 m Deck, tier edge or rim and a 1 m dais, never a 4 m rim;
 * the plan's JUMP_SHORTCUT_CAP.
 */
export const SHORTCUT_RISE = 2.5;

/**
 * The jump Links: Jumps that land on a Walk Surface the one they leave cannot already get to by walking and dropping,
 * or (a shortcut) that land higher than a step up on one it can, but only by a way at least SHORTCUT_SAVING longer than
 * the Jump (`worth`), found two ways, each from points JUMP_PROBE_STEP apart along an edge:
 *   - onto a target: from STANDOFF_STEP after STANDOFF_STEP out from each of its edges (from MARGIN beyond a Fighter's
 *     radius, to a full Jump's reach), off whatever eligible Walk Surface is there, straight at the edge, with each of
 *     JUMP_HOLDS that could get over it (`ledgeReach`): lids and ledges, wherever they stand;
 *   - off a source: from MARGIN beyond a Fighter's radius inside each of its edges, along the edge's normal and turned
 *     JUMP_SLANT either way, where some eligible Walk Surface no higher than a step lies within a full Jump ahead: gaps,
 *     and the far side of them.
 * On a map that asks for `shortcuts` (`ArenaGeometry.jumpLinks`) only the first search runs, and only its tries onto a Walk Surface
 * walking already reaches and no more than SHORTCUT_RISE above where it takes off: ADR 0013's shortcuts, never a roof, a 4 m rim or anything only a Jump reaches.
 * The first Jump from a point that passes the error check (`jumpHolds`: every variant lands in the walk group it did, none deadly,
 * none dealing more than DROP_DAMAGE_LIMIT) is kept for each Walk Surface it reaches, nearest and shortest hold first.
 * A point next to one already found first tries that one's way and hold, running only its own Jump; neighbouring
 * points found the same way make one Link, whose takeoff is the one nearest the run's middle that passes the error
 * check (the first in a run always has).
 */
function jumpLinks(arena: ArenaGeometry, tuning: TuningData, edges: readonly (readonly Edge[])[], links: readonly NavLink[]): JumpLink[] {
  const js = jumpSearch(arena, tuning, links);
  ontoTargets(js, edges);
  offSources(js, edges);
  return js.out;
}

/** What the jump Link searches share, built once a navmesh: the Jump's reach, the walk groups and what walking reaches, the checks on a Jump, and the Links found. */
interface JumpSearch {
  readonly arena: ArenaGeometry;
  readonly tuning: TuningData;
  readonly stepUp: number;
  /** The furthest (m) a Jump may come down, hurting no more than DROP_DAMAGE_LIMIT. */
  readonly maxDown: number;
  /** A full Jump on the level (the longest hold). */
  readonly full: ReturnType<typeof levelJump>;
  /** A Jump on the level for each of JUMP_HOLDS, followed down to `maxDown` below. */
  readonly levels: readonly ReturnType<typeof levelJump>[];
  /** The highest (m) a Jump may climb: a full Jump's apex and a step. */
  readonly maxUp: number;
  /** How far (m) in from an edge a takeoff stands: a Fighter's radius and MARGIN. */
  readonly inset: number;
  readonly allHolds: readonly number[];
  /** A map that asks for `shortcuts`: only the tries onto a Walk Surface walking already reaches, none onto a roof or off a source. */
  readonly shortcutsOnly: boolean;
  /** Whether a Jump off `from` onto `to` could be a Link: `to` is somewhere else, and neither is deadly. */
  readonly eligible: (from: number, to: number) => boolean;
  /** Whether walking and dropping already get from `from` to `to`, so a Jump there is only a shortcut. */
  readonly reached: (from: number, to: number) => boolean;
  /** Whether a Jump off `from` at `p` onto `to` at `q`, costing at least `jump` (m), saves enough walking to be a Link (always, if walking never gets there). */
  readonly worth: (from: number, p: Vec2, to: number, q: Vec2, jump: number) => boolean;
  /**
   * Whether a Jump `a` comes down somewhere `to` can walk to (its walk group), not deadly and not hurting too much,
   * and (for a shortcut) still saving enough walking from where it lands.
   */
  readonly okOnto: (a: Attempt, to: number) => (r: JumpResult) => boolean;
  /** The Jump an Attempt makes holding Jump `hold` Ticks. */
  readonly planOf: (a: Attempt, hold: number) => JumpPlan;
  /** Where a Fighter can stand on `k` at `p` (on it, clear of higher ground and Walls): its height, else null. */
  readonly standing: (k: number, p: Vec2) => number | null;
  /** On a shortcuts-only map, whether a Jump from `a` to `b` takes off or lands within LAVA_KEEP of lava, or flies over it (never on other maps). */
  readonly nearLava: (a: Vec2, b: Vec2) => boolean;
  /** Whether a Walk Surface overhead at `p` would stop the head of a Fighter Jumping from `y` before its feet got up to `top`. */
  readonly capped: (p: Vec2, y: number, top: number) => boolean;
  /** The Links found so far. */
  readonly out: JumpLink[];
}

/** The searches' shared reach, walk groups and checks (`JumpSearch`). */
function jumpSearch(arena: ArenaGeometry, tuning: TuningData, links: readonly NavLink[]): JumpSearch {
  const { stepUp, safeHeight, damagePerMetre } = tuning.fall;
  const maxDown = safeHeight + DROP_DAMAGE_LIMIT / damagePerMetre;
  const full = levelJump(tuning, JUMP_HOLDS[JUMP_HOLDS.length - 1]!);
  const levels = JUMP_HOLDS.map((h) => levelJump(tuning, h, -(maxDown + full.apex)));
  const maxUp = full.apex + stepUp;
  const inset = tuning.fighter.radius + MARGIN;
  const allHolds = JUMP_HOLDS.map((_, h) => h);
  // Walk groups: Walk Surfaces joined by walking (walk Links, either way).
  const group = arena.walk.map((_, k) => k);
  const root = (k: number): number => (group[k] === k ? k : (group[k] = root(group[k]!)));
  const join = (a: number, b: number) => (group[Math.max(root(a), root(b))] = Math.min(root(a), root(b)));
  for (const l of links) if (l.kind === 'walk') join(l.from, l.to);
  // Which walk groups each Walk Surface already gets to, walking and dropping.
  const next = arena.walk.map(() => new Set<number>());
  for (const l of links) if (l.kind === 'drop') next[root(l.from)]!.add(root(l.to));
  const reaches = arena.walk.map((_, k) => {
    const seen = new Set([root(k)]);
    const todo = [root(k)];
    while (todo.length) for (const c of next[todo.pop()!]!) if (!seen.has(c)) seen.add(c), todo.push(c);
    return seen;
  });
  const eligible = (from: number, to: number) => to >= 0 && to !== from && !deadly(arena.walk[from]!) && !deadly(arena.walk[to]!);
  const reached = (from: number, to: number) => reaches[from]!.has(root(to));
  // Walking and dropping alone, to see what a shortcut saves.
  const walkMesh: NavMesh = { links, out: arena.walk.map((_, k) => links.flatMap((l, id) => (l.from === k ? [id] : []))) };
  /**
   * The path cost (m) of walking and dropping from `p` on `from` to `q` on `to` (Infinity if there is no way): the length
   * of the string pulled through its portals, plus its drops' fall damage as `findPath` counts it.
   */
  const walkCost = (from: number, p: Vec2, to: number, q: Vec2) => {
    const way = cheapest(tuning, walkMesh, from, p, to, q, () => true);
    if (!way) return Infinity;
    let cost = way.path.reduce((c, id) => c + Math.max(0, links[id]!.drop - safeHeight) * damagePerMetre * DAMAGE_COST, 0);
    let last = p;
    for (const c of pull(tuning, walkMesh, way.path, p, q)) (cost += dist(last, c)), (last = c);
    return cost;
  };
  const worth = (from: number, p: Vec2, to: number, q: Vec2, jump: number) => !reached(from, to) || walkCost(from, p, to, q) >= jump + SHORTCUT_SAVING;
  const shortcutsOnly = arena.jumpLinks === 'shortcuts';
  // A shortcut walking also makes is never worth a Jump beside or over lava (the Delver's LAVA_KEEP: a drawn room's 2 m path over lava, say).
  const lavas = shortcutsOnly ? arena.walk.filter((s) => s.lava).map((s) => s.points.map((q) => ({ x: q.x, z: q.z }))) : [];
  const nearLava = (a: Vec2, b: Vec2) => lavas.some((poly) => near(poly, a, LAVA_KEEP) || near(poly, b, LAVA_KEEP) || poly.some((q, i) => segmentsCross(a, b, q, poly[(i + 1) % poly.length]!)));
  const okOnto = (a: Attempt, to: number) => (r: JumpResult) =>
    r.surface >= 0 && root(r.surface) === root(to) && !r.deadly && r.damage <= DROP_DAMAGE_LIMIT && !nearLava(a.takeoff, r.lands!) && worth(a.from, a.takeoff, r.surface, r.lands!, jumpTravel(tuning, r.ticks));
  const planOf = (a: Attempt, hold: number) => ({ at: a.takeoff, y: a.y, heading: a.heading, holdTicks: hold, giveUpBelow: a.giveUpBelow });
  const standing = (k: number, p: Vec2): number | null => {
    const y = surfaceHeight(arena, k, p.x, p.z);
    if (groundBelow(arena, p.x, p.z, y + stepUp)?.surface !== k || blockedAt(arena, p.x, p.z, y, tuning)) return null;
    const pushed = pushOutOfWalls(p, y, arena, tuning);
    return pushed.x === p.x && pushed.z === p.z ? y : null;
  };
  const capped = (p: Vec2, y: number, top: number) =>
    surfacesAt(arena, p.x, p.z).some((k) => {
      const h = surfaceHeight(arena, k, p.x, p.z);
      return h > y + stepUp && h - tuning.fighter.height < top;
    });
  return { arena, tuning, stepUp, maxDown, full, levels, maxUp, inset, allHolds, shortcutsOnly, eligible, reached, worth, nearLava, okOnto, planOf, standing, capped, out: [] };
}

/** Search one edge (of `length`), trying `attempts(u)` at each point along it, and add its Links. */
function searchEdge(js: JumpSearch, length: number, attempts: (u: number) => readonly Attempt[]): void {
  const { arena, tuning, eligible, reached, okOnto, planOf, out } = js;
  const found: FoundJump[] = [];
  let before: FoundJump[] = [];
  for (let u = Math.min(JUMP_PROBE_STEP, length) / 2; u < length; u += JUMP_PROBE_STEP) {
    const tries = attempts(u);
    const done = new Set<number>();
    const pair = (from: number, to: number) => from * arena.walk.length + to;
    const here: FoundJump[] = [];
    // The way the point before found, first.
    for (const f of before) {
      const a = tries.find((t) => t.from === f.from && t.key === f.key);
      if (!a || done.has(pair(f.from, f.to))) continue;
      const arc = jumpArc(arena, tuning, planOf(a, f.hold));
      if (!okOnto(a, f.to)(arc)) continue;
      done.add(pair(f.from, f.to));
      here.push({ ...a, u, to: f.to, hold: f.hold, arc, checked: false });
    }
    for (const a of tries) {
      for (const h of a.holds) {
        if (a.onto >= 0 && done.has(pair(a.from, a.onto))) break;
        const plan = planOf(a, JUMP_HOLDS[h]!);
        const arc = jumpArc(arena, tuning, plan);
        const to = arc.surface;
        if ((a.onto >= 0 ? to !== a.onto : reached(a.from, to)) || !eligible(a.from, to) || done.has(pair(a.from, to))) continue;
        if (!okOnto(a, to)(arc) || !jumpHolds(arena, tuning, plan, okOnto(a, to))) continue;
        done.add(pair(a.from, to));
        here.push({ ...a, u, to, hold: plan.holdTicks, arc, checked: true });
      }
    }
    found.push(...here);
    before = here;
  }
  // Runs of neighbouring points found the same way, in the order they start along the edge.
  const runs: FoundJump[][] = [];
  for (const f of found) {
    const run = runs.find((r) => {
      const last = r[r.length - 1]!;
      return last.from === f.from && last.to === f.to && last.key === f.key && last.hold === f.hold && Math.abs(f.u - last.u - JUMP_PROBE_STEP) < 1e-9;
    });
    if (run) run.push(f);
    else runs.push([f]);
  }
  for (const run of runs) {
    const middle = (run.length - 1) / 2;
    const order = run.map((_, k) => k).sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle) || a - b);
    const pick = order.map((k) => run[k]!).find((f) => f.checked || jumpHolds(arena, tuning, planOf(f, f.hold), okOnto(f, f.to)))!;
    const a = run[0]!.takeoff;
    const b = run[run.length - 1]!.takeoff;
    const { heading } = pick;
    // Walking along the heading, the left-hand side is the heading turned anticlockwise: (-h.z, h.x).
    const leftOfB = (b.x - a.x) * -heading.z + (b.z - a.z) * heading.x > 0;
    const lands = pick.arc.lands!;
    out.push({
      kind: 'jump',
      from: pick.from,
      to: pick.to,
      left: leftOfB ? b : a,
      right: leftOfB ? a : b,
      normal: heading,
      drop: 0,
      takeoff: pick.takeoff,
      heading,
      holdTicks: pick.hold,
      airTicks: pick.arc.ticks,
      lands: { x: lands.x, z: lands.z, y: lands.y },
      damage: pick.arc.damage,
      shortcut: reached(pick.from, pick.to),
    });
  }
}

/** Onto each target, straight at its edges from further and further out. */
function ontoTargets(js: JumpSearch, edges: readonly (readonly Edge[])[]): void {
  const { arena, tuning, stepUp, maxDown, full, levels, maxUp, inset, allHolds, shortcutsOnly, eligible, reached, worth, standing, capped } = js;
  arena.walk.forEach((surface, j) => {
    // A roof is reached by no walk, so on a shortcuts-only map it is no shortcut's target: its tries would all be dropped.
    if (deadly(surface) || (shortcutsOnly && surface.roof)) return;
    for (const e of edges[j]!) {
      const heading = { x: -e.n.x, z: -e.n.z };
      searchEdge(js, e.length, (u) => {
        const o = at(e, u);
        const top = surfaceHeight(arena, j, o.x, o.z);
        const inside = { x: o.x - e.n.x * 0.05, z: o.z - e.n.z * 0.05 };
        const tries: Attempt[] = [];
        let key = 0;
        for (let standoff = inset; standoff <= full.distance; standoff += STANDOFF_STEP, key++) {
          const takeoff = { x: o.x + e.n.x * standoff, z: o.z + e.n.z * standoff };
          for (const k of surfacesAt(arena, takeoff.x, takeoff.z)) {
            if (!eligible(k, j)) continue;
            const rise = top - surfaceHeight(arena, k, takeoff.x, takeoff.z);
            const shortcut = reached(k, j);
            if (shortcutsOnly && (!shortcut || rise > SHORTCUT_RISE)) continue;
            if (rise > maxUp || rise < (shortcut ? stepUp : -maxDown)) continue;
            const reach = allHolds.filter((h) => ledgeReach(levels[h]!, rise, tuning) >= standoff);
            // A shortcut tries only the shortest hold that could get there: walking still does if it fails.
            const holds = shortcut ? reach.slice(0, 1) : reach;
            if (!holds.length) continue;
            const y = standing(k, takeoff);
            // A shortcut is not looked for over a railed edge, or from under a floor that stops the Jump: most fail, and walking gets there anyway.
            if (y === null || (shortcut && (capped(takeoff, y, top) || walled(arena, tuning, takeoff, inside, top)))) continue;
            if (shortcut) {
              const back = groundBelow(arena, takeoff.x - heading.x * JUMP_RUNUP, takeoff.z - heading.z * JUMP_RUNUP, y + stepUp);
              if (!back || (back.surface !== k && Math.abs(back.y - y) > 1e-6)) continue;
            }
            if (worth(k, takeoff, j, o, standoff + JUMP_COST)) tries.push({ from: k, takeoff, y, heading, key, onto: j, holds, giveUpBelow: top - stepUp - 0.05 });
          }
        }
        return tries;
      });
    }
  });
}

/** Off each source, out over its edges (not on a shortcuts-only map: gaps and the far side of them are no shortcut). */
function offSources(js: JumpSearch, edges: readonly (readonly Edge[])[]): void {
  const { arena, stepUp, maxDown, full, inset, allHolds, shortcutsOnly, eligible, reached, standing } = js;
  arena.walk.forEach((surface, k) => {
    if (shortcutsOnly || deadly(surface)) return;
    for (const e of edges[k]!) {
      searchEdge(js, e.length, (u) => {
        const o = at(e, u);
        const takeoff = { x: o.x - e.n.x * inset, z: o.z - e.n.z * inset };
        const y = standing(k, takeoff);
        if (y === null) return [];
        const tries: Attempt[] = [];
        [0, JUMP_SLANT, -JUMP_SLANT].forEach((angle, key) => {
          const heading = angle === 0 ? e.n : turned(e.n, angle);
          // Only where some eligible Walk Surface walking does not get to, no higher than a step, lies within a full Jump ahead (higher ones are found onto them).
          let lowest = Infinity;
          for (let d = PROBE_STEP; d <= full.distance + inset; d += PROBE_STEP) {
            const p = { x: takeoff.x + heading.x * d, z: takeoff.z + heading.z * d };
            for (const t of surfacesAt(arena, p.x, p.z)) {
              const h = surfaceHeight(arena, t, p.x, p.z);
              if (eligible(k, t) && !reached(k, t) && h <= y + stepUp && h >= y - maxDown) lowest = Math.min(lowest, h);
            }
          }
          if (lowest < Infinity) tries.push({ from: k, takeoff, y, heading, key, onto: -1, holds: allHolds, giveUpBelow: lowest - stepUp - 0.05 });
        });
        return tries;
      });
    }
  });
}

/** A point on the Arena: where on the ground plane, and the height of the feet. */
export interface NavPoint {
  readonly x: number;
  readonly z: number;
  readonly y: number;
}

/** The Walk Surface a body standing at `p` is on (index into `arena.walk`), or -1 if none. */
export function navPolygon(arena: ArenaGeometry, tuning: TuningData, p: NavPoint): number {
  return groundBelow(arena, p.x, p.z, p.y + tuning.fall.stepUp)?.surface ?? -1;
}

const mid = (l: NavLink): Vec2 => ({ x: (l.left.x + l.right.x) / 2, z: (l.left.z + l.right.z) / 2 });
const dist = (a: Vec2, b: Vec2) => DMath.hypot(a.x - b.x, a.z - b.z);

/** Which Links a path may take. */
export interface PathOptions {
  /** Whether it may take jump Links at all (default true). */
  readonly jumps?: boolean;
  /** The longest hold (Ticks) of a jump Link it may take (default: any), but for shortcuts, which it may take held any length. */
  readonly maxJumpHold?: number;
  /** Link ids it must not take. */
  readonly exclude?: readonly number[];
}

/**
 * The Links (ids) to walk through from `from` to `to`, cheapest first by distance between portal
 * midpoints plus the fall damage of drops, and for a jump Link the walk to its takeoff, its flight
 * (as far as it walks in that time) and JUMP_COST; [] when both are on the same Walk Surface, null when
 * there is no way (or either is off the Walk Surfaces). Deterministic: ties go to the lower id.
 */
export function findPath(arena: ArenaGeometry, tuning: TuningData, from: NavPoint, to: NavPoint, options: PathOptions = {}): number[] | null {
  const { jumps = true, maxJumpHold = Infinity, exclude = [] } = options;
  const start = navPolygon(arena, tuning, from);
  const goal = navPolygon(arena, tuning, to);
  if (start < 0 || goal < 0) return null;
  const takes = (l: NavLink, id: number) => !exclude.includes(id) && (l.kind !== 'jump' || (jumps && (l.shortcut || l.holdTicks <= maxJumpHold)));
  return cheapest(tuning, navMesh(arena, tuning), start, from, goal, to, takes)?.path ?? null;
}

/**
 * A* over the Links of `mesh` that `takes` lets through, from polygon `start` at `from` to polygon `goal` at `to`: the
 * Links (ids) and the cost (as `findPath` counts it, plus the walk from the last one to `to`); null when there is no way.
 */
function cheapest(
  tuning: TuningData,
  mesh: NavMesh,
  start: number,
  from: Vec2,
  goal: number,
  to: Vec2,
  takes: (l: NavLink, id: number) => boolean,
): { path: number[]; cost: number } | null {
  if (start === goal) return { path: [], cost: dist(from, to) };
  const { safeHeight, damagePerMetre } = tuning.fall;
  const count = mesh.out.length;
  const g = new Float64Array(count).fill(Infinity);
  const entry: Vec2[] = new Array<Vec2>(count);
  const via = new Int32Array(count).fill(-1);
  const closed = new Uint8Array(count);
  g[start] = 0;
  entry[start] = from;
  for (;;) {
    // The open polygon with the lowest estimate (ties: lowest index).
    let best = -1;
    let bestF = Infinity;
    for (let k = 0; k < count; k++) {
      if (closed[k] || g[k] === Infinity) continue;
      const f = g[k]! + dist(entry[k]!, to);
      if (f < bestF) {
        bestF = f;
        best = k;
      }
    }
    if (best < 0) return null;
    if (best === goal) break;
    closed[best] = 1;
    for (const id of mesh.out[best]!) {
      const l = mesh.links[id]!;
      if (closed[l.to] || !takes(l, id)) continue;
      const m = l.kind === 'jump' ? l.lands : mid(l);
      const damage = l.kind === 'jump' ? l.damage : Math.max(0, l.drop - safeHeight) * damagePerMetre;
      const travel = l.kind === 'jump' ? dist(entry[best]!, l.takeoff) + jumpTravel(tuning, l.airTicks) : dist(entry[best]!, m);
      const cost = g[best]! + travel + damage * DAMAGE_COST;
      if (cost < g[l.to]!) {
        g[l.to] = cost;
        entry[l.to] = m;
        via[l.to] = id;
      }
    }
  }
  const path: number[] = [];
  for (let k = goal; k !== start; k = mesh.links[via[k]!]!.from) path.push(via[k]!);
  return { path: path.reverse(), cost: g[goal]! + dist(entry[goal]!, to) };
}

/** The path cost (m) of a Jump's flight of `airTicks` (as far as a Fighter walks in that time) and JUMP_COST. */
const jumpTravel = (tuning: TuningData, airTicks: number) => airTicks * TICK_SECONDS * tuning.fighter.walkSpeed + JUMP_COST;

/** z-component of (a - o) × (b - o), seen from above with (x, z) as (x, y): > 0 when b lies anticlockwise of a around o. */
const cross = (o: Vec2, a: Vec2, b: Vec2) => (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);
const same = (a: Vec2, b: Vec2) => a.x === b.x && a.z === b.z;

/** The string-pulled path from `from` through the portals of `path` (Link ids) to `to`: its corners, `to` last. */
export function corners(arena: ArenaGeometry, tuning: TuningData, path: readonly number[], from: Vec2, to: Vec2): Vec2[] {
  return pull(tuning, navMesh(arena, tuning), path, from, to);
}

/** `corners`, through the Links of `mesh`. */
function pull(tuning: TuningData, mesh: NavMesh, path: readonly number[], from: Vec2, to: Vec2): Vec2[] {
  const d = tuning.fighter.radius + CROSSING;
  const shift = (l: NavLink, k: number) => ({
    left: { x: l.left.x + l.normal.x * k, z: l.left.z + l.normal.z * k },
    right: { x: l.right.x + l.normal.x * k, z: l.right.z + l.normal.z * k },
  });
  // Behind the first portal's near line already (it starts close to the edge): that line is behind it.
  const behind = (l: NavLink) => ((from.x - l.left.x) * l.normal.x + (from.z - l.left.z) * l.normal.z > -d ? [] : [shift(l, -d)]);
  const portals = [
    ...path.flatMap((id, k) => {
      const l = mesh.links[id]!;
      return [...(k === 0 ? behind(l) : [shift(l, -d)]), l, shift(l, d)];
    }),
    { left: to, right: to },
  ];
  const out: Vec2[] = [];
  let apex = from;
  let left = from;
  let right = from;
  let li = 0;
  let ri = 0;
  for (let k = 0; k < portals.length; k++) {
    const { left: L, right: R } = portals[k]!;
    // A portal behind the funnel (the path turns back on itself past the last one, as off a Deck's end onto the floor beside the Deck): the tests below, which tell a side by less than
    // half a turn, would leave it out or turn at the wrong side. Turn at the side with the shorter way round to it.
    if (!same(apex, left) && !same(apex, right)) {
      const pastLeft = (p: Vec2) => cross(apex, left, p) > 0;
      const pastRight = (p: Vec2) => cross(apex, right, p) < 0;
      const outside = (pastLeft(L) || pastRight(L)) && (pastLeft(R) || pastRight(R));
      const oneSide = (pastLeft(L) && pastLeft(R) && !pastRight(L) && !pastRight(R)) || (pastRight(L) && pastRight(R) && !pastLeft(L) && !pastLeft(R));
      // It holds the whole funnel between its ends: ahead, and too wide to tighten anything.
      const across = cross(apex, R, L) > 0 && cross(apex, R, right) >= 0 && cross(apex, right, L) >= 0;
      if (outside && !oneSide && !across) {
        const m = { x: (L.x + R.x) / 2, z: (L.z + R.z) / 2 };
        const round = (side: Vec2) => dist(apex, side) + dist(side, m);
        const atRight = round(right) <= round(left);
        const corner = atRight ? right : left;
        out.push(corner);
        apex = left = right = corner;
        k = li = ri = atRight ? ri : li;
        continue;
      }
    }
    // Tighten the right side: R must not swing past the left.
    if (cross(apex, right, R) >= 0) {
      if (same(apex, right) || cross(apex, left, R) < 0) {
        right = R;
        ri = k;
      } else {
        out.push(left);
        apex = right = left;
        ri = li;
        k = li;
        continue;
      }
    }
    if (cross(apex, left, L) <= 0) {
      if (same(apex, left) || cross(apex, right, L) > 0) {
        left = L;
        li = k;
      } else {
        out.push(right);
        apex = left = right;
        li = ri;
        k = ri;
        continue;
      }
    }
  }
  if (!out.length || !same(out[out.length - 1]!, to)) out.push(to);
  return out;
}

/** The next point to walk to from `from` along `path` (Link ids) towards `to`: the first corner not yet reached. */
export function steer(arena: ArenaGeometry, tuning: TuningData, path: readonly number[], from: Vec2, to: Vec2): Vec2 {
  const cs = corners(arena, tuning, path, from, to);
  return cs.find((c) => dist(c, from) > REACHED) ?? to;
}

/** How far (m) beyond a body's radius a way round a Wall passes its corners. */
const ROUND_CLEAR = 0.1;
/** The most Walls one way round is looked for past (a table, a block or two): beyond that, straight on. */
const ROUND_WALLS = 24;
/** The ground along a leg is looked at this often (m). */
const ROUND_STEP = 0.25;

/** How far `p` is from the segment `a`-`b`. */
const toSegment = (p: Vec2, a: Vec2, b: Vec2): number => {
  const [dx, dz] = [b.x - a.x, b.z - a.z];
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  return DMath.hypot(p.x - a.x - t * dx, p.z - a.z - t * dz);
};

/** How far along `a`-`b` (0 to 1) the line `c`-`d` crosses it; 1 where the two run side by side. */
const crossingAt = (a: Vec2, b: Vec2, c: Vec2, d: Vec2): number => {
  const [ex, ez] = [d.x - c.x, d.z - c.z];
  const denom = (b.x - a.x) * ez - (b.z - a.z) * ex;
  return Math.abs(denom) < 1e-12 ? 1 : Math.max(0, Math.min(1, ((c.x - a.x) * ez - (c.z - a.z) * ex) / denom));
};

/**
 * Where to walk from `from` (feet at `y`) to get to `to` past the Walls standing on the ground between: `to` itself when nothing is in the way, else
 * the first corner of the shortest way round. The navmesh does not know of them: it links Walk Surfaces, and a Wall inside one (a drawn room's
 * waist-high table) is no edge of it, so a route's leg goes straight through (`steer`) and a body walking square into it stands there for good.
 *
 * A Wall is in the way of the body's own leg only when its centre would cross it: one that only clips a Wall's end slides past on that side, as the
 * Tick pushes it. And it is judged at the height the body has come to by then: a Ramp's skirt and its top edge stand over its foot, and stop no one walking up it.
 * Only Walls on the Walk Surface it stands on count: the route sees to the rest. It looks past the Walls it meets only, corner to corner over level safe ground. `to` too when it finds no way. Pure; ties go to the first found.
 */
export function roundWalls(arena: ArenaGeometry, tuning: TuningData, from: Vec2, y: number, to: Vec2): Vec2 {
  const { radius, height } = tuning.fighter;
  const { stepUp } = tuning.fall;
  const stands = (w: ArenaGeometry['walls'][number], h: number) => w.bottom < h + height && w.top > h + stepUp;
  /** The height of the ground a body with its feet at `h` at `a` has come to `t` (0 to 1) of the way to `b`, and whether all of it was level safe ground. */
  const follow = (a: Vec2, h: number, b: Vec2, t: number): { h: number; safe: boolean } => {
    const n = Math.max(1, Math.ceil((dist(a, b) * t) / ROUND_STEP));
    let safe = true;
    for (let k = 1; k <= n; k++) {
      const s = (t * k) / n;
      const p = { x: a.x + (b.x - a.x) * s, z: a.z + (b.z - a.z) * s };
      const g = groundBelow(arena, p.x, p.z, h + stepUp);
      if (!g || h - g.y > stepUp || deadly(arena.walk[g.surface]!) || blockedAt(arena, p.x, p.z, g.y, tuning)) safe = false;
      if (g) h = g.y;
    }
    return { h, safe };
  };
  /** The first Wall in the way of a body walking a → b, its feet at `h` at a: one it crosses, or with `keep`, one it does not start or end beside but passes nearer than this. */
  const meets = (a: Vec2, h: number, b: Vec2, keep: number): number =>
    arena.walls.findIndex((w) => {
      if (Math.max(a.x, b.x) + keep < Math.min(w.a.x, w.b.x) || Math.min(a.x, b.x) - keep > Math.max(w.a.x, w.b.x)) return false;
      if (Math.max(a.z, b.z) + keep < Math.min(w.a.z, w.b.z) || Math.min(a.z, b.z) - keep > Math.max(w.a.z, w.b.z)) return false;
      if (segmentsCross(a, b, w.a, w.b)) return stands(w, follow(a, h, b, crossingAt(a, b, w.a, w.b)).h);
      if (keep === 0) return false;
      const end = toSegment(w.a, a, b) <= toSegment(w.b, a, b) ? w.a : w.b;
      if (toSegment(end, a, b) >= Math.min(keep, toSegment(a, w.a, w.b), toSegment(b, w.a, w.b))) return false;
      const along = ((end.x - a.x) * (b.x - a.x) + (end.z - a.z) * (b.z - a.z)) / (dist(a, b) ** 2 || 1);
      return stands(w, follow(a, h, b, Math.max(0, Math.min(1, along))).h);
    });
  if (meets(from, y, to, 0) < 0) return to;
  // Only the leg over the Walk Surface it stands on: the next one's Walls are looked at from there, and `to` may lie past a jump Link or a drop, on another floor.
  const on = groundBelow(arena, from.x, from.z, y + stepUp)?.surface;
  if (on === undefined) return to;
  const steps = Math.max(1, Math.ceil(dist(from, to) / ROUND_STEP));
  let goal = from;
  for (let k = 1, h = y; k <= steps; k++) {
    const p = k === steps ? to : { x: from.x + ((to.x - from.x) * k) / steps, z: from.z + ((to.z - from.z) * k) / steps };
    const g = groundBelow(arena, p.x, p.z, h + stepUp);
    if (g?.surface !== on) break;
    h = g.y;
    goal = p;
  }
  const first = meets(from, y, goal, 0);
  if (first < 0) return to;

  const out = radius + ROUND_CLEAR;
  const met = [first];
  for (let k = 0; k < met.length && met.length <= ROUND_WALLS; ) {
    // Corners round the ends of every Wall met so far; a way that meets another Wall adds it, and is looked for again.
    k = met.length;
    const nodes: Vec2[] = [from, goal];
    for (const i of met) {
      const w = arena.walls[i]!;
      const length = dist(w.a, w.b) || 1;
      const d = { x: ((w.b.x - w.a.x) / length) * out, z: ((w.b.z - w.a.z) / length) * out };
      for (const [end, s] of [[w.a, -1], [w.b, 1]] as const) for (const side of [-1, 1]) nodes.push({ x: end.x + s * d.x - side * d.z, z: end.z + s * d.z + side * d.x });
    }
    const cost = nodes.map((_, n) => (n === 0 ? 0 : Infinity));
    const feet = nodes.map(() => y);
    const prev = nodes.map(() => -1);
    const done = nodes.map(() => false);
    for (;;) {
      let at = -1;
      for (let n = 0; n < nodes.length; n++) if (!done[n] && cost[n]! < Infinity && (at < 0 || cost[n]! < cost[at]!)) at = n;
      if (at < 0) break;
      if (at === 1) {
        while (prev[at] !== 0) at = prev[at]!;
        return nodes[at]!;
      }
      done[at] = true;
      const a = nodes[at]!;
      for (let n = 1; n < nodes.length; n++) {
        const b = nodes[n]!;
        const c = cost[at]! + dist(a, b);
        if (done[n] || c >= cost[n]!) continue;
        const wall = meets(a, feet[at]!, b, at === 0 ? 0 : radius);
        if (wall >= 0) {
          if (!met.includes(wall)) met.push(wall);
          continue;
        }
        const way = follow(a, feet[at]!, b, 1);
        if (!way.safe || (n !== 1 && arena.walls.some((w) => stands(w, way.h) && toSegment(b, w.a, w.b) < radius))) continue;
        cost[n] = c;
        feet[n] = way.h;
        prev[n] = at;
      }
    }
  }
  return to;
}
