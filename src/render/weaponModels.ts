/**
 * The Weapons' low-poly models: one each, hardcoded in metres at the standard Size, in the Weapon's own frame: the sword hand at the origin,
 * +y toward the tip, +z the edge. What the Simulation plays by is kept to the letter (the tip at the Weapon's `length`, the pommel or butt at
 * its `gripLength`: `weaponModels.test.ts`), so its reach is what it looks. Across, they are drawn a good deal heavier than
 * life, blades some 8 cm wide and shafts as thick as a wrist, so they read from afar: that is only looks (a blade Hits along its middle line).
 *
 * The game draws 240 lines, so a sword across a Hall is three or four pixels wide: each is told by its outline (its guard, where its blade is broadest,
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

/** The Arming Sword: a plain knightly cross: a broad blade with a long fuller, a heavy straight guard with flared ends, a big wheel pommel. */
function armingSword(): WeaponModel {
  return {
    steel: merged(
      blade([[0.07, -0.046, 0.046, 0.042, 1], [0.54, -0.044, 0.044, 0.042, 1], [0.62, -0.043, 0.043, 0.042], [0.77, -0.038, 0.038, 0.036], [0.9, 0, 0, 0]], 'double'),
      wheel(-0.11, [[-0.026, 0.028], [-0.015, 0.048], [0.015, 0.048], [0.026, 0.028]], 8, STEEL),
    ),
    fittings: merged(
      bar([[-0.13, 0.07, 0.032, 0.032], [-0.085, 0.07, 0.027, 0.021], [0.085, 0.07, 0.027, 0.021], [0.13, 0.07, 0.032, 0.032]], IRON),
      turned([[-0.08, 0.02], [-0.02, 0.025], [0.06, 0.022]], 6, LEATHER),
    ),
    length: 0.9,
    strikes: { on: 'steel', from: 0.09, to: 0.9 },
    rest: { back: 0.033, front: 0.02 },
  };
}

/** The Longsword: a stiff taper to a long point, two small lugs over the ricasso, arms that rake up to the blade, and a long two-handed grip. */
function longsword(): WeaponModel {
  const arm = (side: number) => bar([[0, 0.072, 0.03, 0.028], [side * 0.07, 0.084, 0.025, 0.021], [side * 0.14, 0.122, 0.029, 0.028]], IRON);
  return {
    steel: merged(
      blade([[0.07, -0.031, 0.031, 0.04], [0.19, -0.031, 0.031, 0.04], [0.21, -0.046, 0.046, 0.04], [0.85, -0.037, 0.037, 0.036], [1, 0, 0, 0]], 'double'),
      // The lugs.
      bar([[-0.08, 0.225, 0.002, 0.004], [-0.022, 0.18, 0.018, 0.025], [0.022, 0.18, 0.018, 0.025], [0.08, 0.225, 0.002, 0.004]], STEEL),
      turned([[-0.31, 0.022], [-0.292, 0.042], [-0.262, 0.04], [-0.24, 0.02]], 6, STEEL),
    ),
    fittings: merged(
      arm(1),
      arm(-1),
      turned([[-0.245, 0.0195], [-0.11, 0.023]], 6, LEATHER),
      turned([[-0.118, 0.03], [-0.088, 0.03]], 6, IRON),
      turned([[-0.096, 0.023], [0.066, 0.0225]], 6, LEATHER),
    ),
    length: 1,
    strikes: { on: 'steel', from: 0.21, to: 1 },
    rest: { back: 0.037, front: 0.02 },
  };
}

/** The sword of the Sword and Shield: short, broad and leaf-shaped, narrow at the waist and broadest past its middle, on a block of a bronze guard. */
function shortSword(): WeaponModel {
  return {
    steel: merged(
      blade([[0.06, -0.04, 0.04, 0.042], [0.2, -0.033, 0.033, 0.042], [0.53, -0.05, 0.05, 0.042], [0.66, -0.044, 0.044, 0.036], [0.8, 0, 0, 0]], 'double'),
      turned([[-0.148, 0.022], [-0.122, 0.044], [-0.085, 0.022]], 6, STEEL),
    ),
    fittings: merged(
      bar([[-0.08, 0.048, 0.02, 0.016], [-0.042, 0.06, 0.027, 0.03], [0.042, 0.06, 0.027, 0.03], [0.08, 0.048, 0.02, 0.016]], BRONZE),
      turned([[-0.09, 0.021], [-0.02, 0.0255], [0.04, 0.022]], 6, LEATHER),
    ),
    length: 0.8,
    strikes: { on: 'steel', from: 0.09, to: 0.8 },
    rest: { back: 0.038, front: 0.02 },
  };
}

/** A curved blade's stations: `rows` of [share of the way from `from` to `to`, back and front of the blade's own middle line, thickness], the line swept `curve` back (-z) by the tip. */
const swept = (from: number, to: number, curve: number, rows: readonly (readonly [number, number, number, number])[]): BladeStation[] =>
  rows.map(([t, back, front, thick]) => [from + (to - from) * t, back - curve * t * t, front - curve * t * t, thick]);

/** A scimitar (each of the Twin Swords): swept back from its edge, broadening to a clipped point; an S of a guard and a hooked pommel. */
function scimitar(): WeaponModel {
  return {
    steel: blade(
      swept(0.07, 0.9, 0.08, [[0, -0.03, 0.03, 0.04], [0.25, -0.031, 0.033, 0.04], [0.5, -0.036, 0.04, 0.04], [0.7, -0.044, 0.046, 0.04], [0.78, -0.026, 0.045, 0.037], [0.92, -0.014, 0.027, 0.029], [1, 0, 0, 0]]),
      'single',
    ),
    fittings: merged(
      bar([[-0.105, 0.118, 0.019, 0.015], [-0.07, 0.084, 0.021, 0.019], [0, 0.068, 0.025, 0.027], [0.07, 0.054, 0.021, 0.019], [0.105, 0.02, 0.019, 0.015]], BRONZE),
      turned([[-0.095, 0.021], [-0.02, 0.0245], [0.056, 0.022]], 6, LEATHER),
      turned([[-0.148, 0.018, 0.05], [-0.128, 0.032, 0.022], [-0.08, 0.025]], 6, BRONZE),
    ),
    length: 0.9,
    strikes: { on: 'steel', from: 0.09, to: 0.9 },
    rest: { back: 0.03, front: 0.019 },
  };
}

/** The Rapier: a long, narrow, stiff blade out of a round cup of a guard, a straight bar across it, a bow round the fingers and a round pommel. */
function rapier(): WeaponModel {
  return {
    steel: merged(
      blade([[0.07, -0.024, 0.024, 0.032, 1], [0.3, -0.023, 0.023, 0.032], [0.9, -0.015, 0.015, 0.024], [1.05, 0, 0, 0]], 'double'),
      // The cup, open toward the hand.
      turned([[0.03, 0.082], [0.062, 0.07], [0.09, 0.03]], 8, STEEL),
    ),
    fittings: merged(
      bar([[-0.14, 0.03, 0.022, 0.022], [-0.1, 0.028, 0.015, 0.015], [0.1, 0.028, 0.015, 0.015], [0.14, 0.03, 0.022, 0.022]], BRONZE),
      bar([[0.066, 0.034, 0.013, 0.013], [0.072, -0.03, 0.013, 0.013], [0.014, -0.096, 0.013, 0.013]], BRONZE),
      turned([[-0.085, 0.019], [-0.02, 0.023], [0.04, 0.02]], 6, LEATHER),
      turned([[-0.12, 0.018], [-0.102, 0.034], [-0.08, 0.02]], 6, BRONZE),
    ),
    length: 1.05,
    strikes: { on: 'steel', from: 0.1, to: 1.05 },
    // On its cup and its point.
    rest: { back: 0.084, front: 0.01 },
  };
}

/** The Dagger: a short, broad, curved blade on a dark waisted hilt whose end is as wide as its guard. */
function dagger(): WeaponModel {
  return {
    steel: blade(swept(0.04, 0.45, 0.035, [[0, -0.038, 0.038, 0.04], [0.35, -0.037, 0.037, 0.04], [0.7, -0.029, 0.029, 0.035], [1, 0, 0, 0]]), 'double'),
    fittings: merged(
      bar([[-0.075, 0.046, 0.018, 0.014], [-0.034, 0.036, 0.025, 0.025], [0.034, 0.036, 0.025, 0.025], [0.075, 0.046, 0.018, 0.014]], IRON),
      turned([[-0.085, 0.0225], [-0.035, 0.0195], [0.02, 0.0225]], 6, LEATHER),
      bar([[-0.058, -0.112, 0.018, 0.014], [-0.028, -0.098, 0.025, 0.024], [0.028, -0.098, 0.025, 0.024], [0.058, -0.112, 0.018, 0.014]], IRON),
    ),
    length: 0.45,
    strikes: { on: 'steel', from: 0.06, to: 0.45 },
    rest: { back: 0.026, front: 0.019 },
  };
}

/** The Halberd: a great crescent of an axe blade, a beak drooping behind it and a broad spike over both, on a thick shaft. */
function halberd(): WeaponModel {
  return {
    steel: merged(
      blade([[1.06, 0.18, 0.2, 0.008], [1.12, 0.095, 0.232, 0.024], [1.165, 0.015, 0.245, 0.032], [1.22, 0.015, 0.249, 0.032], [1.275, 0.015, 0.245, 0.032], [1.32, 0.095, 0.232, 0.024], [1.38, 0.18, 0.2, 0.008]], 'axe'),
      bar([[-0.175, 1.135, 0.002, 0.002], [-0.11, 1.195, 0.013, 0.027], [-0.015, 1.22, 0.02, 0.06]], STEEL),
      blade([[1.3, -0.024, 0.024, 0.04], [1.35, -0.043, 0.043, 0.044], [1.5, 0, 0, 0]], 'double'),
    ),
    wood: turned([[-0.78, 0.0275], [1.2, 0.0275]], 6, WOOD),
    fittings: merged(
      turned([[-0.8, 0.022], [-0.78, 0.034], [-0.7, 0.032]], 6, IRON),
      turned([[1.0, 0.031], [1.07, 0.036], [1.31, 0.035], [1.34, 0.024]], 6, IRON),
    ),
    length: 1.5,
    strikes: { on: 'steel', from: 1.06, to: 1.5 },
    rest: { back: 0.031, front: 0.031 },
  };
}

/** The Sledge Hammer: a great square block of a face, a blunt peen behind it and an iron band between, over a thick shaft with a bound grip. */
function sledgeHammer(): WeaponModel {
  const y = 0.71;
  // Engraved and bloodied on each side of the band as a face of its own: the uv starts over under it.
  const across = [0, 0.08, 1, 0, 0.35, 0.92, 1];
  return {
    steel: bar([[-0.205, y, 0.044, 0.05], [-0.185, y, 0.056, 0.062], [-0.055, y, 0.074, 0.08], [0.065, y, 0.074, 0.08], [0.105, y, 0.096, 0.1], [0.19, y, 0.096, 0.1], [0.21, y, 0.076, 0.08]], STEEL, 0.3, across),
    wood: turned([[-0.77, 0.0245], [-0.3, 0.0265], [y, 0.0265]], 6, WOOD),
    fittings: merged(
      bar([[-0.056, y, 0.082, 0.09], [0.066, y, 0.082, 0.09]], IRON, 0.3),
      turned([[0.5, 0.031], [0.54, 0.043], [0.64, 0.046]], 6, IRON),
      turned([[-0.51, 0.0295], [-0.31, 0.0305]], 6, LEATHER),
      turned([[-0.79, 0.024], [-0.77, 0.037], [-0.7, 0.034]], 6, IRON),
    ),
    length: 0.81,
    bulky: true,
    strikes: { on: 'steel', from: 0.61, to: 0.81 },
    rest: { back: 0.032, front: 0.0965 },
  };
}

/** The Flail's shaft, thickening to the iron its chain hangs from. (Its chain and ball move on their own: `flailBall`.) */
function flail(): WeaponModel {
  return {
    wood: turned([[-0.58, 0.0245], [0.14, 0.03]], 6, WOOD),
    fittings: merged(
      turned([[0.07, 0.034], [0.155, 0.041], [0.19, 0.034], [0.212, 0.016]], 6, IRON),
      turned([[-0.09, 0.0305], [0.05, 0.0315]], 6, LEATHER),
      turned([[-0.6, 0.024], [-0.58, 0.036], [-0.52, 0.033]], 6, IRON),
    ),
    length: 1.29,
    strikes: { on: 'wood', from: 0, to: 0.2 },
    rest: { back: 0.031, front: 0.037 },
  };
}

/** The Quarterstaff: a plain pole, thickest in its middle, bound where the hands hold it and shod with iron at both ends. */
function quarterstaff(): WeaponModel {
  return {
    wood: turned([[-0.78, 0.0265], [0.35, 0.0315], [1.48, 0.0265]], 6, WOOD),
    fittings: merged(
      turned([[-0.8, 0.032], [-0.78, 0.041], [-0.66, 0.041], [-0.64, 0.032]], 6, IRON),
      turned([[1.34, 0.032], [1.36, 0.041], [1.48, 0.041], [1.5, 0.032]], 6, IRON),
      turned([[-0.55, 0.0315], [-0.35, 0.0325]], 6, LEATHER),
      turned([[-0.1, 0.0335], [0.1, 0.034]], 6, LEATHER),
    ),
    length: 1.5,
    strikes: { on: 'wood', from: -0.64, to: 1.34 },
    rest: { back: 0.037, front: 0.037 },
  };
}

const BUILD = { armingSword, longsword, shortSword, scimitar, rapier, dagger, halberd, sledgeHammer, flail, quarterstaff } as const;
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
  const lump = new THREE.IcosahedronGeometry(0.74, 0);
  const p = lump.getAttribute('position');
  const corners = new Map<string, THREE.Vector3>();
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(p, i).normalize();
    corners.set(`${v.x.toFixed(3)} ${v.y.toFixed(3)} ${v.z.toFixed(3)}`, v);
  }
  const up = new THREE.Vector3(0, 1, 0);
  const spikes = [...corners.values()].map((v) => plain(new THREE.ConeGeometry(0.25, 0.48, 4, 1, true).translate(0, 0.76, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, v)), STEEL));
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
const RIM = 0.03;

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
      bar([[-0.24, -front - 0.006, 0.03, 0.009], [0.24, -front - 0.006, 0.03, 0.009]], LEATHER),
    ),
    steel: turned([[front * 1.1, 0.11], [front * 2.3, 0.085], [front * 3.6, 0.02]], 8, STEEL),
  };
  return shield;
}

/** How much bigger a shield of `radius` and `thickness` is than its model: across, and front to back. */
export const shieldScale = (radius: number, thickness: number): readonly [number, number] => [radius / SHIELD_RADIUS, thickness / SHIELD_THICK];
