/** Motes: the soft points of light and dust the effects (`effectView.ts`) and the casts (`castView.ts`) are drawn with, all in one draw. */
import * as THREE from 'three';
import type { Vec3 } from '../sim';

/** A repeatable number in 0..1 for mote `k` in its `n`th life. */
export const scatter = (k: number, n: number): number => {
  const x = Math.sin(k * 127.1 + n * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/** One mote of light: where, its colour (0..1 each, brighter than 1 to burn white), its size (m) and how strongly it shows. */
export interface Mote {
  readonly at: Vec3;
  readonly colour: readonly [number, number, number];
  readonly size: number;
  readonly alpha: number;
  /** How white it burns in its middle: `CORE` unless said, 0 for what gives no light (dust). */
  readonly core?: number;
}
const CORE = 0.55;

/** The most motes drawn at once, of every Fighter together. */
const MAX_MOTES = 2400;

/**
 * Light laid over what is behind it, hiding part of it: added alone it would be lost against a bright sky or floor. Its shaders give their colour already
 * times their strength, and how much they hide as alpha.
 */
export const LIGHT_OVER = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation } as const;

/** What glows is drawn over the dimming of the world behind it as a Special goes off (`specialBursts.ts`), which comes before this. */
export const GLOW_ORDER = 10;

/** Every mote in the scene in one draw: camera-facing soft discs, each its own colour, size and strength. */
export class Motes {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly at = new THREE.BufferAttribute(new Float32Array(MAX_MOTES * 3), 3);
  private readonly tint = new THREE.BufferAttribute(new Float32Array(MAX_MOTES * 4), 4);
  private readonly size = new THREE.BufferAttribute(new Float32Array(MAX_MOTES * 2), 2);
  private count = 0;

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', this.at);
    g.setAttribute('tint', this.tint);
    g.setAttribute('size', this.size);
    const m = new THREE.ShaderMaterial({
      ...LIGHT_OVER,
      uniforms: { height: { value: 720 } },
      vertexShader: /* glsl */ `
        attribute vec4 tint;
        attribute vec2 size; // its size (m), and its white core
        uniform float height;
        varying vec4 vTint;
        varying float vCore;
        void main() {
          vTint = tint;
          vCore = size.y;
          vec4 p = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * p;
          gl_PointSize = size.x * height * 0.5 * projectionMatrix[1][1] / max(0.05, -p.z);
        }`,
      fragmentShader: /* glsl */ `
        varying vec4 vTint;
        varying float vCore;
        void main() {
          float d = 1.0 - 2.0 * length(gl_PointCoord - 0.5);
          if (d <= 0.0) discard;
          float a = vTint.a * d * (2.0 - d);
          gl_FragColor = vec4((vTint.rgb + d * d * d * d * vCore) * a, a * 0.8);
        }`,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    this.points.renderOrder = GLOW_ORDER;
    const size = new THREE.Vector2();
    this.points.onBeforeRender = (gl) => {
      m.uniforms.height!.value = gl.getRenderTarget()?.height ?? gl.getDrawingBufferSize(size).y;
      m.uniformsNeedUpdate = true;
    };
  }

  add(motes: readonly Mote[]): void {
    for (const { at, colour, size, alpha, core = CORE } of motes) {
      if (this.count >= MAX_MOTES) return;
      this.at.setXYZ(this.count, at.x, at.y, at.z);
      this.tint.setXYZW(this.count, colour[0], colour[1], colour[2], Math.min(1, alpha));
      this.size.setXY(this.count++, size, core);
    }
  }

  /** Draws what was added since the last call. */
  flush(): void {
    this.points.geometry.setDrawRange(0, this.count);
    this.points.visible = this.count > 0;
    if (this.count > 0) {
      // Only what is drawn is sent.
      for (const a of [this.at, this.tint, this.size]) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, this.count * a.itemSize);
        a.needsUpdate = true;
      }
    }
    this.count = 0;
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}
