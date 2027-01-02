/**
 * The pixel fire that burns along the top of the Rage bar (docs/plans/rage.md), higher and hotter the fuller it is: a small grid of heat, each
 * cell taking the heat of the one under it, less a little, blown a cell sideways at random. Render only, so its randomness is its own.
 */
export const FIRE_WIDTH = 112;
export const FIRE_HEIGHT = 22;
/** The hottest a cell gets; 0 is no fire. */
export const FIRE_HOTTEST = 36;

/** From white-hot down to a dying ember: [from this heat up, red, green, blue]. */
const COLOURS: readonly (readonly [number, number, number, number])[] = [
  [34, 255, 246, 214],
  [29, 255, 213, 106],
  [23, 255, 158, 40],
  [17, 232, 98, 28],
  [11, 196, 48, 30],
  [6, 130, 24, 22],
  [2, 74, 14, 20],
];
/** The colour of each heat a cell can have (undefined: no fire). */
const COLOUR_OF = Array.from({ length: 256 }, (_, heat) => COLOURS.find(([from]) => heat >= from));

/** How hot the fire burns under a bar `fill` (0 to 1) full, 0 to 1: none in a near-empty bar, a jump once the Special is `ready`. */
export function fireHeat(fill: number, ready: boolean): number {
  if (fill < 0.12) return 0;
  return ready ? Math.min(1, 0.62 + 0.38 * fill) : 0.2 + 0.5 * fill;
}

/** One step of the fire in `cells` (row 0 on top), fed along its bottom row over the bar's filled part (`fill`) at `heat`. Mutates `cells`. */
export function stepFire(cells: Uint8Array, fill: number, heat: number, random: () => number): void {
  const w = FIRE_WIDTH;
  const base = (FIRE_HEIGHT - 1) * w;
  const lit = Math.round(fill * w);
  for (let x = 0; x < w; x++) cells[base + x] = x < lit && heat > 0 ? Math.round(FIRE_HOTTEST * heat * (0.7 + 0.3 * random())) : 0;
  for (let y = 0; y < FIRE_HEIGHT - 1; y++) {
    for (let x = 0; x < w; x++) {
      const from = x + Math.floor(random() * 3) - 1;
      const under = from < 0 || from >= w ? 0 : cells[(y + 1) * w + from]!;
      cells[y * w + x] = Math.max(0, under - Math.floor(random() * 5));
    }
  }
}

/** The least time (ms) between two steps: about 22 a second, a pixel-art flicker. */
const STEP_MS = 45;

export class RageFire {
  readonly canvas = document.createElement('canvas');
  private readonly cells = new Uint8Array(FIRE_WIDTH * FIRE_HEIGHT);
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly image: ImageData | null;
  private last = 0;
  private out = true;

  constructor() {
    this.canvas.width = FIRE_WIDTH;
    this.canvas.height = FIRE_HEIGHT;
    this.canvas.className = 'hud-rage-fire';
    this.ctx = this.canvas.getContext('2d');
    this.image = this.ctx?.createImageData(FIRE_WIDTH, FIRE_HEIGHT) ?? null;
  }

  /** Burns on to `now` (ms); a fire that has gone out draws nothing more. */
  update(now: number, fill: number, heat: number): void {
    if (!this.ctx || !this.image || now - this.last < STEP_MS || (this.out && heat === 0)) return;
    this.last = now;
    stepFire(this.cells, fill, heat, Math.random);
    const { data } = this.image;
    let burning = false;
    for (let i = 0; i < this.cells.length; i++) {
      const c = COLOUR_OF[this.cells[i]!];
      data[i * 4 + 3] = c ? 255 : 0;
      if (!c) continue;
      burning = true;
      data[i * 4] = c[1];
      data[i * 4 + 1] = c[2];
      data[i * 4 + 2] = c[3];
    }
    this.out = !burning;
    this.ctx.putImageData(this.image, 0, 0);
  }
}
