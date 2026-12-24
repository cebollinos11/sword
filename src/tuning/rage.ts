/** Rage (data/rage.json; docs/plans/rage.md): what fills a Player's Rage, what its Weapon's Special costs, and how it drains. */
import { TuningDataError, nonNegativeNumber, positiveNumber, record } from './validate';
import { SPECIALS, type Special } from './weapon';

export interface RageTuning {
  /** A full meter. */
  readonly max: number;
  /** What each Special costs, above 0 and at most `max`. */
  readonly costs: Readonly<Record<Special, number>>;
  readonly gains: RageGains;
  /** Seconds with no gain before the Rage starts to drain. */
  readonly drainAfterSeconds: number;
  /** Seconds a full meter takes to drain to empty. */
  readonly drainSeconds: number;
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
  const c = record(r.costs, 'rage.costs');
  const costs = Object.fromEntries(
    SPECIALS.map((s) => {
      const cost = positiveNumber(c, s, 'rage.costs');
      if (cost > max) throw new TuningDataError(`rage.costs.${s} must be at most rage.max (${max}), got ${cost}`);
      return [s, cost];
    }),
  ) as Record<Special, number>;
  const g = record(r.gains, 'rage.gains');
  const gain = (key: keyof RageGains) => nonNegativeNumber(g, key, 'rage.gains');
  return {
    max,
    costs,
    gains: { kill: gain('kill'), chamber: gain('chamber'), hit: gain('hit'), block: gain('block'), light: gain('light'), damageTaken: gain('damageTaken') },
    drainAfterSeconds: nonNegativeNumber(r, 'drainAfterSeconds', 'rage'),
    drainSeconds: positiveNumber(r, 'drainSeconds', 'rage'),
  };
}
