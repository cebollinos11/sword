import { clampSize, MAX_SIZE, MIN_SIZE, SIZE_STEP, storedSize, STANDARD_SIZE, type Size, type TuningData } from '../tuning';
import { BODY_LABELS, BODY_MODELS, type BodyModelName } from '../render/bodyModel';
import { cleanName, FORMAT_LABELS, MAX_NAME, member, startProblem, type Lobby } from '../lobby';
import { devMode } from '../devMode';
import { button, h, iconSpan, select, thumbImage } from './dom';
import { specialIcon } from './icons';
import type { FeatureRun } from './duelScreen';
import { isBossFloor } from '../sim/delver/troops';
import { arenaLabel, formatTabs, lobbyParts } from './lobbyView';
import { ensurePlayStyles } from './styles';
import { isTouchDevice } from './touch';

/** What the player can ask for from the menus; the game decides what happens. */
export interface MenuHandlers {
  /** Start the Set Piece Gallery (offered only with ?dev=1): a solo Delver Run of one Floor holding every set piece, one after another. */
  onSetPieceGallery(): void;
  /** Start a Feature Run (offered only with ?dev=1): a solo Delver Run with the free Brushes picked forced into every Hall that may take them. */
  onFeatureRun(run: FeatureRun): void;
  onCreateRoom(broker: string): void;
  /** `room`: a Room code or link, as typed or pasted. */
  onJoinRoom(room: string, broker: string): void;
  /** The Lobby's main button: start the Match (host), or restart it with the current settings (in game). */
  onStart(): void;
  /** Leave the Lobby (close the Room, or leave it) for the Skirmish Lobby, or give up connecting to one. */
  onLeaveLobby(): void;
  /** Close the in-game menu. */
  onResume(): void;
  /** Host, online, in game: end the Match for everyone and gather in the Lobby. */
  onBackToLobby(): void;
  /** In game: stop playing and leave (the Room too) for the Skirmish Lobby. */
  onQuit(): void;
  /** The collider view turned on or off (see Menu.colliders; offered only with ?dev=1). */
  onColliders(on: boolean): void;
}

/** A Room this player hosts: what to show others so they can join. */
export interface RoomInvite {
  readonly code: string;
  readonly link: string;
}

type Screen = 'online' | 'options' | 'controls' | 'connecting' | 'lobby' | 'pause' | 'features';

import { getLookSensitivity, setLookSensitivity, SENSITIVITY_MAX, SENSITIVITY_MIN } from '../controllers/lookSensitivity';
import { footstepsEnabled, setFootstepsEnabled } from '../audio/footstepsSetting';
import { effectsVolume, musicVolume, type VolumeSetting } from '../audio/volume';
import type { UiSound } from '../audio/ui';
import { goreEnabled, setGoreEnabled } from '../render/gore';
import { damageNumbersEnabled, setDamageNumbersEnabled } from '../render/damageNumbers';
import { dustEnabled, setDustEnabled } from '../render/dustfall';
import { clutterEnabled, setClutterEnabled } from '../render/delverClutter';
import { combatFlashes, coolShadows, fighterGlow, halos, toneMapping, torchShadows, type Toggle } from '../render/lightSettings';

const BROKER_STORAGE_KEY = 'sword.broker';
const BODY_STORAGE_KEY = 'sword.body';
const SIZE_STORAGE_KEY = 'sword.size';
const NAME_STORAGE_KEY = 'sword.name';
const COLLIDERS_STORAGE_KEY = 'sword.colliders';
const VIEW_CONES_STORAGE_KEY = 'sword.viewCones';
const FOOTSTEPS_STORAGE_KEY = 'sword.footsteps';
const FEATURE_RUN_STORAGE_KEY = 'sword.featureRun';

/** The Feature Run screen's choices (dev mode): each free Brush a Run may force, '' for "as a Run deals it" (value, label), and a note. */
const FEATURE_CHOICES = [
  { key: 'pillars', label: 'Pillars', note: 'Every Hall that may take pillars', options: [['octagon', 'Octagon'], ['diamond', 'Diamond'], ['square', 'Square'], ['cover', 'Angled cover']] },
  { key: 'lava', label: 'Lava', note: 'Every Hall that may hold lava', options: [['octagon', 'Octagonal pit'], ['round', 'Round pit'], ['bend', 'Bending river'], ['diagonal', 'River, diagonal bridge'], ['curved', 'Trough, rounded ends']] },
  { key: 'pit', label: 'Pit', note: 'Every Hall that may take a pit; round where it is wide enough', options: [['round', 'Round 2 m pit']] },
  { key: 'dais', label: 'Dais', note: 'Boss and Treasure Halls only (pick a Boss Floor)', options: [['octagon', 'Octagonal'], ['round', 'Round'], ['roundStep', 'Stepped round']] },
  { key: 'gallery', label: 'Gallery', note: 'Every Hall with room takes a gallery; spiral or ring only where it fits', options: [['spiral', 'Spiral Ramp'], ['ring', 'Ring']] },
  { key: 'hall', label: 'Hall', note: 'Every Hall that may take a shape, where its corners can be cut', options: [['octagon', 'Octagon'], ['round', 'Round'], ['cavern', 'Cavern']] },
  { key: 'passage', label: 'Passages', note: 'Every turning Passage that joins diagonal neighbours runs at 45 degrees, and more Passages turn', options: [['angled', 'Angled']] },
] as const;

/** The Feature Run picked last (dev mode), or nothing forced from Floor 1; anything unknown is left out. */
function storedFeatureRun(): FeatureRun {
  let raw: unknown = null;
  try {
    raw = JSON.parse(stored(FEATURE_RUN_STORAGE_KEY) ?? 'null');
  } catch {
    raw = null;
  }
  const o = (raw ?? {}) as { forced?: Record<string, unknown>; start?: unknown };
  const forced: Record<string, string> = {};
  for (const c of FEATURE_CHOICES) {
    const v = o.forced?.[c.key];
    if (typeof v === 'string' && c.options.some(([value]) => value === v)) forced[c.key] = v;
  }
  const start = typeof o.start === 'number' && Number.isInteger(o.start) && o.start >= 1 ? o.start : 1;
  return { forced: forced as FeatureRun['forced'], start };
}



function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function store(key: string, value: string | null): void {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    // Storage unavailable: the choice just isn't remembered.
  }
}

function storedBroker(): string {
  try {
    return new URLSearchParams(location.search).get('broker') ?? stored(BROKER_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

function storedBody(): BodyModelName {
  const saved = stored(BODY_STORAGE_KEY);
  return BODY_MODELS.find((b) => b === saved) ?? 'female';
}

function storedSizePick(): Size {
  const [height, thick] = (stored(SIZE_STORAGE_KEY) ?? '').split(',').map(Number);
  return height !== undefined && thick !== undefined && Number.isFinite(height) && Number.isFinite(thick) ? clampSize({ height, thick }) : STANDARD_SIZE;
}

/** Fullscreen with the WebKit prefix some iPad Safari versions still need. */
type FullscreenDocument = Document & { webkitFullscreenEnabled?: boolean; webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void };
type FullscreenElement = HTMLElement & { webkitRequestFullscreen?: () => void };

function fullscreenSupported(): boolean {
  const doc = document as FullscreenDocument;
  return Boolean(doc.fullscreenEnabled || doc.webkitFullscreenEnabled);
}

function isFullscreen(): boolean {
  const doc = document as FullscreenDocument;
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
}

function toggleFullscreen(): void {
  const doc = document as FullscreenDocument;
  const el = document.documentElement as FullscreenElement;
  try {
    if (isFullscreen()) {
      if (doc.exitFullscreen) void doc.exitFullscreen().catch(() => undefined);
      else doc.webkitExitFullscreen?.();
    } else if (el.requestFullscreen) {
      void el.requestFullscreen({ navigationUI: 'hide' }).catch(() => undefined);
    } else {
      el.webkitRequestFullscreen?.();
    }
  } catch {
    // Refused (e.g. not from a user gesture): stay as we are.
  }
}

/** The controls, as [keys, what they do, the Special they do (its icon is shown)]. */
const KEYS: readonly (readonly [string, string, string?])[] = [
  ['Mouse', 'Aim the camera; the last way you moved picks the Direction (up = Overhead, down = Thrust)'],
  ['Hold left mouse', 'Wind up an Attack; let go to swing'],
  ['Mouse wheel up / down', 'Quick Overhead / Thrust Attack, queued to follow your current swing'],
  ['Right mouse', 'Block in the Direction you last moved'],
  ['W A S D', 'Walk'],
  ['Space', 'Jump'],
  ['S + Space', 'Backflip: a somersault backwards you cannot act in until it lands; hit in the air, you are knocked down'],
  ['A or D + Space', 'Cartwheel: a quick leap to that side, to get off the path of a throw. You can attack in it, or take off winding up or holding a swing and let go in the air; you cannot block or steer, and hit in the air, you are knocked down (with W held too: a running Jump)'],
  ['A, D or S (knocked down)', 'Recovery Roll: once you lie on the ground, roll away to that side, or backwards with S, and get up sooner (you can still be hit)'],
  ['C or Left Ctrl (hold)', 'Crouch'],
  ['F', 'Kick: a boot to the chest. Close to an enemy lying knocked down, a Stomp instead'],
  ['Q (Arming Sword)', 'Special, the Primed Blade: press to switch it on (your blade glows) or off. While it is on, the next time blades meet you wrench your enemy\'s out of their hand, unless someone hits you first: it parries a blow from in front by itself, whichever way it comes, and catches the blade of whoever Blocks yours. Only that costs Rage, 40, which you need in hand to switch it on', 'Primed Blade'],
  ['Q (Longsword)', 'Special, the Crescent Wave: hold to wind up a right swing, your blade burning rose, and let go once it flares, after a second or whenever you like. The swing sends a wide wave of light flying far, to where your crosshair is, cutting everyone it meets. Let go sooner and nothing happens. Swing standing and it flies high: they duck under it. Swing crouched and it flies low: they jump over it. Only a shield Blocks it. It costs its Rage, half the bar, as it leaves', 'Crescent Wave'],
  ['Q (Twin Swords)', 'Special, Flurry: for 5 seconds your swings are much faster, one straight into the next while you hold attack', 'Flurry'],
  ['Q (Dagger)', 'Special, Life Link: for 8 seconds half the damage your dagger does heals you', 'Life Link'],
  ['Q (Sword and Shield)', 'Special, Aegis: for 4 seconds no blow or fall can harm you. Lava, burning oil, spikes, water and an Abyss still kill', 'Aegis'],
  ['Q (Flail)', 'Special, Hellfire: for 8 seconds the ball burns, cannot be Blocked, and is always at full spin', 'Hellfire'],
  ['Q (Rapier)', 'Special, the Flèche: you draw the blade back, then dash 5 m straight ahead, running through everyone in the way and ending up behind them. No Block helps them; getting off the line, a Cartwheel best, does. A Wall stops you, a ledge does not. 50 Rage.', 'Fleche'],
  ['Q (Sledge Hammer)', 'Special, the Earthshaker: you raise the hammer and slam the ground, and every enemy standing within 4 m, inside the ring, is knocked down. Started in a jump, it strikes as you land. No Block helps them; a jump does. It takes 10 Rage as you start and 40 more as the slam lands: a blow on you before that stops it, and you keep the 40', 'Earthshaker'],
  ['Q (Halberd)', 'Special, Hook and Fling: you reach out and hook the enemy in front of you, within 2.2 m, heave them over your head and slam them down behind you. No Block helps them, and those they fall on are bowled over. It catches a jumper too, and one falling or lying down. It is seen and heard coming: the Weapon is drawn back glowing green. Crouch under it, step back or strike first to escape it. It takes 10 Rage as you start and 40 more as you catch someone: a miss keeps you the 40, but leaves you open', 'Hook and Fling'],
  ['Q (bare hands)', 'Special, the Suplex, whenever your Weapon is Sheathed or lost: you grab an enemy at arm\'s length, one jumping or knocked down too, carry them on your shoulders for up to 3 seconds, then throw them the way you face; Q or attack throws sooner. Crouch under it, step back or strike first to escape it. Be hit while you carry them, and you drop them. It takes 10 Rage as you start and 40 more as you catch someone', 'Suplex'],
  ['Q (hold)', 'Special, the Whirlwind with the Quarterstaff. It costs half your Rage bar, which fills as you hit, Block, Chamber, kill and take damage. Hold 1 s to coil it to the side you last moved (left or right), let go to spin five turns that hit everyone in reach; the mouse steers, crouch lowers the blade, Space jumps', 'Whirlwind'],
  ['E (hold)', 'Throw your Throwable, the Throwing Knives to begin with: hold to draw it back, let go to throw. With an empty Throwable slot it does nothing. A Grappling Hook held back for a second bursts into flame: no Block stops it then. A Fireworks Cannon\'s rocket explodes on whatever it meets and knocks down everyone near, you too. An Explosive Ace homes in, sticks where it lands, a shield too, and explodes 2.5 seconds later; put that shield away and it explodes at once. A Boulder is torn from the ground and breaks up where it lands, knocking down everyone close, you too'],
  ['Left Shift', 'Sheathe your Weapon to run, or Draw it again. Sheathed, attack Punches (nothing Blocks a fist) and block Draws'],
  ['X', 'Feint, during a Wind-up, into the Direction you last moved (or the opposite one, if that is the one you swing in)'],
  ['P', 'First-person view on or off (it steps back to third person during a Whirlwind, a Backflip, a Cartwheel or a Knockdown)'],
  ['Esc', 'Menu (frees the mouse)'],
];

const TOUCH_HELP =
  'Drag the left thumb to walk and drag anywhere else to turn the camera. On the Attack pad, swipe left, right, up (Overhead) ' +
  'or down (Thrust) to wind up in that Direction, and lift to swing. A tap repeats the last Direction. Swipe a new way while ' +
  'holding to feint. The Block pad works the same way. Sheathe puts your Weapon away to walk faster: Attack then Punches (nothing Blocks a fist) and Block Draws; ' +
  'tap it again (it now reads Draw) to take it back out. Tap Jump with the left thumb straight left or right to cartwheel that way, or straight back to backflip. Knocked down, push the left thumb left or right to roll away and get up sooner. ☰ opens the menu.';

/**
 * The menus, drawn over the live 3D scene: the Lobby (the Skirmish's, which is
 * where the game opens, or a Room's), the online screen (host or join a Room)
 * and the Options (your name, How to Play, settings) opened from it, and in a
 * Match the in-game menu (resume, restart, change the Match setup, leave). They only
 * show and ask; the game owns the Lobby and the Matches.
 */
export class Menu {
  readonly root = h('div', 'menu');
  private readonly frame = h('div', 'menu-frame');
  private screen: Screen = 'lobby';
  private history: Screen[] = [];
  private message: string | null = null;
  private lobby: Lobby | null = null;
  private arenaInPlay: string | null = null;
  private unsubscribe: (() => void) | null = null;
  private invite: RoomInvite | null = null;
  /** The Room link is shown to copy by hand (copying it failed); kept across redraws, until another Room. */
  private linkShown = false;
  private connecting = { title: '', detail: '', code: '' };
  private inGame = false;
  private joinText = '';
  /** The Body model you are drawn as, in every Match (render-only; the other players see it too, and the AIs wear random ones). */
  body: BodyModelName = storedBody();
  /** How tall and thick you are, in every Match (it changes your reach, your Hit Zones and how much room you take; the others see it too). */
  size: Size = storedSizePick();
  /** Your name in Rooms. */
  name: string = cleanName(stored(NAME_STORAGE_KEY) ?? 'Player');
  /** Draw the Arena's collision geometry over a see-through model (a developer view: only with ?dev=1). */
  colliders: boolean = devMode() && stored(COLLIDERS_STORAGE_KEY) === '1';
  /** Draw the Warband Soldiers' view cones on a Delver Floor (a developer view: only with ?dev=1; on unless turned off). */
  viewCones: boolean = devMode() && stored(VIEW_CONES_STORAGE_KEY) !== '0';
  /** Dev mode only: each footstep the audio plays drawn as a ring on the ground (off unless turned on). */
  footsteps: boolean = devMode() && stored(FOOTSTEPS_STORAGE_KEY) === '1';
  /** The broker URL as typed (blank = the public PeerJS broker). */
  broker: string = storedBroker();

  /** How many were in the online Lobby when it last changed, to sound one joining or leaving. */
  private members = 0;

  /** `sound`: plays an interface sound (`audio/ui.ts`) for the menu's buttons, sliders and pickers. */
  constructor(
    container: HTMLElement,
    private readonly tuning: TuningData,
    private readonly handlers: MenuHandlers,
    private readonly sound: (ui: UiSound) => void = () => undefined,
    /** Temporary (`lightPanel.ts`). */
    private readonly lightPanel?: { open: boolean },
  ) {
    ensurePlayStyles();
    this.listenForSounds();
    this.root.append(this.frame);
    container.append(this.root);
    const relabel = () => this.root.querySelectorAll<HTMLButtonElement>('.menu-fullscreen').forEach((b) => this.labelFullscreen(b));
    document.addEventListener('fullscreenchange', relabel);
    document.addEventListener('webkitfullscreenchange', relabel);
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  /** In a Match, the in-game menu is up (it dims the Match instead of hiding it). */
  get paused(): boolean {
    return this.visible && this.inGame;
  }

  /** The online screen (host or join) over the Skirmish Lobby `home`, optionally with a message. */
  showOnline(home: Lobby, message?: string): void {
    // Back here with a message: joining or hosting failed, or the Room closed.
    if (message) this.sound('error');
    this.setLobby(home);
    this.inGame = false;
    this.history = ['lobby'];
    this.go('online', message);
  }

  /** Creating or joining a Room. */
  showConnecting(title: string, detail: string, code = ''): void {
    this.connecting = { title, detail, code };
    this.inGame = false;
    this.history = ['lobby', 'online'];
    this.go('connecting');
  }

  /** The Lobby (out of a Match): Skirmish setup or a Room's Lobby, with an invite for a Room you host. */
  showLobby(lobby: Lobby, invite: RoomInvite | null = null, message?: string): void {
    this.setLobby(lobby, invite);
    this.inGame = false;
    this.history = [];
    this.go('lobby', message);
  }

  /** The Arena of the Match being played (or played last in this Lobby), named in the in-game menu and the Lobby's next Random Map; null for none. */
  setArenaInPlay(arena: string | null): void {
    if (arena === this.arenaInPlay) return;
    this.arenaInPlay = arena;
    this.onLobbyChange();
  }

  /** In a Match: the in-game menu. */
  showPause(lobby: Lobby | null, invite: RoomInvite | null = null, message?: string): void {
    this.setLobby(lobby, invite);
    this.inGame = true;
    this.history = [];
    this.go('pause', message);
  }

  hide(): void {
    this.root.hidden = true;
    this.root.classList.remove('menu-in-game');
  }

  /** Esc in the menu: one screen back, or out of the in-game menu; nothing in the Skirmish Lobby, which is the first screen. */
  back(): void {
    if (this.screen === 'lobby' && !this.inGame && !this.lobby?.online) return;
    this.sound('back');
    this.goBack();
  }

  /**
   * The menu's sounds, from what happens in it (so every control has them, the Lobby's too): a click on a
   * button (a Back button, a toggle, a picture card, a main button each sound their own), a picker changed and a slider dragged.
   */
  private listenForSounds(): void {
    const control = (target: EventTarget | null): Element | null =>
      target instanceof Element ? target.closest('button:not(:disabled), a[href], select:not(:disabled), input[type="range"]') : null;
    this.root.addEventListener('click', (e) => {
      const b = control(e.target);
      if (!b || b instanceof HTMLSelectElement || b instanceof HTMLInputElement) return;
      this.sound(clickSound(b));
    });
    this.root.addEventListener('change', (e) => {
      if (e.target instanceof HTMLSelectElement || (e.target instanceof HTMLInputElement && e.target.type === 'checkbox')) this.sound('toggle');
    });
    this.root.addEventListener('input', (e) => {
      if (e.target instanceof HTMLInputElement && e.target.type === 'range') this.sound('tick');
    });
  }

  /** One screen back, or out of the in-game menu (no sound: the caller's). */
  private goBack(): void {
    if (this.screen === 'pause') return this.handlers.onResume();
    if (this.screen === 'lobby' && !this.inGame) return this.handlers.onLeaveLobby();
    if (this.screen === 'connecting') return this.handlers.onLeaveLobby();
    const previous = this.history.pop();
    if (previous) this.go(previous);
  }

  private setLobby(lobby: Lobby | null, invite: RoomInvite | null = null): void {
    if (lobby !== this.lobby) {
      this.members = lobby?.state?.members.length ?? 0;
      this.unsubscribe?.();
      this.unsubscribe = lobby?.onChange(() => this.onLobbyChange()) ?? null;
    }
    this.lobby = lobby;
    if (invite?.link !== this.invite?.link) this.linkShown = false;
    this.invite = invite;
  }

  private onLobbyChange(): void {
    // Someone came into or left the Room.
    const members = this.lobby?.online ? (this.lobby.state?.members.length ?? 0) : 0;
    if (this.lobby?.online && members !== this.members) this.sound(members > this.members ? 'join' : 'leave');
    this.members = members;
    if (this.visible && (this.screen === 'lobby' || this.screen === 'pause')) this.render();
  }

  /** Open a screen; `message` shows on top of it until the next screen. */
  private go(screen: Screen, message?: string): void {
    this.screen = screen;
    this.message = message ?? null;
    this.root.hidden = false;
    this.root.classList.toggle('menu-in-game', this.inGame);
    this.root.classList.toggle('menu-on-stage', screen === 'lobby');
    this.render();
  }

  /** Open a sub-screen that Back returns from. */
  private open(screen: Screen): void {
    this.history.push(this.screen);
    this.go(screen);
  }

  private render(): void {
    // Keep the focused field's text and caret when the Lobby re-renders under it.
    const scrollers = [...this.frame.querySelectorAll('.menu-scroll')].map((e) => [e.scrollTop, e.scrollLeft] as const);
    const content = this.build();
    this.frame.className = `menu-frame menu-screen-${this.screen}`;
    this.frame.replaceChildren(content);
    this.frame.querySelectorAll('.menu-scroll').forEach((e, i) => ([e.scrollTop, e.scrollLeft] = scrollers[i] ?? [0, 0]));
  }

  private build(): HTMLElement {
    switch (this.screen) {
      case 'online':
        return this.onlineScreen();
      case 'options':
        return this.optionsScreen();
      case 'controls':
        return this.controlsScreen();
      case 'connecting':
        return this.connectingScreen();
      case 'lobby':
        return this.lobbyScreen();
      case 'pause':
        return this.pauseScreen();
      case 'features':
        return this.featureRunScreen();
    }
  }

  private messageLine(): HTMLElement | null {
    return this.message ? h('p', 'menu-message', this.message) : null;
  }

  private labelFullscreen(b: HTMLButtonElement): void {
    b.querySelector('.nav-label')!.textContent = isFullscreen() ? 'Exit fullscreen' : 'Fullscreen';
    b.setAttribute('aria-pressed', String(isFullscreen()));
  }

  private navItem(label: string, hint: string, onClick: () => void, className = ''): HTMLButtonElement {
    const b = h('button', `nav-item ${className}`, null, h('span', 'nav-label', label), h('span', 'nav-hint', hint));
    b.addEventListener('click', onClick);
    return b;
  }

  /** Mouse sensitivity slider (1.00 is the original feel); applies at once and is remembered. */
  private sensitivityItem(): HTMLElement {
    const value = h('span', 'nav-hint', `${getLookSensitivity().toFixed(2)}×`);
    const input = h('input', 'sens-slider');
    input.type = 'range';
    input.min = String(SENSITIVITY_MIN);
    input.max = String(SENSITIVITY_MAX);
    input.step = '0.05';
    input.value = String(getLookSensitivity());
    input.setAttribute('aria-label', 'Mouse sensitivity');
    input.addEventListener('input', () => {
      setLookSensitivity(Number(input.value));
      value.textContent = `${getLookSensitivity().toFixed(2)}×`;
    });
    // Keep arrow keys and Escape for the slider rather than the game.
    input.addEventListener('keydown', (e) => {
      if (e.code !== 'Escape') e.stopPropagation();
    });
    return h('div', 'nav-item sens', null, h('span', 'nav-label', 'Mouse Sensitivity'), input, value);
  }

  /** A volume slider (0 to 100%): Sound Effects or Music (docs/plans/music.md), each on its own; applies at once and is remembered. */
  private volumeItem(label: string, volume: VolumeSetting): HTMLElement {
    const percent = () => `${Math.round(volume.get() * 100)}%`;
    const value = h('span', 'nav-hint', percent());
    const input = h('input', 'sens-slider');
    input.type = 'range';
    input.min = '0';
    input.max = '1';
    input.step = '0.05';
    input.value = String(volume.get());
    input.setAttribute('aria-label', `${label} volume`);
    input.addEventListener('input', () => {
      volume.set(Number(input.value));
      value.textContent = percent();
    });
    // Keep arrow keys and Escape for the slider rather than the game.
    input.addEventListener('keydown', (e) => {
      if (e.code !== 'Escape') e.stopPropagation();
    });
    return h('div', 'nav-item sens', null, h('span', 'nav-label', label), input, value);
  }

  /** Watches an AI-vs-AI Battle (docs/plans/big-battle.md, Stage 2) until the Lobby offers it. Null without ?dev=1. */
  private battleItem(): HTMLButtonElement | null {
    if (!devMode()) return null;
    // A hash change reloads the page into the Battle (main.ts).
    return this.navItem('Battle (dev)', 'Watch 200 v 200 Soldiers fight it out', () => (location.hash = '#/battle/1?dev=1'));
  }

  /** Plays a Battle (docs/plans/big-battle.md, Stage 3): your Fighter among the armies, Soldiers near you promoted to full Fighters. Null without ?dev=1. */
  private battlePlayItem(): HTMLButtonElement | null {
    if (!devMode()) return null;
    return this.navItem('Battle, playing (dev)', 'Walk into 200 v 200 and fight whoever comes near', () => (location.hash = '#/battle/1/play?dev=1'));
  }

  /** Opens the Map Editor (docs/plans/map-editor.md) to author a Battle map's Map Source. Null without ?dev=1 (the route needs it too). */
  private mapEditorItem(): HTMLButtonElement | null {
    if (!devMode()) return null;
    // A hash change reloads the page into the Map Editor (main.ts).
    return this.navItem('Map Editor (dev)', 'Author a Battle map', () => (location.hash = '#/mapeditor?dev=1'));
  }

  /** Starts the Set Piece Gallery (docs/plans/delver.md, "Testing the generator"): a solo Run whose one Floor holds every set piece in turn. Null without ?dev=1. */
  private galleryItem(): HTMLButtonElement | null {
    if (!devMode()) return null;
    return this.navItem('Set Piece Gallery (dev)', 'A Delver Floor with every special room, one after another', () => this.handlers.onSetPieceGallery());
  }

  /** Opens the Feature Run screen: pick free Brushes to force into every Hall of a solo Run. Null without ?dev=1. */
  private featureRunItem(): HTMLButtonElement | null {
    if (!devMode()) return null;
    return this.navItem('Feature Run (dev)', 'A Delver Run with the free Brushes you pick in every Hall', () => this.open('features'));
  }

  /** Dev mode: the Feature Run's choices, remembered, and its start. */
  private featureRunScreen(): HTMLElement {
    const run = storedFeatureRun();
    const save = (next: FeatureRun) => store(FEATURE_RUN_STORAGE_KEY, JSON.stringify(next));
    const rows = FEATURE_CHOICES.map((c) => {
      const value = (run.forced as Record<string, string | undefined>)[c.key] ?? '';
      const pick = select(c.label, [['', 'As a Run deals it'], ...c.options], value, (v) => {
        const forced: Record<string, string> = { ...run.forced };
        if (v) forced[c.key] = v;
        else delete forced[c.key];
        Object.assign(run, { forced });
        save(run);
      });
      return h('div', 'lb-row', null, h('span', 'lb-label', c.label), pick, h('span', 'menu-help', c.note));
    });
    const { tiers, floorsPerTier } = this.tuning.delver;
    const floors = Array.from({ length: tiers * floorsPerTier }, (_, i) => i + 1);
    const start = select('Start Floor', floors.map((f) => [String(f), isBossFloor(this.tuning.delver, f) ? `Floor ${f} (Boss)` : `Floor ${f}`] as const), String(Math.min(run.start, floors.length)), (v) => {
      Object.assign(run, { start: Number(v) });
      save(run);
    });
    return this.card(
      'Feature Run',
      h('p', 'menu-help', 'A solo Delver Run with each free Brush you pick forced into every Hall that may take it; the rest are dealt as a Run deals them.'),
      ...rows,
      h('div', 'lb-row', null, h('span', 'lb-label', 'Start'), start),
      button('cta', 'Start Run', () => this.handlers.onFeatureRun({ forced: { ...run.forced }, start: Math.min(run.start, floors.length) })),
    );
  }

  /** Blood & gore toggle (on by default): blood and Dismemberment, drawn or not from the next frame on; remembered. */
  private goreItem(): HTMLButtonElement {
    const on = goreEnabled();
    const b = this.navItem(`Blood & Gore: ${on ? 'On' : 'Off'}`, on ? 'Blood and dismemberment shown' : 'No blood, bodies fall whole', () => {
      setGoreEnabled(!goreEnabled());
      this.render();
    });
    b.setAttribute('aria-pressed', String(on));
    return b;
  }

  /** Footsteps toggle (on by default): every footstep sound played or none, from the next step on; remembered. */
  private footstepSoundsItem(): HTMLButtonElement {
    const on = footstepsEnabled();
    const b = this.navItem(`Footstep Sounds: ${on ? 'On' : 'Off'}`, on ? 'Steps heard, near and far' : 'No footstep sounds', () => {
      setFootstepsEnabled(!footstepsEnabled());
      this.render();
    });
    b.setAttribute('aria-pressed', String(on));
    return b;
  }

  /** Damage Numbers toggle (on by default): the damage a Fighter takes floats over it, drawn or not from the next frame on; remembered. */
  private damageNumbersItem(): HTMLButtonElement {
    const on = damageNumbersEnabled();
    const b = this.navItem(`Damage Numbers: ${on ? 'On' : 'Off'}`, on ? 'Damage floats over a hurt Fighter' : 'No numbers', () => {
      setDamageNumbersEnabled(!damageNumbersEnabled());
      this.render();
    });
    b.setAttribute('aria-pressed', String(on));
    return b;
  }

  /** Dust & Embers toggle (on by default): the motes and embers in a torchlit Delver Floor's air, drawn or not from the next frame on; remembered. */
  private dustItem(): HTMLButtonElement {
    const on = dustEnabled();
    const b = this.navItem(`Dust & Embers: ${on ? 'On' : 'Off'}`, on ? 'Motes glow in the torchlight' : 'Clear air (a little faster)', () => {
      setDustEnabled(!dustEnabled());
      this.render();
    });
    b.setAttribute('aria-pressed', String(on));
    return b;
  }

  /** Clutter toggle (on by default): a Delver Floor's rubble, bones, cobwebs, chains and cracked tiles, drawn or not from the next frame on; remembered. */
  private clutterItem(): HTMLButtonElement {
    const on = clutterEnabled();
    const b = this.navItem(`Clutter: ${on ? 'On' : 'Off'}`, on ? 'Rubble, bones and cobwebs in the dungeon' : 'Bare halls (a little faster)', () => {
      setClutterEnabled(!clutterEnabled());
      this.render();
    });
    b.setAttribute('aria-pressed', String(on));
    return b;
  }

  /** One of the dark Arenas' light settings (`lightSettings.ts`, all on by default): its name, and what it says of itself on and off. */
  private lightItem(label: string, setting: Toggle, on: string, off: string): HTMLButtonElement {
    const b = this.navItem(`${label}: ${setting.on ? 'On' : 'Off'}`, setting.on ? on : off, () => {
      setting.set(!setting.on);
      this.render();
    });
    b.setAttribute('aria-pressed', String(setting.on));
    return b;
  }

  /** Temporary: shows the panel that turns the Delve's light as you play (`lightPanel.ts`). */
  private lightPanelItem(): HTMLButtonElement | null {
    const panel = this.lightPanel;
    if (!panel) return null;
    const b = this.navItem(`Light Panel: ${panel.open ? 'On' : 'Off'}`, 'Temporary: change the Delve light live (O in a Delve)', () => {
      panel.open = !panel.open;
      this.render();
    });
    b.setAttribute('aria-pressed', String(panel.open));
    return b;
  }

  /** Toggles the collider view; stays on this screen. Null without ?dev=1. */
  private colliderItem(): HTMLButtonElement | null {
    if (!devMode()) return null;
    const b = this.navItem(`Show Colliders: ${this.colliders ? 'On' : 'Off'}`, 'Walk Surfaces and Walls over a see-through Arena', () => {
      this.colliders = !this.colliders;
      store(COLLIDERS_STORAGE_KEY, this.colliders ? '1' : null);
      this.handlers.onColliders(this.colliders);
      this.render();
    });
    b.setAttribute('aria-pressed', String(this.colliders));
    return b;
  }

  /** Toggles the Warbands' view cones; stays on this screen. Null without ?dev=1. */
  private viewConesItem(): HTMLButtonElement | null {
    if (!devMode()) return null;
    const b = this.navItem(`Show View Cones: ${this.viewCones ? 'On' : 'Off'}`, 'Where each Delver Warband Soldier can spot you', () => {
      this.viewCones = !this.viewCones;
      store(VIEW_CONES_STORAGE_KEY, this.viewCones ? null : '0');
      this.render();
    });
    b.setAttribute('aria-pressed', String(this.viewCones));
    return b;
  }

  /** Toggles the footstep rings (docs/plans/footsteps.md, Stage 5); stays on this screen. Null without ?dev=1. */
  private footstepsItem(): HTMLButtonElement | null {
    if (!devMode()) return null;
    const b = this.navItem(`Show Footsteps: ${this.footsteps ? 'On' : 'Off'}`, 'A ring where each footstep you hear fell, coloured by pace', () => {
      this.footsteps = !this.footsteps;
      store(FOOTSTEPS_STORAGE_KEY, this.footsteps ? '1' : null);
      this.render();
    });
    b.setAttribute('aria-pressed', String(this.footsteps));
    return b;
  }

  private backButton(label = 'Back', onClick = () => this.goBack()): HTMLButtonElement {
    return button('back-button ghost', `‹ ${label}`, onClick);
  }

  private card(title: string, ...children: (Node | null | false)[]): HTMLElement {
    return h('div', 'menu-card', null, h('div', 'card-head', null, this.backButton(), h('h2', 'card-title', title)), this.messageLine(), ...children);
  }

  // --- Options ---

  private fullscreenItem(): HTMLButtonElement | null {
    if (!fullscreenSupported()) return null; // e.g. iPhone Safari has no Fullscreen API
    const b = this.navItem('', 'The game over the whole screen', toggleFullscreen, 'menu-fullscreen');
    this.labelFullscreen(b);
    return b;
  }

  /** The settings the Options screen and the in-game menu both list. */
  private settingItems(): (HTMLElement | null)[] {
    return [
      this.fullscreenItem(),
      this.volumeItem('Sound Effects', effectsVolume),
      this.volumeItem('Music', musicVolume),
      this.sensitivityItem(),
      this.goreItem(),
      this.footstepSoundsItem(),
      this.damageNumbersItem(),
      this.dustItem(),
      this.clutterItem(),
      this.lightItem('Torch Shadows', torchShadows, 'Walls and pillars block torchlight', 'Torchlight passes through walls'),
      this.lightItem('Torch Halos', halos, 'A soft glow round every flame', 'Bare flames'),
      this.lightItem('Cool Shadows', coolShadows, 'Blue-grey dark beside warm torches', 'Brown dark'),
      this.lightItem('Fighter Glow', fighterGlow, 'Fighters stand out in the dark', 'Fighters lit by torches alone'),
      this.lightItem('Combat Flashes', combatFlashes, 'Clashing steel lights the room', 'Sparks light nothing'),
      this.lightItem('Tone Mapping', toneMapping, 'Bright light keeps its colour', 'Bright light burns out flat'),
      this.lightPanelItem(),
      this.colliderItem(),
      this.viewConesItem(),
      this.footstepsItem(),
    ];
  }

  private optionsScreen(): HTMLElement {
    // The Editor is for developers: only offered with ?dev=1 in the URL (the #/editor route itself stays open).
    let editor: HTMLAnchorElement | null = null;
    if (devMode()) {
      editor = h('a', 'nav-item nav-link', null, h('span', 'nav-label', 'Editor'), h('span', 'nav-hint', 'Author Motions and Weapons'));
      editor.href = '#/editor';
    }
    const nav = h(
      'nav',
      'menu-nav compact',
      null,
      this.navItem('How to Play', 'Directions, Blocks, Kicks and daggers', () => this.open('controls'), 'primary'),
      ...this.settingItems(),
      this.battleItem(),
      this.battlePlayItem(),
      this.mapEditorItem(),
      this.galleryItem(),
      this.featureRunItem(),
      editor,
    );
    return this.card('Options', h('div', 'menu-scroll', null, this.nameField(), nav));
  }

  // --- Online ---

  private nameField(): HTMLElement {
    const input = h('input', 'text-input');
    input.type = 'text';
    input.maxLength = MAX_NAME;
    input.value = this.name;
    input.placeholder = 'Your name';
    input.setAttribute('aria-label', 'Your name');
    input.spellcheck = false;
    input.addEventListener('change', () => {
      this.name = cleanName(input.value);
      input.value = this.name;
      store(NAME_STORAGE_KEY, this.name);
      this.lobby?.setMine({ name: this.name });
    });
    return h('label', 'field', null, h('span', 'field-label', 'Your name'), input);
  }

  private onlineScreen(): HTMLElement {
    const host = h(
      'div',
      'choice-card',
      null,
      h('h3', '', 'Host a Room'),
      h('p', '', 'Get a code and a link to send. You pick the Map, the teams and any AI Fighters in the Lobby.'),
      button('cta', 'Create Room', () => {
        store(BROKER_STORAGE_KEY, this.broker.trim() || null);
        this.handlers.onCreateRoom(this.broker);
      }),
    );
    const code = h('input', 'text-input code-input');
    code.type = 'text';
    code.placeholder = 'ABC123 or a Room link';
    code.setAttribute('aria-label', 'Room code or link');
    code.autocomplete = 'off';
    code.spellcheck = false;
    code.value = this.joinText;
    code.addEventListener('input', () => (this.joinText = code.value));
    const form = h('form', 'join-form', null, code, h('button', 'cta secondary', 'Join'));
    (form.lastChild as HTMLButtonElement).type = 'submit';
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      store(BROKER_STORAGE_KEY, this.broker.trim() || null);
      this.handlers.onJoinRoom(code.value, this.broker);
    });
    const join = h('div', 'choice-card', null, h('h3', '', 'Join a Room'), h('p', '', 'Type the code your friend sent, or paste their link.'), form);

    const broker = h('input', 'text-input');
    broker.type = 'text';
    broker.placeholder = 'blank = public PeerJS broker, or https://host:port/path?key=…';
    broker.setAttribute('aria-label', 'Broker URL');
    broker.spellcheck = false;
    broker.value = this.broker;
    broker.addEventListener('input', () => (this.broker = broker.value));
    const advanced = h(
      'details',
      'advanced',
      null,
      h('summary', '', 'Advanced: broker'),
      broker,
      h('p', 'menu-help', 'The PeerJS server players meet through (only to connect; Matches run peer to peer). Everyone must use the same one; Room links carry it.'),
    );
    advanced.open = Boolean(this.broker);
    return this.card('Play Online', this.nameField(), h('div', 'choice-grid', null, host, join), advanced);
  }

  // --- Your look ---

  /**
   * Your look (a grid of heads) and build (Height and Weight sliders), for the Lobby.
   * A slider sends its value to the Lobby when let go (the Lobby redraws on every change, which would end a drag), and
   * meanwhile only moves its own number and your stored pick.
   */
  private lookControls(): { grid: HTMLElement; sliders: HTMLElement } {
    const grid = h('div', 'body-grid menu-scroll');
    const card = (b: BodyModelName): HTMLElement => {
      const label = BODY_LABELS[b];
      const c = button('body-card', '', () => {
        this.body = b;
        store(BODY_STORAGE_KEY, b);
        grid.querySelectorAll('.body-card').forEach((o) => o.setAttribute('aria-pressed', String(o === c)));
        this.lobby?.setMine({ body: b });
      });
      // The Invisible Man has no face to show.
      c.append(h('span', 'body-picture', null, b === 'invisible' ? h('span', 'body-unseen', '?') : thumbImage('', 'heads', b)), h('span', 'body-name', label));
      c.setAttribute('aria-pressed', String(b === this.body));
      c.setAttribute('aria-label', label);
      c.title = label;
      return c;
    };
    grid.append(...BODY_MODELS.map(card));
    const sizeSlider = (label: string, part: keyof Size) => {
      const input = h('input', 'size-slider');
      input.type = 'range';
      input.min = String(MIN_SIZE);
      input.max = String(MAX_SIZE);
      input.step = String(SIZE_STEP);
      input.value = String(this.size[part]);
      input.setAttribute('aria-label', label);
      const value = h('span', 'size-value', `×${this.size[part].toFixed(2)}`);
      input.addEventListener('input', () => {
        this.size = clampSize({ ...this.size, [part]: Number(input.value) });
        value.textContent = `×${this.size[part].toFixed(2)}`;
        store(SIZE_STORAGE_KEY, `${this.size.height},${this.size.thick}`);
      });
      input.addEventListener('change', () => this.lobby?.setMine({ size: storedSize(this.size) }));
      return h('label', 'lb-row', null, h('span', 'field-label', label), input, value);
    };
    const sliders = h('div', '', null, sizeSlider('Height', 'height'), sizeSlider('Weight', 'thick'));
    sliders.title = 'Height lengthens your body and your Weapon; weight widens you. Taller reaches further, wider is harder to miss and takes more room.';
    return { grid, sliders };
  }

  // --- How to Play ---

  private controlsScreen(): HTMLElement {
    const body = isTouchDevice()
      ? h('p', 'menu-help big', TOUCH_HELP)
      : h('dl', 'keys', null, ...KEYS.flatMap(([k, what, special]) => [h('dt', '', null, ...k.split(' + ').map((x) => h('kbd', '', x))), special === undefined ? h('dd', '', what) : h('dd', 'special-line', null, iconSpan('special-icon', specialIcon(special)), h('span', '', what))]));
    const tips = h(
      'ul',
      'tips',
      null,
      h('li', '', 'A Block stops an Attack only from its Direction: watch the Wind-up, then answer it.'),
      h('li', '', 'Hold attack during Recovery to Chain straight into the next swing.'),
      h('li', '', 'A Kick knocks down a Fighter who moves into it, and only shoves one who stands still.'),
      h('li', '', 'A Fighter knocked or thrown into a wall is slammed by it: extra damage, whatever sent it there.'),
      h('li', '', 'A Whirlwind can be Blocked on its mirrored side, ducked when high, jumped when low, and is stopped by any Hit, dagger or Kick.'),
      h('li', '', 'Throwing Knives: a hit wounds and slows.'),
    );
    return this.card('How to Play', h('div', 'menu-scroll', null, body, h('h3', 'lb-heading', 'Tips'), tips));
  }

  // --- Connecting ---

  private connectingScreen(): HTMLElement {
    const { title, detail, code } = this.connecting;
    return h(
      'div',
      'menu-card narrow centre',
      null,
      h('div', 'spinner'),
      h('h2', 'card-title', title),
      code ? h('div', 'room-code', code) : null,
      h('p', 'menu-help', detail),
      button('ghost', 'Cancel', () => this.handlers.onLeaveLobby()),
    );
  }

  // --- Lobby ---

  private inviteBlock(): HTMLElement | null {
    if (!this.invite) return null;
    const { code, link } = this.invite;
    // Where the link cannot be copied for you (no clipboard here, as over plain http, or it was refused), it is shown to
    // copy by hand, and stays shown across the Lobby's redraws.
    const showLink = () => {
      this.linkShown = true;
      linkInput.classList.add('shown');
      linkInput.select();
    };
    const copy = button('ghost small', 'Copy link', () => {
      if (!navigator.clipboard) return showLink();
      void navigator.clipboard.writeText(link).then(() => (copy.textContent = 'Copied ✓'), showLink);
    });
    const linkInput = h('input', this.linkShown ? 'text-input link-input shown' : 'text-input link-input');
    linkInput.type = 'text';
    linkInput.readOnly = true;
    linkInput.value = link;
    linkInput.setAttribute('aria-label', 'Room link');
    linkInput.addEventListener('focus', () => linkInput.select());
    return h('div', 'invite', null, h('div', 'invite-code', null, h('span', 'field-label', 'Room code'), h('span', 'room-code', code)), h('div', 'invite-link', null, linkInput, copy));
  }

  private lobbyScreen(): HTMLElement {
    const lobby = this.lobby;
    if (!lobby?.state) return this.connectingScreen();
    const state = lobby.state;
    const title = this.inGame ? 'Match setup' : !lobby.online ? 'Sword' : lobby.isHost ? 'Your Room' : 'Room';
    const leaveLabel = this.inGame ? 'Back' : lobby.online ? (lobby.isHost ? 'Close Room' : 'Leave Room') : null;

    const me = lobby.me === null ? undefined : member(state, lobby.me);
    let status = '';
    const actions: HTMLElement[] = [];
    if (this.inGame) {
      if (lobby.isHost) {
        const problem = startProblem(state, false);
        status = problem ?? (lobby.online ? 'Restarting starts a fresh Match for everyone with these settings.' : 'Restarting starts a fresh Match with these settings.');
        const restart = button('cta', 'Restart with these settings', () => this.handlers.onStart());
        restart.disabled = Boolean(problem);
        actions.push(restart);
      } else status = 'Only the host restarts the Match; your Weapon and Seat apply then.';
    } else if (!lobby.online) {
      const problem = startProblem(state, false);
      status = problem ?? '';
      const fight = button('cta', 'Fight', () => this.handlers.onStart());
      fight.disabled = Boolean(problem);
      actions.push(fight);
    } else if (lobby.isHost) {
      const problem = startProblem(state, true);
      status =
        state.members.length < 2 ? `Waiting for a player to join…${problem ? '' : ' Or start now against the AI.'}` : (problem ?? 'Everyone is ready.');
      const start = button('cta', 'Start Match', () => this.handlers.onStart());
      start.disabled = Boolean(problem);
      actions.push(start);
    } else {
      const ready = Boolean(me?.ready);
      status = state.playing ? (state.settings.format === 'Gauntlet' ? 'A Run is on: you join the next one.' : 'A Match is on: you join the next one.') : ready ? 'Waiting for the host to start…' : 'Say when you are ready.';
      const toggle = button(ready ? 'cta secondary' : 'cta', ready ? 'Not ready' : 'Ready', () => lobby.setMine({ ready: !ready }));
      actions.push(toggle);
    }
    const ctx = { tuning: this.tuning, lobby, inGame: this.inGame, played: this.arenaInPlay, dev: devMode() };
    const { figure, name, arms, match } = lobbyParts(ctx);
    // (In a Match both are the in-game menu's: Options there, and no Room to open.)
    const corner = this.inGame ? [] : [lobby.online ? null : button('ghost lb-online', 'Play Online', () => this.open('online')), button('ghost', 'Options', () => this.open('options'))];
    const head = h('header', 'lb-header', null, h('div', 'lb-title', null, leaveLabel ? this.backButton(leaveLabel) : null, h('h2', leaveLabel ? 'card-title' : 'card-title logo', title)), formatTabs(ctx), h('div', 'lb-header-end', null, this.inviteBlock(), ...corner));
    const go = h('div', 'lb-go', null, status ? h('p', 'lb-status', status) : null, ...actions);
    // Watching (no Member of your own here): nothing of yours to show or pick.
    if (!me) return h('div', 'lb-stage lb-stage-watching', null, head, this.messageLine(), h('div', 'lb-right', null, match, go));
    const { grid, sliders } = this.lookControls();
    sliders.className = 'lb-build';
    const look = h('div', 'lb-look', null, name, grid);
    return h('div', 'lb-stage', null, figure, head, this.messageLine(), h('div', 'lb-you', null, arms, sliders), look, h('div', 'lb-right', null, match, go));
  }

  // --- In-game menu ---

  private pauseScreen(): HTMLElement {
    const lobby = this.lobby;
    const online = Boolean(lobby?.online);
    const host = lobby?.isHost ?? true;
    const nav = h('nav', 'menu-nav compact', null, this.navItem('Resume', 'Back to the fight (Esc)', () => this.handlers.onResume(), 'primary'));
    const run = lobby?.state?.settings.format === 'Gauntlet';
    const restart = run
      ? this.navItem('Restart', online ? 'A new Run for everyone, on the next seed' : 'A new Run, on the next seed', () => this.handlers.onStart())
      : this.navItem('Restart Match', online ? 'A fresh Match for everyone, same settings' : 'Start over, same settings', () => this.handlers.onStart());
    if (host) nav.append(restart);
    if (lobby) nav.append(this.navItem('Match setup', host ? 'Your look, Weapons, Map, teams, AI — then restart' : 'Your look, Weapon and Seat for the next Match', () => this.open('lobby')));
    nav.append(this.navItem('How to Play', 'Controls and tips', () => this.open('controls')));
    nav.append(...this.settingItems().filter((e) => e !== null));
    if (online && host) nav.append(this.navItem('Back to Lobby', 'End the Match for everyone, keep the Room', () => this.handlers.onBackToLobby()));
    const leave = !online ? 'Quit to menu' : host ? 'Close Room' : 'Leave Room';
    nav.append(this.navItem(leave, online ? 'Everyone else is told you left' : 'Leave this Skirmish', () => this.handlers.onQuit(), 'danger'));
    const settings = lobby?.state?.settings;
    const where = settings ? `${arenaLabel(this.arenaInPlay ?? settings.arena)} · ${settings.format === 'Gauntlet' ? FORMAT_LABELS.Gauntlet : `Best of ${settings.bestOf}`}. ` : '';
    const note = h('p', 'menu-help', where + (online ? 'Online Matches keep running while this menu is open.' : 'The Match waits for you.'));
    return h('div', 'menu-card narrow pause', null, h('h2', 'card-title', online ? 'Match menu' : 'Paused'), this.messageLine(), note, nav, this.inviteBlock());
  }
}

/** The sound a click on button (or link) `b` makes: a Back button's, a toggle's or a picture card's own, a main button's blade drawn, else a click. */
export function clickSound(b: Element): UiSound {
  if (b.classList.contains('back-button')) return 'back';
  if (b.hasAttribute('aria-pressed') || b.classList.contains('body-card')) return 'toggle';
  if (b.classList.contains('cta') && !b.classList.contains('secondary')) return 'start';
  return 'click';
}
