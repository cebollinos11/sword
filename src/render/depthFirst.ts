/**
 * Draws a Delver Floor's stone depth first (render-only). A Floor's Walls, floors and ceilings are a few big meshes, each one draw that the camera sees in
 * no order at all: a Wall three rooms away is often drawn, lit by every torch, and then covered by the Wall in front. Lighting a pixel of stone is by far the
 * dearest thing in the frame, so each such mesh is first drawn into the depth buffer alone (no colour, no light, no texture: next to nothing), then the
 * Fighters, and the stone itself last: of each pixel only the stone that shows is lit, and none behind a Fighter. The picture is the same.
 */
import * as THREE from 'three';

/** Opaque things are drawn by `renderOrder`: the depth, then all else (0), then the stone. */
const DEPTH_ORDER = -1;
const STONE_ORDER = 1;

/** What `material` is on every material worth it (`markStone`). */
const STONE = 'depthFirst';

/** `material` is dear to light and covers much of the picture: its meshes are drawn depth first. */
export function markStone(material: THREE.Material): void {
  material.userData[STONE] = true;
}

/**
 * The depth alone, one per way its faces are seen. It is pushed a hair away from the eye, so the stone, drawn by another shader that may round
 * otherwise, always passes its own depth.
 */
const depths = new Map<THREE.Side, THREE.MeshBasicMaterial>();
function depthMaterial(side: THREE.Side): THREE.MeshBasicMaterial {
  let m = depths.get(side);
  if (!m) depths.set(side, (m = new THREE.MeshBasicMaterial({ name: 'depthFirst', colorWrite: false, fog: false, side, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })));
  return m;
}

/** A mesh's depth: it hangs off the mesh, so it is hidden, moved and dropped with it, and shares its geometry. */
export class DepthFirst extends THREE.Mesh {
  constructor(of: THREE.Mesh) {
    super(of.geometry, depthMaterial((of.material as THREE.Material).side));
    this.name = 'depthFirst';
    this.renderOrder = DEPTH_ORDER;
    this.matrixAutoUpdate = false;
  }
}

/** Have every mesh of stone under `root` drawn depth first. Each is done once. */
export function drawDepthFirst(root: THREE.Object3D): void {
  const stone: THREE.Mesh[] = [];
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o instanceof DepthFirst || o instanceof THREE.InstancedMesh || o instanceof THREE.SkinnedMesh || Array.isArray(o.material)) return;
    const m = o.material as THREE.Material;
    if (m.userData[STONE] === true && !m.transparent && !o.children.some((c) => c instanceof DepthFirst)) stone.push(o);
  });
  for (const mesh of stone) {
    mesh.renderOrder = STONE_ORDER;
    mesh.add(new DepthFirst(mesh));
  }
}
