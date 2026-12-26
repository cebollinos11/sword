/** A rope drawn between two points: a hook's (`daggerView.ts`). Render-only. */
import * as THREE from 'three';

/** How far a slack rope hangs at its middle, as a share of its length. */
export const ROPE_SAG = 0.06;

const SEGMENTS = 12;
const RADIUS = 0.014;
const UP = new THREE.Vector3(0, 1, 0);

/** One length of rope, shared by every segment of every rope (nobody frees it), and what it is drawn with. */
const segment = new THREE.CylinderGeometry(RADIUS, RADIUS, 1, 5, 1, true);
const hemp = new THREE.MeshLambertMaterial({ color: 0xb89a66, emissive: 0x2a2114 });

/** A rope of straight segments hung along a parabola. */
export class RopeLine {
  readonly mesh = new THREE.InstancedMesh(segment, hemp, SEGMENTS);
  private readonly at = new THREE.Matrix4();
  private readonly turn = new THREE.Quaternion();
  private readonly size = new THREE.Vector3(1, 1, 1);

  constructor() {
    // Its bounds change every frame.
    this.mesh.frustumCulled = false;
  }

  /** Hang it from `a` to `b`, its middle `sag` of its length below the line between them. */
  stretch(a: THREE.Vector3, b: THREE.Vector3, sag: number): void {
    const drop = a.distanceTo(b) * sag;
    const point = (k: number): THREE.Vector3 => {
      const t = k / SEGMENTS;
      const p = a.clone().lerp(b, t);
      p.y -= 4 * drop * t * (1 - t);
      return p;
    };
    let from = point(0);
    for (let k = 0; k < SEGMENTS; k++) {
      const to = point(k + 1);
      const way = to.clone().sub(from);
      const length = way.length();
      this.size.y = length;
      if (length > 1e-6) this.turn.setFromUnitVectors(UP, way.divideScalar(length));
      this.mesh.setMatrixAt(k, this.at.compose(from.clone().lerp(to, 0.5), this.turn, this.size));
      from = to;
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
