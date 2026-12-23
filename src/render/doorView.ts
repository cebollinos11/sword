/**
 * A Floor's Doors on screen (docs/plans/doors.md): two leaves of iron-banded planks hung from a timber frame, swinging into their Passage while the
 * Door opens and back once it shuts. Render only: to the Simulation a Door is a Wall or nothing (`sim/delver/doors.ts`).
 */
import * as THREE from 'three';
import { DOOR_TALL, type FloorDoor } from '../sim/delver/doors';

const WOOD = 0x6b4423;
const FRAME = 0x3f2a18;
const IRON = 0x35322e;
/** A leaf's thickness, and the frame's posts and beam (m). */
const THICK = 0.1;
const POST = 0.16;
/** How far (radians) a leaf swings: just short of flat along the Passage's wall. */
const SWING = (86 * Math.PI) / 180;
/** The seconds a leaf takes to swing open, and to fall shut. */
const OPENS = 0.35;
const SHUTS = 0.6;

/** How far open (0 shut, 1 open) a leaf is `seconds` after it was `open`, its Door's number being `state` (0: shut or shutting). */
export const leafSwing = (open: number, state: number, seconds: number): number => (state !== 0 ? Math.min(1, open + seconds / OPENS) : Math.max(0, open - seconds / SHUTS));

/** All the Doors of one Floor. Owns its meshes; `dispose` frees them. */
export class DoorsView {
  readonly root = new THREE.Group();
  private readonly owned: { dispose(): void }[] = [];
  /** Each Door's two leaves (their hinges, and which way each turns to open), how far open they are and the Door's number. */
  private readonly doors: { leaves: { hinge: THREE.Group; turn: number }[]; open: number; state: number }[] = [];

  constructor(
    readonly plan: readonly FloorDoor[],
    state: readonly number[],
  ) {
    this.root.name = 'doors';
    const box = this.own(new THREE.BoxGeometry(1, 1, 1));
    const [wood, frame, iron] = [WOOD, FRAME, IRON].map((color) => this.own(new THREE.MeshLambertMaterial({ color, flatShading: true })));
    const block = (into: THREE.Object3D, m: THREE.Material, size: readonly [number, number, number], at: readonly [number, number, number]) => {
      const mesh = new THREE.Mesh(box, m);
      mesh.scale.set(...size);
      mesh.position.set(...at);
      into.add(mesh);
    };
    plan.forEach((d, k) => {
      const { a, b, bottom } = d.wall;
      const wide = Math.hypot(b.x - a.x, b.z - a.z);
      const half = wide / 2 - POST;
      // The doorway's own frame: x from jamb a to jamb b, y up, its origin the middle of the sill.
      const way = new THREE.Group();
      way.position.set((a.x + b.x) / 2, bottom, (a.z + b.z) / 2);
      way.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
      for (const s of [-1, 1]) block(way, frame!, [POST, DOOR_TALL, POST * 1.5], [s * (wide / 2 - POST / 2), DOOR_TALL / 2, 0]);
      const over = d.roof - bottom - DOOR_TALL;
      block(way, frame!, [wide, over, POST * 1.5], [0, DOOR_TALL + over / 2, 0]);
      // The way it swings, in that frame: +z or -z.
      const out = Math.sign(-((b.z - a.z) / wide) * d.swing.x + ((b.x - a.x) / wide) * d.swing.z);
      const leaves = [-1, 1].map((s) => {
        const hinge = new THREE.Group();
        hinge.position.set(s * half, 0, 0);
        const tall = DOOR_TALL - 0.04;
        const planks = 4;
        for (let n = 0; n < planks; n++) block(hinge, wood!, [half / planks - 0.015, tall, THICK], [-s * (half / planks) * (n + 0.5), tall / 2 + 0.02, 0]);
        for (const y of [0.45, tall - 0.45]) block(hinge, iron!, [half * 0.92, 0.12, THICK + 0.04], [-s * half * 0.46, y, 0]);
        // A ring to pull it by.
        block(hinge, iron!, [0.08, 0.2, THICK + 0.1], [-s * (half - 0.16), 1.1, 0]);
        way.add(hinge);
        return { hinge, turn: s * out * SWING };
      });
      this.root.add(way);
      this.doors.push({ leaves, open: (state[k] ?? 0) !== 0 ? 1 : 0, state: state[k] ?? 0 });
    });
    this.animate(0);
  }

  private own<T extends { dispose(): void }>(resource: T): T {
    this.owned.push(resource);
    return resource;
  }

  setState(state: readonly number[]): void {
    this.doors.forEach((d, k) => (d.state = state[k] ?? 0));
  }

  animate(seconds: number): void {
    for (const d of this.doors) {
      d.open = leafSwing(d.open, d.state, seconds);
      const eased = d.open * d.open * (3 - 2 * d.open);
      for (const { hinge, turn } of d.leaves) hinge.rotation.y = turn * eased;
    }
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const r of this.owned) r.dispose();
  }
}
