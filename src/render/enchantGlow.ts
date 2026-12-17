/**
 * How an enchanted Weapon looks in a Fighter's hand (docs/plans/delver.md, "Enchanting Weapons"): on top of its Rarity tint, a violet glow in its steel and
 * motes of light drifting round the blade, both growing with how many enchantments it holds. Render only, read from the simulated inventory, so every peer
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
const MOTE_SIZE = 0.09;
const MOTE_SIZE_STEP = 0.03;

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

/** A soft round dot, white in the middle, for the motes (made once). */
let dot: THREE.Texture | null = null;
function moteTexture(): THREE.Texture {
  if (dot) return dot;
  const size = 32;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2);
      // A bright core and a soft edge.
      const a = d < 0.35 ? 1 : Math.max(0, (1 - d) / 0.65) ** 1.5;
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = Math.round(a * 255);
    }
  dot = new THREE.DataTexture(data, size, size);
  dot.needsUpdate = true;
  return dot;
}

/** How long (s) a mote lives once shed from the blade, how many each enchantment sheds a second, and how fast (m/s) they rise and scatter. */
const MOTE_LIFE = 0.9;
const MOTES_SHED_PER_ENCHANT = 22;
const MOTE_RISE = 0.12;
const MOTE_SCATTER = 0.08;
/** The most motes alive at once. */
const MOTE_CAPACITY = Math.ceil(MAX_DRAWN_ENCHANTS * MOTES_SHED_PER_ENCHANT * MOTE_LIFE) + 8;

/**
 * The motes round one Fighter's blade: hidden while it holds no enchantment. They are shed from the blade and then stay in WORLD space, drifting up and
 * fading, so a swing leaves them streaming behind it instead of riding with the weapon. Its `points` may hang off the Fighter's root (for its visibility) but
 * take no transform from it: their positions are world positions.
 */
export class EnchantMotes {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  private readonly positions = new Float32Array(MOTE_CAPACITY * 3);
  private readonly colours = new Float32Array(MOTE_CAPACITY * 3);
  private readonly velocity = new Float32Array(MOTE_CAPACITY * 3);
  private readonly born = new Float32Array(MOTE_CAPACITY).fill(-1e9);
  private readonly at = new THREE.Vector3();
  private readonly base = new THREE.Color(MOTE_COLOUR);
  private next = 0;
  private last = -1;
  private owe = 0;
  private serial = 0;

  constructor() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('color', new THREE.BufferAttribute(this.colours, 3).setUsage(THREE.DynamicDrawUsage));
    const material = new THREE.PointsMaterial({
      size: MOTE_SIZE,
      sizeAttenuation: true,
      map: moteTexture(),
      vertexColors: true,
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
      this.velocity[i * 3] = Math.cos(a) * MOTE_SCATTER;
      this.velocity[i * 3 + 1] = MOTE_RISE * (0.6 + 0.4 * Math.sin(a * 3.1));
      this.velocity[i * 3 + 2] = Math.sin(a) * MOTE_SCATTER;
      this.born[i] = seconds;
    }
    if (c === 0) this.owe = 0;
    let live = false;
    const pulse = 0.7 + 0.1 * c * (0.75 + 0.25 * Math.sin(seconds * (2 + c)));
    for (let i = 0; i < MOTE_CAPACITY; i++) {
      const age = seconds - this.born[i]!;
      const fade = age < MOTE_LIFE && age >= 0 ? (1 - age / MOTE_LIFE) ** 1.3 * Math.min(1, pulse) : 0;
      this.positions[i * 3] = this.positions[i * 3]! + this.velocity[i * 3]! * dt;
      this.positions[i * 3 + 1] = this.positions[i * 3 + 1]! + this.velocity[i * 3 + 1]! * dt;
      this.positions[i * 3 + 2] = this.positions[i * 3 + 2]! + this.velocity[i * 3 + 2]! * dt;
      this.colours[i * 3] = this.base.r * fade;
      this.colours[i * 3 + 1] = this.base.g * fade;
      this.colours[i * 3 + 2] = this.base.b * fade;
      if (fade > 0) live = true;
    }
    this.points.visible = live;
    if (!live) return;
    const geometry = this.points.geometry;
    geometry.getAttribute('position').needsUpdate = true;
    geometry.getAttribute('color').needsUpdate = true;
    this.points.material.size = MOTE_SIZE + MOTE_SIZE_STEP * (Math.max(1, c) - 1);
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}

const ZERO: Vec3 = { x: 0, y: 0, z: 0 };
