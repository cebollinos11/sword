/**
 * The Lobby's messages on the Room channel. Shape checks only (what came over
 * the wire); whether the Weapons, Arenas, difficulties and Styles exist is for Tuning
 * Data to say, and the Lobby functions keep the Seats consistent.
 */
import { MAX_TEAM_SIZE } from '../sim';
import { BATTLE_KNOB_KEYS, isSize, MAX_MAP_NAME, type Size } from '../tuning';
import { lobbyFormatOnMap, quirkList, troopRef } from '../net';
import * as v from '../validate';
import { DELVER_DIFFICULTIES, MAX_PLAYERS, TEAM_COUNT, type LobbyState, type SeatRef } from './lobby';

export type RefuseLobbyReason = 'RoomFull' | 'TuningDataMismatch' | 'ProtocolMismatch';

export type LobbyMessage =
  /** Guest → host, repeated until the first `lobby` arrives. */
  | { readonly type: 'join'; readonly protocol: number; readonly tuningHash: string; readonly name: string; readonly weapon: string; readonly body: string; readonly size?: Size; readonly throwable?: string }
  /** Host → guest: the whole Lobby, the guest's Member id, and the last of its sequence numbers applied. */
  | { readonly type: 'lobby'; readonly state: LobbyState; readonly you: number; readonly ack: number }
  /** Host → guest: turned away. The link closes soon after. */
  | { readonly type: 'refuse'; readonly reason: RefuseLobbyReason }
  /** Guest → host: its wishes, in full; `seat` asks to move there (once per `seq`). */
  | {
      readonly type: 'member';
      readonly seq: number;
      readonly name: string;
      readonly weapon: string;
      readonly body: string;
      readonly size?: Size;
      /** Absent: the Throwing Daggers. */
      readonly throwable?: string;
      readonly ready: boolean;
      readonly seat: SeatRef | null;
    };

const short = (x: unknown, path: string): string => v.text(x, path, 0, 64);
/** A name of something in Tuning Data (a Throwable): never empty. */
const named = (x: unknown, path: string): string => v.text(x, path, 1, 64);
const size = (x: unknown, path: string): Size => (v.check(isSize(x), path, 'a Size', x), x as Size);
const REASONS: readonly RefuseLobbyReason[] = ['RoomFull', 'TuningDataMismatch', 'ProtocolMismatch'];

function seatRef(x: unknown, path: string): SeatRef {
  const o = v.object(x, path);
  v.index(o.team, v.at(path, 'team'), TEAM_COUNT);
  v.index(o.index, v.at(path, 'index'), MAX_TEAM_SIZE);
  return o as unknown as SeatRef;
}

const BATTLE_KNOBS: ReadonlySet<string> = new Set(BATTLE_KNOB_KEYS);

/** A Battle's knobs: numbers, each optional, and a short map name; `applyBattleKnobs` holds each to its range (an unknown map is the open field). */
function battleKnobs(x: unknown, path: string): void {
  for (const [k, knob] of Object.entries(v.object(x, path))) {
    if (k === 'map' && typeof knob === 'string') v.text(knob, v.at(path, 'map'), 1, MAX_MAP_NAME);
    else if (BATTLE_KNOBS.has(k)) v.number(knob, v.at(path, k));
    else v.fail(v.at(path, k), `absent (the knobs are ${[...BATTLE_KNOBS, 'map'].join(', ')})`, knob);
  }
}

function seat(x: unknown, path: string): void {
  const o = v.object(x, path);
  switch (o.kind) {
    case 'Open':
    case 'Closed':
      return;
    case 'Player':
      v.count(o.member, v.at(path, 'member'));
      return;
    case 'AI':
      short(o.difficulty, v.at(path, 'difficulty'));
      short(o.weapon, v.at(path, 'weapon'));
      v.optional(o.style, v.at(path, 'style'), short);
      v.optional(o.quirks, v.at(path, 'quirks'), quirkList);
      v.optional(o.size, v.at(path, 'size'), size);
      v.optional(o.throwable, v.at(path, 'throwable'), named);
      v.optional(o.troop, v.at(path, 'troop'), troopRef);
      return;
    default:
      v.fail(v.at(path, 'kind'), '"Open", "Closed", "Player" or "AI"', o.kind);
  }
}

function member(x: unknown, path: string): void {
  const o = v.object(x, path);
  v.count(o.id, v.at(path, 'id'));
  short(o.name, v.at(path, 'name'));
  short(o.weapon, v.at(path, 'weapon'));
  short(o.body, v.at(path, 'body'));
  v.optional(o.size, v.at(path, 'size'), size);
  v.optional(o.throwable, v.at(path, 'throwable'), named);
  v.bool(o.ready, v.at(path, 'ready'));
}

function lobbyState(x: unknown, path: string): LobbyState {
  const o = v.object(x, path);
  const settings = v.object(o.settings, v.at(path, 'settings'));
  short(settings.arena, v.at(v.at(path, 'settings'), 'arena'));
  v.int(settings.bestOf, v.at(v.at(path, 'settings'), 'bestOf'), 1);
  // A Format this build knows (absent: Duels), and a Gauntlet only on a Random Map.
  lobbyFormatOnMap(settings.format, settings.arena, v.at(v.at(path, 'settings'), 'format'));
  v.optional(settings.battle, v.at(v.at(path, 'settings'), 'battle'), battleKnobs);
  v.optional(settings.delverDifficulty, v.at(v.at(path, 'settings'), 'delverDifficulty'), (d, p) => v.oneOf(DELVER_DIFFICULTIES, d, p));
  v.length(v.arrayOf(o.members, v.at(path, 'members'), member), v.at(path, 'members'), 1, MAX_PLAYERS);
  const teams = v.arrayOf(o.teams, v.at(path, 'teams'), (row, p) => v.length(v.arrayOf(row, p, seat), p, MAX_TEAM_SIZE, MAX_TEAM_SIZE));
  v.length(teams, v.at(path, 'teams'), TEAM_COUNT, TEAM_COUNT);
  v.count(o.generation, v.at(path, 'generation'));
  v.bool(o.playing, v.at(path, 'playing'));
  v.arrayOf(o.inMatch, v.at(path, 'inMatch'), v.count);
  v.nullable(o.matchArena, v.at(path, 'matchArena'), (a, p) => lobbyFormatOnMap(settings.format, short(a, p), p));
  return o as unknown as LobbyState;
}

/** The message typed; throws a `ValidationError` naming the first field with the wrong shape. */
export function readLobbyMessage(m: unknown): LobbyMessage {
  return v.checked(() => lobbyMessage(m));
}

function lobbyMessage(m: unknown): LobbyMessage {
  const o = v.object(m, 'message');
  switch (o.type) {
    case 'join':
      v.int(o.protocol, 'join.protocol');
      short(o.tuningHash, 'join.tuningHash');
      short(o.name, 'join.name');
      short(o.weapon, 'join.weapon');
      short(o.body, 'join.body');
      v.optional(o.size, 'join.size', size);
      v.optional(o.throwable, 'join.throwable', named);
      break;
    case 'lobby':
      lobbyState(o.state, 'lobby.state');
      v.count(o.you, 'lobby.you');
      v.int(o.ack, 'lobby.ack');
      break;
    case 'refuse':
      v.oneOf(REASONS, o.reason, 'refuse.reason');
      break;
    case 'member':
      v.int(o.seq, 'member.seq');
      short(o.name, 'member.name');
      short(o.weapon, 'member.weapon');
      short(o.body, 'member.body');
      v.optional(o.size, 'member.size', size);
      v.optional(o.throwable, 'member.throwable', named);
      v.bool(o.ready, 'member.ready');
      v.nullable(o.seat, 'member.seat', seatRef);
      break;
    default:
      v.fail('message.type', '"join", "lobby", "refuse" or "member"', o.type);
  }
  return o as unknown as LobbyMessage;
}

/** The message typed, or null when any field has the wrong shape (a broken or hostile peer is ignored; `readLobbyMessage` says why). */
export function parseLobbyMessage(m: unknown): LobbyMessage | null {
  return v.orNull(() => lobbyMessage(m));
}
