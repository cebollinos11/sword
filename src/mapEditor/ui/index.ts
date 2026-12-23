/**
 * The Map Editor route (`#/mapeditor?dev=1`, docs/plans/map-editor.md, Stage 1), loaded on demand: author a Battle map's Map Source in the
 * browser. The top view (`topView.ts`) draws and edits the Brushes on the grid; the panel (Tweakpane, as the Motion Editor's) holds the
 * Brush palette, the levels, the selected Brush's numbers, the map's name and Objectives, undo and redo, and New, Open and Save. Save
 * writes `<map>.source.json` and the compiled `<map>.json` through `saveJsonFile`, and refuses, with the compiler's error and its
 * Brushes outlined in red, a source the game would refuse.
 *
 * Stage 2: on every edit (a moment after it) the source is compiled and checked (`checkMap`, timed here: the pure modules read no clock), and
 * what the checks find is listed under the view, each line selecting and framing its Brushes; the Checks folder switches the overlays
 * (reachability, edges, clearance, field cell centres) and the 3D view (`view3d.ts`), and shows the cost: Walk Surfaces, Walls, the
 * compile and check time, and the navmesh's build time (measured here once the edits pause, as the Arena Lab times it).
 *
 * Stage 3: the Battle's markers are dragged in the top view (Objectives, Bases, either front line) and placed with the Objective tool (O);
 * the Map folder edits the settings (name, front, army size, Tickets), the Bases, each Objective (id, place, weight, starting Owner,
 * spawn, its level `y`, its place in the Battle's order) and the Lobby card (label, where, blurb, art, with a preview of the card).
 *
 * Stage 4: the Play-test folder runs the draft as it is now (no save, no reload) in the existing Battle routes over the editor (`playtest.ts`):
 * Spectate, Play or Walk. Back returns to the editor with the session, its undo history and both cameras as they were. The Quick check button
 * runs whole AI-v-AI Battles on the draft, fixed seeds, between frames, and lists what they found (`quickCheck.ts`).
 *
 * Stage 5: the look. The Brush folder names the selected Brush's material; the Look folder the map's sky and light and the prop tool's kind
 * (T, then click), and the selected prop's numbers. The map's model is generated from the Brushes (`render/mapModel.ts`): the 3D view shows
 * it, the play-test draws it, and Save exports it as `public/models/arenas/battle_<map>.glb` after the two JSON files, so the game draws the
 * saved map from it with no Blender step.
 *
 * The quick edits (fewer clicks): a toolbar over the view (`toolbar.ts`: the tools, undo, the levels, mirror mode, the view, Play-test), a
 * right-click menu of what lies under the pointer (`contextMenu.ts`, built here by `menuAt`: a Brush's copy, turn, paint order, level, kind,
 * material, rails, doorways and the Brushes under it; an Objective's spawn, Owner and weight; a prop's kind and turn; and on any ground,
 * paste, a cell of any Brush, an Objective or a prop there), and keys for the rest (`?` lists them): 1 to 9 and PageUp/PageDown the level,
 * A every level, Q a quarter turn, Ctrl+C/X/V copy, cut and paste under the pointer, Home the whole field, Space held to pan. Levels are made
 * in one click (the toolbar's +, or +: one step over the top; a right click on a level's chip for below, between or at a height), and a
 * Platform, Ramp or Enclosure drawn where it needs a level above adds it. The side panel can be hidden (the toolbar, or \\), giving the views
 * its room (the 3D view in split takes the whole right half).
 *
 * `MapEditorSession` holds the source and every operation on it (unit-tested). The editor is split by panel (docs/plans/refactor.md, Stage 7):
 * the checks (`checks.ts`), the files and the play-test (`files.ts`), the commands, the toolbar and the right-click menu (`menus.ts`) and the
 * folders that follow the source (`folders.ts`), each taking the one `EditorUi` (`editorUi.ts`). This file keeps the layout, the keys, `sync`
 * and `rebuild`.
 */
import { Pane } from 'tweakpane';
import type { TuningData } from '../../tuning';
import { floorName, isFloorName } from '../../sim/delver/source';
import { STUB_NAME } from '../../map/room';
import { devAiWalk, devDelverFloor, devRoom } from '../../devMode';
import { MapEditorSession } from '../session';
import type { Overlays } from './overlays';
import { loadSwatches } from './icons';
import { PANEL_PX, TopView, type Tool } from './topView';
import { View3D } from './view3d';
import { panelState, type EditorUi, type ViewMode } from './editorUi';
import { addChecks } from './checks';
import { addFiles } from './files';
import { addMenus } from './menus';
import { addFolders } from './folders';

const TOOL_KEYS: Record<string, Tool> = { v: 'select', f: 'floor', d: 'deck', p: 'platform', r: 'ramp', h: 'hole', z: 'hazard', l: 'rail', w: 'wall', b: 'block', e: 'enclosure', o: 'objective', t: 'prop', k: 'lava', c: 'arc', g: 'polygon', n: 'octagon', i: 'circle', u: 'curve' };

export function startMapEditor(container: HTMLElement, tuning: TuningData): void {
  const session = new MapEditorSession();
  // A Floor builds its destination fields at delver.flowCell (docs/plans/delver.md), so the checks of an open Floor use that cell;
  // so do a drawn room's (its stub map, free Brushes Stage 5: the Warbands-reach check reads that cell); everything else keeps `tuning`. One object per
  // kind, so caches keyed by object identity keep hitting.
  const floorTuning: TuningData = { ...tuning, battle: { ...tuning.battle, levels: { ...tuning.battle.levels, offDeadly: true }, crowd: { ...tuning.battle.crowd, flowCell: tuning.delver.flowCell } } };
  const checkTuning = (): TuningData => (isFloorName(session.source.name) || session.source.name === STUB_NAME ? floorTuning : tuning);
  // Dev server only: the session in the console (`mapEditor.source`), to look at or script a map by hand.
  if (import.meta.env.DEV) (window as unknown as { mapEditor: MapEditorSession }).mapEditor = session;
  container.style.position = 'relative';
  let panelShown = true;
  try {
    panelShown = localStorage.getItem('mapEditor.panel') !== 'hidden';
  } catch {
    // Storage blocked: shown.
  }
  const ui = panelState(session);
  const overlays: Overlays = { reach: true, edges: false, edgeKinds: { walk: false, drop: true, wall: true, ledge: true }, clearance: false, centres: true, navmesh: false, routes: false, walk: true };
  const refreshPane = () => {
    editor.syncing = true;
    try {
      pane.refresh();
    } finally {
      editor.syncing = false;
    }
    editor.toolbar?.update();
  };
  const say = (text: string) => {
    ui.status = text;
    refreshPane();
  };

  const view = new TopView(
    container,
    session,
    () => ui.tool,
    (error) => {
      if (error) say(error);
      sync();
    },
    (at) => {
      ui.cursor = at ? `x ${at.x}, z ${at.z}` : '';
      cursorBinding.refresh();
    },
  );

  view.objectiveRadii = tuning.battle.objectives;
  const view3d = new View3D(container);
  /**
   * Lay the views out for `mode`: one of them over the whole container, or (split) the top view on the left half and the 3D view on the
   * right half, left of the panel. Editing stays in the top view; the 3D view follows the checks as they run.
   */
  const layoutViews = (mode: ViewMode) => {
    const split = mode === 'split';
    const panelPx = editor.panelPx();
    // A canvas sizes by its width, not its left and right edges: each is given one.
    view3d.canvas.style.left = split ? '50%' : '0';
    view3d.canvas.style.width = split ? `calc(50% - ${panelPx}px)` : '100%';
    view.canvas.style.width = split ? '50%' : '100%';
    view.canvas.style.visibility = mode === '3d' ? 'hidden' : 'visible';
    view.shown = mode !== '3d';
    view.panelPx = split ? 0 : panelPx;
    checks.list.style.width = split ? 'min(620px,calc(50% - 16px))' : `min(620px,calc(100% - ${panelPx + 30}px))`;
    view3d.show(mode !== 'top');
    view.frame(session.source);
  };

  const pane = new Pane({ title: 'Map Editor' });
  const paneBox = pane.element.parentElement!;
  if (!panelShown) paneBox.style.display = 'none';
  paneBox.style.width = '320px';
  paneBox.style.maxHeight = 'calc(100vh - 16px)';
  paneBox.style.overflowY = 'auto';
  const style = document.createElement('style');
  style.textContent = '.tp-mllv_i { white-space: pre-wrap !important; }';
  document.head.appendChild(style);

  const editor: EditorUi = {
    container,
    session,
    tuning,
    pane,
    paneBox,
    view,
    view3d,
    ui,
    overlays,
    syncing: false,
    panelShown,
    toolbar: null,
    checkTuning,
    panelPx: () => (editor.panelShown ? PANEL_PX : 0),
    layoutViews,
    say,
    refreshPane,
    sync: () => sync(),
    rebuild: () => rebuild(),
    settingsEdit: (f) => {
      if (editor.syncing) return;
      try {
        f();
      } catch (err) {
        say(err instanceof Error ? err.message : String(err));
      }
      sync();
      view.redraw();
    },
    withSelection: (f) => () => {
      const id = session.selected;
      if (id === null) return say('Select a Brush first');
      try {
        f(id);
      } catch (e) {
        say(e instanceof Error ? e.message : String(e));
      }
      sync();
      view.redraw();
    },
  };

  // The parts, in the panel's order: each adds its folders as it is made (the Levels, Brush, prop and Map folders at the first `rebuild`).
  const checks = addChecks(editor, { roomActive: () => files.roomMode.active(), draftNow: () => files.draftNow() });
  const files = addFiles(editor, checks);
  const { roomMode } = files;
  const menus = addMenus(editor, checks, files, { propKind: (k) => folders.propKind(k) });
  const folders = addFolders(editor, checks, menus);
  checks.addFolder(menus.setView);
  pane.addBinding(ui, 'status', { readonly: true, multiline: true, rows: 5, label: 'status' });
  const cursorBinding = pane.addBinding(ui, 'cursor', { readonly: true, label: 'pointer' });
  const { setTool, setLevel, setShowAll, setMirror, copy, paste, duplicate, remove, deleteSelected, rotateSelected, levelEdit } = menus;

  /** Bring the panel up to the session: the Brush folder for the selection, the undo buttons, the title. */
  const sync = () => {
    ui.level = session.level;
    ui.showAll = session.showAll;
    checks.scheduleChecks();
    folders.sync();
    pane.title = `Map Editor: ${session.source.name}${session.dirty ? ' •' : ''}`;
    refreshPane();
  };
  /** Rebuild every panel that depends on the source's shape (levels, Objectives) and bring the rest up to it. */
  const rebuild = () => {
    folders.reshape();
    sync();
    view.redraw();
  };
  rebuild();
  checks.runChecks();
  // The panel hidden last time: the views take its room from the start.
  if (!editor.panelShown) layoutViews(ui.view);
  // The material swatches show the textures once they are read (until then, flat colours).
  void loadSwatches().then(() => folders.refreshSwatches());
  // `?dev=1&delverSeed=S&delverFloor=F`: that Floor opens at once.
  const asked = devDelverFloor();
  if (devAiWalk()) checks.walkWhenChecked(asked ? floorName(asked.seed, asked.floor) : null);
  if (asked) {
    ui.delverSeed = asked.seed;
    ui.delverFloor = asked.floor;
    ui.delverPiece = asked.piece ?? 'off';
    ui.delverRoom = asked.room ?? '';
    ui.delverPrisoner = asked.prisoner === true;
    ui.delverHall = asked.hall ?? 'off';
    ui.delverPassage = asked.passage ?? 'off';
    refreshPane();
    files.openDelverFloor(asked.seed, asked.floor, ui.delverPiece, ui.delverRoom);
  }
  // `?dev=1&room=<name>[&roomcheck=1]` (Stage 7g): that bundled dungeon room opens at once, and is checked.
  const askedRoom = devRoom();
  if (askedRoom && !asked) roomMode.openBundled(askedRoom.name, askedRoom.check);

  window.addEventListener('beforeunload', (e) => {
    if (session.dirty) e.preventDefault();
  });
  const typing = (e: Event) => e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement;
  window.addEventListener('keyup', (e) => {
    if (e.key === ' ') view.panHeld = false;
  });
  window.addEventListener('blur', () => (view.panHeld = false));
  window.addEventListener('keydown', (e) => {
    // The play-test has the keyboard (WASD would otherwise pick tools, the arrows nudge a Brush, Ctrl+Z undo an edit under it).
    if (files.playtesting()) return;
    if (typing(e)) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (mod && key === 'z') {
      if (e.shiftKey) session.redo();
      else session.undo();
      rebuild();
    } else if (mod && key === 'y') {
      session.redo();
      rebuild();
    } else if (mod && key === 'd') {
      duplicate();
    } else if (mod && key === 'c') {
      copy();
    } else if (mod && key === 'x') {
      if (copy()) remove();
    } else if (mod && key === 'v') {
      paste(view.pointerAt);
    } else if (mod && key === 's') {
      // A dungeon room is saved by its own Save (Stage 7g), never as a Battle map.
      if (roomMode.active()) roomMode.save();
      else void files.save();
    } else if (mod && e.key === 'Enter') {
      files.playtest();
    } else if (!mod && e.key === ' ') {
      view.panHeld = true;
    } else if (!mod && (e.key === 'Delete' || e.key === 'Backspace')) {
      deleteSelected();
    } else if (!mod && e.key === 'Enter' && ui.tool === 'polygon') {
      view.finishPolygon();
    } else if (!mod && e.key === 'Escape') {
      if (menus.helpShown()) menus.toggleHelp();
      else if (view.cancelPolygon()) say('Polygon dropped');
      else {
        ui.tool = 'select';
        session.select(null);
        session.selectMarker(null);
        sync();
        view.redraw();
      }
    } else if (!mod && (e.key === '[' || e.key === ']')) {
      editor.withSelection((id) => session.reorder(id, e.key === '[' ? -1 : 1))();
    } else if (!mod && e.key.startsWith('Arrow') && (session.selected !== null || session.marker !== null)) {
      // Nudge by a grid step (a coarse cell with Shift): the selected Brush, or the selected marker. East is drawn on the left, so Left is +x.
      const by = e.shiftKey ? session.source.grid.cell : session.source.grid.step;
      const [dx, dz] = { ArrowLeft: [by, 0], ArrowRight: [-by, 0], ArrowUp: [0, by], ArrowDown: [0, -by] }[e.key] ?? [0, 0];
      const m = session.marker;
      if (m) editor.settingsEdit(() => session.moveMarker(m, dx!, dz!));
      else editor.withSelection((id) => session.moveBrush(id, dx!, dz!))();
    } else if (!mod && !e.altKey && /^[1-9]$/.test(e.key)) {
      const y = session.source.levels[Number(e.key) - 1];
      if (y === undefined) return say(`This map has ${session.source.levels.length} level${session.source.levels.length === 1 ? '' : 's'}: add one in the Levels folder`);
      setLevel(y);
    } else if (!mod && (e.key === 'PageUp' || e.key === 'PageDown')) {
      const levels = session.source.levels;
      const k = levels.indexOf(session.level) + (e.key === 'PageUp' ? 1 : -1);
      if (k >= 0 && k < levels.length) setLevel(levels[k]!);
    } else if (!mod && e.key === 'Home') {
      view.frame(session.source);
    } else if (!mod && (e.key === '+' || e.key === '=')) {
      levelEdit(() => session.addLevelNear('above'));
    } else if (!mod && e.key === '\\') {
      menus.setPanel(!editor.panelShown);
    } else if (!mod && e.key === '?') {
      menus.toggleHelp();
    } else if (!mod && !e.altKey && key === 'q') {
      rotateSelected();
    } else if (!mod && !e.altKey && key === 'a') {
      setShowAll(!session.showAll);
    } else if (!mod && !e.altKey && key === 'm') {
      setMirror(!session.source.mirror);
    } else if (!mod && !e.altKey && TOOL_KEYS[key]) {
      setTool(TOOL_KEYS[key]!);
    } else {
      return;
    }
    e.preventDefault();
  });
}
