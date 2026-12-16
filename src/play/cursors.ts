/**
 * The mouse cursors of every screen drawn over the 3D scene: armoured gauntlets in the UI's pixel style (`pixelTheme`). In a fight the
 * mouse is locked and hidden, so these show only in the menus, the inventory, the Floor Map and the pause screen. Render-only (ADR 0001).
 *
 * The art is drawn from the pixel grids in tools/cursors/gen.mjs (`node tools/cursors/gen.mjs` writes the PNGs here): each `<name>.png`
 * is 2 screen pixels per art pixel, `<name>@2x.png` 4, for high-density screens. Each cursor names a plain browser cursor to fall back on.
 */
import pointer1 from './cursors/pointer.png?url';
import pointer2 from './cursors/pointer@2x.png?url';
import click1 from './cursors/click.png?url';
import click2 from './cursors/click@2x.png?url';
import grab1 from './cursors/grab.png?url';
import grab2 from './cursors/grab@2x.png?url';
import drag1 from './cursors/drag.png?url';
import drag2 from './cursors/drag@2x.png?url';
import no1 from './cursors/no.png?url';
import no2 from './cursors/no@2x.png?url';
import destroy1 from './cursors/destroy.png?url';
import destroy2 from './cursors/destroy@2x.png?url';
import target1 from './cursors/target.png?url';
import target2 from './cursors/target@2x.png?url';

/** A cursor's images, its hotspot (the CSS pixel of the 1x image that clicks) and the browser cursor in its place. */
interface CursorArt {
  readonly x1: string;
  readonly x2: string;
  readonly hot: readonly [number, number];
  readonly fallback: string;
}

const ART = {
  /** Everywhere by default: pointing up and left, as an arrow does. */
  pointer: { x1: pointer1, x2: pointer2, hot: [2, 2], fallback: 'default' },
  /** Over what does something when clicked (buttons, menu items, tabs, chips): index finger up. */
  click: { x1: click1, x2: click2, hot: [11, 2], fallback: 'pointer' },
  /** Over an item that can be picked up: open. */
  grab: { x1: grab1, x2: grab2, hot: [18, 18], fallback: 'grab' },
  /** Carrying an item: a fist. */
  drag: { x1: drag1, x2: drag2, hot: [16, 16], fallback: 'grabbing' },
  /** What can't be done now (a disabled button, a Buy that can't be paid, a slot the carried item can't go to): a red sign. */
  no: { x1: no1, x2: no2, hot: [11, 2], fallback: 'not-allowed' },
  /** Carrying an item over the Destroy bin, the one move that can't be undone: a fist and a red cross. */
  destroy: { x1: destroy1, x2: destroy2, hot: [16, 16], fallback: 'grabbing' },
  /** Choosing a spot on the Floor Map (a traitor's Soldier): a sight at the fingertip. */
  target: { x1: target1, x2: target2, hot: [9, 9], fallback: 'crosshair' },
} satisfies Record<string, CursorArt>;

export type CursorName = keyof typeof ART;

/**
 * The CSS declarations that set `name`'s cursor, to put in a rule (`.x { ${cursor('click')} }`). Three, each later one overriding the one
 * before where the browser reads it: the 1x image alone, then the 1x and 2x images by screen density (WebKit's prefixed form, then the standard).
 */
export function cursor(name: CursorName, important = false): string {
  const { x1, x2, hot, fallback } = ART[name];
  const tail = ` ${hot[0]} ${hot[1]}, ${fallback}${important ? ' !important' : ''};`;
  const set = `url("${x1}") 1x, url("${x2}") 2x`;
  return `cursor: url("${x1}")${tail} cursor: -webkit-image-set(${set})${tail} cursor: image-set(${set})${tail}`;
}

/** The page-wide cursors: the pointer everywhere, the text cursor where text is typed, the click cursor on sliders and links. */
export const CURSOR_CSS = `
html, body { ${cursor('pointer')} }
a[href], label[for], select, input[type='range'], input[type='checkbox'], input[type='radio'], summary { ${cursor('click')} }
input:not([type]), input[type='text'], input[type='number'], input[type='search'], input[type='password'], textarea { cursor: text; }
`;
