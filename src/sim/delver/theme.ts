/**
 * The themes a Delver Floor may be built in (docs/plans/castle-dungeon.md): which drawn rooms it deals, what its Halls and Passages are made of, and which Hall and
 * pillar shapes suit it. The Tuning names a theme for each tier (`delver.floor.themes`); a drawn room names its own (`DrawnRoom.theme`). Part of the Floor plan and its
 * Map Source, so a change here moves `DELVER_VERSION`. A leaf module: the Tuning's parser reads it. What a theme looks like beyond this is `render/themeKit.ts`'s.
 *
 * To add one: its name, its row here, rooms that name it, its kit's model, and Troops of its own (a Prefab's `theme`).
 */
import type { MapMaterial } from '../../map/source';
import type { DelverHallKind } from './plan';

/** Every theme a room may name. Only those with a row in `FLOOR_THEMES` may be a tier's. */
export const THEMES = ['castle', 'palace', 'cave', 'hell', 'frostkeep'] as const;
export type ThemeName = (typeof THEMES)[number];

export interface FloorTheme {
  /** What each kind of Hall is made of. */
  readonly halls: Readonly<Record<DelverHallKind, MapMaterial>>;
  readonly passage: MapMaterial;
  /** The dressed stone of its pillars, steps, landings and daises. */
  readonly stone: MapMaterial;
  /** Whether its Floors may roll a rock cavern Hall, and diamond pillars. */
  readonly caverns: boolean;
  readonly diamonds: boolean;
  /** Over how many of a Run's Floors its drawn rooms are dealt out (`dealtRooms`): those it holds, so none of them repeats a room while others wait. */
  readonly dealt: number;
}

/** A Floor of no theme (`delver.floor.themes` absent): what every Floor was before themes. */
export const PLAIN_FLOOR: FloorTheme = {
  halls: { Entrance: 'plaster', Stairs: 'cobble', Boss: 'bloodstone', Rest: 'brick', Treasure: 'marble', Mirror: 'onyx', Prisoner: 'dungeon', Fight: 'dungeon', Empty: 'basalt' },
  passage: 'stone',
  stone: 'stone',
  caverns: true,
  diamonds: true,
  dealt: 9,
};

export const FLOOR_THEMES: Readonly<Partial<Record<ThemeName, FloorTheme>>> = {
  // A castle's dungeon: rough dungeon stone where it is fought in, a keep's dressed blocks where it was lived in.
  castle: {
    halls: { Entrance: 'keep', Stairs: 'cobble', Boss: 'bloodstone', Rest: 'keep', Treasure: 'keep', Mirror: 'keep', Prisoner: 'dungeon', Fight: 'dungeon', Empty: 'cobble' },
    passage: 'keep',
    stone: 'keep',
    caverns: false,
    diamonds: false,
    dealt: 9,
  },
  // A sultan's palace at night (docs/plans/palace-dungeon.md): sand stucco and marble where people live, blue and moonlit where it is quiet. It holds one tier, three Floors.
  palace: {
    halls: { Entrance: 'palace', Stairs: 'nightpalace', Boss: 'redpalace', Rest: 'restpalace', Treasure: 'whitepalace', Mirror: 'nightpalace', Prisoner: 'barepalace', Fight: 'palace', Empty: 'nightpalace' },
    passage: 'nightpalace',
    stone: 'marble',
    caverns: false,
    diamonds: false,
    dealt: 3,
  },
  // A wardens' prison swallowed by ice (docs/plans/frozen-keep-dungeon.md): black slab where it is fought in, rimed where nobody has been. It too holds one tier.
  frostkeep: {
    halls: { Entrance: 'wardstone', Stairs: 'wardstone', Boss: 'wardseal', Rest: 'wardrest', Treasure: 'wardhoard', Mirror: 'wardrime', Prisoner: 'wardcell', Fight: 'wardstone', Empty: 'wardrime' },
    passage: 'wardstone',
    stone: 'wardstone',
    caverns: false,
    diamonds: false,
    dealt: 3,
  },
};

/** The theme of tier `tier`'s Floors: `themes` (`delver.floor.themes`) names one per tier, the last for any deeper tier. Undefined with none named. */
export const tierTheme = (themes: readonly ThemeName[] | undefined, tier: number): ThemeName | undefined => themes?.[Math.min(tier, themes.length) - 1];

export const floorTheme = (name: ThemeName | undefined): FloorTheme => (name && FLOOR_THEMES[name]) ?? PLAIN_FLOOR;
