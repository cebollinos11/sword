import * as DMath from '../detMath';
import { ATTACK_PHASES, companionSlot, HOLD_PHASES, JOINT_NAMES, KEY_NAMES, WHIRLWIND_PHASES, DIRECTIONS, isBattleName, MATCH_FORMATS, MAX_TEAM_SIZE, MODS_KEYS, parseGeneratedName, runPlayers, type Intent, type MatchConfig, type MatchFormat, type MatchOptions, type KnockdownPhase, type MatchState, type SoldierRole, type StaggerCause, type Vec3 } from '../sim';
import { AI_MODES, DEFENCE_KINDS, JUMP_STAGES, MAX_PLAYERS, type Lineup } from '../controllers';
import { runFloorArena } from '../sim/delver/world';
import { isBodySize, MAX_FLOOR_TROOPS, MAX_OBJECTIVES, MAX_SQUAD_PLACES, MAX_TROOPS, enchantCap, MAX_WIRE_GRADE, RELIC_CHANCES, SPARSE_MODS } from '../tuning';
import * as v from '../validate';
import { isFiniteNumber, isInt, isObject, type Obj } from '../validate';

/** A part-drunk Consumable's HP left on the wire: a sanity cap (a Grade's HP is Tuning Data's, and Grades have no upper bound). */
const MAX_WIRE_HP = 1_000_000;
/** A combined Throwable's extra ammo on the wire: a sanity cap (each combine adds one, with no upper bound, as Grades). */
const MAX_WIRE_AMMO = 999;

/** Bumped whenever the wire format changes; peers with different protocols refuse each other. 54: the Intent's `combine` (two identical items made one a Rarity higher). 56: the Keys (docs/plans/keys.md: Key pickups, a Fighter's `keyBag`, the Run's `unlocked`). 57: an Item's `grade` (a whole number) in place of its `rarity` (docs/plans/item-grades.md). 58: Grades without a cap (1 to 999 on the wire), a combine of any two Grades of one name at the higher + 1, and the fail curves (docs/plans/item-grades.md, Stage 2). 59: a Relic raised in its Weapon socket, and a two-Weapon combine's Relics overflowing to the bag and floor in place of its refusal (the `ItemCombined` event's `socket`, `bagged` and `dropped`; docs/plans/item-grades.md, Stage 3). 60: drops roll a base Grade by tier plus a bonus, past Grade 3 (docs/plans/item-grades.md, Stage 4), so peers on older builds would roll different drops. 61: `kickPush` grows logarithmically past 3 times in place of stopping at 4 (Grades 4 and up of Steel Boots push differently; docs/plans/item-grades.md, Tuning results). 62: a push stops at the first Wall on its way (ADR 0035), so a move that went through a Wall plays differently. 63: a combine is won or lost by the Player's hammer strikes (the Intent's `combine.missed`), no longer rolled (docs/plans/item-grades.md, "Hammer strikes"). 64: the Grades branch joined with main's own 57 to 59: the Cartwheel (the Intent's `cartwheel`, the Action, the AI's `throwPlan.wheel`), the AI's Cartwheel Attack (`wheelPlan`) and `activities` in the Intents message. 66: a Player in a Run may have no Weapon, and combine any it has equipped, so an inventory's `weapons` may be empty. 67: an unarmed Troop (a Fighter's `noWeapon`, a Duel Troop's `unarmed`). 68: a Floor's Doors (docs/plans/doors.md: the Run's `doors`), and a Floor's fields no longer lead through a slanted Wall (`trace`). 69: Rage (docs/plans/rage.md: a Fighter's `rage`, the config's `metered`). 70: Disarming (a Fighter's `lost`, an Attack's `chamberedEarly`; docs/plans/disarm.md) and the Primed Blade (`primed`, `specialHeld`). 71: the Bind (the Action, the Stagger cause `Disarmed`; docs/plans/disarm.md). 72: an early Chamber Disarms by a Bind too (the Action's `chamber` and `torn`). 73: Specials by name (docs/plans/specials.md): the Intent's `special` in place of `whirlwind`, a Fighter's `special` in place of `primed`. 74: timed effects (docs/plans/specials.md, Stage 2): the last Tick and the Weapon of a Fighter's `special`, an Attack's `pace` and that of the Stagger it causes. 75: casts (docs/plans/specials.md, Stage 3): the Cast Action, a Slow's own `factor`, which `shot` of a cast one in flight is. 76: holds (docs/plans/specials.md, Stage 4): the Hold Action of both sides, a Fighter's `thrown`. 77: a thrown body's `bowled`, and the AI's Specials (docs/plans/specials.md, Stage 5): the `special` it sees on a Fighter, its `special` and `specialReads`. 78: a wave in flight (docs/plans/specials.md, Stage 6: a thrown thing's `wave`, an AI's Attack plan's), and a Special of that kind switched on. 79: Mods have `rageGain` (the Wreath of Wrath) in place of `healOnClear`. 80: an AI's Attack plan that is a leg `sweep`. 81: a Crescent Wave's charge and sight, and an AI's plan to leap. 82: a Warband sees by a line from eyes to shoulders, heights, Sizes and crouching counted (`sim/sight.ts`). 83: the `hipTurn` of a pose a Motion blends from. 84: a Weapon's own Special (an Item's `special`, a Fighter's `weaponSpecial`, a Duel Troop's `special`) and the one a combine keeps (the Intent's `combine.special`). 85: a cast's shots in rounds (the `castAt` of one in flight). 87: no new bytes, but a rare enemy may drop its own Weapon and an AI's first Special waits by its `startRest`, so an old peer would play another Match (docs/plans/delver-troops.md). 88: no new bytes, but an unaware Warband walks on with all its Soldiers promoted, so an old peer would play another Match. 89: no new bytes, but every hold catches one in the air or knocked down and misses one crouched, and the Hook and Fling winds up longer, so an old peer would play another Match. 90: a Knockdown driven into a Wall hurts, once (a Wall Slam: its Action's `slammed`). 91: a Kick's `stomp`, and its `whiff` and playhead no longer whole Ticks. 92: an AI Stomps (its memory's `stomp`). 93: the `plain` inventory a Player holds in Duels and in a Battle (ADR 0042). 94: no new bytes, but a Beginner, Skilled or Expert AI raises its Block against a Throwing Knife or a Grappling Hook only its Reaction Time after it left the hand, so an old peer would play another Match. 95: a charged Grappling Hook in flight (`unblockable`). 96: no new bytes, but an AI walks round a Wall between it and its enemy, so an old peer would play another Match. 97: Consumables have Grades (a Health Potion holds 100 HP a Grade) and an Item may carry the `hp` a part-drunk one has left (docs/plans/potion-tiers.md). 98: no new bytes, but a Throwable may explode (the Fireworks Cannon), so an old peer would play another Match. 99: the Rapier (docs/plans/rapier.md: a Fighter's and an Attack's `riposte`) and a cast's dash (whom it has `struck`). 100: no new bytes, but a Recovery Roll that would kill its Fighter never starts, so an old peer would play another Match. 101: no new bytes, but a Fireworks Cannon throws its shooter back (`kickback`), so an old peer would play another Match. 102: no new bytes, but an AI walking to a spot goes round a Wall in its way, and a Warband's drops keep clear of a drawn room's rails and walls, so an old peer would play another Match. 103: a Run's AI allies and Companion hold inventories the Players manage (docs/plans/ally-inventory.md: a slot's `of`, `wieldFor`, `buyFor`, an inventory's `gifted` and `born`). 104: no new bytes, but a themed Floor always fields its theme's own Troops (docs/plans/delver-troops.md, "Themed Troops"), so an old peer would deal other Warbands. 105: the `specialPower` Mod (the Special Power Upgrade, docs/plans/delver-xp.md) and the Fury Upgrade. 106: no new bytes, but a dash and a hold can begin in a Jump, so an old peer would play another Match. 107: no new bytes, but an AI answers Specials otherwise (docs/plans/specials.md, "The AI, a second pass"), so an old peer would play another Match. 108: a new Body and rare Troop, the Slickman (docs/plans/delver-troops.md), so an old peer would deal other Floors and not know the Body. 109: an Item's `ammo` (a combined Throwable's extra ammo). 110: what is stuck and counting down (docs/plans/explosive-ace.md: the state's `lodged`). 111: a Fighter's Throwable slot may be empty (its and a Duel Troop's `noThrowable`), and the Throwing Knives are an Item like any other, which loot can be. 112: no new bytes, but a Player's Primed Blade parries by itself and catches a guard (docs/plans/primed-blade.md), so an old peer would play another Match. 113: the Rear Stab (the Intent's `back`, an Attack's `rear`), the `reverse` grip of a hand a Motion blends from, and an AI's Attack plan that is one (`rear`). 114: no new bytes, but giants (docs/plans/delver-giants.md) stand in the great Halls and a Fighter's Size may be up to 3, so an old peer would deal other Floors and refuse it. 115: a giant's Stomp (a Kick's `giant`), its Boulder and its Hurl. 116: the Stomp, the Hurl and the Boulder are anyone's. 117: the magic mirror (docs/plans/mirror.md): a Floor's `mirror` in the Run and its Duel. 118: a Fighter's `form` and an Attack's `windUp` (docs/plans/forms.md), the potions that give one, which loot can be and a Troop may carry (a Fighter's `potion`, a Crowd's `drunk`). 119: no new bytes, but no Kick knocks a giant down, and giants stand on other Floors (`giantPace`). 120: whom a Special is passing over as they duck (`ducking`, on a Whirlwind, a hold and a Special's projectile). 121: a Recovery Roll may go back (a Knockdown's `side`), and the AI's does. 122: no new bytes, but the mirror's Floor has its Stairs locked and its Reflections drop the Exit Key, so an old peer would play another Match. 123: a resync names the -0s JSON cannot carry (`negativeZeros`), and takes an AI ally's heal at a fire and what was dropped from an ally's inventory, which an old guest refused; a Warband its own side hurts chases nobody yet. 124: no new bytes, but the Simulation and the AI use our own sine, exponential and the like (`detMath.ts`), so an old peer would play another Match. */
export const PROTOCOL_VERSION = 124;

/** The most Fighters a Duel or a Run fields: two full teams. */
const MAX_FIGHTERS = 2 * MAX_TEAM_SIZE;
/** The most Fighters a Battle's Fighter Pool fields on the wire (Tuning Data's `battle.bubble.poolSize` says exactly how many). */
const MAX_POOL = 64;
/** The most Soldiers a Battle's Crowd holds on the wire (Tuning Data's `battle.armySize` says exactly how many). */
const MAX_SOLDIERS = 20_000;
/** The most Bodies a Troop names, as a Crowd's `look` may index. */
const MAX_LOOKS = 16;

/**
 * Sent repeatedly while connecting. A guest's hello carries its Weapon pick. The host's, once it has
 * every guest's, carries the Match options, the Lineup, every Player's pick (`weapons`, index = Player
 * number) and which Player the guest it goes to is (`player`).
 */
export interface HelloMessage {
  readonly type: 'hello';
  readonly protocol: number;
  readonly tuningHash: string;
  readonly weapon?: string;
  readonly match?: MatchOptions;
  readonly lineup?: Lineup;
  readonly weapons?: readonly string[];
  readonly player?: number;
}

/** "I refused you": lets the peer surface the refusal even if our hello was lost. */
export interface RefuseMessage {
  readonly type: 'refuse';
  readonly reason: RefuseReason;
  readonly tuningHash: string;
}

/** One Player's Intents for Ticks `from`, `from + 1`, ... */
export interface IntentStream {
  readonly player: number;
  readonly from: number;
  readonly intents: readonly Intent[];
}

/** A Player who left mid-Match: the AI drives their Fighter from Tick `tick` on. */
export interface DroppedPlayer {
  readonly player: number;
  readonly tick: number;
}

/** What a Player may be doing on its inventory screen: looking at its items, dragging one, combining two, or on the Upgrades tab. */
export const ACTIVITIES = ['Items', 'Moving', 'Combining', 'Upgrades'] as const;
export type Activity = (typeof ACTIVITIES)[number];

/** Player `player` has its inventory screen open and is doing `activity` there. Cosmetic: for the name tags, never the Simulation. */
export interface PlayerActivity {
  readonly player: number;
  readonly activity: Activity;
}

/**
 * Intents, in streams: a guest sends its own; the host sends its own and relays every other
 * guest's (each stream from where the peer's ack leaves off, so a lost packet is covered by the
 * next one). `tick` is the sender's current Tick; `acks[p]` the last Tick up to which the sender
 * holds all of Player p's Intents. The host also lists the Players who left (`dropped`).
 * `activities` says who is on their inventory screen now (a guest: itself; the host: itself and the other guests); a Player not listed is not.
 */
export interface IntentsMessage {
  readonly type: 'intents';
  readonly tick: number;
  readonly streams: readonly IntentStream[];
  readonly acks: readonly number[];
  readonly dropped?: readonly DroppedPlayer[];
  readonly activities?: readonly PlayerActivity[];
}

/** Host → guest: the state hash of a confirmed Tick. */
export interface ChecksumMessage {
  readonly type: 'checksum';
  readonly tick: number;
  readonly hash: string;
}

/** Guest → host: my hash at `tick` differs from yours; send me your state. */
export interface ResyncRequestMessage {
  readonly type: 'resyncRequest';
  readonly tick: number;
}

/**
 * Host → guest: the host's confirmed Match state at `tick` and its AI Controllers' memory then (one
 * entry per Fighter, null where no AI drives it yet), plus the other Players' Intents up to `tick`
 * that the guest may not have yet.
 */
export interface ResyncMessage {
  readonly type: 'resync';
  readonly tick: number;
  readonly state: MatchState;
  readonly ai: readonly unknown[];
  readonly streams: readonly IntentStream[];
  /**
   * Where `state` and `ai` hold a negative zero (`negativeZeros`; absent: nowhere). JSON writes -0 as 0, but the checksum tells them apart: without
   * these a guest would adopt a state that hashes differently from the host's, and resync for as long as the -0 stands.
   */
  readonly negativeZeros?: readonly WirePath[];
}

/** A place in a message: the keys and indices that lead to it. */
export type WirePath = readonly (string | number)[];

/** Every place in `value` (plain data) that holds -0, which JSON cannot carry. */
export function negativeZeros(value: unknown): WirePath[] {
  const found: WirePath[] = [];
  const path: (string | number)[] = [];
  const visit = (v: unknown): void => {
    if (Object.is(v, -0)) found.push([...path]);
    if (v === null || typeof v !== 'object') return;
    for (const key of Array.isArray(v) ? v.keys() : Object.keys(v)) {
      path.push(key);
      visit((v as Record<string | number, unknown>)[key]);
      path.pop();
    }
  };
  visit(value);
  return found;
}

/** Put the -0s back into `value`, fresh off the wire, in place. A path that does not lead to a 0 of its own is ignored: it can change nothing else. */
export function restoreNegativeZeros(value: unknown, paths: readonly WirePath[]): void {
  for (const path of paths) {
    let at = value;
    path.forEach((key, k) => {
      if (at === null || typeof at !== 'object' || !Object.hasOwn(at, key)) return void (at = undefined);
      const held = at as Record<string | number, unknown>;
      if (k < path.length - 1) at = held[key];
      else if (held[key] === 0) held[key] = -0;
    });
  }
}

/**
 * Round-trip probe: the peer answers with a `pong` carrying the same `sent` stamp (the sender's own clock), and how long a
 * message waits on its main thread before it is handled (`lag`, ms: see MainThreadLag), so the round trip splits into network and CPU.
 */
export interface PingMessage {
  readonly type: 'ping' | 'pong';
  readonly sent: number;
  /** Pong only; absent from an older peer. */
  readonly lag?: number;
}

export type RefuseReason = 'TuningDataMismatch' | 'ProtocolMismatch';

export type NetMessage = HelloMessage | RefuseMessage | IntentsMessage | ChecksumMessage | ResyncRequestMessage | ResyncMessage | PingMessage;


/**
 * Validate an incoming Transport message. Returns it typed when every field has
 * the right shape (Intents, Match options, resync state included), or null:
 * a malformed message from a broken or hostile peer is ignored, never trusted
 * deep enough to throw inside the Simulation. `readNetMessage` says which field was wrong.
 */
export function parseNetMessage(m: unknown): NetMessage | null {
  return v.orNull(() => netMessage(m));
}

/** The message typed; throws a `ValidationError` naming the first field with the wrong shape (`intents.streams[0].intents[2].move.x`). */
export function readNetMessage(m: unknown): NetMessage {
  return v.checked(() => netMessage(m));
}

function netMessage(m: unknown): NetMessage {
  const o = v.object(m, 'message');
  switch (o.type) {
    case 'hello':
      v.int(o.protocol, 'hello.protocol');
      v.string(o.tuningHash, 'hello.tuningHash');
      v.optional(o.weapon, 'hello.weapon', v.string);
      v.optional(o.match, 'hello.match', matchOptions);
      v.optional(o.lineup, 'hello.lineup', lineup);
      v.optional(o.weapons, 'hello.weapons', (w, p) => v.length(v.arrayOf(w, p, v.string), p, 1, MAX_PLAYERS));
      v.optional(o.player, 'hello.player', player);
      break;
    case 'refuse':
      v.oneOf(REFUSE_REASONS, o.reason, 'refuse.reason');
      v.string(o.tuningHash, 'refuse.tuningHash');
      break;
    case 'intents':
      tick(o.tick, 'intents.tick');
      streams(o.streams, 'intents.streams');
      v.length(v.arrayOf(o.acks, 'intents.acks', tick), 'intents.acks', 0, MAX_PLAYERS);
      v.optional(o.dropped, 'intents.dropped', (d, p) => v.length(v.arrayOf(d, p, dropped), p, 0, MAX_PLAYERS));
      v.optional(o.activities, 'intents.activities', (a, p) => v.distinct(v.arrayOf(a, p, activity), p, (x) => x.player));
      break;
    case 'checksum':
      tick(o.tick, 'checksum.tick');
      v.string(o.hash, 'checksum.hash');
      break;
    case 'resyncRequest':
      tick(o.tick, 'resyncRequest.tick');
      break;
    case 'resync':
      tick(o.tick, 'resync.tick');
      streams(o.streams, 'resync.streams');
      matchState(o.state, 'resync.state');
      v.arrayOf(o.ai, 'resync.ai', aiMemoryOrNull);
      v.optional(o.negativeZeros, 'resync.negativeZeros', (z, p) => v.arrayOf(z, p, (path, q) => v.listOf(path, q, (k) => typeof k === 'string' || isTick(k), 'a key or an index')));
      break;
    case 'ping':
    case 'pong':
      v.number(o.sent, v.at(o.type as string, 'sent'));
      v.optional(o.lag, v.at(o.type as string, 'lag'), v.nonNegative);
      break;
    default:
      v.fail('message.type', 'a message type (hello, refuse, intents, checksum, resyncRequest, resync, ping, pong)', o.type);
  }
  return o as unknown as NetMessage;
}

// --- Shape checks (JSON-level: what came over the wire). Each takes the value and its path, and throws a `ValidationError` naming it. ---

const REFUSE_REASONS: readonly RefuseReason[] = ['TuningDataMismatch', 'ProtocolMismatch'];
const KNOCKDOWN_PHASES: readonly KnockdownPhase[] = ['Falling', 'Down', 'Roll', 'Rising'];
const STAGGER_CAUSES: readonly StaggerCause[] = ['Hit', 'Blocked', 'Chambered', 'Landed', 'Disarmed'];

const isNum = isFiniteNumber;
const isTick = (x: unknown): x is number => isInt(x) && x >= 0;
/** Whole numbers from `lo` to `hi`, for `listOf` and `sized`. */
const intIn = (lo: number, hi = Infinity) => (x: unknown): boolean => isInt(x) && x >= lo && x <= hi;
const intsIn = (lo: number, hi = Infinity): string => (hi === Infinity ? `a whole number >= ${lo}` : `a whole number from ${lo} to ${hi}`);

const tick = v.count;
function vec2(x: unknown, path: string): void {
  const o = v.object(x, path);
  v.number(o.x, v.at(path, 'x'));
  v.number(o.z, v.at(path, 'z'));
}
function vec3(x: unknown, path: string): void {
  const o = v.object(x, path);
  v.number(o.x, v.at(path, 'x'));
  v.number(o.y, v.at(path, 'y'));
  v.number(o.z, v.at(path, 'z'));
}
const direction = (x: unknown, path: string) => v.oneOf(DIRECTIONS, x, path);
const team = (x: unknown, path: string) => v.oneOf([0, 1], x, path);
const isTeam = (x: unknown): boolean => x === 0 || x === 1;
/** A string with at least one character. */
const filled = (x: unknown, path: string): string => (typeof x === 'string' && x.length > 0 ? x : v.fail(path, 'a non-empty string', x));
const size = (x: unknown, path: string): void => v.check(isBodySize(x), path, 'a Size', x);
const trueIfThere = (x: unknown, path: string) => v.optional(x, path, (t, p) => v.literal(true, t, p));
/** One entry per Fighter of a Lineup (a Battle's names only its Players, so 1 or more): 1 to MAX_FIGHTERS of them. Whether the teams fit is for `checkLineup` to say. */
function perFighter(x: unknown, path: string, item: (x: unknown, path: string) => unknown): void {
  v.length(v.arrayOf(x, path, item), path, 1, MAX_FIGHTERS);
}
/** One entry per Fighter in a Duel, or per slot of a Battle's Fighter Pool: 1 to MAX_POOL of them (`formatFighters` says how many). */
function perSlot(x: unknown, path: string, item: (x: unknown, path: string) => unknown): void {
  v.length(v.arrayOf(x, path, item), path, 1, MAX_POOL);
}
/** One Weapon name per Fighter. Whether the names exist is for Tuning Data to say. */
const weapons = (x: unknown, path: string) => perFighter(x, path, v.string);
/** Whether each team's size is allowed is for `checkTeams` to say. */
const teams = (x: unknown, path: string) => perFighter(x, path, team);
const player = (x: unknown, path: string) => v.index(x, path, MAX_PLAYERS);
/** A Fighter's index: one of a Duel's or a Battle's Fighter Pool's slots. */
const fighterIndex = (x: unknown, path: string) => v.index(x, path, MAX_POOL);
/** A Whirlwind's hit set: the turn and the Fighters met in it, each once (a Spin's own `turn` bounds it, and the Wind-up has none). */
function met(x: unknown, path: string): { turn: number } {
  const o = v.object(x, path);
  tick(o.turn, v.at(path, 'turn'));
  v.distinct(v.arrayOf(o.fighters, v.at(path, 'fighters'), fighterIndex), v.at(path, 'fighters'));
  return o as { turn: number };
}
const FORMAT_SET: ReadonlySet<unknown> = new Set(MATCH_FORMATS);
/**
 * The Formats a Rollback session plays: the Lobby's wire list (`MATCH_FORMATS`) and a Battle (docs/plans/big-battle.md, Stage 6).
 * `isFormatOnMap` still judges the first; a Battle is on a Battlefield only (`isLobbyFormatOnMap`: the Lobby's Battle, any Map).
 */
const SESSION_FORMATS: ReadonlySet<unknown> = new Set<MatchFormat>([...MATCH_FORMATS, 'Battle']);
/**
 * The human Players a Run fields: 1 to Team 0's MAX_TEAM_SIZE. A Run with traitors may field no human in its party (an all-AI party,
 * docs/plans/delver.md, Stage 8a; `createMatch` refuses it otherwise).
 */
const partyHumans = (x: unknown, path: string, mayBeNone: boolean) => v.int(x, path, mayBeNone ? 0 : 1, MAX_TEAM_SIZE);

/** A Random Map's name (`gen:<kit>:<seed>`), not a hand-made Arena. */
export function isRandomMapName(x: unknown): boolean {
  if (typeof x !== 'string') return false;
  try {
    return parseGeneratedName(x) !== null;
  } catch {
    return false;
  }
}

/** A Battlefield's name (`battle:<seed>`, or a hand-built map's `battle:<map>`: whether this build has the map, the Tuning Data hash says). */
const isBattlefieldName = (x: unknown): boolean => typeof x === 'string' && isBattleName(x);

/**
 * A Format and Map that go together: a Gauntlet is played on a Random Map only (its seed is the Run seed). The Lobby's Formats
 * (`MATCH_FORMATS`) by default; `formats` the session's, where a Battle is played on a Battlefield (absent: the one its seed names).
 */
export function isFormatOnMap(format: unknown, arena: unknown, formats: ReadonlySet<unknown> = FORMAT_SET): boolean {
  if (format === undefined) return true;
  if (!formats.has(format)) return false;
  if (format === 'Battle') return arena === undefined || isBattlefieldName(arena);
  return format !== 'Gauntlet' || isRandomMapName(arena);
}
/** `isFormatOnMap` as a check: `path` is the Format's. */
function formatOnMap(format: unknown, arena: unknown, path: string, formats: ReadonlySet<unknown> = FORMAT_SET): void {
  if (format === undefined) return;
  v.oneOf(formats, format, path);
  if (!isFormatOnMap(format, arena, formats)) v.fail(path, `played on its own kind of Map (a Gauntlet on a Random Map, a Battle on a Battlefield), not on ${v.show(arena)}`, format);
}
/**
 * A Format and Map a Lobby holds (docs/plans/big-battle.md, Stage 7): the session's Formats, a Battle too. A Battle sets the Lobby's Map
 * aside (it is played on a Battlefield of its own seed, named when it starts), so the Map setting is any Map the Lobby may hold.
 */
export function isLobbyFormatOnMap(format: unknown, arena: unknown): boolean {
  return format === 'Battle' ? true : isFormatOnMap(format, arena);
}
/** `isLobbyFormatOnMap` as a check: `path` is the Format's. */
export function lobbyFormatOnMap(format: unknown, arena: unknown, path: string): void {
  if (format !== 'Battle') formatOnMap(format, arena, path);
}
/** A Format and Map a session plays (a Battle too). */
const sessionFormatOnMap = (format: unknown, arena: unknown, path: string) => formatOnMap(format, arena, path, SESSION_FORMATS);

/** The longest name a Troop ref may carry on the wire (a Prefab's or a Variant's). */
const MAX_TROOP_NAME = 64;
/** The highest Floor tier a Troop ref may name on the wire (Tuning Data's `delver.tiers` says which exist). */
const MAX_TROOP_TIER = 9;
/** The most Quirks an AI Seat, a Lineup slot or a Pool AI's memory names. */
export const MAX_QUIRKS = 8;

/**
 * A list of Quirk names (`ai.quirks`, docs/plans/enemy-behaviours.md, Stage 4): 1 to MAX_QUIRKS short strings, each once (an empty list is
 * written by leaving the field out). Whether each exists is Tuning Data's to say, as for a Style.
 */
export function quirkList(x: unknown, path: string): void {
  const list = v.arrayOf(x, path, (q, p) => v.text(q, p, 1, 32));
  v.length(list, path, 1, MAX_QUIRKS);
  v.distinct(list, path);
}
export const isQuirkList = (x: unknown): boolean => v.passes(() => quirkList(x, 'quirks'));

/**
 * A Delver Troop ref (`TroopRef`, docs/plans/enemy-behaviours.md, Stage 0): exactly a Prefab's and a Variant's name and an optional whole Floor
 * tier, 1 to MAX_TROOP_TIER. Whether they exist is Tuning Data's to say (`resolveTroop`, in `checkLineup`). Shared with the Lobby's Seat check.
 */
export function troopRef(x: unknown, path: string): void {
  const o = v.object(x, path);
  v.onlyKeys(o, path, ['prefab', 'variant', 'tier']);
  v.text(o.prefab, v.at(path, 'prefab'), 1, MAX_TROOP_NAME);
  v.text(o.variant, v.at(path, 'variant'), 1, MAX_TROOP_NAME);
  v.optional(o.tier, v.at(path, 'tier'), (t, p) => v.int(t, p, 1, MAX_TROOP_TIER));
}
export const isTroopRef = (x: unknown): boolean => v.passes(() => troopRef(x, 'troop'));

/** Who fights: per slot a team and a Pilot (a Player, or an AI difficulty and optional Style and Quirks), an optional AI Weapon, Size, Throwable and Troop. Tuning Data and `checkLineup` judge the rest. */
function lineupSlot(x: unknown, path: string): void {
  const o = v.object(x, path);
  team(o.team, v.at(path, 'team'));
  const p = v.object(o.pilot, v.at(path, 'pilot'));
  v.optional(o.weapon, v.at(path, 'weapon'), v.string);
  v.optional(o.size, v.at(path, 'size'), size);
  v.optional(o.throwable, v.at(path, 'throwable'), filled);
  v.optional(o.troop, v.at(path, 'troop'), troopRef);
  if (p.kind === 'Player') player(p.player, v.at(v.at(path, 'pilot'), 'player'));
  else if (p.kind === 'AI') {
    v.string(p.difficulty, v.at(v.at(path, 'pilot'), 'difficulty'));
    v.optional(p.style, v.at(v.at(path, 'pilot'), 'style'), v.string);
    v.optional(p.quirks, v.at(v.at(path, 'pilot'), 'quirks'), quirkList);
  } else v.fail(v.at(v.at(path, 'pilot'), 'kind'), '"Player" or "AI"', p.kind);
}
const lineup = (x: unknown, path: string) => perFighter(x, path, lineupSlot);

/** The most slots an inventory has on the wire (`dungeon.inventory` allows 99 of each kind); whether a slot holds an item is for the Simulation to say. */
const MAX_INVENTORY_SLOTS = 99;
const slot = (x: unknown, path: string) => v.index(x, path, MAX_INVENTORY_SLOTS);
/** An inventory slot named by area and index, and whose it is when an AI ally's (`of`: Intent `place` and `use` only; whether it is one is for the Simulation to say). */
function inventoryRef(x: unknown, path: string): void {
  const o = v.object(x, path);
  v.optional(o.of, v.at(path, 'of'), tick);
  v.oneOf(['weapon', 'relic', 'throwable', 'belt', 'bag'], o.kind, v.at(path, 'kind'));
  slot(o.slot, v.at(path, 'slot'));
}
/** An inventory move (Intent `place`): a slot to a slot, to `drop` or to `destroy`. */
function inventoryPlace(x: unknown, path: string): void {
  const o = v.object(x, path);
  inventoryRef(o.from, v.at(path, 'from'));
  if (o.to !== 'drop' && o.to !== 'destroy') inventoryRef(o.to, v.at(path, 'to'));
}

/** An inventory combine (Intent `combine`): two slots, whether a hammer strike was missed, and the slot whose Special is kept. */
function inventoryCombine(x: unknown, path: string): void {
  const o = v.object(x, path);
  inventoryRef(o.a, v.at(path, 'a'));
  inventoryRef(o.b, v.at(path, 'b'));
  for (const k of ['a', 'b'] as const) v.absent((o[k] as Obj).of, v.at(v.at(path, k), 'of'));
  v.optional(o.missed, v.at(path, 'missed'), v.bool);
  v.optional(o.special, v.at(path, 'special'), (s, p) => v.oneOf(['a', 'b'] as const, s, p));
}

/** An Intent's optional flags. */
const INTENT_FLAGS = ['jump', 'jumpHeld', 'backflip', 'back', 'cartwheel', 'crouch', 'kick', 'special', 'throw', 'throwHeld', 'sheathe', 'roll'] as const;

/** A Player's line of sight (Intent `sight`, a Throw's `sight`): an eye and a direction. */
function sight(x: unknown, path: string): void {
  const o = v.object(x, path);
  vec3(o.from, v.at(path, 'from'));
  vec3(o.dir, v.at(path, 'dir'));
}

function intent(x: unknown, path: string): Intent {
  const o = v.object(x, path);
  vec2(o.move, v.at(path, 'move'));
  direction(o.direction, v.at(path, 'direction'));
  v.bool(o.attack, v.at(path, 'attack'));
  v.bool(o.block, v.at(path, 'block'));
  v.nullable(o.face, v.at(path, 'face'), v.number);
  v.optional(o.pitch, v.at(path, 'pitch'), v.number);
  v.optional(o.sight, v.at(path, 'sight'), sight);
  for (const key of INTENT_FLAGS) v.optional(o[key], v.at(path, key), v.bool);
  v.optional(o.wield, v.at(path, 'wield'), slot);
  v.optional(o.wieldFor, v.at(path, 'wieldFor'), tick);
  v.optional(o.place, v.at(path, 'place'), inventoryPlace);
  v.optional(o.combine, v.at(path, 'combine'), inventoryCombine);
  v.optional(o.use, v.at(path, 'use'), inventoryRef);
  v.optional(o.buy, v.at(path, 'buy'), slot);
  v.optional(o.buyFor, v.at(path, 'buyFor'), tick);
  v.optional(o.troop, v.at(path, 'troop'), (t, p) => v.int(t, p));
  v.optional(o.soldier, v.at(path, 'soldier'), (t, p) => v.int(t, p, -1));
  return o as unknown as Intent;
}
function stream(x: unknown, path: string): { player: number } {
  const o = v.object(x, path);
  player(o.player, v.at(path, 'player'));
  tick(o.from, v.at(path, 'from'));
  v.arrayOf(o.intents, v.at(path, 'intents'), intent);
  return o as { player: number };
}
/** At most one stream per Player. */
function streams(x: unknown, path: string): void {
  v.distinct(v.arrayOf(x, path, stream), path, (s) => s.player);
}
function activity(x: unknown, path: string): { player: number } {
  const o = v.object(x, path);
  player(o.player, v.at(path, 'player'));
  v.oneOf(ACTIVITIES, o.activity, v.at(path, 'activity'));
  return o as { player: number };
}
function dropped(x: unknown, path: string): void {
  const o = v.object(x, path);
  player(o.player, v.at(path, 'player'));
  v.int(o.tick, v.at(path, 'tick'), 1);
}

function matchOptions(x: unknown, path: string): void {
  const o = v.object(x, path);
  v.int(o.bestOf, v.at(path, 'bestOf'), 1);
  v.optional(o.distance, v.at(path, 'distance'), v.positive);
  v.optional(o.interDuelTicks, v.at(path, 'interDuelTicks'), (t, p) => v.int(t, p, 1));
  v.optional(o.rematchTicks, v.at(path, 'rematchTicks'), (t, p) => v.nullable(t, p, (r, q) => v.int(r, q, 1)));
  v.optional(o.seed, v.at(path, 'seed'), v.number);
  v.optional(o.spacing, v.at(path, 'spacing'), v.positive);
  v.optional(o.weapons, v.at(path, 'weapons'), weapons);
  // Each Fighter's Throwable comes from the Lineup (`lineupMatch`), never from the options.
  v.absent(o.throwables, v.at(path, 'throwables'));
  v.optional(o.teams, v.at(path, 'teams'), teams);
  v.optional(o.arena, v.at(path, 'arena'), filled);
  sessionFormatOnMap(o.format, o.arena, v.at(path, 'format'));
  v.optional(o.humans, v.at(path, 'humans'), (h, p) => partyHumans(h, p, o.format === 'Gauntlet'));
  // Who is metered comes from the Lineup too.
  v.absent(o.metered, v.at(path, 'metered'));
  // A Run never starts on a dev start Floor online (`delverStart`: solo, dev mode only).
  v.absent(o.delverStart, v.at(path, 'delverStart'));
  v.absent(o.delverGallery, v.at(path, 'delverGallery'));
}

function action(x: unknown, path: string): void {
  const o = v.object(x, path);
  const at = (key: string) => v.at(path, key);
  switch (o.kind) {
    case 'Idle':
      return;
    case 'Attack':
      direction(o.direction, at('direction'));
      v.oneOf(ATTACK_PHASES, o.phase, at('phase'));
      v.bool(o.landed, at('landed'));
      v.optional(o.chain, at('chain'), (c, p) => {
        const chain = v.object(c, p);
        direction(chain.direction, v.at(p, 'direction'));
        tick(chain.tick, v.at(p, 'tick'));
        trueIfThere(chain.offHand, v.at(p, 'offHand'));
      });
      v.optional(o.whiffChain, at('whiffChain'), direction);
      v.optional(o.chamberedBy, at('chamberedBy'), (c, p) => v.arrayOf(c, p, fighterIndex));
      v.optional(o.chamberedEarly, at('chamberedEarly'), (c, p) => {
        const by = v.arrayOf(o.chamberedBy ?? [], at('chamberedBy'), fighterIndex);
        const early = v.arrayOf(c, p, (i, q) => v.check(by.includes(i as number), q, 'one of chamberedBy', i));
        v.length(early, p, 1, by.length);
      });
      v.optional(o.charge, at('charge'), tick);
      v.optional(o.pace, at('pace'), v.positive);
      v.optional(o.riposte, at('riposte'), v.positive);
      v.optional(o.windUp, at('windUp'), v.positive);
      trueIfThere(o.offHand, at('offHand'));
      trueIfThere(o.rear, at('rear'));
      v.optional(o.wave, at('wave'), (c, p) => {
        const charge = v.object(c, p);
        v.string(charge.name, v.at(p, 'name'));
        tick(charge.ticks, v.at(p, 'ticks'));
        v.optional(charge.sight, v.at(p, 'sight'), sight);
      });
      return;
    case 'Block':
      direction(o.direction, at('direction'));
      return;
    case 'Kick':
      v.oneOf(ATTACK_PHASES, o.phase, at('phase'));
      v.bool(o.landed, at('landed'));
      v.optional(o.whiff, at('whiff'), v.nonNegative);
      trueIfThere(o.stomp, at('stomp'));
      trueIfThere(o.giant, at('giant'));
      return;
    case 'Punch':
      v.oneOf(['left', 'right'] as const, o.hand, at('hand'));
      v.oneOf(ATTACK_PHASES, o.phase, at('phase'));
      v.bool(o.landed, at('landed'));
      return;
    case 'Whirlwind': {
      v.oneOf(WHIRLWIND_PHASES, o.phase, at('phase'));
      v.oneOf(['Left', 'Right'], o.direction, at('direction'));
      tick(o.ticks, at('ticks'));
      v.bool(o.armed, at('armed'));
      const turn = tick(o.turn, at('turn'));
      if (o.phase === 'Wind-up') v.optional(o.heading, at('heading'), v.number);
      else v.number(o.heading, at('heading'));
      if (o.met !== undefined) {
        v.check(o.phase !== 'Wind-up', at('met'), 'absent in the Wind-up', o.met);
        if (met(o.met, at('met')).turn > turn) v.fail(at('met.turn'), `at most the Whirlwind's turn (${turn})`, (o.met as Obj).turn);
      }
      v.optional(o.ducking, at('ducking'), (c, p) => v.arrayOf(c, p, fighterIndex));
      return;
    }
    case 'Cast':
      v.onlyKeys(o, path, ['kind', 'phase', 'name', 'sight', 'struck']);
      v.oneOf(ATTACK_PHASES, o.phase, at('phase'));
      v.nonEmptyString(o.name, at('name'));
      v.optional(o.sight, at('sight'), sight);
      v.optional(o.struck, at('struck'), (c, p) => v.arrayOf(c, p, fighterIndex));
      return;
    case 'Hold': {
      v.oneOf(['Holder', 'Held'], o.role, at('role'));
      v.nonEmptyString(o.name, at('name'));
      if (o.role === 'Held') {
        v.onlyKeys(o, path, ['kind', 'role', 'name', 'with']);
        fighterIndex(o.with, at('with'));
        return;
      }
      v.onlyKeys(o, path, ['kind', 'role', 'name', 'phase', 'with', 'carried', 'ducking']);
      v.optional(o.ducking, at('ducking'), (c, p) => v.arrayOf(c, p, fighterIndex));
      v.oneOf(HOLD_PHASES, o.phase, at('phase'));
      // It has someone from the Lift until the throw lets go (`holds` checks who).
      if (o.phase === 'Lift' || o.phase === 'Carry' || o.phase === 'Throw') fighterIndex(o.with, at('with'));
      else v.absent(o.with, at('with'));
      if (o.phase === 'Carry') tick(o.carried, at('carried'));
      else v.absent(o.carried, at('carried'));
      return;
    }
    case 'Throw':
      v.oneOf(ATTACK_PHASES, o.phase, at('phase'));
      tick(o.startTick, at('startTick'));
      v.optional(o.held, at('held'), tick);
      v.optional(o.sight, at('sight'), sight);
      v.optional(o.rope, at('rope'), (r, p) => {
        const rope = v.object(r, p);
        v.onlyKeys(rope, p, ['with']);
        v.check(o.phase === 'Release', p, 'absent outside the Release', r);
        v.optional(rope.with, v.at(p, 'with'), fighterIndex);
      });
      return;
    case 'Knockdown':
      v.oneOf(KNOCKDOWN_PHASES, o.phase, at('phase'));
      tick(o.ticks, at('ticks'));
      v.nullable(o.guard, at('guard'), direction);
      if (o.phase === 'Roll') v.oneOf(['Left', 'Right', 'Back'], o.side, at('side'));
      else v.check(o.side === undefined, at('side'), 'absent unless the phase is Roll', o.side);
      trueIfThere(o.slammed, at('slammed'));
      return;
    case 'Stagger':
      v.oneOf(STAGGER_CAUSES, o.cause, at('cause'));
      if (o.from !== undefined) {
        v.check(o.cause === 'Hit', at('from'), 'absent unless the cause is a Hit', o.from);
        direction(o.from, at('from'));
      }
      if (o.pace !== undefined) {
        v.check(o.cause === 'Hit', at('pace'), 'absent unless the cause is a Hit', o.pace);
        v.positive(o.pace, at('pace'));
      }
      return;
    case 'Backflip':
      v.oneOf(['Flip', 'Recovery'], o.phase, at('phase'));
      return;
    case 'Cartwheel':
      v.oneOf(['Wheel', 'Recovery'], o.phase, at('phase'));
      v.oneOf(['Left', 'Right'], o.side, at('side'));
      return;
    case 'Bind':
      v.oneOf(['Wrench', 'Caught'], o.role, at('role'));
      fighterIndex(o.with, at('with'));
      direction(o.direction, at('direction'));
      trueIfThere(o.offHand, at('offHand'));
      for (const key of ['chamber', 'torn']) {
        trueIfThere(o[key], at(key));
        v.check(o[key] === undefined || o.role === 'Wrench', at(key), 'absent unless the role is Wrench', o[key]);
      }
      return;
    case 'Fall':
    case 'Sheathe':
    case 'Draw':
      return;
    default:
      v.fail(at('kind'), 'an Action kind', o.kind);
  }
}

/** One foot of the Gait: planted on the floor, or stepping toward a target. */
function foot(x: unknown, path: string): void {
  const o = v.object(x, path);
  vec2(o.planted, v.at(path, 'planted'));
  v.number(o.y, v.at(path, 'y'));
  v.nullable(o.step, v.at(path, 'step'), (s, p) => {
    const step = v.object(s, p);
    tick(step.tick, v.at(p, 'tick'));
    tick(step.ticks, v.at(p, 'ticks'));
    vec2(step.target, v.at(p, 'target'));
    v.number(step.y, v.at(p, 'y'));
    trueIfThere(step.run, v.at(p, 'run'));
  });
}

/** A Motion Blend: the pose it fades from (every Pose target channel) and how far in it is. */
function motionBlend(x: unknown, path: string): void {
  const o = v.object(x, path);
  tick(o.tick, v.at(path, 'tick'));
  v.optional(o.ticks, v.at(path, 'ticks'), tick);
  v.optional(o.carry, v.at(path, 'carry'), v.number);
  const f = v.object(o.from, v.at(path, 'from'));
  const p = v.at(path, 'from');
  const rightHand = v.object(f.rightHand, v.at(p, 'rightHand'));
  vec3(rightHand.position, v.at(v.at(p, 'rightHand'), 'position'));
  vec3(rightHand.rotation, v.at(v.at(p, 'rightHand'), 'rotation'));
  v.optional(rightHand.reverse, v.at(v.at(p, 'rightHand'), 'reverse'), v.number);
  const leftHand = v.object(f.leftHand, v.at(p, 'leftHand'));
  vec3(leftHand.position, v.at(v.at(p, 'leftHand'), 'position'));
  v.optional(leftHand.rotation, v.at(v.at(p, 'leftHand'), 'rotation'), vec3);
  const torso = v.object(f.torso, v.at(p, 'torso'));
  v.number(torso.twist, v.at(v.at(p, 'torso'), 'twist'));
  v.number(torso.lean, v.at(v.at(p, 'torso'), 'lean'));
  vec3(f.hip, v.at(p, 'hip'));
  v.optional(f.hipTurn, v.at(p, 'hipTurn'), v.number);
  vec2(f.leftFoot, v.at(p, 'leftFoot'));
  vec2(f.rightFoot, v.at(p, 'rightFoot'));
}

/** A Fighter off the ground: its velocity, the top of its arc, and how long it has flown. */
const AIR_NUMBERS = ['vx', 'vz', 'vy', 'peakY'] as const;

function airborne(x: unknown, path: string): void {
  const o = v.object(x, path);
  for (const key of AIR_NUMBERS) v.number(o[key], v.at(path, key));
  tick(o.ticks, v.at(path, 'ticks'));
  v.bool(o.jumped, v.at(path, 'jumped'));
  v.optional(o.boost, v.at(path, 'boost'), tick);
  v.optional(o.launchY, v.at(path, 'launchY'), v.number);
  v.optional(o.wheel, v.at(path, 'wheel'), (side, p) => v.oneOf(['Left', 'Right'] as const, side, p));
}

/** A Slide: its velocity and the Ticks it has left. */
function slide(x: unknown, path: string): void {
  const o = v.object(x, path);
  v.number(o.vx, v.at(path, 'vx'));
  v.number(o.vz, v.at(path, 'vz'));
  tick(o.ticks, v.at(path, 'ticks'));
}

/** What an armoured Fighter's Poise has soaked: whole points spent (at least 1), on a Tick. */
function poiseSpent(x: unknown, path: string): void {
  const o = v.object(x, path);
  v.check(Number.isInteger(o.spent) && (o.spent as number) >= 1, v.at(path, 'spent'), 'a whole number, at least 1', o.spent);
  tick(o.tick, v.at(path, 'tick'));
}

/** A Player's Rage: its points, and whether its Player holds the Special button. */
function rage(x: unknown, path: string): void {
  const o = v.object(x, path);
  v.onlyKeys(o, path, ['points', 'held']);
  v.check(isFiniteNumber(o.points) && o.points >= 0, v.at(path, 'points'), 'a number, at least 0', o.points);
  v.optional(o.held, v.at(path, 'held'), (h, p) => v.literal(true, h, p));
}

/** A Special switched on: its name, and for an effect the last Tick it runs and the Weapon it came from (none for the bare hands'). */
function specialState(x: unknown, path: string): void {
  const o = v.object(x, path);
  v.onlyKeys(o, path, ['name', 'until', 'weapon']);
  v.nonEmptyString(o.name, v.at(path, 'name'));
  v.optional(o.until, v.at(path, 'until'), tick);
  v.optional(o.weapon, v.at(path, 'weapon'), (w, p) => {
    v.nonEmptyString(w, p);
    v.check(o.until !== undefined, p, 'absent without an end Tick', w);
  });
}

/** A Slow: the Ticks it has left, and the share of its speed it leaves when that is not the Throwing Knives'. */
function slow(x: unknown, path: string): void {
  const o = v.object(x, path);
  v.onlyKeys(o, path, ['ticks', 'factor']);
  tick(o.ticks, v.at(path, 'ticks'));
  v.optional(o.factor, v.at(path, 'factor'), (f, p) => v.check(isFiniteNumber(f) && f > 0 && f <= 1, p, 'above 0 and at most 1', f));
}

function punchSlow(x: unknown, path: string): void {
  const o = v.object(x, path);
  tick(o.slowed, v.at(path, 'slowed'));
  tick(o.rest, v.at(path, 'rest'));
}

/** A Lost Weapon: where it left the hand, where it lies, and the Tick it was struck away. */
function lostWeapon(x: unknown, path: string): void {
  const o = v.object(x, path);
  v.onlyKeys(o, path, ['from', 'at', 'tick', 'wrenched']);
  vec3(o.from, v.at(path, 'from'));
  vec3(o.at, v.at(path, 'at'));
  tick(o.tick, v.at(path, 'tick'));
  trueIfThere(o.wrenched, v.at(path, 'wrenched'));
}

/** What a thrown Fighter's Landing owes: who threw it, for how much, and from what height. */
function thrown(x: unknown, path: string): void {
  const o = v.object(x, path);
  v.onlyKeys(o, path, ['by', 'damage', 'from']);
  fighterIndex(o.by, v.at(path, 'by'));
  v.check(isFiniteNumber(o.damage) && o.damage >= 0, v.at(path, 'damage'), 'a number, 0 or more', o.damage);
  v.number(o.from, v.at(path, 'from'));
}

/** Both ends of every hold agree: whoever holds is named by the one it holds, in the same Special, and the other way round. A half of one has nobody to move or let go of the other. */
function holds(fighters: readonly Obj[], path: string): void {
  fighters.forEach((f, i) => {
    const a = f.action as Obj;
    if (a.kind !== 'Hold' || a.with === undefined) return;
    const other = fighters[a.with as number]?.action as Obj | undefined;
    const fits = other?.kind === 'Hold' && other.with === i && other.name === a.name && other.role === (a.role === 'Held' ? 'Holder' : 'Held');
    v.check(fits, v.at(v.at(v.at(path, i), 'action'), 'with'), `the other side of this hold (Fighter ${i}'s)`, a.with);
  });
  fighters.forEach((f, i) => {
    const t = f.thrown as Obj | undefined;
    // Likewise both ends of a hook's rope.
    const on = ((f.action as Obj).rope as Obj | undefined)?.with as number | undefined;
    if (on !== undefined) v.check(on !== i && fighters[on]?.hookedBy === i, v.at(v.at(v.at(path, i), 'action'), 'rope'), `the other end of this rope (Fighter ${i}'s)`, on);
    const by = f.hookedBy as number | undefined;
    if (by !== undefined) v.check((((fighters[by]?.action as Obj | undefined)?.rope as Obj | undefined)?.with as number | undefined) === i, v.at(v.at(path, i), 'hookedBy'), 'a Fighter whose rope names this one', by);
    if (t) v.check(t.by !== i && fighters[t.by as number] !== undefined, v.at(v.at(v.at(path, i), 'thrown'), 'by'), 'another Fighter', t.by);
  });
}

function fighter(x: unknown, path: string): void {
  const o = v.object(x, path);
  const at = (key: string) => v.at(path, key);
  vec2(o.position, at('position'));
  v.number(o.y, at('y'));
  v.optional(o.air, at('air'), airborne);
  v.optional(o.slide, at('slide'), slide);
  v.optional(o.slow, at('slow'), slow);
  v.optional(o.punchSlow, at('punchSlow'), punchSlow);
  v.optional(o.shieldLoweredAt, at('shieldLoweredAt'), tick);
  v.optional(o.knockedBy, at('knockedBy'), tick);
  trueIfThere(o.bowled, at('bowled'));
  if (o.bowled) v.check(o.knockedBy !== undefined, at('bowled'), 'only beside knockedBy', o.bowled);
  v.optional(o.hookedBy, at('hookedBy'), (b, p) => {
    fighterIndex(b, p);
    v.check((o.action as Obj | undefined)?.kind === 'Knockdown', p, 'absent unless in a Knockdown', b);
  });
  v.optional(o.thrown, at('thrown'), thrown);
  v.optional(o.poise, at('poise'), poiseSpent);
  v.optional(o.rage, at('rage'), rage);
  v.number(o.facing, at('facing'));
  v.number(o.pitch, at('pitch'));
  v.number(o.crouch, at('crouch'));
  team(o.team, at('team'));
  v.number(o.hp, at('hp'));
  v.count(o.daggers, at('daggers'));
  v.optional(o.throwKills, at('throwKills'), v.count);
  v.optional(o.throwable, at('throwable'), v.string);
  trueIfThere(o.noThrowable, at('noThrowable'));
  v.check(o.noThrowable === undefined || o.throwable === undefined, at('noThrowable'), 'absent with a throwable', o.noThrowable);
  v.optional(o.weaponSpecial, at('weaponSpecial'), filled);
  v.bool(o.sheathed, at('sheathed'));
  v.string(o.weapon, at('weapon'));
  v.optional(o.size, at('size'), size);
  v.optional(o.form, at('form'), form);
  v.optional(o.potion, at('potion'), filled);
  action(o.action, at('action'));
  const motion = v.object(o.motion, at('motion'));
  v.string(motion.name, at('motion.name'));
  // Not always whole: a Kick that missed plays its Recovery slower.
  v.nonNegative(motion.tick, at('motion.tick'));
  v.optional(motion.blend, at('motion.blend'), motionBlend);
  v.optional(motion.wall, at('motion.wall'), (w, p) => v.check(isNum(w) && w > 0 && w <= 1, p, 'a number above 0, at most 1', w));
  v.optional(motion.wheel, at('motion.wheel'), (w, p) => {
    const wheel = v.object(w, p);
    v.oneOf(['CartwheelLeft', 'CartwheelRight'] as const, wheel.name, v.at(p, 'name'));
    v.number(wheel.tick, v.at(p, 'tick'));
  });
  const blade = v.object(o.blade, at('blade'));
  vec3(blade.hilt, at('blade.hilt'));
  vec3(blade.tip, at('blade.tip'));
  vec3(blade.edge, at('blade.edge'));
  v.optional(o.offBlade, at('offBlade'), (b, p) => {
    const off = v.object(b, p);
    vec3(off.hilt, v.at(p, 'hilt'));
    vec3(off.tip, v.at(p, 'tip'));
    vec3(off.edge, v.at(p, 'edge'));
  });
  v.optional(o.riposte, at('riposte'), tick);
  v.optional(o.lastHand, at('lastHand'), (h, p) => v.oneOf(['left', 'right'] as const, h, p));
  const kickLeg = v.object(o.kickLeg, at('kickLeg'));
  vec3(kickLeg.knee, at('kickLeg.knee'));
  vec3(kickLeg.toe, at('kickLeg.toe'));
  const gait = v.object(o.gait, at('gait'));
  foot(gait.left, at('gait.left'));
  foot(gait.right, at('gait.right'));
  v.optional(o.death, at('death'), death);
  v.optional(o.maxHp, at('maxHp'), v.positive);
  v.optional(o.mods, at('mods'), mods);
  v.optional(o.inventory, at('inventory'), inventory);
  // An AI Fighter's key bag (docs/plans/keys.md): Grade 1 Keys, at least one while present.
  v.optional(o.keyBag, at('keyBag'), (b, p) => {
    const keys = v.arrayOf(b, p, item);
    v.length(keys, p, 1, KEY_NAMES.length * 2);
    keys.forEach((k, n) => {
      v.oneOf(KEY_NAMES, k.name, v.at(v.at(p, n), 'name'));
      v.literal(1, k.grade, v.at(v.at(p, n), 'grade'));
    });
  });
  trueIfThere(o.benched, at('benched'));
  trueIfThere(o.noWeapon, at('noWeapon'));
  v.optional(o.special, at('special'), specialState);
  trueIfThere(o.specialHeld, at('specialHeld'));
  if (o.lost !== undefined) {
    // A Disarmed Fighter has a Weapon to lose, and is Sheathed until it has it back.
    v.check(o.sheathed === true && o.noWeapon === undefined, at('lost'), 'absent unless Sheathed, and with noWeapon', o.lost);
    lostWeapon(o.lost, at('lost'));
  }
  v.optional(o.soldier, at('soldier'), soldierBinding);
}

/** A Form (docs/plans/forms.md): its name, its two Ticks, and the Sizes it is between. */
function form(x: unknown, path: string): void {
  const o = v.object(x, path);
  filled(o.name, v.at(path, 'name'));
  tick(o.until, v.at(path, 'until'));
  tick(o.since, v.at(path, 'since'));
  v.optional(o.base, v.at(path, 'base'), size);
  v.optional(o.from, v.at(path, 'from'), size);
  v.optional(o.mods, v.at(path, 'mods'), mods);
  trueIfThere(o.over, v.at(path, 'over'));
}

const SOLDIER_ROLES: readonly SoldierRole[] = ['Attack', 'Ally', 'Waiting', 'Unaware'];
/** A Fighter Pool slot's Soldier: its index in the Crowd (checked against the Crowd by `battle`), its Promotion Tick and its role. */
function soldierBinding(x: unknown, path: string): void {
  const o = v.object(x, path);
  v.count(o.index, v.at(path, 'index'));
  tick(o.since, v.at(path, 'since'));
  v.oneOf(SOLDIER_ROLES, o.role, v.at(path, 'role'));
}

/** A sparse factor (a sparse Mod, a Sighting's wind-up): above 0, and never 1 (it is left out then). */
const paceFactor = (n: unknown, path: string) => v.check(isNum(n) && n > 0 && n !== 1, path, 'a number above 0 other than 1 (absent for 1)', n);

/** A sparse chance (`knockdownTaken`): at least 0 and below 1 (it is left out at 1). */
const sparseChance = (n: unknown, path: string) => v.check(isNum(n) && n >= 0 && n < 1, path, 'a number from 0 to below 1 (absent for 1)', n);

/**
 * A Fighter's Mods, as stored (`StoredMods`): every key of the Relic vocabulary, a finite number (a factor or a count above zero where it
 * must be, so max HP and damage stay real numbers), except that a sparse Mod is there only when it changes something: `walkSpeed`, `windUp`,
 * `kickPush`, `rageGain` and `specialPower` only when not 1, and above 0; `knockdownTaken` (a chance) only when not 1, from 0 to below 1; `poise` only when not 0, a whole number.
 */
function mods(x: unknown, path: string): void {
  const o = v.object(x, path);
  v.onlyKeys(o, path, MODS_KEYS);
  for (const key of MODS_KEYS) {
    const m = o[key];
    const at = v.at(path, key);
    if ((RELIC_CHANCES as readonly string[]).includes(key)) v.optional(m, at, sparseChance);
    else if (key === 'poise') v.optional(m, at, (n, p) => v.check(Number.isInteger(n) && (n as number) >= 1, p, 'a whole number, at least 1 (absent for 0)', n));
    else if ((SPARSE_MODS as readonly string[]).includes(key)) v.optional(m, at, paceFactor);
    else if (key === 'maxHp') v.check(isNum(m) && m > -1, at, 'a number above -1', m);
    else v.nonNegative(m, at);
  }
}

/** An Item's Grade (docs/plans/item-grades.md): a whole number from 1, at most `MAX_WIRE_GRADE` (a sanity cap: Grades have no upper bound). */
const grade = (x: unknown, path: string): number => v.int(x, path, 1, MAX_WIRE_GRADE);

/** A Weapon's enchantment: a Relic's name and its Grade, never enchanted itself. */
function enchant(x: unknown, path: string): Obj {
  const o = v.object(x, path);
  v.onlyKeys(o, path, ['name', 'grade']);
  v.string(o.name, v.at(path, 'name'));
  grade(o.grade, v.at(path, 'grade'));
  return o;
}

/**
 * An Item: a name, its Grade, and (a Weapon's only) its enchantments, absent when none, at most `enchantCap` of its Grade
 * (docs/plans/delver.md, "Enchanting Weapons"), and its own Special, absent when its kind's. Whether the names exist and name a Weapon, Relics and a Special is for Tuning Data to say.
 */
function item(x: unknown, path: string): Obj {
  const o = v.object(x, path);
  v.string(o.name, v.at(path, 'name'));
  const g = grade(o.grade, v.at(path, 'grade'));
  v.optional(o.enchants, v.at(path, 'enchants'), (e, p) => {
    const list = v.arrayOf(e, p, enchant);
    v.length(list, p, 1, enchantCap(g));
  });
  v.optional(o.special, v.at(path, 'special'), filled);
  v.optional(o.hp, v.at(path, 'hp'), (h, p) => v.int(h, p, 1, MAX_WIRE_HP));
  v.optional(o.ammo, v.at(path, 'ammo'), (n, p) => v.int(n, p, 1, MAX_WIRE_AMMO));
  return o;
}

/** An inventory's slots: Items or null (empty), the last one not empty. */
function slots(x: unknown, path: string): readonly unknown[] {
  const list = v.arrayOf(x, path, (s, p) => (s === null ? s : item(s, p)));
  v.length(list, path, 0, MAX_INVENTORY_SLOTS);
  if (list.length > 0 && list[list.length - 1] === null) v.fail(path, 'no empty slot at the end', null);
  return list;
}

/** An inventory: its Weapon slots and the one wielded (which holds a Weapon; 0 when no slot does), its Relic, belt and bag slots. Whether the names exist is for Tuning Data to say. */
function inventory(x: unknown, path: string): void {
  const o = v.object(x, path);
  const weapons = slots(o.weapons, v.at(path, 'weapons'));
  slots(o.relics, v.at(path, 'relics'));
  slots(o.belt, v.at(path, 'belt'));
  slots(o.bag, v.at(path, 'bag'));
  const wielded = v.int(o.weapon, v.at(path, 'weapon'));
  if (weapons.length === 0) v.literal(0, wielded, v.at(path, 'weapon'));
  else v.index(wielded, v.at(path, 'weapon'), weapons.length);
  if (weapons[wielded] === null) v.fail(v.at(path, 'weapon'), 'a Weapon slot holding a Weapon', wielded);
  // Each Upgrade's rank (docs/plans/delver-xp.md): absent while nothing is bought. Whether a rank is past its max is for Tuning Data to say.
  v.optional(o.upgrades, v.at(path, 'upgrades'), (u, p) => v.length(v.arrayOf(u, p, tick), p, 0, MAX_INVENTORY_SLOTS));
  // XP got back by destroying items.
  v.optional(o.salvage, v.at(path, 'salvage'), tick);
  // XP spent on its AI allies' Upgrades, and what a Companion is by birth (docs/plans/ally-inventory.md).
  v.optional(o.gifted, v.at(path, 'gifted'), tick);
  v.optional(o.born, v.at(path, 'born'), (b, p) => {
    const born = v.object(b, p);
    v.check(isNum(born.maxHp) && born.maxHp > 0, v.at(p, 'maxHp'), 'a number above 0', born.maxHp);
    mods(born.mods, v.at(p, 'mods'));
  });
  // The equipped Throwable (docs/plans/throwables.md, Stage 5): absent when the slot is empty. Whether it names one is for Tuning Data to say.
  v.optional(o.throwable, v.at(path, 'throwable'), item);
  trueIfThere(o.plain, v.at(path, 'plain'));
}

function event(x: unknown, path: string): void {
  v.string(v.object(x, path).type, v.at(path, 'type'));
}
/** A winner is a team. */
const winner = team;

function duelState(x: unknown, path: string): void {
  const o = v.object(x, path);
  if (o.status === 'Fighting') return;
  v.literal('Over', o.status, v.at(path, 'status'));
  v.nullable(o.winner, v.at(path, 'winner'), winner);
  tick(o.tick, v.at(path, 'tick'));
}

/** A dagger in flight: who threw it, when, and where it is going. */
function dagger(x: unknown, path: string): void {
  const o = v.object(x, path);
  v.count(o.owner, v.at(path, 'owner'));
  team(o.team, v.at(path, 'team'));
  tick(o.thrownAt, v.at(path, 'thrownAt'));
  vec3(o.position, v.at(path, 'position'));
  vec3(o.velocity, v.at(path, 'velocity'));
  tick(o.ticks, v.at(path, 'ticks'));
  v.optional(o.kind, v.at(path, 'kind'), v.string);
  trueIfThere(o.unblockable, v.at(path, 'unblockable'));
  v.optional(o.shot, v.at(path, 'shot'), v.count);
  v.optional(o.castAt, v.at(path, 'castAt'), tick);
  v.optional(o.struck, v.at(path, 'struck'), (s, p) => v.arrayOf(s, p, (j, q) => v.count(j, q)));
  v.optional(o.cut, v.at(path, 'cut'), (s, p) => v.arrayOf(s, p, (j, q) => v.count(j, q)));
  v.optional(o.bounced, v.at(path, 'bounced'), v.count);
  v.optional(o.wave, v.at(path, 'wave'), wave);
  v.optional(o.ducking, v.at(path, 'ducking'), (s, p) => v.arrayOf(s, p, (j, q) => v.count(j, q)));
}

/** What is stuck and counting down: what was thrown, since when, and in whom. */
function lodged(x: unknown, path: string): void {
  const o = v.object(x, path);
  dagger(o.dagger, v.at(path, 'dagger'));
  tick(o.since, v.at(path, 'since'));
  v.optional(o.on, v.at(path, 'on'), (y, p) => {
    const on = v.object(y, p);
    v.optional(on.fighter, v.at(p, 'fighter'), v.count);
    v.optional(on.soldier, v.at(p, 'soldier'), v.count);
    v.check(on.fighter !== undefined || on.soldier !== undefined, p, 'in a Fighter or a Soldier', y);
    v.optional(on.shield, v.at(p, 'shield'), v.string);
    v.optional(on.joint, v.at(p, 'joint'), (j, q) => v.oneOf(JOINT_NAMES, j, q));
    vec3(on.offset, v.at(p, 'offset'));
  });
}

/** What a wave in flight is besides: of which swing, and which of its lines still fly once a side is gone. */
function wave(x: unknown, path: string): void {
  const o = v.object(x, path);
  v.oneOf(['Left', 'Right'], o.swing, v.at(path, 'swing'));
  v.optional(o.span, v.at(path, 'span'), (s, p) => {
    const [first, last] = v.arrayOf(s, p, (j, q) => v.count(j, q)) as number[];
    v.length(s as unknown[], p, 2, 2);
    v.check(first! <= last!, p, 'its first line no later than its last', s);
  });
}

function simState(x: unknown, path: string): Obj & { fighters: Obj[] } {
  const o = v.object(x, path);
  tick(o.tick, v.at(path, 'tick'));
  v.string(o.arena, v.at(path, 'arena'));
  v.int(v.object(o.rng, v.at(path, 'rng')).seed, v.at(v.at(path, 'rng'), 'seed'));
  perSlot(o.fighters, v.at(path, 'fighters'), fighter);
  holds(o.fighters as Obj[], v.at(path, 'fighters'));
  v.arrayOf(o.daggers, v.at(path, 'daggers'), dagger);
  v.optional(o.lodged, v.at(path, 'lodged'), (l, p) => v.arrayOf(l, p, lodged));
  duelState(o.duel, v.at(path, 'duel'));
  v.arrayOf(o.events, v.at(path, 'events'), event);
  // No Hall (the Hall graph is retired): a stray key would be hashed, and this peer never agree with the others again.
  v.absent(o.hall, v.at(path, 'hall'));
  v.optional(o.delver, v.at(path, 'delver'), (d, p) => simDelver(d, p));
  v.optional(o.crowd, v.at(path, 'crowd'), (c, p) => crowd(c, p, (o.fighters as unknown[]).length));
  return o as Obj & { fighters: Obj[] };
}

/** One part of a Soldier's Size (its height or its thickness): in range and on the step, as `isBodySize` judges it. */
const isSizePart = (x: unknown): boolean => isNum(x) && isBodySize({ height: x, thick: 1 });

/** A Crowd's per-Soldier arrays of plain numbers. */
const CROWD_NUMBERS = ['x', 'z', 'vx', 'vz', 'heading', 'hp'] as const;
const isBit = (x: unknown): boolean => x === 0 || x === 1;

/** An array of exactly `n` entries, each passing `ok` (`expected` says what an entry must be). */
function sized(x: unknown, path: string, n: number, ok: (x: unknown) => boolean, expected: string): unknown[] {
  const list = v.listOf(x, path, ok, expected);
  v.length(list, path, n, n);
  return list;
}

/** A Battle's Player record: the Soldier it took over (or -1), its takeovers and kills, its corpse's Pool slot (or -1), the Troop it chose to come back as, and whether it left. */
function battlePlayer(x: unknown, path: string, soldiers: number, slots: number): void {
  const o = v.object(x, path);
  v.int(o.soldier, v.at(path, 'soldier'), -1, soldiers - 1);
  tick(o.taken, v.at(path, 'taken'));
  tick(o.kills, v.at(path, 'kills'));
  v.int(o.corpse, v.at(path, 'corpse'), -1, slots - 1);
  v.optional(o.troop, v.at(path, 'troop'), (t, p) => v.index(t, p, MAX_TROOPS));
  trueIfThere(o.away, v.at(path, 'away'));
}

/** The most Walk Surfaces a Battle map may have: a Soldier's and an anchor's `surface` is one of them, or -1 on the open field (the session checks the map's own count). */
const MAX_WALK_SURFACES = 65_536;
const isSurface = intIn(-1, MAX_WALK_SURFACES - 1);
const SURFACE = intsIn(-1, MAX_WALK_SURFACES - 1);

/** The most places a Squad's Formation has (a Soldier's `place`). */
const MAX_PLACES = MAX_SQUAD_PLACES;

/**
 * A Battle's Squads (`SquadState`, docs/plans/battle-objectives.md): every per-Squad array as long as the others (at most `soldiers` of
 * them, Team 0's half then Team 1's), each entry what it may hold (a Formation is 0 to 2, a count up to `MAX_PLACES`). A Floor's Squads
 * (`floor`) are the Warbands': all Team 1, as few as none.
 */
function squads(x: unknown, path: string, soldiers: number, floor: boolean): { team: unknown[] } {
  const o = v.object(x, path);
  const teamOf = v.array(o.team, v.at(path, 'team'));
  const m = teamOf.length;
  v.length(teamOf, v.at(path, 'team'), floor ? 0 : 2, soldiers);
  if (!floor) v.check(m % 2 === 0, v.at(path, 'team'), 'of an even length (two equal armies)', m);
  teamOf.forEach((t, q) => {
    if (t !== (floor || q >= m / 2 ? 1 : 0)) v.fail(v.at(v.at(path, 'team'), q), floor ? '1 (a Warband is Team 1)' : `${q >= m / 2 ? 1 : 0} (Team 0's Squads, then Team 1's)`, t);
  });
  const at = (key: string) => v.at(path, key);
  for (const key of ['x', 'z', 'heading', 'aim', 'speed']) sized(o[key], at(key), m, isNum, 'a finite number');
  sized(o.shape, at('shape'), m, intIn(0, 2), intsIn(0, 2));
  sized(o.living, at('living'), m, intIn(0, MAX_PLACES), intsIn(0, MAX_PLACES));
  sized(o.fall, at('fall'), m, isBit, '0 or 1');
  // An Order is ATTACK, DEFEND or RESPAWN (0 to 2) to one of the Objectives or Bases (none, -1, on a Floor); a respawn is due at a Tick, or -1.
  sized(o.order, at('order'), m, intIn(0, 2), intsIn(0, 2));
  sized(o.target, at('target'), m, intIn(floor ? -1 : 0, MAX_OBJECTIVES + 1), intsIn(floor ? -1 : 0, MAX_OBJECTIVES + 1));
  sized(o.since, at('since'), m, isInt, 'a whole number');
  sized(o.respawnAt, at('respawnAt'), m, intIn(-1), intsIn(-1));
  sized(o.surface, at('surface'), m, isSurface, SURFACE);
  return o as { team: unknown[] };
}

/** A Battle's Objectives (`ObjectiveState`; a Floor has none): a progress from -1 to +1 and an Owner (-1 for none, or a Team) each, as many as the map holds (at most MAX_OBJECTIVES). */
function objectives(x: unknown, path: string, floor: boolean): void {
  const o = v.object(x, path);
  const progress = v.array(o.progress, v.at(path, 'progress'));
  const k = progress.length;
  if (floor) v.length(progress, v.at(path, 'progress'), 0, 0);
  else v.length(progress, v.at(path, 'progress'), 1, MAX_OBJECTIVES);
  v.listOf(progress, v.at(path, 'progress'), (p) => isNum(p) && p >= -1 && p <= 1, 'a number from -1 to 1');
  sized(o.owner, v.at(path, 'owner'), k, (x) => x === -1 || x === 0 || x === 1, '-1, 0 or 1');
}

/**
 * A Battle's Crowd (`CrowdState`, docs/plans/big-battle.md): every per-Soldier array as long as the others, each entry what it may
 * hold, and every index in range: a target another Soldier, a slot one of the `slots` Fighter Pool slots, a Player's Soldier one
 * of the Crowd. The Crowd's own generator, its Rout, and up to MAX_PLAYERS Players' records. How many Soldiers is Tuning Data's to say.
 * A Floor's Crowd (it has `warbands`) instead has each Soldier's `maxHp`, its Warbands (`warbands`), no Objectives, no tickets, no Rout and no Player records.
 */
function crowd(x: unknown, path: string, slots: number): void {
  const o = v.object(x, path);
  const n = v.array(o.x, v.at(path, 'x')).length;
  v.check(n <= MAX_SOLDIERS, v.at(path, 'x'), `at most ${MAX_SOLDIERS} long`, n);
  const floor = o.warbands !== undefined;
  v.check(floor === (o.maxHp !== undefined), v.at(path, 'maxHp'), 'there exactly when the Crowd has Warbands (a Floor)', o.maxHp);
  const at = (key: string) => v.at(path, key);
  for (const key of CROWD_NUMBERS) sized(o[key], at(key), n, isNum, 'a finite number');
  sized(o.team, at('team'), n, isTeam, '0 or 1');
  sized(o.target, at('target'), n, intIn(-1, n - 1), intsIn(-1, n - 1));
  sized(o.engage, at('engage'), n, isTick, intsIn(0));
  sized(o.alive, at('alive'), n, isBit, '0 or 1');
  sized(o.slot, at('slot'), n, intIn(-1, slots - 1), intsIn(-1, slots - 1));
  sized(o.surface, at('surface'), n, isSurface, SURFACE);
  sized(o.sizeHeight, at('sizeHeight'), n, isSizePart, 'a Size height');
  sized(o.sizeThick, at('sizeThick'), n, isSizePart, 'a Size thickness');
  const troops = floor ? MAX_FLOOR_TROOPS : MAX_TROOPS;
  sized(o.troop, at('troop'), n, intIn(0, troops - 1), intsIn(0, troops - 1));
  sized(o.look, at('look'), n, intIn(0, MAX_LOOKS - 1), intsIn(0, MAX_LOOKS - 1));
  const sq = squads(o.squads, at('squads'), n, floor);
  objectives(o.objectives, at('objectives'), floor);
  if (floor) {
    sized(o.maxHp, at('maxHp'), n, (h) => isNum(h) && h > 0, 'a positive number');
    warbands(o.warbands, at('warbands'), sq);
    if (o.drunk !== undefined) v.length(v.listOf(o.drunk, at('drunk'), intIn(0, n - 1), intsIn(0, n - 1)), at('drunk'), 1, n);
  } else v.absent(o.drunk, at('drunk'));
  const tickets = v.listOf(o.tickets, at('tickets'), (t) => isNum(t) && t >= 0 && (!floor || t === 0), floor ? '0 (a Floor has no tickets)' : 'a number >= 0');
  v.length(tickets, at('tickets'), 2, 2);
  sized(o.squad, at('squad'), n, intIn(-1, sq.team.length - 1), intsIn(-1, sq.team.length - 1));
  sized(o.place, at('place'), n, intIn(0, MAX_PLACES - 1), intsIn(0, MAX_PLACES - 1));
  v.int(v.object(o.rng, at('rng')).seed, at('rng.seed'));
  if (floor) v.literal(null, o.rout, at('rout'));
  else
    v.nullable(o.rout, at('rout'), (r, p) => {
      const rout = v.object(r, p);
      team(rout.team, v.at(p, 'team'));
      tick(rout.tick, v.at(p, 'tick'));
    });
  const players = v.arrayOf(o.players, at('players'), (p, q) => battlePlayer(p, q, n, slots));
  v.length(players, at('players'), 0, floor ? 0 : MAX_PLAYERS);
}

// The Floor Troop cap is the Tuning's (`parseDelver` refuses a Tuning above it); re-exported for the wire's tests.
export { MAX_FLOOR_TROOPS };

/** The most points a Floor's patrol loop may be read to have (a Warband's `leg`; the Floor says how many it has). */
const MAX_LOOP_POINTS = 65_535;

/**
 * A Floor's Warbands (`WarbandState`, docs/plans/delver.md, Stage 3): one entry per Squad of the Crowd in each array. The mode is GUARD to RETURN (0 to 3),
 * a Warband is a guard (a post) or a patrol (a loop) and never both, its leg and its Fighter chased, last seen and first sensed are in range, and its size
 * (the Soldiers it deployed with) is a Formation's, and its rank PLAIN, ELITE or BOSS (0 to 2). Which post, loop and template exist is the Floor's to say.
 */
function warbands(x: unknown, path: string, squadsOf: { team: unknown[] }): void {
  const o = v.object(x, path);
  const m = squadsOf.team.length;
  const ints = (key: string, lo: number, hi = Infinity) => sized(o[key], v.at(path, key), m, intIn(lo, hi), intsIn(lo, hi)) as number[];
  ints('mode', 0, 3);
  const post = ints('post', -1);
  const patrol = ints('patrol', -1);
  post.forEach((p, q) => {
    if (p >= 0 === patrol[q]! >= 0) v.fail(v.at(v.at(path, 'post'), q), `-1 exactly when patrol[${q}] is not (a guard or a patrol, never both)`, p);
  });
  ints('leg', 0, MAX_LOOP_POINTS);
  // A party slot, or the Companion's (past the party's and the traitors', within the Pool).
  ints('chased', -1, MAX_POOL - 1);
  ints('seen', -1);
  ints('near', -1);
  ints('size', 1, MAX_SQUAD_PLACES);
  ints('encounter', 0);
  ints('rank', 0, 2);
}

/** The most pickups a Floor's list may hold: a resync from a peer asking for more is refused. Far past any real Floor's: taken ones stay in it, and every drop by hand adds one. */
const MAX_PICKUPS = 2048;

/** An item lying on a Floor: its place in the list (checked by the Run), a Weapon, Relic, Consumable, Throwable or Key Item (a Key is Grade 1 and one of `KEY_NAMES`), an owner Fighter or none (shared), where, and whether taken. */
function pickup(x: unknown, path: string): Obj {
  const o = v.object(x, path);
  v.count(o.id, v.at(path, 'id'));
  v.nullable(o.owner, v.at(path, 'owner'), (w, p) => v.index(w, p, MAX_TEAM_SIZE));
  v.oneOf(['weapon', 'relic', 'consumable', 'throwable', 'key'], o.kind, v.at(path, 'kind'));
  const it = item(o.item, v.at(path, 'item'));
  if (o.kind === 'key') v.literal(1, it.grade, v.at(v.at(path, 'item'), 'grade'));
  if (o.kind === 'key') v.oneOf(KEY_NAMES, it.name, v.at(v.at(path, 'item'), 'name'));
  vec3(o.at, v.at(path, 'at'));
  v.bool(o.taken, v.at(path, 'taken'));
  v.optional(o.group, v.at(path, 'group'), v.count);
  v.optional(o.warband, v.at(path, 'warband'), (w, p) => v.int(w, p, 0, MAX_WARBANDS - 1));
  v.optional(o.by, v.at(path, 'by'), fighterIndex);
  return o;
}

/**
 * Whether pickup `p` fits the Run: it is at most one of a pedestal (`group`), a Warband's drop (`warband`) and a party Fighter's drop (`by`, one of `droppers`:
 * a Player's own, or an AI ally's or the Companion's that a Player emptied a slot of, docs/plans/ally-inventory.md).
 * An owned one belongs to a Player Fighter and is no drop. A pedestal's `group` is the first of its set, itself in that set, with the same owner.
 */
function isPickupOf(p: Obj, all: readonly Obj[], players: readonly number[], droppers: readonly number[] | null): boolean {
  if ([p.group, p.warband, p.by].filter((x) => x !== undefined).length > 1) return false;
  if (p.by !== undefined && (p.owner !== null || (droppers && !droppers.includes(p.by as number)))) return false;
  if (p.owner !== null && (!players.includes(p.owner as number) || p.warband !== undefined)) return false;
  const first = p.group === undefined ? undefined : all[p.group as number];
  return p.group === undefined || (first !== undefined && first.group === p.group && first.owner === p.owner && (p.group as number) <= (p.id as number));
}

/** The pickups lying on a Floor: a list of at most MAX_PICKUPS, each in its place and fitting the Run's Player Fighters and `droppers` (null: not known here, so any). */
function pickups(x: unknown, path: string, players: readonly number[], droppers: readonly number[] | null = null): void {
  const all = v.arrayOf(x, path, pickup);
  v.length(all, path, 0, MAX_PICKUPS);
  all.forEach((p, k) => {
    v.literal(k, p.id, v.at(v.at(path, k), 'id'));
    if (!isPickupOf(p, all, players, droppers)) v.fail(v.at(path, k), `a pickup of the Run's Players (${players.join(', ')}): shared or owned by one, dropped by a party Fighter or a Warband, or a pedestal grouped with its set's first`, p);
  });
}

const DELVER_PHASES = ['Exploring', 'Descending'] as const;
/** The most fires a Floor's list may hold: a resync from a peer asking for more is refused. */
const MAX_FIRES = 64;

/** A Delver Run's Floor, phase and pickups as a Duel carries them (`SimDelver`): a Floor from 1, a phase, the Players away (absent while nobody has left) and the pickups lying on the Floor. */
function simDelver(x: unknown, path: string, players: readonly number[] = ANY_FIGHTER): void {
  const o = v.object(x, path);
  v.int(o.floor, v.at(path, 'floor'), 1);
  v.oneOf(DELVER_PHASES, o.phase, v.at(path, 'phase'));
  v.optional(o.away, v.at(path, 'away'), away);
  pickups(o.pickups, v.at(path, 'pickups'), players);
  v.optional(o.unlocked, v.at(path, 'unlocked'), (u, p) => v.literal(true, u, p));
  v.optional(o.doors, v.at(path, 'doors'), floorDoorStates);
  v.optional(o.mirror, v.at(path, 'mirror'), mirrorState);
}

/** The most Doors a Floor may have (one a Passage at most), and the most Ticks one counts, opening or open: sane bounds. */
const MAX_DOORS = 128;
const MAX_DOOR_TICKS = 36_000;

/** A Floor's Doors (docs/plans/doors.md), at least one. */
function floorDoorStates(x: unknown, path: string): void {
  v.length(v.arrayOf(x, path, floorDoorState), path, 1, MAX_DOORS);
}

/** One Door: its Ticks, the way it swings, and `party` only on one not shut. */
function floorDoorState(x: unknown, path: string): void {
  const o = v.object(x, path);
  if (!intIn(-MAX_DOOR_TICKS, MAX_DOOR_TICKS)(o.ticks)) v.fail(v.at(path, 'ticks'), "a Door's Ticks", o.ticks);
  v.oneOf([1, -1] as const, o.way, v.at(path, 'way'));
  v.optional(o.party, v.at(path, 'party'), (p, at) => v.literal(true, p, at));
  if (o.party !== undefined && o.ticks === 0) v.absent(o.party, v.at(path, 'party'));
}

/** A Floor's magic mirror (docs/plans/mirror.md): its phase and Ticks and, once it has burst, when and the Reflections still in the Pool, each in a slot of its own. */
function mirrorState(x: unknown, path: string): void {
  const o = v.object(x, path);
  v.onlyKeys(o, path, ['phase', 'ticks', 'since', 'reflections']);
  v.oneOf(['Whole', 'Cracking', 'Burst', 'Beaten'] as const, o.phase, v.at(path, 'phase'));
  tick(o.ticks, v.at(path, 'ticks'));
  if (o.phase === 'Whole' || o.phase === 'Cracking') {
    v.absent(o.since, v.at(path, 'since'));
    v.absent(o.reflections, v.at(path, 'reflections'));
    return;
  }
  tick(o.since, v.at(path, 'since'));
  const slots = v.arrayOf(o.reflections, v.at(path, 'reflections'), (r, p) => {
    const one = v.object(r, p);
    v.onlyKeys(one, p, ['slot', 'of']);
    v.int(one.slot, v.at(p, 'slot'), 0, MAX_POOL_SLOT);
    v.int(one.of, v.at(p, 'of'), 0, MAX_POOL_SLOT);
    return one;
  });
  v.check(new Set((slots as unknown as { slot: number }[]).map((r) => r.slot)).size === (slots as unknown[]).length, v.at(path, 'reflections'), 'Reflections in slots of their own', o.reflections);
}
/** The Reflections a Run `delver` names, as far as they read as such. */
function reflectionsIn(delver: unknown): { slot: number; of: number }[] {
  const list = (delver as { mirror?: { reflections?: unknown } } | null | undefined)?.mirror?.reflections;
  return Array.isArray(list) ? list.filter((r): r is { slot: number; of: number } => typeof r?.slot === 'number' && typeof r?.of === 'number') : [];
}

/** The highest Fighter Pool slot a Reflection or its original may be in: a sane bound. */
const MAX_POOL_SLOT = 63;

/** Every Fighter a Player may be (a Duel does not know the Run's `players`): `isDelverFloor` then holds the mirror to the Run's own, which is checked against them. */
const ANY_FIGHTER: readonly number[] = [0, 1, 2, 3];
/** The most Warbands a Floor's `wiped` may name: a sane bound where the Duel's Crowd is not at hand. */
const MAX_WARBANDS = 256;
/** The most 32-bit words a Floor's Reveal (`RunState.revealed`) may hold: a sane bound where the Floor's plan is not at hand (2,048 Halls and Passages). */
const MAX_REVEAL_WORDS = 64;

/** Every entry one of the Run's Player Fighters. */
function ofPlayers(list: readonly number[], path: string, players: readonly number[]): void {
  list.forEach((i, k) => {
    if (!players.includes(i)) v.fail(v.at(path, k), `one of the Run's Players (${players.join(', ')})`, i);
  });
}

/**
 * A Delver Run's progress (`RunState`): a Floor from 1 to `floors`, its phase, the Ticks the party has stood at the Stairs, one record per fire
 * (whether its revive is spent, and which of the party took its heal, ascending), the Warbands wiped (ascending, distinct) and beaten on the Floors before, the Reveal's words, the pickups lying on the Floor and the Tick it started on.
 * `players` are the Run's Player Fighters: the ones that own pickups. `party` is every Fighter on their side, the AI allies and the Companion's slot too: the ones that heal at a fire and drop.
 */
function delverRun(x: unknown, path: string, players: readonly number[], party: readonly number[]): Obj {
  const o = v.object(x, path);
  const at = (key: string) => v.at(path, key);
  const floors = v.int(o.floors, at('floors'), 1);
  v.int(o.floor, at('floor'), 1, floors);
  v.oneOf(DELVER_PHASES, o.phase, at('phase'));
  v.ascending(v.listOf<number>(o.wiped, at('wiped'), intIn(0, MAX_WARBANDS - 1), intsIn(0, MAX_WARBANDS - 1)), at('wiped'));
  v.count(o.beaten, at('beaten'));
  v.length(v.listOf(o.revealed, at('revealed'), intIn(0, 0xffff_ffff), 'a 32-bit word'), at('revealed'), 1, MAX_REVEAL_WORDS);
  tick(o.stairsTicks, at('stairsTicks'));
  const fires = v.arrayOf(o.restUsed, at('restUsed'), (u, p) => {
    const rest = v.object(u, p);
    v.bool(rest.revived, v.at(p, 'revived'));
    // The party Fighters it healed: the Players, and the AI allies and the Companion near them (`restAtFires`).
    playerList(rest.healed, v.at(p, 'healed')).forEach((i, k) => v.check(party.includes(i), v.at(v.at(p, 'healed'), k), `one of the party (${party.join(', ')})`, i));
  });
  v.length(fires, at('restUsed'), 0, MAX_FIRES);
  pickups(o.pickups, at('pickups'), players, party);
  tick(o.startTick, at('startTick'));
  v.optional(o.away, at('away'), (a, p) => ofPlayers(away(a, p), p, players));
  v.arrayOf(o.stats, at('stats'), (r, p) => {
    const stats = v.object(r, p);
    v.onlyKeys(stats, p, ['kills', 'bosses', 'revived', 'friendlyHits']);
    const kills = tick(stats.kills, v.at(p, 'kills'));
    tick(stats.bosses, v.at(p, 'bosses'));
    tick(stats.revived, v.at(p, 'revived'));
    tick(stats.friendlyHits, v.at(p, 'friendlyHits'));
    v.check(Object.keys(stats).length === 4, p, 'a record of kills, bosses, revived and friendlyHits', stats);
    if ((stats.bosses as number) > kills) v.fail(v.at(p, 'bosses'), `at most the kills (${kills})`, stats.bosses);
  });
  v.nonNegative(o.xp, at('xp'));
  // The Companion (docs/plans/prisoner.md, Stage 3): its Troop, an index into the Floor Troops (which the Floor's Tuning Data bounds); and what the Floor's cage did.
  v.optional(o.companion, at('companion'), (c, p) => {
    const comp = v.object(c, p);
    v.onlyKeys(comp, p, ['troop']);
    v.int(comp.troop, v.at(p, 'troop'), 0, MAX_FLOOR_TROOPS - 1);
  });
  v.optional(o.cage, at('cage'), (c, p) => v.oneOf(['Opened', 'Kept'] as const, c, p));
  // Whether a Boss Floor's Stairs were unlocked with the Exit Key (docs/plans/keys.md).
  v.optional(o.unlocked, at('unlocked'), (u, p) => v.literal(true, u, p));
  v.optional(o.doors, at('doors'), floorDoorStates);
  v.optional(o.mirror, at('mirror'), mirrorState);
  return o;
}

/** A Delver Run's Match and its Duel are on the Arena of the Floor the Run is on: `battle:delver<F>s<S>` for its Run seed (`config.arena`'s) and Floor. */
function floorOfRun(state: Obj, config: Obj, path: string): void {
  const floor = (state.delver as Obj).floor as number;
  const arena = runFloorArena(config as { arena: string; delverGallery?: true }, floor);
  v.literal(arena, state.arena, v.at(path, 'arena'));
  v.literal(arena, (state.duel as Obj).arena, v.at(v.at(path, 'duel'), 'arena'));
}

/** A Run's Duel names the Run's Floor and phase (and the Players away). */
function delverFloor(duel: Obj, run: Obj, path: string): void {
  v.absent(duel.hall, v.at(path, 'hall'));
  const d = v.object(duel.delver, v.at(path, 'delver'));
  v.literal(run.floor, d.floor, v.at(v.at(path, 'delver'), 'floor'));
  v.literal(run.phase, d.phase, v.at(v.at(path, 'delver'), 'phase'));
  for (const key of ['away', 'pickups', 'traitors', 'companion', 'unlocked', 'doors', 'mirror']) if (JSON.stringify(d[key]) !== JSON.stringify(run[key])) v.fail(v.at(v.at(path, 'delver'), key), `the Run's own (${v.show(run[key])})`, d[key]);
  wipedInCrowd(duel, run, path);
}

/** Each Warband the Run has seen wiped is a Squad of the Duel's Crowd. */
function wipedInCrowd(duel: Obj, run: Obj, path: string): void {
  const crowd = duel.crowd as { squads?: { team?: unknown[] } } | undefined;
  const m = crowd?.squads?.team?.length;
  if (m !== undefined) (run.wiped as number[]).forEach((q, k) => q < m || v.fail(`the Run's wiped[${k}], against ${path}.crowd.squads`, `one of the Crowd's ${m} Squads`, q));
}

/** A Run's `away`, the Player Fighters an AI Takeover has taken (each one of `players`, checked by `delverRun`): at least one, distinct, ascending (absent while nobody has left). */
function away(x: unknown, path: string): number[] {
  const list = playerList(x, path);
  v.length(list, path, 1);
  return list;
}

/** A Run's Player Fighters: distinct Fighter indices, ascending. */
function playerList(x: unknown, path: string): number[] {
  const list = v.listOf<number>(x, path, intIn(0), 'a Fighter index');
  v.ascending(list, path);
  return list;
}

/** One Fighter's entry of a Duel's `config.troops`: null, or a Body, a positive max HP, optional Mods (as a Fighter's) and whether it is unarmed. */
function duelTroop(x: unknown, path: string): void {
  if (x === null) return;
  const o = v.object(x, path);
  v.onlyKeys(o, path, ['body', 'maxHp', 'mods', 'unarmed', 'noThrowable', 'special']);
  v.text(o.body, v.at(path, 'body'), 1, MAX_TROOP_NAME);
  v.positive(o.maxHp, v.at(path, 'maxHp'));
  v.optional(o.mods, v.at(path, 'mods'), mods);
  trueIfThere(o.unarmed, v.at(path, 'unarmed'));
  trueIfThere(o.noThrowable, v.at(path, 'noThrowable'));
  v.optional(o.special, v.at(path, 'special'), filled);
}

/** A Duel's `config.fighterMods`: one entry per Fighter, each null or Mods (as a Fighter's), some not null, and null for every Fighter with a Troop. */
function fighterMods(x: unknown, path: string, config: Obj): void {
  v.literal('Duels', config.format, `${path}, against the config's format`);
  const list = v.arrayOf(x, path, (m, p) => v.nullable(m, p, mods));
  v.length(list, path, (config.teams as unknown[]).length, (config.teams as unknown[]).length);
  v.check(list.some((m) => m !== null), path, 'absent when every entry is null', x);
  list.forEach((m, i) => v.check(m === null || !(config.troops as unknown[] | undefined)?.[i], v.at(path, i), 'null for a Fighter with a Troop', m));
}

function matchState(x: unknown, path: string): MatchState {
  const o = v.object(x, path);
  const config = v.object(o.config, v.at(path, 'config'));
  const status = v.object(o.status, v.at(path, 'status'));
  const c = (key: string) => v.at(v.at(path, 'config'), key);
  const at = (key: string) => v.at(path, key);
  v.int(config.bestOf, c('bestOf'), 1);
  v.number(config.distance, c('distance'));
  v.number(config.spacing, c('spacing'));
  teams(config.teams, c('teams'));
  const fighters = (config.teams as unknown[]).length;
  v.int(config.interDuelTicks, c('interDuelTicks'), 1);
  v.nullable(config.rematchTicks, c('rematchTicks'), (r, p) => v.int(r, p, 1));
  weapons(config.weapons, c('weapons'));
  v.optional(config.sizes, c('sizes'), (s, p) => v.length(v.arrayOf(s, p, size), p, fighters, fighters));
  // A Duel's Troops (docs/plans/enemy-behaviours.md, Stage 0): one entry per Fighter, absent when none has one.
  v.optional(config.troops, c('troops'), (t, p) => {
    v.literal('Duels', config.format, `${p}, against the config's format`);
    const list = v.arrayOf(t, p, duelTroop);
    v.length(list, p, fighters, fighters);
    v.check(list.some((e) => e !== null), p, 'absent when every entry is null', t);
  });
  // A Duel's own Mods for a Fighter without a Troop (Stage 5: a plain AI Seat's Quirks): one entry per Fighter, absent when none has any.
  v.optional(config.fighterMods, c('fighterMods'), (m, p) => fighterMods(m, p, config));
  // A Duel's Throwables (docs/plans/throwables.md, Stage 3): one entry per Fighter, null for the Throwing Knives, absent when every one is.
  v.optional(config.throwables, c('throwables'), (t, p) => {
    v.literal('Duels', config.format, `${p}, against the config's format`);
    const list = v.arrayOf(t, p, (k, q) => v.nullable(k, q, filled));
    v.length(list, p, fighters, fighters);
    v.check(list.some((e) => e !== null), p, 'absent when every entry is null', t);
  });
  v.length(config.weapons as unknown[], c('weapons'), fighters, fighters);
  v.int(o.matchNumber, at('matchNumber'), 1);
  filled(o.arena, at('arena'));
  tick(o.tick, at('tick'));
  v.int(o.duelNumber, at('duelNumber'), 1);
  v.length(v.arrayOf(o.score, at('score'), tick), at('score'), 2, 2);
  const duel = simState(o.duel, at('duel'));
  formatFighters(config, duel, at('duel.fighters'));
  v.nullable(o.nextDuelTick, at('nextDuelTick'), tick);
  if (status.status !== 'InProgress') {
    v.literal('Over', status.status, at('status.status'));
    winner(status.winner, at('status.winner'));
    tick(status.tick, at('status.tick'));
  }
  v.arrayOf(o.events, at('events'), event);
  sessionFormatOnMap(config.format, config.arena, c('format'));
  // (A Run's Arena is its Floor's, not a Random Map's: its branch below judges it.)
  if (config.format !== 'Gauntlet') sessionFormatOnMap(config.format, o.arena, c('format'));
  v.optional(config.humans, c('humans'), (h, p) => partyHumans(h, p, config.traitors !== undefined));
  v.optional(config.players, c('players'), (ps, p) => playerList(ps, p).forEach((i, k) => v.check((config.teams as number[])[i] === 0, v.at(p, k), 'a Fighter of Team 0', i)));
  // The magic mirror's Reflections (docs/plans/mirror.md) hold what their originals do. (Read here as it came; the Run's own check judges its shape.)
  const copies = config.format === 'Gauntlet' ? reflectionsIn(o.delver) : [];
  // The Fighters whose Specials cost Rage and their Reflections, and no other carries any.
  v.optional(config.metered, c('metered'), (ms, p) => v.check(playerList(ms, p).length > 0, p, 'absent when empty', ms));
  duel.fighters.forEach((f, i) => f.rage === undefined || (config.metered as number[] | undefined)?.includes(copies.find((r) => r.slot === i)?.of ?? i) || v.fail(v.at(v.at(at('duel.fighters'), i), 'rage'), "absent but for a metered Fighter's", f.rage));
  // Who holds an Inventory: in a Run its whole party, the Companion too (docs/plans/ally-inventory.md), and in any other Match its Players, a `plain` one (ADR 0042).
  const run = config.format === 'Gauntlet';
  const holders = run ? [...(config.teams as number[]).keys(), companionSlot(config as unknown as MatchConfig), ...copies.map((r) => r.slot)] : ((config.metered as number[] | undefined) ?? []);
  duel.fighters.forEach((f, i) => {
    if (f.inventory === undefined) return;
    const p = v.at(v.at(at('duel.fighters'), i), 'inventory');
    v.check(holders.includes(i), p, run ? 'absent but for the party and its Reflections' : 'absent but for a Player', f.inventory);
    v.check(((f.inventory as Obj).plain === true) === !run, v.at(p, 'plain'), run ? 'absent in a Run' : 'true outside a Run', (f.inventory as Obj).plain);
  });
  // A Run, and only a Run, carries its progress (`delver`), and its Duel names its Floor.
  v.absent(config.delverStart, c('delverStart'));
  v.absent(config.delverGallery, c('delverGallery'));
  // (Nor the retired `delver` flag: a Gauntlet is a Run.)
  v.absent(config.delver, c('delver'));
  if (config.traitors !== undefined) v.literal('Gauntlet', config.format, `${c('traitors')}, against the config's format`);
  v.absent(o.run, at('run'));
  if (config.format === 'Gauntlet') {
    const run = delverRun(o.delver, at('delver'), runPlayers(config as unknown as MatchConfig), [...(config.teams as number[]).keys(), companionSlot(config as unknown as MatchConfig)]);
    delverFloor(duel, run, at('duel'));
    v.literal(null, config.rematchTicks, c('rematchTicks'));
    floorOfRun(o, config, path);
    v.optional(config.traitors, c('traitors'), traitorSeats);
    traitorRecords(run.traitors, at('delver.traitors'), config.traitors);
    v.length(run.stats as unknown[], at('delver.stats'), fighters, fighters);
    const traitors = (config.traitors as unknown[] | undefined)?.length ?? 0;
    // The Pool holds the party, the traitors' slots and the Companion's.
    v.length(duel.fighters, at('duel.fighters'), fighters + traitors + 1);
    // A Reflection stands in a slot past theirs, a copy of the party's or the Companion's.
    for (const r of copies) v.check(r.slot > fighters + traitors && r.slot < duel.fighters.length && (r.of < fighters || r.of === fighters + traitors), at('delver.mirror.reflections'), 'in Pool slots past the party, copies of its Fighters', r);
  } else {
    v.absent(o.delver, at('delver'));
    v.absent(duel.delver, at('duel.delver'));
  }
  // A Battle has a Crowd, a Run a Floor's (with Warbands), and no other Match has one.
  if (config.format === 'Battle') battle(config, duel, at('duel'));
  else if (config.format === 'Gauntlet') floorCrowd(config, duel, at('duel'));
  else v.absent(duel.crowd, at('duel.crowd'));
  return o as unknown as MatchState;
}

/**
 * The Duel's Fighters for the Format: one per Lineup slot (2 to MAX_FIGHTERS), or in a Battle its whole Fighter Pool, the Players' Fighters
 * (`config.teams`) first. How big the Pool is, is Tuning Data's to say. A Delver Run's Fighters are its party (1 to MAX_TEAM_SIZE, all Team 0)
 * and then Pool slots, as a Battle's.
 */
function formatFighters(config: Obj, duel: Obj & { fighters: Obj[] }, path: string): void {
  const teamsOf = config.teams as number[];
  const teams = teamsOf.length;
  if (config.format === 'Battle') v.length(duel.fighters, path, teams);
  else if (config.format === 'Gauntlet') {
    v.length(duel.fighters, path, teams + 1, MAX_POOL);
    if (teams > MAX_TEAM_SIZE || !teamsOf.every((t) => t === 0)) v.fail(`the config's teams, against ${path}`, `a party of 1 to ${MAX_TEAM_SIZE}, all Team 0`, teamsOf);
  } else {
    v.length(duel.fighters, path, teams, teams);
    if (teams < 2) v.fail(`the config's teams, against ${path}`, 'at least 2 long', teams);
  }
}

type PoolCrowd = Obj & { slot: number[]; x: unknown[]; players: Obj[] };

/**
 * A Battle's Duel: its Crowd has a record per Player (`config.teams`), and the Pool and the Crowd agree on who is bound where. A slot past the
 * Players' bound to a Soldier is that Soldier's slot, and a Soldier's slot is bound to it, or is the slot of a Player who took it over. A Player's
 * own Fighter is never bound. No Rematch, and no Run.
 */
function battle(config: Obj, duel: Obj & { fighters: Obj[] }, path: string): void {
  const crowd = duel.crowd as PoolCrowd | undefined;
  const players = (config.teams as unknown[]).length;
  v.check(crowd !== undefined, v.at(path, 'crowd'), "a Battle's Crowd", crowd);
  v.absent(crowd!.warbands, v.at(v.at(path, 'crowd'), 'warbands'));
  if (config.rematchTicks !== null) v.fail(`the config's rematchTicks, against ${path}`, 'null (a Battle has no Rematch)', config.rematchTicks);
  v.length(crowd!.players, v.at(v.at(path, 'crowd'), 'players'), players, players);
  poolBound(crowd!, duel, players, path);
}

/**
 * A Delver Run's Duel: its Crowd is a Floor's (`warbands`, no Player records), and the Pool and the Crowd agree on who is bound where, as a Battle's
 * do with the party in the Players' place: no party Fighter is bound, and a Soldier's slot is bound to it and back.
 */
function floorCrowd(config: Obj, duel: Obj & { fighters: Obj[] }, path: string): void {
  const crowd = duel.crowd as PoolCrowd | undefined;
  const party = (config.teams as unknown[]).length;
  // A traitor's slot holds the Soldier its record names, unbound (docs/plans/delver.md, Stage 8a).
  const traitors = (duel.delver as { traitors?: { soldier: number }[] } | undefined)?.traitors;
  const held = (k: number, s: number) => traitors?.[k - party]?.soldier === s;
  v.check(crowd !== undefined && crowd.warbands !== undefined, v.at(path, 'crowd'), "a Floor's Crowd (with Warbands)", crowd);
  v.length(crowd!.players, v.at(v.at(path, 'crowd'), 'players'), 0, 0);
  poolBound(crowd!, duel, party, path, held);
  // A Warband chases a party Fighter or the Companion (docs/plans/prisoner.md), whose slot is never a Soldier's.
  const companion = companionSlot(config as unknown as MatchConfig);
  const chased = (crowd!.warbands as { chased: number[] }).chased;
  chased.forEach((c, q) => c < party || c === companion || v.fail(v.at(v.at(v.at(path, 'crowd'), 'warbands'), `chased[${q}]`), `-1, a party slot (below ${party}) or the Companion's (${companion})`, c));
  if (duel.fighters[companion]?.soldier !== undefined) v.fail(v.at(v.at(path, 'fighters'), companion), "the Companion's slot, never a Soldier's", duel.fighters[companion]);
}

/** A Delver Run's traitors (`MatchConfig.traitors`): at most MAX_TEAM_SIZE, each with at most its Size. */
function traitorSeats(x: unknown, path: string): void {
  const list = v.arrayOf(x, path, (t, p) => {
    const o = v.object(t, p);
    v.onlyKeys(o, p, ['size']);
    v.optional(o.size, v.at(p, 'size'), size);
  });
  v.length(list, path, 1, MAX_TEAM_SIZE);
}

/** A Delver Run's traitors' records (`RunState.traitors`): one per traitor of `seats` (none: absent), each a Soldier or -1, the counts whole, and its chosen Prefab and locked Soldier where it has them. */
function traitorRecords(x: unknown, path: string, seats: unknown): void {
  if (seats === undefined) return void v.absent(x, path);
  const n = (seats as unknown[]).length;
  const list = v.arrayOf(x, path, (r, p) => {
    const o = v.object(r, p);
    v.int(o.soldier, v.at(p, 'soldier'), -1);
    v.int(o.warband, v.at(p, 'warband'), -1, MAX_WARBANDS - 1);
    for (const key of ['deaths', 'floorDeaths', 'taken', 'next', 'kills']) tick(o[key], v.at(p, key));
    // The enemy type it chose (a Prefab of `delver.troops`) and the Soldier locked in for its next takeover (-1: none to be had).
    v.optional(o.prefab, v.at(p, 'prefab'), (t, q) => v.int(t, q, 0, MAX_FLOOR_TROOPS - 1));
    v.optional(o.target, v.at(p, 'target'), (t, q) => v.int(t, q, -1));
    v.optional(o.chosen, v.at(p, 'chosen'), (t, q) => v.int(t, q, 0));
    trueIfThere(o.preselected, v.at(p, 'preselected'));
    trueIfThere(o.away, v.at(p, 'away'));
  });
  v.length(list, path, n, n);
}

/** The Pool and the Crowd agree: a slot from `players` on bound to a Soldier is that Soldier's slot, and a Soldier's slot is bound to it (or, in a Battle, is a Player's, who took it over). A Player's Fighter is never bound. */
function poolBound(crowd: PoolCrowd, duel: { fighters: Obj[] }, players: number, path: string, held: (k: number, s: number) => boolean = () => false): void {
  const soldiers = crowd.x.length;
  duel.fighters.forEach((f, k) => {
    const b = f.soldier as { index: number } | undefined;
    if (b !== undefined && !(k >= players && b.index < soldiers && crowd.slot[b.index] === k)) v.fail(v.at(v.at(v.at(path, 'fighters'), k), 'soldier'), `absent for a Player's Fighter, else a Soldier whose slot is ${k}`, b);
  });
  crowd.slot.forEach((k, s) => {
    if (!(k < 0 || (k < players ? crowd.players[k]?.soldier === s : (duel.fighters[k]?.soldier as { index: number } | undefined)?.index === s || held(k, s))))
      v.fail(v.at(v.at(v.at(path, 'crowd'), 'slot'), s), `-1, or a slot bound to Soldier ${s} (or the Player's who took it over)`, k);
  });
}

/** How a Fighter fell: the Tick, and the felling blow if known. */
function death(x: unknown, path: string): void {
  const o = v.object(x, path);
  tick(o.tick, v.at(path, 'tick'));
  v.oneOf(['Hit', 'Fall', 'Lava', 'Water'], o.cause, v.at(path, 'cause'));
  v.nullable(o.blow, v.at(path, 'blow'), (b, p) => {
    const blow = v.object(b, p);
    vec3(blow.point, v.at(p, 'point'));
    v.number(blow.bladeSpeed, v.at(p, 'bladeSpeed'));
    direction(blow.direction, v.at(p, 'direction'));
    vec2(blow.from, v.at(p, 'from'));
    if (blow.push !== undefined) vec2(blow.push, v.at(p, 'push'));
    if (blow.cut !== undefined) {
      v.check(blow.direction !== 'Thrust', v.at(p, 'cut'), 'absent for a Thrust', blow.cut);
      cut(blow.cut, v.at(p, 'cut'));
    }
  });
}

/** A Death's cut: the blade at contact (hilt and tip apart) and the unit direction it was moving. A Thrust never has one. */
function cut(x: unknown, path: string): void {
  const o = v.object(x, path);
  vec3(o.hilt, v.at(path, 'hilt'));
  vec3(o.tip, v.at(path, 'tip'));
  vec3(o.travel, v.at(path, 'travel'));
  const [h, t, d] = [o.hilt, o.tip, o.travel] as [Vec3, Vec3, Vec3];
  v.check(DMath.hypot3(t.x - h.x, t.y - h.y, t.z - h.z) > 0, v.at(path, 'tip'), 'apart from the hilt', o.tip);
  v.check(Math.abs(DMath.hypot3(d.x, d.y, d.z) - 1) < 1e-6, v.at(path, 'travel'), 'a unit vector', o.travel);
}

/** What an AI saw of one Fighter on one Tick. */
function sighting(x: unknown, path: string): void {
  const o = v.object(x, path);
  const at = (key: string) => v.at(path, key);
  vec2(o.position, at('position'));
  v.number(o.y, at('y'));
  vec2(o.velocity, at('velocity'));
  action(o.action, at('action'));
  v.number(o.motionTick, at('motionTick'));
  v.number(o.crouch, at('crouch'));
  v.bool(o.airborne, at('airborne'));
  v.number(o.hp, at('hp'));
  v.string(o.weapon, at('weapon'));
  team(o.team, at('team'));
  v.bool(o.fallen, at('fallen'));
  v.number(o.pitch, at('pitch'));
  v.bool(o.moving, at('moving'));
  v.nullable(o.attackStart, at('attackStart'), tick);
  v.number(o.rise, at('rise'));
  v.number(o.facing, at('facing'));
  v.nullable(o.airStart, at('airStart'), tick);
  v.bool(o.sheathed, at('sheathed'));
  trueIfThere(o.noWeapon, at('noWeapon'));
  v.optional(o.size, at('size'), size);
  v.optional(o.windUp, at('windUp'), paceFactor);
  v.optional(o.throwable, at('throwable'), v.string);
  v.optional(o.special, at('special'), (s, p) => {
    const special = v.object(s, p);
    filled(special.name, v.at(p, 'name'));
    trueIfThere(special.fading, v.at(p, 'fading'));
  });
}

/** An AI Controller's memory (its `save()`): what it saw of every Fighter on its last Ticks, and its plans. */
export function aiMemory(x: unknown, path: string): void {
  const o = v.object(x, path);
  const at = (key: string) => v.at(path, key);
  /** `key` holds null or an object whose fields `fields` checks. */
  const plan = (key: string, fields: (p: Obj, at: (k: string) => string) => void) =>
    v.nullable(o[key], at(key), (x, p) => fields(v.object(x, p), (k) => v.at(p, k)));
  v.int(o.lastTick, at('lastTick'));
  v.number(o.lastHp, at('lastHp'));
  v.arrayOf(o.seen, at('seen'), (s, p) => {
    const seen = v.object(s, p);
    tick(seen.tick, v.at(p, 'tick'));
    perSlot(seen.fighters, v.at(p, 'fighters'), sighting);
  });
  plan('defencePlan', (d, at) => {
    tick(d.attacker, at('attacker'));
    tick(d.attackStart, at('attackStart'));
    v.oneOf(DEFENCE_KINDS, d.kind, at('kind'));
    direction(d.direction, at('direction'));
    v.int(d.pressAt, at('pressAt'));
    v.optional(d.reads, at('reads'), v.bool);
    v.optional(d.holdBreak, at('holdBreak'), (h, p) => {
      const hold = v.object(h, p);
      v.bool(hold.go, v.at(p, 'go'));
      tick(hold.at, v.at(p, 'at'));
    });
    v.optional(d.raiseAt, at('raiseAt'), (r, p) => v.int(r, p));
    v.optional(d.spinRead, at('spinRead'), v.bool);
  });
  v.optional(o.whirlReads, at('whirlReads'), (w, p) => {
    const reads = v.arrayOf(w, p, (e, q) => {
      const read = v.object(e, q);
      tick(read.fighter, v.at(q, 'fighter'));
      v.oneOf(['Wind-up', 'Spin'], read.phase, v.at(q, 'phase'));
      v.int(read.since, v.at(q, 'since'));
      v.bool(read.read, v.at(q, 'read'));
      return read;
    });
    v.distinct(reads, p, (e) => e.fighter);
  });
  v.optional(o.specialReads, at('specialReads'), (r, p) => {
    const reads = v.arrayOf(r, p, (e, q) => {
      const read = v.object(e, q);
      tick(read.fighter, v.at(q, 'fighter'));
      filled(read.name, v.at(q, 'name'));
      v.bool(read.read, v.at(q, 'read'));
      return read;
    });
    v.distinct(reads, p, (e) => e.fighter);
  });
  v.optional(o.special, at('special'), (s, p) => {
    const plan = v.object(s, p);
    v.int(plan.rest, v.at(p, 'rest'));
    v.optional(plan.press, v.at(p, 'press'), (t, q) => v.int(t, q));
    v.optional(plan.leap, v.at(p, 'leap'), (l, q) => {
      const leap = v.object(l, q);
      vec2(leap.heading, v.at(q, 'heading'));
      v.int(leap.holdUntil, v.at(q, 'holdUntil'));
    });
  });
  v.optional(o.kickRead, at('kickRead'), (k, p) => {
    const read = v.object(k, p);
    tick(read.kicker, v.at(p, 'kicker'));
    v.bool(read.defend, v.at(p, 'defend'));
  });
  v.optional(o.kickBrace, at('kickBrace'), (k, p) => {
    const roll = v.object(k, p);
    tick(roll.kicker, v.at(p, 'kicker'));
    v.bool(roll.brace, v.at(p, 'brace'));
  });
  v.optional(o.stomp, at('stomp'), (s, p) => {
    const roll = v.object(s, p);
    tick(roll.fighter, v.at(p, 'fighter'));
    tick(roll.until, v.at(p, 'until'));
    v.bool(roll.go, v.at(p, 'go'));
  });
  v.optional(o.wheelPlan, at('wheelPlan'), (w, p) => {
    const wheel = v.object(w, p);
    v.check(wheel.side === 1 || wheel.side === -1, v.at(p, 'side'), 'a side, 1 or -1', wheel.side);
    v.number(wheel.face, v.at(p, 'face'));
    direction(wheel.direction, v.at(p, 'direction'));
    tick(wheel.until, v.at(p, 'until'));
    v.optional(wheel.releaseAt, v.at(p, 'releaseAt'), tick);
    v.optional(wheel.solo, v.at(p, 'solo'), v.bool);
  });
  plan('feintPlan', (f, at) => {
    direction(f.from, at('from'));
    direction(f.into, at('into'));
    v.int(f.at, at('at'));
  });
  plan('attackPlan', (a, at) => {
    direction(a.direction, at('direction'));
    v.int(a.holdUntil, at('holdUntil'));
    v.optional(a.releaseAt, at('releaseAt'), tick);
    v.bool(a.reFeintRolled, at('reFeintRolled'));
    v.bool(a.chainRolled, at('chainRolled'));
    v.nullable(a.chain, at('chain'), direction);
    v.bool(a.chainHeld, at('chainHeld'));
    v.int(a.holdJumpUntil, at('holdJumpUntil'));
    v.bool(a.whiff, at('whiff'));
    v.bool(a.team, at('team'));
    v.optional(a.double, at('double'), v.bool);
    v.optional(a.lowering, at('lowering'), v.bool);
    v.optional(a.wave, at('wave'), (x, p) => v.oneOf(['high', 'low'], x, p));
    v.optional(a.sweep, at('sweep'), v.bool);
    trueIfThere(a.rear, at('rear'));
    if (a.spin === undefined) v.absent(a.spinUntil, at('spinUntil'));
    else {
      v.int(a.spin, at('spin'), 1);
      v.int(a.spinUntil, at('spinUntil'));
    }
  });
  plan('throwPlan', (t, at) => {
    tick(t.thrower, at('thrower'));
    tick(t.startTick, at('startTick'));
    v.bool(t.react, at('react'));
    v.optional(t.side, at('side'), (x, p) => v.check(x === 1 || x === -1, p, 'a side, 1 or -1', x));
    v.optional(t.wheel, at('wheel'), (x, p) => v.check(x === 1 || x === -1, p, 'a side, 1 or -1', x));
  });
  v.number(o.aimError, at('aimError'));
  plan('jumpRun', (r, at) => {
    tick(r.link, at('link'));
    v.oneOf(JUMP_STAGES, r.stage, at('stage'));
    v.int(r.deadline, at('deadline'));
    v.int(r.flew, at('flew'));
    v.bool(r.escape, at('escape'));
  });
  v.arrayOf(o.failedJumps, at('failedJumps'), (f, p) => {
    const failed = v.object(f, p);
    tick(failed.link, v.at(p, 'link'));
    tick(failed.at, v.at(p, 'at'));
  });
  plan('landing', (l, at) => {
    tick(l.fighter, at('fighter'));
    tick(l.airStart, at('airStart'));
    v.bool(l.go, at('go'));
  });
  plan('route', (r, at) => {
    v.int(r.from, at('from'));
    v.int(r.to, at('to'));
    tick(r.at, at('at'));
    v.nullable(r.links, at('links'), (l, p) => v.arrayOf(l, p, tick));
  });
  const tactic = v.object(o.tactic, at('tactic'));
  v.oneOf(AI_MODES, tactic.mode, at('tactic.mode'));
  v.int(tactic.until, at('tactic.until'));
  trueIfThere(tactic.kite, at('tactic.kite'));
  const st = v.object(o.strafe, at('strafe'));
  v.oneOf([1, -1], st.sign, at('strafe.sign'));
  v.int(st.until, at('strafe.until'));
  v.bool(st.flank, at('strafe.flank'));
  v.number(st.spacing, at('strafe.spacing'));
  v.bool(st.still, at('strafe.still'));
  v.int(st.pause, at('strafe.pause'));
  v.bool(st.hop, at('strafe.hop'));
  v.nullable(st.view, at('strafe.view'), v.bool);
  plan('opening', (op, at) => {
    tick(op.fighter, at('fighter'));
    v.int(op.seen, at('seen'));
    v.bool(op.go, at('go'));
    v.bool(op.fits, at('fits'));
  });
  plan('focus', (f, at) => {
    tick(f.fighter, at('fighter'));
    v.int(f.until, at('until'));
    v.bool(f.spread, at('spread'));
    trueIfThere(f.gang, at('gang'));
  });
  v.nullable(o.turn, at('turn'), v.bool);
  v.int(o.lineHold, at('lineHold'));
  plan('beat', (b, at) => {
    v.bool(b.timed, at('timed'));
    v.number(b.need, at('need'));
    v.number(b.done, at('done'));
    v.bool(b.double, at('double'));
    v.bool(b.wild, at('wild'));
  });
  plan('jitter', (j, at) => {
    tick(j.from, at('from'));
    v.int(j.until, at('until'));
    v.int(j.at, at('at'));
  });
  v.int(o.shaken, at('shaken'));
}
export const isAiMemory = (x: unknown): boolean => v.passes(() => aiMemory(x, 'memory'));

/**
 * A Pool AI's memory (a Battle's Fighter Pool slot, `src/controllers/poolAi.ts`) while its slot is bound: the binding its AI plays for and
 * that AI's memory, and the AI difficulty, Style and Quirks it plays (its Troop's; the Style is '' for the Battle's own; `quirks` absent for
 * none). Null while its slot is unbound.
 */
export function poolAiMemory(x: unknown, path: string): void {
  const o = v.object(x, path);
  v.onlyKeys(o, path, ['bound', 'difficulty', 'style', 'memory', 'quirks']);
  v.check(Object.keys(o).length === (o.quirks === undefined ? 4 : 5), path, 'a binding, a difficulty, a Style, a memory and optional Quirks', o);
  v.optional(o.quirks, v.at(path, 'quirks'), quirkList);
  soldierBinding(o.bound, v.at(path, 'bound'));
  v.text(o.difficulty, v.at(path, 'difficulty'), 1, 32);
  v.text(o.style, v.at(path, 'style'), 0, 32);
  aiMemory(o.memory, v.at(path, 'memory'));
}
export const isPoolAiMemory = (x: unknown): boolean => v.passes(() => poolAiMemory(x, 'memory'));

/**
 * The Companion AI's memory (a Run's Companion slot, `createCompanionAi`, docs/plans/prisoner.md) while a Companion holds its slot: the Floor
 * Troop its Ally AI plays and that AI's memory. Null with no Companion. (Whether the Troop is the Run's Companion's is the session's check.)
 */
export function companionAiMemory(x: unknown, path: string): void {
  const o = v.object(x, path);
  v.onlyKeys(o, path, ['troop', 'memory']);
  v.check(Object.keys(o).length === 2, path, 'a Troop and a memory', o);
  v.int(o.troop, v.at(path, 'troop'), 0, 4096);
  aiMemory(o.memory, v.at(path, 'memory'));
}
export const isCompanionAiMemory = (x: unknown): boolean => v.passes(() => companionAiMemory(x, 'memory'));

/** One entry of a resync's `ai`: null, an AI's memory, a Pool AI's (which has a `bound`: an AI's memory with one is either) or a Companion AI's (a `troop`). */
function aiMemoryOrNull(x: unknown, path: string): void {
  if (x === null) return;
  if (isObject(x) && x.bound !== undefined && !v.passes(() => aiMemory(x, path))) poolAiMemory(x, path);
  else if (isObject(x) && x.troop !== undefined && !v.passes(() => aiMemory(x, path))) companionAiMemory(x, path);
  else aiMemory(x, path);
}
