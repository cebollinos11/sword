import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { tileFloor } from './floorTiles';

/** `n` small triangles along x, a metre apart. */
function row(n: number): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(Array.from({ length: n }, (_, k) => [k, 0, 0, k + 0.5, 0, 0, k, 1, 0.5]).flat(), 3));
  return new THREE.Mesh(geometry, new THREE.MeshLambertMaterial());
}
/** The triangles drawn of `mesh`, by where each starts along x. */
function drawn(mesh: THREE.Mesh): number[] {
  const { index, drawRange } = mesh.geometry;
  const out: number[] = [];
  for (let k = 0; k < drawRange.count; k += 3) {
    const v = index!.getX(k);
    expect([index!.getX(k + 1), index!.getX(k + 2)]).toEqual([v + 1, v + 2]);
    out.push(v / 3);
  }
  return out.sort((a, b) => a - b);
}
const upTo = (n: number) => Array.from({ length: n }, (_, k) => k);

describe('tileFloor', () => {
  it('draws every triangle once while all is in sight', () => {
    const mesh = row(1200);
    tileFloor(new THREE.Group().add(mesh));
    expect(drawn(mesh)).toEqual(upTo(1200));
  });

  it('draws all of each tile in sight and nothing of the rest, and comes back whole', () => {
    const mesh = row(1200);
    const [tiled] = tileFloor(new THREE.Group().add(mesh));
    const view = new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(30, 2, 2));
    tiled!.show((box) => view.intersectsBox(box));
    expect(drawn(mesh)).toEqual(upTo(36));
    tiled!.show(() => false);
    expect(drawn(mesh)).toEqual([]);
    tiled!.show(() => true);
    expect(drawn(mesh)).toEqual(upTo(1200));
  });

  it('sends the GPU nothing while the same tiles are in sight', () => {
    const mesh = row(1200);
    const [tiled] = tileFloor(new THREE.Group().add(mesh));
    const before = mesh.geometry.index!.version;
    tiled!.show(() => true);
    expect(mesh.geometry.index!.version).toBe(before);
  });

  it('leaves alone a small mesh, and one that does not stand at the origin', () => {
    const small = row(20);
    const moved = row(1200);
    moved.position.x = 5;
    expect(tileFloor(new THREE.Group().add(small, moved))).toEqual([]);
    expect(small.geometry.index).toBeNull();
  });
});
