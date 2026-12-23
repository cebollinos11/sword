/**
 * Edges in the fight (docs/plans/delver-feature-audit.md, item 2; `delver.floor.edges`): how near the middle of a Hall its lava comes and how far under the floor
 * it lies. The planner and the judge both read them here. Without the block every value is the one before it (`LAVA_CENTRE`, `LAVA_DEPTH`).
 */
import type { DelverFloorTuning } from '../../tuning/delver';
import { LAVA_CENTRE, LAVA_DEPTH } from './dims';

type Edges = Pick<DelverFloorTuning, 'edges'>;

/** How far (m) under its Hall's floor a Floor's lava lies. */
export const lavaDepth = (t: Edges): number => t.edges?.lavaDepth ?? LAVA_DEPTH;

/** Half (m) of the square round a Hall's centre its rolled lava keeps out of: `edges.dry` in a Fight or an Empty Hall, where nothing but a Warband stands; else `LAVA_CENTRE`. */
export const centreDry = (t: Edges, kind: string | null | undefined): number => (t.edges && (kind === 'Fight' || kind === 'Empty') ? t.edges.dry : LAVA_CENTRE);

/** The widths (m) a Hall's river or trough is tried at, first to last: the picked one, then (in a Hall `edges.wide` widens) each narrower one, so a Hall too small for wide lava still takes some. */
export function lavaWidths(t: Edges, kind: string | null | undefined, picked: (count: number) => number): number[] {
  const plain = [2, 4];
  if (!t.edges || (kind !== 'Fight' && kind !== 'Empty')) return [plain[picked(plain.length)]!];
  const wide = t.edges.wide[picked(t.edges.wide.length)]!;
  return [wide, ...[...new Set([...t.edges.wide, ...plain])].sort((a, b) => b - a).filter((w) => w < wide)];
}
