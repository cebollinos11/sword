/**
 * The Floor planner's lattice (docs/plans/delver.md, Stage 1): the cells Halls stand on, each at a column's x and a row's z, the
 * gaps between them picked per attempt. Pure helpers that read only the lattice and the sides; no picks, no state.
 */
import type { Side } from '../../map/source';
import { oddDown, oddUp, SPLIT_CUT } from './dims';

/** Directions in fixed order n, e, s, w (also the sides of a Hall); a lattice step is (di, dj). */
export const DIRS: readonly { readonly side: Side; readonly di: number; readonly dj: number }[] = [
  { side: 'n', di: 0, dj: 1 },
  { side: 'e', di: 1, dj: 0 },
  { side: 's', di: 0, dj: -1 },
  { side: 'w', di: -1, dj: 0 },
];
export const opposite = (d: number) => (d + 2) % 4;
export const SIDES: readonly Side[] = ['n', 'e', 's', 'w'];

/** A Floor's lattice: `cols` x `rows` cells, the gaps between columns (`gx`) and rows (`gz`), and each column's x and row's z (m). */
export interface Lattice {
  readonly cols: number;
  readonly rows: number;
  readonly gx: readonly number[];
  readonly gz: readonly number[];
  readonly X: readonly number[];
  readonly Z: readonly number[];
  /** The narrowest Passage two neighbouring Halls leave between them (m). */
  readonly minPassage: number;
}

/** The lattice with gaps `gx` and `gz`, centred on the field's middle. */
export function latticeOf(cols: number, rows: number, gx: readonly number[], gz: readonly number[], minPassage: number): Lattice {
  const lattice = (gaps: readonly number[]) => {
    const at = [-gaps.reduce((a, g) => a + g, 0) / 2];
    for (const g of gaps) at.push(at[at.length - 1]! + g);
    return at;
  };
  return { cols, rows, gx, gz, X: lattice(gx), Z: lattice(gz), minPassage };
}

export const cellAt = (l: Lattice, i: number, j: number) => j * l.cols + i;
export const inside = (l: Lattice, i: number, j: number) => i >= 0 && i < l.cols && j >= 0 && j < l.rows;

/** The cell one step `d` from `c`, or -1 off the lattice. */
export function stepCell(l: Lattice, c: number, d: number): number {
  const i = (c % l.cols) + DIRS[d]!.di;
  const j = Math.floor(c / l.cols) + DIRS[d]!.dj;
  return inside(l, i, j) ? cellAt(l, i, j) : -1;
}

/** The centre line through `cell` that a Passage leaving by side `side` runs on: its column's x for n or s, its row's z for e or w. */
export const lineOfCell = (l: Lattice, cell: number, side: number): number => (side % 2 === 0 ? l.X[cell % l.cols]! : l.Z[Math.floor(cell / l.cols)]!);

/** The most half-width (`limX`) and half-depth (`limZ`) a Hall in cell `c` may take and still leave `minPassage` to each neighbour. */
export function limX(l: Lattice, c: number): number {
  const i = c % l.cols;
  return Math.floor((Math.min(...(i > 0 ? [l.gx[i - 1]!] : []), ...(i < l.cols - 1 ? [l.gx[i]!] : [])) - l.minPassage) / 2);
}
export function limZ(l: Lattice, c: number): number {
  const j = Math.floor(c / l.cols);
  return Math.floor((Math.min(...(j > 0 ? [l.gz[j - 1]!] : []), ...(j < l.rows - 1 ? [l.gz[j]!] : [])) - l.minPassage) / 2);
}

/**
 * A half size kept off the destination fields' dots: where a Wall (cx + hw, cz + hd and the other three) lies on an even metre it would run
 * through the 2 m cell centres, so that half size moves one metre (down if it stays within `lo`, else up within the limit `hi`).
 */
export function offDots(half: number, centre: number, lo: number, hi: number): number {
  if ((((centre + half) % 2) + 2) % 2 !== 0) return half;
  return half - 1 >= lo ? half - 1 : half + 1 <= hi ? half + 1 : half;
}

/** The wall at a Deck's end on side `d`: along x (n, s) end 0 is w and end 1 is e; along z (e, w) end 0 is s and end 1 is n. */
export const endWall = (d: number, end: 0 | 1): number => (d % 2 === 0 ? (end === 0 ? 3 : 1) : end === 0 ? 2 : 0);

/** A split's cuts along its axis for a Hall centred at `c`: the low cut and the high cut, 4 or 5 m from it each side. */
export const cutsAt = (c: number): [number, number] => [oddDown(c - SPLIT_CUT), oddUp(c + SPLIT_CUT)];

/** The wall (0 to 3) in a Spiral's climbing order of side index `d`: its base 0, then the walls in its turn. */
export const spiralWall = (base: number, turn: 0 | 1, d: number): number => (turn === 0 ? base - d + 4 : d - base + 4) % 4;
