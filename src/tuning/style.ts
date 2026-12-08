/** The default Style, which changes nothing (Tuning Data `ai.styles` must hold it, empty). */
export const DEFAULT_STYLE = 'Balanced';

/**
 * Old Quirk names still read, each with the name it now has (docs/plans/throwables.md, Stage 4: NoDaggers became NoThrow, which
 * throws no Throwable of any kind). Tuning Data lists only the new names.
 */
export const QUIRK_ALIASES: Readonly<Record<string, string>> = { NoDaggers: 'NoThrow' };

/** The name Quirk `name` goes by now: its own, or the new name of an old one (`QUIRK_ALIASES`). */
export const quirkName = (name: string): string => QUIRK_ALIASES[name] ?? name;
