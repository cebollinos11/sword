import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { cullRooms } from './kitModel';

/** A Hall's kit as one mesh: a box over its rect, 6 m high. */
const hall = (x0: number, z0: number, x1: number, z1: number) =>
  new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 6, z1 - z0).translate((x0 + x1) / 2, 3, (z0 + z1) / 2));

describe('cullRooms', () => {
  // At the origin, looking along -z, 90° across, 36 m far.
  const camera = new THREE.PerspectiveCamera(90, 1, 0.1, 36);
  camera.position.set(0, 2, 0);
  const seen = (mesh: THREE.Mesh, at = new THREE.Vector3()) => {
    const group = new THREE.Group();
    group.position.copy(at);
    group.add(mesh);
    cullRooms(group, camera);
    return mesh.visible;
  };

  it('draws the Hall the camera stands in, one ahead and one only its edge shows of', () => {
    expect(seen(hall(-10, -10, 10, 10))).toBe(true);
    expect(seen(hall(-5, -30, 5, -20))).toBe(true);
    expect(seen(hall(18, -40, 60, -10))).toBe(true);
  });

  it('leaves out one behind, one beside, one past the haze and one off the corner of the view', () => {
    expect(seen(hall(-10, 5, 10, 25))).toBe(false);
    expect(seen(hall(15, -8, 45, 10))).toBe(false);
    expect(seen(hall(-5, -60, 5, -40))).toBe(false);
    // It passes every side of the view by itself (part of it is nearer than the far end, part is inside the right side's plane), yet lies off the corner.
    expect(seen(hall(40, -60, 60, -20))).toBe(false);
  });

  it('reads a group where it stands', () => {
    expect(seen(hall(-5, 5, 5, 15), new THREE.Vector3(0, 0, -30))).toBe(true);
  });
});
