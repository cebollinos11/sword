/**
 * A Floor's Reveal (docs/plans/delver.md, Stage 5): the shared fog of war, one bit per Hall (`plan.halls` order) and then one per Passage
 * (`plan.passages` order), in 32-bit words held as a plain number array so the Run's state hashes and snapshots structurally. Pure.
 * A place is revealed by entering it (a living present Player's Fighter stands inside one of its rects: a Hall's `rects`, its floor seen from above, never its solids); nothing in the Simulation reads the Reveal.
 */
import type { Rect } from '../../map/source';
import { inPolygon } from './geometry';
import type { FloorPlan } from './plan';

/** The bits of a Floor's Reveal: its Halls, then its Passages. */
export const revealBits = (plan: Pick<FloorPlan, 'halls' | 'passages'>): number => plan.halls.length + plan.passages.length;

/** A Reveal with nothing revealed: `ceil(bits / 32)` words of 0. */
export function emptyReveal(plan: Pick<FloorPlan, 'halls' | 'passages'>): number[] {
  return new Array<number>(Math.ceil(revealBits(plan) / 32)).fill(0);
}

/** Whether bit `bit` is set (false for a bit beyond the words, or a negative one). */
export function isRevealed(revealed: readonly number[], bit: number): boolean {
  if (bit < 0) return false;
  return (((revealed[bit >>> 5] ?? 0) >>> (bit & 31)) & 1) === 1;
}

/** Whether (x, z) lies in `r`: inclusive on x0 and z0, exclusive on x1 and z1, so a seam between two rects belongs to exactly one. */
const inRect = (r: Rect, x: number, z: number): boolean => x >= r.x0 && x < r.x1 && z >= r.z0 && z < r.z1;

/** The bit of the Hall one of whose `rects` holds (x, z) (a point in a solid, a notch or a ring's core, is in no Hall), else of the Passage one of whose pieces holds it (never its bounding rect: a turning Passage's corner of that is no place), else -1. Halls first, ties by the lower index. */
export function revealPlace(plan: Pick<FloorPlan, 'halls' | 'passages'>, x: number, z: number): number {
  // Free Brushes, Stage 12: an angled piece first: its floor may run through the cut corner of a shaped Hall's rect.
  const angled = plan.passages.findIndex((pass) => pass.pieces.some((piece) => piece.outline !== undefined && inPolygon(piece.outline, x, z)));
  if (angled >= 0) return plan.halls.length + angled;
  const h = plan.halls.findIndex((hall) => hall.rects.some((r) => inRect(r, x, z)));
  if (h >= 0) return h;
  const p = plan.passages.findIndex((pass) => pass.pieces.some((piece) => !piece.outline && inRect(piece.rect, x, z)));
  return p >= 0 ? plan.halls.length + p : -1;
}

/** `revealed` with `bit` set: the very same array when it is set already (or the bit is -1), so a Tick that reveals nothing new allocates nothing. */
export function withReveal(revealed: readonly number[], bit: number): readonly number[] {
  if (bit < 0 || isRevealed(revealed, bit)) return revealed;
  const out = revealed.slice();
  out[bit >>> 5] = ((out[bit >>> 5] ?? 0) | (1 << (bit & 31))) >>> 0;
  return out;
}

/** A Reveal with every Hall and Passage revealed: a traitor's view of the Floor (docs/plans/delver.md, Stage 8a), which has no fog. */
export function fullReveal(plan: Pick<FloorPlan, 'halls' | 'passages'>): number[] {
  const bits = revealBits(plan);
  return emptyReveal(plan).map((_, w) => (w < bits >>> 5 ? 0xffff_ffff : (2 ** (bits & 31) - 1) >>> 0));
}
