/**
 * What bursts are drawn with: sparks, smoke, rings and flashes that the graphics card moves by itself. Each is written once, as it is born (where it began, its launch, its
 * drag and weight), and its place, size and light at any time after follow in the shader. So a burst costs the processor nothing once it is thrown, and however many are about
 * they are two draws: `SparkPool`'s and `ShapePool`'s. Nothing alive: nothing drawn.
 *
 * Render only, on effect time (`tick`), which stands still while paused and slows with slow motion.
 */
import * as THREE from 'three';
import type { Vec3 } from '../sim';
import { GLOW_ORDER, LIGHT_OVER } from './motes';

/** How one spark is drawn: a `streak` of light along its flight, a soft `glow`, a puff of `smoke` that swells, or a solid square `bit`. */
export type SparkLook = 'streak' | 'glow' | 'smoke' | 'bit';
const SPARK_LOOKS: readonly SparkLook[] = ['streak', 'glow', 'smoke', 'bit'];

export interface Spark {
  readonly look: SparkLook;
  readonly at: Vec3;
  readonly v: Vec3;
  /** 0xRRGGBB, as it is to look on screen. */
  readonly colour: number;
  readonly life: number;
  /** Across (m). */
  readonly size: number;
  /** m/s² down (below 0: it rises). */
  readonly weight?: number;
  /** The share of its speed the air takes, a second. */
  readonly drag?: number;
  /** A streak's length, as the seconds of flight it covers. */
  readonly tail?: number;
  /** Seconds from now until it is lit. */
  readonly delay?: number;
}

/**
 * A flat shape of light that opens and is gone: a `ring` (a bright lip and a wash inside it), a `star` of spikes and a `disc` of light, facing the eye unless laid across an
 * `axis`, or a `pillar` standing on its place.
 */
export type ShapeLook = 'ring' | 'star' | 'disc' | 'pillar';
const SHAPE_LOOKS: readonly ShapeLook[] = ['ring', 'star', 'disc', 'pillar'];

export interface Shape {
  readonly look: ShapeLook;
  readonly at: Vec3;
  readonly colour: number;
  readonly life: number;
  /** Its radius (m) as it is born and as it goes: it opens fast and slows. (A pillar's half width.) */
  readonly from: number;
  readonly to: number;
  /** What a ring, star or disc is laid flat across (a unit vector: up, for one on the ground). Absent: it faces the eye. */
  readonly axis?: Vec3;
  /** A ring's lip, as a share of its radius; a pillar's height (m). */
  readonly width?: number;
  readonly strength?: number;
  readonly drift?: Vec3;
  readonly delay?: number;
}

const QUAD = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0];
/** Long enough ago that nothing born then is alive. */
const NEVER = -1e6;

/** Things written once into a ring of `capacity` instances of a quad, the oldest going first, drawn in one go by `material`. */
class Pool {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  protected clock = 0;
  private readonly data: THREE.InstancedInterleavedBuffer;
  private next = 0;
  /** What was written since the last upload, and when the last of all of them is gone. */
  private dirty: [number, number] | null = null;
  private over = NEVER;

  constructor(
    private readonly capacity: number,
    private readonly stride: number,
    attributes: readonly string[],
    vertexShader: string,
    fragmentShader: string,
  ) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(QUAD, 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.data = new THREE.InstancedInterleavedBuffer(new Float32Array(capacity * stride), stride);
    this.data.setUsage(THREE.DynamicDrawUsage);
    attributes.forEach((name, k) => g.setAttribute(name, new THREE.InterleavedBufferAttribute(this.data, 4, k * 4)));
    g.instanceCount = 0;
    const material = new THREE.ShaderMaterial({
      ...LIGHT_OVER,
      side: THREE.DoubleSide,
      fog: true,
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), time: { value: 0 }, height: { value: 240 } },
      vertexShader,
      fragmentShader,
    });
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = GLOW_ORDER;
    const size = new THREE.Vector2();
    this.mesh.onBeforeRender = (gl) => {
      material.uniforms.height!.value = gl.getRenderTarget()?.height ?? gl.getDrawingBufferSize(size).y;
      material.uniformsNeedUpdate = true;
    };
  }

  /** How many are drawn (some may be spent already, until all are). */
  get drawn(): number {
    return this.mesh.geometry.instanceCount;
  }

  /** Move on by `seconds`, and send what was born since the last time. */
  tick(seconds: number): void {
    this.clock += seconds;
    this.mesh.material.uniforms.time!.value = this.clock;
    if (this.drawn > 0 && this.clock >= this.over) this.clear();
    if (this.dirty) {
      const [from, to] = this.dirty;
      this.data.clearUpdateRanges();
      this.data.addUpdateRange(from * this.stride, (to - from) * this.stride);
      this.data.needsUpdate = true;
      this.dirty = null;
    }
    this.mesh.visible = this.drawn > 0;
  }

  /** All gone at once. */
  clear(): void {
    this.next = 0;
    this.over = NEVER;
    this.dirty = null;
    this.mesh.geometry.instanceCount = 0;
    this.mesh.visible = false;
    // Starting the clock again keeps the shader's times small, and so exact.
    this.clock = 0;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }

  /** Where the next one is written (its first float), it being gone `until` this many seconds from now. */
  protected claim(until: number): { readonly into: Float32Array; readonly o: number } {
    const k = this.next;
    this.next = (k + 1) % this.capacity;
    const g = this.mesh.geometry;
    g.instanceCount = Math.max(g.instanceCount, k + 1);
    this.over = Math.max(this.over, this.clock + until);
    // (Wrapped round since the last upload: all of it is sent.)
    this.dirty = this.dirty ? [Math.min(this.dirty[0], k), Math.max(this.dirty[1], k + 1)] : [k, k + 1];
    return { into: this.data.array as Float32Array, o: k * this.stride };
  }
}


const red = (c: number): number => ((c >> 16) & 255) / 255;
const green = (c: number): number => ((c >> 8) & 255) / 255;
const blue = (c: number): number => (c & 255) / 255;

/** Light swallowed by the Arena's haze, as everything behind it is, and gone by the time it would fill the eye. */
const HAZE = /* glsl */ `
varying float vNear;
#ifdef USE_FOG
  uniform float fogNear;
  uniform float fogFar;
  varying float vDeep;
#endif
float clear() {
#ifdef USE_FOG
  return vNear * (1.0 - smoothstep(fogNear, fogFar, vDeep));
#else
  return vNear;
#endif
}`;
const DEEP_OUT = /* glsl */ `
varying float vNear;
#ifdef USE_FOG
  varying float vDeep;
#endif`;
const DEEP_SET = /* glsl */ `
vNear = smoothstep(0.3, 1.2, -eye.z);
#ifdef USE_FOG
  vDeep = -eye.z;
#endif`;

export class SparkPool extends Pool {
  constructor(capacity = 6144) {
    super(
      capacity,
      16,
      ['seat', 'launch', 'tint', 'shape'],
      /* glsl */ `
      uniform float time;
      uniform float height;
      attribute vec4 seat; // place, birth
      attribute vec4 launch; // velocity, life
      attribute vec4 tint; // colour, look
      attribute vec4 shape; // size, tail, weight, drag
      varying vec3 vColour;
      varying vec2 vAt;
      varying float vAge;
      varying float vLook;
      ${DEEP_OUT}
      void main() {
        float age = time - seat.w;
        float t = age / launch.w;
        if (age < 0.0 || t >= 1.0) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        float k = max(shape.w, 0.05);
        float kept = exp(-k * age);
        float gone = (1.0 - kept) / k;
        vec3 at = seat.xyz + launch.xyz * gone - vec3(0.0, shape.z * (age - gone) / k, 0.0);
        vec3 v = launch.xyz * kept - vec3(0.0, shape.z * gone, 0.0);
        vec4 eye = viewMatrix * vec4(at, 1.0);
        // Never thinner than a pixel and a half: a spark is a point of light, however far.
        float least = 1.5 * max(0.1, -eye.z) / (projectionMatrix[1][1] * height * 0.5);
        float size = tint.w > 1.5 && tint.w < 2.5 ? shape.x * (0.35 + 0.65 * sqrt(t)) : tint.w < 1.5 ? shape.x * (1.0 - 0.6 * t) : shape.x;
        size = max(size, least) * 0.5;
        if (tint.w < 0.5) {
          vec3 ev = mat3(viewMatrix) * v;
          vec3 back = -ev * min(shape.y, age + 0.01);
          vec3 side = cross(ev, eye.xyz);
          float wide = length(side);
          side = wide > 1e-5 ? side / wide : vec3(1.0, 0.0, 0.0);
          // From its head back along its flight, narrowing.
          float along = position.y * 0.5 + 0.5;
          eye.xyz += back * (1.0 - along) + side * position.x * size * (0.3 + 0.7 * along);
        } else eye.xy += position.xy * size;
        gl_Position = projectionMatrix * eye;
        vColour = tint.rgb;
        vAt = position.xy;
        vAge = t;
        vLook = tint.w;
        ${DEEP_SET}
      }`,
      /* glsl */ `
      ${HAZE}
      varying vec3 vColour;
      varying vec2 vAt;
      varying float vAge;
      varying float vLook;
      void main() {
        float a, white = 0.0, solid = 0.85;
        float dying = 1.0 - vAge * vAge;
        if (vLook < 0.5) {
          a = (1.0 - vAt.x * vAt.x) * (0.35 + 0.65 * (vAt.y * 0.5 + 0.5)) * dying;
          white = 0.75 * (1.0 - vAge) * (1.0 - abs(vAt.x));
        } else if (vLook < 1.5) {
          float d = 1.0 - length(vAt);
          if (d <= 0.0) discard;
          a = d * (2.0 - d) * dying;
          white = d * d * d * (1.0 - 0.6 * vAge);
        } else if (vLook < 2.5) {
          float r = length(vAt);
          if (r >= 1.0) discard;
          a = 0.6 * smoothstep(1.0, 0.7, r) * (1.0 - vAge) * (1.0 - vAge);
          solid = 1.0;
        } else {
          a = dying;
          solid = 1.0;
        }
        a *= clear();
        gl_FragColor = vec4(mix(vColour, vec3(1.0), white) * a, a * solid);
      }`,
    );
  }

  add({ look, at, v, colour, life, size, weight = 0, drag = 0, tail = 0.05, delay = 0 }: Spark): void {
    const { into, o } = this.claim(delay + life);
    into[o] = at.x;
    into[o + 1] = at.y;
    into[o + 2] = at.z;
    into[o + 3] = this.clock + delay;
    into[o + 4] = v.x;
    into[o + 5] = v.y;
    into[o + 6] = v.z;
    into[o + 7] = life;
    into[o + 8] = red(colour);
    into[o + 9] = green(colour);
    into[o + 10] = blue(colour);
    into[o + 11] = SPARK_LOOKS.indexOf(look);
    into[o + 12] = size;
    into[o + 13] = tail;
    into[o + 14] = weight;
    into[o + 15] = drag;
  }
}

export class ShapePool extends Pool {
  constructor(capacity = 160) {
    super(
      capacity,
      20,
      ['seat', 'across', 'tint', 'span', 'drift'],
      /* glsl */ `
      uniform float time;
      attribute vec4 seat; // place, birth
      attribute vec4 across; // what it lies across (0: it faces the eye), life
      attribute vec4 tint; // colour, look
      attribute vec4 span; // from, to, width, strength
      attribute vec4 drift; // velocity, a number of its own
      varying vec4 vColour;
      varying vec2 vAt;
      varying vec3 vKind; // look, age, width
      varying float vSeed;
      ${DEEP_OUT}
      void main() {
        float age = time - seat.w;
        float t = age / across.w;
        if (age < 0.0 || t >= 1.0) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        float r = mix(span.x, span.y, 1.0 - (1.0 - t) * (1.0 - t));
        vec3 at = seat.xyz + drift.xyz * age;
        vec4 eye;
        if (tint.w > 2.5) {
          // Standing on its place, turned about the upright to the eye.
          vec3 to = cameraPosition - at;
          vec3 side = normalize(vec3(to.z, 0.0, -to.x) + vec3(1e-5, 0.0, 0.0));
          eye = viewMatrix * vec4(at + side * position.x * r + vec3(0.0, (position.y * 0.5 + 0.5) * span.z, 0.0), 1.0);
        } else if (dot(across.xyz, across.xyz) > 0.25) {
          vec3 n = across.xyz;
          vec3 u = normalize(abs(n.y) > 0.9 ? cross(n, vec3(1.0, 0.0, 0.0)) : cross(n, vec3(0.0, 1.0, 0.0)));
          eye = viewMatrix * vec4(at + (u * position.x + cross(n, u) * position.y) * r, 1.0);
        } else {
          eye = viewMatrix * vec4(at, 1.0);
          eye.xy += position.xy * r;
        }
        gl_Position = projectionMatrix * eye;
        vColour = vec4(tint.rgb, span.w);
        vAt = position.xy;
        vKind = vec3(tint.w, t, span.z);
        vSeed = drift.w;
        ${DEEP_SET}
      }`,
      /* glsl */ `
      ${HAZE}
      varying vec4 vColour;
      varying vec2 vAt;
      varying vec3 vKind;
      varying float vSeed;
      void main() {
        float r = length(vAt);
        float t = vKind.y;
        float light = 0.0, white = 0.0;
        if (vKind.x < 0.5) {
          // The lip, thinning as it opens, and the light it leaves inside.
          float w = vKind.z * (1.0 - 0.6 * t);
          float lip = smoothstep(1.0 - w, 1.0 - w * 0.45, r) * (1.0 - smoothstep(0.94, 1.0, r));
          light = (lip + 0.3 * r * r * r * step(r, 1.0 - w * 0.4)) * (1.0 - t * t);
          white = lip * (1.0 - t);
        } else if (vKind.x < 1.5) {
          // Spikes of two lengths round a hot heart.
          float a = atan(vAt.y, vAt.x) + vSeed;
          float spike = max(pow(abs(cos(a * 2.0)), 14.0), 0.62 * pow(abs(cos(a * 3.0 + vSeed * 2.0)), 18.0));
          float reach = 0.24 + 0.76 * spike;
          light = clamp(1.6 * (1.0 - r / reach), 0.0, 1.0) * (1.0 - t * t);
          white = clamp(1.0 - r * 2.2, 0.0, 1.0);
        } else if (vKind.x < 2.5) {
          float d = max(0.0, 1.0 - r);
          light = d * d * (1.0 - t);
        } else {
          float up = vAt.y * 0.5 + 0.5;
          float across = 1.0 - abs(vAt.x);
          light = across * across * (1.0 - up) * smoothstep(0.0, 0.04, up) * (1.0 - t) * 1.3;
          white = pow(across, 5.0) * (1.0 - t);
        }
        light = min(1.0, light * vColour.a) * clear();
        if (light < 0.004) discard;
        gl_FragColor = vec4(mix(vColour.rgb, vec3(1.0), clamp(white, 0.0, 0.92)) * light, light * 0.8);
      }`,
    );
  }

  add({ look, at, colour, life, from, to, axis, width = 0.22, strength = 1, drift, delay = 0 }: Shape): void {
    const { into, o } = this.claim(delay + life);
    into[o] = at.x;
    into[o + 1] = at.y;
    into[o + 2] = at.z;
    into[o + 3] = this.clock + delay;
    into[o + 4] = axis?.x ?? 0;
    into[o + 5] = axis?.y ?? 0;
    into[o + 6] = axis?.z ?? 0;
    into[o + 7] = life;
    into[o + 8] = red(colour);
    into[o + 9] = green(colour);
    into[o + 10] = blue(colour);
    into[o + 11] = SHAPE_LOOKS.indexOf(look);
    into[o + 12] = from;
    into[o + 13] = to;
    into[o + 14] = width;
    into[o + 15] = strength;
    into[o + 16] = drift?.x ?? 0;
    into[o + 17] = drift?.y ?? 0;
    into[o + 18] = drift?.z ?? 0;
    into[o + 19] = Math.random() * 6.28;
  }
}
