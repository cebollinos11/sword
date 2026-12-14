import * as THREE from 'three';
import type { MaterialLook } from '../mapEditor/look';

/**
 * Triangles gathered by material, then made one mesh per material (a Map Editor map's model, `mapModel.ts`): a model of a few thousand
 * shapes is drawn in a dozen draw calls. Each triangle is flat (its own three vertices); the material is a plain one named as the look says
 * (`MaterialLook.name`), which is what the game's texturing reads once the model is loaded. Render-only.
 */
/** Each geometry's triangles' corners, in order (x, y, z each), read out the first time it is laid. */
const flats = new WeakMap<THREE.BufferGeometry, Float32Array>();

function flatOf(geometry: THREE.BufferGeometry): Float32Array {
  let flat = flats.get(geometry);
  if (!flat) {
    const pos = geometry.getAttribute('position');
    const index = geometry.index;
    const n = index ? index.count : pos.count;
    flat = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) {
      const i = index ? index.getX(k) : k;
      flat[k * 3] = pos.getX(i);
      flat[k * 3 + 1] = pos.getY(i);
      flat[k * 3 + 2] = pos.getZ(i);
    }
    flats.set(geometry, flat);
  }
  return flat;
}

export class MeshBuckets {
  private readonly buckets = new Map<string, { look: MaterialLook; positions: number[] }>();

  private of(look: MaterialLook): number[] {
    let b = this.buckets.get(look.name);
    if (!b) {
      b = { look, positions: [] };
      this.buckets.set(look.name, b);
    }
    return b.positions;
  }

  /** A convex polygon (a triangle fan from its first corner). */
  polygon(look: MaterialLook, points: readonly THREE.Vector3Like[]): void {
    const out = this.of(look);
    for (let k = 1; k + 1 < points.length; k++) for (const p of [points[0]!, points[k]!, points[k + 1]!]) out.push(p.x, p.y, p.z);
  }

  /** A quadrilateral a, b, c, d (in order round it). */
  quad(look: MaterialLook, a: THREE.Vector3Like, b: THREE.Vector3Like, c: THREE.Vector3Like, d: THREE.Vector3Like): void {
    this.polygon(look, [a, b, c, d]);
  }

  /** A box from (x0, y0, z0) to (x1, y1, z1), axis-aligned. */
  box(look: MaterialLook, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    const v = (x: number, y: number, z: number) => ({ x, y, z });
    this.quad(look, v(x0, y1, z0), v(x1, y1, z0), v(x1, y1, z1), v(x0, y1, z1));
    this.quad(look, v(x0, y0, z0), v(x0, y0, z1), v(x1, y0, z1), v(x1, y0, z0));
    this.quad(look, v(x0, y0, z0), v(x1, y0, z0), v(x1, y1, z0), v(x0, y1, z0));
    this.quad(look, v(x0, y0, z1), v(x0, y1, z1), v(x1, y1, z1), v(x1, y0, z1));
    this.quad(look, v(x0, y0, z0), v(x0, y1, z0), v(x0, y1, z1), v(x0, y0, z1));
    this.quad(look, v(x1, y0, z0), v(x1, y0, z1), v(x1, y1, z1), v(x1, y1, z0));
  }

  /** A wall `thickness` thick, centred on the segment a-b, from `bottom` to `top`. */
  slab(look: MaterialLook, a: { x: number; z: number }, b: { x: number; z: number }, bottom: number, top: number, thickness: number): void {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz) || 1;
    const nx = (-dz / len) * (thickness / 2);
    const nz = (dx / len) * (thickness / 2);
    // Corners 0-3 at the bottom, 4-7 at the top; a then b, either side of the line.
    const c = (k: number) => {
      const end = k & 1 ? b : a;
      const side = k & 2 ? 1 : -1;
      return { x: end.x + side * nx, y: k & 4 ? top : bottom, z: end.z + side * nz };
    };
    for (const [p, q, r, s] of [
      [0, 1, 5, 4],
      [3, 2, 6, 7],
      [2, 0, 4, 6],
      [1, 3, 7, 5],
      [4, 5, 7, 6],
      [2, 3, 1, 0],
    ] as const)
      this.quad(look, c(p), c(q), c(r), c(s));
  }

  /**
   * A three.js geometry (indexed or not, left as it was), placed by `matrix`. Its triangles' corners are read out once per geometry and kept
   * (`flatOf`), so laying the same shape a thousand times clones nothing.
   */
  geometry(look: MaterialLook, geometry: THREE.BufferGeometry, matrix: THREE.Matrix4): void {
    const flat = flatOf(geometry);
    const e = matrix.elements;
    const out = this.of(look);
    for (let i = 0; i < flat.length; i += 3) {
      const x = flat[i]!;
      const y = flat[i + 1]!;
      const z = flat[i + 2]!;
      const w = 1 / (e[3]! * x + e[7]! * y + e[11]! * z + e[15]!);
      out.push((e[0]! * x + e[4]! * y + e[8]! * z + e[12]!) * w, (e[1]! * x + e[5]! * y + e[9]! * z + e[13]!) * w, (e[2]! * x + e[6]! * y + e[10]! * z + e[14]!) * w);
    }
  }

  /** How many triangles are laid so far, over every material. */
  get triangles(): number {
    let n = 0;
    for (const b of this.buckets.values()) n += b.positions.length / 9;
    return n;
  }

  /** Every triangle laid so far, over every material, as corners (x, y, z each): 9 numbers a triangle. */
  positions(): Float32Array {
    const out = new Float32Array(this.triangles * 9);
    let at = 0;
    for (const b of this.buckets.values()) {
      out.set(b.positions, at);
      at += b.positions.length;
    }
    return out;
  }

  /** One mesh per material, in the order the materials were first used, each named as its material. */
  meshes(): THREE.Mesh[] {
    return [...this.buckets.values()]
      .filter((b) => b.positions.length > 0)
      .map(({ look, positions }) => {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geometry.computeVertexNormals();
        const material = new THREE.MeshStandardMaterial({ name: look.name, color: look.colour, roughness: 1, metalness: 0, side: THREE.DoubleSide });
        if (look.emissive) {
          material.emissive.set(look.emissive.colour);
          material.emissiveIntensity = look.emissive.strength;
        }
        const mesh = new THREE.Mesh(geometry, material);
        mesh.name = look.name;
        return mesh;
      });
  }
}
