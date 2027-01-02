import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ROWS, shadedDecay, shadeRow, STEPS, type Solid } from './torchShade';

const light = { x: 0, y: 2, z: 0 };
const wall = (ax: number, az: number, bx: number, bz: number, bottom = 0, top = 6): Solid => ({ a: { x: ax, z: az }, b: { x: bx, z: bz }, bottom, top });
const box = (x0: number, z0: number, x1: number, z1: number, top = 6): Solid[] => [wall(x0, z0, x1, z0, 0, top), wall(x1, z0, x1, z1, 0, top), wall(x1, z1, x0, z1, 0, top), wall(x0, z1, x0, z0, 0, top)];
/** What a row holds the way of (x, z): [tall one's distance, its top, low one's distance, its top]. */
const toward = (row: Float32Array, x: number, z: number) => {
  const i = (Math.round((Math.atan2(z, x) / (2 * Math.PI)) * STEPS - 0.5) + STEPS) % STEPS;
  return [...row.subarray(i * 4, i * 4 + 4)];
};

describe('shadeRow', () => {
  it('stops the light at the nearest tall Wall, whichever way it runs, and nowhere else', () => {
    for (const w of [wall(4, -2, 4, 2), wall(4, 2, 4, -2)]) {
      const row = shadeRow(light, 12, [w, wall(8, -4, 8, 4)]);
      expect(toward(row, 1, 0)[0]).toBeCloseTo(4, 2);
      expect(toward(row, 1, 0)[1]).toBeCloseTo(4);
      expect(toward(row, 4, 1.5)[0]).toBeCloseTo(Math.hypot(4, 1.5), 1);
      expect(toward(row, -1, 0)[0]).toBeGreaterThan(100);
    }
    // Behind the light, where the turn round starts again.
    expect(toward(shadeRow(light, 12, [wall(-4, -2, -4, 2)]), -1, 0.001)[0]).toBeCloseTo(4, 2);
  });

  it('leaves no gap round a closed room', () => {
    const row = shadeRow(light, 30, box(-5, -4, 6, 7));
    for (let k = 0; k < STEPS; k++) expect(row[k * 4]).toBeLessThan(10);
  });

  it('starts a Block\'s shadow at its far side, and shuts in no flame that stands in it', () => {
    expect(toward(shadeRow(light, 12, [], [box(3, -1, 5, 1)]), 1, 0)[0]).toBeCloseTo(5, 2);
    expect(toward(shadeRow(light, 12, [], [box(-1, -1, 1, 1)]), 1, 0)[0]).toBeGreaterThan(100);
  });

  it('keeps a low solid by its own top, before a tall one, and passes Rails, lintels and what is out of reach', () => {
    const row = shadeRow(light, 12, [wall(4, -2, 4, 2, 0, 1.5), wall(8, -4, 8, 4)]);
    expect(toward(row, 1, 0).map((n) => +n.toFixed(1))).toEqual([8, 4, 4, -0.5]);
    for (const w of [wall(4, -2, 4, 2, 0, 1), wall(4, -2, 4, 2, 3, 6), wall(14, -2, 14, 2)]) expect(toward(shadeRow(light, 12, [w]), 1, 0)[0]).toBeGreaterThan(100);
  });
});

it('tells a light\'s row by its decay, every lit material reading the one texture', () => {
  for (let r = 0; r < ROWS; r++) {
    const d = shadedDecay(1.4, r);
    expect(Math.floor(d / 16) - 1).toBe(r);
    expect(d % 16).toBeCloseTo(1.4);
  }
  const shared = THREE.ShaderLib.lambert!.uniforms.torchShade!.value;
  for (const kind of ['lambert', 'phong', 'standard'] as const) expect(THREE.UniformsUtils.clone(THREE.ShaderLib[kind]!.uniforms).torchShade!.value).toBe(shared);
});
