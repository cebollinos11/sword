import { describe, expect, it } from 'vitest';
import { area2, ccw, clip, convex, cutAll, cutAllRadial, hull, join, joinAll, subtract, subtractRadial, width, type Pt } from './pieces';

const rect = (x0: number, z0: number, x1: number, z1: number): Pt[] => [
  { x: x0, z: z0 },
  { x: x1, z: z0 },
  { x: x1, z: z1 },
  { x: x0, z: z1 },
];
/** An octagon of whole metres: a 4 m square round (cx, cz) with its corners cut by 1 m. */
const octagon = (cx: number, cz: number): Pt[] =>
  ccw([
    [-1, -2],
    [1, -2],
    [2, -1],
    [2, 1],
    [1, 2],
    [-1, 2],
    [-2, 1],
    [-2, -1],
  ].map(([x, z]) => ({ x: cx + x!, z: cz + z! }))) as Pt[];
const area = (ps: readonly (readonly Pt[])[]) => ps.reduce((s, p) => s + area2(p) / 2, 0);

describe('the cut (Free Brushes, Stage 0 prototype)', () => {
  it('clips a square to the left of a line', () => {
    expect(area2(clip(rect(0, 0, 4, 4), { x: 2, z: 0 }, { x: 2, z: 4 }, false)!) / 2).toBe(8);
    expect(clip(rect(0, 0, 4, 4), { x: 5, z: 0 }, { x: 5, z: 4 }, false)).toBeNull();
  });

  for (const [name, cut] of [
    ['subtract', subtract],
    ['subtractRadial', subtractRadial],
  ] as const)
    it(`${name}: an octagon out of a floor leaves the floor's area less the octagon's, in convex pieces, one per octagon edge at most`, () => {
      const floor = rect(-6, -5, 6, 5);
      const hole = octagon(0.5, 0);
      const pieces = cut(floor, hole);
      expect(pieces.length).toBeLessThanOrEqual(8);
      expect(area(pieces)).toBeCloseTo(120 - area2(hole) / 2, 9);
      for (const p of pieces) {
        expect(area2(p)).toBeGreaterThan(0);
        expect(convex(p)).toBe(true);
      }
    });

  it('leaves a piece the cutter misses whole, and takes all of one it covers', () => {
    expect(subtract(rect(10, 10, 12, 12), octagon(0, 0))).toEqual([rect(10, 10, 12, 12)]);
    expect(subtract(rect(-0.5, -0.5, 0.5, 0.5), octagon(0, 0))).toEqual([]);
    expect(subtractRadial(rect(-0.5, -0.5, 0.5, 0.5), octagon(0, 0))).toEqual([]);
  });

  it('the radial cut leaves wider pieces than the fan', () => {
    const floor = [rect(-12, -10, 12, 10)];
    const pool = octagon(1, 0.5);
    expect(Math.min(...cutAllRadial(floor, pool).map(width))).toBeGreaterThan(Math.min(...cutAll(floor, pool).map(width)));
  });

  it('joins two pieces that share a whole edge into one when the union is convex, and not otherwise', () => {
    expect(area2(join(rect(0, 0, 1, 1), rect(1, 0, 2, 1))!) / 2).toBe(2);
    expect(join(rect(0, 0, 1, 1), rect(1, 0, 2, 2))).toBeNull();
    const back = joinAll([rect(0, 0, 1, 1), rect(1, 0, 2, 1), rect(2, 0, 3, 1)]);
    expect(back).toHaveLength(1);
    expect(area(back)).toBe(3);
  });

  it('finds the convex hull', () => {
    const h = hull([...rect(0, 0, 2, 2), { x: 1, z: 1 }, { x: 1, z: 3 }]);
    expect(h).toHaveLength(5);
    expect(area2(h) / 2).toBe(5);
  });
});
