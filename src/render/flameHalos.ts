/**
 * The glow in the murk round every flame of a Delver Floor (render-only): only the few flames nearest the camera carry a light (`delverTorches.ts`),
 * and a far one without it is a bright speck that seems to burn in nothing. Each has a soft round halo in its own colour, added to what is behind it
 * and lighting nothing, so a far torch looks lit and the room round it stays dark. All of a Floor's are one draw call, which the CPU never touches
 * but to tell the time.
 */
import * as THREE from 'three';
import { DELVER_LOOK } from './delverLook';
import type { Flame } from './delverTorches';

export const FLAME_HALOS = 'flameHalos';
/** A halo's radius (m). */
const RADIUS = 1.5;
/** How far (m) it is drawn in front of its flame, towards the eye, so the Wall the flame hangs on does not cut it. */
const FRONT = 0.6;

const material = new THREE.ShaderMaterial({
  name: FLAME_HALOS,
  uniforms: { time: { value: 0 }, strength: { value: DELVER_LOOK.halo }, far: { value: DELVER_LOOK.hazeFar } },
  vertexShader: /* glsl */ `
    attribute vec4 flame;
    attribute vec3 tint;
    uniform float time;
    uniform float strength;
    uniform float far;
    varying vec2 vAt;
    varying vec3 vTint;
    void main() {
      vec4 at = viewMatrix * vec4(flame.xyz, 1.0);
      float away = length(at.xyz);
      // As its light flickers (TorchLights), but less. Fainter close by, where the real light is, and lost in the haze last of all.
      float i = flame.w;
      float wave = 0.5 * sin(time * 7.1 + i * 1.7) + 0.3 * sin(time * 13.3 + i * 4.1) + 0.2 * sin(time * 23.9 + i * 0.9);
      float seen = smoothstep(0.8, 5.0, away) * (1.0 - smoothstep(0.55 * far, far, away));
      vTint = tint * strength * seen * (0.92 + 0.08 * wave);
      vAt = position.xy;
      at.xyz *= max(0.0, 1.0 - ${FRONT} / max(away, 0.01));
      at.xy += position.xy * ${RADIUS};
      gl_Position = seen > 0.0 ? projectionMatrix * at : vec4(0.0, 0.0, 2.0, 1.0);
    }`,
  // Added as it is, in the screen's own colours: put through the light's curve, the faint rim would spread to a hard disc.
  fragmentShader: /* glsl */ `
    varying vec2 vAt;
    varying vec3 vTint;
    void main() {
      float in_ = max(0.0, 1.0 - length(vAt));
      gl_FragColor = vec4(vTint * in_ * in_ * (0.4 + 0.6 * in_), 1.0);
    }`,
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
});

/** The halos of `flames`, in the world's own axes; `disposeHalos` frees them. */
export function flameHalos(flames: readonly Flame[]): THREE.Mesh {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.instanceCount = flames.length;
  const colour = new THREE.Color();
  geometry.setAttribute('flame', new THREE.InstancedBufferAttribute(new Float32Array(flames.flatMap((f, i) => [f.x, f.y, f.z, i])), 4));
  geometry.setAttribute('tint', new THREE.InstancedBufferAttribute(new Float32Array(flames.flatMap((f) => colour.setHex(f.colour, THREE.LinearSRGBColorSpace).toArray())), 3));
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = FLAME_HALOS;
  // It spans the Floor; each halo out of sight is dropped as it is drawn.
  mesh.frustumCulled = false;
  mesh.visible = flames.length > 0;
  return mesh;
}

/** Flicker every halo, at time `seconds`; `shown`: draw them at all. */
export function animateHalos(seconds: number, shown: boolean): void {
  material.uniforms.time!.value = seconds;
  material.uniforms.strength!.value = DELVER_LOOK.halo;
  material.uniforms.far!.value = DELVER_LOOK.hazeFar;
  material.visible = shown && DELVER_LOOK.halo > 0;
}

/** Free the halos under `root`, as it leaves the scene. */
export function disposeHalos(root: THREE.Object3D): void {
  (root.getObjectByName(FLAME_HALOS) as THREE.Mesh | undefined)?.geometry.dispose();
}
