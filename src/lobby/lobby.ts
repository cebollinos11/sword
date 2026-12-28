/**
 * The Lobby: who is in a Room (or a Skirmish), where each of them sits, and
 * the Match settings, before and between Matches. Plain data and pure
 * functions, so the host can send it to every guest as is.
 *
 * Two teams of MAX_TEAM_SIZE Seats each. A Seat is Open (a human may take it),
 * Closed, an AI (difficulty, Weapon and Style), or a Player (a Member). Members are
 * the humans: the host is always first. A Room holds up to MAX_PLAYERS of
 * them, so no more Seats than that may be Open or taken by Players.
 *
 * Starting a Match bumps `generation` and records who plays it (`inMatch`); a
 * restart from the in-game menu is just another start. Each Match's Arena is
 * the Map setting for the first and, for a Random Map, the next seed after
 * that (`nextMatchArena`). The Lineup of a Match
 * reads the Seats team by team: Player numbers follow the Members' order.
 *
 * In Gauntlet format (docs/plans/gauntlet.md) the Match is a Run: the Map must be a Random Map (its seed is the Run
 * seed), Players sit only on Team 0, and Team 1's Seats are set aside (kept for Duels): the Lineup fills Team 1 with
 * MAX_TEAM_SIZE Floor slots, each Floor deciding who stands there.
 *
 * In Battle format (docs/plans/big-battle.md) the Match is one Battle: each Player fights in their Team's army of Soldiers
 * against the other's, on a Battlefield of its own (a fresh seed each Battle). The Seats only say which Team each Player is
 * on (an AI Seat fields nobody: the armies are the Battle's); the Map and the Match length are set aside (kept for Duels).
 */
import { MAX_TEAM_SIZE, nextArenaName, parseGeneratedName, type MatchFormat } from '../sim';
import type { TroopRef } from '../sim/delver';
import { FLOOR_DIFFICULTY, MAX_PLAYERS, type Lineup, type LineupSlot, type PlayerNumber } from '../controllers';
import { applyBattleKnobs, storedSize, THROWING_DAGGERS, type BattleKnobs, type Size, type TuningData } from '../tuning';

/** The most humans a Room holds (and a Match fields). */
export { MAX_PLAYERS };
export const TEAM_COUNT = 2;
export const BEST_OF = [1, 3, 5] as const;
/** A Gauntlet's difficulties (absent from the settings: Normal). Easy plays `delver.easyPerPlayerSoldiers` in place of `delver.perPlayerSoldiers`. */
export const DELVER_DIFFICULTIES = ['Easy', 'Normal'] as const;
export type DelverDifficulty = (typeof DELVER_DIFFICULTIES)[number];

export interface Member {
  /** Stable for as long as the Member stays: the host is 0, guests count up from 1. */
  readonly id: number;
  readonly name: string;
  /** Their Weapon (a Tuning Data Weapon name). */
  readonly weapon: string;
  /** The Body they are drawn as (render-only; a name the renderer does not know is drawn as a random one). */
  readonly body: string;
  /** How tall and thick they are (absent: the standard body). */
  readonly size?: Size;
  /** Their Throwable in Duels (a Tuning Data Throwable name; absent: the Throwing Daggers, docs/plans/throwables.md, Stage 3). */
  readonly throwable?: string;
  /** Ready to start (guests; the host starts when everyone is). */
  readonly ready: boolean;
}

export type Seat =
  | { readonly kind: 'Open' }
  | { readonly kind: 'Closed' }
  | { readonly kind: 'Player'; readonly member: number }
  /**
   * An AI. `troop` (dev mode sets it, docs/plans/enemy-behaviours.md, Stage 0): in Duels it fights as that Delver Troop, and its difficulty,
   * Style, Quirks, Weapon and Size are ignored meanwhile (kept, for when the Troop is cleared); a Gauntlet or a Battle ignores it. `quirks`
   * (dev mode sets it, Stage 4): `ai.quirks` names it plays on top of its Style; absent for none. `throwable`: its Throwable in Duels (absent:
   * the Throwing Daggers; docs/plans/throwables.md, Stage 3).
   */
  | { readonly kind: 'AI'; readonly difficulty: string; readonly weapon: string; readonly style?: string; readonly quirks?: readonly string[]; readonly size?: Size; readonly throwable?: string; readonly troop?: TroopRef };

export type SeatKind = Seat['kind'];

export interface LobbySettings {
  /** The Arena (a Tuning Data Arena name, or a Random Map's `gen:<kit>:<seed>`: the seed of the first Match). */
  readonly arena: string;
  /** Best of N Duels (Duels only; a Run ignores it). */
  readonly bestOf: number;
  /** Duels (absent: the default), Gauntlet (a Run, on the Random Map, Team 1 the Floors' enemies) or Battle. */
  readonly format?: MatchFormat;
  /** A Battle's options: army size and hit rate (Battle only; absent: Tuning Data as it is). Every peer folds them in at the start (`runTuning`). */
  readonly battle?: BattleKnobs;
  /** A Gauntlet's difficulty (Gauntlet only; absent: Normal). Every peer folds it in at the start (`runTuning`). */
  readonly delverDifficulty?: DelverDifficulty;
}

export interface LobbyState {
  readonly settings: LobbySettings;
  /** Every human in the Lobby; the host first. */
  readonly members: readonly Member[];
  /** TEAM_COUNT teams of MAX_TEAM_SIZE Seats. */
  readonly teams: readonly (readonly Seat[])[];
  /** How many Matches were started; the current or last one's generation. */
  readonly generation: number;
  /** A Match is being played (the one numbered `generation`). */
  readonly playing: boolean;
  /** The Members playing it (a guest who joins meanwhile waits for the next). */
  readonly inMatch: readonly number[];
  /** The Arena Match `generation` started on, or null when none has since the Map was last set. */
  readonly matchArena: string | null;
}

export interface SeatRef {
  readonly team: number;
  readonly index: number;
}

/** What a started Match needs from the Lobby. Index p of `weapons`/`names`/`bodies`/`members` is Player p. */
export interface LobbyLineup {
  readonly lineup: Lineup;
  readonly weapons: readonly string[];
  readonly names: readonly string[];
  readonly bodies: readonly string[];
  readonly members: readonly number[];
}

export interface NewLobbyOptions {
  readonly host: { readonly name: string; readonly weapon: string; readonly body: string; readonly size?: Size; readonly throwable?: string };
  readonly settings: LobbySettings;
  /** Online: Open Seats for three guests (one beside the host, two opposite; in a Gauntlet two beside the host); offline this AI opposite. */
  readonly online: boolean;
  readonly ai: { readonly difficulty: string; readonly weapon: string };
}

const OPEN: Seat = { kind: 'Open' };
const CLOSED: Seat = { kind: 'Closed' };

/**
 * A fresh Lobby: the host on team 0; online, Open Seats for three guests (Open Seats field nobody), offline an AI on
 * team 1. An online Gauntlet opens every other Seat beside the host instead (a Run's Players all fight on Team 0), and
 * none opposite.
 */
export function newLobby(o: NewLobbyOptions): LobbyState {
  const row = (...first: Seat[]) => [...first, ...Array.from({ length: MAX_TEAM_SIZE - first.length }, () => CLOSED)];
  const host: Seat = { kind: 'Player', member: 0 };
  const gauntlet = o.settings.format === 'Gauntlet';
  const online = gauntlet ? [row(host, ...Array.from({ length: MAX_TEAM_SIZE - 1 }, () => OPEN)), row()] : [row(host, OPEN), row(OPEN, OPEN)];
  return {
    settings: o.settings,
    members: [{ id: 0, name: o.host.name, weapon: o.host.weapon, body: o.host.body, ...(o.host.size && { size: o.host.size }), ...ownThrowable(o.host.throwable), ready: true }],
    teams: o.online ? online : [row(host), row({ kind: 'AI', ...o.ai })],
    generation: 0,
    playing: false,
    inMatch: [],
    matchArena: null,
  };
}

export function seatAt(state: LobbyState, at: SeatRef): Seat | undefined {
  return state.teams[at.team]?.[at.index];
}

/** Where a Member sits, or null. */
export function seatOf(state: LobbyState, member: number): SeatRef | null {
  for (let team = 0; team < state.teams.length; team++) {
    const index = state.teams[team]!.findIndex((s) => s.kind === 'Player' && s.member === member);
    if (index >= 0) return { team, index };
  }
  return null;
}

export function member(state: LobbyState, id: number): Member | undefined {
  return state.members.find((m) => m.id === id);
}

/**
 * The Tuning Data a Match from these settings is played with: `tuning` itself, or for a Battle with options, its armies with them folded in
 * (`applyBattleKnobs`), or for an Easy Gauntlet its Warbands' party extras at `delver.easyPerPlayerSoldiers`. Every peer builds it from the Lobby, so their Tuning Data hashes still agree.
 */
export function runTuning(tuning: TuningData, settings: LobbySettings): TuningData {
  if (settings.format === 'Battle') {
    const battle = applyBattleKnobs(tuning.battle, settings.battle);
    return battle === tuning.battle ? tuning : { ...tuning, battle };
  }
  if (settings.format === 'Gauntlet' && settings.delverDifficulty === 'Easy') {
    const { delver } = tuning;
    return delver.perPlayerSoldiers === delver.easyPerPlayerSoldiers ? tuning : { ...tuning, delver: { ...delver, perPlayerSoldiers: delver.easyPerPlayerSoldiers } };
  }
  return tuning;
}

/** The Formats a Lobby offers, in a Skirmish and online alike, in the order it shows them: the main one first. */
export function lobbyFormats(): readonly MatchFormat[] {
  return ['Gauntlet', 'Duels', 'Battle'];
}

/** What the players know each Format as. (A Delver Run's Format is still `Gauntlet` on the wire and in the Simulation, its first name.) */
export const FORMAT_LABELS: Readonly<Record<MatchFormat, string>> = { Gauntlet: 'Delver', Duels: 'Duels', Battle: 'Battle' };

/** The Lobby plays a Battle (two armies, docs/plans/big-battle.md). */
export function isBattle(state: LobbyState): boolean {
  return state.settings.format === 'Battle';
}

/** The Lobby plays a Gauntlet Run (not Duels). */
export function isGauntlet(state: LobbyState): boolean {
  return state.settings.format === 'Gauntlet';
}

/** Every Player on Team 1 moved to Team 0 (swapping with an Open or Closed Seat, an AI last). Unchanged where Team 0 has no room. */
function playersToTeam0(state: LobbyState): LobbyState {
  let next = state;
  for (const id of next.members.map((m) => m.id)) {
    const at = seatOf(next, id);
    if (!at || at.team === 0) continue;
    const row = next.teams[0]!;
    const index = [row.findIndex((s) => s.kind === 'Open' || s.kind === 'Closed'), row.findIndex((s) => s.kind === 'AI')].find((i) => i >= 0);
    if (index === undefined) continue;
    const target = row[index]!;
    next = withSeat(withSeat(next, { team: 0, index }, { kind: 'Player', member: id }), at, target);
  }
  return next;
}

/** A Random Map's name (`gen:<kit>:<seed>`), not a hand-made Arena. */
function isRandomMap(arena: string): boolean {
  try {
    return parseGeneratedName(arena) !== null;
  } catch {
    return false;
  }
}

/** Seats a human could take or holds: Open and Player Seats. */
export function humanSeats(state: LobbyState): number {
  return state.teams.flat().filter((s) => s.kind === 'Open' || s.kind === 'Player').length;
}

/** Fighters a team would field: its Players and AIs (in a Gauntlet, Team 1 always fields its MAX_TEAM_SIZE Floor slots; in a Battle, its Players only). */
export function teamSize(state: LobbyState, team: number): number {
  if (team === 1 && isGauntlet(state)) return MAX_TEAM_SIZE;
  const battle = isBattle(state);
  return (state.teams[team] ?? []).filter((s) => s.kind === 'Player' || (s.kind === 'AI' && !battle)).length;
}

/** May this Seat be set to `kind` (by the host)? Player Seats are the Members' own; Open Seats stay within MAX_PLAYERS. */
export function canSetSeat(state: LobbyState, at: SeatRef, kind: Exclude<SeatKind, 'Player'>): boolean {
  const seat = seatAt(state, at);
  if (!seat || seat.kind === 'Player') return false;
  if (kind === 'Open' && seat.kind !== 'Open') return humanSeats(state) < MAX_PLAYERS;
  return true;
}

function withSeat(state: LobbyState, at: SeatRef, seat: Seat): LobbyState {
  return { ...state, teams: state.teams.map((row, t) => (t === at.team ? row.map((s, i) => (i === at.index ? seat : s)) : row)) };
}

/** Set a Seat to Open, Closed or an AI (host only). Unchanged if not allowed. */
export function setSeat(state: LobbyState, at: SeatRef, seat: Exclude<Seat, { kind: 'Player' }>): LobbyState {
  return canSetSeat(state, at, seat.kind) ? withSeat(state, at, seat) : state;
}

/**
 * Move a Member to another Seat by swapping: whatever sat there (Open, Closed or an AI) takes the
 * Member's old Seat. Another Player's Seat cannot be taken. Unchanged if not allowed.
 */
export function moveMember(state: LobbyState, id: number, to: SeatRef): LobbyState {
  const from = seatOf(state, id);
  const target = seatAt(state, to);
  // A Gauntlet's Players may sit on Team 1 too: its traitors (docs/plans/delver.md, Stage 8a).
  if (!from || !target || target.kind === 'Player') return state;
  return withSeat(withSeat(state, to, { kind: 'Player', member: id }), from, target);
}

/**
 * A guest joins into an Open Seat of the team fielding fewer Fighters (the later team on a tie, so opposite the host; in
 * a Gauntlet only Team 0); null when none is Open (the Room is full).
 */
export function join(state: LobbyState, m: Member): LobbyState | null {
  if (state.members.length >= MAX_PLAYERS || member(state, m.id)) return null;
  let best: SeatRef | null = null;
  for (let team = isGauntlet(state) ? 0 : state.teams.length - 1; team >= 0; team--) {
    const index = state.teams[team]!.findIndex((s) => s.kind === 'Open');
    if (index >= 0 && (!best || teamSize(state, team) < teamSize(state, best.team))) best = { team, index };
  }
  return best && withSeat({ ...state, members: [...state.members, m] }, best, { kind: 'Player', member: m.id });
}

/** A guest leaves: their Seat opens again. */
export function leave(state: LobbyState, id: number): LobbyState {
  if (id === 0 || !member(state, id)) return state;
  const at = seatOf(state, id);
  const left: LobbyState = { ...state, members: state.members.filter((m) => m.id !== id), inMatch: state.inMatch.filter((m) => m !== id) };
  return at ? withSeat(left, at, OPEN) : left;
}

const sameSize = (a: Size | undefined, b: Size | undefined): boolean => (a?.height ?? 1) === (b?.height ?? 1) && (a?.thick ?? 1) === (b?.thick ?? 1);

/** `{ throwable }` for a Throwable other than the Throwing Daggers, or nothing (they are what absent means). */
export const ownThrowable = (throwable: string | undefined): { throwable?: string } => (throwable === undefined || throwable === THROWING_DAGGERS ? {} : { throwable });

/** A Member with `patch` laid over it (a `throwable` given as undefined or THROWING_DAGGERS: back to the Throwing Daggers). */
export function updateMember(state: LobbyState, id: number, patch: Partial<Omit<Member, 'id'>>): LobbyState {
  const old = member(state, id);
  if (!old) return state;
  const { size, throwable, ...merged } = { ...old, ...patch };
  const kept = storedSize(size);
  const fresh: Member = { ...merged, ...(kept ? { size: kept } : {}), ...ownThrowable(throwable) };
  if (fresh.name === old.name && fresh.weapon === old.weapon && fresh.body === old.body && sameSize(fresh.size, old.size) && fresh.throwable === old.throwable && fresh.ready === old.ready) return state;
  return { ...state, members: state.members.map((m) => (m.id === id ? fresh : m)) };
}

/**
 * Setting the Map (even to the one it was: a seed typed in again) starts the run of Arenas over: the next Match is on it.
 * A Gauntlet keeps its Random Map: a hand-made one is ignored. The Format changes through `setFormat`.
 */
export function updateSettings(state: LobbyState, patch: Partial<Omit<LobbySettings, 'format'>>): LobbyState {
  const { arena, ...rest } = patch;
  const keep = arena === undefined || (isGauntlet(state) && !isRandomMap(arena));
  if (keep && Object.keys(rest).length === 0) return state;
  return { ...state, settings: { ...state.settings, ...rest, ...(keep ? {} : { arena }) }, ...(keep ? {} : { matchArena: null }) };
}

/**
 * Why the Lobby cannot switch to `format` now, or null: switching to a Gauntlet seats every Player on Team 0 (`setFormat`), which holds
 * MAX_TEAM_SIZE (Players may move to Team 1 as traitors afterwards); a Battle takes any Players.
 */
export function formatProblem(state: LobbyState, format: MatchFormat): string | null {
  if (format !== 'Gauntlet') return null;
  const players = state.teams.flat().filter((s) => s.kind === 'Player').length;
  return players > MAX_TEAM_SIZE ? `Switching to Delver seats every player on Team 0, which holds ${MAX_TEAM_SIZE}; this Lobby has ${players}.` : null;
}

/**
 * `state`, just switched from a Gauntlet, on `arena`. A Room opened as a Gauntlet has every Open Seat beside the host and nobody opposite: they become
 * a new Room's of Duels (`newLobby`), one beside the host and two opposite.
 */
function leaveGauntlet(state: LobbyState, arena: string): LobbyState {
  let next: LobbyState = { ...state, settings: { ...state.settings, arena }, matchArena: null };
  const open = (team: number) => next.teams[team]!.flatMap((s, index) => (s.kind === 'Open' ? [{ team, index }] : []));
  if (open(0).length === 0 || next.teams[1]!.some((s) => s.kind !== 'Closed')) return next;
  for (const at of open(0).slice(1)) next = withSeat(next, at, CLOSED);
  for (const index of [0, 1]) next = withSeat(next, { team: 1, index }, OPEN);
  return next;
}

/**
 * Switch the Format (host only). Gauntlet forces a Random Map: a hand-made Map gives way to `arena` (a Random Map
 * with a fresh seed, picked by the caller), and moves every Player on Team 1 to Team 0 (swapping with what sat there,
 * an AI last). Online, Team 1's Open Seats then move to Team 0's Empty ones, so guests can still join a Run (they join
 * only on Team 0). Leaving Gauntlet undoes both: the Run's Random Map gives way to `arena`, and an empty Team 1 opens to guests
 * (`leaveGauntlet`). Unchanged when `formatProblem` refuses it.
 */
export function setFormat(state: LobbyState, format: MatchFormat, arena: string): LobbyState {
  if ((state.settings.format ?? 'Duels') === format || formatProblem(state, format)) return state;
  let next: LobbyState = { ...state, settings: { ...state.settings, format } };
  if (format !== 'Gauntlet') return isGauntlet(state) ? leaveGauntlet(next, arena) : next;
  if (!isRandomMap(next.settings.arena)) next = { ...next, settings: { ...next.settings, arena }, matchArena: null };
  next = playersToTeam0(next);
  for (let index = 0; index < MAX_TEAM_SIZE; index++) {
    if (next.teams[1]![index]!.kind !== 'Open') continue;
    const empty = next.teams[0]!.findIndex((s) => s.kind === 'Closed');
    if (empty < 0) break;
    next = withSeat(withSeat(next, { team: 0, index: empty }, OPEN), { team: 1, index }, CLOSED);
  }
  return next;
}

/**
 * The Arena the next Match is played on: the Map setting, or after a Match on it, the one after the Arena last
 * played (`played`, when a Rematch online moved on from the one the Match started on): a Random Map's next seed.
 */
export function nextMatchArena(state: LobbyState, played?: string): string {
  return state.matchArena === null ? state.settings.arena : nextArenaName(played ?? state.matchArena);
}

/** `{ size }` of Member `id`, or nothing for the standard body. */
const memberSize = (state: LobbyState, id: number): { size?: Size } => {
  const size = member(state, id)?.size;
  return size ? { size } : {};
};

/** `{ throwable }` of Member `id`, or nothing for the Throwing Daggers. */
const memberThrowable = (state: LobbyState, id: number): { throwable?: string } => ownThrowable(member(state, id)?.throwable);

/**
 * Who fights, read off the Seats team by team (Open and Closed Seats field nobody); in a Gauntlet Team 0's, then MAX_TEAM_SIZE Floor slots.
 * In Duels an AI Seat's Troop goes into its slot, and each Player's and AI Seat's Throwable into theirs (a Run's and a Battle's are not picked here).
 */
export function lobbyLineup(state: LobbyState): LobbyLineup {
  const gauntlet = isGauntlet(state);
  // A Battle's Lineup names only its Players: its armies are the Battle's own.
  const battle = isBattle(state);
  const duels = !gauntlet && !battle;
  const seated = state.members.filter((m) => seatOf(state, m.id));
  const playerOf = (id: number) => seated.findIndex((m) => m.id === id) as PlayerNumber;
  const lineup: LineupSlot[] = [];
  state.teams.forEach((row, team) => {
    if (gauntlet && team === 1) {
      // A Run's Team 1 Players are its traitors, first (docs/plans/delver.md, Stage 8a); the Floors fill the rest.
      let k = 0;
      for (const s of row) if (s.kind === 'Player') lineup.push({ team, pilot: { kind: 'Player', player: playerOf(s.member) }, ...memberSize(state, s.member) }), k++;
      for (; k < MAX_TEAM_SIZE; k++) lineup.push({ team, pilot: { kind: 'AI', difficulty: FLOOR_DIFFICULTY } });
      return;
    }
    for (const s of row) {
      if (s.kind === 'Player') lineup.push({ team, pilot: { kind: 'Player', player: playerOf(s.member) }, ...memberSize(state, s.member), ...(duels ? memberThrowable(state, s.member) : {}) });
      // A Seat's Troop only fights in Duels (a Gauntlet's Team 0 AIs are the party's allies).
      else if (s.kind === 'AI' && !battle) lineup.push({ team, pilot: { kind: 'AI', difficulty: s.difficulty, ...(s.style === undefined ? {} : { style: s.style }), ...(s.quirks === undefined ? {} : { quirks: s.quirks }) }, weapon: s.weapon, ...(s.size && { size: s.size }), ...(duels ? ownThrowable(s.throwable) : {}), ...(s.troop && !gauntlet ? { troop: s.troop } : {}) });
    }
  });
  return { lineup, weapons: seated.map((m) => m.weapon), names: seated.map((m) => m.name), bodies: seated.map((m) => m.body), members: seated.map((m) => m.id) };
}

/** Why a Match cannot start now, or null. `requireReady`: every guest must be ready (a start from the Lobby, not a restart). */
export function startProblem(state: LobbyState, requireReady: boolean): string | null {
  // A Battle's armies are its own: its Players need only a Seat (the host always has one), on either Team.
  if (!isBattle(state)) {
    for (let team = 0; team < state.teams.length; team++) {
      if (teamSize(state, team) === 0) return `Team ${team + 1} needs at least one Fighter.`;
    }
  }
  if (requireReady) {
    const waiting = state.members.find((m) => m.id !== 0 && !m.ready);
    if (waiting) return `Waiting for ${waiting.name} to be ready.`;
  }
  return null;
}

/**
 * Start (or restart) a Match: a new generation, played by every seated Member on the next Arena (`nextMatchArena`,
 * `played` as there); everyone's ready flag resets.
 */
export function startMatch(state: LobbyState, played?: string): LobbyState {
  return {
    ...state,
    matchArena: nextMatchArena(state, played),
    generation: state.generation + 1,
    playing: true,
    inMatch: lobbyLineup(state).members,
    members: state.members.map((m) => ({ ...m, ready: m.id === 0 })),
  };
}

/** Back to the Lobby: the Match ends for everyone. */
export function endMatch(state: LobbyState): LobbyState {
  return { ...state, playing: false, inMatch: [] };
}
