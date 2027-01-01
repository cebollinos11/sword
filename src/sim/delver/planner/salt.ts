/** The Floor planner's seeding: every pick is `runPick` of the attempt's seed, the Floor, a slot and one of these salts. */
import { runPick } from '../../runPick';

/** `runPick` salts, so each choice made for one slot is independent of the others. */
export const SALT = {
  gapX: 1, gapZ: 2, start: 3, grow: 4, far: 5, hw: 6, hd: 7, loopCount: 8, loop: 9, entrance: 10, rests: 11, treasure: 12, order: 13, reroll: 14,
  galleryOrder: 30, gallerySide: 31, galleryEnd: 32, levelBase: 33, levelChange: 34, levelUp: 35,
  galleryStair: 60, galleryWrap: 61, galleryU: 62,
  feature: 63, featureKind: 64, splitAxis: 65, splitTiers: 66, splitSide: 67, splitStep: 68, pitDeep: 69, pitTurn: 70, dais: 71, daisSide: 72,
  lava: 73, lavaKind: 74, lavaSide: 75, lavaWide: 76, lavaTwo: 77,
  setPiece: 78, setPieceKind: 79, uphillAxis: 80, uphillEnd: 81, spiralBase: 82, spiralTurn: 83, roomPick: 84, roomFrame: 85, route: 86,
  mirrorPick: 141,
  prisoner: 87, prisonerPick: 88, prisonerKeep: 89,
  pillarShape: 90, cover: 91, coverTurn: 92, coverHigh: 93,
  lavaFree: 94, lavaRound: 95, lavaDiagonal: 96, lavaSlant: 97,
  daisFree: 98, daisRound: 99, gallerySpiral: 100, galleryRing: 101, pitRound: 102, pitCurve: 103, daisStep: 104, cache: 105, octagonCut: 106, roundRadius: 107, cavern: 108, angled: 109,
  growth: 110, spine: 111, suite: 112, side: 113, sideAlong: 114, sideAcross: 115, wide: 116, width: 117, widthAgain: 118,
  ceiling: 119, ceilingHigh: 120, drop: 121, dropFar: 122, pairLava: 123, pairPillars: 124,
  splitDeep: 130, roomDeal: 131, roomHall: 132,
  greatFeature: 133, greatFeatureKind: 134, vast: 135, vastX: 136, vastZ: 137, vastBoth: 138, extraFloor: 139, extraSpot: 140,
  post: 125, postGround: 126, postSpot: 127,
  greatCount: 40, greatAxis: 41, greatLong: 42, great: 43, turn: 44, turnPick: 45,
  shape: 50, shapeKind: 51, shapeTurn: 52, notchX: 53, notchZ: 54, ringX: 55, ringZ: 56, pillars: 57, pillarLayout: 58, colonnadeRow: 59,
} as const;

/** The seed of one layout attempt of (Run seed, Floor): attempt 0 the Run seed, a reroll a salted pick. */
export function attemptSeed(seed: number, floor: number, attempt: number): number {
  return attempt === 0 ? seed >>> 0 : runPick(seed, floor, attempt, SALT.reroll, 0x1_0000_0000);
}
