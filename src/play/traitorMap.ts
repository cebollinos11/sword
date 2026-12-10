/**
 * A watching Delver traitor's choice of the very Soldier it takes over next on the Floor Map (docs/plans/delver.md, Stage 8a; render only, the
 * Simulation decides, `stepTraitors`): which Soldiers it may choose, where each lies on the map's board, and which one a click picks.
 */
import { canChooseTraitorPrefab, secondsToTicks, soldierPrefab, TICK_SECONDS, traitorChoosable, traitorFallback, traitorOf, troopOf, type MatchState } from '../sim';
import { arenaTuning } from '../sim/delver';
import type { TroopRarity, TuningData } from '../tuning';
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
  /** Its type's Troop Rarity (drawn as the dot's colour). */
  readonly rarity: TroopRarity;
  /** Its type (an index into `delver.troops`; -1: none): a type chosen dims the others' dots. */
  readonly prefab: number;
  /** Its max HP against the others' on the map (drawn as the dot's size, `hpSizes`): 0 the lowest third, 1 the middle, 2 the highest. */
  readonly size: 0 | 1 | 2;
}

/**
 * Each of `hps` placed in the range of them, on a log scale (so one much tougher Soldier does not make all the rest small): 0 in its lowest
 * third, 2 in its highest, else 1; all 1 when they are all one value. Pure.
 */
export function hpSizes(hps: readonly number[]): (0 | 1 | 2)[] {
  const logs = hps.map((hp) => Math.log(Math.max(1, hp)));
  const lo = Math.min(...logs);
  const span = Math.max(...logs) - lo;
  if (!(span > 1e-9)) return hps.map(() => 1);
  return logs.map((l) => {
    const t = (l - lo) / span;
    return t < 1 / 3 ? 0 : t > 2 / 3 ? 2 : 1;
  });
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
  const dots = traitorFallback(match.duel).map((s) => {
    const k = crowd.slot[s]!;
    const f = k >= 0 ? match.duel.fighters[k] : undefined;
    const x = f ? f.position.x : crowd.x[s]!;
    const z = f ? f.position.z : crowd.z[s]!;
    const state: MapSoldier['state'] = s === mine ? (free.has(s) ? 'chosen' : 'lost') : free.has(s) ? 'free' : 'seen';
    const p = soldierPrefab(floor.battle, crowd, s);
    const prefab = floor.delver.troops[p];
    const maxHp = Math.ceil((crowd.maxHp?.[s] ?? troopOf(floor.battle, crowd, s).hp) - 1e-6);
    return { soldier: s, bx: boardX(frame, x), by: boardY(frame, z), state, name: prefab?.name ?? 'Soldier', maxHp, rarity: prefab?.rarity ?? 'common', prefab: p };
  });
  const sizes = hpSizes(dots.map((d) => d.maxHp));
  return dots.map((d, i): MapSoldier => ({ ...d, size: sizes[i]! }));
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

/**
 * `soldiers` with each group of dots nearer one another than `gap` (board units; a Warband standing close) laid out in a small grid of `gap`
 * spacing round the group's centre, in Soldier order, so each has a dot of its own to click; a lone dot stays where it is. Groups join through
 * any pair nearer than `gap`. Pure.
 */
export function spreadMapSoldiers(soldiers: readonly MapSoldier[], gap: number): MapSoldier[] {
  const n = soldiers.length;
  const group = soldiers.map((_, i) => i);
  const root = (i: number): number => (group[i] === i ? i : (group[i] = root(group[i]!)));
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const a = soldiers[i]!;
      const b = soldiers[j]!;
      if ((a.bx - b.bx) ** 2 + (a.by - b.by) ** 2 < gap * gap) group[root(i)] = root(j);
    }
  const members = new Map<number, number[]>();
  for (let i = 0; i < n; i++) members.set(root(i), [...(members.get(root(i)) ?? []), i]);
  const out = soldiers.slice();
  for (const list of members.values()) {
    if (list.length < 2) continue;
    list.sort((p, q) => soldiers[p]!.soldier - soldiers[q]!.soldier);
    const cx = list.reduce((s, i) => s + soldiers[i]!.bx, 0) / list.length;
    const cy = list.reduce((s, i) => s + soldiers[i]!.by, 0) / list.length;
    const cols = Math.ceil(Math.sqrt(list.length));
    const rows = Math.ceil(list.length / cols);
    list.forEach((i, k) => {
      const row = Math.floor(k / cols);
      // The last row, if short, centred under the others.
      const inRow = row === rows - 1 ? list.length - row * cols : cols;
      const col = k - row * cols;
      out[i] = { ...soldiers[i]!, bx: cx + (col - (inRow - 1) / 2) * gap, by: cy + (row - (rows - 1) / 2) * gap };
    });
  }
  return out;
}

/**
 * The status line over watching traitor `me`'s map while it may choose (null otherwise): what it will take over (the Soldier it chose, its type's
 * nearest, or any) and the seconds until that is locked in (`delver.traitor.lockSeconds` before the takeover, when the map closes and the
 * camera flies there), or that it is looking for one.
 */
export function traitorPickStatus(match: MatchState, me: number, tuning: TuningData): string | null {
  const pick = traitorSoldierPick(match, me, tuning);
  const j = traitorOf(match.config, me);
  const record = j >= 0 ? match.delver?.traitors?.[j] : undefined;
  if (!pick || !record) return null;
  const floor = arenaTuning(tuning, match.duel.arena);
  const crowd = match.duel.crowd!;
  const typeName = record.prefab === undefined ? undefined : floor.delver.troops[record.prefab]?.name;
  let what: string;
  if (pick.chosen >= 0 && !pick.seen) {
    const hp = Math.ceil((crowd.maxHp?.[pick.chosen] ?? troopOf(floor.battle, crowd, pick.chosen).hp) - 1e-6);
    what = `${floor.delver.troops[soldierPrefab(floor.battle, crowd, pick.chosen)]?.name ?? 'Soldier'} · ${hp} HP`;
  } else what = typeName ? `the nearest ${typeName}${pick.seen ? ' (yours was seen)' : ''}` : 'any Soldier';
  const lockAt = record.next - secondsToTicks(floor.delver.traitor.lockSeconds);
  const tick = match.duel.tick;
  if (tick >= record.next) return `Your pick: ${what} · looking for one out of sight…`;
  return `Your pick: ${what} · locks in ${Math.max(1, Math.ceil((lockAt - tick) * TICK_SECONDS))} s`;
}

/** A type chip on a watching traitor's map: a type card's key, value (Intent `troop`; -1 for Any), name, Soldiers left, whether chosen, its Troop Rarity. */
export interface MapTypeChip {
  readonly key: string;
  readonly troop: number;
  readonly name: string;
  readonly left: number;
  readonly chosen: boolean;
  readonly rarity?: TroopRarity;
}

/** What a watching traitor's map shows over its Soldiers while it may choose: its status line (`traitorPickStatus`) and the type chips. */
export interface MapPicking {
  readonly status: string;
  readonly types: readonly MapTypeChip[];
}
