/**
 * Lava's look (render-only): the texture pack has no lava, so a material named `<Map>_Lava` is shaded from one small procedural texture,
 * baked once: a tileable 32x32 map of crack heat, read with nearest filtering so its texels stay chunky like the pack's. Two copies of it
 * drift across the floor in world space (so lava runs unbroken over every rect) and are combined, then stepped into a four-colour ramp: dark
 * crust, red, orange, yellow-hot. Each pixel costs two texture reads, no noise maths. The material keeps its own colour and glow
 * (`HAZARD_LOOKS.lava`) as the orange the ramp is cut from. Never in the compiled map, the Tuning Data hash or the Simulation.
 */
import * as THREE from 'three';

/** The clock every lava material reads (s); `animateLava` sets it once a frame. */
const lavaTime = { value: 0 };

/** Advance the lava's flow to time `seconds`. */
export function animateLava(seconds: number): void {
  lavaTime.value = seconds;
}

/** The clock, for what else burns with it (`oilFire.ts`). */
export const lavaClock: { readonly value: number } = lavaTime;

/** Whether a material of this name is lava (`Map_Lava`, `Cavern_Lava`; not the glowing brush `Map_LavaGlow`). */
export const isLava = (name: string): boolean => /_Lava$/.test(name);

/** The heat texture's size (texels a side) and how many of them lie in a metre (a texel is about 17 cm: as chunky as the stone beside it). */
export const LAVA_SIZE = 32;
const TEXELS_PER_M = 6;

/** A tiny seeded hash in [0, 1) for lattice point (x, y). */
function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Value noise on a `period`-cell lattice that wraps, so the texture tiles. At (x, y) in [0, 1). */
function tiled(x: number, y: number, period: number, seed: number): number {
  const fx = x * period;
  const fy = y * period;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const sx = (fx - ix) ** 2 * (3 - 2 * (fx - ix));
  const sy = (fy - iy) ** 2 * (3 - 2 * (fy - iy));
  const at = (a: number, b: number) => hash(((a % period) + period) % period, ((b % period) + period) % period, seed);
  const top = at(ix, iy) * (1 - sx) + at(ix + 1, iy) * sx;
  const bottom = at(ix, iy + 1) * (1 - sx) + at(ix + 1, iy + 1) * sx;
  return top * (1 - sy) + bottom * sy;
}

/** The heat of each texel (0 crust .. 255 crack): ridged, tiling noise, in two scales. Pure: always the same. */
export function lavaHeat(): Uint8Array {
  const out = new Uint8Array(LAVA_SIZE * LAVA_SIZE);
  for (let y = 0; y < LAVA_SIZE; y++) {
    for (let x = 0; x < LAVA_SIZE; x++) {
      const u = x / LAVA_SIZE;
      const v = y / LAVA_SIZE;
      const n = tiled(u, v, 3, 1) * 0.6 + tiled(u, v, 6, 2) * 0.4;
      const ridge = 1 - Math.abs(n * 2 - 1);
      out[y * LAVA_SIZE + x] = Math.round(Math.min(1, Math.max(0, (ridge - 0.5) / 0.42)) * 255);
    }
  }
  return out;
}

let heatTexture: THREE.DataTexture | undefined;
const texture = (): THREE.DataTexture => {
  if (!heatTexture) {
    heatTexture = new THREE.DataTexture(lavaHeat(), LAVA_SIZE, LAVA_SIZE, THREE.RedFormat, THREE.UnsignedByteType);
    heatTexture.wrapS = heatTexture.wrapT = THREE.RepeatWrapping;
    heatTexture.magFilter = heatTexture.minFilter = THREE.NearestFilter;
    heatTexture.generateMipmaps = false;
    heatTexture.needsUpdate = true;
  }
  return heatTexture;
};

/** Whether a material of this name is burning oil (`themeLook.ts`). */
export const isOil = (name: string): boolean => /_OilSurface$/.test(name);

/** Whether a material of this name is black water (`themeLook.ts`). */
export const isWater = (name: string): boolean => /_BlackWater$/.test(name);

/** The four levels of the ramp, as GLSL colours and how much each glows. */
const LAVA_RAMP = { colours: ['vec3(0.09, 0.03, 0.02)', 'vec3(0.55, 0.12, 0.05)', 'vec3(1.0, 0.45, 0.1)', 'vec3(1.0, 0.85, 0.35)'], over: 'diffuseColor.rgb / vec3(1.0, 0.29, 0.06)', dim: '0.25', heat: 'lvA * lvB * 1.7' } as const;
/** Oil: black, a slow blue sheen, and gold where it burns. */
const OIL_RAMP = { colours: ['vec3(0.03, 0.022, 0.045)', 'vec3(0.05, 0.10, 0.34)', 'vec3(0.95, 0.46, 0.08)', 'vec3(1.0, 0.86, 0.42)'], over: 'vec3(0.25)', dim: '1.0', heat: '0.3 * (step(0.5, lvC) + step(0.74, lvC) + step(0.94, lvC))' } as const;

/** Black water under broken ice: near black, a slow cold sheen, grey slush, and pale plates of ice drifting on it. */
const WATER_RAMP = { colours: ['vec3(0.008, 0.016, 0.03)', 'vec3(0.014, 0.042, 0.085)', 'vec3(0.09, 0.17, 0.25)', 'vec3(0.5, 0.68, 0.82)'], over: 'vec3(0.25)', dim: '1.0', heat: '0.3 * (step(0.4, lvA * lvB) + step(0.22, lvC) + step(0.3, lvC))' } as const;
const RAMPS = { lava: LAVA_RAMP, oil: OIL_RAMP, water: WATER_RAMP } as const;
/** What a deadly floor's material is shaded as, by its name; null for any other. */
export const liquidOf = (name: string): keyof typeof RAMPS | null => (isLava(name) ? 'lava' : isOil(name) ? 'oil' : isWater(name) ? 'water' : null);

/** Shade `material` as lava, as burning oil or as black water. Safe to call once per material. */
export function applyLava(material: THREE.Material, liquid: keyof typeof RAMPS = 'lava'): void {
  const ramp = RAMPS[liquid];
  const third = {
    lava: '',
    oil: '// Oil burns in patches: a third, wider copy says where.\n        float lvC = lvA * lvB * texture2D(lvMap, floor(vLvPos.xz * 6.0) / 6.0 * 0.058 + vec2(0.2 + lvTime * 0.002, 0.0)).r;',
    water: `// Plates of ice: the nearest two of a jittered grid's points tell the plates' middles from the leads between them.
        vec2 lvQ = floor((vLvPos.xz + vec2(lvTime * 0.02, lvTime * 0.012)) * 9.0) / 9.0 * 0.95;
        vec2 lvI = floor(lvQ);
        float lvD1 = 9.0; float lvD2 = 9.0; float lvK = 0.0;
        for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
          vec2 lvN = lvI + vec2(float(i), float(j));
          vec2 lvH = fract(sin(vec2(dot(lvN, vec2(127.1, 311.7)), dot(lvN, vec2(269.5, 183.3)))) * 43758.5453);
          float lvD = length(lvN + 0.15 + 0.7 * lvH - lvQ);
          if (lvD < lvD1) { lvD2 = lvD1; lvD1 = lvD; lvK = lvH.x; } else if (lvD < lvD2) lvD2 = lvD;
        }
        float lvC = step(0.45, lvK) * (lvD2 - lvD1);`,
  }[liquid];
  material.onBeforeCompile = (shader) => {
    shader.uniforms.lvTime = lavaTime;
    shader.uniforms.lvMap = { value: texture() };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLvPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLvPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLvPos;\nuniform float lvTime;\nuniform sampler2D lvMap;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Two drifting copies of the heat map, on the same texel grid so the pixels stay square; stepped into four levels.
        vec2 lvUv = vLvPos.xz * ${(TEXELS_PER_M / LAVA_SIZE).toFixed(4)};
        float lvA = texture2D(lvMap, lvUv + vec2(lvTime * 0.011, lvTime * 0.006)).r;
        float lvB = texture2D(lvMap, lvUv * vec2(-1.0, 1.0) + vec2(0.37 - lvTime * 0.008, 0.61 + lvTime * 0.013)).r;
        ${third}
        float lvLevel = floor(clamp(${ramp.heat}, 0.0, 0.999) * 4.0);
        vec3 lvRamp = lvLevel < 1.0 ? ${ramp.colours[0]} : lvLevel < 2.0 ? ${ramp.colours[1]} : lvLevel < 3.0 ? ${ramp.colours[2]} : ${ramp.colours[3]};
        diffuseColor.rgb = lvRamp * ${ramp.over};`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance ${{ lava: '*= vec3(1.0)', oil: '= vec3(0.8)', water: '= vec3(0.42)' }[liquid]} * lvRamp * (lvLevel < 1.0 ? ${ramp.dim} : 1.0) * (0.9 + 0.1 * step(0.5, fract(lvTime * 0.5)));`,
      );
  };
  material.customProgramCacheKey = () => ({ lava: 'lava2', oil: 'oil1', water: 'water1' })[liquid];
  material.needsUpdate = true;
}
