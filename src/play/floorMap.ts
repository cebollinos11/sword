/**
 * The Floor Map screen's layout and key (docs/plans/delver.md, Stage 5): pure and render only. It reads the Floor's plan and its Reveal and
 * builds positions and marks; `floorMapView.ts` draws them.
 */
import { inDuel, traitorOf, type FighterState, type MatchState } from '../sim';
import { gateOpen } from '../sim/delverRun';
import { fullReveal, isRevealed } from '../sim/delver/reveal';
import { lavaShapesOf, type FloorPlan } from '../sim/delver/plan';
import { isFree } from '../map/source';
import { delverDoorStubs, delverMapMarks, type DelverMapMark, type DelverMapStatus } from '../render/delverMapMarks';
import { minimapHeading } from '../render/minimap';

/** The key that shows or hides the map, by `KeyboardEvent.code`. */
export const MAP_KEY = 'KeyM';

/** What a key press asks of the map: toggle it, close it (Escape, while open), or nothing (null). */
export function mapKeyAction(code: string, open: boolean): 'toggle' | 'close' | null {
  if (code === MAP_KEY) return 'toggle';
  return code === 'Escape' && open ? 'close' : null;
}

/**
 * One revealed Hall or Passage on the Delver Floor Map: a rect in 0 to 1 of a square board (y down). `hall` marks a Hall, `kind` its kind.
 * With `outline` (free Brushes, Stage 10: a polygon Hall) its corners on the board are drawn in place of the rect, which is their bounds.
 */
export interface DelverMapRect {
  readonly hall: boolean;
  readonly kind?: string;
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly outline?: readonly { readonly x: number; readonly y: number }[];
}

/** A revealed Hall's lava rect (Stage 7d) on the board, in 0 to 1 as `DelverMapRect`: drawn in lava orange over the Hall's floor. */
export interface DelverMapLava {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  /** A drawn room's free pool (free Brushes, Stage 5): its outline's corners on the board, drawn in place of the rect (its bounds). */
  readonly points?: readonly { readonly x: number; readonly y: number }[];
}

/** An unexplored doorway's stub on the board (`delverDoorStubs`): `edge` is the board edge of it against its Hall, the end it fades away from. */
export interface DelverMapDoor {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly edge: 'top' | 'bottom' | 'left' | 'right';
  /** A diagonal Passage's (free Brushes, Stage 12): its line on the board and its half width, the rect then its bounds (`DelverDoorStub.slant`). */
  readonly slant?: { readonly from: { readonly x: number; readonly y: number }; readonly to: { readonly x: number; readonly y: number }; readonly half: number };
}

/** The board edge a world side lands on: up is +z, +x to the left. */
const BOARD_EDGE = { n: 'top', s: 'bottom', e: 'left', w: 'right' } as const;

/** A marker of a revealed Hall, placed on the board. */
export type DelverMapPlaced = DelverMapMark & { readonly bx: number; readonly by: number };

/** A living party Fighter as an arrow on the board: `dx` and `dy` the unit heading (y down). */
export interface DelverMapArrow {
  readonly fighter: number;
  readonly me: boolean;
  readonly bx: number;
  readonly by: number;
  readonly dx: number;
  readonly dy: number;
}

export interface DelverMapLayout {
  readonly rects: readonly DelverMapRect[];
  /** The lava of the revealed Halls (none for an unrevealed Hall). */
  readonly lava: readonly DelverMapLava[];
  readonly doors: readonly DelverMapDoor[];
  readonly marks: readonly DelverMapPlaced[];
  readonly arrows: readonly DelverMapArrow[];
}

/** The fewest metres the board spans, so a Floor with one Hall revealed shows a small map that grows, not one Hall filling the board. */
export const DELVER_MAP_MIN_SPAN = 40;
/** The share of the board left empty round the map's edge. */
const BOARD_MARGIN = 0.06;

/**
 * The Delver Floor Map (docs/plans/delver.md, Stage 5): only the Halls and Passages `revealed` holds (a Hall as each of its `rects`, so an L or a ring shows its shape and no solid or pillar, or as its `outline`, and its lava rects, Stage 7d; a Passage as each of its pieces' rects; an unexplored doorway of a revealed Hall as a stub, `delverDoorStubs`), scaled to fit a square board and centred
 * (`DELVER_MAP_MIN_SPAN` metres at the least), turned as the Battle's minimap is (up is +z, +x to the left: the way the camera looks at the
 * Floor's start, so the map is the world seen from above, not its mirror). With the markers of the revealed Halls (`delverMapMarks`) and an
 * arrow for each living Team 0 Fighter, Fighter `me` marked. Unrevealed space draws nothing. Pure; the Match is never changed.
 */
export function delverMapLayout(plan: FloorPlan, revealed: readonly number[], fighters: readonly FighterState[], me: number, status: DelverMapStatus): DelverMapLayout {
  const seen = revealedRects(plan, revealed);
  const frame = delverMapFrame(plan, revealed);
  if (!frame) return { rects: [], lava: [], doors: [], marks: [], arrows: [] };
  const stubs = delverDoorStubs(plan, revealed);
  const bx = (x: number) => boardX(frame, x);
  const by = (z: number) => boardY(frame, z);
  const rects = seen.map(
    (r): DelverMapRect => ({
      hall: r.hall,
      ...(r.kind === undefined ? {} : { kind: r.kind }),
      x0: bx(r.rect.x1),
      y0: by(r.rect.z1),
      x1: bx(r.rect.x0),
      y1: by(r.rect.z0),
      ...(r.outline === undefined ? {} : { outline: r.outline.map((p) => ({ x: bx(p.x), y: by(p.z) })) }),
    }),
  );
  const lava = plan.halls.flatMap((h, i): DelverMapLava[] => {
    if (!isRevealed(revealed, i)) return [];
    // A drawn room with a free lava Brush, or a rolled Hall's free lava (free Brushes, Stage 7): each pool by its shape (`lavaShapesOf`).
    if ((h.feature?.kind === 'room' && h.feature.brushes.some((b) => b.kind === 'hazard' && isFree(b))) || h.lava?.outlines?.some((o) => o.length > 0))
      return lavaShapesOf(h).map((ps) => {
        const points = ps.map((p) => ({ x: bx(p.x), y: by(p.z) }));
        const xs = points.map((p) => p.x);
        const ys = points.map((p) => p.y);
        return { x0: Math.max(...xs), y0: Math.max(...ys), x1: Math.min(...xs), y1: Math.min(...ys), points };
      });
    return (h.lava?.rects ?? []).map((r) => ({ x0: bx(r.x1), y0: by(r.z1), x1: bx(r.x0), y1: by(r.z0) }));
  });
  const board = (p: { readonly x: number; readonly z: number }) => ({ x: bx(p.x), y: by(p.z) });
  const doors = stubs.map((d): DelverMapDoor => ({ x0: bx(d.rect.x1), y0: by(d.rect.z1), x1: bx(d.rect.x0), y1: by(d.rect.z0), edge: BOARD_EDGE[d.toward], ...(d.slant ? { slant: { from: board(d.slant.from), to: board(d.slant.to), half: d.slant.half * frame.scale } } : {}) }));
  const marks = delverMapMarks(plan, revealed, status, me).map((m): DelverMapPlaced => ({ ...m, bx: bx(m.x), by: by(m.z) }));
  const arrows: DelverMapArrow[] = [];
  fighters.forEach((f, i) => {
    // The party's living Fighters, and a traitor's own (`me` on Team 1, docs/plans/delver.md, Stage 8a).
    if ((f.team !== 0 && i !== me) || !inDuel(f) || f.hp <= 0) return;
    const d = minimapHeading(f.facing);
    arrows.push({ fighter: i, me: i === me, bx: bx(f.position.x), by: by(f.position.z), dx: d.x, dy: d.y });
  });
  return { rects, lava, doors, marks, arrows };
}

/** A revealed place to draw: a rect, or (a polygon Hall) its outline with `rect` its bounds. */
interface Seen {
  readonly rect: FloorPlan['halls'][number]['rect'];
  readonly hall: boolean;
  readonly kind?: string;
  readonly outline?: FloorPlan['halls'][number]['outline'];
}

/** The revealed Halls' rects (a polygon Hall's outline, once) and Passages' pieces' rects. */
function revealedRects(plan: FloorPlan, revealed: readonly number[]): Seen[] {
  const seen: Seen[] = [];
  plan.halls.forEach((h, i) => {
    if (!isRevealed(revealed, i)) return;
    if (h.outline) seen.push({ rect: h.rect, hall: true, kind: h.kind, outline: h.outline });
    else for (const rect of h.rects) seen.push({ rect, hall: true, kind: h.kind });
  });
  plan.passages.forEach((p, i) => isRevealed(revealed, plan.halls.length + i) && p.pieces.forEach((piece) => seen.push({ rect: piece.rect, hall: false, ...(piece.outline ? { outline: piece.outline } : {}) })));
  return seen;
}

/** Where the Floor Map's board puts the world (`delverMapFrame`): a point (x, z) at (0.5 + (-x - cx) × scale, 0.5 + (-z - cy) × scale). */
export interface DelverMapFrame {
  readonly cx: number;
  readonly cy: number;
  readonly scale: number;
}

/**
 * The frame of `delverMapLayout`'s board for `revealed`: the revealed space (its doorway stubs too, so none runs off the board) centred and scaled
 * to fit, `DELVER_MAP_MIN_SPAN` metres at the least, in the map's own axes (mx = -x, my = -z). Null with nothing revealed.
 */
export function delverMapFrame(plan: FloorPlan, revealed: readonly number[]): DelverMapFrame | null {
  const seen = revealedRects(plan, revealed);
  if (seen.length === 0) return null;
  const all = [...seen.map((r) => r.rect), ...delverDoorStubs(plan, revealed).map((d) => d.rect)];
  const x0 = Math.min(...all.map((r) => -r.x1));
  const x1 = Math.max(...all.map((r) => -r.x0));
  const y0 = Math.min(...all.map((r) => -r.z1));
  const y1 = Math.max(...all.map((r) => -r.z0));
  const span = Math.max(x1 - x0, y1 - y0, DELVER_MAP_MIN_SPAN);
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, scale: (1 - 2 * BOARD_MARGIN) / span };
}

/** The board's x (0 to 1, left to right) of world x in `frame`. */
export const boardX = (frame: DelverMapFrame, x: number): number => 0.5 + (-x - frame.cx) * frame.scale;
/** The board's y (0 to 1, top to bottom) of world z in `frame`. */
export const boardY = (frame: DelverMapFrame, z: number): number => 0.5 + (-z - frame.cy) * frame.scale;

/**
 * The Reveal the local view of a Delver Run shows Fighter `me`: the party's (`RunState.revealed`), or for a traitor (`me` in a traitor's slot,
 * docs/plans/delver.md, Stage 8a) the whole Floor, with no fog. Render only.
 */
export function viewReveal(match: MatchState, plan: FloorPlan, me: number): readonly number[] {
  return traitorOf(match.config, me) >= 0 ? fullReveal(plan) : match.delver!.revealed;
}

/** What a Delver Run's markers depend on, from its Match and the Floor's plan: whether the gate is open, the fires' use and the pickups lying. Pure. */
export function delverMapStatus(match: MatchState, plan: FloorPlan): DelverMapStatus {
  const run = match.delver!;
  return { gateOpen: match.duel.crowd ? gateOpen(plan, match.duel.crowd, run.unlocked) : true, restUsed: run.restUsed, pickups: run.pickups };
}
