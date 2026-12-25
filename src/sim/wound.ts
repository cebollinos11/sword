/**
 * Wounding: the one way a blow (a blade's, a Throwable's, a Kick's, a Punch's, a Chain Knockdown's) or a fall lowers a Fighter's HP. An invulnerable
 * Fighter (`EffectFlags.invulnerable`) takes none of it: each blow asks `absorbs`, does nothing more to it, and says so in its event (`absorbed`).
 */
import type { TuningData } from '../tuning';
import { effectOn } from './special';
import type { FighterState } from './state';

/** Whether blows and falls do nothing to `f` now: it has an invulnerable effect running. */
export const absorbs = (f: Pick<FighterState, 'special'>, tuning: Pick<TuningData, 'specials'>): boolean => effectOn(f, tuning)?.invulnerable === true;

/** `f` with `damage` taken off its HP, never below 0; as it is while it `absorbs`. What else the blow does (a Stagger, a Knockdown, a push) is its own rule's. */
export const wound = (f: FighterState, damage: number, tuning: Pick<TuningData, 'specials'>): FighterState => (absorbs(f, tuning) ? f : { ...f, hp: Math.max(0, f.hp - damage) });
