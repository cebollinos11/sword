import { describe, expect, it } from 'vitest';
import type { SkeletonPose } from '../sim';
import { CLOSE_CAMERA_HIDDEN, CLOSE_CAMERA_WHOLE, closeCameraFade } from './closeCamera';

// Two joints stand in for a body: a head at 1.7 m and a pelvis at 1 m.
const pose = { joints: { head: { x: 0, y: 1.7, z: 0 }, pelvis: { x: 0, y: 1, z: 0 } } } as unknown as SkeletonPose;

describe('closeCameraFade', () => {
  it('draws the Fighter whole with the camera at its usual distance', () => {
    expect(closeCameraFade({ x: 0, y: 2.4, z: -1.8 }, pose)).toBe(1);
    expect(closeCameraFade({ x: 0, y: 1.7, z: -CLOSE_CAMERA_WHOLE }, pose)).toBe(1);
  });

  it('hides it with the camera in (or at) its body', () => {
    expect(closeCameraFade({ x: 0, y: 1.7, z: 0 }, pose)).toBe(0);
    expect(closeCameraFade({ x: 0, y: 1, z: -CLOSE_CAMERA_HIDDEN }, pose)).toBe(0);
  });

  it('dithers it between, by the nearest joint', () => {
    const mid = (CLOSE_CAMERA_HIDDEN + CLOSE_CAMERA_WHOLE) / 2;
    expect(closeCameraFade({ x: 0, y: 1, z: -mid }, pose)).toBeCloseTo(0.5);
  });

  it('fades a bigger Fighter from further off', () => {
    const eye = { x: 0, y: 1.7, z: -CLOSE_CAMERA_WHOLE };
    expect(closeCameraFade(eye, pose, 2)).toBeLessThan(1);
  });
});
