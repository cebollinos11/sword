/**
 * The pixel art of the Run's icons (`icons.ts`): every Relic, Consumable, Weapon, Throwable, Upgrade and Special drawn on a 64x64
 * grid in one fixed 32-colour palette, in the old-school RPG item-icon style. Every icon is built from the same few parts, so the
 * set reads as one family:
 *
 * - A part is a silhouette (polygons, circles, capsules) in one Material, a ramp of palette colours from dark to light.
 * - Each part is shaded by the same light, from the top left, off a height field built from its own silhouette ('bevel' for flat
 *   forged things, 'round' for bars, balls and bottles), quantised to its ramp: no gradients, no dithering.
 * - Each part is ringed in the dark ink as it is laid, so parts read apart, and the finished icon gets an ink outline all round.
 * - Weapons lie on the same diagonal, grip at the bottom left and point at the top right; Relics face the viewer.
 *
 * Pure: no DOM, no imports. `icons.ts` turns a grid into an SVG and a texture. Render-only (ADR 0001).
 */

/** The side of an icon's grid, in pixels. */
export const ICON_SIZE = 64;
const N = ICON_SIZE;

/** The palette, by index: every icon uses only these colours. 0 is the ink of the outlines. */
export const PALETTE = [
  '#140c1c', // 0 ink
  // 1-5 steel
  '#2c3347', '#4d5870', '#7b88a1', '#aebbcc', '#e6eef5',
  // 6-9 gold
  '#6e3b0e', '#a8641a', '#dda032', '#f8d65a',
  // 10 cream: the top highlight of gold, bone and parchment
  '#fff4c4',
  // 11-14 wood and leather
  '#3a2016', '#623722', '#8f5a33', '#bb844e',
  // 15-18 red
  '#4e1020', '#8e2030', '#cc3a34', '#f07050',
  // 19-22 green
  '#183c2a', '#2f6e3a', '#5aa548', '#a8d868',
  // 23-26 blue
  '#1a2050', '#2a4a96', '#3f80d0', '#86c0f0',
  // 27-29 bone and parchment
  '#7a6650', '#b49a72', '#dccaa0',
  // 30-31 rose: a Crescent Wave's light
  '#c22f96', '#ff8adc',
] as const;

const INK = 0;
const S = [1, 2, 3, 4, 5] as const;
const G = [6, 7, 8, 9] as const;
const CREAM = 10;
const W = [11, 12, 13, 14] as const;
const R = [15, 16, 17, 18] as const;
const GR = [19, 20, 21, 22] as const;
const B = [23, 24, 25, 26] as const;
const BN = [27, 28, 29] as const;
const RS = [30, 31] as const;

/** A ramp of palette indices, dark to light, and the step a flat face takes. */
interface Material {
  readonly ramp: readonly number[];
  readonly mid: number;
}

const STEEL: Material = { ramp: [...S], mid: 2 };
const IRON: Material = { ramp: [S[0], S[1], S[2], S[3]], mid: 1 };
const GOLD: Material = { ramp: [...G, CREAM], mid: 2 };
const WOOD: Material = { ramp: [...W], mid: 2 };
const LEATHER: Material = { ramp: [...W], mid: 1 };
const RED: Material = { ramp: [...R], mid: 2 };
const GREEN: Material = { ramp: [...GR], mid: 2 };
const BLUE: Material = { ramp: [...B, S[4]], mid: 2 };
const BONE: Material = { ramp: [...BN, CREAM], mid: 2 };
const STONE: Material = { ramp: [S[0], S[1], S[2], S[3]], mid: 2 };
const ROSE: Material = { ramp: [R[0], ...RS, S[4]], mid: 2 };
/** White card, its edges yellowed. */
const PAPER: Material = { ramp: [BN[1], BN[2], S[4], CREAM], mid: 2 };
/** The light of a Flurry's cuts. */
const MINT: Material = { ramp: [GR[1], GR[2], GR[3], S[4]], mid: 1 };
/** Fire: the hot end of red into gold. */
const FIRE: Material = { ramp: [R[1], R[2], R[3], G[2], G[3], CREAM], mid: 2 };
const GLASS: Material = { ramp: [B[1], B[2], B[3], S[4]], mid: 2 };

/** A silhouette: 1 where a pixel is in. */
type Mask = Uint8Array;
type Pt = readonly [number, number];

const at = (x: number, y: number) => y * N + x;
const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < N && y < N;

/** The pixels whose centres pass `test`. */
function maskOf(test: (x: number, y: number) => boolean): Mask {
  const m = new Uint8Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (test(x + 0.5, y + 0.5)) m[at(x, y)] = 1;
  return m;
}

function poly(pts: readonly Pt[]): Mask {
  return maskOf((x, y) => {
    let inPoly = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i]!;
      const [xj, yj] = pts[j]!;
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inPoly = !inPoly;
    }
    return inPoly;
  });
}

const ellipse = (cx: number, cy: number, rx: number, ry: number): Mask => maskOf((x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1);
const circle = (cx: number, cy: number, r: number): Mask => ellipse(cx, cy, r, r);
const rect = (x0: number, y0: number, w: number, h: number): Mask => maskOf((x, y) => x >= x0 && x <= x0 + w && y >= y0 && y <= y0 + h);

/** A capsule: every point within `r` of the segment. */
function seg(a: Pt, b: Pt, r: number): Mask {
  const [ax, ay] = a;
  const dx = b[0] - ax;
  const dy = b[1] - ay;
  const len2 = dx * dx + dy * dy || 1;
  return maskOf((x, y) => {
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2));
    return (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2 <= r * r;
  });
}

/** A thick quadratic curve from `a` through control `c` to `b`, its radius easing from `r0` to `r1`. */
function bend(a: Pt, c: Pt, b: Pt, r0: number, r1 = r0): Mask {
  const out = new Uint8Array(N * N);
  const steps = 24;
  let prev: Pt = a;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const p: Pt = [(1 - t) ** 2 * a[0] + 2 * (1 - t) * t * c[0] + t * t * b[0], (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * c[1] + t * t * b[1]];
    or(out, seg(prev, p, r0 + (r1 - r0) * t));
    prev = p;
  }
  return out;
}

function or(into: Mask, m: Mask): Mask {
  for (let i = 0; i < into.length; i++) into[i] = into[i]! | m[i]!;
  return into;
}
const union = (...ms: Mask[]): Mask => ms.reduce((acc, m) => or(acc, m), new Uint8Array(N * N));
const minus = (a: Mask, b: Mask): Mask => a.map((v, i) => (b[i] ? 0 : v));
const meet = (a: Mask, b: Mask): Mask => a.map((v, i) => v & b[i]!);

/** A frame along a direction: `(u, v)` is `u` along the angle (degrees, y down) and `v` across it, from the origin. */
type Frame = (u: number, v: number) => Pt;
function frame(ox: number, oy: number, deg: number): Frame {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return (u, v) => [ox + u * c - v * s, oy + u * s + v * c];
}
const fpoly = (f: Frame, pts: readonly Pt[]) => poly(pts.map(([u, v]) => f(u, v)));

/** The light: from the top left and in front. */
const LIGHT = (() => {
  const v = [-1, -1.1, 1.5];
  const l = Math.hypot(v[0]!, v[1]!, v[2]!);
  return v.map((c) => c / l) as [number, number, number];
})();

interface PartOptions {
  /** How the part bulges: 'bevel' is flat with sloped rims, 'round' swells to its middle, 'flat' is one colour. */
  readonly shade?: 'bevel' | 'round' | 'flat';
  /** How deep, in pixels, the rim or the swell reaches in. */
  readonly depth?: number;
  /** Ring the part in ink as it is laid (default true). */
  readonly outline?: boolean;
  /** Shift every step of the part darker (negative) or lighter. */
  readonly tone?: number;
}

/** An icon being drawn: palette index + 1 per pixel, 0 for clear. */
class Canvas {
  readonly g = new Uint8Array(N * N);

  set(x: number, y: number, c: number): void {
    if (inside(x, y)) this.g[at(x, y)] = c + 1;
  }

  /** One pixel of colour `c`, only where the icon already has paint. */
  dot(x: number, y: number, c: number): void {
    if (inside(x, y) && this.g[at(x, y)]) this.g[at(x, y)] = c + 1;
  }

  /** A one-pixel line of colour `c` (only over paint unless `bare`). */
  line(a: Pt, b: Pt, c: number, bare = false): void {
    let x0 = Math.floor(a[0]);
    let y0 = Math.floor(a[1]);
    const x1 = Math.floor(b[0]);
    const y1 = Math.floor(b[1]);
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      if (bare) this.set(x0, y0, c);
      else this.dot(x0, y0, c);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x0 += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y0 += sy;
      }
    }
  }

  /** Paint a mask in one colour, with no ring. */
  fill(m: Mask, c: number): void {
    for (let i = 0; i < m.length; i++) if (m[i]) this.g[i] = c + 1;
  }

  /** Lay a part: ring it in ink, then shade its silhouette in its Material by the light. */
  part(m: Mask, mat: Material, o: PartOptions = {}): void {
    if (o.outline ?? true) this.fill(ring(m), INK);
    const shade = o.shade ?? 'bevel';
    const depth = o.depth ?? 2;
    const tone = o.tone ?? 0;
    const top = mat.ramp.length - 1;
    if (shade === 'flat') {
      this.fill(m, mat.ramp[Math.max(0, Math.min(top, mat.mid + tone))]!);
      return;
    }
    const h = heights(m, depth, shade);
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const i = at(x, y);
        if (!m[i]) continue;
        const hx = (hAt(h, x + 1, y) - hAt(h, x - 1, y)) / 2;
        const hy = (hAt(h, x, y + 1) - hAt(h, x, y - 1)) / 2;
        const l = Math.hypot(hx, hy, 1);
        const lit = (-hx * LIGHT[0] - hy * LIGHT[1] + LIGHT[2]) / l - LIGHT[2];
        const step = lit > 0 ? Math.round(lit * 7) : Math.round(lit * 4.2);
        this.g[i] = mat.ramp[Math.max(0, Math.min(top, mat.mid + step + tone))]! + 1;
      }
  }

  /** Close the icon: ink round everything that is painted. */
  finish(): Uint8Array {
    const painted = this.g.map((v) => (v ? 1 : 0));
    this.fill(ring(painted), INK);
    return this.g;
  }
}

/** The pixels just outside a mask, by its four sides. */
function ring(m: Mask): Mask {
  const out = new Uint8Array(N * N);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      if (m[at(x, y)]) continue;
      if ((x > 0 && m[at(x - 1, y)]) || (x < N - 1 && m[at(x + 1, y)]) || (y > 0 && m[at(x, y - 1)]) || (y < N - 1 && m[at(x, y + 1)])) out[at(x, y)] = 1;
    }
  return out;
}

/** The height of each pixel of a mask over the flat: from how far it lies from the mask's edge. */
function heights(m: Mask, depth: number, shade: 'bevel' | 'round'): Float32Array {
  const h = new Float32Array(N * N);
  const reach = Math.ceil(depth) + 2;
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      if (!m[at(x, y)]) continue;
      let best = reach;
      for (let dy = -reach; dy <= reach; dy++)
        for (let dx = -reach; dx <= reach; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (inside(xx, yy) && m[at(xx, yy)]) continue;
          best = Math.min(best, Math.hypot(dx, dy));
        }
      const d = Math.min(depth, best - 0.5);
      h[at(x, y)] = shade === 'bevel' ? d : depth * Math.sqrt(1 - (1 - d / depth) ** 2);
    }
  return h;
}
const hAt = (h: Float32Array, x: number, y: number) => (inside(x, y) ? h[at(x, y)]! : 0);

// ---------------------------------------------------------------------------------------------------------------------------
// Shared pieces.

interface SwordSpec {
  /** Where the pommel sits, and the angle the blade points (degrees, y down). */
  readonly at: Pt;
  readonly deg: number;
  /** From the pommel: where the grip ends and the guard starts, and where the tip is. */
  readonly guard: number;
  readonly tip: number;
  /** Half the blade's width at the guard, and near the tip. */
  readonly half: number;
  readonly halfTip?: number;
  /** Half the guard's span, and its thickness. */
  readonly guardHalf: number;
  readonly guardThick?: number;
  readonly pommel?: number;
  readonly guardMat?: Material;
  readonly gripMat?: Material;
  readonly bladeMat?: Material;
  /** Draw the fuller, the groove down the blade. */
  readonly fuller?: boolean;
  /** Wrap the grip in bands. */
  readonly wrap?: boolean;
}

/** A straight sword on its frame: grip, pommel, blade, then the guard across them. */
function sword(c: Canvas, s: SwordSpec): void {
  const f = frame(s.at[0], s.at[1], s.deg);
  const gt = s.guardThick ?? 3.5;
  const halfTip = s.halfTip ?? s.half;
  const gripEnd = s.guard - gt;
  c.part(seg(f(1, 0), f(gripEnd, 0), 1.9), s.gripMat ?? LEATHER, { shade: 'round', depth: 2 });
  if (s.wrap) for (let u = 4; u < gripEnd - 1; u += 3) c.line(f(u, -2), f(u + 1, 2), W[0]);
  c.part(circle(...f(0, 0), s.pommel ?? 3.4), s.guardMat ?? GOLD, { shade: 'round', depth: 3 });
  const pt = s.tip - halfTip * 2.4;
  blade(c, f, [[s.guard - 1, -s.half], [pt, -halfTip], [s.tip, 0], [pt, halfTip], [s.guard - 1, s.half]], s.guard + 1, pt - 3, s.bladeMat ?? STEEL, s.fuller ?? true);
  c.part(fpoly(f, [[gripEnd, -s.guardHalf], [s.guard, -s.guardHalf + 1], [s.guard, s.guardHalf - 1], [gripEnd, s.guardHalf]]), s.guardMat ?? GOLD, { depth: 1.5 });
}

/** The unit step across a frame's axis towards the light: `v` = -1 or +1, whichever faces the top left. */
const toLight = (f: Frame): number => {
  const [ox, oy] = f(0, 0);
  const [vx, vy] = f(0, -1);
  return (vx - ox) * LIGHT[0] + (vy - oy) * LIGHT[1] >= 0 ? -1 : 1;
};

/** The half of the grid on the light side of a frame's axis. */
const lightSide = (f: Frame): Mask => {
  const [ox, oy] = f(0, 0);
  const [vx, vy] = f(0, toLight(f));
  return maskOf((x, y) => (x - ox) * (vx - ox) + (y - oy) * (vy - oy) > 0);
};

/**
 * A blade along a frame, outline `pts` in (u, v): shaded in two flat halves either side of its ridge, the half towards the light
 * a step brighter, with a bright edge on the lit side and a dark groove down the ridge from `from` to `to`.
 */
function blade(c: Canvas, f: Frame, pts: readonly Pt[], from: number, to: number, mat: Material = STEEL, groove = true): void {
  const m = fpoly(f, pts);
  c.part(m, mat, { shade: 'flat', tone: -1 });
  const bright = lightSide(f);
  c.part(meet(m, bright), mat, { shade: 'flat', tone: 1, outline: false });
  // The lit edge: the blade's pixels whose outer neighbour towards the light is ink.
  const lit = mat.ramp[mat.ramp.length - 1]!;
  const [ox, oy] = f(0, 0);
  const [vx, vy] = f(0, toLight(f));
  const sx = Math.sign(Math.round(vx - ox));
  const sy = Math.sign(Math.round(vy - oy));
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      if (!m[at(x, y)] || !bright[at(x, y)]) continue;
      const nx = x + sx;
      const ny = y + sy;
      if (!inside(nx, ny) || !m[at(nx, ny)]) c.set(x, y, lit);
    }
  if (groove) c.line(f(from, 0), f(to, 0), mat.ramp[0]!);
}

/** A four-pointed glint. */
function glint(c: Canvas, x: number, y: number, r = 3): void {
  for (let i = -r; i <= r; i++) {
    c.set(x + i, y, Math.abs(i) === r ? G[3] : CREAM);
    c.set(x, y + i, Math.abs(i) === r ? G[3] : CREAM);
  }
}

/** A heart: two lobes and a point. */
const heart = (cx: number, cy: number, s: number): Mask =>
  union(circle(cx - s * 0.5, cy - s * 0.25, s * 0.56), circle(cx + s * 0.5, cy - s * 0.25, s * 0.56), poly([[cx - s * 1.02, cy - s * 0.05], [cx + s * 1.02, cy - s * 0.05], [cx, cy + s * 1.1]]));

/** A heart `s` big at (u, v) of a frame, its lobes towards the frame's far end. */
const heartAlong = (f: Frame, u: number, s: number, v = 0): Mask =>
  union(circle(...f(u + s * 0.25, v - s * 0.5), s * 0.56), circle(...f(u + s * 0.25, v + s * 0.5), s * 0.56), fpoly(f, [[u + s * 0.05, v - s * 1.02], [u + s * 0.05, v + s * 1.02], [u - s * 1.1, v]]));

/** A small knife pointing along its frame from the origin (the butt of the grip). */
function knife(c: Canvas, f: Frame, len: number, half: number, gripMat = LEATHER): void {
  const grip = len * 0.36;
  c.part(seg(f(0.5, 0), f(grip, 0), 1.6), gripMat, { shade: 'round' });
  blade(c, f, [[grip + 1, -half], [len - half * 2.2, -half], [len, 0], [len - half * 2.2, half], [grip + 1, half]], grip + 2, len - half * 2.5, STEEL, half >= 3);
  c.part(fpoly(f, [[grip - 1, -half - 2.2], [grip + 1.5, -half - 2.2], [grip + 1.5, half + 2.2], [grip - 1, half + 2.2]]), IRON, { depth: 1 });
}

/** Spikes, as triangles from a circle's rim outward. */
function spikes(cx: number, cy: number, r: number, len: number, count: number, turn = 0, half = 2.2): Mask {
  const ms: Mask[] = [];
  for (let i = 0; i < count; i++) {
    const a = turn + (i / count) * Math.PI * 2;
    const ux = Math.cos(a);
    const uy = Math.sin(a);
    ms.push(poly([[cx + ux * (r - 1) - uy * half, cy + uy * (r - 1) + ux * half], [cx + ux * (r + len), cy + uy * (r + len)], [cx + ux * (r - 1) + uy * half, cy + uy * (r - 1) - ux * half]]));
  }
  return union(...ms);
}

/** Draw an icon. */
const draw = (body: (c: Canvas) => void) => (): Uint8Array => {
  const c = new Canvas();
  body(c);
  return c.finish();
};

// ---------------------------------------------------------------------------------------------------------------------------
// Weapons: diagonal, grip at the bottom left, point at the top right.

const DIAG = -45;

export const WEAPON_ART: Readonly<Record<string, () => Uint8Array>> = {
  'Arming Sword': draw((c) => sword(c, { at: [10, 54], deg: DIAG, guard: 16, tip: 63, half: 4, halfTip: 3.2, guardHalf: 10, pommel: 3.8, wrap: true })),
  // A long needle of a blade out of a round golden cup, a bar across it and a bow round the grip.
  Rapier: draw((c) => {
    const f = frame(8, 56, DIAG);
    c.part(minus(circle(...f(8, 0), 9), circle(...f(8, 0), 6)), GOLD, { shade: 'flat', tone: -1 });
    sword(c, { at: [8, 56], deg: DIAG, guard: 17, tip: 74, half: 2.7, halfTip: 1.7, guardHalf: 12, guardThick: 2.6, pommel: 3.6, wrap: true, fuller: false });
    c.part(meet(circle(...f(15, 0), 8.5), fpoly(f, [[15, -10], [26, -10], [26, 10], [15, 10]])), GOLD, { shade: 'round', depth: 5 });
  }),
  // A two-hander upright, seen close up at its hilt with the blade running down off the icon: a long wrapped grip, a wheel
  // pommel, and a wide crossguard with quillons curving down to the blade and a ricasso at the blade's root.
  Longsword: draw((c) => {
    const f = frame(32, 8, 90);
    c.part(seg(f(3, 0), f(26, 0), 3.4), LEATHER, { shade: 'round', depth: 3 });
    for (let u = 6; u < 25; u += 3.2) c.line(f(u, -3.4), f(u + 1.6, 3.4), W[0]);
    c.part(circle(...f(0, 0), 6.2), GOLD, { shade: 'round', depth: 5 });
    c.part(circle(...f(0, 0), 3), GOLD, { shade: 'flat', tone: -1 });
    c.part(circle(...f(-1, -1), 1.3), GOLD, { shade: 'flat', tone: 2, outline: false });
    blade(c, f, [[29, -6.8], [80, -6.8], [80, 6.8], [29, 6.8]], 40, 80);
    // The ricasso: a blunt, square-shouldered root of the blade above the guard.
    c.part(fpoly(f, [[29, -4.4], [37, -4.4], [39, -6.8], [39, 6.8], [37, 4.4], [29, 4.4]]), STEEL, { depth: 1.5, tone: -1 });
    // The crossguard: a straight bar ending in quillons bent towards the blade, each tipped with a knob.
    c.part(union(bend(f(27, -3), f(27, -16), f(32, -22), 2.6, 2), bend(f(27, 3), f(27, 16), f(32, 22), 2.6, 2)), GOLD, { shade: 'round', depth: 2 });
    c.part(circle(...f(32.5, -22.5), 2.8), GOLD, { shade: 'round' });
    c.part(circle(...f(32.5, 22.5), 2.8), GOLD, { shade: 'round' });
    c.part(fpoly(f, [[24, -5], [32, -5], [32, 5], [24, 5]]), GOLD, { depth: 1.5, tone: -1 });
    c.part(circle(...f(28, 0), 2), RED, { shade: 'round', outline: true, tone: 1 });
  }),
  Halberd: draw((c) => {
    const f = frame(6, 58, DIAG);
    c.part(seg(f(0, 0), f(58, 0), 2.2), WOOD, { shade: 'round', depth: 2.5 });
    c.line(f(4, -1), f(56, -1), W[3]);
    c.part(seg(f(-1, 0), f(4, 0), 2.6), IRON, { shade: 'round' });
    // The spike on top.
    blade(c, f, [[54, -2.8], [63, -2], [72, 0], [63, 2], [54, 2.8]], 56, 68, STEEL, false);
    // The axe blade on the left of the haft, its edge bowed out.
    c.part(fpoly(f, [[43, -3], [56, -3], [60, -11], [62, -17], [56, -17.5], [50, -18], [44, -17.5], [39, -17], [40, -10]]), STEEL, { depth: 2.5 });
    c.line(f(42, -15), f(59, -15), S[4]);
    c.fill(circle(...f(49.5, -9), 1.8), INK);
    // The back hook.
    c.part(fpoly(f, [[45, 2], [52, 2], [47, 12], [46, 7]]), STEEL, { depth: 1.5 });
    c.part(fpoly(f, [[40, -3.4], [56, -3.4], [56, 3.4], [40, 3.4]]), IRON, { depth: 1.2 });
    for (const u of [43, 52]) c.part(circle(...f(u, 0), 1.2), STEEL, { shade: 'flat', tone: 2, outline: false });
  }),
  // A short haft in the top left, its chain swinging down in an S to a spiked ball in the bottom right.
  Flail: draw((c) => {
    const f = frame(6, 36, -50);
    c.part(seg(f(0, 0), f(22, 0), 2.8), WOOD, { shade: 'round', depth: 2.5 });
    c.part(seg(f(-1, 0), f(3, 0), 3.2), IRON, { shade: 'round' });
    for (let u = 6; u < 17; u += 3.5) c.line(f(u, -2.8), f(u + 1, 2.8), W[0]);
    c.part(seg(f(19, 0), f(24, 0), 3.4), IRON, { shade: 'round' });
    // The chain: links along an S from the haft's cap to the ball.
    const p0 = f(26, 0);
    const p1: Pt = [52, 2];
    const p2: Pt = [10, 44];
    const p3: Pt = [37, 38];
    const curve = (t: number): Pt => {
      const k = 1 - t;
      return [k ** 3 * p0[0] + 3 * k * k * t * p1[0] + 3 * k * t * t * p2[0] + t ** 3 * p3[0], k ** 3 * p0[1] + 3 * k * k * t * p1[1] + 3 * k * t * t * p2[1] + t ** 3 * p3[1]];
    };
    // Links at even steps along the curve, alternately face-on rings and edge-on bars across the run of the chain.
    const pts: Pt[] = [];
    for (let i = 0; i <= 200; i++) pts.push(curve(i / 200));
    let left = 0;
    let link = 0;
    for (let i = 1; i < pts.length; i++) {
      left -= Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
      if (left > 0) continue;
      left = 4.6;
      const [x, y] = pts[i]!;
      const face = link++ % 2 === 0;
      if (face) c.part(minus(circle(x, y, 2.9), circle(x, y, 1.3)), STEEL, { shade: 'flat', tone: 1 });
      else {
        const [px, py] = pts[Math.max(0, i - 3)]!;
        const a = Math.atan2(y - py, x - px);
        c.part(seg([x - Math.cos(a) * 2.2, y - Math.sin(a) * 2.2], [x + Math.cos(a) * 2.2, y + Math.sin(a) * 2.2], 1.2), STEEL, { shade: 'flat', tone: -1 });
      }
    }
    c.part(spikes(46, 46, 10.5, 5, 8, Math.PI / 8, 2.6), STEEL, { depth: 1.5 });
    c.part(circle(46, 46, 11), IRON, { shade: 'round', depth: 7 });
    c.part(circle(39, 37, 2.4), STEEL, { shade: 'round' });
    for (const [x, y] of [[42, 42], [43, 42], [42, 43]] as Pt[]) c.dot(x, y, S[4]);
  }),
  // A curved dagger: a blade sweeping up to a hooked point, on an ivory grip banded in gold, a flared cup for a guard and a
  // crescent pommel. No crossguard, so it reads apart from the swords.
  Dagger: draw((c) => {
    const f = frame(12, 54, -38);
    // A grip that hooks back at its end, like a bird's head, capped in gold.
    c.part(union(seg(f(6, 0), f(18, 0), 3.2), bend(f(7, 0), f(1, 0), f(-1, 6), 3.2, 2.6)), BONE, { shade: 'round', depth: 3 });
    for (const u of [10, 14]) c.part(fpoly(f, [[u, -3.6], [u + 1.6, -3.6], [u + 1.6, 3.6], [u, 3.6]]), GOLD, { shade: 'flat', tone: 1 });
    c.part(circle(...f(-1, 6.5), 3), GOLD, { shade: 'round' });
    c.part(circle(...f(4, -1), 1.6), RED, { shade: 'flat', tone: 1 });
    // The blade, from its root along a curve bending to the light side.
    const len = 46;
    const bendBy = 15;
    const mid = (t: number) => -bendBy * t * t;
    const half = (t: number) => 6 * (1 - t ** 1.7) + 0.3;
    const top: Pt[] = [];
    const bot: Pt[] = [];
    const ridge: Pt[] = [];
    for (let i = 0; i <= 20; i++) {
      const t = i / 20;
      const u = 20 + t * len;
      top.push(f(u, mid(t) - half(t) * 1.15));
      bot.push(f(u, mid(t) + half(t) * 0.85));
      ridge.push(f(u, mid(t) - half(t) * 0.15));
    }
    const whole = poly([...top, ...bot.reverse()]);
    c.part(whole, STEEL, { shade: 'flat', tone: -1 });
    c.part(meet(whole, poly([...top, ...[...ridge].reverse()])), STEEL, { shade: 'flat', tone: 1, outline: false });
    for (let i = 0; i < top.length - 1; i++) c.line(top[i]!, top[i + 1]!, S[4]);
    for (let i = 1; i < 13; i++) c.line(ridge[i]!, ridge[i + 1]!, S[0]);
    // The guard: a flared gold cup the blade rises from.
    c.part(fpoly(f, [[16, -5], [20, -8], [23, -7.5], [21, 0], [23, 7], [20, 7.5], [16, 5]]), GOLD, { depth: 1.5 });
  }),
  Quarterstaff: draw((c) => {
    const f = frame(6, 58, DIAG);
    c.part(seg(f(3, 0), f(70, 0), 3), WOOD, { shade: 'round', depth: 3 });
    // A grain line along its length.
    c.line(f(8, -1), f(66, -1), W[3]);
    c.part(seg(f(0, 0), f(7, 0), 3.4), IRON, { shade: 'round', depth: 3 });
    c.part(seg(f(66, 0), f(73, 0), 3.4), IRON, { shade: 'round', depth: 3 });
    c.part(seg(f(31, 0), f(42, 0), 3.4), LEATHER, { shade: 'round', depth: 3 });
    for (let u = 32; u < 42; u += 3) c.line(f(u, -3), f(u + 1.5, 3), W[0]);
  }),
  'Sword and Shield': draw((c) => {
    sword(c, { at: [17, 47], deg: DIAG, guard: 12, tip: 56, half: 3, halfTip: 2.6, guardHalf: 8, pommel: 3 });
    c.part(circle(21, 41, 17.5), IRON, { shade: 'round', depth: 4 });
    c.part(circle(21, 41, 14.5), BLUE, { shade: 'round', depth: 9 });
    // A gold band crosses the face.
    c.part(meet(circle(21, 41, 14.5), union(rect(18.5, 24, 5, 34), rect(4, 38.5, 34, 5))), GOLD, { depth: 1.5, outline: false });
    c.part(circle(21, 41, 5.5), STEEL, { shade: 'round', depth: 5 });
    for (const [x, y] of [[21, 25], [21, 56], [5, 41], [36, 41], [10, 30], [32, 30], [10, 52], [32, 52]] as Pt[]) c.set(x, y, S[4]);
  }),
  'Sledge Hammer': draw((c) => {
    const f = frame(8, 58, DIAG);
    c.part(seg(f(0, 0), f(46, 0), 2.6), WOOD, { shade: 'round', depth: 2.5 });
    c.line(f(4, -1), f(44, -1), W[3]);
    c.part(seg(f(-1, 0), f(4, 0), 3), IRON, { shade: 'round' });
    for (let u = 6; u < 18; u += 3) c.line(f(u, -2.6), f(u + 1, 2.6), W[0]);
    c.part(fpoly(f, [[32, -3.6], [42, -3.6], [42, 3.6], [32, 3.6]]), STEEL, { depth: 1.5 });
    // The head across the haft: a forged body with a flared face at each end.
    c.part(fpoly(f, [[40, -11], [54, -11], [54, 11], [40, 11]]), IRON, { depth: 3 });
    c.part(fpoly(f, [[38, -17], [56, -17], [54, -11], [40, -11]]), STEEL, { depth: 2 });
    c.part(fpoly(f, [[40, 11], [54, 11], [56, 17], [38, 17]]), STEEL, { depth: 2 });
    for (const v of [-6, 0, 6]) c.part(circle(...f(47, v), 1.6), STEEL, { shade: 'flat', tone: 2 });
  }),
  'Twin Swords': draw((c) => {
    sword(c, { at: [53, 57], deg: -135, guard: 13, tip: 64, half: 2.6, halfTip: 2.2, guardHalf: 7, pommel: 3, gripMat: WOOD, guardMat: IRON });
    sword(c, { at: [11, 57], deg: DIAG, guard: 13, tip: 64, half: 2.6, halfTip: 2.2, guardHalf: 7, pommel: 3, wrap: true });
  }),
};

/** The generic Weapon: a plain iron blade with a bar guard. */
export const GENERIC_WEAPON_ART = draw((c) =>
  sword(c, { at: [12, 52], deg: DIAG, guard: 14, tip: 58, half: 3.4, guardHalf: 7, bladeMat: IRON, guardMat: IRON, gripMat: WOOD, fuller: false, pommel: 3 }),
);

// ---------------------------------------------------------------------------------------------------------------------------
// Throwables.

export const THROWABLE_ART = {
  // Three throwing knives fanned out, points up.
  dagger: draw((c) => {
    knife(c, frame(20, 58, -110), 40, 2.6, WOOD);
    knife(c, frame(44, 58, -70), 40, 2.6, WOOD);
    knife(c, frame(32, 61, -90), 46, 3, LEATHER);
  }),
  // A javelin slanting up to a leaf-shaped head.
  spear: draw((c) => {
    const f = frame(5, 59, DIAG);
    c.part(seg(f(0, 0), f(56, 0), 2), WOOD, { shade: 'round' });
    c.line(f(3, -1), f(54, -1), W[3]);
    for (let u = 8; u < 16; u += 2.5) c.line(f(u, -2), f(u + 1, 2), W[0]);
    blade(c, f, [[54, -6], [72, 0], [54, 6], [50, 0]], 54, 68);
    c.part(seg(f(46, 0), f(53, 0), 3), IRON, { shade: 'round' });
  }),
  // A four-bladed star around a ring, each blade swept back.
  fuma: draw((c) => {
    const ms: Mask[] = [];
    for (let i = 0; i < 4; i++) {
      const f = frame(32, 32, i * 90 - 45);
      ms.push(fpoly(f, [[4, -8], [29, -4], [9, 8], [3, 4]]));
    }
    c.part(union(...ms), STEEL, { depth: 2.5 });
    c.part(circle(32, 32, 9.5), IRON, { shade: 'round', depth: 5 });
    c.part(circle(32, 32, 3.6), IRON, { shade: 'flat', tone: -1 });
    c.fill(circle(32, 32, 2.2), INK);
  }),
  // An iron grapnel, its claws turned up, on a coiled rope.
  hook: draw((c) => {
    const f = frame(12, 54, DIAG);
    c.part(circle(17, 47, 11), LEATHER, { shade: 'round', depth: 3 });
    c.part(circle(17, 47, 5), LEATHER, { shade: 'flat', tone: -2 });
    c.part(seg(f(6, 0), f(26, 0), 2), LEATHER, { shade: 'round' });
    c.part(seg(f(26, 0), f(54, 0), 3), IRON, { shade: 'round' });
    for (const s of [1, -1]) c.part(fpoly(f, [[56, -2 * s], [60, 2 * s], [54, 13 * s], [38, 18 * s], [48, 9 * s], [52, 2 * s]]), STEEL, { depth: 2 });
  }),
  // A red and gold cannon slanting up, a rocket's nose in its muzzle, a shell bursting over it.
  rocket: draw((c) => {
    const f = frame(8, 58, DIAG);
    // The burst first: rays of three colours round the corner the cannon points to.
    for (let i = 0; i < 12; i++) {
      const g = frame(49, 15, i * 30);
      c.part(seg(g(7, 0), g(i % 2 ? 11 : 15, 0), 1.3), [RED, GOLD, BLUE, GREEN][i % 4]!, { shade: 'flat', tone: 1 });
    }
    c.part(fpoly(f, [[42, -5], [55, 0], [42, 5]]), GOLD, { shade: 'round', depth: 3 });
    c.part(fpoly(f, [[4, -8], [40, -8], [40, 8], [4, 8]]), RED, { shade: 'round', depth: 7 });
    c.part(fpoly(f, [[0, -6], [6, -10], [6, 10], [0, 6]]), GOLD, { depth: 2 });
    c.part(fpoly(f, [[19, -9], [24, -9], [24, 9], [19, 9]]), GOLD, { depth: 2 });
    c.part(fpoly(f, [[36, -9], [43, -12], [43, 12], [36, 9]]), GOLD, { depth: 2 });
  }),
  // A boulder, its faces catching the light, chips breaking off it.
  boulder: draw((c) => {
    c.part(poly([[12, 24], [26, 9], [45, 11], [57, 27], [53, 47], [36, 57], [16, 51], [7, 38]]), STONE, { shade: 'round', depth: 8 });
    c.part(poly([[26, 9], [45, 11], [37, 25], [21, 24]]), STONE, { shade: 'flat', tone: 1 });
    c.part(poly([[37, 25], [57, 27], [53, 47], [41, 42]]), STONE, { shade: 'flat', tone: -1 });
    c.part(poly([[3, 10], [10, 7], [12, 14], [6, 17]]), STONE, { depth: 1.5 });
    c.part(poly([[55, 5], [61, 9], [57, 14]]), STONE, { depth: 1 });
  }),
  // The ace of hearts, sparks flying off its corner.
  card: draw((c) => {
    for (let i = 0; i < 8; i++) {
      const g = frame(47, 14, i * 45);
      c.part(seg(g(5, 0), g(i % 2 ? 11 : 15, 0), 1.4), i % 2 ? GOLD : RED, { shade: 'flat', tone: 1 });
    }
    const f = frame(21, 54, -68);
    c.part(fpoly(f, [[0, -14], [3, -17], [43, -17], [46, -14], [46, 14], [43, 17], [3, 17], [0, 14]]), PAPER, { depth: 2 });
    c.part(heartAlong(f, 23, 10), RED, { shade: 'flat' });
    c.part(heartAlong(f, 38, 4, -11), RED, { shade: 'flat', outline: false });
  }),
} as const;

// ---------------------------------------------------------------------------------------------------------------------------
// Relics and Consumables, by icon id.

export const RELIC_ART: Readonly<Record<string, () => Uint8Array>> = {
  // A whetstone bar with a spark of edge.
  whetstone: draw((c) => {
    // A long block seen from above and in front: its top face, its front face, and its end.
    c.part(poly([[4, 44], [42, 22], [58, 26], [20, 48]]), STONE, { depth: 2, tone: 1 });
    c.part(poly([[4, 44], [20, 48], [20, 56], [4, 52]]), STONE, { shade: 'flat', tone: -1 });
    c.part(poly([[20, 48], [58, 26], [58, 34], [20, 56]]), STONE, { depth: 1.5, tone: -1 });
    c.line([8, 44], [42, 25], S[4]);
    for (const [x, y] of [[20, 40], [28, 37], [36, 31], [44, 30], [30, 41], [12, 46]] as Pt[]) c.dot(x, y, S[1]);
    // A steel edge drawn across it, throwing sparks.
    glint(c, 50, 12, 6);
    glint(c, 38, 8, 2);
    glint(c, 58, 4, 2);
  }),
  // A plated gauntlet, fingers curled.
  gauntlet: draw((c) => {
    c.part(poly([[16, 46], [46, 46], [48, 61], [14, 61]]), LEATHER, { depth: 2 });
    c.part(rect(14, 44, 34, 4), GOLD, { depth: 1.5 });
    c.part(poly([[14, 22], [46, 18], [50, 30], [46, 44], [16, 44]]), STEEL, { depth: 3 });
    // The fingers, each a plated segment over the knuckle.
    for (let i = 0; i < 4; i++) c.part(rect(15 + i * 8, 6 + (i === 0 || i === 3 ? 4 : 0), 7, 16), STEEL, { depth: 2 });
    for (let i = 0; i < 4; i++) c.line([15 + i * 8, 14 + (i === 0 || i === 3 ? 2 : 0)], [22 + i * 8, 14 + (i === 0 || i === 3 ? 2 : 0)], INK);
    // The thumb across the front.
    c.part(poly([[44, 26], [56, 20], [60, 26], [50, 36], [44, 36]]), STEEL, { depth: 2 });
    c.part(circle(30, 33, 3), GOLD, { shade: 'round' });
  }),
  // A breastplate with a gold trim, a ridge and shoulder straps.
  plate: draw((c) => {
    c.part(union(rect(13, 4, 8, 10), rect(43, 4, 8, 10)), LEATHER, { depth: 1.5 });
    const shell = poly([[8, 12], [22, 8], [32, 14], [42, 8], [56, 12], [54, 32], [50, 48], [32, 60], [14, 48], [10, 32]]);
    c.part(shell, STEEL, { shade: 'round', depth: 10 });
    c.part(minus(shell, poly([[11, 15], [22, 11], [32, 17], [42, 11], [53, 15], [51, 32], [47, 46], [32, 57], [17, 46], [13, 32]])), GOLD, { depth: 1, outline: false });
    c.line([32, 18], [32, 54], S[4]);
    c.line([33, 18], [33, 54], S[1]);
    c.part(circle(32, 30, 4), GOLD, { shade: 'round', depth: 4 });
    for (const [x, y] of [[16, 14], [48, 14], [20, 44], [44, 44]] as Pt[]) c.set(x, y, S[4]);
  }),
  // A round shield: steel rim, blue face, gold boss.
  buckler: draw((c) => {
    c.part(circle(32, 32, 28.5), IRON, { shade: 'round', depth: 5 });
    c.part(circle(32, 32, 23.5), BLUE, { shade: 'round', depth: 14 });
    c.part(meet(circle(32, 32, 23.5), union(rect(29, 6, 6, 52), rect(6, 29, 52, 6))), GOLD, { depth: 1.5, outline: false });
    c.part(circle(32, 32, 8), STEEL, { shade: 'round', depth: 8 });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      c.set(Math.floor(32 + Math.cos(a) * 26), Math.floor(32 + Math.sin(a) * 26), S[4]);
    }
  }),
  // A heart charm in a gold setting, on a cord.
  charm: draw((c) => {
    c.part(bend([10, 4], [32, 24], [54, 4], 1.4), LEATHER, { shade: 'flat', tone: 1 });
    c.part(circle(32, 17, 4), GOLD, { shade: 'round' });
    c.fill(circle(32, 17, 1.5), INK);
    c.part(heart(32, 40, 17), GOLD, { shade: 'round', depth: 6 });
    c.part(heart(32, 40, 13), RED, { shade: 'round', depth: 9, outline: false });
    c.part(circle(24, 32, 2.5), RED, { shade: 'flat', tone: 2, outline: false });
    c.set(23, 31, CREAM);
  }),
  // A strap of three daggers tucked in, points up.
  bandolier: draw((c) => {
    for (const [x, y, d] of [[14, 50, -100], [32, 56, -90], [50, 50, -80]] as const) knife(c, frame(x, y, d), 44, 3.2, WOOD);
    c.part(poly([[3, 30], [61, 30], [61, 44], [3, 44]]), LEATHER, { depth: 2 });
    c.line([4, 33], [60, 33], W[3]);
    c.line([4, 41], [60, 41], W[0]);
    for (let x = 6; x < 60; x += 4) c.dot(x, 37, W[3]);
    c.part(minus(rect(41, 28, 12, 18), rect(45, 32, 4, 10)), GOLD, { depth: 1.5 });
    c.part(rect(46, 32, 2, 10), STEEL, { shade: 'flat' });
  }),
  // A single dagger, pointing up, with a gem in its pommel.
  dagger: draw((c) => {
    const f = frame(32, 61, -90);
    c.part(seg(f(4, 0), f(16, 0), 2.6), LEATHER, { shade: 'round' });
    for (let u = 6; u < 15; u += 3) c.line(f(u, -2.6), f(u + 1, 2.6), W[0]);
    blade(c, frame(32, 61, -90), [[19, -6], [46, -4.4], [59, 0], [46, 4.4], [19, 6]], 21, 50);
    c.part(fpoly(f, [[15.5, -14], [19.5, -12], [19.5, 12], [15.5, 14]]), GOLD, { depth: 1.5 });
    c.part(circle(...f(3, 0), 4.6), GOLD, { shade: 'round', depth: 4 });
    c.part(circle(...f(3, 0), 2.2), RED, { shade: 'round', outline: false, tone: 1 });
  }),
  // A leather boot with a steel cuff.
  boots: draw((c) => {
    c.part(poly([[14, 10], [38, 10], [38, 36], [54, 42], [60, 50], [60, 56], [10, 56], [12, 32]]), LEATHER, { shade: 'round', depth: 6 });
    c.part(rect(9, 54, 52, 5), WOOD, { depth: 1, tone: -2 });
    c.part(rect(10, 4, 31, 9), STEEL, { shade: 'round', depth: 4 });
    c.line([16, 24], [34, 24], W[0]);
    c.line([16, 25], [34, 25], W[3]);
    c.part(rect(22, 22, 5, 5), GOLD, { depth: 1 });
    c.line([38, 37], [52, 43], W[3]);
  }),
  // A big curved fang on a cord.
  fang: draw((c) => {
    c.part(seg([20, 8], [44, 8], 2), LEATHER, { shade: 'flat', tone: 1 });
    c.part(union(bend([22, 10], [22, 38], [44, 60], 9, 1.4), poly([[13, 10], [45, 10], [41, 24], [30, 24]])), BONE, { shade: 'round', depth: 8 });
    c.part(rect(14, 6, 32, 6), GOLD, { depth: 1.5 });
    c.line([24, 20], [28, 38], CREAM);
    c.line([36, 38], [42, 52], BN[0]);
  }),
  // A laurel wreath tied with a red ribbon.
  wreath: draw((c) => {
    const leaves: Mask[] = [];
    for (const side of [-1, 1]) {
      for (let i = 0; i < 6; i++) {
        const a = Math.PI / 2 + side * (0.45 + i * 0.42);
        const x = 32 + Math.cos(a) * 21;
        const y = 30 + Math.sin(a) * 23;
        const f = frame(x, y, (a * 180) / Math.PI + side * 70);
        leaves.push(fpoly(f, [[-2, 0], [3, -4], [10, 0], [3, 4]]));
      }
    }
    c.part(bend([16, 54], [4, 18], [26, 6], 1.3), WOOD, { shade: 'flat' });
    c.part(bend([48, 54], [60, 18], [38, 6], 1.3), WOOD, { shade: 'flat' });
    c.part(union(...leaves), GREEN, { shade: 'round', depth: 3 });
    c.part(union(poly([[26, 52], [20, 62], [27, 60], [30, 54]]), poly([[38, 52], [44, 62], [37, 60], [34, 54]])), RED, { depth: 1 });
    c.part(circle(32, 52, 4.4), RED, { shade: 'round' });
  }),
  // A cannon on a wooden carriage.
  cannon: draw((c) => {
    c.part(poly([[8, 42], [42, 34], [46, 46], [12, 52]]), WOOD, { depth: 2 });
    const f = frame(10, 34, -14);
    c.part(fpoly(f, [[0, -7], [40, -5], [40, 5], [0, 7]]), IRON, { shade: 'round', depth: 6 });
    c.part(fpoly(f, [[38, -7], [45, -7], [45, 7], [38, 7]]), IRON, { shade: 'round', depth: 6 });
    c.part(circle(...f(-2, 0), 5), IRON, { shade: 'round', depth: 5 });
    for (const u of [12, 26]) c.part(fpoly(f, [[u, -7], [u + 3, -7], [u + 3, 7], [u, 7]]), GOLD, { depth: 1 });
    c.fill(ellipse(...f(45, 0), 1.5, 3), INK);
    for (const x of [18, 40]) {
      c.part(circle(x, 50, 9), WOOD, { shade: 'round', depth: 3 });
      c.part(circle(x, 50, 3), IRON, { shade: 'round' });
      for (let i = 0; i < 4; i++) c.line([x + Math.cos(i * 0.785) * 3.5, 50 + Math.sin(i * 0.785) * 3.5], [x + Math.cos(i * 0.785) * 7, 50 + Math.sin(i * 0.785) * 7], W[0]);
    }
    c.part(bend([6, 26], [4, 16], [10, 12], 1), WOOD, { shade: 'flat', tone: 1 });
    glint(c, 11, 9, 4);
  }),
  // A pair of round brass-rimmed lenses on a leather strap.
  goggles: draw((c) => {
    c.part(union(seg([4, 30], [12, 30], 3.5), seg([52, 30], [60, 30], 3.5)), LEATHER, { depth: 1.5 });
    c.part(seg([26, 30], [38, 30], 2.4), GOLD, { shade: 'round' });
    for (const x of [19, 45]) {
      c.part(circle(x, 32, 13.5), GOLD, { shade: 'round', depth: 4 });
      c.part(circle(x, 32, 9), GLASS, { shade: 'round', depth: 9 });
      c.line([x - 5, 30], [x - 2, 26], S[4]);
      c.set(x - 5, 29, S[4]);
    }
  }),
  // A horned berserker mask.
  mask: draw((c) => {
    c.part(union(bend([14, 26], [4, 18], [6, 2], 5, 1.2), bend([50, 26], [60, 18], [58, 2], 5, 1.2)), BONE, { shade: 'round', depth: 4 });
    c.part(poly([[12, 18], [52, 18], [54, 38], [44, 56], [32, 62], [20, 56], [10, 38]]), RED, { shade: 'round', depth: 12 });
    c.fill(poly([[16, 30], [28, 34], [27, 38], [18, 36]]), INK);
    c.fill(poly([[48, 30], [36, 34], [37, 38], [46, 36]]), INK);
    c.part(poly([[29, 22], [35, 22], [34, 44], [30, 44]]), RED, { depth: 1, tone: -1 });
    c.fill(rect(22, 49, 20, 2), INK);
    for (let x = 24; x < 41; x += 4) c.fill(rect(x, 47, 1, 6), INK);
    c.part(rect(11, 17, 42, 4), GOLD, { depth: 1 });
  }),
  // A steel shoulder plate: a domed cop over two narrowing lames, gold-trimmed and riveted.
  pauldron: draw((c) => {
    // Each plate's lower edge is a sagging arc; the one above laps over the next, so each lame shows as a curved band.
    const arc = (dy: number) => (x: number) => dy - 12 + 52 * Math.sqrt(Math.max(0, 1 - ((x - 32) / 36) ** 2));
    const below = (dy: number) => maskOf((x, y) => y <= arc(dy)(x));
    for (const k of [2, 1]) {
      const lame = meet(minus(below(9 * k), below(9 * k - 12)), ellipse(32, 30, 28 - 4 * k, 40));
      c.part(lame, STEEL, { shade: 'round', depth: 3, tone: k === 2 ? -1 : 0 });
      for (const dx of [-15 + 4 * k, 0, 15 - 4 * k]) c.part(circle(32 + dx, arc(9 * k)(32 + dx) - 4, 1.7), GOLD, { shade: 'round', depth: 2 });
    }
    // The strap that buckles it on, over the lames.
    c.part(seg([44, 30], [57, 60], 3), LEATHER, { depth: 1.5 });
    c.part(minus(circle(54, 51, 4.6), circle(54, 51, 2.2)), GOLD, { shade: 'round', depth: 2 });
    const cop = meet(below(0), ellipse(32, 30, 29, 28));
    c.part(cop, STEEL, { shade: 'round', depth: 12 });
    c.part(minus(cop, below(-4)), GOLD, { depth: 1.5, outline: false });
    // A raised ridge over the crown.
    c.line([32, 3], [32, 34], S[4]);
    c.line([33, 3], [33, 34], S[1]);
    glint(c, 19, 14, 3);
  }),
  // A round flask of red potion with a cork.
  potion: draw((c) => {
    c.part(rect(26, 3, 12, 8), WOOD, { shade: 'round', depth: 3 });
    const glass = union(rect(25, 10, 14, 12), circle(32, 40, 20));
    c.part(glass, GLASS, { shade: 'round', depth: 4, tone: 1 });
    c.part(meet(circle(32, 40, 17.5), rect(0, 32, 64, 32)), RED, { shade: 'round', depth: 9, outline: false });
    c.line([16, 32], [48, 32], R[3]);
    c.part(seg([21, 30], [23, 25], 1.4), GLASS, { shade: 'flat', outline: false, tone: 2 });
    c.part(circle(22, 37, 1.6), GLASS, { shade: 'flat', outline: false, tone: 2 });
    c.part(rect(24, 10, 16, 3), GLASS, { shade: 'flat', tone: 1 });
  }),
  // A squat, swollen flask of green potion, an arrow up on it: bigger.
  'potion-giant': draw((c) => {
    c.part(rect(22, 2, 20, 9), WOOD, { shade: 'round', depth: 3 });
    const glass = union(rect(21, 10, 22, 12), circle(32, 39, 23));
    c.part(glass, GLASS, { shade: 'round', depth: 4, tone: 1 });
    c.part(meet(circle(32, 39, 20.5), rect(0, 26, 64, 38)), GREEN, { shade: 'round', depth: 9, outline: false });
    c.part(union(poly([[32, 27], [44, 41], [20, 41]]), rect(27, 40, 10, 13)), GOLD, { depth: 2 });
    c.part(rect(20, 10, 24, 3), GLASS, { shade: 'flat', tone: 1 });
  }),
  // A small, slim vial of blue potion, an arrow down on it: smaller.
  'potion-tiny': draw((c) => {
    c.part(rect(26, 8, 12, 8), WOOD, { shade: 'round', depth: 3 });
    c.part(union(rect(26, 15, 12, 14), circle(32, 42, 16)), GLASS, { shade: 'round', depth: 4, tone: 1 });
    c.part(meet(circle(32, 42, 13.5), rect(0, 32, 64, 32)), BLUE, { shade: 'round', depth: 7, outline: false });
    c.part(union(poly([[32, 54], [41, 43], [23, 43]]), rect(28, 34, 8, 10)), GOLD, { depth: 2 });
    c.part(rect(25, 15, 14, 3), GLASS, { shade: 'flat', tone: 1 });
  }),
  // A parchment map with a dotted route to a red X.
  map: draw((c) => {
    const sheet = poly([[6, 12], [22, 6], [42, 12], [58, 6], [58, 52], [42, 58], [22, 52], [6, 58]]);
    c.part(sheet, BONE, { depth: 2 });
    c.part(meet(sheet, poly([[22, 0], [42, 6], [42, 64], [22, 64]])), BONE, { depth: 2, tone: -1, outline: false });
    c.line([22, 7], [22, 52], BN[0]);
    c.line([42, 12], [42, 57], BN[0]);
    // A coast in green and the route in red.
    c.part(union(circle(16, 24, 5), circle(20, 30, 4)), GREEN, { shade: 'flat', outline: false, tone: -1 });
    const route: Pt[] = [[12, 48], [18, 42], [24, 44], [30, 38], [34, 32], [40, 30], [44, 24]];
    for (let i = 0; i < route.length - 1; i++) c.line(route[i]!, route[i + 1]!, R[1]);
    for (let i = 0; i < route.length; i += 2) c.set(...route[i]!, BN[2]);
    c.part(union(seg([45, 14], [53, 22], 1.3), seg([53, 14], [45, 22], 1.3)), RED, { shade: 'flat' });
  }),
  // A grey runestone with a glowing green rune.
  stone: draw((c) => {
    c.part(poly([[14, 58], [10, 30], [16, 12], [30, 4], [46, 8], [54, 24], [54, 46], [50, 58]]), STONE, { shade: 'round', depth: 8 });
    c.part(rect(8, 56, 48, 5), STONE, { depth: 1, tone: -1 });
    const rune = union(seg([32, 16], [32, 48], 1.8), seg([22, 24], [32, 32], 1.8), seg([42, 24], [32, 32], 1.8), seg([24, 44], [40, 44], 1.8));
    c.fill(ring(rune), GR[0]);
    c.part(rune, GREEN, { shade: 'flat', outline: false, tone: 1 });
    c.fill(meet(rune, union(rect(31, 16, 1, 32), rect(24, 44, 16, 0.5))), GR[3]);
    for (const [x, y] of [[18, 40], [44, 16], [46, 50], [20, 18]] as Pt[]) c.dot(x, y, S[0]);
  }),
};

/** The generic Relic: a faceted blue gem. */
export const GENERIC_RELIC_ART = draw((c) => {
  c.part(poly([[16, 12], [48, 12], [58, 26], [32, 58], [6, 26]]), BLUE, { depth: 2 });
  c.part(poly([[16, 12], [24, 12], [20, 26], [6, 26]]), BLUE, { shade: 'flat', tone: 2, outline: false });
  c.part(poly([[24, 12], [40, 12], [44, 26], [20, 26]]), BLUE, { shade: 'flat', tone: 1, outline: false });
  c.part(poly([[6, 26], [20, 26], [32, 58]]), BLUE, { shade: 'flat', tone: 0, outline: false });
  c.part(poly([[44, 26], [58, 26], [32, 58]]), BLUE, { shade: 'flat', tone: -2, outline: false });
  c.line([6, 26], [57, 26], B[0], true);
  glint(c, 22, 18, 3);
});

// ---------------------------------------------------------------------------------------------------------------------------
// Keys (docs/plans/keys.md), by name: an old key lying across the icon, bow at the lower left, bit at the upper right.

/** A key on its diagonal: a ring bow, a shaft and a toothed bit, of `mat`, with `gem` set in the bow. */
function keyArt(c: Canvas, mat: Material, gem: Material): void {
  const f = frame(16, 48, DIAG);
  c.part(circle(16, 48, 12), mat, { shade: 'round', depth: 6 });
  c.part(circle(16, 48, 5), gem, { shade: 'round', depth: 6, outline: false });
  c.part(fpoly(f, [[10, -3.5], [50, -3.5], [50, 3.5], [10, 3.5]]), mat, { depth: 2 });
  c.part(union(fpoly(f, [[36, 3], [42, 3], [42, 13], [36, 13]]), fpoly(f, [[44, 3], [50, 3], [50, 10], [44, 10]])), mat, { depth: 2 });
  c.part(fpoly(f, [[24, -5.5], [28, -5.5], [28, 5.5], [24, 5.5]]), mat, { depth: 1.5, tone: -1 });
  glint(c, 12, 44, 2);
}

export const KEY_ART: Readonly<Record<string, () => Uint8Array>> = {
  // The Exit Key: gold, with a red stone.
  'Exit Key': draw((c) => keyArt(c, GOLD, RED)),
  // The Cell Key: iron, with a green stone.
  'Cell Key': draw((c) => keyArt(c, IRON, GREEN)),
};

// ---------------------------------------------------------------------------------------------------------------------------
// Upgrades, by name.

export const UPGRADE_ART: Readonly<Record<string, () => Uint8Array>> = {
  // A gold ring with a gem: one more Relic worn.
  'Relic Slot': draw((c) => {
    c.part(minus(ellipse(32, 40, 20, 18), ellipse(32, 40, 12.5, 10.5)), GOLD, { shade: 'round', depth: 4 });
    c.part(poly([[24, 14], [40, 14], [44, 22], [32, 30], [20, 22]]), GOLD, { depth: 2 });
    c.part(poly([[22, 6], [42, 6], [46, 14], [32, 26], [18, 14]]), BLUE, { depth: 2 });
    c.line([18, 14], [45, 14], B[0], true);
    glint(c, 26, 9, 2);
  }),
  // A satchel with a flap and buckle: one more slot carried.
  'Pack Slot': draw((c) => {
    c.part(bend([16, 22], [32, -6], [48, 22], 2.6), LEATHER, { depth: 1.5 });
    c.part(poly([[8, 22], [56, 22], [58, 56], [54, 60], [10, 60], [6, 56]]), LEATHER, { shade: 'round', depth: 6, tone: 1 });
    c.part(poly([[6, 20], [58, 20], [56, 38], [32, 44], [8, 38]]), WOOD, { shade: 'round', depth: 4 });
    c.line([10, 24], [54, 24], W[3]);
    c.part(rect(28, 36, 8, 10), GOLD, { depth: 1.5 });
    c.fill(rect(31, 39, 2, 4), INK);
    c.line([12, 52], [52, 52], W[0]);
  }),
  // A raised fist: more damage.
  Strength: draw((c) => {
    c.part(poly([[18, 44], [46, 44], [44, 62], [20, 62]]), RED, { shade: 'round', depth: 6 });
    c.part(poly([[12, 18], [50, 14], [54, 26], [50, 44], [16, 46], [12, 32]]), BONE, { shade: 'round', depth: 8 });
    for (let i = 0; i < 4; i++) c.part(rect(13 + i * 9, 6 + (i === 0 || i === 3 ? 3 : 0), 8, 14), BONE, { shade: 'round', depth: 4 });
    c.part(poly([[40, 26], [56, 22], [58, 32], [46, 38], [40, 36]]), BONE, { shade: 'round', depth: 4 });
    c.line([20, 47], [44, 47], R[0]);
  }),
  // A kite shield with a cross: less damage taken.
  Toughness: draw((c) => {
    const shield = poly([[6, 6], [58, 6], [58, 28], [50, 46], [32, 62], [14, 46], [6, 28]]);
    c.part(shield, IRON, { shade: 'round', depth: 4 });
    const face = poly([[11, 11], [53, 11], [53, 28], [46, 43], [32, 56], [18, 43], [11, 28]]);
    c.part(face, STEEL, { shade: 'round', depth: 12, outline: false, tone: -1 });
    c.part(meet(face, union(rect(28, 0, 8, 64), rect(0, 22, 64, 8))), GOLD, { depth: 2 });
  }),
  // A heart with a plus: more max HP.
  Vigour: draw((c) => {
    c.part(heart(32, 30, 25), RED, { shade: 'round', depth: 12 });
    const plus = union(rect(28, 18, 8, 22), rect(21, 25, 22, 8));
    c.part(plus, BONE, { depth: 1.5 });
    c.part(circle(17, 20, 3), RED, { shade: 'flat', tone: 2, outline: false });
  }),
  // A belt with a buckle and two dagger hilts: one more dagger.
  'Dagger Belt': draw((c) => {
    for (const x of [16, 48]) {
      const f = frame(x, 6, 90);
      c.part(fpoly(f, [[20, -5], [52, -4], [56, 0], [52, 4], [20, 5]]), LEATHER, { depth: 2 });
      c.part(rect(x - 4.5, 46, 9, 3), GOLD, { depth: 1 });
      c.part(seg(f(2, 0), f(14, 0), 2.4), WOOD, { shade: 'round' });
      for (let u = 4; u < 14; u += 3) c.line(f(u, -2.4), f(u + 1, 2.4), W[0]);
      c.part(circle(...f(1, 0), 3.4), IRON, { shade: 'round', depth: 3 });
      c.part(fpoly(f, [[14, -10], [18, -10], [18, 10], [14, 10]]), IRON, { depth: 1.2 });
    }
    c.part(rect(2, 24, 60, 12), LEATHER, { depth: 2, tone: 1 });
    c.line([3, 27], [61, 27], W[3]);
    c.line([3, 33], [61, 33], W[0]);
    c.part(minus(rect(24, 20, 16, 20), rect(29, 25, 6, 10)), GOLD, { depth: 1.5 });
    c.part(rect(31, 25, 2, 10), STEEL, { shade: 'flat' });
  }),
  // A blood drop: heal on a kill.
  Bloodthirst: draw((c) => {
    c.part(union(circle(32, 42, 18), poly([[32, 2], [48, 34], [16, 34]])), RED, { shade: 'round', depth: 14 });
    c.part(bend([22, 38], [21, 48], [30, 53], 1.6), RED, { shade: 'flat', tone: 2, outline: false });
    c.set(28, 22, CREAM);
    c.set(27, 23, R[3]);
  }),
  // A face of fire with a scowl: more Rage earned.
  Fury: draw((c) => {
    c.part(flame(32, 62, 27, 60), RED, { shade: 'round', depth: 6 });
    c.part(flame(32, 61, 19, 42), FIRE, { shade: 'flat', tone: 1, outline: false });
    c.part(poly([[17, 34], [30, 41], [28, 47], [20, 45]]), BONE, { shade: 'flat', tone: 2 });
    c.part(poly([[47, 34], [34, 41], [36, 47], [44, 45]]), BONE, { shade: 'flat', tone: 2 });
    c.fill(rect(25, 41, 3, 4), INK);
    c.fill(rect(36, 41, 3, 4), INK);
    c.part(poly([[23, 57], [27, 52], [37, 52], [41, 57]]), WOOD, { shade: 'flat' });
  }),
  // A gold arrow up through a burst of blue light: a stronger, longer Special.
  'Special Power': draw((c) => {
    c.part(spikes(32, 32, 20, 8, 11, Math.PI / 8, 5), BLUE, { depth: 3 });
    c.part(circle(32, 32, 20), GLASS, { shade: 'round', depth: 8 });
    c.part(poly([[32, 12], [48, 31], [39, 31], [39, 50], [25, 50], [25, 31], [16, 31]]), GOLD, { depth: 3 });
  }),
};

/** The generic Upgrade: a gold arrow up. */
export const GENERIC_UPGRADE_ART = draw((c) => {
  c.part(poly([[32, 4], [58, 32], [44, 32], [44, 60], [20, 60], [20, 32], [6, 32]]), GOLD, { depth: 3 });
});

// ---------------------------------------------------------------------------------------------------------------------------
// Specials (data/specials.json), by name: the move itself, lit in the colour it has in the world (`effectColours.ts`), so none is taken for the
// Weapon it is on.

/** A crescent: what `r` round (cx, cy) keeps once a circle of `cut` radius, `off` away along `deg`, is bitten out of it. */
const crescent = (cx: number, cy: number, r: number, deg: number, off: number, cut: number): Mask =>
  minus(circle(cx, cy, r), circle(...frame(cx, cy, deg)(-off, 0), cut));

/** A flame standing on (cx, by), `w` half wide and `h` high: a round foot, a tall tongue and one licking up at each side. */
const flame = (cx: number, by: number, w: number, h: number): Mask =>
  union(
    ellipse(cx, by - w * 0.8, w, w * 0.8),
    poly([[cx - w, by - w], [cx - w * 1.02, by - h * 0.72], [cx - w * 0.5, by - h * 0.56], [cx - w * 0.05, by - h], [cx + w * 0.42, by - h * 0.56], [cx + w * 0.95, by - h * 0.84], [cx + w, by - w]]),
  );

export const SPECIAL_ART: Readonly<Record<string, () => Uint8Array>> = {
  // A whirling funnel of wind, a staff flung round in it.
  Whirlwind: draw((c) => {
    const f = frame(4, 42, -20);
    // The funnel's coils, the lowest first, each lapping over the one under it.
    for (const [x, y, rx, ry] of [[36, 58, 5, 3], [31, 51, 9, 4], [34, 42, 13, 5], [30, 32, 18, 6], [33, 20, 23, 7], [31, 10, 27, 7]] as const) {
      c.part(ellipse(x, y, rx, ry), GLASS, { shade: 'round', depth: ry });
      c.fill(ellipse(x, y - ry * 0.3, rx * 0.68, ry * 0.36), B[0]);
      if (y !== 32) continue;
      c.part(seg(f(0, 0), f(59, 0), 2.6), WOOD, { shade: 'round', depth: 2.5 });
      c.part(seg(f(0, 0), f(6, 0), 3), IRON, { shade: 'round' });
      c.part(seg(f(53, 0), f(59, 0), 3), IRON, { shade: 'round' });
    }
  }),
  // A sword held point up, its steel alight in blue.
  'Primed Blade': draw((c) => {
    const f = frame(32, 60, -90);
    c.part(fpoly(f, [[16, -11], [42, -10], [61, 0], [42, 10], [16, 11]]), BLUE, { shade: 'flat', tone: -1 });
    c.part(seg(f(1, 0), f(12, 0), 2.6), LEATHER, { shade: 'round' });
    for (let u = 4; u < 12; u += 3) c.line(f(u, -2.6), f(u + 1, 2.6), W[0]);
    blade(c, f, [[15, -5.5], [46, -4.8], [57, 0], [46, 4.8], [15, 5.5]], 18, 48, GLASS);
    c.part(fpoly(f, [[12, -15], [16.5, -13], [16.5, 13], [12, 15]]), GOLD, { depth: 1.5 });
    c.part(circle(...f(1, 0), 3.6), GOLD, { shade: 'round', depth: 3 });
    // Light sparking off it, and rays of it at each side.
    for (const s of [-1, 1]) {
      c.part(seg([32 + s * 17, 34], [32 + s * 24, 37], 1.3), BLUE, { shade: 'flat', tone: 1 });
      c.part(seg([32 + s * 16, 24], [32 + s * 26, 22], 1.3), BLUE, { shade: 'flat', tone: 1 });
      c.part(seg([32 + s * 13, 14], [32 + s * 20, 7], 1.3), BLUE, { shade: 'flat', tone: 1 });
    }
  }),
  // A wide crescent of rose light flying to the upper right, its wake behind it.
  'Crescent Wave': draw((c) => {
    const f = frame(25, 39, DIAG);
    for (const [v, a, b] of [[-13, -8, 9], [0, -22, 12], [13, -8, 9]] as const) c.part(fpoly(f, [[a, v], [b, v - 2.4], [b, v + 2.4]]), ROSE, { shade: 'flat', tone: -1 });
    c.part(crescent(27, 37, 30, DIAG, 15, 30), ROSE, { shade: 'round', depth: 4, tone: -1 });
    c.part(crescent(28, 36, 27.5, DIAG, 11, 28.5), ROSE, { shade: 'flat', outline: false });
    c.part(crescent(29, 35, 25, DIAG, 5.5, 26), ROSE, { shade: 'flat', tone: 1, outline: false });
  }),
  // One sword in three places at once: the cuts before and after it in mint.
  Flurry: draw((c) => {
    for (const deg of [-85, -5, -65, -25]) blade(c, frame(10, 54, deg), [[17, -3.6], [44, -3], [52, 0], [44, 3], [17, 3.6]], 0, 0, MINT, false);
    sword(c, { at: [10, 54], deg: DIAG, guard: 15, tip: 65, half: 4, halfTip: 3.2, guardHalf: 9, pommel: 3.8, wrap: true });
  }),
  // A dagger driven into a heart, drinking from it.
  'Life Link': draw((c) => {
    c.part(heart(28, 36, 23), RED, { shade: 'round', depth: 11 });
    c.part(circle(15, 26, 2.6), RED, { shade: 'flat', tone: 2, outline: false });
    const f = frame(60, 4, 135);
    c.part(seg(f(2, 0), f(13, 0), 2.6), LEATHER, { shade: 'round' });
    for (let u = 5; u < 13; u += 3) c.line(f(u, -2.6), f(u + 1, 2.6), W[0]);
    blade(c, f, [[17, -5], [38, -4.4], [38, 4.4], [17, 5]], 19, 37, STEEL);
    c.part(fpoly(f, [[13, -10], [17, -9], [17, 9], [13, 10]]), GOLD, { depth: 1.5 });
    c.part(circle(...f(1, 0), 3.4), GOLD, { shade: 'round', depth: 3 });
    // The wound's dark lip over the blade, and what runs out of it.
    c.fill(fpoly(f, [[37, -7], [40, -6], [40, 6], [37, 7]]), R[0]);
    c.part(union(circle(51, 54, 4.6), poly([[51, 43], [55, 52], [47, 52]])), RED, { shade: 'round', depth: 4 });
  }),
  // A golden shield giving off light.
  Aegis: draw((c) => {
    for (let i = 0; i < 12; i++) {
      const f = frame(32, 32, i * 30 + 15);
      c.part(fpoly(f, [[18, -4], [i % 2 ? 31 : 28, 0], [18, 4]]), GOLD, { shade: 'flat', tone: 1 });
    }
    const shield = (k: number) => poly(([[-19, -20], [0, -24], [19, -20], [19, 0], [13, 14], [0, 25], [-13, 14], [-19, 0]] as Pt[]).map(([x, y]) => [32 + x * k, 32 + y * k] as Pt));
    c.part(shield(1), GOLD, { shade: 'round', depth: 4 });
    c.part(shield(0.72), GOLD, { shade: 'round', depth: 9, tone: 0 });
    // Its device: a white sun.
    c.part(union(spikes(32, 31, 5, 5, 4, 0, 3), circle(32, 31, 5)), BONE, { shade: 'flat', tone: 1 });
  }),
  // A flail's spiked ball, burning.
  Hellfire: draw((c) => {
    c.part(flame(32, 62, 26, 60), FIRE, { shade: 'round', depth: 6 });
    c.part(flame(32, 60, 19, 45), FIRE, { shade: 'flat', tone: 1, outline: false });
    c.part(flame(32, 59, 15, 36), FIRE, { shade: 'flat', tone: 2, outline: false });
    c.part(spikes(32, 44, 10, 5, 8, Math.PI / 8, 2.6), STEEL, { depth: 1.5 });
    c.part(circle(32, 44, 10.5), IRON, { shade: 'round', depth: 7 });
    c.part(circle(28, 40, 2), FIRE, { shade: 'flat', tone: 2, outline: false });
  }),
  // A hammer head slammed down, the ground split and thrown up round it.
  Earthshaker: draw((c) => {
    c.part(seg([32, 2], [32, 20], 3), WOOD, { shade: 'round', depth: 3 });
    // The slabs of ground, tipped up from the middle, over the light in the cracks between them.
    c.part(poly([[8, 44], [56, 44], [50, 60], [14, 60]]), FIRE, { shade: 'flat', tone: 1 });
    c.part(poly([[1, 38], [17, 46], [13, 61], [1, 61]]), WOOD, { depth: 2.5 });
    c.part(poly([[63, 38], [47, 46], [51, 61], [63, 61]]), WOOD, { depth: 2.5 });
    c.part(poly([[21, 47], [31, 50], [28, 61], [17, 61]]), WOOD, { depth: 2, tone: -1 });
    c.part(poly([[43, 47], [34, 50], [32, 61], [47, 61]]), WOOD, { depth: 2, tone: -1 });
    c.part(rect(18, 18, 28, 20), IRON, { depth: 3 });
    c.part(poly([[14, 35], [50, 35], [52, 46], [12, 46]]), STEEL, { depth: 2 });
    c.part(poly([[14, 13], [50, 13], [48, 20], [16, 20]]), STEEL, { depth: 2 });
    for (const x of [25, 32, 39]) c.part(circle(x, 27.5, 1.8), STEEL, { shade: 'flat', tone: 2 });
    // Stones thrown clear.
    c.part(poly([[3, 24], [9, 21], [12, 27], [6, 31]]), WOOD, { depth: 1.5, tone: 1 });
    c.part(poly([[61, 24], [55, 21], [52, 27], [58, 31]]), WOOD, { depth: 1.5, tone: 1 });
    c.part(poly([[5, 9], [10, 11], [7, 15]]), WOOD, { depth: 1, tone: 1 });
    c.part(poly([[59, 9], [54, 11], [57, 15]]), WOOD, { depth: 1, tone: 1 });
  }),
  // A great boot coming down, the ground cracked and thrown up under it.
  Stomp: draw((c) => {
    c.part(poly([[6, 50], [58, 50], [50, 61], [14, 61]]), FIRE, { shade: 'flat', tone: 1 });
    c.part(poly([[1, 46], [18, 51], [14, 62], [1, 62]]), STONE, { depth: 2.5 });
    c.part(poly([[63, 46], [46, 51], [50, 62], [63, 62]]), STONE, { depth: 2.5 });
    c.part(poly([[23, 52], [31, 54], [29, 62], [19, 62]]), STONE, { depth: 2, tone: -1 });
    c.part(poly([[42, 52], [34, 54], [33, 62], [46, 62]]), STONE, { depth: 2, tone: -1 });
    c.part(poly([[19, 2], [37, 2], [37, 26], [54, 35], [56, 44], [17, 44]]), WOOD, { shade: 'round', depth: 5 });
    c.part(poly([[15, 43], [57, 43], [57, 50], [15, 50]]), IRON, { depth: 2 });
    c.part(poly([[17, 2], [39, 2], [39, 10], [17, 10]]), IRON, { depth: 2 });
    c.part(poly([[3, 30], [9, 27], [12, 33], [6, 37]]), STONE, { depth: 1.5, tone: 1 });
    c.part(poly([[61, 26], [55, 23], [52, 29], [58, 33]]), STONE, { depth: 1.5, tone: 1 });
  }),
  // A rapier's point through a ring, the streaks of its rush behind it.
  Fleche: draw((c) => {
    const f = frame(6, 58, DIAG);
    for (const [v, a, b] of [[-15, 4, 34], [-8, -4, 22], [8, -4, 22], [15, 4, 34]] as const) c.part(fpoly(f, [[a, v], [b, v - 2.2], [b, v + 2.2]]), BLUE, { shade: 'flat', tone: 1 });
    c.part(minus(circle(...f(48, 0), 14), circle(...f(48, 0), 9.5)), RED, { shade: 'round', depth: 3 });
    blade(c, f, [[8, -3.6], [58, -2.8], [76, 0], [58, 2.8], [8, 3.6]], 12, 56, STEEL);
  }),
  // A hand of five playing cards fanned out, the ace of hearts on top.
  'Royal Flush': draw((c) => {
    for (const deg of [-116, -103, -90, -77, -64]) {
      const f = frame(32, 64, deg);
      // (Cut corners.)
      c.part(fpoly(f, [[12, -7], [14, -9], [52, -9], [54, -7], [54, 7], [52, 9], [14, 9], [12, 7]]), PAPER, { depth: 1 });
      c.part(deg === -64 ? heartAlong(f, 34, 7) : heartAlong(f, 45, 3.8, -3.5), RED, { shade: 'flat', outline: false });
    }
  }),
  // An iron hook on its pole, and the way what it catches goes: up, over and down behind.
  'Hook and Fling': draw((c) => {
    const arc: Mask = minus(meet(circle(31, 35, 29), rect(0, 0, 64, 38)), circle(31, 38, 22.5));
    c.part(arc, GREEN, { shade: 'round', depth: 3, tone: 1 });
    c.part(poly([[-1, 35], [17, 35], [7, 50]]), GREEN, { depth: 2, tone: 1 });
    const f = frame(18, 61, -62);
    c.part(seg(f(0, 0), f(27, 0), 2.4), WOOD, { shade: 'round', depth: 2.5 });
    c.part(union(bend(f(26, 0), f(47, -2), f(41, 13), 3.2, 3), bend(f(41, 13), f(37, 20), f(28, 15), 3, 0.8)), STEEL, { shade: 'round', depth: 3 });
    c.part(seg(f(22, 0), f(28, 0), 3.3), IRON, { shade: 'round' });
  }),
  // A huge fist closed round a man, his head and arms out of the top of it, his legs out of the bottom.
  Hurl: draw((c) => {
    c.part(union(seg([28, 46], [24, 61], 3.4), seg([36, 46], [42, 60], 3.4)), BLUE, { shade: 'round', depth: 3 });
    c.part(union(bend([26, 22], [14, 18], [10, 6], 3, 2.4), bend([38, 22], [50, 18], [54, 6], 3, 2.4)), BLUE, { shade: 'round', depth: 3 });
    c.part(circle(32, 11, 7), BONE, { shade: 'round', depth: 6 });
    c.part(poly([[12, 28], [50, 24], [54, 46], [16, 50]]), IRON, { shade: 'round', depth: 6 });
    for (const y of [28, 34, 40, 46]) c.part(seg([16, y], [44, y - 1.5], 3.2), STONE, { shade: 'round', depth: 3 });
    c.part(bend([52, 46], [50, 30], [38, 24], 4, 3.2), STONE, { shade: 'round', depth: 4, tone: 1 });
  }),
  // A Fighter arching back with another held over its head.
  Suplex: draw((c) => {
    // The one who lifts: planted legs, trunk, then arms up.
    c.part(union(bend([28, 42], [18, 46], [19, 60], 4, 3.2), bend([34, 42], [45, 46], [44, 60], 4, 3.2)), LEATHER, { shade: 'round', depth: 4 });
    c.part(union(seg([15, 60], [20, 60], 2.6), seg([44, 60], [49, 60], 2.6)), IRON, { shade: 'round' });
    c.part(poly([[21, 26], [42, 26], [38, 45], [25, 45]]), RED, { shade: 'round', depth: 6 });
    c.part(rect(24, 41, 15, 4), GOLD, { depth: 1 });
    // The one held, laid across: legs hanging one side, head the other.
    c.part(union(bend([42, 10], [54, 7], [57, 21], 3.4, 2.6), bend([42, 13], [50, 12], [49, 25], 3.2, 2.4)), IRON, { shade: 'round', depth: 3 });
    c.part(seg([20, 11], [42, 11], 6), BLUE, { shade: 'round', depth: 6 });
    c.part(bend([19, 13], [12, 17], [12, 26], 2.4, 2), BLUE, { shade: 'round', depth: 2 });
    c.part(circle(9, 10, 5.2), BONE, { shade: 'round', depth: 5 });
    c.part(union(bend([23, 29], [14, 26], [21, 15], 3, 2.7), bend([40, 29], [49, 26], [41, 15], 3, 2.7)), BONE, { shade: 'round', depth: 3 });
    c.part(circle(31.5, 24, 5.6), BONE, { shade: 'round', depth: 5 });
  }),
};

/** The generic Special: a burst of gold. */
export const GENERIC_SPECIAL_ART = draw((c) => {
  c.part(union(spikes(32, 32, 12, 18, 8, Math.PI / 8, 5), circle(32, 32, 13)), GOLD, { depth: 3 });
  c.part(circle(32, 32, 7), RED, { shade: 'round', depth: 6 });
});
