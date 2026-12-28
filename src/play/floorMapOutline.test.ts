/**
 * The maps draw polygon Halls (docs/plans/free-brushes.md, Stage 10): every reveal state of the hand-built Floor (`POLYGON_FLOOR`), as laid out
 * and as painted, pixel by pixel, by both maps.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GroundPoint } from '../map/source';
import { delverDoorStubs } from '../render/delverMapMarks';
import { Minimap, DELVER_MINIMAP_RADIUS, DELVER_MINIMAP_PIXEL } from '../render/minimap';
import { hallColour, INK, paintPlan, PASSAGE } from '../render/parchment';
import { loadTuningData } from '../tuning';
import { isRevealed } from '../sim/delver/reveal';
import { noThemes } from '../sim/delver/flat.testdata';
import type { FloorPlan } from '../sim/delver/plan';
import { segGap } from '../sim/delver/freeHalls.testdata';
import { inPolygon, insetBy } from '../sim/delver/geometry';
import { delverFloor, onlyHall } from '../sim/delver/index';
import { delverMapFrame, delverMapLayout, boardX, boardY, type DelverMapLayout } from './floorMap';
import { DELVER_MAP_PIXELS, drawDelverMap } from './floorMapView';
import { POLYGON_FLOOR as plan, POLYGON_REVEALS, polygonReveal } from './polygonFloor.testdata';

const status = { gateOpen: true, restUsed: [], pickups: [] };
const layoutOf = (revealed: readonly number[]) => delverMapLayout(plan, revealed, [], -1, status);
const states = Array.from({ length: POLYGON_REVEALS }, (_, n) => n);

/** A canvas that keeps only what `fillRect` paints: a colour a pixel, '' for bare paper (the paper sheet's own drawing is dropped). */
class Pixels {
  width = 0;
  height = 0;
  readonly style: Record<string, string> = {};
  readonly dataset: Record<string, string> = {};
  private readonly at = new Map<number, string>();
  get(x: number, y: number): string {
    return this.at.get(y * 4096 + x) ?? '';
  }
  getContext() {
    const at = this.at;
    const paper = () => this.width;
    const g = {
      canvas: this,
      fillStyle: '',
      imageSmoothingEnabled: true,
      fillRect(x: number, y: number, w: number, h: number) {
        expect([x, y, w, h].every(Number.isInteger)).toBe(true);
        for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) at.set(j * 4096 + i, g.fillStyle);
      },
      // The parchment behind everything: a fresh sheet.
      drawImage(image: Pixels) {
        if (image.width === paper()) at.clear();
      },
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      putImageData: () => undefined,
      setTransform: () => undefined,
      scale: () => undefined,
      save: () => undefined,
      restore: () => undefined,
      beginPath: () => undefined,
      moveTo: () => undefined,
      lineTo: () => undefined,
      closePath: () => undefined,
      rect: () => undefined,
      clip: () => undefined,
      fill: () => undefined,
    };
    return g;
  }
}

beforeAll(() => {
  vi.stubGlobal('document', { createElement: () => new Pixels() });
  vi.stubGlobal('window', { devicePixelRatio: 1 });
});
afterAll(() => vi.unstubAllGlobals());

/** The plan alone painted as the Floor Map paints it: no lava, names or arrows over it. */
const painted = (l: DelverMapLayout, doors = false): Pixels => drawDelverMap({ ...l, lava: [], marks: [], arrows: [], doors: doors ? l.doors : [] }, 1) as unknown as Pixels;

const inside = (ps: readonly GroundPoint[], x: number, z: number, slack: number): boolean => {
  // The corners go anticlockwise: a point inside is left of every edge. `slack` > 0 takes points near outside too, < 0 only points well inside.
  return ps.every((a, k) => {
    const b = ps[(k + 1) % ps.length]!;
    return ((b.x - a.x) * (z - a.z) - (b.z - a.z) * (x - a.x)) / Math.hypot(b.x - a.x, b.z - a.z) >= -slack;
  });
};

/** Every floor pixel's four neighbours are floor or ink: the plan is closed by its line, with no hole onto the paper. */
function closed(p: Pixels, size: number): string[] {
  const open: string[] = [];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const c = p.get(x, y);
      if (c === '' || c === INK) continue;
      if ([p.get(x - 1, y), p.get(x + 1, y), p.get(x, y - 1), p.get(x, y + 1)].includes('')) open.push(`${x},${y}`);
    }
  return open;
}

describe('the maps of a Floor of polygon Halls, in every reveal state', () => {
  it('lays out the revealed places alone, a polygon Hall as one outline with the rect its bounds', () => {
    for (const n of states) {
      const revealed = polygonReveal(n);
      const l = layoutOf(revealed);
      const halls = plan.halls.filter((_, i) => isRevealed(revealed, i));
      const pieces = plan.passages.flatMap((p, i) => (isRevealed(revealed, plan.halls.length + i) ? p.pieces : []));
      expect(l.rects.filter((r) => r.hall).map((r) => [r.kind, r.outline?.length])).toEqual(halls.map((h) => [h.kind, h.outline?.length]));
      expect(l.rects.filter((r) => !r.hall)).toHaveLength(pieces.length);
      expect(l.doors).toHaveLength(delverDoorStubs(plan, revealed).length);
      expect(l.lava).toHaveLength(isRevealed(revealed, 0) ? 1 : 0);
      expect(l.marks.map((m) => m.type)).toEqual(
        [isRevealed(revealed, 3) && 'stairs', isRevealed(revealed, 2) && 'fire', isRevealed(revealed, 1) && 'treasure'].filter(Boolean),
      );
      for (const r of [...l.rects, ...l.doors])
        for (const v of [r.x0, r.x1, r.y0, r.y1]) expect(v >= 0 && v <= 1, `state ${n}: ${v}`).toBe(true);
      const frame = delverMapFrame(plan, revealed);
      halls.forEach((h, k) => {
        const r = l.rects[k]!;
        if (!h.outline) return expect(r.outline).toBeUndefined();
        expect(r.outline).toEqual(h.outline.map((p) => ({ x: boardX(frame!, p.x), y: boardY(frame!, p.z) })));
        const xs = r.outline!.map((p) => p.x);
        const ys = r.outline!.map((p) => p.y);
        expect([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]).toEqual([r.x0, r.y0, r.x1, r.y1]);
      });
    }
  });

  it('paints each revealed Hall’s floor whole inside its ink line, its cut corners bare, and the way through a walked Passage open', () => {
    const n = DELVER_MAP_PIXELS;
    for (const state of states) {
      const revealed = polygonReveal(state);
      const frame = delverMapFrame(plan, revealed);
      // With nothing revealed the board holds only its words.
      if (!frame) continue;
      const p = painted(layoutOf(revealed));
      expect(closed(p, n), `state ${state}`).toEqual([]);
      const px = (x: number, z: number) => p.get(Math.floor(boardX(frame, x) * n), Math.floor(boardY(frame, z) * n));
      const pixel = 1 / (frame.scale * n); // metres
      plan.halls.forEach((h, i) => {
        if (!isRevealed(revealed, i) || !h.outline) return;
        for (let x = h.rect.x0 + 0.25; x < h.rect.x1; x += 0.5)
          for (let z = h.rect.z0 + 0.25; z < h.rect.z1; z += 0.5) {
            if (inside(h.outline, x, z, -1.5 * pixel)) expect(px(x, z), `state ${state} hall ${i} floor (${x}, ${z})`).toBe(hallColour(h.kind));
            else if (!inside(h.outline, x, z, 2.5 * pixel)) expect(px(x, z), `state ${state} hall ${i} corner (${x}, ${z})`).toBe('');
          }
      });
      // Along the first Passage's middle, from the one Hall's centre to the other's: floor all the way, no ink across a doorway.
      if ([0, 1, 4].every((bit) => isRevealed(revealed, bit)))
        for (let x = 0; x <= 40; x += 0.25) expect([hallColour('Entrance'), hallColour('Treasure'), PASSAGE], `state ${state} x ${x}`).toContain(px(x, 0));
    }
  }, 60_000);

  it('opens a polygon Hall’s line at each unexplored doorway', () => {
    const n = DELVER_MAP_PIXELS;
    const revealed = polygonReveal(1);
    const l = layoutOf(revealed);
    const [shut, open] = [painted(l), painted(l, true)];
    const frame = delverMapFrame(plan, revealed)!;
    // The first pixel past the Entrance's north and east flats, on its Passage's line.
    const north = [Math.floor(boardX(frame, 0) * n), Math.round(boardY(frame, 12) * n) - 1] as const;
    const east = [Math.round(boardX(frame, 12) * n) - 1, Math.floor(boardY(frame, 0) * n)] as const;
    for (const [x, y] of [north, east]) {
      expect(shut.get(x, y)).toBe(INK);
      expect(open.get(x, y)).toBe(PASSAGE);
    }
  });

  it('paints a cavern as it is (Stage 11c): floor in every nook, bare paper behind every rock, closed by its line, as the Floor Map paints it', () => {
    const cave = delverFloor(onlyHall(noThemes(loadTuningData()), 'cavern'), 5, 9).plan;
    const all = Array.from({ length: 32 }, () => -1);
    const l = delverMapLayout(cave, all, [], -1, status);
    const frame = delverMapFrame(cave, all)!;
    const n = DELVER_MAP_PIXELS;
    const p = painted(l);
    expect(closed(p, n)).toEqual([]);
    const pixel = 1 / (frame.scale * n);
    let [floor, bare] = [0, 0];
    for (const h of cave.halls) {
      if (h.shape !== 'cavern') continue;
      const o = h.outline!;
      for (let x = h.rect.x0 + 0.25; x < h.rect.x1; x += 0.5)
        for (let z = h.rect.z0 + 0.25; z < h.rect.z1; z += 0.5) {
          const c = p.get(Math.floor(boardX(frame, x) * n), Math.floor(boardY(frame, z) * n));
          if (insetBy(o, x, z, 1.5 * pixel)) {
            floor++;
            expect(c, `${h.id} floor (${x}, ${z})`).toBe(hallColour(h.kind));
          } else if (!inPolygon(o, x, z) && o.every((a, i) => segGap(a, o[(i + 1) % o.length]!, x, z) > 2.5 * pixel)) {
            bare++;
            expect(c, `${h.id} rock (${x}, ${z})`).toBe('');
          }
        }
    }
    expect(floor).toBeGreaterThan(1000);
    expect(bare).toBeGreaterThan(100);
  });

  it('fills a rect given as four corners with the rect’s own pixels', () => {
    const r = { x0: 10.3, y0: 7.5, x1: 41.7, y1: 30.49 };
    const paint = (outline: boolean) => {
      const c = new Pixels();
      const corners = [{ x: r.x0, y: r.y0 }, { x: r.x1, y: r.y0 }, { x: r.x1, y: r.y1 }, { x: r.x0, y: r.y1 }];
      paintPlan(c.getContext() as unknown as CanvasRenderingContext2D, [], [outline ? { ...r, outline: corners } : r]);
      return c;
    };
    const [rect, poly] = [paint(false), paint(true)];
    for (let y = 0; y < 40; y++)
      for (let x = 0; x < 50; x++) {
        // Alike but for the four corner pixels of the ink, which only a rect has.
        const corner = (x === 9 || x === 42) && (y === 7 || y === 30);
        expect(poly.get(x, y), `${x},${y}`).toBe(corner ? '' : rect.get(x, y));
      }
  });

  it('draws the same Halls on the minimap, closed and with their corners bare', () => {
    const map = new Minimap(loadTuningData().battle, 180);
    const canvas = map.canvas as unknown as Pixels;
    const n = 180 / DELVER_MINIMAP_PIXEL;
    // No names over the plan: no Stairs, no fire, no Treasure Hall.
    const bare: FloorPlan = { ...plan, stairs: -1, halls: plan.halls.map((h) => ({ ...h, kind: h.kind === 'Treasure' ? 'Fight' : h.kind })), markers: { ...plan.markers, fires: [] } };
    const scale = n / (2 * DELVER_MINIMAP_RADIUS);
    // Centred on the Entrance (no Fighter to follow), east to the left.
    const at = (x: number, z: number) => canvas.get(Math.floor(n / 2 - x * scale), Math.floor(n / 2 - z * scale));
    const entrance = bare.halls[0]!.outline!;
    for (const state of states) {
      const revealed = polygonReveal(state);
      // The stubs dither away into the paper, so the line is closed only where every doorway shown has been walked.
      map.drawDelver(bare, revealed, [], -1, status);
      if (!isRevealed(revealed, 0)) continue;
      for (let x = -11.75; x < 12; x += 0.5)
        for (let z = -11.75; z < 12; z += 0.5) {
          if (x > 2.5 && x < 7.5 && z < -2.5 && z > -7.5) continue; // the lava pool
          if (inside(entrance, x, z, -1.5 / scale)) expect([hallColour('Entrance'), PASSAGE], `state ${state} (${x}, ${z})`).toContain(at(x, z));
          else if (!inside(entrance, x, z, 2.5 / scale)) expect(at(x, z), `state ${state} corner (${x}, ${z})`).toBe('');
        }
    }
  }, 60_000);
});
