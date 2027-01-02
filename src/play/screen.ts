/**
 * The game route's screens (docs/plans/refactor.md, Stage 5). The game shows exactly one at a time; `startGame` holds it as
 * `Screen` and hands each frame to it. What each one is, and the state only it keeps:
 *
 * - **menu**: no Match. The title, online, Character, Lobby and connecting menus (`Menu`) over the scene behind them
 *   (`MenuScene`: the Lobby's Fighters, or a plain Duel, in the Library). A Lobby may be open (`LobbyFlow`: a Skirmish's or a
 *   Room's), or a Room being created or joined (its `attempt`).
 * - **loading**: the Lobby started a Match and it is being built behind its loading bar (a Random Map, a Run's first Floor, a
 *   Battle's armies): `LobbyFlow.playing` is its generation, and nothing ticks or draws but the menu scene under the bar. A
 *   restart passes through here too: the Match it replaces stops first.
 * - **duel**: a Match of Duels (`DuelScreen`), offline against the AI or online through a Rollback session. Its driver, names
 *   and Bodies, its Tuning Data and the Arenas built ahead for it, the announcer, the Final Blow Shot (`inShot`), the shader
 *   warm-up's loading bar (`DuelWarm`) and the result banner (`resultAt`, `resultText`).
 * - **floor**: a Delver Run (`DuelScreen` with a `FloorScreen`): the same as a Duel, without the warm-up, plus the Floor's
 *   Crowd drawn as impostors behind its own loading bar (`FloorScreen`: the Crowd view, `settled`), the party's name tags,
 *   the party Fighter a fallen Player watches (`followed`) and the Run's results screen (`runResult`).
 * - **battle**: a Battle (`BattleMatch`): its driver, its `BattleScreen` (null while that code loads) and its result.
 *
 * All three draw with the same HUD (`hud.ts`), camera (`FollowCamera`) and overlays (`drawOverlays`).
 *
 * Over the three Match screens the in-game menu may be open (`menu.paused`: a Skirmish waits, an online Match runs on), as
 * may the big map (a Run's or a Battle's) and the inventory. They are not screens: the Match goes on drawing under them.
 */
import type { TuningData } from '../tuning';
import type { MatchState } from '../sim';
import type { LocalController } from '../controllers';
import { matchUiCues, type SimAudio, type UiSounds } from '../audio';
import type { Renderer } from '../render/renderer';
import type { CameraShake } from '../render/cameraShake';
import type { FirstPersonView } from '../render/firstPerson';
import type { Lobby } from '../lobby';
import type { ArenaWorlds } from './arenaWorlds';
import type { MatchDriver } from './driver';
import type { Hud } from './hud';
import type { Menu } from './menu';
import type { InventoryScreen } from './inventoryScreen';
import { alliesOf } from './allyView';
import { delverContextOf } from './inventoryView';
import type { PlayerTags } from './playerTags';
import type { DamageNumbers } from './damageNumbers';
import type { SpottedMarks } from './spottedMarks';
import type { FinalBlowShot } from './finalBlow';
import type { TouchInputBinding } from './touch';

/** What every screen draws with and plays through: made once by `startGame`, for the life of the page. */
export interface Shell {
  readonly container: HTMLElement;
  /** The Tuning Data as loaded (a Match plays with its own: `MatchScreen.tuning`). */
  readonly tuning: TuningData;
  readonly arenaWorld: ArenaWorlds;
  readonly renderer: Renderer;
  readonly audio: SimAudio;
  /** The interface's sounds: the menus', the inventory's, and those the Match's events call for (`matchUiCues`). */
  readonly ui: UiSounds;
  readonly local: LocalController;
  readonly hud: Hud;
  readonly menu: Menu;
  readonly inventoryScreen: InventoryScreen;
  readonly partyTags: PlayerTags;
  readonly damageNumbers: DamageNumbers;
  readonly spottedMarks: SpottedMarks;
  readonly shake: CameraShake;
  readonly firstPerson: FirstPersonView;
  readonly finalBlow: FinalBlowShot;
  readonly touchInput: TouchInputBinding | null;
}

/** What a Match's screen reads of the Lobby it was started from (`LobbyFlow`). */
export interface LobbyView {
  /** The Lobby the player is in, if any. */
  readonly lobby: Lobby | null;
  /** Remember the Arena being played, and name it in the in-game menu. */
  setPlayed(arena: string | null): void;
}

/** One rendered frame of a Match, as the loop stepped it. */
export interface Frame {
  readonly now: number;
  /** The last two Match states: the frame is drawn `accumulator / TICK_SECONDS` of the way from `prev` to `curr`. */
  readonly prev: MatchState;
  readonly curr: MatchState;
  readonly accumulator: number;
  /** Seconds since the last frame (capped). */
  readonly elapsed: number;
  /** A Skirmish paused by its in-game menu: nothing moves. */
  readonly frozen: boolean;
}

/** A screen with a Match on: the loop ticks its driver and hands it each new state and each frame. */
export interface MatchScreen {
  readonly kind: 'duel' | 'floor' | 'battle';
  readonly driver: MatchDriver;
  /** The Tuning Data the Match is played with (the Lobby's settings folded in, a Random Map's Layout). */
  readonly tuning: TuningData;
  /** The Final Blow Shot is playing: audio and impacts follow it rather than the live Match. */
  readonly inShot: boolean;
  /** When the result on screen gives way to the Lobby (`performance.now()` ms), or null; and what the Lobby then says. */
  resultAt: number | null;
  readonly resultText: string;
  /** The Match's first state, as it starts (null: an online one still connecting). */
  start(state: MatchState | null): void;
  /** Whether the Match waits behind its loading bar before its next Tick (`online`: it is played in a Room). */
  held(online: boolean, curr: MatchState): boolean;
  /** The driver advanced to `curr`. */
  tick(curr: MatchState): void;
  /** Once a frame, after the Ticks: put up a result that was waiting. */
  settle(now: number): void;
  draw(frame: Frame): void;
  /** The Match stops (`curr`: the last state shown). */
  leave(curr: MatchState): void;
}

export type Screen = { readonly kind: 'menu' } | { readonly kind: 'loading' } | MatchScreen;

/**
 * The sounds, sparks, camera jolts, damage numbers and spotted marks of a new Tick of the live Match. A combine of the local Player's that the
 * inventory screen's forge is showing (`InventoryScreen.holdsForge`) is left out: the forge plays its sound and float once it has shown the result.
 */
export function tickEffects(shell: Shell, match: MatchState, me: number, tuning: TuningData): void {
  const held = match.events.filter((e) => e.type === 'ItemCombined' && shell.inventoryScreen.holdsForge(e, me));
  const curr = held.length > 0 ? { ...match, events: match.events.filter((e) => !held.includes(e)) } : match;
  shell.audio.onMatchTick(curr, tuning);
  for (const cue of matchUiCues(curr.events, me, tuning)) shell.ui.cue(cue);
  shell.renderer.impacts.onTick(curr.tick, curr.duel);
  shell.renderer.restores.onTick(curr.tick, curr.events, curr.duel.fighters);
  shell.renderer.takePickups(curr.events, curr.delver?.pickups ?? []);
  shell.shake.onTick(curr.tick, curr.duel.events, me, curr.duel.fighters[me]?.position, curr.duel.fighters, tuning);
  shell.damageNumbers.onTick(curr.tick, curr.duel, me, curr.events);
  shell.spottedMarks.onTick(curr.tick, curr.duel, tuning);
}

/**
 * What every Match's screen draws over its frame, once the camera is placed: the damage numbers and spotted marks (not in `shot`, the Final Blow Shot), the local
 * Player's inventory if it is open (a Run's with its context, `delverContextOf`, and its AI allies', named by `nameOf`), and the touch controls' sheathe button as the Weapon is.
 */
export function drawOverlays({ renderer, damageNumbers, spottedMarks, inventoryScreen, touchInput }: Shell, curr: MatchState, me: number, tuning: TuningData, seconds: number, shot = false, nameOf: (fighter: number) => string = (f) => `Ally ${f + 1}`): void {
  const project = (p: { readonly x: number; readonly y: number; readonly z: number }) => renderer.toScreen(p);
  damageNumbers.root.hidden = spottedMarks.root.hidden = shot;
  damageNumbers.update(seconds, project);
  spottedMarks.update(seconds, curr.duel, tuning, project);
  const mine = curr.duel.fighters[me];
  if (touchInput) touchInput.sheathed = mine?.sheathed ?? false;
  if (!inventoryScreen.open) return;
  const delver = delverContextOf(curr, tuning, me);
  inventoryScreen.update(mine, tuning, delver, alliesOf(curr, tuning, me, delver, nameOf));
}
