import { afterEach, expect, it } from 'vitest';
import * as THREE from 'three';
import { LavaLights } from './delverLava';
import { TorchLights } from './delverTorches';
import { FLAME_HALOS } from './flameHalos';
import { coolShadows, halos, torchShadows } from './lightSettings';
import { TorchShade } from './torchShade';

afterEach(() => [torchShadows, halos, coolShadows].forEach((t) => t.set(true)));

it('each setting takes hold from the next frame, both ways, on the same lights', () => {
  const shade = new TorchShade([]);
  const torches = new TorchLights([{ x: 2, y: 2, z: 0, colour: 0xffa050 }], shade);
  const lava = new LavaLights([{ x: 3, y: 0, z: 0 }], undefined, shade);
  const camera = new THREE.PerspectiveCamera();
  const flame = torches.flameLights[0]!;
  const lantern = torches.group.children.filter((o): o is THREE.PointLight => o instanceof THREE.PointLight).at(-1)!;
  const halo = (torches.group.getObjectByName(FLAME_HALOS) as THREE.Mesh).material as THREE.Material;
  const look = () => {
    torches.update(camera, 1);
    lava.update(camera, 1);
    return { rows: [flame.decay > 16, lava.lavaLights[0]!.decay > 16], flame: flame.intensity, lantern: lantern.intensity, colour: lantern.color.getHex(), halo: halo.visible };
  };
  const on = look();
  expect([on.rows, on.halo]).toEqual([[true, true], true]);
  torchShadows.set(false);
  const unshaded = look();
  expect(unshaded.rows).toEqual([false, false]);
  expect(unshaded.flame).toBeLessThan(on.flame);
  expect(unshaded.lantern).toBeGreaterThan(on.lantern);
  halos.set(false);
  expect(look().halo).toBe(false);
  coolShadows.set(false);
  expect(look().colour).not.toBe(on.colour);
  for (const t of [torchShadows, halos, coolShadows]) t.set(true);
  expect(look()).toEqual(on);
});
