/**
 * The icons of the Run's screens (inventory, HUD, pickups): one per Relic and Consumable icon id (data/relics.json, data/consumables.json),
 * per Weapon of the roster, per Special (data/specials.json), per Throwable look and per Upgrade. Each is 64x64 pixel art in one shared palette (`iconArt.ts`), served
 * as an inline SVG string, a path per palette colour: no image files, no fetch. The DOM sets one as `innerHTML`; a three.js sprite
 * takes `iconTexture`, drawn straight from the pixels. Render-only (ADR 0001). A new Relic icon id, Weapon, Special or Upgrade in the Tuning
 * Data needs a drawing in `iconArt.ts`: the test names the missing one.
 */
import * as THREE from 'three';
import { THROWING_KNIVES, type ThrowableLook } from '../tuning';
import { GENERIC_RELIC_ART, GENERIC_SPECIAL_ART, GENERIC_UPGRADE_ART, GENERIC_WEAPON_ART, ICON_SIZE, KEY_ART, PALETTE, RELIC_ART, SPECIAL_ART, THROWABLE_ART, UPGRADE_ART, WEAPON_ART } from './iconArt';

/** The pixels behind each SVG this module has served, for `iconTexture`. */
const pixelsOf = new Map<string, Uint8Array>();

/**
 * The SVG of a pixel grid (palette index + 1 per pixel, 0 clear): an ink silhouette underneath, so no seam shows between colours
 * when the browser scales it, then one path of row runs per colour.
 */
function toSvg(grid: Uint8Array): string {
  const runs = new Map<number, string[]>();
  const add = (c: number, x: number, y: number, w: number) => {
    const list = runs.get(c) ?? [];
    list.push(`M${x} ${y}h${w}v1h-${w}z`);
    runs.set(c, list);
  };
  for (let y = 0; y < ICON_SIZE; y++) {
    let x = 0;
    while (x < ICON_SIZE) {
      const c = grid[y * ICON_SIZE + x]!;
      let end = x + 1;
      while (end < ICON_SIZE && grid[y * ICON_SIZE + end] === c) end++;
      if (c) add(c, x, y, end - x);
      x = end;
    }
  }
  const under: string[] = [];
  for (let y = 0; y < ICON_SIZE; y++) {
    let x = 0;
    while (x < ICON_SIZE) {
      if (!grid[y * ICON_SIZE + x]) {
        x++;
        continue;
      }
      let end = x + 1;
      while (end < ICON_SIZE && grid[y * ICON_SIZE + end]) end++;
      under.push(`M${x} ${y}h${end - x}v1h-${end - x}z`);
      x = end;
    }
  }
  const paths = [...runs].sort(([a], [b]) => a - b).map(([c, d]) => `<path fill="${PALETTE[c - 1]}" d="${d.join('')}"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${ICON_SIZE} ${ICON_SIZE}" width="100%" height="100%"><path fill="${PALETTE[0]}" d="${under.join('')}"/>${paths.join('')}</svg>`;
}

const drawn = new Map<() => Uint8Array, string>();

/** The SVG of a drawing, drawn once. */
function iconOf(art: () => Uint8Array): string {
  let svg = drawn.get(art);
  if (svg === undefined) {
    const grid = art();
    svg = toSvg(grid);
    drawn.set(art, svg);
    pixelsOf.set(svg, grid);
  }
  return svg;
}

/** The SVG of an Upgrade (data/upgrades.json), by name; an unknown name gets the generic Upgrade icon. */
export function upgradeIcon(name: string): string {
  return iconOf(Object.hasOwn(UPGRADE_ART, name) ? UPGRADE_ART[name]! : GENERIC_UPGRADE_ART);
}

/** The SVG of a Relic's or Consumable's icon id (data/relics.json, data/consumables.json); an unknown id gets the generic Relic icon. */
export function relicIcon(id: string): string {
  return iconOf(Object.hasOwn(RELIC_ART, id) ? RELIC_ART[id]! : GENERIC_RELIC_ART);
}

/** The SVG of a Weapon of the roster, by name; an unknown name gets the generic Weapon icon. */
export function weaponIcon(name: string): string {
  return iconOf(Object.hasOwn(WEAPON_ART, name) ? WEAPON_ART[name]! : GENERIC_WEAPON_ART);
}

/** The SVG of a Special (data/specials.json), by name; an unknown name gets the generic Special icon. */
export function specialIcon(name: string): string {
  return iconOf(Object.hasOwn(SPECIAL_ART, name) ? SPECIAL_ART[name]! : GENERIC_SPECIAL_ART);
}

/** The SVG of a Throwable, by its look (Tuning Data `throwables.<kind>.look`). */
export const throwableIcon = (look: ThrowableLook): string => iconOf(THROWABLE_ART[look]);

const textures = new Map<string, THREE.CanvasTexture>();

/** The icon id of the Relic or Consumable named `name` ('' when Tuning Data has neither), for `relicIcon`. */
export const itemIconId = (tuning: { readonly relics: readonly { readonly name: string; readonly icon: string }[]; readonly consumables?: readonly { readonly name: string; readonly icon: string }[] }, name: string): string =>
  (tuning.relics.find((r) => r.name === name) ?? tuning.consumables?.find((c) => c.name === name))?.icon ?? '';

/**
 * The SVG of the item named `name`: a Key's, a Weapon's (`weaponIcon`), a Throwable's (docs/plans/throwables.md, Stage 5) by its look, else
 * a Relic's or a Consumable's icon (`itemIconId`, `relicIcon`).
 */
export function itemIcon(
  tuning: Parameters<typeof itemIconId>[0] & { readonly throwables?: Readonly<Record<string, { readonly look: ThrowableLook }>>; readonly weapons?: Readonly<Record<string, unknown>> },
  name: string,
): string {
  // A Key (docs/plans/keys.md): no Tuning Data's, drawn by name.
  if (Object.hasOwn(KEY_ART, name)) return iconOf(KEY_ART[name]!);
  // A Weapon carried in the bag.
  if (tuning.weapons && Object.hasOwn(tuning.weapons, name)) return weaponIcon(name);
  if (name === THROWING_KNIVES) return throwableIcon('dagger');
  const thrown = tuning.throwables && Object.hasOwn(tuning.throwables, name) ? tuning.throwables[name] : undefined;
  return thrown ? throwableIcon(thrown.look) : relicIcon(itemIconId(tuning, name));
}

/**
 * A `px` x `px` canvas texture of an icon's SVG, for a three.js sprite. Cached by SVG and size, so a sprite per Hall or pickup
 * shares one. An icon of this module is painted from its pixels at once, each a crisp block; any other SVG is blank until the
 * browser has decoded it. With no DOM (node tests) it stays blank.
 */
export function iconTexture(svgText: string, px: number): THREE.CanvasTexture {
  const key = `${px}|${svgText}`;
  const hit = textures.get(key);
  if (hit) return hit;
  const canvas = typeof document === 'undefined' ? ({ width: px, height: px } as HTMLCanvasElement) : document.createElement('canvas');
  canvas.width = canvas.height = px;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  textures.set(key, texture);
  const grid = pixelsOf.get(svgText);
  const ctx = typeof document === 'undefined' ? null : canvas.getContext('2d');
  if (grid && ctx) {
    texture.magFilter = THREE.NearestFilter;
    const cell = px / ICON_SIZE;
    for (let i = 0; i < grid.length; i++) {
      if (!grid[i]) continue;
      ctx.fillStyle = PALETTE[grid[i]! - 1]!;
      const x = i % ICON_SIZE;
      const y = Math.floor(i / ICON_SIZE);
      ctx.fillRect(Math.floor(x * cell), Math.floor(y * cell), Math.floor((x + 1) * cell) - Math.floor(x * cell), Math.floor((y + 1) * cell) - Math.floor(y * cell));
    }
    texture.needsUpdate = true;
  } else if (typeof document !== 'undefined' && typeof Image !== 'undefined') {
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
