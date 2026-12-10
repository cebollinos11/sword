/**
 * A watching Delver traitor's choice of the very Soldier it takes over next on the Floor Map (docs/plans/delver.md, Stage 8a; render only, the
 * Simulation decides, `stepTraitors`): which Soldiers it may choose, where each lies on the map's board, and which one a click picks.
 */
import { canChooseTraitorPrefab, soldierPrefab, traitorChoosable, traitorFallback, traitorOf, troopOf, type MatchState } from '../sim';
import { arenaTuning } from '../sim/delver';
import type { TuningData } from '../tuning';
import { boardX, boardY, type DelverMapFrame } from './floorMap';

/**
 * Watching traitor `me`'s choice of the very Soldier it takes over next (Intent `soldier`), while it may choose (`canChooseTraitorPrefab`): the
 * Soldiers it may choose (`traitorChoosable`: out of the party's sight and reach, nearest the party first), the one it chose (-1: none, or it
 * died), and whether that one is out of `list` (the party sees it or is too near: its type is taken instead). Null otherwise.
 */
export function traitorSoldierPick(match: MatchState, me: number, tuning: TuningData): { readonly list: number[]; readonly chosen: number; readonly seen: boolean } | null {
  const j = traitorOf(match.config, me);
  const run = match.delver;
  if (j < 0 || !run || !match.duel.crowd || match.status.status === 'Over' || !canChooseTraitorPrefab(match.duel, match.config, j)) return null;
  const floor = arenaTuning(tuning, match.duel.arena);
  const list = traitorChoosable(floor, match.duel, match.config.teams.length);
  const c = run.traitors?.[j]?.chosen;
  const chosen = c !== undefined && match.duel.crowd.alive[c] === 1 ? c : -1;
  return { list, chosen, seen: chosen >= 0 && !list.includes(chosen) };
}

/**
 * One Soldier on a watching traitor's Floor Map: where it is on the board (0 to 1, `delverMapFrame`) and its state: `free`, one it may choose
 * (clickable), `chosen`, the one it chose (still out of sight and reach), `seen`, one it could take but not choose now (in the party's sight or
 * reach, or already fighting it), `lost`, the one it chose, now seen.
 */
export interface MapSoldier {
  readonly soldier: number;
  readonly bx: number;
  readonly by: number;
  readonly state: 'free' | 'chosen' | 'seen' | 'lost';
  /** Its type's name and its max HP, for the map's line when the pointer is over it. */
  readonly name: string;
  readonly maxHp: number;
}

/**
 * The Soldiers watching traitor `me` sees on its Floor Map while it may choose (`traitorSoldierPick`; `chosen`, when given, in place of the one
 * the Match holds: one just clicked): every living non-Boss Warband Soldier (`traitorFallback`), a promoted one where its Fighter stands, in
 * `frame`. Empty otherwise.
 */
export function traitorMapSoldiers(match: MatchState, me: number, tuning: TuningData, frame: DelverMapFrame, chosen?: number): MapSoldier[] {
  const pick = traitorSoldierPick(match, me, tuning);
  const crowd = match.duel.crowd;
  if (!pick || !crowd) return [];
  const mine = chosen ?? pick.chosen;
  const free = new Set(pick.list);
  const floor = arenaTuning(tuning, match.duel.arena);
  return traitorFallback(match.duel).map((s) => {
    const k = crowd.slot[s]!;
    const f = k >= 0 ? match.duel.fighters[k] : undefined;
    const x = f ? f.position.x : crowd.x[s]!;
    const z = f ? f.position.z : crowd.z[s]!;
    const state = s === mine ? (free.has(s) ? 'chosen' : 'lost') : free.has(s) ? 'free' : 'seen';
    const name = floor.delver.troops[soldierPrefab(floor.battle, crowd, s)]?.name ?? 'Soldier';
    const maxHp = Math.ceil((crowd.maxHp?.[s] ?? troopOf(floor.battle, crowd, s).hp) - 1e-6);
    return { soldier: s, bx: boardX(frame, x), by: boardY(frame, z), state, name, maxHp };
  });
}

/** The Soldier a click at (`bx`, `by`) on the board picks: the nearest `free` or `chosen` one within `radius` (board units); -1 with none. */
export function pickMapSoldier(soldiers: readonly MapSoldier[], bx: number, by: number, radius: number): number {
  let best = -1;
  let bestD = radius * radius;
  for (const m of soldiers) {
    if (m.state !== 'free' && m.state !== 'chosen') continue;
    const d = (m.bx - bx) ** 2 + (m.by - by) ** 2;
    if (d <= bestD) {
      best = m.soldier;
      bestD = d;
    }
  }
  return best;
}
