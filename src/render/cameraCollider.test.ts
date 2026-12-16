import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { parseArena } from '../tuning';
import { loadTuningData } from '../tuning';
import { compileDraft } from '../map/compile';
import { GROUND, withBrushes } from '../mapEditor/sample.testdata';
import { CameraCollider, EASE_OUT } from './cameraCollider';
import { cameraSolidsOf, DECK_SLAB, mapModel } from './mapModel';

const arena = parseArena(
  {
    name: 'box',
    walk: [
      { id: 'floor', points: [[-10, 0, -10], [10, 0, -10], [10, 0, 10], [-10, 0, 10]] },
      { id: 'deck', points: [[-10, 3, 2], [10, 3, 2], [10, 3, 10], [-10, 3, 10]] },
    ],
    walls: [
      { id: 'wall', a: [-10, -5], b: [10, -5], bottom: 0, top: 6 },
      { id: 'rail', a: [-10, -2], b: [10, -2], bottom: 0, top: 1 },
    ],
  },
  'box',
);
const collider = new CameraCollider(arena);

describe('CameraCollider', () => {
  it('pulls the camera in, short of a Wall between it and the pivot', () => {
    const eye = new THREE.Vector3(0, 1.6, -8);
    collider.pull(new THREE.Vector3(0, 1.6, 0), eye);
    expect(eye.z).toBeGreaterThan(-5);
    expect(eye.z).toBeLessThan(-4.5);
  });

  it('looks over a low rail, and leaves a clear view alone', () => {
    const eye = new THREE.Vector3(0, 1.6, -4);
    collider.pull(new THREE.Vector3(0, 1.6, 0), eye);
    expect(eye.toArray()).toEqual([0, 1.6, -4]);
  });

  it('stops under a floor above', () => {
    const eye = new THREE.Vector3(0, 5, 6);
    collider.pull(new THREE.Vector3(0, 1.6, 0), eye);
    expect(eye.y).toBeLessThan(3);
  });

  it("stops under a Deck's slab, drawn under its floor", () => {
    const eye = new THREE.Vector3(0, 6, 6);
    collider.pull(new THREE.Vector3(0, 1.6, 6), eye);
    expect(eye.y).toBeLessThan(3 - DECK_SLAB);
  });

  it("stops under a roof's own Walk Surface: its slab is drawn over it", () => {
    const roofed = new CameraCollider(
      parseArena({ name: 'room', walk: [{ id: 'floor', points: [[-5, 0, -5], [5, 0, -5], [5, 0, 5], [-5, 0, 5]] }, { id: 'roof', points: [[-5, 4, -5], [5, 4, -5], [5, 4, 5], [-5, 4, 5]], roof: true }], walls: [] }, 'room'),
    );
    const eye = new THREE.Vector3(0, 6, 0);
    roofed.pull(new THREE.Vector3(0, 1, 0), eye);
    expect(eye.y).toBeCloseTo(4 - 0.45, 5);
  });
});

/** A wall's face as two triangles, upright on the line z = `z` from x0 to x1, from y 0 to 4. */
const face = (x0: number, x1: number, z: number): number[] => [x0, 0, z, x1, 0, z, x1, 4, z, x0, 0, z, x1, 4, z, x0, 4, z];
const lens = new THREE.PerspectiveCamera(60, 16 / 9, 0.05, 200);

describe('CameraCollider from triangles', () => {
  it('finds a face in a far cell, and one that spans many cells, through the grid', () => {
    const c = new CameraCollider({ solids: [...face(90, 110, 1), ...face(-3, 3, -101)] });
    const eye = new THREE.Vector3(100, 1, 2);
    c.pull(new THREE.Vector3(100, 1, 0), eye);
    expect(eye.z).toBeLessThan(1);
    const far = new THREE.Vector3(0, 1, -102);
    c.pull(new THREE.Vector3(0, 1, -99), far);
    expect(far.z).toBeGreaterThan(-101);
    const clear = new THREE.Vector3(50, 1, 2);
    c.pull(new THREE.Vector3(50, 1, 0), clear);
    expect(clear.toArray()).toEqual([50, 1, 2]);
  });

  it("pulls the eye in where only a near-plane corner would cross a face (a jamb's end beside the centre ray)", () => {
    const c = new CameraCollider({ solids: face(0.02, 10, 1) }, () => 0);
    const pivot = new THREE.Vector3(0, 1, 0);
    const one = new THREE.Vector3(0, 1, 2);
    c.pull(pivot, one);
    expect(one.z).toBe(2);
    const eye = new THREE.Vector3(0, 1, 2);
    c.pullEye(pivot, eye, new THREE.Vector3(0, 1, -5), lens);
    expect(eye.z).toBeLessThan(1);
  });

  it('moves in at once and lets out over EASE_OUT, afresh after a gap', () => {
    let now = 0;
    const c = new CameraCollider({ solids: face(-10, 10, 1) }, () => now);
    const pivot = new THREE.Vector3(0, 1, 0);
    const behind = (z: number) => {
      const eye = new THREE.Vector3(0, 1, z);
      c.pullEye(pivot, eye, new THREE.Vector3(0, 1, -Math.sign(z) * 5), lens);
      return eye.z;
    };
    const inside = behind(2);
    expect(inside).toBeLessThan(0.85);
    // The view turns away from the Wall: the eye lets out a quarter of the way in 0.05 s, not at once...
    now = 0.05;
    const share = -behind(-2) / 2;
    expect(share).toBeCloseTo(inside / 2 + 0.05 / EASE_OUT, 5);
    // ...and the whole way within EASE_OUT.
    now = 0.05 + EASE_OUT;
    expect(behind(-2)).toBe(-2);
    // In at once.
    now += 0.01;
    expect(behind(2)).toBeCloseTo(inside, 5);
    // After a gap (a new Floor), straight out.
    now += 1;
    expect(behind(-2)).toBe(-2);
  });

  it("stops at a dais's face from the drawn solids, short of its drawn box; looks over a Rail", () => {
    const source = withBrushes(
      [GROUND, { kind: 'platform', id: 'dais', rect: { x0: -2, z0: 0, x1: 2, z1: 4 }, top: 1 }, { kind: 'rail', id: 'rail', a: { x: -5, z: -10 }, b: { x: 5, z: -10 }, y: 0, height: 1 }],
      [0, 1],
    );
    const draft = compileDraft(source, loadTuningData().battle);
    const drawn = new CameraCollider({ solids: cameraSolidsOf(mapModel(source, draft))! });
    const eye = new THREE.Vector3(0, 0.6, 2);
    drawn.pull(new THREE.Vector3(0, 0.6, -2), eye);
    // The face is drawn 0.3 m thick on its line: the eye stops short of its near side.
    expect(eye.z).toBeLessThan(-0.15);
    expect(eye.z).toBeGreaterThan(-0.6);
    const overRail = new THREE.Vector3(0, 0.6, -12);
    drawn.pull(new THREE.Vector3(0, 0.6, -8), overRail);
    expect(overRail.z).toBe(-12);
  });
});
