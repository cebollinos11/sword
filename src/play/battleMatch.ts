/**
 * A Battle on the game route (docs/plans/big-battle.md; docs/plans/refactor.md, Stage 5): starting it from the Lobby (`beginBattle`), and the
 * screen the loop hands its Ticks and frames to. Its `BattleScreen` (loaded on demand) bakes the soldiers' impostors before the first Tick,
 * then draws it and its HUD, banners and results.
 */
import { ARENA_SEED_RANGE, battleNameFor, TICK_SECONDS, type MatchState } from '../sim';
import type { TuningData } from '../tuning';
import { createBattlePilot } from '../controllers';
import { lobbyLineup, runTuning, type Lobby, type LobbyState } from '../lobby';
import { BATTLE_INPUT_DELAY, BATTLE_MAX_INPUT_DELAY, createRollbackSession, mainThreadLag } from '../net';
import { devBattlePilot } from '../devMode';
import { playerInBattle, type MatchDriver } from './driver';
import { playerVsPlayer } from './online';
import { playersBySlot } from './battleHud';
import type { BattleScreen } from './battleScreen';
import type { LoadingBar } from './loadingBar';
import { tickEffects, type Frame, type LobbyView, type MatchScreen, type Shell } from './screen';

/** How long a Battle's results screen stays up before the Lobby returns (seconds, cosmetic). */
const BATTLE_RESULT_SECONDS = 8;

/** How long a message waits on this page's main thread, for the online sessions' pongs (the CPU part of the ping). */
const lag = () => mainThreadLag.estimate;

/**
 * Start Battle `s.generation` of Lobby `l`: each Player's Fighter in their Team's army on a fresh Battlefield, with their Weapon and Body. A
 * host with nobody else plays it here; with other Players it runs in a Rollback session (every peer steps the same Battle, as for a Duel or
 * a Run), the host choosing the Battlefield's seed. `bar` is the loading bar already up; it comes down once the impostors are baked. Null
 * (and the bar down) if a guest has no link to the host.
 */
export function beginBattle(shell: Shell, flow: LobbyView, l: Lobby, s: LobbyState, bar: LoadingBar): BattleMatch | null {
  const { tuning } = shell;
  const { lineup, weapons: picks, names: playerNames, bodies: playerBodies, members } = lobbyLineup(s);
  // The Lobby's army size and hit rate folded in; every peer builds the same from the host's Lobby.
  const battleTuning = runTuning(tuning, s.settings);
  flow.setPlayed(null);
  const pilot = devBattlePilot();
  // The Lobby's map: a hand-built one by name, else the open field of the host's seed.
  const seed = Math.floor(Math.random() * ARENA_SEED_RANGE);
  const arena = battleNameFor(s.settings.battle?.map !== undefined && Object.hasOwn(tuning.battle.maps, s.settings.battle.map) ? s.settings.battle.map : undefined, seed);
  let d: MatchDriver;
  if (members.length <= 1) {
    d = playerInBattle(battleTuning, { weapon: picks[0]!, seed, arena, team: lineup[0]!.team === 1 ? 1 : 0, ...(lineup[0]!.size ? { size: lineup[0]!.size } : {}), ...(pilot ? { pilot: createBattlePilot(battleTuning, pilot) } : {}) });
  } else {
    const me = members.indexOf(l.me!);
    let session;
    if (l.isHost) {
      const guests = members.slice(1).map((id) => l.matchTransport(s.generation, id));
      // A Battle's Tick costs many times a Duel's, and so does every Tick a Rollback re-simulates: the Input Delay lets the other Players'
      // Intents arrive before the Tick they are for (ADR 0025), and it adapts to the link above that (ADR 0030).
      session = createRollbackSession({ role: 'host', guests, tuning: battleTuning, weapon: picks[me]!, match: { bestOf: 1, format: 'Battle', seed, arena }, lineup, inputDelay: BATTLE_INPUT_DELAY, maxInputDelay: BATTLE_MAX_INPUT_DELAY, lag });
    } else {
      const transport = l.matchTransport(s.generation, 0);
      if (!transport) {
        bar.dispose();
        return null;
      }
      session = createRollbackSession({ role: 'guest', transport, tuning: battleTuning, weapon: picks[me]!, inputDelay: BATTLE_INPUT_DELAY, maxInputDelay: BATTLE_MAX_INPUT_DELAY, lag });
    }
    // Dev mode only: this peer's Fighter on a Battle autopilot (`?dev=1&battlePilot=Hard`), for the browser check.
    const battlePilot = pilot ? createBattlePilot(battleTuning, pilot) : null;
    d = playerVsPlayer(session, playerNames, battlePilot ?? undefined);
  }
  // By Fighter slot: a Battle's Lineup names only its Players, in the Pool's first slots.
  return new BattleMatch(shell, flow, d, battleTuning, playersBySlot(lineup, playerBodies), playersBySlot(lineup, playerNames), bar);
}

export class BattleMatch implements MatchScreen {
  readonly kind = 'battle';
  /** (A Battle has no Final Blow Shot.) */
  readonly inShot = false;
  resultAt: number | null = null;
  resultText = '';
  /** Its screen: null while its code loads. */
  private battle: BattleScreen | null = null;
  private left = false;

  constructor(
    private readonly shell: Shell,
    private readonly flow: LobbyView,
    readonly driver: MatchDriver,
    readonly tuning: TuningData,
    /** Each Fighter slot's chosen Body and name tag. */
    private readonly chosen: (string | undefined)[],
    private readonly tagged: (string | undefined)[],
    private readonly bar: LoadingBar,
  ) {}

  /** The Battle's impostors are baked and its shaders warmed: it may tick. */
  get ready(): boolean {
    return this.battle?.ready ?? false;
  }

  start(state: MatchState | null): void {
    const { shell } = this;
    // Face the way the local Fighter does.
    const f = state?.duel.fighters[this.driver.localFighter];
    if (f) shell.local.setYaw(f.facing);
    shell.hud.hide();
    void import('./battleScreen').then(({ BattleScreen }) => {
      if (this.left) {
        this.bar.dispose();
        return;
      }
      this.battle = new BattleScreen(shell.container, shell.renderer, this.tuning, shell.local, this.chosen, this.tagged, this.bar, (cue) => shell.audio.playCue(cue), shell.firstPerson);
    });
  }

  /**
   * Waits until its impostors are baked and its shaders warmed. One online with no state yet is never held: its peers connect in `tick`,
   * and the Battle's warm-up waits for a first state to draw (else the bar would wait on the connection and the connection on the bar, for good).
   */
  held(): boolean {
    return !this.battle?.ready && this.driver.state != null;
  }

  tick(curr: MatchState): void {
    tickEffects(this.shell, curr, this.driver.localFighter, this.tuning);
    this.present(curr);
  }

  /** A Battle's new Tick: its banners, and once it is over its results screen, then the Lobby. */
  present(match: MatchState): void {
    const battle = this.battle;
    const r = battle?.present(match, this.driver.localFighter);
    if (!r || !battle) return;
    // Online the host decides when the Lobby returns (its Lobby message takes every guest back; a guest closing its session first
    // would look to the host like a Player leaving): the results wait on a guest.
    const lobby = this.flow.lobby;
    const waits = lobby?.online === true && !lobby.isHost;
    this.resultText = battle.showResults(r, waits ? 'Back to the Lobby when the host returns.' : `Back to the Lobby in ${BATTLE_RESULT_SECONDS} seconds.`);
    this.resultAt = waits ? null : performance.now() + BATTLE_RESULT_SECONDS * 1000;
  }

  settle(): void {}

  draw({ prev, curr, accumulator, elapsed, frozen }: Frame): void {
    this.battle?.draw(prev, curr, this.driver.localFighter, Math.min(1, accumulator / TICK_SECONDS), frozen ? 0 : elapsed, this.driver.ping ?? null);
  }

  leave(): void {
    this.left = true;
    this.battle?.dispose();
    this.battle = null;
    this.driver.close?.();
  }
}
