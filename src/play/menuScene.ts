/**
 * The scene behind the menus (the 'menu' and 'loading' screens, docs/plans/refactor.md, Stage 5): the empty Library, seen as if your
 * Fighter stood in it: the Lobby draws your Fighter over it (`PortraitView`).
 */
import { createMatch, type SimState } from '../sim';
import { portraitTravel } from './lobbyView';
import type { Shell } from './screen';

/** The Arena behind the menus, whatever the Lobby's Map: hand-made, so it costs nothing to build (a Random Map or a Run's Floor is generated only at the start). */
const MENU_ARENA = 'library';
/** Where your Fighter would stand in the empty Library (m, at the height the camera looks at), how far off the camera is, and its narrower view (degrees off the usual). */
const HALL = { at: [0, 1.33, 0.9], back: 3.8, fov: -18 } as const;

export class MenuScene {
  private readonly hall: SimState;

  constructor(private readonly shell: Shell) {
    this.hall = { ...createMatch(shell.tuning, { bestOf: 1, arena: MENU_ARENA }).duel, fighters: [] };
  }

  /** Draw a frame. */
  draw(): void {
    const { renderer, menu, firstPerson, damageNumbers, spottedMarks, partyTags } = this.shell;
    damageNumbers.clear();
    spottedMarks.clear();
    renderer.viewCones.hide();
    renderer.footstepRings.hide();
    this.shell.audio.watchSteps(null);
    this.shell.hud.setDevLine(null);
    partyTags.root.hidden = true;
    renderer.setPickups([]);
    renderer.shiftFov(HALL.fov);
    // Along with your Fighter's walk and the player's own camera round it, so the hall goes by behind it.
    const { right, back, turn, tilt, zoom } = portraitTravel();
    const [x, y, z] = [HALL.at[0] + right, HALL.at[1], HALL.at[2] + back];
    const far = HALL.back * zoom;
    const out = Math.cos(tilt) * far;
    renderer.camera.position.set(x + Math.sin(turn) * out, y + 0.07 + Math.sin(tilt) * far, z + Math.cos(turn) * out);
    renderer.camera.lookAt(x, y, z);
    renderer.setPlayer(0, menu.body);
    renderer.setFirstPerson(-1);
    firstPerson.reset();
    firstPerson.apply(renderer.camera, null, { x: 0, z: 0 }, 0, 0);
    renderer.setChosenBodies([]);
    renderer.render(this.hall, this.hall, 1);
  }
}
