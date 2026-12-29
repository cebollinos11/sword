/**
 * The model of a map made in the Map Editor (docs/plans/map-editor.md, Stage 5), generated from its Brushes with no Blender step, and what
 * Save exports as `public/models/arenas/battle_<map>.glb` (three.js `GLTFExporter`), so the game loads it as it loads a shipped map's
 * (`stage.ts` `battle()`). Render-only: the compiled map is what the Simulation reads; this only draws it.
 *
 * Built from the compiled draft (`compileDraft`), so it stands exactly where the Walk Surfaces and Walls do, each part in its Brush's material
 * (`look.ts`): every Walk Surface (a Hazard's in its own look), a Deck and an Enclosure's roof as a slab, each Wall the compiler stood (a Platform's and a raised
 * floor's faces, the skirts under raised edges, Rails, Walls) as a box on its line, each bank with no Wall (over lava) down to the floor beyond, each Ramp's open sides as its wedge (in place of the
 * stepped skirt the Simulation stands there), each Block as its box, the ground run on beyond the field's edge into the haze, then the props
 * (`mapProps.ts`) and their torches' lights. A Wall whose foot stands over lava is drawn down to it (`overLava`). One mesh per material. The root carries the map's sky (`userData.sky`), read back once loaded.
 */
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import type { DraftMap } from '../map/compile';
import { surfaceHeight, surfacesAt } from '../sim';
import { brushLook, groundOf, HAZARD_LOOKS, MAP_MODEL_ROOT, MATERIAL_LOOKS, materialOf, type MaterialLook } from '../mapEditor/look';
import { brushPolygon, enclosureEdges, enclosureTop, inEnclosure, isFree, isFreeRamp, rampHeight, roomPieces, segmentCorners, type BlockBrush, type Brush, type EnclosureBrush, type MapSource, type RailBrush, type RampBrush, type RectRamp, type WallBrush } from '../map/source';
import type { Vec2 } from '../sim';
import { stairCount, STEP_RISE, type WallSegment } from '../tuning';
import { MeshBuckets } from './meshBuckets';
import { placeProps } from './mapProps';
import { seamShade, type ShadedWall } from './seamShade';

/** How thick (m) each kind of Wall is drawn: a Wall Brush, a rail, and a face (a Platform's side, a skirt under a raised edge). */
const THICKNESS = { wall: 0.6, rail: 0.22, face: 0.3 };
/**
 * How thick (m) a Deck's slab is drawn under its floor, and an Enclosure's roof's over its roof: the roof's underside is then the
 * ceiling a head bumps (`ceilingAbove`) and the camera stops at (`CameraCollider`), so neither sinks into the slab.
 */
export const DECK_SLAB = 0.45;
/** Walls lower than this (balustrades) do not stop the camera: it looks over and through them (`CameraCollider`). */
export const MIN_WALL_HEIGHT = 1.5;
/** A Ramp's wedge, and a Block, reach this far (m) under the floor they stand on, as the compiler's faces do. */
const BELOW = 1;
/** How far (m) beyond the field's edge the ground runs on (into the haze). */
const BEYOND = 700;
/** The ground beyond the field sits this far (m) under the field's own, so the two never fight for depth at the edge. */
const BEYOND_DROP = 0.02;

/** Heights this close (m) are one floor; a bank's side is drawn in pieces this long (m) along its edge, and probed this far (m) beyond it. */
const LEVEL_EPS = 0.05;
const BANK_PIECE = 0.5;
const BANK_PROBE = 0.25;

/** A Ramp's four corners at its heights: the foot's two (at `lo`) and the head's two (at `hi`), each pair in the same order along the slope's sides. */
function rampCorners(r: RectRamp): { foot: [THREE.Vector3, THREE.Vector3]; head: [THREE.Vector3, THREE.Vector3] } {
  const { x0, z0, x1, z1 } = r.rect;
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  switch (r.up) {
    case 'n':
      return { foot: [v(x0, r.lo, z0), v(x1, r.lo, z0)], head: [v(x0, r.hi, z1), v(x1, r.hi, z1)] };
    case 's':
      return { foot: [v(x0, r.lo, z1), v(x1, r.lo, z1)], head: [v(x0, r.hi, z0), v(x1, r.hi, z0)] };
    case 'e':
      return { foot: [v(x0, r.lo, z0), v(x0, r.lo, z1)], head: [v(x1, r.hi, z0), v(x1, r.hi, z1)] };
    case 'w':
      return { foot: [v(x1, r.lo, z0), v(x1, r.lo, z1)], head: [v(x0, r.hi, z0), v(x0, r.hi, z1)] };
  }
}

/** Whether the edge p to q of a floor or roof of `b`, a piece of a room of several (free Brushes, Stage 11c), is its seam with another: one lies on both sides of its middle. */
function onSeam(brushes: readonly Brush[], b: EnclosureBrush, p: Vec2, q: Vec2): boolean {
  const [mx, mz, len] = [(p.x + q.x) / 2, (p.z + q.z) / 2, Math.hypot(q.x - p.x, q.z - p.z)];
  const [nx, nz] = [((q.z - p.z) / len) * 1e-3, (-(q.x - p.x) / len) * 1e-3];
  const pieces = roomPieces(brushes, b);
  return [1, -1].every((s) => pieces.some((o) => inEnclosure(o, mx + nx * s, mz + nz * s)));
}

/** The look of a floor's side: grass shows its dirt there; every other material is its own. */
const sideLook = (look: MaterialLook): MaterialLook => (look === MATERIAL_LOOKS.grass ? MATERIAL_LOOKS.dirt : look);

/**
 * Whether the Wall `id` (owned by the Ramp `ramp`) is one step of its stepped skirt or a face at its end (`WALL_<ramp>_<side><n>`, `f` off the
 * axes, a free Ramp's skirt `k<n>`; its rail has no number): its wedge stands there.
 */
const isSkirt = (id: string, ramp: string): boolean => new RegExp(`^WALL_${ramp}_[neswfk]\\d+$`).test(id);

/** Whether the Wall `id` is one of an Enclosure's sides (`WALL_<brush>_<side>d<n>`, `f` for an outline's off the axes), not a face the compiler stood under a floor's edge. */
const isEnclosureSide = (id: string): boolean => /_[neswf]d\d+$/.test(id);

/** Whether Wall `e` holds Wall `w`: on the same line, over all of `w`'s length and heights. */
function holds(e: WallSegment, w: WallSegment): boolean {
  const len = Math.hypot(e.b.x - e.a.x, e.b.z - e.a.z);
  if (len < LEVEL_EPS) return false;
  const [ux, uz] = [(e.b.x - e.a.x) / len, (e.b.z - e.a.z) / len];
  // Both of `w`'s ends on `e`'s line and between its ends.
  const on = (p: Vec2) => {
    const [dx, dz] = [p.x - e.a.x, p.z - e.a.z];
    const t = dx * ux + dz * uz;
    return Math.abs(dx * uz - dz * ux) <= LEVEL_EPS && t >= -LEVEL_EPS && t <= len + LEVEL_EPS;
  };
  return on(w.a) && on(w.b) && e.bottom <= w.bottom + LEVEL_EPS && e.top >= w.top - LEVEL_EPS;
}

/** Whether the floor at `y` that Brush `b` lays is drawn as a slab over open space: a Deck's, and an Enclosure's roof. */
const isSlab = (b: Brush, y: number): boolean => b.kind === 'deck' || (b.kind === 'enclosure' && y > b.y + LEVEL_EPS);

/**
 * Where a Passage's piece opens into a Hall (a doorway in a Hall's side, the Passage's Walls standing on the doorway's jambs), the Hall's
 * Wall at each jamb stops this far (m) short, its end face then inside the Passage's Wall, and the Passage's Wall runs this far on, its end
 * face proud of the Hall's: else each end face lies in the other's inner face and the two fight for depth (the game's near plane is close,
 * and faces even a centimetre apart fight at range). A lip this small is not seen.
 */
const DOORWAY_NUDGE = 0.02;

/**
 * The ends a polyline Rail's or Wall's leg `w` (`WALL_<brush>_<n>`) is drawn between, `thick` thick: each end that is a corner the
 * polyline turns at (or the start of a closed one) carried on by the mitre's reach, `thick / 2 × tan(turn / 2)`, so the two legs' boxes
 * close the outer corner. Render only, as `overLava`.
 */
export function mitred(b: RailBrush | WallBrush, w: WallSegment, thick: number): [Vec2, Vec2] {
  const c = segmentCorners(b);
  const n = Number(w.id.slice(w.id.lastIndexOf('_') + 1));
  const closed = c[0]!.x === c[c.length - 1]!.x && c[0]!.z === c[c.length - 1]!.z;
  const last = c.length - 1;
  /** The corner before `k` and after it, round a closed polyline. */
  const at = (k: number): Vec2 | null => (k >= 0 && k <= last ? c[k]! : !closed ? null : k < 0 ? c[last + k]! : c[k - last]!);
  const reach = (p: Vec2 | null, q: Vec2, r: Vec2 | null): number => mitreReach(p, q, r, thick);
  const p = c[n]!;
  const q = c[n + 1]!;
  const len = Math.hypot(q.x - p.x, q.z - p.z) || 1;
  const [ux, uz] = [(q.x - p.x) / len, (q.z - p.z) / len];
  const back = reach(at(n - 1), p, q);
  const on = reach(p, q, at(n + 2));
  return [
    { x: p.x - ux * back, z: p.z - uz * back },
    { x: q.x + ux * on, z: q.z + uz * on },
  ];
}

/** How far (m) a box `thick` thick on the line p → q is carried on past q so it closes the outer corner with one on q → r: `thick / 2 × tan(turn / 2)`. */
function mitreReach(p: Vec2 | null, q: Vec2, r: Vec2 | null, thick: number): number {
  if (!p || !r) return 0;
  const [ux, uz, lu] = [q.x - p.x, q.z - p.z, Math.hypot(q.x - p.x, q.z - p.z)];
  const [vx, vz, lv] = [r.x - q.x, r.z - q.z, Math.hypot(r.x - q.x, r.z - q.z)];
  const cos = (ux * vx + uz * vz) / (lu * lv);
  const sin = Math.abs(ux * vz - uz * vx) / (lu * lv);
  // tan(turn / 2), held short of a hairpin.
  return (thick / 2) * Math.min(2, sin / Math.max(1e-3, 1 + cos));
}

/**
 * The ends a face `w` (a Platform's side, a raised floor's: free Brushes, Stage 3) is drawn between, `thick` thick: each end where another
 * of its owner's faces (`faces`) starts or ends, off its line, carried on by the mitre's reach, so two meeting at a slanted corner (an
 * octagon's) close it outside. Render only, as `mitred`.
 */
export function mitreFace(w: WallSegment, faces: readonly WallSegment[], thick: number): [Vec2, Vec2] {
  const near = (p: Vec2, q: Vec2) => Math.abs(p.x - q.x) < LEVEL_EPS && Math.abs(p.z - q.z) < LEVEL_EPS;
  const on = (end: Vec2, from: Vec2): number => {
    let most = 0;
    for (const o of faces) {
      if (o === w) continue;
      const far = near(o.a, end) ? o.b : near(o.b, end) ? o.a : null;
      if (!far) continue;
      // In line (the sine of the turn, so a short face of a small circle still turns): no mitre.
      const cross = (end.x - from.x) * (far.z - end.z) - (end.z - from.z) * (far.x - end.x);
      if (Math.abs(cross) < 1e-4 * Math.hypot(end.x - from.x, end.z - from.z) * Math.hypot(far.x - end.x, far.z - end.z)) continue;
      most = Math.max(most, mitreReach(from, end, far, thick));
    }
    return most;
  };
  const len = Math.hypot(w.b.x - w.a.x, w.b.z - w.a.z) || 1;
  const [ux, uz] = [(w.b.x - w.a.x) / len, (w.b.z - w.a.z) / len];
  const back = on(w.a, w.b);
  const ahead = on(w.b, w.a);
  return [
    { x: w.a.x - ux * back, z: w.a.z - uz * back },
    { x: w.b.x + ux * ahead, z: w.b.z + uz * ahead },
  ];
}

/** One box of a Wall as drawn: its line's ends and its heights. */
interface WallPiece {
  readonly a: Vec2;
  readonly b: Vec2;
  readonly bottom: number;
  readonly top: number;
  /** Where the seam shade runs, when not the whole box: an outline's Wall is shaded to its corners, not along what closes them outside. */
  readonly shade?: { readonly a: Vec2; readonly b: Vec2 };
}

/** The first Enclosure other than `b` whose shape holds the point (x, z) and whose rect passes `ok`, and its Walls' heights (from under its floor to its roof). */
function enclosureAt(source: MapSource, b: EnclosureBrush, x: number, z: number, ok: (r: EnclosureBrush['rect']) => boolean): [number, number] | null {
  for (const o of source.brushes) {
    if (o === b || o.kind !== 'enclosure') continue;
    const r = o.rect;
    if (!inEnclosure(o, x, z) || !ok(r)) continue;
    return [o.y - BELOW, enclosureTop(o, source.levels) ?? o.y];
  }
  return null;
}

/**
 * Where an Enclosure's Wall `w` is drawn, `thick` thick: wholly outside its rect, its inner face on the Wall's line, so a body (which the
 * Simulation keeps a radius off the line) and the camera stop at the face seen rather than inside a slab centred on the line. Stretched
 * past each end on a corner of the rect by the thickness, so two sides meeting there close the corner outside, unless a doorway on the
 * other side reaches that corner (a Passage's piece, joined full width to the next or to a Hall) or another room stands there: stretched, it would
 * stand in the doorway as a stub, which stops nobody. Where a Passage meets a Hall at a doorway, each end is nudged (`DOORWAY_NUDGE`) over the heights of the other's Walls, so no
 * end face lies in the other's inner face. In pieces by height where the nudges hold over only some of it. Null (centred on its line, as any
 * other Wall) when another Enclosure stands on the far side of it within its height: the Wall is both rooms', its slab between them.
 */
function outsideEnclosure(b: EnclosureBrush, w: WallSegment, source: MapSource, thick: number): WallPiece[] | null {
  if (b.outline !== undefined || b.group !== undefined) return outsideOutline(b, w, source, thick);
  const { x0, z0, x1, z1 } = b.rect;
  const onX = Math.abs(w.a.x - w.b.x) < LEVEL_EPS;
  const line = onX ? w.a.x : w.a.z;
  const [lo, hi] = onX ? [x0, x1] : [z0, z1];
  // Out of the rect: away from its far side.
  const sign = Math.abs(line - hi) < Math.abs(line - lo) ? 1 : -1;
  const mid = { x: (w.a.x + w.b.x) / 2, z: (w.a.z + w.b.z) / 2 };
  const probe = onX ? { x: line + sign * LEVEL_EPS, z: mid.z } : { x: mid.x, z: line + sign * LEVEL_EPS };
  if (roomBeyond(source, b, probe, w)) return null;
  const [along0, along1] = onX ? [z0, z1] : [x0, x1];
  // The side across the rect's corner at along0 and at along1, and how long each is.
  const across = onX ? (['s', 'n'] as const) : (['w', 'e'] as const);
  const acrossLength = onX ? x1 - x0 : z1 - z0;
  /** Whether the doorway (if any) of the side across the corner at `end` reaches within the thickness of that corner. */
  const doorAtCorner = (end: 0 | 1): boolean => (b.doors[across[end]] ?? 0) >= acrossLength - 2 * thick - LEVEL_EPS;
  const off = (sign * thick) / 2;
  const near = (p: number, q: number) => Math.abs(p - q) < LEVEL_EPS;
  // The rect's edges across the line (`t`, along it) and along it (`line`, across it), each as (lo, hi).
  const edgesAcross = (r: EnclosureBrush['rect']): [number, number] => (onX ? [r.z0, r.z1] : [r.x0, r.x1]);
  const edgesAlong = (r: EnclosureBrush['rect']): [number, number] => (onX ? [r.x0, r.x1] : [r.z0, r.z1]);
  const at = (t: number, across: number): [number, number] => (onX ? [across, t] : [t, across]);
  type End = { at: number; nudge: number; range: [number, number] | null };
  // Each end: where it stands (stretched away from the other end at a closed corner), and how far it is nudged on (+) or back (-) over which heights.
  const forward = Math.sign(onX ? w.b.z - w.a.z : w.b.x - w.a.x) || 1;
  const endOf = (p: Vec2, dir: number): End => {
    const t = onX ? p.z : p.x;
    const corner = near(t, along0) ? 0 : near(t, along1) ? 1 : null;
    // A sloped Passage's piece names no doorway at its high end (what it joins there does), so the room the stretch would stand in is looked for too.
    const [bx, bz] = at(t + dir * 0.25, line + sign * LEVEL_EPS);
    if (corner !== null && !doorAtCorner(corner) && !roomBeyond(source, b, { x: bx, z: bz }, w)) return { at: t + dir * thick, nudge: 0, range: null };
    if (corner !== null) {
      // A Passage's end at a doorway into a Hall: the Hall's side runs on across this line, past it both ways.
      const [x, z] = at(t + dir * 0.25, line - sign * 0.25);
      const hall = enclosureAt(source, b, x, z, (r) => edgesAcross(r).some((e) => near(e, t)) && edgesAlong(r)[0] < line - LEVEL_EPS && edgesAlong(r)[1] > line + LEVEL_EPS);
      return { at: t, nudge: hall ? DOORWAY_NUDGE : 0, range: hall };
    }
    // A Hall's jamb: a Passage beyond it, in the doorway and outside this rect, whose side Wall stands on this end.
    const [x, z] = at(t + dir * 0.25, line + sign * 0.25);
    const passage = enclosureAt(source, b, x, z, (r) => edgesAcross(r).some((e) => near(e, t)));
    return { at: t, nudge: passage ? -DOORWAY_NUDGE : 0, range: passage };
  };
  const ea = endOf(w.a, -forward);
  const eb = endOf(w.b, forward);
  const point = (t: number): Vec2 => (onX ? { x: line + off, z: t } : { x: t, z: line + off });
  // Cut the heights at the nudges' ranges; each band is nudged at the ends whose range holds it.
  const cuts = [w.bottom, w.top, ...[ea.range, eb.range].flatMap((r) => r ?? [])].filter((y) => y >= w.bottom && y <= w.top).sort((p, q) => p - q);
  const pieces: WallPiece[] = [];
  for (let k = 0; k + 1 < cuts.length; k++) {
    const [bottom, top] = [cuts[k]!, cuts[k + 1]!];
    if (top - bottom < LEVEL_EPS) continue;
    const y = (bottom + top) / 2;
    const nudge = (e: End) => (e.range !== null && y > e.range[0] && y < e.range[1] ? e.nudge : 0);
    pieces.push({ a: point(ea.at - forward * nudge(ea)), b: point(eb.at + forward * nudge(eb)), bottom, top });
  }
  return pieces;
}

/** Whether another Enclosure than `b` stands at the point `p` within Wall `w`'s height. */
function roomBeyond(source: MapSource, b: EnclosureBrush, p: Vec2, w: Pick<WallSegment, 'bottom' | 'top'>): boolean {
  return source.brushes.some((o) => {
    if (o === b || o.kind !== 'enclosure' || !inEnclosure(o, p.x, p.z)) return false;
    const top = enclosureTop(o, source.levels) ?? o.y;
    return o.y - LEVEL_EPS < w.top && top + LEVEL_EPS > w.bottom;
  });
}

/**
 * `outsideEnclosure` for an outline (free Brushes, Stage 9), any edge at any angle, to the same rules: its slab outside its edge, each end on a corner
 * carried on by the mitre's reach (`thick × tan(turn / 2)`: at a square corner the thickness, as a rect's), so the two sides close it outside. Not where
 * the edge across the corner has a doorway reaching it, nor where that edge is shared with another room: the end would stand in the doorway,
 * or in that room. A room of several pieces (Stage 11c, a group) is walled as one: the edge across a corner may be another piece's, never a seam
 * between two, and at a corner that juts into the room (the turn to the right) nothing is carried on: the two slabs already meet outside. A face inside the room (a Hole's edge) is drawn away from its middle, its ends as they are.
 */
function outsideOutline(b: EnclosureBrush, w: WallSegment, source: MapSource, thick: number): WallPiece[] | null {
  const edges = enclosureEdges(b);
  const unit = (p: Vec2, q: Vec2): [number, number, number] => {
    const len = Math.hypot(q.x - p.x, q.z - p.z);
    return [(q.x - p.x) / len, (q.z - p.z) / len, len];
  };
  /** How far along edge `e` the point `p` lies, or null off it. */
  const along = (e: { readonly a: Vec2; readonly b: Vec2 }, p: Vec2): number | null => {
    const [ux, uz, len] = unit(e.a, e.b);
    const [dx, dz] = [p.x - e.a.x, p.z - e.a.z];
    const t = dx * ux + dz * uz;
    return Math.abs(dx * uz - dz * ux) < LEVEL_EPS && t > -LEVEL_EPS && t < len + LEVEL_EPS ? t : null;
  };
  const k = edges.findIndex((e) => along(e, w.a) !== null && along(e, w.b) !== null);
  const mid = { x: (w.a.x + w.b.x) / 2, z: (w.a.z + w.b.z) / 2 };
  if (k < 0) {
    const [ux, uz] = unit(w.a, w.b);
    const o = brushPolygon(b);
    const c = o.reduce((s, p) => ({ x: s.x + p.x / o.length, z: s.z + p.z / o.length }), { x: 0, z: 0 });
    const off = (((mid.x - c.x) * uz - (mid.z - c.z) * ux >= 0 ? 1 : -1) * thick) / 2;
    const out = (p: Vec2): Vec2 => ({ x: p.x + uz * off, z: p.z - ux * off });
    return [{ a: out(w.a), b: out(w.b), bottom: w.bottom, top: w.top }];
  }
  const edge = edges[k]!;
  const [ux, uz, len] = unit(edge.a, edge.b);
  // Out of an anticlockwise outline: to the right of the edge.
  const [nx, nz] = [uz, -ux];
  if (roomBeyond(source, b, { x: mid.x + nx * LEVEL_EPS, z: mid.z + nz * LEVEL_EPS }, w)) return null;
  const forward = along(edge, w.b)! > along(edge, w.a)! ? 1 : -1;
  /** In a room of several pieces: the edge that goes on round it from its corner `p`, whichever piece's, or undefined (its Wall goes on from the middle of an edge). */
  const acrossCorner = (p: Vec2, dir: number): (typeof edges)[number] | undefined =>
    roomPieces(source.brushes, b)
      .flatMap((o) => (o === b ? edges : enclosureEdges(o)))
      .find((e) => {
        const at = dir < 0 ? e.b : e.a;
        if (e === edge || Math.abs(at.x - p.x) > LEVEL_EPS || Math.abs(at.z - p.z) > LEVEL_EPS) return false;
        const [vx, vz, reach] = unit(e.a, e.b);
        const beside = Math.min(0.25, reach / 2) * dir;
        const out = { x: p.x + vx * beside + vz * LEVEL_EPS, z: p.z + vz * beside - vx * LEVEL_EPS };
        return !roomPieces(source.brushes, b).some((o) => inEnclosure(o, out.x, out.z));
      });
  /** The end at `p`, `dir` (along the edge) the way out of the Wall there: how far it is carried on, and its nudge over which heights. */
  const endOf = (p: Vec2, dir: number): { on: number; nudge: number; range: [number, number] | null } => {
    const t = along(edge, p)!;
    const corner = dir < 0 ? t < LEVEL_EPS : t > len - LEVEL_EPS;
    if (!corner) {
      // A jamb: a Passage beyond it, in the doorway, whose side Wall stands on this end, square to the edge.
      const probe = { x: p.x + ux * dir * 0.25 + nx * 0.25, z: p.z + uz * dir * 0.25 + nz * 0.25 };
      for (const o of source.brushes) {
        if (o === b || o.kind !== 'enclosure' || !inEnclosure(o, probe.x, probe.z)) continue;
        const square = enclosureEdges(o).some((f) => {
          const [vx, vz] = unit(f.a, f.b);
          return Math.abs(vx * ux + vz * uz) < 1e-3 && along(f, p) !== null;
        });
        if (square) return { on: 0, nudge: -DOORWAY_NUDGE, range: [o.y - BELOW, enclosureTop(o, source.levels) ?? o.y] };
      }
      return { on: 0, nudge: 0, range: null };
    }
    const next = b.group === undefined ? edges[(k + (dir < 0 ? edges.length - 1 : 1)) % edges.length]! : acrossCorner(p, dir);
    if (!next) return { on: 0, nudge: 0, range: null };
    const [vx, vz, reach] = unit(next.a, next.b);
    // A rock's corner, in a room of several pieces.
    if (b.group !== undefined && (ux * vz - uz * vx) * dir <= 0) return { on: 0, nudge: 0, range: null };
    if ((next.door ?? 0) >= reach - 2 * thick - LEVEL_EPS) {
      // A Passage's end at a doorway into a Hall (Stage 12: on its slanted side): the Hall's side runs on past this Wall's outer face, so the end is nudged into the Hall, as a rect's.
      const beyond = { x: p.x + nx * thick, z: p.z + nz * thick };
      const hall = source.brushes.find(
        (o): o is EnclosureBrush =>
          o !== b && o.kind === 'enclosure' && inEnclosure(o, p.x + ux * dir * 0.25 - nx * 0.25, p.z + uz * dir * 0.25 - nz * 0.25) && enclosureEdges(o).some((f) => along(f, p) !== null && along(f, beyond) !== null),
      );
      return hall ? { on: 0, nudge: DOORWAY_NUDGE, range: [hall.y - BELOW, enclosureTop(hall, source.levels) ?? hall.y] } : { on: 0, nudge: 0, range: null };
    }
    // Just out of the next edge, a little way along it from this corner.
    const beside = Math.min(0.25, reach / 2) * dir;
    if (roomBeyond(source, b, { x: p.x + vx * beside + vz * LEVEL_EPS, z: p.z + vz * beside - vx * LEVEL_EPS }, w)) return { on: 0, nudge: 0, range: null };
    return { on: dir < 0 ? mitreReach(edge.b, edge.a, next.a, 2 * thick) : mitreReach(edge.a, edge.b, next.b, 2 * thick), nudge: 0, range: null };
  };
  const ea = endOf(w.a, -forward);
  const eb = endOf(w.b, forward);
  const at = (p: Vec2, dir: number, by: number): Vec2 => ({ x: p.x + ux * dir * by + (nx * thick) / 2, z: p.z + uz * dir * by + (nz * thick) / 2 });
  // Cut the heights at the nudges' ranges, as a rect's.
  const cuts = [w.bottom, w.top, ...[ea.range, eb.range].flatMap((r) => r ?? [])].filter((y) => y >= w.bottom && y <= w.top).sort((p, q) => p - q);
  const pieces: WallPiece[] = [];
  for (let m = 0; m + 1 < cuts.length; m++) {
    const [bottom, top] = [cuts[m]!, cuts[m + 1]!];
    if (top - bottom < LEVEL_EPS) continue;
    const y = (bottom + top) / 2;
    const by = (e: typeof ea) => e.on + (e.range !== null && y > e.range[0] && y < e.range[1] ? e.nudge : 0);
    pieces.push({ a: at(w.a, -forward, by(ea)), b: at(w.b, forward, by(eb)), bottom, top, shade: { a: at(w.a, -forward, 0), b: at(w.b, forward, 0) } });
  }
  return pieces;
}

/**
 * Wall `w`'s run `a` to `b` (heights `bottom` to `top`, `thick` thick) in pieces, each with the height it is drawn down to. Where a Wall's foot
 * stands over lava (the floor beside it, on either side and within its height, is a lava Walk Surface lower than the foot: a Hall's Enclosure
 * Wall, standing from a metre under its floor, over the end of a river or the length of a trough, the lava 4 m down) the piece is drawn down to
 * that lava's height, so no gap shows under it. Render only: the Simulation's Wall is as the compiler stood it. Null when no piece reaches lava
 * (every Wall of a map with none), so such a Wall is drawn whole, as it was.
 */
function overLava(draft: DraftMap, a: Vec2, b: Vec2, bottom: number, top: number, thick: number): { a: Vec2; b: Vec2; bottom: number; top?: number }[] | null {
  const { map, arena } = draft;
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  if (len < LEVEL_EPS) return null;
  const pieces = Math.max(1, Math.round(len / BANK_PIECE));
  const [nx, nz] = [-(b.z - a.z) / len, (b.x - a.x) / len];
  const reach = thick / 2 + BANK_PROBE;
  const downs: number[] = [];
  let any = false;
  for (let n = 0; n < pieces; n++) {
    const t = (n + 0.5) / pieces;
    let down = bottom;
    for (const side of [-1, 1]) {
      const x = a.x + (b.x - a.x) * t + nx * reach * side;
      const z = a.z + (b.z - a.z) * t + nz * reach * side;
      // The highest floor under the Wall's top there: if it is lava below the foot, the Wall stands over lava.
      let best: { y: number; lava: boolean } | null = null;
      for (const j of surfacesAt(arena, x, z)) {
        // Not a roof (the Hall's own ceiling, which lies over the lava at the Wall's top and is no floor to stand on).
        if (map.walk[j]!.roof) continue;
        const y = surfaceHeight(arena, j, x, z);
        if (y <= top + LEVEL_EPS && (best === null || y > best.y)) best = { y, lava: !!map.walk[j]!.lava };
      }
      if (best?.lava && best.y < down - LEVEL_EPS) down = best.y;
    }
    downs.push(down);
    if (down < bottom) any = true;
  }
  if (!any) return null;
  const out: { a: Vec2; b: Vec2; bottom: number; top?: number }[] = [];
  const at = (t: number): Vec2 => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
  // A run drawn lower than its neighbour also reaches `thick` into it, under the neighbour's foot only, so no slit shows down the corner where
  // the run's end meets a pit's bank (the bank stands on the piece boundary, edge on to the gap a butt joint leaves).
  const over = thick / len;
  for (let n = 0; n < pieces; ) {
    let m = n + 1;
    while (m < pieces && downs[m] === downs[n]) m++;
    const down = downs[n]!;
    out.push({ a: at(n / pieces), b: at(m / pieces), bottom: down });
    if (n > 0 && downs[n - 1]! > down) out.push({ a: at(Math.max(0, n / pieces - over)), b: at(n / pieces), bottom: down, top: downs[n - 1]! });
    if (m < pieces && downs[m]! > down) out.push({ a: at(m / pieces), b: at(Math.min(1, m / pieces + over)), bottom: down, top: downs[m]! });
    n = m;
  }
  return out;
}

/**
 * How low (m) the side of Ramp `r`'s wedge from `p` to `q` (two corners on one edge of its rect) is drawn: `BELOW` under the lowest of the
 * floors beneath that edge, either side of it (each probe's highest floor no higher than the foot; not the Ramp's own slope, a roof or the
 * abyss), and never higher than `BELOW` under the foot. Render only, as `overLava`: the Simulation's skirt is as the compiler stood it.
 */
function wedgeBottom(draft: DraftMap, r: RampBrush, p: THREE.Vector3, q: THREE.Vector3): number {
  const { map, arena } = draft;
  const len = Math.hypot(q.x - p.x, q.z - p.z);
  const pieces = Math.max(1, Math.round(len / BANK_PIECE));
  const [nx, nz] = [-(q.z - p.z) / len, (q.x - p.x) / len];
  let low = r.lo;
  for (let n = 0; n < pieces; n++) {
    const t = (n + 0.5) / pieces;
    for (const side of [-1, 1]) {
      const x = p.x + (q.x - p.x) * t + nx * BANK_PROBE * side;
      const z = p.z + (q.z - p.z) * t + nz * BANK_PROBE * side;
      let best = -Infinity;
      for (const j of surfacesAt(arena, x, z)) {
        const w = map.walk[j]!;
        if (w.roof || w.abyss || draft.surfaceBrush[j] === r.id) continue;
        const y = surfaceHeight(arena, j, x, z);
        if (y <= r.lo + LEVEL_EPS && y > best) best = y;
      }
      if (best > -Infinity && best < low) low = best;
    }
  }
  return low - BELOW;
}

/** What draws a Block in place of `mapModel`'s box, by Brush id: a `room`'s Blender model, which may be seen into (a barred cell), or a kit's `pillar`, which stands on the highest floor beside it. */
export type DressedBlocks = ReadonlyMap<string, 'room' | 'pillar'>;

/**
 * What lies under a dressed Block. The compiler lays no floor under a Block and stands no face against one, as its box hides both; what draws a dressed one need not.
 * A room's gets the lowest floor beside it, carried on under it, and the sides of what stands higher or lower round it. A pillar gets a base, from the lowest floor beside it up to the
 * highest, where its foot stands (`Reader.floorsAround`): a pit's rim. Render only, and not for the camera, which the whole Block stops.
 */
function underBlock(buckets: MeshBuckets, draft: DraftMap, b: BlockBrush, kind: 'room' | 'pillar', look: MaterialLook, lookOf: (id: string) => MaterialLook, slab: (id: string, y: number) => boolean): void {
  const { map, arena } = draft;
  const { x0, z0, x1, z1 } = b.rect;
  /** The floors at (x, z) under the Block's top, lowest first. */
  const floorsAt = (x: number, z: number) =>
    surfacesAt(arena, x, z)
      .filter((j) => !map.walk[j]!.roof && !map.walk[j]!.abyss)
      .map((j) => ({ y: surfaceHeight(arena, j, x, z), id: draft.surfaceBrush[j]!, deadly: !!(map.walk[j]!.lava || map.walk[j]!.water) }))
      .filter((f) => f.y < b.top - 1)
      .sort((p, q) => p.y - q.y);
  const lowest = <T extends { readonly y: number }>(list: readonly T[]): T | undefined => list.reduce<T | undefined>((a, f) => (!a || f.y < a.y ? f : a), undefined);
  const corners = [{ x: x0, z: z0 }, { x: x1, z: z0 }, { x: x1, z: z1 }, { x: x0, z: z1 }];
  const lay = (as: MaterialLook, y: number) => buckets.polygon(as, corners.map((c) => ({ x: c.x, y, z: c.z })).reverse());
  if (kind === 'pillar') {
    const [cx, cz] = [(x0 + x1) / 2, (z0 + z1) / 2];
    // As far out as the kit looks for the floor it stands the pillar on.
    const [rx, rz] = [(x1 - x0) / 2 + 0.3, (z1 - z0) / 2 + 0.3];
    const beside = [[rx, 0], [-rx, 0], [0, rz], [0, -rz]].flatMap(([dx, dz]) => floorsAt(cx + dx!, cz + dz!));
    const low = lowest(beside);
    if (!low) return;
    const high = beside.reduce((a, f) => (f.y > a.y ? f : a));
    if (high.y > low.y + LEVEL_EPS) buckets.box(look, x0, low.y - BELOW, z0, x1, high.y, z1);
    else if (!high.deadly) lay(lookOf(high.id), high.y);
    return;
  }
  // The solid floor along each side, in pieces.
  const pieces = corners.flatMap((p, k) => {
    const q = corners[(k + 1) % 4]!;
    const len = Math.hypot(q.x - p.x, q.z - p.z);
    const n = Math.max(1, Math.round(len / BANK_PIECE));
    const [ox, oz] = [((q.z - p.z) / len) * BANK_PROBE, (-(q.x - p.x) / len) * BANK_PROBE];
    const at = (t: number) => ({ x: p.x + (q.x - p.x) * t, z: p.z + (q.z - p.z) * t });
    return Array.from({ length: n }, (_, m) => {
      const c = at((m + 0.5) / n);
      const floor = floorsAt(c.x + ox, c.z + oz).find((f) => !slab(f.id, f.y));
      return { a: at(m / n), b: at((m + 1) / n), floor };
    });
  });
  const ground = lowest(pieces.flatMap((p) => (p.floor && !p.floor.deadly ? [p.floor] : [])));
  if (!ground) return;
  lay(lookOf(ground.id), ground.y);
  for (const { a, b: c, floor } of pieces) {
    if (!floor || Math.abs(floor.y - ground.y) < LEVEL_EPS) continue;
    const [lo, hi] = floor.y > ground.y ? [ground.y, floor.y] : [floor.y, ground.y];
    buckets.quad(sideLook(lookOf(floor.y > ground.y ? floor.id : ground.id)), { ...a, y: lo }, { ...c, y: lo }, { ...c, y: hi }, { ...a, y: hi });
  }
}

/**
 * The model of `source` as compiled (`draft`, from `compileDraft(source, …)`): a group of one mesh per material, the torches' lights, and its sky.
 * The Blocks named in `hidden` (Brush ids) are not drawn, nor the Walls they stand: something else draws them (a Delver Floor's cage, as bars). Nor are
 * those in `dressed` (a room's Blender model or a theme's kit draws them, `roomArt.ts`, `kitModel.ts`), but they still stop the camera, and what their boxes would hide is laid (`underBlock`). `deadly`: what lava's floor is drawn as (a castle's pits, `themeLook.ts`);
 * `surface`: the height it is drawn at (burning oil's), which stops no camera.
 */
export function mapModel(source: MapSource, draft: DraftMap, hidden: ReadonlySet<string> = new Set(), dressed: DressedBlocks = new Map(), deadly: MaterialLook = HAZARD_LOOKS.lava, surface: (x: number, z: number, y: number) => number = (_x, _z, y) => y): THREE.Group {
  const buckets = new MeshBuckets();
  // What the camera stops at (`cameraSolidsOf`), laid beside the meshes.
  const solid = new MeshBuckets();
  const both = {
    polygon: (look: MaterialLook, points: readonly THREE.Vector3Like[]) => (buckets.polygon(look, points), solid.polygon(look, points)),
    quad: (look: MaterialLook, a: THREE.Vector3Like, b: THREE.Vector3Like, c: THREE.Vector3Like, d: THREE.Vector3Like) => (buckets.quad(look, a, b, c, d), solid.quad(look, a, b, c, d)),
  };
  const brushes = new Map<string, Brush>(source.brushes.filter((b) => !(b.kind === 'block' && (hidden.has(b.id) || dressed.has(b.id)))).map((b) => [b.id, b]));
  const lookOf = (id: string) => {
    const b = brushes.get(id);
    return b ? brushLook(b, source) : MATERIAL_LOOKS.stone;
  };
  const { map } = draft;

  // The floors: each Walk Surface in its Brush's material, a Hazard's (and any deadly floor's) in its own look; a Deck's as a slab.
  map.walk.forEach((w, i) => {
    const owner = brushes.get(draft.surfaceBrush[i]!);
    const look = w.lava ? deadly : w.water ? HAZARD_LOOKS.water : w.abyss ? HAZARD_LOOKS.abyss : lookOf(draft.surfaceBrush[i]!);
    const slab = !!owner && isSlab(owner, w.points[0]!.y);
    // A Ramp's slope is drawn as stairs below, not as a plane.
    if (w.lava) {
      const n = w.points.length;
      const y = w.points[0]!.y;
      const drawn = surface(w.points.reduce((a, p) => a + p.x, 0) / n, w.points.reduce((a, p) => a + p.z, 0) / n, y);
      buckets.polygon(look, drawn === y ? w.points : w.points.map((p) => ({ x: p.x, y: drawn, z: p.z })));
      solid.polygon(look, w.points);
    } else if (!(slab && w.roof) && owner?.kind !== 'ramp') both.polygon(look, w.points);
    if (!slab) return;
    if (w.roof) {
      // A roof: its slab stands over it, its underside (the ceiling seen from inside) on the Walk Surface itself.
      const over = w.points.map((p) => ({ x: p.x, y: p.y + DECK_SLAB, z: p.z }));
      both.polygon(look, [...w.points].reverse());
      both.polygon(look, over);
      w.points.forEach((p, k) => {
        const q = w.points[(k + 1) % w.points.length]!;
        // Nor a side between two pieces of one room (Stage 11c): its edge would show as a line across the ceiling.
        if (owner.kind === 'enclosure' && owner.group !== undefined && onSeam(source.brushes, owner, p, q)) return;
        both.quad(look, over[k]!, over[(k + 1) % over.length]!, q, p);
      });
      return;
    }
    const under = w.points.map((p) => ({ x: p.x, y: p.y - DECK_SLAB, z: p.z }));
    both.polygon(look, [...under].reverse());
    w.points.forEach((p, k) => {
      const q = w.points[(k + 1) % w.points.length]!;
      both.quad(look, p, q, under[(k + 1) % under.length]!, under[k]!);
    });
  });

  // The banks: where a floor's edge drops to lower floor with no Wall the compiler stood there (a bank over lava, a step lower than a step
  // up), its side down to the floor beyond, so no gap shows under it. Not a Ramp's (its wedge) nor a Deck's (its slab, over open space).
  map.walk.forEach((w, i) => {
    const owner = brushes.get(draft.surfaceBrush[i]!);
    if (!owner || owner.kind === 'ramp' || isSlab(owner, w.points[0]!.y) || w.lava || w.water || w.abyss) return;
    const look = sideLook(lookOf(owner.id));
    const cx = w.points.reduce((t, p) => t + p.x, 0) / w.points.length;
    const cz = w.points.reduce((t, p) => t + p.z, 0) / w.points.length;
    w.points.forEach((p, k) => {
      const q = w.points[(k + 1) % w.points.length]!;
      const len = Math.hypot(q.x - p.x, q.z - p.z);
      // Out of the surface, across this edge.
      let [nx, nz] = [(q.z - p.z) / len, -(q.x - p.x) / len];
      if (nx * ((p.x + q.x) / 2 - cx) + nz * ((p.z + q.z) / 2 - cz) < 0) [nx, nz] = [-nx, -nz];
      const pieces = Math.max(1, Math.round(len / BANK_PIECE));
      let run: { from: number; to: number; down: number } | null = null;
      const flush = () => {
        if (!run) return;
        const a = run.from / pieces;
        const b = run.to / pieces;
        const at = (t: number, y: number) => ({ x: p.x + (q.x - p.x) * t, y, z: p.z + (q.z - p.z) * t });
        both.quad(look, at(a, p.y + (q.y - p.y) * a), at(b, p.y + (q.y - p.y) * b), at(b, run.down), at(a, run.down));
        run = null;
      };
      for (let n = 0; n < pieces; n++) {
        const t = (n + 0.5) / pieces;
        const x = p.x + (q.x - p.x) * t + nx * BANK_PROBE;
        const z = p.z + (q.z - p.z) * t + nz * BANK_PROBE;
        const y = p.y + (q.y - p.y) * t;
        // Not a roof or a Deck over it (a Hall's ceiling over its lava pit, a gallery): a slab stands no side down to this floor.
        const beyond = surfacesAt(draft.arena, x, z)
          .filter((j) => {
            if (j === i || map.walk[j]!.roof) return false;
            const o = brushes.get(draft.surfaceBrush[j]!);
            const h = surfaceHeight(draft.arena, j, x, z);
            return !(o && isSlab(o, h) && h > y + LEVEL_EPS);
          })
          .map((j) => surfaceHeight(draft.arena, j, x, z));
        const below = beyond.filter((h) => h < y - LEVEL_EPS);
        // Nothing beyond (the field's edge), or floor beyond at this height or higher (whose own side, or a Wall, stands there): no bank.
        const down = beyond.length === 0 || beyond.some((h) => h >= y - LEVEL_EPS) ? null : Math.max(...below);
        if (down !== null && run && run.down === down && run.to === n) run.to = n + 1;
        else {
          flush();
          if (down !== null) run = { from: n, to: n + 1, down };
        }
      }
      flush();
    });
  });

  // The Walls the compiler stood, as boxes on their lines (the field's edge is open ground; a Ramp's skirt is drawn as its wedge below).
  // An Enclosure's sides are drawn first, so a face that one of them already holds (a roof's edge over a doorway's lintel) is not drawn again.
  const sides = map.walls.filter((w, i) => brushes.get(draft.wallBrush[i]!)?.kind === 'enclosure' && isEnclosureSide(w.id));
  // Every Wall box as drawn, and each Block's sides, for the shade where they meet floor and ceiling.
  const shaded: ShadedWall[] = [];
  const hasLava = map.walk.some((w) => w.lava);
  /** A Wall's box; `seeThrough`: one the camera looks through (a Rail, a low Wall); `shade`: the ends its shade stops at (its own). */
  const wall = (look: MaterialLook, a: Vec2, b: Vec2, bottom: number, top: number, thick: number, seeThrough = false, shade: { readonly a: Vec2; readonly b: Vec2 } = { a, b }) => {
    // A Wall standing over lava is drawn down to it, in pieces (`overLava`).
    for (const p of (hasLava ? overLava(draft, a, b, bottom, top, thick) : null) ?? [{ a, b, bottom, top }]) {
      buckets.slab(look, p.a, p.b, p.bottom, p.top ?? top, thick);
      if (!seeThrough) solid.slab(look, p.a, p.b, p.bottom, p.top ?? top, thick);
      const same = (u: Vec2, v: Vec2) => u.x === v.x && u.z === v.z;
      shaded.push({ a: same(p.a, a) ? shade.a : p.a, b: same(p.b, b) ? shade.b : p.b, bottom: p.bottom, top: p.top ?? top, thick });
    }
  };
  // Each Brush's Walls, for the mitre where a free Brush's faces meet (`mitreFace`).
  const facesOf = new Map<string, WallSegment[]>();
  const slantedFaces = new Set<string>();
  map.walls.forEach((w, i) => {
    if (w.a.x !== w.b.x && w.a.z !== w.b.z) slantedFaces.add(draft.wallBrush[i]!);
    const list = facesOf.get(draft.wallBrush[i]!);
    if (list) list.push(w);
    else facesOf.set(draft.wallBrush[i]!, [w]);
  });
  map.walls.forEach((w, i) => {
    const id = draft.wallBrush[i]!;
    const owner = brushes.get(id);
    if (!owner) return;
    if (owner.kind === 'ramp' && isSkirt(w.id, owner.id)) return;
    const thick = owner.kind === 'wall' || owner.kind === 'enclosure' ? THICKNESS.wall : owner.kind === 'rail' || owner.kind === 'ramp' ? THICKNESS.rail : THICKNESS.face;
    // An Enclosure's face (under its floor's edge, as at a doorway into a Gallery's Deck; a roof's edge): none where one of the Enclosures'
    // sides holds it, and its top just under the floor it reaches, which may lie on both sides of its line (the Deck's beyond the doorway).
    const face = owner.kind === 'enclosure' && !isEnclosureSide(w.id);
    if (face && sides.some((e) => holds(e, w))) return;
    const drawn = face ? { ...w, top: w.top - DOORWAY_NUDGE } : w;
    // The camera looks over and through a Rail and a low Wall (a balustrade), as it always has; a face of any height stops it.
    const seeThrough = owner.kind === 'rail' || owner.kind === 'ramp' || (owner.kind === 'wall' && w.top - w.bottom < MIN_WALL_HEIGHT);
    if (owner.kind === 'ramp') {
      // A Ramp's rail stops just short of each end, where it meets a Hall's Wall at a sloped Passage's mouth (or a Deck's side at a Gallery's head).
      const len = Math.hypot(w.b.x - w.a.x, w.b.z - w.a.z) || 1;
      const [ux, uz] = [((w.b.x - w.a.x) / len) * DOORWAY_NUDGE, ((w.b.z - w.a.z) / len) * DOORWAY_NUDGE];
      wall(lookOf(id), { x: w.a.x + ux, z: w.a.z + uz }, { x: w.b.x - ux, z: w.b.z - uz }, w.bottom, w.top, thick, seeThrough);
      return;
    }
    if ((owner.kind === 'wall' || owner.kind === 'rail') && owner.via !== undefined) {
      // A polyline's leg, lengthened at each corner it turns at so the outer corner closes.
      const [a, b] = mitred(owner, w, thick);
      wall(lookOf(id), a, b, w.bottom, w.top, thick, seeThrough);
      return;
    }
    if (owner.kind !== 'wall' && owner.kind !== 'rail' && owner.kind !== 'enclosure' && (isFree(owner) || slantedFaces.has(id))) {
      // A face of a free Brush, or of one with a face off the axes (a rect Platform a free Hole bites): mitred where it meets another of its
      // owner's faces, both of the two at a corner, so it closes.
      const [a, b] = mitreFace(w, facesOf.get(id) ?? [], thick);
      wall(lookOf(id), a, b, w.bottom, w.top, thick, seeThrough);
      return;
    }
    const out = owner.kind === 'enclosure' ? outsideEnclosure(owner, drawn, source, thick) : null;
    if (out) for (const p of out) wall(lookOf(id), p.a, p.b, p.bottom, p.top, thick, false, p.shade);
    else wall(lookOf(id), drawn.a, drawn.b, drawn.bottom, drawn.top, thick, seeThrough);
  });

  for (const b of source.brushes) {
    const by = dressed.get(b.id);
    if (b.kind === 'block' && by) {
      solid.box(MATERIAL_LOOKS.stone, b.rect.x0, Math.min(-BELOW, source.levels[0]! - BELOW), b.rect.z0, b.rect.x1, b.top, b.rect.z1);
      underBlock(buckets, draft, b, by, brushLook(b, source), lookOf, (id, y) => {
        const o = brushes.get(id);
        return !!o && isSlab(o, y);
      });
    }
    if (!brushes.has(b.id)) continue;
    const look = brushLook(b, source);
    // A Block from its floor (the map's lowest level: a Block stands only on a map of one) or the Simulation's -1 m, whichever is lower, to its top.
    if (b.kind === 'block') {
      const { x0, z0, x1, z1 } = b.rect;
      const bottom = Math.min(-BELOW, source.levels[0]! - BELOW);
      buckets.box(look, x0, bottom, z0, x1, b.top, z1);
      solid.box(look, x0, bottom, z0, x1, b.top, z1);
      const corners = [{ x: x0, z: z0 }, { x: x1, z: z0 }, { x: x1, z: z1 }, { x: x0, z: z1 }];
      const centre = { x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
      corners.forEach((a, k) => shaded.push({ a, b: corners[(k + 1) % 4]!, bottom, top: b.top, thick: 0, centre }));
    }
    if (b.kind !== 'ramp') continue;
    // A Ramp's wedge: each long side up to the slope, its head's end up to its top and its foot's end up to its foot, each from under the
    // floor beneath it (`wedgeBottom`): a Ramp whose foot stands over a lower floor (a level 1 to 2 Ramp in a room floored at 0) is solid
    // down to it, as the compiler's skirt and foot face are (which are not drawn: this wedge stands in their place).
    // Each slice (a rect Ramp is one) between its foot's two corners and its head's, each pair in the same order along its two sides.
    const slices: { foot: [THREE.Vector3, THREE.Vector3]; head: [THREE.Vector3, THREE.Vector3] }[] = isFreeRamp(b)
      ? b.left.slice(1).map((_, i) => {
          const v = (p: { x: number; z: number }, y: number) => new THREE.Vector3(p.x, y, p.z);
          const [y0, y1] = [rampHeight(b, i), rampHeight(b, i + 1)];
          return { foot: [v(b.left[i]!, y0), v(b.right[i]!, y0)], head: [v(b.left[i + 1]!, y1), v(b.right[i + 1]!, y1)] };
        })
      : [rampCorners(b)];
    const down = (p: THREE.Vector3, y: number) => new THREE.Vector3(p.x, y, p.z);
    // A quad a-b-c-d, wound to face `n`. The camera meets the stairs as drawn: a tread stands at most a riser (`STEP_RISE`, 0.25 m) over
    // the slope, under where the camera's pivot is pulled down from (0.3 m over the feet, `placeThirdPersonCamera`).
    const facing = (a: THREE.Vector3, bb: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, n: THREE.Vector3) => {
      const normal = new THREE.Vector3().subVectors(bb, a).cross(new THREE.Vector3().subVectors(c, a));
      if (normal.dot(n) >= 0) both.quad(look, a, bb, c, d);
      else both.quad(look, d, c, bb, a);
    };
    const up = new THREE.Vector3(0, 1, 0);
    slices.forEach(({ foot, head }) => {
      const [lo, hi] = [foot[0].y, head[0].y];
      // Drawn as stairs (the walk surface stays a slope for collision and pathing): each step's tread, its riser, and its side from the wedge's bottom.
      const steps = stairCount(lo, hi, STEP_RISE);
      const at = (k: 0 | 1, t: number, y: number) => new THREE.Vector3(foot[k].x + (head[k].x - foot[k].x) * t, y, foot[k].z + (head[k].z - foot[k].z) * t);
      const yb = [0, 1].map((k) => wedgeBottom(draft, b, foot[k]!, head[k]!)) as [number, number];
      const run = new THREE.Vector3().subVectors(head[0], foot[0]).add(new THREE.Vector3().subVectors(head[1], foot[1])).setY(0).normalize();
      for (let n = 0; n < steps; n++) {
        const [t0, t1] = [n / steps, (n + 1) / steps];
        const top = lo + ((n + 1) / steps) * (hi - lo);
        const prev = lo + (n / steps) * (hi - lo);
        facing(at(0, t0, top), at(1, t0, top), at(1, t1, top), at(0, t1, top), up);
        facing(at(0, t0, prev), at(1, t0, prev), at(1, t0, top), at(0, t0, top), run.clone().negate());
        for (const k of [0, 1] as const) {
          // Out of the slice across its side k: away from the other side.
          const o = k === 0 ? 1 : 0;
          const out = new THREE.Vector3().subVectors(at(k, (t0 + t1) / 2, 0), at(o, (t0 + t1) / 2, 0)).setY(0).normalize();
          facing(at(k, t0, yb[k]), at(k, t1, yb[k]), at(k, t1, top), at(k, t0, top), out);
        }
      }
    });
    const { head } = slices[slices.length - 1]!;
    const { foot } = slices[0]!;
    const yh = wedgeBottom(draft, b, head[0], head[1]);
    both.quad(look, down(head[0], yh), down(head[1], yh), head[1], head[0]);
    const yf = wedgeBottom(draft, b, foot[1], foot[0]);
    both.quad(look, down(foot[1], yf), down(foot[0], yf), foot[0], foot[1]);
  }

  // The ground beyond the field: four strips round it at the ground's height (the first Floor's; else the lowest walkable floor's), in its material.
  const groundBrush = groundOf(source);
  const safe = map.walk.filter((w) => !w.lava && !w.water && !w.abyss).flatMap((w) => w.points.map((p) => p.y));
  const groundY = (groundBrush?.kind === 'floor' ? groundBrush.y : safe.length > 0 ? Math.min(...safe) : 0) - BEYOND_DROP;
  const ground = MATERIAL_LOOKS[groundBrush ? materialOf(groundBrush, source) : 'grass'];
  const h = source.size / 2;
  const far = h + BEYOND;
  const v = (x: number, z: number) => ({ x, y: groundY, z });
  buckets.quad(ground, v(-far, -far), v(far, -far), v(far, -h), v(-far, -h));
  buckets.quad(ground, v(-far, h), v(far, h), v(far, far), v(-far, far));
  buckets.quad(ground, v(-far, -h), v(-h, -h), v(-h, h), v(-far, h));
  buckets.quad(ground, v(h, -h), v(far, -h), v(far, h), v(h, h));

  // Each prop stands on the floor nearest under the height it names (the level it was placed at), as an Objective does: a tree placed while
  // editing the keep's level but out on the field stands on the ground, one on a Ramp on its slope.
  const props = (source.look?.props ?? []).map((p) => {
    const under = surfacesAt(draft.arena, p.x, p.z)
      .map((j) => surfaceHeight(draft.arena, j, p.x, p.z))
      .filter((y) => y <= p.y + LEVEL_EPS);
    return under.length > 0 ? { ...p, y: Math.max(...under) } : p;
  });
  const lights = placeProps(props, buckets);
  const root = new THREE.Group();
  root.name = MAP_MODEL_ROOT;
  // The shade where Walls meet floor and ceiling: none on deadly ground; a roof's ceiling is its own underside, a Deck's its slab's.
  const shade = seamShade(
    draft.arena,
    shaded,
    (i) => !!(map.walk[i]!.lava || map.walk[i]!.water || map.walk[i]!.abyss),
    (i) => {
      const w = map.walk[i]!;
      if (w.roof) return 0;
      const owner = brushes.get(draft.surfaceBrush[i]!);
      return owner && isSlab(owner, w.points[0]!.y) ? DECK_SLAB : null;
    },
  );
  root.add(...buckets.meshes(), ...(shade ? [shade] : []), ...lights);
  root.userData = { sky: source.look?.sky ?? 'dusk' };
  solidsOf.set(root, solid.positions());
  return root;
}

/** Kept off the model's `userData`, which a `.glb` export would write out. */
const solidsOf = new WeakMap<THREE.Object3D, Float32Array>();

/**
 * What the camera stops at in a model `mapModel` made (by its root): every face as drawn (floors, slabs, banks, Wall boxes, Blocks, Ramps'
 * stairs and wedges), less what it looks through (Rails, a Ramp's rail, Walls under `MIN_WALL_HEIGHT`) and what is not a solid (props,
 * the seam shade, the ground beyond the field). Corners, 9 numbers a triangle. Undefined for any other model (one read from a `.glb`).
 */
export const cameraSolidsOf = (model: THREE.Object3D): Float32Array | undefined => solidsOf.get(model);

/** The model as a `.glb` file (binary glTF), what Save writes to `public/models/arenas/battle_<map>.glb`. */
export async function exportMapModel(model: THREE.Object3D): Promise<ArrayBuffer> {
  const out = await new GLTFExporter().parseAsync(model, { binary: true, onlyVisible: true });
  if (!(out instanceof ArrayBuffer)) throw new Error('GLTFExporter did not give a binary file');
  return out;
}
