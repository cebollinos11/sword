/**
 * What the Map Editor's parts share (docs/plans/refactor.md, Stage 7): the session, the views, the panel and its state, and the few services
 * every part calls (`say`, `sync`, `rebuild`, `settingsEdit`, `withSelection`). `startMapEditor` (`index.ts`) makes one `EditorUi` and hands it
 * to each part: the checks (`checks.ts`), the files and the play-test (`files.ts`), the commands, toolbar and right-click menu (`menus.ts`)
 * and the panel's folders that follow the source (`folders.ts`). The parts load each other's types only; what one calls of another it is
 * handed when it is made.
 */
import type { Pane } from 'tweakpane';
import type { TuningData } from '../../tuning';
import type { FreeHallShape, SetPieceKind } from '../../sim/delver';
import type { MapEditorSession } from '../session';
import type { Side } from '../../map/source';
import type { Overlays } from './overlays';
import type { PlaytestMode } from './playtest';
import type { Toolbar } from './toolbar';
import type { Tool, TopView } from './topView';
import type { View3D } from './view3d';

/** The views the editor can show: the top view, the 3D view, or both side by side. */
export type ViewMode = 'top' | '3d' | 'split';

export const TOOL_LABELS: Record<Tool, string> = {
  select: 'select / move (V)',
  floor: 'Floor (F)',
  deck: 'Deck (D)',
  platform: 'Platform (P)',
  ramp: 'Ramp (R)',
  hole: 'Hole (H)',
  hazard: 'Hazard (Z)',
  rail: 'Rail (L)',
  wall: 'Wall (W)',
  block: 'Block (B)',
  enclosure: 'Enclosure (E): a room',
  objective: 'Objective (O): click to place',
  prop: 'Prop (T): click to place',
  arc: 'Arc (C): drag from the centre to where it starts',
  lava: 'Lava (K): a pool, its Hole and its Hazard',
  polygon: 'Polygon (G): click its corners, then the first again',
  octagon: 'Octagon (N): drag out its box',
  circle: 'Circle (I): drag from the centre to its edge',
  curve: 'Curved Ramp (U): drag from the centre to its foot’s outer corner',
};

export const SIDE_LABELS: Record<Side, string> = { n: 'north (+z)', e: 'east (+x)', s: 'south (-z)', w: 'west (-x)' };

/** The panel's own values (the tool, the level, the play-test's and the Delver Floor's choices, the status, ...), as Tweakpane binds them. */
export function panelState(session: MapEditorSession) {
  return {
    tool: 'select' as Tool,
    level: session.level,
    showAll: session.showAll,
    newLevel: 4,
    name: session.source.name,
    example: '',
    status: 'Pick a tool (the toolbar, or its key) and drag on the grid to draw a Brush. Select: click to pick (again to pick the one under it), drag to move, Alt-drag to copy, drag a yellow handle to resize. Right-click for what you can do there; right-drag, Space-drag or drag empty ground to pan, wheel to zoom. ? lists the keys.',
    cursor: '',
    view: 'top' as ViewMode,
    cost: '',
    mode: 'spectate' as PlaytestMode,
    speed: 1,
    seed: 1,
    army: 0,
    quickBattles: 4,
    delverSeed: 1,
    delverFloor: 1,
    /** Stage 7f: deal the Floor with every Hall rolled for this set piece (`onlySetPiece`), editor only; 'off' deals it as a Run does. */
    delverPiece: 'off' as 'off' | SetPieceKind,
    /** Stage 7g: with the Set piece `room`, the drawn room (`onlySetPiece`'s name; '' for every bundled room). */
    delverRoom: '',
    /** docs/plans/prisoner.md: deal the Floor rolled for a Prisoner Hall (`onlyPrisoner`), editor only; false deals it as a Run does. */
    delverPrisoner: false,
    /** Free Brushes, Stage 11a: deal the Floor with every Hall that may take a shape of this one (`onlyHall`), editor only; 'off' deals it as a Run does. */
    delverHall: 'off' as 'off' | FreeHallShape,
    /** Free Brushes, Stage 12: deal the Floor with every L Passage angled where it fits (`onlyPassage`), editor only; 'off' deals it as a Run does. */
    delverPassage: 'off' as 'off' | 'angled',
    /** The opened Floor's set pieces, one per line (`setPieceLines`). */
    setPieces: '',
    look3d: true,
    mirror: false,
    walkSheathed: true,
    walkOnly: false,
  };
}
export type PanelState = ReturnType<typeof panelState>;

export interface EditorUi {
  readonly container: HTMLElement;
  readonly session: MapEditorSession;
  readonly tuning: TuningData;
  readonly pane: Pane;
  /** The element around the pane (hidden with the panel, and during a play-test). */
  readonly paneBox: HTMLElement;
  readonly view: TopView;
  readonly view3d: View3D;
  readonly ui: PanelState;
  readonly overlays: Overlays;
  /** True while the panel is being brought up to the session: Tweakpane reports the values it refreshes as changes, which are not edits. */
  syncing: boolean;
  /** Whether the side panel is shown (remembered in this browser; the views take its room when it is not). */
  panelShown: boolean;
  /** The toolbar, once made (it reads the panel's state, so it follows every refresh). */
  toolbar: Toolbar | null;
  /** The Tuning Data the checks use: a Floor's (its destination fields at delver.flowCell) for an open Floor, else the game's. */
  readonly checkTuning: () => TuningData;
  /** The width (px) the panel covers on the right, now. */
  readonly panelPx: () => number;
  /** Lay the views out for `mode`. */
  readonly layoutViews: (mode: ViewMode) => void;
  /** Show `text` in the status. */
  readonly say: (text: string) => void;
  /** Refresh the panel (not as an edit) and the toolbar. */
  readonly refreshPane: () => void;
  /** Bring the panel up to the session: the Brush folder for the selection, the undo buttons, the title. */
  readonly sync: () => void;
  /** Rebuild every panel that depends on the source's shape (levels, Objectives) and bring the rest up to it. */
  readonly rebuild: () => void;
  /** Run a settings edit from the panel: its refusal is shown and the panel set back to the source. */
  readonly settingsEdit: (f: () => void) => void;
  /** An edit of the selected Brush (refused with its reason, or with none selected). */
  readonly withSelection: (f: (id: string) => void) => () => void;
}
