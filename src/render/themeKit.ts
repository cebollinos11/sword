/**
 * A theme's kit laid over a Delver Floor, on every Hall and Passage no whole Blender model dresses (`roomArt.ts`), and on a Duel room's own Hall: each theme's own layout (`KITS`)
 * over the one reading of the Floor (`kitFloor.ts`). Pure and seeded, so every peer sees the same Floor. Render-only: nothing here is in the Simulation, the AI or the camera, which
 * keep reading Brushes. `kitModel.ts` draws what this lays.
 */
import type { MapMaterial } from '../map/source';
import type { FloorPlan } from '../sim/delver/plan';
import type { ThemeName } from '../sim/delver/theme';
import castle from '../../data/delver/castleKit.json';
import palace from '../../data/delver/palaceKit.json';
import frostkeep from '../../data/delver/frostkeepKit.json';
import * as castleKit from './castleKit';
import type { Flame } from './delverTorches';
import * as frostkeepKit from './frostkeepKit';
import { Reader, type KitFloor, type KitHall, type KitPassage, type KitPiece, type KitRegion } from './kitFloor';
import * as palaceKit from './palaceKit';

export { dressesRooms, HEADROOM, kitFloorOf, kitHallOf, kitPillars, ownsBrush, type KitFloor, type KitHall, type KitPassage, type KitPiece, type KitRegion } from './kitFloor';

/** Each part's bounds in its own frame: x0, y0, z0, x1, y1, z1. */
export type KitBounds = Readonly<Record<string, readonly number[]>>;

interface ThemeKit {
  readonly bounds: KitBounds;
  /** Its palettes (`KitPiece.tone`): the colours its materials take instead of their own, by name less `Room_`. */
  readonly tones?: Readonly<Record<string, Readonly<Record<string, number>>>>;
  /** Its parts that give light: where in their own frame, its colour, and its colour in each palette (null: none). */
  readonly lamps?: Readonly<Record<string, { readonly at: readonly [number, number, number]; readonly colour: number; readonly tones?: Readonly<Record<string, number | null>> }>>;
  /** The material Hall `id` of `plan` is drawn in where its mood is not its kind's; null for any other. */
  moodOf?(plan: Pick<FloorPlan, 'halls' | 'seed' | 'floor'>, id: string): MapMaterial | null;
  layHall(read: Reader, h: KitHall): KitPiece[];
  layPassage(read: Reader, p: KitPassage): KitPiece[];
}

/** The themes with a kit: its parts' bounds (written beside its model, `public/models/kits/<theme>.glb`) and its layout. */
const KITS: Readonly<Partial<Record<ThemeName, ThemeKit>>> = {
  castle: { bounds: castle as unknown as KitBounds, layHall: castleKit.layHall, layPassage: castleKit.layPassage },
  palace: { bounds: palace as unknown as KitBounds, tones: palaceKit.TONES, lamps: palaceKit.KIT_LAMPS, moodOf: palaceKit.moodOf, layHall: palaceKit.layHall, layPassage: palaceKit.layPassage },
  frostkeep: { bounds: frostkeep as unknown as KitBounds, tones: frostkeepKit.TONES, lamps: frostkeepKit.KIT_LAMPS, layHall: frostkeepKit.layHall, layPassage: frostkeepKit.layPassage },
};
export const hasKit = (theme: ThemeName | undefined): theme is ThemeName => theme !== undefined && KITS[theme] !== undefined;
export const kitBounds = (theme: ThemeName): KitBounds => KITS[theme]!.bounds;

/** The material Hall `id` of `plan` is drawn in by its theme's kit in place of its own, or null. */
export const moodOf = (theme: ThemeName, plan: Pick<FloorPlan, 'halls' | 'seed' | 'floor'>, id: string): MapMaterial | null => KITS[theme]?.moodOf?.(plan, id) ?? null;

export const kitTones = (theme: ThemeName): NonNullable<ThemeKit['tones']> => KITS[theme]!.tones ?? {};

/** The lights of what is laid, as flames (`delverTorches.ts`): the nearest few to the camera are lit, as sconces are. */
export function kitFlames(theme: ThemeName, regions: readonly KitRegion[]): Flame[] {
  const lamps = KITS[theme]!.lamps ?? {};
  return regions.flatMap((r) =>
    r.pieces.flatMap(({ part, m, tone }) => {
      const lamp = lamps[part];
      const colour = tone !== undefined && lamp?.tones && tone in lamp.tones ? lamp.tones[tone]! : lamp?.colour;
      if (!lamp || colour === undefined || colour === null) return [];
      const [x, y, z] = lamp.at;
      return [{ x: m[0]! * x + m[3]! * y + m[6]! * z + m[9]!, y: m[1]! * x + m[4]! * y + m[7]! * z + m[10]!, z: m[2]! * x + m[5]! * y + m[8]! * z + m[11]!, colour }];
    }),
  );
}

/** The kit laid over a Floor, a region a Hall and a Passage. */
export function layKit(floor: KitFloor): KitRegion[] {
  const kit = KITS[floor.theme]!;
  const read = new Reader(floor);
  return [...floor.halls.map((h) => ({ id: h.id, pieces: kit.layHall(read, h) })), ...floor.passages.map((p) => ({ id: p.id, pieces: kit.layPassage(read, p) }))];
}
