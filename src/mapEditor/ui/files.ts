/**
 * The Map Editor's files and play-test (docs/plans/map-editor.md, Stages 1, 4 and 5; docs/plans/refactor.md, Stage 7): the File folder (New,
 * the examples, Open, a generated Delver Floor, Save, and the dungeon rooms of `roomMode.ts`) and the Play-test folder. Save writes
 * `<map>.source.json`, the compiled `<map>.json` and the map's model (`battle_<map>.glb`) through `saveJsonFile` and `saveGlbFile`, and refuses,
 * with the compiler's error and its Brushes outlined in red, a source the game would refuse. The play-test runs the draft as it is now over the
 * editor (`playtest.ts`).
 */
import type * as THREE from 'three';
import type { TuningData } from '../../tuning';
import { saveGlbFile, saveJsonFile } from '../../editor/save';
import { exportMapModel, mapModel } from '../../render/mapModel';
import { delverFloor, describeFloor, onlyHall, onlyPassage, onlyPrisoner, onlySetPiece, type SetPieceKind } from '../../sim/delver';
import { compileDraft, MapCompileError, type DraftMap } from '../../map/compile';
import { draftTuning, type Draft } from '../playtest';
import { dressedSampleSource, sampleSource } from '../sample.testdata';
import { fortPortSource } from '../fortPort.testdata';
import { blankSource, type MapEditorSession } from '../session';
import { addRoomMode, type RoomMode } from './roomMode';
import { PLAYTEST_MODES, startPlaytest } from './playtest';
import { closeMenu } from './contextMenu';
import type { EditorChecks } from './checks';
import type { EditorUi } from './editorUi';

/** Map Sources bundled from `data/battlemaps/` (dev and build alike), keyed by file name. */
const bundled = import.meta.glob<unknown>('../../../data/battlemaps/*.source.json', { eager: true, import: 'default' });

export interface EditorFiles {
  /** The dungeon rooms' mode and its Room folder. */
  readonly roomMode: RoomMode;
  /** Whether the edits may be dropped: none unsaved, or the user agrees. */
  readonly discardOk: () => boolean;
  /** Build and open Floor `floor` of `seed` (with a set piece in every Hall where it fits, or a drawn room). */
  readonly openDelverFloor: (seed: number, floor: number, piece?: 'off' | SetPieceKind, room?: string, dealt?: TuningData) => void;
  readonly save: () => Promise<void>;
  /** The draft of the current edit, for the play-test and the Quick check: refused with the compiler's error, shown in the status. */
  readonly draftNow: () => Draft | null;
  readonly playtest: () => void;
  /** Whether a play-test is running over the editor (it has the keyboard). */
  readonly playtesting: () => boolean;
}

export function addFiles(editor: EditorUi, checks: EditorChecks): EditorFiles {
  const { pane, paneBox, session, tuning, view, view3d, ui, say } = editor;
  const { list } = checks;
  const discardOk = () => !(session.dirty || roomMode?.dirty()) || confirm('Discard the unsaved edits to this map?');
  const opened = (what: string) => {
    view.flagged = [];
    view.frame(session.source);
    view3d.reframe();
    editor.rebuild();
    say(`Opened ${what}`);
  };
  const openRaw = (raw: unknown, what: string) => {
    try {
      session.open(raw);
      // Room mode ends only once another map has opened (a Floor that fails to build leaves the room as it was).
      roomMode?.leave();
      opened(what);
    } catch (e) {
      say(`Not opened: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  const examples: Record<string, () => unknown> = { "Stage 0's sample": sampleSource, "Stage 5's dressed sample": dressedSampleSource, "Stage 6's ported Fort (mirrored)": fortPortSource };
  for (const [path, raw] of Object.entries(bundled)) examples[path.slice(path.lastIndexOf('/') + 1)] = () => raw;
  ui.example = Object.keys(examples)[0]!;
  const picker = document.createElement('input');
  picker.type = 'file';
  picker.accept = '.json,application/json';
  picker.addEventListener('change', () => {
    const file = picker.files?.[0];
    picker.value = '';
    if (!file) return;
    void file.text().then((text) => {
      try {
        openRaw(JSON.parse(text), file.name);
      } catch (e) {
        say(`Not opened: ${file.name} is not JSON (${e instanceof Error ? e.message : String(e)})`);
      }
    });
  });

  /** The compiled draft of `source`: the live checks' when they are of it, else compiled now. */
  const draftOf = (source: typeof session.source): DraftMap => {
    const checked = checks.current();
    return checked?.source === source && checked.draft ? checked.draft : compileDraft(source, tuning.battle);
  };
  /** The map's model as Save writes it (a `.glb`), for `source` as it is now. */
  const modelFile = (source: typeof session.source): Promise<ArrayBuffer> => exportMapModel(mapModel(source, draftOf(source)));

  const save = async () => {
    let files: ReturnType<MapEditorSession['files']>;
    let model: THREE.Object3D;
    try {
      files = session.files(tuning.battle);
      model = mapModel(session.source, draftOf(session.source));
    } catch (e) {
      view.flagged = e instanceof MapCompileError ? e.brushes : [];
      if (view.flagged[0]) session.select(view.flagged[0]);
      editor.rebuild();
      say(`Not saved: ${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    view.flagged = [];
    view.redraw();
    const done: string[] = [];
    // The two JSON files, then the model (Stage 5): the three a map ships as.
    const writes = [
      { ...files.source, write: () => saveJsonFile(files.source.fileName, files.source.text) },
      { ...files.map, write: () => saveJsonFile(files.map.fileName, files.map.text) },
      { ...files.model, write: async () => saveGlbFile(files.model.fileName, await exportMapModel(model)) },
    ];
    for (const f of writes) {
      try {
        const result = await f.write();
        if (result === 'cancelled') {
          say([...done, `Save of ${f.fileName} cancelled`].join('\n'));
          return;
        }
        done.push(result === 'written' ? `Saved ${f.path}` : `Downloaded ${f.fileName}: move it to ${f.path}`);
      } catch (e) {
        // The browser lets a click open one save dialog: the second file needs a second click (the first is remembered and not asked again).
        const again = e instanceof DOMException && e.name === 'SecurityError';
        say([...done, again ? `Click Save again to write ${f.fileName}` : `Save of ${f.fileName} failed: ${e instanceof Error ? e.message : String(e)}`].join('\n'));
        return;
      }
    }
    session.markSaved();
    const warned = files.warnings.map((w) => `warning: ${w.message}`);
    say([...done, ...warned].join('\n'));
  };

  const file = pane.addFolder({ title: 'File' });
  file.addButton({ title: 'New map' }).on('click', () => {
    if (!discardOk()) return;
    roomMode?.leave();
    session.open(blankSource());
    opened('a new map (the whole field at 0)');
  });
  file.addBinding(ui, 'example', { label: 'example', options: Object.fromEntries(Object.keys(examples).map((k) => [k, k])) });
  file.addButton({ title: 'Open example' }).on('click', () => discardOk() && openRaw(examples[ui.example]!(), ui.example));
  file.addButton({ title: 'Open .source.json…' }).on('click', () => discardOk() && picker.click());
  // A generated Delver Floor (docs/plans/delver.md): Floor `floor` of `seed`, opened as a Map Source like any other, to be saved out or edited.
  file.addBinding(ui, 'delverSeed', { label: 'Delver seed', step: 1, min: 0, max: 4294967295 });
  file.addBinding(ui, 'delverFloor', { label: 'Delver floor', step: 1, min: 1, max: tuning.delver.tiers * tuning.delver.floorsPerTier });
  file.addBinding(ui, 'delverPiece', { label: 'Set piece', options: { off: 'off', 'Lava Bridge': 'cross', Uphill: 'uphill', Spiral: 'spiral', 'Drawn room': 'room' } });
  file.addBinding(ui, 'delverPrisoner', { label: 'Prisoner Hall' });
  file.addBinding(ui, 'delverHall', { label: 'Hall shape', options: { off: 'off', Octagon: 'octagon', Round: 'round', Cavern: 'cavern' } });
  file.addBinding(ui, 'delverPassage', { label: 'Passages', options: { off: 'off', Angled: 'angled' } });
  file.addBinding(ui, 'delverRoom', { label: 'Drawn room', options: { 'every room': '', ...Object.fromEntries(tuning.delver.floor.drawnRooms.map((r) => [r.name, r.name])) } });
  /**
   * Builds and opens Floor `floor` of `seed`; with a set piece (Stage 7f), dealt on `onlySetPiece`, so that every Hall where it fits holds one (never a Run's
   * Floor). The build takes a few hundred ms, so the status shows first and it runs on the next task.
   */
  const openDelverFloor = (seed: number, floor: number, piece: 'off' | SetPieceKind = 'off', room = '', dealt: TuningData = tuning) => {
    // Stage 7g: a drawn room's Floor deals on `dealt` (the room being edited in place of its file), with only that room (`room`) or every one.
    say(`Building Floor ${floor} of seed ${seed}${piece === 'off' ? '' : ` (every Hall a ${piece === 'room' && room ? `drawn room ${room}` : piece} where it fits)`}…`);
    setTimeout(() => {
      try {
        const halled = ui.delverHall === 'off' ? dealt : onlyHall(dealt, ui.delverHall);
        const shaped = ui.delverPassage === 'off' ? halled : onlyPassage(halled, ui.delverPassage);
        const pieced = piece === 'off' ? shaped : onlySetPiece(shaped, piece, piece === 'room' && room ? room : undefined);
        // docs/plans/prisoner.md: the Prisoner Hall choice rolls the Floor for one (never the first Floor or a Boss Floor).
        const f = delverFloor(ui.delverPrisoner ? onlyPrisoner(pieced) : pieced, seed >>> 0, floor);
        checks.floorOpened(f);
        openRaw(JSON.parse(JSON.stringify(f.source)), describeFloor(f));
      } catch (e) {
        say(`Not opened: ${e instanceof Error ? e.message : String(e)}`);
      }
    }, 0);
  };
  file.addButton({ title: 'Open Delver Floor' }).on('click', () => discardOk() && openDelverFloor(ui.delverSeed, ui.delverFloor, ui.delverPiece, ui.delverRoom));
  file.addButton({ title: 'Save (source, compiled map, model)' }).on('click', () => {
    if (roomMode.active()) return say('A dungeon room is saved with Save room, in the Room folder.');
    void save();
  });
  // Stage 7g: the dungeon rooms (File → New dungeon room, Open dungeon room) and the Room folder.
  const roomMode = addRoomMode({
    pane,
    file,
    session,
    tuning,
    say,
    opened,
    rebuild: () => editor.rebuild(),
    discardOk,
    frameRoom: (rect) => view.frameRect({ x0: rect.x0 - 10, z0: rect.z0 - 10, x1: rect.x1 + 10, z1: rect.z1 + 10 }),
    flag: (ids) => {
      view.flagged = ids;
      view.redraw();
    },
    showLegs: (legs) => checks.showRoomLegs(legs),
    openFloor: (dealt, seed, floor, room) => openDelverFloor(seed, floor, 'room', room, dealt),
    floorAsked: () => ({ seed: ui.delverSeed, floor: ui.delverFloor }),
  });

  // --- Play-test and the Quick check ---------------------------------------
  /** Ends the play-test running over the editor, if one is. */
  let playtesting: (() => void) | null = null;
  const draftNow = (): Draft | null => {
    try {
      return draftTuning(session.source, tuning, ui.army > 0 ? { armySize: ui.army } : {});
    } catch (e) {
      say(`Not play-tested: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
  };
  const playtest = () => {
    if (playtesting) return;
    const t0 = performance.now();
    const draft = draftNow();
    if (!draft) return;
    const draftMs = performance.now() - t0;
    paneBox.style.display = 'none';
    list.style.display = 'none';
    editor.toolbar!.element.style.display = 'none';
    closeMenu();
    const model = modelFile(session.source);
    playtesting = startPlaytest(draft, { mode: ui.mode, seed: ui.seed, speed: ui.speed, onBack, model }, (ms) => {
      // Dev only: the last play-test's timings, for the cycle measure (the draft compiled and put in Tuning Data, then until the Battle was drawing).
      if (import.meta.env.DEV) (window as unknown as { mapEditorPlaytest: unknown }).mapEditorPlaytest = { draftMs, startMs: ms, mode: ui.mode };
    });
    function onBack(): void {
      playtesting = null;
      paneBox.style.display = editor.panelShown ? '' : 'none';
      list.style.display = '';
      editor.toolbar!.element.style.display = '';
      view.redraw();
      say(`Back from the play-test (${PLAYTEST_MODES[ui.mode]}; the draft took ${draftMs.toFixed(0)} ms to build).`);
    }
  };
  const playFolder = pane.addFolder({ title: 'Play-test', index: 1 });
  playFolder.addBinding(ui, 'mode', { label: 'mode', options: Object.fromEntries(Object.entries(PLAYTEST_MODES).map(([k, v]) => [v, k])) });
  playFolder.addBinding(ui, 'speed', { label: 'speed (Spectate)', options: { '1×': 1, '2×': 2, '4×': 4 } });
  playFolder.addBinding(ui, 'seed', { label: 'seed', min: 0, step: 1 });
  playFolder.addBinding(ui, 'army', { label: 'army (0: standard)', min: 0, step: 1 });
  playFolder.addButton({ title: 'Play-test the draft (Ctrl+Enter)' }).on('click', playtest);
  playFolder.addBinding(ui, 'quickBattles', { label: 'Quick check: Battles', min: 1, max: 12, step: 1 });
  playFolder.addButton({ title: 'Quick check (headless Battles)' }).on('click', () => void checks.quickCheckNow());

  return { roomMode, discardOk, openDelverFloor, save, draftNow, playtest, playtesting: () => playtesting !== null };
}
