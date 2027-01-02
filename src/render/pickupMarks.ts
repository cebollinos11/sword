import * as THREE from 'three';
import type { TuningData } from '../tuning';
import { iconTexture, itemIcon } from '../play/icons';
import { gradeColour, gradeGlow } from './gradeColours';
import { CRATE_HEIGHT, ITEM_HEIGHT, PEDESTAL_HEIGHT, type PickupView } from './pickupView';

const PEDESTAL_COLOR = 0x8d8a84;
const BASE_COLOR = 0x6a645c;
/** The item icon's sprite: its size (m) and texture resolution (px). */
const ICON_SIZE = 0.5;
const ICON_PX = 128;
/** An item's small base when it lies on the bare ground (m), and how high its icon floats over what it stands on. */
const BASE_HEIGHT = 0.05;
const ICON_FLOAT = 0.35;
/** The icon bobs up and down this far (m) either side of where it floats, once every BOB_PERIOD seconds. */
const BOB = 0.06;
const BOB_PERIOD = 2.2;
/** Every SHINE_PERIOD seconds the icon shines: a bright additive copy of it flashes up and fades over SHINE_TIME seconds, a little larger (SHINE_SCALE). */
export const SHINE_PERIOD = 5;
const SHINE_TIME = 0.45;
const SHINE_SCALE = 1.25;
/** The glowing pickups' ring on the ground: its inner and outer radius (m), its lift over the ground (m, against z-fighting), its opacity. */
const RING_INNER = 0.3;
const RING_OUTER = 0.45;
const RING_LIFT = 0.02;
const RING_OPACITY = 0.8;
/** A Key's glow (docs/plans/keys.md): its ring's and light's colour, whatever its Grade, and the beam of light it stands in: its height (m), its radius at the foot and the top (m), its opacity, which pulses by BEAM_PULSE either way every BEAM_PERIOD seconds. */
export const KEY_COLOUR = 0xffd36a;
const BEAM_HEIGHT = 6;
const BEAM_FOOT = 0.18;
const BEAM_TOP = 0.32;
const BEAM_OPACITY = 0.32;
const BEAM_PULSE = 0.12;
const BEAM_PERIOD = 1.6;

/** The colour pickup `v` glows in: a Key's `KEY_COLOUR`, else its Grade's when not Grade 1; null when it does not glow. */
export const glowColour = (v: Pick<PickupView, 'glow' | 'key'>): number | null => (v.key ? KEY_COLOUR : v.glow === null ? null : gradeColour(v.glow));

/**
 * How big and bright pickup `v`'s glow is against a Grade 2's (`gradeGlow`: growing past Grade 3, capped): its ring's scale and its light's intensity
 * and reach. A Key glows as a Grade 2 does; 0 when it does not glow.
 */
export const glowStrength = (v: Pick<PickupView, 'glow' | 'key'>): number => (v.key ? 1 : v.glow === null ? 0 : gradeGlow(v.glow));

/** The fixed pool of lights the nearest glowing pickups share (never more or fewer in the scene: no shader recompiles), and each one's intensity and reach (m). */
export const GLOW_LIGHTS = 4;
const GLOW_INTENSITY = 6;
const GLOW_DISTANCE = 4;

/** One pickup's drawing: the parts it may be drawn with, shown as its view says. Pooled, so a pickup coming and going costs no allocation. */
interface Slot {
  readonly root: THREE.Group;
  readonly pedestal: THREE.Mesh;
  readonly base: THREE.Mesh;
  readonly sprite: THREE.Sprite;
  /** The icon's shine: an additive copy of it over the sprite, seen only while it flashes. */
  readonly shine: THREE.Sprite;
  /** The flat ring under a glowing pickup, in its own material (its colour is the Grade's). */
  readonly ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  /** A Key's beam of light, seen only on a Key. */
  readonly beam: THREE.Mesh;
}

/** The height (m) over its ground at which view `v`'s icon floats, before its bob: over its crate, pedestal or base. */
export function pickupIconHeight(v: Pick<PickupView, 'crate' | 'crateTop' | 'pedestal'>): number {
  const floor = v.crate ? (v.crateTop ?? CRATE_HEIGHT) : v.pedestal ? PEDESTAL_HEIGHT : 0;
  return floor + (v.pedestal ? 0 : BASE_HEIGHT) + ICON_FLOAT;
}

/** How bright (0..1) the shine is `t` seconds into its SHINE_PERIOD: a quick rise, then a fade; dark the rest of the period. */
export function shineAt(t: number): number {
  const s = (((t % SHINE_PERIOD) + SHINE_PERIOD) % SHINE_PERIOD) / SHINE_TIME;
  if (s >= 1) return 0;
  return s < 0.25 ? s / 0.25 : 1 - (s - 0.25) / 0.75;
}

/**
 * The pickups lying in a Run's Hall (docs/plans/dungeon.md, Stage 3): every item (a Weapon, a Relic, a Consumable or a Throwable) as
 * its icon on a sprite, over a small base on the bare ground, and a pedestal under each of a Treasure Hall's. The icon bobs gently
 * and shines every SHINE_PERIOD seconds, each pickup a little out of step with the others. A pickup of Grade 2 or more also glows: a
 * ring of its Grade colour on the ground, and the nearest `GLOW_LIGHTS` such pickups lit by a pooled `PointLight` each, both a little bigger and
 * brighter for a higher Grade, up to a cap (`glowStrength`). Render only;
 * the caller passes `pickupViews` and draws the shown ones, so a taken pickup is simply gone. The motion follows the frames drawn,
 * never the Simulation.
 *
 * `kit` is the seam for a Kit's pedestal (#62): a node it returns is cloned in place of the fallback cylinder. The marks dispose only
 * what they made (their pedestal, base and sprite materials); the icon textures are `iconTexture`'s cache.
 */
export class PickupMarks {
  readonly root = new THREE.Group();
  private readonly pedestalGeometry = new THREE.CylinderGeometry(0.28, 0.32, PEDESTAL_HEIGHT, 12);
  private readonly baseGeometry = new THREE.CylinderGeometry(0.2, 0.22, BASE_HEIGHT, 12);
  private readonly pedestalMaterial = new THREE.MeshLambertMaterial({ color: PEDESTAL_COLOR, flatShading: true });
  private readonly baseMaterial = new THREE.MeshLambertMaterial({ color: BASE_COLOR, flatShading: true });
  private readonly spriteMaterials: THREE.SpriteMaterial[] = [];
  private readonly ringGeometry = new THREE.RingGeometry(RING_INNER, RING_OUTER, 32).rotateX(-Math.PI / 2);
  private readonly beamGeometry = new THREE.CylinderGeometry(BEAM_TOP, BEAM_FOOT, BEAM_HEIGHT, 16, 1, true);
  private readonly beamMaterial = new THREE.MeshBasicMaterial({ color: KEY_COLOUR, transparent: true, opacity: BEAM_OPACITY, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
  private readonly lights = Array.from({ length: GLOW_LIGHTS }, () => new THREE.PointLight(0xffffff, 0, GLOW_DISTANCE));
  private readonly slots: Slot[] = [];
  private time = 0;

  constructor(
    private readonly tuning: TuningData,
    private readonly kit: { readonly pedestal?: () => THREE.Object3D | undefined } = {},
  ) {
    this.root.add(...this.lights);
  }

  /** Draw each shown view, `seconds` of wall time after the last call. */
  update(views: readonly PickupView[], seconds: number): void {
    this.time += seconds;
    const shown = views.filter((v) => v.shown);
    while (this.slots.length < shown.length) this.slots.push(this.makeSlot());
    this.slots.forEach((slot, i) => {
      const v = shown[i];
      slot.root.visible = v !== undefined;
      slot.ring.visible = false;
      slot.beam.visible = false;
      if (!v) return;
      const glow = glowColour(v);
      if (v.key) slot.beam.visible = true;
      if (glow !== null) {
        slot.ring.visible = true;
        slot.ring.material.color.setHex(glow);
        slot.ring.scale.setScalar(glowStrength(v));
      }
      slot.root.position.set(v.at.x, v.at.y, v.at.z);
      // A Delver Floor's pedestal is a crate prop of the map: the item stands on its top and no cylinder is drawn.
      const floor = v.crate ? (v.crateTop ?? CRATE_HEIGHT) : v.pedestal ? PEDESTAL_HEIGHT : 0;
      slot.pedestal.visible = v.pedestal && !v.crate;
      slot.base.visible = !v.pedestal;
      // A Weapon, a Relic, a Consumable or a Throwable (docs/plans/throwables.md, Stage 5), each by its icon.
      const icon = iconTexture(itemIcon(this.tuning, v.form.kind === 'weapon' ? v.form.weapon : v.form.relic), ICON_PX);
      slot.sprite.material.map = icon;
      slot.shine.material.map = icon;
      // Each pickup bobs and shines a little out of step with its neighbours (by its id), so a Hall's items never move as one.
      const phase = (v.id * 0.37) % 1;
      const y = pickupIconHeight(v) + BOB * Math.sin(((this.time / BOB_PERIOD + phase) * 2 * Math.PI));
      slot.sprite.position.y = y;
      slot.shine.position.y = y;
      const shine = shineAt(this.time + phase * SHINE_TIME * 2);
      slot.shine.visible = shine > 0;
      slot.shine.material.opacity = shine;
      slot.shine.scale.setScalar(ICON_SIZE * (1 + (SHINE_SCALE - 1) * shine));
      slot.ring.position.y = floor + RING_LIFT;
      slot.beam.position.y = floor + BEAM_HEIGHT / 2;
    });
    this.beamMaterial.opacity = BEAM_OPACITY + BEAM_PULSE * Math.sin((this.time / BEAM_PERIOD) * 2 * Math.PI);
    this.lightUp(shown);
  }

  /** Give the pool's lights to the nearest glowing pickups, in their Grade colours; the rest go dark. */
  private lightUp(shown: readonly PickupView[]): void {
    // A Key first, so it is always lit; then the nearest.
    const glowing = shown.filter((v) => glowColour(v) !== null).sort((a, b) => Number(b.key ?? false) - Number(a.key ?? false) || a.distance - b.distance);
    this.lights.forEach((light, i) => {
      const v = glowing[i];
      const colour = v ? glowColour(v) : null;
      light.intensity = colour === null || !v ? 0 : GLOW_INTENSITY * glowStrength(v);
      if (!v || colour === null) return;
      light.distance = GLOW_DISTANCE * glowStrength(v);
      light.color.setHex(colour);
      light.position.set(v.at.x, v.at.y + ITEM_HEIGHT, v.at.z);
    });
  }

  private makeSlot(): Slot {
    const root = new THREE.Group();
    const pedestalNode = this.kit.pedestal?.();
    const pedestal = pedestalNode ? (pedestalNode.clone() as unknown as THREE.Mesh) : new THREE.Mesh(this.pedestalGeometry, this.pedestalMaterial);
    pedestal.position.y = PEDESTAL_HEIGHT / 2;
    const base = new THREE.Mesh(this.baseGeometry, this.baseMaterial);
    base.position.y = BASE_HEIGHT / 2;
    // The icon's clear pixels are dropped (no depth written there) and it is drawn after the blood stains and blob shadows
    // (renderOrder 1): either way its see-through square would hide the stains on the floor behind it.
    const material = new THREE.SpriteMaterial({ transparent: true, alphaTest: 0.1 });
    this.spriteMaterials.push(material);
    const sprite = new THREE.Sprite(material);
    sprite.scale.setScalar(ICON_SIZE);
    sprite.renderOrder = 2;
    const ring = new THREE.Mesh(this.ringGeometry, new THREE.MeshBasicMaterial({ transparent: true, opacity: RING_OPACITY, blending: THREE.AdditiveBlending, depthWrite: false }));
    // The shine: the icon again, added over it so its colours wash towards white while it flashes.
    const shineMaterial = new THREE.SpriteMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 });
    this.spriteMaterials.push(shineMaterial);
    const shine = new THREE.Sprite(shineMaterial);
    shine.scale.setScalar(ICON_SIZE);
    shine.renderOrder = 3;
    shine.visible = false;
    const beam = new THREE.Mesh(this.beamGeometry, this.beamMaterial);
    beam.renderOrder = 3;
    beam.visible = false;
    root.add(pedestal, base, sprite, ring, shine, beam);
    this.root.add(root);
    return { root, pedestal, base, sprite, shine, ring, beam };
  }

  /** Free what the marks made. */
  dispose(): void {
    this.pedestalGeometry.dispose();
    this.baseGeometry.dispose();
    this.pedestalMaterial.dispose();
    this.baseMaterial.dispose();
    this.ringGeometry.dispose();
    this.beamGeometry.dispose();
    this.beamMaterial.dispose();
    for (const slot of this.slots) slot.ring.material.dispose();
    for (const light of this.lights) light.dispose();
    for (const m of this.spriteMaterials) m.dispose();
  }
}
