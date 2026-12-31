import * as THREE from 'three';
import { patchShader } from './shaderPatch';

/** The steel's emissive colour (its Grade tints it: `gradeTint`). */
export const STEEL_EMISSIVE = 0x9aa2ac;

/**
 * The steel of blades (sword, polearm head, daggers): bright and partly unlit, so a Weapon reads against any Arena and its lighting, and polished:
 * it mirrors a made-up surround (`polish`). The lit part still takes the Arena's colour.
 */
export function bladeSteel(): THREE.MeshLambertMaterial {
  const steel = new THREE.MeshLambertMaterial({ color: 0xeef2f6, emissive: STEEL_EMISSIVE, flatShading: true });
  patchShader(steel, 'polish', polish);
  return steel;
}

/** The most the Arena's lights add to the steel (linear): dim light is left as it is, but a torch beside a blade cannot wash its shine out to white. */
const MOST_LIT = '0.42';

/**
 * Make steel mirror a surround worked out in the shader: dark ground, a bright band at the horizon, a paler sky, soft bands of light and dark
 * over all of it (a camera looking down sees mostly ground), and two tall lights that run along a blade and flash off it as it turns. No texture and no extra draw: a few sums a pixel, on the few pixels a blade covers.
 *
 * A face of a low-poly blade is flat, so it would mirror a single spot and be a single grey: each is bent a little along and across the blade, as if
 * hammered, so it holds a gradient. The mirrored light scales the steel's own colours, so a Grade's tint, a Special's light and an engraving keep
 * their hue, and only the brightest flashes add white. It never goes below 0.48 of them, so a blade still reads against a dark Arena.
 */
function polish(shader: Parameters<THREE.Material['onBeforeCompile']>[0]): void {
  shader.vertexShader = `varying vec3 vSteelAt;\n${shader.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vSteelAt = position;');
  shader.fragmentShader = `varying vec3 vSteelAt;\n${shader.fragmentShader}`.replace(
    '#include <normal_fragment_maps>',
    `#include <normal_fragment_maps>
  float shine;
  {
    vec3 mirrored = inverseTransformDirection(reflect(-normalize(vViewPosition), normal), viewMatrix);
    float grain = vSteelAt.y * 7.0 + vSteelAt.z * 9.0 + vSteelAt.x * 5.0;
    mirrored = normalize(mirrored + 0.32 * vec3(sin(grain), sin(grain * 0.73 + 1.0), cos(grain)));
    float sky = smoothstep(-0.25, 0.3, mirrored.y);
    float horizon = exp(-18.0 * (mirrored.y - 0.12) * (mirrored.y - 0.12));
    float lights = smoothstep(0.86, 0.97, abs(dot(mirrored.xz, vec2(0.8, 0.6))));
    float sheen = 0.5 + 0.5 * sin(dot(mirrored, vec3(5.0, 4.0, -4.0)));
    shine = 0.48 + 0.3 * sheen + 0.2 * sky + 0.3 * horizon;
    totalEmissiveRadiance = totalEmissiveRadiance * (shine + 0.8 * lights) + 0.35 * lights;
  }`,
  ).replace(
    '#include <aomap_fragment>',
    `#include <aomap_fragment>
  {
    vec3 lit = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
    float most = max(lit.r, max(lit.g, lit.b)) / ${MOST_LIT};
    lit = mix(lit, vec3(dot(lit, vec3(0.3333))), 0.35) * shine / sqrt(1.0 + most * most);
    reflectedLight.directDiffuse = lit;
    reflectedLight.indirectDiffuse = vec3(0.0);
  }`,
  );
}
