/**
 * A Floor's Doors on screen (docs/plans/doors.md): two leaves of iron-strapped boards hung from a timber frame under
 * the Passage's own stone, textured and lit as the Floor round them is, swinging away from whoever
 * opened the Door, into its Passage or its Hall, and back once it shuts. Render only: to the Simulation a Door is a Wall or nothing (`sim/delver/doors.ts`).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MATERIAL_LOOKS } from '../mapEditor/look';
import { DOOR_TALL, type DoorState, type FloorDoor } from '../sim/delver/doors';
import type { GlowUniforms } from './delverGlow';
import type { Fittings } from './fittings';
import type { Solid } from './torchShade';
import { applyTriplanar, DOOR_PLANKS, type Surface } from './triplanar';

/** A leaf's thickness, the frame's posts (across the doorway, and through it) and its beam's height (m). */
const THICK = 0.1;
const POST = 0.16;
const DEEP = 0.3;
/** How far (m) up a Door keeps the light in: past any roof. */
const OVER = 30;
const BEAM = 0.24;
/** A leaf's boards, one to each of its texture's, every other one standing this much (m) back; and the gap (m) round a leaf. */
const BOARDS = 3;
const SET_BACK = 0.012;
const GAP = 0.02;
/** The straps' heights up a leaf (m), and how tall each is. */
const STRAPS = [0.5, 1.5, 2.5] as const;
const STRAP = 0.13;
/** The pull ring's height (m), and how far (m) from the leaf's free edge. */
const RING_Y = 1.12;
const RING_IN = 0.2;
/** How far (radians) a leaf swings: just short of flat along the Passage's wall. */
const SWING = (86 * Math.PI) / 180;
/** The seconds a leaf takes to swing open, and to fall shut. */
const OPENS = 0.35;
const SHUTS = 0.6;

/** How far open a leaf is (0 shut, 1 open into the Passage, -1 into the Hall) `seconds` after it was `open`, its Door being in `state` (`ticks` 0: shut or shutting). */
export function leafSwing(open: number, state: DoorState, seconds: number): number {
  if (state.ticks === 0) return Math.sign(open) * Math.max(0, Math.abs(open) - seconds / SHUTS);
  return state.way * Math.min(1, state.way * open + seconds / OPENS);
}

/** All the Doors of one Floor. Owns its meshes; `dispose` frees them. */
export class DoorsView {
  readonly root = new THREE.Group();
  private readonly owned: { dispose(): void }[] = [];
  /** Each Door's two leaves (their hinges, and which way each turns to open), how far open they are (`leafSwing`) and the Door's state. */
  private readonly doors: { leaves: { hinge: THREE.Group; turn: number }[]; open: number; state: DoorState }[] = [];
  /** What the Doors keep the light from (`torchShade`), as their leaves stood when last asked for; null once one has turned. */
  private solids: readonly Solid[] | null = null;

  /** `glow`: the Floor's baked torchlight (`delverGlow`), as its walls have; absent, only the scene's lights fall on the Doors. */
  constructor(
    readonly plan: readonly FloorDoor[],
    state: readonly DoorState[],
    glow?: GlowUniforms,
    fittings: Fittings = 'iron',
  ) {
    this.root.name = 'doors';
    const material = (color: number, surface: Surface, local: boolean) => {
      const m = this.own(new THREE.MeshLambertMaterial({ color }));
      applyTriplanar(m, surface, glow, local);
      return m;
    };
    // What swings, and the frame's timbers (their grain along each), carry their texture with them; the stone over them runs on from the walls'.
    const make = MAKES[fittings];
    const wood = material(...make.leaf, true);
    const iron = make.trim[1] ? material(make.trim[0], make.trim[1], true) : this.own(new THREE.MeshLambertMaterial({ color: make.trim[0] }));
    const frame = material(...make.frame, true);
    const stone = material(...make.over, false);
    const shapes = new Map<string, THREE.BufferGeometry>();
    /** One shape, made once for every Door that has it. */
    const shape = (key: string, make: () => THREE.BufferGeometry) => {
      let g = shapes.get(key);
      if (!g) shapes.set(key, (g = this.own(make())));
      return g;
    };
    const add = (into: THREE.Object3D, geometry: THREE.BufferGeometry, m: THREE.Material, at: readonly [number, number, number]) => {
      const mesh = new THREE.Mesh(geometry, m);
      mesh.position.set(...at);
      into.add(mesh);
      return mesh;
    };
    plan.forEach((d, k) => {
      const { a, b, bottom } = d.wall;
      const wide = Math.hypot(b.x - a.x, b.z - a.z);
      const half = wide / 2 - POST;
      // The doorway's own frame: x from jamb a to jamb b, y up, its origin the middle of the sill.
      const way = new THREE.Group();
      way.position.set((a.x + b.x) / 2, bottom, (a.z + b.z) / 2);
      way.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
      // A post is a timber laid along x, stood up.
      const post = shape('post', () => new THREE.BoxGeometry(DOOR_TALL, POST, DEEP));
      for (const s of [-1, 1]) add(way, post, frame, [s * (wide / 2 - POST / 2), DOOR_TALL / 2, 0]).rotation.z = (s * Math.PI) / 2;
      add(way, shape(`beam ${wide}`, () => new THREE.BoxGeometry(wide, BEAM, DEEP + 0.06)), frame, [0, DOOR_TALL + BEAM / 2, 0]);
      const over = d.roof - bottom - DOOR_TALL - BEAM;
      if (over > 0) add(way, shape(`over ${wide} ${over}`, () => new THREE.BoxGeometry(wide, over, DEEP - 0.04)), stone, [0, DOOR_TALL + BEAM + over / 2, 0]);
      // The way into its Passage, in that frame: +z or -z.
      const out = Math.sign(-((b.z - a.z) / wide) * d.swing.x + ((b.x - a.x) / wide) * d.swing.z);
      const leaves = [-1, 1].map((s) => {
        const hinge = new THREE.Group();
        hinge.position.set(s * half, 0, 0);
        add(hinge, shape(`boards ${half} ${s}`, () => boards(half, s)), wood, [0, 0, 0]);
        add(hinge, shape(`iron ${half} ${s}`, () => make.work(half, s)), iron, [0, 0, 0]);
        way.add(hinge);
        return { hinge, turn: s * out * SWING };
      });
      this.root.add(way);
      const now = state[k]!;
      this.doors.push({ leaves, open: now.ticks !== 0 ? now.way : 0, state: now });
    });
    this.animate(0);
  }

  private own<T extends { dispose(): void }>(resource: T): T {
    this.owned.push(resource);
    return resource;
  }

  setState(state: readonly DoorState[]): void {
    this.doors.forEach((d, k) => (d.state = state[k]!));
  }

  /** What stands in the light: each Door's leaves as they are turned now, and its posts. The same array until a leaf turns. */
  get leaves(): readonly Solid[] {
    if (this.solids) return this.solids;
    const solids: Solid[] = [];
    this.doors.forEach((d, k) => {
      const { a, b, bottom } = this.plan[k]!.wall;
      const wide = Math.hypot(b.x - a.x, b.z - a.z);
      const [ux, uz] = [(b.x - a.x) / wide, (b.z - a.z) / wide];
      // The stone over a Door runs on up to the roof: as far as the light goes, the leaves do too.
      const top = bottom + OVER;
      for (const [jamb, side, { hinge }] of [[a, 1, d.leaves[0]!], [b, -1, d.leaves[1]!]] as const) {
        const at = { x: jamb.x + side * ux * POST, z: jamb.z + side * uz * POST };
        const [c, s] = [Math.cos(hinge.rotation.y), Math.sin(hinge.rotation.y)];
        const half = (wide / 2 - POST) * side;
        // Turned about the vertical as three.js turns it: x to (cos, -sin).
        const free = { x: at.x + half * (ux * c + uz * s), z: at.z + half * (uz * c - ux * s) };
        solids.push({ a: jamb, b: at, bottom, top }, { a: at, b: free, bottom, top });
      }
    });
    return (this.solids = solids);
  }

  animate(seconds: number): void {
    for (const d of this.doors) {
      const was = d.open;
      d.open = leafSwing(d.open, d.state, seconds);
      if (d.open !== was) this.solids = null;
      const eased = Math.sign(d.open) * d.open * d.open * (3 - 2 * Math.abs(d.open));
      for (const { hinge, turn } of d.leaves) hinge.rotation.y = turn * eased;
    }
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const r of this.owned) r.dispose();
  }
}

/** How a Door is made: the colour and texture (as the maps' materials are tinted, `MATERIAL_LOOKS`) of its leaves, its frame and the wall over it, and what is on its leaves and of what (flat, with no texture). */
interface Make {
  readonly leaf: readonly [number, Surface];
  readonly frame: readonly [number, Surface];
  readonly over: readonly [number, Surface];
  readonly trim: readonly [number, Surface | null];
  /** The work on both faces of a leaf `wide` wide, hinged at x 0 and reaching to -`side`·`wide`. */
  work(wide: number, side: number): THREE.BufferGeometry;
}
const MAKES: Readonly<Record<Fittings, Make>> = {
  // Boards in darker timbers, strapped with iron, under the Passage's stone.
  iron: { leaf: [0x5a4532, 'doorPlanks'], frame: [0x4a3a2a, 'timber'], over: [MATERIAL_LOOKS.stone.colour, 'stone'], trim: [0x2c2d30, 'rust'], work: ironwork },
  // Carved dark wood under a gold lattice, in a gilt frame, under moonlit stucco.
  // Black iron plates, a silver seal split down the middle where the leaves meet, in a frame of the keep's stone.
  frost: { leaf: [0x3c4654, 'rust'], frame: [0x59626f, 'wardslab'], over: [0x59626f, 'wardslab'], trim: [0xb4c2d2, null], work: sealwork },
  palace: { leaf: [0x5c3420, 'doorPlanks'], frame: [0x8c6428, 'timber'], over: [0x5566a0, 'nightpalace'], trim: [0xc8983c, null], work: lattice },
};

/** Several geometries as one. */
function joined(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const all = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return all;
}

const boxAt = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

/** The boards of a leaf `wide` wide, hinged at x 0 and reaching to -`side`·`wide`, each cut where its texture's boards are. */
function boards(wide: number, side: number): THREE.BufferGeometry {
  const each = 1 / DOOR_PLANKS / BOARDS;
  const parts: THREE.BufferGeometry[] = [];
  for (let n = 0; n < BOARDS; n++) {
    const from = n * each;
    const to = n === BOARDS - 1 ? wide - GAP / 2 : from + each;
    const thick = THICK - (n % 2 ? 2 * SET_BACK : 0);
    parts.push(boxAt(to - from, DOOR_TALL - 2 * GAP, thick, (-side * (from + to)) / 2, DOOR_TALL / 2, 0));
  }
  return joined(parts);
}

/** A leaf's iron, on both faces: its straps, narrowing towards the free edge, a stud through each board, and a ring to pull it by. */
function ironwork(wide: number, side: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const x = (from: number) => -side * from;
  for (const y of STRAPS) {
    parts.push(boxAt(wide * 0.62, STRAP, THICK + 0.03, x(wide * 0.31), y, 0));
    parts.push(boxAt(wide * 0.26, STRAP * 0.6, THICK + 0.03, x(wide * 0.75), y, 0));
    for (let n = 0; n < BOARDS; n++) parts.push(boxAt(0.05, 0.05, THICK + 0.07, x((wide * (n + 0.5)) / BOARDS), y, 0));
  }
  parts.push(boxAt(0.12, 0.16, THICK + 0.03, x(wide - RING_IN), RING_Y + 0.1, 0));
  for (const z of [-1, 1]) parts.push(new THREE.TorusGeometry(0.1, 0.016, 5, 10).translate(x(wide - RING_IN), RING_Y, z * (THICK / 2 + 0.035)));
  return joined(parts);
}

/** Half a warden's seal on both faces of an iron leaf, its middle where the leaves meet; bars above and below it, and a ring. */
function sealwork(wide: number, side: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const bar = (u0: number, y0: number, u1: number, y1: number, w: number) => {
    const len = Math.hypot(u1 - u0, y1 - y0);
    parts.push(new THREE.BoxGeometry(len, w, THICK + 0.04).rotateZ(Math.atan2(y1 - y0, -side * (u1 - u0))).translate((-side * (u0 + u1)) / 2, (y0 + y1) / 2, 0));
  };
  const [y, m] = [DOOR_TALL * 0.55, wide - GAP / 2];
  for (const [r, w] of [[Math.min(0.78, wide - 0.14), 0.09], [0.3, 0.07]] as const) {
    const n = 8;
    for (let k = 0; k < n; k++) {
      const [a, b] = [Math.PI / 2 + (Math.PI * k) / n, Math.PI / 2 + (Math.PI * (k + 1)) / n];
      bar(m + r * Math.cos(a), y + r * Math.sin(a), m + r * Math.cos(b), y + r * Math.sin(b), w);
    }
  }
  bar(m - 0.3, y, m - Math.min(0.78, wide - 0.14), y, 0.06);
  for (const h of [0.16, DOOR_TALL - 0.16]) bar(0.05, h, wide - 0.05, h, 0.09);
  for (const z of [-1, 1]) parts.push(new THREE.TorusGeometry(0.1, 0.02, 3, 8).translate(-side * (wide - RING_IN), y - 0.98, z * (THICK / 2 + 0.045)));
  return joined(parts);
}

/** A palace leaf's gold, on both faces: a border, a star lattice over its upper part, a boss, and a ring. */
function lattice(wide: number, side: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const bar = (u0: number, y0: number, u1: number, y1: number, w: number) => {
    const len = Math.hypot(u1 - u0, y1 - y0);
    parts.push(new THREE.BoxGeometry(len, w, THICK + 0.03).rotateZ(Math.atan2(y1 - y0, -side * (u1 - u0))).translate((-side * (u0 + u1)) / 2, (y0 + y1) / 2, 0));
  };
  const [a, b] = [0.07, wide - 0.07];
  const [low, mid, high] = [0.12, 1.35, DOOR_TALL - 0.12];
  for (const y of [low, mid, high]) bar(a, y, b, y, 0.06);
  for (const u of [a, b]) bar(u, low, u, high, 0.06);
  const m = (a + b) / 2;
  const h = (high - mid) / 2;
  for (const y of [mid + h / 2, mid + h * 1.5]) {
    const [y0, y1] = [y - h / 2, y + h / 2];
    bar(a, y, m, y1, 0.035), bar(m, y1, b, y, 0.035), bar(b, y, m, y0, 0.035), bar(m, y0, a, y, 0.035);
    bar(a, y0, b, y1, 0.035), bar(a, y1, b, y0, 0.035);
  }
  for (const [r, turn] of [[0.2, 0], [0.2, Math.PI / 4]] as const) parts.push(new THREE.BoxGeometry(r * 1.4, r * 1.4, THICK + 0.05).rotateZ(turn).translate(-side * m, (low + mid) / 2, 0));
  for (const z of [-1, 1]) parts.push(new THREE.TorusGeometry(0.1, 0.02, 3, 8).translate(-side * (wide - RING_IN), RING_Y, z * (THICK / 2 + 0.045)));
  return joined(parts);
}
