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

/** The motes round one Fighter's blade: hidden while it holds no enchantment. Add `points` beside the Weapon's meshes (the same frame). */
export class EnchantMotes {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  private readonly positions: Float32Array;
  private readonly at = new THREE.Vector3();

  constructor() {
    this.positions = new Float32Array(MAX_DRAWN_ENCHANTS * MOTES_PER_ENCHANT * 3);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setDrawRange(0, 0);
    const material = new THREE.PointsMaterial({
      color: MOTE_COLOUR,
      size: MOTE_SIZE,
      sizeAttenuation: true,
      map: moteTexture(),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geometry, material);
    this.points.visible = false;
    // Its box changes every frame with the blade: never culled.
    this.points.frustumCulled = false;
  }

  /** Draw `count` enchantments' motes along the blade from `hilt` to `tip` at `seconds`; none hides them. */
  update(count: number, hilt: Vec3, tip: Vec3, seconds: number): void {
    const n = Math.min(MAX_DRAWN_ENCHANTS, Math.max(0, count)) * MOTES_PER_ENCHANT;
    this.points.visible = n > 0 && this.points.parent?.visible !== false;
    if (n === 0) return;
    for (let k = 0; k < n; k++) {
      motePlace(this.at, k, n, seconds, hilt, tip);
      this.positions[k * 3] = this.at.x;
      this.positions[k * 3 + 1] = this.at.y;
      this.positions[k * 3 + 2] = this.at.z;
    }
    const geometry = this.points.geometry;
    geometry.setDrawRange(0, n);
    geometry.getAttribute('position').needsUpdate = true;
    const material = this.points.material;
    material.size = MOTE_SIZE + MOTE_SIZE_STEP * (Math.min(count, MAX_DRAWN_ENCHANTS) - 1);
    // A slow pulse, quicker and brighter with more enchantments.
    material.opacity = 0.7 + 0.1 * Math.min(count, MAX_DRAWN_ENCHANTS) * (0.75 + 0.25 * Math.sin(seconds * (2 + count)));
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}
