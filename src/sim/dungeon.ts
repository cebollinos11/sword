/**
 * A Run's seed and its pure picks (docs/plans/delver.md): every Floor, Warband, drop and traitor pick is made from these, so every peer
 * agrees with nothing sent.
 */
import { hashValue } from './hash';
import { parseGeneratedName } from './arenaGen/named';

export { runPick } from './runPick';

/** The Run seed: the seed of the Run's first Arena when it is a Generated Arena (the Lobby's Random Map), else a hash of its name. */
export function runSeed(arena: string): number {
  return parseGeneratedName(arena)?.seed ?? parseInt(hashValue(arena), 16);
}
