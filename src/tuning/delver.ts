/**
 * A Delver Run's Floor generator as Tuning Data (data/delver.json, hashed): the lattice of rooms, the passages between
 * them and the rules that place the Halls' kinds (docs/plans/delver.md, Stage 1). Every peer builds each Floor from this
 * and the Run seed, so peers with different Delver Tuning Data refuse each other at connect.
 */
import type { BattleTuning } from './battle';
import { RELIC_MULTIPLIERS, type RelicEffects } from './relics';
import { DEFAULT_STYLE, quirkName } from './style';
import { isBodySize, isGiant, isSize, MAX_GIANT, MAX_SIZE, MIN_SIZE, SIZE_STEP, STANDARD_SIZE } from './size';
import { array, finiteNumber, record, TuningDataError } from './validate';
import { parseRooms, type DrawnRoom } from './delverRooms';
import { FLOOR_THEMES, THEMES, tierTheme, type ThemeName } from '../sim/delver/theme';
/** The most Relics one list names: a Variant's own, or an elite template's set. An elite Soldier wears both (its Variant's, then the set's it lacks), so up to twice this. */
export const MAX_ENEMY_RELICS = 2;

/** Taller Halls and Passages (docs/plans/delver-heights.md); every percent in 100. */
export interface DelverHeightsTuning {
  /** The chance that a Hall wide enough has a ceiling over its least, by a picked height that grows with the Hall. */
  readonly ceilingPercent: number;
  /** The chance that a tree Passage climbs or falls, in place of `levels.changePercent`; and that one that does goes more than a level, where it is long enough. */
  readonly changePercent: number;
  readonly dropPercent: number;
  /** The most levels a Passage climbs (whole, >= 1). */
  readonly maxDrop: number;
}

/** Where a Fight Hall's guard Warband stands (docs/plans/delver-feature-audit.md, "Warbands take the ground"). */
export interface DelverPostsTuning {
  /** The chance in 100 that it takes ground, where its Hall has any; else it stands at the centre, or on a long Deck. */
  readonly percent: number;
  /** The weights of the grounds, picked among those its Hall has (`PostGround`): with its back to lava or a drop, past the lava from the way in, over the way in, hidden from it. */
  readonly weights: { readonly brink: number; readonly bank: number; readonly high: number; readonly hidden: number };
  /** Such a guard, once it notices the party, stands on its ground before it chases. Absent: it chases at once. */
  readonly hold?: DelverHoldTuning;
}

/** How a guard that takes ground stands on it (`warbandStands`). */
export interface DelverHoldTuning {
  /** It fights once a party Fighter is this near (m) its ground by walking. */
  readonly distance: number;
  /** ...or after this long (s) on it. */
  readonly seconds: number;
  /** Then for `leashSeconds` it fights only a party Fighter within this walk (m) of its ground, else stands on it again. */
  readonly leash: number;
  readonly leashSeconds: number;
  /** A guard standing on its ground may be promoted this far (m) above or below the party, in place of `battle.levels.promote`. */
  readonly down: number;
}

/** What a Hall may hold two of (docs/plans/delver-heights.md); every percent in 100. */
export interface DelverPairsTuning {
  /** The chance, per Run tier, that a Hall with a gallery along one wall has lava along its Deck's front or a river across the Hall. */
  readonly galleryLava: readonly number[];
  /** The chance that a Hall with such a gallery (and no lava), a dais, or lava (a pit, river or troughs) stands pillars or cover too. */
  readonly galleryPillars: number;
  readonly daisPillars: number;
  readonly lavaPillars: number;
  /** The chance that a square pit wide enough has a column in each corner. */
  readonly pitPillars: number;
}

/** How near the fight its edges come (docs/plans/delver-feature-audit.md, item 2). */
export interface DelverEdgesTuning {
  /** Half (whole m, 4 to 6) of the square round a Fight or an Empty Hall's centre that rolled lava keeps out of. Every other Hall keeps `LAVA_CENTRE` (6). */
  readonly dry: number;
  /** The widths (even whole m, ascending) a river or a trough takes in those Halls; one too wide for its Hall takes the widest that fits, down to 2. */
  readonly wide: readonly number[];
  /** How far (half m, 1.5 to 4) under its Hall's floor every pool of lava lies, a drawn room's too. */
  readonly lavaDepth: number;
  /** The chance (percent), per Run tier, that a split long and wide enough has its outer tiers two levels (4 m) down. */
  readonly deepSplit: readonly number[];
}

/** How a Floor's Halls lie to each other (docs/plans/delver-variety.md, part 3); every percent in 100. */
export interface DelverSkeletonTuning {
  /** The weights of a Floor's growth: a warren (from any Hall), a spine with branches, or a hub with wings. */
  readonly growth: { readonly warren: number; readonly spine: number; readonly hub: number };
  /** The chance that two neighbours grow toward each other, until `minPassage` or a little more is left between them. */
  readonly suitePercent: number;
  /** The chance that a dead end is a small side room against its neighbour, and [min, max] of its half sizes (whole m, min >= 5, max at most `halfSize[1]`). */
  readonly sideRooms: { readonly percent: number; readonly half: readonly [number, number] };
  /** The widths (whole odd m, ascending, each over `passage`) an archway may take, and the chance that one does. */
  readonly widths: readonly number[];
  readonly archPercent: number;
  /** The chance that a longer straight Passage takes the first of `widths`. */
  readonly widePercent: number;
}

export interface DelverFloorTuning {
  /** Lattice columns (whole, >= 2). */
  readonly cols: number;
  /** Lattice rows (whole, >= 2). */
  readonly rows: number;
  /** Halls wanted (whole, 2 to cols * rows); a tier `delver.tierRooms` names takes its own count instead (`floorTuningOf`). */
  readonly rooms: number;
  /** The metres between neighbouring lattice columns (rows), one picked per gap; each even and positive. */
  readonly gaps: readonly number[];
  /** [min, max] of a Hall's half-width and half-depth (whole m; min >= 4, a pedestal, the Stairs zone or a spawn and the judge's 1 m margin). */
  readonly halfSize: readonly [number, number];
  /** The shortest Passage between lattice neighbours (whole m, >= 1). */
  readonly minPassage: number;
  /** A Passage's width and its doorways' (whole m); wider than `flowCell`, at most twice the smallest half size. */
  readonly passage: number;
  /** The chance (in 100) that a growth step joins a Hall two lattice steps away over an empty cell. */
  readonly farPercent: number;
  /** [min, max] extra Passages after the spanning tree. */
  readonly loops: readonly [number, number];
  /** [min, max] Rest Halls (min >= 1). */
  readonly rests: readonly [number, number];
  /** Treasure Halls at most. */
  readonly treasures: number;
  /** The share (in 100) of the Halls left after the named kinds that are Empty. */
  readonly emptyPercent: number;
  /**
   * The chance (in 100) that a dead end (a leaf Hall, not the Entrance) that is a Fight also holds a cache, one item on a crate (docs/plans/delver.md,
   * "Dead ends"). A dead end that would be Empty always holds one. Absent: 0.
   */
  readonly cachePercent?: number;
  /** Patrol loops at most. */
  readonly patrols: number;
  /**
   * [min, max] Halls of an out-and-back patrol route: a patrol slot no loop fills takes the tree path between two Halls, walked there and back.
   * Absent (or max 0): no routes, only loops. min >= 2.
   */
  readonly routeHalls?: readonly [number, number];
  /** true: a patrol (loop or route) may pass through the Halls in line with the Entrance, never the Entrance itself. Absent or false: it never does. */
  readonly patrolsInLine?: boolean;
  /** The judge's Passage slack: a field distance along a Passage may be up to this times its length (>= 1). */
  readonly follow: number;
  /** The most layouts tried for one (seed, Floor) (whole, >= 1). */
  readonly maxAttempts: number;
  /** The Floor's levels (docs/plans/delver.md, Stage 6). */
  readonly levels: DelverLevelsTuning;
  /** How galleries wrap and how often they are stairwells (docs/plans/delver.md, Stage 7c). */
  readonly galleries: DelverGalleriesTuning;
  /** The chance (in 100) that a growth step takes a turning candidate (an L, S or Z Passage) when there is one; 0: no Passage ever turns (docs/plans/delver.md, Stage 7a). */
  readonly turnPercent: number;
  /**
   * Free Brushes, Stage 12 (docs/plans/free-brushes.md): the chance (in 100), per Run tier (the last for any deeper tier), that an L Passage turns angled (45 degrees:
   * bent, or end to end between two octagonal Halls). Absent or 0: none does, and no pick is made.
   */
  readonly angledPercent?: readonly number[];
  /** How a Floor's Halls lie to each other (docs/plans/delver-variety.md, part 3). Absent: Halls grown from any Hall, apart, joined by Passages `passage` wide, and no pick is made. */
  readonly skeleton?: DelverSkeletonTuning;
  /** Taller Halls and Passages (docs/plans/delver-heights.md). Absent: a ceiling at its least and a Passage that climbs a level at most, and no pick is made. */
  readonly heights?: DelverHeightsTuning;
  /** What a Hall may hold two of (docs/plans/delver-heights.md). Absent: one feature a Hall, and no pick is made. */
  readonly pairs?: DelverPairsTuning;
  /** Edges in the fight (docs/plans/delver-feature-audit.md). Absent: lava 4 m down and 6 m from every Hall's centre, splits a level deep, and no pick is made. */
  readonly edges?: DelverEdgesTuning;
  /** Guards on the ground their Hall's feature makes (docs/plans/delver-feature-audit.md). Absent: at its centre or on its Deck, and no pick is made. */
  readonly posts?: DelverPostsTuning;
  /** The great halls (a Hall over two neighbouring lattice cells). */
  readonly great: DelverGreatTuning;
  /** The splits and pits a Hall may take (docs/plans/delver.md, Stage 7c). */
  readonly features: DelverFeaturesTuning;
  /** Hall shapes (docs/plans/delver.md, Stage 7b). */
  readonly shapes: DelverShapesTuning;
  /** Pillars. */
  readonly pillars: DelverPillarsTuning;
  /** Lava (docs/plans/delver.md, Stage 7d). */
  readonly lava: DelverLavaTuning;
  /** Set pieces (docs/plans/delver.md, Stage 7f). */
  readonly setPieces: DelverSetPiecesTuning;
  /** The Prisoner Hall (docs/plans/prisoner.md). */
  readonly prisoners: DelverPrisonersTuning;
  /** The Mirror Hall (docs/plans/mirror.md). Absent: no Floor holds one. */
  readonly mirror?: DelverMirrorTuning;
  /** The drawn rooms (docs/plans/delver.md, Stage 7g): `data/delver/rooms/*.json` in file order, the set-piece kind `room`'s pool. [] for none. */
  readonly drawnRooms: readonly DrawnRoom[];
  /**
   * What the Floors of each Run tier are built in (docs/plans/castle-dungeon.md; the last for any deeper tier): a Floor deals only drawn rooms of its theme. Absent: no
   * theme, every room dealt on every Floor.
   */
  readonly themes?: readonly ThemeName[];
  /**
   * Dev only, never parsed from the JSON: the Set Piece Gallery (`galleryFloorTuning` in `sim/delver/plan.ts`). The lattice cells the Halls take, in
   * growth order (each joined to the one before), and the set piece each must hold (a drawn room by its name), null for a plain Hall. Absent on every Run's Floor.
   */
  readonly gallery?: {
    readonly path: readonly number[];
    readonly pieces: readonly (GalleryPiece | null)[];
    /**
     * The Prisoner Hall (docs/plans/prisoner.md): a leaf off the path, Hall `path.length`, grown last into cell `cell` from the path's Hall `from`.
     * Absent: none.
     */
    readonly prisoner?: { readonly from: number; readonly cell: number };
  };
}

/** One Hall of the Set Piece Gallery: a set piece kind, and for `room` the drawn room's name. */
export interface GalleryPiece {
  readonly kind: 'cross' | 'uphill' | 'spiral' | 'room';
  readonly room?: string;
}

/**
 * Set pieces (docs/plans/delver.md, Stage 7f): a Lava Bridge (`cross`), an Uphill Room or a Spiral Stair in a Hall where it fits, picked before every
 * other feature. `percent` all 0 makes every Floor as 7d's (no set piece, no pick made).
 */
/** The Mirror Hall (docs/plans/mirror.md): a dead end with a magic mirror that breaks into copies of the party. */
export interface DelverMirrorTuning {
  /** The Floors that always hold one, and so no Prisoner Hall (never the first or a Boss Floor). */
  readonly floors: readonly number[];
  /** How long (s) the whole living party stands before the mirror until it starts to crack. */
  readonly standSeconds: number;
  /** How long (s) it cracks, the Door locked, before it bursts and the copies step out. */
  readonly crackSeconds: number;
  /** How long (s) the copies then stand still. */
  readonly wakeSeconds: number;
  /** The AI the copies play: a difficulty and a Style of the Tuning Data's. */
  readonly difficulty: string;
  readonly style: string;
}

/** The Prisoner Hall (docs/plans/prisoner.md): a side Hall with a cage against one wall. */
export interface DelverPrisonersTuning {
  /**
   * Per Run tier (the last for any deeper tier): the chance (in 100) that a Floor holds a Prisoner Hall. Never on the Run's first Floor or a Boss Floor,
   * and only where an off-path Hall has room for the cage. Non-empty.
   */
  readonly percent: readonly number[];
}

export interface DelverSetPiecesTuning {
  /** Per Run tier (the last for any deeper tier): the chance (in 100) that a Hall is rolled for a set piece. Non-empty. */
  readonly percent: readonly number[];
  /**
   * Per Run tier (the last for any deeper tier): how many drawn rooms a Floor places, before any Hall is rolled, none twice; a Boss Floor's Boss room comes on top. Fewer when they do
   * not fit. Then `weights.room` is best 0. Absent: a Hall gets one by its roll alone.
   */
  readonly rooms?: readonly number[];
  /** The weights of a Lava Bridge, an Uphill, a Spiral and a drawn room (the rooms picked evenly within it) (whole, at least 0, summing to at least 1). */
  readonly weights: { readonly cross: number; readonly uphill: number; readonly spiral: number; readonly room: number };
}

/**
 * Lava (docs/plans/delver.md, Stage 7d): a pit, a river with bridges or troughs in a Hall that may hold it (a Fight, Empty, Boss or Stairs Hall with no
 * gallery and no feature). `percent` all 0 makes every Floor as 7c's (no lava, no pick made).
 */
export interface DelverLavaTuning {
  /** Per Run tier (the last for any deeper tier): the chance (in 100) that a Hall that may hold lava is picked for it. Non-empty. */
  readonly percent: readonly number[];
  /** The weights of a pit, a river and troughs (whole, at least 0, summing to at least 1). */
  readonly weights: { readonly pit: number; readonly river: number; readonly trough: number };
  /** The chance (in 100) that a river wants two bridges (else one), and that a trough Hall tries a second wall. */
  readonly twoPercent: number;
  /**
   * Free Brushes, Stage 7 (docs/plans/free-brushes.md): free lava shapes. `percent` per Run tier (the last for any deeper tier) is the chance (in 100) that a rolled pit,
   * river or trough Hall takes one (an octagonal or round pit, a bending or diagonal-bridged river, a trough with rounded inner ends); `roundPercent` the chance a free pit is
   * round (12 sides) rather than octagonal, and `diagonalPercent` the chance a free river has diagonal bridges rather than a bend. Absent: none, and no pick is made.
   */
  readonly free?: { readonly percent: readonly number[]; readonly roundPercent: number; readonly diagonalPercent: number };
}

/**
 * A Hall's vertical features (docs/plans/delver.md, Stage 7c). `percent` 0 gives no Hall a split or pit (and no pick is made).
 */
export interface DelverFeaturesTuning {
  /** The chance (in 100) that a one-cell Hall with no gallery is picked for a split or a pit. */
  readonly percent: number;
  /** The weights of a split and a pit (whole, at least 0, summing to at least 1). */
  readonly weights: { readonly split: number; readonly pit: number };
  /** The chance (in 100) that a split has three tiers (else two). */
  readonly threePercent: number;
  /** Per Run tier (the last for any deeper tier): the chance (in 100) that a pit is 4 m deep (else 2 m). Non-empty. */
  readonly deepPercent: readonly number[];
  /** The chance (in 100) that a Boss or Treasure Hall with room and no other feature gets a dais (a throne or an altar). */
  readonly daisPercent: number;
  /**
   * Free Brushes, Stage 8 (docs/plans/free-brushes.md): free daises. `percent` per Run tier (the last for any deeper tier) is the chance (in 100) that a dais takes a free
   * shape, `roundPercent` the chance a free dais is a stepped round one (where it fits) rather than an octagon. Absent: none, and no pick is made.
   * `stepPercent` (the remainder of Stage 8), per Run tier: the chance (in 100) that a round dais is a half disc cut flat for a straight step instead of the stepped one.
   * Absent: none, and no pick is made.
   */
  readonly daisFree?: { readonly percent: readonly number[]; readonly roundPercent: number; readonly stepPercent?: readonly number[] };
  /**
   * Free Brushes, Stage 8 (the remainder): per Run tier, the chance (in 100) that a 2 m pit wide enough is round, its corners filled at its rim and one curved step round
   * its wall in place of its two straight ones. Absent: none, and no pick is made.
   */
  readonly pitRound?: readonly number[];
}

/** How many Halls take a shape: the chance (in 100) that a Hall that may take one is picked for one, and the weights of L, T, cross and ring (whole, at least 0, summing to at least 1). */
export interface DelverShapesTuning {
  readonly percent: number;
  /**
   * The weights of the shapes. `octagon` (free Brushes, Stage 11a, docs/plans/free-brushes.md): the rect with its four corners cut, one weight per Run tier (the last for
   * the tiers after it); absent or 0: no octagon. `round` (Stage 11b): the rect with its corners rounded in three sides each, the same way. `cavern` (Stage 11c): the rect
   * with a rock and a nook in each corner, the same way.
   */
  readonly weights: { readonly L: number; readonly T: number; readonly cross: number; readonly ring: number; readonly octagon?: readonly number[]; readonly round?: readonly number[]; readonly cavern?: readonly number[] };
}

/** How many Halls take pillars: the chance (in 100), and the weights of a colonnade and a grid (as `DelverShapesTuning`). */
export interface DelverPillarsTuning {
  readonly percent: number;
  readonly weights: { readonly colonnade: number; readonly grid: number };
  /**
   * Free Brushes, Stage 6 (docs/plans/free-brushes.md): the weights of a square, octagonal and diamond (a square turned 45°) pillar, each one per Run tier
   * (the last for the tiers after it); absent: square only, and no pick is made.
   */
  readonly shapes?: { readonly square: readonly number[]; readonly octagon: readonly number[]; readonly diamond: readonly number[] };
  /**
   * Free Brushes, Stage 6: cover in place of pillars, short Walls at 45° on the grid's spots. `percent` per Run tier is the chance (in 100) a pillared Hall
   * takes it; `highPercent` the chance a piece stands `COVER_HIGH` rather than `COVER_LOW`. Absent: none, and no pick is made.
   */
  readonly cover?: { readonly percent: readonly number[]; readonly highPercent: number };
}

/** A Floor's great halls: how many, and how long (docs/plans/delver.md, Stage 7a). `count` [0, 0] makes a Floor have none. */
export interface DelverGreatTuning {
  /** [min, max] great halls a Floor wants (whole, 0 to 4). */
  readonly count: readonly [number, number];
  /** [min, max] of a great hall's half length along its two cells (whole m; min above `halfSize[1]`). */
  readonly half: readonly [number, number];
  /**
   * docs/plans/delver-big-rooms.md: the chance (0 to 100, one per tier, the last for the tiers after it) that one great hall of a Floor (never the Boss Hall) is vast, over
   * 2 x 2 cells, and [min, max] of its half on each axis. Absent: none, and no pick is made. `both` (0 to 100 a tier): the chance that it has a gallery and a pit at once, in place
   * of the roll of `features`. `posts` (0 to 4 a tier): how many Warbands more than any Fight Hall's one it holds as a Fight Hall, each always there; the Rests and the Treasure
   * then go elsewhere where they can. Each absent: none, and no pick is made.
   */
  readonly vast?: { readonly percent: readonly number[]; readonly half: readonly [number, number]; readonly both?: readonly number[]; readonly posts?: readonly number[] };
  /**
   * docs/plans/delver-big-rooms.md: the chance (0 to 100) that a great hall has a height feature, the chance (`bossPercent`) that a great Boss Hall has one (it then has no throne), and the weights of the kinds; one that does not fit gives way to the
   * next. Absent: a great hall's floor is flat, and no pick is made.
   */
  readonly features?: { readonly percent: number; readonly bossPercent: number; readonly weights: { readonly split: number; readonly pit: number; readonly gallery: number } };
}

/** How a Floor grows levels: Halls at whole levels of `LEVEL_RISE` (2 m), sloped Passages and galleries. `max` 0 and `galleryPercent` 0 make every Floor flat. */
export interface DelverLevelsTuning {
  /** The highest Hall level (whole, 0 to 6; 0: a flat Floor). */
  readonly max: number;
  /** The fewest distinct Hall levels a Floor must have (whole, 1 to `max + 1`; the judge's `levels` rule). */
  readonly min: number;
  /** The chance (in 100) that a tree Passage rises or falls a level. */
  readonly changePercent: number;
  /** The share (in 100) of the Halls with room for a gallery that get one. */
  readonly galleryPercent: number;
}

/** Galleries (docs/plans/delver.md, Stage 7c), each a chance in 100. `wrapPercent` 0 and `stairPercent` 0 mean no gallery wraps and none is picked as a stairwell. */
export interface DelverGalleriesTuning {
  /** The chance that a gallery wraps onto the next wall (an L) when an L fits. */
  readonly wrapPercent: number;
  /** The chance that a wrapped gallery goes on to the wall after (a U) when a U fits. */
  readonly uPercent: number;
  /** The chance that a gallery Hall with a fitting side holding a tree Passage takes its gallery on such a side (a stairwell). */
  readonly stairPercent: number;
  /**
   * Free Brushes, Stage 8 (docs/plans/free-brushes.md): per Run tier (the last for any deeper tier), the chance (in 100) that a gallery's Ramp is a half-turn curved Ramp
   * round a core (where it fits). Absent: none, and no pick is made.
   */
  readonly spiralPercent?: readonly number[];
  /**
   * Free Brushes, Stage 8 (the remainder): per Run tier, the chance (in 100) that a wrapped gallery is a ring: its Decks fill each corner they turn round (where it fits),
   * so their open edge runs round the Hall as one curve. Absent: none, and no pick is made.
   */
  readonly ringPercent?: readonly number[];
}

/** A Troop Rarity (docs/plans/delver-troops.md): how often a Delver Prefab is met, commonest first. Not an item's Rarity (`RARITIES`). */
export const TROOP_RARITIES = ['common', 'uncommon', 'rare'] as const;
export type TroopRarity = (typeof TROOP_RARITIES)[number];

/** A Warband template's row: `count` Soldiers of a Prefab of `rarity` when it names one, each a Variant of `skill` when it names one (absent: any that is not a Boss's). */
export interface WarbandRow {
  readonly skill?: string;
  readonly count: number;
  readonly rarity?: TroopRarity;
}

/**
 * A Warband template (docs/plans/delver.md, Stage 3; its rows by skill since docs/plans/delver-troops.md): the Soldiers a Warband deploys
 * with, in list order (the first its rank and file, which a bigger party adds to), and its HP scale. Each row names a count and, if it likes, a
 * Troop Rarity and an AI difficulty (its skill); each of its Soldiers is a Variant (of that skill) of one of its Floor's Prefabs (`floorPrefabs`, of
 * that rarity), picked from the Run seed.
 */
export interface WarbandTemplate {
  /**
   * Each row's skill (a name from `ai.difficulties`; absent: any), how many Soldiers of it, and the Troop Rarity its Soldiers' Prefabs are of (absent:
   * any of the Floor's Prefabs; see `rarityPrefabs`).
   */
  readonly troops: readonly WarbandRow[];
  /** Multiplies each Soldier's HP (on top of its tier's `tierHp`); positive. */
  readonly hpScale: number;
  /** The Relics its Soldiers' promoted Fighters wear (1 or 2 names, an elite template's), on top of their Variant's own; `[]` for a guard, patrol or Boss guard template. */
  readonly relics: readonly string[];
}

/**
 * A Variant of a Delver Prefab (docs/plans/delver-troops.md): everything about a Soldier that is not drawn.
 */
export interface DelverVariant {
  /** Its name, for people and for a tier's Boss to name it; unique over every Prefab's Variants. */
  readonly name: string;
  /** Its HP, in a Fighter's units, before its tier's and its template's scales (a Boss's is its whole HP). */
  readonly hp: number;
  /** The AI difficulty a promoted Soldier of it plays (a name from `ai.difficulties`): its skill. */
  readonly difficulty: string;
  /**
   * Its Size as `[height, thick]`: its own, else its Prefab's, else the standard body (`[1, 1]`). Every Soldier of it is this size, whatever
   * its HP. Each part from MIN_SIZE to MAX_SIZE, on SIZE_STEP.
   */
  readonly size: readonly [number, number];
  /**
   * The colour (0xRRGGBB) of its team-coloured part, on its impostor and its promoted Fighter alike: its own (a Boss's), else its Prefab's.
   * Absent: its Team's. Render-only.
   */
  readonly tint?: number;
  /** The AI Style it plays (a name from `ai.styles`). */
  readonly style: string;
  /** The Relics (0 to MAX_ENEMY_RELICS names) its promoted Fighter wears; an elite Soldier of it wears its template's set on top. */
  readonly relics: readonly string[];
  /**
   * Its Quirks (names from `ai.quirks`, docs/plans/enemy-behaviours.md, Stage 4): its own list, which replaces its Prefab's, or its Prefab's.
   * Absent when the list is empty, so a Variant without Quirks parses as before.
   */
  readonly quirks?: readonly string[];
  /**
   * The Throwable its promoted Fighter carries (docs/plans/throwables.md, Stage 5; the Throwing Knives, or a name from data/throwables.json): its own,
   * which replaces its Prefab's, or its Prefab's. Absent: it carries none, and cannot Throw.
   */
  readonly throwable?: string;
  /**
   * The Special its Weapon has in place of its kind's (docs/plans/specials.md, "A Weapon's own Special"; a name of data/specials.json): its own,
   * which replaces its Prefab's, or its Prefab's. Absent: its kind's. An unarmed Prefab has none.
   */
  readonly special?: string;
  /** The potion of a Form (docs/plans/forms.md; a `transform` Consumable's name) its promoted Fighter carries, and drinks once. Absent: none. */
  readonly potion?: string;
  /** A promoted Soldier's Mods, as a Relic's multipliers (default `battle.soldier.mods`), with its own or its Prefab's `windUp` in the data among them. */
  readonly mods: RelicEffects;
  /** Its Crowd stats (default the Crowd's own): a blow's damage, its chance and the engage reach. */
  readonly damage: readonly [number, number];
  readonly hitChance: number;
  readonly engageReach: number;
  /** A Boss Variant: only a tier's Boss is of it, and it fills no template row. */
  readonly boss?: true;
  /** A giant (docs/plans/delver-giants.md): taller than a doorway, up to MAX_GIANT. Only a tier's `giants` name it, and it fills no template row. */
  readonly giant?: true;
}

/** A tier's giants (docs/plans/delver-giants.md): how often a Floor of it has one, and which. */
export interface DelverGiants {
  /** The chance (whole percent, 0 to 100) that a Floor of the tier rolls a giant. It stands only where the Floor has a guarded great Hall that fits it. */
  readonly percent: number;
  /** The giant Variants it is one of, as indices: Prefab and Variant there. */
  readonly kinds: readonly { readonly prefab: number; readonly variant: number }[];
  /** Their names, as Tuning Data gives them. */
  readonly troops: readonly string[];
}

/** How giants are spread over a Run (docs/plans/delver-giants.md): none before Floor `first`, and at most one in each `floors` Floors in a row, counted from Floor 1. */
export interface GiantPace {
  readonly first: number;
  readonly floors: number;
}

/** A Delver Prefab (docs/plans/delver-troops.md): one Body and one Weapon, one impostor atlas, and its Variants. */
export interface DelverPrefab {
  readonly name: string;
  /** The Body model (a name from the Body roster, `src/render/bodyModel.ts`). Render-only. */
  readonly body: string;
  /** The Weapon (a name from the Weapon roster). An `unarmed` Prefab names none: its is the roster's first, which only names the Motions it plays. */
  readonly weapon: string;
  /** Its Soldiers have no Weapon: they fight with their fists (Punches, Kicks and what they throw). Absent: armed. */
  readonly unarmed?: true;
  /** The first tier (1 to `tiers`) whose Floors may field it in template rows (absent: 1, every tier). Its Boss Variants are a tier's Boss whatever this says. */
  readonly minTier?: number;
  /** The last tier (`minTier` to `tiers`) whose Floors may field it in template rows (absent: `tiers`, every tier from `minTier` on). Its Boss Variants are a tier's Boss whatever this says. */
  readonly maxTier?: number;
  /**
   * The theme whose Floors it belongs to (docs/plans/delver-troops.md, "Themed Troops"): it is fielded in template rows only on a Floor of that
   * theme, and such a Floor always fields one themed Prefab of each Troop Rarity its theme has. Absent: on a Floor of any theme.
   */
  readonly theme?: ThemeName;
  /** Its Troop Rarity (absent: common): a template row naming a rarity is filled only with Prefabs of it (`rarityPrefabs`). */
  readonly rarity?: TroopRarity;
  readonly variants: readonly DelverVariant[];
}

/** A tier's Boss (docs/plans/delver.md, Stage 4): its Soldier's Variant (a Boss Variant of `delver.troops`) and the guard Warband that stands with it. */
export interface DelverBoss {
  /** The Boss Variant's name. */
  readonly troop: string;
  /** Its Prefab (an index into `delver.troops`) and its Variant there. */
  readonly prefab: number;
  readonly variant: number;
  /** The plain templates the Boss Warband's other Soldiers are picked from (with the Boss at most `battle.squad.size`). */
  readonly guard: readonly WarbandTemplate[];
}

/** One tier's Warband pools: the templates a post's guard and a patrol loop's patrol are picked from, its elites and its Boss. */
export interface DelverTier {
  readonly guard: readonly WarbandTemplate[];
  readonly patrol: readonly WarbandTemplate[];
  /** The elite pool: templates carrying Relics; may be empty or absent (no elites in this tier). */
  readonly elite?: readonly WarbandTemplate[];
  /** This tier's Boss; absent: its last Floor is an ordinary Floor. */
  readonly boss?: DelverBoss;
}

/** The names the Prefabs, a Boss and an elite are checked against (the Weapon roster, `ai.difficulties`, `ai.styles`, `ai.quirks` and the Relics). */
export interface DelverNames {
  readonly weapons: readonly string[];
  readonly difficulties: readonly string[];
  readonly styles: readonly string[];
  /** `ai.quirks`' names (absent: none). */
  readonly quirks?: readonly string[];
  readonly relics: readonly string[];
  /** Every Throwable's name (`throwableNames`; absent: not checked). */
  readonly throwables?: readonly string[];
  /** Every Special's name (absent: not checked). */
  readonly specials?: readonly string[];
  /** Every `transform` Consumable's name (absent: not checked). */
  readonly potions?: readonly string[];
}

/** The Quirk every common Prefab's Variants must have (docs/plans/throwables.md: common Prefabs never throw), where `ai.quirks` has it. */
const NO_THROW = 'NoThrow';

/** The most Players in a party (`MAX_TEAM_SIZE`, `sim/match`); a local copy, since tuning must not import the Simulation. */
const MAX_TEAM_SIZE = 4;

export interface DelverTuning {
  /** The tiers in a Run (whole, >= 1); a Boss ends each (docs/plans/delver.md, Decisions). */
  readonly tiers: number;
  /** The Floors in each tier (whole, >= 1); a Run is `tiers * floorsPerTier` Floors deep. */
  readonly floorsPerTier: number;
  /** The destination fields' cell (m) on a Floor; the Battles keep `crowd.flowCell`. */
  readonly flowCell: number;
  /** How far (m, across the ground) from a fire a Fighter takes its heal and revive, and may change its Inventory (positive). */
  readonly fireRadius: number;
  /** How long (s) the screen stays dark between Floors, after the fade (`dungeon.fadeSeconds`), while the Run's stats show (not negative). */
  readonly descendSeconds: number;
  /** How far (m) a Warband's Soldier sees a party Fighter (positive). */
  readonly sight: number;
  /** The full angle (degrees, more than 0, at most 360) of an unaware Warband's Soldier's view cone round its heading: it sees a party Fighter within `sight` only inside it. */
  readonly sightCone: number;
  /** How near (m) an unaware Warband's Soldier senses a party Fighter all round, outside its view cone (not negative, at most `sight`). */
  readonly sense: number;
  /**
   * How long (s) a party Fighter must stay inside an unaware Warband's Soldier's `sense` disc (outside every view cone) before that Warband spots it
   * (not negative; 0 at once). The disc is checked every Tick, so this is exact to the Tick: a quick sneak attack lands first, lingering is noticed.
   */
  readonly senseSeconds: number;
  /** How near (m, flat, through Walls and across levels) another unaware Warband's anchor must be to hear a Warband that spots the party; it then chases the same Fighter (not negative; 0 none hears). */
  readonly hearing: number;
  /** The Leash: how far (m, by walking) from its home a chasing Warband follows before it returns (positive). */
  readonly leash: number;
  /** The seconds a chasing Warband goes without seeing its quarry before it gives up and returns (positive). */
  readonly forgetSeconds: number;
  /**
   * How near (m, flat, within a level's height) the Stairs zone's centre an aware enemy Fighter (a promoted Soldier of an alerted Warband, or a
   * traitor's) keeps the Stairs from counting (not negative; 0: only a chasing Warband does). Absent: 0.
   */
  readonly stairsClear: number;
  /** A chasing Warband's pace as a multiple of the Crowd's walk speed (positive). */
  readonly chaseSpeed: number;
  /** How near (m, by walking) a chasing Warband's anchor halts to its quarry (positive). */
  readonly closeIn: number;
  /** How near (m) a Warband's anchor must be to its home or waypoint to have arrived (positive). */
  readonly arrive: number;
  /** The share (whole percent, 0 to 100) of a Floor's posts that hold a guard. */
  readonly postFill: number;
  /** Whether a plain guard Warband always holds the Stairs of every Floor that is no Boss Floor, over `postFill` (at `postFill` 0 there is none). Absent: false. */
  readonly stairsGuard?: boolean;
  /** How many of a Floor's filled posts hold an elite Warband (whole, >= 0). */
  readonly elitePosts: number;
  /** The share (whole percent, 0 to 100) of a Floor's patrol loops that hold a patrol. */
  readonly patrolFill: number;
  /** The Soldiers each Warband gains of its first Troop per party Fighter (a Player or an AI ally the Run started with) beyond the first (0 or more; the fraction is a seeded chance). */
  readonly perPlayerSoldiers: number;
  /** `perPlayerSoldiers` on the Lobby's Easy difficulty (0 or more; absent in the file: `perPlayerSoldiers`). Normal plays `perPlayerSoldiers`. */
  readonly easyPerPlayerSoldiers: number;
  /** A Bubble's Attack Slots by the number of Bubbles in use, 1 to MAX_TEAM_SIZE (whole, >= 1); the Floor's `slots` are built from it. */
  readonly attackSlots: readonly number[];
  /** Each tier's multiple of a Troop's HP (positive), one per tier. */
  readonly tierHp: readonly number[];
  /**
   * Each tier's Halls wanted on its Floors (whole, 2 to `floor.cols * floor.rows`), one per tier: what `floor.rooms` is for that tier's Floors
   * (`floorTuningOf`). Absent: every tier's Floors have `floor.rooms`.
   */
  readonly tierRooms?: readonly number[];
  /**
   * Only the Floors whose number divides by this (whole, >= 1) have Rest Halls, `floor.rests` of them; the others have none
   * (`floorTuningOf`). Absent: every Floor has them.
   */
  readonly restEvery?: number;
  /** Each tier's Warband templates, one per tier. */
  readonly warbands: readonly DelverTier[];
  /** Each tier's giants, one per tier. Absent: no Floor has any. */
  readonly giants?: readonly DelverGiants[];
  /** How they are spread. Absent: every Floor may have one, whatever the others have. */
  readonly giantPace?: GiantPace;
  /** The Delver's own Troops (docs/plans/delver-troops.md): Prefabs, each one Body and Weapon with its Variants. The Battles' `battle.troops` are never a Floor's. */
  readonly troops: readonly DelverPrefab[];
  /** How many Prefabs (whole, >= 1) each Floor fields, all different, picked from the Run seed; a Boss Floor's Boss's Prefab comes on top. */
  readonly prefabsPerFloor: number;
  /**
   * How many of a Floor's `prefabsPerFloor` Prefabs are of each Troop Rarity (whole, >= 0; summing to at most `prefabsPerFloor`), so a template
   * row naming a rarity usually finds one (`floorPrefabs`). A rarity its tier fields too few of is made up from the rest, as are the slots
   * the mix leaves. Absent: the Floor's Prefabs are drawn whatever their rarity.
   */
  readonly rarityMix?: Readonly<Record<TroopRarity, number>>;
  /** The traitors' rules (docs/plans/delver.md, Stage 8a): Players on Team 1 who take over Warband Soldiers. */
  readonly traitor: TraitorTuning;
  /** How a guard strolls round its post while it sees no one (`delver.wander`). */
  readonly wander: WanderTuning;
  /** The Doors of a Floor's Passages (docs/plans/doors.md). Absent: none. */
  readonly doors?: DelverDoorTuning;
  readonly floor: DelverFloorTuning;
}

/** Where a Floor's Doors stand and how they open and shut (`delver.doors`; docs/plans/doors.md). */
export interface DelverDoorTuning {
  /** The chance (whole percent, 0 to 100) of a Door on a Passage that can hold one, by the Hall it leads to: the Boss Hall (whatever is at the other end), a Treasure or Prisoner Hall (`prize`), a Rest Hall, any other. */
  readonly percent: { readonly boss: number; readonly prize: number; readonly rest: number; readonly plain: number };
  /** How long (s) a pushed Door takes to open; it stands in the way until then (positive). */
  readonly openSeconds: number;
  /** How long (s) it stays open once nobody keeps it (positive). */
  readonly holdSeconds: number;
  /** A living body this near (m) keeps it open (at least 1). */
  readonly near: number;
  /** An aware enemy Fighter this near (m) keeps it open (at least `near`). */
  readonly fight: number;
}

/** `delver.doors`, checked (absent: undefined, no Doors). */
function parseDoors(v: unknown): DelverDoorTuning | undefined {
  if (v === undefined) return undefined;
  const w = 'delver.doors';
  const t = record(v, w);
  const p = record(t.percent, `${w}.percent`);
  const percent = (key: string): number => {
    const n = finiteNumber(p, key, `${w}.percent`);
    if (!Number.isInteger(n) || n < 0 || n > 100) fail(`${w}.percent.${key}`, 'a whole percent from 0 to 100', n);
    return n;
  };
  const near = finiteNumber(t, 'near', w);
  if (near < 1) fail(`${w}.near`, 'a number >= 1', near);
  const fight = finiteNumber(t, 'fight', w);
  if (fight < near) fail(`${w}.fight`, `at least near (${near})`, fight);
  return { percent: { boss: percent('boss'), prize: percent('prize'), rest: percent('rest'), plain: percent('plain') }, openSeconds: positive(t, 'openSeconds', w), holdSeconds: positive(t, 'holdSeconds', w), near, fight };
}

/** `delver.floor.mirror` (docs/plans/mirror.md), or nothing when Tuning Data has none. */
function parseMirror(v: unknown, names: DelverNames): { mirror?: DelverMirrorTuning } {
  if (v === undefined) return {};
  const w = 'delver.floor.mirror';
  const t = record(v, w);
  const floors = array(t.floors, `${w}.floors`).map((n, k) => {
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 2) fail(`${w}.floors[${k}]`, 'a whole Floor from 2', n);
    return n as number;
  });
  const oneOf = (key: 'difficulty' | 'style', list: readonly string[]): string => {
    const name = t[key];
    if (typeof name !== 'string' || !list.includes(name)) fail(`${w}.${key}`, `one of ${list.join(', ')}`, name);
    return name as string;
  };
  const difficulty = oneOf('difficulty', names.difficulties);
  const style = oneOf('style', names.styles);
  return { mirror: { floors, standSeconds: positive(t, 'standSeconds', w), crackSeconds: positive(t, 'crackSeconds', w), wakeSeconds: nonNegative(t, 'wakeSeconds', w), difficulty, style } };
}

/** How a guard Warband wanders round its post while it guards (`delver.wander`; docs/plans/delver.md, Stage 3). */
export interface WanderTuning {
  /** How far (m) from its post a guard may stroll (>= 0; 0: it stands at its post). */
  readonly radius: number;
  /** The seconds between a guard's picks of where to stand next (positive). */
  readonly seconds: number;
  /** Its stroll's pace as a multiple of the Squad's pace (positive). */
  readonly pace: number;
  /** The share (0 to 1) of its picks that send it back to its post itself. */
  readonly stay: number;
}

/** `delver.wander` when Tuning Data names none. */
const DEFAULT_WANDER: WanderTuning = { radius: 8, seconds: 9, pace: 0.5, stay: 0.3 };

/** `delver.wander`, checked (absent: DEFAULT_WANDER). */
function parseWander(v: unknown): WanderTuning {
  if (v === undefined) return DEFAULT_WANDER;
  const w = 'delver.wander';
  const t = record(v, w);
  const radius = finiteNumber(t, 'radius', w);
  if (radius < 0) fail(`${w}.radius`, 'a number >= 0', radius);
  const seconds = positive(t, 'seconds', w);
  const pace = positive(t, 'pace', w);
  const stay = finiteNumber(t, 'stay', w);
  if (stay < 0 || stay > 1) fail(`${w}.stay`, 'a number from 0 to 1', stay);
  return { radius, seconds, pace, stay };
}

/** How a traitor takes over Warband Soldiers (docs/plans/delver.md, Stage 8a; `delver.traitor`). */
export interface TraitorTuning {
  /** How far (m, by walking) from every party Fighter a Soldier must be for a traitor to take it over (positive). */
  readonly minDistance: number;
  /** The seconds a traitor watches after its first fall (and at the Run's start and each Floor's) before it takes over a Soldier (>= 0). */
  readonly respawnSeconds: number;
  /** The seconds each earlier death adds to that wait (>= 0). */
  readonly respawnStep: number;
  /** The longest wait (seconds, >= respawnSeconds). */
  readonly respawnMax: number;
  /**
   * The seconds before a takeover at which the Soldier it takes is locked in (`TraitorState.target`) and its view flies there (>= 0): until then a
   * watching traitor may choose the enemy type it comes back as (Intent `troop`). Absent in Tuning Data: 4.
   */
  readonly lockSeconds: number;
  /** Per Run tier (the last for any deeper tier): the least Rage a traitor has as it takes over a Soldier; more it had is kept. Non-empty, each >= 0. Absent in Tuning Data: [0]. */
  readonly startRage: readonly number[];
}

/** `delver.traitor` when Tuning Data names none. */
const DEFAULT_TRAITOR: TraitorTuning = { minDistance: 20, respawnSeconds: 8, respawnStep: 4, respawnMax: 30, lockSeconds: 4, startRage: [0] };

/** `delver.traitor`, checked (absent: DEFAULT_TRAITOR). */
function parseTraitor(v: unknown): TraitorTuning {
  if (v === undefined) return DEFAULT_TRAITOR;
  const t = record(v, 'delver.traitor');
  const w = 'delver.traitor';
  const minDistance = positive(t, 'minDistance', w);
  const atLeast0 = (key: string): number => {
    const n = finiteNumber(t, key, w);
    if (n < 0) fail(`${w}.${key}`, 'a number >= 0', n);
    return n;
  };
  const respawnSeconds = atLeast0('respawnSeconds');
  const respawnStep = atLeast0('respawnStep');
  const respawnMax = atLeast0('respawnMax');
  if (respawnMax < respawnSeconds) fail(`${w}.respawnMax`, `at least respawnSeconds (${respawnSeconds})`, respawnMax);
  const lockSeconds = t.lockSeconds === undefined ? DEFAULT_TRAITOR.lockSeconds : atLeast0('lockSeconds');
  const startRage = t.startRage === undefined ? DEFAULT_TRAITOR.startRage : t.startRage;
  if (!Array.isArray(startRage) || startRage.length === 0 || !startRage.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0)) fail(`${w}.startRage`, 'a non-empty list of numbers >= 0', startRage);
  return { minDistance, respawnSeconds, respawnStep, respawnMax, lockSeconds, startRage: [...(startRage as readonly number[])] };
}

/**
 * The smallest Hall half-width: a pedestal 3 m from the centre plus the judge's 1 m margin, which also covers the Stairs' 2 m half
 * zone and a spawn 1.5 m out, each plus that margin. (The Floor generator's constants live in `sim/delver`, which tuning must not import.)
 */
const MIN_HALL_HALF = 4;

/** A level's rise (m): `LEVEL_RISE` of `sim/delver/plan.ts`, copied since tuning must not import the Simulation (a test keeps the two equal). A sloped Passage rises one level over its whole length. */
const LEVEL_RISE = 2;

/** The most great halls `great.count` may name. */
const MAX_GREAT = 4;

/** The highest Hall level `levels.max` may name. */
const MAX_LEVELS = 12;

/** The most Troops a Floor's Crowd may index: every Prefab's Variants, and each non-Boss Variant again for each distinct elite Relic set (`parseDelver` refuses more; the wire reads a Troop index below it). */
export const MAX_FLOOR_TROOPS = 256;

/** The most Prefabs `delver.troops` names. */
export const MAX_PREFABS = 48;

function fail(where: string, what: string, v: unknown): never {
  throw new TuningDataError(`${where} must be ${what}, got ${JSON.stringify(v)}`);
}

function whole(obj: Record<string, unknown>, key: string, where: string, min: number): number {
  const v = finiteNumber(obj, key, where);
  if (!Number.isInteger(v) || v < min) fail(`${where}.${key}`, min === 0 ? 'a whole number >= 0' : `a whole number >= ${min}`, v);
  return v;
}

function range(obj: Record<string, unknown>, key: string, where: string, min: number): readonly [number, number] {
  const path = `${where}.${key}`;
  const a = array(obj[key], path);
  if (a.length !== 2) fail(path, 'a [min, max] pair', obj[key]);
  const lo = a[0];
  const hi = a[1];
  if (typeof lo !== 'number' || !Number.isInteger(lo) || lo < min) fail(`${path}[0]`, `a whole number >= ${min}`, lo);
  if (typeof hi !== 'number' || !Number.isInteger(hi) || hi < lo) fail(`${path}[1]`, `a whole number >= ${path}[0]`, hi);
  return [lo, hi];
}

function percent(obj: Record<string, unknown>, key: string, where: string): number {
  const v = whole(obj, key, where, 0);
  if (v > 100) fail(`${where}.${key}`, 'a whole number 0 to 100', v);
  return v;
}

/** A record of whole weights, at least 0, with exactly `keys` and a sum of at least 1. */
function weights<K extends string>(raw: unknown, where: string, keys: readonly K[]): Record<K, number> {
  const r = record(raw, where);
  for (const k of Object.keys(r)) if (!keys.includes(k as K)) fail(`${where}.${k}`, `absent (the keys are exactly ${keys.join(', ')})`, r[k]);
  const out = {} as Record<K, number>;
  let sum = 0;
  for (const k of keys) {
    out[k] = whole(r, k, where, 0);
    sum += out[k];
  }
  if (sum < 1) fail(where, 'weights summing to at least 1', raw);
  return out;
}

function nonNegative(obj: Record<string, unknown>, key: string, where: string): number {
  const v = finiteNumber(obj, key, where);
  if (v < 0) fail(`${where}.${key}`, 'a number, not negative', v);
  return v;
}

function positive(obj: Record<string, unknown>, key: string, where: string): number {
  const v = finiteNumber(obj, key, where);
  if (v <= 0) fail(`${where}.${key}`, 'a positive number', v);
  return v;
}

/** `min` to MAX_ENEMY_RELICS names, each a Relic that exists. */
function relicList(raw: unknown, where: string, relicNames: readonly string[], min: number): string[] {
  const list = array(raw, where);
  if (list.length < min || list.length > MAX_ENEMY_RELICS) fail(where, `${min} to ${MAX_ENEMY_RELICS} Relics`, raw);
  return list.map((name, k) => {
    if (typeof name !== 'string' || !relicNames.includes(name)) fail(`${where}[${k}]`, `one of the Relics (${relicNames.join(', ')})`, name);
    return name;
  });
}

/** A list of Quirk names (`ai.quirks`), each once. */
function quirkList(raw: unknown, where: string, quirkNames: readonly string[]): string[] {
  // An old name (`QUIRK_ALIASES`) reads as its new one.
  const list = array(raw, where).map((name) => (typeof name === 'string' ? quirkName(name) : name));
  return list.map((name, k) => {
    if (typeof name !== 'string' || !quirkNames.includes(name)) fail(`${where}[${k}]`, `one of the Quirks (${quirkNames.join(', ') || 'none defined'})`, name);
    if (list.indexOf(name) !== k) fail(`${where}[${k}]`, 'a Quirk not already in the list', name);
    return name;
  });
}

interface PoolOptions {
  /** An elite pool: each template names its Relics, and the pool may be empty. */
  readonly elite?: boolean;
  /** Soldiers kept back from `battle.squad.size` (the Boss's one). */
  readonly reserve?: number;
}

function parsePool(raw: unknown, path: string, battle: Pick<BattleTuning, 'squad'>, names: DelverNames, opts: PoolOptions = {}): WarbandTemplate[] {
  const list = array(raw, path);
  if (list.length === 0 && !opts.elite) fail(path, 'a non-empty array', raw);
  const room = battle.squad.size - (opts.reserve ?? 0);
  return list.map((item, i) => {
    const where = `${path}[${i}]`;
    const t = record(item, where);
    const rows = array(t.troops, `${where}.troops`);
    if (rows.length === 0) fail(`${where}.troops`, 'a non-empty array', t.troops);
    let total = 0;
    const troops = rows.map((r, k) => {
      const w = `${where}.troops[${k}]`;
      const row = record(r, w);
      const skill = row.skill;
      if (skill !== undefined && (typeof skill !== 'string' || !names.difficulties.includes(skill))) fail(`${w}.skill`, `one of the AI difficulties (${names.difficulties.join(', ')})`, skill);
      const count = whole(row, 'count', w, 1);
      total += count;
      // A row says who it wants: a mistyped key must not field just anyone.
      for (const k of Object.keys(row)) if (k !== 'skill' && k !== 'count' && k !== 'rarity') fail(`${w}.${k}`, 'absent (a row has a skill, a count and a rarity)', row[k]);
      return { ...(skill === undefined ? {} : { skill: skill as string }), count, ...(row.rarity === undefined ? {} : { rarity: oneOf(row, 'rarity', w, TROOP_RARITIES, 'a Troop Rarity') as TroopRarity }) };
    });
    if (total > room) fail(`${where}.troops`, `1 to ${room} Soldiers in all (battle.squad.size ${battle.squad.size}${opts.reserve ? ` less the Boss's ${opts.reserve}` : ''})`, total);
    let relics: string[] = [];
    if (opts.elite) relics = relicList(t.relics, `${where}.relics`, names.relics, 1);
    // Parsed data names a plain template's Relics `[]`, so an empty list is accepted back; anything else is an elite's.
    else if (t.relics !== undefined && !(Array.isArray(t.relics) && t.relics.length === 0)) fail(`${where}.relics`, 'absent (only an elite template carries Relics)', t.relics);
    return { troops, hpScale: positive(t, 'hpScale', where), relics };
  });
}

function parseBoss(raw: unknown, where: string, battle: Pick<BattleTuning, 'squad'>, names: DelverNames, prefabs: readonly DelverPrefab[]): DelverBoss {
  const b = record(raw, where);
  const name = b.troop;
  let prefab = -1;
  let variant = -1;
  prefabs.forEach((p, i) =>
    p.variants.forEach((v, k) => {
      if (v.boss && v.name === name) [prefab, variant] = [i, k];
    }),
  );
  if (prefab < 0) fail(`${where}.troop`, `the name of a Boss Variant of delver.troops (${prefabs.flatMap((p) => p.variants.filter((v) => v.boss).map((v) => v.name)).join(', ')})`, name);
  return { troop: name as string, prefab, variant, guard: parsePool(b.guard, `${where}.guard`, battle, names, { reserve: 1 }) };
}

/** A colour, "#rrggbb" in the file (a number once parsed). */
function colour(v: unknown, where: string): number {
  if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 0xffffff) return v;
  if (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)) return parseInt(v.slice(1), 16);
  return fail(where, 'a colour "#rrggbb"', v);
}

/** A [min, max] pair of numbers, 0 <= min <= max. */
function pair(raw: unknown, where: string): [number, number] {
  const a = array(raw, where);
  if (a.length !== 2 || a.some((v) => typeof v !== 'number' || !Number.isFinite(v) || v < 0) || (a[0] as number) > (a[1] as number)) fail(where, '[min, max] with 0 <= min <= max', raw);
  return [a[0] as number, a[1] as number];
}

/** A soldier's Mods: Relic multipliers only, each positive. */
function soldierMods(raw: unknown, where: string): RelicEffects {
  const md = record(raw, where);
  for (const k of Object.keys(md)) if (!(RELIC_MULTIPLIERS as readonly string[]).includes(k)) fail(`${where}.${k}`, `absent (a soldier's Mods are only ${RELIC_MULTIPLIERS.join(', ')})`, md[k]);
  return Object.fromEntries(Object.keys(md).map((k) => [k, positive(md, k, where)])) as RelicEffects;
}

/**
 * `mods` with a Prefab's or Variant's `windUp` (`windUp`: how many times as long its Attack Wind-ups last; undefined: `mods` as they are) as the
 * `windUp` Mod, so it multiplies with a Quirk's (Slow, Quick). `own`: the raw Prefab or Variant, whose own Mods may not name one too.
 */
function withWindUp(mods: RelicEffects, windUp: number | undefined, own: Record<string, unknown>, where: string): RelicEffects {
  if (windUp === undefined) return mods;
  if (own.windUp !== undefined && own.mods !== undefined && 'windUp' in record(own.mods, `${where}.mods`)) fail(`${where}.windUp`, 'absent when its mods name a windUp', own.windUp);
  return { ...mods, windUp };
}

/** A chance from 0 to 1. */
function share(obj: Record<string, unknown>, key: string, where: string): number {
  const v = finiteNumber(obj, key, where);
  if (v < 0 || v > 1) fail(`${where}.${key}`, 'a number from 0 to 1', v);
  return v;
}

/** A non-empty string at `obj[key]`. */
function text(obj: Record<string, unknown>, key: string, where: string): string {
  const v = obj[key];
  if (typeof v !== 'string' || v === '') fail(`${where}.${key}`, 'a non-empty string', v);
  return v;
}

/** One of `list` at `obj[key]` (or `fallback` when it is absent). */
function oneOf(obj: Record<string, unknown>, key: string, where: string, list: readonly string[], what: string, fallback?: string): string {
  const v = obj[key] === undefined ? fallback : obj[key];
  if (typeof v !== 'string' || !list.includes(v)) fail(`${where}.${key}`, `${what} (${list.join(', ')})`, v);
  return v;
}

/**
 * `delver.troops`: the Prefabs and their Variants. A Variant's Style, Mods and Crowd stats default to its Prefab's, and those to the
 * Battles' generic soldier's (`battle.crowd`, `battle.soldier.mods`) and the default Style (DEFAULT_STYLE). A `windUp` on either (how many
 * times as long its promoted Fighter's Attack Wind-ups last, on top of its Weapon's Tempo and its Quirks) becomes its `windUp` Mod.
 */
function parsePrefabs(raw: unknown, battle: Pick<BattleTuning, 'crowd' | 'soldier'>, names: DelverNames, tiers: number): DelverPrefab[] {
  const list = array(raw, 'delver.troops');
  if (list.length < 1 || list.length > MAX_PREFABS) fail('delver.troops', `1 to ${MAX_PREFABS} Prefabs`, raw);
  const prefabNames = new Set<string>();
  const variantNames = new Set<string>();
  const looks = new Set<string>();
  return list.map((item, i) => {
    const where = `delver.troops[${i}]`;
    const p = record(item, where);
    const name = text(p, 'name', where);
    if (prefabNames.has(name)) fail(`${where}.name`, 'a name no other Prefab has', name);
    prefabNames.add(name);
    const body = text(p, 'body', where);
    if (p.unarmed !== undefined && p.unarmed !== true) fail(`${where}.unarmed`, 'true, or absent', p.unarmed);
    const unarmed = p.unarmed === true;
    // An unarmed Prefab names no Weapon (or, as parsed data read back, the roster's first).
    if (unarmed && p.weapon !== undefined && p.weapon !== names.weapons[0]) fail(`${where}.weapon`, 'absent (the Prefab is unarmed)', p.weapon);
    const weapon = unarmed ? names.weapons[0]! : oneOf(p, 'weapon', where, names.weapons, 'one of the Weapons');
    const minTier = p.minTier === undefined ? 1 : whole(p, 'minTier', where, 1);
    if (minTier > tiers) fail(`${where}.minTier`, `a tier from 1 to ${tiers}`, minTier);
    const maxTier = p.maxTier === undefined ? tiers : whole(p, 'maxTier', where, 1);
    if (maxTier < minTier || maxTier > tiers) fail(`${where}.maxTier`, `a tier from its minTier (${minTier}) to ${tiers}`, maxTier);
    if (p.theme !== undefined && !(THEMES as readonly unknown[]).includes(p.theme)) fail(`${where}.theme`, `one of ${THEMES.join(', ')}, or absent`, p.theme);
    const theme = p.theme as ThemeName | undefined;
    const rarity = oneOf(p, 'rarity', where, TROOP_RARITIES, 'a Troop Rarity', 'common') as TroopRarity;
    // A Prefab is its look: two with the same Body and Weapon would be one atlas, so they are one Prefab with more Variants.
    const look = `${body}\n${unarmed ? 'no Weapon' : weapon}`;
    if (looks.has(look)) fail(where, `a Body and Weapon no other Prefab has (${body} with ${unarmed ? 'no Weapon' : weapon})`, { body, weapon });
    looks.add(look);
    // A Punch has a Wind-up of its own that no Mod stretches (and no Block answers), so an unarmed Prefab names none.
    if (unarmed && p.windUp !== undefined) fail(`${where}.windUp`, 'absent (the Prefab is unarmed)', p.windUp);
    const base = {
      damage: p.damage === undefined ? battle.crowd.damage : pair(p.damage, `${where}.damage`),
      hitChance: p.hitChance === undefined ? battle.crowd.hitChance : share(p, 'hitChance', where),
      engageReach: p.engageReach === undefined ? battle.crowd.engageReach : positive(p, 'engageReach', where),
      mods: withWindUp(p.mods === undefined ? battle.soldier.mods : soldierMods(p.mods, `${where}.mods`), p.windUp === undefined ? undefined : positive(p, 'windUp', where), p, where),
      style: oneOf(p, 'style', where, names.styles, 'one of the AI Styles', DEFAULT_STYLE),
      quirks: p.quirks === undefined ? [] : quirkList(p.quirks, `${where}.quirks`, names.quirks ?? []),
      throwable: throwableOf(p, where, names.throwables, undefined),
      special: specialName(p, where, names.specials, unarmed),
      size: p.size === undefined ? STANDARD_PAIR : sizeOf(p.size, `${where}.size`),
      tint: p.tint === undefined ? undefined : colour(p.tint, `${where}.tint`),
    };
    const variantList = array(p.variants, `${where}.variants`);
    if (variantList.length === 0) fail(`${where}.variants`, 'a non-empty array', p.variants);
    const variants = variantList.map((rawVariant, k): DelverVariant => {
      const w = `${where}.variants[${k}]`;
      const v = record(rawVariant, w);
      const difficulty = oneOf(v, 'difficulty', w, names.difficulties, 'one of the AI difficulties');
      if (v.boss !== undefined && v.boss !== true && v.boss !== false) fail(`${w}.boss`, 'true, or absent', v.boss);
      const boss = v.boss === true;
      if (v.giant !== undefined && v.giant !== true) fail(`${w}.giant`, 'true, or absent', v.giant);
      const giant = v.giant === true;
      if (giant && boss) fail(`${w}.giant`, 'absent on a Boss Variant', v.giant);
      if ((boss || giant) && v.name === undefined) fail(`${w}.name`, 'a name (a tier names its Boss Variant and its giants)', v.name);
      const vname = v.name === undefined ? `${name} (${difficulty})` : text(v, 'name', w);
      if (variantNames.has(vname)) fail(`${w}.name`, 'a name no other Variant has', vname);
      variantNames.add(vname);
      const quirks = v.quirks === undefined ? base.quirks : quirkList(v.quirks, `${w}.quirks`, names.quirks ?? []);
      // Common Prefabs never throw: a Variant of one without NoThrow is refused, so a new one cannot throw by mistake. A Boss Variant is no common Soldier, nor is a giant.
      if (rarity === 'common' && !boss && !giant && (names.quirks ?? []).includes(NO_THROW) && !quirks.includes(NO_THROW)) fail(`${w}.quirks`, `the ${NO_THROW} Quirk (a common Prefab's Soldiers never throw)`, quirks);
      const throwable = throwableOf(v, w, names.throwables, base.throwable);
      const special = specialName(v, w, names.specials, unarmed) ?? base.special;
      if (unarmed && v.windUp !== undefined) fail(`${w}.windUp`, 'absent (the Prefab is unarmed)', v.windUp);
      const mods = v.mods === undefined ? base.mods : soldierMods(v.mods, `${w}.mods`);
      // Its own `windUp`, else the one its own Mods name, else its Prefab's: Mods of its own do not drop it.
      const windUp = v.windUp !== undefined ? positive(v, 'windUp', w) : (mods.windUp ?? base.mods.windUp);
      const tint = v.tint === undefined ? base.tint : colour(v.tint, `${w}.tint`);
      return {
        name: vname,
        hp: positive(v, 'hp', w),
        difficulty,
        size: giant ? giantSizeOf(v.size, `${w}.size`) : v.size === undefined ? base.size : sizeOf(v.size, `${w}.size`),
        ...(tint === undefined ? {} : { tint }),
        style: oneOf(v, 'style', w, names.styles, 'one of the AI Styles', base.style),
        relics: v.relics === undefined ? [] : relicList(v.relics, `${w}.relics`, names.relics, 0),
        ...(quirks.length > 0 ? { quirks } : {}),
        ...(throwable === undefined ? {} : { throwable }),
        ...(special === undefined ? {} : { special }),
        ...(v.potion === undefined ? {} : { potion: names.potions ? oneOf(v, 'potion', w, names.potions, 'the potion of a Form') : text(v, 'potion', w) }),
        mods: withWindUp(mods, windUp, v, w),
        damage: v.damage === undefined ? base.damage : pair(v.damage, `${w}.damage`),
        hitChance: v.hitChance === undefined ? base.hitChance : share(v, 'hitChance', w),
        engageReach: v.engageReach === undefined ? base.engageReach : positive(v, 'engageReach', w),
        ...(boss ? { boss: true as const } : {}),
        ...(giant ? { giant: true as const } : {}),
      };
    });
    return { name, body, weapon, ...(unarmed ? { unarmed: true as const } : {}), minTier, maxTier, ...(theme ? { theme } : {}), rarity, variants };
  });
}

const STANDARD_PAIR = [STANDARD_SIZE.height, STANDARD_SIZE.thick] as const;

/** A Size as `[height, thick]`: each from MIN_SIZE to MAX_SIZE, on SIZE_STEP. */
function sizeOf(raw: unknown, where: string): [number, number] {
  const a = array(raw, where);
  if (a.length !== 2 || !isSize({ height: a[0], thick: a[1] })) fail(where, `[height, thick], each from ${MIN_SIZE} to ${MAX_SIZE} in steps of ${SIZE_STEP}`, raw);
  return [a[0] as number, a[1] as number];
}

/** A giant's Size as `[height, thick]`, on SIZE_STEP: too tall for a doorway (`isGiant`), and at most MAX_GIANT. */
function giantSizeOf(raw: unknown, where: string): [number, number] {
  const a = array(raw, where);
  const size = { height: a[0], thick: a[1] };
  if (a.length !== 2 || !isBodySize(size) || !isGiant(size)) fail(where, `[height, thick] of a giant: taller than a doorway, at most ${MAX_GIANT}, in steps of ${SIZE_STEP}`, raw);
  return [a[0] as number, a[1] as number];
}

/** `delver.giants`: one entry per tier, each naming giant Variants of `prefabs`. */
function parseGiants(raw: unknown, tiers: number, prefabs: readonly DelverPrefab[]): DelverGiants[] {
  const list = array(raw, 'delver.giants');
  if (list.length !== tiers) fail('delver.giants', `${tiers} entries (one per tier)`, raw);
  const all = prefabs.flatMap((p, prefab) => p.variants.flatMap((v, variant) => (v.giant ? [{ name: v.name, prefab, variant }] : [])));
  return list.map((item, i) => {
    const where = `delver.giants[${i}]`;
    const g = record(item, where);
    const kinds = array(g.troops, `${where}.troops`).map((name, k) => {
      const found = all.find((v) => v.name === name);
      if (!found) fail(`${where}.troops[${k}]`, `the name of a giant Variant of delver.troops (${all.map((v) => v.name).join(', ')})`, name);
      return { prefab: found.prefab, variant: found.variant };
    });
    if (kinds.length === 0) fail(`${where}.troops`, 'a non-empty array', g.troops);
    return { percent: percent(g, 'percent', where), kinds, troops: g.troops as readonly string[] };
  });
}

/** `obj.throwable`, one of `throwables` (a Throwable's name; absent: any name), or `fallback` when it is left out. */
function throwableOf(obj: Record<string, unknown>, where: string, throwables: readonly string[] | undefined, fallback: string | undefined): string | undefined {
  if (obj.throwable === undefined) return fallback;
  if (throwables) return oneOf(obj, 'throwable', where, throwables, 'one of the Throwables');
  const v = obj.throwable;
  if (typeof v !== 'string' || v.length === 0) fail(`${where}.throwable`, "a Throwable's name", v);
  return v;
}

/** `obj.special`, one of `specials` (a Special's name; absent: any name), or undefined when it is left out. Refused on an `unarmed` Prefab: a Special is its Weapon's. */
function specialName(obj: Record<string, unknown>, where: string, specials: readonly string[] | undefined, unarmed: boolean): string | undefined {
  if (obj.special === undefined) return undefined;
  if (unarmed) fail(`${where}.special`, 'absent (the Prefab is unarmed)', obj.special);
  return specials ? oneOf(obj, 'special', where, specials, 'one of the Specials') : text(obj, 'special', where);
}

/** Whether a Variant fills template rows: it is neither a Boss's nor a giant. */
export const ordinaryVariant = (v: Pick<DelverVariant, 'boss' | 'giant'>): boolean => !v.boss && !v.giant;

/** Whether Prefab `p` fills template rows: it has an `ordinaryVariant`. */
export const regularPrefab = (p: DelverPrefab): boolean => p.variants.some(ordinaryVariant);

/**
 * Whether Prefab `p` fills template rows on the Floors of tier `tier`, which are of `theme` (`tierTheme`; undefined: of none): it is a
 * `regularPrefab`, its `minTier` has come, its `maxTier` has not passed, and it belongs to no other theme. Without themes a themed Prefab is like any other.
 */
export const fieldedIn = (p: DelverPrefab, tier: number, theme: ThemeName | undefined): boolean =>
  regularPrefab(p) && (p.minTier ?? 1) <= tier && tier <= (p.maxTier ?? Infinity) && (p.theme === undefined || theme === undefined || p.theme === theme);

/** Prefab `p`'s Troop Rarity (absent: common). */
export const troopRarity = (p: Pick<DelverPrefab, 'rarity'>): TroopRarity => p.rarity ?? 'common';

/**
 * The Prefabs of `prefabs` (indices into `troops`, a Floor's `floorPrefabs`) that fill a template row of `rarity`: every one when the row names
 * none; else those of the rarity nearest it (its own, else the one a step away, the commoner first), so a row is always filled whichever Prefabs
 * a Floor draws. In `prefabs`' order. Pure.
 */
export function rarityPrefabs(troops: readonly Pick<DelverPrefab, 'rarity'>[], prefabs: readonly number[], rarity: TroopRarity | undefined): number[] {
  if (rarity === undefined) return prefabs.slice();
  const want = TROOP_RARITIES.indexOf(rarity);
  const rank = (i: number): number => TROOP_RARITIES.indexOf(troops[i]!.rarity ?? 'common');
  // Distance to the wanted rarity, a commoner one winning a tie (a rare row with no rare Prefab takes uncommon before nothing better).
  const cost = (i: number): number => 2 * Math.abs(rank(i) - want) + (rank(i) > want ? 1 : 0);
  const best = Math.min(...prefabs.map(cost));
  return prefabs.filter((i) => cost(i) === best);
}

/** The distinct Relic sets of every tier's elite templates, in the order first met (tier by tier, template by template), each as its key (`relics.join('\n')`). */
export function eliteRelicSets(delver: Pick<DelverTuning, 'warbands'>): string[] {
  return [...new Set(delver.warbands.flatMap((t) => (t.elite ?? []).map((e) => e.relics.join('\n'))))];
}

/** The number of Troops a Floor's Crowd indexes (`floorTroops`): every Variant, and every `ordinaryVariant` once more for each distinct elite Relic set. */
export function floorTroopCount(delver: Pick<DelverTuning, 'troops' | 'warbands'>): number {
  const all = delver.troops.reduce((n, p) => n + p.variants.length, 0);
  const plain = delver.troops.reduce((n, p) => n + p.variants.filter(ordinaryVariant).length, 0);
  return all + eliteRelicSets(delver).length * plain;
}

/** The Run's shape and the Floors' flow cell: the scalars of `delver` read first. */
function parseRunShape(root: Record<string, unknown>) {
  const flowCell = finiteNumber(root, 'flowCell', 'delver');
  if (flowCell <= 0) fail('delver.flowCell', 'a positive number', flowCell);
  // The Floor generator keeps every Hall Wall on an odd metre so none runs through a 2 m cell centre; that rule is written for a 2 m cell.
  if (flowCell !== 2) fail('delver.flowCell', 'exactly 2 (the Floor generator keeps Walls off a 2 m field cell\'s centres)', flowCell);
  const fireRadius = finiteNumber(root, 'fireRadius', 'delver');
  if (fireRadius <= 0) fail('delver.fireRadius', 'a positive number', fireRadius);
  const descendSeconds = finiteNumber(root, 'descendSeconds', 'delver');
  if (descendSeconds < 0) fail('delver.descendSeconds', 'a number of seconds, not negative', descendSeconds);
  const tiers = whole(root, 'tiers', 'delver', 1);
  const floorsPerTier = whole(root, 'floorsPerTier', 'delver', 1);
  return { flowCell, fireRadius, descendSeconds, tiers, floorsPerTier };
}

/** How Warbands see, hear, chase and give up on the party. */
function parseSenses(root: Record<string, unknown>) {
  const sight = positive(root, 'sight', 'delver');
  const sightCone = positive(root, 'sightCone', 'delver');
  if (sightCone > 360) fail('delver.sightCone', 'at most 360 (degrees)', sightCone);
  const sense = nonNegative(root, 'sense', 'delver');
  if (sense > sight) fail('delver.sense', `at most delver.sight (${sight})`, sense);
  const senseSeconds = root.senseSeconds === undefined ? 0 : nonNegative(root, 'senseSeconds', 'delver');
  const hearing = root.hearing === undefined ? 0 : nonNegative(root, 'hearing', 'delver');
  const leash = positive(root, 'leash', 'delver');
  const forgetSeconds = positive(root, 'forgetSeconds', 'delver');
  const stairsClear = root.stairsClear === undefined ? 0 : nonNegative(root, 'stairsClear', 'delver');
  const chaseSpeed = positive(root, 'chaseSpeed', 'delver');
  const closeIn = positive(root, 'closeIn', 'delver');
  const arrive = positive(root, 'arrive', 'delver');
  return { sight, sightCone, sense, senseSeconds, hearing, leash, forgetSeconds, stairsClear, chaseSpeed, closeIn, arrive };
}

/** How full a Floor's posts and patrols are, the Attack Slots per Bubble count and each tier's Soldier HP. */
function parseFill(root: Record<string, unknown>, tiers: number, battle: Pick<BattleTuning, 'bubble'>) {
  const postFill = percent(root, 'postFill', 'delver');
  const patrolFill = percent(root, 'patrolFill', 'delver');
  const elitePosts = root.elitePosts === undefined ? 1 : whole(root, 'elitePosts', 'delver', 0);
  const perPlayerSoldiers = finiteNumber(root, 'perPlayerSoldiers', 'delver');
  if (perPlayerSoldiers < 0) fail('delver.perPlayerSoldiers', 'a number >= 0', perPlayerSoldiers);
  const easyPerPlayerSoldiers = root.easyPerPlayerSoldiers === undefined ? perPlayerSoldiers : finiteNumber(root, 'easyPerPlayerSoldiers', 'delver');
  if (easyPerPlayerSoldiers < 0) fail('delver.easyPerPlayerSoldiers', 'a number >= 0', easyPerPlayerSoldiers);
  const slotList = array(root.attackSlots, 'delver.attackSlots');
  if (slotList.length !== MAX_TEAM_SIZE) fail('delver.attackSlots', `${MAX_TEAM_SIZE} whole numbers (one per Bubble in use)`, root.attackSlots);
  const attackSlots = slotList.map((e, b) => {
    if (typeof e !== 'number' || !Number.isInteger(e) || e < 1) fail(`delver.attackSlots[${b}]`, 'a whole number >= 1', e);
    // b + 1 Bubbles each hold e Attack Slots, and their b + 1 Players fill Pool slots too.
    if ((b + 1) * e + (b + 1) > battle.bubble.poolSize) fail(`delver.attackSlots[${b}]`, `at most ${Math.floor(battle.bubble.poolSize / (b + 1)) - 1}, so ${b + 1} Bubbles and their Players fit the Pool (${battle.bubble.poolSize})`, e);
    return e;
  });
  const hpList = array(root.tierHp, 'delver.tierHp');
  if (hpList.length !== tiers) fail('delver.tierHp', `${tiers} numbers (one per tier)`, root.tierHp);
  const tierHp = hpList.map((h, i) => {
    if (typeof h !== 'number' || !Number.isFinite(h) || h <= 0) fail(`delver.tierHp[${i}]`, 'a positive number', h);
    return h;
  });
  if (root.stairsGuard !== undefined && typeof root.stairsGuard !== 'boolean') fail('delver.stairsGuard', 'true or false', root.stairsGuard);
  const stairsGuard = root.stairsGuard === true ? { stairsGuard: true } : {};
  return { postFill, patrolFill, ...stairsGuard, elitePosts, perPlayerSoldiers, easyPerPlayerSoldiers, attackSlots, tierHp };
}

/** The Troops (Prefabs), how a Floor draws them, and each tier's Warband templates, checked against each other. */
function parseRoster(root: Record<string, unknown>, tiers: number, battle: Pick<BattleTuning, 'squad' | 'crowd' | 'soldier'>, names: DelverNames) {
  const troops = parsePrefabs(root.troops, battle, names, tiers);
  if (!troops.some(regularPrefab)) fail('delver.troops', "at least one Prefab with a Variant that is not a Boss's", root.troops);
  const prefabsPerFloor = whole(root, 'prefabsPerFloor', 'delver', 1);
  let rarityMix: Record<TroopRarity, number> | undefined;
  if (root.rarityMix !== undefined) {
    const m = record(root.rarityMix, 'delver.rarityMix');
    for (const k of Object.keys(m)) if (!(TROOP_RARITIES as readonly string[]).includes(k)) fail(`delver.rarityMix.${k}`, `absent (the keys are Troop Rarities: ${TROOP_RARITIES.join(', ')})`, m[k]);
    rarityMix = Object.fromEntries(TROOP_RARITIES.map((r) => [r, m[r] === undefined ? 0 : whole(m, r, 'delver.rarityMix', 0)])) as Record<TroopRarity, number>;
    const sum = TROOP_RARITIES.reduce((n, r) => n + rarityMix![r], 0);
    if (sum > prefabsPerFloor) fail('delver.rarityMix', `counts summing to at most prefabsPerFloor (${prefabsPerFloor})`, root.rarityMix);
  }
  const tierList = array(root.warbands, 'delver.warbands');
  if (tierList.length !== tiers) fail('delver.warbands', `${tiers} tiers (one per tier)`, root.warbands);
  const warbands = tierList.map((item, i): DelverTier => {
    const where = `delver.warbands[${i}]`;
    const tier = record(item, where);
    const guard = parsePool(tier.guard, `${where}.guard`, battle, names);
    const patrol = parsePool(tier.patrol, `${where}.patrol`, battle, names);
    const elite = tier.elite === undefined ? [] : parsePool(tier.elite, `${where}.elite`, battle, names, { elite: true });
    return { guard, patrol, elite, ...(tier.boss === undefined ? {} : { boss: parseBoss(tier.boss, `${where}.boss`, battle, names, troops) }) };
  });
  // Every template row must be fillable on any Floor: each Prefab that fills rows has a non-Boss Variant of every skill a row names.
  const skills = [...new Set(warbands.flatMap((t) => [...t.guard, ...t.patrol, ...(t.elite ?? []), ...(t.boss?.guard ?? [])].flatMap((tp) => tp.troops.flatMap((r) => (r.skill === undefined ? [] : [r.skill])))))];
  troops.forEach((p, i) => {
    if (!regularPrefab(p)) return;
    for (const skill of skills)
      if (!p.variants.some((v) => ordinaryVariant(v) && v.difficulty === skill))
        fail(`delver.troops[${i}].variants`, `a non-Boss Variant of every skill a template row names (${skills.join(', ')}); ${p.name} has none of ${skill}`, p.variants.map((v) => v.difficulty));
  });
  const floorTroops = floorTroopCount({ troops, warbands });
  if (floorTroops > MAX_FLOOR_TROOPS) fail('delver.troops', `at most ${MAX_FLOOR_TROOPS} Floor Troops (every Variant, and each that is no Boss nor giant again per distinct elite Relic set), got ${floorTroops}`, floorTroops);
  const giants = root.giants === undefined ? undefined : parseGiants(root.giants, tiers, troops);
  const pace = root.giantPace === undefined ? undefined : record(root.giantPace, 'delver.giantPace');
  const giantPace = pace && { first: whole(pace, 'first', 'delver.giantPace', 1), floors: whole(pace, 'floors', 'delver.giantPace', 1) };
  return { troops, prefabsPerFloor, rarityMix, warbands, giants: { ...(giants ? { giants } : {}), ...(giantPace ? { giantPace } : {}) } };
}

/** Checks that every tier's template rows can be filled on Floors of its theme (`fieldedIn`), once the roster and `delver.floor.themes` are both read. */
function checkFielded(troops: readonly DelverPrefab[], warbands: DelverTuning['warbands'], themes: readonly ThemeName[] | undefined, tiers: number): void {
  const fielded = (tier: number) => troops.filter((p) => fieldedIn(p, tier, tierTheme(themes, tier)));
  // Every tier's template rows need a Prefab to fill them.
  for (let tier = 1; tier <= tiers; tier++)
    if (fielded(tier).length === 0)
      fail('delver.troops', `at least one Prefab with a Variant that is not a Boss's, a minTier of ${tier} or less and a maxTier of ${tier} or more, of the tier's theme or of none (for tier ${tier})`, troops.map((p) => p.name));
  // A row naming a Troop Rarity must be able to meet it: its tier fields at least one Prefab of that rarity (a Floor that draws none falls back, `rarityPrefabs`).
  warbands.forEach((t, i) => {
    const rows = [...t.guard, ...t.patrol, ...(t.elite ?? []), ...(t.boss?.guard ?? [])].flatMap((tp) => tp.troops);
    for (const rarity of new Set(rows.flatMap((r) => (r.rarity ? [r.rarity] : []))))
      if (!fielded(i + 1).some((p) => (p.rarity ?? 'common') === rarity)) fail(`delver.warbands[${i}]`, `rows of rarity ${rarity} only when tier ${i + 1} fields a Prefab of it`, rarity);
  });
}

/** The lattice of Halls (`delver.floor`): its size, the gaps between cells, the Halls' half sizes and the Passages' widths, which must fit the field. */
function parseLattice(f: Record<string, unknown>, w: string, fieldSize: number, flowCell: number) {
  const cols = whole(f, 'cols', w, 2);
  const rows = whole(f, 'rows', w, 2);
  const rooms = whole(f, 'rooms', w, 2);
  if (rooms > cols * rows) fail(`${w}.rooms`, `at most cols * rows (${cols * rows})`, rooms);

  const gapList = array(f.gaps, `${w}.gaps`);
  if (gapList.length === 0) fail(`${w}.gaps`, 'a non-empty array', f.gaps);
  const gaps = gapList.map((g, i) => {
    if (typeof g !== 'number' || !Number.isInteger(g) || g <= 0 || g % 2 !== 0) fail(`${w}.gaps[${i}]`, 'an even positive whole number', g);
    return g;
  });

  const halfSize = range(f, 'halfSize', w, MIN_HALL_HALF);
  const minPassage = whole(f, 'minPassage', w, 1);
  const passage = whole(f, 'passage', w, 1);
  const minGap = Math.min(...gaps);
  const maxGap = Math.max(...gaps);
  if (minGap - minPassage < 2 * halfSize[0]) fail(`${w}.minPassage`, `at most min(gaps) - 2 * halfSize[0] (${minGap - 2 * halfSize[0]})`, minPassage);
  // A Hall's half size may move one metre up to dodge an even-metre Wall (plan.ts), so the gaps must leave room for halfSize[0] + 1.
  if (Math.floor((minGap - minPassage) / 2) < halfSize[0] + 1) fail(`${w}.minPassage`, `at most min(gaps) - 2 * (halfSize[0] + 1) (${minGap - 2 * (halfSize[0] + 1)}), so a Hall can always grow a metre`, minPassage);
  if (passage > 2 * halfSize[0]) fail(`${w}.passage`, `at most 2 * halfSize[0] (${2 * halfSize[0]})`, passage);
  if (passage <= flowCell) fail(`${w}.passage`, `wider than delver.flowCell (${flowCell}), so a field node always lies inside a Passage`, passage);
  for (const [key, n] of [['cols', cols], ['rows', rows]] as const) {
    if (((n - 1) * maxGap) / 2 + halfSize[1] + 2 > fieldSize / 2) fail(`${w}.${key}`, `small enough that the lattice fits the ${fieldSize} m field`, n);
  }
  return { cols, rows, rooms, gaps, halfSize, minPassage, passage, minGap };
}

/** How many Halls each tier's Floors have (`delver.tierRooms`), each 2 to the lattice's cell count; undefined: `floor.rooms` for every tier. */
function parseTierRooms(root: Record<string, unknown>, tiers: number, cells: number): number[] | undefined {
  if (root.tierRooms === undefined) return undefined;
  const list = array(root.tierRooms, 'delver.tierRooms');
  if (list.length !== tiers) fail('delver.tierRooms', `${tiers} whole numbers (one per tier)`, root.tierRooms);
  return list.map((n, i) => {
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 2 || n > cells) fail(`delver.tierRooms[${i}]`, `a whole number 2 to cols * rows (${cells})`, n);
    return n;
  });
}

/** The route through a Floor: the far Stairs, loops, rests, treasures, empty Halls, patrols and how many tries the generator gets. */
function parseRoute(f: Record<string, unknown>, w: string) {
  const farPercent = percent(f, 'farPercent', w);
  const loops = range(f, 'loops', w, 0);
  const rests = range(f, 'rests', w, 1);
  const treasures = whole(f, 'treasures', w, 0);
  const emptyPercent = percent(f, 'emptyPercent', w);
  const cachePercent = f.cachePercent === undefined ? undefined : percent(f, 'cachePercent', w);
  const patrols = whole(f, 'patrols', w, 0);
  const routeHalls = f.routeHalls === undefined ? undefined : range(f, 'routeHalls', w, 2);
  if (f.patrolsInLine !== undefined && typeof f.patrolsInLine !== 'boolean') fail(`${w}.patrolsInLine`, 'true or false', f.patrolsInLine);
  const patrolsInLine = f.patrolsInLine === true;
  const follow = finiteNumber(f, 'follow', w);
  if (follow < 1) fail(`${w}.follow`, 'a number >= 1', follow);
  const maxAttempts = whole(f, 'maxAttempts', w, 1);
  return { farPercent, loops, rests, treasures, emptyPercent, ...(cachePercent === undefined ? {} : { cachePercent }), patrols, ...(routeHalls ? { routeHalls } : {}), ...(patrolsInLine ? { patrolsInLine } : {}), follow, maxAttempts };
}

/** The Floor's levels; a sloped Passage must be long enough to rise one. */
function parseLevels(f: Record<string, unknown>, w: string, minPassage: number): DelverLevelsTuning {
  const lv = record(f.levels, `${w}.levels`);
  const lw = `${w}.levels`;
  const levelMax = whole(lv, 'max', lw, 0);
  if (levelMax > MAX_LEVELS) fail(`${lw}.max`, `a whole number 0 to ${MAX_LEVELS}`, levelMax);
  const levelMin = whole(lv, 'min', lw, 1);
  if (levelMin > levelMax + 1) fail(`${lw}.min`, `a whole number 1 to max + 1 (${levelMax + 1})`, levelMin);
  const changePercent = percent(lv, 'changePercent', lw);
  const galleryPercent = percent(lv, 'galleryPercent', lw);
  // A sloped Passage rises one level over its whole length, so it is never steeper than 1 in 2 (MAX_SLOPE).
  if (levelMax > 0 && minPassage < 2 * LEVEL_RISE) fail(`${w}.minPassage`, `at least 2 * LEVEL_RISE (${2 * LEVEL_RISE}) when levels.max is above 0, so a sloped Passage is never steeper than 1 in 2`, minPassage);
  return { max: levelMax, min: levelMin, changePercent, galleryPercent };
}

/** A list of percents, one per Run tier (`deepPercent`, the lava's and the set pieces' `percent`). */
function tierPercents(obj: Record<string, unknown>, key: string, where: string): number[] {
  const list = array(obj[key], `${where}.${key}`);
  if (list.length === 0) fail(`${where}.${key}`, 'a non-empty array of percents (one per Run tier)', obj[key]);
  return list.map((d, i) => {
    if (typeof d !== 'number' || !Number.isInteger(d) || d < 0 || d > 100) fail(`${where}.${key}[${i}]`, 'a whole number 0 to 100', d);
    return d;
  });
}

/** The Hall shapes: the chance and the weights, and (free Brushes, Stages 11a to 11c) the optional per-tier weights of the octagon, the round Hall and the cavern. */
function parseShapes(sh: Record<string, unknown>, w: string): DelverShapesTuning {
  const { octagon, round, cavern, ...rest } = record(sh.weights, `${w}.weights`);
  const perTier = (raw: unknown, key: string): number[] => {
    const where = `${w}.weights.${key}`;
    const list = array(raw, where).map((d, i) => {
      if (typeof d !== 'number' || !Number.isInteger(d) || d < 0) fail(`${where}[${i}]`, 'a whole number, at least 0', d);
      return d;
    });
    if (list.length === 0) fail(where, 'a non-empty array of weights (one per Run tier)', raw);
    return list;
  };
  return {
    percent: percent(sh, 'percent', w),
    weights: {
      ...weights(rest, `${w}.weights`, ['L', 'T', 'cross', 'ring'] as const),
      ...(octagon === undefined ? {} : { octagon: perTier(octagon, 'octagon') }),
      ...(round === undefined ? {} : { round: perTier(round, 'round') }),
      ...(cavern === undefined ? {} : { cavern: perTier(cavern, 'cavern') }),
    },
  };
}

/** A Hall's pillars: the chance and layout weights, and (free Brushes, Stage 6) the per-tier pillar shapes and cover, each optional. */
function parsePillars(pl: Record<string, unknown>, w: string): DelverPillarsTuning {
  const base = { percent: percent(pl, 'percent', w), weights: weights(pl.weights, `${w}.weights`, ['colonnade', 'grid'] as const) };
  let shapes: DelverPillarsTuning['shapes'];
  if (pl.shapes !== undefined) {
    const sh = record(pl.shapes, `${w}.shapes`);
    const keys = ['square', 'octagon', 'diamond'] as const;
    for (const k of Object.keys(sh)) if (!(keys as readonly string[]).includes(k)) fail(`${w}.shapes.${k}`, `absent (the keys are exactly ${keys.join(', ')})`, sh[k]);
    const per = keys.map((k) =>
      array(sh[k], `${w}.shapes.${k}`).map((d, i) => {
        if (typeof d !== 'number' || !Number.isInteger(d) || d < 0) fail(`${w}.shapes.${k}[${i}]`, 'a whole number, at least 0', d);
        return d;
      }),
    );
    per.forEach((l, i) => {
      if (l.length === 0) fail(`${w}.shapes.${keys[i]}`, 'a non-empty array of weights (one per Run tier)', sh[keys[i]!]);
    });
    const tiers = Math.max(...per.map((l) => l.length));
    for (let t = 0; t < tiers; t++) if (per.reduce((sum, l) => sum + l[Math.min(t, l.length - 1)]!, 0) < 1) fail(`${w}.shapes`, `weights summing to at least 1 on tier ${t + 1}`, pl.shapes);
    shapes = { square: per[0]!, octagon: per[1]!, diamond: per[2]! };
  }
  let cover: DelverPillarsTuning['cover'];
  if (pl.cover !== undefined) {
    const co = record(pl.cover, `${w}.cover`);
    cover = { percent: tierPercents(co, 'percent', `${w}.cover`), highPercent: percent(co, 'highPercent', `${w}.cover`) };
  }
  return { ...base, ...(shapes ? { shapes } : {}), ...(cover ? { cover } : {}) };
}

/** A Hall's splits and pits; both stand a level apart, so they need levels. */
function parseFeatures(f: Record<string, unknown>, w: string, levelMax: number): DelverFeaturesTuning {
  const fe = record(f.features, `${w}.features`);
  const fw = `${w}.features`;
  const deepPercent = tierPercents(fe, 'deepPercent', fw);
  const base = { percent: percent(fe, 'percent', fw), weights: weights(fe.weights, `${fw}.weights`, ['split', 'pit'] as const), threePercent: percent(fe, 'threePercent', fw), deepPercent, daisPercent: percent(fe, 'daisPercent', fw) };
  const df = fe.daisFree === undefined ? undefined : record(fe.daisFree, `${fw}.daisFree`);
  const daisFree = df
    ? { percent: tierPercents(df, 'percent', `${fw}.daisFree`), roundPercent: percent(df, 'roundPercent', `${fw}.daisFree`), ...(df.stepPercent === undefined ? {} : { stepPercent: tierPercents(df, 'stepPercent', `${fw}.daisFree`) }) }
    : undefined;
  const features: DelverFeaturesTuning = { ...base, ...(daisFree ? { daisFree } : {}), ...(fe.pitRound === undefined ? {} : { pitRound: tierPercents(fe, 'pitRound', fw) }) };
  // A split's main tier stands a level over its outer one and a pit's rim a level over its floor.
  if (features.percent > 0 && levelMax < 1) fail(`${fw}.percent`, '0 when levels.max is 0 (a split\'s main tier stands a level over its outer one, and a pit\'s rim a level over its floor)', features.percent);
  return features;
}

/** Lava pits, rivers and troughs. */
function parseLava(f: Record<string, unknown>, w: string): DelverLavaTuning {
  const la = record(f.lava, `${w}.lava`);
  const lw2 = `${w}.lava`;
  const lavaPercent = tierPercents(la, 'percent', lw2);
  const base = { percent: lavaPercent, weights: weights(la.weights, `${lw2}.weights`, ['pit', 'river', 'trough'] as const), twoPercent: percent(la, 'twoPercent', lw2) };
  if (la.free === undefined) return base;
  const fr = record(la.free, `${lw2}.free`);
  return { ...base, free: { percent: tierPercents(fr, 'percent', `${lw2}.free`), roundPercent: percent(fr, 'roundPercent', `${lw2}.free`), diagonalPercent: percent(fr, 'diagonalPercent', `${lw2}.free`) } };
}

/** Set pieces, and the drawn rooms (parsed against the Halls' half sizes and the doorway width) the `room` kind picks from. */
function parseSetPieces(f: Record<string, unknown>, w: string, halfSize: readonly [number, number], passage: number, levelMax: number) {
  const sp = record(f.setPieces, `${w}.setPieces`);
  const sw = `${w}.setPieces`;
  const spPercent = tierPercents(sp, 'percent', sw);
  const rooms = sp.rooms === undefined ? undefined : array(sp.rooms, `${sw}.rooms`).map((n, i) => {
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 0) fail(`${sw}.rooms[${i}]`, 'a whole number, at least 0', n);
    return n;
  });
  if (rooms?.length === 0) fail(`${sw}.rooms`, 'a non-empty array of counts (one per Run tier)', sp.rooms);
  const setPieces = { percent: spPercent, ...(rooms ? { rooms } : {}), weights: weights(sp.weights, `${sw}.weights`, ['cross', 'uphill', 'spiral', 'room'] as const) };
  const drawnRooms = parseRooms(f.drawnRooms === undefined ? [] : array(f.drawnRooms, `${w}.drawnRooms`), halfSize, passage);
  if (setPieces.weights.room > 0 && drawnRooms.length === 0) fail(`${sw}.weights.room`, '0 when there is no room file in data/delver/rooms/ (a drawn room needs one to be picked from)', setPieces.weights.room);
  if (rooms?.some((n) => n > 0) && drawnRooms.length === 0) fail(`${sw}.rooms`, 'all 0 when there is no room file in data/delver/rooms/', sp.rooms);
  // A Spiral's doors stand 0 to 3 levels over its well, an Uphill's high end 1 or 2 over its low end.
  if (spPercent.some((d) => d > 0) && setPieces.weights.spiral > 0 && levelMax < 3) fail(`${sw}.weights.spiral`, '0 when levels.max is under 3 (a Spiral\'s last door stands 3 levels over its well)', setPieces.weights.spiral);
  if (spPercent.some((d) => d > 0) && setPieces.weights.uphill > 0 && levelMax < 1) fail(`${sw}.weights.uphill`, '0 when levels.max is 0 (an Uphill\'s high end stands a level or two over its low end)', setPieces.weights.uphill);
  return { setPieces, drawnRooms };
}

function parseHeights(h: Record<string, unknown>, w: string): DelverHeightsTuning {
  return { ceilingPercent: percent(h, 'ceilingPercent', w), changePercent: percent(h, 'changePercent', w), dropPercent: percent(h, 'dropPercent', w), maxDrop: whole(h, 'maxDrop', w, 1) };
}

function parsePosts(p: Record<string, unknown>, w: string): DelverPostsTuning {
  const g = record(p.weights, `${w}.weights`);
  const at = (k: string) => whole(g, k, `${w}.weights`, 0);
  return { percent: percent(p, 'percent', w), weights: { brink: at('brink'), bank: at('bank'), high: at('high'), hidden: at('hidden') }, ...(p.hold === undefined ? {} : { hold: parseHold(record(p.hold, `${w}.hold`), `${w}.hold`) }) };
}

function parseHold(h: Record<string, unknown>, w: string): DelverHoldTuning {
  const at = (k: string) => positive(h, k, w);
  const hold = { distance: at('distance'), seconds: at('seconds'), leash: at('leash'), leashSeconds: at('leashSeconds'), down: at('down') };
  if (hold.leash < hold.distance) throw new Error(`${w}.leash must be at least its distance (${hold.distance}), got ${hold.leash}`);
  return hold;
}

function parsePairs(p: Record<string, unknown>, w: string): DelverPairsTuning {
  return { galleryLava: tierPercents(p, 'galleryLava', w), galleryPillars: percent(p, 'galleryPillars', w), daisPillars: percent(p, 'daisPillars', w), lavaPillars: percent(p, 'lavaPillars', w), pitPillars: percent(p, 'pitPillars', w) };
}

function parseEdges(e: Record<string, unknown>, w: string): DelverEdgesTuning {
  const dry = whole(e, 'dry', w, 4);
  if (dry > 6) fail(`${w}.dry`, 'a whole number from 4 to 6', e.dry);
  const wide = e.wide;
  if (!Array.isArray(wide) || wide.length === 0 || !wide.every((v, k) => Number.isInteger(v) && v % 2 === 0 && v >= 2 && (k === 0 || v > wide[k - 1])))
    fail(`${w}.wide`, 'a list of even whole metres, ascending, from 2', wide);
  const depth = e.lavaDepth;
  if (typeof depth !== 'number' || !Number.isInteger(depth * 2) || depth < 1.5 || depth > 4) fail(`${w}.lavaDepth`, 'whole half metres from 1.5 to 4', depth);
  return { dry, wide: wide as number[], lavaDepth: depth as number, deepSplit: tierPercents(e, 'deepSplit', w) };
}

/** The skeleton (docs/plans/delver-variety.md, part 3): a side room holds a Treasure Hall's pedestals and the judge's margin, and a wide Passage's edges stay on half metres. */
function parseSkeleton(s: Record<string, unknown>, w: string, halfSize: readonly [number, number], passage: number): DelverSkeletonTuning {
  const g = record(s.growth, `${w}.growth`);
  const growth = { warren: whole(g, 'warren', `${w}.growth`, 0), spine: whole(g, 'spine', `${w}.growth`, 0), hub: whole(g, 'hub', `${w}.growth`, 0) };
  if (growth.warren + growth.spine + growth.hub === 0) fail(`${w}.growth`, 'at least one weight above 0', g);
  const r = record(s.sideRooms, `${w}.sideRooms`);
  const half = r.half;
  if (!Array.isArray(half) || half.length !== 2 || !half.every((v) => Number.isInteger(v)) || half[0] < 5 || half[1] < half[0] || half[1] > halfSize[1])
    fail(`${w}.sideRooms.half`, `[min, max] whole metres, 5 <= min <= max <= halfSize[1] (${halfSize[1]})`, half);
  const widths = s.widths;
  if (!Array.isArray(widths) || widths.length === 0 || !widths.every((v, k) => Number.isInteger(v) && v % 2 === 1 && v > (k === 0 ? passage : widths[k - 1])))
    fail(`${w}.widths`, `a list of odd whole metres, ascending, each over passage (${passage})`, widths);
  return {
    growth,
    suitePercent: percent(s, 'suitePercent', w),
    sideRooms: { percent: percent(r, 'percent', `${w}.sideRooms`), half: half as [number, number] },
    widths: widths as number[],
    archPercent: percent(s, 'archPercent', w),
    widePercent: percent(s, 'widePercent', w),
  };
}

/** Great halls: larger than any Hall, yet small enough to keep `minPassage` from the cells beyond. */
function parseGreat(f: Record<string, unknown>, w: string, lattice: { readonly halfSize: readonly [number, number]; readonly minGap: number; readonly minPassage: number }): DelverGreatTuning {
  const { halfSize, minGap, minPassage } = lattice;
  const gt = record(f.great, `${w}.great`);
  const gw = `${w}.great`;
  const greatCount = range(gt, 'count', gw, 0);
  if (greatCount[1] > MAX_GREAT) fail(`${gw}.count[1]`, `a whole number at most ${MAX_GREAT}`, greatCount[1]);
  // A Boss Floor picks G = count[0] + a pick of count[1] - count[0] + 1: with count[0] 0 it could pick 0 and the Boss Hall would never be a great hall.
  if (greatCount[1] > 0 && greatCount[0] < 1) fail(`${gw}.count[0]`, 'at least 1 when count[1] is above 0, so a Boss Floor always has its great Boss Hall', greatCount[0]);
  const greatHalf = range(gt, 'half', gw, 0);
  if (greatHalf[0] <= halfSize[1]) fail(`${gw}.half[0]`, `above halfSize[1] (${halfSize[1]}), so a great hall is larger than any Hall`, greatHalf[0]);
  // A great hall's long half may move one metre up to dodge an even-metre Wall and must keep `minPassage` from the cells beyond it (plan.ts).
  const greatMax = minGap / 2 + Math.min(Math.floor((minGap - minPassage) / 2), halfSize[1]);
  if (greatHalf[1] + 1 > greatMax) fail(`${gw}.half[1]`, `at most min(gaps) / 2 + min(floor((min(gaps) - minPassage) / 2), halfSize[1]) - 1 (${greatMax - 1}), so a great hall can always take its size and dodge an even-metre Wall`, greatHalf[1]);
  let vast: DelverGreatTuning['vast'];
  if (gt.vast !== undefined) {
    const v = record(gt.vast, `${gw}.vast`);
    const half = range(v, 'half', `${gw}.vast`, 0);
    if (half[0] <= halfSize[1]) fail(`${gw}.vast.half[0]`, `above halfSize[1] (${halfSize[1]}), so a vast hall is larger than any Hall`, half[0]);
    if (half[1] + 1 > greatMax) fail(`${gw}.vast.half[1]`, `at most ${greatMax - 1}, as great.half[1]`, half[1]);
    const posts = v.posts === undefined ? undefined : array(v.posts, `${gw}.vast.posts`).map((n, i) => {
      if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > 4) fail(`${gw}.vast.posts[${i}]`, 'a whole number, 0 to 4', n);
      return n as number;
    });
    if (posts?.length === 0) fail(`${gw}.vast.posts`, 'one for a tier at least, or left out', posts);
    vast = { percent: tierPercents(v, 'percent', `${gw}.vast`), half, ...(v.both !== undefined ? { both: tierPercents(v, 'both', `${gw}.vast`) } : {}), ...(posts ? { posts } : {}) };
  }
  let features: DelverGreatTuning['features'];
  if (gt.features !== undefined) {
    const fw = `${gw}.features`;
    const v = record(gt.features, fw);
    const wt = record(v.weights, `${fw}.weights`);
    const weights = { split: whole(wt, 'split', `${fw}.weights`, 0), pit: whole(wt, 'pit', `${fw}.weights`, 0), gallery: whole(wt, 'gallery', `${fw}.weights`, 0) };
    if (weights.split + weights.pit + weights.gallery === 0) fail(`${fw}.weights`, 'at least one above 0', wt);
    features = { percent: percent(v, 'percent', fw), bossPercent: percent(v, 'bossPercent', fw), weights };
  }
  return { count: greatCount, half: greatHalf, ...(vast ? { vast } : {}), ...(features ? { features } : {}) };
}

/** `floor.themes`: one per tier, each a theme a Floor can be built in, and with rooms of its own when the Tuning counts any. */
function parseThemes(f: Record<string, unknown>, w: string, drawnRooms: readonly DrawnRoom[], rooms: readonly number[] | undefined): { themes?: readonly ThemeName[] } {
  if (f.themes === undefined) return {};
  const at = `${w}.themes`;
  const themes = array(f.themes, at).map((v, i): ThemeName => {
    if (!(THEMES as readonly unknown[]).includes(v) || !FLOOR_THEMES[v as ThemeName]) fail(`${at}[${i}]`, `one of ${Object.keys(FLOOR_THEMES).join(', ')}`, v);
    if (rooms?.some((n) => n > 0) && drawnRooms.length > 0 && !drawnRooms.some((r) => r.theme === v)) fail(`${at}[${i}]`, 'a theme with a drawn room of its own', v);
    return v as ThemeName;
  });
  if (themes.length === 0) fail(at, 'a theme at least, or left out', f.themes);
  return { themes };
}

/**
 * Parse and validate `delver`; `fieldSize` is the Battle's field side (`battle.field.size`), which the lattice must fit, and `battle` the parsed
 * Battle Tuning, for the Troop names, `squad.size` and the Pool the Attack Slots must fit. Its sections are read in order, so the first error
 * reported is the first in that order.
 */
export function parseDelver(raw: unknown, fieldSize: number, battle: Pick<BattleTuning, 'squad' | 'bubble' | 'crowd' | 'soldier'>, names: DelverNames): DelverTuning {
  const root = record(raw, 'delver');
  const run = parseRunShape(root);
  const { tiers, flowCell } = run;
  const senses = parseSenses(root);
  const fill = parseFill(root, tiers, battle);
  const { troops, prefabsPerFloor, rarityMix, warbands, giants } = parseRoster(root, tiers, battle, names);
  const f = record(root.floor, 'delver.floor');
  const w = 'delver.floor';
  const lattice = parseLattice(f, w, fieldSize, flowCell);
  const { cols, rows, rooms, gaps, halfSize, minPassage, passage } = lattice;
  const restEvery = root.restEvery === undefined ? undefined : whole(root, 'restEvery', 'delver', 1);
  const tierRooms = parseTierRooms(root, tiers, cols * rows);
  const route = parseRoute(f, w);
  const levels = parseLevels(f, w, minPassage);
  const ga = record(f.galleries, `${w}.galleries`);
  const galleries: DelverGalleriesTuning = {
    wrapPercent: percent(ga, 'wrapPercent', `${w}.galleries`), uPercent: percent(ga, 'uPercent', `${w}.galleries`), stairPercent: percent(ga, 'stairPercent', `${w}.galleries`),
    ...(ga.spiralPercent === undefined ? {} : { spiralPercent: tierPercents(ga, 'spiralPercent', `${w}.galleries`) }),
    ...(ga.ringPercent === undefined ? {} : { ringPercent: tierPercents(ga, 'ringPercent', `${w}.galleries`) }),
  };
  const features = parseFeatures(f, w, levels.max);
  const lava = parseLava(f, w);
  const { setPieces, drawnRooms } = parseSetPieces(f, w, halfSize, passage, levels.max);
  const prisoners = { percent: tierPercents(record(f.prisoners, `${w}.prisoners`), 'percent', `${w}.prisoners`) };
  const turnPercent = percent(f, 'turnPercent', w);
  const angled = f.angledPercent === undefined ? {} : { angledPercent: tierPercents(f, 'angledPercent', w) };
  const skeleton = f.skeleton === undefined ? {} : { skeleton: parseSkeleton(record(f.skeleton, `${w}.skeleton`), `${w}.skeleton`, halfSize, passage) };
  const great = parseGreat(f, w, lattice);
  const heights = f.heights === undefined ? {} : { heights: parseHeights(record(f.heights, `${w}.heights`), `${w}.heights`) };
  const posts = f.posts === undefined ? {} : { posts: parsePosts(record(f.posts, `${w}.posts`), `${w}.posts`) };
  const pairs = f.pairs === undefined ? {} : { pairs: parsePairs(record(f.pairs, `${w}.pairs`), `${w}.pairs`) };
  const edges = f.edges === undefined ? {} : { edges: parseEdges(record(f.edges, `${w}.edges`), `${w}.edges`) };
  const sh = record(f.shapes, `${w}.shapes`);
  const shapes = parseShapes(sh, `${w}.shapes`);
  const pillars = parsePillars(record(f.pillars, `${w}.pillars`), `${w}.pillars`);
  const themed = parseThemes(f, w, drawnRooms, setPieces.rooms);
  checkFielded(troops, warbands, themed.themes, tiers);

  return {
    ...run,
    ...senses,
    ...fill,
    ...(tierRooms ? { tierRooms } : {}),
    ...(restEvery !== undefined ? { restEvery } : {}),
    warbands,
    ...giants,
    troops,
    prefabsPerFloor,
    ...(rarityMix ? { rarityMix } : {}),
    traitor: parseTraitor(root.traitor),
    wander: parseWander(root.wander),
    ...(root.doors === undefined ? {} : { doors: parseDoors(root.doors)! }),
    floor: { cols, rows, rooms, gaps, halfSize, minPassage, passage, ...route, levels, galleries, features, turnPercent, ...angled, ...skeleton, ...heights, ...pairs, ...edges, ...posts, great, shapes, pillars, lava, setPieces, prisoners, ...parseMirror(f.mirror, names), drawnRooms, ...themed },
  };
}
