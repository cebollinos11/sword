/**
 * The Delver Floor judge (docs/plans/delver.md, Stage 1): the rules a planned and built Floor must keep before a Run is dealt it.
 * Each failure is one line, prefixed by its rule's name and naming the Hall, Passage or marker, so a reroll's reasons read as the
 * plan's tests do. The rules, in order:
 *
 *  1. `rooms`: the plan has the Halls wanted, one Entrance, one Stairs (a Boss Floor: one Boss Hall, the Stairs Hall, and no Stairs kind), Rests within range and a Fight (checkable without a build).
 *     With great halls wanted: as many great halls as `great.count` allows, and a Boss Floor's Boss Hall is one.
 *     And `levels`: at least `levels.min` distinct Hall levels (also plan-only).
 *     And `deadEnds` (plan-only; docs/plans/delver.md, "Dead ends"): every dead end (a Hall with one Passage) but the Entrance holds something: it is not Empty, or it
 *     holds a cache; and every cache stands in a dead end.
 *     And `layout` (plan-only): seen from above, no two Halls share interior, no Passage's piece shares interior with another Passage's piece or with any Hall
 *     (its own end Halls, and its own other pieces, it may only touch), and every Hall and piece is inside the field (when the field's size is known).
 *     And `shapes` (plan-only, after `layout`): each Hall's rects and solids tile its rect; its centre is on its floor; every solid and pillar Wall is on an odd metre
 *     (off the fields' dots); every pillar stands on its Hall's floor; every marker keeps 1 m from its Hall's solids and pillars; and each Passage's doorway into a Hall is clear of them.
 *     A free Hall (free Brushes, Stage 11a: one with an `outline`) is judged by its outline here and in `layout`, `features`, `lava` and `markers`: convex, on the vertex step, its rect
 *     its bounds, an edge on each side of it holding every doorway there and `DOOR_SIDE` each side, no slanted Wall near a dot, its centre `LAVA_CENTRE` inside it, no solid, gallery,
 *     split, pit, set piece or drawn room, and everything it does hold (pillars, cover, a dais, lava) in it by its box and `OUTLINE_KEEP` from each slanted Wall; every marker 1 m in.
 *     A cavern's outline (Stage 11c) is concave: at most `HALL_SIDES` corners, not crossing itself, its pieces (`outlinePieces`, one Enclosure each) convex and tiling it, no seam between them within `SEAM_KEEP` of what it holds, and its flat
 *     centred on the doorway of a Passage that slopes down from it.
 *     And `features` (plan-only, after `shapes`): any feature stands on a rect Hall (a dais: or a free one) with no gallery, solid or pillar;
 *     a split's tiers tile its rect along its axis (one main tier at the Hall's level holding the centre, each other a level under it (a deep split's two, with a landing on its stairs), at least `TIER_MIN` deep, each cut at least `SPLIT_CUT`
 *     from the centre); a pit's floor is the rect less `PIT_RIM` and its rims tile the rest (depth 2 or 4, rim at `y + depth`); a dais lies against a wall no Passage leaves by; every tier, rim,
 *     pit, dais and step edge is on an odd metre; each step lies in its Hall, between its two floors, at most `MAX_SLOPE`; each Passage's door height at a Hall is the height of that Hall's floor at
 *     that side (a gallery wall's Deck, a split's tier there, a pit's rim, else the Hall's); each doorway's lane is clear of every step and dais; and every marker keeps 1 m from every step and
 *     stands 1 m inside the floor part at its height.
 *     And `prisoners` (plan-only, last; docs/plans/prisoner.md): at most one Prisoner Hall, none on the first Floor or a Boss Floor, off the main path, a plain rect Hall whose one
 *     solid is its cage, standing against a wall no Passage leaves by, its exit at least 1 m in front of it and its exit and post on the Hall's floor.
 *  2. `compile`: the Map Source did not compile, `walkCheck` included (the other rules are then skipped; a plan rule 1 refused is not built).
 *  3. `halls`: the field from the Entrance's centre reaches every Hall's centre.
 *     And `angled` (plan-only; free Brushes, Stage 12): what an angled Passage keeps (`judgeAngled`).
 *  4. `passages`, both ways and along every leg of the Passage itself: the checkpoints are the point 1 m inside the first piece, each corner's
 *     centre, and the point 1 m inside the last piece (each on the Walk Surface at its own height); between each two the field is at most `follow` times the leg's length,
 *     and so is the reverse (a sloped leg is climbed and walked down). A straight Passage is one leg.
 *  5. `markers`: each marker stands in its Hall, on a Walk Surface at its own height (a Hall's floor or a Deck), off any hazard and no roof, and is reached from the Entrance.
 *  6. `sight`: no Warband post, patrol point or Boss post is in sight of an Entrance spawn (each at its own height). With `patrolsInLine` a patrol
 *     point is not judged (a patrol may walk through the Halls in line with the Entrance, so it may be seen from a spawn); posts and the Boss post still are.
 *  7. `galleries`: each gallery's Deck centre is a Walk Surface at the Deck's height that is no roof, reached from the Entrance, and its Hall's centre is reached from it.
 *
 *  8. `tiers` (after `galleries`): for each Hall with a feature, each floor part's centre (each tier; a pit's floor and its first rim; a dais's top) is a Walk Surface at its
 *     height that is no roof, reached from the Entrance, and from which the Hall's centre is reached; and a pit's first rim is reached from its floor (the pit is left by walking).
 *     `galleries` also checks each wrap Deck's centre as it does the first Deck's.
 *
 *  9. `lava` (plan-only, after `features`): lava only on a Fight, Empty, Boss or Stairs Hall that is a rect (or a free Hall) with no gallery, feature, solid or pillar; each lava rect inside its
 *     Hall's rect, at least `LAVA_MIN` across, sharing no interior with another, on odd metres, at the Hall's y less `lavaDepth`, and out of the centre square +- `centreDry` (`edges.ts`; a Lava Bridge's island and a drawn room's `island` instead, 2026-12-07); every
 *     marker in the Hall (the Stairs zone as a rect) at least `LAVA_KEEP` from every rect (squared distance, no square root); every held slot's lane `LAVA_LANE` from every rect, but a
 *     river's lanes on its bank wall, whose doorway +- 0.5 m lies inside one bridge; by kind, a river's rects, bridges and wall-end floor gaps tile one band from wall to wall (lava and
 *     bridge alternating, each bridge at least `BRIDGE_MIN`, the band beyond the centre square and its bank at least `RIVER_BANK`), a pit is one rect with its bands `LAVA_BAND` (its
 *     centre side `2 * centreDry`) and the Hall's centre in that band's middle, each trough lies against one of its (one or two, opposite) walls; and every Warband home (a post and the
 *     Boss post) but on an island keeps a full column Squad's reach (its widest place from the post, no trigonometry) and 1 m from every rect (only when the Battle Tuning is given).
 * 10. `lavaWalk` (after `tiers`): at each lava rect's centre the ground under the Hall's floor is lava `lavaDepth` down (the Hole and the Hazard compiled), and the field to the
 *     Hall's centre reads at the point 1 m inside each doorway and, on a river, at each bridge's centre.
 * 11. `setPieces` (plan-only, after `lava`): an Uphill or a Spiral on no great hall, and on the Entrance or the Treasure Hall only when no other leaf (or Hall off the main path)
 *     could take it; an Uphill's doors on its end walls only, its landings `UPHILL_FOOT` and `UPHILL_TOP` deep against them, its one Ramp from the low landing up to the high one no
 *     steeper than `MAX_SLOPE` and the full width, the three filling its rect, its centre in the high landing's middle; a Spiral's five Ramps and five landings chained up from the
 *     well (each Ramp `LEDGE_WIDE` wide along a wall, open on its inner side, no steeper than `MAX_SLOPE`; each landing a half level over the last), each door off the well on its landing's
 *     span, and no marker within 2 m of the ledge; a Lava Bridge's Hall at least `CROSS_HALF` a half, its island (`plaza`) holding the centre square +- `ISLAND_HALF` (`ISLAND_STAIRS_HALF` in the
 *     Stairs or Entrance Hall), each arm from a wall to the island exactly `ARM_WIDE` wide inside its apron (`APRON_DEEP` deep against the wall), and each held doorway +- 0.5 m on an apron. Every edge on an odd metre. (The `lava` rule still runs on a Lava Bridge: its rects, markers and Warband homes.)
 * 12. `setPieceWalk` (after `lavaWalk`): the field to a set-piece Hall's centre reads 1 m inside each doorway, at each Spiral landing's and Uphill landing's centre (and, by
 *     `lavaWalk`, on each arm); no Wall along a Spiral Ramp's open edge rises more than a step over it; each Lava Bridge arm is floor with lava beside it.
 *
 * 13. `drawnRooms` (plan-only, after `setPieces`): a drawn room's Hall is its frame's size, on no great hall, its Walls on odd metres, shifted at most 1 m off its lattice
 *     point, its centre the room's centre point; every Passage leaves it by a wall its room holds a doorway on, at that doorway's height, on the doorway's line (the wall's centre less
 *     the shift); every Brush inside the Hall and named for it. (The `lava` rule runs on its pools: their markers, lanes and Warband homes; the `setPieces` rule keeps it off the Entrance and
 *     the Treasure while another Hall could take them.)
 * 14. `roomWalk` (after `setPieceWalk`): the field to a drawn room's Hall's centre reads 1 m inside each held doorway, at its door's height.
 *
 * Pure: no clock, so a verdict never hangs on a machine's speed.
 */
import * as DMath from '../../detMath';
import { MapCompileError } from '../../map/compile';
import type { DelverDoorTuning, DelverFloorTuning } from '../../tuning/delver';
import { floorDoors } from './doors';
import { mirrorWanted } from './plan';
import { deadly, groundBelow, surfaceHeight } from '../ground';
import type { BattleTuning, TuningData } from '../../tuning';
import { floorNear } from '../levels';
import { groundOf } from '../battlefield';
import { cellAt, distanceTo, inSight, nodeIn, type DestinationFields } from '../destinations';
import { buildFloor, type BuiltFloor } from './build';
import { APRON_DEEP, ARM_WIDE, CROSS_HALF, FREE_HALL_SHAPES, hallBase, ISLAND_HALF, ISLAND_STAIRS_HALF, LEDGE_WIDE, spiralOrder, UPHILL_FOOT, UPHILL_TOP } from './plan';
import { centreDry, lavaDepth } from './edges';
import { ANGLED_HALF, DIAG_SIDE, PASSAGE_CLEAR, BRIDGE_MIN, CENTRE_CLEAR, DIAGONAL_PATH, DAIS_RISE, DOOR_SIDE, DOOR_LANE, HALL_SIDES, LAVA_BAND, LAVA_CENTRE, LAVA_KEEP, LAVA_LANE, LAVA_MIN, LEVEL_RISE, MAX_SLOPE, OUTLINE_KEEP, PIT_RIM, pitInset, RIVER_BANK, SEAM_KEEP, SPLIT_CUT, TIER_MIN, type DelverCover, type DelverHall, type DelverPassage, type FloorPlan, type PassagePiece, type PostGround } from './plan';
import { apartBy, anticlockwise, flatOf, insetBy, isConvex, keepsOff, offSeams, outlinePieces, polygonsApart, rectCorners } from './geometry';
import { coverId, highId, landingId, lavaId, pieceId, pillarId, solidId, stepId } from './source';
import { floorTuningOf } from './troops';
import { area2 } from '../../map/pieces';
import { brushPolygon, convexOverlap, edgeSide, isFree, rampSlices, segmentBounds, stripFault, type GroundPoint, type Rect, type Side } from '../../map/source';

export interface FloorJudgement {
  readonly ok: boolean;
  /** One line per failure, in the rules' order; none when `ok`. */
  readonly reasons: readonly string[];
}

/**
 * The distance (m) at the node of the cell (x, z) lies in, on the level of Walk Surface `s` (-1: no such node). `d` is a field of `f`
 * (`distanceTo`). A cell's node stands on its level's highest Walk Surface at the cell's centre, so when a seam between two floor pieces
 * (a gallery's Ramp cuts the Hall's floor into pieces) puts the cell's centre on a neighbour of `s`, the node taken is the one within a step
 * (`levels.stepUp`) of `s`'s height there (`nodeIn`, the fields' own rule); nothing of another level is ever borrowed.
 */
export function fieldAt(f: DestinationFields, d: Float64Array, x: number, z: number, s: number): number {
  const c = cellAt(f, x, z);
  if (!f.levels) return d[c]!;
  const k = nodeIn(f, c, s);
  return k < 0 ? -1 : d[k]!;
}

const m = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

/** Two lengths equal to within 1e-6 m. */
const eq = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6;

/** Whether two rects share interior (touching edges do not). */
const overlap = (p: Rect, q: Rect): boolean => p.x0 < q.x1 && q.x0 < p.x1 && p.z0 < q.z1 && q.z0 < p.z1;

/**
 * Rules 1 (`rooms`, `levels`) and `layout`: what a plan alone can show. `fieldSize` (m) is the Battle's field the Floor stands in; without it the
 * `layout` rule's field check is skipped. `battle` is the Battle Tuning the Warband homes' reach is read from (`squad`); without it that part of the `lava` rule is skipped
 * (`judgeAttempt` and `judgeBuilt` always give it).
 */
export function judgePlan(t: DelverFloorTuning, plan: FloorPlan, fieldSize?: number, battle?: Pick<BattleTuning, 'squad'>): string[] {
  const out: string[] = [];
  const count = (k: string) => plan.halls.filter((h) => h.kind === k).length;
  if (plan.halls.length !== t.rooms) out.push(`rooms: ${plan.halls.length} Halls, ${t.rooms} wanted (the layout stalled)`);
  if (count('Entrance') !== 1) out.push(`rooms: ${count('Entrance')} Entrances, one wanted`);
  if (count('Boss') > 0 || plan.markers.boss) {
    // A Boss Floor: exactly one Boss Hall, the Stairs Hall, and no other Stairs.
    if (count('Boss') !== 1) out.push(`rooms: ${count('Boss')} Boss Halls, one wanted`);
    else if (plan.halls[plan.stairs]?.kind !== 'Boss') out.push(`rooms: the Boss Hall is not the Stairs Hall (${plan.halls[plan.stairs]?.id})`);
    if (count('Stairs') !== 0) out.push(`rooms: ${count('Stairs')} Stairs on a Boss Floor, none wanted`);
  } else if (count('Stairs') !== 1) out.push(`rooms: ${count('Stairs')} Stairs, one wanted`);
  const rests = count('Rest');
  if (rests < t.rests[0] || rests > t.rests[1]) out.push(`rooms: ${rests} Rests, ${t.rests[0]} to ${t.rests[1]} wanted`);
  if (count('Fight') < 1) out.push('rooms: no Fight Hall');
  if (t.great.count[1] > 0) {
    const great = plan.halls.filter((h) => h.great).length;
    if (great < t.great.count[0] || great > t.great.count[1]) out.push(`rooms: ${great} great halls, ${t.great.count[0]} to ${t.great.count[1]} wanted`);
    // 2026-12-07: or it holds a Boss-preferred drawn room (`planFloor` tried that first).
    const bossRoom = (h: DelverHall) => h.feature?.kind === 'room' && t.drawnRooms.some((r) => r.boss && r.name === (h.feature as { name: string }).name);
    for (const h of plan.halls) if (h.kind === 'Boss' && !h.great && !bossRoom(h)) out.push(`rooms: the Boss Hall ${h.id} is neither a great hall nor a Boss room`);
  }
  const levels = new Set(plan.halls.map((h) => h.level)).size;
  if (levels < t.levels.min) out.push(`levels: ${levels} Hall level${levels === 1 ? '' : 's'}, at least ${t.levels.min} wanted`);
  out.push(...judgeDeadEnds(plan));
  out.push(...judgeLayout(plan, fieldSize));
  out.push(...judgeShapes(t, plan));
  out.push(...judgeAngled(plan));
  out.push(...judgeFeatures(plan));
  out.push(...judgeLava(t, plan, battle));
  out.push(...judgeSetPieces(plan));
  out.push(...judgeRooms(plan));
  out.push(...judgePrisoners(plan));
  out.push(...judgeMirror(t, plan));
  return out;
}

/** The `deadEnds` rule (see the module's rule 1): every dead end but the Entrance holds something, and every cache is in a dead end. */
function judgeDeadEnds(plan: FloorPlan): string[] {
  const out: string[] = [];
  const passages = plan.halls.map(() => 0);
  for (const p of plan.passages) {
    passages[p.a]!++;
    passages[p.b]!++;
  }
  const caches = new Set((plan.markers.caches ?? []).map((c) => c.hall));
  plan.halls.forEach((h, k) => {
    const deadEnd = passages[k] === 1 && k !== plan.entrance;
    if (deadEnd && h.kind === 'Empty' && !caches.has(k)) out.push(`deadEnds: ${h.id} is a dead end with nothing in it`);
    if (passages[k]! > 1 && caches.has(k)) out.push(`deadEnds: ${h.id} holds a cache but is not a dead end`);
  });
  return out;
}

/**
 * The `drawnRooms` rule (see the module's rule 13): what a plan's drawn rooms must keep, one line per failure. A room on the Entrance, a Rest or the Treasure, or on a
 * kind its file does not name, is the plan's fallback (no other Hall could take that kind) and passes here.
 */
function judgeRooms(plan: FloorPlan): string[] {
  const out: string[] = [];
  const ends = endsOf(plan);
  for (const [k, h] of plan.halls.entries()) {
    const f = h.feature;
    if (f?.kind !== 'room') continue;
    const r = h.rect;
    const at = `drawnRooms: ${h.id}'s room ${f.name}`;
    if (!eq(r.x1 - r.x0, 2 * f.half[0]) || !eq(r.z1 - r.z0, 2 * f.half[1])) out.push(`${at} is ${m(2 * f.half[0])} x ${m(2 * f.half[1])} m, its Hall ${m(r.x1 - r.x0)} x ${m(r.z1 - r.z0)} m`);
    if (h.great) out.push(`${at} is on a great hall`);
    if (!f.shift.every((v) => v === -1 || v === 0 || v === 1)) out.push(`${at} is shifted (${f.shift.join(', ')}), at most 1 m wanted`);
    if (![r.x0, r.x1, r.z0, r.z1].every(odd)) out.push(`${at} has a Wall on the field's dots`);
    const cx = (r.x0 + r.x1) / 2;
    const cz = (r.z0 + r.z1) / 2;
    if (!eq(h.cx, f.centre[0]) || !eq(h.cz, f.centre[1])) out.push(`${at}'s Hall centre (${m(h.cx)}, ${m(h.cz)}) is not the room's centre point (${m(f.centre[0])}, ${m(f.centre[1])})`);
    for (const e of ends) {
      if (e.hall !== k) continue;
      const lv = f.doorways[e.wall];
      if (lv === undefined) {
        out.push(`drawnRooms: ${e.p.id} leaves ${h.id} by its ${e.wall} wall, which its room ${f.name} holds no doorway on`);
        continue;
      }
      if (!eq(e.y, h.y + lv * LEVEL_RISE)) out.push(`drawnRooms: ${e.p.id}'s door into ${h.id} is at ${m(e.y)}, its room's ${e.wall} doorway at ${m(h.y + lv * LEVEL_RISE)}`);
      const [a, b] = e.wall === 'n' || e.wall === 's' ? [e.q.rect.x0, e.q.rect.x1] : [e.q.rect.z0, e.q.rect.z1];
      const want = e.wall === 'n' || e.wall === 's' ? cx - f.shift[0] : cz - f.shift[1];
      if (!eq((a + b) / 2, want)) out.push(`drawnRooms: ${e.p.id}'s door into ${h.id} is at ${m((a + b) / 2)} along its ${e.wall} wall, its doorway at ${m(want)}`);
    }
    for (const br of f.brushes) {
      const q = br.kind === 'rail' || br.kind === 'wall' ? segmentBounds(br) : br.rect;
      if (!inside(q, r)) out.push(`${at}'s ${br.id} is not inside ${h.id}`);
      if (!br.id.startsWith(`${h.id}-`)) out.push(`${at}'s ${br.id} is not named for ${h.id}`);
    }
  }
  return out;
}

/**
 * The `setPieces` rule (see the module's rule 11): what a plan's Uphills, Spirals and Lava Bridges must keep, one line per failure. An Uphill or a Spiral the
 * Entrance or the Treasure took for want of any other Hall (the plan's fallback) passes; one on a Rest Hall passes too (its pool is not rebuilt here), and is counted
 * by the slow test.
 */
function judgeSetPieces(plan: FloorPlan): string[] {
  const out: string[] = [];
  const halls = plan.halls;
  const ends = endsOf(plan);
  const vertical = (h: DelverHall) => h.feature?.kind === 'uphill' || h.feature?.kind === 'spiral' || h.feature?.kind === 'room';
  const links = halls.map((_, k) => ends.filter((e) => e.hall === k).length);
  const onMain = new Set(plan.mainPath);
  const oddRect = (q: Rect) => [q.x0, q.z0, q.x1, q.z1].every(odd);
  const span = (q: Rect, d: Side): [number, number] => (d === 'n' || d === 's' ? [q.x0, q.x1] : [q.z0, q.z1]);
  const runOf = (st: { rect: Rect; up: Side }) => (st.up === 'n' || st.up === 's' ? st.rect.z1 - st.rect.z0 : st.rect.x1 - st.rect.x0);
  const acrossOf = (st: { rect: Rect; up: Side }) => (st.up === 'n' || st.up === 's' ? st.rect.x1 - st.rect.x0 : st.rect.z1 - st.rect.z0);
  const against = (q: Rect, r: Rect, d: Side) => (d === 'n' ? eq(q.z1, r.z1) : d === 's' ? eq(q.z0, r.z0) : d === 'e' ? eq(q.x1, r.x1) : eq(q.x0, r.x0));
  const mks = markersOf(plan);
  for (const [k, h] of halls.entries()) {
    const f = h.feature;
    const r = h.rect;
    if (vertical(h)) {
      if (h.great) out.push(`setPieces: ${h.id}'s ${f!.kind} is on a great hall`);
      const plain = (o: DelverHall) => !vertical(o) && !o.great;
      if (h.kind === 'Entrance' && halls.some((o, j) => j !== k && links[j] === 1 && plain(o))) out.push(`setPieces: ${h.id}'s ${f!.kind} is on the Entrance, though another leaf has none`);
      if (h.kind === 'Treasure' && halls.some((o) => !onMain.has(halls.indexOf(o)) && (o.kind === 'Fight' || o.kind === 'Empty') && !vertical(o))) out.push(`setPieces: ${h.id}'s ${f!.kind} is on the Treasure Hall, though another Hall off the main path has none`);
    }
    if (f?.kind === 'uphill') {
      const low = OPPOSITE[f.up];
      for (const e of ends) if (e.hall === k && e.wall !== f.up && e.wall !== low) out.push(`setPieces: ${e.p.id} leaves ${h.id}'s Uphill by its side wall ${e.wall}`);
      const st = f.steps[0];
      if (f.steps.length !== 1 || !st) {
        out.push(`setPieces: ${h.id}'s Uphill has ${f.steps.length} Ramps, one wanted`);
        continue;
      }
      if ((st.hi - st.lo) / runOf(st) > MAX_SLOPE + 1e-9) out.push(`setPieces: ${h.id}'s Uphill rises ${m(st.hi - st.lo)} m over ${m(runOf(st))} m, steeper than ${MAX_SLOPE}`);
      if (!eq(st.lo, h.y - f.rise * LEVEL_RISE) || !eq(st.hi, h.y) || st.up !== f.up) out.push(`setPieces: ${h.id}'s Uphill's Ramp does not run from its low landing up to its high one`);
      const depth = (q: Rect) => (f.up === 'n' || f.up === 's' ? q.z1 - q.z0 : q.x1 - q.x0);
      if (!eq(depth(f.low), UPHILL_FOOT) || !eq(depth(f.high), UPHILL_TOP) || !against(f.low, r, low) || !against(f.high, r, f.up)) out.push(`setPieces: ${h.id}'s Uphill's landings are not ${UPHILL_FOOT} and ${UPHILL_TOP} m deep at its ends`);
      if (!eq(area(f.low) + area(st.rect) + area(f.high), area(r)) || !eq(acrossOf(st), f.up === 'n' || f.up === 's' ? r.x1 - r.x0 : r.z1 - r.z0)) out.push(`setPieces: ${h.id}'s Uphill does not fill its rect`);
      if (!eq(h.cx, (f.high.x0 + f.high.x1) / 2) || !eq(h.cz, (f.high.z0 + f.high.z1) / 2)) out.push(`setPieces: ${h.id}'s centre is not in its high landing's middle`);
      for (const [id, q] of [[highId(h), f.high], [stepId(h, 0), st.rect]] as const) if (!oddRect(q) || !inside(q, r)) out.push(`setPieces: ${id} is not inside ${h.id} on odd metres`);
    }
    if (f?.kind === 'spiral') {
      const walls = spiralOrder(f.base, f.turn);
      if (f.landings.length !== 5 || f.steps.length !== 5) {
        out.push(`setPieces: ${h.id}'s Spiral has ${f.landings.length} landings and ${f.steps.length} Ramps, 5 of each wanted`);
        continue;
      }
      f.steps.forEach((st, n) => {
        const id = stepId(h, n);
        const from = n === 0 ? h.y : f.landings[n - 1]!.y;
        if (!eq(st.lo, from) || !eq(st.hi, f.landings[n]!.y)) out.push(`setPieces: ${id} does not run from ${m(from)} up to its landing at ${m(f.landings[n]!.y)}`);
        if (!(runOf(st) > 0) || (st.hi - st.lo) / runOf(st) > MAX_SLOPE + 1e-9) out.push(`setPieces: ${id} rises ${m(st.hi - st.lo)} m over ${m(runOf(st))} m, steeper than ${MAX_SLOPE}`);
        if (!eq(acrossOf(st), LEDGE_WIDE)) out.push(`setPieces: ${id} is ${m(acrossOf(st))} m wide, ${LEDGE_WIDE} wanted`);
        if (wallSides(st, r).length !== 1) out.push(`setPieces: ${id} is not along a wall of ${h.id}, open on its inner side`);
        if (!oddRect(st.rect) || !inside(st.rect, r)) out.push(`setPieces: ${id} is not inside ${h.id} on odd metres`);
      });
      f.landings.forEach((l, n) => {
        if (!eq(l.y, h.y + (n + 2) * (LEVEL_RISE / 2))) out.push(`setPieces: ${landingId(h, n)} is at ${m(l.y)}, ${m(h.y + (n + 2) * (LEVEL_RISE / 2))} wanted`);
        if (!oddRect(l.rect) || !inside(l.rect, r)) out.push(`setPieces: ${landingId(h, n)} is not inside ${h.id} on odd metres`);
      });
      // Each door off the well is on its door landing's span.
      for (const e of ends) {
        if (e.hall !== k) continue;
        const wj = walls.indexOf(e.wall);
        if (wj <= 0) continue;
        const [a, b] = span(f.landings[2 * (wj - 1)]!.rect, e.wall);
        const [d0, d1] = span(e.q.rect, e.wall);
        if (d0 < a - 1e-9 || d1 > b + 1e-9) out.push(`setPieces: ${e.p.id}'s door into ${h.id} is not on its landing's span`);
      }
      // No marker within 2 m of the ledge: its cell centre would lie under it.
      const ledge = [...f.landings.map((l, n) => ({ id: landingId(h, n), rect: l.rect })), ...f.steps.map((st, n) => ({ id: stepId(h, n), rect: st.rect }))];
      for (const mk of mks) {
        if (mk.hall !== k) continue;
        // A guard that takes ground may stand on a landing itself, at its height.
        if (mk.ground && f.landings.some((l) => eq(l.y, mk.y) && inside({ x0: mk.x - 1, z0: mk.z - 1, x1: mk.x + 1, z1: mk.z + 1 }, l.rect))) continue;
        for (const q of ledge) if (rectDistance(q.rect, mk.x, mk.z) < 2) out.push(`setPieces: ${mk.name} stands within 2 m of ${q.id}`);
      }
    }
    const lava = h.lava;
    if (lava?.kind === 'cross') {
      const plaza = lava.plaza;
      const aprons = lava.aprons ?? [];
      const half = k === plan.markers.stairs.hall || k === plan.markers.spawns[0]?.hall ? ISLAND_STAIRS_HALF : ISLAND_HALF;
      const centre: Rect = { x0: h.cx - half, z0: h.cz - half, x1: h.cx + half, z1: h.cz + half };
      if (r.x1 - r.x0 < 2 * CROSS_HALF || r.z1 - r.z0 < 2 * CROSS_HALF) out.push(`setPieces: ${h.id}'s Lava Bridge is on a Hall under ${CROSS_HALF} m a half`);
      if (!plaza || !inside(centre, plaza) || !oddRect(plaza)) {
        out.push(`setPieces: ${h.id}'s Lava Bridge's island does not hold its centre square (+- ${half} m) on odd metres`);
        continue;
      }
      if (aprons.length !== lava.bridges.length) out.push(`setPieces: ${h.id}'s Lava Bridge has ${aprons.length} aprons for ${lava.bridges.length} arms`);
      const reach = (b: Rect, d: Side) => (d === 'n' ? eq(b.z1, r.z1) && eq(b.z0, plaza.z1) : d === 's' ? eq(b.z0, r.z0) && eq(b.z1, plaza.z0) : d === 'e' ? eq(b.x1, r.x1) && eq(b.x0, plaza.x1) : eq(b.x0, r.x0) && eq(b.x1, plaza.x0));
      const against = (q: Rect, d: Side) => (d === 'n' ? eq(q.z1, r.z1) : d === 's' ? eq(q.z0, r.z0) : d === 'e' ? eq(q.x1, r.x1) : eq(q.x0, r.x0));
      const deep = (q: Rect, d: Side) => (d === 'n' || d === 's' ? q.z1 - q.z0 : q.x1 - q.x0);
      lava.bridges.forEach((b, n) => {
        const d = (['n', 'e', 's', 'w'] as const).find((w) => reach(b, w));
        if (!d) out.push(`setPieces: ${h.id}'s arm ${n} does not run from a wall to the island`);
        else {
          if (!eq(span(b, d)[1] - span(b, d)[0], ARM_WIDE)) out.push(`setPieces: ${h.id}'s arm ${n} is ${m(span(b, d)[1] - span(b, d)[0])} m wide, ${ARM_WIDE} wanted`);
          const a = aprons[n];
          if (!a || !against(a, d) || !eq(deep(a, d), APRON_DEEP) || span(a, d)[0] > span(b, d)[0] + 1e-9 || span(a, d)[1] < span(b, d)[1] - 1e-9) out.push(`setPieces: ${h.id}'s apron ${n} is not ${APRON_DEEP} m deep against its arm's wall, round its arm`);
        }
        if (!oddRect(b)) out.push(`setPieces: ${h.id}'s arm ${n} has an edge on the field's dots`);
        if (aprons[n] && !oddRect(aprons[n]!)) out.push(`setPieces: ${h.id}'s apron ${n} has an edge on the field's dots`);
      });
      for (const e of ends) {
        if (e.hall !== k) continue;
        const [d0, d1] = span(e.q.rect, e.wall);
        if (!aprons.some((a) => against(a, e.wall) && span(a, e.wall)[0] <= d0 - 0.5 + 1e-9 && span(a, e.wall)[1] >= d1 + 0.5 - 1e-9)) out.push(`setPieces: ${e.p.id}'s doorway into ${h.id} is not on an apron`);
      }
    }
  }
  return out;
}

/** Whether two places seen from above share interior: by their outlines (free Brushes, Stage 11a; a cavern's by its convex pieces, Stage 11c), a rect being its four corners. */
function placesOverlap(p: { readonly rect: Rect; readonly outline?: readonly GroundPoint[] }, q: { readonly rect: Rect; readonly outline?: readonly GroundPoint[] }): boolean {
  return overlap(p.rect, q.rect) && ((!p.outline && !q.outline) || convexParts(p).some((a) => convexParts(q).some((b) => convexOverlap(a, b))));
}
const convexParts = (p: { readonly rect: Rect; readonly outline?: readonly GroundPoint[] }): (readonly GroundPoint[])[] => (p.outline ? outlinePieces(p.outline) : [brushPolygon(p)]);

/** The `layout` rule: nothing overlaps seen from above, and everything is inside the field (when `fieldSize` is given). */
function judgeLayout(plan: FloorPlan, fieldSize: number | undefined): string[] {
  const out: string[] = [];
  const halls = plan.halls;
  halls.forEach((h, i) => {
    for (let j = i + 1; j < halls.length; j++) if (placesOverlap(h, halls[j]!)) out.push(`layout: ${h.id} overlaps ${halls[j]!.id}`);
  });
  // docs/plans/delver-heights.md: a Passage may climb several levels, never steeper than `MAX_SLOPE`.
  for (const p of plan.passages) for (const [k, q] of p.pieces.entries()) if (Math.abs(q.y1 - q.y0) > MAX_SLOPE * (q.axis === 'x' ? q.rect.x1 - q.rect.x0 : q.rect.z1 - q.rect.z0) + 1e-9) out.push(`layout: ${pieceId(p, k)} is steeper than ${MAX_SLOPE}`);
  const pieces = plan.passages.flatMap((p, n) => p.pieces.map((q, k) => ({ n, id: pieceId(p, k), rect: q.rect, outline: q.outline })));
  for (const q of pieces) {
    for (const h of halls) if (placesOverlap(q, h)) out.push(`layout: ${q.id} overlaps ${h.id}`);
  }
  pieces.forEach((q, i) => {
    for (let j = i + 1; j < pieces.length; j++) if (pieces[j]!.n !== q.n && placesOverlap(q, pieces[j]!)) out.push(`layout: ${q.id} overlaps ${pieces[j]!.id}`);
  });
  if (fieldSize !== undefined) {
    const half = fieldSize / 2;
    const outside = (r: Rect) => r.x0 < -half || r.z0 < -half || r.x1 > half || r.z1 > half;
    for (const h of halls) if (outside(h.rect)) out.push(`layout: ${h.id} is outside the field`);
    for (const q of pieces) if (outside(q.rect)) out.push(`layout: ${q.id} is outside the field`);
  }
  return out;
}

/** The metres between rect `r` and the point (x, z): 0 inside or on it. */
const rectDistance = (r: Rect, x: number, z: number): number => DMath.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));

/** Whether `v` is on an odd metre (a Wall there stands off the fields' 2 m dots). */
const odd = (v: number): boolean => Number.isInteger(v) && Math.abs(v % 2) === 1;

/** Whether rect `p` lies inside rect `q`, edges included. */
const inside = (p: Rect, q: Rect): boolean => p.x0 >= q.x0 && p.z0 >= q.z0 && p.x1 <= q.x1 && p.z1 <= q.z1;
/** `p` and `q` share a side's stretch: one's edge on the other's, their spans along it overlapping. */
const touches = (p: Rect, q: Rect): boolean =>
  ((p.x1 === q.x0 || p.x0 === q.x1) && p.z0 < q.z1 && q.z0 < p.z1) || ((p.z1 === q.z0 || p.z0 === q.z1) && p.x0 < q.x1 && q.x0 < p.x1);

const area = (r: Rect): number => (r.x1 - r.x0) * (r.z1 - r.z0);

/** A Hall's solids and pillars as named Blocks (the Brush ids `floorSource` writes); a cover piece (free Brushes, Stage 6) by its square, with its Wall. */
const blocksOf = (h: DelverHall): { id: string; rect: Rect; pillar: boolean; cover?: DelverCover }[] => [
  ...h.solids.map((rect, n) => ({ id: solidId(h, n), rect, pillar: false })),
  ...h.pillars.map((rect, n) => (h.cover?.[n] ? { id: coverId(h, n), rect, pillar: true, cover: h.cover[n] } : { id: pillarId(h, n), rect, pillar: true })),
];

/** Whether the segment a → b passes within 0.5 m of one of the fields' 2 m dots (even metres): a cover piece must not (its line, x - z or x + z odd, keeps 0.7 m off). */
function nearDots(a: { x: number; z: number }, b: { x: number; z: number }): boolean {
  const len2 = (b.x - a.x) ** 2 + (b.z - a.z) ** 2;
  for (let x = 2 * Math.floor(Math.min(a.x, b.x) / 2) - 2; x <= Math.max(a.x, b.x) + 2; x += 2)
    for (let z = 2 * Math.floor(Math.min(a.z, b.z) / 2) - 2; z <= Math.max(a.z, b.z) + 2; z += 2) {
      const t = Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / len2));
      if ((a.x + t * (b.x - a.x) - x) ** 2 + (a.z + t * (b.z - a.z) - z) ** 2 < 0.25) return true;
    }
  return false;
}

/** How far (m) a doorway's lane is carried into its Hall. */
const DOORWAY_DEPTH = 3;

/** A doorway's lane: the edge of the Passage piece `r` at `side`, carried `DOORWAY_DEPTH` m outward into the Hall. */
function doorLane(r: Rect, side: Side): Rect {
  return side === 'w' ? { x0: r.x0 - DOORWAY_DEPTH, z0: r.z0, x1: r.x0, z1: r.z1 }
    : side === 'e' ? { x0: r.x1, z0: r.z0, x1: r.x1 + DOORWAY_DEPTH, z1: r.z1 }
    : side === 'n' ? { x0: r.x0, z0: r.z1, x1: r.x1, z1: r.z1 + DOORWAY_DEPTH }
    : { x0: r.x0, z0: r.z0 - DOORWAY_DEPTH, x1: r.x1, z1: r.z0 };
}

/**
 * The `shapes` rule: what a plan's shaped and pillared Halls must keep. Each Hall's rects and solids lie inside its rect, share no interior and tile it; its centre is on
 * its floor (in a rect, in no solid or pillar); every solid and pillar edge is on an odd metre; every pillar stands inside one of its rects, clear of the solids; every marker keeps
 * 1 m from its Hall's solids and pillars; and each Passage's doorway into a Hall, carried 3 m inward, shares no interior with them.
 */
function judgeShapes(t: DelverFloorTuning, plan: FloorPlan): string[] {
  const out: string[] = [];
  const halls = plan.halls;
  const hallBlocks = halls.map(blocksOf);
  for (const [i, h] of halls.entries()) {
    const cut = [...h.rects, ...h.solids];
    const tiles = cut.every((r) => inside(r, h.rect)) && cut.every((r, i) => cut.every((o, j) => j <= i || !overlap(r, o))) && Math.abs(cut.reduce((s, r) => s + area(r), 0) - area(h.rect)) < 1e-6;
    if (!tiles) out.push(`shapes: ${h.id}'s rects and solids do not tile its rect`);
    const blocks = hallBlocks[i]!;
    const strictlyIn = (r: Rect) => h.cx > r.x0 && h.cx < r.x1 && h.cz > r.z0 && h.cz < r.z1;
    const onRect = h.rects.some((r) => h.cx >= r.x0 && h.cx <= r.x1 && h.cz >= r.z0 && h.cz <= r.z1);
    if (!onRect || blocks.some((b) => strictlyIn(b.rect))) out.push(`shapes: ${h.id}'s centre (${m(h.cx)}, ${m(h.cz)}) is not on its floor`);
    for (const b of blocks) {
      if (b.cover ? nearDots(b.cover.a, b.cover.b) : ![b.rect.x0, b.rect.x1, b.rect.z0, b.rect.z1].every(odd)) out.push(`shapes: ${b.id} has a Wall on the field's dots`);
    }
    for (const b of blocks) {
      // A cover piece's square may lie across two of a shaped Hall's band rects: inside the Hall's rect, clear of its solids, it is on its floor.
      if (b.pillar && (!(b.cover ? inside(b.rect, h.rect) : h.rects.some((r) => inside(b.rect, r))) || h.solids.some((s) => overlap(b.rect, s)))) out.push(`shapes: ${b.id} is not on ${h.id}'s floor`);
    }
  }
  for (const mk of markersOf(plan)) {
    const h = halls[mk.hall];
    if (!h) continue;
    for (const b of hallBlocks[mk.hall]!) if (rectDistance(b.rect, mk.x, mk.z) < 1) out.push(`shapes: ${mk.name} is within 1 m of ${b.id}`);
  }
  for (const p of plan.passages) {
    const first = p.pieces[0]!;
    const last = p.pieces[p.pieces.length - 1]!;
    for (const [hall, q, side] of [[p.a, first, first.from], [p.b, last, last.to]] as const) {
      if (p.shape === 'diagonal') continue;
      const lane = doorLane(q.rect, side);
      const h = halls[hall];
      if (!h) continue;
      for (const b of hallBlocks[hall]!) if (overlap(lane, b.rect)) out.push(`shapes: ${p.id}'s doorway into ${h.id} is blocked by ${b.id}`);
    }
  }
  out.push(...judgeOutlines(t, plan));
  return out;
}

/**
 * The `angled` rule (free Brushes, Stage 12): what an angled Passage must keep. Each angled piece's outline is convex and on the vertex step, its line at 45 degrees, its sides
 * that run along it at least `DIAGONAL_PATH` apart and none of its slanted sides near a dot, `PASSAGE_CLEAR` from every Hall (a diagonal Passage's own two it must only not
 * overlap: `layout`) and every other Passage; a diagonal Passage is level, its ends on slanted sides of its two Halls with `DIAG_SIDE` to spare.
 */
function judgeAngled(plan: FloorPlan): string[] {
  const out: string[] = [];
  plan.passages.forEach((p, n) => {
    const angled = p.pieces.filter((q) => q.outline);
    if ((p.shape === 'bent' || p.shape === 'diagonal') !== angled.length > 0) out.push(`angled: ${p.id}'s shape is ${p.shape} ${angled.length > 0 ? 'with' : 'without'} an angled piece`);
    for (const q of angled) {
      const o = q.outline!;
      const issues = outlineIssues('angled', p.id, o, q.rect);
      out.push(...issues);
      if (issues.length > 0 || !q.line) continue;
      const [from, to] = q.line;
      const [dx, dz] = [to.x - from.x, to.z - from.z];
      if (Math.abs(dx) !== Math.abs(dz) || dx === 0) out.push(`angled: ${p.id} does not run at 45 degrees`);
      if (o.some((a, i) => edgeSide(a, o[(i + 1) % o.length]!) === null && nearDots(a, o[(i + 1) % o.length]!))) out.push(`angled: ${p.id} has a slanted Wall on the field's dots`);
      // How far each side that runs along the line stands off it, times the line's length (one each way): the width, compared squared.
      const off = o.flatMap((a, i) => {
        const b = o[(i + 1) % o.length]!;
        return (b.x - a.x) * dz - (b.z - a.z) * dx === 0 ? [(a.x - from.x) * dz - (a.z - from.z) * dx] : [];
      });
      const wide = off.length === 2 ? Math.abs(off[0]! - off[1]!) : 0;
      if (wide * wide < DIAGONAL_PATH * DIAGONAL_PATH * (dx * dx + dz * dz)) out.push(`angled: ${p.id} is under ${DIAGONAL_PATH} m wide`);
      const own = p.shape === 'diagonal' ? [p.a, p.b] : [];
      for (const [k, h] of plan.halls.entries()) if (!own.includes(k) && !polygonsApart(o, h.outline ?? rectCorners(h.rect), PASSAGE_CLEAR)) out.push(`angled: ${p.id} is within ${PASSAGE_CLEAR} m of ${h.id}`);
      for (const [m, other] of plan.passages.entries()) {
        if (m !== n && !other.pieces.every((r) => polygonsApart(o, r.outline ?? rectCorners(r.rect), PASSAGE_CLEAR))) out.push(`angled: ${p.id} is within ${PASSAGE_CLEAR} m of ${other.id}`);
      }
    }
    if (p.shape !== 'diagonal' || angled.length === 0) return;
    if (p.ya !== p.yb) out.push(`angled: ${p.id} is diagonal and not level`);
    const [from, to] = angled[0]!.line!;
    const [sx, sz] = [Math.sign(to.x - from.x), Math.sign(to.z - from.z)];
    const across = (c: GroundPoint) => sx * c.x - sz * c.z;
    for (const [hall, at, way] of [[p.a, from, 1], [p.b, to, -1]] as const) {
      const h = plan.halls[hall]!;
      // The Hall's side the end lies on: at 45 degrees, facing the Passage, holding both walls with `DIAG_SIDE` to spare.
      const line = (c: GroundPoint) => way * (sx * c.x + sz * c.z);
      const side = (h.outline ?? []).filter((c) => line(c) === line(at));
      const [lo, hi] = [Math.min(...side.map(across)), Math.max(...side.map(across))];
      if (side.length !== 2 || h.outline!.some((c) => line(c) > line(at)) || across(at) - ANGLED_HALF - DIAG_SIDE < lo || across(at) + ANGLED_HALF + DIAG_SIDE > hi)
        out.push(`angled: ${p.id} is not on a slanted side of ${h.id}`);
      if (p.ya !== h.y) out.push(`angled: ${p.id}'s door into ${h.id} is at ${m(p.ya)}, its floor at ${m(h.y)}`);
    }
  });
  return out;
}

/** The free Halls' part of the `shapes` rule (free Brushes, Stage 11a; see the module's rule 1): what a Hall with an outline must keep, whatever its shape. */
function judgeOutlines(t: DelverFloorTuning, plan: FloorPlan): string[] {
  const out: string[] = [];
  for (const h of plan.halls) {
    const o = h.outline;
    if ((FREE_HALL_SHAPES as readonly string[]).includes(h.shape) !== (o !== undefined)) out.push(`shapes: ${h.id}'s shape is ${h.shape} ${o ? 'with' : 'without'} an outline`);
    if (!o) continue;
    const r = h.rect;
    const issues = h.shape === 'cavern' ? cavernIssues(h.id, o, r) : outlineIssues('shapes', h.id, o, r);
    out.push(...issues);
    if (issues.length > 0) continue;
    if (!SIDE_LIST.every((d) => flatOf(o, d) && o.some((c) => (d === 'n' ? c.z === r.z1 : d === 's' ? c.z === r.z0 : d === 'e' ? c.x === r.x1 : c.x === r.x0)))) out.push(`shapes: ${h.id}'s outline has not an edge on each side of its rect`);
    if (o.some((a, i) => edgeSide(a, o[(i + 1) % o.length]!) === null && nearDots(a, o[(i + 1) % o.length]!))) out.push(`shapes: ${h.id} has a slanted Wall on the field's dots`);
    const g = h.gallery;
    if (h.solids.length > 0 || (g && !(h.shape === 'round' && g.ring && g.rim && !g.spiral)) || (h.feature && h.feature.kind !== 'dais') || h.lava?.kind === 'cross' || h.lava?.kind === 'room') out.push(`shapes: ${h.id} holds what only a rect Hall may`);
    const inset = h.lava?.kind === 'pit' ? centreDry(t, h.kind) : LAVA_CENTRE;
    if (!insetBy(o, h.cx, h.cz, inset)) out.push(`shapes: ${h.id}'s centre is within ${inset} m of its walls`);
    const f = h.feature;
    const held = [
      ...blocksOf(h),
      ...(f?.kind === 'dais' ? [{ id: `${h.id}-dais`, rect: f.rect }, ...f.steps.map((s, n) => ({ id: stepId(h, n), rect: s.rect }))] : []),
      ...(h.lava?.rects ?? []).map((rect, n) => ({ id: lavaId(h, n), rect })),
    ];
    for (const q of held) if (!offSeams(o, q.rect, SEAM_KEEP)) out.push(`shapes: ${q.id} is not ${SEAM_KEEP} m clear of the seams between ${h.id}'s pieces`);
    for (const q of held) if (!keepsOff(o, q.rect, OUTLINE_KEEP)) out.push(`shapes: ${q.id} is not ${OUTLINE_KEEP} m clear of ${h.id}'s slanted Walls`);
    // A ring gallery (Stage 11b) runs along the walls, so it need only lie inside them: its Decks and Ramp by their rects, its Deck at the corners by its corners.
    if (g?.rim) {
      for (const q of [g.deck, g.ramp, ...(g.wrap?.decks ?? [])]) if (!keepsOff(o, q, 0)) out.push(`shapes: ${h.id}'s gallery leaves its outline`);
      for (const [n, c] of g.rim.entries()) {
        out.push(...outlineIssues('shapes', `${h.id}-rim${n}`, c, r));
        if (!c.every((q) => insetBy(o, q.x, q.z, 0))) out.push(`shapes: ${h.id}-rim${n} leaves its Hall's outline`);
      }
    }
  }
  for (const { p, hall, q, wall } of endsOf(plan)) {
    const h = plan.halls[hall];
    const flat = h?.outline && flatOf(h.outline, wall);
    if (!h?.outline) continue;
    const [a, b] = wall === 'n' || wall === 's' ? [q.rect.x0, q.rect.x1] : [q.rect.z0, q.rect.z1];
    if (!flat || a - DOOR_SIDE < flat[0] || b + DOOR_SIDE > flat[1]) out.push(`shapes: ${p.id}'s doorway into ${h.id} is not on its ${wall} wall between its slanted ones`);
    // Free Brushes, Stage 11c: a Passage that slopes down from a cavern does not open its Wall there, and the Hall's own doorway is centred on its flat (`source.ts`).
    const down = q === p.pieces[0] && hall === p.a ? q.y0 > q.y1 : q.y1 > q.y0;
    if (h.shape === 'cavern' && down && flat && a + b !== flat[0] + flat[1]) out.push(`shapes: ${p.id} slopes down from ${h.id} off the middle of its ${wall} flat`);
  }
  for (const mk of markersOf(plan)) {
    const h = plan.halls[mk.hall];
    if (h?.outline && !insetBy(h.outline, mk.x, mk.z, 1)) out.push(`shapes: ${mk.name} is within 1 m of ${h.id}'s walls`);
  }
  return out;
}

/**
 * The `prisoners` rule (docs/plans/prisoner.md, plan-only): at most one Prisoner Hall, never on the Run's first Floor (but the Set Piece Gallery's) or the Boss Floor's plan, and each one
 * off the main path, with one marker entry, as a plain rect Hall (no gallery, feature, lava or pillar) whose one solid is its cage; the cage stands
 * against its wall, on a wall no Passage leaves by, its exit 1 m or more in front of it on the Hall's floor.
 */
function judgePrisoners(plan: FloorPlan): string[] {
  const out: string[] = [];
  const marks = plan.markers.prisoners ?? [];
  const kinds = plan.halls.flatMap((h, k) => (h.kind === 'Prisoner' ? [k] : []));
  if (kinds.length > 1) out.push(`prisoners: ${kinds.length} Prisoner Halls, at most 1`);
  if (kinds.length > 0 && ((plan.floor <= 1 && !plan.gallery) || plan.markers.boss)) out.push(`prisoners: a Prisoner Hall on ${plan.floor <= 1 ? 'the first Floor' : 'a Boss Floor'}`);
  if (marks.length !== kinds.length || marks.some((pr, k) => pr.hall !== kinds[k])) out.push(`prisoners: the cage markers do not match the Prisoner Halls`);
  const onMain = new Set(plan.mainPath);
  for (const pr of marks) {
    const h = plan.halls[pr.hall];
    if (!h) continue;
    const r = h.rect;
    const c = pr.cage;
    if (onMain.has(pr.hall)) out.push(`prisoners: ${h.id} is on the main path`);
    if (h.gallery || h.feature || h.lava || h.pillars.length > 0 || h.shape !== 'rect') out.push(`prisoners: ${h.id} is not a plain rect Hall`);
    if (h.solids.length !== 1 || !h.solids[0] || [c.x0 - h.solids[0].x0, c.z0 - h.solids[0].z0, c.x1 - h.solids[0].x1, c.z1 - h.solids[0].z1].some((d) => Math.abs(d) > 1e-6)) out.push(`prisoners: ${h.id}'s one solid is not its cage`);
    const against = pr.wall === 'n' ? eq(c.z1, r.z1) : pr.wall === 's' ? eq(c.z0, r.z0) : pr.wall === 'e' ? eq(c.x1, r.x1) : eq(c.x0, r.x0);
    if (!against || !inside(c, r)) out.push(`prisoners: ${h.id}'s cage does not stand against its ${pr.wall} wall`);
    if (h.doors[pr.wall] !== undefined) out.push(`prisoners: ${h.id}'s cage stands on a wall a Passage leaves by (${pr.wall})`);
    if (rectDistance(c, pr.exit.x, pr.exit.z) < 1) out.push(`prisoners: ${h.id}'s exit is within 1 m of its cage`);
    if (!eq(pr.exit.y, h.y) || !eq(pr.post.y, h.y)) out.push(`prisoners: ${h.id}'s exit or post is not on its floor`);
  }
  return out;
}

/**
 * The `mirror` rule (docs/plans/mirror.md, plan-only): at most one Mirror Hall, only on a Floor of `mirror.floors`, and no Prisoner Hall beside it. (That such a
 * Floor must hold one is `mirrorReasons`: a layout without is rerolled, yet may be built should every attempt lack one.) It is a dead end off the main path, a plain rect Hall whose one solid is the mirror's frame, against a
 * wall no Passage leaves by; its zone lies on its floor, clear of the frame; and its one Passage takes a Door (`floorDoors`), so that it can be locked.
 */
function judgeMirror(t: DelverFloorTuning, plan: FloorPlan): string[] {
  const out: string[] = [];
  const m = plan.markers.mirror;
  const kinds = plan.halls.flatMap((h, k) => (h.kind === 'Mirror' ? [k] : []));
  const most = mirrorWanted(t, plan) ? 1 : 0;
  if (kinds.length > most) out.push(`mirror: ${kinds.length} Mirror Halls, at most ${most}`);
  if ((m ? [m.hall] : []).join() !== kinds.join()) out.push('mirror: the mirror marker does not match the Mirror Hall');
  const h = m && plan.halls[m.hall];
  if (!m || !h) return out;
  if (plan.markers.prisoners) out.push('mirror: a Prisoner Hall on its Floor');
  const r = h.rect;
  const c = m.frame;
  if (plan.mainPath.includes(m.hall)) out.push(`mirror: ${h.id} is on the main path`);
  if (h.gallery || h.feature || h.lava || h.pillars.length > 0 || h.shape !== 'rect') out.push(`mirror: ${h.id} is not a plain rect Hall`);
  if (h.solids.length !== 1 || JSON.stringify(h.solids[0]) !== JSON.stringify(c)) out.push(`mirror: ${h.id}'s one solid is not its frame`);
  const against = m.wall === 'n' ? eq(c.z1, r.z1) : m.wall === 's' ? eq(c.z0, r.z0) : m.wall === 'e' ? eq(c.x1, r.x1) : eq(c.x0, r.x0);
  if (!against || !inside(c, r)) out.push(`mirror: ${h.id}'s frame does not stand against its ${m.wall} wall`);
  if (h.doors[m.wall] !== undefined) out.push(`mirror: ${h.id}'s frame stands on a wall a Passage leaves by (${m.wall})`);
  const z = m.zone;
  if (!inside(z, r) || (z.x0 < c.x1 && z.x1 > c.x0 && z.z0 < c.z1 && z.z1 > c.z0) || !eq(m.y, h.y)) out.push(`mirror: its zone is not clear floor of ${h.id}`);
  const leads = plan.passages.flatMap((p, n) => (p.a === m.hall || p.b === m.hall ? [n] : []));
  if (leads.length !== 1) out.push(`mirror: ${h.id} has ${leads.length} Passages, not 1`);
  // (Any rules: the Mirror Hall's Door stands by the Passage's shape alone.)
  else if (!floorDoors(plan, ANY_DOORS).some((d) => d.passage === leads[0])) out.push(`mirror: no Door fits ${h.id}'s Passage`);
  return out;
}
const ANY_DOORS: DelverDoorTuning = { percent: { boss: 100, prize: 100, rest: 100, plain: 100 }, openSeconds: 1, holdSeconds: 1, near: 1, fight: 1 };

/** The Passage ends at a Hall: the Passage, the Hall's index, the piece at that end and the piece's side that meets the Hall (its lane's), the Hall's wall it leaves by, and its door height. */
function endsOf(plan: FloorPlan): { p: DelverPassage; hall: number; q: PassagePiece; side: Side; wall: Side; y: number }[] {
  return plan.passages.flatMap((p) => {
    const first = p.pieces[0]!;
    const last = p.pieces[p.pieces.length - 1]!;
    // Free Brushes, Stage 12: a diagonal Passage meets its Halls on slanted sides, by no wall of the axes (the `angled` rule's).
    if (p.shape === 'diagonal') return [];
    return [
      { p, hall: p.a, q: first, side: first.from, wall: p.sideA, y: p.ya },
      { p, hall: p.b, q: last, side: last.to, wall: p.sideB, y: p.yb },
    ];
  });
}

const SIDE_LIST: readonly Side[] = ['n', 'e', 's', 'w'];
const OPPOSITE: Readonly<Record<Side, Side>> = { n: 's', s: 'n', e: 'w', w: 'e' };

/**
 * The long sides of Ramp `st` (the two along its run) that lie on an edge of Hall rect `r`: a Spiral Ramp has exactly one, the Hall's wall it runs along,
 * and its other long side is its open inner edge. Ramps have no rails, so the Hall's wall is what holds it on that side.
 */
export function wallSides(st: { readonly rect: Rect; readonly up: Side }, r: Rect): Side[] {
  const q = st.rect;
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
  const long: readonly Side[] = st.up === 'n' || st.up === 's' ? ['e', 'w'] : ['n', 's'];
  return long.filter((d) => (d === 'n' ? near(q.z1, r.z1) : d === 's' ? near(q.z0, r.z0) : d === 'e' ? near(q.x1, r.x1) : near(q.x0, r.x0)));
}

/** The height (m) of Hall `h`'s floor at its wall `side`: a gallery wall's Deck, a split's tier there (an end wall belongs to the end tier, a side wall to the main tier), a pit's rim, else the Hall's. */
function floorAt(h: DelverHall, side: Side): number {
  const f = h.feature;
  const g = h.gallery;
  if (g && (g.side === side || g.wrap?.walls.includes(side))) return g.y;
  if (f?.kind === 'pit') return f.rim;
  // An Uphill's low end is its low landing, every other wall the high landing's (its side walls hold no door); a Spiral's base wall is its well, each other wall its door landing.
  if (f?.kind === 'uphill') return side === OPPOSITE[f.up] ? hallBase(h) : h.y;
  if (f?.kind === 'spiral') {
    const n = spiralOrder(f.base, f.turn).indexOf(side);
    return n <= 0 ? h.y : f.landings[2 * (n - 1)]!.y;
  }
  // A drawn room's doorway floor stands at its level.
  if (f?.kind === 'room') return h.y + (f.doorways[side] ?? 0) * LEVEL_RISE;
  if (f?.kind === 'split') {
    const end = f.axis === 'x' ? (side === 'w' ? 0 : side === 'e' ? 1 : -1) : side === 's' ? 0 : side === 'n' ? 1 : -1;
    const tier = end < 0 ? f.tiers.find((t) => t.level === h.level) : f.tiers[end === 0 ? 0 : f.tiers.length - 1];
    return (tier ?? f.tiers[0]!).y;
  }
  return h.y;
}

/**
 * The `features` rule: what a plan's splits, pits and daises must keep (see the module's rule 1), and, on every Floor, each Passage's door height at each end being its Hall's floor
 * there. Brush ids name the parts: `<hall>-tier` (the main tier; an outer tier is `<hall>-tier<n>` from 0 in tier order), `<hall>-pit`, `<hall>-rim<n>`, `<hall>-dais`, `<hall>-step<n>`.
 */
function judgeFeatures(plan: FloorPlan): string[] {
  const out: string[] = [];
  const halls = plan.halls;
  for (const [k, h] of halls.entries()) {
    const f = h.feature;
    // An Uphill and a Spiral are set pieces, judged by `setPieces`.
    if (!f || f.kind === 'uphill' || f.kind === 'spiral' || f.kind === 'room') continue;
    const plain = (h.shape === 'rect' || (f.kind === 'dais' && h.outline)) && (!h.gallery || (f.kind === 'pit' && !f.round && h.cells.length === 4)) && h.solids.length === 0 && (h.pillars.length === 0 || f.kind === 'dais' || (f.kind === 'pit' && !f.round));
    if (!plain) out.push(`features: ${h.id}'s ${f.kind} is not on a rect Hall without a gallery`);
    // Each part's rect, named, for the odd-metre rule.
    const parts: { id: string; rect: Rect }[] = [];
    const r = h.rect;
    if (f.kind === 'split') {
      const alongX = f.axis === 'x';
      const span = (t: Rect): [number, number] => (alongX ? [t.x0, t.x1] : [t.z0, t.z1]);
      const across = (t: Rect): [number, number] => (alongX ? [t.z0, t.z1] : [t.x0, t.x1]);
      const [lo, hi] = span(r);
      const [a0, a1] = across(r);
      const c = alongX ? h.cx : h.cz;
      const main = f.tiers.filter((t) => t.level === h.level);
      let at = lo;
      let tiles = f.tiers.length >= 2 && f.tiers.length <= 3;
      for (const t of f.tiers) {
        const [p0, p1] = span(t.rect);
        const [q0, q1] = across(t.rect);
        if (!eq(p0, at) || p1 <= p0 || !eq(q0, a0) || !eq(q1, a1)) tiles = false;
        at = p1;
      }
      if (!eq(at, hi)) tiles = false;
      if (!tiles) out.push(`features: ${h.id}'s tiers do not tile its rect along ${f.axis}`);
      if (main.length !== 1) out.push(`features: ${h.id} has ${main.length} tiers at its level, one wanted`);
      else {
        const [p0, p1] = span(main[0]!.rect);
        if (!(p0 <= c && c <= p1)) out.push(`features: ${h.id}'s main tier does not hold its centre`);
        if (!eq(main[0]!.y, h.y)) out.push(`features: ${h.id}'s main tier is at ${m(main[0]!.y)}, its Hall at ${m(h.y)}`);
      }
      f.tiers.forEach((t, n) => {
        if (t.level === h.level) return;
        const [p0, p1] = span(t.rect);
        const down = f.landings ? 2 : 1;
        if (t.level !== h.level - down || !eq(t.y, h.y - down * LEVEL_RISE)) out.push(`features: ${h.id}'s tier ${n} is not ${down === 1 ? 'a level' : 'two levels'} under its main tier`);
        if (p1 - p0 < TIER_MIN) out.push(`features: ${h.id}'s tier ${n} is ${m(p1 - p0)} m deep, ${TIER_MIN} wanted`);
      });
      for (const t of f.tiers.slice(1)) {
        const cut = span(t.rect)[0];
        if (Math.abs(cut - c) < SPLIT_CUT) out.push(`features: ${h.id}'s cut at ${m(cut)} is under ${SPLIT_CUT} m from its centre`);
      }
      f.tiers.forEach((t, n) => parts.push({ id: t.level === h.level ? `${h.id}-tier` : `${h.id}-tier${n}`, rect: t.rect }));
    } else if (f.kind === 'pit') {
      const inset = pitInset(h.gallery !== undefined);
      const want: Rect = { x0: r.x0 + inset, z0: r.z0 + inset, x1: r.x1 - inset, z1: r.z1 - inset };
      if (h.gallery && (h.gallery.base !== f.rim || !eq(h.gallery.y, f.rim + LEVEL_RISE) || h.gallery.spiral || h.gallery.ring)) out.push(`features: ${h.id}'s gallery does not stand a level over its pit's rim`);
      if (!(eq(f.pit.x0, want.x0) && eq(f.pit.z0, want.z0) && eq(f.pit.x1, want.x1) && eq(f.pit.z1, want.z1))) out.push(`features: ${h.id}'s pit is not its rect less ${inset} m`);
      const cut = [...f.rims, f.pit];
      const rimsTile = f.rims.every((q) => inside(q, r)) && cut.every((q, i) => cut.every((o, j) => j <= i || !overlap(q, o))) && eq(f.rims.reduce((a, q) => a + area(q), 0), area(r) - area(f.pit));
      if (!rimsTile) out.push(`features: ${h.id}'s rims do not tile its rect less its pit`);
      if (f.depth !== 2 && f.depth !== 4) out.push(`features: ${h.id}'s pit is ${f.depth} m deep, 2 or 4 wanted`);
      if (!eq(f.rim, h.y + f.depth)) out.push(`features: ${h.id}'s rim is at ${m(f.rim)}, ${m(h.y + f.depth)} wanted`);
      parts.push({ id: `${h.id}-pit`, rect: f.pit }, ...f.rims.map((rect, n) => ({ id: `${h.id}-rim${n}`, rect })));
      // Free Brushes, Stage 8 (the remainder): a round pit's wall, corner fills and pier inside its rect, convex and on the vertex step; its curved step a free Ramp from
      // the pit's floor to its rim, every corner inside the rect, a 2 m pit's.
      if (f.round) {
        const o = f.round;
        if (f.depth !== 2) out.push(`features: ${h.id}'s round pit is ${f.depth} m deep, 2 wanted`);
        out.push(...outlineIssues('features', `${h.id}-pit`, o.outline, f.pit), ...outlineIssues('features', `${h.id}-rimpier`, o.pier, f.pit));
        o.fills.forEach((fill, n) => out.push(...outlineIssues('features', `${h.id}-rimfill${n}`, fill, f.pit)));
        out.push(...outlineIssues('features', `${h.id}-pitfloor`, o.middle, f.pit));
        const strip = stripFault(o.left, o.right, h.y, f.rim);
        if ('fault' in strip) out.push(`features: ${stepId(h, 0)}: ${strip.fault}`);
        if (![...o.left, ...o.right].every((c) => c.x >= f.pit.x0 && c.x <= f.pit.x1 && c.z >= f.pit.z0 && c.z <= f.pit.z1)) out.push(`features: ${stepId(h, 0)} leaves ${h.id}'s pit`);
      }
    } else {
      const wall = f.side === 'n' ? eq(f.rect.z1, r.z1) : f.side === 's' ? eq(f.rect.z0, r.z0) : f.side === 'e' ? eq(f.rect.x1, r.x1) : eq(f.rect.x0, r.x0);
      if (!inside(f.rect, r) || !wall) out.push(`features: ${h.id}'s dais is not inside its rect against its ${f.side} wall`);
      if (plan.passages.some((p) => (p.a === k && p.sideA === f.side) || (p.b === k && p.sideB === f.side))) out.push(`features: ${h.id}'s dais stands against a wall a Passage leaves by`);
      if (!eq(f.y, h.y + DAIS_RISE)) out.push(`features: ${h.id}'s dais is at ${m(f.y)}, ${m(h.y + DAIS_RISE)} wanted`);
      // Free Brushes, Stage 8: a free dais's top (and a round one's rings) by its outline, inside its rect (the bounds every keep-away reads), off the odd-metre rule.
      if (f.shape) {
        if (!f.outline) out.push(`features: ${h.id}'s ${f.shape} dais has no outline`);
        const shapes = [{ id: `${h.id}-dais`, o: f.outline ?? [] }, ...(f.rings ?? []).map((ring, n) => ({ id: `${h.id}-dais-ring${n}`, o: ring.outline }))];
        for (const { id, o } of shapes) out.push(...outlineIssues('features', id, o, f.rect));
        const rings = f.rings ?? [];
        if (f.shape === 'round' ? rings.length !== 3 || rings.some((ring, n) => !eq(ring.y, h.y + ((n + 1) * DAIS_RISE) / 4)) : rings.length > 0)
          out.push(`features: ${h.id}'s ${f.shape} dais has ${rings.length} rings${f.shape === 'round' ? ', 3 wanted a quarter of its rise apart' : ', none wanted'}`);
      } else parts.push({ id: `${h.id}-dais`, rect: f.rect });
    }
    const landings = f.kind === 'split' ? f.landings : undefined;
    const wanted = f.kind === 'split' ? (f.tiers.length - 1) * (landings ? 2 : 1) : f.kind === 'pit' ? (f.round ? 0 : 2) : f.shape === 'round' ? 0 : 1;
    if (f.steps.length !== wanted) out.push(`features: ${h.id} has ${f.steps.length} steps, ${wanted} wanted`);
    f.steps.forEach((s, n) => parts.push({ id: stepId(h, n), rect: s.rect }));
    if (landings) {
      if (landings.length !== (f.kind === 'split' ? f.tiers.length - 1 : 0)) out.push(`features: ${h.id} has ${landings.length} landings`);
      landings.forEach((l, n) => {
        const id = `${h.id}-landing${n}`;
        parts.push({ id, rect: l.rect });
        if (!inside(l.rect, r) || !eq(l.y, h.y - LEVEL_RISE)) out.push(`features: ${id} is not in ${h.id}, a level under its main tier`);
        for (const s of f.steps.slice(2 * n, 2 * n + 2)) if (overlap(s.rect, l.rect) || !touches(s.rect, l.rect)) out.push(`features: ${id} does not meet its steps`);
      });
    }
    for (const q of parts) if (![q.rect.x0, q.rect.x1, q.rect.z0, q.rect.z1].every(odd)) out.push(`features: ${q.id} has a Wall on the field's dots`);
    // Each step: inside its Hall, rising at most `MAX_SLOPE` along `up`, from the lower floor to the higher.
    const outer = f.kind === 'split' ? f.tiers.filter((t) => t.level !== h.level) : [];
    f.steps.forEach((s, n) => {
      const id = stepId(h, n);
      if (!inside(s.rect, r)) out.push(`features: ${id} is not inside ${h.id}`);
      const length = s.up === 'e' || s.up === 'w' ? s.rect.x1 - s.rect.x0 : s.rect.z1 - s.rect.z0;
      if (!(length > 0) || (s.hi - s.lo) / length > MAX_SLOPE + 1e-9) out.push(`features: ${id} rises ${m(s.hi - s.lo)} m over ${m(length)} m, steeper than ${MAX_SLOPE}`);
      // A deep split's stairs go by a landing: its upper step (the even ones) from the landing to the main tier, its lower one from the outer tier to the landing.
      const landing = landings?.[n >> 1];
      const lo = f.kind !== 'split' ? h.y : !landings ? outer[n]?.y : n % 2 === 0 ? landing?.y : outer[n >> 1]?.y;
      const hi = f.kind === 'split' ? (landings && n % 2 === 1 ? (landing?.y ?? h.y) : h.y) : f.kind === 'pit' ? f.rim : f.y;
      if (lo === undefined || !eq(s.lo, lo) || !eq(s.hi, hi)) out.push(`features: ${id} runs from ${m(s.lo)} to ${m(s.hi)}, its floors are ${lo === undefined ? 'none' : m(lo)} and ${m(hi)}`);
    });
  }
  // Free Brushes, Stage 8: a spiral gallery's half-turn Ramp and core lie in the Hall (`ramp`, their bounds), clear of the centre square and of every doorway's lane, its Deck
  // (no wrap) still holding every doorway on its wall; the Ramp is a free Ramp from the Hall's floor to the Deck, the core a convex outline.
  for (const h of halls) {
    const g = h.gallery;
    if (!g?.spiral) continue;
    const r = h.rect;
    if (!inside(g.ramp, r)) out.push(`features: ${h.id}'s spiral is not inside it`);
    if (g.wrap) out.push(`features: ${h.id}'s spiral gallery wraps`);
    if (overlap(g.ramp, { x0: h.cx - CENTRE_CLEAR, z0: h.cz - CENTRE_CLEAR, x1: h.cx + CENTRE_CLEAR, z1: h.cz + CENTRE_CLEAR })) out.push(`features: ${h.id}'s spiral is within ${CENTRE_CLEAR} m of its centre`);
    out.push(...outlineIssues('features', `${h.id}-core`, g.spiral.core, g.ramp));
    if (!inside(g.spiral.pier, g.ramp)) out.push(`features: ${h.id}-pier leaves its bounds`);
    if (!touches(g.spiral.pier, g.deck)) out.push(`features: ${h.id}-pier does not meet its Deck`);
    const strip = stripFault(g.spiral.left, g.spiral.right, h.y, g.y);
    if ('fault' in strip) out.push(`features: ${h.id}-ramp: ${strip.fault}`);
    else if (strip.left.some((c, n) => c.x !== g.spiral!.left[n]!.x || c.z !== g.spiral!.left[n]!.z)) out.push(`features: ${h.id}-ramp's sides are swapped`);
    if (![...g.spiral.left, ...g.spiral.right].every((c) => c.x >= g.ramp.x0 && c.x <= g.ramp.x1 && c.z >= g.ramp.z0 && c.z <= g.ramp.z1)) out.push(`features: ${h.id}-ramp leaves its bounds`);
  }
  // Free Brushes, Stage 8 (the remainder): a ring gallery is a wrapped one; each fill (three a corner it turns) convex, on the vertex step, inside the Hall and clear of the
  // centre square (by its corners: a triangle in a corner square).
  for (const h of halls) {
    const g = h.gallery;
    if (!g?.ring) continue;
    if (!g.wrap) out.push(`features: ${h.id}'s ring gallery does not wrap`);
    if (g.ring.length !== 3 * (g.wrap?.walls.length ?? 0)) out.push(`features: ${h.id}'s ring has ${g.ring.length} fills, 3 a corner wanted`);
    g.ring.forEach((o, n) => {
      out.push(...outlineIssues('features', `${h.id}-ring${n}`, o, h.rect));
      const box: Rect = { x0: Math.min(...o.map((c) => c.x)), z0: Math.min(...o.map((c) => c.z)), x1: Math.max(...o.map((c) => c.x)), z1: Math.max(...o.map((c) => c.z)) };
      if (overlap(box, { x0: h.cx - CENTRE_CLEAR, z0: h.cz - CENTRE_CLEAR, x1: h.cx + CENTRE_CLEAR, z1: h.cz + CENTRE_CLEAR })) out.push(`features: ${h.id}-ring${n} is within ${CENTRE_CLEAR} m of its centre`);
    });
  }
  for (const { p, hall, q, side, wall } of endsOf(plan)) {
    const h = halls[hall];
    const g = h?.gallery;
    if (!h || !g?.spiral) continue;
    if (overlap(doorLane(q.rect, side), g.ramp)) out.push(`features: ${p.id}'s doorway into ${h.id} is blocked by ${h.id}'s spiral`);
    const along = wall === 'n' || wall === 's' ? [q.rect.x0, q.rect.x1, g.deck.x0, g.deck.x1] : [q.rect.z0, q.rect.z1, g.deck.z0, g.deck.z1];
    if (wall === g.side && (along[0]! < along[2]! || along[1]! > along[3]!)) out.push(`features: ${p.id}'s doorway into ${h.id} is off its Deck`);
  }
  // Each Passage's door at each end is at its Hall's floor there, and its doorway's lane is clear of the Hall's steps and dais.
  for (const { p, hall, q, side, wall, y } of endsOf(plan)) {
    const h = halls[hall];
    if (!h) continue;
    const floor = floorAt(h, wall);
    if (!eq(y, floor)) out.push(`features: ${p.id}'s door into ${h.id} is at ${m(y)}, its floor there at ${m(floor)}`);
    const f = h.feature;
    if (!f || f.kind === 'uphill' || f.kind === 'spiral' || f.kind === 'room') continue;
    const lane = doorLane(q.rect, side);
    f.steps.forEach((s, n) => {
      if (overlap(lane, s.rect)) out.push(`features: ${p.id}'s doorway into ${h.id} is blocked by ${stepId(h, n)}`);
    });
    if (f.kind === 'dais' && overlap(lane, f.rect)) out.push(`features: ${p.id}'s doorway into ${h.id} is blocked by ${h.id}-dais`);
  }
  // Every marker keeps 1 m from each step and stands 1 m inside its floor part.
  for (const mk of markersOf(plan)) {
    const h = halls[mk.hall];
    const f = h?.feature;
    if (!h || !f) continue;
    f.steps.forEach((s, n) => {
      if (rectDistance(s.rect, mk.x, mk.z) < 1) out.push(`features: ${mk.name} stands within 1 m of ${stepId(h, n)}`);
    });
    // Free Brushes, Stage 8 (the remainder): a round pit's curved step (each slice) and its pier by their outlines.
    if (f.kind === 'pit' && f.round) {
      const near = [...rampSlices(f.round), f.round.pier].some((o) => polygonGap2(anticlockwise(o), mk.x, mk.z) < 1);
      if (near) out.push(`features: ${mk.name} stands within 1 m of ${stepId(h, 0)} or ${h.id}-rimpier`);
    }
    const shrunk = (q: Rect): boolean => mk.x >= q.x0 + 1 && mk.x <= q.x1 - 1 && mk.z >= q.z0 + 1 && mk.z <= q.z1 - 1;
    const at = (y: number) => eq(mk.y, y);
    let [ok, what] = [shrunk(h.rect), 'wall'];
    if (f.kind === 'uphill' || f.kind === 'spiral' || f.kind === 'room') continue;
    if (f.kind === 'split') [ok, what] = [f.tiers.some((t) => at(t.y) && shrunk(t.rect)), 'tier edge'];
    else if (f.kind === 'pit' && at(h.y)) [ok, what] = [f.round ? insetBy(f.round.outline, mk.x, mk.z, 1) : shrunk(f.pit), 'pit edge'];
    else if (f.kind === 'dais' && at(f.y)) [ok, what] = [f.outline ? insetBy(f.outline, mk.x, mk.z, 1) : shrunk(f.rect), 'dais edge'];
    // A marker on the floor of a dais Hall keeps 1 m off the dais: a cell centre under it has the dais's node only, so the floor's field never reaches it.
    else if (f.kind === 'dais') [ok, what] = [ok && rectDistance(f.rect, mk.x, mk.z) >= 1, ok ? 'dais' : what];
    if (!ok) out.push(`features: ${mk.name} stands within 1 m of ${h.id}'s ${what}`);
  }
  return out;
}

/**
 * Free Brushes, Stage 8: what is wrong with outline `o` of part `id` (rule `rule`): fewer than 3 corners, a corner off the vertex step or outside `within`, or not convex
 * (anticlockwise, every corner turning left). [] for none.
 */
function outlineIssues(rule: string, id: string, o: readonly { x: number; z: number }[], within: Rect): string[] {
  const out: string[] = [];
  if (o.length < 3) return [`${rule}: ${id}'s outline has ${o.length} corners`];
  if (!o.every((c) => Number.isInteger(c.x * 16) && Number.isInteger(c.z * 16))) out.push(`${rule}: ${id} has a corner off the vertex step`);
  if (!o.every((c) => c.x >= within.x0 && c.x <= within.x1 && c.z >= within.z0 && c.z <= within.z1)) out.push(`${rule}: ${id}'s outline leaves its rect`);
  for (let i = 0; i < o.length; i++) {
    const [p0, p1, p2] = [o[i]!, o[(i + 1) % o.length]!, o[(i + 2) % o.length]!];
    if ((p1.x - p0.x) * (p2.z - p1.z) - (p1.z - p0.z) * (p2.x - p1.x) <= 0) {
      out.push(`${rule}: ${id}'s outline is not convex and anticlockwise`);
      break;
    }
  }
  return out;
}

/** Whether the segments a → b and c → d touch. */
function segmentsTouch(a: GroundPoint, b: GroundPoint, c: GroundPoint, d: GroundPoint): boolean {
  const side = (p: GroundPoint, q: GroundPoint, r: GroundPoint) => Math.sign((q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x));
  const bounds = Math.max(a.x, b.x) >= Math.min(c.x, d.x) && Math.max(c.x, d.x) >= Math.min(a.x, b.x) && Math.max(a.z, b.z) >= Math.min(c.z, d.z) && Math.max(c.z, d.z) >= Math.min(a.z, b.z);
  return bounds && side(a, b, c) * side(a, b, d) <= 0 && side(c, d, a) * side(c, d, b) <= 0;
}

/**
 * Free Brushes, Stage 11c: what is wrong with a cavern's outline `o`: over `HALL_SIDES` corners, off the vertex step or outside its rect, crossing itself or clockwise, not
 * concave at all, or not cut into convex pieces that tile it (its Enclosures).
 */
function cavernIssues(id: string, o: readonly GroundPoint[], within: Rect): string[] {
  if (o.length < 3 || o.length > HALL_SIDES) return [`shapes: ${id}'s outline has ${o.length} corners`];
  const out: string[] = [];
  if (!o.every((c) => Number.isInteger(c.x * 16) && Number.isInteger(c.z * 16))) out.push(`shapes: ${id} has a corner off the vertex step`);
  if (!o.every((c) => c.x >= within.x0 && c.x <= within.x1 && c.z >= within.z0 && c.z <= within.z1)) out.push(`shapes: ${id}'s outline leaves its rect`);
  const signed = o.reduce((s, a, i) => s + a.x * o[(i + 1) % o.length]!.z - o[(i + 1) % o.length]!.x * a.z, 0);
  const crossed = o.some((a, i) => o.some((c, j) => j > i + 1 && (j + 1) % o.length !== i && segmentsTouch(a, o[i + 1]!, c, o[(j + 1) % o.length]!)));
  if (signed <= 0 || crossed) return [...out, `shapes: ${id}'s outline crosses itself or is not anticlockwise`];
  const pieces = outlinePieces(o);
  if (pieces.length < 2) out.push(`shapes: ${id} is a cavern of one piece`);
  else if (!pieces.every((p) => p.length >= 3 && isConvex(p))) out.push(`shapes: ${id}'s pieces are not convex`);
  else if (pieces.some((p, i) => pieces.some((q, j) => j > i && convexOverlap(p, q))) || Math.abs(pieces.reduce((s, p) => s + area2(p), 0) - area2(o)) > 1e-6) out.push(`shapes: ${id}'s pieces do not tile it`);
  return out;
}

/**
 * Free Brushes, Stage 8 (the remainder): the squared distance (m²) from (x, z) to the anticlockwise convex outline `o`: 0 inside it, else to its nearest edge (no root).
 */
function polygonGap2(o: readonly { x: number; z: number }[], x: number, z: number): number {
  const inside = o.every((a, i) => {
    const b = o[(i + 1) % o.length]!;
    return (b.x - a.x) * (z - a.z) - (b.z - a.z) * (x - a.x) >= 0;
  });
  if (inside) return 0;
  return Math.min(
    ...o.map((a, i) => {
      const b = o[(i + 1) % o.length]!;
      const [ex, ez] = [b.x - a.x, b.z - a.z];
      const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / (ex * ex + ez * ez)));
      const [dx, dz] = [a.x + t * ex - x, a.z + t * ez - z];
      return dx * dx + dz * dz;
    }),
  );
}

/** The squared metres between rects `p` and `q` seen from above: 0 when they touch or overlap. */
const rectGap2 = (p: Rect, q: Rect): number => {
  const dx = Math.max(p.x0 - q.x1, q.x0 - p.x1, 0);
  const dz = Math.max(p.z0 - q.z1, q.z0 - p.z1, 0);
  return dx * dx + dz * dz;
};

/** The squared metres between rect `r` and the point (x, z): 0 inside or on it. */
const pointGap2 = (r: Rect, x: number, z: number): number => {
  const dx = Math.max(r.x0 - x, 0, x - r.x1);
  const dz = Math.max(r.z0 - z, 0, z - r.z1);
  return dx * dx + dz * dz;
};

/** A held slot's lane (the `shapes` rule's: the doorway +- `DOOR_SIDE`, `DOOR_LANE` deep) into Hall `h` by wall `wall`, as the plan's lava pick builds it; and the doorway's span along the wall. */
function slotLane(h: DelverHall, q: PassagePiece, wall: Side): { lane: Rect; span: [number, number] } {
  const r = h.rect;
  const [a, b] = wall === 'n' || wall === 's' ? [q.rect.x0, q.rect.x1] : [q.rect.z0, q.rect.z1];
  const [lo, hi] = [a - DOOR_SIDE, b + DOOR_SIDE];
  const lane: Rect =
    wall === 'n' ? { x0: lo, z0: r.z1 - DOOR_LANE, x1: hi, z1: r.z1 }
    : wall === 's' ? { x0: lo, z0: r.z0, x1: hi, z1: r.z0 + DOOR_LANE }
    : wall === 'e' ? { x0: r.x1 - DOOR_LANE, z0: lo, x1: r.x1, z1: hi }
    : { x0: r.x0, z0: lo, x1: r.x0 + DOOR_LANE, z1: hi };
  return { lane, span: [a, b] };
}

/**
 * The `lava` rule (see the module's rule 9): what a plan's lava must keep, one line per failure. Brush ids name the rects (`<hall>-lava<n>`). Nothing here uses a square root
 * or a trigonometric function on a map coordinate: distances are compared squared, and a Warband home's reach is the column's own constants.
 */
function judgeLava(t: DelverFloorTuning, plan: FloorPlan, battle: Pick<BattleTuning, 'squad'> | undefined): string[] {
  const out: string[] = [];
  const halls = plan.halls;
  const keep2 = LAVA_KEEP * LAVA_KEEP;
  const ends = endsOf(plan);
  const mks = markersOf(plan);
  // A full column Squad's reach about its post: ρ² = r² + f², the column's widest place, whatever the facing.
  let reach = 0;
  if (battle) {
    const { spacing, size, column } = battle.squad;
    const r = ((column.wide - 1) / 2) * spacing;
    const f = ((Math.ceil(size / column.wide) - 1) / 2) * spacing;
    reach = Math.sqrt(r * r + f * f);
  }
  for (const [k, h] of halls.entries()) {
    const lava = h.lava;
    if (!lava) continue;
    const r = h.rect;
    const may = h.kind === 'Fight' || h.kind === 'Empty' || h.kind === 'Boss' || h.kind === 'Stairs';
    // A drawn room's lava is its own pools, on its Hall whatever its kind (the room's kinds are the `drawnRooms` rule's).
    const drawn = lava.kind === 'room';
    if (drawn ? h.feature?.kind !== 'room' : !may || (h.shape !== 'rect' && !h.outline) || h.gallery?.wrap || h.gallery?.spiral || (h.gallery && lava.kind !== 'trough' && lava.kind !== 'river') || h.feature || h.solids.length > 0 || (lava.kind === 'cross' && h.pillars.length > 0)) {
      out.push(drawn ? `lava: ${h.id}'s room lava is not in a drawn room` : `lava: ${h.id}'s lava is not on a plain Fight, Empty, Boss or Stairs Hall`);
      continue;
    }
    const named = lava.rects.map((rect, n) => ({ id: lavaId(h, n), rect }));
    if (!eq(lava.y, h.y - lavaDepth(t))) out.push(`lava: ${h.id}'s lava is at ${m(lava.y)}, ${m(h.y - lavaDepth(t))} wanted`);
    // The dry square round the centre: `centreDry` (`edges.ts`), but a Lava Bridge's island and a lava room's `island` (2026-12-07). One under `LAVA_CENTRE` is
    // `islanded`: a Warband's places over the lava move in, so its home's reach is not held to (its post still keeps `LAVA_KEEP`).
    const dryHalf = lava.kind === 'cross' ? (k === plan.markers.stairs.hall || k === plan.markers.spawns[0]?.hall ? ISLAND_STAIRS_HALF : ISLAND_HALF) : h.feature?.kind === 'room' && h.feature.island !== undefined ? h.feature.island : drawn ? LAVA_CENTRE : centreDry(t, h.kind);
    const islanded = dryHalf < LAVA_CENTRE;
    const centre: Rect = { x0: h.cx - dryHalf, z0: h.cz - dryHalf, x1: h.cx + dryHalf, z1: h.cz + dryHalf };
    // A drawn room's free pools (free Brushes, Stage 5) are read by their bounding rects for the keep-aways; the grid rules skip them (their boxes
    // overlap and leave the dots by design, and the room file holds its own rules). A rect pool and a free one may not overlap, by the free one's box. A free
    // pool is known by its box: a rect pool with the same rect would hold it, and two pools may not overlap (the overlap below finds it).
    const freeBoxes = drawn && h.feature?.kind === 'room' ? h.feature.brushes.flatMap((b) => (b.kind === 'hazard' && isFree(b) ? [b.rect] : [])) : [];
    const isFreeBox = (q: Rect) => freeBoxes.some((b) => b.x0 === q.x0 && b.z0 === q.z0 && b.x1 === q.x1 && b.z1 === q.z1);
    // Free Brushes, Stage 7: a free pit, river run or trough has its corners in `outlines` (convex, on the vertex step, its rect their bounds: the box every keep-away reads),
    // and is of the shape its kind takes. Its box is on odd metres only where the plan says (the grid rule skips it), and its bounds keep the overlap rule.
    const shaped = (n: number): boolean => (lava.outlines?.[n]?.length ?? 0) > 0;
    if (lava.shape !== undefined && !(lava.kind === 'pit' ? lava.shape === 'octagon' || lava.shape === 'round' : lava.kind === 'river' ? lava.shape === 'bend' || lava.shape === 'diagonal' : lava.kind === 'trough' && lava.shape === 'curved'))
      out.push(`lava: ${h.id}'s ${lava.kind} is shaped ${lava.shape}`);
    if (lava.outlines && lava.outlines.length !== lava.rects.length) out.push(`lava: ${h.id} has ${lava.outlines.length} outlines for ${lava.rects.length} rects`);
    for (const [n, q] of named.entries()) {
      const o = lava.outlines?.[n];
      if (!o || o.length === 0) continue;
      const xs = o.map((c) => c.x);
      const zs = o.map((c) => c.z);
      if (o.length < 3 || Math.min(...xs) !== q.rect.x0 || Math.max(...xs) !== q.rect.x1 || Math.min(...zs) !== q.rect.z0 || Math.max(...zs) !== q.rect.z1) out.push(`lava: ${q.id}'s outline is not a polygon with its rect as bounds`);
      if (!o.every((c) => Number.isInteger(c.x * 16) && Number.isInteger(c.z * 16))) out.push(`lava: ${q.id} has a corner off the vertex step`);
      let sign = 0;
      for (let i = 0; i < o.length; i++) {
        const [p0, p1, p2] = [o[i]!, o[(i + 1) % o.length]!, o[(i + 2) % o.length]!];
        const cr = (p1.x - p0.x) * (p2.z - p1.z) - (p1.z - p0.z) * (p2.x - p1.x);
        if (cr !== 0) {
          if (sign !== 0 && Math.sign(cr) !== sign) out.push(`lava: ${q.id}'s outline is not convex`);
          sign = Math.sign(cr);
        }
      }
    }
    for (const [n, q] of named.entries()) {
      const free = isFreeBox(q.rect);
      const flat = free || shaped(n);
      if (!inside(q.rect, r)) out.push(`lava: ${q.id} is not inside ${h.id}`);
      if (!flat && (q.rect.x1 - q.rect.x0 < LAVA_MIN || q.rect.z1 - q.rect.z0 < LAVA_MIN)) out.push(`lava: ${q.id} is under ${LAVA_MIN} m across`);
      if (!flat && ![q.rect.x0, q.rect.x1, q.rect.z0, q.rect.z1].every(odd)) out.push(`lava: ${q.id} has an edge on the field's dots`);
      if (h.gallery && [h.gallery.deck, h.gallery.ramp].some((g) => overlap(q.rect, g))) out.push(`lava: ${q.id} is under ${h.id}'s gallery`);
      for (const [n2, o] of h.pillars.entries()) if (!apartBy(q.rect, o, LAVA_LANE)) out.push(`lava: ${q.id} is within ${LAVA_LANE} m of ${pillarId(h, n2)}`);
      if (overlap(q.rect, centre)) out.push(`lava: ${q.id} is within ${dryHalf} m of ${h.id}'s centre`);
      for (const o of named.slice(n + 1)) if (!(free && isFreeBox(o.rect)) && overlap(q.rect, o.rect)) out.push(`lava: ${q.id} overlaps ${o.id}`);
    }
    // Every marker standing in the Hall keeps `LAVA_KEEP` from every rect (the Stairs zone as a rect).
    for (const mk of mks) {
      if (mk.hall !== k) continue;
      // One on a gallery's Deck stands over the lava, not beside it: 1 m from the open edge is the `galleries` part's.
      if (mk.ground && h.gallery && eq(mk.y, h.gallery.y) && inside({ x0: mk.x - 1, z0: mk.z - 1, x1: mk.x + 1, z1: mk.z + 1 }, h.gallery.deck)) continue;
      const close = (rect: Rect) => (mk.kind === 'stairs' ? rectGap2(rect, plan.markers.stairs.zone) : pointGap2(rect, mk.x, mk.z)) < keep2;
      for (const q of named) if (close(q.rect)) out.push(`lava: ${mk.name} is within ${m(LAVA_KEEP)} m of ${q.id}`);
    }
    // Every Warband home (a post, the Boss post) keeps its full column's reach and 1 m from every rect; not on an island, which is smaller, nor one that takes ground by the lava (its Soldiers' places over the lava move in, `formationSpot`).
    if (battle && !islanded) {
      const home = (1 + reach) * (1 + reach);
      for (const mk of mks) {
        if (mk.hall !== k || mk.ground || (mk.kind !== 'post' && mk.kind !== 'boss')) continue;
        for (const q of named) if (pointGap2(q.rect, mk.x, mk.z) < home) out.push(`lava: ${mk.name}'s Formation (reach ${m(reach)} m) comes within 1 m of ${q.id}`);
      }
    }
    // Every held slot's lane keeps `LAVA_LANE` from every rect, but a river's lanes on its bank wall, whose doorway +- 0.5 m lies inside one bridge; a Lava Bridge's
    // lanes (each on an apron, the `setPieces` rule's); and a lava room's with an island, whose doorway +- 0.5 m, `APRON_DEEP` deep, is clear of every rect.
    const bank = lava.kind === 'river' ? lava.walls[0] : undefined;
    for (const e of ends) {
      if (e.hall !== k) continue;
      const { lane, span } = slotLane(h, e.q, e.wall);
      if (lava.kind === 'cross') continue;
      if (drawn && islanded) {
        const w = e.wall;
        const [a, b] = [span[0] - 0.5, span[1] + 0.5];
        const apron: Rect = w === 'n' ? { x0: a, z0: r.z1 - APRON_DEEP, x1: b, z1: r.z1 } : w === 's' ? { x0: a, z0: r.z0, x1: b, z1: r.z0 + APRON_DEEP } : w === 'e' ? { x0: r.x1 - APRON_DEEP, z0: a, x1: r.x1, z1: b } : { x0: r.x0, z0: a, x1: r.x0 + APRON_DEEP, z1: b };
        for (const q of named) if (overlap(apron, q.rect)) out.push(`lava: ${e.p.id}'s doorway into ${h.id} is not clear of ${q.id}`);
        continue;
      }
      if (e.wall === bank) {
        // A slanted bridge (free Brushes, Stage 7) is crossed where its two edges overlap along the river: its bounds less its slant at each end.
        const along = (b: Rect, n: number): [number, number] => {
          const sl = Math.abs(lava.slants?.[n] ?? 0);
          return e.wall === 'n' || e.wall === 's' ? [b.x0 + sl, b.x1 - sl] : [b.z0 + sl, b.z1 - sl];
        };
        if (!lava.bridges.some((b, n) => along(b, n)[0] <= span[0] - 0.5 + 1e-9 && along(b, n)[1] >= span[1] + 0.5 - 1e-9)) out.push(`lava: ${e.p.id}'s doorway into ${h.id} is not on a bridge`);
        continue;
      }
      for (const q of named) if (rectGap2(lane, q.rect) < LAVA_LANE * LAVA_LANE) out.push(`lava: ${e.p.id}'s doorway into ${h.id} is not clear of ${q.id}`);
    }
    // By kind.
    if (lava.kind === 'pit') {
      const p = lava.rects[0];
      const d = lava.walls[0];
      if (lava.rects.length !== 1 || lava.walls.length !== 1 || !p || !d) out.push(`lava: ${h.id}'s pit is not one rect on one side`);
      else {
        const want: Rect = { x0: r.x0 + (d === 'w' ? 2 * dryHalf : LAVA_BAND), z0: r.z0 + (d === 's' ? 2 * dryHalf : LAVA_BAND), x1: r.x1 - (d === 'e' ? 2 * dryHalf : LAVA_BAND), z1: r.z1 - (d === 'n' ? 2 * dryHalf : LAVA_BAND) };
        if (!(eq(p.x0, want.x0) && eq(p.z0, want.z0) && eq(p.x1, want.x1) && eq(p.z1, want.z1))) out.push(`lava: ${h.id}'s pit is not ringed by ${LAVA_BAND} m bands (${2 * dryHalf} m on its ${d} side)`);
        const mid = d === 'n' ? [(r.x0 + r.x1) / 2, r.z1 - dryHalf] : d === 's' ? [(r.x0 + r.x1) / 2, r.z0 + dryHalf] : d === 'e' ? [r.x1 - dryHalf, (r.z0 + r.z1) / 2] : [r.x0 + dryHalf, (r.z0 + r.z1) / 2];
        if (!eq(h.cx, mid[0]!) || !eq(h.cz, mid[1]!)) out.push(`lava: ${h.id}'s centre is not in the middle of its pit's ${d} band`);
      }
    } else if (lava.kind === 'cross' || drawn) {
      // A Lava Bridge's own geometry is the `setPieces` rule's, a drawn room's the `drawnRooms` rule's.
    } else if (lava.kind === 'trough') {
      const [w0, w1] = lava.walls;
      const opposite: Record<Side, Side> = { n: 's', s: 'n', e: 'w', w: 'e' };
      if (!w0 || lava.walls.length > 2 || (w1 !== undefined && w1 !== opposite[w0])) out.push(`lava: ${h.id}'s troughs are not along one wall or two opposite ones`);
      // In a gallery's Hall the lava on its wall lies along its Deck's front instead (docs/plans/delver-heights.md).
      const deck = h.gallery?.deck;
      const wallOf = (d: Side): Rect => (deck && d === h.gallery!.side ? { x0: deck.x1, z0: deck.z1, x1: deck.x0, z1: deck.z0 } : r);
      const against = (q: Rect, d: Side) => { const r = wallOf(d); return d === 'n' ? eq(q.z1, r.z1) : d === 's' ? eq(q.z0, r.z0) : d === 'e' ? eq(q.x1, r.x1) : eq(q.x0, r.x0); };
      for (const q of named) if (!lava.walls.some((d) => against(q.rect, d))) out.push(`lava: ${q.id} is not against a wall of ${h.id}'s troughs`);
      if (lava.bridges.length > 0) out.push(`lava: ${h.id}'s troughs have bridges`);
    } else {
      const d = lava.walls[0];
      if (lava.walls.length !== 1 || !d || lava.rects.length === 0) {
        out.push(`lava: ${h.id}'s river is not one band on one bank wall`);
        continue;
      }
      const alongX = d === 'n' || d === 's';
      const span = (q: Rect): [number, number] => (alongX ? [q.x0, q.x1] : [q.z0, q.z1]);
      const across = (q: Rect): [number, number] => (alongX ? [q.z0, q.z1] : [q.x0, q.x1]);
      const [lo, hi] = span(r);
      // A free river's runs lie across a wider band than its plain one (a bend's shift): the bounds of them all, which its bridges span.
      const [b0, b1] = lava.shape ? [Math.min(...lava.rects.map((q) => across(q)[0])), Math.max(...lava.rects.map((q) => across(q)[1]))] as [number, number] : across(lava.rects[0]!);
      const band = [...lava.rects.map((q) => ({ q, lava: true })), ...lava.bridges.map((q) => ({ q, lava: false }))].sort((p, o) => span(p.q)[0] - span(o.q)[0]);
      // The band: every rect and bridge spans the same across; walking from wall to wall they meet end to end, alternating, but for a floor gap at either end (which holds no bank doorway).
      const doorways = ends.filter((e) => e.hall === k && e.wall === d).map((e) => slotLane(h, e.q, e.wall).span);
      const gapHolds = (a: number, b: number) => doorways.some(([d0, d1]) => d0 < b && d1 > a);
      let tiles = lava.shape ? lava.bridges.every((q) => eq(across(q)[0], b0) && eq(across(q)[1], b1)) : band.every(({ q }) => eq(across(q)[0], b0) && eq(across(q)[1], b1));
      let at = lo;
      // A free river's runs and bridges overlap along their bounds (a slant, a bend), so the end-to-end tiling is its plain form's: here the runs alone must not overlap one another (above).
      if (!lava.shape) band.forEach(({ q, lava: isLava }, n) => {
        const [a, b] = span(q);
        if (n === 0 ? a > at + 1e-6 && gapHolds(at, a) : !eq(a, at)) tiles = false;
        if (n > 0 && band[n - 1]!.lava === isLava) tiles = false;
        at = b;
      });
      if (!lava.shape && band.length > 0 && at < hi - 1e-6 && gapHolds(at, hi)) tiles = false;
      if (!lava.shape && (at > hi + 1e-6 || (band[0] && span(band[0].q)[0] < lo - 1e-6))) tiles = false;
      if (!tiles) out.push(`lava: ${h.id}'s river's rects and bridges do not tile one band from wall to wall`);
      if (lava.bridges.length === 0) out.push(`lava: ${h.id}'s river has no bridge`);
      lava.bridges.forEach((q, n) => {
        const sl = Math.abs(lava.slants?.[n] ?? 0);
        const w = span(q)[1] - span(q)[0] - sl;
        if (w < BRIDGE_MIN - 1e-9) out.push(`lava: ${h.id}'s bridge ${n} is ${m(w)} m wide, ${BRIDGE_MIN} wanted`);
        // A slanted bridge is crossed on the diagonal: its width across (w over the band's width b over the slant) is at least `DIAGONAL_PATH` (w² b² >= DIAGONAL_PATH² (b² + s²), no root).
        const band2 = b1 - b0;
        if (sl > 0 && w * w * band2 * band2 < DIAGONAL_PATH * DIAGONAL_PATH * (band2 * band2 + sl * sl) - 1e-9) out.push(`lava: ${h.id}'s bridge ${n} is under ${DIAGONAL_PATH} m wide on its diagonal`);
      });
      const beyond = d === 'n' ? b0 - (h.cz + dryHalf) : d === 'e' ? b0 - (h.cx + dryHalf) : d === 's' ? h.cz - dryHalf - b1 : h.cx - dryHalf - b1;
      if (beyond < -1e-6) out.push(`lava: ${h.id}'s river is not beyond its centre square`);
      const bankWidth = d === 'n' ? r.z1 - b1 : d === 'e' ? r.x1 - b1 : d === 's' ? b0 - r.z0 : b0 - r.x0;
      if (bankWidth < RIVER_BANK - 1e-9) out.push(`lava: ${h.id}'s river is ${m(bankWidth)} m from its bank wall, ${RIVER_BANK} wanted`);
    }
  }
  return out;
}

/** A marker to judge: its kind, its name, its Hall and where it stands. */
interface Marker {
  readonly kind: 'spawn' | 'stairs' | 'fire' | 'pedestal' | 'cache' | 'post' | 'patrol' | 'boss' | 'exit';
  readonly name: string;
  readonly hall: number;
  readonly x: number;
  /** The height it stands at (m). */
  readonly y: number;
  readonly z: number;
  /** A post that takes its Hall's ground (`MarkerPoint.ground`). */
  readonly ground?: PostGround;
}

function markersOf(plan: FloorPlan): Marker[] {
  const m = plan.markers;
  const zone = m.stairs.zone;
  return [
    ...m.spawns.map((p, k): Marker => ({ kind: 'spawn', name: `spawn${k}`, hall: p.hall, x: p.x, y: p.y, z: p.z })),
    { kind: 'stairs', name: 'stairs', hall: m.stairs.hall, x: (zone.x0 + zone.x1) / 2, y: m.stairs.y, z: (zone.z0 + zone.z1) / 2 },
    ...m.fires.map((p, k): Marker => ({ kind: 'fire', name: `fire${k}`, hall: p.hall, x: p.x, y: p.y, z: p.z })),
    ...m.pedestals.map((p, k): Marker => ({ kind: 'pedestal', name: `pedestal${k}`, hall: p.hall, x: p.x, y: p.y, z: p.z })),
    ...(m.caches ?? []).map((p, k): Marker => ({ kind: 'cache', name: `cache${k}`, hall: p.hall, x: p.x, y: p.y, z: p.z })),
    ...m.posts.map((p, k): Marker => ({ kind: 'post', name: `post${k}`, hall: p.hall, x: p.x, y: p.y, z: p.z, ...(p.ground ? { ground: p.ground } : {}) })),
    ...m.patrols.flatMap((patrol, k) => patrol.points.map((p, n): Marker => ({ kind: 'patrol', name: `patrol${k}.${n}`, hall: patrol.halls[n]!, x: p.x, y: p.y, z: p.z }))),
    ...(m.boss ? [{ kind: 'boss', name: 'boss', hall: m.boss.hall, x: m.boss.x, y: m.boss.y, z: m.boss.z } as Marker] : []),
    // docs/plans/mirror.md: where the party stands to break the mirror.
    ...(m.mirror ? [{ kind: 'exit', name: 'mirror.zone', hall: m.mirror.hall, x: (m.mirror.zone.x0 + m.mirror.zone.x1) / 2, y: m.mirror.y, z: (m.mirror.zone.z0 + m.mirror.zone.z1) / 2 } as Marker] : []),
    // docs/plans/prisoner.md: a Prisoner Hall's guard post (a post like any, so `sight` keeps it out of the spawns' view) and its cage's exit.
    ...(m.prisoners ?? []).flatMap((pr, k): Marker[] => [
      { kind: 'post', name: `prisoner${k}.post`, hall: pr.post.hall, x: pr.post.x, y: pr.post.y, z: pr.post.z },
      { kind: 'exit', name: `prisoner${k}.exit`, hall: pr.exit.hall, x: pr.exit.x, y: pr.exit.y, z: pr.exit.z },
    ]),
  ];
}

/** The point on piece `q`'s side `side`'s centre, moved `inset` m inside it. */
function onSide(q: PassagePiece, side: Side, inset: number): { x: number; z: number } {
  const r = q.rect;
  const cx = (r.x0 + r.x1) / 2;
  const cz = (r.z0 + r.z1) / 2;
  return side === 'w' ? { x: r.x0 + inset, z: cz } : side === 'e' ? { x: r.x1 - inset, z: cz } : side === 'n' ? { x: cx, z: r.z1 - inset } : { x: cx, z: r.z0 + inset };
}

/**
 * Rule 4's checkpoints along Passage `p`: the point 1 m inside its first piece from its `from` side (at `y0`), each corner's centre (at its height), and the point
 * 1 m inside its last piece from its `to` side (at `y1`). Each carries `nominal`, the length (m) of the leg that begins there: from `a`'s side to the first corner's
 * centre, corner centre to corner centre, and the last corner's centre to `b`'s side (the last checkpoint has none: 0).
 */
function checkpoints(p: DelverPassage): { x: number; z: number; y: number; nominal: number }[] {
  // A diagonal Passage (free Brushes, Stage 12) has one leg: from 1 m inside one end of its line to 1 m inside the other.
  if (p.shape === 'diagonal') {
    const q = p.pieces[0]!;
    const [from, to] = q.line!;
    const [sx, sz] = [Math.sign(to.x - from.x) * Math.SQRT1_2, Math.sign(to.z - from.z) * Math.SQRT1_2];
    return [
      { x: from.x + sx, z: from.z + sz, y: q.y0, nominal: Math.abs(to.x - from.x) + Math.abs(to.z - from.z) },
      { x: to.x - sx, z: to.z - sz, y: q.y1, nominal: 0 },
    ];
  }
  const first = p.pieces[0]!;
  const last = p.pieces[p.pieces.length - 1]!;
  const edge = (q: PassagePiece, side: Side) => onSide(q, side, 0);
  const pts = [
    { ...onSide(first, first.from, 1), y: first.y0, at: edge(first, first.from) },
    ...p.pieces.filter((q) => q.corner).flatMap((q) => {
      // A bent Passage's middle (free Brushes, Stage 12) is walked through both its bends, the ends of its line.
      const centres = q.line ?? [{ x: (q.rect.x0 + q.rect.x1) / 2, z: (q.rect.z0 + q.rect.z1) / 2 }];
      return centres.map((centre) => ({ ...centre, y: q.y0, at: centre }));
    }),
    { ...onSide(last, last.to, 1), y: last.y1, at: edge(last, last.to) },
  ];
  return pts.map((pt, k) => {
    const next = pts[k + 1];
    return { x: pt.x, z: pt.z, y: pt.y, nominal: next ? Math.abs(next.at.x - pt.at.x) + Math.abs(next.at.z - pt.at.z) : 0 };
  });
}

/** What a built Floor's field rules share (`fieldJudge`): the plan and its build, the Halls' centres, the fields they keep, and the lines found. */
interface FieldJudge {
  readonly t: DelverFloorTuning;
  readonly plan: FloorPlan;
  readonly battle: BuiltFloor['battle'];
  readonly field: BuiltFloor['field'];
  readonly fields: DestinationFields;
  readonly halls: FloorPlan['halls'];
  readonly out: string[];
  /** The Walk Surface at (x, z) nearest height y. */
  readonly surfaceOf: (x: number, z: number, y: number) => number;
  readonly centre: { x: number; z: number; s: number }[];
  /** The field to Hall `k`'s centre, built when first asked and kept: rules 3, 4 and 7 need the Entrance's and each Passage's two Halls'. */
  readonly to: (k: number) => Float64Array;
  readonly fromEntrance: Float64Array;
  /** The field from a Passage's end, kept by its place and Walk Surface (each end is read twice, and by a neighbour Passage's check never). */
  readonly fieldFrom: (e: { x: number; z: number; s: number }) => Float64Array;
  readonly markers: Marker[];
  readonly ends: ReturnType<typeof endsOf>;
}

function fieldJudge(t: DelverFloorTuning, b: BuiltFloor): FieldJudge {
  const { plan, battle, field, fields } = b;
  const halls = plan.halls;
  const surfaceOf = (x: number, z: number, y: number) => groundOf(battle, field, x, z, y);
  const centre = halls.map((h) => ({ x: h.cx, z: h.cz, s: surfaceOf(h.cx, h.cz, h.y) }));
  const cache: (Float64Array | undefined)[] = [];
  const to = (k: number): Float64Array => (cache[k] ??= distanceTo(fields, centre[k]!.x, centre[k]!.z, centre[k]!.s));
  const fromEntrance = to(plan.entrance);
  const endFields = new Map<string, Float64Array>();
  const fieldFrom = (e: { x: number; z: number; s: number }): Float64Array => {
    const key = `${e.x},${e.z},${e.s}`;
    let d = endFields.get(key);
    if (!d) endFields.set(key, (d = distanceTo(fields, e.x, e.z, e.s)));
    return d;
  };
  return { t, plan, battle, field, fields, halls, out: [], surfaceOf, centre, to, fromEntrance, fieldFrom, markers: markersOf(plan), ends: endsOf(plan) };
}

/** Rules 3 to 8, 10, 12 and 14 on a built Floor, in that order. */
export function judgeFields(t: DelverFloorTuning, b: BuiltFloor): string[] {
  const j = fieldJudge(t, b);
  judgeHallsReached(j);
  judgePassageWalk(j);
  judgeMarkers(j);
  judgeSight(j);
  judgeGalleries(j);
  judgeTiers(j);
  judgeLavaWalk(j);
  judgeSetPieceWalk(j);
  judgeRoomWalk(j);
  return j.out;
}

/** Rule 3 (`halls`): the field from the Entrance's centre reaches every Hall's centre. */
function judgeHallsReached({ plan, fields, halls, out, centre, fromEntrance }: FieldJudge): void {
  halls.forEach((h, k) => {
    if (fieldAt(fields, fromEntrance, centre[k]!.x, centre[k]!.z, centre[k]!.s) < 0) out.push(`halls: ${h.id} is not reached from the Entrance (${halls[plan.entrance]!.id})`);
  });
}

/**
 * Rule 4 (`passages`) measures the Passage itself, leg by leg: from the point 1 m inside its first piece to each corner's centre and on to the point 1 m inside its last,
 * each on the floor nearest its own height (`floorNear`), so a stairwell Hall's way round its Ramp is not charged to the Passage.
 */
function judgePassageWalk({ t, plan, field, fields, halls, out, fieldFrom }: FieldJudge): void {
  plan.passages.forEach((p) => {
    const spots = checkpoints(p).map((e) => ({ ...e, s: floorNear(field.arena, e.x, e.z, e.y) }));
    const turning = p.pieces.length > 1;
    const name = (k: number) => (k === 0 ? `${halls[p.a]!.id}'s end` : k === spots.length - 1 ? `${halls[p.b]!.id}'s end` : `corner ${k}`);
    const head = `passages: ${p.id} (${halls[p.a]!.id} to ${halls[p.b]!.id})`;
    if (!turning) {
      const [f, o] = [spots[0]!, spots[1]!];
      if (f.s < 0 || o.s < 0) {
        out.push(`${head} its end at ${halls[f.s < 0 ? p.a : p.b]!.id} stands on no floor`);
        return;
      }
      for (const [from, onward] of [[f, o], [o, f]] as const) {
        const d = fieldAt(fields, fieldFrom(from), onward.x, onward.z, onward.s);
        if (d < 0 || d > t.follow * f.nominal) {
          const [x, y] = from === f ? [p.b, p.a] : [p.a, p.b];
          out.push(`${head} is not followed from ${halls[x]!.id}'s end to ${halls[y]!.id}'s: ${d < 0 ? 'no way' : `${m(d)} m`} against ${f.nominal} m`);
        }
      }
      return;
    }
    for (let k = 0; k + 1 < spots.length; k++) {
      const f = spots[k]!;
      const o = spots[k + 1]!;
      const leg = `${head} leg ${k + 1} of ${spots.length - 1}`;
      if (f.s < 0 || o.s < 0) {
        out.push(`${leg} is not followed from ${name(k)} to ${name(k + 1)}: ${name(f.s < 0 ? k : k + 1)} stands on no floor`);
        return;
      }
      for (const [from, onward, nf, no] of [[f, o, k, k + 1], [o, f, k + 1, k]] as const) {
        const d = fieldAt(fields, fieldFrom(from), onward.x, onward.z, onward.s);
        if (d < 0 || d > t.follow * f.nominal) out.push(`${leg} is not followed from ${name(no)} to ${name(nf)}: ${d < 0 ? 'no way' : `${m(d)} m`} against ${f.nominal} m`);
      }
    }
  });
}

/** Rule 5 (`markers`): each marker stands in its Hall, on a Walk Surface at its own height, off any hazard and no roof, reached from the Entrance. */
function judgeMarkers({ field, fields, halls, out, surfaceOf, fromEntrance, markers }: FieldJudge): void {
  for (const mk of markers) {
    const { rect: r, outline } = halls[mk.hall]!;
    if (mk.x < r.x0 + 1 || mk.x > r.x1 - 1 || mk.z < r.z0 + 1 || mk.z > r.z1 - 1 || (outline && !insetBy(outline, mk.x, mk.z, 1))) {
      out.push(`markers: ${mk.name} (${m(mk.x)}, ${m(mk.z)}) is not inside ${halls[mk.hall]!.id} shrunk by 1 m`);
      continue;
    }
    const s = surfaceOf(mk.x, mk.z, mk.y);
    const surface = s >= 0 ? field.arena.walk[s]! : null;
    if (!surface) out.push(`markers: ${mk.name} (${m(mk.x)}, ${m(mk.z)}) stands on no Walk Surface`);
    else if (deadly(surface)) out.push(`markers: ${mk.name} (${m(mk.x)}, ${m(mk.z)}) stands on deadly ground (${deadly(surface)})`);
    else if (surface.roof) out.push(`markers: ${mk.name} (${m(mk.x)}, ${m(mk.z)}) stands on a roof`);
    else if (Math.abs(surfaceHeight(field.arena, s, mk.x, mk.z) - mk.y) > 1e-6) out.push(`markers: ${mk.name} (${m(mk.x)}, ${m(mk.z)}) is not at height ${m(mk.y)}`);
    else if (fieldAt(fields, fromEntrance, mk.x, mk.z, s) < 0) out.push(`markers: ${mk.name} (${m(mk.x)}, ${m(mk.z)}) is not reached from the Entrance`);
  }
}

/** Rule 6 (`sight`): no Warband post, patrol point (unless `patrolsInLine`) or Boss post is in sight of an Entrance spawn. */
function judgeSight({ t, plan, fields, halls, out, markers }: FieldJudge): void {
  const spawns = plan.markers.spawns;
  for (const mk of markers) {
    if (mk.kind !== 'post' && (mk.kind !== 'patrol' || t.patrolsInLine) && mk.kind !== 'boss') continue;
    const seen = spawns.findIndex((sp) => inSight(fields, sp.x, sp.z, mk.x, mk.z, 0, sp.y, mk.y));
    if (seen >= 0) out.push(`sight: ${mk.name} (${halls[mk.hall]!.id}) is in sight of spawn${seen}`);
  }
}

/** Rule 7 (`galleries`): each Deck's centre (a wrap's each) is a Walk Surface at the Deck's height, no roof, reached from the Entrance and leading down to its Hall's centre. */
function judgeGalleries({ field, fields, halls, out, surfaceOf, to, fromEntrance }: FieldJudge): void {
  halls.forEach((h, k) => {
    const g = h.gallery;
    if (!g) return;
    // The Deck, and each Deck of a wrap, in order.
    // Free Brushes, Stage 8 (the remainder): and each ring fill's, at the mean of its corners: a Walk Surface at the Deck's height, not a roof. A fill is too small to hold
    // a 2 m dot of its own, so its reach is not read from the fields: it is joined to its Decks at their height, edge to edge.
    const decks = [g.deck, ...(g.wrap?.decks ?? [])].length;
    const fills = [...(g.ring ?? []), ...(g.rim ?? [])].map((o) => ({ x0: o.reduce((a, c) => a + c.x, 0) / o.length, z0: o.reduce((a, c) => a + c.z, 0) / o.length }));
    [g.deck, ...(g.wrap?.decks ?? []), ...fills.map((c) => ({ ...c, x1: c.x0, z1: c.z0 }))].forEach((deck, n) => {
      const x = (deck.x0 + deck.x1) / 2;
      const z = (deck.z0 + deck.z1) / 2;
      const at = `galleries: ${h.id}'s ${n < decks ? `Deck${n === 0 ? '' : ` ${n}`}` : `ring fill ${n - decks}`} (${m(x)}, ${m(z)}) at ${m(g.y)}`;
      const s = surfaceOf(x, z, g.y);
      const surface = s >= 0 ? field.arena.walk[s]! : null;
      if (!surface) out.push(`${at} stands on no Walk Surface`);
      else if (surface.roof) out.push(`${at} is a roof`);
      else if (Math.abs(surfaceHeight(field.arena, s, x, z) - g.y) > 1e-6) out.push(`${at} is not at that height`);
      else if (n >= decks) return;
      else if (fieldAt(fields, fromEntrance, x, z, s) < 0) out.push(`${at} is not reached from the Entrance`);
      else if (fieldAt(fields, to(k), x, z, s) < 0) out.push(`${at} does not lead down to ${h.id}'s centre`);
    });
  });
}

/**
 * Rule 8 (`tiers`): each feature Hall's floor parts. Each part's centre is a floor at its height, no roof, reached from the Entrance and leading to the Hall's
 * centre; a pit's rim is reached from its floor.
 */
function judgeTiers({ field, fields, halls, out, centre, to, fromEntrance, fieldFrom }: FieldJudge): void {
  halls.forEach((h, k) => {
    const f = h.feature;
    // An Uphill's and a Spiral's floors are `setPieceWalk`'s.
    if (!f || f.kind === 'uphill' || f.kind === 'spiral' || f.kind === 'room') return;
    const mid = (r: Rect) => ({ x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 });
    const parts = f.kind === 'split' ? f.tiers.map((t, n) => ({ name: `tier ${n}`, ...mid(t.rect), y: t.y }))
      : f.kind === 'pit' ? [{ name: 'floor', ...mid(f.pit), y: h.y }, { name: 'rim', ...(h.gallery ? { x: (f.pit.x0 + f.pit.x1) / 2, z: f.pit.z0 - PIT_RIM / 2 } : mid(f.rims[0]!)), y: f.rim }]
      : [{ name: 'dais', ...mid(f.rect), y: f.y }];
    for (const part of parts) {
      const at = `tiers: ${h.id}'s ${part.name} (${m(part.x)}, ${m(part.z)}) at ${m(part.y)}`;
      const s = floorNear(field.arena, part.x, part.z, part.y);
      const surface = s >= 0 ? field.arena.walk[s]! : null;
      if (!surface) out.push(`${at} stands on no Walk Surface`);
      else if (surface.roof) out.push(`${at} is a roof`);
      else if (Math.abs(surfaceHeight(field.arena, s, part.x, part.z) - part.y) > 1e-6) out.push(`${at} is not at that height`);
      else if (fieldAt(fields, fromEntrance, part.x, part.z, s) < 0) out.push(`${at} is not reached from the Entrance`);
      else if (fieldAt(fields, to(k), part.x, part.z, s) < 0) out.push(`${at} does not lead to ${h.id}'s centre`);
      else if (f.kind === 'pit' && part.name === 'rim' && fieldAt(fields, fieldFrom({ x: part.x, z: part.z, s }), centre[k]!.x, centre[k]!.z, centre[k]!.s) < 0) out.push(`tiers: ${h.id}'s rim is not reached from its floor`);
    }
  });
}

/** The point 1 m inside Hall rect `r` from Passage end `e`'s doorway, on the doorway's centre line. */
function insideDoorway(e: ReturnType<typeof endsOf>[number], r: Rect): number[] {
  const [a, b] = e.wall === 'n' || e.wall === 's' ? [e.q.rect.x0, e.q.rect.x1] : [e.q.rect.z0, e.q.rect.z1];
  const line = (a + b) / 2;
  return e.wall === 'n' ? [line, r.z1 - 1] : e.wall === 's' ? [line, r.z0 + 1] : e.wall === 'e' ? [r.x1 - 1, line] : [r.x0 + 1, line];
}

/** Whether the field to Hall `k`'s centre reads at (x, z), on the floor nearest height y. */
function reachesCentre({ field, fields, to }: FieldJudge, k: number, x: number, z: number, y: number): boolean {
  const s = floorNear(field.arena, x, z, y);
  return s >= 0 && fieldAt(fields, to(k), x, z, s) >= 0;
}

/**
 * Rule 10 (`lavaWalk`): each lava Hall. At each rect's centre the ground under the Hall's floor (within a step) is lava at the lava's height (the Hole and the Hazard
 * compiled); the field to the Hall's centre reads at the point 1 m inside each doorway (at the door's height) and, on a river, at each bridge's centre (at the Hall's),
 * so no lava cuts the walk.
 */
function judgeLavaWalk(j: FieldJudge): void {
  const { battle, field, halls, out, ends } = j;
  halls.forEach((h, k) => {
    const lava = h.lava;
    if (!lava) return;
    lava.rects.forEach((q, n) => {
      // A free piece is probed at the mean of its corners (inside, as it is convex): its bounds' middle may be off a bent run.
      const o = lava.outlines?.[n];
      const x = o && o.length > 0 ? o.reduce((a, c) => a + c.x, 0) / o.length : (q.x0 + q.x1) / 2;
      const z = o && o.length > 0 ? o.reduce((a, c) => a + c.z, 0) / o.length : (q.z0 + q.z1) / 2;
      const g = groundBelow(field.arena, x, z, h.y + battle.levels.stepUp);
      if (!g || deadly(field.arena.walk[g.surface]!) !== 'Lava' || Math.abs(g.y - lava.y) > 1e-6) out.push(`lavaWalk: ${lavaId(h, n)} is not lava ${m(h.y - lava.y)} m under the floor`);
    });
    const r = h.rect;
    for (const e of ends) {
      if (e.hall !== k) continue;
      const [x, z] = insideDoorway(e, r);
      if (!reachesCentre(j, k, x!, z!, e.y)) out.push(`lavaWalk: ${e.p.id}'s doorway into ${h.id} does not reach its centre`);
    }
    lava.bridges.forEach((q, n) => {
      if (!reachesCentre(j, k, (q.x0 + q.x1) / 2, (q.z0 + q.z1) / 2, h.y)) out.push(`lavaWalk: ${h.id}'s bridge ${n} does not reach its centre`);
    });
  });
}

/**
 * Rule 12 (`setPieceWalk`): each set piece. The field to the Hall's centre reads 1 m inside each doorway (at its door's height), at each landing's centre and on each
 * arm; a Spiral's inner edge has no Wall more than a step over its ledge; under each Lava Bridge arm is floor, and lava beside it.
 */
function judgeSetPieceWalk(j: FieldJudge): void {
  const { halls, out, ends } = j;
  halls.forEach((h, k) => {
    const f = h.feature;
    const lava = h.lava;
    const spiral = f?.kind === 'spiral' ? f : undefined;
    const uphill = f?.kind === 'uphill' ? f : undefined;
    if (!spiral && !uphill && lava?.kind !== 'cross') return;
    const mid = (q: Rect) => ({ x: (q.x0 + q.x1) / 2, z: (q.z0 + q.z1) / 2 });
    const r = h.rect;
    if (spiral || uphill) {
      for (const e of ends) {
        if (e.hall !== k) continue;
        const [x, z] = insideDoorway(e, r);
        if (!reachesCentre(j, k, x!, z!, e.y)) out.push(`setPieceWalk: ${e.p.id}'s doorway into ${h.id} does not reach its centre`);
      }
    }
    const parts = spiral ? spiral.landings.map((l, n) => ({ name: landingId(h, n), rect: l.rect, y: l.y })) : uphill ? [{ name: `${h.id}'s low landing`, rect: uphill.low, y: hallBase(h) }, { name: highId(h), rect: uphill.high, y: h.y }] : [];
    for (const p of parts) {
      const c = mid(p.rect);
      if (!reachesCentre(j, k, c.x, c.z, p.y)) out.push(`setPieceWalk: ${p.name} (${m(c.x)}, ${m(c.z)}) at ${m(p.y)} does not reach ${h.id}'s centre`);
    }
    if (spiral) judgeSpiralEdges(j, h, spiral);
    if (lava?.kind === 'cross') judgeBridgeArms(j, h, lava);
  });
}

/** Each Ramp's inner long side of Spiral Hall `h`: the line across from its side along the Hall's wall. No Wall along it rises more than a step over the slope at its higher end. */
function judgeSpiralEdges({ battle, field, out }: FieldJudge, h: DelverHall, spiral: Extract<NonNullable<DelverHall['feature']>, { kind: 'spiral' }>): void {
  const stepUp = battle.levels.stepUp;
  const walls = field.arena.walls;
  const r = h.rect;
  spiral.steps.forEach((st, n) => {
    const d = OPPOSITE[wallSides(st, r)[0]!];
    const q = st.rect;
    const alongX = d === 'n' || d === 's';
    const line = d === 'n' ? q.z1 : d === 's' ? q.z0 : d === 'e' ? q.x1 : q.x0;
    const [u0, u1] = alongX ? [q.x0, q.x1] : [q.z0, q.z1];
    // The slope's height at u along the run (it rises toward `up`).
    const rising = st.up === 'e' || st.up === 'n';
    const at = (u: number) => st.lo + ((st.hi - st.lo) * (rising ? u - u0 : u1 - u)) / (u1 - u0);
    for (const w of walls) {
      const onLine = alongX ? eq(w.a.z, line) && eq(w.b.z, line) : eq(w.a.x, line) && eq(w.b.x, line);
      if (!onLine) continue;
      const [wa, wb] = alongX ? [Math.min(w.a.x, w.b.x), Math.max(w.a.x, w.b.x)] : [Math.min(w.a.z, w.b.z), Math.max(w.a.z, w.b.z)];
      const lo = Math.max(wa, u0);
      const hi = Math.min(wb, u1);
      if (hi - lo <= 1e-6) continue;
      if (w.top > Math.max(at(lo), at(hi)) + stepUp + 1e-6) out.push(`setPieceWalk: ${w.id} rises to ${m(w.top)} along ${stepId(h, n)}'s open edge`);
    }
  });
}

/** Each arm of Lava Bridge Hall `h`: floor under it, and lava beside it on at least one side. */
function judgeBridgeArms({ battle, field, out }: FieldJudge, h: DelverHall, lava: NonNullable<DelverHall['lava']>): void {
  const stepUp = battle.levels.stepUp;
  const r = h.rect;
  const mid = (q: Rect) => ({ x: (q.x0 + q.x1) / 2, z: (q.z0 + q.z1) / 2 });
  lava.bridges.forEach((b, n) => {
    const under0 = mid(b);
    const under = groundBelow(field.arena, under0.x, under0.z, h.y + stepUp);
    if (!under || deadly(field.arena.walk[under.surface]!) || Math.abs(under.y - h.y) > 1e-6) out.push(`setPieceWalk: ${h.id}'s arm ${n} is not floor`);
    // Beside it, across its run, at the middle of its run past its apron: lava on at least one side (an arm whose island reaches its apron has none to judge).
    const runsX = eq(b.x0, r.x0) || eq(b.x1, r.x1);
    const a = lava.aprons?.[n];
    const past: Rect = !a ? b : eq(b.x0, r.x0) ? { ...b, x0: a.x1 } : eq(b.x1, r.x1) ? { ...b, x1: a.x0 } : eq(b.z0, r.z0) ? { ...b, z0: a.z1 } : { ...b, z1: a.z0 };
    if (past.x1 - past.x0 <= 1e-9 || past.z1 - past.z0 <= 1e-9) return;
    const c = mid(past);
    const beside = runsX ? [[c.x, b.z0 - 1], [c.x, b.z1 + 1]] : [[b.x0 - 1, c.z], [b.x1 + 1, c.z]];
    const lavaAt = (x: number, z: number) => {
      const g = groundBelow(field.arena, x, z, h.y + stepUp);
      return !!g && deadly(field.arena.walk[g.surface]!) === 'Lava';
    };
    if (!beside.some(([x, z]) => lavaAt(x!, z!))) out.push(`setPieceWalk: ${h.id}'s arm ${n} has no lava beside it`);
  });
}

/** Rule 14 (`roomWalk`): each drawn room. The field to the Hall's centre reads 1 m inside each held doorway, at its door's height. */
function judgeRoomWalk({ field, fields, halls, out, to, ends }: FieldJudge): void {
  halls.forEach((h, k) => {
    if (h.feature?.kind !== 'room') return;
    const r = h.rect;
    for (const e of ends) {
      if (e.hall !== k) continue;
      const [x, z] = insideDoorway(e, r);
      const s = floorNear(field.arena, x!, z!, e.y);
      if (s < 0 || fieldAt(fields, to(k), x!, z!, s) < 0) out.push(`roomWalk: ${e.p.id}'s doorway into ${h.id} (room ${h.feature.name}) does not reach its centre`);
    }
  });
}

/** Rules 1 and 3 to 8 on a built Floor (the compile rule is the build's own throw). */
export function judgeBuilt(t: DelverFloorTuning, b: BuiltFloor): string[] {
  return [...judgePlan(t, b.plan, b.battle.field.size, b.battle), ...judgeFields(t, b)];
}

/**
 * One attempt's judging, the only path to a verdict: rule 1 on the plan, and if it refuses, nothing is built (`built` absent). Else the
 * plan is built (a Map Source that does not compile is the `compile:` line, rule 2, and ends it) and rules 3 to 7 run: `judge` stands
 * in for them (a test's refusals). `reasons` are in the rules' order, none when the plan passes.
 */
export function judgeAttempt(
  tuning: Pick<TuningData, 'battle' | 'delver'>,
  plan: FloorPlan,
  judge: (t: DelverFloorTuning, b: BuiltFloor) => string[] = judgeFields,
): { reasons: string[]; built: BuiltFloor | undefined } {
  const t = floorTuningOf(tuning.delver, plan.floor);
  const reasons = judgePlan(t, plan, tuning.battle.field.size, tuning.battle);
  if (reasons.length > 0) return { reasons, built: undefined };
  let built: BuiltFloor;
  try {
    built = buildFloor(tuning, plan);
  } catch (e) {
    if (!(e instanceof MapCompileError)) throw e;
    return { reasons: [`compile: ${e.message}`], built: undefined };
  }
  return { reasons: judge(t, built), built };
}

/** All the rules on a plan (`judgeAttempt`). `built` is absent when rule 1 refused or it did not compile. */
export function judgeFloor(tuning: Pick<TuningData, 'battle' | 'delver'>, plan: FloorPlan): { judgement: FloorJudgement; built?: BuiltFloor } {
  const { reasons, built } = judgeAttempt(tuning, plan);
  return { judgement: { ok: reasons.length === 0, reasons }, ...(built ? { built } : {}) };
}
