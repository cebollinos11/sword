/**
 * Floors from (Run seed, Floor) alone (docs/plans/delver.md, Stage 2): a Delver Run's Floor is the Arena `battle:delver<F>s<S>`, built
 * by `delverFloor` from Tuning Data and its name, so every peer deals the same Floor with nothing sent. `floorOf` keeps the last few
 * built, as `generatedArena` does, and `arenaTuning` is the Tuning Data to read a Floor's Arena under (`arenaOf` itself knows no Floors).
 * Everything cached here is derived from static data: never stored in the Simulation, and a rebuilt one is equal.
 */
import type { TuningData } from '../../tuning';
import type { BattleTuning } from '../../tuning/battle';
import type { DelverTuning } from '../../tuning/delver';
import { delverFloor, type DelverFloor } from './generate';
import { runSeed } from '../dungeon';
import { floorName, isFloorName } from './source';

/** How many Floors one Tuning Data keeps built: the current, the next (warmed) and slack. A dropped one is built again (the same Floor). */
export const KEPT_FLOORS = 4;

const PREFIX = 'battle:';

/** The Arena name of Floor `floor` (1-based) of Run seed `seed`: `battle:delver<F>s<S>`, or for the Set Piece Gallery (dev only) `battle:delver<F>g<S>`. */
export const floorArenaName = (seed: number, floor: number, gallery = false): string => `${PREFIX}${floorName(seed, floor, gallery)}`;

/** The Arena name of Floor `floor` of a Run with `config`: its Run seed's (`config.arena`), the Set Piece Gallery's for a gallery Run. */
export const runFloorArena = (config: { readonly arena: string; readonly delverGallery?: true }, floor: number): string => floorArenaName(runSeed(config.arena), floor, config.delverGallery === true);

/** The Run seed and Floor a Floor's Arena name gives, and whether it is the Set Piece Gallery's (the inverse of `floorArenaName`), or null for any other name. */
export function parseFloorArena(name: string): { seed: number; floor: number; gallery: boolean } | null {
  if (!name.startsWith(PREFIX)) return null;
  const map = name.slice(PREFIX.length);
  if (!isFloorName(map)) return null;
  const gallery = /^delver\d+g/.test(map);
  const [floor, seed] = map.slice('delver'.length).split(gallery ? 'g' : 's');
  return { seed: Number(seed), floor: Number(floor), gallery };
}

/** Built Floors per (Battles' Tuning, Delver Tuning): a Floor depends on those two alone. Most recently used last. */
const floors = new WeakMap<BattleTuning, WeakMap<DelverTuning, Map<string, DelverFloor>>>();
/** The Tuning Data copies per base Tuning Data (they carry that base's other blocks), most recently used last. */
const copies = new WeakMap<object, Map<string, TuningData>>();
/** Each copy `arenaTuning` made, to the Tuning Data it copied: the copy shares that one's builds. */
const bases = new WeakMap<object, TuningData>();

/** Evicts the oldest entry of `m` if it holds `KEPT_FLOORS`, ready for one more. */
function makeRoom(m: Map<string, unknown>): void {
  if (m.size >= KEPT_FLOORS) m.delete(m.keys().next().value!);
}

/** The built Floor of arena `name` under the base's Battles' and Delver Tuning, built if need be (and marked most recently used). */
function builtFloor(base: TuningData, name: string, parsed: { seed: number; floor: number; gallery: boolean }): DelverFloor {
  let byDelver = floors.get(base.battle);
  if (!byDelver) floors.set(base.battle, (byDelver = new WeakMap()));
  let kept = byDelver.get(base.delver);
  if (!kept) byDelver.set(base.delver, (kept = new Map()));
  let floor = kept.get(name);
  if (floor) {
    kept.delete(name);
  } else {
    floor = delverFloor(base, parsed.seed, parsed.floor, parsed.gallery ? { gallery: true } : {});
    makeRoom(kept);
  }
  kept.set(name, floor);
  return floor;
}

/** The entry `entryOf` gave last, and for what: a Tick asks for its own Floor's hundreds of times. The entry it gave last is the most recently used already. */
let last: { readonly asked: TuningData; readonly base: TuningData; readonly battle: BattleTuning; readonly delver: DelverTuning; readonly name: string; readonly entry: { floor: DelverFloor; tuning: TuningData } } | null = null;

/** The kept entry of Floor arena `name` under `tuning` (its base, for a copy); null for a name that is not a Floor's. */
function entryOf(tuning: TuningData, name: string): { floor: DelverFloor; tuning: TuningData } | null {
  if (last && last.asked === tuning && last.name === name && last.battle === last.base.battle && last.delver === last.base.delver) return last.entry;
  const parsed = parseFloorArena(name);
  if (!parsed) return null;
  const base = bases.get(tuning) ?? tuning;
  const floor = builtFloor(base, name, parsed);
  let kept = copies.get(base);
  if (!kept) copies.set(base, (kept = new Map()));
  let copy = kept.get(name);
  if (copy) {
    kept.delete(name);
  } else {
    copy = { ...base, battle: floor.battle };
    bases.set(copy, base);
    makeRoom(kept);
  }
  kept.set(name, copy);
  const entry = { floor, tuning: copy };
  last = { asked: tuning, base, battle: base.battle, delver: base.delver, name, entry };
  return entry;
}

/** The built Floor of a Floor's Arena name, else null. Built once per (Tuning Data, name) and kept (`KEPT_FLOORS`, most recently used last). Throws if no layout builds. */
export function floorOf(tuning: TuningData, name: string): DelverFloor | null {
  return entryOf(tuning, name)?.floor ?? null;
}

/**
 * The Tuning Data to read Arena `name` under: `tuning` itself for any name that is not a Floor's; for a Floor's, `{ ...base, battle: floor.battle }`
 * (the Battles' Tuning with the Floor's map the only one, at `delver.flowCell`), the same object while the Floor is kept. A copy maps back
 * to its base, so it shares the builds, and a copy asked for its own Floor's name is returned as it is.
 */
export function arenaTuning(tuning: TuningData, name: string): TuningData {
  return entryOf(tuning, name)?.tuning ?? tuning;
}
