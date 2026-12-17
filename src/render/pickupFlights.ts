import * as THREE from 'three';
import type { TuningData } from '../tuning';
import type { Rarity } from '../tuning';
import type { Vec3 } from '../sim';
import { iconTexture, itemIcon } from '../play/icons';
import { RARITY_COLOUR } from './rarityColours';

/** A flight's timeline (s): the icon pops up and swells over POP, then swoops into its taker, arriving at FLY. The burst there lasts BURST. */
export const POP = 0.18;
export const FLY = 0.75;
export const BURST = 0.35;
/** How high (m) the icon jumps during the pop, and how high over the straight line the swoop arcs at its middle. */
const POP_RISE = 0.35;
const ARC = 0.6;
/** The icon's size (m): as it lies, at the top of its pop, and as it arrives. */
const ICON_SIZE = 0.5;
const POP_SCALE = 1.8;
const ARRIVE_SCALE = 0.45;
/** The swoop spins the icon this many turns. */
const SPIN = 1;
/** The ghosts trailing the swoop: how many, and how far (s) behind one another along the flight. */
export const TRAIL = 6;
const TRAIL_STEP = 0.035;
/** The arrival burst: the glow's size (m) at its widest, and the icon's flash growing to this share of its size. */
const BURST_SIZE = 1.6;
const FLASH_SCALE = 2.4;
/** The colour of a Common item's trail and glow (a Rarity's otherwise): warm gold. */
const COMMON_GLOW = 0xffe08a;
const ICON_PX = 128;

/** One item flying from where it lay into the Fighter that took it (render only). */
interface Flight {
  readonly key: string;
  readonly fighter: number;
  readonly from: THREE.Vector3;
  /** Where the taker was last seen (its chest): it is followed while it is drawn. */
  readonly to: THREE.Vector3;
  readonly phase: number;
  age: number;
  readonly icon: THREE.Sprite;
  readonly ghosts: readonly THREE.Sprite[];
  readonly glow: THREE.Sprite;
  readonly flash: THREE.Sprite;
}

const easeOut = (t: number): number => 1 - (1 - t) * (1 - t);
const easeIn = (t: number): number => t * t * t;
const clamp01 = (t: number): number => Math.min(1, Math.max(0, t));

/**
 * Where a flight's icon is `age` seconds in, and how large and turned (0..1 is a full turn): it pops up over `from` (its icon's place as it lay),
 * swelling, then swoops along an arc into `to` (the taker's chest), quickening and shrinking. Null once it has arrived (`age >= FLY`). Pure.
 */
export function flightAt(age: number, from: Vec3, to: Vec3): { readonly at: Vec3; readonly scale: number; readonly turn: number } | null {
  if (age >= FLY) return null;
  if (age < POP) {
    const t = easeOut(clamp01(age / POP));
    return { at: { x: from.x, y: from.y + POP_RISE * t, z: from.z }, scale: 1 + (POP_SCALE - 1) * t, turn: 0 };
  }
  const t = easeIn(clamp01((age - POP) / (FLY - POP)));
  const top = { x: from.x, y: from.y + POP_RISE, z: from.z };
  const mid = { x: (top.x + to.x) / 2, y: Math.max(top.y, to.y) + ARC, z: (top.z + to.z) / 2 };
  // A quadratic Bézier from the top of the pop, over `mid`, into the taker.
  const u = 1 - t;
  const at = {
    x: u * u * top.x + 2 * u * t * mid.x + t * t * to.x,
    y: u * u * top.y + 2 * u * t * mid.y + t * t * to.y,
    z: u * u * top.z + 2 * u * t * mid.z + t * t * to.z,
  };
  return { at, scale: POP_SCALE + (ARRIVE_SCALE - POP_SCALE) * t, turn: SPIN * t };
}

/** A soft round glow (white, fading to clear at its edge), for the trail and the arrival burst. */
function glowTexture(): THREE.DataTexture {
  const n = 32;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const r = Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2) / (n / 2);
      const a = Math.max(0, 1 - r) ** 2;
      data.set([255, 255, 255, Math.round(a * 255)], (y * n + x) * 4);
    }
  const texture = new THREE.DataTexture(data, n, n);
  texture.needsUpdate = true;
  return texture;
}

/**
 * The juice of a pickup being taken (docs/plans/delver.md, Stage 4): the item's icon leaps off the spot it lay on, swells and flashes, then swoops
 * along an arc into the chest of the Fighter that took it, spinning and shrinking, with a trail of ghosts in its Rarity's colour, and bursts in a
 * glow there. Every Player sees every take, so the party sees who took what. Render only: the game loop launches one per `ItemTaken` event, and
 * the flights follow the frames drawn. A take launched twice (a Rollback that predicted it again) flies once.
 */
export class PickupFlights {
  readonly root = new THREE.Group();
  private readonly flights: Flight[] = [];
  /** The takes already flown, so a re-predicted one does not fly twice; forgotten with the Floor (`clear`). */
  private readonly flown = new Set<string>();
  private readonly glowMap = glowTexture();

  constructor(private readonly tuning: TuningData) {}

  /** Item `name` (its icon), taken from pickup `id` lying with its icon at `from` by Fighter `fighter` (its chest at `to`, as last drawn). */
  launch(id: number, name: string, rarity: Rarity, from: Vec3, fighter: number, to: Vec3): void {
    const key = `${id}|${name}|${from.x.toFixed(2)}|${from.z.toFixed(2)}`;
    if (this.flown.has(key)) return;
    this.flown.add(key);
    const map = iconTexture(itemIcon(this.tuning, name), ICON_PX);
    const colour = RARITY_COLOUR[rarity] ?? COMMON_GLOW;
    const sprite = (material: THREE.SpriteMaterial, order: number): THREE.Sprite => {
      const s = new THREE.Sprite(material);
      s.renderOrder = order;
      s.visible = false;
      this.root.add(s);
      return s;
    };
    // On top of the world (no depth test), so the item is never lost behind its taker or a wall on its way.
    const icon = sprite(new THREE.SpriteMaterial({ map, transparent: true, depthTest: false, depthWrite: false }), 6);
    const ghosts = Array.from({ length: TRAIL }, () => sprite(new THREE.SpriteMaterial({ map: this.glowMap, color: colour, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), 4));
    const glow = sprite(new THREE.SpriteMaterial({ map: this.glowMap, color: colour, transparent: true, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false }), 5);
    const flash = sprite(new THREE.SpriteMaterial({ map, transparent: true, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false }), 7);
    this.flights.push({ key, fighter, from: new THREE.Vector3(from.x, from.y, from.z), to: new THREE.Vector3(to.x, to.y, to.z), phase: (id * 0.37) % 1, age: 0, icon, ghosts, glow, flash });
  }

  /** How many items are flying (or bursting) now. */
  get active(): number {
    return this.flights.length;
  }

  /** Move every flight on `seconds`, each one homing on its taker's chest where `chestOf` gives it (undefined: where it was last seen). */
  update(seconds: number, chestOf: (fighter: number) => Vec3 | undefined): void {
    for (let k = this.flights.length - 1; k >= 0; k--) {
      const f = this.flights[k]!;
      f.age += seconds;
      const chest = chestOf(f.fighter);
      if (chest) f.to.set(chest.x, chest.y, chest.z);
      const now = flightAt(f.age, f.from, f.to);
      if (now) {
        f.icon.visible = true;
        f.icon.position.set(now.at.x, now.at.y, now.at.z);
        f.icon.scale.setScalar(ICON_SIZE * now.scale);
        f.icon.material.rotation = now.turn * 2 * Math.PI * (f.phase < 0.5 ? 1 : -1);
        // The pop's flash: the icon washes white as it leaps, and fades as it swoops.
        f.flash.visible = f.age < POP * 2;
        f.flash.position.copy(f.icon.position);
        f.flash.scale.setScalar(ICON_SIZE * now.scale * 1.15);
        f.flash.material.rotation = f.icon.material.rotation;
        f.flash.material.opacity = 1 - clamp01(f.age / (POP * 2));
      } else {
        f.icon.visible = false;
        f.flash.visible = false;
      }
      // The trail: glows at where the icon was a little earlier, smaller and fainter the further back, only while it swoops.
      f.ghosts.forEach((g, i) => {
        const back = f.age - (i + 1) * TRAIL_STEP;
        const was = back > POP ? flightAt(back, f.from, f.to) : null;
        g.visible = was !== null;
        if (!was) return;
        const fade = 1 - (i + 1) / (TRAIL + 1);
        g.position.set(was.at.x, was.at.y, was.at.z);
        g.scale.setScalar(ICON_SIZE * was.scale * 0.9 * fade);
        g.material.opacity = 0.75 * fade;
      });
      // The arrival: a glow of its colour blooms at the taker's chest and the icon flashes out, growing as it fades.
      const after = f.age - FLY;
      const burst = after >= 0 && after < BURST ? after / BURST : -1;
      f.glow.visible = burst >= 0;
      if (burst >= 0) {
        f.glow.position.copy(f.to);
        f.glow.scale.setScalar(BURST_SIZE * easeOut(burst) + 0.2);
        f.glow.material.opacity = 1 - burst;
        f.flash.visible = true;
        f.flash.position.copy(f.to);
        f.flash.material.rotation = 0;
        f.flash.scale.setScalar(ICON_SIZE * (ARRIVE_SCALE + (FLASH_SCALE - ARRIVE_SCALE) * easeOut(burst)));
        f.flash.material.opacity = (1 - burst) * 0.9;
      }
      if (after >= BURST) this.end(k);
    }
  }

  /** Stop every flight and forget what has flown (a new Floor reuses the pickup ids). */
  clear(): void {
    while (this.flights.length > 0) this.end(this.flights.length - 1);
    this.flown.clear();
  }

  private end(k: number): void {
    const f = this.flights[k]!;
    for (const s of [f.icon, f.glow, f.flash, ...f.ghosts]) {
      this.root.remove(s);
      s.material.dispose();
    }
    this.flights.splice(k, 1);
  }

  /** Free what the flights made (the icon textures are `iconTexture`'s cache). */
  dispose(): void {
    this.clear();
    this.glowMap.dispose();
  }
}
