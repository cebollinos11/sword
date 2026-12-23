/**
 * The AI check of generated Delver Floors from the command line (`npm run ai-walk`, tools/ai-walk/ai-walk.mjs): for each (seed, Floor), the
 * Floor as a Run deals it (`delverFloor`), its navmesh probed (`navProbe.ts`) and one AI walked to every Hall centre and marker
 * (`navWalk.ts`), and each Troop it fields that carries a Throwing Spear or a Fuma Shuriken tried for a throw there (`throwCheck.ts`). It prints one line a Floor and, for a Floor with a problem, each problem and the Map Editor link that opens the Floor and
 * walks it again (`?aiwalk=1`), to look at the traces. Pure of the DOM and of clocks: the same arguments print the same report.
 */
import { loadTuningData } from '../tuning';
import { delverFloor, onlyDais, onlyGallery, onlyHall, onlyPassage, onlyPit, onlyPrisoner, onlyLava, onlyPillars, onlySetPiece, type DaisShape, type FreeHallShape, type LavaShape, type PillarShape, type SetPieceKind } from '../sim/delver';
import { checkMap } from './checks';
import { floorTargets, navIssues, probeRoutes, type NavIssue } from './navProbe';
import { walkAll, walkIssues, type AiWalkOptions } from './navWalk';
import { floorThrowers, throwChecks, throwIssues } from './throwCheck';

export interface AiWalkArgs extends AiWalkOptions {
  readonly seeds: readonly number[];
  readonly floors: readonly number[];
  /** Print every Floor's issues, notes included (default: errors and warnings only). */
  readonly notes?: boolean;
  /** Stage 7f: deal each Floor with every Hall rolled for this set piece (`onlySetPiece`), as the Map Editor's Set piece choice does; absent: as a Run deals it. */
  readonly piece?: SetPieceKind;
  /** With `piece` `room`: that drawn room only (`onlySetPiece`'s `room`; free Brushes, Stage 5). */
  readonly room?: string;
  /** Free Brushes, Stage 6: every Hall that may take pillars takes them, all of this shape or all cover (`onlyPillars`); absent: as a Run deals it. */
  readonly pillars?: PillarShape | 'cover';
  /** Free Brushes, Stage 7: every Hall that may hold lava holds it, all of this shape (`rect`: none free; `onlyLava`); absent: as a Run deals it. */
  readonly lava?: LavaShape | 'rect';
  /** Free Brushes, Stage 8: every Boss and Treasure Hall that may take a dais takes one, of this shape (`rect`: none free; `onlyDais`); absent: as a Run deals it. */
  readonly dais?: DaisShape | 'rect';
  /**
   * Free Brushes, Stage 8: every Hall with room takes a gallery, with a half-turn Ramp where it fits (`spiral`), wrapped and a ring where that fits (`ring`) or neither
   * (`straight`; `onlyGallery`); absent: as a Run deals it.
   */
  readonly gallery?: 'straight' | 'spiral' | 'ring';
  /** Free Brushes, Stage 8: every Hall that may take a split or pit takes a 2 m pit, round where it is wide enough (`round`) or never (`rect`; `onlyPit`); absent: as a Run deals it. */
  readonly pit?: 'rect' | 'round';
  /** Free Brushes, Stage 11a: every Hall that may take a shape is a free one of this shape where it fits (`rect`: none shaped; `onlyHall`); absent: as a Run deals it. */
  readonly hall?: FreeHallShape | 'rect';
  /** Free Brushes, Stage 12: every L turns angled where it fits and more Passages turn (`angled`), or none does (`rect`; `onlyPassage`); absent: as a Run deals it. */
  readonly passage?: 'angled' | 'rect';
  /** docs/plans/prisoner.md: deal each Floor that may hold a Prisoner Hall with one rolled (`onlyPrisoner`), as the Map Editor's Prisoner choice does. */
  readonly prisoner?: boolean;
}

export interface FloorAiReport {
  readonly seed: number;
  readonly floor: number;
  readonly legs: number;
  /** Legs by how they ended. */
  readonly outcomes: Readonly<Record<string, number>>;
  readonly issues: readonly NavIssue[];
  /** The longest leg's time over its route's walking time. */
  readonly worstRatio: number;
  readonly link: string;
}

/** The Map Editor link (on `npm run dev`) that opens Floor `floor` of `seed` and walks the AI over it. */
export const editorLink = (seed: number, floor: number, piece?: SetPieceKind, prisoner = false, room?: string, hall?: FreeHallShape | 'rect', passage?: 'angled' | 'rect'): string =>
  `http://localhost:5173/sword/#/mapeditor?dev=1&delverSeed=${seed}&delverFloor=${floor}${piece ? `&delverPiece=${piece}` : ''}${piece === 'room' && room ? `&delverRoom=${room}` : ''}${prisoner ? '&delverPrisoner=1' : ''}${hall && hall !== 'rect' ? `&delverHall=${hall}` : ''}${passage === 'angled' ? '&delverPassage=angled' : ''}&aiwalk=1`;

/** The AI check of each Floor asked for, and the report's text. */
export function aiWalkFloors(args: AiWalkArgs): { reports: FloorAiReport[]; text: string; problems: number } {
  const base = loadTuningData();
  const pieced0 = args.piece ? onlySetPiece(base, args.piece, args.room) : base;
  const pieced1 = args.pillars ? onlyPillars(pieced0, args.pillars) : pieced0;
  const pieced2 = args.lava ? onlyLava(pieced1, args.lava) : pieced1;
  const pieced3 = args.dais ? onlyDais(pieced2, args.dais) : pieced2;
  const pieced4 = args.gallery ? onlyGallery(pieced3, args.gallery) : pieced3;
  const pieced5 = args.pit ? onlyPit(pieced4, args.pit) : pieced4;
  const pieced6 = args.hall ? onlyHall(pieced5, args.hall) : pieced5;
  const pieced = args.passage ? onlyPassage(pieced6, args.passage) : pieced6;
  const tuning = args.prisoner ? onlyPrisoner(pieced) : pieced;
  // The walk check's reach (the Soldiers'), at the Floor's flow cell, so the probe says where the navmesh and the Soldiers part.
  const checkTuning = { ...tuning, battle: { ...tuning.battle, levels: { ...tuning.battle.levels, offDeadly: true as const }, crowd: { ...tuning.battle.crowd, flowCell: tuning.delver.flowCell } } };
  const last = tuning.delver.tiers * tuning.delver.floorsPerTier;
  const lines: string[] = [];
  const reports: FloorAiReport[] = [];
  const totals: Record<string, number> = {};
  let problems = 0;
  for (const seed of args.seeds)
    for (const floor of args.floors) {
      if (floor < 1 || floor > last) continue;
      const f = delverFloor(tuning, seed >>> 0, floor);
      const { start, targets } = floorTargets(f.plan);
      const arena = f.field.arena;
      const probe = probeRoutes(arena, tuning, start, targets);
      const legs = walkAll(checkTuning, arena, start, targets, args);
      const thrown = throwIssues(throwChecks(tuning, arena, start, targets, floorThrowers(tuning, seed >>> 0, floor)), start);
      const checked = checkMap(f.source, checkTuning);
      // The Warbands-reach check (free Brushes, Stage 5): checkMap runs it only on a Floor the vector pass compiles.
      const warbands = checked.issues.filter((i) => i.kind === 'warbands').map((i): NavIssue => ({ severity: 'warning', message: i.message, at: i.at ?? start }));
      const issues = [...navIssues(arena, tuning, probe, checked.reach), ...warbands, ...walkIssues(legs), ...thrown];
      const outcomes: Record<string, number> = {};
      for (const l of legs) {
        outcomes[l.outcome] = (outcomes[l.outcome] ?? 0) + 1;
        totals[l.outcome] = (totals[l.outcome] ?? 0) + 1;
      }
      const timed = legs.filter((l) => l.outcome === 'arrived' && l.expected >= 3);
      const worstRatio = timed.reduce((m, l) => Math.max(m, l.seconds / l.expected), 0);
      const report = { seed, floor, legs: legs.length, outcomes, issues, worstRatio, link: editorLink(seed, floor, args.piece, args.prisoner, args.room, args.hall, args.passage) };
      reports.push(report);
      const shown = issues.filter((i) => args.notes || i.severity !== 'note');
      const bad = issues.filter((i) => i.severity !== 'note').length;
      if (bad) problems++;
      const counts = Object.entries(outcomes)
        .map(([k, n]) => `${n} ${k}`)
        .join(', ');
      lines.push(`${bad ? '✗' : '✓'} seed ${seed} Floor ${floor}: ${legs.length} legs (${counts}), slowest ${worstRatio.toFixed(2)}× its route${bad ? `, ${bad} problems` : ''}`);
      for (const i of shown) lines.push(`    ${i.severity === 'error' ? '✗' : i.severity === 'warning' ? '!' : '·'} ${i.message}`);
      if (shown.length) lines.push(`    ${report.link}`);
    }
  const sum = Object.entries(totals)
    .map(([k, n]) => `${n} ${k}`)
    .join(', ');
  lines.push('', `${reports.length} Floors, ${problems} with problems; legs: ${sum || 'none'}.`);
  return { reports, text: lines.join('\n'), problems };
}
