import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { FighterView } from './fighterView';

const tuning = loadTuningData();
const STEEL = 0xeef2f6;
const COLOUR = 0x123456;
/** The bare Skeleton: the view's first part. */
const skeletonOf = (view: FighterView) => view.root.children[0]!;

/** The dither fade each material under `part` with `colour` reads, as its shader would be compiled. */
function fadesOf(part: THREE.Object3D, colour: number): number[] {
  const found = new Set<number>();
  part.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshLambertMaterial | undefined;
    if (m?.color?.getHex() !== colour || !m.onBeforeCompile) return;
    const shader = { uniforms: {}, vertexShader: '', fragmentShader: '#include <clipping_planes_fragment>' } as unknown as Parameters<THREE.Material['onBeforeCompile']>[0];
    m.onBeforeCompile(shader, undefined as unknown as THREE.WebGLRenderer);
    const u = shader.uniforms.uDitherFade as { value: number } | undefined;
    if (u) found.add(u.value);
  });
  return [...found];
}

describe('a Fighter view’s fade', () => {
  it('fades its body alone, leaving the Weapon whole', () => {
    const view = new FighterView(COLOUR, tuning, 'skeleton');
    view.setFade(1, 0.25);
    expect(fadesOf(skeletonOf(view), COLOUR)).toEqual([0.25]);
    expect(fadesOf(view.root, STEEL)).toEqual([1]);
  });

  it('fades the whole view, the body by both', () => {
    const view = new FighterView(COLOUR, tuning, 'skeleton');
    view.setFade(0.5, 0.5);
    expect(fadesOf(skeletonOf(view), COLOUR)).toEqual([0.25]);
    expect(fadesOf(view.root, STEEL)).toEqual([0.5]);
    view.setFade(1);
    expect(fadesOf(skeletonOf(view), COLOUR)).toEqual([1]);
    expect(fadesOf(view.root, STEEL)).toEqual([1]);
  });
});
