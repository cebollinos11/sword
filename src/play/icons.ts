/**
 * The icons of the Run's screens (inventory, HUD, pickups): one per Relic and Consumable icon id (data/relics.json, data/consumables.json) and
 * per Weapon of the roster. Inline SVG strings on a 32x32 box, bold flat shapes that read at 24 px and at 64 px: no
 * image files, no fetch. The DOM sets one as `innerHTML`; a three.js sprite takes `iconTexture`. Render-only
 * (ADR 0001). A new Relic icon id or Weapon in the Tuning Data needs an entry here: the test names the missing one.
 */
import * as THREE from 'three';
import type { ThrowableLook } from '../tuning';

const INK = '#1b1410';
const STEEL = '#c9d1d9';
const GOLD = '#f2b632';
const RED = '#d6453d';
const GREEN = '#58b368';
const BROWN = '#8a5a35';
const BLUE = '#4f8fd6';
const BONE = '#ece3cf';

/** Wrap shapes in the shared box. Shapes outline in ink so they hold on any background. */
const svg = (body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="100%" height="100%" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">${body}</svg>`;

const path = (d: string, fill: string, extra = '') => `<path d="${d}" fill="${fill}"${extra ? ` ${extra}` : ''}/>`;
const circle = (cx: number, cy: number, r: number, fill: string) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}"/>`;
const rect = (x: number, y: number, w: number, h: number, fill: string) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`;

/** A straight blade from the grip (x, 26) up to the tip, with a guard. */
const sword = (x: number, half: number, tip: number) =>
  path(`M${x - half} 22 V${tip + 4} L${x} ${tip} L${x + half} ${tip + 4} V22 Z`, STEEL) +
  rect(x - 5, 22, 10, 2.5, GOLD) +
  rect(x - 1.5, 24.5, 3, 5, BROWN);

const RELICS: Readonly<Record<string, string>> = {
  // A whetstone with a spark of edge.
  whetstone: svg(path('M4 20 L22 8 L28 14 L10 26 Z', '#7d8590') + path('M6 21 L22 10 L24 12 L8 23 Z', STEEL) + path('M24 4 V9 M21.5 6.5 H26.5', GOLD, 'stroke-width="2"')),
  // A mailed fist.
  gauntlet: svg(
    rect(9, 5, 4, 10, STEEL) + rect(13, 4, 4, 11, STEEL) + rect(17, 5, 4, 10, STEEL) + rect(21, 7, 4, 8, STEEL) +
      path('M9 15 H25 V22 L21 27 H12 L9 22 Z', STEEL) + rect(10, 27, 11, 3, BROWN),
  ),
  // A breastplate.
  plate: svg(path('M6 6 L12 4 Q16 8 20 4 L26 6 L25 17 Q24 25 16 29 Q8 25 7 17 Z', STEEL) + path('M16 8 V26', INK, 'stroke-width="1.2"') + circle(16, 15, 2.5, GOLD)),
  // A round shield with a rim.
  buckler: svg(circle(16, 16, 12, STEEL) + circle(16, 16, 8, BLUE) + circle(16, 16, 3, GOLD)),
  // A heart charm on a cord.
  charm: svg(path('M10 3 Q16 8 22 3', 'none', 'stroke-width="2"') + path('M16 28 C4 19 6 9 12 9 C14.5 9 16 11 16 12 C16 11 17.5 9 20 9 C26 9 28 19 16 28 Z', RED)),
  // A strap of three daggers.
  bandolier: svg(
    path('M3 8 L29 24 L26 28 L0 12 Z', BROWN, 'transform="translate(2 -1)"') +
      path('M9 8 L11 8 L12 16 L10 18 L8 16 Z', STEEL) + path('M15 12 L17 12 L18 20 L16 22 L14 20 Z', STEEL) + path('M21 16 L23 16 L24 24 L22 26 L20 24 Z', STEEL),
  ),
  // A single dagger, pointing up.
  dagger: svg(path('M16 3 L20 17 H12 Z', STEEL) + rect(9, 17, 14, 3, GOLD) + rect(14.5, 20, 3, 8, BROWN) + circle(16, 29, 1.6, GOLD)),
  // A boot.
  boots: svg(path('M9 4 H18 V16 L27 20 Q29 22 28 26 H8 Q6 26 6 23 V4 Z', BROWN) + rect(6, 4, 12, 4, STEEL) + rect(6, 26, 22, 3, INK)),
  // A fang.
  fang: svg(path('M7 5 H25 Q26 14 17 28 Q16 29 15 28 Q6 14 7 5 Z', BONE) + path('M12 7 Q13 14 16 22', 'none', 'stroke-width="2"')),
  // A laurel wreath.
  wreath: svg(
    path('M16 27 C6 24 4 14 8 5 C8 14 11 20 16 22 Z', GREEN) + path('M16 27 C26 24 28 14 24 5 C24 14 21 20 16 22 Z', GREEN) +
      circle(16, 25, 2.2, RED),
  ),
  // A cannon.
  cannon: svg(path('M3 11 L22 9 L25 18 L5 20 Z', '#5d6670') + rect(23, 9, 4, 10, '#7d8590') + circle(10, 25, 4, BROWN) + circle(23, 25, 4, BROWN) + path('M26 7 L30 3 M27 11 L31 11', GOLD, 'stroke-width="2"')),
  // A horned berserker mask.
  // A pair of round brass-rimmed lenses on a leather strap.
  goggles: svg(
    path('M2 14 H8 M24 14 H30', BROWN, 'stroke-width="3"') +
      circle(10, 16, 6.5, GOLD) + circle(22, 16, 6.5, GOLD) + circle(10, 16, 4, '#9be3c4') + circle(22, 16, 4, '#9be3c4') +
      path('M15.5 15 Q16 13 16.5 15', 'none', 'stroke-width="2"') + path('M8 14 L10 13 M20 14 L22 13', 'none', 'stroke="#ffffff" stroke-width="1.4"'),
  ),
  mask: svg(
    path('M4 4 Q5 10 10 11 Z', BONE) + path('M28 4 Q27 10 22 11 Z', BONE) +
      path('M8 9 H24 V19 Q24 27 16 29 Q8 27 8 19 Z', RED) + path('M10 15 L14 17 M22 15 L18 17', INK, 'stroke-width="2.4"') + path('M12 24 H20', INK, 'stroke-width="2"'),
  ),
  // Consumables (data/consumables.json) share the Relics' icon ids.
  // A round red flask with a cork.
  potion: svg(rect(13, 3, 6, 4, BROWN) + path('M13 7 H19 V12 Q27 15 26 22 Q25 29 16 29 Q7 29 6 22 Q5 15 13 12 Z', BONE) + path('M7.5 19 H24.5 Q25 27 16 27.5 Q7 27 7.5 19 Z', RED, 'stroke-width="0"') + circle(12, 16, 1.4, '#fff')),
  // A rolled-out parchment map with a dotted route to an X.
  map: svg(
    path('M4 7 L11 4 L20 7 L28 4 V25 L20 28 L11 25 L4 28 Z', BONE) + path('M11 4 V25 M20 7 V28', 'none', 'stroke-width="1"') +
      path('M7 22 Q12 14 16 18 T24 10', 'none', `stroke="${RED}" stroke-width="1.6" stroke-dasharray="1.6 1.6"`) + path('M22 8 L26 12 M26 8 L22 12', 'none', `stroke="${RED}" stroke-width="2"`),
  ),
  // A smooth grey stone with a glowing green rune.
  stone: svg(path('M6 22 Q4 12 12 7 Q20 3 26 10 Q30 18 25 25 Q18 30 10 27 Q7 26 6 22 Z', '#7d8590') + path('M16 10 V22 M12 13 L16 16 L20 13 M12 20 H20', 'none', `stroke="${GREEN}" stroke-width="2.2"`)),
};

/** The generic Relic icon: a gem, for an icon id with no drawing of its own. */
const GENERIC_RELIC = svg(path('M8 6 H24 L29 13 L16 28 L3 13 Z', BLUE) + path('M3 13 H29 M12 6 L16 13 L20 6 M16 13 V28', 'none', 'stroke-width="1.2"'));

const WEAPONS: Readonly<Record<string, string>> = {
  'Arming Sword': svg(sword(16, 3, 3)),
  // A broader, longer blade with a long grip.
  Longsword: svg(path('M14 20 V6 L16 2 L18 6 V20 Z', STEEL) + rect(8, 20, 16, 2.5, GOLD) + rect(14.5, 22.5, 3, 7, BROWN) + circle(16, 30, 1.2, GOLD)),
  // A pole with an axe blade and a spike.
  Halberd: svg(
    path('M15 6 H17 V30 H15 Z', BROWN) + path('M16 1 L18.5 7 H13.5 Z', STEEL) +
      path('M17 8 Q27 8 27 16 Q22 14 17 15 Z', STEEL) + path('M15 10 L9 13 L15 15 Z', STEEL),
  ),
  // A haft with a chain hanging off its end to a spiked ball.
  Flail: svg(
    path('M7 30 L14 14', 'none', 'stroke-width="5"') +
      path('M7 30 L14 14', 'none', `stroke="${BROWN}" stroke-width="2.6"`) +
      path('M14 14 Q19 11 20 16', 'none', 'stroke-width="1.4" stroke-dasharray="1.6 1.2"') +
      path('M21 13 L23 11 L24 14 L27 13 L26 16 L29 18 L26 19.5 L27 23 L24 22 L23 25 L21 22.5 L18 24 L18.5 20.5 L15.5 19 L18.5 17 L18 14 Z', '#7d8590') +
      circle(22.5, 18.5, 3.6, STEEL),
  ),
  // A short curved blade bending to the point, a small guard across its root, a grip and pommel.
  Dagger: svg(
    path('M14 18 Q12 8 22 4 Q20 12 18 18 Z', STEEL) +
      path('M11 19 L21 19 L21 21 L11 21 Z', '#7d8590') +
      rect(14.5, 21, 3, 6, BROWN) +
      circle(16, 28.5, 2, '#7d8590'),
  ),
  // A long plain pole, slanting, with iron caps on both ends.
  Quarterstaff: svg(path('M24 3 L26 5 L8 29 L6 27 Z', BROWN) + path('M23 2 L27 6 L25.5 7.5 L21.5 3.5 Z', '#7d8590') + path('M9.5 26.5 L5.5 30.5 L4 29 L8 25 Z', '#7d8590')),
  // A short sword rising from behind a round shield with a steel boss.
  'Sword and Shield': svg(
    path('M14.5 15.5 L26 4 L30 2 L28 6 L16.5 17.5 Z', STEEL) + path('M12 13 L19 20', 'none', `stroke="${GOLD}" stroke-width="3.4"`) +
      circle(9, 23, 7.5, BLUE) + circle(9, 23, 2.6, STEEL),
  ),
  // A long haft into a forged head across it: a body swelling a little at the eye, flaring out to a bevelled face at each end, an iron
  // band at each end of the body, and steel langets and a collar down the haft below it (the head drawn by `placeHammer`).
  'Sledge Hammer': svg(
    rect(14.5, 12, 3, 18, BROWN) + rect(13.5, 12, 5, 5.5, STEEL) + rect(13.5, 17.5, 5, 2.2, '#3a2a1a') +
      path('M8 4 Q16 2.6 24 4 V12.5 Q16 13.9 8 12.5 Z', '#7d8590') +
      path('M8 4 L5 3 L3 4.3 V12.2 L5 13.5 L8 12.5 Z', STEEL) + path('M24 4 L27 3 L29 4.3 V12.2 L27 13.5 L24 12.5 Z', STEEL) +
      path('M10 3.6 V12.9 M22 3.6 V12.9', 'none', 'stroke-width="2.4"'),
  ),
  // Two narrow swords crossed.
  'Twin Swords': svg(`<g transform="rotate(-28 16 17)">${sword(16, 2.2, 3)}</g><g transform="rotate(28 16 17)">${sword(16, 2.2, 3)}</g>`),
};

/**
 * The Upgrades' icons (data/upgrades.json, docs/plans/delver-xp.md), by Upgrade name: an Upgrade has no icon id in Tuning Data, so a new one needs
 * an entry here (the test names the missing one).
 */
const UPGRADES: Readonly<Record<string, string>> = {
  // A gold ring with a gem: one more Relic worn.
  'Relic Slot': svg(circle(16, 19, 9, GOLD) + circle(16, 19, 5.5, '#2a1d14') + path('M11 6 H21 L23 9 L16 15 L9 9 Z', BLUE)),
  // A satchel with a flap and buckle: one more slot carried.
  'Pack Slot': svg(path('M10 9 Q10 3 16 3 Q22 3 22 9', 'none', 'stroke-width="2.4"') + path('M5 10 H27 V27 Q27 29 25 29 H7 Q5 29 5 27 Z', BROWN) + path('M5 10 H27 V17 Q16 21 5 17 Z', '#a8714a') + rect(14, 15, 4, 5, GOLD)),
  // A raised fist: more damage.
  Strength: svg(path('M8 12 Q8 8 11 8 H22 Q25 8 25 11 V20 Q25 26 19 27 H13 Q8 26 8 20 Z', BONE) + path('M12 8 V14 M16 8 V14 M20 8 V14 M8 14 H22', 'none', 'stroke-width="1.4"') + rect(11, 27, 10, 3, RED)),
  // A kite shield with a cross: less damage taken.
  Toughness: svg(path('M5 5 H27 V15 Q27 25 16 30 Q5 25 5 15 Z', '#7d8590') + path('M16 7 V27 M8 14 H24', 'none', `stroke="${GOLD}" stroke-width="3"`)),
  // A heart with a plus: more max HP.
  Vigour: svg(path('M16 28 C3 19 5 7 11 7 C13.5 7 16 9 16 11 C16 9 18.5 7 21 7 C27 7 29 19 16 28 Z', RED) + path('M16 13 V21 M12 17 H20', 'none', 'stroke="#fff" stroke-width="2.6"')),
  // A belt with a buckle and two dagger hilts: one more dagger.
  'Dagger Belt': svg(rect(2, 17, 28, 6, BROWN) + rect(13, 15, 6, 10, GOLD) + rect(14.5, 17, 3, 6, BROWN) + path('M6 17 V7 L8 4 L10 7 V17 Z', STEEL) + path('M22 17 V7 L24 4 L26 7 V17 Z', STEEL)),
  // A blood drop: heal on a kill.
  Bloodthirst: svg(path('M16 3 Q26 15 25 21 Q24 29 16 29 Q8 29 7 21 Q6 15 16 3 Z', RED) + path('M11 20 Q11 24 15 25', 'none', 'stroke="#fff" stroke-width="1.8"')),
};

/** The generic Upgrade icon: an upward arrow, for an Upgrade with no drawing of its own. */
const GENERIC_UPGRADE = svg(path('M16 3 L28 16 H21 V29 H11 V16 H4 Z', GOLD));

/** The SVG of an Upgrade (data/upgrades.json), by name; an unknown name gets the generic Upgrade icon. */
export function upgradeIcon(name: string): string {
  return Object.hasOwn(UPGRADES, name) ? UPGRADES[name]! : GENERIC_UPGRADE;
}

/** The generic Weapon icon: a plain blade, for a Weapon with no drawing of its own. */
const GENERIC_WEAPON = svg(path('M13 22 L13 8 L18 3 L19 22 Z', '#7d8590') + rect(8, 22, 16, 2.5, GOLD) + rect(14.5, 24.5, 3, 5, BROWN));

/** The SVG of a Relic's or Consumable's icon id (data/relics.json, data/consumables.json); an unknown id gets the generic Relic icon. */
export function relicIcon(id: string): string {
  return Object.hasOwn(RELICS, id) ? RELICS[id]! : GENERIC_RELIC;
}

/** The SVG of a Weapon of the roster, by name; an unknown name gets the generic Weapon icon. */
export function weaponIcon(name: string): string {
  return Object.hasOwn(WEAPONS, name) ? WEAPONS[name]! : GENERIC_WEAPON;
}

/** The Throwables (docs/plans/throwables.md), by look: what a Fighter throws, for the HUD, the menus and the inventory. */
const THROWABLES: Readonly<Record<ThrowableLook, string>> = {
  // Three small blades fanned out, points up.
  dagger: svg(
    path('M9 4 L12 15 H7 Z', STEEL) + rect(8, 15, 3, 9, BROWN) +
      path('M16 2 L19 14 H13 Z', STEEL) + rect(14.5, 14, 3, 10, BROWN) +
      path('M23 4 L26 15 H21 Z', STEEL) + rect(22, 15, 3, 9, BROWN),
  ),
  // A long shaft slanting up to a leaf-shaped iron head, a socket where they meet.
  spear: svg(path('M6 30 L4 28 L21 11 L23 13 Z', BROWN) + path('M21 9 L23 11 L25 13 L20.5 14.5 Z', '#3a3c40') + path('M22 10 L30 2 L26 11.5 Z', STEEL)),
  // A four-bladed star around a ring, each blade swept back.
  fuma: svg(
    path('M16 2 L20 12 L16 13 Z', STEEL) + path('M30 16 L20 20 L19 16 Z', STEEL) + path('M16 30 L12 20 L16 19 Z', STEEL) + path('M2 16 L12 12 L13 16 Z', STEEL) +
      circle(16, 16, 4.5, '#7d8590') + circle(16, 16, 1.8, INK),
  ),
};

/** The SVG of a Throwable, by its look (Tuning Data `throwables.<kind>.look`). */
export const throwableIcon = (look: ThrowableLook): string => THROWABLES[look];

const textures = new Map<string, THREE.CanvasTexture>();

/**
 * A `px` x `px` canvas texture of `svg`, for a three.js sprite. Cached by SVG and size, so a sprite per Hall or pickup
 * shares one. The texture is blank until the browser has decoded the SVG, then flags itself for upload; with no DOM
 * (node tests) it stays blank.
 */
/** The icon id of the Relic or Consumable named `name` ('' when Tuning Data has neither), for `relicIcon`. */
export const itemIconId = (tuning: { readonly relics: readonly { readonly name: string; readonly icon: string }[]; readonly consumables?: readonly { readonly name: string; readonly icon: string }[] }, name: string): string =>
  (tuning.relics.find((r) => r.name === name) ?? tuning.consumables?.find((c) => c.name === name))?.icon ?? '';

/**
 * The SVG of the item named `name`: a Weapon's (`weaponIcon`), a Throwable's (docs/plans/throwables.md, Stage 5) by its look, else
 * a Relic's or a Consumable's icon (`itemIconId`, `relicIcon`).
 */
export function itemIcon(
  tuning: Parameters<typeof itemIconId>[0] & { readonly throwables?: Readonly<Record<string, { readonly look: ThrowableLook }>>; readonly weapons?: Readonly<Record<string, unknown>> },
  name: string,
): string {
  // A Weapon carried in the bag.
  if (tuning.weapons && Object.hasOwn(tuning.weapons, name)) return weaponIcon(name);
  const thrown = tuning.throwables && Object.hasOwn(tuning.throwables, name) ? tuning.throwables[name] : undefined;
  return thrown ? throwableIcon(thrown.look) : relicIcon(itemIconId(tuning, name));
}

export function iconTexture(svgText: string, px: number): THREE.CanvasTexture {
  const key = `${px}|${svgText}`;
  const hit = textures.get(key);
  if (hit) return hit;
  const canvas = typeof document === 'undefined' ? ({ width: px, height: px } as HTMLCanvasElement) : document.createElement('canvas');
  canvas.width = canvas.height = px;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  textures.set(key, texture);
  if (typeof document !== 'undefined' && typeof Image !== 'undefined') {
    const img = new Image();
    img.onload = () => {
      canvas.getContext('2d')?.drawImage(img, 0, 0, px, px);
      texture.needsUpdate = true;
    };
    // The viewBox alone gives no intrinsic size to some browsers, so state the pixel size on the root.
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText.replace('width="100%" height="100%"', `width="${px}" height="${px}"`))}`;
  }
  return texture;
}
