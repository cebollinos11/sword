/**
 * The Map Editor's checks (docs/plans/map-editor.md, Stage 2; docs/plans/refactor.md, Stage 7): on every edit (a moment after it) the source
 * is compiled and checked (`checkMap`, timed here: the pure modules read no clock), and what the checks find is listed under the view, each
 * line selecting and framing its Brushes. The Checks folder switches the overlays and the 3D view and shows the cost; the AI's navmesh probe
 * and walk (`navProbe.ts`, `navWalk.ts`) and the Quick check (`quickCheck.ts`, headless Battles on the draft) report here too.
 */
import type * as THREE from 'three';
import { navMesh } from '../../sim';
import { delverFloor, setPieceLines, setPieceOf, type DelverFloor, type DelverHall } from '../../sim/delver';
import { isFloorName } from '../../sim/delver/source';
import { mapModel } from '../../render/mapModel';
import { dressedBlocks, dressedHalls, roomArt } from '../../render/roomArt';
import { layTheme } from '../../render/kitModel';
import { dressesRooms, hasKit, kitFloorOf, kitPillars } from '../../render/themeKit';
import { deadlyLook, flameColours, madeOver, pitSurface } from '../../render/themeLook';
import { braziersOf, pillarSconcesOf } from '../../render/delverBraziers';
import { sconcesOf } from '../../render/delverTorches';
import { floorDoors } from '../../sim/delver/doors';
import { cameraCheck, cameraIssues, cameraSummary } from '../../render/cameraCheck';
import { floorCages } from '../../render/floorCages';
import { checkMap, EDGE_KINDS, fieldClearance, issueBounds, type ClearanceNode, type MapChecks, type MapIssue } from '../checks';
import type { Draft } from '../playtest';
import { floorTargets, mapTargets, navIssues, probeRoutes, type NavIssue, type NavProbe } from '../navProbe';
import { AiWalk, walkIssues, type WalkLeg } from '../navWalk';
import { floorThrowers, throwChecks, throwIssues } from '../throwCheck';
import { formatQuickCheck, QuickBattle, summarise, type BattleReport } from '../quickCheck';
import { brushLevels } from '../session';
import { EDGE_COLOURS, EDGE_LABELS, LEG_COLOURS, LINK_COLOURS } from './overlays';
import type { EditorUi, ViewMode } from './editorUi';

/** How long (ms) after an edit the source is checked again, and the navmesh and the fields' clearance built (they are slower). */
const CHECK_AFTER = 120;
const MEASURE_AFTER = 700;

const SEVERITY = { error: ['✗', '#ff6b6b'], warning: ['!', '#ffc04d'], note: ['·', '#9ab'] } as const;

/** What the checks need of the other parts. */
export interface ChecksHost {
  /** Whether a dungeon room is being edited (`roomMode.ts`). */
  readonly roomActive: () => boolean;
  /** The draft of the current edit, for the Quick check (refused in the status). */
  readonly draftNow: () => Draft | null;
}

export interface EditorChecks {
  /** The list of what the checks found, under the view. */
  readonly list: HTMLElement;
  /** The checks of the source as it last was. */
  readonly current: () => MapChecks | null;
  readonly runChecks: () => void;
  /** Check the source again a moment after it changes (each edit restarts the wait, so a drag checks once it rests). */
  readonly scheduleChecks: () => void;
  readonly drawChecks: () => void;
  readonly quickCheckNow: () => Promise<void>;
  /** A Delver Floor was opened: its plan's markers are the AI's targets, and its set pieces are listed and framed. */
  readonly floorOpened: (f: DelverFloor) => void;
  /** Draw the AI's legs of the last Check room over the room being edited. */
  readonly showRoomLegs: (legs: readonly WalkLeg[]) => void;
  /** `?aiwalk=1`: walk the AI once the map asked for (a Floor's name, or any) is checked. */
  readonly walkWhenChecked: (name: string | null) => void;
  /** Add the Checks folder to the panel. */
  readonly addFolder: (setView: (mode: ViewMode) => void) => void;
}

export function addChecks(editor: EditorUi, host: ChecksHost): EditorChecks {
  const { container, session, tuning, view, view3d, ui, overlays, pane, checkTuning, say, refreshPane } = editor;
  /** The checks of the source as it last was, how long they took, and the fields' clearance and navmesh time for them once measured. */
  let checks: MapChecks | null = null;
  let checkMs = 0;
  let clearance: readonly ClearanceNode[] | null = null;
  let fieldMs: number | null = null;
  let navMs: number | null = null;
  /** The checks the navmesh was last timed for. */
  let navFor: MapChecks | null = null;
  let checkTimer = 0;
  let measureTimer = 0;
  const list = document.createElement('div');
  list.style.cssText =
    'position:absolute;left:8px;bottom:8px;max-height:32vh;width:min(620px,calc(100% - 370px));overflow-y:auto;background:rgba(18,20,26,0.88);color:#ddd;font:12px/1.35 system-ui,sans-serif;border-radius:4px;z-index:5';
  container.appendChild(list);
  const showIssues = () => {
    list.replaceChildren();
    const c = checks;
    if (!c) return;
    const head = document.createElement('div');
    head.style.cssText = 'padding:4px 8px;font-weight:600;border-bottom:1px solid #333;position:sticky;top:0;background:rgb(24,26,32)';
    const count = (v: MapIssue['severity']) => c.issues.filter((i) => i.severity === v).length;
    head.textContent = c.issues.length === 0 ? '✓ No checks fire' : `${count('error')} errors · ${count('warning')} warnings · ${count('note')} notes${c.ok ? '' : ' (Save refuses the map)'}`;
    head.style.color = c.ok ? (count('warning') ? '#ffc04d' : '#7fdc8f') : '#ff6b6b';
    list.appendChild(head);
    c.issues.forEach((issue) => {
      const row = document.createElement('div');
      const [mark, colour] = SEVERITY[issue.severity];
      row.style.cssText = 'padding:3px 8px;cursor:pointer;display:flex;gap:6px';
      row.title = 'Select and frame it';
      row.onmouseenter = () => (row.style.background = 'rgba(255,255,255,0.08)');
      row.onmouseleave = () => (row.style.background = '');
      const m = document.createElement('span');
      m.textContent = mark;
      m.style.cssText = `color:${colour};font-weight:700;width:10px;flex:none`;
      const t = document.createElement('span');
      t.textContent = issue.message;
      row.append(m, t);
      row.onclick = () => focusIssue(issue);
      list.appendChild(row);
    });
    // The AI's (navProbe.ts, navWalk.ts): the probe's while its overlays are on, the last walk's.
    // And the camera check's (`cameraCheck.ts`), once run on this source.
    const ai = [
      ...(overlays.navmesh || overlays.routes ? (probed?.of === c.source ? probed.issues : []) : []),
      ...(walked?.of === c.source ? walked.issues : []),
      ...(cameraed?.of === c.source ? cameraed.issues : []),
    ];
    if (!ai.length && !(walked?.of === c.source && walked.walk.done) && probed?.of !== c.source && cameraed?.of !== c.source) return;
    const aiHead = document.createElement('div');
    aiHead.style.cssText = 'padding:4px 8px;font-weight:600;border-top:1px solid #333;border-bottom:1px solid #333';
    const aiCount = (v: NavIssue['severity']) => ai.filter((i) => i.severity === v).length;
    aiHead.textContent = ai.length === 0 ? '✓ AI and camera: no problem' : `AI and camera: ${aiCount('error')} errors · ${aiCount('warning')} warnings · ${aiCount('note')} notes`;
    aiHead.style.color = aiCount('error') ? '#ff6b6b' : aiCount('warning') ? '#ffc04d' : '#7fdc8f';
    list.appendChild(aiHead);
    for (const issue of ai) {
      const row = document.createElement('div');
      const [mark, colour] = SEVERITY[issue.severity];
      row.style.cssText = 'padding:3px 8px;cursor:pointer;display:flex;gap:6px';
      row.title = 'Frame it (at its level)';
      row.onmouseenter = () => (row.style.background = 'rgba(255,255,255,0.08)');
      row.onmouseleave = () => (row.style.background = '');
      const m = document.createElement('span');
      m.textContent = mark;
      m.style.cssText = `color:${colour};font-weight:700;width:10px;flex:none`;
      const t = document.createElement('span');
      t.textContent = issue.message;
      row.append(m, t);
      row.onclick = () => focusPoint(issue);
      list.appendChild(row);
    }
  };
  /** Frame an AI issue's point in both views, editing the level at or just under its height. */
  const focusPoint = (issue: NavIssue) => {
    const { x, z } = issue.at;
    if (issue.y !== undefined) {
      const under = session.source.levels.filter((y) => y <= issue.y! + 0.5);
      if (under.length) session.level = under[under.length - 1]!;
    }
    const rect = { x0: x - 8, z0: z - 8, x1: x + 8, z1: z + 8 };
    view.frameRect(rect);
    view3d.focus(rect, session.level, session.source.name);
    editor.rebuild();
  };
  /** Select an issue's first Brush (at its level), outline all of them, and frame them in both views. */
  const focusIssue = (issue: MapIssue) => {
    view.flagged = issue.brushes;
    const b = session.source.brushes.find((x) => x.id === issue.brushes[0]);
    if (b) {
      session.select(b.id);
      const levels = brushLevels(b, session.source.levels);
      if (!levels.includes(session.level)) session.level = levels[0]!;
    }
    // An Objective's or a Base's check selects the marker (its floor's Brushes stay outlined).
    if (issue.objective !== undefined) session.selectMarker({ kind: 'objective', id: issue.objective });
    else if (issue.base !== undefined) session.selectMarker({ kind: 'base', team: issue.base });
    const rect = issueBounds(session.source, issue);
    if (rect) {
      view.frameRect(rect);
      view3d.focus(rect, session.level, session.source.name);
    }
    editor.rebuild();
  };
  const costLine = () => {
    const d = checks?.draft;
    const counts = d ? `${d.map.walk.length} Walk Surfaces · ${d.map.walls.length} Walls · ${d.map.blocks.length} Blocks` : 'does not compile';
    const nav = navMs === null ? 'navmesh: Measure' : `navmesh ${navMs.toFixed(0)} ms${navFor === checks ? '' : ' (before the last edit)'}`;
    const fields = fieldMs === null ? '' : ` · fields ${fieldMs.toFixed(0)} ms`;
    ui.cost = `${counts}\ncompile + checks ${checkMs.toFixed(0)} ms · ${checks?.ok ? nav : 'navmesh: not built'}${fields}`;
  };
  /** The fields' clearance for the checks as they are, built (and timed) when the overlay wants it. */
  const buildClearance = () => {
    if (!overlays.clearance || !checks || clearance) return;
    const t0 = performance.now();
    clearance = fieldClearance(checks, checkTuning().battle)?.nodes ?? null;
    fieldMs = clearance ? performance.now() - t0 : null;
  };
  /** The model the 3D view shows for the checks' source: built once per source (an overlay toggled draws the same one again). */
  let shownModel: { readonly of: MapChecks; readonly model: THREE.Object3D | null } | null = null;
  /** `mapModel` as the game draws an open Delver Floor: in its theme's look, with its kit (`themeKit.ts`) and its rooms' Blender models (`roomArt.ts`) as they load. */
  const dressedModel = (source: MapChecks['source'], draft: NonNullable<MapChecks['draft']>): THREE.Object3D => {
    const plan = openFloor?.source.name === source.name ? openFloor.plan : null;
    if (!plan) return mapModel(source, draft);
    const theme = plan.theme;
    const halls = dressedHalls(plan);
    const rooms = [...halls.values()];
    const doors = floorDoors(plan, tuning.delver.doors);
    const bare = { ...plan, halls: plan.halls.filter((_, k) => !halls.has(k) || dressesRooms(theme)) };
    const sconces = [...sconcesOf(bare, draft.arena, doors, flameColours(theme)), ...pillarSconcesOf(plan, draft.arena)];
    const kit = hasKit(theme) ? kitFloorOf(plan, source.brushes, draft, doors, [...sconces, ...braziersOf(plan, draft.arena, sconces)], halls) : null;
    const pillars = kit ? kitPillars(kit.halls, source.brushes) : [];
    const model = mapModel(madeOver(source, theme, plan), draft, new Set(), new Set([...dressedBlocks(rooms), ...pillars.map((b) => b.id)]), deadlyLook(theme), pitSurface(source, theme));
    const { group, loaded } = roomArt(rooms, undefined);
    model.add(group);
    const kitted = kit ? layTheme(model, kit, pillars, undefined) : undefined;
    void Promise.all([loaded, kitted]).then(() => drawChecks());
    return model;
  };
  const lookModel = (c: MapChecks): THREE.Object3D | null => {
    if (shownModel?.of !== c) shownModel = { of: c, model: c.draft ? dressedModel(c.source, c.draft) : null };
    return shownModel.model;
  };
  const drawChecks = () => {
    view.checks = checks;
    view.overlays = overlays;
    view.clearance = overlays.clearance ? clearance : null;
    view.levels = tuning.battle.levels;
    view.nav = checks ? { probe: probed?.of === checks.source ? probed.probe : null, legs: walked?.of === checks.source ? walked.walk.legs : roomLegs } : null;
    view.redraw();
    if (ui.view !== 'top' && checks) view3d.update(checks, overlays, overlays.clearance ? clearance : null, tuning.battle.levels, ui.look3d ? lookModel(checks) : null);
  };
  const runChecks = () => {
    window.clearTimeout(checkTimer);
    checkTimer = 0;
    const t0 = performance.now();
    checks = checkMap(session.source, checkTuning(), { edges: overlays.edges });
    // A dungeon room's editing stub keeps its walls on even metres (its 2 m snap from the walls); a Floor puts them on odd ones, which Check room checks.
    if (host.roomActive()) checks = { ...checks, issues: checks.issues.filter((i) => i.kind !== 'centre') };
    checkMs = performance.now() - t0;
    clearance = null;
    fieldMs = null;
    costLine();
    showIssues();
    drawChecks();
    refreshPane();
    if (walked && walked.of !== checks.source) stopWalk('the map changed under it');
    // `?aiwalk=1`: the AI walks the map asked for once it is checked.
    if (walkWhenChecked && checks.ok && (!walkWhenChecked.name || checks.source.name === walkWhenChecked.name)) {
      walkWhenChecked = null;
      walkAi();
    }
    // The fields' clearance (when its overlay is on) waits for the edits to pause: on a big map it is the slowest thing here.
    window.clearTimeout(measureTimer);
    const measured = checks;
    if (overlays.clearance || overlays.navmesh || overlays.routes)
      measureTimer = window.setTimeout(() => {
        if (checks !== measured) return;
        buildClearance();
        buildProbe();
        showIssues();
        costLine();
        drawChecks();
        refreshPane();
      }, MEASURE_AFTER);
  };
  /** Build the draft's navmesh (the Fighters', as a Battle on it builds it) and time it, as the Arena Lab does. */
  const measureNavmesh = () => {
    const d = checks?.ok ? checks.draft : null;
    if (!d) return say('The navmesh is built for a map Save accepts: fix the errors first');
    const t0 = performance.now();
    navMesh({ ...d.arena }, tuning);
    navMs = performance.now() - t0;
    navFor = checks;
    costLine();
    refreshPane();
  };
  // --- The AI: the navmesh probe and the AI walk (`navProbe.ts`, `navWalk.ts`) ---
  /** The Floor Open Delver Floor built: its plan's markers are the AI's targets (the source carries only D and E, for the eye). */
  let openFloor: DelverFloor | null = null;
  /** Stage 7g: the AI's legs of the last Check room, drawn over the room being edited. */
  let roomLegs: readonly WalkLeg[] = [];
  /** Its set-piece Halls (Stage 7f), and the one last framed (-1: none yet). */
  let pieceHalls: DelverHall[] = [];
  let pieceAt = -1;
  /** The probe of a source's draft, and the AI walk over one (running or done), each with what it found. */
  let probed: { of: MapChecks['source']; probe: NavProbe; issues: NavIssue[] } | null = null;
  let walked: { of: MapChecks['source']; walk: AiWalk; issues: NavIssue[] } | null = null;
  let walkTimer = 0;
  /** The camera check of a source's draft, and what it found. */
  let cameraed: { of: MapChecks['source']; issues: NavIssue[] } | null = null;
  /** `?aiwalk=1`: walk the AI once the map asked for (a Floor's name, or any) is checked. */
  let walkWhenChecked: { name: string | null } | null = null;
  /** The start and targets on `c`'s draft: a Floor's Entrance spawn, Hall centres and markers; else Team 0's Base, the Objectives and Team 1's Base. */
  const aiTargets = (c: MapChecks) => {
    const d = c.draft!;
    const name = c.source.name;
    const asked = /^delver(\d+)s(\d+)$/.exec(name);
    if (asked && isFloorName(name)) {
      if (openFloor?.source.name !== name) {
        try {
          openFloor = delverFloor(tuning, Number(asked[2]), Number(asked[1]));
        } catch {
          openFloor = null;
        }
      }
      if (openFloor) return floorTargets(openFloor.plan);
    }
    return mapTargets(d.map, d.arena);
  };
  /** The navmesh probe of the checks' draft, when its overlays want it and it is not built for this source yet. */
  const buildProbe = () => {
    const c = checks;
    if (!(overlays.navmesh || overlays.routes) || !c?.ok || !c.draft || probed?.of === c.source) return;
    const { start, targets } = aiTargets(c);
    const probe = probeRoutes(c.draft.arena, tuning, start, targets);
    probed = { of: c.source, probe, issues: navIssues(c.draft.arena, tuning, probe, c.reach) };
  };
  const stopWalk = (why?: string) => {
    window.clearTimeout(walkTimer);
    const running = walkTimer !== 0;
    walkTimer = 0;
    if (running && why) say(`AI walk stopped: ${why}`);
    if (walked && checks?.source !== walked.of) walked = null;
  };
  /** Walk one AI Fighter from the start to every target, nearest first, a chunk of Ticks a task so the editor stays live. */
  const walkAi = () => {
    const c = checks;
    if (!c?.ok || !c.draft) return say('The AI walks a map Save accepts: fix the errors first');
    stopWalk();
    const { start, targets } = aiTargets(c);
    const walk = new AiWalk(checkTuning(), c.draft.arena, start, targets, { sheathed: ui.walkSheathed, walkOnly: ui.walkOnly });
    const run = { of: c.source, walk, issues: [] as NavIssue[] };
    walked = run;
    overlays.walk = true;
    const t0 = performance.now();
    let shown = -1;
    const chunk = () => {
      if (walked !== run) return;
      const done = walk.step(1200);
      const { done: n, of } = walk.progress;
      if (n !== shown) {
        shown = n;
        run.issues = walkIssues(walk.legs);
        showIssues();
      }
      drawChecks();
      if (!done) {
        say(`AI walk: leg ${n + 1} of ${of}…`);
        walkTimer = window.setTimeout(chunk, 0);
        return;
      }
      walkTimer = 0;
      // A Delver Floor's Troops that carry a Spear or a Fuma, each tried for a throw on it (docs/plans/throwables.md, Stage 5).
      const asked = /^delver(\d+)s(\d+)$/.exec(c.source.name);
      if (asked && openFloor?.source.name === c.source.name) {
        const thrown = throwIssues(throwChecks(tuning, c.draft!.arena, start, targets, floorThrowers(tuning, Number(asked[2]), Number(asked[1]))), start);
        run.issues = [...walkIssues(walk.legs), ...thrown];
        showIssues();
      }
      const bad = walk.legs.filter((l) => l.outcome !== 'arrived').length;
      say(`AI walk: ${of} legs, ${bad ? `${bad} did not arrive (the list under the view)` : 'every one arrived'}, in ${((performance.now() - t0) / 1000).toFixed(1)} s.`);
      refreshPane();
    };
    say('AI walk: starting…');
    walkTimer = window.setTimeout(chunk, 0);
  };
  /** The camera check (docs/plans/free-brushes.md, Stage 1b) over the AI's routes to every target: where the third-person camera clips. */
  const checkCamera = () => {
    const c = checks;
    if (!c?.ok || !c.draft) return say('The camera is checked on a map Save accepts: fix the errors first');
    const { start, targets } = aiTargets(c);
    // A Floor's cages are drawn as bars, as in the game.
    const cages = openFloor?.source.name === c.source.name ? floorCages(openFloor.plan) : new Set<string>();
    say('Camera check: running…');
    // A moment later, so the message shows before the check holds the page (about a second on a Floor).
    window.setTimeout(() => {
      if (checks !== c) return;
      const t0 = performance.now();
      const report = cameraCheck(tuning, c.source, c.draft!, start, targets, cages);
      cameraed = { of: c.source, issues: cameraIssues(report) };
      showIssues();
      say(`Camera check: ${cameraSummary(report)}, in ${((performance.now() - t0) / 1000).toFixed(1)} s.`);
    }, 30);
  };
  const scheduleChecks = () => {
    if (checks?.source === session.source) return;
    window.clearTimeout(checkTimer);
    checkTimer = window.setTimeout(runChecks, CHECK_AFTER);
  };

  // --- The Quick check -----------------------------------------------------
  const quickBox = document.createElement('div');
  quickBox.style.cssText =
    'position:absolute;left:8px;top:8px;max-width:min(780px,calc(100% - 360px));max-height:64vh;overflow:auto;background:rgba(18,20,26,0.94);color:#ddd;font:11px/1.45 ui-monospace,monospace;border-radius:4px;z-index:6;display:none';
  const quickText = document.createElement('pre');
  quickText.style.cssText = 'margin:0;padding:8px 10px;white-space:pre-wrap';
  const quickClose = document.createElement('button');
  quickClose.textContent = '×';
  quickClose.style.cssText = 'position:sticky;float:right;top:2px;right:2px;margin:2px;cursor:pointer';
  quickClose.onclick = () => {
    quickBox.style.display = 'none';
    quickRun++;
  };
  quickBox.append(quickClose, quickText);
  container.appendChild(quickBox);
  /** Bumped to stop a Quick check running (a new one, or the box closed). */
  let quickRun = 0;
  const quickCheckNow = async () => {
    const draft = host.draftNow();
    if (!draft) return;
    const mine = ++quickRun;
    const started = performance.now();
    const seeds = Array.from({ length: Math.max(1, Math.floor(ui.quickBattles)) }, (_, k) => k + 1);
    const battles: BattleReport[] = [];
    quickBox.style.display = 'block';
    quickBox.style.top = `${(editor.toolbar?.element.offsetHeight ?? 0) + 16}px`;
    for (const seed of seeds) {
      const run = new QuickBattle(draft.tuning, draft.map, seed);
      // A few hundred Ticks at a time, so the page stays alive.
      while (!run.step(300)) {
        if (mine !== quickRun) return;
        quickText.textContent = `Quick check · ${draft.map}: Battle ${seed} of ${seeds.length}, ${run.seconds.toFixed(0)} s of Battle time in…`;
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      if (mine !== quickRun) return;
      battles.push(run.report());
    }
    const report = summarise(draft.map, battles);
    quickText.textContent = `${formatQuickCheck(report)}\n\n(${((performance.now() - started) / 1000).toFixed(1)} s to run; the same seeds give the same numbers)`;
    // Dev only: the last report, for scripting.
    if (import.meta.env.DEV) (window as unknown as { mapEditorQuick: unknown }).mapEditorQuick = report;
  };

  // --- The Checks folder: the view, the overlays and the cost ---------------
  const addFolder = (setView: (mode: ViewMode) => void) => {
    const checksFolder = pane.addFolder({ title: 'Checks', index: 4 });
    checksFolder.addBinding(ui, 'view', { label: 'view', options: { 'top (2D, edit)': 'top', '3D (orbit)': '3d', 'split (top | 3D)': 'split' } }).on('change', (e) => {
      if (editor.syncing) return;
      setView(e.value);
    });
    const overlayChanged = () => {
      if (editor.syncing) return;
      // The edges' runs are worked out only while their overlay is on.
      if (overlays.edges && checks?.draft && checks.edges.length === 0) return runChecks();
      buildClearance();
      buildProbe();
      showIssues();
      costLine();
      drawChecks();
      refreshPane();
    };
    checksFolder.addBinding(overlays, 'reach', { label: 'reachability' }).on('change', overlayChanged);
    checksFolder.addBinding(overlays, 'edges', { label: 'edges' }).on('change', overlayChanged);
    for (const k of EDGE_KINDS) checksFolder.addBinding(overlays.edgeKinds, k, { label: `  ${EDGE_LABELS[k]}` }).on('change', overlayChanged);
    checksFolder.addBinding(overlays, 'clearance', { label: 'clearance' }).on('change', overlayChanged);
    checksFolder.addBinding(overlays, 'centres', { label: 'field cell centres' }).on('change', overlayChanged);
    // The Fighters' AI (an ally, the Delver pilot, a promoted enemy): the navmesh it paths on, its routes, and a real walk over them.
    checksFolder.addBinding(overlays, 'navmesh', { label: 'AI navmesh' }).on('change', overlayChanged);
    checksFolder.addBinding(overlays, 'routes', { label: 'AI routes' }).on('change', overlayChanged);
    checksFolder.addBinding(overlays, 'walk', { label: 'AI walk traces' }).on('change', overlayChanged);
    checksFolder.addBinding(ui, 'walkSheathed', { label: 'walk Sheathed (run)' });
    checksFolder.addBinding(ui, 'walkOnly', { label: 'walk only (no Jumps)' });
    checksFolder.addButton({ title: 'Walk the AI (every target)' }).on('click', walkAi);
    checksFolder.addButton({ title: 'Check the camera' }).on('click', checkCamera);
    checksFolder.addBinding(ui, 'cost', { readonly: true, multiline: true, rows: 5, label: 'cost' });
    checksFolder.addButton({ title: 'Measure navmesh build' }).on('click', measureNavmesh);
    // Stage 7f: the opened Delver Floor's set pieces (Hall, kind, rise or base and turn, arms), and each framed in turn in both views.
    checksFolder.addBinding(ui, 'setPieces', { readonly: true, multiline: true, rows: 4, label: 'Set pieces' });
    checksFolder.addButton({ title: 'Frame next set piece' }).on('click', () => {
      if (pieceHalls.length === 0 || openFloor?.source.name !== session.source.name) return say('No set piece: open a Delver Floor (File, Set piece) first.');
      pieceAt = (pieceAt + 1) % pieceHalls.length;
      const h = pieceHalls[pieceAt]!;
      const under = session.source.levels.filter((y) => y <= h.y + 0.5);
      if (under.length) session.level = under[under.length - 1]!;
      view.frameRect(h.rect);
      view3d.focus(h.rect, session.level, session.source.name);
      editor.rebuild();
      say(`${h.id}: ${setPieceLines({ ...openFloor.plan, halls: [h] }).join('')}`);
    });
    const legend = document.createElement('div');
    legend.style.cssText = 'padding:2px 8px 6px;font:11px/1.4 system-ui,sans-serif;color:#bbb';
    const swatch = (c: string, t: string) => `<span style="display:inline-block;width:9px;height:9px;background:${c};margin:0 3px 0 6px"></span>${t}`;
    legend.innerHTML = [
      `reach: ${swatch('#3fbf5f', 'reached')}${swatch('#ff3b3b', 'unreached')}${swatch('#ff9a2f', 'no way back')}`,
      `edges: ${EDGE_KINDS.map((k) => swatch(EDGE_COLOURS[k], k)).join('')}`,
      `clearance (files a Formation fits): ${swatch('#ff3b3b', '1')}${swatch('#ffb03f', '3')}${swatch('#5fc050', '6+')}${swatch('#4a78c8', 'open')}`,
      `centres: ${swatch('#ff3b3b', 'a Wall cuts the node off')}`,
      `AI navmesh: ${swatch('#3fbf5f', 'reached')}${swatch('#ff3b3b', 'unreached')}${swatch('#ff9a2f', 'no way back')}${swatch(LINK_COLOURS.jump, 'jump only / jump')}${swatch(LINK_COLOURS.shortcut, 'shortcut')}${swatch(LINK_COLOURS.drop, 'drop')}`,
      `AI routes: ${swatch(LINK_COLOURS.route, 'route')}${swatch(LINK_COLOURS.noRoute, '✕ none')}${swatch('#ff9a2f', '✕ no way back')}`,
      `AI walk: ${swatch(LEG_COLOURS.arrived, 'arrived')}${swatch(LEG_COLOURS.slow, 'slow')}${swatch(LEG_COLOURS.stuck, 'stuck')}${swatch(LEG_COLOURS.fell, 'died')}`,
    ].join('<br>');
    checksFolder.element.appendChild(legend);
  };

  return {
    list,
    current: () => checks,
    runChecks,
    scheduleChecks,
    drawChecks,
    quickCheckNow,
    floorOpened: (f) => {
      openFloor = f;
      ui.setPieces = setPieceLines(f.plan).join('\n');
      pieceHalls = f.plan.halls.filter((h) => setPieceOf(h));
      pieceAt = -1;
    },
    showRoomLegs: (legs) => {
      roomLegs = legs;
      overlays.walk = true;
      drawChecks();
    },
    walkWhenChecked: (name) => {
      walkWhenChecked = { name };
    },
    addFolder,
  };
}
