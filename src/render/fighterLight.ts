/**
 * What lifts a Fighter off a dark Delver Floor (render-only): a faint cool light along its outline, so an enemy in the dark still has an edge, and the
 * Floor's baked glow (`delverGlow.ts`) on its body, as on the Walls round it, so one by lava is lit by all of it. A few sums and one texture sample on
 * a Fighter's own pixels: no light, no pass, no draw call. The player can turn it off in the Options (`fighterLightEnabled`).
 *
 * It is on only while the Stage draws an Arena that has such a glow (a Delver Floor, a Duel room): elsewhere, and in portraits, its strength is 0. The
 * shader is the same either way, so neither the setting nor another Arena compiles anything.
 */
import * as THREE from 'three';
import { GLOW_DECLARE, type GlowUniforms } from './delverGlow';
import { DELVER_LOOK } from './delverLook';
import { patchShader } from './shaderPatch';

/** Where the player's setting is remembered (absent: on). */
export const FIGHTER_LIGHT_STORAGE_KEY = 'sword.fighterLight';

let enabled = ((): boolean => {
  try {
    return localStorage.getItem(FIGHTER_LIGHT_STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
})();

/** Whether Fighters are lit so: the player's choice, on by default. */
export const fighterLightEnabled = (): boolean => enabled;

/** Sets (and remembers) it, from the next frame on. */
export function setFighterLightEnabled(on: boolean): void {
  enabled = on;
  try {
    if (on) localStorage.removeItem(FIGHTER_LIGHT_STORAGE_KEY);
    else localStorage.setItem(FIGHTER_LIGHT_STORAGE_KEY, 'off');
  } catch {
    // Storage unavailable: the choice just isn't remembered.
  }
}

/** The outline's colour: the crypt's cool light, so it reads as more of that, not as a glow of the Fighter's own. */
const RIM = 0xa8bce8;

const nothing = new THREE.DataTexture(new Uint8Array(4), 1, 1);
nothing.needsUpdate = true;
/** One set for every Fighter: whose Floor it is, is set as it is drawn. */
const uniforms = {
  glowMap: { value: nothing as THREE.Texture },
  glowFrame: { value: new THREE.Vector4() },
  /** x: 1 while Fighters are lit so, else 0. */
  fighterLight: { value: 0 },
  fighterRim: { value: new THREE.Color(RIM).multiplyScalar(DELVER_LOOK.rim) },
};

/** Run `draw` with the Fighters lit by `glow`, the drawn Arena's; not lit so if it has none, or the player turned it off. */
export function withFighterLight(glow: GlowUniforms | undefined, draw: () => void): void {
  if (!glow || !enabled) return draw();
  uniforms.glowMap.value = glow.glowMap.value;
  uniforms.glowFrame.value.copy(glow.glowFrame.value);
  uniforms.fighterLight.value = 1;
  try {
    draw();
  } finally {
    uniforms.fighterLight.value = 0;
    uniforms.glowMap.value = nothing;
  }
}

/** Have `material` (a Fighter's: Lambert or Phong, lit, skinned or not) take that light. */
export function fighterLightShader(material: THREE.Material): void {
  patchShader(material, 'fighterLight', (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = `${GLOW_DECLARE}\nuniform float fighterLight;\nuniform vec3 fighterRim;\n${shader.fragmentShader}`.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
  if (fighterLight > 0.0) {
    vec3 at = (-vViewPosition - viewMatrix[3].xyz) * mat3(viewMatrix);
    vec3 up = normal * mat3(viewMatrix);
    vec4 glow = textureLod(glowMap, (at.xz - glowFrame.xy) * glowFrame.zw, 0.0);
    float rise = (at.y - glow.a) / 4.5;
    totalEmissiveRadiance += diffuseColor.rgb * glow.rgb / (1.0 + rise * rise);
    // The outline: brighter on what faces up, and in part the body's own colour, so dark cloth stays dark cloth.
    float edge = 1.0 - saturate(dot(normal, normalize(vViewPosition)));
    totalEmissiveRadiance += fighterRim * edge * edge * edge * (0.65 + 0.35 * up.y) * (0.35 + 0.65 * diffuseColor.rgb);
  }`,
    );
  });
}
