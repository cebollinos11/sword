/**
 * A Match of Duels, or a Delver Run, on the game route (docs/plans/refactor.md, Stage 5): starting it from the Lobby (`beginDuel`:
 * against the AI here, or a Rollback session with the other Players), and what the loop draws and announces while it is on. The
 * camera follows the local Fighter (or, once it has fallen with its team still fighting, stays with its body a while, the Fall Shot,
 * then orbits the fight), the HUD shows every
 * Fighter's HP and the team score, and the last Fighter's fall cuts to the Final Blow Shot. A Run adds its Floor's Crowd and
 * party (`FloorScreen`) and its results screen.
 */
import { floorOf, forceFeatures, type ForcedFeatures } from '../sim/delver';
import { inDuel, inventorySees, parseGeneratedName, runSeed, secondsToTicks, traitorOf, TICK_SECONDS, type MatchState, type SimState } from '../sim';
import type { TuningData } from '../tuning';
import { Vector3 } from 'three';
import { firstPersonBlocked } from '../render/firstPerson';
import { BindCamera } from '../render/bindCamera';
import { FallShot } from '../render/fallShot';
import { FovShift } from '../render/fovShift';
import { cameraForHeight, placeOrbitCamera, placeShotCamera, placeThirdPersonCamera } from '../render/thirdPersonCamera';
import { pickupViews, type PickupView } from '../render/pickupView';
import { footstepReadout } from '../render/footstepRings';
import type { HeardStep } from '../audio';
import { createDelverPilot, createTraitorPilot } from '../controllers';
import { bossesBeaten } from '../sim/delverRun';
import { lobbyLineup, runTuning, type Lobby, type LobbyState } from '../lobby';
import { BATTLE_INPUT_DELAY, BATTLE_MAX_INPUT_DELAY, DUEL_MAX_INPUT_DELAY, createRollbackSession, mainThreadLag } from '../net';
import { devAutopilot, devDelverStart, devImmortal, devRunRelics, devRunXp } from '../devMode';
import { warmArena, arenaToWarm, floorsAhead } from './arenaWorlds';
import { playerVsAi, type MatchDriver } from './driver';
import { playerVsPlayer } from './online';
import { delverContextOf } from './inventoryView';
import { playerName, runBuilds } from './runBuilds';
import { floorFade, playerResults, runResultLine, traitorWatchLine, type RunResult } from './hud';
import { MatchAnnouncer } from './announcer';
import { LoadingBar, WARM_UP_DETAIL } from './loadingBar';
import { fighterBodies, fightCentre, lerpPosition } from './framing';
import { FloorScreen } from './floorScreen';
import { TraitorChoice } from './traitorChoice';
import { tickEffects, type Frame, type LobbyView, type MatchScreen, type Shell } from './screen';

/** How long the final result stays on screen before the Lobby returns (seconds, cosmetic). */
const RESULT_SECONDS = 2.5;
/** How long a Run's results screen stays up, after its Final Blow Shot, before the Lobby returns (seconds, cosmetic). */
const RUN_RESULT_SECONDS = 6;
/** Online: how long after a Match ends a fresh one starts (part of the Match options, so both peers agree). */
const REMATCH_SECONDS = 5;
/** How long a Duel's shader warm-up may take before its loading bar goes up (ms): shorter is done before anyone would notice. */
const DUEL_BAR_DELAY_MS = 150;
/** A Floor holding a prisoner: its banner's line under the Floor line (flashing 3 times, 1.5 s), and how long the banner stays. */
const PRISONER_LINE = 'A prisoner is held on this floor';
const PRISONER_BANNER_SECONDS = 4;

/** How long a message waits on this page's main thread, for the online sessions' pongs (the CPU part of the ping). */
const lag = () => mainThreadLag.estimate;

/** Scratch for the camera's direction each frame. */
const cameraDir = new Vector3();

/** Seeds a fresh Match (outside the Simulation, so Math.random is fine). */
function randomSeed(): number {
  return (Math.random() * 0x7fffffff) | 0;
}

/**
 * Compile the shaders a Duel on `arena` may come to draw (`Renderer.warmUp`) before it starts, else its first Hit's blood
 * hitches as they compile. A Duel played here waits for them (`held`). The loading bar goes up only if it takes a
 * while: after the first Match they are all compiled already, and the bar would only flash.
 */
class DuelWarm {
  private bar: LoadingBar | null = null;
  private readonly shown: ReturnType<typeof setTimeout>;
  /** Warmed, or dropped. */
  done = false;

  constructor(shell: Shell, arena: string) {
    this.shown = setTimeout(() => {
      this.bar = new LoadingBar(shell.container, 'Entering the arena');
      this.bar.set(0.5, WARM_UP_DETAIL);
    }, DUEL_BAR_DELAY_MS);
    void shell.renderer.warmUp(arena).then(() => {
      if (this.done) return;
      clearTimeout(this.shown);
      this.bar?.finish();
      this.done = true;
    });
  }

  /** Stop waiting (the Match stopped): the bar comes down at once. */
  drop(): void {
    if (this.done) return;
    clearTimeout(this.shown);
    this.bar?.dispose();
    this.done = true;
  }
}

/** Dev mode only: a Feature Run's choices (the Options' "Feature Run (dev)"): the free Brushes it forces, and its start Floor (from 1). */
export interface FeatureRun {
  readonly forced: ForcedFeatures;
  readonly start: number;
}

/**
 * Start Match `s.generation` of Lobby `l` on `arena`, a Match of Duels or a Run: against the AI here, or through a Rollback session with
 * the other players (the host links to every guest; a guest to the host). `gallery`: the Set Piece Gallery's Lobby; `featureRun`: a
 * dev Feature Run's choices (a solo Run only). Null if a guest
 * has no link to the host.
 */
export function beginDuel(shell: Shell, flow: LobbyView, l: Lobby, s: LobbyState, arena: string, gallery: boolean, featureRun: FeatureRun | null = null): DuelScreen | null {
  const { lineup, weapons: picks, names: playerNames, bodies: playerBodies, members } = lobbyLineup(s);
  const match = { bestOf: s.settings.bestOf, arena, seed: randomSeed(), ...(s.settings.format === 'Gauntlet' ? { format: 'Gauntlet' as const } : {}) };
  const run = match.format === 'Gauntlet';
  // Every peer builds a Random Map from its name; the Tuning Data hash then covers the Arena too.
  // A dev Feature Run (solo only) forces its free Brushes into every Hall that may take them.
  const baseTuning = runTuning(shell.arenaWorld(arena).tuning, s.settings);
  const matchTuning = run && featureRun ? forceFeatures(baseTuning, featureRun.forced) : baseTuning;
  // ...and its Floors are drawn as dealt under that, not the game's own Tuning Data.
  shell.arenaWorld.forRun(run && featureRun ? matchTuning : null);
  flow.setPlayed(arena);
  // A Run warms its shaders behind its own bar, once its Floor's impostors are baked (`FloorScreen.drawCrowd`).
  const warm = run ? null : new DuelWarm(shell, arena);
  const screen = (driver: MatchDriver) => new DuelScreen(shell, flow, driver, matchTuning, playerNames, playerBodies, run, warm);
  if (members.length <= 1) {
    // A Skirmish, or a host playing the AIs alone while the Room waits for a player.
    // In dev mode a Run may start deeper in (`?dev=1&delverStart=F`), for tuning: only a Run stepped here, never an online one.
    // ...and the player's Fighter may be on the Delver pilot (`?dev=1&autopilot=1`), to check a Run in a headless browser.
    // ...or be the Set Piece Gallery (the Options' dev button), one Floor from Floor 1.
    // ...or be a Feature Run (the Options' dev button), from the Floor it picked.
    const isGallery = run && gallery;
    const start = run && featureRun ? (featureRun.start > 1 ? { delverStart: featureRun.start } : {}) : devDelverStart();
    return screen(playerVsAi(matchTuning, { lineup, weapon: picks[0]!, ...match, ...(isGallery ? { delverGallery: true as const, ...devRunRelics() } : run ? { ...start, ...devRunRelics() } : {}), ...(run && devAutopilot() ? { autopilot: true } : {}), ...(run && devImmortal() ? { immortal: true } : {}), ...(run ? devRunXp() : {}) }));
  }
  const me = members.indexOf(l.me!);
  const weapon = picks[me]!;
  // A Run's Floor with its Warbands costs a Battle's Tick, and so does every Tick a Rollback re-simulates (docs/plans/delver.md, Stage 3:
  // a Rollback's p99 was 11.6 ms with Warbands): it takes a Battle's Input Delay. Each peer's own (peers need not agree), from the Lobby's Format.
  const inputDelay = run ? BATTLE_INPUT_DELAY : 0;
  // Either adapts to the link above that (ADR 0030): a bad one gets a few Ticks more, so the peers stop rolling back on every Intent.
  const maxInputDelay = run ? BATTLE_MAX_INPUT_DELAY : DUEL_MAX_INPUT_DELAY;
  let session;
  if (l.isHost) {
    // A guest who left between the start and now gets an AI in their place from the first Tick.
    const guests = members.slice(1).map((id) => l.matchTransport(s.generation, id));
    // Duels restart on their own; a Run has no Rematch (the host starts the next one from the in-game menu).
    const rematch = run ? {} : { rematchTicks: secondsToTicks(REMATCH_SECONDS) };
    session = createRollbackSession({ role: 'host', guests, tuning: matchTuning, weapon, match: { ...match, ...rematch }, lineup, inputDelay, maxInputDelay, lag });
  } else {
    const transport = l.matchTransport(s.generation, 0);
    if (!transport) return null;
    session = createRollbackSession({ role: 'guest', transport, tuning: matchTuning, weapon, inputDelay, maxInputDelay, lag });
  }
  // Dev mode only: this peer's Fighter on the Delver pilot too (`?dev=1&autopilot=1`), for the two-browser check of a Run.
  const autopilot = run && devAutopilot();
  // (A traitor's, its slot on Team 1, is the traitor pilot: docs/plans/delver.md, Stage 8a.)
  const delverPilot = () => {
    const party = createDelverPilot(matchTuning, 'Hard', { walk: inputDelay > 0 });
    const traitor = createTraitorPilot(matchTuning, 'Hard', { walk: inputDelay > 0 });
    return { intent: (state: SimState, fighter: number) => (state.fighters[fighter]?.team === 1 ? traitor : party).intent(state, fighter) };
  };
  const pilot = autopilot ? delverPilot() : undefined;
  return screen(playerVsPlayer(session, playerNames, pilot));
}

export class DuelScreen implements MatchScreen {
  readonly kind: 'duel' | 'floor';
  inShot = false;
  resultAt: number | null = null;
  resultText = '';
  /** A Run that ended, its results screen not shown yet (it waits for the Final Blow Shot). */
  private runResult: RunResult | null = null;
  private readonly announcer = new MatchAnnouncer();
  private readonly bindCamera = new BindCamera();
  private readonly fallShot = new FallShot();
  private readonly fovShift = new FovShift();
  /** The Arenas built ahead for the Match (`warmNextArena`). */
  private readonly warmed = new Set<string>();
  /** The Floors whose drawn models were built ahead during the descent onto them (`prepareDescent`). */
  private readonly prepared = new Set<string>();
  /** A Run's Floor: its Crowd, its party. Null in a Match of Duels. */
  private readonly floor: FloorScreen | null;
  /** A Delver traitor's choice of what it comes back as, and the view of its next takeover (docs/plans/delver.md, Stage 8a); made on its first frame as one. */
  private traitorChoice: TraitorChoice | null = null;
  private readonly onKey = (e: KeyboardEvent): void => {
    if (!e.repeat) this.traitorChoice?.key(e.code);
  };

  constructor(
    private readonly shell: Shell,
    private readonly flow: LobbyView,
    readonly driver: MatchDriver,
    readonly tuning: TuningData,
    private readonly names: readonly string[] | null,
    private readonly bodies: readonly string[] | null,
    run: boolean,
    /** A Duel's shaders warming up, with the loading bar over it once it takes a while (none in a Run). */
    private readonly warm: DuelWarm | null,
  ) {
    this.kind = run ? 'floor' : 'duel';
    this.floor = run ? new FloorScreen(shell, tuning, names, driver) : null;
    if (run) addEventListener('keydown', this.onKey);
  }

  start(state: MatchState | null): void {
    if (state) this.present(state, this.driver.localFighter);
  }

  /** A Run or a Duel played here waits until its shaders are warmed (online the Match is already ticking on every peer, so it runs on). */
  held(online: boolean, curr: MatchState): boolean {
    if (online) return false;
    return (curr.delver !== undefined && !(this.floor?.settled ?? false)) || (this.warm !== null && !this.warm.done);
  }

  tick(curr: MatchState): void {
    const { shell } = this;
    const me = this.driver.localFighter;
    if (shell.finalBlow.record(curr, shell.local.yaw) && !this.inShot) {
      // The last Fighter of a Team fell: cut to the Final Blow Shot, which replays from a moment before.
      this.inShot = true;
      shell.hud.cinematic(true);
      shell.audio.seek(shell.finalBlow.startTick!);
      shell.audio.setSpeed(shell.tuning.camera.finalBlowSpeed);
      shell.renderer.impacts.seek(shell.finalBlow.startTick!);
      shell.renderer.restores.seek(shell.finalBlow.startTick!);
      shell.shake.seek(curr.tick);
      shell.damageNumbers.seek(curr.tick);
      shell.spottedMarks.seek(curr.tick);
    }
    if (!this.inShot) tickEffects(shell, curr, me, this.tuning);
    this.present(curr, me);
    // A Run's Floors are `battle:delver<F>s<S>` names, not Maps a Lobby can move on from: the Run's own Map (its first Arena) is
    // what a restart follows on from (the next seed), else Retry would start a Match on a Floor's name, which Tuning Data does not hold.
    this.flow.setPlayed(curr.delver ? curr.config.arena : curr.arena);
    this.prepareDescent(curr);
    this.warmNextArena(curr);
  }

  settle(now: number): void {
    if (!this.runResult || this.inShot) return;
    const { hud } = this.shell;
    const lobby = this.flow.lobby;
    if (lobby?.online) {
      // Online the results stay up on every peer, the Match running on behind them, until the host starts the next Run or ends it.
      hud.showResults(this.runResult, lobby.isHost ? 'Esc: Restart for a new Run on the next seed, or Back to Lobby.' : 'Waiting for the host: a new Run, or back to the Lobby.');
    } else {
      hud.showResults(this.runResult);
      this.resultAt = now + RUN_RESULT_SECONDS * 1000;
    }
    this.runResult = null;
  }

  draw({ prev, curr, accumulator, elapsed, frozen }: Frame): void {
    const { shell, driver, floor } = this;
    const { renderer, local, menu, hud, tuning, firstPerson, shake, finalBlow, touchInput, damageNumbers, spottedMarks, audio, inventoryScreen } = shell;
    const matchTuning = this.tuning;
    const alpha = accumulator / TICK_SECONDS;
    // A fresh Duel resets the Fighters: don't interpolate across the swap.
    const before: SimState = prev.duelNumber === curr.duelNumber ? prev.duel : curr.duel;
    const me = driver.localFighter;
    const yaw = local.yaw;
    const shot = this.inShot ? finalBlow.frame(frozen ? 0 : elapsed) : null;
    if (this.inShot && !shot) this.endShot(curr);
    // A Delver traitor (docs/plans/delver.md, Stage 8a) wears the Soldier it took over, as everyone else sees it, not its own Body.
    const traitor = traitorOf(curr.config, me) >= 0;
    renderer.setPlayer(traitor ? -1 : me, menu.body);
    // The camera as last placed: a frame behind is fine for choosing what to label.
    const mine = curr.duel.fighters[me];
    const pickups: PickupView[] = mine
      ? pickupViews(curr.delver?.pickups ?? [], me, {
          at: renderer.camera.position,
          dir: renderer.camera.getWorldDirection(cameraDir),
          near: { x: mine.position.x, y: mine.y, z: mine.position.z },
        }, floor?.crateTops(curr) ?? false)
      : [];
    renderer.setPickups(pickups);
    renderer.setDelver(floor?.marks(curr, me) ?? null);
    renderer.setChosenBodies(fighterBodies(matchTuning, driver.lineup, this.bodies, curr));
    if (shot) {
      for (const m of shot.reached) {
        audio.onMatchTick(m, matchTuning, me);
        renderer.impacts.onTick(m.tick, m.duel);
        renderer.restores.onTick(m.tick, m.events, m.duel.fighters);
      }
      const { camera } = tuning;
      this.traitorChoice?.hide();
      this.bindCamera.reset();
      this.fallShot.update(0, null, renderer.camera, 0);
      renderer.shiftFov(this.fovShift.reset());
      firstPerson.reset();
      firstPerson.apply(renderer.camera, null, shot.centre, 0, 0);
      renderer.setFirstPerson(-1);
      placeShotCamera(renderer.camera, shot.centre, shot.yaw, camera.finalBlowDistance, camera.finalBlowHeight, renderer.collider);
      if (!floor || floor.drawCrowd(curr, shot.to, shot.alpha, 0)) renderer.render(shot.from, shot.to, shot.alpha, camera.finalBlowSpeed);
    } else {
      const fallen = curr.duel.fighters[me]?.death !== undefined;
      // A traitor watching (no Soldier taken over yet).
      const waiting = traitor && !inDuel(curr.duel.fighters[me]!);
      const spectating = (fallen || waiting) && curr.duel.duel.status === 'Fighting';
      // Its own Fighter just fell: the camera stays with the body a while before it goes on to anyone else.
      const falling = this.fallShot.update(frozen ? 0 : elapsed, curr.duel.duel.status === 'Fighting' ? (mine ?? null) : null, renderer.camera, tuning.camera.fallSeconds);
      // In a Run, a watcher follows one living party Fighter, the next once it falls, orbiting it (turned with the mouse).
      const followed = floor ? floor.follow(spectating, curr, me) : -1;
      // A watching traitor: the cards to choose the enemy type it comes back as, then the Soldier it will take, marked, the camera on it.
      if (traitor && !this.traitorChoice) this.traitorChoice = new TraitorChoice(shell.container, renderer.scene, (troop) => local.askTroop(troop), (prefab) => floor?.portrait(prefab), { open: () => hud.openMap(), close: () => hud.closeMap(), map: hud.map });
      // A watching traitor picks the very Soldier it takes over next on the Floor Map.
      if (traitor) hud.map.onSoldier = (soldier) => local.askSoldier(soldier);
      const onTarget = this.traitorChoice?.update(matchTuning, before, curr, me, alpha, frozen ? 0 : elapsed, renderer.camera, yaw, renderer.collider, falling) ?? false;
      // Before the camera is placed: its collider keeps the near plane, as wide as the view, out of the walls.
      renderer.shiftFov(onTarget || followed >= 0 || spectating ? this.fovShift.reset() : this.fovShift.update(frozen ? 0 : elapsed, mine, matchTuning, tuning.camera));
      if (onTarget) {
        // (The traitor's view placed the camera, and flies it itself.)
        this.fallShot.reset();
      } else if (falling) this.fallShot.place(renderer.camera, tuning.camera, mine!, lerpPosition(before, curr.duel, me, alpha), yaw, renderer.collider);
      else if (followed >= 0) placeOrbitCamera(renderer.camera, tuning.camera, lerpPosition(before, curr.duel, followed, alpha), yaw, renderer.collider);
      // Fallen while the team fights on: orbit the fight instead of staring at the floor.
      else if (spectating && fallen) placeOrbitCamera(renderer.camera, tuning.camera, fightCentre(before, curr.duel, alpha), yaw, renderer.collider);
      else if (spectating) placeOrbitCamera(renderer.camera, tuning.camera, fightCentre(before, curr.duel, alpha, 0), yaw, renderer.collider);
      else placeThirdPersonCamera(renderer.camera, cameraForHeight(tuning.camera, curr.duel.fighters[me]?.size?.height ?? 1), lerpPosition(before, curr.duel, me, alpha), yaw, local.pitch, renderer.collider);
      if (!falling) this.fallShot.settle(renderer.camera);
      // Its own Fighter in a Bind: swung round to the side of the two (first person stays in the head).
      if (onTarget || followed >= 0 || spectating) this.bindCamera.reset();
      else {
        this.bindCamera.update(frozen ? 0 : elapsed, before, curr.duel, me, alpha);
        this.bindCamera.apply(renderer.camera, tuning.camera, renderer.collider);
      }
      const feet = lerpPosition(before, curr.duel, me, alpha);
      // First person steps back out while the Fighter Whirlwinds, is knocked down, falls or is not its own (a traitor's Soldier, a watcher).
      const own = !spectating && followed < 0;
      firstPerson.update(frozen ? 0 : elapsed, !own || firstPersonBlocked(curr.duel.fighters[me]));
      firstPerson.apply(renderer.camera, own ? renderer.headOf(before, curr.duel, me, alpha) : null, feet, yaw, local.pitch, curr.duel.fighters[me]?.size?.height ?? 1);
      renderer.setFirstPerson(own && firstPerson.hidesBody ? me : -1);
      shake.update(frozen ? 0 : elapsed);
      shake.apply(renderer.camera, tuning.camera.shake);
      if (!floor || floor.drawCrowd(curr, curr.duel, alpha, frozen ? 0 : elapsed)) renderer.render(before, curr.duel, alpha);
    }
    if (touchInput) touchInput.sheathed = curr.duel.fighters[me]?.sheathed ?? false;
    if (floor) floor.tags(driver, curr, before, me, alpha, shot !== null);
    else shell.partyTags.root.hidden = true;
    // A watching traitor is told when it takes over its next Soldier (docs/plans/delver.md, Stage 8a).
    const watching = traitor && !shot ? traitorWatchLine(curr, me) : null;
    if (watching) hud.announce(watching, 0.3);
    hud.update(curr, { localFighter: me, lineup: driver.lineup, ping: driver.ping ?? null, tagged: driver.ping !== undefined && curr.delver !== undefined, names: this.names, tuning: matchTuning, project: (p) => renderer.toScreen(p), pickups });
    damageNumbers.root.hidden = shot !== null;
    damageNumbers.update(frozen ? 0 : elapsed, (p) => renderer.toScreen(p));
    spottedMarks.root.hidden = shot !== null;
    spottedMarks.update(frozen ? 0 : elapsed, curr.duel, matchTuning, (p) => renderer.toScreen(p));
    // The Warbands' view cones round the local Fighter (or the camera, for a traitor waiting for its next Soldier): a dev view, and what Thief's Goggles show.
    const goggles = mine?.inventory !== undefined && inventorySees(matchTuning, mine.inventory, 'viewCones');
    if ((menu.viewCones || goggles) && !shot) renderer.viewCones.update(curr.duel, matchTuning, mine?.position.x ?? renderer.camera.position.x, mine?.position.z ?? renderer.camera.position.z, mine?.size?.height, mine?.crouch);
    else renderer.viewCones.hide();
    // Each footstep the audio plays, as a ring where it fell, and the Crowd's footfalls a second (a dev view, docs/plans/footsteps.md, Stage 5).
    if (menu.footsteps && !shot) {
      audio.watchSteps(this.onStep);
      renderer.footstepRings.update(performance.now() / 1000);
      hud.setDevLine(footstepReadout(renderer.footstepRings.rate(), tuning.audio.steps.crowd.perSecond));
    } else this.stopSteps();
    // A Run's context for the inventory screen: its phase, whether the Floor is mapped, whether an ally has fallen, the party's XP and
    // why the local Fighter may not buy each Upgrade (undefined in a Duel).
    inventoryScreen.update(curr.duel.fighters[me], matchTuning, delverContextOf(curr, matchTuning, me));
  }

  leave(curr: MatchState): void {
    this.stopSteps();
    this.shell.renderer.shiftFov(0);
    removeEventListener('keydown', this.onKey);
    this.traitorChoice?.dispose();
    this.traitorChoice = null;
    this.shell.hud.map.onSoldier = () => undefined;
    this.floor?.leave();
    this.warm?.drop();
    this.driver.close?.();
    this.endShot(curr);
  }

  /** A footstep the audio heard, for the dev view's rings. */
  private readonly onStep = (step: HeardStep): void => this.shell.renderer.footstepRings.add(step);

  /** The footsteps' dev view off: nothing watched, drawn or read out. */
  private stopSteps(): void {
    this.shell.audio.watchSteps(null);
    this.shell.renderer.footstepRings.hide();
    this.shell.hud.setDevLine(null);
  }

  /** The Final Blow Shot ended (or was cut): back to the live Match's sounds and sparks. */
  private endShot(curr: MatchState): void {
    if (!this.inShot) return;
    const { hud, audio, renderer, shake, damageNumbers, spottedMarks } = this.shell;
    this.inShot = false;
    hud.cinematic(false);
    audio.setSpeed(1);
    audio.seek(curr.tick);
    renderer.impacts.seek(curr.tick);
    renderer.restores.seek(curr.tick);
    shake.seek(curr.tick);
    damageNumbers.seek(curr.tick);
    spottedMarks.seek(curr.tick);
  }

  /**
   * Build the next Arena ahead (`arenaToWarm`), with its navmesh for the Match's Tuning Data: an online Match's Rematch's while the result
   * shows, or a Run's next Floor's from its Floor's start, so the Tick that moves onto it (and any Rollback re-simulating it) only reads the cache.
   */
  private warmNextArena(match: MatchState): void {
    const name = arenaToWarm(match);
    if (name === null || this.warmed.has(name)) return;
    this.warmed.add(name);
    const t = this.tuning;
    const arenaWorld = this.shell.arenaWorld;
    // After this frame, so the result (or the new Floor) is on screen first.
    setTimeout(() => warmArena(arenaWorld, t, name), 0);
  }

  /**
   * While the party descends, once the screen is fully dark behind the card between Floors (its stats and its bar), do what the next
   * Floor's first frames would otherwise do with the party already on screen: build the next Floor's drawn model (`Renderer.prepareArena`),
   * then the Floor after it (`warmArena`, what `warmNextArena` would build on the next Floor's first Tick, which then finds it built), then
   * bake the Soldiers' looks of both not baked yet (`FloorScreen.prepare`). One step a frame, so the card's bar moves between them.
   */
  private prepareDescent(match: MatchState): void {
    const ahead = floorsAhead(match);
    if (!ahead || this.prepared.has(ahead.next) || floorFade(match, this.tuning) < 1) return;
    this.prepared.add(ahead.next);
    const { renderer, arenaWorld } = this.shell;
    const t = this.tuning;
    const { after } = ahead;
    setTimeout(() => {
      try {
        renderer.prepareArena(ahead.next);
      } catch (e) {
        // Built as before, as the next Floor is first drawn.
        console.error('Building the next Floor\'s model ahead failed', e);
      }
      setTimeout(() => {
        if (after !== null && !this.warmed.has(after)) {
          this.warmed.add(after);
          warmArena(arenaWorld, t, after);
        }
        void this.floor?.prepare(ahead.next);
      }, 0);
    }, 0);
  }

  private aimAtDuelStart(match: MatchState): void {
    const f = match.duel.fighters[this.driver.localFighter];
    if (f) this.shell.local.setYaw(f.facing);
  }

  /**
   * Announce what this Match state shows that is new (a Duel started or ended, the local Fighter
   * fell, the Match result), from the local player's team's side.
   * Read from the state, not the Tick's events: with Rollback the Tick carrying an event may only
   * ever have been re-simulated, and a Tick may be presented twice.
   */
  private present(match: MatchState, me: number): void {
    const { hud } = this.shell;
    const matchTuning = this.tuning;
    const driver = this.driver;
    const names = this.names;
    const myTeam = match.config.teams[me] ?? 0;
    const delver = match.delver;
    // The Bosses beaten are the Run's own count, from the RunEnd event the Match's events carry; `bossesBeaten` only when none was seen.
    const runEnd = match.events.find((e) => e.type === 'RunEnd');
    for (const e of this.announcer.update(match, me)) {
      if (e.type === 'DuelEnd') {
        // A Run's Duel ends only with the Run (a wipe, or the last Stairs): the results screen says so.
        if (delver) continue;
        hud.announce(e.winner === null ? 'Draw' : e.winner === myTeam ? 'Duel won' : 'Duel lost');
      } else if (e.type === 'Rested') {
        hud.announce('Rested', 1.5);
      } else if (e.type === 'Revived') {
        hud.announce('Revived', 1.5);
      } else if (e.type === 'BossBeaten') {
        hud.announce('Boss beaten', 2.5);
      } else if (e.type === 'LootDropped') {
        hud.announce('Loot dropped', 1.5);
      } else if (e.type === 'DuelStart') {
        const seed = parseGeneratedName(match.arena)?.seed;
        if (delver) {
          // A Floor holding a Prisoner Hall (docs/plans/prisoner.md) says so under the Floor line, flashing, for longer.
          const prisoner = Boolean(floorOf(this.tuning, match.duel.arena)?.plan.markers.prisoners?.length);
          const floorLine = `Floor ${delver.floor} / ${delver.floors}`;
          if (prisoner) hud.announce(floorLine, PRISONER_BANNER_SECONDS, PRISONER_LINE);
          else hud.announce(floorLine, 2.5);
          this.aimAtDuelStart(match);
          continue;
        }
        const title = e.duelNumber === 1 && match.matchNumber > 1 ? `Match ${match.matchNumber}` : `Duel ${e.duelNumber}`;
        // A Random Map's seed with each Match's first Duel, so a good one can be played again.
        hud.announce(e.duelNumber === 1 && seed !== undefined ? `${title} · seed ${seed}` : title, e.duelNumber === 1 && seed !== undefined ? 2.5 : 1.5);
        this.aimAtDuelStart(match);
      } else if (e.type === 'Fell') {
        hud.announce('You fell', 1.5);
      } else if (e.type === 'MatchEnd' && delver && match.status.status === 'Over') {
        // A Run's results screen follows the Final Blow Shot, if any (a Defeat has one), then the Lobby.
        const victory = e.winner === myTeam;
        const bossTotal = matchTuning.delver.warbands.filter((t) => t.boss).length;
        this.runResult = {
          victory,
          floors: delver.floors,
          reached: delver.floor,
          warbands: runEnd?.type === 'RunEnd' ? runEnd.warbands : delver.beaten + delver.wiped.length,
          ...(bossTotal > 0 && match.duel.crowd ? { bosses: runEnd?.type === 'RunEnd' ? runEnd.bosses : bossesBeaten(matchTuning.delver, delver, match.duel.crowd), bossTotal } : {}),
          seconds: (match.status.tick - delver.startTick) * TICK_SECONDS,
          seed: runSeed(match.config.arena),
          builds: runBuilds(match, (f) => playerName(driver.lineup ?? null, names, f), matchTuning),
          // Each Player's stats (the party's human slots, in order).
          players: playerResults(match, (f) => playerName(driver.lineup ?? null, names, f)),
          // Each traitor's kills and deaths (docs/plans/delver.md, Stage 8a): traitor j plays slot `teams.length + j`.
          ...(delver.traitors ? { traitors: delver.traitors.map((t, j) => ({ name: playerName(driver.lineup ?? null, names, match.config.teams.length + j), kills: t.kills, deaths: t.deaths })) } : {}),
        };
        this.resultText = runResultLine(this.runResult);
      } else if (e.type === 'MatchEnd') {
        const verdict = e.winner === myTeam ? 'Victory' : 'Defeat';
        const score = `${match.score[myTeam]} – ${match.score[1 - myTeam]}`;
        if (match.config.rematchTicks !== null) {
          // Online: a fresh Match follows on its own; the result stays up until it starts.
          hud.announce(`${verdict}  ${score}`, match.config.rematchTicks * TICK_SECONDS);
        } else {
          this.resultText = `${e.winner === myTeam ? 'You win' : 'You lose'}  ${score}`;
          hud.announce(verdict, RESULT_SECONDS);
          this.resultAt = performance.now() + RESULT_SECONDS * 1000;
        }
      }
    }
  }
}
