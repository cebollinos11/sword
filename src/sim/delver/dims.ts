/**
 * A Delver Floor's dimensions (m) and the odd-metre snaps its plan is cut on (docs/plans/delver.md). A leaf module, with no
 * imports, so the Room parser (tuning/delverRooms.ts) and the Map Editor can read them without loading the planner.
 */
/** A notch's least extent on each axis (m). */
export const NOTCH_MIN = 4;
/** The least distance (m) from a Hall's centre to a notch's inner edge on each axis. */
export const CENTRE_KEEP = 4;
/** A ring's least band (m). */
export const RING_BAND = 6;
/** The least gap (m) from a pillar to a Wall or a solid. */
export const WALL_GAP = 3;
/** The half side (m) of the square round a Hall's centre that no pillar enters. */
export const MARKER_KEEP = 5;
/** A doorway's lane goes this many metres inward and is `DOOR_SIDE` m wider than the doorway on each side. */
export const DOOR_LANE = 6;
export const DOOR_SIDE = 1;
/** A pillar's half side (m); a colonnade's row distance from the centre line and its step along; a grid's step (m); the fewest pillars a Hall keeps. */
export const PILLAR_HALF = 1;
export const COLONNADE_ROW = 6;
export const COLONNADE_STEP = 6;
export const GRID_STEP = 8;
export const PILLARS_MIN = 2;
/** Free Brushes, Stage 6: an octagonal pillar is its 2 x 2 m square with each corner cut this far (m) along both sides (9/16, near a regular octagon's 0.586, on the vertex step). */
export const OCTAGON_CUT = 0.5625;
/**
 * Free Brushes, Stage 6: a cover piece is a Wall at 45° over a square of this half side (m) round its spot, which is a grid spot moved 1 m along z (an even x
 * and an odd z), so its line (x - z or x + z odd) keeps off the fields' dots. It stands `COVER_LOW` (waist high: the camera looks over it) or `COVER_HIGH` over the floor.
 */
export const COVER_HALF = 1.5;
export const COVER_LOW = 1.25;
export const COVER_HIGH = 3;
/**
 * Free Brushes, Stage 7: a free river's bend (m): its lava band is shifted this far across, away from the Hall's centre, along each run between two bridges (so a run is a
 * parallelogram), and a diagonal river's free bridges slant half the band's width (a 4 m bridge then
 * crosses 3.58 m wide, at least `DIAGONAL_PATH`).
 */
export const RIVER_BEND = 2;
/** Free Brushes, Stage 7: the least width (m) of a diagonal bridge or causeway across its run (Stage 0's 3 m: a path off the axes holds a connected row of the fields' dots). */
export const DIAGONAL_PATH = 3;
/**
 * Free Brushes, Stage 11a: an octagonal Hall is its rect with each corner cut by the same odd length (m) along both sides, at least this (so each slanted Wall's line,
 * x + z or x - z on an odd metre, keeps 0.7 m off the fields' dots), and at most `OCTAGON_PART` of its shorter half (a regular octagon's is 0.586).
 */
export const OCTAGON_CUT_MIN = 3;
export const OCTAGON_PART = 0.6;
/** Free Brushes, Stage 11b: a round Hall's corner radius is one of `ROUND_NUDGE`'s from `ROUND_MIN_PART` of its shorter half (less reads as a square) to `ROUND_PART` of it. */
export const ROUND_MIN_PART = 0.4;
export const ROUND_PART = 0.7;
/**
 * Free Brushes, Stage 11c: the least flat (m) a cavern Hall keeps on a side with no doorway; a corner is picked among those whose reach along both walls is at least this part
 * of the largest that fits; and how many walks round its corners are tried before the Hall is left a rect.
 */
export const CAVERN_FLAT = 3;
export const CAVERN_PART = 0.7;
export const CAVERN_TRIES = 8;
/** Free Brushes, Stage 11c: how far (m) whatever stands in a cavern keeps from the seams between its pieces (`offSeams`): over the navmesh's least edge, 0.7 m. */
export const SEAM_KEEP = 1;
/**
 * Free Brushes, Stage 12: an angled Passage runs at 45 degrees, its two walls this far either side of its centre line in x + z or x - z (so 4.24 m wide), the line on an even
 * value: each wall then lies on an odd one, 0.71 m off the fields' dots, as a slanted Wall of a free Hall does.
 */
export const ANGLED_HALF = 3;
/** Free Brushes, Stage 12: a bent Passage's least diagonal, as far (m) along each of its two legs as it cuts the corner short. */
export const ANGLED_MIN = 4;
/** Free Brushes, Stage 12: what a diagonal Passage leaves of a Hall's slanted side each way of its walls, in x +- z (`DOOR_SIDE` along the side is 1.41). */
export const DIAG_SIDE = 1.5;
/** Free Brushes: the most sides a free Hall has (Decisions: 16). */
export const HALL_SIDES = 16;
/** Free Brushes, Stage 11a: how far (m) whatever stands in a Hall with an outline keeps, by its box, from each slanted Wall: a path round it is walked on the diagonal. */
export const OUTLINE_KEEP = DIAGONAL_PATH;
/** The least gap (m) between a turning Passage's piece and any Hall or other Passage it does not join, and between a great hall and a Passage (Walls are drawn 0.6 m thick). */
export const PASSAGE_CLEAR = 1;
/** An S or Z's shortest end leg (m). */
export const MIN_LEG = 2;
/** A level's rise (m): a Hall's floor is a whole number of levels, a Passage rises or falls one at most, a gallery's Deck stands one over its Hall's floor. */
export const LEVEL_RISE = 2;
/** A plain Hall's roof over its floor (m): tall enough that a standard Fighter's full Jump (its feet about 4 m up) never bumps its head. */
export const HALL_STOREY = 6;
/** A gallery Hall's roof over its floor (m): the Deck stands `GALLERY_STOREY - LEVEL_RISE` = `HALL_STOREY` under it, as much headroom as a plain Hall's floor. */
export const GALLERY_STOREY = 8;
/** A Passage's roof over its higher door (m): lower than a Hall's, more than a doorway (`DOOR_HEIGHT`, 3 m). */
export const PASSAGE_STOREY = 4;
/** A gallery's strip: its depth across (m), the Ramp's length and as deep as the strip, and the Hall's floor between the Ramp's foot and the side wall. */
export const GALLERY_DEPTH = 4;
export const GALLERY_RAMP = 4;
export const GALLERY_APPROACH = 2;
/** The clear space (m) a gallery leaves between its strip's inner edge and the Hall's centre. */
export const CENTRE_CLEAR = 4;
/** The shortest Deck (m) a gallery has, and the shortest that holds a guard's post. */
export const DECK_MIN = 4;
export const DECK_POST = 6;
/** The steepest Ramp: 1 in 2 (`LEVEL_RISE / GALLERY_RAMP`; a Passage is at least twice `LEVEL_RISE` long). */
export const MAX_SLOPE = 0.5;
/** The highest ledge (m) a Jump shortcut may be: the real Jump reaches about 4.3 m and lands on a 2 m ledge from 3.8 m (docs/jump-reach.md). */
export const JUMP_SHORTCUT_CAP = 2.5;
/** A split's cuts lie at least this far (m) from the Hall's centre, on odd metres: the main tier keeps the centre and the side walls' doorways. */
export const SPLIT_CUT = 4;
/** An outer tier's least depth (m): its step's 4 and 2 m of approach. */
export const TIER_MIN = 6;
/** A step's width (m) across its run: a split's step is a square of it, a pit's step is as wide and `2 * depth` long. */
export const STEP_WIDTH = 4;
/** A split two levels deep (`edges.deepSplit`): the least depth (m) of its outer tiers, and the least half width (m) of its Hall across them, that hold its stairs round the corner clear of the end wall's doorway. */
export const DEEP_TIER = 8;
export const DEEP_ACROSS = 10.5;
/** A pit's rim (m): its width on every side. */
export const PIT_RIM = 4;
/** The larger half (m) a Hall needs for a pit (the rim's 4, the step's 4 and the centre's 4), and the smaller (the rim's 4 and the centre's 4; it holds a 4 m pit's 8 m step). */
export const PIT_WIDE = 12;
/** How far (m) a pit keeps from its Hall's walls: its rim, and with a gallery over it (docs/plans/delver-big-rooms.md) the gallery's strip too. */
export const pitInset = (gallery: boolean): number => PIT_RIM + (gallery ? GALLERY_DEPTH : 0);
export const PIT_LONG = 8;
/** The pit floor (m) a pit's step leaves before its foot, along the step: a 4 m pit's 8 m step needs a pit 10 m long. */
export const PIT_APPROACH = 2;
/** A dais's height (m) over the Hall's floor: more than a Soldier steps up, so only its step gets one on. */
export const DAIS_RISE = 1;
/** A dais's half length (m) along its wall, from the Hall's centre line on an even metre (edges on odd metres). */
export const DAIS_HALF = 5;
/** A dais's depth (m) from its wall. The throne and the altar stand half of it in. */
export const DAIS_DEPTH = 6;
/** A dais's step's length (m) from the dais's inner edge, and its half width along the wall. */
export const DAIS_STEP = 2;
export const DAIS_STEP_HALF = 3;
/**
 * Free Brushes, Stage 8: an octagonal dais's two inner corners are cut this far (m) along both sides, at 45°: its front keeps 8 m (the 6 m step and 1 m each side, so a step's
 * corner keeps a body's width from the cut), and each cut's line (x + z or x - z on an odd metre) keeps off the fields' 2 m dots.
 */
export const DAIS_CHAMFER = 1;
/**
 * Free Brushes, Stage 8: a round dais's top's radius (m), a half 12-gon centred on its wall's line (wide enough that the altar's pedestals, 3 m along and 3 m in, stand 1 m
 * inside it), and the tread (m) each of the three rings under it adds, each 0.25 m lower: 7.75 m out at the lowest, inside the rect dais's and step's 8 m depth.
 */
export const ROUND_DAIS = 5.5;
export const DAIS_TREAD = 0.75;
/**
 * Free Brushes, Stage 8: a spiral gallery's core's radius (m) (its Ramp's inner side; the Ramp is `DIAGONAL_PATH` wide outside it), its Deck's depth (m: under
 * `GALLERY_DEPTH`, so the half turn in front of it keeps `CENTRE_CLEAR` from the centre of a Hall 12 m deep across a half), and the strip it leaves as floor at the Deck's
 * Ramp end (m: from the core's centre, so that centre is on an odd metre along the wall and off the fields' 2 m dots, which a 4.5 m arc round a dot would graze; the Ramp's
 * foot and 3.5 m of way in beside it).
 */
export const SPIRAL_CORE = 1.5;
export const SPIRAL_DECK = 3;
export const SPIRAL_POCKET = 8;
/**
 * Free Brushes, Stage 8 (the remainder): a round dais with a straight step is a half 16-gon of this radius (m) centred on its wall's line, cut flat at `DAIS_DEPTH`, where
 * its step stands as the rect dais's: its front keeps 8.6 m, the 6 m step and 1.3 m each side (a body's width from each slanted face, as the octagon's 1 m cut keeps).
 */
export const ROUND_STEP_DAIS = 7.5;
/**
 * Free Brushes, Stage 8 (the remainder): a ring gallery's Decks fill each corner they turn to a quarter round of this radius (m), so their open edge runs round the corner:
 * the arc's chords (2.07 m) are long enough for the navmesh's Jump Links up (0.7 m), and its thinnest fill triangle 0.54 m across.
 */
export const RING_ROUND = 4;
/**
 * Free Brushes, Stage 8 (the remainder): a round pit's least half extent (m) on each axis: its curved step's inner side is `PIT_STEP_WIDE` in from its wall, so at 5 the
 * step's inner side is 1.5 m from the centre, every slice's inner edge at least 0.58 m long (a twisted slice's 0.25 m rise under `MAX_SLOPE`), and a centre marker 1 m off it.
 */
export const PIT_ROUND_MIN = 5;
/**
 * Free Brushes, Stage 8 (the remainder): a round pit's curved step's width (m), over `DIAGONAL_PATH`: its outer side is on the pit's wall, whose four points on the rect's
 * sides are on odd metres, so at 3.5 its inner side's are on half metres, off the fields' 2 m dots (at 3 m they land on one wherever the Hall's centre line is even).
 */
export const PIT_STEP_WIDE = 3.5;
/** Free Brushes, Stage 8 (the remainder): a round pit's pier's far face leans this far (m) toward the pier off square to the wall, so the floor's corner there stays over 90° once snapped. */
export const PIER_LEAN = 0.25;
/** Lava lies this far (m) under its Hall's floor, as the Cavern's river lies under its ledges: more than a Soldier steps down (`levels.drop`, 3), so the Crowd never walks in. A Floor with `edges` has its own (`lavaDepth`, `edges.ts`), and there a rule keeps the Crowd out (`levels.offDeadly`); a room file's lava is drawn at this one. */
export const LAVA_DEPTH = 4;
/** No marker, drop spot or revive spot comes nearer lava than this (m): a Knockdown's longest Slide (1.5) and 1 m more. */
export const LAVA_KEEP = 2.5;
/** No lava lies inside the square Hall centre +- this (m): every marker at the centre (at most 3 m off it) then keeps 3 m, more than `LAVA_KEEP`. A Fight or an Empty Hall of a Floor with `edges` has a smaller one (`centreDry`). */
export const LAVA_CENTRE = 6;
/** Lava keeps this far (m) from every held slot's lane (the lane of `DOOR_LANE` and `DOOR_SIDE`), but a river's lanes on its bank wall, which cross a bridge. */
export const LAVA_LANE = 1;
/** A lava rect's least extent (m). */
export const LAVA_MIN = 2;
/** A river's bridge's least width (m): two Fighters abreast, as a Formation files through. */
export const BRIDGE_MIN = 4;
/** The floor (m) between a river and its bank wall: wide enough to walk off any bridge and along the wall. */
export const RIVER_BANK = 4;
/** A pit's band (m) of floor on each side but its centre side (which is `2 * LAVA_CENTRE`: the Hall's centre moves into it). */
export const LAVA_BAND = 8;
/** A lava pit's least extent (m) on each axis. */
export const PIT_MIN = 4;
/** A trough segment's least length (m) along its wall. */
export const TROUGH_MIN = 4;
/** The odd metre at most / at least `v`: every lava edge lies on one (a Hall's walls do), off the fields' 2 m dots. */
export const oddDown = (v: number): number => 2 * Math.floor((v - 1) / 2) + 1;
export const oddUp = (v: number): number => 2 * Math.ceil((v - 1) / 2) + 1;
/** An Uphill's low landing's depth (m): a doorway's lane; and its high landing's (the centre stands in its middle). */
export const UPHILL_FOOT = 6;
export const UPHILL_TOP = 10;
/** A Spiral's ledge's width (m): at least a Formation's file (`BRIDGE_MIN`). */
export const LEDGE_WIDE = 4;
/** The well floor (m) between a Spiral's base wall and its first Ramp's foot. */
export const SPIRAL_FOOT = 4;
/** A Spiral's least half (m) on each axis: its centre then keeps 5 m from the ledge. */
export const SPIRAL_HALF = 9;
/** A Lava Bridge's least half (m) on each axis. */
export const CROSS_HALF = 11;
/**
 * A Lava Bridge's dry island (2026-12-07, the user's call: much more lava than floor): the Hall's centre +- this (m), odd-snapped, so a post or the Boss
 * at the centre keeps `LAVA_KEEP` (2.5) from the lava. A Warband's full column does not fit on it: its Soldiers' places over the lava move in (`formationSpot`).
 */
export const ISLAND_HALF = 3;
/** The island's half (m) in the Hall that holds the Stairs zone or the Entrance's spawns: the zone's `STAIRS_HALF` (or a spawn's `SPAWN_OFFSET`) and `LAVA_KEEP`, odd-snapped. */
export const ISLAND_STAIRS_HALF = 5;
/** A Lava Bridge's arm's width (m): one field dot wide (`delver.flowCell` 2), the narrowest path the Crowd walks; Formations cross it in single file. */
export const ARM_WIDE = 2;
/** The depth (m) of a Lava Bridge's apron, the dry landing inside each held doorway, its door span wide: the doorway +- 0.5 m stays on floor. */
export const APRON_DEEP = 2;
/** The span (m) along its wall of a door landing or a Lava Bridge's arm: the doorway and half a metre each side, on odd metres (4 or 6 m). */
export const doorSpan = (m: number): [number, number] => [oddDown(m - 2), oddUp(m + 2)];
/** The Stairs zone's half side (m). */
export const STAIRS_HALF = 2;
/** The metres between a Treasure Hall's three pedestals. */
export const PEDESTAL_GAP = 3;
/** How far (m) a cache's crate stands off its Hall's centre (where the Hall's post is), when that floor is clear (docs/plans/delver.md, "Dead ends"). */
export const CACHE_GAP = 3;
/** The Entrance spawns' offset from its centre on each axis (m). */
export const SPAWN_OFFSET = 1.5;
/** A Prisoner Hall's cage (docs/plans/prisoner.md): its length (m) along the wall it stands against and its depth out from it, both even so its edges are on odd metres. */
export const CAGE_WIDE = 4;
export const CAGE_DEEP = 2;
/** How far (m) in front of the cage's door a freed prisoner steps out: past the judge's 1 m keep from a Block. */
export const CAGE_EXIT = 1.5;
/**
 * A Mirror Hall (docs/plans/mirror.md): its mirror's frame is a Block of a cage's size. The zone the party stands in before the glass: how far (m) in
 * front of it, how deep and how wide. And the shortest (m) flat end of its Passage that takes the Door that locks it.
 */
export const MIRROR_ZONE_GAP = 1.5;
export const MIRROR_ZONE_DEEP = 3.5;
export const MIRROR_ZONE_WIDE = 6;
export const MIRROR_DOOR_LONG = 2.5;
