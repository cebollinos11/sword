/**
 * What moves on a hand-built Battle map's model by itself: a node of the .glb that carries a `motion` (its glTF `extras`, read as `userData`)
 * is moved by it, and water drifts. Render-only, and a function of the time alone, so a model shared between Matches needs no reset.
 */
import * as THREE from 'three';

/** A thing that hangs in the air over its own place, rising and falling, and slowly turns round (the Palace's genie). Seconds, metres. */
interface Hover {
  readonly kind: 'hover';
  readonly rise: number;
  /** Seconds of one rise and fall, and of one turn right round. */
  readonly period: number;
  readonly turn: number;
}
/** A thing that flies round an ellipse about (x, z) at height `y`, nose first, banking into the turn (a flying carpet; +z is its nose). */
interface Fly {
  readonly kind: 'fly';
  readonly x: number;
  readonly z: number;
  readonly rx: number;
  readonly rz: number;
  readonly y: number;
  /** Seconds of one round, negative the other way round. */
  readonly period: number;
  /** Where on its round it starts, 0 to 1. */
  readonly phase: number;
}
export type MapMotion = Hover | Fly;

const TURN = 2 * Math.PI;
/** How far (m) a flying thing bobs, how often (radians a second), and how far it banks (radians). */
const BOB = 0.6;
const BOB_RATE = 0.9;
const BANK = 0.22;
/** How fast water drifts, in repeats of its texture a second. */
const DRIFT = [0.018, 0.03] as const;

/** Put `node` where `motion` has it at `seconds`; `home` is the height it was modelled at. */
export function moveBy(node: THREE.Object3D, motion: MapMotion, home: number, seconds: number): void {
  if (motion.kind === 'hover') {
    node.position.y = home + motion.rise * Math.sin((TURN * seconds) / motion.period);
    node.rotation.y = (TURN * (seconds % motion.turn)) / motion.turn;
    return;
  }
  const a = TURN * (((seconds / motion.period) % 1) + motion.phase);
  const way = Math.sign(motion.period);
  const bob = BOB_RATE * seconds + TURN * motion.phase;
  node.position.set(motion.x + motion.rx * Math.cos(a), motion.y + BOB * Math.sin(bob), motion.z + motion.rz * Math.sin(a));
  // Heading first, then the nose up or down and the bank, in the heading's own frame.
  node.rotation.set(-0.1 * Math.cos(bob), Math.atan2(-motion.rx * Math.sin(a) * way, motion.rz * Math.cos(a) * way), way * BANK, 'YXZ');
}

/** `model`'s animation: the function to call each frame with the time (s), or null when nothing on it moves. */
export function mapMotion(model: THREE.Object3D): ((seconds: number) => void) | null {
  const moving: { node: THREE.Object3D; motion: MapMotion; home: number }[] = [];
  const water = new Set<THREE.Texture>();
  model.traverse((o) => {
    const motion = o.userData.motion as MapMotion | undefined;
    if (motion) {
      // Shared between Matches: the height it was modelled at is kept from the first time.
      const home = (o.userData.home ??= o.position.y) as number;
      // The model's meshes are fixed (`prepared`): this one is not.
      o.matrixAutoUpdate = true;
      moving.push({ node: o, motion, home });
    }
    if (!(o instanceof THREE.Mesh)) return;
    for (const m of (Array.isArray(o.material) ? o.material : [o.material]) as (THREE.Material & { map?: THREE.Texture | null })[]) if (/_Water$/.test(m.name) && m.map) water.add(m.map);
  });
  if (moving.length === 0 && water.size === 0) return null;
  return (seconds) => {
    for (const { node, motion, home } of moving) moveBy(node, motion, home, seconds);
    for (const map of water) map.offset.set((seconds * DRIFT[0]) % 1, (seconds * DRIFT[1]) % 1);
  };
}
