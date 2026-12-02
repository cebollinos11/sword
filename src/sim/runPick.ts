/**
 * A Run's pure picks (docs/plans/delver.md): every Floor, Warband, drop and traitor pick is made from these, so every peer agrees
 * with nothing sent. A leaf module, with no imports, so the Floor planner can use it without loading the Arenas (`runSeed` does).
 */

/** murmur3's 32-bit finaliser: spreads nearby inputs over the whole range. */
function mix32(h: number): number {
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** A pure pick of one of `count` choices for (Run seed, Floor, slot); `salt` keeps independent picks for the same slot apart. */
export function runPick(seed: number, floor: number, slot: number, salt: number, count: number): number {
  const h = mix32(mix32(mix32(seed ^ Math.imul(floor, 0x9e3779b9)) ^ Math.imul(slot + 1, 0x85ebca6b)) ^ Math.imul(salt + 1, 0xc2b2ae35));
  return h % count;
}
