/**
 * A Prisoner Hall's cage on screen (docs/plans/prisoner.md, Stage 4): iron bars round the cage's Block (which the Floor's model leaves undrawn,
 * `floorModelOf`), a door in its front that swings open once the cage frees its Prisoner, and the Prisoner inside until then: its Troop's Body
 * (the Companion's to be), slumped in the Knockdown's Wall pose (`KnockdownWall`'s last pose, solved through the Skeleton and IK as a Fighter's
 * is, once) with its back to the rear bars, facing the door, its Weapon Sheathed. Render only: the Block stays solid in the Simulation, so
 * "opening" it is only the door drawn open (the freed Companion steps out at the cage's exit, outside the door).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { companionFighter, KNOCKDOWN_MOTION, secondsToTicks, type FighterState, type SimState } from '../sim';
import { cageFacing } from '../sim/delverPrisoner';
import { initialGait } from '../sim/gait';
import type { DelverPrisoner } from '../sim/delver';
import { SEATED_REACH, WALL_CLEARANCE } from '../sim/knockdownWall';
import { weaponByName, weaponMotion, type TuningData } from '../tuning';
import { sizedTuning } from '../tuning/size';
import type { Body } from './bodyModel';
import { drawnPose, FighterView } from './fighterView';
import type { Fittings } from './fittings';

/** The bars: iron, this thick (m, radius), this far apart (m) at most, this high (m, from the cage's floor, never above its Hall's ceiling). */
const MAKES: Readonly<Record<Fittings, { readonly colour: number; /** Crossed slats between the bars: a carved screen. */ readonly slats?: true; /** Its bars this much thicker, and hung with icicles. */ readonly iced?: number }>> = {
  iron: { colour: 0x3c3934 },
  palace: { colour: 0x7a5030, slats: true },
  frost: { colour: 0x3a424e, iced: 1.5 },
};
const BAR_RADIUS = 0.035;
const BAR_GAP = 0.24;
export const CAGE_HEIGHT = 2.6;
/** The frame's flat iron bands (m, square): at the foot, the top and halfway up, and the roof's cross bands. */
const BAND = 0.06;
/** The rear bars stand this far (m) in front of the wall the cage is against. */
const REAR_INSET = 0.08;
/** The door: this wide (m), in the middle of the front, hinged on its left (seen from inside), swinging out this far (radians) when it opens. */
export const DOOR_WIDE = 1.2;
const DOOR_SWING = (100 * Math.PI) / 180;
/** The seconds the door takes to swing open. */
const DOOR_SECONDS = 0.9;
/** The cage's floor: dark flagstone (the Floor's model leaves the Block's footprint bare), this far (m) over the Hall's floor. */
const FLOOR_COLOR = 0x2e2a26;
const FLOOR_LIFT = 0.004;
/** Room (m) between the slumped Prisoner's back and the rear bars. */
const BACK_ROOM = 0.06;

/** What the cage shows: shut with its Prisoner in it, shut with nobody (a Companion was alive: it gave loot instead) or opened. */
export type CageLook = 'Shut' | 'Kept' | 'Opened';

/** The cage as `DelverMarks` draws it: the plan's cage, how it looks, and its Prisoner (`prisonerFigure`). */
export interface CageView {
  readonly prisoner: DelverPrisoner;
  readonly look: CageLook;
  readonly figure: PrisonerFigure;
}

/** The Prisoner drawn in a cage: its Fighter as `prisonerFighter` poses it, its Body and colour, and the Floor's Tuning Data it was posed under. */
export interface PrisonerFigure {
  readonly fighter: FighterState;
  readonly body: Body;
  readonly colour: number;
  readonly tuning: TuningData;
}

/** The unit vector (x, z) from cage `pr`'s wall into its Hall: the way its door faces. */
function inward(pr: DelverPrisoner): { x: number; z: number } {
  const f = cageFacing(pr.wall);
  // Whole: a wall is along an axis (and `Math.cos(Math.PI / 2)` is not quite 0).
  return { x: Math.round(Math.sin(f)), z: Math.round(Math.cos(f)) };
}

/**
 * Troop `troop`'s Fighter as the Prisoner of cage `pr` (Arena `arena`, `tuning` the Floor's): the Companion's Fighter it would become (`companionFighter`),
 * sat down at the cage's middle with its back a little off the rear bars, facing the door, Sheathed, in the Knockdown's last Tick propped all the way
 * up by a Wall behind it (`MotionPlayback.wall` 1: `KnockdownWall`'s last pose). Pure.
 */
export function prisonerFighter(tuning: TuningData, arena: string, pr: DelverPrisoner, troop: number): FighterState {
  const into = inward(pr);
  const back = { x: into.x === 0 ? (pr.cage.x0 + pr.cage.x1) / 2 : into.x > 0 ? pr.cage.x0 : pr.cage.x1, z: into.z === 0 ? (pr.cage.z0 + pr.cage.z1) / 2 : into.z > 0 ? pr.cage.z0 : pr.cage.z1 };
  const facing = cageFacing(pr.wall);
  const height = companionFighter(tuning, arena, troop, { position: back, y: pr.exit.y, facing }).size?.height ?? 1;
  const off = REAR_INSET + BAR_RADIUS + BACK_ROOM + WALL_CLEARANCE + SEATED_REACH * height;
  const placement = { position: { x: back.x + into.x * off, z: back.z + into.z * off }, y: pr.exit.y, facing };
  const standing = companionFighter(tuning, arena, troop, placement);
  const knocked = weaponMotion(tuning, standing.weapon, KNOCKDOWN_MOTION);
  const motion = { name: KNOCKDOWN_MOTION, tick: knocked ? secondsToTicks(knocked.duration) : 0, wall: 1 };
  return { ...standing, sheathed: true, action: { kind: 'Knockdown', phase: 'Down', ticks: 0, guard: null }, motion, gait: initialGait(sizedTuning(tuning, standing.size), standing.weapon, motion, placement) };
}

/** How far open (0 shut, 1 open) the door is `seconds` after it was `open`, heading for `look`'s end. */
export function doorSwing(open: number, look: CageLook, seconds: number): number {
  return look === 'Opened' ? Math.min(1, open + seconds / DOOR_SECONDS) : 0;
}

/** A Prisoner Hall's cage: its bars, door and floor, and its Prisoner while it holds one. Owns its meshes; `dispose` frees them. */
export class PrisonerCage {
  readonly root = new THREE.Group();
  private readonly door = new THREE.Group();
  private readonly owned: { dispose(): void }[] = [];
  private figure: FighterView | null = null;
  private look: CageLook;
  private open: number;
  /** The door's swing (±1 about +y) that takes it out into the Hall. */
  private readonly swingSign: number;

  constructor(view: CageView, hallTop: number, fittings: Fittings = 'iron') {
    const make = MAKES[fittings];
    const { prisoner: pr } = view;
    this.root.name = 'prisonerCage';
    this.look = view.look;
    this.open = view.look === 'Opened' ? 1 : 0;
    const y0 = pr.exit.y;
    const height = Math.min(CAGE_HEIGHT, hallTop - y0 - 0.05);
    const iron = this.own(new THREE.MeshLambertMaterial({ color: make.colour, flatShading: true }));
    const bar = this.own(new THREE.CylinderGeometry(BAR_RADIUS * (make.iced ?? 1), BAR_RADIUS * (make.iced ?? 1), 1, 6));
    const band = this.own(new THREE.BoxGeometry(1, 1, 1));
    const into = inward(pr);
    // The cage's corners, the rear two against the wall (inset), the front two in the Hall: walked from the door's hinge side round.
    const { x0, x1, z0, z1 } = pr.cage;
    const inset = (x: number, z: number) => ({ x: x + into.x * REAR_INSET * (isRear(x, z) ? 1 : 0), z: z + into.z * REAR_INSET * (isRear(x, z) ? 1 : 0) });
    const isRear = (x: number, z: number) => (into.x > 0 && x === x0) || (into.x < 0 && x === x1) || (into.z > 0 && z === z0) || (into.z < 0 && z === z1);
    const corners = [inset(x0, z0), inset(x1, z0), inset(x1, z1), inset(x0, z1)];
    const centre = { x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
    const front = { x: centre.x + into.x * Math.abs(x1 - x0) * 0.5, z: centre.z + into.z * Math.abs(z1 - z0) * 0.5 };
    const vertical = (g: THREE.Group, x: number, z: number) => {
      const m = new THREE.Mesh(bar, iron);
      m.scale.y = height;
      m.position.set(x, y0 + height / 2, z);
      g.add(m);
    };
    const flat = (g: THREE.Group, a: { x: number; z: number }, b: { x: number; z: number }, y: number) => {
      const m = new THREE.Mesh(band, iron);
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      m.scale.set(len + BAND, BAND, BAND);
      m.position.set((a.x + b.x) / 2, y, (a.z + b.z) / 2);
      m.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
      g.add(m);
    };
    // A screen's slats, crossed between the bands from (ax, az) to (bx, bz).
    const slats = (g: THREE.Group, a: { x: number; z: number }, b: { x: number; z: number }) => {
      if (!make.slats) return;
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const tall = height / 4;
      const n = Math.max(1, Math.round(len / tall));
      const turn = -Math.atan2(b.z - a.z, b.x - a.x);
      for (let i = 0; i < n; i++)
        for (let j = 0; j < 4; j++)
          for (const s of [1, -1]) {
            const m = new THREE.Mesh(band, iron);
            m.scale.set(Math.hypot(len / n, tall), 0.045, 0.03);
            m.position.set(a.x + ((b.x - a.x) * (i + 0.5)) / n, y0 + tall * (j + 0.5), a.z + ((b.z - a.z) * (i + 0.5)) / n);
            m.rotation.set(0, turn, s * Math.atan2(tall, len / n), 'YXZ');
            g.add(m);
          }
    };
    // The door's span along the front (from its middle), so the front's fixed bars leave it open.
    const across = { x: Math.abs(into.z), z: Math.abs(into.x) };
    const doorAt = (x: number, z: number) => Math.abs((x - front.x) * across.x + (z - front.z) * across.z) < DOOR_WIDE / 2 - 0.01;
    for (let k = 0; k < 4; k++) {
      const a = corners[k]!;
      const b = corners[(k + 1) % 4]!;
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const n = Math.max(1, Math.ceil(len / BAR_GAP));
      const onFront = Math.abs((a.x + b.x) / 2 - front.x) < 0.01 && Math.abs((a.z + b.z) / 2 - front.z) < 0.01;
      for (let i = 0; i < n; i++) {
        const x = a.x + ((b.x - a.x) * i) / n;
        const z = a.z + ((b.z - a.z) * i) / n;
        if (onFront && doorAt(x, z)) continue;
        vertical(this.root, x, z);
      }
      if (!onFront) slats(this.root, a, b);
      else {
        const t = (len - DOOR_WIDE) / 2 / len;
        slats(this.root, a, { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
        slats(this.root, { x: b.x - (b.x - a.x) * t, z: b.z - (b.z - a.z) * t }, b);
      }
      for (const y of [y0 + BAND / 2, y0 + height / 2, y0 + height]) {
        if (!onFront) flat(this.root, a, b, y);
        else {
          // The front's bands stop at the door's frame.
          const t = (len - DOOR_WIDE) / 2 / len;
          flat(this.root, a, { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }, y);
          flat(this.root, { x: b.x - (b.x - a.x) * t, z: b.z - (b.z - a.z) * t }, b, y);
          if (y === y0 + height) flat(this.root, { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }, { x: b.x - (b.x - a.x) * t, z: b.z - (b.z - a.z) * t }, y);
        }
      }
    }
    // The roof: bands from the rear to the front.
    const along = { x: across.x, z: across.z };
    const span = Math.abs((x1 - x0) * along.x + (z1 - z0) * along.z);
    const rearMid = { x: centre.x - into.x * (Math.abs(x1 - x0) * 0.5 - REAR_INSET), z: centre.z - into.z * (Math.abs(z1 - z0) * 0.5 - REAR_INSET) };
    for (let i = 1; i < 6; i++) {
      const o = -span / 2 + (span * i) / 6;
      flat(this.root, { x: rearMid.x + along.x * o, z: rearMid.z + along.z * o }, { x: front.x + along.x * o, z: front.z + along.z * o }, y0 + height);
    }
    // The door: its bars and bands in a group hinged at its left edge (seen from inside, facing out), swinging out into the Hall.
    const hinge = { x: front.x - across.x * (DOOR_WIDE / 2), z: front.z - across.z * (DOOR_WIDE / 2) };
    this.door.position.set(hinge.x, 0, hinge.z);
    const local = (o: number) => ({ x: across.x * o, z: across.z * o });
    const doorBars = Math.ceil(DOOR_WIDE / BAR_GAP);
    for (let i = 1; i <= doorBars; i++) {
      const p = local((DOOR_WIDE * i) / doorBars);
      vertical(this.door, p.x, p.z);
    }
    vertical(this.door, 0, 0);
    slats(this.door, local(0), local(DOOR_WIDE));
    for (const y of [y0 + BAND / 2, y0 + height / 2, y0 + height - BAND]) flat(this.door, local(0), local(DOOR_WIDE), y);
    // The swing's sign: outward, toward the Hall.
    this.swingSign = Math.sign(into.x * across.z - into.z * across.x) || 1;
    // One mesh for the cage and one for its door, not one a bar.
    for (const g of [this.root, this.door]) this.merge(g, iron);
    this.root.add(this.door);
    if (make.iced) {
      // Icicles along its top, all round but over the door.
      const parts: THREE.BufferGeometry[] = [];
      for (let k = 0; k < 4; k++) {
        const [a, b] = [corners[k]!, corners[(k + 1) % 4]!];
        for (let i = 0; i < 9; i++) {
          const t = (i + 0.5) / 9;
          const [x, z] = [a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t];
          const long = 0.18 + 0.3 * Math.abs(Math.sin(7 * i + 3 * k));
          if (!doorAt(x, z) || Math.hypot((a.x + b.x) / 2 - front.x, (a.z + b.z) / 2 - front.z) > 0.01) parts.push(new THREE.ConeGeometry(0.05, long, 4).rotateX(Math.PI).translate(x, y0 + height - long / 2, z));
        }
      }
      const merged = this.own(mergeGeometries(parts));
      for (const p of parts) p.dispose();
      this.root.add(new THREE.Mesh(merged, this.own(new THREE.MeshLambertMaterial({ color: 0xc4dcec, flatShading: true }))));
    }
    // The cage's floor.
    const stone = this.own(new THREE.MeshLambertMaterial({ color: FLOOR_COLOR, flatShading: true }));
    const plane = this.own(new THREE.PlaneGeometry(x1 - x0, z1 - z0));
    const floor = new THREE.Mesh(plane, stone);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(centre.x, y0 + FLOOR_LIFT, centre.z);
    this.root.add(floor);
    // The Prisoner, posed once.
    const { fighter, body, colour, tuning } = view.figure;
    const figure = new FighterView(colour, tuning, body);
    const state = { tick: 0, arena: '', fighters: [fighter] } as unknown as SimState;
    const pose = drawnPose(state, state, 0, 0, tuning);
    const weapon = weaponByName(sizedTuning(tuning, fighter.size), fighter.weapon);
    figure.update(pose, weapon, fighter.size);
    // Its Body model loads after: posed once more when it is in (until then the bare Skeleton is drawn).
    void figure.ready.then(() => (this.figure === figure ? figure.update(pose, weapon, fighter.size) : undefined));
    this.figure = figure;
    this.root.add(figure.root);
    this.show();
  }

  /** The cage's look now (`CageView.look`): the door starts to swing once it is `Opened`. */
  setLook(look: CageLook): void {
    if (look !== 'Opened' && this.look === 'Opened') this.open = 0;
    this.look = look;
    this.show();
  }

  /** Swing the door, `seconds` of wall time after the last call. */
  animate(seconds: number): void {
    if (this.look !== 'Opened' || this.open >= 1) return;
    this.open = doorSwing(this.open, this.look, seconds);
    this.show();
  }

  /** `group`'s own meshes, all of `material`, as one. */
  private merge(group: THREE.Group, material: THREE.Material): void {
    const meshes = group.children.filter((c): c is THREE.Mesh => c instanceof THREE.Mesh);
    const parts = meshes.map((m) => {
      m.updateMatrix();
      return (m.geometry as THREE.BufferGeometry).clone().applyMatrix4(m.matrix);
    });
    const all = this.own(mergeGeometries(parts));
    for (const p of parts) p.dispose();
    group.remove(...meshes);
    group.add(new THREE.Mesh(all, material));
  }

  private show(): void {
    this.door.rotation.y = this.swingSign * DOOR_SWING * this.open;
    if (this.figure) this.figure.root.visible = this.look !== 'Opened';
  }

  private own<T extends { dispose(): void }>(resource: T): T {
    this.owned.push(resource);
    return resource;
  }

  dispose(): void {
    this.figure?.dispose();
    this.figure = null;
    for (const r of this.owned) r.dispose();
    this.owned.length = 0;
  }
}
