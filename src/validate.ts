/**
 * Checks for untrusted input: Tuning Data files, replay files and the messages a peer sends. Each building block takes the value
 * and the path it was found at (`intents[2].tick`), and returns the value typed, or throws a `ValidationError` that names the path,
 * what was expected and what came: `intents[2].tick must be a whole number >= 0, got 1.5`.
 *
 * A block returns the value it was given, never a copy: a resync's Match state is hashed as it came, so a check must not drop or
 * add a key.
 *
 * Paths cost: a resync holds hundreds of thousands of fields, and a string for each is most of the time it takes to check. So a
 * check builds its paths with `at`, and the entry points (`passes`, `orNull`, `whyInvalid`, `checked`) run it quietly first: `at`
 * then builds nothing and `fail` throws one shared error. Only when that run fails does `whyInvalid` or `checked` run it again with
 * paths, for the message. What a check accepts never depends on its paths, so the two runs agree. A check called outside an entry
 * point builds its paths as it goes.
 *
 * `passes` and `orNull` turn a check into the yes-or-no guard a caller that only drops bad input wants; `whyInvalid` gives the
 * message, and `checked` throws it. Imports nothing (a leaf, `src/layering.test.ts`).
 */

/** A value that failed a check. The message names the path; `path`, `expected` and `got` are there for a caller that wants them apart. */
export class ValidationError extends Error {
  override name = 'ValidationError';
  constructor(
    message: string,
    readonly path = '',
    readonly expected = '',
    readonly got: unknown = undefined,
  ) {
    super(message);
  }
}

/** The longest a value is quoted in a message: a resync's state can be megabytes. */
const MAX_SHOWN = 200;

/** A value as a message quotes it: its JSON, cut short. */
export function show(v: unknown): string {
  let s: string | undefined;
  try {
    s = JSON.stringify(v);
  } catch {
    s = undefined;
  }
  s ??= String(v);
  return s.length > MAX_SHOWN ? `${s.slice(0, MAX_SHOWN)}…` : s;
}

/** Whether paths are being built (false in a quiet run). */
let tracking = true;
/** What a quiet run throws: no path, no message, no stack to capture. */
const QUIET = new ValidationError('invalid (checked quietly: run it again outside a quiet run for the path)');

/** The path of `key` inside `path`: `path.key`, or `path[key]` for an index. In a quiet run, `path` itself (nothing is built). */
export function at(path: string, key: string | number): string {
  if (!tracking) return path;
  return typeof key === 'number' ? `${path}[${key}]` : `${path}.${key}`;
}

/** Throw: the value at `path` is not what was expected. */
export function fail(path: string, expected: string, got: unknown): never {
  if (!tracking) throw QUIET;
  throw new ValidationError(`${path} must be ${expected}, got ${show(got)}`, path, expected, got);
}

/** Throw unless `ok`; `expected` says what the value at `path` had to be. */
export function check(ok: boolean, path: string, expected: string, got: unknown): void {
  if (!ok) fail(path, expected, got);
}

export type Obj = Record<string, unknown>;

export const isObject = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
export const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** A whole number JSON and a 64-bit float carry exactly. */
export const isInt = (v: unknown): v is number => Number.isSafeInteger(v);

/** An object (not an array, not null). */
export function object(v: unknown, path: string): Obj {
  return isObject(v) ? v : fail(path, 'an object', v);
}

/** An array, any entries. */
export function array(v: unknown, path: string): unknown[] {
  return Array.isArray(v) ? v : fail(path, 'an array', v);
}

/** An array, each entry checked by `item` at its own path (`path[i]`). */
export function arrayOf<T>(v: unknown, path: string, item: (x: unknown, path: string) => T): T[] {
  const a = array(v, path);
  for (let i = 0; i < a.length; i++) item(a[i], at(path, i));
  return a as T[];
}

/** An array whose every entry passes `ok`; an entry's path is built only when it fails. For long arrays of plain values. */
export function listOf<T = unknown>(v: unknown, path: string, ok: (x: unknown) => boolean, expected: string): T[] {
  const a = array(v, path);
  for (let i = 0; i < a.length; i++) if (!ok(a[i])) fail(at(path, i), expected, a[i]);
  return a as T[];
}

/** An array of `min` to `max` entries (the entries are for the caller to check). */
export function length(a: readonly unknown[], path: string, min: number, max = Infinity): void {
  if (a.length < min || a.length > max) fail(path, max === Infinity ? `at least ${min} long` : min === max ? `${min} long` : `${min} to ${max} long`, a.length);
}

/** A finite number. */
export function number(v: unknown, path: string): number {
  return isFiniteNumber(v) ? v : fail(path, 'a finite number', v);
}

/** A finite number above 0. */
export function positive(v: unknown, path: string): number {
  return isFiniteNumber(v) && v > 0 ? v : fail(path, 'a positive number', v);
}

/** A finite number, 0 or more. */
export function nonNegative(v: unknown, path: string): number {
  return isFiniteNumber(v) && v >= 0 ? v : fail(path, 'a number >= 0', v);
}

/** A finite number from `min` to `max`. */
export function between(v: unknown, path: string, min: number, max: number): number {
  return isFiniteNumber(v) && v >= min && v <= max ? v : fail(path, `a number from ${min} to ${max}`, v);
}

/** A whole number (a safe integer) from `min` to `max`. */
export function int(v: unknown, path: string, min = -Infinity, max = Infinity): number {
  if (isInt(v) && v >= min && v <= max) return v;
  const range = min === -Infinity ? (max === Infinity ? '' : ` <= ${max}`) : max === Infinity ? ` >= ${min}` : ` from ${min} to ${max}`;
  return fail(path, `a whole number${range}`, v);
}

/** A whole number, 0 or more (a Tick, a count, an index). */
export function count(v: unknown, path: string): number {
  return int(v, path, 0);
}

/** An index into a list of `size`: a whole number from 0 to `size - 1`. */
export function index(v: unknown, path: string, size: number): number {
  return isInt(v) && v >= 0 && v < size ? v : fail(path, `a whole number from 0 to ${size - 1}`, v);
}

export function bool(v: unknown, path: string): boolean {
  return typeof v === 'boolean' ? v : fail(path, 'true or false', v);
}

export function string(v: unknown, path: string): string {
  return typeof v === 'string' ? v : fail(path, 'a string', v);
}

/** A string of `min` to `max` characters (UTF-16 code units, as `length` counts them). */
export function text(v: unknown, path: string, min: number, max: number): string {
  return typeof v === 'string' && v.length >= min && v.length <= max ? v : fail(path, min === 0 ? `a string of at most ${max} characters` : `a string of ${min} to ${max} characters`, v);
}

/** A string with something besides white space. */
export function nonEmptyString(v: unknown, path: string): string {
  return typeof v === 'string' && v.trim() !== '' ? v : fail(path, 'a non-empty string', v);
}

/** One of `options` (compared with `===`; a Set with `has`). */
export function oneOf<T>(options: readonly T[] | ReadonlySet<T>, v: unknown, path: string): T {
  const ok = Array.isArray(options) ? options.includes(v as T) : (options as ReadonlySet<T>).has(v as T);
  return ok ? (v as T) : fail(path, `one of ${[...options].map((o) => JSON.stringify(o)).join(', ')}`, v);
}

/** Exactly `want` (`===`). */
export function literal<T>(want: T, v: unknown, path: string): T {
  return v === want ? want : fail(path, JSON.stringify(want), v);
}

/** Absent (`undefined`), or what `item` checks. */
export function optional<T>(v: unknown, path: string, item: (x: unknown, path: string) => T): T | undefined {
  return v === undefined ? undefined : item(v, path);
}

/** `null`, or what `item` checks. */
export function nullable<T>(v: unknown, path: string, item: (x: unknown, path: string) => T): T | null {
  return v === null ? null : item(v, path);
}

/** Absent: a key that must not be there. */
export function absent(v: unknown, path: string): undefined {
  return v === undefined ? undefined : fail(path, 'absent', v);
}

/** An object with no keys but `keys`. */
export function onlyKeys(o: Obj, path: string, keys: readonly string[]): void {
  for (const k of Object.keys(o)) if (!keys.includes(k)) fail(at(path, k), `absent (the keys are ${keys.join(', ')})`, o[k]);
}

/** Entries ascending, each above the one before (so distinct). */
export function ascending(a: readonly number[], path: string): void {
  for (let k = 1; k < a.length; k++) if (!(a[k]! > a[k - 1]!)) fail(at(path, k), `above ${a[k - 1]} (ascending, distinct)`, a[k]);
}

/** Entries distinct (`key` picks what must differ). */
export function distinct<T>(a: readonly T[], path: string, key: (x: T) => unknown = (x) => x): void {
  const seen = new Set<unknown>();
  a.forEach((x, k) => {
    const id = key(x);
    if (seen.has(id)) fail(at(path, k), 'distinct from the entries before', id);
    seen.add(id);
  });
}

/** Run `run` with paths built (`loud`) or not. */
function withPaths<T>(loud: boolean, run: () => T): T {
  const was = tracking;
  tracking = loud;
  try {
    return run();
  } finally {
    tracking = was;
  }
}

/** Whether `run` checks out (a yes-or-no guard built from a check). Any other error still throws. */
export function passes(run: () => unknown): boolean {
  try {
    withPaths(false, run);
    return true;
  } catch (e) {
    if (e instanceof ValidationError) return false;
    throw e;
  }
}

/** What `run` returns, or null when its check fails. */
export function orNull<T>(run: () => T): T | null {
  try {
    return withPaths(false, run);
  } catch (e) {
    if (e instanceof ValidationError) return null;
    throw e;
  }
}

/** What `run` returns; when its check fails, throws the `ValidationError` that names the path. */
export function checked<T>(run: () => T): T {
  try {
    return withPaths(false, run);
  } catch (e) {
    if (!(e instanceof ValidationError)) throw e;
    withPaths(true, run);
    throw e; // (Unreachable: the run with paths fails as the quiet one did.)
  }
}

/** Why `run`'s check fails (the message, naming the path), or null when it checks out. */
export function whyInvalid(run: () => unknown): string | null {
  try {
    checked(run);
    return null;
  } catch (e) {
    if (e instanceof ValidationError) return e.message;
    throw e;
  }
}
