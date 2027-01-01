/**
 * The Rollback session: wraps a whole Match for Player vs Player (ADR 0001),
 * for two to four Players: the host and up to three guests.
 *
 * - The peers form a star: each guest talks only to the host, over its Room
 *   link, and the host relays every guest's Intents to the other guests
 *   (ADR 0010). A guest's Intents reach another guest a hop later than the
 *   host's do; Rollback absorbs that like any other latency.
 * - Local Intents apply immediately, or `inputDelay` Ticks later (ADR 0025: an online
 *   Battle's, so the others' arrive before the Tick they are for and nothing is
 *   re-simulated); with `maxInputDelay`, the delay follows the round trip (ADR 0030:
 *   online, from none up to DUEL_MAX_INPUT_DELAY in a Duel, from BATTLE_INPUT_DELAY up to
 *   BATTLE_MAX_INPUT_DELAY in a Battle or a Run). Every other Player's Intents are predicted
 *   (repeat their last known one) and corrected by Rollback: when a real Intent
 *   differs from the prediction, the session restores the snapshot before that
 *   Tick and re-simulates forward.
 * - It never runs more than ROLLBACK_WINDOW Ticks past the last confirmed Tick
 *   (every Player's Intents known); it stalls instead, so a Rollback never
 *   rewinds more than ROLLBACK_WINDOW Ticks.
 * - The host sends every guest the hash of every CHECKSUM_INTERVAL-th confirmed
 *   Tick. On a mismatch the guest asks for the host's state, which wins, and resyncs.
 * - Peers compare Tuning Data hashes at connect and refuse a mismatch.
 * - Time sync: each guest estimates how many Ticks it runs ahead of the host
 *   (from the Intents messages alone: latency cancels out), and the host how far
 *   it runs ahead of each guest; whoever is ahead waits a Tick now and then until
 *   they are level. Without it, a hiccup on one peer (a dropped frame, a GC pause)
 *   leaves another pinned at the edge of the Rollback window for good, stalling
 *   on every bit of network jitter.
 * - A guest who leaves (its link closes, it goes silent for `timeoutTicks`, or
 *   it refuses the host) does not end the Match: from the Tick after the last of
 *   its Intents the host holds, an AI Controller drives its Fighter, on every
 *   peer. The host decides that Tick and tells the guests. The host leaving ends
 *   the Match for everyone.
 *
 * The host chooses the Match options and the Lineup: who fights, on which
 * team, with the host as Player 0 and the guests as Players 1 to 3 (by default
 * one Fighter each, host first), and any AI Fighters with their difficulty and
 * Weapon. Each guest picks its own Weapon and its hello carries the pick; once
 * the host has every guest's, it sends each of them the Match options, the
 * Lineup, all the picks and which Player they are, and every peer builds the
 * same Match from them. A Weapon, difficulty or Lineup a peer cannot field is
 * refused like a Tuning Data mismatch.
 *
 * AI Fighters run on every peer: their Controllers are deterministic, so each
 * peer computes the same AI Intents and none cross the wire. Their memory is
 * snapshotted with every simulated Tick so a Rollback restores it, and it
 * travels with the host's state on a resync.
 *
 * A Battle (docs/plans/big-battle.md, Stage 6) is the same session over a bigger
 * Match: its Lineup names only the Players (slots 0 to 3 of the Fighter Pool), and
 * every other Pool slot has a Pool AI, whose memory (null while its slot is unbound)
 * is snapshotted and resynced like any AI's. The Crowd is part of the state, so the
 * checksums and a resync cover it. A Player who leaves is taken over by the AI as in
 * a Duel, and their Fighter then fights as an ally with no Bubble (`takeOverFighter`).
 *
 * It talks only through Transports, and only Intents (plus checksums, the
 * Players who left, what each does on its inventory screen and the rare
 * resync) cross them. Drive it with
 * `tick(localIntent)` once per Tick.
 */
import { arenaTuning, floorOf, warbandPools, warbandsFit } from '../sim/delver';
import { battlefieldOf, companionSlot, createMatch, fuseOf, hashValue, IDLE_INTENT, restore, snapshot, squadsPerTeam, stepMatch, takeOverFighter, TICK_RATE, waveLineCount, type Battlefield, type CrowdState } from '../sim';
import type { Intent, MatchFormat, MatchOptions, MatchState, Snapshot } from '../sim';
import { DEFAULT_STYLE, defaultWeaponName, startingTickets, tuningDataHash, weaponMotion, type BattleTuning, type TuningData } from '../tuning';
import {
  checkLineup,
  createAiController,
  createAllyAi,
  createPoolAi,
  createRemoteController,
  lineupAis,
  prepareAi,
  lineupMatch,
  lineupPlayers,
  ONE_VS_ONE,
  type Controller,
  type Lineup,
  type PeerIntentSource,
} from '../controllers';
import { isCompanionAiMemory, isPoolAiMemory, negativeZeros, parseNetMessage, restoreNegativeZeros, PROTOCOL_VERSION, type Activity, type DroppedPlayer, type IntentStream, type NetMessage, type PlayerActivity, type RefuseReason } from './messages';
import type { Transport } from './transport';

const TICK_MS = 1000 / TICK_RATE;

/** The furthest the session runs ahead of the last confirmed Tick (and so the deepest Rollback). A constant, not Tuning Data. */
export const ROLLBACK_WINDOW = 15;
/** The host sends a state checksum for every confirmed Tick that is a multiple of this. */
export const CHECKSUM_INTERVAL = 30;
/**
 * Ticks without any message from a peer before it counts as gone (60 s): long enough to ride out a background tab,
 * whose page stops ticking. The others stall meanwhile, at the edge of the Rollback window. A peer whose link
 * closes is dropped at once, and the Lobby's own timeout closes a silent link sooner.
 */
export const DEFAULT_TIMEOUT_TICKS = 60 * 60;
/**
 * The same, for a peer whose first Intents have not arrived yet: it may still be building the Match (a Battle's
 * battlefield and its soldiers' impostors take seconds, during which its page neither ticks nor sends). A peer that
 * is really gone is caught sooner by its link closing (the Lobby's own timeout).
 */
export const DEFAULT_CONNECT_TIMEOUT_TICKS = 60 * 60;
/** The AI difficulty that takes over the Fighter of a Player who left (the first difficulty if Tuning Data has none of that name). */
export const TAKEOVER_DIFFICULTY = 'Normal';
/**
 * The AI Controller that takes over Fighter `fighter` of a Player who left, at TAKEOVER_DIFFICULTY. In a Run it is an
 * Ally AI (it follows the party). The Simulation knows the Fighter has left (`takeOverFighter`, applied at the takeover Tick), so the Stairs
 * do not wait on its walk.
 */
export function takeoverAi(tuning: TuningData, lineup: Lineup, format: MatchFormat, fighter: number): Controller {
  const difficulties = Object.keys(tuning.ai.difficulties);
  const difficulty = difficulties.includes(TAKEOVER_DIFFICULTY) ? TAKEOVER_DIFFICULTY : difficulties[0]!;
  if (format !== 'Gauntlet') return createAiController(tuning, difficulty);
  // A Delver Run's traitor (a Team 1 Player, docs/plans/delver.md, Stage 8a): its Fighter is an ordinary promoted enemy now, a Pool AI's.
  if (lineup[fighter]?.team === 1) return createPoolAi(tuning);
  // It walks with the party's Players still playing (not with itself): the Lineup's Team 0 Player slots but its own.
  const others = lineup.flatMap((s, i) => (s.pilot.kind === 'Player' && s.team === 0 && i !== fighter ? [i] : []));
  return createAllyAi(tuning, difficulty, DEFAULT_STYLE, others);
}
/**
 * The Input Delay (in Ticks) of an online Battle (ADR 0025): a Battle's Tick is many times a Duel's (up to a whole Fighter Pool, each
 * with its AI), and a Rollback re-simulates one for every Tick an Intent arrived late. Played this many Ticks after they were made,
 * the Intents of a peer a few Ticks of latency away arrive before the Tick they are for, so there is nothing to re-simulate.
 */
export const BATTLE_INPUT_DELAY = 3;
/** The most Ticks of Input Delay a session takes: more would be felt as lag whatever the latency. */
export const MAX_INPUT_DELAY = 8;
/**
 * The most Ticks an online Duel's Input Delay adapts up to (ADR 0030): 67 ms, about what a fighting game's online play adds at most.
 * Latency beyond it is left to Rollback.
 */
export const DUEL_MAX_INPUT_DELAY = 4;
/**
 * The most Ticks an online Battle's or Run's Input Delay adapts up to, from BATTLE_INPUT_DELAY (ADR 0030): 100 ms. Their Ticks are dear, and a
 * Rollback deep enough re-simulates more than a frame holds (ADR 0025), so a bad link is worth more delay there than in a Duel.
 */
export const BATTLE_MAX_INPUT_DELAY = 6;
/** Adaptive Input Delay: round trips (pongs, about one a second) the target must stay below the delay before it is lowered a Tick. */
const DELAY_LOWER_AFTER = 3;
/** Adaptive Input Delay: a Tick of delay is only added past this fraction of a Tick of one-way latency (plus jitter), so a LAN plays with none. */
const DELAY_DEAD_ZONE = 0.25;
/** Fields of an Intent that are presses (true only on the Tick a button goes down) or one-off orders: never duplicated, never dropped. */
const PRESS_FIELDS = ['jump', 'backflip', 'cartwheel', 'kick', 'throw', 'sheathe', 'wield', 'wieldFor', 'place', 'combine', 'use', 'buy', 'buyFor', 'troop', 'soldier'] as const;
/** Fields of an Intent that are held buttons: an Intent may be dropped only while they stay as they were. */
const HELD_FIELDS = ['attack', 'block', 'jumpHeld', 'crouch', 'special', 'throwHeld', 'roll', 'back'] as const;

/**
 * The Input Delay (Ticks) that a round trip of `rttMs` with `jitterMs` of jitter calls for: enough for an Intent to arrive before the
 * Tick it plays on (ADR 0030), less a dead zone so a LAN plays with none.
 */
export function targetInputDelay(rttMs: number, jitterMs: number): number {
  return Math.max(0, Math.ceil((rttMs / 2 + jitterMs) / TICK_MS - DELAY_DEAD_ZONE));
}

/** `intent` held on with its presses let go: what fills the Tick an Input Delay grows by. */
function heldOn(intent: Intent): Intent {
  const held: Record<string, unknown> = { ...intent };
  for (const f of PRESS_FIELDS) delete held[f];
  return { ...held, kick: false, throw: false, sheathe: false } as unknown as Intent;
}

/** Can `intent` be left out (the Tick an Input Delay shrinks by) without losing a press or a change of button after `prev`? */
function droppable(intent: Intent, prev: Intent | undefined): boolean {
  if (!prev) return false;
  const i = intent as unknown as Record<string, unknown>;
  const p = prev as unknown as Record<string, unknown>;
  return PRESS_FIELDS.every((f) => !i[f] && i[f] !== 0) && HELD_FIELDS.every((f) => !!i[f] === !!p[f]);
}
/** Time sync: the lead (in Ticks) is averaged over this many Intents messages. */
const LEAD_SAMPLES = 32;
/** Time sync: wait a Tick when the averaged lead over a peer is at least this many Ticks... */
const LEAD_TO_WAIT = 1;
/** ...but at most once per this many Ticks, so a correction is spread out and barely visible. */
const WAIT_SPACING = 6;
/** While connecting, hello is (re)sent every this many Ticks until the peer's Intents arrive. */
const HELLO_INTERVAL = 10;
/** Intents and hashes older than this many Ticks behind the confirmed Tick are dropped. */
const HISTORY_TICKS = 600;

export type SessionRole = 'host' | 'guest';
export type SessionStatus = 'Connecting' | 'Running' | 'Refused' | 'Disconnected';

export type SessionEvent =
  | { readonly type: 'Connected' }
  | { readonly type: 'Refused'; readonly reason: RefuseReason; readonly localHash: string; readonly remoteHash: string }
  /** The Match is over for this peer: its link closed, went silent, or (guest) the host dropped it. */
  | { readonly type: 'Disconnected'; readonly reason: 'Closed' | 'Timeout' | 'Dropped' }
  /** Another Player left: the AI drives their Fighter from `tick` on. */
  | { readonly type: 'PlayerLeft'; readonly player: number; readonly tick: number }
  /** Guest only: its state at `tick` hashes differently from the host's. A resync follows. */
  | { readonly type: 'Desync'; readonly tick: number; readonly localHash: string; readonly hostHash: string }
  /** Guest only: replaced its state with the host's state at `tick` and re-simulated forward. */
  | { readonly type: 'Resynced'; readonly tick: number };

export interface TickResult {
  /** The Match advanced by one Tick. */
  readonly advanced: boolean;
  /** Running, but waiting for another Player's Intents: the window is full. */
  readonly stalled: boolean;
  /** Running, but holding back a Tick for time sync: this peer runs ahead of another. */
  readonly waited: boolean;
  /** Ticks re-simulated by a Rollback this call (0 if none). Never more than ROLLBACK_WINDOW. */
  readonly rolledBack: number;
}

export interface SessionStats {
  readonly rollbacks: number;
  readonly maxRollback: number;
  readonly stalls: number;
  /** Ticks held back by time sync. */
  readonly waits: number;
  readonly resyncs: number;
}

export interface RollbackSessionOptions {
  readonly role: SessionRole;
  /** A guest's link to the host; or a host's link to its one guest (the same as `guests: [transport]`). */
  readonly transport?: Transport;
  /** Host only: one link per guest, index p - 1 for Player p; null for a guest already gone (the AI drives its Fighter from the start). */
  readonly guests?: readonly (Transport | null)[];
  readonly tuning: TuningData;
  /** Host only: the Match to play (its `weapons` and `teams` come from the Lineup and the Players' picks). The guests receive it at connect. */
  readonly match?: MatchOptions;
  /** Host only: who fights (default ONE_VS_ONE). Its Players must be the host and one per guest. The guests receive it at connect. */
  readonly lineup?: Lineup;
  /** This peer's Weapon (a Tuning Data Weapon name). Default: the default Weapon. */
  readonly weapon?: string;
  /** Default DEFAULT_TIMEOUT_TICKS. */
  readonly timeoutTicks?: number;
  /** Silence allowed before a peer's first Intents arrive. Default DEFAULT_CONNECT_TIMEOUT_TICKS (never less than `timeoutTicks`). */
  readonly connectTimeoutTicks?: number;
  /** The Tick function. Defaults to `stepMatch`; tests swap it to inject divergence. */
  readonly step?: typeof stepMatch;
  /** How long (ms) a message waits on this peer's main thread before it is handled (`mainThreadLag.estimate` in the browser). Default 0. */
  readonly lag?: () => number;
  /**
   * Input Delay: this peer's Intent, given on the call that simulates Tick t, is played on Tick t + `inputDelay` (by every peer: it is
   * sent at once, so it has that many Ticks to arrive before anyone needs it, and what arrives in time is never rolled back). The first
   * `inputDelay` Ticks play idle. Each peer's own business: peers need not agree on it. Default 0; at most MAX_INPUT_DELAY.
   * With `maxInputDelay` above it, it is where the delay starts and the least it adapts down to.
   */
  readonly inputDelay?: number;
  /**
   * Adaptive Input Delay (ADR 0030): above `inputDelay`, the delay follows the measured round trip and its jitter (`targetInputDelay`),
   * between the two, a Tick at a time: up at once, down only once the link has stayed better for a few seconds. Default `inputDelay`
   * (fixed). At most MAX_INPUT_DELAY.
   */
  readonly maxInputDelay?: number;
}

/** A smoothed round trip (ms) split into its parts: `network` (the wire) and `cpu` (waiting on both peers' busy main threads). */
export interface Ping {
  readonly total: number;
  readonly network: number;
  readonly cpu: number;
  /** This peer's Input Delay (Ticks) right now: it adapts to the round trip in an online Duel (ADR 0030). */
  readonly inputDelay: number;
}

export interface RollbackSession {
  readonly role: SessionRole;
  /** This peer's Player number (0 for the host); -1 until a guest has it from the host. */
  readonly localPlayer: number;
  /** The Fighter this peer controls (its Player's slot in the Lineup); -1 until the Match is built. */
  readonly localFighter: number;
  /** Who fights; null until the guest has it from the host. */
  readonly lineup: Lineup | null;
  /** The Remote Controller driving the other Players' Fighters: their Intents for the Tick being simulated, real or predicted. */
  readonly remote: Controller;
  readonly status: SessionStatus;
  /** The current (possibly predicted) Match state; null until Running. Render this. */
  readonly state: MatchState | null;
  /** The Tick of `state` (0 until Running). */
  readonly currentTick: number;
  /** The last Tick for which every Player's real Intents are known. */
  readonly confirmedTick: number;
  readonly stats: SessionStats;
  /** Round-trip time (smoothed), split into network and CPU: a guest's to the host; the host's to its slowest guest. Null until the first answer. Cosmetic: never feeds the Simulation. */
  readonly ping: Ping | null;
  /** This peer's Input Delay (Ticks) right now (`RollbackSessionOptions.inputDelay`, adapting up to `maxInputDelay`). */
  readonly inputDelay: number;
  /** Advance one Tick with this peer's local Intent (ignored while stalled or not Running). */
  tick(localIntent: Intent): TickResult;
  /** What this peer's Player does on its inventory screen now (null: it is closed), sent with every Intents message. Cosmetic: never feeds the Simulation. */
  setActivity(activity: Activity | null): void;
  /** What the Player driving `fighter` was last said to do on its inventory screen; null when it is closed, or no Player drives that Fighter. */
  activityOf(fighter: number): Activity | null;
  /** The state hash this peer recorded for a confirmed checksum Tick (a multiple of CHECKSUM_INTERVAL), if any. */
  checksumAt(tick: number): string | undefined;
  onEvent(listener: (event: SessionEvent) => void): void;
  /** Close every link (the peers see a disconnect). */
  close(): void;
}

const NOTHING: TickResult = { advanced: false, stalled: false, waited: false, rolledBack: 0 };

/**
 * Whether a resynced Crowd's Objectives, Tickets and Squad Orders fit Tuning Data: one Objective state for each Objective of the map, a Team
 * holding at most its starting Tickets, every Squad's destination one of the map's Objectives or the two Bases, and every Soldier and anchor
 * on one of the map's Walk Surfaces (docs/plans/battle-objectives.md, Stage 4a; -1 on the open field, `walk` 0).
 */
function battleStateFits(crowd: CrowdState, battle: BattleTuning, field: Battlefield | null): boolean {
  // The map's own Objectives: a hand-built map has its own number of them, not the open field's.
  const objectives = field?.objectives.length ?? battle.objectives.openField.length;
  const walk = field?.heights.walk?.walk.length ?? 0;
  const onMap = (s: number) => (walk === 0 ? s === -1 : s >= 0 && s < walk);
  return (
    crowd.surface.every(onMap) &&
    crowd.squads.surface.every(onMap) &&
    crowd.objectives.owner.length === objectives &&
    crowd.tickets.every((t) => t <= startingTickets(battle)) &&
    // Never the other Team's Base: it would respawn there.
    crowd.squads.target.every((t, q) => t < objectives + (crowd.squads.team[q] === 0 ? 1 : 2) && t !== objectives + (1 - crowd.squads.team[q]!))
  );
}

/** Field-agnostic, so new Intent fields are compared too. */
function sameIntent(a: Intent, b: Intent): boolean {
  return a === b || hashValue(a) === hashValue(b);
}

/**
 * The Intent as the peers will read it off the wire. JSON has no negative zero, and the Simulation keeps some of what an Intent says (a
 * facing, bit-exact in the checksum), so a `-0` a Controller sent (a stick at rest, an AI's `atan2`) must play as `0` on this peer too.
 */
function wireIntent(intent: Intent): Intent {
  return JSON.parse(JSON.stringify(intent)) as Intent;
}

/** Drop every entry of a per-Tick map whose Tick matches. */
function pruneTicks(map: Map<number, unknown>, drop: (tick: number) => boolean): void {
  for (const t of map.keys()) if (drop(t)) map.delete(t);
}

export function createRollbackSession(options: RollbackSessionOptions): RollbackSession {
  return new Session(options);
}

/** One peer this one talks to: each guest, on the host; the host, on a guest. */
interface Link {
  readonly transport: Transport;
  /** The Player at the other end: the guest's number on the host, 0 (the host) on a guest. */
  readonly peer: number;
  /** acks[p]: the last Tick up to which the peer holds all of Player p's Intents. */
  readonly acks: number[];
  silentTicks: number;
  /** Time sync: recent estimates of how many Ticks this peer runs ahead of that one. */
  readonly leads: number[];
  ping: number | null;
  /** The smoothed difference between each round trip and `ping` before it: the link's jitter (ms). */
  jitter: number;
  /** The smoothed part of `ping` spent waiting on the two main threads. */
  cpu: number;
  /** The peer's Intents have arrived: it is Running, so hello need not be resent. */
  heardIntents: boolean;
  /** Host: the guest's Weapon pick, once its hello has arrived. */
  weapon: string | null;
  /** Host: why it was refused (its every hello is answered with the refusal again), or null. */
  refused: RefuseReason | null;
  /** Closed, silent, or refused: nothing more is sent to it or taken from it. */
  gone: boolean;
}

class Session implements RollbackSession, PeerIntentSource {
  readonly role: SessionRole;
  localPlayer: number;
  localFighter = -1;
  readonly remote: Controller = createRemoteController(this);
  status: SessionStatus = 'Connecting';
  state: MatchState | null = null;
  stats = { rollbacks: 0, maxRollback: 0, stalls: 0, waits: 0, resyncs: 0 };

  private readonly links: Link[];
  private readonly tuning: TuningData;
  private readonly tuningHash: string;
  private readonly matchOptions: MatchOptions | undefined;
  /** Host: from the options; guest: from the host's hello. */
  lineup: Lineup | null;
  /** How many Players the Match fields (0 until a guest has the Lineup). */
  private players = 0;
  /** Each Player's Fighter, and each Fighter's Player (-1 for an AI of the Lineup). */
  private fighterOf: number[] = [];
  private playerOf: number[] = [];
  /** The Match's Format (from the Lineup's setting up): a Run's takeover is an Ally AI, a Battle's Pool slots have Pool AIs. */
  private format: MatchFormat = 'Duels';
  /** A Delver Run's party size: the Lineup's Team 0 (the Pool slots past it are Pool AIs'). */
  private partySize = 0;
  /** An AI Controller per AI Fighter, the Lineup's (in a Battle, a Pool AI per Pool slot) and those driving a Player who left (null for the Players' Fighters). */
  private ais: (Controller | null)[] = [];
  /** Per Player: the Tick from which the AI drives their Fighter, because they left (null while they play). */
  private readonly takeover: (number | null)[] = [];
  /** Per Fighter taken over: its AI Controller's fresh memory, loaded on the takeover Tick (so every peer starts it alike). */
  private readonly takeoverMemory: unknown[] = [];
  /** Per Player: what they do on their inventory screen (`setActivity`; the others' as last heard), or null. */
  private readonly activities: (Activity | null)[] = [];
  /** Host: the Players who left, sent to every guest. */
  private readonly dropped: DroppedPlayer[] = [];
  /** Each AI Controller's memory after each simulated Tick, from the confirmed Tick on (null where no AI drives the Fighter yet). */
  private readonly aiMemory = new Map<number, unknown[]>();
  /** This peer's Weapon pick. */
  private readonly weapon: string;
  /** Host: every Player's Weapon pick, once the Match is built. */
  private picks: readonly string[] = [];
  private readonly timeoutTicks: number;
  private readonly connectTimeoutTicks: number;
  private readonly stepFn: typeof stepMatch;
  private readonly lag: () => number;
  /** Ticks between this peer making an Intent and the Tick that plays it (`RollbackSessionOptions.inputDelay`); adapts up to `maxInputDelay`. */
  inputDelay: number;
  private readonly minInputDelay: number;
  private readonly maxInputDelay: number;
  /** The Input Delay the round trip calls for (ADR 0030); the delay steps toward it a Tick at a time, as Intents allow. */
  private targetDelay: number;
  /** Round trips in a row that called for less delay than this peer plays with. */
  private lowerVotes = 0;
  private readonly listeners: ((e: SessionEvent) => void)[] = [];
  private inbox: { link: Link; message: NetMessage }[] = [];
  /** Links that closed since the last Tick. */
  private closedLinks: Link[] = [];
  private lastPingAt = 0;

  /** Snapshots from the confirmed Tick up to the current Tick. */
  private readonly states = new Map<number, Snapshot<MatchState>>();
  /** Per Player: their Intents (this peer's own, as it made them; the others' real ones as they arrive). */
  private readonly intents: Map<number, Intent>[] = [];
  /** Per other Player: the Intent each simulated Tick actually used (real or predicted). */
  private readonly used: Map<number, Intent>[] = [];
  /** Per other Player: the last Tick up to which all their real Intents are held. */
  private readonly confirmed: number[] = [];
  /** Earliest Tick simulated with a wrong prediction (or before a takeover), pending Rollback. */
  private rollbackFrom: number | null = null;
  /** Ticks re-simulated ahead of this Tick's own Rollback, to answer a resync request (see `sendResync`). */
  private rolledEarly = 0;
  /** The Tick being simulated right now, if any (what the Remote Controller is asked about). */
  private simulating: number | null = null;
  private readonly hashes = new Map<number, string>();
  private readonly hostChecksums = new Map<number, string>();
  private lastHashed = 0;
  /** Guest: checksums at or before this Tick predate the last resync. */
  private resyncedAt = -1;
  private awaitingResync = false;
  private helloCountdown = 0;
  private ticksSinceWait = 0;

  constructor(o: RollbackSessionOptions) {
    this.role = o.role;
    this.tuning = o.tuning;
    this.tuningHash = tuningDataHash(o.tuning);
    this.timeoutTicks = o.timeoutTicks ?? DEFAULT_TIMEOUT_TICKS;
    this.connectTimeoutTicks = Math.max(this.timeoutTicks, o.connectTimeoutTicks ?? DEFAULT_CONNECT_TIMEOUT_TICKS);
    this.stepFn = o.step ?? stepMatch;
    this.lag = o.lag ?? (() => 0);
    this.inputDelay = Math.min(MAX_INPUT_DELAY, Math.max(0, Math.floor(o.inputDelay ?? 0)));
    this.minInputDelay = this.inputDelay;
    this.maxInputDelay = Math.min(MAX_INPUT_DELAY, Math.max(this.inputDelay, Math.floor(o.maxInputDelay ?? this.inputDelay)));
    this.targetDelay = this.inputDelay;
    this.weapon = o.weapon ?? defaultWeaponName(o.tuning);
    if (!o.tuning.weapons[this.weapon]) throw new Error(`Unknown Weapon "${this.weapon}"`);
    if (o.role === 'host') {
      if (!o.match) throw new Error('The host must choose the Match options');
      this.matchOptions = o.match;
      this.lineup = o.lineup ?? ONE_VS_ONE;
      const guests = o.guests ?? (o.transport ? [o.transport] : []);
      const format = o.match.format ?? 'Duels';
      checkLineup(o.tuning, this.lineup, guests.length + 1, format);
      this.localPlayer = 0;
      this.setLineup(this.lineup, format, o.match);
      this.links = guests.map((t, i) => this.link(t, i + 1));
      // Dropped on the first Tick, so whoever listens hears of it.
      guests.forEach((t, i) => {
        if (!t) this.closedLinks.push(this.links[i]!);
      });
    } else {
      if (!o.transport) throw new Error('A guest needs its link to the host');
      this.matchOptions = undefined;
      this.lineup = null;
      this.localPlayer = -1;
      this.links = [this.link(o.transport, 0)];
    }
    this.sendHellos();
    this.maybeStart();
  }

  /** A Link over `transport` (or a gone one, for a guest that left before the Match). */
  private link(transport: Transport | null, peer: number): Link {
    const link: Link = {
      transport: transport ?? { send() {}, onMessage() {}, onClose() {}, close() {} },
      peer,
      acks: [0, 0, 0, 0],
      silentTicks: 0,
      leads: [],
      ping: null,
      jitter: 0,
      cpu: 0,
      heardIntents: false,
      weapon: null,
      refused: null,
      gone: false,
    };
    if (!transport) return link;
    transport.onMessage((m) => {
      const message = parseNetMessage(m);
      // A refused guest's hello is still answered (with the refusal again); nothing else from a gone peer counts.
      if (!message || (link.gone && !(link.refused && message.type === 'hello'))) return;
      // Answered at once, not at the next Tick, so the Tick rate does not inflate the measurement.
      if (message.type === 'ping') transport.send({ type: 'pong', sent: message.sent, lag: this.lag() });
      else if (message.type === 'pong') {
        const rtt = Math.max(0, performance.now() - message.sent);
        // The ping waited on the peer's main thread, the pong on this one's: the rest of the round trip was the network.
        const cpu = Math.min(rtt, this.lag() + (message.lag ?? 0));
        link.cpu = link.ping === null ? cpu : link.cpu * 0.7 + cpu * 0.3;
        link.jitter = link.ping === null ? 0 : link.jitter * 0.7 + Math.abs(rtt - link.ping) * 0.3;
        link.ping = link.ping === null ? rtt : link.ping * 0.7 + rtt * 0.3;
        this.retargetDelay();
      } else this.inbox.push({ link, message });
    });
    transport.onClose(() => {
      if (this.role === 'guest') this.disconnect('Closed');
      else this.closedLinks.push(link);
    });
    return link;
  }

  get currentTick(): number {
    return this.state?.tick ?? 0;
  }

  get confirmedTick(): number {
    return Math.min(this.currentTick, this.othersConfirmed());
  }

  get ping(): Ping | null {
    let worst: Link | null = null;
    for (const l of this.live()) if (l.ping !== null && (worst === null || l.ping > worst.ping!)) worst = l;
    if (!worst) return null;
    const total = worst.ping!;
    const cpu = Math.min(total, worst.cpu);
    return { total, network: total - cpu, cpu, inputDelay: this.inputDelay };
  }

  onEvent(listener: (event: SessionEvent) => void): void {
    this.listeners.push(listener);
  }

  setActivity(activity: Activity | null): void {
    if (this.localPlayer >= 0) this.activities[this.localPlayer] = activity;
  }

  activityOf(fighter: number): Activity | null {
    const p = this.playerOf[fighter] ?? -1;
    return p < 0 || this.takeover[p] != null ? null : (this.activities[p] ?? null);
  }

  checksumAt(tick: number): string | undefined {
    return this.hashes.get(tick);
  }

  close(): void {
    for (const l of this.links) l.transport.close();
    this.disconnect('Closed');
  }

  tick(localIntent: Intent): TickResult {
    if (this.status === 'Refused' || this.status === 'Disconnected') return NOTHING;
    const inbox = this.inbox;
    this.inbox = [];
    for (const l of this.live()) if (this.status === 'Running' || this.role === 'host') l.silentTicks++;
    for (const { link, message } of inbox) {
      link.silentTicks = 0;
      if (link.refused) this.sendRefusal(link, link.refused);
      else this.handle(link, message);
    }
    for (const l of this.closedLinks.splice(0)) this.dropLink(l);
    for (const l of this.live()) {
      // Until its first Intents arrive the peer may still be building the Match: give it longer.
      if (l.silentTicks <= (l.heardIntents ? this.timeoutTicks : this.connectTimeoutTicks)) continue;
      if (this.role === 'guest') {
        this.disconnect('Timeout');
        return NOTHING;
      }
      this.dropLink(l, true);
    }
    if ((this.status as SessionStatus) === 'Disconnected') return NOTHING;
    this.maybeStart();
    const now = performance.now();
    if (this.status === 'Running' && now - this.lastPingAt >= 1000) {
      this.lastPingAt = now;
      for (const l of this.live()) l.transport.send({ type: 'ping', sent: now });
    }
    if (--this.helloCountdown <= 0) this.sendHellos();
    if (this.status !== 'Running') return NOTHING;

    const rolledBack = this.rollback() + this.rolledEarly;
    this.rolledEarly = 0;
    const next = this.currentTick + 1;
    const stalled = next - this.othersConfirmed() > ROLLBACK_WINDOW;
    const waited = !stalled && this.shouldWait();
    if (stalled) {
      this.stats.stalls++;
    } else if (waited) {
      this.stats.waits++;
    } else {
      this.storeLocal(next, localIntent);
      this.simulateNext();
    }
    this.recordConfirmed();
    for (const l of this.live()) this.sendIntents(l);
    return { advanced: !stalled && !waited, stalled, waited, rolledBack };
  }

  private live(): Link[] {
    return this.links.filter((l) => !l.gone);
  }

  // --- Players ---

  /** Learn who fights: each Player's Fighter, and fresh AI Controllers for the Lineup's AIs (in a Gauntlet, Pool AIs past the party), a random Style picked from `match`'s seed. */
  private setLineup(lineup: Lineup, format: MatchFormat, match: MatchOptions): void {
    this.lineup = lineup;
    this.format = format;
    this.partySize = lineup.filter((s) => s.team === 0).length;
    this.players = lineupPlayers(lineup);
    // One entry per Fighter: in a Battle the whole Pool, past the Lineup's Players.
    this.ais = lineupAis(this.tuning, lineup, format, match);
    this.playerOf = this.ais.map((_, i) => {
      const pilot = lineup[i]?.pilot;
      return pilot?.kind === 'Player' ? pilot.player : -1;
    });
    this.fighterOf = Array.from({ length: this.players }, (_, p) => this.playerOf.indexOf(p));
    this.localFighter = this.fighterOf[this.localPlayer] ?? -1;
    for (let p = 0; p < this.players; p++) {
      this.intents[p] = new Map();
      this.used[p] = new Map();
      this.confirmed[p] = 0;
      this.takeover[p] = null;
    }
  }

  /** The last Tick up to which Player p's Intents are settled: all real ones held, or Infinity once the AI has taken over after them. */
  private heldUpTo(p: number): number {
    const from = this.takeover[p];
    return from != null && this.confirmed[p]! >= from - 1 ? Infinity : this.confirmed[p]!;
  }

  /** The last Tick up to which every other Player's Intents are settled (Infinity with nobody else left). */
  private othersConfirmed(): number {
    let min = Infinity;
    for (let p = 0; p < this.players; p++) if (p !== this.localPlayer) min = Math.min(min, this.heldUpTo(p));
    return min;
  }

  /** Does an AI drive Fighter i on Tick t (one of the Lineup's AIs, or a Player's taken over)? */
  private aiDrives(i: number, t: number): boolean {
    const p = this.playerOf[i]!;
    if (p < 0) return true;
    const from = this.takeover[p];
    return from != null && t >= from;
  }

  /** Host: stop talking to a guest, and hand its Fighter to the AI after the last of its Intents held here. */
  private dropLink(link: Link, timedOut = false): void {
    if (link.gone) return;
    link.gone = true;
    if (timedOut) link.transport.close();
    this.drop(link.peer, this.status === 'Running' ? this.confirmed[link.peer]! + 1 : 1);
  }

  /** Player p left: the AI drives their Fighter from Tick `from` on (`takeoverAi`: in a Run, an Ally AI on their Team 0 slot for the rest of it, the Fighter marked away in the Run from `from`; `config.humans` stays). */
  private drop(p: number, from: number): void {
    if (p === this.localPlayer) return this.disconnect('Dropped');
    if (p < 0 || p >= this.players || this.takeover[p] != null) return;
    // The host never drops a Player before Ticks every peer has confirmed (it holds their Intents beyond those).
    if (this.state && from <= this.confirmedTick) return;
    this.takeover[p] = from;
    const fighter = this.fighterOf[p]!;
    const ai = takeoverAi(this.tuning, this.lineup!, this.format, fighter);
    this.ais[fighter] = ai;
    this.takeoverMemory[fighter] = ai.save?.() ?? null;
    if (this.state && from <= this.currentTick) this.rollbackFrom = Math.min(this.rollbackFrom ?? from, from);
    if (this.role === 'host') this.dropped.push({ player: p, tick: from });
    this.emit({ type: 'PlayerLeft', player: p, tick: from });
  }

  /** Host: build the Match once every guest has sent its pick (or left). */
  private maybeStart(): void {
    if (this.role !== 'host' || this.status !== 'Connecting' || this.links.some((l) => !l.gone && l.weapon === null)) return;
    const picks = [this.weapon, ...this.links.map((l) => l.weapon ?? defaultWeaponName(this.tuning))];
    this.picks = picks;
    this.build(createMatch(this.tuning, lineupMatch(this.tuning, this.lineup!, picks, this.matchOptions!)));
    this.sendHellos();
  }

  private build(state: MatchState): void {
    this.state = state;
    // Now, while the Match starts, not mid-fight the first time an AI (or an AI Takeover) needs a path: a stalled frame there holds up
    // this peer's Ticks and its replies to the others.
    prepareAi(this.tuning, state.duel);
    // The Ticks before this peer's first delayed Intent play idle (and are sent, so its stream has no gap).
    for (let t = 1; t <= this.inputDelay; t++) this.intents[this.localPlayer]!.set(t, wireIntent(IDLE_INTENT));
    this.states.set(0, snapshot(this.state));
    this.aiMemory.set(0, this.saveAis(0));
    this.status = 'Running';
    for (const l of this.links) l.silentTicks = 0;
    this.emit({ type: 'Connected' });
  }

  // --- Adaptive Input Delay (ADR 0030) ---

  /** A round trip was measured: set the delay it calls for, from the worst live link. Up at once; down only after DELAY_LOWER_AFTER in a row. */
  private retargetDelay(): void {
    if (this.maxInputDelay === this.minInputDelay) return;
    let want = this.minInputDelay;
    for (const l of this.live()) if (l.ping !== null) want = Math.max(want, targetInputDelay(l.ping, l.jitter));
    want = Math.min(this.maxInputDelay, want);
    if (want >= this.inputDelay) {
      this.lowerVotes = 0;
      this.targetDelay = want;
    } else if (++this.lowerVotes >= DELAY_LOWER_AFTER) {
      this.lowerVotes = 0;
      this.targetDelay = want;
    }
  }

  /**
   * Store this peer's Intent for the call that simulates Tick `next`, stepping the delay a Tick toward its target. Growing, the Tick
   * skipped over is filled with the last Intent held on (presses let go); shrinking, this Intent is left out (the last one stored already
   * plays on its Tick), so only while that loses no press or button change. Peers hold the stream by Tick, so neither touches the protocol.
   */
  private storeLocal(next: number, intent: Intent): void {
    const mine = this.intents[this.localPlayer]!;
    const last = mine.get(next - 1 + this.inputDelay);
    if (this.targetDelay > this.inputDelay) {
      mine.set(next + this.inputDelay, heldOn(last ?? IDLE_INTENT));
      this.inputDelay++;
    } else if (this.targetDelay < this.inputDelay && droppable(intent, last)) {
      this.inputDelay--;
      return;
    }
    mine.set(next + this.inputDelay, wireIntent(intent));
  }

  // --- Time sync ---

  /**
   * Record how far ahead of a peer this peer runs, from an Intents message: the peer's Tick when it sent it,
   * the last of our Ticks it held then (`ack`), and our Tick now. Each side's raw advantage includes the
   * one-way latency; half their difference is the true lead, with the latency cancelled.
   */
  private sampleLead(link: Link, peerTick: number, ack: number): void {
    const localAdvantage = this.currentTick - peerTick;
    const peerAdvantage = peerTick - ack;
    link.leads.push((localAdvantage - peerAdvantage) / 2);
    if (link.leads.length > LEAD_SAMPLES) link.leads.shift();
  }

  /** Hold back this Tick to let a peer catch up? Only a peer that is ahead ever waits (the host: ahead of its slowest guest). */
  private shouldWait(): boolean {
    this.ticksSinceWait++;
    if (this.ticksSinceWait < WAIT_SPACING) return false;
    let lead = -Infinity;
    for (const l of this.live()) {
      if (l.leads.length >= LEAD_SAMPLES / 2) lead = Math.max(lead, l.leads.reduce((a, b) => a + b, 0) / l.leads.length);
    }
    if (lead < LEAD_TO_WAIT) return false;
    this.ticksSinceWait = 0;
    // Our own Tick count drops at once; a peer's view of it reaches us a round trip later. Don't count this wait twice.
    for (const l of this.live()) for (let i = 0; i < l.leads.length; i++) l.leads[i]! -= 1;
    return true;
  }

  // --- Simulation ---

  private simulateNext(): void {
    const t = this.state!.tick + 1;
    // A takeover Tick marks the Fighter away in the Run on every peer (`takeOverFighter`: idempotent, so a Rollback past it, or a resync
    // that already carries it, applies it again harmlessly), before this Tick's Intents, which the Controllers read it from.
    let prev = this.state!;
    for (let p = 0; p < this.players; p++) if (this.takeover[p] === t && this.fighterOf[p]! >= 0) prev = takeOverFighter(prev, this.fighterOf[p]!);
    const intents = this.playerOf.map((p, i) => {
      if (this.aiDrives(i, t)) {
        // A takeover starts every peer's AI from the same fresh memory, whatever it did in Ticks since re-simulated.
        if (p >= 0 && this.takeover[p] === t) this.ais[i]!.load?.(this.takeoverMemory[i]);
        return this.ais[i]!.intent(prev.duel, i);
      }
      if (p === this.localPlayer) return this.intents[p]!.get(t) ?? IDLE_INTENT;
      this.simulating = t;
      const intent = this.remote.intent(prev.duel, i);
      this.simulating = null;
      this.used[p]!.set(t, intent);
      return intent;
    });
    this.state = this.stepFn(prev, intents, this.tuning);
    this.states.set(t, snapshot(this.state));
    this.aiMemory.set(t, this.saveAis(t));
  }

  /** Each AI Controller's memory after Tick t (null where no AI drives the Fighter yet). */
  private saveAis(t: number): unknown[] {
    return this.ais.map((ai, i) => (ai && this.aiDrives(i, t) ? (ai.save?.() ?? null) : null));
  }

  private loadAis(memory: readonly unknown[]): void {
    this.ais.forEach((ai, i) => {
      // A Pool AI's null is memory too (its slot unbound): loading it drops whatever binding it played for since.
      if (ai && (memory[i] != null || this.poolSlot(i))) ai.load?.(memory[i]);
    });
  }

  /** Whether Fighter i is a slot of a Fighter Pool past the Players' (a Pool AI drives it): a Battle's, or a Delver Run's past its party (the Lineup's Team 0). */
  private poolSlot(i: number): boolean {
    if (this.format === 'Gauntlet') return i >= this.partySize;
    return this.format === 'Battle' && this.playerOf[i]! < 0;
  }

  /** The Intent of the Player driving `fighter` for the Tick being simulated (or the next one): real once it has arrived, else their last real one repeated. */
  peerIntent(fighter: number): Intent {
    const p = this.playerOf[fighter] ?? -1;
    const t = this.simulating ?? this.currentTick + 1;
    return this.intents[p]?.get(Math.min(t, this.confirmed[p]!)) ?? IDLE_INTENT;
  }

  /** Re-simulate from the earliest mispredicted Tick. Returns the number of Ticks re-simulated. */
  private rollback(): number {
    if (this.rollbackFrom === null) return 0;
    const base = this.rollbackFrom - 1;
    this.rollbackFrom = null;
    const target = this.currentTick;
    this.resimulate(base, target);
    const depth = target - base;
    this.stats.rollbacks++;
    this.stats.maxRollback = Math.max(this.stats.maxRollback, depth);
    return depth;
  }

  private resimulate(base: number, target: number): void {
    this.state = restore(this.states.get(base)!);
    this.loadAis(this.aiMemory.get(base)!);
    while (this.currentTick < target) this.simulateNext();
  }

  /** Hash newly confirmed checksum Ticks (host: send them; guest: compare), then drop snapshots older than the confirmed Tick. */
  private recordConfirmed(): void {
    const confirmed = this.confirmedTick;
    for (let k = this.lastHashed + 1; k <= confirmed; k++) {
      if (k % CHECKSUM_INTERVAL !== 0) continue;
      const hash = hashValue(restore(this.states.get(k)!));
      this.hashes.set(k, hash);
      if (this.role === 'host') for (const l of this.live()) l.transport.send({ type: 'checksum', tick: k, hash });
      else this.compareChecksum(k);
    }
    this.lastHashed = Math.max(this.lastHashed, confirmed);
    pruneTicks(this.states, (t) => t < confirmed);
    pruneTicks(this.aiMemory, (t) => t < confirmed);
    const old = confirmed - HISTORY_TICKS;
    for (const map of [...this.intents, ...this.used, this.hashes, this.hostChecksums]) pruneTicks(map, (t) => t < old);
  }

  // --- Messages ---

  private sendHellos(): void {
    this.helloCountdown = HELLO_INTERVAL;
    const hello = { type: 'hello', protocol: PROTOCOL_VERSION, tuningHash: this.tuningHash, weapon: this.weapon } as const;
    if (this.role === 'guest') {
      if (this.status === 'Connecting') this.links[0]!.transport.send(hello);
      return;
    }
    // The host's hello carries the Match only once every pick is in. Weapons and teams stay out of the
    // options: each peer adds them from the Lineup and the picks.
    const state = this.state;
    for (const l of this.live()) {
      if (l.heardIntents) continue;
      if (!state) {
        l.transport.send(hello);
        continue;
      }
      // A Run's options also say how many humans it started with (its Warbands' sizes go by that).
      const { weapons: _picks, teams: _teams, ...options } = this.matchOptions!;
      const match = state.delver ? { ...options, humans: state.config.humans } : options;
      // (A Delver traitor's slot is past the party's, so its Weapon is its pick: the Match has none for it.)
      const weapons = this.fighterOf.map((i, p) => state.config.weapons[i] ?? this.picks[p] ?? defaultWeaponName(this.tuning));
      l.transport.send({ ...hello, match, lineup: this.lineup!, weapons, player: l.peer });
    }
  }

  /** What Player p's Intents this peer holds, up to which Tick (its own: made ahead by its Input Delay). */
  private have(p: number): number {
    return p === this.localPlayer ? this.currentTick + this.inputDelay : this.confirmed[p]!;
  }

  /** The Intents of Player p from `from` up to `to` (stopping at a gap). */
  private stream(p: number, from: number, to: number): IntentStream {
    const map = this.intents[p]!;
    const intents: Intent[] = [];
    for (let t = from; t <= to && map.has(t); t++) intents.push(map.get(t)!);
    return { player: p, from, intents };
  }

  /** A guest sends its own Intents; the host its own and every other guest's, each from where that peer's ack leaves off. */
  private sendIntents(link: Link): void {
    const streams: IntentStream[] = [];
    for (let p = 0; p < this.players; p++) {
      if (p === link.peer || (this.role === 'guest' && p !== this.localPlayer)) continue;
      const s = this.stream(p, link.acks[p]! + 1, this.have(p));
      if (s.intents.length > 0) streams.push(s);
    }
    const acks = Array.from({ length: this.players }, (_, p) => this.have(p));
    const dropped = this.role === 'host' && this.dropped.length > 0 ? { dropped: this.dropped } : {};
    const activities: PlayerActivity[] = [];
    for (let p = 0; p < this.players; p++) {
      if (p === link.peer || (this.role === 'guest' && p !== this.localPlayer)) continue;
      const activity = this.activityOf(this.fighterOf[p]!);
      if (activity) activities.push({ player: p, activity });
    }
    link.transport.send({ type: 'intents', tick: this.currentTick, streams, acks, ...dropped, ...(activities.length > 0 && { activities }) });
  }

  private handle(link: Link, m: NetMessage): void {
    if (this.status === 'Refused' || this.status === 'Disconnected') return;
    switch (m.type) {
      case 'hello':
        return this.role === 'host' ? this.onGuestHello(link, m.protocol, m.tuningHash, m.weapon) : this.onHostHello(m);
      case 'refuse':
        // A guest refusing the host only loses that guest.
        if (this.role === 'host') return this.dropLink(link);
        return this.refuse(m.reason, m.tuningHash);
      case 'intents': {
        if (this.status !== 'Running') return;
        link.heardIntents = true;
        for (let p = 0; p < this.players; p++) {
          const ack = m.acks[p];
          if (ack !== undefined) link.acks[p] = Math.max(link.acks[p]!, Math.min(ack, this.have(p))); // it cannot hold Intents we have not got
        }
        // What it holds of ours runs our Input Delay ahead of the Tick we sent it on.
        this.sampleLead(link, m.tick, Math.min((m.acks[this.localPlayer] ?? 0) - this.inputDelay, this.currentTick));
        if (this.role === 'guest') for (const d of m.dropped ?? []) this.drop(d.player, d.tick);
        // The host learns only of the guest itself; a guest, of every other Player.
        for (let p = 0; p < this.players; p++) {
          if (p === this.localPlayer || (this.role === 'host' && p !== link.peer)) continue;
          this.activities[p] = m.activities?.find((a) => a.player === p)?.activity ?? null;
        }
        for (const s of m.streams) {
          // The host takes only a guest's own Intents; a guest any other Player's, relayed by the host.
          if (s.player === this.localPlayer || s.player >= this.players || (this.role === 'host' && s.player !== link.peer)) continue;
          this.receiveIntents(s.player, s.from, s.intents, true);
        }
        return;
      }
      case 'checksum':
        if (this.role === 'guest' && this.status === 'Running' && m.tick > this.resyncedAt) {
          this.hostChecksums.set(m.tick, m.hash);
          this.compareChecksum(m.tick);
        }
        return;
      case 'resyncRequest':
        if (this.role === 'host' && this.status === 'Running') this.sendResync(link);
        return;
      case 'resync':
        if (this.role === 'guest' && this.status === 'Running') {
          restoreNegativeZeros(m, m.negativeZeros ?? []);
          this.applyResync(m.tick, m.state, m.ai, m.streams);
        }
        return;
    }
  }

  /** Host: a guest's hello carries its Weapon pick. */
  private onGuestHello(link: Link, protocol: number, remoteHash: string, weapon: string | undefined): void {
    const reason: RefuseReason | null =
      protocol !== PROTOCOL_VERSION ? 'ProtocolMismatch' : remoteHash !== this.tuningHash || (weapon !== undefined && !this.tuning.weapons[weapon]) ? 'TuningDataMismatch' : null;
    if (reason) {
      link.refused = reason;
      this.sendRefusal(link, reason);
      return this.dropLink(link);
    }
    if (weapon !== undefined && link.weapon === null) link.weapon = weapon;
  }

  /** Host: refuse a guest (again on each of its hellos, in case a refusal was lost). */
  private sendRefusal(link: Link, reason: RefuseReason): void {
    link.transport.send({ type: 'refuse', reason, tuningHash: this.tuningHash });
  }

  /** Guest: the host's hello, once it carries the Match, builds it. */
  private onHostHello(m: Extract<NetMessage, { type: 'hello' }>): void {
    if (m.protocol !== PROTOCOL_VERSION) return this.refuse('ProtocolMismatch', m.tuningHash, true);
    if (m.tuningHash !== this.tuningHash) return this.refuse('TuningDataMismatch', m.tuningHash, true);
    if (this.status !== 'Connecting' || !m.match || !m.lineup || !m.weapons || m.player === undefined) return;
    const { match, lineup, weapons, player } = m;
    const format = match.format ?? 'Duels';
    let state: MatchState;
    try {
      if (!weapons.every((w) => this.tuning.weapons[w])) throw new RangeError('Unknown Weapon');
      if (player < 1 || player >= weapons.length) throw new RangeError(`No Player ${player}`);
      checkLineup(this.tuning, lineup, weapons.length, format);
      // A Run's humans are the Lineup's Players on Team 0 (its Team 1 Players are traitors), as the host counted them.
      const humans = format === 'Gauntlet' ? lineup.filter((s) => s.team === 0 && s.pilot.kind === 'Player').length : lineupPlayers(lineup);
      if (format === 'Gauntlet' && match.humans !== humans) throw new RangeError(`A Run of ${humans} humans, not ${match.humans}`);
      state = createMatch(this.tuning, lineupMatch(this.tuning, lineup, weapons, match));
    } catch {
      return this.refuse('TuningDataMismatch', m.tuningHash, true);
    }
    this.localPlayer = player;
    this.setLineup(lineup, format, match);
    this.build(state);
  }

  private refuse(reason: RefuseReason, remoteHash: string, tellPeer = false): void {
    if (this.status === 'Refused') return;
    this.status = 'Refused';
    if (tellPeer) this.links[0]!.transport.send({ type: 'refuse', reason, tuningHash: this.tuningHash });
    this.emit({ type: 'Refused', reason, localHash: this.tuningHash, remoteHash });
  }

  private disconnect(reason: 'Closed' | 'Timeout' | 'Dropped'): void {
    if (this.status === 'Refused' || this.status === 'Disconnected') return;
    this.status = 'Disconnected';
    this.emit({ type: 'Disconnected', reason });
    if (reason !== 'Closed') for (const l of this.links) l.transport.close();
  }

  /** Take Player p's real Intents for Ticks from `from` on; mark a Rollback where a used prediction was wrong. */
  private receiveIntents(p: number, from: number, intents: readonly Intent[], checkPredictions: boolean): void {
    const takeover = this.takeover[p] ?? Infinity;
    for (let i = 0; i < intents.length; i++) {
      const t = from + i;
      if (t <= this.confirmed[p]!) continue;
      if (t !== this.confirmed[p]! + 1 || t >= takeover) break;
      const intent = intents[i]!;
      this.intents[p]!.set(t, intent);
      this.confirmed[p] = t;
      const used = this.used[p]!.get(t);
      if (checkPredictions && t <= this.currentTick && used && !sameIntent(used, intent)) {
        this.rollbackFrom = Math.min(this.rollbackFrom ?? t, t);
      }
    }
  }

  private compareChecksum(tick: number): void {
    const hostHash = this.hostChecksums.get(tick);
    const localHash = this.hashes.get(tick);
    if (hostHash === undefined || localHash === undefined) return;
    this.hostChecksums.delete(tick);
    if (hostHash === localHash) return;
    if (!this.awaitingResync) this.emit({ type: 'Desync', tick, localHash, hostHash });
    this.awaitingResync = true;
    this.links[0]!.transport.send({ type: 'resyncRequest', tick });
  }

  /** Host: send a guest the confirmed state, plus the other Players' Intents it may still lack up to it. */
  private sendResync(link: Link): void {
    // Intents taken in this same Tick may have contradicted a prediction at or before the confirmed Tick: roll back first, so the state sent is the true one.
    this.rolledEarly += this.rollback();
    const tick = this.confirmedTick;
    const streams: IntentStream[] = [];
    for (let p = 0; p < this.players; p++) if (p !== link.peer) streams.push(this.stream(p, link.acks[p]! + 1, Math.min(tick, this.have(p))));
    const sent = { state: restore(this.states.get(tick)!), ai: this.aiMemory.get(tick)! };
    const zeros = negativeZeros(sent);
    link.transport.send({ type: 'resync', tick, ...sent, streams, ...(zeros.length > 0 && { negativeZeros: zeros }) });
    this.stats.resyncs++;
  }

  /** Guest: adopt the host's state (and its AI Controllers' memory) at `tick` and re-simulate up to the current Tick. */
  private applyResync(tick: number, state: MatchState, ai: readonly unknown[], streams: readonly IntentStream[]): void {
    if (!this.awaitingResync || tick <= this.resyncedAt || tick > this.currentTick) return;
    // parseNetMessage checked the shape; only Tuning Data can tell whether its Weapons and Motions exist, and only the Lineup who fights.
    if (!state.duel.fighters.every((f) => this.tuning.weapons[f.weapon] && weaponMotion(this.tuning, f.weapon, f.motion.name))) return;
    if (!state.config.weapons.every((w) => this.tuning.weapons[w])) return;
    // Every Throwable known, and each Fighter's pick as the Lineup made it.
    if (!state.duel.fighters.every((f) => f.throwable === undefined || this.tuning.throwables[f.throwable])) return;
    // Every cast, hold and charge under way one of ours, and everything in flight of a kind we know.
    if (!state.duel.fighters.every((f) => f.action.kind !== 'Cast' || this.tuning.specials.specials[f.action.name]?.kind === 'cast')) return;
    if (!state.duel.fighters.every((f) => f.action.kind !== 'Hold' || this.tuning.specials.specials[f.action.name]?.kind === 'hold')) return;
    if (!state.duel.daggers.every((d) => d.kind === undefined || Object.hasOwn(this.tuning.throwables, d.kind) || Object.hasOwn(this.tuning.projectiles, d.kind))) return;
    if (!(state.duel.lodged ?? []).every((l) => fuseOf(l.dagger.kind, this.tuning) !== undefined && (l.on?.fighter === undefined || l.on.fighter < state.duel.fighters.length))) return;
    if (!state.duel.fighters.every(({ action: a }) => a.kind !== 'Attack' || a.wave === undefined || (Object.hasOwn(this.tuning.specials.specials, a.wave.name) && this.tuning.specials.specials[a.wave.name]!.kind === 'wave'))) return;
    // A wave where its kind has an arc and nowhere else, of lines that arc has.
    const arcOf = (kind: string | undefined) => (kind !== undefined && Object.hasOwn(this.tuning.projectiles, kind) ? this.tuning.projectiles[kind]!.arc : undefined);
    if (!state.duel.daggers.every((d) => (d.wave === undefined) === (arcOf(d.kind) === undefined) && (d.wave?.span === undefined || d.wave.span[1] < waveLineCount(arcOf(d.kind)!)))) return;
    if (JSON.stringify(state.config.throwables ?? null) !== JSON.stringify(this.state!.config.throwables ?? null)) return;
    // (A Run's `teams` are the party only: the Lineup's Team 0 prefix, its Team 1 slots being dropped.)
    const teams = this.lineup!.map((s) => s.team).filter((t) => this.format !== 'Gauntlet' || t === 0);
    if (state.config.teams.length !== teams.length || !state.config.teams.every((t, i) => t === teams[i])) return;
    // The Format and a Run's humans are fixed at the start.
    const config = this.state!.config;
    if ((state.config.format ?? 'Duels') !== config.format || (config.format === 'Gauntlet' && state.config.humans !== config.humans)) return;
    // One Fighter and one AI entry per slot: in a Battle, the whole Pool.
    if (state.duel.fighters.length !== this.ais.length || ai.length !== this.ais.length) return;
    // A Battle's armies are Tuning Data's size, and its Players the Lineup's (only a Battle has a Crowd: `parseNetMessage` checked).
    const crowd = state.duel.crowd;
    if (config.format === 'Battle' && (!crowd || crowd.x.length !== 2 * this.tuning.battle.armySize || crowd.squads.team.length !== 2 * squadsPerTeam(this.tuning.battle) || crowd.players.length !== teams.length || !battleStateFits(crowd, this.tuning.battle, battlefieldOf(this.tuning.battle, this.state!.arena)))) return;
    // A Run's Warbands read their Floor's plan and the Troops: every index must name one (a Warband's post, loop, leg and quarry, a Soldier's Squad and Troop).
    if (this.format === 'Gauntlet') {
      const floor = floorOf(this.tuning, state.duel.arena);
      if (!floor || (crowd && !warbandsFit(crowd, floor.plan, state.config.teams.length, arenaTuning(this.tuning, state.duel.arena).battle.troops.length, warbandPools(this.tuning.delver, state.delver?.floor ?? 1), companionSlot(state.config)))) return;
      // The Companion's Troop names one of the Floor's (docs/plans/prisoner.md).
      const companion = state.delver?.companion;
      if (companion && companion.troop >= arenaTuning(this.tuning, state.duel.arena).battle.troops.length) return;
    }
    // AI memory exactly where an AI drives the Fighter at `tick` (and none, or the host's, where one takes over later).
    const memoryFits = (m: unknown, i: number) => {
      const p = this.playerOf[i]!;
      // A Run's Companion slot holds the Companion AI (docs/plans/prisoner.md): none, or its memory of a Troop of the Floor's. (It decided on the
      // Tick before `tick`, so on the Tick a Companion is freed or falls it may hold none, or one, while the Run says otherwise.)
      if (this.format === 'Gauntlet' && i === companionSlot(state.config))
        return m === null || (isCompanionAiMemory(m) && (m as { troop: number }).troop < arenaTuning(this.tuning, state.duel.arena).battle.troops.length);
      // A Battle's and a Run's Pool slots hold Pool AIs (null while unbound), every other AI an ordinary one: each takes only its own kind of memory.
      if (m !== null && isPoolAiMemory(m) !== this.poolSlot(i)) return false;
      if (this.poolSlot(i)) return true;
      if (this.aiDrives(i, tick)) return m !== null;
      return m === null || (p >= 0 && this.takeover[p] != null);
    };
    if (!ai.every(memoryFits)) return;
    for (const s of streams) if (s.player !== this.localPlayer && s.player < this.players) this.receiveIntents(s.player, s.from, s.intents, false);
    if (this.othersConfirmed() < tick) return;
    for (let t = tick + 1; t <= this.currentTick; t++) if (!this.intents[this.localPlayer]!.has(t)) return;
    const target = this.currentTick;
    this.states.clear();
    this.states.set(tick, snapshot(state));
    this.aiMemory.clear();
    this.aiMemory.set(tick, [...ai]);
    this.resimulate(tick, target);
    this.rollbackFrom = null;
    pruneTicks(this.hashes, (t) => t >= tick);
    pruneTicks(this.hostChecksums, (t) => t <= tick);
    this.lastHashed = tick - 1;
    this.resyncedAt = tick;
    this.awaitingResync = false;
    this.stats.resyncs++;
    this.emit({ type: 'Resynced', tick });
  }

  private emit(e: SessionEvent): void {
    for (const l of this.listeners) l(e);
  }
}
