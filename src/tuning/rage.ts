/** Rage (data/rage.json; docs/plans/rage.md): what fills a Player's Rage and how it drains. What a Special costs is its own (`specials.ts`). */
import { nonNegativeNumber, positiveNumber, record, TuningDataError } from './validate';

export interface RageTuning {
  /** A full meter. */
  readonly max: number;
  readonly gains: RageGains;
  /** The share of its Rage a Player keeps as it comes down to a new Delver Floor (0 to 1). */
  readonly floorKeeps: number;
}

/** What each deed adds (enemies only, never a teammate). */
export interface RageGains {
  /** Felling an enemy Fighter. */
  readonly kill: number;
  /** Chambering an Attack. */
  readonly chamber: number;
  /** A Weapon Hit landed. */
  readonly hit: number;
  /** An Attack or a Throwable Blocked (not a Block Break). */
  readonly block: number;
  /** A Kick, a Punch or a Throwable's Hit landed. */
  readonly light: number;
  /** Per HP an enemy's blow took from it. */
  readonly damageTaken: number;
}

export function parseRage(raw: unknown): RageTuning {
  const r = record(raw, 'rage');
  const max = positiveNumber(r, 'max', 'rage');
  const floorKeeps = nonNegativeNumber(r, 'floorKeeps', 'rage');
  if (floorKeeps > 1) throw new TuningDataError(`rage.floorKeeps must be at most 1, got ${floorKeeps}`);
  const g = record(r.gains, 'rage.gains');
  const gain = (key: keyof RageGains) => nonNegativeNumber(g, key, 'rage.gains');
  return {
    max,
    gains: { kill: gain('kill'), chamber: gain('chamber'), hit: gain('hit'), block: gain('block'), light: gain('light'), damageTaken: gain('damageTaken') },
    floorKeeps,
  };
}
