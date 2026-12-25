/**
 * Where the game's camera looks and what each Fighter is drawn as, shared by the screens that draw a Match (`duelScreen`) and the
 * scene behind the menus (`menuScene`).
 */
import { companionSlot, inDuel, type MatchState, type SimState } from '../sim';
import type { TuningData } from '../tuning';
import type { Lineup } from '../controllers';
import { followHeight, type CameraTarget } from '../render/thirdPersonCamera';
import { companionBody, floorBodies, floorBodyOf } from './floorBodies';

/**
 * Each Fighter's chosen Body: its Player's (index = Player number), none for an AI (drawn as a random one), except an AI fighting as a Delver
 * Troop in a Duel, which wears its Troop's (`MatchConfig.troops`, docs/plans/enemy-behaviours.md, Stage 0). In a Run, each Pool slot bound
 * to a Soldier wears its Troop's Body, and the Companion its own (`floorBodies`).
 */
export function fighterBodies(tuning: TuningData, lineup: Lineup | null, bodies: readonly string[] | null, match: MatchState): (string | undefined)[] {
  if (match.delver) {
    const party = match.config.teams.length;
    const chosen = (lineup ?? []).map((slot) => (slot.pilot.kind === 'Player' ? bodies?.[slot.pilot.player] : undefined));
    return floorBodies(match.duel, party, chosen, floorBodyOf(tuning, match.arena, match.duel.crowd), { slot: companionSlot(match.config), body: companionBody(tuning, match.duel) });
  }
  const troops = match.config.troops;
  return (lineup ?? []).map((slot, i) => troops?.[i]?.body ?? (slot.pilot.kind === 'Player' ? bodies?.[slot.pilot.player] : undefined));
}

/** Where the Fighters still in the Duel (of Team `team` only, when given) are, on average. */
export function fightCentre(a: SimState, b: SimState, alpha: number, team?: number): CameraTarget {
  const living = b.fighters.flatMap((f, i) => (inDuel(f) && (team === undefined || (f.team === team && !f.death)) ? [lerpPosition(a, b, i, alpha)] : []));
  if (living.length === 0) return { x: 0, z: 0 };
  const mean = (k: 'x' | 'y' | 'z') => living.reduce((s, p) => s + (p[k] ?? 0), 0) / living.length;
  return { x: mean('x'), y: mean('y'), z: mean('z') };
}

/** Where a camera follows Fighter `fighter` between two Ticks: on the ground plane, and the height of its feet (`followHeight`). */
export function lerpPosition(a: SimState, b: SimState, fighter: number, alpha: number): CameraTarget {
  const f = b.fighters[fighter];
  const g = a.fighters[fighter] ?? f;
  if (!f || !g) return { x: 0, z: 0 };
  const l = (u: number, v: number) => u + (v - u) * alpha;
  return { x: l(g.position.x, f.position.x), y: l(a.fighters[fighter] ? followHeight(a.fighters, fighter) : followHeight(b.fighters, fighter), followHeight(b.fighters, fighter)), z: l(g.position.z, f.position.z) };
}
