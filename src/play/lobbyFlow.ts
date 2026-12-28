/**
 * The Lobby and the Room on the game route (docs/plans/refactor.md, Stage 5): which Lobby the player is in (a Skirmish's, the Set Piece
 * Gallery's, or a Room's, created or joined), what the menus do with it, and which Match it starts. Every Match starts from a Lobby: a
 * start, or a restart from the in-game menu, is a new Match generation of that Lobby; online it runs over the same Room link, so nobody
 * reconnects. The Match's screens (`DuelScreen`, `BattleMatch`) are made here and handed to the game loop (`FlowHost`).
 */
import { ARENA_SEED_RANGE, isArenaName, type MatchFormat } from '../sim';
import { parseBattleKnobs, storedSize, THROWING_DAGGERS, type BattleKnobs, type Size } from '../tuning';
import { devMode } from '../devMode';
import { DELVER_DIFFICULTIES, GuestLobby, HostLobby, type DelverDifficulty, type Lobby, type LobbyState, type NewLobbyOptions } from '../lobby';
import { BrokerUrlError, hostRoom, joinRoom, parseBrokerUrl, parseRoomInput, RoomError, roomLink, type BrokerOptions, type HostedRoom } from '../net';
import { LoadingBar } from './loadingBar';
import { pickableArenas, randomMap } from './lobbyView';
import type { RoomInvite } from './menu';
import { beginDuel, type FeatureRun } from './duelScreen';
import { beginBattle } from './battleMatch';
import type { LobbyView, MatchScreen, Shell } from './screen';

/** How often the Lobby gets its heartbeats and timeouts (ms). */
const LOBBY_PUMP_MS = 100;

export const WEAPON_STORAGE_KEY = 'sword.weapon';
/** Your Throwable picked last (absent or unknown: the Throwing Daggers). */
const THROWABLE_STORAGE_KEY = 'sword.throwable';
const ARENA_STORAGE_KEY = 'sword.arena';
const BATTLE_KNOBS_STORAGE_KEY = 'sword.battleKnobs';
const DELVER_DIFFICULTY_STORAGE_KEY = 'sword.delverDifficulty';

export function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function store(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage unavailable: the choice just isn't remembered.
  }
}

/** The Gauntlet difficulty picked last, or null for none (Normal). */
function storedDelverDifficulty(): DelverDifficulty | null {
  const d = stored(DELVER_DIFFICULTY_STORAGE_KEY);
  return DELVER_DIFFICULTIES.find((k) => k === d) ?? null;
}

/** The Battle options picked last (army size, hit rate), or null for none. */
function storedBattleKnobs(): BattleKnobs | null {
  try {
    return parseBattleKnobs(JSON.parse(stored(BATTLE_KNOBS_STORAGE_KEY) ?? 'null'));
  } catch {
    return null;
  }
}

/** `{ size }` for a Member's wishes when the menu's Build is not the standard body. */
function sizeOf(menu: { readonly size: Size }): { size?: Size } {
  const size = storedSize(menu.size);
  return size ? { size } : {};
}

/** A Room being created or joined (not connected yet). */
interface Attempt {
  cancel(): void;
}

/** What the Lobby flow asks of the game loop, which holds the screen. */
export interface FlowHost {
  /** A Match is on (not the menus, nor a Match being built). */
  inMatch(): boolean;
  /** Show a Match that has just started. */
  enter(next: MatchScreen): void;
  /** Stop the Match being played, if any, for one being built: the input, the pointer lock and the HUD stay as they are. */
  drop(): void;
  /** Stop the Match being played, if any, and its input: back to the menus. */
  stop(): void;
  /** Close the in-game menu and take the mouse again. */
  resume(): void;
}

export class LobbyFlow implements LobbyView {
  /** The Lobby the player is in (a Skirmish's, or a Room's), if any. */
  private current: Lobby | null = null;
  private unsubscribe: (() => void) | null = null;
  /** The Lobby has been shown since it was adopted (a guest's first state arrives a moment after connecting). */
  private lobbyShown = false;
  /** The Match generation being played, or built (0: none). */
  private playing = 0;
  /** The Arena of the Match played last in this Lobby (online a Rematch moves it on), or null: a Random Map's next Match follows on from it. */
  private played: string | null = null;
  /** The Skirmish setup, kept for the next Skirmish. */
  private skirmish: HostLobby | null = null;
  /** Dev mode only: the Set Piece Gallery's solo Lobby while it is in use (`setPieceGallery`); each Run it starts is the gallery's one Floor. */
  private galleryLobby: HostLobby | null = null;
  /** Dev mode only: the Feature Run's solo Lobby while it is in use (`featureRun`), and its choices; each Run it starts takes them. */
  private featureLobby: { lobby: HostLobby; run: FeatureRun } | null = null;
  private room: HostedRoom | null = null;
  private roomInvite: RoomInvite | null = null;
  private attempt: Attempt | null = null;

  /** The Format the next Lobby opens on: Delver, the main one, on opening the game, then whichever was picked last. */
  private format: MatchFormat = 'Gauntlet';

  private readonly weapons: string[];
  private readonly arenas: string[];
  private readonly difficulties: string[];

  constructor(
    private readonly shell: Shell,
    private readonly host: FlowHost,
  ) {
    const { tuning } = shell;
    this.weapons = Object.keys(tuning.weapons);
    this.arenas = pickableArenas(tuning);
    this.difficulties = Object.keys(tuning.ai.difficulties);
    setInterval(() => this.current?.pump(performance.now()), LOBBY_PUMP_MS);
  }

  get lobby(): Lobby | null {
    return this.current;
  }

  /** The Room's code and link, for the Lobby and the in-game menu (the host's). */
  get invite(): RoomInvite | null {
    return this.roomInvite;
  }

  // --- The menus' choices ---

  /** The Skirmish Lobby, where the game opens and every way out of a Match or a Room leads, optionally with a message (a result, say). */
  home(message?: string): void {
    this.shell.menu.showLobby(this.skirmishLobby(), null, message);
  }

  /** The online screen, over the Skirmish Lobby, optionally with why a Room failed or closed. */
  private showOnline(message?: string): void {
    this.shell.menu.showOnline(this.skirmishLobby(), message);
  }

  /** Go into the Skirmish Lobby (a new one, or the last one as it was left), for the menu to show. */
  private skirmishLobby(): Lobby {
    const { menu, tuning } = this.shell;
    if (this.skirmish) this.skirmish.setMine({ name: menu.name, body: menu.body, size: storedSize(menu.size) });
    else this.skirmish = new HostLobby(tuning, this.lobbyOptions(false));
    this.adopt(this.skirmish);
    // The caller shows it, or a screen over it: a change made there (your name) must not bring it up.
    this.lobbyShown = true;
    return this.skirmish;
  }

  setPieceGallery(): void {
    if (!devMode()) return;
    this.leave();
    // Every Run from this Lobby is the gallery's.
    this.soloRun((l) => (this.galleryLobby = l));
  }

  /** Dev mode only: a solo Run with `run`'s free Brushes forced into every Hall that may take them, from its start Floor. */
  featureRun(run: FeatureRun): void {
    if (!devMode()) return;
    this.leave();
    this.soloRun((lobby) => (this.featureLobby = { lobby, run }));
  }

  /** Start a solo Run (no AI ally, no traitor) in a Lobby of its own: its seed sizes and turns the Halls. `mark` notes the Lobby before it starts. */
  private soloRun(mark: (l: HostLobby) => void): void {
    const { menu, tuning } = this.shell;
    const settings = { arena: randomMap(tuning, Math.floor(Math.random() * ARENA_SEED_RANGE)), bestOf: 3, format: 'Gauntlet' as const };
    const l = new HostLobby(tuning, { ...this.lobbyOptions(false), settings });
    l.edit((s) => ({ ...s, teams: s.teams.map((row, team) => (team === 0 ? row : row.map(() => ({ kind: 'Closed' as const })))) }));
    mark(l);
    this.adopt(l);
    const problem = l.start(false);
    if (problem) menu.showLobby(l, null, problem);
  }

  joinRoomText(text: string, broker: string): void {
    const address = parseRoomInput(text);
    if (!address) return this.showOnline(`"${text.trim()}" is not a Room code or link.`);
    this.joinByCode(address.code, address.broker ?? broker);
  }

  /** Opened from a Room link that is none. */
  badRoomLink(): void {
    this.showOnline('That Room link is not valid.');
  }

  start(): void {
    const lobby = this.current;
    if (!lobby) return;
    const { menu } = this.shell;
    const inGame = this.host.inMatch();
    const problem = lobby.start(!inGame && lobby.online, this.played ?? undefined);
    if (problem) return inGame ? menu.showPause(lobby, this.roomInvite, problem) : menu.showLobby(lobby, this.roomInvite, problem);
    if (inGame) this.host.resume();
  }

  /** Out of a Room, to the Skirmish Lobby; still connecting to one, back to the online screen. */
  leaveLobby(): void {
    const connecting = this.attempt !== null || !this.current?.state;
    this.leave();
    if (connecting) this.showOnline();
    else this.home();
  }

  quit(): void {
    this.leave();
    this.home();
  }

  // --- Lobby and Room ---

  private lobbyOptions(online: boolean): NewLobbyOptions {
    const { menu, tuning } = this.shell;
    const { weapons, arenas, difficulties } = this;
    // Read now, not when the page loaded: a Room takes what was just picked in the Skirmish Lobby.
    const savedArena = stored(ARENA_STORAGE_KEY);
    const savedBattleKnobs = storedBattleKnobs();
    const savedDelverDifficulty = storedDelverDifficulty();
    const weapon = this.savedWeapon();
    const random = savedArena !== null && savedArena.startsWith('gen:') && isArenaName(tuning, savedArena);
    // A Delver Run (on the Random Map last played, or a fresh one) until another Format is picked, in a Skirmish and in a Room.
    const gauntlet = this.format === 'Gauntlet' && Object.keys(tuning.kits).length > 0;
    const battleFormat = this.format === 'Battle';
    const arena = random || (savedArena !== null && !gauntlet && arenas.includes(savedArena)) ? savedArena! : gauntlet ? randomMap(tuning, Math.floor(Math.random() * ARENA_SEED_RANGE)) : tuning.arena.match;
    const difficulty = difficulties.includes('Skilled') ? 'Skilled' : difficulties[0]!;
    const settings = { arena, bestOf: 3, ...(gauntlet ? { format: 'Gauntlet' as const } : battleFormat ? { format: 'Battle' as const } : {}), ...(savedBattleKnobs ? { battle: savedBattleKnobs } : {}), ...(savedDelverDifficulty ? { delverDifficulty: savedDelverDifficulty } : {}) };
    return { host: { name: menu.name, weapon, body: menu.body, ...sizeOf(menu), ...this.savedThrowable() }, settings, online, ai: { difficulty, weapon: weapons[0]! } };
  }

  /** The Weapon picked last, or the first one. */
  private savedWeapon(): string {
    const saved = stored(WEAPON_STORAGE_KEY);
    return this.weapons.find((w) => w === saved) ?? this.weapons[0]!;
  }

  /** `{ throwable }` for the Throwable picked last, if Tuning Data still has it and it is not the Throwing Daggers. */
  private savedThrowable(): { throwable?: string } {
    const saved = stored(THROWABLE_STORAGE_KEY);
    return saved !== null && saved !== THROWING_DAGGERS && this.shell.tuning.throwables[saved] ? { throwable: saved } : {};
  }

  private adopt(next: Lobby): void {
    if (this.current === next) return;
    this.unsubscribe?.();
    this.current = next;
    this.lobbyShown = false;
    this.unsubscribe = next.onChange(() => this.onLobbyChange());
  }

  /** Stop the Match, if any (and forget its generation). */
  private stop(): void {
    this.host.stop();
    this.playing = 0;
  }

  /** Stop the Match (if any), and leave the Lobby: close the Room or leave it, or drop the Skirmish setup's Match. */
  leave(): void {
    this.stop();
    this.attempt?.cancel();
    this.attempt = null;
    this.unsubscribe?.();
    this.unsubscribe = null;
    if (this.current && this.current !== this.skirmish) this.current.close();
    this.skirmish?.backToLobby();
    this.current = null;
    this.galleryLobby = null;
    this.featureLobby = null;
    this.setPlayed(null);
    this.room?.cancel();
    this.room = null;
    this.roomInvite = null;
  }

  /** Keep the Match in step with the Lobby: start each new generation this player plays, and leave a Match the host ended. */
  private onLobbyChange(): void {
    const l = this.current;
    if (!l) return;
    const { menu } = this.shell;
    if (l.status === 'Closed') {
      const why = l.failure;
      this.leave();
      return this.showOnline(why ?? undefined);
    }
    const s = l.state;
    if (!s) return;
    this.remember(l, s);
    const mine = l.me !== null && s.playing && s.inMatch.includes(l.me);
    if (mine && s.generation !== this.playing) return this.launch(l, s);
    if (!s.playing && this.playing) {
      this.stop();
      return menu.showLobby(l, this.roomInvite);
    }
    if (!this.lobbyShown && !this.host.inMatch()) {
      this.lobbyShown = true;
      menu.showLobby(l, this.roomInvite);
    }
  }

  /** The Weapon and Map picked last, for the next Lobby. */
  private remember(l: Lobby, s: LobbyState): void {
    // (The Set Piece Gallery's Lobby is not a setup to come back to.)
    if (l === this.galleryLobby || l === this.featureLobby?.lobby) return;
    const me = s.members.find((m) => m.id === l.me);
    if (me) store(WEAPON_STORAGE_KEY, me.weapon);
    if (me) store(THROWABLE_STORAGE_KEY, me.throwable ?? THROWING_DAGGERS);
    if (l.isHost) {
      store(ARENA_STORAGE_KEY, s.settings.arena);
      this.format = s.settings.format ?? 'Duels';
      store(BATTLE_KNOBS_STORAGE_KEY, JSON.stringify(s.settings.battle ?? {}));
      store(DELVER_DIFFICULTY_STORAGE_KEY, s.settings.delverDifficulty ?? 'Normal');
    }
  }

  setPlayed(arena: string | null): void {
    if (arena === this.played) return;
    this.played = arena;
    this.shell.menu.setArenaInPlay(arena);
  }

  /** Start Match `s.generation`: a Battle, or a Match of Duels or a Run on the Lobby's Map. */
  private launch(l: Lobby, s: LobbyState): void {
    const { container } = this.shell;
    this.playing = s.generation;
    this.lobbyShown = true;
    // A restart replaces the Match being played: it stops here, not once the new one is built behind its loading bar.
    this.host.drop();
    // Left, or restarted, meanwhile.
    const still = () => this.current === l && this.playing === s.generation;
    if (s.settings.format === 'Battle') {
      // Building the Battle takes a moment: put the loading bar up and let it paint first, so the menu doesn't just hang there.
      const bar = new LoadingBar(container, 'Mustering the armies');
      bar.set(0, 'Preparing the battlefield…');
      requestAnimationFrame(() =>
        setTimeout(() => {
          if (!still()) return bar.dispose();
          const next = beginBattle(this.shell, this, l, s, bar);
          if (next) this.host.enter(next);
        }, 0),
      );
      return;
    }
    // The Lobby's Map for its first Match, then (a Random Map) the next seed each Match: the host's Lobby says which.
    const arena = s.matchArena ?? s.settings.arena;
    const begin = () => {
      const next = beginDuel(this.shell, this, l, s, arena, l === this.galleryLobby, l === this.featureLobby?.lobby ? this.featureLobby.run : null);
      if (next) this.host.enter(next);
    };
    // The menu never builds the Map (its backdrop is the Library): a Random Map, or a Run's first Floor, is generated here.
    // That takes a moment, so put a loading bar up and let it paint first, so the menu doesn't just hang there.
    if (s.settings.format === 'Gauntlet' || arena.startsWith('gen:')) {
      const run = s.settings.format === 'Gauntlet';
      const bar = new LoadingBar(container, run ? 'Entering the dungeon' : 'Entering the arena');
      bar.set(0, run ? 'Building the Floor…' : 'Building the map…');
      requestAnimationFrame(() =>
        setTimeout(() => {
          bar.dispose();
          if (still()) begin();
        }, 0),
      );
      return;
    }
    begin();
  }

  /** The Match cannot go on (the host left, a refusal): back to the Lobby with why. */
  matchFailed(text: string): void {
    this.stop();
    const l = this.current;
    if (!l || l.status === 'Closed') return; // onLobbyChange says why
    l.backToLobby();
    this.shell.menu.showLobby(l, this.roomInvite, text);
  }

  /** The Match's result has been up long enough: back to the Lobby, saying how it went. `battle`: it was a Battle. */
  matchOver(text: string, battle: boolean): void {
    const l = this.current;
    // Online the Lobby message first, so a guest follows it rather than finding the host's session closed under it.
    if (battle && l?.online) l.backToLobby();
    this.stop();
    if (l) {
      l.backToLobby();
      this.shell.menu.showLobby(l, this.roomInvite, text);
    } else this.home(text);
  }

  /** The broker options, or undefined (after showing why) if the URL is unusable. */
  private brokerFrom(text: string): BrokerOptions | null | undefined {
    try {
      return parseBrokerUrl(text);
    } catch (e) {
      if (!(e instanceof BrokerUrlError)) throw e;
      this.showOnline(e.message);
      return undefined;
    }
  }

  private failed(a: Attempt, e: unknown): void {
    if (this.attempt !== a) return; // cancelled meanwhile
    this.attempt = null;
    this.showOnline(e instanceof RoomError ? e.message : `Room error: ${String(e)}`);
  }

  async createRoom(brokerText: string): Promise<void> {
    const broker = this.brokerFrom(brokerText);
    if (broker === undefined) return;
    const { menu, tuning } = this.shell;
    this.leave();
    menu.showConnecting('Creating a Room…', 'Registering with the broker.');
    const a: Attempt = { cancel() {} };
    this.attempt = a;
    try {
      const hosted = await hostRoom(broker);
      if (this.attempt !== a) return hosted.cancel();
      this.attempt = null;
      this.room = hosted;
      this.roomInvite = { code: hosted.code, link: roomLink(location.href, hosted.code, brokerText.trim() || undefined) };
      const host = new HostLobby(tuning, this.lobbyOptions(true));
      hosted.onGuest((t) => host.addGuest(t));
      hosted.onError((e) => {
        if (this.room !== hosted) return;
        this.leave();
        this.showOnline(e.message);
      });
      this.adopt(host);
      this.onLobbyChange();
    } catch (e) {
      this.failed(a, e);
    }
  }

  joinByCode(code: string, brokerText: string): void {
    const broker = this.brokerFrom(brokerText);
    if (broker === undefined) return;
    const { menu, tuning } = this.shell;
    this.leave();
    menu.showConnecting('Joining Room', 'Connecting to the host…', code);
    const pending = joinRoom(code, broker);
    this.attempt = pending;
    pending.connected.then(
      (transport) => {
        if (this.attempt !== pending) return transport.close();
        this.attempt = null;
        this.adopt(new GuestLobby(transport, tuning, { name: menu.name, weapon: this.savedWeapon(), body: menu.body, ...sizeOf(menu), ...this.savedThrowable() }));
        menu.showConnecting('Joining Room', 'Connected. Waiting for the host’s Lobby…', code);
      },
      (e) => this.failed(pending, e),
    );
  }
}
