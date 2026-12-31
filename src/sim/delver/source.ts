/**
 * A Delver Floor as a Map Source (docs/plans/delver.md, Stage 1): the plan's Halls and Passages written as Brushes, so that
 * `compileMap` and the Map Editor take a Floor as they take any Battle map. The Map Source format does not change: the Delver
 * markers stay in the `FloorPlan`, and the source carries them only for the eye (Objective D at the Entrance, E at the Stairs,
 * and render-only props). The Simulation never reads a marker back from a map file.
 *
 * Pure: whole and half metres only, but a free pillar's corners and a cover piece's top (free Brushes, Stage 6), a free lava piece's (Stage 7) and a free dais's, spiral
 * gallery's, ring gallery's and round pit's corners (Stage 8), on the vertex step; a free Hall's Enclosure is its outline (Stage 11a); every list in the plan's fixed order.
 */
import { enclosureTop, withOutline, withStrip, type BlockBrush, type Brush, type Doors, type GroundPoint, type MapSource, type Rect, type Side, type SourceProp } from '../../map/source';
import { OCTAGON_CUT } from './dims';
import { floorTheme } from './theme';
import { boundsOf, flatOf, outlinePieces } from './geometry';
import { hallBase, PASSAGE_STOREY, type DelverHall, type DelverPassage, type FloorPlan } from './plan';

/** A doorway wider than any end edge, so that it is cut to the whole of it (free Brushes, Stage 12). */
const ANGLED_DOOR = 8;

/** A Floor's Battle map name: `delver<floor>s<seed>`, within `MAX_MAP_NAME`. */
export const floorName = (seed: number, floor: number, gallery = false): string => `delver${floor}${gallery ? 'g' : 's'}${seed >>> 0}`;

/** The Brush id of piece `k` (from 0, in order from `a`) of Passage `p`: the Passage's own id when it has one piece, else `<id>-<k>`. */
/** The id of Hall `hall`'s solid `n` and pillar `n` as Blocks (the Brush ids `floorSource` writes). */
export const solidId = (hall: Pick<DelverHall, 'id'>, n: number): string => `${hall.id}-solid${n}`;
export const pillarId = (hall: Pick<DelverHall, 'id'>, n: number): string => `${hall.id}-pillar${n}`;
/** The Brush id of Hall `hall`'s cover piece `n` (free Brushes, Stage 6), a Wall. */
export const coverId = (hall: Pick<DelverHall, 'id'>, n: number): string => `${hall.id}-cover${n}`;

/**
 * A free pillar's corners (free Brushes, Stage 6) in its square `q`: an octagon (each corner cut `OCTAGON_CUT` along both sides) or a diamond (the
 * square's sides' middles). Anticlockwise from the south, on the vertex step.
 */
export function pillarOutline(q: Rect, shape: 'octagon' | 'diamond'): GroundPoint[] {
  const [mx, mz] = [(q.x0 + q.x1) / 2, (q.z0 + q.z1) / 2];
  if (shape === 'diamond') return [{ x: mx, z: q.z0 }, { x: q.x1, z: mz }, { x: mx, z: q.z1 }, { x: q.x0, z: mz }];
  const c = OCTAGON_CUT;
  return [
    { x: q.x0 + c, z: q.z0 }, { x: q.x1 - c, z: q.z0 }, { x: q.x1, z: q.z0 + c }, { x: q.x1, z: q.z1 - c },
    { x: q.x1 - c, z: q.z1 }, { x: q.x0 + c, z: q.z1 }, { x: q.x0, z: q.z1 - c }, { x: q.x0, z: q.z0 + c },
  ];
}
/** The Brush id of piece `n` of Hall `hall`'s cavern (free Brushes, Stage 11c, from 0 in `outlinePieces`' order): the middle is the Hall's own, the ones round it `<hall>-cave<n>`. */
export const caveId = (hall: Pick<DelverHall, 'id'>, n: number): string => (n === 0 ? hall.id : `${hall.id}-cave${n}`);
export const pieceId = (p: Pick<DelverPassage, 'id' | 'pieces'>, k: number): string => (p.pieces.length === 1 ? p.id : `${p.id}-${k}`);

/** The Brush id of Hall `hall`'s step `n` (a split's, a pit's, a dais's, an Uphill's or a Spiral's Ramp, from 0 in the feature's order). */
export const stepId = (hall: Pick<DelverHall, 'id'>, n: number): string => `${hall.id}-step${n}`;

/** The Brush id of a Spiral's landing `n` (Stage 7f, from 0 in climbing order), and of an Uphill's high landing. */
export const landingId = (hall: Pick<DelverHall, 'id'>, n: number): string => `${hall.id}-landing${n}`;
export const highId = (hall: Pick<DelverHall, 'id'>): string => `${hall.id}-high`;

/** The Brush ids of Hall `hall`'s lava rect `n` (Stage 7d): the Hole in its floor and the lava Hazard under it. */
export const holeId = (hall: Pick<DelverHall, 'id'>, n: number): string => `${hall.id}-hole${n}`;
export const lavaId = (hall: Pick<DelverHall, 'id'>, n: number): string => `${hall.id}-lava${n}`;

/** The heights a drawn room's Brush stands at (Stage 7g), which the source's `levels` must hold. */
function brushHeights(b: Brush): number[] {
  switch (b.kind) {
    case 'platform':
      return [b.top];
    case 'ramp':
      return [b.lo, b.hi];
    case 'rail':
    case 'hole':
    case 'hazard':
    case 'floor':
    case 'deck':
    case 'enclosure':
      return [b.y];
    default:
      return [];
  }
}

/** Whether `name` is a Floor's Battle map name, one `floorName` makes. */
export const isFloorName = (name: string): boolean => /^delver[1-9]\d*[sg]\d+$/.test(name);

/**
 * The Floor's Map Source on a field `fieldSize` m across (the Battle's): the abyss under everything, an Enclosure for each Hall and each
 * piece of each Passage (a turning Passage has several: its legs and corners), a Deck (and a Deck for each wall it wraps onto) and a Ramp for each gallery, then (Stage 7c) each Hall's feature (a split's main tier, a pit's rims, a dais, an Uphill's high landing or a Spiral's landings (Stage 7f), then its step Ramps), then (Stage 7d) each lava Hall's lava (for each lava rect, a Hole in the Hall's floor and then a lava Hazard `LAVA_DEPTH` under it, so every lava edge is an open ledge), a Ramp along each sloped leg, then (Stage 7b) each Hall's
 * Blocks (its solids, which cut its shape out of its rect, and then its pillars), each from the Hall's floor to its ceiling, and the markers for the eye. A Hall with no solid or pillar writes no Block. Levels stand at every height a
 * Brush does; an Enclosure names its `top` only when its roof is not the next level up. A Floor with a gallery or a feature asks for shortcut jump Links. A Hall's Enclosure stands at `hallBase` (a split's lowest tier).
 */
export function floorSource(plan: FloorPlan, fieldSize: number): MapSource {
  const half = fieldSize / 2;
  const { halls: HALL_MATERIAL, passage: passageMaterial, stone } = floorTheme(plan.theme);
  const abyss: Brush = { kind: 'hazard', id: 'abyss', rect: { x0: -half, z0: -half, x1: half, z1: half }, y: -8, hazard: 'abyss' };
  // Each piece of a Passage (a leg or a corner) stands at its lower side's height, roofed over its higher; both its sides open when it is flat, only
  // the low one when it is sloped (the Hall or corner at the high end cuts its own door at that height). The doors of a Passage through a gallery's
  // wall are the Deck's, flat. A one-piece Passage keeps its id; piece k (from 0, in order from `a`) of a turning one is `<id>-<k>`.
  const spans = plan.passages.flatMap((p) =>
    p.pieces.map((q, k) => {
      const lo = Math.min(q.y0, q.y1);
      const hi = Math.max(q.y0, q.y1);
      const width = q.axis === 'x' ? q.rect.z1 - q.rect.z0 : q.rect.x1 - q.rect.x0;
      const doors: Doors = q.y0 === q.y1 ? { [q.from]: width, [q.to]: width } : { [q.y0 < q.y1 ? q.from : q.to]: width };
      return { q, id: pieceId(p, k), lo, hi, top: hi + PASSAGE_STOREY, doors, diagonal: p.shape === 'diagonal' };
    }),
  );
  const heights = new Set<number>([-8, 0, 4]);
  for (const h of plan.halls) {
    heights.add(hallBase(h));
    heights.add(h.y);
    heights.add(h.top);
    if (h.gallery) heights.add(h.gallery.y);
    const f = h.feature;
    if (f?.kind === 'split') for (const t of [...f.tiers, ...(f.landings ?? [])]) heights.add(t.y);
    else if (f?.kind === 'pit') heights.add(f.rim);
    else if (f?.kind === 'dais') for (const y of [f.y, ...(f.rings ?? []).map((ring) => ring.y)]) heights.add(y);
    else if (f?.kind === 'spiral') for (const l of f.landings) heights.add(l.y);
    else if (f?.kind === 'room') for (const b of f.brushes) for (const y of brushHeights(b)) heights.add(y);
    if (h.lava) heights.add(h.lava.y);
  }
  for (const sp of spans) {
    heights.add(sp.lo);
    heights.add(sp.top);
  }
  const levels = [...heights].sort((a, b) => a - b);
  const roof = (y: number, top: number): { top?: number } => (enclosureTop({ y }, levels) === top ? {} : { top });
  const halls: Brush[] = plan.halls.flatMap((h): Brush[] => {
    const hall: Extract<Brush, { kind: 'enclosure' }> = { kind: 'enclosure', id: h.id, rect: h.rect, y: hallBase(h), doors: {}, ...roof(hallBase(h), h.top), material: (h.feature?.kind === 'room' ? h.feature.material : undefined) ?? HALL_MATERIAL[h.kind] };
    // Free Brushes, Stage 11a: a free Hall's doorways are on the edges that face the axes, keyed by their sides as a rect's are.
    if (h.shape !== 'cavern') return [{ ...(h.outline ? withOutline(hall, h.outline) : hall), doors: h.doors }];
    // Free Brushes, Stage 11c: a cavern is its convex pieces, one group. A flat off the middle of its side names no doorway (it would open centred on the flat): the Passage
    // there opens the Wall from its own side, full width. A sloped one that ends high at the Hall cannot, and there the flat is centred (`walkCavern`).
    return outlinePieces(h.outline!).map((o, n): Brush => {
      const doors: Partial<Record<Side, number>> = {};
      for (const side of ['n', 'e', 's', 'w'] as const) {
        const wall = side === 'n' ? h.rect.z1 : side === 's' ? h.rect.z0 : side === 'e' ? h.rect.x1 : h.rect.x0;
        const flat = n > 0 && h.doors[side] !== undefined && o.some((c) => (side === 'n' || side === 's' ? c.z : c.x) === wall) ? flatOf(o, side) : null;
        const [lo, hi] = side === 'n' || side === 's' ? [h.rect.x0, h.rect.x1] : [h.rect.z0, h.rect.z1];
        if (flat && flat[0] + flat[1] === lo + hi) doors[side] = h.doors[side]!;
      }
      return { ...withOutline({ ...hall, id: caveId(h, n), group: h.id }, o), doors };
    });
  });
  const passages: Brush[] = spans.map(({ q, id, lo, top, doors, diagonal }) => {
    const brush: Extract<Brush, { kind: 'enclosure' }> = { kind: 'enclosure', id, rect: q.rect, y: lo, doors, ...roof(lo, top), material: passageMaterial };
    if (!q.outline) return brush;
    // Free Brushes, Stage 12: an angled piece is its outline. A bent Passage's middle opens on its legs by the sides they meet; a diagonal one opens both its end
    // edges (those square to its line), which opens each Hall's slanted Wall with them.
    if (!diagonal) return withOutline({ ...brush, outline: q.outline }, q.outline);
    const ends = q.outline.flatMap((a, k): [string, number][] => {
      const c = q.outline![(k + 1) % q.outline!.length]!;
      const [from, to] = q.line!;
      return (c.x - a.x) * (to.x - from.x) + (c.z - a.z) * (to.z - from.z) === 0 ? [[`${k}`, ANGLED_DOOR]] : [];
    });
    return withOutline({ ...brush, outline: q.outline, doors: Object.fromEntries(ends) }, q.outline);
  });
  const galleryOf = (h: FloorPlan['halls'][number]): Brush[] => {
    const g = h.gallery;
    if (!g) return [];
    return [
      { kind: 'deck', id: `${h.id}-deck`, rect: g.deck, y: g.y, material: 'wood' },
      ...(g.wrap?.decks ?? []).map((rect, n): Brush => ({ kind: 'deck', id: `${h.id}-deck${n + 1}`, rect, y: g.y, material: 'wood' })),
      // Free Brushes, Stage 8 (the remainder): a ring gallery's corner fills, free Decks at its height.
      ...(g.ring ?? []).map((o, n): Brush => withOutline({ kind: 'deck', id: `${h.id}-ring${n}`, rect: g.deck, y: g.y, material: 'wood' } as Extract<Brush, { kind: 'deck' }>, o)),
      // Free Brushes, Stage 11b: and in a round Hall the Deck out to its round wall in each corner turned.
      ...(g.rim ?? []).map((o, n): Brush => withOutline({ kind: 'deck', id: `${h.id}-rim${n}`, rect: g.deck, y: g.y, material: 'wood' } as Extract<Brush, { kind: 'deck' }>, o)),
      // Free Brushes, Stage 8: a spiral gallery's pier and core (Platforms at the Deck's height: from the wall under the Ramp's head, and on the Ramp's inner corners) and its half-turn Ramp.
      ...(g.spiral
        ? [
            { kind: 'platform', id: `${h.id}-pier`, rect: g.spiral.pier, top: g.y, material: stone } as Brush,
            withOutline({ kind: 'platform', id: `${h.id}-core`, rect: g.ramp, top: g.y, material: stone } as Extract<Brush, { kind: 'platform' }>, g.spiral.core),
            withStrip({ kind: 'ramp', id: `${h.id}-ramp`, rect: g.ramp, lo: h.y, hi: g.y, up: g.up, rails: [], material: stone }, g.spiral.left, g.spiral.right),
          ]
        : [{ kind: 'ramp', id: `${h.id}-ramp`, rect: g.ramp, lo: g.base ?? h.y, hi: g.y, up: g.up, rails: [], material: stone } as Brush]),
    ];
  };
  // A gallery over a pit's rim (docs/plans/delver-big-rooms.md) is laid after the rim it stands on.
  const galleries = plan.halls.filter((h) => h.gallery?.base === undefined).flatMap(galleryOf);
  const rimGalleries = plan.halls.filter((h) => h.gallery?.base !== undefined).flatMap(galleryOf);
  // Each Hall's feature (Stage 7c) in index order: a split's main tier, a pit's four rims or a dais, then its steps (`<hall>-step<n>`, Ramps on the lower floor).
  const features: Brush[] = plan.halls.flatMap((h): Brush[] => {
    const f = h.feature;
    if (!f) return [];
    const steps = f.steps.map((s, n): Brush => ({ kind: 'ramp', id: stepId(h, n), rect: s.rect, lo: s.lo, hi: s.hi, up: s.up, rails: [], material: stone }));
    if (f.kind === 'split') {
      const main = f.tiers.find((t) => t.level === h.level)!;
      // Each landing is laid under its upper step too, so that step, whose foot stands over the tier, is solid down to it.
      const landings = (f.landings ?? []).map((l, n): Brush => ({ kind: 'platform', id: `${h.id}-landing${n}`, rect: boundsOf([l, f.steps[2 * n]!]), top: l.y, material: stone }));
      return [{ kind: 'platform', id: `${h.id}-tier`, rect: main.rect, top: h.y, material: HALL_MATERIAL[h.kind] }, ...landings, ...steps];
    }
    if (f.kind === 'pit') {
      const rims = f.rims.map((rect, n): Brush => ({ kind: 'platform', id: `${h.id}-rim${n}`, rect, top: f.rim, material: HALL_MATERIAL[h.kind] }));
      if (!f.round) return [...rims, ...steps];
      // Free Brushes, Stage 8 (the remainder): a round pit's corner fills and its pier (free Platforms at the rim's height), then its curved step (a free Ramp, `<hall>-step0`).
      const platform = (id: string, o: readonly GroundPoint[]): Brush => withOutline({ kind: 'platform', id, rect: f.pit, top: f.rim, material: HALL_MATERIAL[h.kind] } as Extract<Brush, { kind: 'platform' }>, o);
      return [
        ...rims,
        ...f.round.fills.map((o, n) => platform(`${h.id}-rimfill${n}`, o)),
        platform(`${h.id}-rimpier`, f.round.pier),
        withStrip({ kind: 'ramp', id: stepId(h, 0), rect: f.pit, lo: h.y, hi: f.rim, up: 'n', rails: [], material: stone }, f.round.left, f.round.right),
        // The pit floor inside the step, one free Floor laid after it, so no sliver of the step's cut is left there.
        withOutline({ kind: 'floor', id: `${h.id}-pitfloor`, rect: f.pit, y: h.y, material: HALL_MATERIAL[h.kind] } as Extract<Brush, { kind: 'floor' }>, f.round.middle),
      ];
    }
    // Stage 7f. An Uphill: its high landing, then its Ramp from the Enclosure's floor (the low landing) up to it.
    if (f.kind === 'uphill') return [{ kind: 'platform', id: highId(h), rect: f.high, top: h.y, material: HALL_MATERIAL[h.kind] }, ...steps];
    // A Spiral: its landings, each but the last written over the next Ramp's rect too (the Ramp continues its strip at its width), so that Ramp, whose foot
    // stands above the well, is solid down to the well; then its Ramps.
    // Stage 7g: a drawn room's pieces, as the plan placed them (its lava's Holes and Hazards among them, in the room's order).
    if (f.kind === 'room') return [...f.brushes];
    if (f.kind === 'spiral') {
      const under = (n: number) => {
        const a = f.landings[n]!.rect;
        const b = f.steps[n + 1]?.rect;
        return b ? { x0: Math.min(a.x0, b.x0), z0: Math.min(a.z0, b.z0), x1: Math.max(a.x1, b.x1), z1: Math.max(a.z1, b.z1) } : a;
      };
      return [...f.landings.map((l, n): Brush => ({ kind: 'platform', id: landingId(h, n), rect: under(n), top: l.y, material: stone })), ...steps];
    }
    // Free Brushes, Stage 8: a round dais's rings (lowest first, each cut by the next), then a free dais's top on its outline.
    const rings = (f.rings ?? []).map((ring, n): Brush => withOutline({ kind: 'platform', id: `${h.id}-dais-ring${n}`, rect: f.rect, top: ring.y, material: stone }, ring.outline));
    const top: Extract<Brush, { kind: 'platform' }> = { kind: 'platform', id: `${h.id}-dais`, rect: f.rect, top: f.y, material: stone };
    return [...rings, f.outline ? withOutline(top, f.outline) : top, ...steps];
  });
  // Each lava Hall's lava (Stage 7d) in index order: for each rect n, a Hole in the Hall's floor (`<hall>-hole<n>`, at the Hall's height, which takes the floor away from the Enclosure
  // and the Brushes before it) and then the lava Hazard under it (`<hall>-lava<n>`). Soldiers never step onto it (`levels.offDeadly`), so no field joins the lava; a Fighter over the edge dies in it.
  const lava: Brush[] = plan.halls.flatMap((h): Brush[] =>
    (h.lava?.kind === 'room' ? [] : h.lava?.rects ?? []).flatMap((rect, n): Brush[] => {
      // Free Brushes, Stage 7: a free pit, river run or trough is a Hole and a Hazard on one outline (its rect is the outline's bounds).
      const outline = h.lava!.outlines?.[n];
      const hole: Brush = { kind: 'hole', id: holeId(h, n), rect, y: h.y };
      const pool: Brush = { kind: 'hazard', id: lavaId(h, n), rect, y: h.lava!.y, hazard: 'lava' };
      return outline && outline.length > 0 ? [withOutline(hole as Extract<Brush, { kind: 'hole' }>, outline), withOutline(pool as Extract<Brush, { kind: 'hazard' }>, outline)] : [hole, pool];
    }),
  );
  const slopes: Brush[] = spans.flatMap(({ q, id, lo, hi }): Brush[] =>
    lo === hi ? [] : [{ kind: 'ramp', id: `${id}-ramp`, rect: q.rect, lo, hi, up: q.y1 > q.y0 ? q.to : q.from, rails: [], material: stone }],
  );
  // Each Hall in order: its solids (in its material), then its pillars (stone). Each Block's `top` is the Hall's ceiling, which the compiler's Block-in-an-Enclosure rule asks.
  // Free Brushes, Stage 6: an octagonal or diamond pillar is a free Platform to the ceiling instead (the compiler stands it as a Block there), and cover is a
  // free-standing Wall from under the floor (as a face starts) to its top.
  const blocks: Brush[] = plan.halls.flatMap((h): Brush[] => [
    ...h.solids.map((rect, n): BlockBrush => ({ kind: 'block', id: solidId(h, n), rect, top: h.top, material: HALL_MATERIAL[h.kind] })),
    ...h.pillars.map((rect, n): Brush => {
      const piece = h.cover?.[n];
      if (piece) return { kind: 'wall', id: coverId(h, n), a: piece.a, b: piece.b, bottom: h.y - 1, top: piece.top, material: stone };
      if (h.pillarShape) return withOutline({ kind: 'platform', id: pillarId(h, n), rect, top: h.top, material: stone }, pillarOutline(rect, h.pillarShape));
      return { kind: 'block', id: pillarId(h, n), rect, top: h.top, material: stone };
    }),
  ]);

  // Team 0's front rank (z = -front) may not run through a Block (the Battle map's own check). A Floor's Battle never deploys from it, so it is moved off any Block it
  // would cross: the first of 52, 51, 53, 50, ... that crosses none (52, as always, with no Block across it).
  // A drawn room's Blocks (Stage 7g) are among its pieces, so they count too.
  const allBlocks = [...blocks, ...features].filter((b): b is BlockBrush => b.kind === 'block');
  const crosses = (front: number) => allBlocks.some((b) => b.rect.z0 < -front && b.rect.z1 > -front);
  let front = 52;
  for (let d = 1; crosses(front); d++) front = 52 + (d % 2 === 1 ? -(d + 1) >> 1 : d >> 1);

  const entrance = plan.halls[plan.entrance]!;
  const stairs = plan.halls[plan.stairs]!;
  const m = plan.markers;
  const props: SourceProp[] = [
    ...m.fires.map((p, n): SourceProp => ({ id: `fire${n}`, kind: 'torch', x: p.x, z: p.z, y: p.y, turn: 0 })),
    ...m.pedestals.map((p, n): SourceProp => ({ id: `pedestal${n}`, kind: 'crate', x: p.x, z: p.z, y: p.y, turn: 0 })),
    // docs/plans/delver.md, "Dead ends": a cache's crate.
    ...(m.caches ?? []).map((p, n): SourceProp => ({ id: `cache${n}`, kind: 'crate', x: p.x, z: p.z, y: p.y, turn: 0 })),
  ];

  return {
    version: 1,
    name: floorName(plan.seed, plan.floor, plan.gallery),
    size: fieldSize,
    grid: { step: 0.5, cell: 2 },
    levels,
    brushes: [abyss, ...halls, ...passages, ...galleries, ...features, ...rimGalleries, ...lava, ...slopes, ...blocks],
    objectives: [
      { id: 'D', x: entrance.cx, z: entrance.cz, ...(entrance.y === 0 ? {} : { y: entrance.y }), weight: 1, owner: 0, spawn: true },
      { id: 'E', x: stairs.cx, z: stairs.cz, ...(stairs.y === 0 ? {} : { y: stairs.y }), weight: 1, owner: 1, spawn: true },
    ],
    bases: [
      { x: entrance.cx, z: entrance.cz },
      { x: stairs.cx, z: stairs.cz },
    ],
    front,
    armySize: { standard: 50, max: 50 },
    look: { sky: 'crypt', props },
    ...(plan.halls.some((h) => h.gallery || h.feature) ? { shortcuts: true as const } : {}),
  };
}
