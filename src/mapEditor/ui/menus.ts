/**
 * The Map Editor's quick edits (docs/plans/refactor.md, Stage 7): the commands the panel, the toolbar, the right-click menu and the keys share
 * (the tool, the level, the view, the panel, mirror mode, copy and paste, delete, turn), the toolbar (`toolbar.ts`), the key sheet (`?`), and
 * the right-click menu of what lies under the pointer (`contextMenu.ts`, built here by `menuAt`: a Brush's copy, turn, paint order, level,
 * kind, material, rails, doorways and the Brushes under it; an Objective's spawn, Owner and weight; a prop's kind and turn; and on any ground,
 * paste, a cell of any Brush, an Objective or a prop there).
 */
import { BRUSH_KINDS, enclosureEdges, isFreeRamp, DOOR_WIDTH, MAP_MATERIALS, PROP_KINDS, SIDES, type Brush, type EnclosureBrush, type EnclosureEdge, type GroundPoint, type PropKind } from '../../map/source';
import { boundsOf, brushLevels, handleAt, isSegment, segmentDistance, levelStep, rampLongSides, type Marker } from '../session';
import { materialOf } from '../look';
import { showMenu, type MenuItem } from './contextMenu';
import { hazardSwatch, materialSwatch, PROP_ICONS, TOOL_ICONS } from './icons';
import { Toolbar } from './toolbar';
import type { Tool } from './topView';
import { SIDE_LABELS, TOOL_LABELS, type EditorUi, type ViewMode } from './editorUi';
import type { EditorChecks } from './checks';
import type { EditorFiles } from './files';

/** What the menus need of the panel's folders (made after them). */
export interface MenusHost {
  /** Make `kind` the prop tool's kind (the Look folder and the top view), without taking the tool. */
  readonly propKind: (kind: PropKind) => void;
}

export interface EditorMenus {
  readonly setTool: (t: Tool) => void;
  readonly setLevel: (y: number) => void;
  readonly setShowAll: (on: boolean) => void;
  readonly setView: (mode: ViewMode) => void;
  readonly setPanel: (on: boolean) => void;
  readonly setMirror: (on: boolean) => void;
  /** Copy the selected Brush (false, with a word in the status, when none is selected). */
  readonly copy: () => boolean;
  /** Paste the copied Brush at `at` (null: a coarse cell east of where it was copied from). */
  readonly paste: (at: GroundPoint | null) => void;
  readonly duplicate: () => void;
  /** Delete the selected Brush. */
  readonly remove: () => void;
  /** Delete the selection: an Objective, a prop or a Brush. */
  readonly deleteSelected: () => void;
  /** A quarter turn (Q): the selected Brush about its middle, or the selected prop. */
  readonly rotateSelected: () => void;
  /** Unlink the selection's twin. */
  readonly unlink: () => void;
  /** A change to the levels (they shape the panel): refused with its reason, then the panel rebuilt for them. */
  readonly levelEdit: (f: () => unknown) => void;
  readonly toggleHelp: () => void;
  readonly helpShown: () => boolean;
}

export function addMenus(editor: EditorUi, checks: EditorChecks, files: EditorFiles, host: MenusHost): EditorMenus {
  const { container, session, view, view3d, ui, say, refreshPane, settingsEdit, withSelection, rebuild } = editor;
  const setTool = (t: Tool) => {
    if (t !== ui.tool) view.cancelPolygon();
    ui.tool = t;
    refreshPane();
    view.redraw();
  };
  const setLevel = (y: number) => {
    session.level = y;
    ui.level = y;
    refreshPane();
    view.redraw();
  };
  const setShowAll = (on: boolean) => {
    session.showAll = on;
    ui.showAll = on;
    refreshPane();
    view.redraw();
  };
  const setView = (mode: ViewMode) => {
    ui.view = mode;
    editor.layoutViews(mode);
    checks.drawChecks();
    refreshPane();
  };
  // Stage 6: half-turn mirror mode, and turning a twin pair back into two free parts.
  const setMirror = (on: boolean) =>
    settingsEdit(() => {
      session.setMirror(on);
      say(on ? 'Mirror mode: what you place gets its half-turn twin (dashed cyan), edited with it; parts already each other’s half turn are linked, and Team 1’s Base is put at the half turn of Team 0’s (Ctrl+Z to undo).' : 'Mirror mode off: new parts are free; twins stay linked until unlinked.');
    });
  const unlink = () => {
    const m = session.marker;
    const target = session.selected ?? (m?.kind === 'objective' || m?.kind === 'prop' ? m : null);
    if (target === null) return say('Select a Brush, an Objective or a prop with a twin first');
    settingsEdit(() => session.unlink(target));
  };
  const duplicate = withSelection((id) => session.duplicateBrush(id));
  const remove = withSelection((id) => session.deleteBrush(id));
  /** The editor's clipboard: a Brush as it was copied (Ctrl+C, or the menu), pasted under the pointer with Ctrl+V. */
  let clipboard: Brush | null = null;
  const copy = (): boolean => {
    const b = session.selection;
    if (!b) {
      say('Select a Brush to copy');
      return false;
    }
    clipboard = b;
    say(`Copied ${b.kind} ${b.id}: Ctrl+V (or right-click, Paste here) puts a copy under the pointer`);
    return true;
  };
  const paste = (at: GroundPoint | null) => {
    const b = clipboard;
    if (!b) return say('Copy a Brush first (Ctrl+C)');
    // Off the view, a coarse cell east of where it was copied from.
    const r = boundsOf(b);
    const to = at ?? { x: (r.x0 + r.x1) / 2 + session.source.grid.cell, z: (r.z0 + r.z1) / 2 };
    settingsEdit(() => session.pasteBrush(b, to));
  };
  const deleteSelected = () => {
    const m = session.marker;
    if (m?.kind === 'objective') settingsEdit(() => session.removeObjective(m.id));
    else if (m?.kind === 'prop') settingsEdit(() => session.removeProp(m.id));
    else remove();
  };
  const rotateSelected = () => {
    const p = session.prop;
    if (p) return settingsEdit(() => session.replaceProp(p.id, { ...p, turn: (p.turn + 90) % 360 }));
    withSelection((id) => session.rotateBrush(id))();
  };

  const levelEdit = (f: () => unknown) => {
    try {
      const y = f();
      if (typeof y === 'number') say(`Editing the new level at ${y} m (1 … 9 or PageUp/PageDown to change level)`);
    } catch (e) {
      say(e instanceof Error ? e.message : String(e));
    }
    rebuild();
  };
  const addLevelAt = () => {
    const top = session.source.levels[session.source.levels.length - 1]!;
    const raw = prompt('Height of the new level (m)', String(top + levelStep(session.source.levels)));
    if (raw === null || raw.trim() === '') return;
    const y = Number(raw);
    levelEdit(() => {
      session.addLevel(y);
      return y;
    });
  };
  /** The levels' items: add one above the top, below the bottom, between `at` and the next, or at a typed height; remove `at`. */
  const levelItems = (at: number | null): MenuItem[] => {
    const levels = session.source.levels;
    const top = levels[levels.length - 1]!;
    const k = at === null ? -1 : levels.indexOf(at);
    const items: MenuItem[] = [];
    if (at !== null) items.push({ label: `Level ${at} m`, header: true }, { label: 'Edit it', checked: session.level === at, action: () => setLevel(at) });
    items.push(
      { label: `Add a level above (${top + levelStep(levels)} m)`, hint: '+', action: () => levelEdit(() => session.addLevelNear('above')) },
      { label: `Add a level below (${levels[0]! - levelStep(levels, true)} m)`, action: () => levelEdit(() => session.addLevelNear('below')) },
    );
    if (at !== null && k + 1 < levels.length)
      items.push({
        label: `Add a level between ${at} m and ${levels[k + 1]} m`,
        action: () =>
          levelEdit(() => {
            session.level = at;
            return session.addLevelNear('between');
          }),
      });
    items.push({ label: 'Add a level at a height…', action: addLevelAt });
    if (at !== null) items.push('separator', { label: 'Remove this level', disabled: levels.length === 1, action: () => levelEdit(() => session.removeLevel(at)) });
    return items;
  };
  const setPanel = (on: boolean) => {
    editor.panelShown = on;
    try {
      localStorage.setItem('mapEditor.panel', on ? 'shown' : 'hidden');
    } catch {
      // Not remembered.
    }
    editor.paneBox.style.display = on ? '' : 'none';
    editor.layoutViews(ui.view);
    checks.drawChecks();
    refreshPane();
  };

  // --- The toolbar and the key sheet -----------------------------------------
  const toolbarState = () => ({
    tool: ui.tool,
    levels: session.source.levels,
    level: session.level,
    showAll: session.showAll,
    mirror: session.source.mirror === true,
    view: ui.view,
    canUndo: session.canUndo,
    canRedo: session.canRedo,
    panel: editor.panelShown,
  });
  editor.toolbar = new Toolbar(container, toolbarState, {
    tool: setTool,
    undo: () => {
      session.undo();
      rebuild();
    },
    redo: () => {
      session.redo();
      rebuild();
    },
    level: setLevel,
    showAll: setShowAll,
    mirror: (on) => setMirror(on),
    view: setView,
    playtest: files.playtest,
    help: () => toggleHelp(),
    addLevel: () => levelEdit(() => session.addLevelNear('above')),
    levelMenu: (y, x, yy) => showMenu(x, yy, levelItems(y)),
    panel: setPanel,
  });

  const helpBox = document.createElement('div');
  helpBox.style.cssText =
    'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);max-width:min(640px,calc(100% - 32px));max-height:80vh;overflow:auto;padding:12px 16px;background:rgba(18,20,26,0.96);color:#ddd;font:12px/1.5 system-ui,sans-serif;border:1px solid #444;border-radius:6px;z-index:8;display:none';
  const SHORTCUTS: readonly (readonly [string, string])[] = [
    ['V F D P R H Z L W B E O T', 'tools: select, Floor, Deck, Platform, Ramp, Hole, Hazard, Rail, Wall, Block, Enclosure, Objective, prop'],
    ['Right-click', 'what you can do with what is there (a Brush, an Objective, a prop, or the ground)'],
    ['Click again', 'on the selected Brush, without moving: the Brush under it'],
    ['Alt-drag', 'a copy of the Brush'],
    ['Double-click', 'a faded Brush: edit its level'],
    ['1 … 9, PageUp / PageDown', 'the level being edited'],
    ['+', 'add a level over the top one (right-click a level on the toolbar for more)'],
    ['A', 'show every level (the others faded), or only the one being edited'],
    ['Q', 'turn the selected Brush (or prop) a quarter clockwise'],
    ['Ctrl+C / Ctrl+X / Ctrl+V', 'copy, cut, paste under the pointer'],
    ['Ctrl+D', 'duplicate (a coarse cell east)'],
    ['Del', 'delete the selection'],
    ['[ / ]', 'paint earlier, later'],
    ['Arrows (Shift: a coarse cell)', 'nudge the selection'],
    ['Ctrl+Z / Ctrl+Shift+Z', 'undo, redo'],
    ['M', 'mirror mode'],
    ['Home', 'frame the whole field'],
    ['\\', 'show or hide the side panel'],
    ['Space-drag, right-drag', 'pan (the wheel zooms)'],
    ['Ctrl+S / Ctrl+Enter', 'save, play-test'],
    ['Esc', 'the select tool, nothing selected'],
  ];
  helpBox.innerHTML = `<div style="font-weight:600;margin-bottom:6px">Map Editor keys <span style="color:#888;font-weight:400">(? or Esc closes)</span></div><table style="border-collapse:collapse">${SHORTCUTS.map(([k, v]) => `<tr><td style="padding:2px 14px 2px 0;color:#ffe14d;white-space:nowrap;vertical-align:top">${k}</td><td>${v}</td></tr>`).join('')}</table>`;
  helpBox.addEventListener('pointerdown', () => (helpBox.style.display = 'none'));
  container.appendChild(helpBox);
  const toggleHelp = () => {
    helpBox.style.display = helpBox.style.display === 'none' ? 'block' : 'none';
  };

  // --- The right-click menu ---------------------------------------------------
  /** A menu item that runs a session edit (refused edits are shown in the status, as the panel's are). */
  const act = (label: string, f: () => void, extra: Partial<Exclude<MenuItem, 'separator'>> = {}): MenuItem => ({ label, action: () => settingsEdit(f), ...extra });
  const levelLabel = (y: number) => `${y} m`;
  const edgeLength = (e: EnclosureEdge) => Math.hypot(e.b.x - e.a.x, e.b.z - e.a.z);
  /** Enclosure `b`'s doorway in the edge `key`, `width` m wide (undefined: none). */
  const setDoor = (b: EnclosureBrush, key: EnclosureEdge['key'], width: number | undefined) => {
    const doors = Object.fromEntries([...Object.entries(b.doors).filter(([k]) => k !== key), ...(width === undefined ? [] : [[key, width]])]);
    session.replaceBrush(b.id, { ...b, doors });
  };
  const brushItems = (b: Brush, stack: readonly Brush[], at: GroundPoint): MenuItem[] => {
    const levels = session.source.levels;
    const items: MenuItem[] = [
      { label: `${b.kind} ${b.id}${b.twin === undefined ? '' : b.twin === b.id ? ' (its own twin)' : ` (twin ${b.twin})`}`, header: true },
      act('Duplicate', () => session.duplicateBrush(b.id), { hint: 'Ctrl+D' }),
      { label: 'Copy', hint: 'Ctrl+C', action: () => copy() },
      { label: 'Cut', hint: 'Ctrl+X', action: () => copy() && remove() },
      act('Delete', () => session.deleteBrush(b.id), { hint: 'Del' }),
      act('Turn a quarter clockwise', () => session.rotateBrush(b.id), { hint: 'Q' }),
      {
        label: 'Paint order',
        submenu: [
          act('Paint last (over everything)', () => session.reorder(b.id, session.source.brushes.length)),
          act('Paint later', () => session.reorder(b.id, 1), { hint: ']' }),
          act('Paint earlier', () => session.reorder(b.id, -1), { hint: '[' }),
          act('Paint first (under everything)', () => session.reorder(b.id, -session.source.brushes.length)),
        ],
      },
    ];
    // A Rail's or Wall's corners and turns (free Brushes, Stage 1).
    if (isSegment(b)) {
      const corner = handleAt(b, at.x, at.z, view.reachAt());
      const between = corner !== null && corner !== 'a' && corner !== 'b';
      items.push(
        between ? act('Remove this corner', () => session.removeCorner(b.id, corner)) : act('Add a corner here', () => session.addCorner(b.id, at)),
        {
          label: 'Turn by',
          submenu: [15, 30, 45, -15, -30, -45].map((d) => act(`${Math.abs(d)}° ${d > 0 ? 'clockwise' : 'anticlockwise'}`, () => session.turnFree(b.id, d))),
        },
      );
    }
    // A Floor's, Deck's, Hazard's, Hole's, Platform's or Ramp's turn by 15° steps (free Brushes, Stages 2 to 4): a rectangle becomes an
    // outline, a rect Ramp a strip of one slice.
    if (b.kind === 'floor' || b.kind === 'deck' || b.kind === 'hole' || b.kind === 'hazard' || b.kind === 'platform' || b.kind === 'enclosure' || b.kind === 'ramp')
      items.push({ label: 'Turn by', submenu: [15, 30, 45, -15, -30, -45].map((d) => act(`${Math.abs(d)}° ${d > 0 ? 'clockwise' : 'anticlockwise'}`, () => session.turnFree(b.id, d))) });
    // Its level, for the kinds that stand at one.
    if ('y' in b && b.kind !== 'rail' && b.kind !== 'enclosure') items.push({ label: 'Level', submenu: levels.map((y) => act(levelLabel(y), () => session.replaceBrush(b.id, { ...b, y }), { checked: b.y === y })) });
    if (b.kind === 'rail' || b.kind === 'enclosure') items.push({ label: b.kind === 'rail' ? 'Stands on' : 'Floor level', submenu: levels.map((y) => act(levelLabel(y), () => session.replaceBrush(b.id, { ...b, y }), { checked: b.y === y })) });
    if (b.kind === 'platform') items.push({ label: 'Top level', submenu: levels.map((y) => act(levelLabel(y), () => session.replaceBrush(b.id, { ...b, top: y }), { checked: b.top === y })) });
    if (b.kind === 'floor' || b.kind === 'deck' || b.kind === 'hole' || b.kind === 'hazard') {
      const kinds = ['floor', 'deck', 'hole', 'hazard'] as const;
      items.push({
        label: 'Kind',
        submenu: kinds.map((k) =>
          act(k, () => {
            const base = { kind: k, id: b.id, rect: b.rect, ...(b.outline ? { outline: b.outline } : {}), y: b.y };
            const material = k === 'hole' || k === 'hazard' || b.kind === 'hole' || b.kind === 'hazard' ? {} : b.material ? { material: b.material } : {};
            session.replaceBrush(b.id, (k === 'hazard' ? { ...base, hazard: 'lava' } : { ...base, ...material }) as Brush);
          }, { checked: b.kind === k, icon: TOOL_ICONS[k] }),
        ),
      });
    }
    if (b.kind === 'hazard') items.push({ label: 'Hazard', submenu: (['lava', 'water', 'abyss'] as const).map((h) => act(h, () => session.replaceBrush(b.id, { ...b, hazard: h }), { checked: b.hazard === h, icon: hazardSwatch(h) })) });
    if (b.kind === 'ramp' && !isFreeRamp(b)) {
      items.push({
        label: 'Rises toward',
        submenu: SIDES.map((side) =>
          act(SIDE_LABELS[side], () => {
            const long = rampLongSides(side);
            const rails = b.rails.length === 0 ? [] : b.rails.length === 2 ? [...long] : [long[0]!];
            session.replaceBrush(b.id, { ...b, up: side, rails });
          }, { checked: b.up === side }),
        ),
      });
      items.push({
        label: 'Rails',
        submenu: rampLongSides(b.up).map((side) =>
          act(`rail ${SIDE_LABELS[side]}`, () => session.replaceBrush(b.id, { ...b, rails: b.rails.includes(side) ? b.rails.filter((x) => x !== side) : [...b.rails, side] }), { checked: b.rails.includes(side) }),
        ),
      });
    }
    if (b.kind === 'enclosure') {
      items.push({
        label: 'Doorways',
        // The sides it has: an outline (free Brushes, Stage 9) may have none facing one way.
        submenu: SIDES.flatMap((side) => {
          const e = enclosureEdges(b).find((v) => v.key === side);
          return e ? [act(SIDE_LABELS[side], () => setDoor(b, side, e.door === undefined ? Math.min(DOOR_WIDTH, edgeLength(e)) : undefined), { checked: e.door !== undefined })] : [];
        }),
      });
      // An outline's slanted edge under the pointer: its doorway, by its width.
      const near = enclosureEdges(b).reduce((p, q) => (segmentDistance(q.a, q.b, at.x, at.z) < segmentDistance(p.a, p.b, at.x, at.z) ? q : p));
      if (!(SIDES as readonly string[]).includes(near.key)) {
        const len = edgeLength(near);
        items.push({
          label: 'Doorway in the slanted side here',
          submenu: [
            act('none', () => setDoor(b, near.key, undefined), { checked: near.door === undefined }),
            ...[...[2, 3, 4].filter((w) => w < len), len].map((w) => act(w === len ? `the whole side (${+len.toFixed(2)} m)` : `${w} m`, () => setDoor(b, near.key, w), { checked: near.door === w })),
          ],
        });
      }
    }
    if (b.kind !== 'hole' && b.kind !== 'hazard') {
      const { material: _m, ...plain } = b;
      items.push({
        label: 'Material',
        submenu: [
          act(`its kind's (${materialOf(plain as Brush, session.source)})`, () => session.replaceBrush(b.id, plain as Brush), { checked: b.material === undefined, icon: materialSwatch(materialOf(plain as Brush, session.source)) }),
          'separator',
          ...MAP_MATERIALS.map((m) => act(m, () => session.replaceBrush(b.id, { ...b, material: m } as Brush), { checked: b.material === m, icon: materialSwatch(m) })),
        ],
      });
    }
    items.push('separator');
    const own = brushLevels(b, levels);
    if (!own.includes(session.level)) items.push({ label: `Edit its level (${levelLabel(own[0]!)})`, hint: 'double-click', action: () => setLevel(own[0]!) });
    items.push({
      label: 'Frame it',
      action: () => {
        const r = boundsOf(b);
        view.frameRect(r);
        if (ui.view !== 'top') view3d.focus(r, session.level, session.source.name);
      },
    });
    if (b.twin !== undefined) items.push(act('Unlink its twin', () => session.unlink(b.id)));
    if (stack.length > 1)
      items.push({
        label: 'Select under the pointer',
        submenu: stack.map((x) => ({ label: `${x.kind} ${x.id}`, checked: x.id === b.id, action: () => {
          session.select(x.id);
          editor.sync();
          view.redraw();
        } })),
      });
    return items;
  };
  const markerItems = (m: Marker): MenuItem[] => {
    const s = session.source;
    if (m.kind === 'objective') {
      const o = s.objectives.find((x) => x.id === m.id);
      if (!o) return [];
      const items: MenuItem[] = [
        { label: `Objective ${o.id}${o.twin === undefined ? '' : o.twin === o.id ? ' (its own twin)' : ` (twin ${o.twin})`}`, header: true },
        act('A spawn', () => session.replaceObjective(o.id, { ...o, spawn: !o.spawn }), { checked: o.spawn }),
        { label: 'Starts owned by', submenu: ([[-1, 'nobody'], [0, 'Team 0'], [1, 'Team 1']] as const).map(([v, t]) => act(t, () => session.replaceObjective(o.id, { ...o, owner: v }), { checked: o.owner === v })) },
        { label: 'Weight', submenu: [0.5, 1, 1.4, 2, 3].map((w) => act(String(w), () => session.replaceObjective(o.id, { ...o, weight: w }), { checked: o.weight === w })) },
      ];
      if (s.levels.length > 1) items.push({ label: 'Level (y)', submenu: s.levels.map((y) => act(levelLabel(y), () => session.replaceObjective(o.id, { ...o, y }), { checked: o.y === y })) });
      items.push(act('Earlier in the order', () => session.reorderObjective(o.id, -1)), act('Later in the order', () => session.reorderObjective(o.id, 1)));
      if (o.twin !== undefined) items.push(act('Unlink its twin', () => session.unlink(m)));
      items.push('separator', act('Remove', () => session.removeObjective(o.id), { hint: 'Del' }));
      return items;
    }
    if (m.kind === 'prop') {
      const p = session.prop;
      if (!p) return [];
      const { team: _t, ...plain } = p;
      const items: MenuItem[] = [
        { label: `Prop: ${p.kind} ${p.id}`, header: true },
        { label: 'Kind', submenu: PROP_KINDS.map((k) => act(k, () => session.replaceProp(p.id, k === 'banner' ? { ...p, kind: k } : { ...plain, kind: k }), { checked: p.kind === k, icon: PROP_ICONS[k] })) },
        act('Turn a quarter', () => session.replaceProp(p.id, { ...p, turn: (p.turn + 90) % 360 }), { hint: 'Q' }),
      ];
      if (p.kind === 'banner') items.push({ label: 'Colour', submenu: ([[-1, 'plain'], [0, 'Team 0'], [1, 'Team 1']] as const).map(([v, t]) => act(t, () => session.replaceProp(p.id, v === -1 ? plain : { ...p, team: v }), { checked: (p.team ?? -1) === v })) });
      if (p.y !== session.level) items.push(act(`Stand it on the level being edited (${levelLabel(session.level)})`, () => session.replaceProp(p.id, { ...p, y: session.level })));
      if (p.twin !== undefined) items.push(act('Unlink its twin', () => session.unlink(m)));
      items.push('separator', act('Remove', () => session.removeProp(p.id), { hint: 'Del' }));
      return items;
    }
    return [{ label: m.kind === 'base' ? `Team ${m.team}'s Base (drag it)` : `Team ${m.team}'s front line (drag it)`, header: true }];
  };
  const hereItems = (at: GroundPoint): MenuItem[] => {
    const half = session.source.size / 2;
    const off = Math.abs(at.x) >= half || Math.abs(at.z) >= half;
    const levels = session.source.levels;
    return [
      act('Paste here', () => session.pasteBrush(clipboard!, at), { hint: 'Ctrl+V', disabled: clipboard === null || off }),
      { label: 'Add a cell here', disabled: off, submenu: BRUSH_KINDS.map((k) => act(TOOL_LABELS[k].replace(/ \(.*$/, ''), () => session.addBrush(k, at, at), { icon: TOOL_ICONS[k] })) },
      act('Place an Objective here', () => session.addObjective(at), { disabled: off, icon: TOOL_ICONS.objective }),
      {
        label: 'Place a prop here',
        disabled: off,
        submenu: PROP_KINDS.map((k) =>
          act(k, () => {
            host.propKind(k);
            session.addProp(k, at);
          }, { icon: PROP_ICONS[k] }),
        ),
      },
      'separator',
      { label: 'Edit level', submenu: [...levels.map((y, k): MenuItem => ({ label: levelLabel(y), hint: k < 9 ? String(k + 1) : '', checked: y === session.level, action: () => setLevel(y) })), 'separator', ...levelItems(null)] },
      { label: 'Show every level', hint: 'A', checked: session.showAll, action: () => setShowAll(!session.showAll) },
      { label: 'Frame the whole field', hint: 'Home', action: () => view.frame(session.source) },
    ];
  };
  /** The right-click menu: what is under the pointer is selected, its own items first, then what can be done on the ground there. */
  const menuAt = (at: GroundPoint, x: number, y: number) => {
    const marker = view.markerUnder(at.x, at.z);
    const stack = view.pickStack(at.x, at.z);
    let items: MenuItem[] = [];
    if (marker) {
      session.selectMarker(marker);
      items = markerItems(marker);
    } else if (stack.length > 0) {
      const b = stack.find((v) => v.id === session.selected) ?? stack[0]!;
      session.select(b.id);
      items = brushItems(b, stack, at);
    } else {
      session.select(null);
      session.selectMarker(null);
    }
    editor.sync();
    view.redraw();
    if (items.length > 0) items.push('separator');
    showMenu(x, y, [...items, ...hereItems(at)]);
  };
  view.onContext = menuAt;

  return {
    setTool,
    setLevel,
    setShowAll,
    setView,
    setPanel,
    setMirror,
    copy,
    paste,
    duplicate,
    remove,
    deleteSelected,
    rotateSelected,
    unlink,
    levelEdit,
    toggleHelp,
    helpShown: () => helpBox.style.display !== 'none',
  };
}
