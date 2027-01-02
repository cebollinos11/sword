/**
 * The fireworks of the Fireworks Cannon (docs/plans/fireworks-cannon.md): its hissing fuse, the burst from its muzzle, the sparks a rocket trails, and the shell it bursts
 * into: a great flower of stars in two colours, a ring across it, gold streamers that arc down like a willow's, small shells crackling round it a moment later, then
 * glitter, coloured smoke and the red paper of its wrapping fluttering down to lie on the floor. Render-only (ADR 0001): `impacts.ts` tells it of each `Blast`, `daggerView.ts`
 * of what burns and flies.
 *
 * Every spark is a point the graphics card moves by itself: where it began, its launch, its drag and its weight are written once, and its place at any time follows. So a
 * star's tail is only the same star again, born a little later, and a shell that goes off later is one whose stars are not yet born.
 */
import type { Flash } from './combatFlash';
import * as THREE from 'three';
import { groundBelow, type Vec3 } from '../sim';
import type { ArenaGeometry } from '../tuning';

/** The most sparks alive at once: about five shells'. The oldest go first. */
const CAPACITY = 12288;
/** Floats a spark takes: place, launch, colour, then its birth, life, size and weight, then its drag, twinkle and how solid it is. */
const STRIDE = 16;

/** The colours a shell's stars come in, two at a time: the flower's and its ring's. */
export const SHELLS: readonly (readonly [number, number])[] = [
  [0xff1428, 0xffc010],
  [0x10e058, 0xff2098],
  [0x2060ff, 0xffc820],
  [0xa020ff, 0x18f0c8],
  [0xff5008, 0x2898ff],
  [0xff18b0, 0x90ff18],
];
const GOLD = 0xffa820;
const ALL = SHELLS.flat();
/** The paper a rocket is wrapped in: mostly red, some gold. */
const PAPERS = [0xd8202c, 0xb81424, 0xe83a30, 0xd8202c, 0xf0b428];

/** How many scraps of paper a shell throws, the most lying about at once, and how long (s) each lasts, shrinking away over the last of it. */
const PAPERS_EACH = 90;
const PAPER_MAX = 360;
const PAPER_LIFE = 7;
const PAPER_FADE = 0.8;

const VERTEX = /* glsl */ `
uniform float uTime;
uniform float uHeight;
attribute vec3 launch;
attribute vec3 tint;
attribute vec4 span; // birth, life, size, weight
attribute vec3 way; // drag, twinkle, solid
varying vec4 vColour;
varying float vSolid;
void main() {
  float age = uTime - span.x;
  float t = age / span.y;
  if (age < 0.0 || t >= 1.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    return;
  }
  // Slowed by the air, its fall too: k is its drag.
  float k = max(way.x, 0.001);
  float gone = (1.0 - exp(-k * age)) / k;
  vec3 at = position + launch * gone - vec3(0.0, span.w * (age - gone) / k, 0.0);
  vec4 eye = viewMatrix * vec4(at, 1.0);
  gl_Position = projectionMatrix * eye;
  bool smoke = way.z > 0.9;
  float size = smoke ? span.z * (0.35 + 0.65 * sqrt(t)) : span.z * (1.0 - 0.55 * t);
  // Never less than a pixel and a half: a star is a point of light, however far.
  gl_PointSize = clamp(size * uHeight * projectionMatrix[1][1] * 0.5 / max(-eye.z, 0.1), 1.5, 600.0);
  float glow = smoke ? 0.42 * (1.0 - t) * (1.0 - t) : 1.0 - t * t * t;
  float flicker = 0.5 + 0.5 * sin(uTime * 41.0 + fract(span.x * 7.31 + launch.x) * 97.0);
  glow *= mix(1.0, flicker * flicker, way.y);
  // White hot as it goes off, then its own colour.
  vec3 colour = smoke ? tint : mix(vec3(1.0, 0.96, 0.85), tint, smoothstep(0.0, 0.1, t));
  vColour = vec4(colour, glow);
  vSolid = way.z;
}`;

const FRAGMENT = /* glsl */ `
varying vec4 vColour;
varying float vSolid;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  if (r > 1.0) discard;
  float a = vColour.a * (vSolid > 0.9 ? 1.0 - r * r : vSolid > 0.0 ? smoothstep(1.0, 0.5, r) : (1.0 - r) * (1.0 - r));
  // What is not solid is added to what lies behind it: light.
  gl_FragColor = vec4(vColour.rgb, a);
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb * a, a * vSolid);
}`;

/** How one spark flies and looks. */
export interface Spark {
  readonly at: Vec3;
  readonly v: Vec3;
  readonly colour: number;
  /** Seconds from now until it is lit. */
  readonly delay?: number;
  readonly life: number;
  /** Across (m). */
  readonly size: number;
  /** m/s² down. */
  readonly weight?: number;
  /** The share of its speed the air takes, a second. */
  readonly drag?: number;
  /** 0 burns steadily, 1 flashes on and off. */
  readonly twinkle?: number;
  /** 0 pure light, near 1 covers what is behind it; 1 is smoke, which swells as it goes. */
  readonly solid?: number;
}

/** A star's colour holds against a bright sky: it covers most of what is behind it. */
const STAR_SOLID = 0.88;

const somewhere = (): THREE.Vector3 => new THREE.Vector3().randomDirection();
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)]!;
const spread = (from: number, to: number): number => from + (to - from) * Math.random();
const off = (p: Vec3, d: Vec3, k: number): Vec3 => ({ x: p.x + d.x * k, y: p.y + d.y * k, z: p.z + d.z * k });
const times = (d: Vec3, k: number): Vec3 => ({ x: d.x * k, y: d.y * k, z: d.z * k });

/** A star and the tail it draws: `tail` more of it, each lit `lag` seconds after the last, smaller and dimmer to its end. */
function withTail(star: Spark, tail: number, lag: number): Spark[] {
  return Array.from({ length: tail + 1 }, (_, k) => ({ ...star, delay: (star.delay ?? 0) + k * lag, life: star.life * (1 - (0.35 * k) / (tail + 1)), size: star.size * (1 - (0.7 * k) / (tail + 1)) }));
}

/** Every spark of a shell bursting at `at`. */
export function shellSparks(at: Vec3): Spark[] {
  const [flower, ring] = pick(SHELLS);
  // A third colour for the flower's heart, neither of the two.
  const heart = pick(ALL.filter((c) => c !== flower && c !== ring));
  const out: Spark[] = [
    // The flash, and its glow in the flower's colour.
    { at, v: times(at, 0), colour: 0xffffff, life: 0.16, size: 3.4 },
    { at, v: times(at, 0), colour: flower, life: 0.38, size: 5 },
  ];
  // The flower: a hollow ball of stars, all as fast, with a small bright heart.
  for (let i = 0; i < 150; i++) out.push(...withTail({ at, v: times(somewhere(), spread(11, 13)), colour: flower, life: spread(0.85, 1.2), size: 0.2, weight: 3, drag: 4, solid: STAR_SOLID }, 4, 0.025));
  for (let i = 0; i < 70; i++) out.push(...withTail({ at, v: times(somewhere(), spread(5, 7)), colour: heart, life: spread(0.7, 1), size: 0.17, weight: 2, drag: 4, twinkle: 0.3, solid: STAR_SOLID }, 2, 0.03));
  // A ring of the other colour round it, tilted.
  const axis = somewhere().add(new THREE.Vector3(0, 1.1, 0)).normalize();
  const [a, b] = [new THREE.Vector3(), new THREE.Vector3()];
  a.crossVectors(axis, Math.abs(axis.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).normalize();
  b.crossVectors(axis, a);
  for (let i = 0; i < 44; i++) {
    const turn = (i / 44) * 2 * Math.PI;
    const way = a.clone().multiplyScalar(Math.cos(turn)).addScaledVector(b, Math.sin(turn));
    out.push(...withTail({ at, v: times(way, 17), colour: ring, life: 1.1, size: 0.18, weight: 3, drag: 4.2, solid: STAR_SOLID }, 4, 0.02));
  }
  // The willow: gold streamers thrown up and out, long in the falling.
  for (let i = 0; i < 26; i++) {
    const way = somewhere();
    out.push(...withTail({ at, v: { x: way.x * 6.5, y: Math.abs(way.y) * 6 + 2.2, z: way.z * 6.5 }, colour: GOLD, life: spread(1.3, 1.9), size: 0.15, weight: 6.5, drag: 1.7, twinkle: 0.35, solid: STAR_SOLID }, 7, 0.035));
  }
  // Small shells crackling round it, one after another.
  for (let i = 0; i < 9; i++) {
    const delay = 0.22 + 0.085 * i + spread(0, 0.05);
    const way = somewhere();
    const from = { x: at.x + way.x * spread(1, 2.1), y: at.y + Math.abs(way.y) * 1.3 + 0.3, z: at.z + way.z * spread(1, 2.1) };
    const colour = pick(ALL);
    out.push({ at: from, v: times(from, 0), colour, delay, life: 0.18, size: 1.5 });
    for (let j = 0; j < 24; j++) out.push(...withTail({ at: from, v: times(somewhere(), spread(3.5, 5)), colour, delay, life: spread(0.45, 0.75), size: 0.14, weight: 3, drag: 4, twinkle: 0.2, solid: STAR_SOLID }, 2, 0.025));
  }
  // What is left: glitter winking as it sinks, through smoke lit by it.
  for (let i = 0; i < 110; i++) {
    const way = times(somewhere(), spread(0.4, 2.5));
    out.push({ at: off(at, way, 1), v: { x: way.x * 0.3, y: spread(0, 0.8), z: way.z * 0.3 }, colour: Math.random() < 0.4 ? GOLD : pick(ALL), delay: spread(0.35, 1), life: spread(1.2, 2.8), size: 0.1, weight: 1.6, drag: 2, twinkle: 1, solid: STAR_SOLID });
  }
  for (let i = 0; i < 22; i++) {
    const way = somewhere();
    out.push({ at: off(at, way, 0.3), v: { x: way.x * 3, y: way.y * 2 + 0.8, z: way.z * 3 }, colour: new THREE.Color(0xb8b0ac).lerp(new THREE.Color(i % 2 ? flower : ring), 0.3).getHex(), delay: spread(0, 0.12), life: spread(1.3, 2.4), size: spread(1, 1.8), weight: -0.35, drag: 2.4, solid: 1 });
  }
  return out;
}

/** A scrap of a rocket's wrapping, tumbling down until it lies on the floor. */
interface Paper {
  readonly at: THREE.Vector3;
  readonly v: THREE.Vector3;
  readonly axis: THREE.Vector3;
  readonly turn: THREE.Quaternion;
  readonly spin: number;
  readonly size: number;
  /** The height it comes to lie at (none: over a drop, it falls on). */
  readonly floor: number | null;
  readonly colour: THREE.Color;
  age: number;
}

const FLAT = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
const NO_ROOM = 1e9;

export class FireworkEffects {
  private readonly data = new THREE.InterleavedBuffer(new Float32Array(CAPACITY * STRIDE), STRIDE);
  private readonly material: THREE.ShaderMaterial;
  private readonly papers: Paper[] = [];
  private readonly scraps: THREE.InstancedMesh;
  private readonly root = new THREE.Group();
  private next = 0;
  private clock = 0;
  private owedFuse = 0;
  /** What its papers come to lie on (none: they fall until they are gone). The Renderer keeps it to the Arena drawn. */
  arena: ArenaGeometry | null = null;
  /** Told of each shell and muzzle that throws light (none: they light nothing). */
  onFlash: ((flash: Flash) => void) | null = null;

  constructor(scene: THREE.Scene) {
    this.data.setUsage(THREE.DynamicDrawUsage);
    const g = new THREE.BufferGeometry();
    for (const [name, size, at] of [['position', 3, 0], ['launch', 3, 3], ['tint', 3, 6], ['span', 4, 9], ['way', 3, 13]] as const) g.setAttribute(name, new THREE.InterleavedBufferAttribute(this.data, size, at));
    this.material = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uHeight: { value: 240 } },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    const points = new THREE.Points(g, this.material);
    points.frustumCulled = false;
    const size = new THREE.Vector2();
    points.onBeforeRender = (gl) => {
      this.material.uniforms.uHeight!.value = gl.getRenderTarget()?.height ?? gl.getDrawingBufferSize(size).y;
      this.material.uniformsNeedUpdate = true;
    };
    this.scraps = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 0.7), new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), PAPER_MAX);
    this.scraps.setColorAt(0, new THREE.Color());
    this.scraps.count = 0;
    this.scraps.visible = false;
    this.scraps.frustumCulled = false;
    this.root.add(points, this.scraps);
    scene.add(this.root);
    this.clear();
  }

  /** How many scraps of paper are about. */
  get litter(): number {
    return this.papers.length;
  }

  /** A shell bursts at `at`. */
  blast(at: Vec3): void {
    this.onFlash?.({ at, colour: GOLD, power: 34, life: 0.6 });
    for (const s of shellSparks(at)) this.light(s);
    for (let i = 0; i < PAPERS_EACH; i++) {
      const way = somewhere();
      const from = off(at, way, 0.3);
      const v = new THREE.Vector3(way.x * spread(2, 7), Math.abs(way.y) * 5 + 1, way.z * spread(2, 7));
      // About where it will have drifted to.
      const ground = this.arena && (groundBelow(this.arena, from.x + v.x * 0.45, from.z + v.z * 0.45, from.y + 0.5) ?? groundBelow(this.arena, at.x, at.z, at.y + 0.5));
      if (this.papers.length >= PAPER_MAX) this.papers.shift();
      this.papers.push({ at: new THREE.Vector3(from.x, from.y, from.z), v, axis: somewhere(), turn: new THREE.Quaternion().random(), spin: spread(5, 13), size: spread(0.07, 0.13), floor: ground ? ground.y + spread(0.012, 0.03) : null, colour: new THREE.Color(pick(PAPERS)), age: 0 });
    }
  }

  /** A rocket leaves the muzzle at `at`, the way `dir` (unit): a tongue of sparks and a cloud of smoke. */
  muzzle(at: Vec3, dir: Vec3): void {
    this.onFlash?.({ at, colour: GOLD, power: 14, life: 0.2 });
    this.light({ at: off(at, dir, 0.1), v: times(dir, 0), colour: GOLD, life: 0.14, size: 1.7 });
    for (let i = 0; i < 60; i++) {
      const way = new THREE.Vector3(dir.x, dir.y, dir.z).addScaledVector(somewhere(), 0.45).normalize();
      this.light({ at, v: times(way, spread(2, 11)), colour: Math.random() < 0.6 ? GOLD : pick(ALL), life: spread(0.25, 0.6), size: 0.12, weight: 4, drag: 4, solid: STAR_SOLID });
    }
    for (let i = 0; i < 12; i++) this.light({ at: off(at, dir, spread(-0.5, 0.6)), v: off(times(dir, spread(-0.5, 2)), somewhere(), 0.6), colour: 0xcfc6bc, life: spread(0.6, 1.3), size: spread(0.4, 0.8), weight: -0.4, drag: 2.5, solid: 1 });
  }

  /** The fuse spits at `at` for `seconds` more. */
  fuse(at: Vec3, seconds: number): void {
    this.owedFuse += Math.min(0.1, Math.max(0, seconds)) * 90;
    for (; this.owedFuse >= 1; this.owedFuse--) this.light({ at, v: off({ x: 0, y: 0.7, z: 0 }, somewhere(), spread(0.5, 1.8)), colour: Math.random() < 0.75 ? GOLD : pick(ALL), life: spread(0.12, 0.35), size: 0.08, weight: 5, drag: 2, solid: STAR_SOLID });
  }

  /** A rocket flew from `from` to `to`: sparks of every colour left hanging and falling behind it. */
  trail(from: Vec3, to: Vec3): void {
    const d = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
    const length = Math.hypot(d.x, d.y, d.z);
    // (A jump in the loop is no flight.)
    if (length < 1e-4 || length > 3) return;
    const back = times(d, -1 / length);
    const n = Math.ceil(length * 30);
    for (let i = 0; i < n; i++) {
      const at = off(from, d, (i + Math.random()) / n);
      this.light({ at, v: off(times(back, spread(0.5, 3)), somewhere(), 0.7), colour: i % 2 === 0 ? pick(ALL) : GOLD, life: spread(0.3, i % 3 === 0 ? 1.1 : 0.6), size: i % 3 === 0 ? 0.15 : 0.1, weight: 2.2, drag: 2.5, twinkle: 0.5, solid: STAR_SOLID });
    }
    for (let i = 0; i < length * 2.5; i++) this.light({ at: off(from, d, Math.random()), v: off(times(back, 0.6), somewhere(), 0.25), colour: 0xc4bcb4, life: spread(0.6, 1.2), size: spread(0.25, 0.45), weight: -0.3, drag: 2, solid: 1 });
  }

  /** Move on by `seconds` of effect time. */
  update(seconds: number): void {
    const dt = Math.min(0.1, Math.max(0, seconds));
    this.clock += dt;
    this.material.uniforms.uTime!.value = this.clock;
    this.flutter(dt);
  }

  /** Nothing burns or lies about any more. */
  clear(): void {
    this.papers.length = 0;
    this.scraps.count = 0;
    this.owedFuse = 0;
    const a = this.data.array;
    for (let i = 0; i < CAPACITY; i++) a[i * STRIDE + 9] = -NO_ROOM;
    this.data.clearUpdateRanges();
    this.data.needsUpdate = true;
  }

  private light({ at, v, colour, delay = 0, life, size, weight = 0, drag = 0, twinkle = 0, solid = 0 }: Spark): void {
    const c = tint.setHex(colour);
    const start = this.next * STRIDE;
    this.next = (this.next + 1) % CAPACITY;
    this.data.array.set([at.x, at.y, at.z, v.x, v.y, v.z, c.r, c.g, c.b, this.clock + delay, life, size, weight, drag, twinkle, solid], start);
    this.data.addUpdateRange(start, STRIDE);
    this.data.needsUpdate = true;
  }

  /** The papers fall, swaying as they turn over, lie where they land, and are gone. */
  private flutter(dt: number): void {
    for (let i = this.papers.length - 1; i >= 0; i--) if ((this.papers[i]!.age += dt) >= PAPER_LIFE) this.papers.splice(i, 1);
    this.papers.forEach((p, i) => {
      const down = p.floor !== null && p.at.y <= p.floor;
      if (!down) {
        // Thrown hard, stopped by the air at once, then sinking.
        const keep = Math.exp(-3.2 * dt);
        p.v.set(p.v.x * keep, p.v.y * keep - 4 * dt, p.v.z * keep);
        p.at.addScaledVector(p.v, dt);
        p.at.x += Math.sin(p.age * 5 + p.spin) * 0.35 * dt;
        p.at.z += Math.cos(p.age * 4 + p.spin) * 0.35 * dt;
        p.turn.premultiply(quarter.setFromAxisAngle(p.axis, p.spin * dt));
        if (p.floor !== null && p.at.y <= p.floor) {
          p.at.y = p.floor;
          p.turn.setFromAxisAngle(UP, p.spin).multiply(FLAT);
        }
      }
      place.compose(p.at, p.turn, scale.setScalar(p.size * Math.min(1, (PAPER_LIFE - p.age) / PAPER_FADE)));
      this.scraps.setMatrixAt(i, place);
      this.scraps.setColorAt(i, p.colour);
    });
    if (this.papers.length === 0 && this.scraps.count === 0) return;
    this.scraps.count = this.papers.length;
    this.scraps.visible = this.papers.length > 0;
    this.scraps.instanceMatrix.needsUpdate = true;
    this.scraps.instanceColor!.needsUpdate = true;
  }
}

const tint = new THREE.Color();
const quarter = new THREE.Quaternion();
const place = new THREE.Matrix4();
const scale = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
