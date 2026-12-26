/**
 * The Weapons' low-poly models: one each, hardcoded in metres at the standard Size, in the Weapon's own frame: the sword hand at the origin,
 * +y toward the tip, +z the edge. What the Simulation plays by is kept to the letter (the tip at the Weapon's `length`, the pommel or butt at
 * its `gripLength`: `weaponModels.test.ts`), and blades are no wider than their Blade Sweep has long looked; the rest is only looks.
 *
 * The game draws 240 lines, so a sword across a Hall is two pixels wide: each is told by its outline (its guard, where its blade is broadest,
 * its head) and by pale steel against dark fittings, never by detail. A Weapon is at most three meshes, by what lights it:
 *
 * - `steel`: the striking metal, in the view's own steel, which takes the Grade's tint, the enchantments' engraving (its uv: across the blade,
 *   hilt to tip) and glint, and a Special's light;
 * - `wood`: a shaft (the Quarterstaff's takes its Grade's tint);
 * - `fittings`: everything else, each face with its own colour. Neutral, so nothing on them is taken for a Team's or a Grade's colour.
 */
import * as THREE from 'three';
import type { WeaponTuning } from '../tuning';
import { bar, blade, merged, plain, turned, wheel, type BladeStation } from './lowPoly';

/** The fittings' few colours. */
export const IRON = 0x6c717c;
export const LEATHER = 0x4a3020;
export const BRONZE = 0x8a6c42;
export const WOOD = 0x7a5230;
const STEEL = 0xffffff;

export interface WeaponModel {
  readonly steel?: THREE.BufferGeometry;
  readonly wood?: THREE.BufferGeometry;
  readonly fittings?: THREE.BufferGeometry;
  /** Hand to tip, as modelled: a Fighter of another Size draws it longer or shorter by its own Weapon's length over this. */
  readonly length: number;
  /** Whether it grows across with its length too (a hammer's head), or keeps its widths (a blade, so a small Fighter's still shows). */
  readonly bulky?: true;
  /** The mesh that strikes, which blood lies on, and where along it (m from the hand). */
  readonly strikes: { readonly on: 'steel' | 'wood'; readonly from: number; readonly to: number };
  /** Half its thickness (m) at the butt and at the far end: what it rests on lying on its flat (`lostWeapon.ts`). */
  readonly rest: { readonly back: number; readonly front: number };
}

/** The Arming Sword: a plain knightly cross: a long fuller, a straight guard with flared ends, a wheel pommel. */
function armingSword(): WeaponModel {
  return {
    steel: merged(
      blade([[0.07, -0.0225, 0.0225, 0.015, 1], [0.56, -0.0215, 0.0215, 0.015, 1], [0.64, -0.021, 0.021, 0.015], [0.8, -0.0185, 0.0185, 0.013], [0.9, 0, 0, 0]], 'double'),
      wheel(-0.12, [[-0.015, 0.019], [-0.008, 0.031], [0.008, 0.031], [0.015, 0.019]], 8, STEEL),
    ),
    fittings: merged(
      bar([[-0.09, 0.07, 0.012, 0.015], [-0.055, 0.07, 0.01, 0.009], [0.055, 0.07, 0.01, 0.009], [0.09, 0.07, 0.012, 0.015]], IRON),
      turned([[-0.095, 0.013], [-0.02, 0.018], [0.064, 0.015]], 6, LEATHER),
    ),
    length: 0.9,
    strikes: { on: 'steel', from: 0.08, to: 0.9 },
    rest: { back: 0.015, front: 0.007 },
  };
}

/** The Longsword: a stiff taper to a long point, two small lugs over the ricasso, arms that rake up to the blade, and a long two-handed grip. */
function longsword(): WeaponModel {
  const arm = (side: number) => bar([[0, 0.072, 0.012, 0.014], [side * 0.05, 0.082, 0.01, 0.01], [side * 0.095, 0.108, 0.011, 0.014]], IRON);
  return {
    steel: merged(
      blade([[0.07, -0.0155, 0.0155, 0.015], [0.19, -0.0155, 0.0155, 0.015], [0.2, -0.0225, 0.0225, 0.015], [0.82, -0.019, 0.019, 0.014], [1, 0, 0, 0]], 'double'),
      // The lugs.
      bar([[-0.045, 0.205, 0.001, 0.002], [-0.012, 0.18, 0.005, 0.014], [0.012, 0.18, 0.005, 0.014], [0.045, 0.205, 0.001, 0.002]], STEEL),
      turned([[-0.31, 0.012], [-0.3, 0.026], [-0.255, 0.014]], 6, STEEL),
    ),
    fittings: merged(
      arm(1),
      arm(-1),
      turned([[-0.255, 0.013], [-0.11, 0.0165]], 6, LEATHER),
      turned([[-0.112, 0.0205], [-0.094, 0.0205]], 6, IRON),
      turned([[-0.096, 0.0165], [0.066, 0.0155]], 6, LEATHER),
    ),
    length: 1,
    strikes: { on: 'steel', from: 0.2, to: 1 },
    rest: { back: 0.024, front: 0.007 },
  };
}

/** The sword of the Sword and Shield: short and leaf-shaped, narrow at the waist and broadest past its middle, with hardly any guard. */
function shortSword(): WeaponModel {
  return {
    steel: merged(
      blade([[0.06, -0.021, 0.021, 0.016], [0.2, -0.0165, 0.0165, 0.016], [0.54, -0.0225, 0.0225, 0.015], [0.67, -0.02, 0.02, 0.014], [0.8, 0, 0, 0]], 'double'),
      turned([[-0.148, 0.013], [-0.125, 0.029], [-0.098, 0.014]], 6, STEEL),
    ),
    fittings: merged(
      bar([[-0.048, 0.052, 0.012, 0.008], [-0.024, 0.06, 0.016, 0.017], [0.024, 0.06, 0.016, 0.017], [0.048, 0.052, 0.012, 0.008]], BRONZE),
      turned([[-0.1, 0.014], [-0.02, 0.0185], [0.05, 0.0145]], 6, LEATHER),
    ),
    length: 0.8,
    strikes: { on: 'steel', from: 0.08, to: 0.8 },
    rest: { back: 0.026, front: 0.007 },
  };
}

/** A curved blade's stations: `rows` of [share of the way from `from` to `to`, back and front of the blade's own middle line, thickness], the line swept `curve` back (-z) by the tip. */
const swept = (from: number, to: number, curve: number, rows: readonly (readonly [number, number, number, number])[]): BladeStation[] =>
  rows.map(([t, back, front, thick]) => [from + (to - from) * t, back - curve * t * t, front - curve * t * t, thick]);

/** A scimitar (each of the Twin Swords): swept back from its edge, broadening to a clipped point; an S of a guard and a hooked pommel. */
function scimitar(): WeaponModel {
  return {
    steel: blade(
      swept(0.07, 0.9, 0.08, [[0, -0.018, 0.018, 0.015], [0.25, -0.0185, 0.0185, 0.015], [0.5, -0.0205, 0.0205, 0.015], [0.72, -0.0225, 0.0225, 0.015], [0.8, -0.0145, 0.0225, 0.014], [0.92, -0.008, 0.015, 0.012], [1, 0, 0, 0]]),
      'single',
    ),
    fittings: merged(
      bar([[-0.072, 0.1, 0.009, 0.007], [-0.045, 0.078, 0.011, 0.01], [0, 0.07, 0.014, 0.014], [0.045, 0.062, 0.011, 0.01], [0.072, 0.04, 0.009, 0.007]], BRONZE),
      turned([[-0.095, 0.0145], [-0.02, 0.0175], [0.062, 0.0145]], 6, LEATHER),
      turned([[-0.142, 0.01, 0.034], [-0.128, 0.019, 0.016], [-0.092, 0.016]], 6, BRONZE),
    ),
    length: 0.9,
    strikes: { on: 'steel', from: 0.08, to: 0.9 },
    rest: { back: 0.017, front: 0.007 },
  };
}

/** The Dagger: a short, broad, curved blade on a dark waisted hilt whose end is as wide as its guard. */
function dagger(): WeaponModel {
  return {
    steel: blade(swept(0.04, 0.45, 0.035, [[0, -0.021, 0.021, 0.015], [0.35, -0.02, 0.02, 0.015], [0.72, -0.015, 0.015, 0.014], [1, 0, 0, 0]]), 'double'),
    fittings: merged(
      bar([[-0.045, 0.04, 0.01, 0.007], [-0.018, 0.036, 0.016, 0.014], [0.018, 0.036, 0.016, 0.014], [0.045, 0.04, 0.01, 0.007]], IRON),
      turned([[-0.09, 0.016], [-0.035, 0.0135], [0.03, 0.017]], 6, LEATHER),
      bar([[-0.036, -0.112, 0.01, 0.008], [-0.016, -0.1, 0.016, 0.014], [0.016, -0.1, 0.016, 0.014], [0.036, -0.112, 0.01, 0.008]], IRON),
    ),
    length: 0.45,
    strikes: { on: 'steel', from: 0.05, to: 0.45 },
    rest: { back: 0.016, front: 0.007 },
  };
}

/** The Halberd: a crescent axe blade, a beak drooping behind it and a broad spike over both, on a long shaft. */
function halberd(): WeaponModel {
  return {
    steel: merged(
      blade([[1.145, 0.128, 0.14, 0.004], [1.185, 0.062, 0.161, 0.012], [1.215, 0.012, 0.169, 0.016], [1.255, 0.012, 0.171, 0.016], [1.29, 0.012, 0.169, 0.016], [1.32, 0.062, 0.161, 0.012], [1.36, 0.128, 0.14, 0.004]], 'axe'),
      bar([[-0.122, 1.205, 0.001, 0.001], [-0.075, 1.24, 0.006, 0.014], [-0.012, 1.255, 0.009, 0.034]], STEEL),
      blade([[1.32, -0.014, 0.014, 0.028], [1.36, -0.026, 0.026, 0.032], [1.5, 0, 0, 0]], 'double'),
    ),
    wood: turned([[-0.78, 0.018], [1.2, 0.018]], 6, WOOD),
    fittings: merged(
      turned([[-0.8, 0.015], [-0.785, 0.022], [-0.73, 0.021]], 6, IRON),
      turned([[1.08, 0.02], [1.14, 0.023], [1.32, 0.022], [1.345, 0.015]], 6, IRON),
    ),
    length: 1.5,
    strikes: { on: 'steel', from: 1.145, to: 1.5 },
    rest: { back: 0.02, front: 0.02 },
  };
}

/** The Sledge Hammer: a square block of a face, a blunt peen behind it and an iron band between, over a thick shaft with a bound grip. */
function sledgeHammer(): WeaponModel {
  const y = 0.735;
  // Engraved and bloodied on each side of the band as a face of its own: the uv starts over under it.
  const across = [0, 0.08, 1, 0, 0.35, 0.92, 1];
  return {
    steel: bar([[-0.18, y, 0.024, 0.03], [-0.165, y, 0.032, 0.04], [-0.05, y, 0.052, 0.06], [0.06, y, 0.052, 0.06], [0.1, y, 0.07, 0.075], [0.165, y, 0.07, 0.075], [0.18, y, 0.052, 0.06]], STEEL, 0.3, across),
    wood: turned([[-0.77, 0.019], [-0.3, 0.021], [y, 0.021]], 6, WOOD),
    fittings: merged(
      bar([[-0.051, y, 0.057, 0.067], [0.061, y, 0.057, 0.067]], IRON, 0.3),
      turned([[0.57, 0.024], [0.6, 0.03], [0.68, 0.032]], 6, IRON),
      turned([[-0.51, 0.0235], [-0.31, 0.0245]], 6, LEATHER),
      turned([[-0.79, 0.018], [-0.775, 0.025], [-0.73, 0.023]], 6, IRON),
    ),
    length: 0.81,
    bulky: true,
    strikes: { on: 'steel', from: 0.66, to: 0.81 },
    rest: { back: 0.022, front: 0.0705 },
  };
}

/** The Flail's shaft, thickening to the iron its chain hangs from. (Its chain and ball move on their own: `flailBall`.) */
function flail(): WeaponModel {
  return {
    wood: turned([[-0.58, 0.018], [0.14, 0.022]], 6, WOOD),
    fittings: merged(
      turned([[0.1, 0.025], [0.17, 0.028], [0.195, 0.022], [0.212, 0.01]], 6, IRON),
      turned([[-0.09, 0.0235], [0.06, 0.0245]], 6, LEATHER),
      turned([[-0.6, 0.017], [-0.585, 0.024], [-0.54, 0.022]], 6, IRON),
    ),
    length: 1.29,
    strikes: { on: 'wood', from: 0, to: 0.2 },
    rest: { back: 0.02, front: 0.026 },
  };
}

/** The Quarterstaff: a plain pole, thickest in its middle, bound where the hands hold it and shod with iron at both ends. */
function quarterstaff(): WeaponModel {
  return {
    wood: turned([[-0.78, 0.019], [0.35, 0.0235], [1.48, 0.019]], 6, WOOD),
    fittings: merged(
      turned([[-0.8, 0.022], [-0.785, 0.027], [-0.71, 0.027], [-0.695, 0.022]], 6, IRON),
      turned([[1.395, 0.022], [1.41, 0.027], [1.485, 0.027], [1.5, 0.022]], 6, IRON),
      turned([[-0.53, 0.0235], [-0.37, 0.0245]], 6, LEATHER),
      turned([[-0.08, 0.0255], [0.08, 0.026]], 6, LEATHER),
    ),
    length: 1.5,
    strikes: { on: 'wood', from: -0.7, to: 1.4 },
    rest: { back: 0.027, front: 0.027 },
  };
}

const BUILD = { armingSword, longsword, shortSword, scimitar, dagger, halberd, sledgeHammer, flail, quarterstaff } as const;
type ModelName = keyof typeof BUILD;

/** Which model `w` is drawn as: by its look, a sword's by how it is carried. */
function modelName(w: Pick<WeaponTuning, 'look' | 'grip' | 'shield'>): ModelName {
  switch (w.look) {
    case 'polearm':
      return 'halberd';
    case 'hammer':
      return 'sledgeHammer';
    case 'staff':
      return 'quarterstaff';
    case 'sword':
      return w.shield ? 'shortSword' : w.grip === 'twoHanded' ? 'longsword' : 'armingSword';
    default:
      return w.look;
  }
}

/** Each model, built once and shared by every view (nobody frees them). */
const built = new Map<ModelName, WeaponModel>();

/** The model `w` is drawn as. */
export function weaponModel(w: Pick<WeaponTuning, 'look' | 'grip' | 'shield'>): WeaponModel {
  const name = modelName(w);
  let m = built.get(name);
  if (!m) built.set(name, (m = BUILD[name]()));
  return m;
}

/** How much longer, and how much broader, `w` (at its Fighter's Size) is drawn than its model is. */
export function modelScale(m: WeaponModel, w: Pick<WeaponTuning, 'length'>): { readonly along: number; readonly across: number } {
  const along = w.length / m.length;
  return { along, across: m.bulky ? along : 1 };
}

let ball: THREE.BufferGeometry | undefined;

/** The Flail's ball: twelve spikes standing on the corners of a twenty-sided lump, their tips 1 from its middle (scale it by half the Head). Its uv is flat across it, for the blood. */
export function flailBall(): THREE.BufferGeometry {
  if (ball) return ball;
  const lump = new THREE.IcosahedronGeometry(0.66, 0);
  const p = lump.getAttribute('position');
  const corners = new Map<string, THREE.Vector3>();
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(p, i).normalize();
    corners.set(`${v.x.toFixed(3)} ${v.y.toFixed(3)} ${v.z.toFixed(3)}`, v);
  }
  const up = new THREE.Vector3(0, 1, 0);
  const spikes = [...corners.values()].map((v) => plain(new THREE.ConeGeometry(0.17, 0.48, 4, 1, true).translate(0, 0.76, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, v)), STEEL));
  ball = merged(plain(lump, STEEL), ...spikes);
  const at = ball.getAttribute('position');
  const uv = ball.getAttribute('uv');
  for (let i = 0; i < at.count; i++) uv.setXY(i, 0.5 + at.getX(i) / 2, 0.5 + at.getY(i) / 2);
  return ball;
}

/** The radius (m) and thickness (m) the shield is modelled at, and its corners. */
const SHIELD_RADIUS = 0.3;
const SHIELD_THICK = 0.04;
const SHIELD_SIDES = 12;
/** The rim's tube (m): what a shield on the ground lies on. */
const RIM = 0.018;

export interface ShieldModel {
  /** Painted in the Fighter's colour: a low dome in quarters, light and a little darker. */
  readonly face: THREE.BufferGeometry;
  readonly fittings: THREE.BufferGeometry;
  readonly steel: THREE.BufferGeometry;
}

let shield: ShieldModel | undefined;

/** The round shield, facing +y with +z up: a painted dome in quarters, an iron rim and a steel boss, bare planks and a strap behind. */
export function shieldModel(): ShieldModel {
  if (shield) return shield;
  const r = SHIELD_RADIUS;
  const front = SHIELD_THICK / 2;
  // Its corners stand on the quarters' lines, so each quarter is three whole sides.
  const quarters = (x: number, _y: number, z: number): number => (x * z > 0 ? 0xffffff : 0xa8a8a8);
  shield = {
    face: turned([[-front * 0.7, r * 0.98], [front * 0.5, r * 0.98], [front * 1.3, r * 0.6], [front * 1.6, r * 0.2]], SHIELD_SIDES, quarters, 0),
    fittings: merged(
      plain(new THREE.TorusGeometry(r, RIM, 4, SHIELD_SIDES).rotateX(Math.PI / 2), IRON),
      turned([[-front, r * 0.97], [-front * 0.65, r * 0.97]], SHIELD_SIDES, WOOD, 0),
      bar([[-0.24, -front - 0.004, 0.022, 0.006], [0.24, -front - 0.004, 0.022, 0.006]], LEATHER),
    ),
    steel: turned([[front * 1.2, 0.08], [front * 2.1, 0.058], [front * 2.9, 0.012]], 8, STEEL),
  };
  return shield;
}

/** How much bigger a shield of `radius` and `thickness` is than its model: across, and front to back. */
export const shieldScale = (radius: number, thickness: number): readonly [number, number] => [radius / SHIELD_RADIUS, thickness / SHIELD_THICK];
