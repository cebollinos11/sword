import { describe, expect, it } from 'vitest';
import { mapFileText } from '../../map/compile';
import { loadTuningData } from '../../tuning';
import { hashValue } from '../hash';
import { everyFloorRests, flatFloors, flatHalls, flatRooms, fullFloors, noBigRooms, noLava, noRooms, noSetPieces, noThemes, noVastBoth, plainHalls, rarePits } from './flat.testdata';
import { setPieceOf } from './plan';
import { delverFloor } from './index';

/**
 * Golden Floors: the same (seed, Floor) builds the same map file bytes, passes the judge, and hashes to the pinned value after the pinned
 * number of attempts. The plan is pinned beside the map: it carries the markers, kinds, main path, in-line Halls and patrols the later
 * Stages read, which the compiled map does not. A pin of either that moves means `DELVER_VERSION` + 1 and new pins.
 *
 * `DELVER_VERSION` 12 (issue #157): the compiler stands no Wall up to an Enclosure's roof along a Ramp inside it (a Gallery's), so every
 * map hash below moved and no plan hash or attempt count did. Where a comment says a set of pins equals an earlier Stage's, it did so
 * before that change.
 *
 * `DELVER_VERSION` 13 (issue #163): a Hall's roof is 6 m over its floor (was 4) and a gallery Hall's 8 m (was 6), so a full Jump has room;
 * a Passage's stays 4 m. Every map and plan hash below moved, and no attempt count did: the earlier "byte for byte" claims held before it.
 *
 * `DELVER_VERSION` 14 (Stage 7d, lava): the bundled Tuning ships lava on (`delver.floor.lava.percent` [20, 55, 70]) and the judge gained its `lava` and `lavaWalk` rules. A Floor with a lava Hall has a new
 * plan and map; a Floor with none keeps today's bytes (the pick is the only change to a plan, the Brushes the only change to a map), so only the Floors below that hold lava (`HOLDS`) have new
 * `PINS` and `TIER_PINS`, and no attempt count moved. `NO_LAVA_PINS` and `NO_LAVA_TIER_PINS` are the old pins on `noLava`, unchanged.
 *
 * `DELVER_VERSION` 15 (Stage 7f, set pieces): the bundled Tuning ships set pieces on (`delver.floor.setPieces.percent` [60, 60, 50]) and the judge gained its `setPieces` and
 * `setPieceWalk` rules. A Hall rolled for a set piece takes no other feature even when the set piece then does not fit, so every Floor below has new `PINS` and `TIER_PINS`, whether
 * or not it holds a set piece (`HOLDS`). Seed 7's tier-1 Floor 1 now takes 2 attempts (its first lays every Hall on one level: the `levels` rule). `NO_SET_PIECE_PINS` and
 * `NO_SET_PIECE_TIER_PINS` are 7d's pins on `noSetPieces`, unchanged, and `noLava` (which turns set pieces off too) keeps 7c's.
 *
 * `DELVER_VERSION` 16 (Stage 7g, drawn rooms): every pin runs on `noRooms(shipped)` (no drawn room is picked), so its hash is 7f's, unchanged, and committing a room file
 * moves no pin. The rooms' own pins use the fixture room (`rooms.testdata.ts`).
 *
 * `DELVER_VERSION` 17 (2026-11-26, the user's call): no Ramp has rails (a gallery's, a feature's step, a Passage's sloped leg, a drawn room's), so a Ramp's long sides are
 * open. `DelverStep.rails` is gone. Every map hash of a Floor with a Ramp moved (re-pinned on purpose), and a plan hash moved wherever the plan holds a feature step; no attempt
 * count moved and every Floor still passes the judge. Where a comment above says a set of pins equals an earlier Stage's, it did so before this change.
 *
 * Ramps drawn as stairs (2026-11-27): a compiled Ramp's Walk Surface carries `stairs` (its step rise), so every map hash of a Floor with a Ramp moved again
 * (re-pinned on purpose); no plan hash or attempt count moved.
 *
 * `DELVER_VERSION` 21 (docs/plans/prisoner.md, Stage 5): the bundled Tuning ships Prisoner Halls on (`delver.floor.prisoners.percent` [80, 40, 33]). A Floor not rolled
 * for one makes no pick and keeps its bytes; of the Floors below only seed 7's Floor 4 is rolled, and it holds one (new `TIER_PINS`). Floors 1, 3, 6 and 9 never
 * are. `noSetPieces` and `noLava` strip it (`noPrisoners`), so their pins hold.
 *
 * `DELVER_VERSION` 22 (2026-12-07, the user's call: much more lava than floor): a Lava Bridge's floor is a small island (`ISLAND_HALF`), an apron inside each doorway and
 * 2 m arms (`ARM_WIDE`). Only the Floors below that hold a Lava Bridge have new `PINS` and `TIER_PINS`; no attempt count moved and every Floor still passes the judge.
 * `noSetPieces` and `noLava` hold no Lava Bridge, so their pins hold.
 *
 * `DELVER_VERSION` 25 (2026-12-08, the user's call: the rare drawn rooms more often): a Hall rolled for a drawn room picks among those that fit by each room's
 * `weight` (1 when absent) instead of evenly. With every weight 1 the pick is the one from before; the Floors below hold no weighted pick, so their pins hold.
 *
 * `DELVER_VERSION` 26 (2026-12-08, the user's call: more drawn rooms kept, and more height): `levels.max` is 10 (was 4), and a drawn room that cannot keep its
 * levels at step 3c tries its other frames before it is dropped (`reframeRoom`). The first Hall's level is picked from the wider range, so every Floor with
 * levels moved: every table below but `FLAT_PINS` and `OLD_FLOOR_9` (no levels) is re-pinned, and the older Stages' byte-identity noted on a table (7a, 7b, 7d,
 * Stage 6) now holds only under their `levels.max` 4. Every re-pinned Floor passes the judge.
 *
 * `DELVER_VERSION` 32 (2026-12-17, the user's call: docs/plans/delver.md, "Dead ends"): no dead end but the Entrance is left with nothing. A leaf that would be Empty is a
 * Fight guarding a cache (or, in line with the Entrance, Empty with a cache alone), a leaf Fight holds a cache by `cachePercent`, and the Empty share moves onto the Halls
 * that are no dead end. The plan's kinds and `markers.caches` moved, so plan hashes moved wherever a Floor has a dead end; no map hash or attempt count moved (a cache's
 * crate is a render-only prop of the source's `look`, which the map file's hash does not read).
 *
 * `DELVER_VERSION` 45 (`docs/plans/room-art.md`): eight themed rooms, and a drawn room may name its own `material`. Every pin runs without drawn rooms, so none moved.
 *
 * `DELVER_VERSION` 46 (`docs/plans/castle-dungeon.md`): a Floor has a theme. Every table below runs without one (`noThemes`), so none moved; `SHIPPED_PINS` are Floors as shipped.
 *
 * `DELVER_VERSION` 47 (`docs/plans/palace-dungeon.md`): Floors 4 to 6 are a palace. Tiers 1 and 3 did not move: seeds 1 and 123456789 of `SHIPPED_PINS` keep their pins.
 *
 * `DELVER_VERSION` 48 (`docs/plans/frozen-keep-dungeon.md`): Floors 7 to 9 are a frozen keep. Tiers 1 and 2 did not move: seeds 1 and 7 of `SHIPPED_PINS` keep their pins.
 *
 * `DELVER_VERSION` 53 (our own math functions, `detMath.ts`): some corners moved by their last bit. Of every pin below only the map hash of seed 123456789's Floor 9
 * without the big rooms moved: four pillar walls by a last bit, and so the same floor round them cut into other polygons. No plan hash or attempt count did.
 */
// The pins were taken with 1 or 2 Rest Halls on every Floor.
const tuning = everyFloorRests(noRooms(noThemes(rarePits(loadTuningData()))));

/**
 * `flatHalls(tuning)` (the 7c knobs off) on the same seeds and Floors: 7b's default pins exactly (the map hashes, the plan hashes and the attempts: a Floor with every 7c knob off is byte
 * for byte what 7b dealt, shaped Halls and pillars and all). The byte-identity proof of Stage 7c.
 */
const FLAT_HALLS_PINS: readonly { seed: number; floor: number; hash: string; plan: string; attempts: number }[] = [
  { seed: 1, floor: 1, hash: 'ec35652f', plan: '2b3875eb', attempts: 1 },
  { seed: 1, floor: 3, hash: 'ede0de5b', plan: '20e5618a', attempts: 1 },
  { seed: 1, floor: 9, hash: '3ddc2fc3', plan: '7361e4f2', attempts: 1 },
  { seed: 7, floor: 1, hash: '050ac45b', plan: 'd2c83eb9', attempts: 1 },
  { seed: 7, floor: 3, hash: 'ce509962', plan: '7d320cf3', attempts: 1 },
  { seed: 7, floor: 9, hash: 'f19745d2', plan: 'bd807db7', attempts: 1 },
  { seed: 123456789, floor: 1, hash: '342de76c', plan: '692ef055', attempts: 1 },
  { seed: 123456789, floor: 3, hash: 'b05a68b7', plan: '8f3e7d59', attempts: 1 },
  { seed: 123456789, floor: 9, hash: '71d908f7', plan: '92802168', attempts: 1 },
  { seed: 4294967295, floor: 1, hash: '3a99485d', plan: 'f3097c0d', attempts: 1 },
  { seed: 4294967295, floor: 3, hash: '249bff56', plan: '95784777', attempts: 1 },
  { seed: 4294967295, floor: 9, hash: 'e8542e26', plan: 'c7024c0c', attempts: 1 },
];


/**
 * `fullFloors(tuning)` (every Floor 20 Halls, issue #135's `tierRooms` off): Stage 7c's default pins exactly (`DELVER_VERSION` 8), so a full-length
 * Floor is byte for byte what it was. Floor 9 is the default Tuning's own (its tier is full length); the shorter tiers are pinned in `TIER_PINS`.
 */
const PINS: readonly { seed: number; floor: number; hash: string; plan: string; attempts: number }[] = [
  { seed: 1, floor: 1, hash: '46a3c83c', plan: 'a8e2d668', attempts: 1 },
  { seed: 1, floor: 3, hash: '9f557218', plan: '0d7ea7d6', attempts: 1 },
  { seed: 1, floor: 9, hash: 'a1524949', plan: '592ae646', attempts: 1 },
  { seed: 7, floor: 1, hash: '87c4e34a', plan: 'c3d6eecd', attempts: 1 },
  { seed: 7, floor: 3, hash: 'c6670e6a', plan: '3a6fdfc2', attempts: 1 },
  { seed: 7, floor: 9, hash: 'ee80502d', plan: '7f7eb93d', attempts: 1 },
  { seed: 123456789, floor: 1, hash: 'e1e158ff', plan: 'c0e953f5', attempts: 1 },
  { seed: 123456789, floor: 3, hash: '688e5ec7', plan: '3a44f305', attempts: 1 },
  { seed: 123456789, floor: 9, hash: 'dcfef44b', plan: '780723a3', attempts: 1 },
  { seed: 4294967295, floor: 1, hash: '1089a062', plan: 'b5593b53', attempts: 1 },
  { seed: 4294967295, floor: 3, hash: '73a8933e', plan: '28bdafa9', attempts: 1 },
  { seed: 4294967295, floor: 9, hash: '985103a1', plan: 'e161448f', attempts: 1 },
];

/** The default Tuning's shorter Floors (issue #135, `DELVER_VERSION` 9): tier 1's 7 Halls (Floors 1 and 3) and tier 2's 10 (Floors 4 and 6). */
const TIER_PINS: readonly { seed: number; floor: number; hash: string; plan: string; attempts: number }[] = [
  { seed: 1, floor: 1, hash: 'd9f56ee9', plan: 'c8c1baeb', attempts: 1 },
  { seed: 1, floor: 3, hash: '9b351c21', plan: 'c7817e1f', attempts: 1 },
  { seed: 1, floor: 4, hash: '54452a01', plan: '94dd9451', attempts: 1 },
  { seed: 1, floor: 6, hash: '8fc85c80', plan: 'f4b84d0c', attempts: 1 },
  { seed: 7, floor: 1, hash: 'e082f6c6', plan: '30a9e81b', attempts: 2 },
  { seed: 7, floor: 3, hash: '7a418f66', plan: '52cfc1b5', attempts: 1 },
  { seed: 7, floor: 4, hash: '18941e0c', plan: '0be2e7cb', attempts: 1 },
  { seed: 7, floor: 6, hash: '24281685', plan: '395143b8', attempts: 1 },
  { seed: 123456789, floor: 1, hash: 'ff367bfc', plan: 'fa2c7690', attempts: 1 },
  { seed: 123456789, floor: 3, hash: 'cc2ef53f', plan: 'e150dfa0', attempts: 1 },
  { seed: 123456789, floor: 4, hash: '6bbce007', plan: 'f654726a', attempts: 1 },
  { seed: 123456789, floor: 6, hash: 'ec0fbfd9', plan: 'a11ec13a', attempts: 1 },
  { seed: 4294967295, floor: 1, hash: '3d26d896', plan: '244aed2e', attempts: 1 },
  { seed: 4294967295, floor: 3, hash: 'f3a4d5ff', plan: '38b1433a', attempts: 1 },
  { seed: 4294967295, floor: 4, hash: 'e6ff2078', plan: 'd97c0a94', attempts: 1 },
  { seed: 4294967295, floor: 6, hash: '33902a88', plan: '917f0ad1', attempts: 1 },
];

/**
 * `noSetPieces(fullFloors(tuning))` (Stage 7f's set pieces off) on the same seeds and Floors as `PINS`: its map hashes, plan hashes and attempts are Stage 7d's `PINS` exactly, so a
 * Floor with no set piece is byte for byte what 7d dealt (no new plan field, no Brush). The byte-identity proof of Stage 7f.
 */
const NO_SET_PIECE_PINS: readonly { seed: number; floor: number; hash: string; plan: string; attempts: number }[] = [
  { seed: 1, floor: 1, hash: '5523122e', plan: 'f957c3dd', attempts: 1 },
  { seed: 1, floor: 3, hash: 'c765efd6', plan: 'e49ba78e', attempts: 1 },
  { seed: 1, floor: 9, hash: 'af668e6a', plan: '160d9801', attempts: 1 },
  { seed: 7, floor: 1, hash: 'e7c22c57', plan: 'c2139769', attempts: 1 },
  { seed: 7, floor: 3, hash: '6c7aa830', plan: '1f1c02ea', attempts: 1 },
  { seed: 7, floor: 9, hash: '5ff8818a', plan: '13d5515a', attempts: 1 },
  { seed: 123456789, floor: 1, hash: '62b735db', plan: 'be1ee6f4', attempts: 1 },
  { seed: 123456789, floor: 3, hash: '4449c5db', plan: '66d65386', attempts: 1 },
  { seed: 123456789, floor: 9, hash: '89aa4e25', plan: '26c50261', attempts: 1 },
  { seed: 4294967295, floor: 1, hash: 'a0b9699a', plan: '7a33ee9f', attempts: 1 },
  { seed: 4294967295, floor: 3, hash: '291e8cda', plan: 'cd65650f', attempts: 1 },
  { seed: 4294967295, floor: 9, hash: 'a6c08682', plan: 'd3676b04', attempts: 1 },
];

/** `noSetPieces(tuning)` (the default Tuning's tiers) on `TIER_PINS`' seeds and Floors: Stage 7d's `TIER_PINS` exactly. */
const NO_SET_PIECE_TIER_PINS: readonly { seed: number; floor: number; hash: string; plan: string; attempts: number }[] = [
  { seed: 1, floor: 1, hash: '67cce765', plan: 'f6835eca', attempts: 1 },
  { seed: 1, floor: 3, hash: 'c0b0fd37', plan: '96fe7d44', attempts: 1 },
  { seed: 1, floor: 4, hash: '10146aa8', plan: '0dadb187', attempts: 1 },
  { seed: 1, floor: 6, hash: '8de4c7f4', plan: '84138e18', attempts: 1 },
  { seed: 7, floor: 1, hash: '76c9de44', plan: '20e7a7ee', attempts: 1 },
  { seed: 7, floor: 3, hash: '211917ff', plan: '800f9c85', attempts: 1 },
  { seed: 7, floor: 4, hash: '6f1fce17', plan: '73103bab', attempts: 1 },
  { seed: 7, floor: 6, hash: 'c12acf15', plan: 'c11e6b4e', attempts: 1 },
  { seed: 123456789, floor: 1, hash: 'cab6b57e', plan: 'ca139e9d', attempts: 1 },
  { seed: 123456789, floor: 3, hash: 'e7478d0f', plan: '7eb816d5', attempts: 1 },
  { seed: 123456789, floor: 4, hash: 'a4969654', plan: 'dc316add', attempts: 1 },
  { seed: 123456789, floor: 6, hash: '4a5d634a', plan: '1cc44645', attempts: 1 },
  { seed: 4294967295, floor: 1, hash: '2d6023ec', plan: 'ab1422ee', attempts: 1 },
  { seed: 4294967295, floor: 3, hash: '5d51b547', plan: '98b4b033', attempts: 1 },
  { seed: 4294967295, floor: 4, hash: 'cddd3a54', plan: 'eca55745', attempts: 1 },
  { seed: 4294967295, floor: 6, hash: 'fa13234a', plan: '10b3ac27', attempts: 1 },
];

/**
 * `noLava(fullFloors(tuning))` (Stage 7d's lava off) on the same seeds and Floors as `PINS`: its map hashes, plan hashes and attempts are `PINS`' exactly, so a Floor with every
 * 7d knob off is byte for byte what 7c dealt (no `lava` field, no Brush). The byte-identity proof of Stage 7d, Task 1.
 */
const NO_LAVA_PINS: readonly { seed: number; floor: number; hash: string; plan: string; attempts: number }[] = [
  { seed: 1, floor: 1, hash: 'a633532b', plan: 'de024d74', attempts: 1 },
  { seed: 1, floor: 3, hash: 'bb4dab18', plan: '5b1e12a3', attempts: 1 },
  { seed: 1, floor: 9, hash: 'be1a1250', plan: '1487eaf8', attempts: 1 },
  { seed: 7, floor: 1, hash: 'e7c22c57', plan: 'c2139769', attempts: 1 },
  { seed: 7, floor: 3, hash: '6c7aa830', plan: '1f1c02ea', attempts: 1 },
  { seed: 7, floor: 9, hash: 'c936f5e6', plan: 'd7e2841d', attempts: 1 },
  { seed: 123456789, floor: 1, hash: '62b735db', plan: 'be1ee6f4', attempts: 1 },
  { seed: 123456789, floor: 3, hash: '4449c5db', plan: '66d65386', attempts: 1 },
  { seed: 123456789, floor: 9, hash: '50c65b08', plan: '895d338c', attempts: 1 },
  { seed: 4294967295, floor: 1, hash: 'a0b9699a', plan: '7a33ee9f', attempts: 1 },
  { seed: 4294967295, floor: 3, hash: '6f540198', plan: '7c0873a9', attempts: 1 },
  { seed: 4294967295, floor: 9, hash: 'a6c08682', plan: 'd3676b04', attempts: 1 },
];

/** `noLava(tuning)` (the default Tuning's tiers) on `TIER_PINS`' seeds and Floors: `TIER_PINS`' values exactly. */
const NO_LAVA_TIER_PINS: readonly { seed: number; floor: number; hash: string; plan: string; attempts: number }[] = [
  { seed: 1, floor: 1, hash: '67cce765', plan: 'f6835eca', attempts: 1 },
  { seed: 1, floor: 3, hash: '9ad4f30b', plan: '346bc7c5', attempts: 1 },
  { seed: 1, floor: 4, hash: 'c1346fbb', plan: 'a4eb81aa', attempts: 1 },
  { seed: 1, floor: 6, hash: '16eb839c', plan: 'd30990ca', attempts: 1 },
  { seed: 7, floor: 1, hash: '76c9de44', plan: '20e7a7ee', attempts: 1 },
  { seed: 7, floor: 3, hash: '211917ff', plan: '800f9c85', attempts: 1 },
  { seed: 7, floor: 4, hash: '6f1fce17', plan: '73103bab', attempts: 1 },
  { seed: 7, floor: 6, hash: 'c12acf15', plan: 'c11e6b4e', attempts: 1 },
  { seed: 123456789, floor: 1, hash: 'cab6b57e', plan: 'ca139e9d', attempts: 1 },
  { seed: 123456789, floor: 3, hash: 'e7478d0f', plan: '7eb816d5', attempts: 1 },
  { seed: 123456789, floor: 4, hash: 'ae2bae37', plan: '2c808ad0', attempts: 1 },
  { seed: 123456789, floor: 6, hash: '864108d8', plan: 'c76136f1', attempts: 1 },
  { seed: 4294967295, floor: 1, hash: '7f6573db', plan: '870576c8', attempts: 1 },
  { seed: 4294967295, floor: 3, hash: '5d51b547', plan: '98b4b033', attempts: 1 },
  { seed: 4294967295, floor: 4, hash: '3dc2bda4', plan: 'b64d5dd3', attempts: 1 },
  { seed: 4294967295, floor: 6, hash: 'c18c97af', plan: '092677eb', attempts: 1 },
];

/**
 * `plainHalls(tuning)` (7a's Floors: every Hall a rect) on the same seeds and Floors: the map hashes are 7a's default pins exactly (shapes and pillars off is byte for
 * byte what it was), on the first attempt; the plan hashes are new, since the plan gained its fields.
 */
const PLAIN_PINS: readonly { seed: number; floor: number; hash: string; plan: string; attempts: number }[] = [
  { seed: 1, floor: 1, hash: 'ffcfc641', plan: 'b5ff6d18', attempts: 1 },
  { seed: 1, floor: 3, hash: 'd8192acb', plan: '0e41e69c', attempts: 1 },
  { seed: 1, floor: 9, hash: '8633f88e', plan: 'c8f4e500', attempts: 1 },
  { seed: 7, floor: 1, hash: 'e9665115', plan: 'f97ca4cb', attempts: 1 },
  { seed: 7, floor: 3, hash: '61d69a9d', plan: 'c37ce482', attempts: 1 },
  { seed: 7, floor: 9, hash: '67f279b0', plan: '6ab74cc8', attempts: 1 },
  { seed: 123456789, floor: 1, hash: '3639516c', plan: '86dcbffb', attempts: 1 },
  { seed: 123456789, floor: 3, hash: 'b730d5f2', plan: '4e8193a6', attempts: 1 },
  { seed: 123456789, floor: 9, hash: 'f7441168', plan: 'b62fb608', attempts: 1 },
  { seed: 4294967295, floor: 1, hash: 'd6ac465f', plan: '82070f4a', attempts: 1 },
  { seed: 4294967295, floor: 3, hash: 'add2e943', plan: 'ea22624d', attempts: 1 },
  { seed: 4294967295, floor: 9, hash: '3778f69c', plan: 'a476d9cd', attempts: 1 },
];

/**
 * `flatRooms(tuning)` (Stage 6's lattice, no turning Passages, no great halls) on the same seeds and Floors: the map hashes are Stage 6's default pins
 * exactly (a Floor with every 7a knob off is byte for byte what it was), on the first attempt; the plan hashes are new, since the plan gained its fields (and again with Stage 7b's Hall shapes).
 */
const ROOMS_PINS: readonly { seed: number; floor: number; hash: string; plan: string }[] = [
  { seed: 1, floor: 1, hash: 'd3c5cc66', plan: '5b13ea71' },
  { seed: 1, floor: 3, hash: 'd9563513', plan: 'ef32c253' },
  { seed: 1, floor: 9, hash: '5326ca1f', plan: '44727163' },
  { seed: 7, floor: 1, hash: '290a6948', plan: '3210a719' },
  { seed: 7, floor: 3, hash: '0e168782', plan: '1e0c135c' },
  { seed: 7, floor: 9, hash: 'a1970a9c', plan: 'c4e74bcf' },
  { seed: 123456789, floor: 1, hash: '51ad1683', plan: 'de954228' },
  { seed: 123456789, floor: 3, hash: 'a207e54a', plan: '8b73c211' },
  { seed: 123456789, floor: 9, hash: '420db9d3', plan: 'd02bc363' },
  { seed: 4294967295, floor: 1, hash: 'd2a4f567', plan: 'f4a90eab' },
  { seed: 4294967295, floor: 3, hash: '84d296a9', plan: '419879f5' },
  { seed: 4294967295, floor: 9, hash: '32e0ccf2', plan: '33a76cb1' },
];

/**
 * The same seeds and Floors on `flatFloors(flatRooms(tuning))` (no levels, no galleries): the map hashes are Stage 5's pins exactly (a flat Floor is byte
 * for byte what it was); the plan hashes are new, since the plan gained its height fields.
 */
const FLAT_PINS: readonly { seed: number; floor: number; hash: string; plan: string }[] = [
  { seed: 1, floor: 1, hash: '48adaf68', plan: '6f05e2ad' },
  { seed: 1, floor: 3, hash: '5f6a8bbb', plan: 'b0797ab7' },
  { seed: 1, floor: 9, hash: '43496d9b', plan: '3dd359b2' },
  { seed: 7, floor: 1, hash: 'd29ebe39', plan: '529de357' },
  { seed: 7, floor: 3, hash: '938bd293', plan: '65fd99a3' },
  { seed: 7, floor: 9, hash: '56f686f4', plan: 'f31f3147' },
  { seed: 123456789, floor: 1, hash: '5d509786', plan: '093eaa68' },
  { seed: 123456789, floor: 3, hash: '51552fbd', plan: '88672291' },
  { seed: 123456789, floor: 9, hash: '9a77db25', plan: '937db0ce' },
  { seed: 4294967295, floor: 1, hash: 'e46ce3a5', plan: '557a645c' },
  { seed: 4294967295, floor: 3, hash: '257a0dea', plan: 'bf47e105' },
  { seed: 4294967295, floor: 9, hash: '2bf5d5dd', plan: '47785f91' },
];

/** Floor 9's pins from before Boss Halls (DELVER_VERSION 2), on a flat Floor: a Floor with no Boss must still come out byte for byte as it was. */
const OLD_FLOOR_9: readonly { seed: number; hash: string; plan: string }[] = [
  { seed: 1, hash: 'da914e65', plan: 'b5d057c0' },
  { seed: 7, hash: '78c6eb08', plan: '1f07be2b' },
  { seed: 123456789, hash: 'c61ffceb', plan: '8acb1dc9' },
  { seed: 4294967295, hash: '5afd67fd', plan: '2fd2277b' },
];

/** Per default pin: has the Floor a split, a pit, a dais, a wrapped gallery, a shaped Hall, a pillared Hall (recorded, not forced), and the kind of the first Hall (in index order) holding lava, or false for none. */
const HOLDS: Record<string, { split: boolean; pit: boolean; dais: boolean; wrapped: boolean; shaped: boolean; pillared: boolean; lava: false | 'pit' | 'river' | 'trough'; setPiece: false | 'cross' | 'uphill' | 'spiral' }> = {
  '1/1': { split: true, pit: false, dais: true, wrapped: true, shaped: true, pillared: false, lava: 'trough', setPiece: 'cross' },
  '1/3': { split: true, pit: false, dais: true, wrapped: true, shaped: true, pillared: false, lava: 'trough', setPiece: 'spiral' },
  '1/9': { split: true, pit: true, dais: true, wrapped: true, shaped: true, pillared: false, lava: 'trough', setPiece: 'spiral' },
  '7/1': { split: false, pit: true, dais: false, wrapped: true, shaped: true, pillared: true, lava: false, setPiece: false },
  '7/3': { split: true, pit: false, dais: true, wrapped: true, shaped: true, pillared: false, lava: false, setPiece: 'spiral' },
  '7/9': { split: true, pit: true, dais: true, wrapped: true, shaped: true, pillared: false, lava: 'pit', setPiece: 'cross' },
  '123456789/1': { split: true, pit: false, dais: false, wrapped: true, shaped: true, pillared: true, lava: false, setPiece: 'spiral' },
  '123456789/3': { split: true, pit: false, dais: true, wrapped: true, shaped: true, pillared: false, lava: false, setPiece: 'cross' },
  '123456789/9': { split: true, pit: false, dais: false, wrapped: true, shaped: true, pillared: true, lava: 'pit', setPiece: 'spiral' },
  '4294967295/1': { split: true, pit: false, dais: false, wrapped: true, shaped: true, pillared: true, lava: false, setPiece: 'uphill' },
  '4294967295/3': { split: true, pit: true, dais: true, wrapped: true, shaped: true, pillared: true, lava: 'trough', setPiece: false },
  '4294967295/9': { split: true, pit: true, dais: true, wrapped: true, shaped: true, pillared: false, lava: false, setPiece: 'cross' },
};

/** Floors of the Tuning as shipped, one a theme, with their drawn rooms. */
const SHIPPED_PINS: readonly { seed: number; floor: number; theme: string; hash: string; plan: string; attempts: number }[] = [
  { seed: 1, floor: 1, theme: 'castle', hash: '3ce9c7f1', plan: '77e5f146', attempts: 1 },
  { seed: 7, floor: 5, theme: 'palace', hash: '59f6194a', plan: 'ee783ce2', attempts: 1 },
  { seed: 123456789, floor: 9, theme: 'frostkeep', hash: 'a43ab7b4', plan: 'd33262d5', attempts: 1 },
];

/** The same with the lava pit's old weight (`rarePits`): the shipped pins before it rose, unchanged. */
const RARE_PITS_PINS: typeof SHIPPED_PINS = [
  { seed: 1, floor: 1, theme: 'castle', hash: '5f2ece61', plan: 'a477decb', attempts: 1 },
  { seed: 7, floor: 5, theme: 'palace', hash: '59f6194a', plan: 'ee783ce2', attempts: 1 },
  { seed: 123456789, floor: 9, theme: 'frostkeep', hash: '0ff04410', plan: '08b96cad', attempts: 1 },
];

/** The same with the vast halls of `DELVER_VERSION` 50 (`noVastBoth`): its shipped pins, unchanged. */
const NO_VAST_BOTH_PINS: typeof SHIPPED_PINS = [
  { seed: 1, floor: 1, theme: 'castle', hash: 'd7595b4a', plan: '7d54dbea', attempts: 1 },
  { seed: 7, floor: 5, theme: 'palace', hash: '38a41e92', plan: '11c89511', attempts: 1 },
  { seed: 123456789, floor: 9, theme: 'frostkeep', hash: '0ff04410', plan: '08b96cad', attempts: 1 },
];

/** The same without the big rooms (docs/plans/delver-big-rooms.md, `noBigRooms`): the shipped pins of `DELVER_VERSION` 49, unchanged. */
const NO_BIG_ROOMS_PINS: readonly { seed: number; floor: number; theme: string; hash: string; plan: string; attempts: number }[] = [
  { seed: 1, floor: 1, theme: 'castle', hash: '74b5ad7b', plan: '74772149', attempts: 1 },
  { seed: 7, floor: 5, theme: 'palace', hash: '5801b11f', plan: 'e602f131', attempts: 1 },
  { seed: 123456789, floor: 9, theme: 'frostkeep', hash: '889c9196', plan: 'c8f6b636', attempts: 1 },
];

describe('golden themed Floors, as shipped', () => {
  const shipped = loadTuningData();
  for (const { seed, floor, theme, hash, plan, attempts } of SHIPPED_PINS)
    it(`seed ${seed}, Floor ${floor}: same bytes twice, passes the judge, map hash ${hash} and plan hash ${plan} after ${attempts} attempt(s)`, () => {
      const a = delverFloor(shipped, seed, floor);
      expect(mapFileText(delverFloor(shipped, seed, floor).map)).toBe(mapFileText(a.map));
      expect(a.judgement).toEqual({ ok: true, reasons: [] });
      expect(a.plan.theme).toBe(theme);
      expect({ hash: hashValue(mapFileText(a.map)), plan: hashValue(JSON.stringify(a.plan)), attempts: a.attempts }).toEqual({ hash, plan, attempts });
    });
});

describe("golden themed Floors, with the lava pit's old weight", () => {
  const shipped = rarePits(loadTuningData());
  for (const { seed, floor, theme, hash, plan, attempts } of RARE_PITS_PINS)
    it(`seed ${seed}, Floor ${floor}: same bytes twice, passes the judge, map hash ${hash} and plan hash ${plan} after ${attempts} attempt(s)`, () => {
      const a = delverFloor(shipped, seed, floor);
      expect(mapFileText(delverFloor(shipped, seed, floor).map)).toBe(mapFileText(a.map));
      expect(a.judgement).toEqual({ ok: true, reasons: [] });
      expect(a.plan.theme).toBe(theme);
      expect({ hash: hashValue(mapFileText(a.map)), plan: hashValue(JSON.stringify(a.plan)), attempts: a.attempts }).toEqual({ hash, plan, attempts });
    });
});

describe('golden themed Floors with the vast halls of version 50', () => {
  const shipped = noVastBoth(rarePits(loadTuningData()));
  for (const { seed, floor, theme, hash, plan, attempts } of NO_VAST_BOTH_PINS)
    it(`seed ${seed}, Floor ${floor}: same bytes twice, passes the judge, map hash ${hash} and plan hash ${plan} after ${attempts} attempt(s)`, () => {
      const a = delverFloor(shipped, seed, floor);
      expect(mapFileText(delverFloor(shipped, seed, floor).map)).toBe(mapFileText(a.map));
      expect(a.judgement).toEqual({ ok: true, reasons: [] });
      expect(a.plan.theme).toBe(theme);
      expect({ hash: hashValue(mapFileText(a.map)), plan: hashValue(JSON.stringify(a.plan)), attempts: a.attempts }).toEqual({ hash, plan, attempts });
    });
});

describe('golden themed Floors, without the big rooms', () => {
  const shipped = noBigRooms(rarePits(loadTuningData()));
  for (const { seed, floor, theme, hash, plan, attempts } of NO_BIG_ROOMS_PINS)
    it(`seed ${seed}, Floor ${floor}: same bytes twice, passes the judge, map hash ${hash} and plan hash ${plan} after ${attempts} attempt(s)`, () => {
      const a = delverFloor(shipped, seed, floor);
      expect(mapFileText(delverFloor(shipped, seed, floor).map)).toBe(mapFileText(a.map));
      expect(a.judgement).toEqual({ ok: true, reasons: [] });
      expect(a.plan.theme).toBe(theme);
      expect({ hash: hashValue(mapFileText(a.map)), plan: hashValue(JSON.stringify(a.plan)), attempts: a.attempts }).toEqual({ hash, plan, attempts });
    });
});

describe('golden Delver Floors', () => {
  const full = fullFloors(tuning);
  for (const { seed, floor, hash, plan, attempts } of PINS) {
    it(`fullFloors Tuning, seed ${seed}, Floor ${floor}: same bytes twice, passes the judge, map hash ${hash} and plan hash ${plan} after ${attempts} attempt(s)`, () => {
      const a = delverFloor(full, seed, floor);
      const b = delverFloor(full, seed, floor);
      if (floor === 9) expect(mapFileText(delverFloor(tuning, seed, floor).map)).toBe(mapFileText(a.map));
      expect(mapFileText(a.map)).toBe(mapFileText(b.map));
      expect(a.judgement).toEqual({ ok: true, reasons: [] });
      expect(JSON.stringify(a.plan)).toBe(JSON.stringify(b.plan));
      expect({ hash: hashValue(mapFileText(a.map)), plan: hashValue(JSON.stringify(a.plan)), attempts: a.attempts }).toEqual({ hash, plan, attempts });
      // The Boss Floors (3 and 9 under the bundled Tuning) have a Boss Hall as their Stairs Hall; the others keep their Stairs.
      expect(a.plan.halls[a.plan.stairs]!.kind).toBe(floor % 3 === 0 ? 'Boss' : 'Stairs');
      expect('boss' in a.plan.markers).toBe(floor % 3 === 0);
      // A Boss Floor's Boss Hall is a great hall.
      if (floor % 3 === 0) expect(a.plan.halls[a.plan.stairs]!.great).toBe(true);
      // Levels: at least `levels.min` of them, and a gallery asks for shortcut jump Links.
      expect(new Set(a.plan.halls.map((h) => h.level)).size).toBeGreaterThanOrEqual(tuning.delver.floor.levels.min);
      expect(a.map.shortcuts === true).toBe(a.plan.halls.some((h) => h.gallery || h.feature));
      // What holds of the pinned Floor (recorded, not forced): whether it has a split, a pit, a dais, a wrapped gallery, a shaped Hall (solids), a pillared one, a 7d lava Hall (the first one's kind) and a set piece (Stage 7f: the first one's kind).
      expect({
        split: a.plan.halls.some((h) => h.feature?.kind === 'split'),
        pit: a.plan.halls.some((h) => h.feature?.kind === 'pit'),
        dais: a.plan.halls.some((h) => h.feature?.kind === 'dais'),
        wrapped: a.plan.halls.some((h) => h.gallery?.wrap),
        shaped: a.plan.halls.some((h) => h.solids.length > 0),
        pillared: a.plan.halls.some((h) => h.pillars.length > 0),
        lava: a.plan.halls.find((h) => h.lava && h.lava.kind !== 'cross')?.lava?.kind ?? false,
        setPiece: a.plan.halls.find((h) => setPieceOf(h)) ? setPieceOf(a.plan.halls.find((h) => setPieceOf(h))!)! : false,
      }).toEqual(HOLDS[`${seed}/${floor}`]);
    });
  }

  for (const { seed, floor, hash, plan, attempts } of TIER_PINS) {
    it(`seed ${seed}, Floor ${floor}: ${tuning.delver.tierRooms![Math.ceil(floor / 3) - 1]} Halls, same bytes twice, passes the judge, map hash ${hash} and plan hash ${plan} after ${attempts} attempt(s)`, () => {
      const a = delverFloor(tuning, seed, floor);
      expect(mapFileText(delverFloor(tuning, seed, floor).map)).toBe(mapFileText(a.map));
      expect(a.judgement).toEqual({ ok: true, reasons: [] });
      expect(a.plan.halls.length).toBe(tuning.delver.tierRooms![Math.ceil(floor / 3) - 1]);
      expect(a.plan.halls[a.plan.stairs]!.kind).toBe(floor % 3 === 0 ? 'Boss' : 'Stairs');
      expect({ hash: hashValue(mapFileText(a.map)), plan: hashValue(JSON.stringify(a.plan)), attempts: a.attempts }).toEqual({ hash, plan, attempts });
    });
  }

  const noSetFull = noSetPieces(full);
  for (const { seed, floor, hash, plan, attempts } of NO_SET_PIECE_PINS) {
    it(`noSetPieces(fullFloors Tuning), seed ${seed}, Floor ${floor}: 7d's map hash ${hash} and plan hash ${plan} after ${attempts} attempt(s), no set piece`, () => {
      const a = delverFloor(noSetFull, seed, floor);
      expect(a.judgement).toEqual({ ok: true, reasons: [] });
      expect({ hash: hashValue(mapFileText(a.map)), plan: hashValue(JSON.stringify(a.plan)), attempts: a.attempts }).toEqual({ hash, plan, attempts });
      expect(a.plan.halls.some((h) => setPieceOf(h))).toBe(false);
    });
  }

  const noSetTier = noSetPieces(tuning);
  for (const { seed, floor, hash, plan, attempts } of NO_SET_PIECE_TIER_PINS) {
    it(`noSetPieces(Tuning), seed ${seed}, Floor ${floor}: 7d's map hash ${hash} and plan hash ${plan} after ${attempts} attempt(s), no set piece`, () => {
      const a = delverFloor(noSetTier, seed, floor);
      expect(a.judgement).toEqual({ ok: true, reasons: [] });
      expect({ hash: hashValue(mapFileText(a.map)), plan: hashValue(JSON.stringify(a.plan)), attempts: a.attempts }).toEqual({ hash, plan, attempts });
    });
  }

  const noLavaFull = noLava(full);
  for (const { seed, floor, hash, plan, attempts } of NO_LAVA_PINS) {
    it(`noLava(fullFloors Tuning), seed ${seed}, Floor ${floor}: today's map hash ${hash} and plan hash ${plan} after ${attempts} attempt(s), no lava`, () => {
      const a = delverFloor(noLavaFull, seed, floor);
      expect(a.judgement).toEqual({ ok: true, reasons: [] });
      expect({ hash: hashValue(mapFileText(a.map)), plan: hashValue(JSON.stringify(a.plan)), attempts: a.attempts }).toEqual({ hash, plan, attempts });
      expect(a.plan.halls.some((h) => 'lava' in h)).toBe(false);
    });
  }

  const noLavaTier = noLava(tuning);
  for (const { seed, floor, hash, plan, attempts } of NO_LAVA_TIER_PINS) {
    it(`noLava(Tuning), seed ${seed}, Floor ${floor}: today's map hash ${hash} and plan hash ${plan} after ${attempts} attempt(s), no lava`, () => {
      const a = delverFloor(noLavaTier, seed, floor);
      expect(a.judgement).toEqual({ ok: true, reasons: [] });
      expect({ hash: hashValue(mapFileText(a.map)), plan: hashValue(JSON.stringify(a.plan)), attempts: a.attempts }).toEqual({ hash, plan, attempts });
      expect(a.plan.halls.some((h) => 'lava' in h)).toBe(false);
    });
  }

  const flatHallsTuning = flatHalls(tuning);
  for (const { seed, floor, hash, plan, attempts } of FLAT_HALLS_PINS) {
    it(`flatHalls Tuning, seed ${seed}, Floor ${floor}: 7b's map hash ${hash} and plan hash ${plan} exactly, after ${attempts} attempt(s)`, () => {
      const a = delverFloor(flatHallsTuning, seed, floor);
      expect(a.judgement).toEqual({ ok: true, reasons: [] });
      expect({ hash: hashValue(mapFileText(a.map)), plan: hashValue(JSON.stringify(a.plan)), attempts: a.attempts }).toEqual({ hash, plan, attempts });
      expect(a.plan.halls.some((h) => h.feature || h.gallery?.wrap)).toBe(false);
    });
  }

  const plainTuning = plainHalls(tuning);
  for (const { seed, floor, hash, plan, attempts } of PLAIN_PINS) {
    it(`plainHalls Tuning, seed ${seed}, Floor ${floor}: 7a's map hash ${hash} exactly, plan hash ${plan} after ${attempts} attempt(s)`, () => {
      const a = delverFloor(plainTuning, seed, floor);
      expect(a.judgement).toEqual({ ok: true, reasons: [] });
      expect({ hash: hashValue(mapFileText(a.map)), plan: hashValue(JSON.stringify(a.plan)), attempts: a.attempts }).toEqual({ hash, plan, attempts });
      expect(a.plan.halls.every((h) => h.solids.length === 0 && h.pillars.length === 0)).toBe(true);
    });
  }

  const rooms = flatRooms(tuning);
  for (const { seed, floor, hash, plan } of ROOMS_PINS) {
    it(`flatRooms Tuning, seed ${seed}, Floor ${floor}: Stage 6's map hash ${hash} exactly, plan hash ${plan} on the first attempt`, () => {
      const a = delverFloor(rooms, seed, floor);
      expect(a.judgement).toEqual({ ok: true, reasons: [] });
      expect({ hash: hashValue(mapFileText(a.map)), plan: hashValue(JSON.stringify(a.plan)), attempts: a.attempts }).toEqual({ hash, plan, attempts: 1 });
      expect(a.plan.halls.some((h) => h.great || h.cells.length > 1)).toBe(false);
      expect(a.plan.passages.every((p) => p.shape === 'straight')).toBe(true);
    });
  }

  const flat = flatFloors(flatRooms(tuning));
  for (const { seed, floor, hash, plan } of FLAT_PINS) {
    it(`flat Tuning, seed ${seed}, Floor ${floor}: Stage 5's map hash ${hash} exactly, plan hash ${plan} on the first attempt`, () => {
      const a = delverFloor(flat, seed, floor);
      expect(a.judgement).toEqual({ ok: true, reasons: [] });
      expect({ hash: hashValue(mapFileText(a.map)), plan: hashValue(JSON.stringify(a.plan)), attempts: a.attempts }).toEqual({ hash, plan, attempts: 1 });
      expect(a.map.shortcuts).toBeUndefined();
      expect(a.source.levels).toEqual([-8, 0, 4, 6]);
    });
  }

  const noBoss = { ...flat, delver: { ...flat.delver, warbands: flat.delver.warbands.map((t, i) => (i === 2 ? { guard: t.guard, patrol: t.patrol, elite: t.elite } : t)) } };
  for (const { seed, hash, plan } of OLD_FLOOR_9) {
    it(`flat Tuning, seed ${seed}, Floor 9 with tier 3's Boss removed is the old Floor 9 (${hash} / ${plan})`, () => {
      const a = delverFloor(noBoss, seed, 9);
      expect(a.judgement).toEqual({ ok: true, reasons: [] });
      expect({ hash: hashValue(mapFileText(a.map)), plan: hashValue(JSON.stringify(a.plan)), attempts: a.attempts }).toEqual({ hash, plan, attempts: 1 });
    });
  }
});
