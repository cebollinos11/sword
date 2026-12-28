/**
 * A theme's kit laid over a Delver Floor, on every Hall and Passage no whole Blender model dresses (`roomArt.ts`), and on a Duel room's own Hall: each theme's own layout (`KITS`)
 * over the one reading of the Floor (`kitFloor.ts`). Pure and seeded, so every peer sees the same Floor. Render-only: nothing here is in the Simulation, the AI or the camera, which
 * keep reading Brushes. `kitModel.ts` draws what this lays.
 */
import type { ThemeName } from '../sim/delver/theme';
import castle from '../../data/delver/castleKit.json';
import * as castleKit from './castleKit';
import { Reader, type KitFloor, type KitHall, type KitPassage, type KitPiece, type KitRegion } from './kitFloor';

export { HEADROOM, kitFloorOf, kitHallOf, kitPillars, ownsBrush, type KitFloor, type KitHall, type KitPassage, type KitPiece, type KitRegion } from './kitFloor';

/** Each part's bounds in its own frame: x0, y0, z0, x1, y1, z1. */
export type KitBounds = Readonly<Record<string, readonly number[]>>;

interface ThemeKit {
  readonly bounds: KitBounds;
  layHall(read: Reader, h: KitHall): KitPiece[];
  layPassage(read: Reader, p: KitPassage): KitPiece[];
}

/** The themes with a kit: its parts' bounds (written beside its model, `public/models/kits/<theme>.glb`) and its layout. */
const KITS: Readonly<Partial<Record<ThemeName, ThemeKit>>> = {
  castle: { bounds: castle as unknown as KitBounds, ...castleKit },
};
export const hasKit = (theme: ThemeName | undefined): theme is ThemeName => theme !== undefined && KITS[theme] !== undefined;
export const kitBounds = (theme: ThemeName): KitBounds => KITS[theme]!.bounds;

/** The kit laid over a Floor, a region a Hall and a Passage. */
export function layKit(floor: KitFloor): KitRegion[] {
  const kit = KITS[floor.theme]!;
  const read = new Reader(floor);
  return [...floor.halls.map((h) => ({ id: h.id, pieces: kit.layHall(read, h) })), ...floor.passages.map((p) => ({ id: p.id, pieces: kit.layPassage(read, p) }))];
}
