/**
 * How an enchanted Weapon looks in a Fighter's hand (docs/plans/delver.md, "Enchanting Weapons"): on top of its Rarity tint, a violet glow in its steel and
 * star-glints and embers of light shed from the blade, both growing with how many enchantments it holds. Render only, read from the simulated inventory, so every peer
 * sees it. Cheap: one `THREE.Points` draw per Fighter, its buffer written in place, nothing allocated a frame.
 */
import * as THREE from 'three';
import type { FighterState, Vec3 } from '../sim';

/** The enchantments' colour: a cold violet, apart from both Rarity colours. */
export const ENCHANT_COLOUR = 0xb070ff;

/** The motes' colour: ENCHANT_COLOUR lightened, so they read as light against a dark Floor. */
const MOTE_COLOUR = 0xd9b8ff;

/** How far each enchantment moves the steel's emissive toward ENCHANT_COLOUR (three: 0.75 of the way). */
const TINT_PER_ENCHANT = 0.25;

/** The most enchantments drawn apart (a Legendary's cap): more look as this many. */
export const MAX_DRAWN_ENCHANTS = 3;

/** Motes round the blade per enchantment. */
export const MOTES_PER_ENCHANT = 10;

/** A mote's size (m) at one enchantment, and how much bigger each further one makes them. */
const MOTE_SIZE = 0.26;
const MOTE_SIZE_STEP = 0.06;

/** How far (m) a mote drifts out from the blade's axis, and how many times a second it goes round. */
const ORBIT_RADIUS = 0.07;
const ORBIT_TURNS = 0.35;

/** How many enchantments `f`'s wielded Weapon holds (0 without an inventory: an enemy), at most MAX_DRAWN_ENCHANTS. */
export function wieldedEnchants(f: Pick<FighterState, 'inventory'>): number {
  const inv = f.inventory;
  return Math.min(MAX_DRAWN_ENCHANTS, inv?.weapons[inv.weapon]?.enchants?.length ?? 0);
}

/** `base` (0xRRGGBB) moved toward ENCHANT_COLOUR by TINT_PER_ENCHANT for each of `count` enchantments; `base` itself for none. */
export function enchantTint(base: number, count: number): number {
  const t = Math.min(MAX_DRAWN_ENCHANTS, Math.max(0, count)) * TINT_PER_ENCHANT;
  if (t === 0) return base;
  let out = 0;
  for (const shift of [16, 8, 0]) {
    const a = (base >> shift) & 255;
    const b = (ENCHANT_COLOUR >> shift) & 255;
    out |= Math.round(a + (b - a) * t) << shift;
  }
  return out;
}

/**
 * Where mote `k` of `n` is at `seconds` along a blade from `hilt` to `tip`, written into `out`: each slides from the hilt to the tip and starts again,
 * at its own phase, circling the blade's axis as it goes, so the motes stream up it. A pure function of its arguments, so it can be tested.
 */
export function motePlace(out: THREE.Vector3, k: number, n: number, seconds: number, hilt: Vec3, tip: Vec3): THREE.Vector3 {
  const phase = k / n;
  const along = (phase + seconds * 0.45 * (1 + (k % 3) * 0.2)) % 1;
  const turn = (phase * 7.3 + seconds * ORBIT_TURNS) * Math.PI * 2;
  const r = ORBIT_RADIUS * (0.6 + 0.4 * Math.sin(phase * 13.1 + seconds * 2));
  // Two axes across the blade: any line not along it, crossed.
  const ax = tip.x - hilt.x;
  const ay = tip.y - hilt.y;
  const az = tip.z - hilt.z;
  const len = Math.hypot(ax, ay, az) || 1;
  const ux = ax / len;
  const uy = ay / len;
  const uz = az / len;
  // u × (0, 1, 0), or u × (1, 0, 0) when the blade stands upright.
  let px = Math.abs(uy) < 0.9 ? -uz : 0;
  let py = Math.abs(uy) < 0.9 ? 0 : uz;
  let pz = Math.abs(uy) < 0.9 ? ux : -uy;
  const pl = Math.hypot(px, py, pz) || 1;
  px /= pl;
  py /= pl;
  pz /= pl;
  const qx = uy * pz - uz * py;
  const qy = uz * px - ux * pz;
  const qz = ux * py - uy * px;
  const c = Math.cos(turn) * r;
  const s = Math.sin(turn) * r;
  return out.set(hilt.x + ax * along + px * c + qx * s, hilt.y + ay * along + py * c + qy * s, hilt.z + az * along + pz * c + qz * s);
}

/**
 * The engraving on an enchanted blade, one pattern per enchantment (1 to MAX_DRAWN_ENCHANTS): how much of the violet shows, 0 to 1, at `u` across the
 * blade (0 to 1) and `v` along it, hilt to tip (0 to 1). Each level keeps the one before and adds to it: a fuller down the middle, then chevron runes up
 * it, then glowing edges and diamonds. The blade is stretched (a few cm wide, near a metre long), so the shapes are squashed in `v` to read square.
 */
export function enchantPattern(level: number, u: number, v: number): number {
  const x = Math.abs(u - 0.5) * 2; // 0 at the middle, 1 at an edge
  const spread = 0.045; // how far along the blade (v) one blade-width across (u) spans, for a 45 degree line
  let a = 0;
  if (level >= 1 && x < 0.14 && v > 0.06 && v < 0.94) a = 1;
  if (level >= 2 && x > 0.2 && x < 0.8 && v > 0.1 && v < 0.9) {
    // Chevrons pointing at the tip, every 0.1 along.
    const along = (v - x * spread * 2) % 0.1;
    if (along >= 0 && along < 0.011) a = 1;
  }
  if (level >= 3) {
    if (x > 0.86) a = 1;
    // Diamonds down the fuller.
    const d = Math.abs(((v * 4) % 1) - 0.5) / 4 / spread; // along-blade distance, in blade-widths
    if (x < 0.5 && x + d < 0.5 && v > 0.1 && v < 0.9) a = 1;
  }
  return a;
}

/** The three engraving textures (white steel, violet engraving), one per level, made once: `enchantTextures()[level - 1]`. */
let engravings: THREE.DataTexture[] | null = null;
export function enchantTextures(): readonly THREE.DataTexture[] {
  if (engravings) return engravings;
  const w = 32;
  const h = 256;
  const violet = new THREE.Color(ENCHANT_COLOUR);
  engravings = [];
  for (let level = 1; level <= MAX_DRAWN_ENCHANTS; level++) {
    const data = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        // A box face's v runs up from its bottom, so row 0 (the first written) is v = 0.
        const a = enchantPattern(level, (x + 0.5) / w, (y + 0.5) / h);
        const i = (y * w + x) * 4;
        data[i] = Math.round(255 * (1 + (violet.r - 1) * a));
        data[i + 1] = Math.round(255 * (1 + (violet.g - 1) * a));
        data[i + 2] = Math.round(255 * (1 + (violet.b - 1) * a));
        data[i + 3] = 255;
      }
    const t = new THREE.DataTexture(data, w, h);
    t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    engravings.push(t);
  }
  return engravings;
}

/**
 * How a mote is drawn: not a texture but a shape worked out per pixel. Most are four-pointed star glints (a hot core, a soft halo and two thin crossed
 * rays, plus shorter diagonal rays from two enchantments on), turned by their own spin; the rest (`aShape` 1) are small round embers. Additive, so
 * overlapping glints brighten, and faded by the fog like the rest of the Floor (rather than tinted toward its colour, which additive light would make glow).
 */
const moteVertexShader = /* glsl */ `
  attribute float aSize;
  attribute float aAngle;
  attribute float aShape;
  attribute vec3 color;
  uniform float uScale;
  varying vec3 vColour;
  varying float vAngle;
  varying float vShape;
  #include <fog_pars_vertex>
  void main() {
    vColour = color;
    vAngle = aAngle;
    vShape = aShape;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    gl_PointSize = aSize * uScale / max(0.05, -mvPosition.z);
    #include <fog_vertex>
  }
`;

const moteFragmentShader = /* glsl */ `
  uniform float uLevel;
  varying vec3 vColour;
  varying float vAngle;
  varying float vShape;
  #include <fog_pars_fragment>
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float c = cos(vAngle);
    float s = sin(vAngle);
    p = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
    float r2 = dot(p, p);
    float core = exp(-r2 * 40.0);
    float halo = exp(-r2 * 7.0) * 0.3;
    vec2 a = abs(p);
    // Two long thin rays, tapering to nothing at the sprite's edge.
    float rays = exp(-a.y * 30.0) * max(0.0, 1.0 - a.x) + exp(-a.x * 30.0) * max(0.0, 1.0 - a.y);
    // Two shorter, fainter diagonal ones, from two enchantments on.
    vec2 q = abs(vec2(p.x + p.y, p.x - p.y)) * 0.7071;
    float diagonal = (exp(-q.y * 40.0) * max(0.0, 1.0 - q.x * 1.8) + exp(-q.x * 40.0) * max(0.0, 1.0 - q.y * 1.8)) * 0.55 * step(1.5, uLevel);
    float star = core + halo + (rays * rays + diagonal) * 0.85;
    float ember = exp(-r2 * 9.0) + core;
    float alpha = clamp(mix(star, ember, vShape), 0.0, 1.0);
    #ifdef USE_FOG
      #ifdef FOG_EXP2
        alpha *= exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
      #else
        alpha *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
      #endif
    #endif
    if (alpha < 0.004) discard;
    // White-hot where the light is densest, its own colour toward the edges.
    gl_FragColor = vec4(mix(vColour, vec3(dot(vColour, vec3(0.333))) * 1.6, clamp(core * 0.8, 0.0, 1.0)), alpha);
    #include <colorspace_fragment>
  }
`;

/** How long (s) a mote lives once shed from the blade, how many each enchantment sheds a second, and how fast (m/s) they rise and scatter. */
const MOTE_LIFE = 1.1;
const MOTES_SHED_PER_ENCHANT = 8;
const MOTE_RISE = 0.12;
const MOTE_SCATTER = 0.08;
/** One mote in this many is a small round ember (rising a little faster) instead of a star glint. */
const EMBER_EVERY = 3;
/** The most motes alive at once. */
const MOTE_CAPACITY = Math.ceil(MAX_DRAWN_ENCHANTS * MOTES_SHED_PER_ENCHANT * MOTE_LIFE) + 8;

/** A mote's colour through its life: white-hot as it is shed, its own lilac, then the deep enchantment violet as it fades. */
const MOTE_HOT = new THREE.Color(0xfbf2ff);
const MOTE_DEEP = new THREE.Color(ENCHANT_COLOUR);

/**
 * The motes round one Fighter's blade: hidden while it holds no enchantment. They are shed from the blade and then stay in WORLD space, drifting up,
 * spinning, twinkling and fading, so a swing leaves them streaming behind it instead of riding with the weapon. Its `points` may hang off the Fighter's root
 * (for its visibility) but take no transform from it: their positions are world positions.
 */
export class EnchantMotes {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly positions = new Float32Array(MOTE_CAPACITY * 3);
  private readonly colours = new Float32Array(MOTE_CAPACITY * 3);
  private readonly sizes = new Float32Array(MOTE_CAPACITY);
  private readonly angles = new Float32Array(MOTE_CAPACITY);
  private readonly shapes = new Float32Array(MOTE_CAPACITY);
  private readonly velocity = new Float32Array(MOTE_CAPACITY * 3);
  /** Each mote's own variety: its size (a factor), its spin (rad/s) and where its twinkle starts. */
  private readonly scale = new Float32Array(MOTE_CAPACITY);
  private readonly spin = new Float32Array(MOTE_CAPACITY);
  private readonly twinkle = new Float32Array(MOTE_CAPACITY);
  private readonly born = new Float32Array(MOTE_CAPACITY).fill(-1e9);
  private readonly at = new THREE.Vector3();
  private readonly base = new THREE.Color(MOTE_COLOUR);
  private readonly tint = new THREE.Color();
  private readonly buffer = new THREE.Vector2();
  private next = 0;
  private last = -1;
  private owe = 0;
  private serial = 0;

  constructor() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('color', new THREE.BufferAttribute(this.colours, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aAngle', new THREE.BufferAttribute(this.angles, 1).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aShape', new THREE.BufferAttribute(this.shapes, 1).setUsage(THREE.DynamicDrawUsage));
    const material = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uScale: { value: 400 }, uLevel: { value: 1 } }]),
      vertexShader: moteVertexShader,
      fragmentShader: moteFragmentShader,
      fog: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geometry, material);
    this.points.visible = false;
    // Its box changes every frame, and its positions are already the world's: never culled, never moved with a parent.
    this.points.frustumCulled = false;
    this.points.matrixAutoUpdate = false;
    this.points.matrixWorldAutoUpdate = false;
    // Sized in world metres, like PointsMaterial's sizeAttenuation: half the drawing buffer's height in pixels per metre at one metre away.
    this.points.onBeforeRender = (renderer) => {
      material.uniforms.uScale!.value = renderer.getDrawingBufferSize(this.buffer).y * 0.5;
    };
  }

  /** How many motes are alive at `seconds`. */
  alive(seconds: number): number {
    let n = 0;
    for (let i = 0; i < MOTE_CAPACITY; i++) if (seconds - this.born[i]! < MOTE_LIFE) n++;
    return n;
  }

  /**
   * Shed `count` enchantments' motes from the blade `hilt` to `tip` (given in the world's frame, plus `origin` if they are drawn offset) at `seconds`,
   * and move the ones already shed. None sheds nothing: the ones left fade out.
   */
  update(count: number, hilt: Vec3, tip: Vec3, seconds: number, origin: Vec3 = ZERO): void {
    const c = Math.min(MAX_DRAWN_ENCHANTS, Math.max(0, count));
    const dt = this.last < 0 || seconds < this.last ? 0 : Math.min(0.1, seconds - this.last);
    this.last = seconds;
    this.owe += c * MOTES_SHED_PER_ENCHANT * dt;
    const n = c * MOTES_PER_ENCHANT;
    for (; this.owe >= 1; this.owe -= 1) {
      const i = this.next;
      this.next = (this.next + 1) % MOTE_CAPACITY;
      // A fresh place along the blade each time, so a sweep sheds a fan of them.
      const k = this.serial++ % Math.max(1, n);
      motePlace(this.at, k, Math.max(1, n), seconds, hilt, tip);
      this.positions[i * 3] = this.at.x + origin.x;
      this.positions[i * 3 + 1] = this.at.y + origin.y;
      this.positions[i * 3 + 2] = this.at.z + origin.z;
      const a = this.serial * 2.399963;
      const ember = this.serial % EMBER_EVERY === 0;
      this.shapes[i] = ember ? 1 : 0;
      this.scale[i] = (ember ? 0.4 : 1) * (0.75 + 0.5 * frac(Math.sin(a * 12.9898) * 43758.5453));
      this.spin[i] = (frac(a * 0.618) - 0.5) * 3;
      this.twinkle[i] = a * 5.3;
      this.angles[i] = a;
      this.velocity[i * 3] = Math.cos(a) * MOTE_SCATTER;
      this.velocity[i * 3 + 1] = MOTE_RISE * (ember ? 1.5 : 1) * (0.6 + 0.4 * Math.sin(a * 3.1));
      this.velocity[i * 3 + 2] = Math.sin(a) * MOTE_SCATTER;
      this.born[i] = seconds;
    }
    if (c === 0) this.owe = 0;
    let live = false;
    const size = MOTE_SIZE + MOTE_SIZE_STEP * (Math.max(1, c) - 1);
    for (let i = 0; i < MOTE_CAPACITY; i++) {
      const age = seconds - this.born[i]!;
      const t = age / MOTE_LIFE;
      const on = age < MOTE_LIFE && age >= 0;
      // Pops in, then fades; twinkling (stars more than embers) as it goes.
      const sparkle = 0.65 + 0.35 * Math.sin(this.twinkle[i]! + age * (9 + this.spin[i]! * 2));
      const fade = on ? Math.min(1, t * 10) * (1 - t) ** 1.2 * (this.shapes[i] ? 0.85 : sparkle) : 0;
      this.positions[i * 3] = this.positions[i * 3]! + this.velocity[i * 3]! * dt;
      this.positions[i * 3 + 1] = this.positions[i * 3 + 1]! + this.velocity[i * 3 + 1]! * dt;
      this.positions[i * 3 + 2] = this.positions[i * 3 + 2]! + this.velocity[i * 3 + 2]! * dt;
      this.angles[i] = this.angles[i]! + this.spin[i]! * dt;
      // Grows to full size as it pops in, then shrinks as it fades; flaring a little with its twinkle.
      this.sizes[i] = on ? size * this.scale[i]! * (0.5 + 0.5 * Math.min(1, t * 6)) * (1 - 0.5 * t) * (0.85 + 0.15 * sparkle) : 0;
      if (t < 0.35) this.tint.copy(MOTE_HOT).lerp(this.base, t / 0.35);
      else this.tint.copy(this.base).lerp(MOTE_DEEP, Math.min(1, (t - 0.35) / 0.65));
      this.colours[i * 3] = this.tint.r * fade;
      this.colours[i * 3 + 1] = this.tint.g * fade;
      this.colours[i * 3 + 2] = this.tint.b * fade;
      if (fade > 0) live = true;
    }
    this.points.visible = live;
    if (!live) return;
    const geometry = this.points.geometry;
    for (const name of MOTE_ATTRIBUTES) geometry.getAttribute(name).needsUpdate = true;
    if (c > 0) this.points.material.uniforms.uLevel!.value = c;
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}

/** The motes' attributes, all rewritten every frame. */
const MOTE_ATTRIBUTES = ['position', 'color', 'aSize', 'aAngle', 'aShape'] as const;

/** `x`'s fractional part, in [0, 1). */
function frac(x: number): number {
  return x - Math.floor(x);
}

const ZERO: Vec3 = { x: 0, y: 0, z: 0 };
