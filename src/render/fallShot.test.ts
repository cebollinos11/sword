import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createMatch, type FighterState } from '../sim';
import { loadTuningData } from '../tuning';
import { fallCentre, FallShot } from './fallShot';

const tuning = loadTuningData();
const up = createMatch(tuning, { arena: 'circle', bestOf: 1 }).duel.fighters[0]!;
const killedFrom = (x: number, z: number): FighterState => ({
  ...up,
  hp: 0,
  death: { tick: 5, cause: 'Hit', blow: { point: { x: 0, y: 1, z: 0 }, bladeSpeed: 5, direction: 'Left', from: { x: up.position.x + x, z: up.position.z + z } } },
});
const at = { x: up.position.x, y: 0, z: up.position.z };
const HOLD = 3;
/** The camera on an ally far off, as the screen would place it. */
const ally = (camera: THREE.PerspectiveCamera) => camera.position.set(100, 5, 100);
const cameraAt = (x: number, y: number, z: number) => {
  const c = new THREE.PerspectiveCamera();
  c.position.set(x, y, z);
  return c;
};

describe('the Fall Shot', () => {
  it('stays with the body for the hold, from where the camera was, then flies to what is watched next with no cut', () => {
    const shot = new FallShot();
    const dead = killedFrom(1, 0);
    const start = new THREE.Vector3(at.x, 2.5, at.z - 2);
    const camera = cameraAt(start.x, start.y, start.z);
    expect(shot.update(1 / 60, up, camera, HOLD)).toBe(false);
    let last = start.clone();
    let shown = 0;
    let arrived = false;
    for (let t = 0; t < 6 * 60; t++) {
      if (shot.update(1 / 60, dead, camera, HOLD)) {
        shown++;
        shot.place(camera, tuning.camera, dead, at, 0);
        expect(Math.hypot(camera.position.x - at.x, camera.position.z - at.z)).toBeLessThan(tuning.camera.orbitDistance + 1);
      } else {
        ally(camera);
        shot.settle(camera);
        arrived = camera.position.distanceTo(new THREE.Vector3(100, 5, 100)) < 1e-6;
      }
      // Some 140 m in 1.4 s, eased: under 6 m a frame. A cut would be all of it.
      expect(camera.position.distanceTo(last)).toBeLessThan(6);
      last = camera.position.clone();
    }
    expect(shot.within(HOLD)).toBe(false);
    expect(Math.abs(shown / 60 - HOLD)).toBeLessThan(0.05);
    expect(arrived).toBe(true);
  });

  it('turns to look at the body as it draws back', () => {
    const shot = new FallShot();
    const dead = killedFrom(20, 0);
    const camera = cameraAt(at.x, 2.5, at.z - 2);
    camera.lookAt(at.x + 50, 2.5, at.z);
    shot.update(0.1, up, camera, HOLD);
    for (let t = 0; t < 20; t++) if (shot.update(0.1, dead, camera, HOLD)) shot.place(camera, tuning.camera, dead, at, 0);
    const toBody = new THREE.Vector3(at.x, tuning.camera.lookHeight / 2, at.z).sub(camera.position).normalize();
    expect(camera.getWorldDirection(new THREE.Vector3()).angleTo(toBody)).toBeLessThan(0.01);
  });

  it('frames the killer with the body when it is near, else the body alone', () => {
    expect(fallCentre(killedFrom(2, 0), at).x).toBeCloseTo(at.x + 1);
    expect(fallCentre(killedFrom(20, 0), at)).toEqual(at);
    expect(fallCentre({ ...up, death: { tick: 5, cause: 'Lava', blow: null } }, at)).toEqual(at);
  });

  it('does not play for a body already lying as the screen opens, and ends as the Fighter is back up', () => {
    const shot = new FallShot();
    const camera = cameraAt(0, 2, 0);
    const dead = killedFrom(1, 0);
    expect(shot.update(0.1, dead, camera, HOLD)).toBe(false);
    shot.update(0.1, up, camera, HOLD);
    expect(shot.update(0.1, dead, camera, HOLD)).toBe(true);
    expect(shot.update(0.1, up, camera, HOLD)).toBe(false);
    ally(camera);
    shot.settle(camera);
    expect(camera.position.x).toBe(100);
    // It falls again: shown again.
    expect(shot.update(0.1, dead, camera, HOLD)).toBe(true);
  });

  it('is not shown for a fall that ends the fight', () => {
    const shot = new FallShot();
    const camera = cameraAt(0, 2, 0);
    shot.update(0.1, up, camera, HOLD);
    shot.update(0, null, camera, HOLD);
    expect(shot.update(0.1, killedFrom(1, 0), camera, HOLD)).toBe(false);
  });
});
