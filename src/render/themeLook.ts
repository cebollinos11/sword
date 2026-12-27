/**
 * What a theme changes of how a Delver Floor (or a Duel room) is drawn, beside its kit (`themeKit.ts`): the materials its drawn rooms' odd Brushes are made over in, and what its
 * lava looks like (docs/plans/castle-dungeon.md). A castle has no lava: its floors open on pits of iron spikes, dark, with no glow and no light of their own. Render, maps and sound
 * only: to the Simulation and the AI it is lava still, and kills as lava does.
 */
import { HAZARD_LOOKS, materialOf, type MaterialLook } from '../mapEditor/look';
import type { MapMaterial, MapSource } from '../map/source';
import { floorOf, parseFloorArena } from '../sim/delver';
import type { ThemeName } from '../sim/delver/theme';
import { duelRoomOf } from '../sim/roomArena';
import type { TuningData } from '../tuning';
import { LAVA_MAP_COLOUR } from './delverLava';

/** What stands in a fall that kills. */
export type PitLook = 'lava' | 'spikes';

interface ThemeLook {
  /** A drawn room's materials that do not belong in the theme, and what each is drawn as. */
  readonly materials: Readonly<Partial<Record<MapMaterial, MapMaterial>>>;
  /** What wood is drawn as anywhere but in a Deck. */
  readonly timber: MapMaterial;
  readonly pit: PitLook;
}

const PLAIN: ThemeLook = { materials: {}, timber: 'wood', pit: 'lava' };
const LOOKS: Readonly<Partial<Record<ThemeName, ThemeLook>>> = {
  castle: {
    materials: { stone: 'keep', sand: 'keep', marble: 'keep', brick: 'keep', plaster: 'keep', tile: 'keep', mossy: 'keep', iron: 'keep', glow: 'keep', basalt: 'dungeon', obsidian: 'dungeon', onyx: 'dungeon' },
    timber: 'keep',
    pit: 'spikes',
  },
};
const lookOf = (theme: ThemeName | undefined): ThemeLook => (theme && LOOKS[theme]) ?? PLAIN;

export const pitLook = (theme: ThemeName | undefined): PitLook => lookOf(theme).pit;

/** A pit's floor under its spikes: near black. */
const PIT_FLOOR: MaterialLook = { name: 'Room_KeepPit', colour: 0x1c1816 };
/** What lava's floor is drawn as under `theme`. */
export const deadlyLook = (theme: ThemeName | undefined): MaterialLook => (pitLook(theme) === 'lava' ? HAZARD_LOOKS.lava : PIT_FLOOR);
/** A spiked pit on the minimap and the Floor Map: a dark gap in the floor; lava is orange. */
const PIT_MAP_COLOUR = '#1b1512';
export const pitMapColour = (theme: ThemeName | undefined): string => (pitLook(theme) === 'lava' ? LAVA_MAP_COLOUR : PIT_MAP_COLOUR);

/** `source` with its Brushes in the materials `theme` draws them in; itself where nothing changes. */
export function madeOver(source: MapSource, theme: ThemeName | undefined): MapSource {
  const { materials, timber } = lookOf(theme);
  if (Object.keys(materials).length === 0) return source;
  return {
    ...source,
    brushes: source.brushes.map((b) => {
      if (b.kind === 'hole' || b.kind === 'hazard') return b;
      const own = materialOf(b, source);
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

