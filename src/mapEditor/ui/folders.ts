/**
 * The Map Editor panel's folders that follow the source (docs/plans/map-editor.md, Stages 1, 3 and 5; docs/plans/refactor.md, Stage 7): the
 * tool, the Edit folder (undo, redo, duplicate, delete, paint order, mirror mode), the Levels, the selected Brush's numbers and material, the
 * Map folder (the settings: name, front, army size, Tickets; the Bases; each Objective; the Lobby card, with a preview of the card), the Look
 * folder (the map's sky and light, the prop tool's kind) and the selected prop's numbers. A folder whose shape depends on the source (the
 * levels, the selection, the Objectives) is built again when that changes, and otherwise only refreshed, so a field being dragged keeps its grip.
 */
import type { FolderApi } from 'tweakpane';
import { maxArmySize } from '../../tuning';
import { battleMapCard } from '../../play/lobbyView';
import { ARC_SIDES_PER_TURN, arcSidesCap, isSegment, rampLongSides, type OutlineLays } from '../session';
import { CIRCLE_SIDES_CAP, CIRCLE_SIDES_MIN, CURVE_SLICES_MIN, CURVE_SWEEP_MAX } from './arc';
import { BATTLE_SKIES, BRUSH_KINDS, DOOR_WIDTH, cornersBounds, enclosureEdges, enclosureTop, isFree, isFreeRamp, MAP_MATERIALS, RAMP_SLICE_CAP, withStrip, PROP_KINDS, SIDES, VERTEX_STEP, withOutline, type BattleSky, type Brush, type BrushKind, type Doors, type EnclosureBrush, type GroundPoint, type HazardKind, type MapMaterial, type PropKind, type Side, type SourceLobby, type SourceObjective, type SourceProp } from '../../map/source';
import { materialOf } from '../look';
import { hazardSwatch, materialSwatch, pictureGrid, PROP_ICONS, type PictureGrid } from './icons';
import type { Tool } from './topView';
import { SIDE_LABELS, TOOL_LABELS, type EditorUi } from './editorUi';
import type { EditorChecks } from './checks';
import type { EditorMenus } from './menus';

/** The sky choices as the Look folder shows them: each the look of an existing Arena or of the Battlefield. */
const SKY_LABELS: Record<BattleSky, string> = { dusk: 'dusk (the Battlefield)', mystic: 'mystic space (the Kit)', sunset: 'wasteland sunset (the train)', fog: 'sea fog (the ship)', snow: 'snowstorm (the summit)', ember: 'lava glow (the chamber)', crypt: 'torchlit crypt (the Delver)', moonlit: 'moonlit night (the Palace)' };

/** The selected Brush's numbers as the panel edits them: one flat record for every kind, read back by `brushFromProps`. */
interface BrushProps {
  id: string;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  /** A polyline's corners between its ends (free Brushes, Stage 1): not shown, carried through so an edit of its ends keeps them. */
  via?: readonly GroundPoint[];
  /** A free Brush's outline (free Brushes, Stage 2): not shown, carried through; the rect's x0 and z0 move it, its x1 and z1 are its bounds. */
  outline?: readonly GroundPoint[];
  /** A free Ramp's sides (free Brushes, Stage 4): not shown, carried through; x0 and z0 move it, as an outline. */
  strip?: { readonly left: readonly GroundPoint[]; readonly right: readonly GroundPoint[] };
  y: number;
  top: number;
  lo: number;
  hi: number;
  up: Side;
  railA: boolean;
  railB: boolean;
  hazard: HazardKind;
  height: number;
  bottom: number;
  /** An outlined Enclosure's doorways off the axes, by their edges' indices (set by the right-click menu). */
  slanted?: Doors;
  /** An Enclosure's doorways: whether each side has one, and its width (m). */
  doorN: boolean;
  doorE: boolean;
  doorS: boolean;
  doorW: boolean;
  widthN: number;
  widthE: number;
  widthS: number;
  widthW: number;
  /** The Brush's material, or '' for its kind's own. */
  material: MapMaterial | '';
}

function propsOf(b: Brush, into: BrushProps): BrushProps {
  into.id = b.id;
  if (isSegment(b)) Object.assign(into, { ax: b.a.x, az: b.a.z, bx: b.b.x, bz: b.b.z, via: b.via });
  else Object.assign(into, b.rect, { outline: isFree(b) ? b.outline : undefined });
  if ('y' in b) into.y = b.y;
  if ('top' in b && b.top !== undefined) into.top = b.top;
  // An Enclosure with no `top` of its own has no ceiling to carry (NaN, not the last Brush's number).
  else if (b.kind === 'enclosure') into.top = NaN;
  into.strip = isFreeRamp(b) ? { left: b.left, right: b.right } : undefined;
  if (isFreeRamp(b)) Object.assign(into, b.rect, { lo: b.lo, hi: b.hi });
  else if (b.kind === 'ramp') {
    const [sa, sb] = rampLongSides(b.up);
    Object.assign(into, { lo: b.lo, hi: b.hi, up: b.up, railA: b.rails.includes(sa!), railB: b.rails.includes(sb!) });
  }
  if (b.kind === 'hazard') into.hazard = b.hazard;
  if (b.kind === 'rail') into.height = b.height;
  if (b.kind === 'wall') into.bottom = b.bottom;
  into.slanted = b.kind === 'enclosure' ? Object.fromEntries(Object.entries(b.doors).filter(([k]) => !(SIDES as readonly string[]).includes(k))) : undefined;
  if (b.kind === 'enclosure')
    for (const s of SIDES) {
      const k = DOOR_KEYS[s];
      into[k.door] = b.doors[s] !== undefined;
      // A side with no doorway keeps the width it last had (or a new one's), for when it is opened again.
      if (b.doors[s] !== undefined) into[k.width] = b.doors[s];
      else if (!(into[k.width] > 0)) into[k.width] = DOOR_WIDTH;
    }
  into.material = b.material ?? '';
  return into;
}

/** The Brush the panel's numbers make, with its material (none on a Hole or a Hazard). */
function brushFromProps(kind: BrushKind, p: BrushProps): Brush {
  const b = shapeFromProps(kind, p);
  return p.material === '' || b.kind === 'hole' || b.kind === 'hazard' ? b : { ...b, material: p.material };
}

function shapeFromProps(kind: BrushKind, p: BrushProps): Brush {
  const rect = { x0: p.x0, z0: p.z0, x1: p.x1, z1: p.z1 };
  const a = { x: p.ax, z: p.az };
  const b = { x: p.bx, z: p.bz };
  switch (kind) {
    case 'floor':
    case 'deck':
    case 'hole':
    case 'hazard': {
      const shape = kind === 'hazard' ? { kind, id: p.id, rect, y: p.y, hazard: p.hazard } : { kind, id: p.id, rect, y: p.y };
      if (!p.outline) return shape;
      // An outline moves with its bounds' south-west corner.
      const was = cornersBounds(p.outline);
      return withOutline(shape, p.outline.map((q) => ({ x: q.x + p.x0 - was.x0, z: q.z + p.z0 - was.z0 })));
    }
    case 'platform': {
      const shape = { kind, id: p.id, rect, top: p.top };
      if (!p.outline) return shape;
      const was = cornersBounds(p.outline);
      return withOutline(shape, p.outline.map((q) => ({ x: q.x + p.x0 - was.x0, z: q.z + p.z0 - was.z0 })));
    }
    case 'block':
      return { kind, id: p.id, rect, top: p.top };
    case 'ramp': {
      if (p.strip) {
        // A free Ramp moves with its bounds' south-west corner.
        const was = cornersBounds([...p.strip.left, ...p.strip.right]);
        const move = (q: GroundPoint) => ({ x: q.x + p.x0 - was.x0, z: q.z + p.z0 - was.z0 });
        return withStrip({ kind, id: p.id, rect, lo: p.lo, hi: p.hi, up: 'n', rails: [] }, p.strip.left.map(move), p.strip.right.map(move));
      }
      const [sa, sb] = rampLongSides(p.up);
      const rails = SIDES.filter((s) => (s === sa && p.railA) || (s === sb && p.railB));
      return { kind, id: p.id, rect, lo: p.lo, hi: p.hi, up: p.up, rails };
    }
    case 'rail':
      return { kind, id: p.id, a, b, ...(p.via ? { via: p.via } : {}), y: p.y, height: p.height };
    case 'wall':
      return { kind, id: p.id, a, b, ...(p.via ? { via: p.via } : {}), bottom: p.bottom, top: p.top };
    case 'enclosure': {
      const doors = { ...Object.fromEntries(SIDES.filter((s) => p[DOOR_KEYS[s].door]).map((s) => [s, p[DOOR_KEYS[s].width]])), ...p.slanted };
      const shape = { kind, id: p.id, rect, y: p.y, doors, ...(Number.isFinite(p.top) ? { top: p.top } : {}) };
      if (!p.outline) return shape;
      const was = cornersBounds(p.outline);
      return withOutline({ ...shape, outline: p.outline }, p.outline.map((q) => ({ x: q.x + p.x0 - was.x0, z: q.z + p.z0 - was.z0 })));
    }
  }
}

/** The sides an Enclosure has (an outline may have no edge that faces one way). */
const sidesOf = (b: EnclosureBrush): Side[] => SIDES.filter((s) => enclosureEdges(b).some((e) => e.key === s));

/** The panel's keys for each side's doorway (an Enclosure's). */
const DOOR_KEYS: Readonly<Record<Side, { door: 'doorN' | 'doorE' | 'doorS' | 'doorW'; width: 'widthN' | 'widthE' | 'widthS' | 'widthW' }>> = {
  n: { door: 'doorN', width: 'widthN' },
  e: { door: 'doorE', width: 'widthE' },
  s: { door: 'doorS', width: 'widthS' },
  w: { door: 'doorW', width: 'widthW' },
};

export interface EditorFolders {
  /** Bring the folders up to the session: the Brush and prop folders for the selection, the Look and Map folders, the undo buttons. */
  readonly sync: () => void;
  /** The source's shape changed (levels, Objectives): the Levels folder is built again now, and the Map folder at the next `sync`. */
  readonly reshape: () => void;
  /** Make `kind` the prop tool's kind (the Look folder and the top view), without taking the tool. */
  readonly propKind: (kind: PropKind) => void;
  /** The material swatches, drawn again (once their textures are read). */
  readonly refreshSwatches: () => void;
}

export function addFolders(editor: EditorUi, checks: EditorChecks, menus: EditorMenus): EditorFolders {
  const { pane, session, tuning, view, ui, checkTuning, say, settingsEdit, withSelection, rebuild } = editor;
  const { setTool, setLevel, setShowAll, setMirror, unlink, duplicate, remove, levelEdit } = menus;

  // --- Tools and edits ----------------------------------------------------
  pane.addBinding(ui, 'tool', { label: 'tool', options: Object.fromEntries((['select', ...BRUSH_KINDS, 'arc', 'lava', 'polygon', 'octagon', 'circle', 'curve', 'objective', 'prop'] as Tool[]).map((t) => [TOOL_LABELS[t], t])) }).on('change', () => editor.toolbar?.update());
  const edits = pane.addFolder({ title: 'Edit' });
  const undoButton = edits.addButton({ title: 'Undo (Ctrl+Z)' });
  const redoButton = edits.addButton({ title: 'Redo (Ctrl+Shift+Z)' });
  undoButton.on('click', () => {
    session.undo();
    rebuild();
  });
  redoButton.on('click', () => {
    session.redo();
    rebuild();
  });
  edits.addButton({ title: 'Duplicate (Ctrl+D)' }).on('click', duplicate);
  edits.addButton({ title: 'Delete (Del)' }).on('click', remove);
  edits.addButton({ title: 'Paint earlier ([)' }).on('click', withSelection((id) => session.reorder(id, -1)));
  edits.addButton({ title: 'Paint later (])' }).on('click', withSelection((id) => session.reorder(id, 1)));
  edits.addBinding(ui, 'mirror', { label: 'mirror mode (M)' }).on('change', (e) => !editor.syncing && setMirror(e.value));
  edits.addButton({ title: 'Unlink its twin' }).on('click', unlink);

  // --- Levels -------------------------------------------------------------
  let levelsFolder: FolderApi | undefined;
  const buildLevels = () => {
    if (levelsFolder) pane.remove(levelsFolder);
    const f = pane.addFolder({ title: 'Levels', index: 4 });
    levelsFolder = f;
    ui.level = session.level;
    ui.showAll = session.showAll;
    f.addBinding(ui, 'level', { label: 'editing', options: Object.fromEntries(session.source.levels.map((y) => [`${y} m`, y])) }).on('change', (e) => {
      if (editor.syncing) return;
      setLevel(e.value);
    });
    f.addBinding(ui, 'showAll', { label: 'show all levels' }).on('change', (e) => {
      if (editor.syncing) return;
      setShowAll(e.value);
    });
    f.addButton({ title: 'Add a level above (+)' }).on('click', () => levelEdit(() => session.addLevelNear('above')));
    f.addButton({ title: 'Add a level below' }).on('click', () => levelEdit(() => session.addLevelNear('below')));
    f.addBinding(ui, 'newLevel', { label: 'height (m)', step: 0.5 });
    f.addButton({ title: 'Add level at this height' }).on('click', () => {
      try {
        session.addLevel(ui.newLevel);
      } catch (e) {
        say(e instanceof Error ? e.message : String(e));
      }
      rebuild();
    });
    f.addButton({ title: 'Remove the level being edited' }).on('click', () => {
      try {
        session.removeLevel(session.level);
      } catch (e) {
        say(e instanceof Error ? e.message : String(e));
      }
      rebuild();
    });
  };

  // --- The selected Brush -------------------------------------------------
  let brushFolder: FolderApi | undefined;
  /** What the Brush folder was built for: rebuilt when this changes, otherwise only refreshed (so a field being dragged keeps its grip). */
  let brushKey = '';
  /** The selected Brush's material, picked from swatches (its texture as the map is drawn). */
  let materialGrid: PictureGrid | null = null;
  const props = {} as BrushProps;
  const commitProps = () => {
    const sel = session.selection;
    if (!sel || editor.syncing) return;
    try {
      session.replaceBrush(sel.id, brushFromProps(sel.kind, props));
      view.flagged = [];
    } catch (e) {
      say(e instanceof Error ? e.message : String(e));
    }
    editor.sync();
    view.redraw();
  };
  const buildBrush = () => {
    const sel = session.selection;
    const levels = session.source.levels;
    const key = sel ? `${sel.id}|${sel.kind}|${sel.kind === 'ramp' ? sel.up : sel.kind === 'enclosure' ? `${sel.y}${sidesOf(sel).join('')}` : sel.kind === 'hazard' ? sel.hazard : ''}|${levels.join(',')}|${session.source.grid.step}|${sel.twin ?? ''}` : '';
    if (key === brushKey && brushFolder) {
      if (sel) propsOf(sel, props);
      materialGrid?.set(props.material);
      editor.syncing = true;
      brushFolder.refresh();
      editor.syncing = false;
      return;
    }
    brushKey = key;
    if (brushFolder) pane.remove(brushFolder);
    brushFolder = undefined;
    materialGrid = null;
    if (!sel) return;
    propsOf(sel, props);
    const twin = sel.twin === undefined ? '' : sel.twin === sel.id ? ' (its own twin)' : ` (twin ${sel.twin})`;
    const f = pane.addFolder({ title: `Brush: ${sel.kind} ${sel.id}${twin}`, index: 4 });
    brushFolder = f;
    const step = session.source.grid.step;
    const half = session.source.size / 2;
    const level = { options: Object.fromEntries(levels.map((y) => [`${y} m`, y])) };
    const coord = { step, min: -half, max: half };
    f.addBinding(props, 'id');
    if (isSegment(sel)) {
      // A Rail's or Wall's ends lie on the vertex step (free Brushes, Stage 1); its middle corners are dragged by their handles.
      const end = { ...coord, step: VERTEX_STEP };
      f.addBinding(props, 'ax', { label: 'a x', ...end });
      f.addBinding(props, 'az', { label: 'a z', ...end });
      f.addBinding(props, 'bx', { label: 'b x', ...end });
      f.addBinding(props, 'bz', { label: 'b z', ...end });
    } else {
      f.addBinding(props, 'x0', { label: 'west x0', ...coord });
      f.addBinding(props, 'x1', { label: 'east x1', ...coord });
      f.addBinding(props, 'z0', { label: 'south z0', ...coord });
      f.addBinding(props, 'z1', { label: 'north z1', ...coord });
    }
    switch (sel.kind) {
      case 'floor':
      case 'deck':
      case 'hole':
        f.addBinding(props, 'y', { label: 'level', ...level });
        break;
      case 'hazard':
        f.addBinding(props, 'y', { label: 'level', ...level });
        f.addBinding(props, 'hazard', { options: { lava: 'lava', water: 'water', abyss: 'abyss' } });
        break;
      case 'platform':
        f.addBinding(props, 'top', { label: 'top level', ...level });
        break;
      case 'block':
        f.addBinding(props, 'top', { label: 'top (m)', step: 0.5, min: 0.5 });
        break;
      case 'ramp': {
        f.addBinding(props, 'lo', { label: 'foot level', ...level });
        f.addBinding(props, 'hi', { label: 'top level', ...level });
        // A free Ramp (Stage 4) rises from its first corners to its last: no side, no rails.
        if (isFreeRamp(sel)) break;
        f.addBinding(props, 'up', { label: 'rises toward', options: Object.fromEntries(SIDES.map((s) => [SIDE_LABELS[s], s])) });
        const [sa, sb] = rampLongSides(sel.up);
        f.addBinding(props, 'railA', { label: `rail ${sa}` });
        f.addBinding(props, 'railB', { label: `rail ${sb}` });
        break;
      }
      case 'rail':
        f.addBinding(props, 'y', { label: 'stands on', ...level });
        f.addBinding(props, 'height', { label: 'height (m)', step: 0.25, min: 0.25 });
        break;
      case 'wall':
        f.addBinding(props, 'bottom', { label: 'bottom (m)', step: 0.5 });
        f.addBinding(props, 'top', { label: 'top (m)', step: 0.5 });
        break;
      case 'enclosure': {
        const top = enclosureTop(sel, levels);
        f.addBinding(props, 'y', { label: `floor level (ceiling ${top === null ? 'none' : `${top} m`})`, ...level });
        for (const s of sidesOf(sel)) {
          f.addBinding(props, DOOR_KEYS[s].door, { label: `doorway ${SIDE_LABELS[s]}` });
          f.addBinding(props, DOOR_KEYS[s].width, { label: `  width (m)`, step, min: step });
        }
        break;
      }
    }
    // Its material (render-only), picked from swatches: a Hole and a Hazard have none of their own (a Hazard's kind is picked the same way).
    if (sel.kind === 'hazard') {
      const grid = pictureGrid(
        (['lava', 'water', 'abyss'] as const).map((h) => ({ value: h, label: h, picture: () => hazardSwatch(h) })),
        props.hazard,
        (h) => {
          const b = session.selection;
          if (b?.kind === 'hazard') settingsEdit(() => session.replaceBrush(b.id, { ...b, hazard: h as HazardKind }));
        },
      );
      f.element.appendChild(grid.element);
    } else if (sel.kind !== 'hole') {
      const { material: _m, ...plain } = sel;
      const own = materialOf(plain as Brush, session.source);
      const grid = pictureGrid(
        [{ value: '', label: 'default', title: `its kind's own (${own})`, picture: () => materialSwatch(own) }, ...MAP_MATERIALS.map((m) => ({ value: m, label: m, picture: () => materialSwatch(m) }))],
        props.material,
        (m) => {
          const b = session.selection;
          if (!b || b.kind === 'hole' || b.kind === 'hazard') return;
          const { material: _old, ...rest } = b;
          settingsEdit(() => session.replaceBrush(b.id, (m === '' ? rest : { ...rest, material: m }) as Brush));
        },
      );
      const head = document.createElement('div');
      head.textContent = 'material';
      head.style.cssText = 'padding:6px 8px 0;color:#999;font:11px system-ui,sans-serif';
      f.element.append(head, grid.element);
      materialGrid = grid;
    }
    f.on('change', (e) => {
      if (e.last) commitProps();
    });
  };

  // --- Map settings, markers and the Lobby card (Stage 3) ------------------
  /** The settings as the panel edits them, brought up to the source by `syncMap`. */
  const settings = {
    name: '',
    size: 0,
    front: 0,
    standard: 0,
    max: 0,
    fits: '',
    ownTickets: false,
    tickets: 0,
    base0x: 0,
    base0z: 0,
    base1x: 0,
    base1z: 0,
    cell: 5,
    label: '',
    where: '',
    blurb: '',
    art: '',
  };
  /** Each Objective's numbers as the panel edits them: `named` whether it names its level, `y` that level. */
  type ObjectiveProps = Omit<SourceObjective, 'y'> & { named: boolean; y: number };
  let objectiveProps: ObjectiveProps[] = [];
  const objectiveOf = (p: ObjectiveProps): SourceObjective => {
    const o = { id: p.id, x: p.x, z: p.z, weight: p.weight, owner: p.owner, spawn: p.spawn };
    return p.named ? { ...o, y: p.y } : o;
  };
  let mapFolder: FolderApi | undefined;
  /** What the Map folder was built for (the Objectives, the levels, the selected Objective): rebuilt when it changes, else refreshed. */
  let mapKey = '';
  let mapExpanded = false;
  let previewKey = '';
  const preview = document.createElement('div');
  preview.style.cssText = 'margin:4px 8px 8px;height:64px;border-radius:6px;display:flex;flex-direction:column;justify-content:flex-end;padding:6px 8px;box-sizing:border-box;color:#fff;font:12px/1.3 system-ui,sans-serif;text-shadow:0 1px 2px #000';
  const syncMap = () => {
    const s = session.source;
    const lobby: SourceLobby = s.lobby ?? {};
    Object.assign(settings, {
      name: s.name,
      size: s.size,
      front: s.front,
      standard: s.armySize.standard,
      max: s.armySize.max,
      fits: `${maxArmySize({ ...tuning.battle, deploy: { ...tuning.battle.deploy, front: s.front } })} a side from this front`,
      ownTickets: s.ticketsPerSoldier !== undefined,
      tickets: s.ticketsPerSoldier ?? tuning.battle.tickets.perSoldier,
      base0x: s.bases[0].x,
      base0z: s.bases[0].z,
      base1x: s.bases[1].x,
      base1z: s.bases[1].z,
      cell: s.grid.cell,
      label: lobby.label ?? '',
      where: lobby.where ?? '',
      blurb: lobby.blurb ?? '',
      art: lobby.art ?? '',
    });
    objectiveProps = s.objectives.map((o) => ({ ...o, named: o.y !== undefined, y: o.y ?? session.level }));
    // The card as the Lobby shows it (`battleMapCard`), drawn again only when it changes.
    const card = battleMapCard(s.name, s.lobby);
    const cardKey = JSON.stringify(card);
    if (cardKey !== previewKey) {
      previewKey = cardKey;
      preview.style.background = card.art;
      preview.replaceChildren(Object.assign(document.createElement('b'), { textContent: card.label }), Object.assign(document.createElement('span'), { textContent: card.blurb }));
    }
    const picked = session.marker?.kind === 'objective' ? session.marker.id : '';
    const key = `${s.objectives.map((o) => o.id).join(',')}|${s.levels.join(',')}|${picked}`;
    if (key !== mapKey || !mapFolder) return buildMap(key);
    // Each Objective's folder binds its own record: brought up in place (`sync` then refreshes the whole panel).
    objectiveBound.forEach((bound, k) => Object.assign(bound, objectiveProps[k]));
  };
  /** The records the Objectives' folders are bound to (kept, so a refresh shows new values). */
  let objectiveBound: ObjectiveProps[] = [];
  const buildMap = (key: string) => {
    if (mapFolder) {
      mapExpanded = mapFolder.expanded;
      pane.remove(mapFolder);
    }
    mapKey = key;
    const picked = session.marker?.kind === 'objective' ? session.marker.id : null;
    if (picked !== null) mapExpanded = true;
    const f = pane.addFolder({ title: 'Map', expanded: mapExpanded });
    mapFolder = f;
    const levels = { options: Object.fromEntries(session.source.levels.map((y) => [`${y} m`, y])) };
    editor.syncing = true;
    try {
      f.addBinding(settings, 'name', { label: 'name' }).on('change', (e) => settingsEdit(() => session.setSettings({ name: e.value })));
      f.addBinding(settings, 'size', { label: 'size (m)', readonly: true, format: (v: number) => `${v} (the Battle's field)` });
      // The coarse grid: drawn, a click's Brush and a duplicate's offset. The destination fields' cell keeps Walls off its dots (Stage 6).
      const flowCell = checkTuning().battle.crowd.flowCell;
      const cells = { [`${flowCell} m (the destination fields' cell)`]: flowCell, ...(flowCell === 5 ? {} : { '5 m': 5 }) };
      f.addBinding(settings, 'cell', { label: 'coarse grid', options: cells }).on('change', (e) => settingsEdit(() => session.setSettings({ grid: { ...session.source.grid, cell: e.value } })));
      f.addBinding(settings, 'front', { label: 'front (m)', step: session.source.grid.step, min: session.source.grid.step }).on('change', (e) => {
        if (e.last) settingsEdit(() => session.setSettings({ front: e.value }));
      });
      const army = () => settingsEdit(() => session.setSettings({ armySize: { standard: settings.standard, max: settings.max } }));
      f.addBinding(settings, 'standard', { label: 'army standard', step: 1, min: 1 }).on('change', (e) => e.last && army());
      f.addBinding(settings, 'max', { label: 'army most', step: 1, min: 1 }).on('change', (e) => e.last && army());
      f.addBinding(settings, 'fits', { label: 'fits', readonly: true });
      const tickets = () => settingsEdit(() => session.setTickets(settings.ownTickets ? settings.tickets : undefined));
      f.addBinding(settings, 'ownTickets', { label: 'own Tickets' }).on('change', tickets);
      f.addBinding(settings, 'tickets', { label: 'Tickets a Soldier', step: 0.1, min: 0.1 }).on('change', (e) => e.last && settings.ownTickets && tickets());

      const bases = () =>
        settingsEdit(() =>
          session.setSettings({
            bases: [
              { x: settings.base0x, z: settings.base0z },
              { x: settings.base1x, z: settings.base1z },
            ],
          }),
        );
      const bf = f.addFolder({ title: 'Bases', expanded: false });
      for (const k of ['base0x', 'base0z', 'base1x', 'base1z'] as const) bf.addBinding(settings, k, { label: `Team ${k[4]} ${k[5]}`, step: session.source.grid.step }).on('change', (e) => e.last && bases());

      const lf = f.addFolder({ title: 'Lobby card', expanded: false });
      const LOBBY_LABELS: Record<keyof SourceLobby, string> = { label: 'label', where: 'where (… meet ___ and fight)', blurb: 'blurb', art: 'art (CSS background)' };
      for (const k of ['label', 'where', 'blurb', 'art'] as const)
        lf.addBinding(settings, k, { label: LOBBY_LABELS[k] }).on('change', (e) =>
          settingsEdit(() => {
            // A background the browser cannot read would leave the Lobby's card with no picture.
            if (k === 'art' && e.value.trim() !== '' && !CSS.supports('background', e.value)) throw new Error(`"${e.value}" is not a CSS background the browser reads (try linear-gradient(180deg, #8fb4d8, #3b5f25))`);
            session.setLobby({ [k]: e.value });
          }),
        );
      lf.element.appendChild(preview);

      objectiveBound = objectiveProps.map((o) => ({ ...o }));
      objectiveBound.forEach((o) => {
        const id = o.id;
        const of = f.addFolder({ title: `Objective ${id}`, expanded: id === picked });
        of.addBinding(o, 'id');
        of.addBinding(o, 'x', { step: session.source.grid.step });
        of.addBinding(o, 'z', { step: session.source.grid.step });
        of.addBinding(o, 'weight', { step: 0.1, min: 0.1 });
        of.addBinding(o, 'owner', { label: 'starts owned by', options: { nobody: -1, 'Team 0': 0, 'Team 1': 1 } });
        of.addBinding(o, 'spawn');
        of.addBinding(o, 'named', { label: 'names its level' });
        of.addBinding(o, 'y', { label: 'level (y)', ...levels });
        of.on('change', (e) => {
          if (e.last) settingsEdit(() => session.replaceObjective(id, objectiveOf(o)));
        });
        of.addButton({ title: 'Earlier in the order' }).on('click', () => settingsEdit(() => session.reorderObjective(id, -1)));
        of.addButton({ title: 'Later in the order' }).on('click', () => settingsEdit(() => session.reorderObjective(id, 1)));
        of.addButton({ title: 'Remove' }).on('click', () => settingsEdit(() => session.removeObjective(id)));
      });
      f.addButton({ title: 'Place an Objective (O, then click)' }).on('click', () => setTool('objective'));
    } finally {
      editor.syncing = false;
    }
  };

  // --- The Arc tool (free Brushes, Stage 1): what it draws ------------------
  const arcFolder = pane.addFolder({ title: 'Arc tool', expanded: false });
  arcFolder.addBinding(view.arc, 'kind', { label: 'draws a', options: { Wall: 'wall', Rail: 'rail' } });
  arcFolder.addBinding(view.arc, 'sweep', { label: 'sweep (°, clockwise)', min: -360, max: 360, step: 15 }).on('change', () => {
    // Sides past the cap for the new sweep come down to it (ARC_SIDES_PER_TURN to a full turn).
    if (view.arc.sides > arcSidesCap(view.arc.sweep)) view.arc.sides = arcSidesCap(view.arc.sweep);
    arcFolder.refresh();
  });
  arcFolder.addBinding(view.arc, 'sides', { min: 1, max: ARC_SIDES_PER_TURN, step: 1 }).on('change', () => {
    if (view.arc.sides > arcSidesCap(view.arc.sweep)) {
      view.arc.sides = arcSidesCap(view.arc.sweep);
      arcFolder.refresh();
    }
  });
  arcFolder.addButton({ title: 'Draw an arc (C, then drag from its centre)' }).on('click', () => setTool('arc'));

  // --- The Polygon, Octagon and Circle tools (free Brushes, Stage 2): what they lay ---
  const shapeFolder = pane.addFolder({ title: 'Shape tools', expanded: false });
  shapeFolder.addBinding(view.shape, 'lays', { label: 'lays a', options: { Floor: 'floor', Deck: 'deck', 'Hazard (lava)': 'hazard', Hole: 'hole', Platform: 'platform', 'Room (Enclosure)': 'enclosure', 'Lava pool': 'lava' } satisfies Record<string, OutlineLays> });
  shapeFolder.addBinding(view.shape, 'sides', { label: 'circle sides', min: CIRCLE_SIDES_MIN, max: CIRCLE_SIDES_CAP, step: 1 });
  shapeFolder.addButton({ title: 'Polygon (G: click its corners)' }).on('click', () => setTool('polygon'));
  shapeFolder.addButton({ title: 'Octagon (N: drag out its box)' }).on('click', () => setTool('octagon'));
  shapeFolder.addButton({ title: 'Circle (I: drag from its centre)' }).on('click', () => setTool('circle'));

  // --- The Curved Ramp tool (free Brushes, Stage 4) ---
  const curveFolder = pane.addFolder({ title: 'Curved Ramp', expanded: false });
  curveFolder.addBinding(view.curve, 'width', { label: 'width (m)', min: 1, max: 12, step: 0.5 });
  curveFolder.addBinding(view.curve, 'sweep', { label: 'sweep (°, − anticlockwise)', min: -CURVE_SWEEP_MAX, max: CURVE_SWEEP_MAX, step: 15 });
  curveFolder.addBinding(view.curve, 'slices', { min: CURVE_SLICES_MIN, max: RAMP_SLICE_CAP, step: 1 });
  curveFolder.addButton({ title: 'Curved Ramp (U: drag from its centre to its foot)' }).on('click', () => setTool('curve'));

  // --- The look (Stage 5): the sky, the prop tool and the selected prop -----
  const lookUi = { sky: 'dusk' as BattleSky, propKind: 'tree' as PropKind };
  const lookFolder = pane.addFolder({ title: 'Look', expanded: false });
  lookFolder.addBinding(lookUi, 'sky', { label: 'sky and light', options: Object.fromEntries(BATTLE_SKIES.map((k) => [SKY_LABELS[k], k])) }).on('change', (e) => {
    // The 3D view shows it once the checks have run on the edited source.
    settingsEdit(() => session.setSky(e.value === 'dusk' ? undefined : e.value));
  });
  lookFolder.addBinding(lookUi, 'propKind', { label: 'prop tool places', options: Object.fromEntries(PROP_KINDS.map((k) => [k, k])) }).on('change', (e) => {
    view.propKind = e.value;
    propGrid.set(e.value);
  });
  lookFolder.addButton({ title: 'Place props (T, then click)' }).on('click', () => setTool('prop'));
  // The prop tool's kind by its mark: a click picks it and takes the prop tool, so the next click on the field places one.
  const propGrid = pictureGrid(
    PROP_KINDS.map((k) => ({ value: k, label: k, title: `Place ${k}s (then click on the field)`, picture: () => PROP_ICONS[k] })),
    lookUi.propKind,
    (k) => {
      lookUi.propKind = k as PropKind;
      view.propKind = k as PropKind;
      propGrid.set(k);
      setTool('prop');
    },
    24,
  );
  lookFolder.element.appendChild(propGrid.element);
  lookFolder.addBinding(ui, 'look3d', { label: '3D view shows the look' }).on('change', () => !editor.syncing && checks.drawChecks());
  let propFolder: FolderApi | undefined;
  let propKey = '';
  /** The selected prop's numbers as the panel edits them (`team` -1: plain). */
  const propUi = { id: '', kind: 'tree' as PropKind, x: 0, z: 0, y: 0, turn: 0, team: -1 };
  const propOf = (): SourceProp => {
    const p = { id: propUi.id, kind: propUi.kind, x: propUi.x, z: propUi.z, y: propUi.y, turn: propUi.turn };
    return propUi.kind === 'banner' && propUi.team >= 0 ? { ...p, team: propUi.team as 0 | 1 } : p;
  };
  const buildProp = () => {
    const p = session.prop;
    const key = p ? `${p.id}|${p.kind}|${session.source.levels.join(',')}` : '';
    if (p) Object.assign(propUi, { ...p, team: p.team ?? -1 });
    if (key === propKey && propFolder) return;
    propKey = key;
    if (propFolder) pane.remove(propFolder);
    propFolder = undefined;
    if (!p) return;
    const f = pane.addFolder({ title: `Prop: ${p.kind} ${p.id}`, index: 4 });
    propFolder = f;
    editor.syncing = true;
    try {
      const coord = { step: session.source.grid.step, min: -session.source.size / 2, max: session.source.size / 2 };
      f.addBinding(propUi, 'id');
      f.addBinding(propUi, 'kind', { options: Object.fromEntries(PROP_KINDS.map((k) => [k, k])) });
      f.addBinding(propUi, 'x', coord);
      f.addBinding(propUi, 'z', coord);
      f.addBinding(propUi, 'y', { label: 'stands on', options: Object.fromEntries(session.source.levels.map((y) => [`${y} m`, y])) });
      f.addBinding(propUi, 'turn', { label: 'turn (°)', min: 0, max: 345, step: 15 });
      if (p.kind === 'banner') f.addBinding(propUi, 'team', { label: 'colour', options: { plain: -1, 'Team 0': 0, 'Team 1': 1 } });
      f.on('change', (e) => {
        if (e.last) settingsEdit(() => session.replaceProp(p.id, propOf()));
      });
      f.addButton({ title: 'Remove (Del)' }).on('click', () => settingsEdit(() => session.removeProp(p.id)));
    } finally {
      editor.syncing = false;
    }
  };

  return {
    sync: () => {
      buildBrush();
      buildProp();
      lookUi.sky = session.source.look?.sky ?? 'dusk';
      ui.mirror = session.source.mirror === true;
      syncMap();
      undoButton.disabled = !session.canUndo;
      redoButton.disabled = !session.canRedo;
    },
    reshape: () => {
      buildLevels();
      mapKey = '';
    },
    propKind: (k) => {
      lookUi.propKind = k;
      view.propKind = k;
      propGrid.set(k);
    },
    refreshSwatches: () => materialGrid?.refresh(),
  };
}
