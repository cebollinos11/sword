/**
 * The camera check of generated Delver Floors from the command line (`npm run camera-check`, tools/camera-check/camera-check.mjs): for each
 * (seed, Floor), the Floor as a Run deals it (`delverFloor`), its camera checked along the AI's routes (`cameraCheck.ts`). It prints one line a
 * Floor and, for a Floor with a clip, its worst places and the Map Editor link that opens the Floor (Checks, Check the camera, lists them
 * there). Pure of the DOM and of clocks: the same arguments print the same report.
 */
import { compileDraft } from '../map/compile';
import { floorTargets } from '../mapEditor/navProbe';
import { delverFloor, onlyDais, onlyGallery, onlyHall, onlyPassage, onlyPit, onlyLava, onlyPillars, onlySetPiece, type DaisShape, type FreeHallShape, type LavaShape, type PillarShape, type SetPieceKind } from '../sim/delver';
import { loadTuningData } from '../tuning';
import { floorCages } from './floorCages';
import { cameraCheck, cameraIssues, cameraSummary, CLIP_WARNING_DEPTH } from './cameraCheck';

export interface CameraCheckArgs {
  readonly seeds: readonly number[];
  readonly floors: readonly number[];
  /** Print every clip of a Floor (default: its five worst). */
  readonly all?: boolean;
  /** Deal each Floor with every Hall rolled for this set piece (`onlySetPiece`), as `ai-walk --piece` does (free Brushes, Stage 5: the drawn rooms). */
  readonly piece?: SetPieceKind;
  /** With `piece` `room`: that drawn room only. */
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
}

/** The Map Editor link (on `npm run dev`) that opens Floor `floor` of `seed`. */
const floorLink = (seed: number, floor: number, piece?: SetPieceKind, room?: string, hall?: FreeHallShape | 'rect', passage?: 'angled' | 'rect'): string =>
  `http://localhost:5173/sword/#/mapeditor?dev=1&delverSeed=${seed}&delverFloor=${floor}${piece ? `&delverPiece=${piece}` : ''}${piece === 'room' && room ? `&delverRoom=${room}` : ''}${hall && hall !== 'rect' ? `&delverHall=${hall}` : ''}${passage === 'angled' ? '&delverPassage=angled' : ''}`;

/** The camera check of each Floor asked for, and the report's text; `warnings`: how many Floors have a clip deeper than `CLIP_WARNING_DEPTH`. */
export function cameraCheckFloors(args: CameraCheckArgs): { text: string; warnings: number } {
  const base = loadTuningData();
  const pieced = args.piece ? onlySetPiece(base, args.piece, args.room) : base;
  const pillared = args.pillars ? onlyPillars(pieced, args.pillars) : pieced;
  const lavad = args.lava ? onlyLava(pillared, args.lava) : pillared;
  const daised = args.dais ? onlyDais(lavad, args.dais) : lavad;
  const galleried = args.gallery ? onlyGallery(daised, args.gallery) : daised;
  const pitted = args.pit ? onlyPit(galleried, args.pit) : galleried;
  const halled = args.hall ? onlyHall(pitted, args.hall) : pitted;
  const tuning = args.passage ? onlyPassage(halled, args.passage) : halled;
  const last = tuning.delver.tiers * tuning.delver.floorsPerTier;
  const lines: string[] = [];
  let [floors, warnings, views, clipped, places, placesClipped] = [0, 0, 0, 0, 0, 0];
  const kinds = new Map<string, number>();
  for (const seed of args.seeds)
    for (const floor of args.floors) {
      if (floor < 1 || floor > last) continue;
      floors++;
      const f = delverFloor(tuning, seed >>> 0, floor);
      const { start, targets } = floorTargets(f.plan);
      const report = cameraCheck({ ...tuning, battle: f.battle }, f.source, compileDraft(f.source, f.battle), start, targets, floorCages(f.plan));
      views += report.views;
      clipped += report.clipped;
      places += report.places;
      placesClipped += report.clips.length;
      for (const [k, n] of report.byKind) kinds.set(k, (kinds.get(k) ?? 0) + n);
      const issues = cameraIssues(report);
      const bad = issues.some((i) => i.severity === 'warning');
      if (bad) warnings++;
      lines.push(`${bad ? '!' : '✓'} seed ${seed} Floor ${floor}: ${cameraSummary(report)}`);
      for (const i of args.all ? issues : issues.slice(0, 5)) lines.push(`    ${i.severity === 'warning' ? '!' : '·'} ${i.message} at (${i.at.x.toFixed(1)}, ${i.y?.toFixed(2)}, ${i.at.z.toFixed(1)})`);
      if (issues.length) lines.push(`    ${floorLink(seed, floor, args.piece, args.room, args.hall, args.passage)}`);
    }
  const pct = (a: number, b: number) => `${((100 * a) / Math.max(1, b)).toFixed(3)}%`;
  lines.push(
    '',
    `${floors} Floors, ${warnings} with a clip deeper than ${CLIP_WARNING_DEPTH} m; ${places} places, ${views} views, ${clipped} clip (${pct(clipped, views)}) at ${placesClipped} places.`,
    ...[...kinds.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `  ${k}: ${n} views`),
  );
  return { text: lines.join('\n'), warnings };
}
