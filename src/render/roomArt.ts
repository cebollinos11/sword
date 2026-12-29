/**
 * The Blender models that dress the themed drawn rooms (docs/plans/room-art.md; built by art/build_rooms.py, which writes `public/models/rooms/<room>.glb`
 * and the rooms' lights, `data/delver/roomArt.json`). Render-only: a room's Brushes stay what the Simulation, the AI and the camera read, and `mapModel` still draws
 * its floor, walls, ceiling, Platforms and Ramps. The model adds what stands on and hangs from them, and draws the room's Blocks in place of plain boxes.
 *
 * A model is in the room frame (its centre at the origin, its floor at y 0, north +z) and is turned and mirrored with the room. Its nodes: `base`, always drawn;
 * for each wall that may hold a doorway, `door_<side>` (the frame round a doorway in use, at the wall's middle) or `wall_<side>` (what fills that wall when it is not).
 * A dressed Hall has no sconces and no clutter of its own: its flames, crystals and lanterns are its model's (`lights`), lit as any flame is (`TorchLights`).
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import art from '../../data/delver/roomArt.json';
import { MATERIAL_LOOKS, type MaterialLook } from '../mapEditor/look';
import { SIDES, type Brush, type Rect, type Side } from '../map/source';
import type { FloorPlan } from '../sim/delver/plan';
import { framePoint, frameSide } from '../tuning/delverRooms';
import type { GlowUniforms } from './delverGlow';
import type { Flame } from './delverTorches';
import { applyLava, isLava } from './lavaMaterial';
import type { DressedBlocks } from './mapModel';
import { MeshBuckets } from './meshBuckets';
import { applyTriplanar, surfaceOf } from './triplanar';

/** One room's entry in `roomArt.json`: the lights of each of its model's nodes, in the room frame. */
interface RoomArt {
  readonly lights: readonly { readonly node: string; readonly at: readonly number[]; readonly colour: string }[];
}
const ROOM_ART = art as Readonly<Record<string, RoomArt>>;

/** The rooms with a model. */
export const artRooms = (): string[] => Object.keys(ROOM_ART);

/** A drawn room to dress: where it stands, turned how, and which of its walls hold a doorway in use. */
export interface DressedRoom {
  readonly name: string;
  /** Its frame (`ROOM_FRAMES`). */
  readonly frame: number;
  /** The middle of its rect, and its floor (m). */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Its shift off its lattice point (`DelverRoom.shift`): a doorway in use stands this far back from its wall's middle. */
  readonly shift: readonly [number, number];
  /** Its walls (in the world) with a doorway in use. */
  readonly doors: ReadonlySet<Side>;
  /** Its Blocks, which its model draws. */
  readonly blocks: readonly { readonly id: string; readonly rect: Rect; readonly top: number }[];
}

const OPPOSITE: Readonly<Record<Side, Side>> = { n: 's', s: 'n', e: 'w', w: 'e' };

const blocksOf = (brushes: readonly Brush[]): DressedRoom['blocks'] => brushes.flatMap((b) => (b.kind === 'block' ? [{ id: b.id, rect: b.rect, top: b.top }] : []));

/** The Halls of a Floor that a model dresses, by index. */
export function dressedHalls(plan: Pick<FloorPlan, 'halls' | 'passages'>): Map<number, DressedRoom> {
  const out = new Map<number, DressedRoom>();
  plan.halls.forEach((h, k) => {
    const f = h.feature;
    if (f?.kind !== 'room' || !ROOM_ART[f.name]) return;
    const doors = new Set<Side>();
    for (const p of plan.passages) {
      if (p.a === k) doors.add(OPPOSITE[p.pieces[0]!.from]);
      if (p.b === k) doors.add(OPPOSITE[p.pieces[p.pieces.length - 1]!.to]);
    }
    out.set(k, { name: f.name, frame: f.frame, x: (h.rect.x0 + h.rect.x1) / 2, y: h.y, z: (h.rect.z0 + h.rect.z1) / 2, shift: f.shift, doors, blocks: blocksOf(f.brushes) });
  });
  return out;
}

/** A closed room on its own (a Duel's, `roomDuelSource`: frame 0, every wall shut), or null when it has no model. */
export function dressedRoom(name: string, rect: Rect, brushes: readonly Brush[]): DressedRoom | null {
  if (!ROOM_ART[name]) return null;
  return { name, frame: 0, x: (rect.x0 + rect.x1) / 2, y: 0, z: (rect.z0 + rect.z1) / 2, shift: [0, 0], doors: new Set(), blocks: blocksOf(brushes) };
}

/** What `mapModel` leaves to others to draw (its `dressed`): the rooms' Blocks, their models', and a kit's `pillars`. */
export const dressedBlocks = (rooms: Iterable<DressedRoom>, pillars: readonly { readonly id: string }[] = []): DressedBlocks =>
  new Map([...pillars.map((b) => [b.id, 'pillar'] as const), ...[...rooms].flatMap((r) => r.blocks.map((b) => [b.id, 'room'] as const))]);

/** Where node `node` of `r`'s model stands in the world, or null when it is not drawn: a doorway's frame on a wall with none in use, or the other way about. */
export function nodeMatrix(r: DressedRoom, node: string): THREE.Matrix4 | null {
  const [kind, own] = node.split('_') as [string, Side | undefined];
  let [dx, dz] = [0, 0];
  if (own !== undefined) {
    const side = frameSide(own, r.frame);
    if (r.doors.has(side) !== (kind === 'door')) return null;
    // A doorway stands on its Passage's line, which the room is shifted off.
    if (kind === 'door') [dx, dz] = side === 'n' || side === 's' ? [-r.shift[0], 0] : [0, -r.shift[1]];
  }
  const ex = framePoint({ x: 1, z: 0 }, r.frame);
  const ez = framePoint({ x: 0, z: 1 }, r.frame);
  return new THREE.Matrix4().set(ex.x, 0, ez.x, r.x + dx, 0, 1, 0, r.y, ex.z, 0, ez.z, r.z + dz, 0, 0, 0, 1);
}

/** The flames of the rooms' models, in the world. */
export function artFlames(rooms: Iterable<DressedRoom>): Flame[] {
  const out: Flame[] = [];
  for (const r of rooms)
    for (const l of ROOM_ART[r.name]!.lights) {
      const m = nodeMatrix(r, l.node);
      if (!m) continue;
      const p = new THREE.Vector3(l.at[0], l.at[1], l.at[2]).applyMatrix4(m);
      out.push({ x: p.x, y: p.y, z: p.z, colour: parseInt(l.colour.slice(1), 16) });
    }
  return out;
}

/** The nodes a model may hold. */
export const ART_NODES: readonly string[] = ['base', ...SIDES.flatMap((s) => [`door_${s}`, `wall_${s}`])];

const models = new Map<string, Promise<THREE.Object3D>>();

/** Room `name`'s model, read once and shared by every Hall it dresses. */
function modelOf(name: string): Promise<THREE.Object3D> {
  let p = models.get(name);
  if (!p) {
    p = new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/rooms/${name}.glb`).then((gltf) => {
      gltf.scene.updateMatrixWorld(true);
      return gltf.scene;
    });
    models.set(name, p);
    // Tried again the next time it is asked for.
    p.catch(() => models.delete(name));
  }
  return p;
}

/** A material of a model as a look: its name says how it is textured (`surfaceOf`'s `Room` rules). */
function lookOf(m: THREE.MeshStandardMaterial): MaterialLook {
  const glows = m.emissive.getHex() !== 0 && m.emissiveIntensity > 0;
  return { name: m.name, colour: m.color.getHex(), ...(glows ? { emissive: { colour: m.emissive.getHex(), strength: m.emissiveIntensity } } : {}) };
}

/** Room `r`'s model laid out in the world, a mesh per material (so a room costs no more draw calls than it has materials). */
export function layRoom(r: DressedRoom, model: THREE.Object3D): THREE.Mesh[] {
  const buckets = new MeshBuckets();
  for (const node of ART_NODES) {
    const at = nodeMatrix(r, node);
    const root = at && model.getObjectByName(node);
    if (!root) continue;
    root.traverse((o) => {
      if (o instanceof THREE.Mesh) buckets.geometry(lookOf(o.material as THREE.MeshStandardMaterial), o.geometry as THREE.BufferGeometry, at.clone().multiply(o.matrixWorld));
    });
  }
  return buckets.meshes();
}

/** `meshes` made ready to draw as the rest of the Floor is: Lambert materials, textured by name, lit by the Floor's baked glow. */
export function drawnMeshes(meshes: THREE.Mesh[], glow: GlowUniforms | undefined): THREE.Mesh[] {
  for (const mesh of meshes) {
    const from = mesh.material as THREE.MeshStandardMaterial;
    const m = new THREE.MeshLambertMaterial({ name: from.name, color: from.color, emissive: from.emissive, emissiveIntensity: from.emissiveIntensity, side: from.side });
    const surface = surfaceOf(m.name);
    if (isLava(m.name)) applyLava(m);
    else if (surface) applyTriplanar(m, surface, glow);
    mesh.material = m;
    mesh.matrixAutoUpdate = false;
  }
  return meshes;
}

/** The name of the group `roomArt` returns. */
export const ROOM_ART_GROUP = 'roomArt';

/**
 * The rooms' models, put in as they load (`loaded` resolves once all have, or failed to). Until its model is in, and for good if it cannot be read, a
 * room's Blocks are drawn as plain stone, so nothing that stops a Fighter is ever unseen.
 */
export function roomArt(rooms: Iterable<DressedRoom>, glow: GlowUniforms | undefined): { group: THREE.Group; loaded: Promise<void> } {
  const group = new THREE.Group();
  group.name = ROOM_ART_GROUP;
  const waits: Promise<void>[] = [];
  for (const r of rooms) {
    const plain = new MeshBuckets();
    for (const { rect, top } of r.blocks) plain.box(MATERIAL_LOOKS.stone, rect.x0, r.y - 1, rect.z0, rect.x1, top, rect.z1);
    const standIns = drawnMeshes(plain.meshes(), glow);
    if (standIns.length > 0) group.add(...standIns);
    waits.push(
      modelOf(r.name)
        .then((model) => {
          for (const m of standIns) {
            m.removeFromParent();
            m.geometry.dispose();
            (m.material as THREE.Material).dispose();
          }
          group.add(...drawnMeshes(layRoom(r, model), glow));
        })
        .catch((e: unknown) => console.error(`Room model "${r.name}" failed to load`, e)),
    );
  }
  return { group, loaded: Promise.all(waits).then(() => undefined) };
}
