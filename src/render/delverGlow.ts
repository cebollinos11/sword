/**
 * A Delver Floor's baked glow (render-only, docs/plans/delver-feature-audit.md, item 3): how much light every flame and every pool of lava throws on each square metre of its Hall or
 * Passage, worked out once as the Floor is built and read by its materials with one texture sample a pixel. The lights that follow the camera (`TorchLights`, `LavaLights`) reach a
 * dozen metres and are few; this is the dim rest, in the colour of what lights it. As shipped only lava glows so: a room's torches leave its far end dark (`delverLook.ts` sets both).
 * A place is lit by its own flames alone, so no light comes through a wall. Never in the compiled map, the Tuning Data hash or the Simulation.
 */
import * as THREE from 'three';
import type { Rect } from '../map/source';
import type { FloorPlan } from '../sim/delver/plan';
import { LAVA_LIGHT_COLOUR } from './delverLava';
import { DELVER_LOOK } from './delverLook';
import type { Flame } from './delverTorches';

/** A glow map: `width` x `height` texels, `CELL` m each, the first at (x0, z0); each holds the light's colour (linear) and the height (m) it burns at. */
export interface GlowMap {
  readonly x0: number;
  readonly z0: number;
  readonly width: number;
  readonly height: number;
  readonly data: Float32Array;
}

/** What the baking reads of a plan. */
export type GlowPlan = {
  readonly halls: readonly (Pick<FloorPlan['halls'][number], 'rect' | 'y' | 'top'> & { readonly lava?: { readonly rects: readonly Rect[]; readonly y: number } | undefined })[];
  readonly passages: readonly { readonly pieces: readonly Pick<FloorPlan['passages'][number]['pieces'][number], 'rect' | 'y0' | 'y1'>[] }[];
};

/** A texel (m), and how far (m) past a place's walls its light is written, so that the walls' own faces read it. */
export const GLOW_CELL = 1;
const PAD = 1;
/** A flame's glow: its strength beside it (`strengths`), how far it reaches (m), and how sharply it falls. */
const FLAME = { reach: 14, soft: 2.2 } as const;
/** Many flames together level off at this (a small Hall with a torch on every wall stays a dungeon). */
const FLAMES_MOST = 0.7;
/** Lava's, by the distance from its edge. */
const LAVA = { reach: 12, soft: 3.5 } as const;
/** The most one texel glows, in its brightest channel: a corner of many flames is no lamp. */
const MOST = 0.95;
/** The least height (m) over the lava its light is taken to come from, so a deep trench still lights the Hall over it. */
const LAVA_OVER = 1.5;

const fall = (d: number, strength: number, l: { readonly reach: number; readonly soft: number }): number => (d >= l.reach ? 0 : (strength * (1 - (d / l.reach) ** 2) ** 2) / (1 + (d / l.soft) ** 2));

/** The glow map of `plan` under `flames` (its sconces', braziers' and fires'), each kind as strong as `strengths` says (the player's `DELVER_LOOK`); `lavaColour`: its lava's light (burning oil's is another). Pure: the same three give the same map. */
export function glowMapOf(plan: GlowPlan, flames: readonly Flame[], strengths: { readonly torchGlow: number; readonly lavaGlow: number } = DELVER_LOOK, lavaColour = LAVA_LIGHT_COLOUR): GlowMap {
  const places = [
    ...plan.passages.flatMap((p) => p.pieces.map((q) => ({ rect: q.rect, y: Math.min(q.y0, q.y1), top: Math.max(q.y0, q.y1) + 4, lava: undefined }))),
    ...plan.halls.map((h) => ({ rect: h.rect, y: h.y - 6, top: h.top, lava: h.lava })),
  ];
  const x0 = Math.floor(Math.min(...places.map((p) => p.rect.x0))) - 2;
  const z0 = Math.floor(Math.min(...places.map((p) => p.rect.z0))) - 2;
  const width = Math.ceil((Math.max(...places.map((p) => p.rect.x1)) + 2 - x0) / GLOW_CELL);
  const height = Math.ceil((Math.max(...places.map((p) => p.rect.z1)) + 2 - z0) / GLOW_CELL);
  const data = new Float32Array(width * height * 4);
  const colour = new THREE.Color();
  const lava = new THREE.Color(lavaColour);
  for (const p of places) {
    const r = p.rect;
    const own = flames.filter((f) => f.x > r.x0 - 0.01 && f.x < r.x1 + 0.01 && f.z > r.z0 - 0.01 && f.z < r.z1 + 0.01 && f.y > p.y && f.y < p.top).map((f) => ({ f, c: colour.setHex(f.colour).toArray() }));
    const i0 = Math.max(0, Math.floor((r.x0 - PAD - x0) / GLOW_CELL));
    const i1 = Math.min(width, Math.ceil((r.x1 + PAD - x0) / GLOW_CELL));
    const j0 = Math.max(0, Math.floor((r.z0 - PAD - z0) / GLOW_CELL));
    const j1 = Math.min(height, Math.ceil((r.z1 + PAD - z0) / GLOW_CELL));
    for (let j = j0; j < j1; j++) {
      for (let i = i0; i < i1; i++) {
        const x = x0 + (i + 0.5) * GLOW_CELL;
        const z = z0 + (j + 0.5) * GLOW_CELL;
        let [red, green, blue, sum, high] = [0, 0, 0, 0, 0];
        const add = (c: readonly number[], w: number, y: number) => {
          red += c[0]! * w;
          green += c[1]! * w;
          blue += c[2]! * w;
          sum += w;
          high += w * y;
        };
        for (const { f, c } of own) {
          const w = fall(Math.hypot(f.x - x, f.z - z), strengths.torchGlow, FLAME);
          if (w > 0) add(c, w, f.y);
        }
        const crowd = 1 / (1 + Math.max(red, green, blue) / FLAMES_MOST);
        [red, green, blue] = [red * crowd * 1.2, green * crowd * 1.2, blue * crowd * 1.2];
        if (p.lava) {
          const d = Math.min(...p.lava.rects.map((q) => Math.hypot(Math.max(q.x0 - x, 0, x - q.x1), Math.max(q.z0 - z, 0, z - q.z1))));
          const w = fall(d, strengths.lavaGlow, LAVA);
          if (w > 0) add([lava.r, lava.g, lava.b], w, p.lava.y + LAVA_OVER);
        }
        const k = Math.min(1, MOST / Math.max(red, green, blue, 1e-6));
        data.set([red * k, green * k, blue * k, sum > 0 ? high / sum : (p.y + p.top) / 2], (j * width + i) * 4);
      }
    }
  }
  return { x0, z0, width, height, data };
}

/** The uniforms a glowing material reads its Floor's glow from; one object, so every material of a Floor's model shares it. */
export interface GlowUniforms {
  readonly glowMap: { value: THREE.DataTexture };
  /** The map's corner (m) and one over its size (m). */
  readonly glowFrame: { value: THREE.Vector4 };
}

export function glowUniforms(m: GlowMap): GlowUniforms {
  const half = new Uint16Array(m.data.length);
  for (let k = 0; k < half.length; k++) half[k] = THREE.DataUtils.toHalfFloat(m.data[k]!);
  const texture = new THREE.DataTexture(half, m.width, m.height, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return { glowMap: { value: texture }, glowFrame: { value: new THREE.Vector4(m.x0, m.z0, 1 / (m.width * GLOW_CELL), 1 / (m.height * GLOW_CELL)) } };
}

/** Put `data`, the same map in another strength, in the place of what `glow` reads. */
export function reglow(glow: GlowUniforms, { data }: GlowMap): void {
  const texture = glow.glowMap.value;
  const half = texture.image.data as unknown as Uint16Array;
  for (let k = 0; k < half.length; k++) half[k] = THREE.DataUtils.toHalfFloat(data[k]!);
  texture.needsUpdate = true;
}

/** The shader's part: declarations, and the light added to a pixel at world `vTpPos` facing `vTpNormal` (`triplanar.ts`). */
export const GLOW_DECLARE = /* glsl */ `
  uniform sampler2D glowMap;
  uniform vec4 glowFrame;`;
export const GLOW_ADD = /* glsl */ `
  {
    vec3 gn = normalize(vTpNormal) * (gl_FrontFacing ? 1.0 : -1.0);
    // Read a little out from the face, so a wall reads the room it faces.
    vec4 glow = textureLod(glowMap, (vTpPos.xz + gn.xz * 0.7 - glowFrame.xy) * glowFrame.zw, 0.0);
    float rise = (vTpPos.y - glow.a) / 4.5;
    totalEmissiveRadiance += diffuseColor.rgb * glow.rgb / (1.0 + rise * rise);
  }`;
