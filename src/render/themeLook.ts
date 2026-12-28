/**
 * What a theme changes of how a Delver Floor (or a Duel room) is drawn, beside its kit (`themeKit.ts`): the materials its drawn rooms' odd Brushes are made over in, and what its
 * lava looks like (docs/plans/castle-dungeon.md). A castle has no lava: its floors open on pits of iron spikes, dark, with no glow and no light of their own. A palace's is burning oil
 * (docs/plans/palace-dungeon.md): near black, near the rim, with low flames on it (`oilFire.ts`). Render, maps and sound only: to the Simulation and the AI it is lava still, and kills
 * as lava does.
 */
import { HAZARD_LOOKS, materialOf, type MaterialLook } from '../mapEditor/look';
import type { MapMaterial, MapSource } from '../map/source';
import type { DelverHallKind, FloorPlan } from '../sim/delver/plan';
import { floorOf, parseFloorArena } from '../sim/delver';
import type { ThemeName } from '../sim/delver/theme';
import { duelRoomOf } from '../sim/roomArena';
import type { TuningData } from '../tuning';
import { LAVA_LIGHT_COLOUR, LAVA_MAP_COLOUR, OIL_LIGHT_COLOUR } from './delverLava';
import { FLAME_COLOUR } from './delverTorches';
import { moodOf } from './palaceKit';

/** What stands in a fall that kills. */
export type PitLook = 'lava' | 'spikes' | 'oil';
/** What its sconces, braziers, Doors, cage and litter are made as: a crypt's iron and boards, or a palace's brass and carved wood. */
export type Fittings = 'iron' | 'palace';

interface ThemeLook {
  /** A drawn room's materials that do not belong in the theme, and what each is drawn as. */
  readonly materials: Readonly<Partial<Record<MapMaterial, MapMaterial>>>;
  /** What wood is drawn as anywhere but in a Deck. */
  readonly timber: MapMaterial;
  /** Whether an odd Brush takes its own Hall's material, in place of `materials`' (whose keys are then the odd ones). */
  readonly asHall?: true;
  readonly pit: PitLook;
  readonly fittings: Fittings;
  /** Its flames' colours, by the kind of Hall. */
  readonly flames: Readonly<Record<DelverHallKind, number>>;
}

const PLAIN: ThemeLook = { materials: {}, timber: 'wood', pit: 'lava', fittings: 'iron', flames: FLAME_COLOUR };
const LOOKS: Readonly<Partial<Record<ThemeName, ThemeLook>>> = {
  castle: {
    materials: { stone: 'keep', sand: 'keep', marble: 'keep', brick: 'keep', plaster: 'keep', tile: 'keep', mossy: 'keep', iron: 'keep', glow: 'keep', basalt: 'dungeon', obsidian: 'dungeon', onyx: 'dungeon' },
    timber: 'keep',
    pit: 'spikes',
    fittings: 'iron',
    flames: FLAME_COLOUR,
  },
  palace: {
    materials: { stone: 'palace', keep: 'palace', dungeon: 'palace', mossy: 'palace', sand: 'palace', brick: 'palace', plaster: 'palace', tile: 'palace', cobble: 'palace', iron: 'palace', basalt: 'palace', obsidian: 'palace', onyx: 'palace', marble: 'palace' },
    timber: 'wood',
    asHall: true,
    pit: 'oil',
    fittings: 'palace',
    // An empty Hall's lamps burn low and blue.
    flames: { ...FLAME_COLOUR, Empty: 0x6fa8ff },
  },
};
const lookOf = (theme: ThemeName | undefined): ThemeLook => (theme && LOOKS[theme]) ?? PLAIN;

export const fittingsOf = (theme: ThemeName | undefined): Fittings => lookOf(theme).fittings;
export const flameColours = (theme: ThemeName | undefined): Readonly<Record<DelverHallKind, number>> => lookOf(theme).flames;
export const pitLook = (theme: ThemeName | undefined): PitLook => lookOf(theme).pit;

/** A pit's floor under its spikes: near black. */
const PIT_FLOOR: MaterialLook = { name: 'Room_KeepPit', colour: 0x1c1816 };
/** Burning oil's surface (`lavaMaterial.ts` shades it by this name): its colour is what a plain material would show. */
const OIL: MaterialLook = { name: 'Map_OilSurface', colour: 0x3a2414, emissive: { colour: 0xc87820, strength: 1 } };
/** The colour of the light its lava gives. */
export const pitLight = (theme: ThemeName | undefined): number => (pitLook(theme) === 'oil' ? OIL_LIGHT_COLOUR : LAVA_LIGHT_COLOUR);
/** How far (m) under its rim burning oil is drawn, wherever the deadly floor under it lies: near enough to be seen across a Hall. */
export const OIL_DOWN = 0.9;
/** What lava's floor is drawn as under `theme`. */
export const deadlyLook = (theme: ThemeName | undefined): MaterialLook => ({ lava: HAZARD_LOOKS.lava, spikes: PIT_FLOOR, oil: OIL })[pitLook(theme)];
/** A spiked pit on the minimap and the Floor Map: a dark gap in the floor; lava is orange, burning oil amber. */
const PIT_MAP_COLOUR = '#1b1512';
const OIL_MAP_COLOUR = '#d99a26';
export const pitMapColour = (theme: ThemeName | undefined): string => ({ lava: LAVA_MAP_COLOUR, spikes: PIT_MAP_COLOUR, oil: OIL_MAP_COLOUR })[pitLook(theme)];

/**
 * The height burning oil is drawn at over the deadly floor `y` at (x, z) of `source`: `OIL_DOWN` under the rim of the hole it lies in, never under `y`. For any theme whose lava is
 * not oil, `y` itself.
 */
export function pitSurface(source: MapSource, theme: ThemeName | undefined): (x: number, z: number, y: number) => number {
  if (pitLook(theme) !== 'oil') return (_x, _z, y) => y;
  const holes = source.brushes.flatMap((b) => (b.kind === 'hole' ? [b] : []));
  return (x, z, y) => {
    const rims = holes.filter(({ rect: r, y: rim }) => rim > y && x > r.x0 - 0.01 && x < r.x1 + 0.01 && z > r.z0 - 0.01 && z < r.z1 + 0.01).map((h) => h.y);
    return rims.length > 0 ? Math.max(y, Math.min(...rims) - OIL_DOWN) : y;
  };
}

/** `source` with its Brushes in the materials `theme` draws them in; itself where nothing changes. `plan`: the Floor's, whose Halls may be drawn in another mood than their kind's (`moodOf`). */
export function madeOver(source: MapSource, theme: ThemeName | undefined, plan?: Pick<FloorPlan, 'halls' | 'seed' | 'floor'>): MapSource {
  const { materials, timber, asHall } = lookOf(theme);
  if (Object.keys(materials).length === 0) return source;
  // Each room's material, by its Enclosure's id; a Duel room has one.
  const rooms = new Map<string, MapMaterial>();
  if (asHall) for (const b of source.brushes) if (b.kind === 'enclosure') rooms.set(b.id, (plan && b.material === 'palace' ? moodOf(plan, b.id) : null) ?? materialOf(b, source));
  const roomOf = (id: string): MapMaterial | undefined => rooms.get(id) ?? rooms.get(/^hall\d+/.exec(id)?.[0] ?? '') ?? (rooms.size === 1 ? [...rooms.values()][0] : undefined);
  return {
    ...source,
    brushes: source.brushes.map((b) => {
      if (b.kind === 'hole' || b.kind === 'hazard') return b;
      const own = materialOf(b, source);
      if (asHall) {
        const room = roomOf(b.id);
        if (b.kind === 'enclosure') return room && room !== own ? { ...b, material: room } : b;
        return own in materials ? { ...b, material: room && !(room in materials) ? room : materials[own]! } : b;
      }
      // Timber is for Decks: a Rail, a Ramp or a Wall of it is stone in a castle.
      const to = own === 'wood' && b.kind !== 'deck' ? timber : materials[own];
      return to ? { ...b, material: to } : b;
    }),
  };
}

/** The theme Arena `name` is drawn in: a Delver Floor's, or a Duel room's; undefined for any other. `tuning` is the world's, or its base. */
export function arenaTheme(tuning: TuningData, name: string): ThemeName | undefined {
  if (parseFloorArena(name)) return floorOf(tuning, name)?.plan.theme;
  return duelRoomOf(tuning, name)?.theme;
}

