/**
 * The playing cards a cast flings (a Royal Flush, data/specials.json): the ten, jack, queen, king and ace of hearts, oversized so they read across an
 * Arena. Their models, how they lie in flight, and how a hand of them is held. Pure functions of the drawn poses; render-only (ADR 0001).
 */
import * as THREE from 'three';
import { TICK_SECONDS, type SkeletonPose, type Vec3 } from '../sim';
import { merged, plain } from './lowPoly';

/** A card's size (m): across, along (its top at +z) and through. */
const WIDTH = 0.15;
export const CARD_LENGTH = 0.21;
const THICK = 0.006;
/** How far (m) a mark stands off the card it is on, and off the mark under it. */
const PRINT = 0.0012;

const PAPER = 0xfffaf0;
/** A card's edge, darker, so cards over each other in a hand read apart. */
const EDGE = 0x8f8474;
const RED = 0xd01424;
const BACK = 0xa01024;
const GILT = 0xf0c860;

/** The hand, in order: what each card of a cast's `shots` is, leftmost first. */
export const CARD_RANKS = ['10', 'J', 'Q', 'K', 'A'] as const;
/** The Explosive Ace's card: the ace of hearts. */
export const ACE = CARD_RANKS.indexOf('A');

/** A stroke of a rank's glyph, on a grid one wide and two high from its bottom left. */
type Stroke = readonly [x0: number, y0: number, x1: number, y1: number];
const GLYPHS: Readonly<Record<(typeof CARD_RANKS)[number], readonly Stroke[]>> = {
  '10': [[0, 0, 0, 2], [0.5, 0, 0.5, 2], [1.1, 0, 1.1, 2], [0.5, 0, 1.1, 0], [0.5, 2, 1.1, 2]],
  J: [[1, 0.3, 1, 2], [0.2, 0, 0.8, 0], [0, 0.2, 0, 0.6], [0.4, 2, 1, 2]],
  Q: [[0, 0.2, 0, 2], [1, 0.2, 1, 2], [0, 2, 1, 2], [0, 0.2, 1, 0.2], [0.55, 0.65, 1.15, -0.1]],
  K: [[0, 0, 0, 2], [0, 0.9, 1, 2], [0.2, 1.1, 1, 0]],
  A: [[0, 0, 0.5, 2], [1, 0, 0.5, 2], [0.2, 0.7, 0.8, 0.7]],
};
/** A glyph's unit, and its strokes' thickness (m). */
const UNIT = 0.021;
const STROKE = 0.009;

/** A stroke as a flat bar facing +z, `(x, y)` its glyph's bottom left. */
function stroke([x0, y0, x1, y1]: Stroke, x: number, y: number): THREE.BufferGeometry {
  const [dx, dy] = [(x1 - x0) * UNIT, (y1 - y0) * UNIT];
  return new THREE.PlaneGeometry(Math.hypot(dx, dy) + STROKE, STROKE).rotateZ(Math.atan2(dy, dx)).translate(x + ((x0 + x1) / 2) * UNIT, y + ((y0 + y1) / 2) * UNIT, 0);
}

/** A heart `size` m high about the origin, its point down, facing +z. */
function heart(size: number): THREE.BufferGeometry {
  const outline = Array.from({ length: 20 }, (_, k) => {
    const t = (k / 20) * 2 * Math.PI;
    const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    return new THREE.Vector2((16 * Math.sin(t) ** 3 * size) / 29, ((y + 2.5) * size) / 29);
  });
  return new THREE.ShapeGeometry(new THREE.Shape(outline));
}

/** A card's outline, its corners cut, `inset` m in from its edge. */
function outline(inset: number): THREE.Shape {
  const [x, y, cut] = [WIDTH / 2 - inset, CARD_LENGTH / 2 - inset, 0.016];
  return new THREE.Shape([[x - cut, y], [x, y - cut], [x, cut - y], [x - cut, -y], [cut - x, -y], [-x, cut - y], [-x, y - cut], [cut - x, y]].map(([a, b]) => new THREE.Vector2(a, b)));
}

/** From drawn flat (right +x, up +y, facing +z) to a card's face (facing +y, its top at +z) and its back (facing -y). */
const ON_FACE = new THREE.Matrix4().set(-1, 0, 0, 0, 0, 0, 1, THICK / 2, 0, 1, 0, 0, 0, 0, 0, 1);
const ON_BACK = new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, -1, -THICK / 2, 0, 1, 0, 0, 0, 0, 0, 1);

/** Card `n` of the hand, lying along +z about its middle: its face up with its rank in two corners round a heart, a gilt lozenge on its red back. */
function cardModel(n: number): THREE.BufferGeometry {
  const print = (g: THREE.BufferGeometry, colour: number, on: THREE.Matrix4, layer: number) => plain(g.translate(0, 0, layer * PRINT), colour).applyMatrix4(on);
  const corner = () => GLYPHS[CARD_RANKS[n]!].map((s) => stroke(s, -WIDTH / 2 + 0.018, CARD_LENGTH / 2 - 0.062));
  const lozenge = (size: number) => new THREE.PlaneGeometry(size, size).rotateZ(Math.PI / 4).scale(0.75, 1.1, 1);
  return merged(
    plain(new THREE.ExtrudeGeometry(outline(0), { depth: THICK, bevelEnabled: false }).translate(0, 0, -THICK / 2), EDGE).applyMatrix4(new THREE.Matrix4().makeRotationX(-Math.PI / 2)),
    print(new THREE.ShapeGeometry(outline(0.003)), PAPER, ON_FACE, 1),
    print(heart(0.074), RED, ON_FACE, 2),
    ...corner().map((g) => print(g, RED, ON_FACE, 2)),
    ...corner().map((g) => print(g.rotateZ(Math.PI), RED, ON_FACE, 2)),
    print(new THREE.ShapeGeometry(outline(0.003)), PAPER, ON_BACK, 1),
    print(new THREE.ShapeGeometry(outline(0.013)), BACK, ON_BACK, 2),
    print(lozenge(0.085), GILT, ON_BACK, 3),
    print(lozenge(0.06), BACK, ON_BACK, 4),
    print(lozenge(0.03), GILT, ON_BACK, 5),
  );
}

/** Each card's model, built once and shared by every mesh of it (nobody frees them). */
const built: THREE.BufferGeometry[] = [];

/** Card `n` of the hand (round again past its end), drawn with `material`, which reads its geometry's colours. */
export function cardMesh(n: number, material: THREE.Material): THREE.Group {
  const k = n % CARD_RANKS.length;
  const g = new THREE.Group();
  g.add(new THREE.Mesh((built[k] ??= cardModel(k)), material));
  return g;
}

/** Which card is drawn for one that stopped at `point`, where the Simulation no longer says: the same however often it is drawn. */
export const cardAt = (point: Vec3): number => Math.floor(Math.abs(point.x * 61 + point.y * 37 + point.z * 89)) % CARD_RANKS.length;

/** How fast (turns per second) a card in flight spins flat about its middle. */
const TURNS_PER_SECOND = 4;
/** How far (radians) a card `ticks` (and `alpha` of one more) into its flight has spun, from leaving the hand top first. */
export const cardSpin = (ticks: number, alpha = 0): number => 2 * Math.PI * TURNS_PER_SECOND * (ticks + alpha) * TICK_SECONDS;

/** How far (radians) a card in flight leans to its side, so its face shows from behind and from the front as it spins. */
const LEAN = 0.35;
const FORWARD = new THREE.Vector3(0, 0, 1);
const UP = new THREE.Vector3(0, 1, 0);
const turn = new THREE.Quaternion();

/** Turn a card to fly along `velocity`, flat but for its lean, `spin` radians round. */
export function orientCard(mesh: THREE.Object3D, velocity: Vec3, spin: number): void {
  const v = new THREE.Vector3(velocity.x, velocity.y, velocity.z);
  if (v.lengthSq() < 1e-12) return;
  mesh.quaternion.setFromUnitVectors(FORWARD, v.normalize());
  mesh.quaternion.multiply(turn.setFromAxisAngle(FORWARD, LEAN)).multiply(turn.setFromAxisAngle(UP, spin));
}

/** How far apart (radians) cards fanned out in a hand stand, and the whole fan at most. */
const FAN_STEP = 0.32;
const FAN_MAX = 1.9;
/** How far (m) out of the fist a held card's middle is, and how far each lies in front of the one under it. */
const FAN_REACH = CARD_LENGTH / 2 - 0.005;
const FAN_LAYER = THICK + 7 * PRINT;

/** Card `k` of `n` fanned out in the left hand of `pose`: held by its bottom edge, its top (`tip`) standing up out of the fist, the fan spread across the forearm, its `face` to who holds it. */
export function fannedCard(pose: SkeletonPose, k: number, n: number): { centre: Vec3; tip: Vec3; face: Vec3 } {
  const { leftHand: h, leftElbow: e, chest: c } = pose.joints;
  const arm = new THREE.Vector3(h.x - e.x, h.y - e.y, h.z - e.z).normalize();
  // Up as far as it can be, square to the forearm.
  const up = new THREE.Vector3(0, 1, 0).addScaledVector(arm, -arm.y);
  if (up.lengthSq() < 1e-6) up.set(0, 0, 1);
  up.normalize();
  const axis = new THREE.Vector3().crossVectors(arm, up).normalize();
  // Its holder's side of the fan. Each card lies over the one to its left as they see it, so every rank, in the top left corner, shows.
  const side = axis.dot(new THREE.Vector3(c.x - h.x, c.y - h.y, c.z - h.z)) < 0 ? -1 : 1;
  const face = axis.clone().multiplyScalar(side);
  const spread = n < 2 ? 0 : (k / (n - 1) - 0.5) * Math.min(FAN_MAX, FAN_STEP * (n - 1));
  const tip = up.applyAxisAngle(axis, spread);
  const centre = new THREE.Vector3(h.x, h.y, h.z).addScaledVector(tip, FAN_REACH).addScaledVector(face, -side * (k - (n - 1) / 2) * FAN_LAYER);
  return { centre: { x: centre.x, y: centre.y, z: centre.z }, tip: { x: tip.x, y: tip.y, z: tip.z }, face: { x: face.x, y: face.y, z: face.z } };
}

/** Place a card's mesh as `fannedCard` has it. */
export function placeFanned(mesh: THREE.Object3D, { centre, tip, face }: ReturnType<typeof fannedCard>): void {
  const z = new THREE.Vector3(tip.x, tip.y, tip.z);
  const y = new THREE.Vector3(face.x, face.y, face.z);
  mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(y, z), y, z));
  mesh.position.set(centre.x, centre.y, centre.z);
}
