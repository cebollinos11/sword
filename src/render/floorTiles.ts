/**
 * Draws only what is near of a Delver Floor's widest meshes (render-only). A Floor's Walls, seams, sconces and clutter are one mesh a material over the whole
 * Floor, so the GPU worked out every corner of every Hall each frame, though the haze hides all but what is near. Each such mesh stays one mesh and one draw
 * call (a mesh a tile would cost the CPU more than it saves), but its triangles are sorted into square tiles, and its index holds those of the tiles in
 * sight alone. It is written again only when those change. The same triangles in the same material: the picture is the same.
 */
import * as THREE from 'three';

/** A tile's side (m): about a third as far as the haze lets you see. */
const TILE = 12;
/** A mesh of fewer triangles than this is always drawn whole. */
const LEAST = 500;

interface Tile {
  readonly box: THREE.Box3;
  /** The vertices of its triangles, corner by corner. */
  readonly corners: Uint32Array;
  shown: boolean;
}

/** One wide mesh's triangles, by tile. Whatever shares its geometry (its depth, `depthFirst.ts`) is drawn in part with it. */
export class TiledMesh {
  private readonly tiles: readonly Tile[];
  private readonly index: THREE.BufferAttribute;

  constructor(private readonly geometry: THREE.BufferGeometry) {
    // For three.js's own test of the whole mesh.
    geometry.computeBoundingSphere();
    const position = geometry.getAttribute('position');
    const from = geometry.index;
    const count = from ? from.count : position.count;
    const found = new Map<string, number[]>();
    for (let k = 0; k + 2 < count; k += 3) {
      const [a, b, c] = from ? [from.getX(k), from.getX(k + 1), from.getX(k + 2)] : [k, k + 1, k + 2];
      const tile = (axis: 'getX' | 'getZ') => Math.floor((position[axis](a) + position[axis](b) + position[axis](c)) / 3 / TILE);
      const key = `${tile('getX')},${tile('getZ')}`;
      const own = found.get(key);
      if (own) own.push(a, b, c);
      else found.set(key, [a, b, c]);
    }
    const at = new THREE.Vector3();
    this.tiles = [...found.values()].map((corners) => {
      const box = new THREE.Box3();
      for (const v of corners) box.expandByPoint(at.fromBufferAttribute(position, v));
      return { box, corners: Uint32Array.from(corners), shown: true };
    });
    this.index = new THREE.BufferAttribute(new Uint32Array(count), 1).setUsage(THREE.DynamicDrawUsage);
    geometry.setIndex(this.index);
    this.write();
  }

  /** Draw the tiles whose box `inSight` says yes to. */
  show(inSight: (box: THREE.Box3) => boolean): void {
    let changed = false;
    for (const t of this.tiles) {
      const shown = inSight(t.box);
      if (shown !== t.shown) {
        t.shown = shown;
        changed = true;
      }
    }
    if (changed) this.write();
  }

  private write(): void {
    const out = this.index.array as Uint32Array;
    let n = 0;
    for (const { shown, corners } of this.tiles) {
      if (!shown) continue;
      out.set(corners, n);
      n += corners.length;
    }
    this.geometry.setDrawRange(0, n);
    this.index.clearUpdateRanges();
    if (n === 0) return;
    this.index.addUpdateRange(0, n);
    this.index.needsUpdate = true;
  }
}

/**
 * Sort every wide mesh under `root` into tiles. `root` stands at the world's origin and its meshes still, drawn where their vertices say: call it before what
 * moves in its shader (snow, mist, flames on oil) is added.
 */
export function tileFloor(root: THREE.Object3D): TiledMesh[] {
  const out: TiledMesh[] = [];
  root.updateMatrixWorld(true);
  const still = new THREE.Matrix4();
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o instanceof THREE.InstancedMesh || o instanceof THREE.SkinnedMesh || Array.isArray(o.material) || !o.matrixWorld.equals(still)) return;
    const geometry = o.geometry as THREE.BufferGeometry;
    if ((geometry.index?.count ?? geometry.getAttribute('position')?.count ?? 0) / 3 >= LEAST) out.push(new TiledMesh(geometry));
  });
  return out;
}
