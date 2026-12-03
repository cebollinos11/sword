import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { HeardStep } from '../audio';
import { FADE, FootstepRings, footstepReadout, PACE_COLOURS, ringColour, ringLight, ringRadius } from './footstepRings';

const step = (over: Partial<HeardStep> = {}): HeardStep => ({ at: { x: 1, y: 2, z: 3 }, pace: 'walk', scuff: false, occluded: null, gain: 0.5, crowd: false, played: true, ...over });
const meshOf = (rings: FootstepRings) => rings.root.children[0] as THREE.InstancedMesh;

describe('footstep rings (dev view)', () => {
  it('draws one ring for each step played, where it fell, and none once faded', () => {
    const rings = new FootstepRings();
    rings.update(10);
    rings.add(step());
    rings.add(step({ at: { x: 5, y: 0, z: 5 }, pace: 'run', crowd: true }));
    rings.add(step({ crowd: true, played: false }));
    rings.update(10.2);
    expect(rings.root.visible).toBe(true);
    expect(rings.live).toHaveLength(2);
    expect(meshOf(rings).count).toBe(2);
    // The second ring lies where its foot fell.
    const m = new THREE.Matrix4();
    meshOf(rings).getMatrixAt(1, m);
    expect([m.elements[12], m.elements[14]]).toEqual([5, 5]);
    rings.update(10 + FADE + 0.01);
    expect(rings.live).toHaveLength(0);
    expect(meshOf(rings).count).toBe(0);
    rings.hide();
    expect(rings.root.visible).toBe(false);
  });

  it('colours each pace its own, a scuff paler and an occluded step greyer', () => {
    for (const pace of ['crouch', 'walk', 'run'] as const) expect(ringColour(step({ pace })).equals(PACE_COLOURS[pace])).toBe(true);
    const walk = ringColour(step());
    const scuff = ringColour(step({ scuff: true }));
    // Paler: every channel at least as bright, the weakest brighter.
    expect(Math.min(scuff.r, scuff.g, scuff.b)).toBeGreaterThan(Math.min(walk.r, walk.g, walk.b));
    const walled = ringColour(step({ occluded: 'wall' }));
    const sat = (c: THREE.Color) => Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b);
    expect(sat(walled)).toBeLessThan(sat(walk) / 2);
  });

  it('a louder step draws a bigger, brighter ring, which widens and dims as it fades', () => {
    expect(ringRadius(step({ gain: 1 }), 0)).toBeGreaterThan(ringRadius(step({ gain: 0.05 }), 0));
    expect(ringLight(step({ gain: 1 }), 0)).toBeGreaterThan(ringLight(step({ gain: 0.05 }), 0));
    expect(ringRadius(step(), FADE / 2)).toBeGreaterThan(ringRadius(step(), 0));
    expect(ringLight(step(), FADE / 2)).toBeLessThan(ringLight(step(), 0));
    expect(ringLight(step(), FADE)).toBe(0);
  });

  it("reads out the Crowd's footfalls played and dropped in the last second", () => {
    const rings = new FootstepRings();
    rings.update(0);
    for (let i = 0; i < 5; i++) rings.add(step({ crowd: true }));
    rings.add(step({ crowd: true, played: false }));
    rings.add(step());
    rings.update(0.5);
    expect(rings.rate()).toEqual({ played: 5, dropped: 1 });
    expect(footstepReadout(rings.rate(), 16)).toBe('crowd steps 5/16 a second, 1 dropped');
    rings.update(1.5);
    expect(rings.rate()).toEqual({ played: 0, dropped: 0 });
    expect(footstepReadout(rings.rate(), 16)).toBe('crowd steps 0/16 a second');
  });
});
