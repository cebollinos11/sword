/**
 * A Delver Floor's torchlight (render-only): wall sconces along its Halls' walls and its Passages', each a bracket, a cup and a flame, and
 * a few point lights that follow the camera from flame to flame. A Floor has hundreds of flames and a point light costs every pixel of every
 * surface, so only the `POOL` nearest the camera carry one at a time, the farthest fading out as the next nearest closes on it (no flame's
 * light ever pops), and each flickers. One more light (the lantern, pale and cool, so the shadows it fills stay cold beside the flames) rides just ahead of the camera, so the ground round the party
 * is never black between two sconces. Never in the compiled map, the Tuning Data hash or the Simulation.
 *
 * A Hall's sconces burn in its kind's colour: a cold blue at the Stairs (the way down, seen from the Passage), a blood red at the Boss, gold
 * over the Treasure, the plain warm flame elsewhere.
 */
import * as THREE from 'three';
import { PROP_LOOKS, type MaterialLook } from '../mapEditor/look';
import type { Rect } from '../map/source';
import { surfaceHeight, surfacesAt } from '../sim';
import type { ArenaGeometry } from '../tuning';
import { onPiece } from '../sim/delver/geometry';
import type { FloorDoor } from '../sim/delver/doors';
import type { DelverHall, DelverHallKind, FloorPlan, PassagePiece } from '../sim/delver/plan';
import { DELVER_LOOK, KIT_LIGHTS, type KitLight } from './delverLook';
import { animateHalos, flameHalos } from './flameHalos';
import { coolShadows, halos, torchShadows } from './lightSettings';
import type { Fittings } from './fittings';
import { MeshBuckets } from './meshBuckets';
import { shadedDecay, type TorchShade } from './torchShade';

/** A flame: where it burns (m) and its light's colour. */
export interface Flame {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly colour: number;
}

/** A wall sconce: its flame, and the way it faces (a unit vector on the ground, out of its wall into the room). */
export interface Sconce extends Flame {
  readonly nx: number;
  readonly nz: number;
}

/** How high (m) a sconce's flame burns over the floor under it, and how far (m) from its wall. */
export const FLAME_HEIGHT = 2.35;
export const FLAME_OUT = 0.28;
/** The most metres between two sconces along a Hall's wall, and a Passage's; a wall shorter than `MIN_WALL` has none. */
const HALL_SPACING = 8;
const PASSAGE_SPACING = 9;
const MIN_WALL = 3;
/** A Passage's sconce stands at least this far (m) past a Door, clear of its leaves standing open along the wall. */
const PAST_DOOR = 1.75;
/** No sconce within this (m) of a doorway's edge or a pillar. */
const CLEAR = 0.9;

const WARM = 0xffa050;
export const FLAME_COLOUR: Readonly<Record<DelverHallKind, number>> = {
  Entrance: WARM,
  Fight: WARM,
  Empty: WARM,
  Rest: WARM,
  Treasure: 0xffd060,
  Prisoner: WARM,
  Mirror: 0x6fa8ff,
  Boss: 0xff3020,
  Stairs: 0x6fa8ff,
};
/** A theme's flames, by the kind of Hall, and a Passage's (absent: warm). */
export type FlameColours = Readonly<Record<DelverHallKind, number> & { Passage?: number }>;
export const FLAME_LOOK: Readonly<Record<number, MaterialLook>> = {
  [WARM]: PROP_LOOKS.fire,
  0xffd060: { name: 'Map_FireGold', colour: 0xffe08a, emissive: { colour: 0xffc040, strength: 3 } },
  0xff3020: { name: 'Map_FireBlood', colour: 0xff5a40, emissive: { colour: 0xff2a10, strength: 3 } },
  0x7cb8ff: { name: 'Map_FireFrost', colour: 0xc4e4ff, emissive: { colour: 0x64acff, strength: 3 } },
  0xffdca0: { name: 'Map_FirePale', colour: 0xfff0cc, emissive: { colour: 0xffdc90, strength: 3 } },
  0xc4b0ff: { name: 'Map_FireSeal', colour: 0xece4ff, emissive: { colour: 0xb49cff, strength: 3 } },
  0x4c8c80: { name: 'Map_FireDead', colour: 0x2c5850, emissive: { colour: 0x2c6c5c, strength: 1 } },
  0x5078a8: { name: 'Map_FireDim', colour: 0x7ca4cc, emissive: { colour: 0x4474ac, strength: 1.6 } },
  0x6fa8ff: { name: 'Map_FireCold', colour: 0xa8d0ff, emissive: { colour: 0x5a9cff, strength: 3 } },
};

const inside = (r: Rect, x: number, z: number, pad = 0): boolean => x > r.x0 - pad && x < r.x1 + pad && z > r.z0 - pad && z < r.z1 + pad;

/** A wall seen from above: the segment from (ax, az) to (bx, bz), with its inward normal. */
export interface WallSide {
  readonly ax: number;
  readonly az: number;
  readonly bx: number;
  readonly bz: number;
  readonly nx: number;
  readonly nz: number;
}

/** The edges of a free Hall's outline (free Brushes, Stage 11a; anticlockwise, so its inside is on the left of each) as walls. */
export const outlineSides = (o: readonly { readonly x: number; readonly z: number }[]): WallSide[] =>
  o.map((a, i) => {
    const b = o[(i + 1) % o.length]!;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    return { ax: a.x, az: a.z, bx: b.x, bz: b.z, nx: -(b.z - a.z) / len, nz: (b.x - a.x) / len };
  });

/** Free Brushes, Stage 12: the two walls of an angled piece: the sides of its outline that run along its centre line, facing into it. */
export function angledSides(q: Pick<PassagePiece, 'outline' | 'line'>): WallSide[] {
  const [from, to] = q.line!;
  const [dx, dz] = [to.x - from.x, to.z - from.z];
  return outlineSides(q.outline!).filter((s) => (s.bx - s.ax) * dz - (s.bz - s.az) * dx === 0);
}

/** The four sides of `r`. */
function sides(r: Rect): WallSide[] {
  return [
    { ax: r.x0, az: r.z0, bx: r.x1, bz: r.z0, nx: 0, nz: 1 },
    { ax: r.x0, az: r.z1, bx: r.x1, bz: r.z1, nx: 0, nz: -1 },
    { ax: r.x0, az: r.z0, bx: r.x0, bz: r.z1, nx: 1, nz: 0 },
    { ax: r.x1, az: r.z0, bx: r.x1, bz: r.z1, nx: -1, nz: 0 },
  ];
}

/** What `sconcesOf` reads of a Floor plan: its Halls' kinds, floors, pillars and ceilings, and its Passages (a Duel room's is one Hall, no Passage). */
export interface SconcePlan {
  readonly halls: readonly (Pick<DelverHall, 'kind' | 'rects' | 'outline' | 'pillars' | 'top'> & Partial<Pick<DelverHall, 'solids'>>)[];
  readonly passages: FloorPlan['passages'];
}

/**
 * The sconces of Floor `plan` in `arena` (its compiled geometry): evenly along each wall of each Hall's floor (its outer walls and its solids'
 * faces, or a free Hall's outline, never a doorway, nor beside a pillar), then along the long walls of each straight piece of each Passage, on alternate sides. Each
 * stands over the highest floor under its Hall's roof (a gallery's Deck, a split's tier, a Ramp). One that a Door of `doors` would swing
 * through stands a little farther along. `colours`: its flames' (`themeLook.ts`). Pure: the same plan gives the same sconces.
 */
export function sconcesOf(plan: SconcePlan, arena: ArenaGeometry, doors: readonly FloorDoor[] = [], colours: FlameColours = FLAME_COLOUR): Sconce[] {
  const pieces = plan.passages.flatMap((p) => p.pieces);
  const out: Sconce[] = [];
  const floorUnder = (x: number, z: number, below: number): number | null => {
    const ys = surfacesAt(arena, x, z)
      .map((j) => surfaceHeight(arena, j, x, z))
      .filter((y) => y <= below + 0.05);
    return ys.length > 0 ? Math.max(...ys) : null;
  };
  const place = (x: number, z: number, nx: number, nz: number, below: number, colour: number) => {
    const fx = x + nx * FLAME_OUT;
    const fz = z + nz * FLAME_OUT;
    const y = floorUnder(fx, fz, below);
    if (y !== null) out.push({ x: fx, y: y + FLAME_HEIGHT, z: fz, nx, nz, colour });
  };
  const along = (s: ReturnType<typeof sides>[number], spacing: number, ok: (x: number, z: number) => boolean, put: (x: number, z: number) => void) => {
    const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
    if (len < MIN_WALL) return;
    const n = Math.max(1, Math.round(len / spacing));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const x = s.ax + (s.bx - s.ax) * t;
      const z = s.az + (s.bz - s.az) * t;
      if (ok(x, z)) put(x, z);
    }
  };

  for (const h of plan.halls) {
    const colour = colours[h.kind];
    for (const r of h.rects) {
      for (const s of h.outline ? outlineSides(h.outline) : sides(r)) {
        // A wall, not the seam with another of the Hall's floor rects, nor a doorway (a Passage piece just outside), nor beside a pillar.
        const ok = (x: number, z: number) => {
          const ox = x - s.nx * 0.3;
          const oz = z - s.nz * 0.3;
          // Nor on a magic mirror's pier (docs/plans/mirror.md): its glass is there.
          if (h.kind === 'Mirror' && h.solids?.some((p) => inside(p, ox, oz))) return false;
          const tx = Math.abs(s.nz);
          const tz = s.nx * s.nz > 0 ? -Math.abs(s.nx) : Math.abs(s.nx);
          for (const d of [-CLEAR, 0, CLEAR]) {
            const px = ox + tx * d;
            const pz = oz + tz * d;
            if (h.rects.some((o) => o !== r && inside(o, px, pz))) return false;
            if (pieces.some((q) => (q.outline ? onPiece(q, px, pz) : inside(q.rect, px, pz)))) return false;
          }
          return !h.pillars.some((p) => inside(p, x + s.nx, z + s.nz, CLEAR));
        };
        along(s, HALL_SPACING, ok, (x, z) => place(x, z, s.nx, s.nz, h.top - 0.5, colour));
      }
    }
  }

  plan.passages.forEach((p, i) => {
    const door = doors.find((d) => d.passage === i);
    /** How far (m) along the Passage from its Door a point must move to stand clear of it. */
    const clear = (q: PassagePiece, x: number, z: number): number => {
      if (!door || !inside(q.rect, (door.wall.a.x + door.wall.b.x) / 2, (door.wall.a.z + door.wall.b.z) / 2)) return 0;
      return Math.max(0, PAST_DOOR - (x - door.wall.a.x) * door.swing.x - (z - door.wall.a.z) * door.swing.z);
    };
    p.pieces.forEach((q, k) => {
      // A bent Passage's middle is a corner too, but a long one: its two slanted walls carry them.
      if (q.corner && !q.outline) return;
      // The long sides, across the piece's axis (an angled piece's, those along its line): one of them, turn about along the Passage.
      const long = q.outline ? angledSides(q) : sides(q.rect).filter((s) => (q.axis === 'x' ? s.nx === 0 : s.nz === 0));
      const s = long[(i + k) % 2]!;
      const top = Math.max(q.y0, q.y1) + 0.5;
      along(s, PASSAGE_SPACING, () => true, (x, z) => {
        const on = clear(q, x, z);
        place(x + (on && on * door!.swing.x), z + (on && on * door!.swing.z), s.nx, s.nz, top, colours.Passage ?? WARM);
      });
    });
  });
  return out;
}

/** A palace's lamps and braziers. */
export const BRASS: MaterialLook = { name: 'Map_Brass', colour: 0xb8883c };

/** The sconces' meshes, one per material, made as `fittings` says. */
export function sconceMeshes(sconces: readonly Sconce[], fittings: Fittings = 'iron'): THREE.Mesh[] {
  const buckets = new MeshBuckets();
  LAMPS[fittings](buckets, sconces);
  return buckets.meshes();
}

const LAMPS: Readonly<Record<Fittings, (buckets: MeshBuckets, sconces: readonly Sconce[]) => void>> = { iron: ironSconces, palace: brassLanterns, frost: boxLanterns };

/** Black iron, as the frozen keep's lamps, braziers and cage are made of; and the ice on it. */
export const BLACK_IRON: MaterialLook = { name: 'Map_MetalBlack', colour: 0x343a44 };
export const RIME: MaterialLook = { name: 'Map_CrystalRime', colour: 0xd0e4f2 };

/** An iron box with its flame shut in, on an arm out of the wall, an icicle under it. */
function boxLanterns(buckets: MeshBuckets, sconces: readonly Sconce[]): void {
  const box = new THREE.BoxGeometry(1, 1, 1);
  const lid = new THREE.ConeGeometry(0.2, 0.13, 4, 1, true).rotateY(Math.PI / 4);
  const ice = new THREE.ConeGeometry(0.04, 0.2, 4, 1, true).rotateX(Math.PI);
  const flame = new THREE.OctahedronGeometry(1, 0);
  for (const s of sconces) {
    const frame = new THREE.Matrix4().makeTranslation(s.x, s.y, s.z).multiply(new THREE.Matrix4().makeRotationY(Math.atan2(s.nx, s.nz)));
    const part = (x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) => frame.clone().multiply(new THREE.Matrix4().makeTranslation(x, y, z)).multiply(new THREE.Matrix4().makeScale(sx, sy, sz));
    buckets.geometry(BLACK_IRON, box, part(0, 0.3, -FLAME_OUT / 2, 0.06, 0.06, FLAME_OUT + 0.02));
    buckets.geometry(BLACK_IRON, box, part(0, -0.2, 0, 0.28, 0.05, 0.28));
    for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) buckets.geometry(BLACK_IRON, box, part(x * 0.12, 0, z * 0.12, 0.03, 0.38, 0.03));
    buckets.geometry(BLACK_IRON, lid, part(0, 0.25, 0));
    buckets.geometry(RIME, ice, part(0.05, -0.32, 0.05));
    buckets.geometry(FLAME_LOOK[s.colour] ?? PROP_LOOKS.fire, flame, part(0, 0, 0, 0.1, 0.18, 0.1));
  }
  for (const g of [box, lid, ice, flame]) g.dispose();
}

/** A pierced brass lantern hung from a hook. */
function brassLanterns(buckets: MeshBuckets, sconces: readonly Sconce[]): void {
  // No one sees a plate's back or an arm's ends: open tubes of four sides.
  const plate = new THREE.PlaneGeometry(1, 1);
  const arm = new THREE.CylinderGeometry(Math.SQRT1_2, Math.SQRT1_2, 1, 4, 1, true).rotateY(Math.PI / 4).rotateX(Math.PI / 2);
  const cone = (r0: number, r1: number, h: number, y: number) => new THREE.CylinderGeometry(r1, r0, h, 5, 1, true).translate(0, y + h / 2, 0);
  const shell = [cone(0.02, 0.11, 0.1, -0.24), cone(0.15, 0.05, 0.14, 0.16), new THREE.ConeGeometry(0.05, 0.09, 5, 1, true).translate(0, 0.345, 0)];
  const glass = [cone(0.09, 0.13, 0.13, -0.13), cone(0.13, 0.09, 0.15, 0)];
  for (const s of sconces) {
    const frame = new THREE.Matrix4().makeTranslation(s.x, s.y, s.z).multiply(new THREE.Matrix4().makeRotationY(Math.atan2(s.nx, s.nz)));
    const part = (x: number, y: number, z: number, sx: number, sy: number, sz: number) => frame.clone().multiply(new THREE.Matrix4().makeTranslation(x, y, z)).multiply(new THREE.Matrix4().makeScale(sx, sy, sz));
    buckets.geometry(BRASS, plate, part(0, 0.36, -FLAME_OUT + 0.05, 0.12, 0.4, 1));
    buckets.geometry(BRASS, arm, part(0, 0.44, -FLAME_OUT / 2, 0.04, 0.04, FLAME_OUT + 0.04));
    for (const g of shell) buckets.geometry(BRASS, g, frame);
    for (const g of glass) buckets.geometry(FLAME_LOOK[s.colour] ?? PROP_LOOKS.fire, g, frame);
  }
  for (const g of [plate, arm, ...shell, ...glass]) g.dispose();
}

/** An iron bracket out of the wall, a cup, and the flame in its colour. */
function ironSconces(buckets: MeshBuckets, sconces: readonly Sconce[]): void {
  const box = new THREE.BoxGeometry(1, 1, 1);
  const cup = new THREE.CylinderGeometry(0.13, 0.07, 0.16, 7);
  const flame = new THREE.OctahedronGeometry(1, 0);
  for (const s of sconces) {
    const turn = Math.atan2(s.nx, s.nz);
    const frame = new THREE.Matrix4().makeTranslation(s.x, s.y, s.z).multiply(new THREE.Matrix4().makeRotationY(turn));
    const part = (x: number, y: number, z: number, sx: number, sy: number, sz: number) =>
      frame.clone().multiply(new THREE.Matrix4().makeTranslation(x, y, z)).multiply(new THREE.Matrix4().makeScale(sx, sy, sz));
    // A plate on the wall, an arm out to the cup, the cup, and the flame standing in it.
    buckets.geometry(PROP_LOOKS.pole, box, part(0, -0.3, -FLAME_OUT + 0.03, 0.16, 0.36, 0.05));
    buckets.geometry(PROP_LOOKS.pole, box, part(0, -0.28, -FLAME_OUT / 2, 0.05, 0.05, FLAME_OUT));
    buckets.geometry(PROP_LOOKS.pole, cup, part(0, -0.2, 0, 1, 1, 1));
    buckets.geometry(FLAME_LOOK[s.colour] ?? PROP_LOOKS.fire, flame, part(0, 0.02, 0, 0.11, 0.24, 0.11));
  }
  box.dispose();
  cup.dispose();
  flame.dispose();
}

/** How many flames carry a light at once, and how far (m) each reaches. (How bright: `DELVER_LOOK.torchLight`.) */
const POOL = 8;
const FLAME_REACH = 12;
const FLAME_DECAY = 1.4;
/** A flame's and the lantern's brightness (candela) with no shadows (`torchShadows` off). */
const UNSHADED = { flame: 7, lantern: 3 } as const;
/** How high (m) over its flame a light hangs. */
const LIGHT_UP = 0.15;
/** How much farther (m) a flame straight behind the camera counts than one ahead: the few lights go to what is seen. Less than the reach, so the flame beside you is still lit. */
const BEHIND = 5;
/** Over how many metres the farthest lit flame fades out as the next nearest closes on it. */
const FADE = 2.5;
/** The lantern (`DELVER_LOOK` has its brightness and colour): its colour with `coolShadows` off, its reach, and how far (m) ahead of the camera, and above, it rides. */
const LANTERN = { warm: 0xffc890, reach: 10, ahead: 3.2, up: 0.4 } as const;

/** A smooth flicker in [1 - depth, 1] for flame `i` at time `t` (s): two slow waves and a quick one, out of step flame to flame. */
const flicker = (i: number, t: number, depth = 0.22): number => {
  const w = 0.5 * Math.sin(t * 7.1 + i * 1.7) + 0.3 * Math.sin(t * 13.3 + i * 4.1) + 0.2 * Math.sin(t * 23.9 + i * 0.9);
  return 1 - depth * (0.5 + 0.5 * w);
};

/**
 * The lights that follow the camera through a Floor: `POOL` point lights moved each frame to the flames nearest it (those ahead first), and the lantern. The
 * number of lights never changes, so moving them never recompiles a shader.
 */
export class TorchLights {
  readonly group = new THREE.Group();
  private readonly lights: THREE.PointLight[] = [];
  /** The flame each light is on (-1 for none). */
  private readonly on: Int32Array;
  private readonly lantern: THREE.PointLight;
  /** How far (m) each flame's light reaches, as its shadows were worked out. */
  private reach = 0;
  private readonly order: number[];
  private readonly dist: Float32Array;
  private readonly ahead = new THREE.Vector3();

  /** `kit`: how bright the theme has them. `shade`: what stands in the flames' light (`torchShade`, its rows 0 to `POOL`); absent, nothing does. The lantern is held by the camera: it casts no shadow worth seeing. */
  constructor(
    private readonly flames: readonly Flame[],
    private readonly shade?: TorchShade,
    private readonly kit: Pick<KitLight, 'flames' | 'reach' | 'lantern'> = KIT_LIGHTS.plain,
  ) {
    this.group.name = 'delverTorchLights';
    for (let k = 0; k < POOL; k++) {
      const light = new THREE.PointLight(WARM, 0, FLAME_REACH * kit.reach, FLAME_DECAY);
      this.lights.push(light);
      this.group.add(light);
    }
    this.lantern = new THREE.PointLight(DELVER_LOOK.lanternColour, DELVER_LOOK.lantern, LANTERN.reach, 1.2);
    this.group.add(this.lantern, flameHalos(flames));
    this.order = flames.map((_, i) => i);
    this.dist = new Float32Array(flames.length);
    this.on = new Int32Array(POOL).fill(-1);
  }

  /** The flames' lights (not the lantern), each kept on one flame while it is among the nearest. */
  get flameLights(): readonly THREE.PointLight[] {
    return this.lights;
  }

  /** Light the flames nearest `camera` (and move the lantern before it) at time `seconds`. */
  update(camera: THREE.Camera, seconds: number): void {
    animateHalos(seconds, halos.on);
    const c = camera.position;
    camera.getWorldDirection(this.ahead);
    this.ahead.y = 0;
    if (this.ahead.lengthSq() > 1e-6) this.ahead.normalize();
    this.lantern.position.set(c.x + this.ahead.x * LANTERN.ahead, c.y + LANTERN.up, c.z + this.ahead.z * LANTERN.ahead);
    const shaded = torchShadows.on;
    if (this.reach !== FLAME_REACH * this.kit.reach) {
      // Another reach: every light takes its flame anew, with the shadows for it.
      this.reach = FLAME_REACH * this.kit.reach;
      this.on.fill(-1);
      for (const light of this.lights) light.distance = this.reach;
    }
    this.lantern.color.set(coolShadows.on ? DELVER_LOOK.lanternColour : LANTERN.warm);
    this.lantern.intensity = (shaded ? DELVER_LOOK.lantern : UNSHADED.lantern) * this.kit.lantern * flicker(-1, seconds, 0.08);

    const f = this.flames;
    for (let i = 0; i < f.length; i++) {
      const [x, z] = [f[i]!.x - c.x, f[i]!.z - c.z];
      const d = Math.hypot(x, f[i]!.y - c.y, z);
      this.dist[i] = d + (BEHIND / 2) * (1 - (x * this.ahead.x + z * this.ahead.z) / Math.max(d, 1));
    }
    // The order is kept frame to frame, so it is nearly sorted and an insertion sort is quick.
    const o = this.order;
    for (let a = 1; a < o.length; a++) {
      const v = o[a]!;
      const d = this.dist[v]!;
      let b = a - 1;
      while (b >= 0 && this.dist[o[b]!]! > d) {
        o[b + 1] = o[b]!;
        b--;
      }
      o[b + 1] = v;
    }
    const next = o.length > POOL ? this.dist[o[POOL]!]! : Infinity;
    // Each light stays on its flame while that is among the nearest (it is the same light in the same place, frame to frame); the rest take
    // the nearest flames left over. A light only moves once its flame has faded out, so the dust and embers it lights (`Dustfall`) never jump.
    const nearest = o.slice(0, POOL);
    const taken = new Set<number>();
    for (let k = 0; k < this.lights.length; k++) {
      const i = this.on[k]!;
      if (i >= 0 && nearest.includes(i)) taken.add(i);
      else this.on[k] = -1;
    }
    let n = 0;
    for (let k = 0; k < this.lights.length; k++) {
      if (this.on[k]! >= 0) continue;
      while (n < nearest.length && taken.has(nearest[n]!)) n++;
      if (n < nearest.length) {
        this.on[k] = nearest[n]!;
        taken.add(nearest[n]!);
        const flame = f[nearest[n]!]!;
        this.shade?.place(k, { x: flame.x, y: flame.y + LIGHT_UP, z: flame.z }, this.reach);
      }
    }
    this.lights.forEach((light, k) => {
      if (this.shade) light.decay = shaded ? shadedDecay(FLAME_DECAY, k) : FLAME_DECAY;
      const i = this.on[k]!;
      if (i < 0) {
        light.intensity = 0;
        return;
      }
      const flame = f[i]!;
      const fade = Math.min(1, (next - this.dist[i]!) / FADE);
      light.position.set(flame.x, flame.y + LIGHT_UP, flame.z);
      light.color.set(flame.colour);
      light.intensity = (shaded ? DELVER_LOOK.torchLight : UNSHADED.flame) * this.kit.flames * fade * flicker(i, seconds);
    });
  }
}
