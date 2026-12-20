import { arenaOf, navMesh, nextArenaName, withGeneratedArena, type Layout, type MatchState } from '../sim';
import { arenaTuning, parseFloorArena, runFloorArena } from '../sim/delver';
import type { TuningData } from '../tuning';

/**
 * Random Maps built lately (most recently used kept), so a restart or the scene behind the menus does not generate them
 * again: a Run's Floor and the next one warmed ahead fit, as in the Simulation's own cache of Generated Arenas.
 */
const KEPT_WORLDS = 8;

/** The Tuning Data a Match on an Arena is played with, and a Random Map's Layout (to draw it from its Kit's model). */
export interface ArenaWorld {
  readonly tuning: TuningData;
  readonly layout?: Layout;
}

/** The worlds of every Arena (`createArenaWorlds`): a function of the Arena's name. */
export interface ArenaWorlds {
  (name: string): ArenaWorld;
  /**
   * Dev mode only (a Feature Run, whose Floors are dealt under a forced copy of the Tuning Data): read every Delver Floor under `tuning` from now on, as the
   * Simulation reads them, or under the game's own again with null. The Floors built under the other are dropped.
   */
  forRun(tuning: TuningData | null): void;
}

/**
 * The world for Arena `name`: `tuning` itself, or for a Random Map (`gen:<kit>:<seed>`) a copy holding the Arena every
 * peer builds from that name, with its Layout. The same copy each time while it is among the last few (the navmesh is
 * cached per Arena and Tuning Data); one dropped is built again, the same Arena. The Renderer asks it for each Match
 * state's Arena, so the drawn Arena follows a Rematch onto the next Random Map.
 */
export function createArenaWorlds(tuning: TuningData): ArenaWorlds {
  const worlds = new Map<string, ArenaWorld>();
  /** The Tuning Data Delver Floors are read under: the game's, or a dev Feature Run's (`forRun`). */
  let floors = tuning;
  const world = ((name: string) => {
    let w = worlds.get(name);
    if (w) {
      // Used again: kept the longest (the Arena drawn every frame is never dropped for one warmed after it).
      worlds.delete(name);
    } else {
      // A Delver Floor is read under its own Tuning Data copy (the one `stepDelver` and the AI read it under); it has no Layout.
      w = parseFloorArena(name) ? { tuning: arenaTuning(floors, name) } : withGeneratedArena(tuning, name);
      if (worlds.size >= KEPT_WORLDS) worlds.delete(worlds.keys().next().value!);
    }
    worlds.set(name, w);
    return w;
  }) as ArenaWorlds;
  world.forRun = (run) => {
    const next = run ?? tuning;
    if (next === floors) return;
    floors = next;
    for (const name of [...worlds.keys()]) if (parseFloorArena(name)) worlds.delete(name);
  };
  return world;
}

/** A Delver Run's next Floor's Arena name from the Floor's first Tick (so it builds while the fade-in still darkens the screen), or null on the last Floor or once the Run is Over. */
function nextFloor(match: MatchState): string | null {
  const run = match.delver;
  if (!run || match.status.status === 'Over' || run.floor >= run.floors) return null;
  return runFloorArena(match.config, run.floor + 1);
}

/**
 * While a Run's party descends (the screen dark between Floors), the Floors to build ahead: the one it descends to (to draw), and the one after
 * it (the Arena `arenaToWarm` names on that Floor's first Tick), or null for it on the last Floor. Null outside a descent, or once the Run is Over.
 */
export function floorsAhead(match: MatchState): { readonly next: string; readonly after: string | null } | null {
  const run = match.delver;
  if (!run || run.phase !== 'Descending' || match.nextDuelTick === null || match.status.status === 'Over' || run.floor >= run.floors) return null;
  return { next: runFloorArena(match.config, run.floor + 1), after: run.floor + 1 < run.floors ? runFloorArena(match.config, run.floor + 2) : null };
}

/**
 * The Arena the game should build ahead for this Match state, or null for none: in a Run, the next Floor's (from the Floor's first Tick); in
 * Duels, the Rematch's while the result shows (none without a Rematch, or when it is the same hand-made Arena).
 */
export function arenaToWarm(match: MatchState): string | null {
  if (match.delver) return nextFloor(match);
  if (match.status.status !== 'Over' || match.config.rematchTicks === null) return null;
  const next = nextArenaName(match.arena);
  return next === match.arena ? null : next;
}

/**
 * Build Arena `name` ahead of the Tick that moves onto it: the Arena itself and its navmesh for the Match's Tuning Data
 * (`matchTuning`, both cached by the Simulation; a Delver Floor under its own, `arenaTuning`), and the world the Renderer draws it from. That Tick, and any Rollback
 * re-simulating it, then only reads the caches.
 */
export function warmArena(worlds: (name: string) => ArenaWorld, matchTuning: TuningData, name: string): void {
  const t = arenaTuning(matchTuning, name);
  navMesh(arenaOf(t, name), t);
  worlds(name);
}
