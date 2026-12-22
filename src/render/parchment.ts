/**
 * The look of the Delver maps (the minimap and the Floor Map, issue #162): a plan inked on parchment, as low-resolution pixel art like the
 * rest of the game. Each map is painted on a small canvas, one map pixel to one of the game's pixels (`--px`), and shown scaled up with
 * `image-rendering: pixelated`: flat colours, dithered shading, a 1-pixel ink line and a bitmap font, so nothing is smoothed. Render only.
 */

/** The paper's shades, lightest (its middle) to darkest (its browned edge), dithered into one another. */
const PAPER_SHADES = ['#efe0b4', '#e2cc98', '#d4b77f', '#c09c64'] as const;
/** The paper colour a label's halo is drawn in. */
export const PAPER = PAPER_SHADES[0];
/** A fleck on the paper. */
const FLECK = '#a8844f';
/** The ink the plan, the labels and the outlines are drawn in, and the paler ink of a spent or sealed place. */
export const INK = '#3e2614';
export const INK_FADED = '#9a7a52';
/** A Passage's floor, and an unexplored doorway's stub (which dithers away from it into the paper). */
export const PASSAGE = '#d8c08a';
/** A Hall's floor, washed by its kind. */
const HALL: Readonly<Record<string, string>> = {
  default: '#dec692',
  rest: '#e2b07c',
  treasure: '#e8cf6c',
  boss: '#d8907c',
  stairs: '#b4bea0',
  entrance: '#bfc890',
};
/** The local Player's arrow, the party's, and an enemy's dot. */
export const ME = '#c42a1c';
export const ALLY = '#2a6ea8';
export const ENEMY = '#7a1410';

export function hallColour(kind: string | undefined): string {
  return HALL[(kind ?? '').toLowerCase()] ?? HALL.default!;
}

/** The 4 × 4 ordered-dither threshold of pixel (x, y), in 0 to 1. */
export function bayer(x: number, y: number): number {
  const m = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  return (m[(y & 3) * 4 + (x & 3)]! + 0.5) / 16;
}

/** A fixed hash of pixel (x, y) in 0 to 1, so the paper's flecks are the same every frame. */
function hash(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) ^ 0x5bd1e995;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const papers = new Map<number, HTMLCanvasElement>();

/** A sheet of parchment `n` pixels square, made once per size: lightest in the middle, browning in dithered steps to its edge, flecked. */
export function paperSheet(n: number): HTMLCanvasElement {
  const made = papers.get(n);
  if (made) return made;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d')!;
  const rgb = PAPER_SHADES.map((s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)));
  const fleck = [1, 3, 5].map((i) => parseInt(FLECK.slice(i, i + 2), 16));
  const img = g.createImageData(n, n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const dx = (x + 0.5) / n - 0.5;
      const dy = (y + 0.5) / n - 0.5;
      // Distance from the middle, squarish so the corners brown most; a little noise so the bands' edges wander.
      const d = Math.min(1, Math.max(0, (Math.hypot(dx, dy) * 2 - 0.35) / 0.95 + (hash(x >> 2, y >> 2) - 0.5) * 0.25));
      const shade = Math.min(PAPER_SHADES.length - 1, Math.floor(d * (PAPER_SHADES.length - 1) + bayer(x, y)));
      const col = hash(x, y) < 0.012 ? fleck : rgb[shade]!;
      const o = (y * n + x) * 4;
      img.data[o] = col[0]!;
      img.data[o + 1] = col[1]!;
      img.data[o + 2] = col[2]!;
      img.data[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  // A double ink frame: a line round the edge and a thinner-looking dotted one inside it.
  g.fillStyle = INK;
  g.fillRect(0, 0, n, 1);
  g.fillRect(0, n - 1, n, 1);
  g.fillRect(0, 0, 1, n);
  g.fillRect(n - 1, 0, 1, n);
  for (let k = 2; k < n - 2; k += 2) {
    g.fillRect(k, 2, 1, 1);
    g.fillRect(k, n - 3, 1, 1);
    g.fillRect(2, k, 1, 1);
    g.fillRect(n - 3, k, 1, 1);
  }
  papers.set(n, c);
  return c;
}

/** A rect in map pixels, corners in any order. */
export interface PixelRect {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** `r` snapped to whole pixels, as x, y, width and height (at least a pixel each way). */
function snap(r: PixelRect): [number, number, number, number] {
  const x = Math.round(Math.min(r.x0, r.x1));
  const y = Math.round(Math.min(r.y0, r.y1));
  return [x, y, Math.max(1, Math.round(Math.max(r.x0, r.x1)) - x), Math.max(1, Math.round(Math.max(r.y0, r.y1)) - y)];
}

/** A shape of the plan in map pixels: a rect, or (free Brushes, Stage 10) a polygon, `outline`, its corners in order, the rect its bounds. */
export interface PlanShape extends PixelRect {
  readonly outline?: readonly { readonly x: number; readonly y: number }[];
}

/**
 * The pixels of the polygon `ps`, as runs [x, y, width] by row: a pixel is inside when its middle is, the edges rounded as `snap` rounds a
 * rect's, so a polygon and a rect that share an edge meet with no seam. By pixels, not a canvas path, which is smoothed.
 */
function polygonRows(ps: readonly { readonly x: number; readonly y: number }[]): [number, number, number][] {
  const ys = ps.map((p) => p.y);
  const rows: [number, number, number][] = [];
  for (let y = Math.round(Math.min(...ys)); y < Math.round(Math.max(...ys)); y++) {
    const mid = y + 0.5;
    const cuts: number[] = [];
    ps.forEach((a, k) => {
      const b = ps[(k + 1) % ps.length]!;
      if (a.y <= mid !== b.y <= mid) cuts.push(a.x + ((b.x - a.x) * (mid - a.y)) / (b.y - a.y));
    });
    // A run between each two sides it crosses: one in a convex polygon, more where a cavern's rock juts in (free Brushes, Stage 11c).
    cuts.sort((p, q) => p - q);
    for (let k = 0; k + 1 < cuts.length; k += 2) {
      const x = Math.round(cuts[k]!);
      const w = Math.round(cuts[k + 1]!) - x;
      if (w > 0) rows.push([x, y, w]);
    }
  }
  return rows;
}

/** The ink line round `r`'s outside, one pixel wide: a rect's with its corners, a polygon's the pixels beside and above and below its own. */
function inkShape(g: CanvasRenderingContext2D, r: PlanShape): void {
  if (!r.outline) {
    const [x, y, w, h] = snap(r);
    g.fillRect(x - 1, y - 1, w + 2, h + 2);
    return;
  }
  for (const [x, y, w] of polygonRows(r.outline)) {
    g.fillRect(x - 1, y, w + 2, 1);
    g.fillRect(x, y - 1, w, 3);
  }
}

/** `r`'s floor in the current fill style. */
function fillShape(g: CanvasRenderingContext2D, r: PlanShape): void {
  if (!r.outline) g.fillRect(...snap(r));
  else for (const [x, y, w] of polygonRows(r.outline)) g.fillRect(x, y, w, 1);
}

/**
 * The plan: every Passage and Hall shape outlined in a 1-pixel ink line round its outside, then all filled, Passages first, so where shapes touch
 * (a Passage at its doorway, a shaped Hall's bands) the fills cover the line between them and the plan has one outline, on its outside.
 */
export function paintPlan(g: CanvasRenderingContext2D, passages: readonly PlanShape[], halls: readonly (PlanShape & { readonly kind?: string })[]): void {
  g.fillStyle = INK;
  for (const r of [...passages, ...halls]) inkShape(g, r);
  g.fillStyle = PASSAGE;
  for (const r of passages) fillShape(g, r);
  for (const r of halls) {
    g.fillStyle = hallColour(r.kind);
    fillShape(g, r);
  }
}

/**
 * An unexplored doorway's stub, painted after `paintPlan`: an opening cut in its Hall's ink outline, then Passage floor between two ink walls,
 * both dithering away into the paper from its edge `from` (the side against its Hall), so a doorway reads as a corridor running off into the
 * unknown.
 */
export function paintStub(g: CanvasRenderingContext2D, r: PixelRect, from: 'top' | 'bottom' | 'left' | 'right'): void {
  const [x, y, w, h] = snap(r);
  const across = from === 'top' || from === 'bottom' ? w : h;
  const length = from === 'top' || from === 'bottom' ? h : w;
  // Pixel `k` along the stub from its Hall and `i` across it (-1 and `across`: its walls).
  const at = (k: number, i: number): [number, number] =>
    from === 'top' ? [x + i, y + k] : from === 'bottom' ? [x + i, y + h - 1 - k] : from === 'left' ? [x + k, y + i] : [x + w - 1 - k, y + i];
  for (let k = 0; k < length; k++) {
    const t = k / length;
    for (let i = -1; i <= across; i++) {
      const [px, py] = at(k, i);
      // The first row is the Hall's outline: always opened (floor) and walled, so the doorway shows however short the stub is drawn.
      if (k > 0 && bayer(px, py) < t) continue;
      g.fillStyle = i < 0 || i === across ? INK : PASSAGE;
      g.fillRect(px, py, 1, 1);
    }
  }
}

/**
 * A diagonal doorway's stub (free Brushes, Stage 12): as `paintStub`, at any angle: from the pixel point `from` (the middle of its end on its Hall) to `to`, `half` pixels
 * each way of that line, its floor between two ink walls, both fading away from `from`.
 */
export function paintSlantStub(g: CanvasRenderingContext2D, from: { readonly x: number; readonly y: number }, to: { readonly x: number; readonly y: number }, half: number): void {
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  const length = Math.hypot(dx, dy);
  if (length === 0) return;
  const reach = half + 1;
  for (let py = Math.floor(Math.min(from.y, to.y) - reach); py <= Math.ceil(Math.max(from.y, to.y) + reach); py++) {
    for (let px = Math.floor(Math.min(from.x, to.x) - reach); px <= Math.ceil(Math.max(from.x, to.x) + reach); px++) {
      const along = ((px + 0.5 - from.x) * dx + (py + 0.5 - from.y) * dy) / length;
      const across = Math.abs((px + 0.5 - from.x) * dy - (py + 0.5 - from.y) * dx) / length;
      if (along < -0.5 || along > length || across > reach) continue;
      const wall = across > half;
      // The first pixel along is the Hall's outline: always opened, as `paintStub`'s first row. A wall on a diagonal meets only a few of the
      // dither's cells, and could go whole: it is solid for its first half, then dashed.
      if (wall ? along > length / 2 && Math.floor(along / 2) % 2 === 1 : along > 0.7 && bayer(px, py) < along / length) continue;
      g.fillStyle = wall ? INK : PASSAGE;
      g.fillRect(px, py, 1, 1);
    }
  }
}

/** A bitmap font, 5 pixels tall: each glyph its rows, '#' inked. */
const GLYPHS: Readonly<Record<string, readonly string[]>> = {
  A: ['.#.', '#.#', '###', '#.#', '#.#'],
  B: ['##.', '#.#', '##.', '#.#', '##.'],
  C: ['.##', '#..', '#..', '#..', '.##'],
  D: ['##.', '#.#', '#.#', '#.#', '##.'],
  E: ['###', '#..', '##.', '#..', '###'],
  F: ['###', '#..', '##.', '#..', '#..'],
  G: ['.##', '#..', '#.#', '#.#', '.##'],
  H: ['#.#', '#.#', '###', '#.#', '#.#'],
  I: ['###', '.#.', '.#.', '.#.', '###'],
  J: ['..#', '..#', '..#', '#.#', '.#.'],
  K: ['#.#', '#.#', '##.', '#.#', '#.#'],
  L: ['#..', '#..', '#..', '#..', '###'],
  M: ['#...#', '##.##', '#.#.#', '#...#', '#...#'],
  N: ['#..#', '##.#', '#.##', '#..#', '#..#'],
  O: ['.#.', '#.#', '#.#', '#.#', '.#.'],
  P: ['##.', '#.#', '##.', '#..', '#..'],
  Q: ['.#.', '#.#', '#.#', '##.', '.##'],
  R: ['##.', '#.#', '##.', '#.#', '#.#'],
  S: ['.##', '#..', '.#.', '..#', '##.'],
  T: ['###', '.#.', '.#.', '.#.', '.#.'],
  U: ['#.#', '#.#', '#.#', '#.#', '###'],
  V: ['#.#', '#.#', '#.#', '#.#', '.#.'],
  W: ['#...#', '#...#', '#.#.#', '##.##', '#...#'],
  X: ['#.#', '#.#', '.#.', '#.#', '#.#'],
  Y: ['#.#', '#.#', '.#.', '.#.', '.#.'],
  Z: ['###', '..#', '.#.', '#..', '###'],
  '(': ['.#', '#.', '#.', '#.', '.#'],
  ')': ['#.', '.#', '.#', '.#', '#.'],
  ' ': ['..', '..', '..', '..', '..'],
};

/** Whether the bitmap font has a glyph for every character of `text` (any case). */
export function canLetter(text: string): boolean {
  return [...text.toUpperCase()].every((ch) => ch in GLYPHS);
}

/** The inked pixels of `text` in the bitmap font (upper-cased; a letter it lacks is skipped), and its width. */
export function textPixels(text: string): { readonly width: number; readonly dots: readonly (readonly [number, number])[] } {
  const dots: [number, number][] = [];
  let x = 0;
  for (const ch of text.toUpperCase()) {
    const rows = GLYPHS[ch];
    if (!rows) continue;
    rows.forEach((row, y) => [...row].forEach((c, i) => c === '#' && dots.push([x + i, y])));
    x += rows[0]!.length + 1;
  }
  return { width: Math.max(0, x - 1), dots };
}

/**
 * `text` in the bitmap font, `scale` pixels to its pixel, centred on (cx, cy) (`inside`: moved in to lie wholly inside the paper's frame), with a
 * 1-pixel halo of paper round it so it reads across the plan.
 */
export function paintText(g: CanvasRenderingContext2D, text: string, cx: number, cy: number, scale: number, colour: string, inside = false): void {
  const { width, dots } = textPixels(text);
  const n = g.canvas.width;
  const w = width * scale;
  const keep = (v: number, size: number) => (inside ? Math.max(5, Math.min(n - 5 - size, v)) : v);
  const x0 = keep(Math.round(cx - w / 2), w);
  const y0 = keep(Math.round(cy - (5 * scale) / 2), 5 * scale);
  g.fillStyle = PAPER;
  for (const [x, y] of dots) g.fillRect(x0 + x * scale - 1, y0 + y * scale - 1, scale + 2, scale + 2);
  g.fillStyle = colour;
  for (const [x, y] of dots) g.fillRect(x0 + x * scale, y0 + y * scale, scale, scale);
}

/**
 * An arrow at (cx, cy) pointing along the unit (dx, dy), `r` pixels from its middle to its tip: every pixel whose middle lies inside it filled,
 * and each pixel beside one of those outlined in `outline`, so its edge is a clean 1-pixel line.
 */
export function paintArrow(g: CanvasRenderingContext2D, cx: number, cy: number, dx: number, dy: number, r: number, fill: string, outline: string): void {
  const pts = [
    [cx + dx * r, cy + dy * r],
    [cx - dx * r * 0.6 - dy * r * 0.6, cy - dy * r * 0.6 + dx * r * 0.6],
    [cx - dx * r * 0.2, cy - dy * r * 0.2],
    [cx - dx * r * 0.6 + dy * r * 0.6, cy - dy * r * 0.6 - dx * r * 0.6],
  ] as const;
  const inside = (x: number, y: number): boolean => {
    let odd = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i]!;
      const [xj, yj] = pts[j]!;
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) odd = !odd;
    }
    return odd;
  };
  const x0 = Math.floor(cx - r) - 2;
  const y0 = Math.floor(cy - r) - 2;
  const n = Math.ceil(r * 2) + 5;
  const fillIn = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) fillIn[j * n + i] = inside(x0 + i + 0.5, y0 + j + 0.5) ? 1 : 0;
  const at = (i: number, j: number): number => (i < 0 || j < 0 || i >= n || j >= n ? 0 : fillIn[j * n + i]!);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      if (at(i, j)) g.fillStyle = fill;
      else if (at(i - 1, j) || at(i + 1, j) || at(i, j - 1) || at(i, j + 1)) g.fillStyle = outline;
      else continue;
      g.fillRect(x0 + i, y0 + j, 1, 1);
    }
  }
}

/** Fills the polygon `ps` (pixels) in the current fill style: a free lava pool on the minimap and the Floor Map. */
export function fillPolygon(ctx: { beginPath(): void; moveTo(x: number, y: number): void; lineTo(x: number, y: number): void; closePath(): void; fill(): void }, ps: readonly { readonly x: number; readonly y: number }[]): void {
  if (ps.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(ps[0]!.x, ps[0]!.y);
  for (const p of ps.slice(1)) ctx.lineTo(p.x, p.y);
  ctx.closePath();
  ctx.fill();
}
