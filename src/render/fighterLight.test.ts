import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { fighterLightEnabled, fighterLightShader, setFighterLightEnabled, withFighterLight } from './fighterLight';

afterEach(() => setFighterLightEnabled(true));

describe('the Fighters\' light', () => {
  const material = new THREE.MeshLambertMaterial();
  fighterLightShader(material);
  const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: '', fragmentShader: THREE.ShaderLib.lambert!.fragmentShader };
  material.onBeforeCompile(shader as never, undefined as never);
  const glow = { glowMap: { value: new THREE.DataTexture(new Uint8Array(4), 1, 1) }, glowFrame: { value: new THREE.Vector4(1, 2, 3, 4) } };
  const during = (g: typeof glow | undefined) => {
    let seen: unknown[] = [];
    withFighterLight(g as never, () => (seen = [shader.uniforms.fighterLight!.value, shader.uniforms.glowMap!.value === glow.glowMap.value]));
    return seen;
  };

  it('is on only while an Arena with a glow is drawn, and the player has it on', () => {
    expect(shader.fragmentShader).toContain('fighterRim * edge');
    expect(during(glow)).toEqual([1, true]);
    expect(shader.uniforms.fighterLight!.value).toBe(0);
    expect(during(undefined)).toEqual([0, false]);
    setFighterLightEnabled(false);
    expect(fighterLightEnabled()).toBe(false);
    expect(during(glow)).toEqual([0, false]);
  });
});
