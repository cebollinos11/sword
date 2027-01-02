import { companionSlot, createMatch, hashValue, soldierBody, TICK_SECONDS, type MatchState, type SimState } from './sim';
import type { TuningData } from './tuning';
import { Vector3, type Camera } from 'three';
import { Renderer } from './render/renderer';
import { preloadBodiesInBackground, preloadBody } from './render/bodyModel';
import { CameraShake } from './render/cameraShake';
import { cameraSight } from './render/sight';
import { FIRST_PERSON_KEY, FirstPersonView } from './render/firstPerson';
import { arenaSurface, CHEST, createBrowserSound, UiSounds, type Ears } from './audio';
import { INVENTORY_LIST_KEY, LocalController } from './controllers';
import { createArenaWorlds } from './play/arenaWorlds';
import { PlayerTags } from './play/playerTags';
import { DamageNumbers } from './play/damageNumbers';
import { SpottedMarks } from './play/spottedMarks';
import { devDisarmKey, devGiant, devMode, devPrisoner, devRageKey, devSpeed } from './devMode';
import { onlyGiant, onlyPrisoner } from './sim/delver';
import { bindLocalInput } from './play/input';
import { bindGamepadInput } from './play/gamepad';
import { InventoryScreen } from './play/inventoryScreen';
import { bindTouchInput, isTouchDevice } from './play/touch';
import { mapKeyAction } from './play/floorMap';
import { companionBody, floorBodyOf } from './play/floorBodies';
import { Hud } from './play/hud';
import { Menu } from './play/menu';
import { LIGHT_PANEL_KEY, LightPanel } from './play/lightPanel';
import { FinalBlowShot } from './play/finalBlow';
import { LobbyFlow } from './play/lobbyFlow';
import { MenuScene } from './play/menuScene';
import { BattleMatch } from './play/battleMatch';
import type { MatchScreen, Screen, Shell } from './play/screen';
import { mainThreadLag, parseRoomInput } from './net';

/** Never simulate more than this many Ticks in one rendered frame (e.g. after a background tab). */
const MAX_TICKS_PER_FRAME = 8;
/** Dev mode only (`?dev=1&speed=N`): a solo Match's Tick rate multiplier (1 otherwise). */
const DEV_SPEED = devSpeed();
const ROOM_ROUTE = '#/room/';

const MENU: Screen = { kind: 'menu' };
const LOADING: Screen = { kind: 'loading' };

/**
 * The game route: owns the wall clock and the fixed-Tick loop, the pointer lock and the in-game menu, and the screen being shown
 * (`play/screen.ts` lists them). Each Tick the Local Controller's Intent goes to the Match's driver, which steps the Match (locally
 * against the AI, or through Rollback for online play); the screen gets each new state, and each frame to draw between the last two.
 * Behind the menus the scene shows the Lobby's Fighters (`MenuScene`); the Lobby and the Room, and which Match they start, are
 * `LobbyFlow`'s.
 */
export function startGame(container: HTMLElement, given: TuningData): void {
  // Dev mode only (docs/plans/prisoner.md): `prisoner=1` deals every Floor that may hold a Prisoner Hall with one.
  const caged = devPrisoner() ? onlyPrisoner(given) : given;
  const tuning = devGiant() ? onlyGiant(caged) : caged;
  /** The Tuning Data a Match on an Arena is played with, and a Random Map's Layout (`createArenaWorlds`). */
  const arenaWorld = createArenaWorlds(tuning);
  const renderer = new Renderer(container, tuning, arenaWorld);
  const { audio, music } = createBrowserSound(tuning.audio, tuning);
  /** The interface's sounds (docs/plans/ui-sounds.md): the menus' and the inventory's. */
  const ui = new UiSounds((cue) => audio.playCue(cue));
  renderer.onDaggerClatter = (point, look, arena) => {
    const surface = arenaSurface(arena);
    audio.playCue(look === 'card' ? { sound: 'Thunk', point, surface, look, at: point } : { sound: 'Clatter', point, surface, at: point });
  };
  renderer.onThrowableLodge = (point, look, arena) => {
    const surface = arenaSurface(arena);
    audio.playCue(look === 'fuma' ? { sound: 'FumaStrike', point, surface, lodge: true, at: point } : { sound: 'Thunk', point, surface, ...((look === 'spear' || look === 'card') && { look }), at: point });
  };
  renderer.onSplatter = (point, strength) => audio.playCue({ sound: 'Splatter', point, strength, at: point });
  const local = new LocalController();
  local.watchSight(cameraSight(renderer.camera));
  local.watchWeapons((weapon) => tuning.weapons[weapon]?.attacks);
  const lightPanel = new LightPanel(container, isTouchDevice());
  const mouseInput = bindLocalInput(local, renderer.canvas, { mouseLook: () => !inventoryScreen.open && !hud.map.open && !lightPanel.inHand });
  const touchInput = isTouchDevice() ? bindTouchInput(local, container) : null;
  /** Gamepad (Standard mapping: DualShock / Xbox): polled each frame into the same Local Controller. */
  const gamepadInput = bindGamepadInput(local, {
    onMenu: () => {
      if (match() && !menu.visible) openPause();
    },
  });
  /** Feeds the Local Controller only while a Match is on and the menu closed (mouse/keyboard, touch, gamepad). */
  const input = {
    set enabled(on: boolean) {
      mouseInput.enabled = on;
      if (touchInput) touchInput.enabled = on;
      gamepadInput.enabled = on;
    },
  };
  const hud = new Hud(container, tuning, () => openPause(), () => toggleMap());
  /** The inventory screen (`I`, or its touch button): render only, its clicks become the Local Controller's `equip` and `drop`. */
  const inventoryScreen = new InventoryScreen((place) => local.inventoryPlace(place), () => toggleInventory(), (upgrade, ally) => local.buyClick(upgrade, ally), (ref) => local.inventoryUse(ref), (combine) => local.inventoryCombine(combine), {
    cue: (cue) => audio.playCue(cue),
    // The local Player's own combine, held back until the forge showed it: its sound and float now.
    forged: (e) => {
      audio.playCue({ sound: 'Forge', failed: e.result === null, at: e.at });
      damageNumbers.forge(e);
    },
  }, (sound, item) => ui.play(sound, item), (slot, ally) => local.allyWield(slot, ally));
  hud.root.append(inventoryScreen.root);
  /** An online Delver Run's name tags over the party's other Players (docs/plans/delver.md, Stage 8), in Team 0's army colour; hidden in any other Match. */
  const partyTags = new PlayerTags(container, tuning.battle.soldier.colours, []);
  partyTags.root.hidden = true;
  /** Floating damage over a hurt Fighter (the Damage Numbers setting). */
  const damageNumbers = new DamageNumbers(container);
  const spottedMarks = new SpottedMarks(container);
  // What floats over the world goes under the HUD, and so under its inventory screen and Floor map.
  hud.root.before(partyTags.root, damageNumbers.root, spottedMarks.root);

  /** The screen being shown: the menus, a Match being built, or a Match. */
  let screen: Screen = MENU;
  /** The Match on screen, if any. */
  const match = (): MatchScreen | null => (screen.kind === 'menu' || screen.kind === 'loading' ? null : screen);
  /** What is drawn while no Match has a state: before the first one, and while an online one connects. */
  const noMatch: MatchState = createMatch(tuning, { bestOf: 1 });
  let prev: MatchState = noMatch;
  let curr: MatchState = prev;
  let accumulator = 0;
  let last = performance.now();
  /** The slow-motion replay of each Duel's final blow; while it plays, audio and impacts follow it rather than the live Match. */
  const finalBlow = new FinalBlowShot(tuning.camera);
  /** Jolts the player's camera on the Hits, Knockdowns and hurting Landings of the live Match (never during the Final Blow Shot). */
  const shake = new CameraShake();
  /** The first-person view (P toggles it; no touch button): render-only, so each Player chooses their own, online too. */
  const firstPerson = new FirstPersonView();
  /** When the in-game menu last opened because the mouse was freed (the Esc that freed it must not close it again). */
  let pausedAt = -Infinity;

  // Each Fighter speaks in the Voice of the Body it is drawn as, and each Crowd Soldier in its Troop's (docs/plans/voices.md).
  audio.setBodies({
    fighter: (i) => {
      // The Companion speaks on the Tick it is freed, before it is first drawn: its Body is its Troop's.
      const on = match();
      const m = on?.driver.state;
      if (on && m?.delver?.companion && i === companionSlot(m.config)) return companionBody(on.tuning, m.duel);
      return renderer.bodyOf(i);
    },
    soldier: (i) => {
      const on = match();
      const m = on?.driver.state;
      const crowd = m?.duel.crowd;
      if (!on || !m || !crowd || i >= crowd.alive.length) return undefined;
      return m.delver ? floorBodyOf(on.tuning, m.arena, crowd)(i) : soldierBody(on.tuning.battle, crowd, i);
    },
  });

  const menu = new Menu(container, tuning, {
    onSetPieceGallery: () => flow.setPieceGallery(),
    onFeatureRun: (run) => flow.featureRun(run),
    onCreateRoom: (broker) => void flow.createRoom(broker),
    onJoinRoom: (text, broker) => flow.joinRoomText(text, broker),
    onStart: () => flow.start(),
    onLeaveLobby: () => flow.leaveLobby(),
    onResume: resume,
    onBackToLobby: () => flow.lobby?.backToLobby(),
    onQuit: () => flow.quit(),
    onColliders(on) {
      renderer.setColliders(on);
    },
  }, (sound) => ui.play(sound), lightPanel);
  renderer.setColliders(menu.colliders);

  const shell: Shell = { container, tuning, arenaWorld, renderer, audio, ui, local, hud, menu, inventoryScreen, partyTags, damageNumbers, spottedMarks, shake, firstPerson, finalBlow, touchInput };
  const flow = new LobbyFlow(shell, {
    inMatch: () => match() !== null,
    enter,
    drop: () => dropMatch(LOADING),
    stop: stopMatch,
    resume,
  });
  const menuScene = new MenuScene(shell);

  // --- Matches ---

  /** Show Match `next`, just started: from its first state, or (online, still connecting) from nothing. */
  function enter(next: MatchScreen): void {
    dropMatch(next);
    const d = next.driver;
    // Fresh random Bodies for the AIs.
    renderer.recast();
    // (Closed first: a forge cut short gives the Controller its combine, which this Match must not see.)
    inventoryScreen.open = false;
    local.releaseAll();
    finalBlow.stop();
    hud.show();
    const start = d.state;
    // An online Match has no state until the peers connect; its first state then sounds.
    audio.seek(start ? start.tick - 1 : -1);
    renderer.impacts.seek(start?.tick ?? 0, true);
    shake.seek(start?.tick ?? 0);
    damageNumbers.seek(start?.tick ?? 0);
    spottedMarks.seek(start?.tick ?? 0);
    // Never draw the last Match while this one connects: a Delver Run's Floor Crowd view would be built from it, keeping its
    // party size for the whole new Run, and a Fighter past that size would be drawn as an empty Bubble slot (unseen, issue #161).
    prev = curr = start ?? noMatch;
    next.start(start);
    accumulator = 0;
    // A restart the host made while this player had the in-game menu open keeps it open.
    if (menu.paused) return;
    menu.hide();
    input.enabled = true;
  }

  /** Stop the Match on screen, if any (its screen, its driver, its result, its Final Blow Shot), and show `next`. */
  function dropMatch(next: Screen): void {
    match()?.leave(curr);
    finalBlow.stop();
    screen = next;
  }

  /** Stop the Match, if any, and its input: back to the menus. */
  function stopMatch(): void {
    dropMatch(MENU);
    inventoryScreen.open = false;
    input.enabled = false;
    local.releaseAll();
    if (document.pointerLockElement) document.exitPointerLock();
    hud.hide();
    partyTags.root.hidden = true;
  }

  /** The big map (`M`, or its touch button) over a live Run (its Floor) or Battle (its field), which keeps simulating; the mouse is freed while it is open and taken again on close, as the menu does. */
  function toggleMap(): void {
    if (!match() || menu.visible) return;
    if (hud.map.open) {
      hud.setMapOpen(false);
      if (!touchInput) resume();
    } else if (curr.delver || curr.config.format === 'Battle') {
      // (A Run's map shows only what the party has revealed; a Match of Duels has none.)
      if (inventoryScreen.open) toggleInventory();
      hud.setMapOpen(true);
      if (document.pointerLockElement) document.exitPointerLock();
    }
  }

  function openPause(): void {
    if (!match() || menu.paused) return;
    local.releaseAll();
    // (After the keys: a forge cut short gives the Controller its missed combine, which must still be sent.)
    inventoryScreen.open = false;
    hud.setMapOpen(false);
    input.enabled = false;
    if (document.pointerLockElement) document.exitPointerLock();
    menu.showPause(flow.lobby, flow.invite);
  }

  function resume(): void {
    // (A restart from the in-game menu may still be building its Match: the menu closes on it all the same.)
    if (screen.kind === 'menu') return;
    menu.hide();
    input.enabled = true;
    lockPointer();
  }

  function lockPointer(): void {
    // On touch devices a pointer lock (Android Chrome grants one) sends every touch to the canvas, past the touch controls.
    if (touchInput) return;
    try {
      void Promise.resolve(renderer.canvas.requestPointerLock()).catch(() => undefined);
    } catch {
      // Refused (e.g. too soon after Esc): the next click in the Match asks again.
    }
  }

  /**
   * Open or close the inventory screen. Open, it frees the mouse, whose movement no longer turns the Fighter (`mouseLook`), but never takes the
   * keys: the Fighter keeps them (a Warband may be near), the number keys among them. The Simulation runs on; closed, the pointer lock comes back.
   */
  function toggleInventory(): void {
    if (!match() || menu.visible) return;
    const opening = !inventoryScreen.open;
    if (opening) hud.setMapOpen(false);
    inventoryScreen.open = opening;
    input.enabled = true;
    if (opening) {
      if (document.pointerLockElement) document.exitPointerLock();
    } else lockPointer();
  }

  addEventListener('keydown', (e) => {
    if (e.code === INVENTORY_LIST_KEY && !e.repeat) toggleInventory();
    // (Temporary: `lightPanel.ts`.) Opens it, or frees the mouse for it; with the mouse free, closes it.
    if (e.code === LIGHT_PANEL_KEY && !e.repeat && match() && !menu.visible && renderer.kit) {
      if (lightPanel.inHand) {
        lightPanel.open = false;
        lockPointer();
      } else {
        lightPanel.open = true;
        local.releaseAll();
        if (document.pointerLockElement) document.exitPointerLock();
      }
    }
    // Only in play, so typing a P into the menu (a name, a Room code) does not flip it.
    if (e.code === FIRST_PERSON_KEY && !e.repeat && match() && !menu.visible) firstPerson.toggle();
    // Dev mode only (docs/plans/disarm.md): strike a Weapon away, in a Match stepped here (an online driver has no `strikeWeapon`).
    const disarm = e.repeat || menu.visible || flow.lobby?.online ? null : devDisarmKey(e.code);
    if (disarm) match()?.driver.strikeWeapon?.(disarm);
    // And fill the Player's Rage, to try a Special (docs/plans/primed-blade.md).
    if (!e.repeat && !menu.visible && !flow.lobby?.online && devRageKey(e.code)) match()?.driver.fillRage?.();
    const mapAction = mapKeyAction(e.code, hud.map.open);
    if (mapAction && !e.repeat) {
      if (mapAction === 'toggle') toggleMap();
      else if (!menu.visible) toggleMap();
      if (e.code === 'Escape') return;
    }
    if (e.code !== 'Escape' || e.repeat) return;
    if (inventoryScreen.open) return toggleInventory();
    if (performance.now() - pausedAt < 400) return;
    if (match() && !menu.visible) openPause();
    else if (menu.visible) menu.back();
  });
  document.addEventListener('pointerlockchange', () => {
    // Esc frees the mouse first (and some browsers swallow that Esc): freeing it in a Match opens the menu.
    if (document.pointerLockElement || !match() || menu.visible || !mouseInput.enabled || hud.map.open || inventoryScreen.open || lightPanel.inHand) return;
    pausedAt = performance.now();
    openPause();
  });

  // Dev mode only: play `ticks` of a Battle at once (for a browser that is not drawing at speed), with the Player's Intents
  // as the loop would sample them (or the `battlePilot`'s). Reports where the Battle stands.
  if (devMode())
    (window as unknown as { battleAdvance: (ticks: number) => unknown }).battleAdvance = (ticks) => {
      const b = screen;
      if (!(b instanceof BattleMatch) || !b.ready) return 'no Battle running';
      const d = b.driver;
      for (let k = 0; k < ticks && b.resultAt === null; k++) {
        d.tick(local.sample(d.state?.duel.fighters[d.localFighter]));
        prev = curr;
        curr = d.state!;
        renderer.impacts.onTick(curr.tick, curr.duel);
        b.present(curr);
      }
      const me = curr.duel.fighters[d.localFighter]!;
      const crowd = curr.duel.crowd!;
      const alive = [0, 1].map((t) => crowd.alive.filter((a, s) => a && crowd.team[s] === t).length);
      return { tick: curr.tick, status: curr.status, record: crowd.players[d.localFighter], hp: me.hp, fallen: Boolean(me.death), at: me.position, alive, rout: crowd.rout, result: b.resultText };
    };

  // Dev mode only: where an online Battle stands on this peer and what its session has done (Rollbacks, stalls, resyncs), for the browser check.
  if (devMode())
    (window as unknown as { battleOnline: () => unknown }).battleOnline = () => {
      const b = screen;
      const crowd = curr.duel.crowd;
      if (b.kind !== 'battle' || !crowd) return null;
      const d = b.driver as { stats?: unknown; localFighter: number };
      const f = curr.duel.fighters[d.localFighter];
      return {
        tick: curr.tick,
        me: d.localFighter,
        status: curr.status,
        record: crowd.players[d.localFighter],
        hp: f?.hp,
        players: crowd.players,
        bound: curr.duel.fighters.filter((x) => x.soldier).length,
        hash: hashValue(curr.duel),
        stats: d.stats,
        result: b.resultText,
      };
    };

  // --- The loop ---

  /**
   * Each animation frame. The next one is asked for first, so nothing a frame throws can stop the loop for good: a page
   * whose loop died would still show the Lobby (its own timer pumps it) while every Match it starts never ticks, which
   * the other players see as this one leaving. A Match that throws ends here with the reason instead.
   */
  let lastFailure = '';
  function frame(now: number): void {
    requestAnimationFrame(frame);
    const start = performance.now();
    try {
      runFrame(now);
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      if (why !== lastFailure) console.error(e);
      lastFailure = why;
      if (match()) flow.matchFailed(`The Match stopped on an error: ${why}`);
    }
    // How long this frame held the main thread: the CPU part of the ping (see MainThreadLag).
    mainThreadLag.work(start, performance.now());
  }

  function runFrame(now: number): void {
    gamepadInput.poll();
    const lobby = flow.lobby;
    const elapsed = Math.min((now - last) / 1000, MAX_TICKS_PER_FRAME * TICK_SECONDS);
    // Dev `speed=N`: the fade between a Delver Run's Floors plays at 1×, so its banner can be seen.
    const speed = DEV_SPEED > 1 && !lobby?.online && curr.delver?.phase !== 'Descending' ? DEV_SPEED : 1;
    accumulator += elapsed * speed;
    last = now;
    // A Skirmish pauses with its menu open; an online Match runs on (the other players are still fighting).
    lightPanel.update(match() ? renderer.kit : null);
    const frozen = (menu.paused || lightPanel.paused) && !lobby?.online;
    const on = match();
    // A Match's first state (Tick 0, with its first DuelStart) is never stepped into: hear it once it exists.
    if (on?.driver.state && !on.inShot) audio.onMatchTick(on.driver.state, on.tuning, on.driver.localFighter);
    // A Delver Run's music (docs/plans/music.md): silent outside one.
    music(on?.driver.state ?? null, on?.tuning ?? tuning);
    // Whether the Match waits behind its loading bar before its next Tick (online the Match is already ticking on every peer, so it runs on).
    if (on?.held(lobby?.online ?? false, curr)) accumulator = 0;
    // What the player does on the inventory screen, for the other players' name tags.
    on?.driver.setActivity?.(inventoryScreen.activity);
    for (let m = match(); m && !frozen && accumulator >= TICK_SECONDS; m = match()) {
      accumulator -= TICK_SECONDS;
      const d = m.driver;
      const { advanced } = d.tick(local.sample(d.state?.duel.fighters[d.localFighter]));
      if (d.failure) {
        flow.matchFailed(d.failure);
        break;
      }
      if (!advanced || !d.state) continue;
      // Possibly predicted, or corrected by a Rollback: the Renderer just interpolates from the last state shown.
      prev = curr;
      curr = d.state;
      m.tick(curr);
    }
    if (frozen) accumulator = 0;
    const m = match();
    if (m?.driver.waiting) hud.announce(m.driver.waiting, 0.5);
    const notice = m?.driver.takeNotice?.();
    if (notice) hud.announce(notice, 3);
    if (!m) accumulator = 0;
    m?.settle(now);
    if (m && m.resultAt !== null && now >= m.resultAt && !m.inShot) {
      m.resultAt = null;
      flow.matchOver(m.resultText, m.kind === 'battle');
    }

    // The fight is heard from the Player's Fighter (the camera's, once it has fallen), facing the way the camera does.
    const shown = match();
    audio.setEars(shown ? earsOf(curr.duel, shown.driver.localFighter, renderer.camera) : null);
    if (shown) shown.draw({ now, prev, curr, accumulator, elapsed, frozen });
    else menuScene.draw();
  }

  addEventListener('pagehide', () => flow.leave());

  flow.home();
  // Your own Body at once: the menu shows it. The rest once the menu's Arena is in (its first frame puts it on the Stage), so they
  // don't hold up the first thing seen; any model a Fighter is drawn in before then is fetched as it is first drawn.
  void preloadBody(menu.body).catch(() => {});
  requestAnimationFrame(() => requestAnimationFrame(() => void renderer.ready().then(() => preloadBodiesInBackground([]))));
  // Opened from a Room link: join it right away, and drop the hash so a reload doesn't rejoin.
  if (location.hash.startsWith(ROOM_ROUTE)) {
    const linked = parseRoomInput(location.hash);
    history.replaceState(null, '', location.pathname + location.search);
    if (linked) flow.joinByCode(linked.code, linked.broker ?? menu.broker);
    else flow.badRoomLink();
  }
  requestAnimationFrame(frame);
}

/** Scratch for the camera's right each frame. */
const earRight = new Vector3();

/** Where the Player hears from: its Fighter's chest while it stands (the camera, once it has fallen), with the camera's right as its right. */
function earsOf(duel: SimState, me: number, camera: Camera): Ears {
  const f = duel.fighters[me];
  const position = f && !f.death ? { x: f.position.x, y: f.y + CHEST, z: f.position.z } : { x: camera.position.x, y: camera.position.y, z: camera.position.z };
  earRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
  const across = Math.hypot(earRight.x, earRight.z) || 1;
  return { position, right: { x: earRight.x / across, z: earRight.z / across }, fighter: me, ...(f && { team: f.team }) };
}

