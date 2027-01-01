import { expect, it } from 'vitest';
import type * as THREE from 'three';
import { disposeHalos, FLAME_HALOS } from './flameHalos';
import { TorchLights } from './delverTorches';

it('draws a halo at every flame, lit or not, in its colour, as one mesh, and frees it', () => {
  const flames = Array.from({ length: 30 }, (_, i) => ({ x: i * 4, y: 2, z: -i, colour: i === 20 ? 0x6fa8ff : 0xffa050 }));
  const { group } = new TorchLights(flames);
  const halos = group.getObjectByName(FLAME_HALOS) as THREE.Mesh<THREE.InstancedBufferGeometry>;
  expect(halos.geometry.instanceCount).toBe(30);
  expect([...(halos.geometry.attributes.flame as THREE.BufferAttribute).array.slice(80, 84)]).toEqual([80, 2, -20, 20]);
  expect((halos.geometry.attributes.tint as THREE.BufferAttribute).getZ(20)).toBeCloseTo(1);
  let freed = 0;
  halos.geometry.addEventListener('dispose', () => freed++);
  disposeHalos(group);
  expect(freed).toBe(1);
  expect((new TorchLights([]).group.getObjectByName(FLAME_HALOS) as THREE.Mesh).visible).toBe(false);
});
