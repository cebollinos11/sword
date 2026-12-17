/**
 * A Key's mark on the Delver maps (docs/plans/keys.md): a small pixel key, gold for the Exit Key and iron for the Cell Key, inked round, centred on
 * (x, y) of a 2D canvas, each pixel `scale` canvas pixels. The minimap draws it at 1, the Floor Map at 2. Render only.
 */
import { EXIT_KEY } from '../sim';

const INK = '#2b2118';
const GOLD = '#e8b830';
const IRON = '#a7afb8';

/** The key, 11 by 7 pixels: `#` its metal, the bow a ring at the left, the shaft along the middle and two teeth down at the right. */
const SHAPE = ['.###.......', '#...#......', '#...#######', '#...#..#.#.', '.###...#.#.', '...........', '...........'];

/** Paint Key `name`'s glyph at (x, y). */
export function paintKeyGlyph(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, name: string): void {
  const w = SHAPE[0]!.length;
  const h = 5;
  const ox = Math.round(x - (w * scale) / 2);
  const oy = Math.round(y - (h * scale) / 2);
  const on = (c: number, r: number) => SHAPE[r]?.[c] === '#';
  // The ink: every pixel next to the metal (8 ways) that is not metal itself.
  ctx.fillStyle = INK;
  for (let r = -1; r <= h; r++)
    for (let c = -1; c <= w; c++) {
      if (on(c, r)) continue;
      let near = false;
      for (let dr = -1; dr <= 1 && !near; dr++) for (let dc = -1; dc <= 1 && !near; dc++) near = on(c + dc, r + dr);
      if (near) ctx.fillRect(ox + c * scale, oy + r * scale, scale, scale);
    }
  ctx.fillStyle = name === EXIT_KEY ? GOLD : IRON;
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) if (on(c, r)) ctx.fillRect(ox + c * scale, oy + r * scale, scale, scale);
}
