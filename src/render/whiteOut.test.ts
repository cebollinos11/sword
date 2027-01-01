import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { FighterState } from '../sim';
import { loadTuningData } from '../tuning';
import { FighterView } from './fighterView';
import { WhiteOuts } from './whiteOut';

const tuning = loadTuningData();
type Drawn = Pick<FighterState, 'form' | 'size'>;
const form = (over = false, until = 1000) => ({ name: 'Giant', until, since: 0, ...(over && { over: true as const }) });
/** How white it is at each of the Ticks `from` to `to`, drawn as `at` has it. */
const run = (w: WhiteOuts, from: number, to: number, at: (tick: number) => Drawn) => Array.from({ length: to - from + 1 }, (_, k) => w.step(0, at(from + k), from + k, tuning));

describe('the white-out of a Fighter changing Size', () => {
  it('turns white at once, stays so while it changes, and then fades to its own colours', () => {
    const w = new WhiteOuts();
    expect(run(w, 0, 9, () => ({}))).toEqual(Array(10).fill(0));
    const levels = run(w, 10, 100, () => ({ form: form() }));
    expect(levels.slice(5, 29)).toEqual(Array(24).fill(1));
    expect(levels[45]).toBeGreaterThan(0.1);
    expect(levels[45]).toBeLessThan(0.9);
    expect(levels.at(-1)).toBe(0);
  });

  it('does so again as the Form is over, past the end of it, and for a potion taken again', () => {
    const w = new WhiteOuts();
    run(w, 0, 100, () => ({ form: form() }));
    expect(Math.max(...run(w, 101, 130, () => ({ form: form(true) })))).toBe(1);
    expect(run(w, 131, 133, () => ({}))[2]).toBeGreaterThan(0.5);
    expect(run(w, 134, 190, () => ({})).at(-1)).toBe(0);
    run(w, 191, 192, () => ({ form: form() }));
    run(w, 193, 290, () => ({ form: form() }));
    expect(Math.max(...run(w, 291, 300, () => ({ form: form(false, 2000) })))).toBe(1);
  });

  it('comes back for growth that was held up, and is not seen held up', () => {
    const w = new WhiteOuts();
    w.step(0, {}, 0, tuning);
    const stuck = { form: form(), size: { height: 1.5, thick: 1.5 } };
    expect(run(w, 1, 200, () => stuck).at(-1)).toBe(0);
    expect(run(w, 201, 215, (t) => ({ ...stuck, size: { height: 1.5 + 0.05 * (t - 200), thick: 2 } })).at(-1)).toBe(1);
  });

  it('is never seen on one that already has its Form as it is first drawn, nor after a jump in time', () => {
    const w = new WhiteOuts();
    expect(run(w, 500, 520, () => ({ form: form() }))).toEqual(Array(21).fill(0));
    expect(w.step(0, { form: form(false, 99) }, 9000, tuning)).toBe(0);
  });

  it('reaches every material of the view, its Weapon\'s and its body\'s', () => {
    const view = new FighterView(0x123456, tuning, 'skeleton');
    view.setWhiteOut(0.5);
    const seen: unknown[] = [];
    view.root.traverse((o) => {
      // The enchantments' trail is light of its own, not part of the Weapon.
      if (!(o instanceof THREE.Mesh) || !(o.material instanceof THREE.MeshLambertMaterial)) return;
      const shader = { uniforms: {}, vertexShader: '', fragmentShader: '#include <fog_fragment>' } as unknown as Parameters<THREE.Material['onBeforeCompile']>[0];
      (o.material as THREE.Material).onBeforeCompile(shader, undefined as unknown as THREE.WebGLRenderer);
      seen.push(shader.fragmentShader.includes('mix(gl_FragColor.rgb, vec3(1.0), uWhiteOut)') && shader.uniforms.uWhiteOut!.value);
    });
    expect(seen.length).toBeGreaterThan(20);
    expect(new Set(seen)).toEqual(new Set([0.5]));
    view.dispose();
  });
});
