import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { mapMotion, moveBy, type MapMotion } from './mapMotion';

const nose = (o: THREE.Object3D) => new THREE.Vector3(0, 0, 1).applyEuler(o.rotation);

describe('what moves on a Battle map', () => {
  it.each([75, -110])('flies nose first round its ellipse (a round of %i s)', (period) => {
    const fly: MapMotion = { kind: 'fly', x: 3, z: -4, rx: 33, rz: 20, y: 24, period, phase: 0.25 };
    const node = new THREE.Object3D();
    for (let t = 0; t < 120; t += 7) {
      moveBy(node, fly, 0, t);
      const from = node.position.clone();
      expect(((from.x - 3) / 33) ** 2 + ((from.z + 4) / 20) ** 2).toBeCloseTo(1, 6);
      expect(Math.abs(from.y - 24)).toBeLessThan(1);
      const ahead = nose(node).setY(0).normalize();
      moveBy(node, fly, 0, t + 0.01);
      expect(node.position.clone().sub(from).setY(0).normalize().dot(ahead)).toBeGreaterThan(0.99);
    }
  });

  it('hovers about the height it was modelled at, however often its model is shown', () => {
    const model = new THREE.Group();
    const genie = new THREE.Mesh();
    genie.position.y = 18;
    genie.matrixAutoUpdate = false;
    genie.userData.motion = { kind: 'hover', rise: 0.5, period: 8, turn: 40 } satisfies MapMotion;
    model.add(genie);
    mapMotion(model)!(2);
    expect(genie.position.y).toBeCloseTo(18.5);
    mapMotion(model)!(6);
    expect(genie.position.y).toBeCloseTo(17.5);
    expect(genie.matrixAutoUpdate).toBe(true);
  });

  it('is nothing on a model where nothing moves', () => {
    expect(mapMotion(new THREE.Group().add(new THREE.Mesh()))).toBeNull();
  });
});
