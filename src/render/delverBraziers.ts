/**
 * A Delver Floor's braziers (render-only, docs/plans/delver-feature-audit.md, item 3): a bowl of coals on a tripod at the corners of what a Hall holds, so its shape is read from
 * the door: a bridge's ends, a Lava Bridge's island, a lava pit's corners, a Deck's far end, each side of a dais, a pit's corners, a split's edge, an Uphill's landings and a
 * Spiral's corner landings; and a sconce on the inward face of each pillar. They are only drawn (a body walks through one), so each stands where nobody has a reason to walk:
 * in a corner, against a wall or at the very end of an edge, never in a doorway's lane, on a Ramp, in lava or near a marker. Their flames light the Floor as its sconces do
 * (`delverTorches`, `delverGlow`). Pure: the same plan gives the same braziers. Never in the compiled map, the Tuning Data hash or the Simulation.
 */
import * as THREE from 'three';
import { MATERIAL_LOOKS, PROP_LOOKS, type MaterialLook } from '../mapEditor/look';
import type { Rect, Side } from '../map/source';
import { surfaceHeight, surfacesAt } from '../sim';
import { onPiece } from '../sim/delver/geometry';
import type { DelverHall, DelverHallKind, FloorPlan } from '../sim/delver/plan';
import type { ArenaGeometry } from '../tuning';
import { BLACK_IRON, BRASS, FLAME_COLOUR, FLAME_HEIGHT, FLAME_LOOK, FLAME_OUT, type Flame, type Sconce } from './delverTorches';
import type { Fittings } from './fittings';
import { MeshBuckets } from './meshBuckets';

/** A brazier: its flame, and the floor it stands on (m). */
export interface Brazier extends Flame {
  readonly floor: number;
}

/** How high (m) a brazier's flame burns over its floor, and how far its feet reach. */
const BRAZIER_HEIGHT = 1.05;
export const BRAZIER_R = 0.32;
/** How far (m) in from a wall or an edge one stands. */
const INSET = 0.55;
/** It keeps this far (m) from a doorway's lane, which runs `LANE` m into the Hall, from a Ramp and from lava. */
const LANE = 3;
const LANE_PAD = 0.5;
const RAMP_PAD = 0.35;
/** ... and from each marker (a post, a spawn, a fire, a pedestal, a cache, the Boss). */
export const BRAZIER_MARKER = 1.4;
/** Two of them are at least this far apart (m), and one from a wall's sconce. */
const APART = 2.4;
const SCONCE_APART = 1.1;
/** Heights this close (m) are one floor. */
const EPS = 0.04;

interface Spot {
  readonly x: number;
  readonly z: number;
  /** The height (m) of the floor meant. */
  readonly y: number;
}

const inside = (r: Rect, x: number, z: number, pad = 0): boolean => x > r.x0 - pad && x < r.x1 + pad && z > r.z0 - pad && z < r.z1 + pad;

/** `r`'s four corners, `d` m in from both its edges (out of it, for a negative `d`). */
const corners = (r: Rect, d: number): { x: number; z: number }[] => [
  { x: r.x0 + d, z: r.z0 + d },
  { x: r.x1 - d, z: r.z0 + d },
  { x: r.x1 - d, z: r.z1 - d },
  { x: r.x0 + d, z: r.z1 - d },
];

/** The two ends of side `d` of `r`, `INSET` in from it and from the sides it meets. */
function endsOf(r: Rect, d: Side): { x: number; z: number }[] {
  const x = d === 'e' ? r.x1 - INSET : r.x0 + INSET;
  const z = d === 'n' ? r.z1 - INSET : r.z0 + INSET;
  return d === 'n' || d === 's' ? [{ x: r.x0 + INSET, z }, { x: r.x1 - INSET, z }] : [{ x, z: r.z0 + INSET }, { x, z: r.z1 - INSET }];
}

const OPPOSITE: Readonly<Record<Side, Side>> = { n: 's', s: 'n', e: 'w', w: 'e' };

/** Where braziers are wanted in Hall `h`, by what it holds, before anything is kept clear. */
function wanted(h: DelverHall): Spot[] {
  const out: Spot[] = [];
  const add = (at: readonly { x: number; z: number }[], y: number) => out.push(...at.map((p) => ({ x: p.x, z: p.z, y })));
  const g = h.gallery;
  if (g) {
    // The end of the Deck away from its Ramp, at its open edge, and each corner it turns.
    const inner = endsOf(g.deck, OPPOSITE[g.side]);
    const [end, far] = g.up === 'e' || g.up === 'n' ? [inner[1]!, inner[0]!] : [inner[0]!, inner[1]!];
    const step = 1.5 / Math.max(1.5, Math.hypot(far.x - end.x, far.z - end.z));
    // Or, where a sconce hangs there, a little way back along the edge (never both: they would stand too close).
    add([end, { x: end.x + (far.x - end.x) * step, z: end.z + (far.z - end.z) * step }], g.y);
    for (const d of g.wrap?.decks ?? []) add(corners(h.rect, INSET).filter((p) => inside(d, p.x, p.z)), g.y);
  }
  const f = h.feature;
  if (f?.kind === 'dais') {
    const r = f.rect;
    const beyond = INSET + 0.1;
    add(
      f.side === 'n' || f.side === 's'
        ? [r.x0 - beyond, r.x1 + beyond].map((x) => ({ x, z: f.side === 'n' ? h.rect.z1 - INSET : h.rect.z0 + INSET }))
        : [r.z0 - beyond, r.z1 + beyond].map((z) => ({ x: f.side === 'e' ? h.rect.x1 - INSET : h.rect.x0 + INSET, z })),
      h.y,
    );
  }
  if (f?.kind === 'pit') {
    if (!f.round) add(corners(f.pit, INSET), h.y);
    add(corners(h.rect, INSET), f.rim);
  }
  if (f?.kind === 'split') {
    // At the ends of each edge, on the tier above it: against the side walls.
    f.tiers.forEach((t, k) => {
      for (const o of [f.tiers[k - 1], f.tiers[k + 1]]) if (o && o.y < t.y) add(endsOf(t.rect, f.axis === 'x' ? (o.rect.x0 < t.rect.x0 ? 'w' : 'e') : o.rect.z0 < t.rect.z0 ? 's' : 'n'), t.y);
    });
  }
  if (f?.kind === 'uphill') {
    add(endsOf(f.high, OPPOSITE[f.up]), h.y);
    add(endsOf(f.low, f.up), f.steps[0]!.lo);
  }
  if (f?.kind === 'spiral') for (const l of f.landings) add(corners(h.rect, INSET).filter((p) => inside(l.rect, p.x, p.z)), l.y);
  const lava = h.lava;
  if (lava?.kind === 'river') {
    // Beside each bridge's two mouths, on the banks: one at each, across the bridge from the other.
    lava.bridges.forEach((b) => {
      // A slanted bridge's mouths are narrower than its bounds, so its braziers stand clear of them all the same.
      add(corners(b, -INSET).filter((_, k) => k % 2 === 0), h.y);
    });
  }
  if (lava?.kind === 'pit') for (const r of lava.rects) add(corners(r, -INSET), h.y);
  if (lava?.kind === 'cross' && lava.plaza) add(corners(lava.plaza, INSET - 0.1), h.y);
  return out;
}

/** The braziers of Floor `plan` in `arena` (its compiled geometry), clear of `sconces` (its wall flames). */
export function braziersOf(plan: FloorPlan, arena: ArenaGeometry, sconces: readonly Flame[] = [], colours: Readonly<Record<DelverHallKind, number>> = FLAME_COLOUR): Brazier[] {
  const out: Brazier[] = [];
  const m = plan.markers;
  const spots = [...m.fires, ...m.pedestals, ...m.spawns, ...m.posts, ...(m.caches ?? []), ...(m.boss ? [m.boss] : []), ...(m.prisoners ?? []).flatMap((p) => [p.exit, p.post]), ...(m.mirror ? [{ hall: m.mirror.hall, y: m.mirror.y, x: (m.mirror.zone.x0 + m.mirror.zone.x1) / 2, z: (m.mirror.zone.z0 + m.mirror.zone.z1) / 2 }] : [])];
  const lanes = plan.passages.flatMap((p) => {
    const lane = (hall: number, last: boolean) => {
      const q = last ? p.pieces[p.pieces.length - 1]! : p.pieces[0]!;
      const side = last ? q.to : q.from;
      const r = q.rect;
      const y = last ? p.yb : p.ya;
      const rect: Rect = side === 'n' ? { ...r, z0: r.z1, z1: r.z1 + LANE } : side === 's' ? { ...r, z1: r.z0, z0: r.z0 - LANE } : side === 'e' ? { ...r, x0: r.x1, x1: r.x1 + LANE } : { ...r, x1: r.x0, x0: r.x0 - LANE };
      return { hall, rect, y };
    };
    return [lane(p.a, false), lane(p.b, true)];
  });
  const pieces = plan.passages.flatMap((p) => p.pieces);
  /** Whether the floor under a brazier at (x, z) is flat, whole and at height `y`. */
  const stands = (x: number, z: number, y: number): boolean =>
    [[0, 0], [BRAZIER_R, 0], [-BRAZIER_R, 0], [0, BRAZIER_R], [0, -BRAZIER_R]].every(([ox, oz]) => surfacesAt(arena, x + ox!, z + oz!).some((j) => Math.abs(surfaceHeight(arena, j, x + ox!, z + oz!) - y) < EPS && !arena.walk[j]!.lava));

  plan.halls.forEach((h, hi) => {
    const f = h.feature;
    const ramps: Rect[] = [...(f?.steps ?? []).map((s) => s.rect), ...(h.gallery ? [h.gallery.ramp] : [])];
    const holes: Rect[] = (h.lava?.outlines ?? []).some((o) => o.length > 0) ? [] : [...(h.lava?.rects ?? [])];
    for (const s of wanted(h)) {
      const { x, z, y } = s;
      if (!stands(x, z, y)) continue;
      if (ramps.some((r) => inside(r, x, z, RAMP_PAD)) || holes.some((r) => inside(r, x, z, BRAZIER_R))) continue;
      if ([...h.pillars, ...h.solids].some((r) => inside(r, x, z, BRAZIER_R + 0.1))) continue;
      if (lanes.some((l) => l.hall === hi && Math.abs(l.y - y) < 1.5 && inside(l.rect, x, z, LANE_PAD)) || pieces.some((q) => onPiece(q, x, z, LANE_PAD))) continue;
      if (spots.some((p) => p.hall === hi && Math.hypot(p.x - x, p.z - z) < BRAZIER_MARKER) || (m.stairs.hall === hi && inside(m.stairs.zone, x, z, 1))) continue;
      const near = (o: Flame, d: number) => Math.hypot(o.x - x, o.z - z) < d && Math.abs(o.y - y) < 3;
      if (sconces.some((o) => near(o, SCONCE_APART)) || out.some((o) => near(o, APART))) continue;
      out.push({ x, z, y: y + BRAZIER_HEIGHT, floor: y, colour: colours[h.kind] });
    }
  });
  return out;
}

/** A sconce on each pillar's face toward its Hall's middle (the way it stands farther off), over the floor there; none on cover or a diamond's edge. */
export function pillarSconcesOf(plan: FloorPlan, arena: ArenaGeometry, colours: Readonly<Record<DelverHallKind, number>> = FLAME_COLOUR): Sconce[] {
  return plan.halls.flatMap((h): Sconce[] => {
    if (h.cover || h.pillarShape === 'diamond') return [];
    return h.pillars.flatMap((p): Sconce[] => {
      const [cx, cz] = [(p.x0 + p.x1) / 2, (p.z0 + p.z1) / 2];
      const [dx, dz] = [h.cx - cx, h.cz - cz];
      const [nx, nz] = Math.abs(dx) > Math.abs(dz) ? [Math.sign(dx), 0] : [0, Math.sign(dz) || 1];
      const x = cx + nx * ((p.x1 - p.x0) / 2 + FLAME_OUT);
      const z = cz + nz * ((p.z1 - p.z0) / 2 + FLAME_OUT);
      const ys = surfacesAt(arena, x, z).filter((j) => !arena.walk[j]!.lava).map((j) => surfaceHeight(arena, j, x, z)).filter((y) => y < h.top - 0.5);
      return ys.length === 0 ? [] : [{ x, y: Math.max(...ys) + FLAME_HEIGHT, z, nx, nz, colour: colours[h.kind] }];
    });
  });
}

/** The braziers' meshes, one per material, made as `fittings` says. */
export function brazierMeshes(braziers: readonly Brazier[], fittings: Fittings = 'iron'): THREE.Mesh[] {
  const buckets = new MeshBuckets();
  BOWLS[fittings](buckets, braziers);
  return buckets.meshes();
}

const BOWLS: Readonly<Record<Fittings, (buckets: MeshBuckets, braziers: readonly Brazier[]) => void>> = { iron: ironTripods, palace: brassBowls, frost: stoneBowls };

/** A square bowl of black stone, bound in iron, with a cold flame in it. */
function stoneBowls(buckets: MeshBuckets, braziers: readonly Brazier[]): void {
  const box = new THREE.BoxGeometry(1, 1, 1);
  const bowl = new THREE.CylinderGeometry(0.42, 0.24, 0.4, 4, 1).rotateY(Math.PI / 4);
  const tongue = new THREE.OctahedronGeometry(1);
  for (const b of braziers) {
    const place = (x: number, y: number, z: number, sx: number, sy: number, sz = sx) => new THREE.Matrix4().makeTranslation(b.x + x, b.floor + y, b.z + z).multiply(new THREE.Matrix4().makeScale(sx, sy, sz));
    buckets.geometry(BLACK_STONE, box, place(0, 0.08, 0, 0.46, 0.16));
    buckets.geometry(BLACK_STONE, box, place(0, 0.32, 0, 0.26, 0.34));
    buckets.geometry(BLACK_STONE, bowl, place(0, 0.68, 0, 1, 1));
    buckets.geometry(BLACK_IRON, box, place(0, 0.86, 0, 0.62, 0.05));
    const look = FLAME_LOOK[b.colour] ?? PROP_LOOKS.fire;
    buckets.geometry(look, tongue, place(0, 0.9, 0, 0.24, 0.04));
    buckets.geometry(look, tongue, place(0, 1.12, 0, 0.13, 0.3));
    buckets.geometry(look, tongue, place(0.12, 1.02, -0.08, 0.07, 0.17));
  }
  for (const g of [box, bowl, tongue]) g.dispose();
}
const BLACK_STONE: MaterialLook = { name: 'Map_CrystalBlack', colour: 0x4a5260 };

/** A wide brass bowl on a turned stem. */
function brassBowls(buckets: MeshBuckets, braziers: readonly Brazier[]): void {
  const turned = [[0.24, 0.0], [0.24, 0.06], [0.07, 0.14], [0.05, 0.34], [0.1, 0.42], [0.05, 0.5], [0.12, 0.66], [0.34, 0.8], [0.38, 0.93], [0.3, 0.9]].map(([x, y]) => new THREE.Vector2(x, y));
  const stand = new THREE.LatheGeometry(turned, 8);
  const tongue = new THREE.OctahedronGeometry(1);
  for (const b of braziers) {
    buckets.geometry(BRASS, stand, new THREE.Matrix4().makeTranslation(b.x, b.floor, b.z));
    const look = FLAME_LOOK[b.colour] ?? PROP_LOOKS.fire;
    const place = (x: number, y: number, z: number, sx: number, sy: number) => new THREE.Matrix4().makeTranslation(b.x + x, b.floor + y, b.z + z).multiply(new THREE.Matrix4().makeScale(sx, sy, sx));
    buckets.geometry(MATERIAL_LOOKS.glow, tongue, place(0, 0.9, 0, 0.3, 0.05));
    buckets.geometry(look, tongue, place(0, 1.1, 0, 0.12, 0.3));
    buckets.geometry(look, tongue, place(0.13, 1.0, -0.07, 0.07, 0.17));
  }
  stand.dispose();
  tongue.dispose();
}

/** Three legs, a bowl, its coals and a flame. */
function ironTripods(buckets: MeshBuckets, braziers: readonly Brazier[]): void {
  const leg = new THREE.CylinderGeometry(0.03, 0.04, 0.86, 4);
  const bowl = new THREE.CylinderGeometry(0.32, 0.14, 0.24, 8);
  const flame = new THREE.OctahedronGeometry(1);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1);
  const at = new THREE.Vector3();
  for (const b of braziers) {
    for (let k = 0; k < 3; k++) {
      const a = (k * 2 * Math.PI) / 3 + 0.4;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      buckets.geometry(MATERIAL_LOOKS.metal, leg, m.compose(at.set(b.x + c * 0.17, b.floor + 0.4, b.z + s * 0.17), q.setFromUnitVectors(up, new THREE.Vector3(-c * 0.3, 1, -s * 0.3).normalize()), one));
    }
    buckets.geometry(MATERIAL_LOOKS.metal, bowl, m.makeTranslation(b.x, b.floor + 0.8, b.z));
    const look = FLAME_LOOK[b.colour] ?? PROP_LOOKS.fire;
    q.identity();
    buckets.geometry(MATERIAL_LOOKS.glow, flame, m.compose(at.set(b.x, b.floor + 0.92, b.z), q, new THREE.Vector3(0.26, 0.06, 0.26)));
    buckets.geometry(look, flame, m.compose(at.set(b.x, b.floor + 1.1, b.z), q, new THREE.Vector3(0.12, 0.3, 0.12)));
    buckets.geometry(look, flame, m.compose(at.set(b.x + 0.12, b.floor + 1.0, b.z - 0.07), q, new THREE.Vector3(0.07, 0.17, 0.07)));
  }
  leg.dispose();
  bowl.dispose();
  flame.dispose();
}
