/**
 * The scene behind the menus (the 'menu' and 'loading' screens, docs/plans/refactor.md, Stage 5): the Lobby's Fighters standing ready in the
 * Library, or a plain Duel there, the camera circling them; on the Character screen, your Fighter close up; behind the
 * Lobby, which draws your Fighter itself (`PortraitView`), only the hall.
 */
import { createMatch, type MatchOptions, type MatchState } from '../sim';
import { lineupMatch, playerFighter, type Lineup, type PlayerNumber } from '../controllers';
import { lobbyLineup, runTuning } from '../lobby';
import { placeOrbitCamera } from '../render/thirdPersonCamera';
import { fighterBodies, fightCentre } from './framing';
import { portraitTravel } from './lobbyView';
import { stored, WEAPON_STORAGE_KEY } from './lobbyFlow';
import type { LobbyView, Shell } from './screen';

/** The menu's camera circles the scene this fast (radians per second). */
const ORBIT_SPEED = 0.06;
/** The Arena behind the menus, whatever the Lobby's Map: hand-made, so it costs nothing to build (a Random Map or a Run's Floor is generated only at the start). */
const MENU_ARENA = 'library';
/** The Character screen's close-up of your Fighter. */
const CLOSE_UP = { orbitDistance: 3.2, orbitHeight: 1.3, lookHeight: 2.1 };
/** ...turned this far (radians) to put your Fighter right of the Character card. */
const CLOSE_UP_TURN = 0.38;
/** Behind the Lobby: where your Fighter would stand in the empty Library (m, at the height the camera looks at), how far off the camera is, and its narrower view (degrees off the usual). */
const HALL = { at: [0, 1.33, 0.9], back: 3.8, fov: -18 } as const;

export class MenuScene {
  private previewKey = '';
  private readonly weapons: string[];

  constructor(
    private readonly shell: Shell,
    private readonly flow: LobbyView,
    /** The scene drawn until the first one is built. */
    private preview: MatchState,
  ) {
    this.weapons = Object.keys(shell.tuning.weapons);
  }

  /** Draw the frame at `now` (`performance.now()` ms). */
  draw(now: number): void {
    const { renderer, tuning, menu, firstPerson, damageNumbers, spottedMarks, partyTags } = this.shell;
    damageNumbers.clear();
    spottedMarks.clear();
    renderer.viewCones.hide();
    renderer.footstepRings.hide();
    this.shell.audio.watchSteps(null);
    this.shell.hud.setDevLine(null);
    partyTags.root.hidden = true;
    renderer.setPickups([]);
    const { match, me, bodies: chosen } = this.previewMatch();
    const hall = menu.focus === 'lobby';
    const duel = hall ? { ...match.duel, fighters: [] } : match.duel;
    const mine = duel.fighters[me];
    renderer.shiftFov(hall ? HALL.fov : 0);
    if (hall) {
      // Along with your Fighter's walk and the player's own camera round it, so the hall goes by behind it.
      const { right, back, turn, tilt, zoom } = portraitTravel();
      const [x, y, z] = [HALL.at[0] + right, HALL.at[1], HALL.at[2] + back];
      const far = HALL.back * zoom;
      const out = Math.cos(tilt) * far;
      renderer.camera.position.set(x + Math.sin(turn) * out, y + 0.07 + Math.sin(tilt) * far, z + Math.cos(turn) * out);
      renderer.camera.lookAt(x, y, z);
    } else if (menu.focus === 'character' && mine) {
      // Your Fighter close up, from a three-quarter angle off the line to the opponent (who would block a front view), swaying a little.
      const yaw = mine.facing + Math.PI + 1.05 + Math.sin(now / 2500) * 0.25;
      placeOrbitCamera(renderer.camera, { ...tuning.camera, ...CLOSE_UP }, { x: mine.position.x, y: mine.y, z: mine.position.z }, yaw, renderer.collider);
      // On a wide screen the Character card covers the left: turn so your Fighter stands in the space to its right.
      if (innerWidth > 820) renderer.camera.rotateY(CLOSE_UP_TURN);
    } else {
      placeOrbitCamera(renderer.camera, tuning.camera, fightCentre(duel, duel, 1), (now / 1000) * ORBIT_SPEED, renderer.collider);
    }
    renderer.setPlayer(me, menu.body);
    renderer.setFirstPerson(-1);
    firstPerson.reset();
    firstPerson.apply(renderer.camera, null, { x: 0, z: 0 }, 0, 0);
    renderer.setChosenBodies(chosen);
    renderer.render(duel, duel, 1);
  }

  /**
   * Behind the menus: the Lobby's Fighters standing ready in the Library (MENU_ARENA), or a plain Duel there. Never the Lobby's own Map: a Random
   * Map or a Run's first Floor takes a good part of a second to generate, which would hitch the menu each time the Map or the Format changed.
   */
  private previewMatch(): { match: MatchState; me: number; bodies: (string | undefined)[] } {
    const { tuning, menu } = this.shell;
    const { weapons } = this;
    const lobby = this.flow.lobby;
    const s = lobby?.state;
    const arena = MENU_ARENA;
    let options: MatchOptions = { bestOf: 1, arena, weapons: [stored(WEAPON_STORAGE_KEY) ?? weapons[0]!, weapons[0]!], sizes: [menu.size] };
    let me = 0;
    let seated: { lineup: Lineup; bodies: readonly string[] } | null = null;
    if (s) {
      const { lineup, weapons: picks, bodies: playerBodies, members } = lobbyLineup(s);
      seated = { lineup, bodies: playerBodies };
      const player = members.indexOf(lobby!.me ?? -1);
      // Always as Duels (a Run's Lineup too): a Gauntlet would generate its first Floor.
      if (lineup.some((x) => x.team === 0) && lineup.some((x) => x.team === 1)) options = lineupMatch(tuning, lineup, picks, { bestOf: 1, arena });
      me = player >= 0 ? playerFighter(lineup, player as PlayerNumber) : -1;
    }
    const key = JSON.stringify(options);
    if (key !== this.previewKey) {
      try {
        this.preview = createMatch(s ? runTuning(tuning, s.settings) : tuning, options);
        this.previewKey = key;
      } catch {
        // Not a fieldable Lineup (yet): keep the last scene.
      }
    }
    return { match: this.preview, me, bodies: seated ? fighterBodies(tuning, seated.lineup, seated.bodies, this.preview) : [] };
  }
}
