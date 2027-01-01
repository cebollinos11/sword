import { FREE_HALL_SHAPES, type FreeHallShape } from './sim/delver';

/** The URL's query parameters: the search's, then those after the route (`#/editor/sandbox?dev=1`), which win. */
function query(search: string, hash: string): URLSearchParams {
  const params = new URLSearchParams(search);
  if (hash.includes('?')) for (const [k, v] of new URLSearchParams(hash.slice(hash.indexOf('?')))) params.set(k, v);
  return params;
}

/**
 * Developer options (the Editor link, the collider view, the Arena Lab, a deeper Run start) are only offered with `dev=1`
 * in the URL's query, before the route (`?dev=1#/...`) or after it (`#/editor/sandbox?dev=1`; there it wins, as `query` reads it).
 */
export function devMode(search: string = location.search, hash: string = location.hash): boolean {
  return query(search, hash).get('dev') === '1';
}

/**
 * Dev mode only: `relics=a,b,c` (names as in `data/relics.json`, `data/consumables.json` or `data/weapons`; `Whetstone:7` is a Grade 7) starts every
 * Player's Fighter with those Items, each equipped while a slot is free and the rest carried (`MatchOptions.relics`). The option to add to a Run's: none without `dev=1`
 * or a `relics`. The sim throws on an unknown name.
 */
export function devRunRelics(search: string = location.search, hash: string = location.hash): { relics?: string[] } {
  if (!devMode(search, hash)) return {};
  const raw = query(search, hash).get('relics');
  return raw === null || raw === '' ? {} : { relics: raw.split(',').map((n) => n.trim()) };
}

/**
 * Dev mode only: `autopilot=1` puts the local Player's Fighter in a Skirmish Run on the Delver pilot (src/controllers/delverPilot.ts; a
 * traitor's Seat on the traitor pilot), the local Intents ignored. For checking a Run in a browser that cannot be played by hand (headless).
 * False without `dev=1` or for any other value.
 */
export function devAutopilot(search: string = location.search, hash: string = location.hash): boolean {
  return devMode(search, hash) && query(search, hash).get('autopilot') === '1';
}

/**
 * Dev mode only: a Battle's Player on a Battle autopilot (`?dev=1&battlePilot=Hard`, any AI difficulty), the local Intents
 * ignored, to play Battles through in a browser that is not drawing at speed. Null otherwise.
 */
export function devBattlePilot(search: string = location.search, hash: string = location.hash): string | null {
  if (!devMode(search, hash)) return null;
  return query(search, hash).get('battlePilot') || null;
}

/**
 * Dev mode only (docs/plans/disarm.md, "Dev"): the keys that strike a Weapon away in a Match stepped here, by `KeyboardEvent.code`. K: the
 * local Player's own; L: its nearest enemy's. Not one key with Shift: the left Shift Sheathes.
 */
const DISARM_KEYS: Readonly<Record<string, 'own' | 'enemy'>> = Object.freeze({ KeyK: 'own', KeyL: 'enemy' });

/** Whose Weapon key `code` strikes away, or null: no such key, or not in dev mode. */
export function devDisarmKey(code: string, search: string = location.search, hash: string = location.hash): 'own' | 'enemy' | null {
  return devMode(search, hash) ? (DISARM_KEYS[code] ?? null) : null;
}

/** Dev mode only (docs/plans/primed-blade.md): whether key `code` fills the local Player's Rage in a Match stepped here (J, beside the Disarm keys). */
export const devRageKey = (code: string, search: string = location.search, hash: string = location.hash): boolean => code === 'KeyJ' && devMode(search, hash);

/** A query parameter that is a whole number from `min` up to 4294967295 (digits only), else null. */
function whole(params: URLSearchParams, name: string, min: number): number | null {
  const raw = params.get(name);
  if (raw === null || !/^\d{1,10}$/.test(raw)) return null;
  const n = Number(raw);
  return n >= min && n <= 4294967295 ? n : null;
}

/**
 * Dev mode only (docs/plans/delver.md, Stage 1): `delverSeed=S&delverFloor=F` asks the Map Editor to open Floor F (from 1) of seed S
 * (from 0, up to 4294967295) as a generated Delver Floor. Both are needed, as whole numbers in digits; null without `dev=1`
 * or with either missing or bad. With `delverPiece=cross`, `uphill` or `spiral` too (Stage 7f) the Floor is dealt with every Hall rolled for that set
 * piece (`piece`); any other value is left out.
 */
export function devDelverFloor(search: string = location.search, hash: string = location.hash): { seed: number; floor: number; piece?: 'cross' | 'uphill' | 'spiral' | 'room'; room?: string; prisoner?: true; hall?: FreeHallShape; passage?: 'angled' } | null {
  if (!devMode(search, hash)) return null;
  const params = query(search, hash);
  const seed = whole(params, 'delverSeed', 0);
  const floor = whole(params, 'delverFloor', 1);
  const piece = params.get('delverPiece');
  if (seed === null || floor === null) return null;
  // Stage 7g: `delverPiece=room&delverRoom=<name>` deals every Hall where it fits that drawn room (without `delverRoom`, any of them).
  const room = params.get('delverRoom');
  // docs/plans/prisoner.md: `delverPrisoner=1` rolls the Floor for a Prisoner Hall (never the first Floor or a Boss Floor).
  // Free Brushes, Stages 11a to 11c: `delverHall=octagon` (or `round`, `cavern`) deals every Hall that may take a shape that one where it fits.
  const hall = FREE_HALL_SHAPES.find((v) => v === params.get('delverHall'));
  // Stage 12: `delverPassage=angled` turns every L Passage angled where it fits.
  const passage = params.get('delverPassage') === 'angled' ? { passage: 'angled' as const } : {};
  const prisoner = { ...(params.get('delverPrisoner') === '1' ? { prisoner: true as const } : {}), ...(hall ? { hall } : {}), ...passage };
  if (piece === 'room') return room && /^[A-Za-z0-9-]+$/.test(room) ? { seed, floor, piece, room, ...prisoner } : { seed, floor, piece, ...prisoner };
  return piece === 'cross' || piece === 'uphill' || piece === 'spiral' ? { seed, floor, piece, ...prisoner } : { seed, floor, ...prisoner };
}

/** Dev mode only (docs/plans/delver.md, Stage 7g): `room=<name>` opens that bundled dungeon room in the Map Editor, and `roomcheck=1` checks it at once. */
export function devRoom(search: string = location.search, hash: string = location.hash): { name: string; check: boolean } | null {
  if (!devMode(search, hash)) return null;
  const params = query(search, hash);
  const name = params.get('room');
  if (!name || !/^[A-Za-z0-9-]+$/.test(name)) return null;
  return { name, check: params.get('roomcheck') === '1' };
}

/** Dev mode only: `aiwalk=1` in the Map Editor walks the AI over the map it opens (with `delverSeed`, the Floor) once it is checked. */
export function devAiWalk(search: string = location.search, hash: string = location.hash): boolean {
  return devMode(search, hash) && query(search, hash).get('aiwalk') === '1';
}

/**
 * Dev mode only (docs/plans/delver.md, Stage 4): `delverStart=F` (a whole number from 1) starts a solo Run on Floor F instead of Floor 1
 * (`MatchOptions.delverStart`; the sim refuses one past the last Floor). Nothing without `dev=1` or with a bad value.
 */
export function devDelverStart(search: string = location.search, hash: string = location.hash): { delverStart?: number } {
  if (!devMode(search, hash)) return {};
  const floor = whole(query(search, hash), 'delverStart', 1);
  return floor === null ? {} : { delverStart: floor };
}

/**
 * Dev mode only (docs/plans/prisoner.md, Stage 4): `prisoner=1` plays the game with every Floor that may hold a Prisoner Hall (not Floor 1, not
 * a Boss Floor) rolled for one (`onlyPrisoner`), to see the cage and the Companion in a Run. Solo only: a peer without it builds other Floors.
 * False without `dev=1`.
 */
export function devPrisoner(search: string = location.search, hash: string = location.hash): boolean {
  return devMode(search, hash) && query(search, hash).get('prisoner') === '1';
}

/**
 * Dev mode only (docs/plans/delver-giants.md): `giant=1` plays the game with every Floor rolled for a giant (`onlyGiant`; it still stands only where a
 * great Hall fits it). Solo only: a peer without it deals other Soldiers. False without `dev=1`.
 */
export function devGiant(search: string = location.search, hash: string = location.hash): boolean {
  return devMode(search, hash) && query(search, hash).get('giant') === '1';
}

/**
 * Dev mode only (docs/plans/delver.md, Stage 5): `immortal=1` keeps every living Team 0 Fighter of a solo Delver Run at its max HP after each
 * Tick (`playerVsAi`'s `immortal`), so a playtest or a screenshot Run reaches the later Floors, the Boss Floors and the Victory on the shipped
 * Tuning. The Simulation's rules and the Tuning are untouched. False without `dev=1`.
 */
export function devImmortal(search: string = location.search, hash: string = location.hash): boolean {
  return devMode(search, hash) && query(search, hash).get('immortal') === '1';
}

/**
 * Dev mode only (docs/plans/delver-xp.md, Stage 3): `xp=N` starts a solo Delver Run with N XP earned (`playerVsAi`'s `xp`), and `atFire=1` stands the
 * player's Fighter at the start Floor's first Rest fire (`atFire`; with `delverStart` on an even Floor), so the Upgrades tab can be tried and
 * screenshotted without fighting to a fire. `atCage=1` stands it in front of the start Floor's Prisoner Hall's cage instead (docs/plans/prisoner.md;
 * with `prisoner=1&delverStart=2`, say), and `atGiant=1` a few metres in front of its giant, when it has one (docs/plans/delver-giants.md; with `giant=1`). `atMirror=1` stands the party just short of the
 * zone before its magic mirror (docs/plans/mirror.md; with `delverStart=5`). A playtest harness: it edits the Run's start state once, offline; the Simulation's rules and the Tuning
 * are untouched. Nothing without `dev=1`.
 */
export function devRunXp(search: string = location.search, hash: string = location.hash): { xp?: number; atFire?: boolean; atCage?: boolean; atGiant?: boolean; atMirror?: boolean } {
  if (!devMode(search, hash)) return {};
  const params = query(search, hash);
  const xp = whole(params, 'xp', 0);
  return { ...(xp !== null && { xp }), ...(params.get('atFire') === '1' && { atFire: true }), ...(params.get('atCage') === '1' && { atCage: true }), ...(params.get('atGiant') === '1' && { atGiant: true }), ...(params.get('atMirror') === '1' && { atMirror: true }) };
}

/**
 * Dev mode only: `speed=N` (1 to 16) runs a solo Match's Ticks N times as fast per frame, for a headless playtest whose frames are slow
 * (the game loop only; the Simulation's rules are untouched, and a Delver Run's fade between Floors still plays at 1×). 1 without `dev=1`.
 */
export function devSpeed(search: string = location.search, hash: string = location.hash): number {
  if (!devMode(search, hash)) return 1;
  const n = whole(query(search, hash), 'speed', 1);
  return n === null ? 1 : Math.min(16, n);
}
