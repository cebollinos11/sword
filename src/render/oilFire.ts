/**
 * The low flames on burning oil (docs/plans/palace-dungeon.md), render-only: crossed upright cards in fixed places over each pool, their flames cut and flickering in the shader,
 * so nothing is rebuilt and nothing moves on the CPU but one clock. One mesh a Floor.
 */
import * as THREE from 'three';
import type { DraftMap } from '../map/compile';
import { lavaClock } from './lavaMaterial';

/** A flame to this many square metres of oil, and its card's width and height (m), before its own share more or less. */
const PER = 3.2;
const WIDE = 0.7;
const TALL = 1.05;
/** No flame this near (m) the oil's own edge: it would come through the wall beside it. */
const CLEAR = 0.4;

export interface OilFlame {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Its size (1: as above), and its place in the flicker (0 to 1). */
  readonly s: number;
  readonly k: number;
}

const vary = (x: number, z: number, k: number): number => {
  const v = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453;
  return v - Math.floor(v);
};

/** The flames on the deadly floors of `draft`, drawn at `surface`'s height. Pure: always the same. */
export function oilFlames(draft: DraftMap, surface: (x: number, z: number, y: number) => number): OilFlame[] {
  const out: OilFlame[] = [];
  const step = Math.sqrt(PER);
  for (const w of draft.map.walk) {
    if (!w.lava) continue;
    const xs = w.points.map((p) => p.x);
    const zs = w.points.map((p) => p.z);
    const inside = (x: number, z: number): boolean =>
      w.points.every((p, i) => {
        const q = w.points[(i + 1) % w.points.length]!;
        const len = Math.hypot(q.x - p.x, q.z - p.z) || 1;
        return Math.abs((q.x - p.x) * (z - p.z) - (q.z - p.z) * (x - p.x)) / len > CLEAR;
      }) && crossings(w.points, x, z) % 2 === 1;
    const before = out.length;
    for (let i = Math.floor(Math.min(...xs) / step); i * step < Math.max(...xs); i++)
      for (let j = Math.floor(Math.min(...zs) / step); j * step < Math.max(...zs); j++) {
        const [x, z] = [(i + 0.5 + 0.7 * (vary(i, j, 1) - 0.5)) * step, (j + 0.5 + 0.7 * (vary(i, j, 2) - 0.5)) * step];
        // Not everywhere alike: the flames stand in patches.
        if (vary(Math.floor(i / 2), Math.floor(j / 2), 3) < 0.3 || !inside(x, z)) continue;
        out.push({ x, y: surface(x, z, w.points[0]!.y), z, s: 0.55 + 0.7 * vary(i, j, 4), k: vary(i, j, 5) });
      }
    // A small pit between two patches still burns: it is known by its fire.
    const [x, z] = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
    if (out.length === before && Math.min(Math.max(...xs) - x, Math.max(...zs) - z) > 1.4 && inside(x, z))
      for (const s of [-1, 1]) out.push({ x: x + 0.45 * s, y: surface(x, z, w.points[0]!.y), z: z + 0.3 * s, s: 0.9 + 0.2 * s, k: vary(Math.round(x), Math.round(z), s) });
  }
  return out;
}

function crossings(o: readonly { readonly x: number; readonly z: number }[], x: number, z: number): number {
  let n = 0;
  o.forEach((p, i) => {
    const q = o[(i + 1) % o.length]!;
    if (p.z > z !== q.z > z && x < p.x + ((z - p.z) / (q.z - p.z)) * (q.x - p.x)) n++;
  });
  return n;
}

/** The flames' mesh; null for none. */
export function oilFireMesh(flames: readonly OilFlame[]): THREE.Mesh | null {
  if (flames.length === 0) return null;
  const position: number[] = [];
  const uv: number[] = [];
  for (const f of flames) {
    for (const a of [f.k * Math.PI, f.k * Math.PI + Math.PI / 2]) {
      const [dx, dz] = [(Math.cos(a) * WIDE * f.s) / 2, (Math.sin(a) * WIDE * f.s) / 2];
      const [y0, y1] = [f.y - 0.02, f.y + TALL * f.s];
      // Each card's own number rides in its uv's whole part.
      const n = Math.floor(f.k * 64);
      const at = (s: number, y: number, v: number) => (position.push(f.x + s * dx, y, f.z + s * dz), uv.push(n + (s + 1) * 0.4999, v));
      at(-1, y0, 0), at(1, y0, 0), at(1, y1, 1);
      at(-1, y0, 0), at(1, y1, 1), at(-1, y1, 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const mesh = new THREE.Mesh(geometry, fireMaterial());
  mesh.name = 'oilFire';
  mesh.matrixAutoUpdate = false;
  return mesh;
}

function fireMaterial(): THREE.Material {
  const material = new THREE.MeshBasicMaterial({ name: 'Map_OilFire', color: 0xffffff, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.ofTime = lavaClock;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vOf;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOf = uv;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vOf;\nuniform float ofTime;').replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      // Square texels, as the rest of the game's; three tongues, each rising and sinking in its own time.
      float ofN = floor(vOf.x);
      vec2 ofP = (floor(vec2(fract(vOf.x) * 10.0, vOf.y * 14.0)) + 0.5) / vec2(10.0, 14.0);
      float ofT = floor(ofTime * 9.0) / 9.0 * 5.0 + ofN * 2.7;
      float ofX = ofP.x * 2.0 - 1.0 + 0.16 * sin(ofP.y * 5.0 - ofT * 1.3) * ofP.y;
      float ofH = (1.0 - ofX * ofX) * (0.62 + 0.2 * sin(ofT) + 0.18 * sin(ofT * 1.7 + ofX * 6.0));
      if (ofP.y > ofH) discard;
      float ofQ = ofP.y / max(ofH, 0.01);
      diffuseColor.rgb = ofP.y < 0.12 ? vec3(0.12, 0.28, 1.0) : ofQ < 0.45 ? vec3(1.0, 0.78, 0.26) : ofQ < 0.8 ? vec3(1.0, 0.48, 0.08) : vec3(0.72, 0.2, 0.04);`,
    );
  };
  material.customProgramCacheKey = () => 'oilFire';
  return material;
}
