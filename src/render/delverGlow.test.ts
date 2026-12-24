import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { applyTriplanar } from './triplanar';
import { GLOW_CELL, glowMapOf, glowUniforms, type GlowPlan } from './delverGlow';

const hall = (x0: number, extra = {}) => ({ rect: { x0, z0: 0, x1: x0 + 20, z1: 20 }, y: 0, top: 6, ...extra });
/** Torches lighting their room as strongly as they once did. */
const LIT = { torchGlow: 0.6, lavaGlow: 1.3 };
const flame = { x: 1, y: 2.4, z: 10, colour: 0xffa050 };

/** The glow's colour at (x, z). */
const at = (m: ReturnType<typeof glowMapOf>, x: number, z: number): number[] => {
  const k = (Math.floor((z - m.z0) / GLOW_CELL) * m.width + Math.floor((x - m.x0) / GLOW_CELL)) * 4;
  return [...m.data.slice(k, k + 4)];
};

afterEach(() => vi.restoreAllMocks());

describe('glowMapOf', () => {
  it('glows by a flame, less with distance, at the flame\'s height, and not through a wall', () => {
    const plan: GlowPlan = { halls: [hall(0), hall(-30)], passages: [] };
    const m = glowMapOf(plan, [flame], LIT);
    expect(glowMapOf(plan, [flame], LIT)).toEqual(m);
    expect(at(m, 2, 10)[0]).toBeGreaterThan(at(m, 7, 10)[0]!);
    expect(at(m, 7, 10)[0]).toBeGreaterThan(0);
    expect(at(m, 2, 10)[3]).toBeCloseTo(2.4);
    expect(at(m, -12, 10)[0]).toBe(0);
  });

  it('keeps each flame\'s colour, and stays dim under many', () => {
    const blue = at(glowMapOf({ halls: [hall(0)], passages: [] }, [{ ...flame, colour: 0x6fa8ff }], LIT), 2, 10);
    expect(blue[2]).toBeGreaterThan(blue[0]! * 2);
    const many = Array.from({ length: 60 }, (_, i) => ({ ...flame, x: 1 + (i % 10), z: 5 + i / 10 }));
    expect(Math.max(...at(glowMapOf({ halls: [hall(0)], passages: [] }, many, LIT), 5, 8).slice(0, 3))).toBeLessThan(1);
  });

  it('gives no glow to flames at a torch glow of 0, and lava its own', () => {
    const m = glowMapOf({ halls: [hall(0), hall(-30, { lava: { rects: [{ x0: -25, z0: 0, x1: -20, z1: 20 }], y: -1.5 } })], passages: [] }, [flame], { torchGlow: 0, lavaGlow: 1.3 });
    expect(at(m, 2, 10).slice(0, 3)).toEqual([0, 0, 0]);
    expect(at(m, -22, 10)[0]).toBeGreaterThan(0.5);
  });

  it('glows red over lava and its banks, whatever its depth', () => {
    for (const y of [-4, -1.5]) {
      const m = glowMapOf({ halls: [hall(0, { lava: { rects: [{ x0: 8, z0: 0, x1: 12, z1: 20 }], y } })], passages: [] }, []);
      const over = at(m, 10, 10);
      expect(over[0]).toBeGreaterThan(over[2]! * 5);
      expect(over[3]).toBeCloseTo(y + 1.5);
      expect(at(m, 5, 10)[0]).toBeGreaterThan(0);
    }
  });

  it('is read by a textured material only when given', () => {
    // No textures are loaded here (there is no page).
    vi.spyOn(THREE.TextureLoader.prototype, 'load').mockReturnValue(new THREE.Texture());
    const shaderOf = (glow?: ReturnType<typeof glowUniforms>, local = false) => {
      const material = new THREE.MeshLambertMaterial();
      applyTriplanar(material, 'dungeon', glow, local);
      const shader = { uniforms: {}, vertexShader: '#include <common>\n#include <begin_vertex>', fragmentShader: THREE.ShaderLib.lambert.fragmentShader };
      material.onBeforeCompile(shader as never, undefined as never);
      return { ...shader, key: material.customProgramCacheKey() };
    };
    const lit = shaderOf(glowUniforms(glowMapOf({ halls: [hall(0)], passages: [] }, [flame])));
    expect(lit.uniforms).toHaveProperty('glowMap');
    expect(lit.fragmentShader).toContain('totalEmissiveRadiance += diffuseColor.rgb * glow.rgb');
    expect(shaderOf().fragmentShader).not.toContain('glowMap');
    expect(shaderOf().key).not.toBe(lit.key);
    // A moving thing's (a Door's leaf): its texture is read in its own space, the glow still where it stands in the world.
    const moving = shaderOf(glowUniforms(glowMapOf({ halls: [hall(0)], passages: [] }, [flame])), true);
    expect(moving.fragmentShader).toContain('vec3 pw = vTpAt * tpWallScale');
    expect(moving.fragmentShader).toContain('textureLod(glowMap, (vTpPos.xz');
    expect(lit.fragmentShader).not.toContain('vTpAt');
    expect(moving.key).not.toBe(lit.key);
  });
});
