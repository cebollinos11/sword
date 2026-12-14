import { solidId, type DelverPrisoner, type FloorPlan } from '../sim/delver';

/** The Brush id of cage `pr`'s Block: its Hall's solid whose rect is the cage. */
export function cageBlockId(plan: FloorPlan, pr: DelverPrisoner): string {
  const hall = plan.halls[pr.hall]!;
  const n = hall.solids.findIndex((r) => r.x0 === pr.cage.x0 && r.z0 === pr.cage.z0 && r.x1 === pr.cage.x1 && r.z1 === pr.cage.z1);
  return solidId(hall, Math.max(0, n));
}

/** A Floor's Prisoner Halls' cages (docs/plans/prisoner.md), by Block id: drawn as bars (`PrisonerCage`), not as the solid Blocks they are, so not in `mapModel`'s model or the camera's solids. */
export const floorCages = (plan: FloorPlan): Set<string> => new Set((plan.markers.prisoners ?? []).map((pr) => cageBlockId(plan, pr)));
