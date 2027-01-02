import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DepthFirst, drawDepthFirst, markStone } from './depthFirst';

const mesh = (material: THREE.Material): THREE.Mesh => new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);

describe('drawDepthFirst', () => {
  it('gives each mesh of stone one depth of its own geometry, drawn before all else and the stone after', () => {
    const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
    markStone(material);
    const stone = mesh(material);
    const root = new THREE.Group().add(stone);
    drawDepthFirst(root);
    drawDepthFirst(root);
    expect(stone.children).toHaveLength(1);
    const depth = stone.children[0] as DepthFirst;
    expect(depth).toBeInstanceOf(DepthFirst);
    expect(depth.geometry).toBe(stone.geometry);
    expect((depth.material as THREE.Material).colorWrite).toBe(false);
    // Its faces are seen the same way, or it would hide what shows, or not hide what it should.
    expect((depth.material as THREE.Material).side).toBe(THREE.DoubleSide);
    expect(depth.renderOrder).toBeLessThan(0);
    expect(stone.renderOrder).toBeGreaterThan(0);
  });

  it('leaves the rest as it is: what is not stone, and what is seen through', () => {
    const clear = new THREE.MeshLambertMaterial({ transparent: true });
    markStone(clear);
    const others = [mesh(new THREE.MeshLambertMaterial()), mesh(clear)];
    drawDepthFirst(new THREE.Group().add(...others));
    for (const o of others) {
      expect(o.children).toHaveLength(0);
      expect(o.renderOrder).toBe(0);
    }
  });
});
