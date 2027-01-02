/**
 * The air of a frozen keep (docs/plans/frozen-keep-dungeon.md), render-only: a low mist over its black water and snow falling through the breaks in its ceilings. Both are moved in
 * the shader by one clock, so nothing is rebuilt; a mesh each a Floor.
 */
import * as THREE from 'three';
import type { DraftMap } from '../map/compile';
import type { KitRegion } from './kitFloor';
import { lavaClock } from './lavaMaterial';

/** How high (m) over the water the mist lies: under its rim, so it never hides where the floor ends. */
const MIST_UP = 0.3;

/** The mist over the deadly floors of `draft`, drawn at `surface`'s height; null for none. */
export function waterMist(draft: DraftMap, surface: (x: number, z: number, y: number) => number): THREE.Mesh | null {
  const position: number[] = [];
  for (const w of draft.map.walk) {
    if (!w.lava) continue;
    const mid = { x: w.points.reduce((s, p) => s + p.x, 0) / w.points.length, z: w.points.reduce((s, p) => s + p.z, 0) / w.points.length };
    const y = surface(mid.x, mid.z, w.points[0]!.y) + MIST_UP;
    for (let k = 1; k < w.points.length - 1; k++) for (const p of [w.points[0]!, w.points[k]!, w.points[k + 1]!]) position.push(p.x, y, p.z);
  }
  if (position.length === 0) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  const material = new THREE.MeshBasicMaterial({ name: 'Map_WaterMist', color: 0x9cc4e0, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.kaTime = lavaClock;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vKa;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvKa = position.xz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vKa;\nuniform float kaTime;').replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      vec2 kaP = floor(vKa * 5.0) / 5.0;
      float kaN = sin(kaP.x * 0.9 + kaTime * 0.21 + 1.7 * sin(kaP.y * 0.6 - kaTime * 0.13)) * sin(kaP.y * 1.1 - kaTime * 0.17 + 1.3 * sin(kaP.x * 0.7));
      diffuseColor.a = 0.2 * floor(clamp(kaN * 0.5 + 0.45, 0.0, 1.0) * 5.0) / 5.0;`,
    );
  };
  material.customProgramCacheKey = () => 'waterMist';
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'waterMist';
  mesh.matrixAutoUpdate = false;
  return mesh;
}

/** The kit's parts snow falls through. */
const BREAKS: ReadonlySet<string> = new Set(['broken', 'aurora']);
/** Flakes to a break, how far (m) under it they fall before they are gone, and how big (m) they are. */
const FLAKES = 70;
const FALL = 7;
const FLAKE = 0.035;

/** The snow under the breaks laid in `regions`; null for none. */
export function breakSnow(regions: readonly KitRegion[]): THREE.Mesh | null {
  const breaks = regions.flatMap((r) => r.pieces.filter((p) => BREAKS.has(p.part)));
  if (breaks.length === 0) return null;
  const position: number[] = [];
  const at: number[] = [];
  const corner: number[] = [];
  breaks.forEach(({ m }, b) => {
    const wide = Math.hypot(m[0]!, m[2]!);
    for (let k = 0; k < FLAKES; k++) {
      const a = k * 2.399963 + b;
      const r = wide * 0.85 * Math.sqrt((k + 0.5) / FLAKES);
      const own = (k * 0.61803 + b * 0.37) % 1;
      for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]] as const) {
        position.push(m[9]! + r * Math.cos(a), m[10]!, m[11]! + r * Math.sin(a));
        at.push(own);
        corner.push(u, v);
      }
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('kaOwn', new THREE.Float32BufferAttribute(at, 1));
  geometry.setAttribute('kaCorner', new THREE.Float32BufferAttribute(corner, 2));
  geometry.computeBoundingSphere();
  geometry.boundingSphere!.radius += FALL;
  const material = new THREE.MeshBasicMaterial({ name: 'Map_BreakSnow', color: 0x8ca4bc });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.kaTime = lavaClock;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float kaOwn;\nattribute vec2 kaCorner;\nuniform float kaTime;').replace(
      '#include <project_vertex>',
      `float kaF = fract(kaOwn * 7.13 + kaTime * (0.05 + 0.03 * kaOwn));
      transformed += vec3(0.25 * sin(kaTime * 0.7 + kaOwn * 40.0), -kaF * ${FALL.toFixed(1)}, 0.25 * cos(kaTime * 0.6 + kaOwn * 31.0));
      vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
      mvPosition.xy += kaCorner * ${(FLAKE / 2).toFixed(4)} * (1.0 - smoothstep(0.8, 1.0, kaF));
      gl_Position = projectionMatrix * mvPosition;`,
    );
  };
  material.customProgramCacheKey = () => 'breakSnow';
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'breakSnow';
  mesh.matrixAutoUpdate = false;
  return mesh;
}
