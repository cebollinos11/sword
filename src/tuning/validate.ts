/**
 * The Tuning Data parsers' validation helpers: `src/validate.ts`'s building blocks, keyed (`obj[key]` at `where.key`) and throwing
 * `TuningDataError`. Every error names the full path.
 */
import * as v from '../validate';

/** Tuning Data that fails a check. A `ValidationError`, so `passes` and `orNull` treat it as one. */
export class TuningDataError extends v.ValidationError {
  override name = 'TuningDataError';
}

/** Run a building block, turning its `ValidationError` into a `TuningDataError` with the same message. */
function tuning<T>(run: () => T): T {
  try {
    return run();
  } catch (e) {
    if (e instanceof v.ValidationError && !(e instanceof TuningDataError)) throw new TuningDataError(e.message, e.path, e.expected, e.got);
    throw e;
  }
}

export function record(x: unknown, where: string): Record<string, unknown> {
  return tuning(() => v.object(x, where));
}

export function finiteNumber(obj: Record<string, unknown>, key: string, where: string): number {
  return tuning(() => v.number(obj[key], `${where}.${key}`));
}

export function positiveNumber(obj: Record<string, unknown>, key: string, where: string): number {
  return tuning(() => v.positive(obj[key], `${where}.${key}`));
}

export function nonNegativeNumber(obj: Record<string, unknown>, key: string, where: string): number {
  return tuning(() => v.nonNegative(obj[key], `${where}.${key}`));
}

export function nonEmptyString(obj: Record<string, unknown>, key: string, where: string): string {
  return tuning(() => v.nonEmptyString(obj[key], `${where}.${key}`));
}

export function array(x: unknown, where: string): unknown[] {
  return tuning(() => v.array(x, where));
}
