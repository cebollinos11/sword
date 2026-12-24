/** Wounding: the one way a blow (a blade's, a Throwable's, a Kick's, a Punch's, a Chain Knockdown's) or a fall lowers a Fighter's HP. */
import type { FighterState } from './state';

/** `f` with `damage` taken off its HP, never below 0. What else the blow does (a Stagger, a Knockdown, a push) is its own rule's. */
export const wound = (f: FighterState, damage: number): FighterState => ({ ...f, hp: Math.max(0, f.hp - damage) });
