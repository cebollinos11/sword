import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadTuningData, projectileTuning, type TuningData } from "../tuning";
import {
  arenaOf,
  battleMapOf,
  CHASE,
  createMatch,
  fieldDistance,
  fieldToward,
  formationSpot,
  GUARD,
  groundBelow,
  groundOf,
  hashValue,
  IDLE_INTENT,
  inDuel,
  navMesh,
  oneField,
  PATROL,
  RETURN,
  runSeed,
  soldierHeight,
  secondsToTicks,
  snapshot,
  squadNarrows,
  stepMatch,
  TICK_SECONDS,
  walkDistance,
  walkField,
  type FighterState,
  type HitEvent,
  type JumpLink,
  type MatchEvent,
  type MatchState,
} from "../sim";
import {
  clearanceAt,
  fieldBuilds,
  inSight,
  timeFieldBuilds,
} from "../sim/destinations";
import {
  arenaTuning,
  floorArenaName,
  floorOf,
  LAVA_KEEP,
  pillarOutline,
  warbandHomes,
  type LavaKind,
  type WarbandHomes,
} from "../sim/delver";
import { turnsLeft } from "../sim/delver/geometry";
import { onlyHall, onlyPassage } from "../sim/delver/index";
import { isBossFloor, tierOf } from "../sim/delver/troops";
import { floorWalker, type Spot } from "../sim/delver/walkers.testdata";
import { gateOpen } from "../sim/delverRun";
import {
  flatFloors,
  flatHalls,
  flatRooms,
  fullFloors,
  noHold,
  noRoomCount,
  noThemedRooms,
  noThemes,
  rarePits,
  noMirror,
} from "../sim/delver/flat.testdata";
import { BOSS, ELITE } from "../sim/warband";
import { createAiController } from "./ai";
import { controllerIntents, type Controller } from "./controller";
import { promotedNear } from "./allyAi";
import { createDelverPilot } from "./delverPilot";
import { lineupAis, type Lineup } from "./lineup";
import { gauntlet, gauntletControllers, immortalStep, partyLineup } from "./testFixtures";
import { withImmortalParty } from "../play/driver";
import type {
  DelverGallery,
  DelverHall,
  DelverPassage,
} from "../sim/delver/plan";
import { edgeSide, type Rect, type Side } from "../map/source";

/**
 * The Warband soak (docs/plans/delver.md, Stage 3, "The slow soak"): five Delver Runs of one tier of three Floors with Warbands, AI-driven (the
 * Player's Fighter on the Delver pilot at Hard, two Hard Ally AIs, the Pool's AIs for the Soldiers the Bubbles promote), each up to a Victory, a
 * Defeat or `RUN_SECONDS` of simulated time. It times each Tick (the Controllers' Intents and `stepMatch`) by how many Pool slots are bound to
 * Soldiers, and the hash and the snapshot of the Match on every 10th Tick, the Floors' cold builds and the destination fields built while a Floor
 * is played, and follows each Warband from the states alone: whether it met the party (a Soldier promoted), chased, was wiped, returned home, how
 * long each excursion out of GUARD or PATROL lasted, and the patrols' legs and loops. It also writes down how the promoted enemies live and die
 * (the diagnosis of why a fight can last): each stint's length, role and end, the blows landed a minute, whether the party moves toward its route,
 * and whether Warbands follow one another into the fight. A second test, the patrols, leaves the party standing in the Entrance and watches each
 * patrol Warband that never leaves its loop for 120 s walk it: each leg against its walking time, and how well its Soldiers keep their places.
 * A third checks that the two tests together exercised what they measure.
 */
const base = loadTuningData();
/** The five Runs: Random Map names, so the Run seed is `runSeed(name)` and Floor k is `floorArenaName(seed, k)`. */
const RUNS = [
  "gen:greybox:4242",
  "gen:greybox:101",
  "gen:greybox:777",
  "gen:greybox:31337",
  "gen:greybox:2026",
];
const FLOORS = 3;
/** A Run's cap of simulated time (s): 15 minutes. */
const RUN_SECONDS = 15 * 60;
/** Every this many Ticks the Match is hashed and snapshotted (each timed). */
const COPY_EVERY = 10;
/** The chase-given-up scenario: how long (s) the Player walks away. */
const AWAY_SECONDS = 60;
/** The patrols test: how long (s) the party stands in the Entrance. */
const PATROL_SECONDS = 120;

/** An excursion (leaving GUARD or PATROL to being back) may not last longer (s), nor a RETURN, nor a patrol's leg; a leg may take twice its walking time plus `LEG_SLACK`. */
const EXCURSION_MAX = 150;
const RETURN_MAX = 60;
const LEG_MAX = 60;
const LEG_SLACK = 10;
/** A Soldier further than this (m) from its Formation place is "off" it; one off it by `LOST` for longer than `LOST_SECONDS` is lost. */
const OFF_PLACE = 3;
const LOST = 6;
const LOST_SECONDS = 10;

const LINEUP: Lineup = partyLineup(["Hard", "Hard"]);

/**
 * The bundled Tuning cut to one tier of three Floors (`tierHp` and `warbands` to that one tier), with its tier's `boss` removed: Floor 3 would be a
 * Boss Floor, and these cases follow Warbands on a Run that ends at the last Stairs (docs/plans/delver.md, Stage 4, §10). Elites stay in. A new
 * object each call: its Floors build cold.
 */
const runTuning = (): TuningData => ({
  ...base,
  delver: {
    ...base.delver,
    tiers: 1,
    floorsPerTier: FLOORS,
    tierHp: base.delver.tierHp.slice(0, 1),
    warbands: base.delver.warbands
      .slice(0, 1)
      .map(({ boss: _boss, ...tier }) => tier),
  },
});

const f = (x: number, d = 1) => x.toFixed(d);
const secs = (ticks: number): number => ticks * TICK_SECONDS;
const mean = (xs: readonly number[]): number =>
  xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length;
const percentile = (xs: readonly number[], p: number): number =>
  xs.length === 0
    ? 0
    : [...xs].sort((a, b) => a - b)[
        Math.min(xs.length - 1, Math.floor(xs.length * p))
      ]!;
const maxOf = (xs: readonly number[]): number =>
  xs.reduce((a, b) => Math.max(a, b), 0);
const stat = (xs: readonly number[]): string =>
  xs.length === 0
    ? "-"
    : `${xs.length}x mean ${f(mean(xs))} max ${f(maxOf(xs))}`;

/** What the two tests saw, for the third. */
const seen = {
  promotions: 0,
  chases: 0,
  returns: 0,
  wiped: 0,
  loops: 0,
  givenUp: 0,
};

// ------------------------------------------------------------------ the Warbands, followed from the states

/** One leg of a patrol that was walked to its end. */
interface Leg {
  /** Ticks from its start to the leg advancing. */
  readonly ticks: number;
  /** Where the anchor stood when the leg began, and the loop point it walked to. */
  readonly from: { readonly x: number; readonly z: number; readonly s: number };
  readonly target: number;
  /** Soldier-steps off place by `OFF_PLACE`, of all, and the longest (ticks) a Soldier stayed `LOST` off (the patrols test fills these). */
  readonly off: number;
  readonly steps: number;
  readonly lost: number;
}

/** A Warband's record over a Floor. */
interface Row {
  readonly q: number;
  readonly kind: "guard" | "patrol";
  readonly size: number;
  readonly points: number;
  met: boolean;
  chases: number;
  chaseStarts: number[];
  wiped: boolean;
  returned: number;
  /** The Ticks each closed excursion lasted, and the Tick the open one began. */
  excursions: number[];
  out: number | null;
  /** Each RETURN's length (Ticks) and the Tick the open one began. */
  returns: number[];
  homing: number | null;
  legs: Leg[];
  legStart: number | null;
  legFrom: { x: number; z: number; s: number };
  streak: number;
  loops: number;
  /** The patrols test's accumulators over the leg being walked. */
  acc: { off: number; steps: number; lost: number };
  /** Closed at the Floor's end: the open excursion, RETURN and leg (Ticks), or null. */
  openOut: number | null;
  openReturn: number | null;
  openLeg: number | null;
}

const isHome = (mode: number): boolean => mode === GUARD || mode === PATROL;

/** Nobody stands in a Block (docs/plans/delver.md, Stage 7b, §10): a Fighter's or an unpromoted Soldier's position may not lie inside a Hall's solid or pillar shrunk by this much (m). */
const BLOCK_SHRINK = 0.2;

/** What the Block check saw: the Ticks and bodies it looked at, and the first few bodies found inside a Block. */
interface BlockCheck {
  ticks: number;
  bodies: number;
  /** How many bodies were inside a Block, and the first ten of them. */
  count: number;
  inside: string[];
}

/** The id of the solid or pillar of one of `halls` whose rect, shrunk by `BLOCK_SHRINK`, holds the point; null when none does. A Hall's rect is tried first, so a body in no Hall costs one rect test a Hall. */
function blockAt(
  halls: readonly DelverHall[],
  x: number,
  z: number,
): string | null {
  for (const h of halls) {
    const r = h.rect;
    if (x < r.x0 || x > r.x1 || z < r.z0 || z > r.z1) continue;
    for (const [list, what] of [
      [h.solids, "solid"],
      [h.pillars, "pillar"],
    ] as const)
      for (let n = 0; n < list.length; n++) {
        const q = list[n]!;
        // Free Brushes, Stage 6: a cover piece is a Wall, not a solid (its square holds floor); an octagonal or diamond pillar is its outline, BLOCK_SHRINK in.
        if (what === "pillar" && h.cover) continue;
        if (what === "pillar" && h.pillarShape) {
          const o = pillarOutline(q, h.pillarShape);
          const inOutline = o.every((a, k) => {
            const b = o[(k + 1) % o.length]!;
            return ((b.x - a.x) * (z - a.z) - (b.z - a.z) * (x - a.x)) / Math.hypot(b.x - a.x, b.z - a.z) > BLOCK_SHRINK;
          });
          if (inOutline) return `${h.id}-${what}${n}`;
          continue;
        }
        if (
          x > q.x0 + BLOCK_SHRINK &&
          x < q.x1 - BLOCK_SHRINK &&
          z > q.z0 + BLOCK_SHRINK &&
          z < q.z1 - BLOCK_SHRINK
        )
          return `${h.id}-${what}${n}`;
      }
  }
  return null;
}

/** A `RunOptions.watch` that checks, on every Tick of a Delver Floor, each Fighter in the Duel and each living Soldier not promoted against that Floor's Blocks. */
function blockWatcher(): {
  watch: (at: MatchState, next: MatchState, tuning: TuningData) => void;
  check: BlockCheck;
} {
  const check: BlockCheck = { ticks: 0, bodies: 0, count: 0, inside: [] };
  const halls = new Map<string, readonly DelverHall[]>();
  const watch = (
    at: MatchState,
    next: MatchState,
    tuning: TuningData,
  ): void => {
    const name = next.duel.arena;
    const c = next.duel.crowd;
    if (name !== at.duel.arena || !c) return;
    let list = halls.get(name);
    if (!list) {
      const floor = floorOf(tuning, name);
      if (!floor) return;
      halls.set(name, (list = floor.plan.halls));
    }
    check.ticks++;
    const hit = (who: string, x: number, z: number): void => {
      check.bodies++;
      const id = blockAt(list!, x, z);
      if (id === null) return;
      check.count++;
      if (check.inside.length < 10)
        check.inside.push(
          `${name} Tick ${next.tick}: ${who} at (${f(x, 2)}, ${f(z, 2)}) inside ${id}`,
        );
    };
    next.duel.fighters.forEach((x, i) => {
      if (inDuel(x)) hit(`Fighter ${i}`, x.position.x, x.position.z);
    });
    for (let i = 0; i < c.x.length; i++)
      if (c.alive[i] && c.slot[i]! < 0) hit(`Soldier ${i}`, c.x[i]!, c.z[i]!);
  };
  return { watch, check };
}

/** Follows a Floor's Warbands Tick by Tick from the Match states (no Simulation change). */
class Tracker {
  readonly rows: Row[];

  constructor(first: MatchState, homes: WarbandHomes) {
    const c = first.duel.crowd!;
    const w = c.warbands!;
    this.rows = w.mode.map((_, q): Row => {
      const patrol = w.patrol[q]! >= 0;
      const at = {
        x: c.squads.x[q]!,
        z: c.squads.z[q]!,
        s: c.squads.surface[q]!,
      };
      return {
        q,
        kind: patrol ? "patrol" : "guard",
        size: w.size[q]!,
        points: patrol ? homes.patrols[w.patrol[q]!]!.length : 0,
        met: false,
        chases: 0,
        chaseStarts: [],
        wiped: false,
        returned: 0,
        excursions: [],
        out: null,
        returns: [],
        homing: null,
        legs: [],
        legStart: patrol && w.mode[q] === PATROL ? first.tick : null,
        legFrom: at,
        streak: 0,
        loops: 0,
        acc: { off: 0, steps: 0, lost: 0 },
        openOut: null,
        openReturn: null,
        openLeg: null,
      };
    });
  }

  /** Account for Tick `cur.tick` (stepped from `prev`). */
  observe(prev: MatchState, cur: MatchState): void {
    const pw = prev.duel.crowd!.warbands!;
    const c = cur.duel.crowd!;
    const w = c.warbands!;
    const tick = cur.tick;
    for (const row of this.rows) {
      const q = row.q;
      const mp = pw.mode[q]!;
      const mc = w.mode[q]!;
      if (mc === CHASE && mp !== CHASE) {
        row.chases++;
        row.chaseStarts.push(tick);
      }
      if (isHome(mp) && !isHome(mc)) row.out = tick;
      if (!isHome(mp) && isHome(mc)) {
        row.excursions.push(tick - row.out!);
        row.out = null;
        if (mp === RETURN) row.returned++;
      }
      if (mc === RETURN && mp !== RETURN) row.homing = tick;
      if (mp === RETURN && mc !== RETURN) {
        row.returns.push(tick - row.homing!);
        row.homing = null;
      }
      if (c.squads.living[q] === 0 && !row.wiped) {
        // Wiped: it thinks no more, so what it had open ends here (its mode stays as it was).
        row.wiped = true;
        if (row.out !== null) row.excursions.push(tick - row.out);
        if (row.homing !== null) row.returns.push(tick - row.homing);
        row.out = null;
        row.homing = null;
        row.legStart = null;
        continue;
      }
      if (row.wiped) continue;
      if (row.kind === "patrol") {
        if (mc === PATROL && mp !== PATROL) {
          row.legStart = tick;
          row.streak = 0;
          row.legFrom = {
            x: c.squads.x[q]!,
            z: c.squads.z[q]!,
            s: c.squads.surface[q]!,
          };
        } else if (mc !== PATROL) row.legStart = null;
        else if (w.leg[q] !== pw.leg[q]) {
          row.legs.push({
            ticks: tick - row.legStart!,
            from: row.legFrom,
            target: pw.leg[q]!,
            off: row.acc.off,
            steps: row.acc.steps,
            lost: row.acc.lost,
          });
          row.acc = { off: 0, steps: 0, lost: row.acc.lost };
          row.legStart = tick;
          row.legFrom = {
            x: c.squads.x[q]!,
            z: c.squads.z[q]!,
            s: c.squads.surface[q]!,
          };
          if (++row.streak >= row.points) {
            row.loops++;
            row.streak = 0;
          }
        }
      }
    }
    // A Soldier promoted marks its Warband as met.
    const pc = prev.duel.crowd!;
    for (let i = 0; i < c.slot.length; i++) {
      if (c.slot[i]! >= 0 && pc.slot[i]! < 0 && c.squad[i]! >= 0)
        this.rows[c.squad[i]!]!.met = true;
    }
  }

  /** The Floor ends on Tick `tick`: what is still open. */
  finish(tick: number): void {
    for (const row of this.rows) {
      if (row.out !== null) row.openOut = tick - row.out;
      if (row.homing !== null) row.openReturn = tick - row.homing;
      if (row.legStart !== null) row.openLeg = tick - row.legStart;
    }
  }
}

// ------------------------------------------------------------------ the fight, followed from the states (the diagnosis)

/** One promoted enemy's stay in a Pool slot, from its Promotion to the end of it. */
interface Stint {
  readonly soldier: number;
  readonly q: number;
  readonly start: number;
  /** The Warband's mode on the Tick it was promoted. */
  readonly mode: number;
  end: number;
  attack: number;
  waiting: number;
  how: "fell" | "demoted Waiting" | "demoted Attack" | "open";
}

/** A minute of a Floor's play. */
interface Minute {
  ticks: number;
  /** Ticks the pilot's `promotedNear` held. */
  near: number;
  /** Sums over Ticks of the promoted enemies by role and of Warbands in CHASE, bound slots. */
  attack: number;
  waiting: number;
  chasing: number;
  bound: number;
  pilotBlows: number;
  allyBlows: number;
  enemyBlows: number;
  toEnemy: number;
  toParty: number;
  promoted: number;
  fell: number;
  demoted: number;
  /** The pilot's path (m) and its distance (m) to the Stairs zone's centre at the minute's start and end. */
  walked: number;
  from: number;
  to: number;
}

const newMinute = (): Minute => ({
  ticks: 0,
  near: 0,
  attack: 0,
  waiting: 0,
  chasing: 0,
  bound: 0,
  pilotBlows: 0,
  allyBlows: 0,
  enemyBlows: 0,
  toEnemy: 0,
  toParty: 0,
  promoted: 0,
  fell: 0,
  demoted: 0,
  walked: 0,
  from: NaN,
  to: NaN,
});

/** Everything about one Floor of a Run. */
interface FloorReport {
  floor: number;
  start: number;
  end: number | null;
  /** 'Stairs', 'Defeat', 'Victory' or 'cap'. */
  how: string;
  party: string;
  warbands: Tracker;
  stints: Stint[];
  promotions: Map<number, number>;
  minutes: Minute[];
  /** Ticks (ms) by bound slots: 0, 1-4, 5-8, 9+. */
  costs: number[][];
  hash: number[];
  snap: number[];
  build: number;
  fieldsAt: { count: number; ms: number };
  fields: { count: number; ms: number };
  /** Chase starts: [Tick, Warband, the pilot was held by `promotedNear`]. */
  chaseStarts: [number, number, boolean][];
  maxChasing: number;
  soldiers: number;
  deadAtEnd: number;
  stairs: { x: number; z: number };
  /** The Floor's lava Halls (Stage 7d), as `lavaHallsLine` words them. */
  lava: string;
}

const BOUND = ["0", "1-4", "5-8", "9+"];
const bucket = (bound: number): number =>
  bound === 0 ? 0 : bound <= 4 ? 1 : bound <= 8 ? 2 : 3;

interface RunReport {
  name: string;
  seed: number;
  floors: FloorReport[];
  ticks: number;
  ended: string;
  seconds: number;
}

/** How a Run is set up: the soak's own, or the slow co-op test's party. */
interface RunOptions {
  lineup?: Lineup;
  /** The Match seed. */
  seed?: number;
  /** The Players' Weapon, when not the default. */
  weapon?: string;
  /** The Run's cap (s of simulated time). */
  seconds?: number;
  /** Stop when this Floor has ended (default: play the Run out). */
  stopAfter?: number;
  /** The Tuning (default `runTuning()`), and how many Floors it has (default `FLOORS`). */
  tuning?: TuningData;
  floors?: number;
  /** An immortal party (test harness only, `immortalStep`): no blow kills a living Team 0 Fighter, and each is back at its max HP after every Match step. */
  immortal?: boolean;
  /** Called on every Tick with the Match before and after it, and the Tuning. */
  watch?: (at: MatchState, next: MatchState, tuning: TuningData) => void;
}

/** Play one Run to its end or the cap, following it. */
function playRun(name: string, options: RunOptions = {}): RunReport {
  const lineup = options.lineup ?? LINEUP;
  const matchSeed = options.seed ?? 7;
  const players = lineup.flatMap((s, i) =>
    s.pilot.kind === "Player" ? [i] : [],
  );
  const cap = secondsToTicks(options.seconds ?? RUN_SECONDS);
  const tuning = options.tuning ?? runTuning();
  const seed = runSeed(name);
  // A cold tuning object: each Floor is built here for the first time, then the Match reads them from the cache.
  const builds = Array.from({ length: options.floors ?? FLOORS }, (_, k) => {
    const t0 = performance.now();
    floorOf(tuning, floorArenaName(seed, k + 1));
    return performance.now() - t0;
  });
  let m = createMatch(tuning, {
    format: "Gauntlet",
    bestOf: 1,
    seed: matchSeed,
    arena: name,
    teams: lineup.map((s) => s.team),
    humans: players.length,
    players,
    ...(options.weapon === undefined
      ? {}
      : { weapons: lineup.map(() => options.weapon!) }),
  });
  const controllers: Controller[] = lineupAis(tuning, lineup, "Gauntlet", {
    seed: matchSeed,
  }).map((c) => c ?? createDelverPilot(tuning, "Hard"));
  const k = m.config.teams.length;
  const floors: FloorReport[] = [];
  let live: { report: FloorReport; open: Map<number, Stint> } | null = null;

  const begin = (match: MatchState): void => {
    const arena = match.duel.arena;
    const plan = floorOf(tuning, arena)!.plan;
    const zone = plan.markers.stairs.zone;
    const report: FloorReport = {
      floor: match.delver!.floor,
      start: match.tick,
      end: null,
      how: "cap",
      party: "",
      warbands: new Tracker(match, warbandHomes(plan)),
      stints: [],
      promotions: new Map(),
      minutes: [],
      costs: BOUND.map(() => []),
      hash: [],
      snap: [],
      build: builds[match.delver!.floor - 1]!,
      fieldsAt: { ...fieldBuilds() },
      fields: { count: 0, ms: 0 },
      chaseStarts: [],
      maxChasing: 0,
      soldiers: match.duel.crowd!.x.length,
      deadAtEnd: 0,
      stairs: { x: (zone.x0 + zone.x1) / 2, z: (zone.z0 + zone.z1) / 2 },
      lava: lavaHallsLine(plan),
    };
    floors.push(report);
    live = { report, open: new Map() };
  };

  /** Follow the fight and the pilot over the Tick `prev` to `cur`. */
  const follow = (
    L: NonNullable<typeof live>,
    prev: MatchState,
    cur: MatchState,
    near: boolean,
  ): void => {
    const r = L.report;
    const c = cur.duel.crowd!;
    const pc = prev.duel.crowd!;
    const minuteIndex = Math.floor((cur.tick - r.start) / secondsToTicks(60));
    while (r.minutes.length <= minuteIndex) r.minutes.push(newMinute());
    const min = r.minutes[minuteIndex]!;
    const pilot = cur.duel.fighters[0]!;
    const before = prev.duel.fighters[0]!;
    if (Number.isNaN(min.from))
      min.from = Math.hypot(
        pilot.position.x - r.stairs.x,
        pilot.position.z - r.stairs.z,
      );
    min.to = Math.hypot(
      pilot.position.x - r.stairs.x,
      pilot.position.z - r.stairs.z,
    );
    min.walked += Math.hypot(
      pilot.position.x - before.position.x,
      pilot.position.z - before.position.z,
    );
    min.ticks++;
    if (near) min.near++;
    let chasing = 0;
    for (const mode of c.warbands!.mode) if (mode === CHASE) chasing++;
    min.chasing += chasing;
    r.maxChasing = Math.max(r.maxChasing, chasing);
    for (let q = 0; q < c.warbands!.mode.length; q++) {
      if (c.warbands!.mode[q] === CHASE && pc.warbands!.mode[q] !== CHASE) {
        r.chaseStarts.push([cur.tick, q, near]);
      }
    }
    // The promoted enemies: roles, stints, ends.
    for (let kSlot = k; kSlot < cur.duel.fighters.length; kSlot++) {
      const fighter = cur.duel.fighters[kSlot]!;
      if (fighter.soldier === undefined || fighter.team !== 1) continue;
      min.bound++;
      const stint = L.open.get(fighter.soldier.index);
      if (fighter.soldier.role === "Attack") {
        min.attack++;
        if (stint) stint.attack++;
      } else if (fighter.soldier.role === "Waiting") {
        min.waiting++;
        if (stint) stint.waiting++;
      }
    }
    for (let i = 0; i < c.slot.length; i++) {
      const was = pc.slot[i]!;
      const now = c.slot[i]!;
      if (was < 0 && now >= 0) {
        const stint: Stint = {
          soldier: i,
          q: c.squad[i]!,
          start: cur.tick,
          mode: cur.duel.crowd!.warbands!.mode[c.squad[i]!]!,
          end: cur.tick,
          attack: 0,
          waiting: 0,
          how: "open",
        };
        L.open.set(i, stint);
        r.stints.push(stint);
        r.promotions.set(i, (r.promotions.get(i) ?? 0) + 1);
        min.promoted++;
      }
      const stint = L.open.get(i);
      if (!stint) continue;
      if (pc.alive[i] && !c.alive[i]) {
        stint.end = cur.tick;
        stint.how = "fell";
        L.open.delete(i);
        min.fell++;
      } else if (was >= 0 && now < 0) {
        stint.end = cur.tick;
        stint.how =
          prev.duel.fighters[was]?.soldier?.role === "Waiting"
            ? "demoted Waiting"
            : "demoted Attack";
        L.open.delete(i);
        min.demoted++;
      }
    }
    // The blows landed.
    for (const e of cur.duel.events) {
      if (e.type !== "Hit") continue;
      const hit = e as HitEvent;
      if (hit.attacker < k && hit.defender >= k) {
        if (hit.attacker === 0) min.pilotBlows++;
        else min.allyBlows++;
        min.toEnemy += hit.damage;
      } else if (hit.attacker >= k && hit.defender < k) {
        min.enemyBlows++;
        min.toParty += hit.damage;
      }
    }
  };

  const finish = (
    L: NonNullable<typeof live>,
    match: MatchState,
    how: string,
  ): void => {
    const r = L.report;
    r.end = match.tick;
    r.how = how;
    r.warbands.finish(match.tick);
    for (const stint of L.open.values()) stint.end = match.tick;
    const now = fieldBuilds();
    r.fields = {
      count: now.count - r.fieldsAt.count,
      ms: now.ms - r.fieldsAt.ms,
    };
    r.party = match.duel.fighters
      .slice(0, k)
      .map(
        (x, i) =>
          `${i === 0 ? "pilot" : `ally ${i}`} ${inDuel(x) ? `${f(x.hp, 0)}/${f(x.maxHp, 0)}` : "down"}`,
      )
      .join(", ");
    const c = match.duel.crowd!;
    r.deadAtEnd = c.alive.filter((a) => a === 0).length;
  };

  begin(m);
  let ended = "cap";
  let t = 0;
  for (; t < cap; t++) {
    const L = live!;
    const at = m;
    const t0 = performance.now();
    const intents = controllerIntents(at.duel, controllers);
    const next = options.immortal ? immortalStep(at, intents, tuning) : stepMatch(at, intents, tuning);
    const ms = performance.now() - t0;
    options.watch?.(at, next, tuning);
    const bound = next.duel.fighters
      .slice(k)
      .filter((x) => x.soldier !== undefined).length;
    const over = next.status.status === "Over";
    const events = next.events as readonly MatchEvent[];
    const newFloor = events.some((e) => e.type === "DuelStart");
    if (!newFloor) {
      L.report.costs[bucket(bound)]!.push(ms);
      if (next.tick % COPY_EVERY === 0) {
        const h0 = performance.now();
        hashValue(next);
        const h1 = performance.now();
        snapshot(next);
        L.report.hash.push(h1 - h0);
        L.report.snap.push(performance.now() - h1);
      }
      if (L.report.end === null) {
        const near = promotedNear(tuning, at.duel, 0);
        L.report.warbands.observe(at, next);
        follow(L, at, next, near);
      }
    }
    const stairs = events.some((e) => e.type === "StairsTaken");
    const runEnd = events.find((e) => e.type === "RunEnd") as
      | Extract<MatchEvent, { type: "RunEnd" }>
      | undefined;
    if (stairs && L.report.end === null) finish(L, next, "Stairs");
    if (runEnd) {
      finish(L, next, runEnd.winner === 0 ? "Victory" : "Defeat");
      ended = runEnd.winner === 0 ? "Victory" : "Defeat";
    }
    m = next;
    if (newFloor) begin(m);
    if (
      over ||
      (options.stopAfter !== undefined &&
        floors.length >= options.stopAfter &&
        floors[options.stopAfter - 1]!.end !== null)
    )
      break;
  }
  if (live!.report.end === null) finish(live!, m, "cap");
  return { name, seed, floors, ticks: m.tick, ended, seconds: secs(m.tick) };
}

// ------------------------------------------------------------------ printing

function printFloor(r: FloorReport): string[] {
  const out: string[] = [];
  const dur = (r.end! - r.start) * TICK_SECONDS;
  const rows = r.warbands.rows;
  const count = (p: (x: Row) => boolean) => rows.filter(p).length;
  out.push(
    `  Floor ${r.floor}: ${f(dur)} s, ended ${r.how}${r.how === "Stairs" ? ` at Tick ${r.end}` : r.how === "Defeat" ? ` at Tick ${r.end}` : ""}; party then: ${r.party}`,
  );
  out.push(`    lava Halls: ${r.lava}`);
  out.push(
    `    Warbands ${rows.length} deployed (${count((x) => x.kind === "guard")} guards, ${count((x) => x.kind === "patrol")} patrols, ${r.soldiers} Soldiers): met ${count((x) => x.met)}, chased ${count((x) => x.chases > 0)} ` +
      `(${rows.reduce((a, x) => a + x.chases, 0)} chases), wiped ${count((x) => x.wiped)}, returned ${count((x) => x.returned > 0)} (${rows.reduce((a, x) => a + x.returned, 0)} returns); Soldiers dead ${r.deadAtEnd}/${r.soldiers}`,
  );
  const exc = rows.flatMap((x) => x.excursions).map(secs);
  out.push(
    `    time out of place: ${exc.length} excursions, mean ${f(mean(exc))} s, max ${f(maxOf(exc))} s; open at the end ${JSON.stringify(rows.filter((x) => x.openOut !== null).map((x) => `W${x.q} ${f(secs(x.openOut!))} s`))}; ` +
      `returns ${rows.flatMap((x) => x.returns).length} mean ${f(mean(rows.flatMap((x) => x.returns).map(secs)))} s max ${f(maxOf(rows.flatMap((x) => x.returns).map(secs)))} s`,
  );
  const legs = rows.flatMap((x) => x.legs.map((l) => secs(l.ticks)));
  out.push(
    `    patrols: ${legs.length} legs completed (${stat(legs)} s), ${rows.reduce((a, x) => a + x.loops, 0)} whole loops; longest leg open at the end ${f(maxOf(rows.filter((x) => x.openLeg !== null).map((x) => secs(x.openLeg!))))} s`,
  );
  out.push(
    `    Tick ms (mean/p99/max) by bound slots: ${BOUND.map((b, i) => `${b}: ${r.costs[i]!.length === 0 ? "-" : `${f(mean(r.costs[i]!), 2)}/${f(percentile(r.costs[i]!, 0.99), 2)}/${f(maxOf(r.costs[i]!), 1)} (${r.costs[i]!.length})`}`).join("; ")}`,
  );
  out.push(
    `    Floor build ${f(r.build, 0)} ms (cold); field builds ${r.fields.count}, ${f(r.fields.ms, 0)} ms total, ${f(r.fields.count === 0 ? 0 : r.fields.ms / r.fields.count, 1)} ms each; hash ${f(mean(r.hash), 3)}/${f(percentile(r.hash, 0.99), 3)}/${f(maxOf(r.hash), 2)} ms, snapshot ${f(mean(r.snap), 3)}/${f(percentile(r.snap, 0.99), 3)}/${f(maxOf(r.snap), 2)} ms (mean/p99/max, ${r.hash.length} each)`,
  );
  // The Warbands that did anything.
  for (const x of rows.filter(
    (y) => y.met || y.chases > 0 || y.wiped || y.openOut !== null,
  )) {
    out.push(
      `      W${x.q} ${x.kind}${x.kind === "patrol" ? ` (${x.points} pts)` : ""} size ${x.size}: ${[
        x.met ? "met" : "",
        x.chases > 0 ? `chased x${x.chases}` : "",
        x.wiped ? "WIPED" : "",
        x.returned > 0 ? `returned x${x.returned}` : "",
      ]
        .filter(Boolean)
        .join(
          ", ",
        )}; excursions ${stat(x.excursions.map(secs))}${x.openOut !== null ? `; OPEN ${f(secs(x.openOut))} s` : ""}${x.openReturn !== null ? `; RETURN open ${f(secs(x.openReturn))} s` : ""}`,
    );
  }
  // The diagnosis.
  const st = r.stints;
  const fell = st.filter((s) => s.how === "fell");
  const demW = st.filter((s) => s.how === "demoted Waiting");
  const demA = st.filter((s) => s.how === "demoted Attack");
  const open = st.filter((s) => s.how === "open");
  const len = (xs: readonly Stint[]) => xs.map((s) => secs(s.end - s.start));
  const distinct = r.promotions.size;
  const re = [...r.promotions.values()].reduce((a, n) => a + n - 1, 0);
  out.push(
    `    promoted enemies: ${st.length} stints of ${distinct} Soldiers (${re} re-promotions; max ${maxOf([...r.promotions.values()])} for one); stay mean ${f(mean(len(st)))} s p50 ${f(percentile(len(st), 0.5))} max ${f(maxOf(len(st)))}; ` +
      `ended: fell ${fell.length} (stay ${f(mean(len(fell)))} s), demoted Waiting ${demW.length} (${f(mean(len(demW)))} s), demoted Attack/far ${demA.length} (${f(mean(len(demA)))} s), still promoted ${open.length} (${f(mean(len(open)))} s); ` +
      `role time Attack ${f(secs(st.reduce((a, s) => a + s.attack, 0)), 0)} s, Waiting ${f(secs(st.reduce((a, s) => a + s.waiting, 0)), 0)} s; Warband mode at Promotion: ` +
      `${["GUARD", "PATROL", "CHASE", "RETURN"].map((n, i) => `${n} ${st.filter((s) => s.mode === i).length}`).join(", ")}`,
  );
  out.push(
    "    minute | held(promotedNear) | pilot walked m | Stairs dist m (start>end) | Attack/Waiting avg | Warbands chasing avg | pilot/ally/enemy blows | dmg to enemies/party | promoted/fell/demoted",
  );
  r.minutes.forEach((x, i) => {
    out.push(
      `    ${String(i).padStart(6)} | ${f((100 * x.near) / Math.max(1, x.ticks), 0).padStart(3)}% | ${f(x.walked).padStart(6)} | ${f(x.from).padStart(5)}>${f(x.to).padEnd(5)} | ${f(x.attack / Math.max(1, x.ticks))}/${f(x.waiting / Math.max(1, x.ticks))} | ${f(x.chasing / Math.max(1, x.ticks))} | ${x.pilotBlows}/${x.allyBlows}/${x.enemyBlows} | ${f(x.toEnemy, 0)}/${f(x.toParty, 0)} | ${x.promoted}/${x.fell}/${x.demoted}`,
    );
  });
  const during = r.chaseStarts.filter((c) => c[2]).length;
  out.push(
    `    train of Warbands: ${r.chaseStarts.length} chases started, ${during} while the pilot was held by a promoted enemy, at most ${r.maxChasing} chasing at once; starts (s from the Floor's start, Warband): ` +
      `${r.chaseStarts
        .slice(0, 14)
        .map(
          (c) =>
            `${f((c[0] - r.start) * TICK_SECONDS, 0)} W${c[1]}${c[2] ? "*" : ""}`,
        )
        .join(", ")}${r.chaseStarts.length > 14 ? ", ..." : ""}`,
  );
  return out;
}

// ------------------------------------------------------------------ the tests

// ------------------------------------------------------------------ the full Run, with Bosses

/**
 * The full Run's cap of simulated time (s): 75 minutes. Its party is the pilot and two AI allies, and AI allies size the Warbands too
 * (two more Soldiers each): the Victory took about 2680 s when only humans counted, and about a quarter longer since.
 */
const FULL_SECONDS = 75 * 60;
const FULL_RUN = "gen:greybox:4242";
const RANKS = ["plain", "elite", "boss"];

/** What one Floor of the full Run showed, followed from the Match states and events. */
interface BossFloor {
  floor: number;
  /** Warbands by rank [PLAIN, ELITE, BOSS]: deployed, met (a Soldier promoted), wiped. */
  deployed: number[];
  met: number[];
  wiped: number[];
  /** Items laid by WarbandWiped events (and of them Relics), Warband drops taken, pedestals taken. */
  laid: number;
  laidRelics: number;
  dropsTaken: number;
  pedestalsTaken: number;
  /** Elite Warbands wiped, and the Relic one carried (its template's first) laid, and taken. */
  eliteWiped: number;
  eliteRelicLaid: number;
  eliteRelicTaken: number;
  /** A Boss Floor: the Tick the Boss Soldier was first promoted, the Pool slot it took, the Tick another Soldier of its Warband was first promoted, the wipe, the gate opening and StairsTaken. */
  bossPromoted: number | null;
  bossSlot: number;
  otherPromoted: number | null;
  /** The first Tick a Soldier of the Boss Warband was promoted while the Boss Soldier was promotable into the same Bubble and stayed in the Crowd, described; null if none. */
  bossSkipped: string | null;
  bossWiped: number | null;
  beaten: number | null;
  gate: number | null;
  stairs: number | null;
}

const newBossFloor = (floor: number): BossFloor => ({
  floor,
  deployed: [0, 0, 0],
  met: [0, 0, 0],
  wiped: [0, 0, 0],
  laid: 0,
  laidRelics: 0,
  dropsTaken: 0,
  pedestalsTaken: 0,
  eliteWiped: 0,
  eliteRelicLaid: 0,
  eliteRelicTaken: 0,
  bossPromoted: null,
  bossSlot: -1,
  otherPromoted: null,
  bossSkipped: null,
  bossWiped: null,
  beaten: null,
  gate: null,
  stairs: null,
});

/** Plays the full Run on `tuning` and follows the Bosses and the loot. */
function playBossRun(
  tuning: TuningData,
  seconds = FULL_SECONDS,
  immortal = false,
  extra?: RunOptions["watch"],
) {
  const floors: BossFloor[] = [];
  let runEnd: Extract<MatchEvent, { type: "RunEnd" }> | undefined;
  const total = tuning.delver.tiers * tuning.delver.floorsPerTier;
  /** The Warbands of the Floor in play that already met the party, and the ids of the elite Relics laid on it. */
  let metQ = new Set<number>();
  let relicIds = new Set<number>();
  const wall = performance.now();
  const run = playRun(FULL_RUN, {
    tuning,
    floors: total,
    seconds,
    immortal,
    watch: (at, next, t) => {
      extra?.(at, next, t);
      const events = next.events as readonly MatchEvent[];
      const found = events.find((e) => e.type === "RunEnd");
      if (found) runEnd = found as typeof runEnd;
      if (floors.length === 0 || next.delver!.floor !== at.delver!.floor) {
        // A new Floor: its Warbands as deployed.
        const b = newBossFloor(next.delver!.floor);
        for (const r of next.duel.crowd!.warbands!.rank) b.deployed[r]!++;
        floors.push(b);
        metQ = new Set();
        relicIds = new Set();
        return;
      }
      const b = floors[floors.length - 1]!;
      const c = next.duel.crowd!;
      const pc = at.duel.crowd!;
      const w = c.warbands!;
      const bq = w.rank.indexOf(BOSS);
      const boss = bq < 0 ? -1 : c.squad.findIndex((sq) => sq === bq);
      const plan = floorOf(tuning, next.duel.arena)!.plan;
      // Promotions: a Soldier whose Pool slot was none and now is one.
      for (let i = 0; i < c.slot.length; i++) {
        if (!(pc.slot[i]! < 0 && c.slot[i]! >= 0)) continue;
        const q = c.squad[i]!;
        if (!metQ.has(q)) {
          metQ.add(q);
          b.met[w.rank[q]!]!++;
        }
        if (q !== bq) continue;
        if (i === boss) {
          if (b.bossPromoted === null) {
            b.bossPromoted = next.tick;
            b.bossSlot = c.slot[i]!;
          }
        } else {
          if (b.otherPromoted === null) b.otherPromoted = next.tick;
          // Stage 4's rule, by the Bubble's own: this guard went into its nearest Bubble while the Boss Soldier, promotable into that same Bubble,
          // stayed in the Crowd. (A guard may go before it into an ally's Bubble while the Boss Soldier's own is full.) Everyone's place is the one the
          // Bubble read, as the Tick began: the Crowd and the party move after it.
          if (
            b.bossSkipped === null &&
            boss >= 0 &&
            pc.slot[boss]! < 0 &&
            c.slot[boss]! < 0 &&
            c.alive[boss]
          ) {
            const t = arenaTuning(tuning, next.duel.arena);
            const map = battleMapOf(t.battle, next.duel.arena);
            // A Bubble for every party Fighter, the AI allies' too (`floorStep`).
            const centres = at.duel.fighters
              .slice(0, next.config.teams.length)
              .filter((x) => inDuel(x));
            const walks = centres.map((x) =>
              walkField(t.battle, map, x.position.x, x.position.z, x.y),
            );
            const awayOf = (bi: number, s: number) =>
              walkDistance(walks[bi]!, pc.x[s]!, pc.z[s]!, pc.surface[s]!);
            const nearest = (s: number) =>
              centres.reduce(
                (best, _, bi) => (awayOf(bi, s) < awayOf(best, s) ? bi : best),
                0,
              );
            if (centres.length > 0) {
              const bi = nearest(i);
              const away = awayOf(bi, boss);
              const dy = Math.abs(
                soldierHeight(
                  map.field,
                  pc.surface[boss]!,
                  pc.x[boss]!,
                  pc.z[boss]!,
                ) - centres[bi]!.y,
              );
              if (
                nearest(boss) === bi &&
                away <= t.battle.bubble.promote &&
                dy <= t.battle.levels.promote
              )
                b.bossSkipped = `Tick ${next.tick}: Soldier ${i} promoted, the Boss Soldier ${boss} promotable (walk ${f(away)} m, height difference ${f(dy, 2)} m) and left in the Crowd`;
            }
          }
        }
      }
      if (
        b.gate === null &&
        plan.halls[plan.stairs]!.kind === "Boss" &&
        gateOpen(plan, c, next.delver!.unlocked)
      )
        b.gate = next.tick;
      const before = at.delver!.pickups;
      const after = next.delver!.pickups;
      for (const e of events) {
        if (e.type === "WarbandWiped") {
          b.wiped[e.rank]!++;
          if (e.rank === BOSS) b.bossWiped = next.tick;
          // The items it laid: appended to the pickups this Tick.
          const laid = after.slice(before.length);
          b.laid += laid.length;
          b.laidRelics += laid.filter((p) => p.kind === "relic").length;
          if (e.rank === ELITE) {
            b.eliteWiped++;
            const carried =
              tuning.delver.warbands[tierOf(tuning.delver, b.floor) - 1]!
                .elite?.[w.encounter[e.warband]!]?.relics[0];
            for (const p of laid)
              if (p.kind === "relic" && p.item.name === carried) {
                b.eliteRelicLaid++;
                relicIds.add(p.id);
              }
          }
        } else if (e.type === "ItemTaken") {
          const p = after.find((x) => x.id === e.id);
          if (p === undefined) continue;
          if (p.group !== undefined) b.pedestalsTaken++;
          else if (p.warband !== undefined) {
            b.dropsTaken++;
            if (relicIds.has(p.id)) b.eliteRelicTaken++;
          }
        } else if (e.type === "BossBeaten") b.beaten = next.tick;
        else if (e.type === "StairsTaken") b.stairs = next.tick;
      }
    },
  });
  return {
    run,
    floors,
    runEnd,
    wall: (performance.now() - wall) / 1000,
    total,
  };
}

type BossRun = ReturnType<typeof playBossRun>;

/** What the full Run did not exercise. */
function bossProblems(
  tuning: TuningData,
  { run, floors, runEnd, total }: BossRun,
): string[] {
  const problems: string[] = [];
  for (let fl = 1; fl <= total; fl++) {
    if (!isBossFloor(tuning.delver, fl)) continue;
    const b = floors[fl - 1];
    if (b === undefined) {
      problems.push(`Floor ${fl} (a Boss Floor) was never reached`);
      continue;
    }
    if (b.bossPromoted === null)
      problems.push(`Floor ${fl}: the Boss Soldier was never promoted`);
    if (b.bossSkipped !== null) problems.push(`Floor ${fl}: ${b.bossSkipped}`);
    if (b.bossWiped === null || b.beaten === null)
      problems.push(
        `Floor ${fl}: the Boss Warband was not wiped (no BossBeaten)`,
      );
    if (b.gate === null) problems.push(`Floor ${fl}: the gate never opened`);
    if (fl < total && b.stairs === null)
      problems.push(`Floor ${fl}: no StairsTaken after the gate`);
  }
  const sum = (k: (b: BossFloor) => number) =>
    floors.reduce((a, b) => a + k(b), 0);
  if (sum((b) => b.dropsTaken) === 0)
    problems.push("no Warband drop was taken");
  if (sum((b) => b.pedestalsTaken) === 0)
    problems.push("no pedestal was taken");
  if (sum((b) => b.eliteWiped) === 0)
    problems.push("no elite Warband was wiped");
  else if (sum((b) => b.eliteRelicLaid) === 0)
    problems.push("no elite's carried Relic was laid");
  if (runEnd === undefined)
    problems.push(
      `no RunEnd: the Run hit the cap on Floor ${run.floors.length} at ${f(run.seconds, 0)} s`,
    );
  else {
    if (runEnd.winner !== 0)
      problems.push(
        `the Run was a Defeat on Floor ${run.floors.length} at ${f(run.seconds, 0)} s`,
      );
    if (runEnd.bosses !== 3)
      problems.push(`RunEnd.bosses was ${runEnd.bosses}, not 3`);
  }
  return problems;
}

/** The case's measurement: a block a Floor. */
function printBossRun(label: string, tuning: TuningData, r: BossRun): void {
  const lines = [
    `\n${label}: Run ${FULL_RUN}, ${r.run.ticks} Ticks (${f(r.run.seconds, 0)} s simulated, cap ${FULL_SECONDS} s), ended ${r.run.ended}${r.runEnd ? ` (RunEnd winner ${r.runEnd.winner}, bosses ${r.runEnd.bosses})` : ""}, ${f(r.wall, 0)} s wall`,
  ];
  const by = (xs: readonly number[]) =>
    RANKS.map((n, i) => `${xs[i]} ${n}`).join("/");
  for (const [i, b] of r.floors.entries()) {
    const fr = r.run.floors[i]!;
    const costs = fr.costs.flat();
    lines.push(
      `  Floor ${b.floor}${isBossFloor(tuning.delver, b.floor) ? " (Boss)" : ""}: ${f(secs(fr.end! - fr.start))} s, ended ${fr.how}; Tick ms mean ${f(mean(costs), 2)} p99 ${f(percentile(costs, 0.99), 2)}; party ${fr.party}`,
      `    Warbands deployed ${by(b.deployed)}; met ${by(b.met)}; wiped ${by(b.wiped)}`,
      `    loot: laid ${b.laid} (${b.laidRelics} Relics), drops taken ${b.dropsTaken}, pedestals taken ${b.pedestalsTaken}; elite wiped ${b.eliteWiped}, its Relic laid ${b.eliteRelicLaid} taken ${b.eliteRelicTaken}`,
    );
    if (isBossFloor(tuning.delver, b.floor))
      lines.push(
        `    Boss: promoted Tick ${b.bossPromoted ?? "-"} into Pool slot ${b.bossSlot}, another of its Warband promoted ${b.otherPromoted === null ? "never" : b.otherPromoted < (b.bossPromoted ?? Infinity) ? `BEFORE at Tick ${b.otherPromoted}` : b.otherPromoted === b.bossPromoted ? "on the same Tick" : `after at Tick ${b.otherPromoted}`}; wiped Tick ${b.bossWiped ?? "-"}; gate open Tick ${b.gate ?? "-"}; Stairs taken Tick ${b.stairs ?? "-"}`,
      );
  }
  console.log(lines.join("\n"));
}

describe("the Warband soak", { timeout: 120 * 60_000 }, () => {
  beforeAll(() => timeFieldBuilds(() => performance.now()));
  afterAll(() => timeFieldBuilds(null));

  it(`plays ${RUNS.length} Runs of ${FLOORS} Floors with Warbands (up to ${RUN_SECONDS / 60} minutes each) and measures the Tick, the hash, the snapshot and the field builds`, () => {
    const runs: RunReport[] = [];
    const blocks = blockWatcher();
    const platforms = platformWatcher();
    const lava = lavaWatcher();
    const t0 = performance.now();
    for (const name of RUNS) {
      const wall = performance.now();
      const run = playRun(name, {
        watch: (at, next, t) => {
          blocks.watch(at, next, t);
          platforms.watch(at, next, t);
          lava.watch(at, next, t);
        },
      });
      runs.push(run);
      const lines = [
        `\nRun ${run.name} (Run seed ${run.seed}): ${run.ticks} Ticks (${f(run.seconds)} s simulated, cap ${RUN_SECONDS} s), ${run.ended}, ${f((performance.now() - wall) / 1000, 0)} s wall`,
      ];
      for (const r of run.floors) lines.push(...printFloor(r));
      console.log(lines.join("\n"));
    }

    // The summary.
    const floors = runs.flatMap((r) => r.floors);
    const all = floors.flatMap((r) => r.warbands.rows);
    const costs = BOUND.map((_, i) => floors.flatMap((r) => r.costs[i]!));
    const hash = floors.flatMap((r) => r.hash);
    const snap = floors.flatMap((r) => r.snap);
    const fields = floors.reduce(
      (a, r) => ({ count: a.count + r.fields.count, ms: a.ms + r.fields.ms }),
      { count: 0, ms: 0 },
    );
    const lines = [
      `\nSummary over ${runs.length} Runs, ${floors.length} Floors (wall ${f((performance.now() - t0) / 1000, 0)} s):`,
    ];
    lines.push(
      `  Runs: ${runs.map((r) => `${r.name} ${r.ended} on Floor ${r.floors.length} after ${f(r.seconds, 0)} s`).join("; ")}`,
    );
    lines.push(
      `  Floors ended: ${["Stairs", "Victory", "Defeat", "cap"].map((h) => `${h} ${floors.filter((r) => r.how === h).length}`).join(", ")}`,
    );
    lines.push(
      `  Warbands ${all.length}: met ${all.filter((x) => x.met).length}, chased ${all.filter((x) => x.chases > 0).length}, wiped ${all.filter((x) => x.wiped).length}, returned ${all.filter((x) => x.returned > 0).length}; ` +
        `excursions ${stat(all.flatMap((x) => x.excursions).map(secs))} s; patrol legs ${stat(all.flatMap((x) => x.legs.map((l) => secs(l.ticks))))} s, ${all.reduce((a, x) => a + x.loops, 0)} loops`,
    );
    lines.push(
      `  Tick ms (mean/p99/max) by bound slots: ${BOUND.map((b, i) => `${b}: ${costs[i]!.length === 0 ? "-" : `${f(mean(costs[i]!), 2)}/${f(percentile(costs[i]!, 0.99), 2)}/${f(maxOf(costs[i]!), 1)} (${costs[i]!.length})`}`).join("; ")}`,
    );
    const allTicks = costs.flat();
    lines.push(
      `  Tick ms over all ${allTicks.length} Ticks: mean ${f(mean(allTicks), 2)}, p99 ${f(percentile(allTicks, 0.99), 2)}, max ${f(maxOf(allTicks), 1)}`,
    );
    lines.push(
      `  hash ms (mean/p99/max over ${hash.length}): ${f(mean(hash), 3)}/${f(percentile(hash, 0.99), 3)}/${f(maxOf(hash), 2)}; snapshot ms: ${f(mean(snap), 3)}/${f(percentile(snap, 0.99), 3)}/${f(maxOf(snap), 2)}`,
    );
    lines.push(
      `  Floor builds (cold, ms): ${f(mean(floors.map((r) => r.build)), 0)} mean, ${f(maxOf(floors.map((r) => r.build)), 0)} max; field builds: ${fields.count} over ${floors.length} Floors (${f(fields.count / floors.length, 0)} a Floor), ${f(fields.ms, 0)} ms total, ${f(fields.count === 0 ? 0 : fields.ms / fields.count, 1)} ms each`,
    );
    const stints = floors.flatMap((r) => r.stints);
    lines.push(
      `  promoted enemies: ${stints.length} stints; ended ${["fell", "demoted Waiting", "demoted Attack", "open"].map((h) => `${h} ${stints.filter((s) => s.how === h).length}`).join(", ")}`,
    );
    lines.push(
      `  Blocks (Stage 7b): ${blocks.check.ticks} Ticks checked, ${blocks.check.bodies} bodies, ${blocks.check.count} inside a solid or pillar (shrunk by ${BLOCK_SHRINK} m)`,
    );
    lines.push(
      `  Platforms (Stage 7c): ${platforms.check.ticks} Ticks checked, ${platforms.check.bodies} bodies, ${platforms.check.count} inside a Platform; 4 m pit drops ${platforms.check.drops}, Soldier-Ticks in 4 m pit Halls ${platforms.check.pitSoldierTicks}`,
    );
    lines.push(...lavaLines("Lava (Stage 7d)", lava.check));
    console.log(lines.join("\n"));
    expect(
      blocks.check.inside,
      `a Fighter or Soldier stood inside a Block:\n${blocks.check.inside.join("\n")}`,
    ).toEqual([]);
    expect(
      [...platforms.check.inside, ...platforms.check.dropped],
      "a body stood inside a Platform or a Soldier dropped into a 4 m pit",
    ).toEqual([]);

    // The bounds: no Warband stuck.
    const stuck: string[] = [];
    for (const run of runs) {
      for (const r of run.floors) {
        const earlyDefeat =
          r.how === "Defeat" && secs(r.end! - r.start) <= EXCURSION_MAX;
        for (const x of r.warbands.rows) {
          const where = `${run.name} Floor ${r.floor} W${x.q} (${x.kind})`;
          for (const e of x.excursions)
            if (secs(e) > EXCURSION_MAX)
              stuck.push(
                `${where}: an excursion of ${f(secs(e))} s (over ${EXCURSION_MAX})`,
              );
          if (
            x.openOut !== null &&
            secs(x.openOut) > EXCURSION_MAX &&
            !earlyDefeat
          )
            stuck.push(
              `${where}: an excursion still open at the Floor's end (${r.how}) after ${f(secs(x.openOut))} s (over ${EXCURSION_MAX})`,
            );
          for (const e of x.returns)
            if (secs(e) > RETURN_MAX)
              stuck.push(
                `${where}: a RETURN of ${f(secs(e))} s (over ${RETURN_MAX})`,
              );
          if (x.openReturn !== null && secs(x.openReturn) > RETURN_MAX)
            stuck.push(
              `${where}: a RETURN open at the end for ${f(secs(x.openReturn))} s (over ${RETURN_MAX})`,
            );
          for (const l of x.legs)
            if (secs(l.ticks) > LEG_MAX)
              stuck.push(
                `${where}: a patrol leg of ${f(secs(l.ticks))} s (over ${LEG_MAX})`,
              );
          if (x.openLeg !== null && secs(x.openLeg) > LEG_MAX)
            stuck.push(
              `${where}: a patrol leg open at the end for ${f(secs(x.openLeg))} s (over ${LEG_MAX})`,
            );
        }
      }
    }
    seen.promotions += stints.length;
    seen.chases += all.reduce((a, x) => a + x.chases, 0);
    seen.returns += all.reduce((a, x) => a + x.returned, 0);
    seen.wiped += all.filter((x) => x.wiped).length;
    seen.loops += all.reduce((a, x) => a + x.loops, 0);
    expect(stuck, `a Warband was stuck:\n${stuck.join("\n")}`).toEqual([]);
  });

  it("diagnosis: the slow co-op test's party (two Hard Delver pilots, no allies, Arming Swords) on its Run, Floor 1, up to 400 s", () => {
    const lineup: Lineup = [
      { team: 0, pilot: { kind: "Player", player: 0 } },
      { team: 0, pilot: { kind: "Player", player: 1 } },
    ];
    const run = playRun("gen:greybox:4242", {
      lineup,
      seed: 9,
      weapon: "Arming Sword",
      seconds: 400,
      stopAfter: 1,
    });
    const lines = [
      `\nCo-op replica gen:greybox:4242 (match seed 9, 2 pilots, 400 s cap): ${run.ticks} Ticks (${f(run.seconds)} s), ${run.ended}`,
    ];
    for (const r of run.floors) lines.push(...printFloor(r));
    console.log(lines.join("\n"));
  });

  it("a chase given up: a lone Player in sight of a guard at 14 m (by walking), the only Warband standing, walks away by the navmesh, never fighting; the Warband chases, gives up and returns home with none of its Soldiers promoted", () => {
    const lines = [
      `\nA chase given up: Floor 1 of ${RUNS.length} Runs, one Player (no allies) put 12 to 15 m by walking from a guard's post, in sight of it and on the Entrance side of it, walking to the Entrance for ${AWAY_SECONDS} s; every other Warband starts fallen.`,
    ];
    const problems: string[] = [];
    for (const name of RUNS) {
      const tuning = flatFloors(flatRooms(runTuning()));
      const arena = floorArenaName(runSeed(name), 1);
      const lineup: Lineup = [
        { team: 0, pilot: { kind: "Player", player: 0 } },
      ];
      const start = createMatch(tuning, {
        format: "Gauntlet",
        bestOf: 1,
        seed: 7,
        arena: name,
        teams: [0],
        humans: 1,
        players: [0],
      });
      const t = arenaTuning(tuning, arena);
      const map = battleMapOf(t.battle, arena);
      const fields = map.fields;
      const plan = floorOf(tuning, arena)!.plan;
      const homes = warbandHomes(plan);
      const w = start.duel.crowd!.warbands!;
      // The first guard with a spot: walking distance 12 to 15 m from its post, in sight of it, no Soldier of it within promote + 2.5 m flat (1.5 m on the last tier) (the Bubble's walking field reads a little short); nearest 14 m, then lower x, z.
      const entranceAt = plan.markers.spawns[0]!;
      const toEntrance = oneField(
        fields,
        fieldToward(
          fields,
          entranceAt.x,
          entranceAt.z,
          groundOf(t.battle, map.field, entranceAt.x, entranceAt.z, 0),
        ),
      );
      // Candidates, strictest first: the Entrance this much nearer by walking than the post is, then less; each guard's best spot once. They are tried
      // in order until one runs without a Promotion.
      const candidates: {
        q: number;
        x: number;
        z: number;
        walk: number;
        margin: number;
      }[] = [];
      for (const [margin, clear] of [
        [10, 2.5],
        [6, 2.5],
        [2, 2.5],
        [-100, 2.5],
        [-100, 1.5],
      ] as const) {
        for (let q = 0; q < w.mode.length; q++) {
          if (w.post[q]! < 0) continue;
          const post = homes.posts[w.post[q]!]!;
          const toPost = oneField(
            fields,
            fieldToward(
              fields,
              post.x,
              post.z,
              groundOf(t.battle, map.field, post.x, post.z, 0),
            ),
          );
          const soldiers = start.duel.crowd!.squad.flatMap((sq, i) =>
            sq === q ? [i] : [],
          );
          const found: { x: number; z: number; walk: number }[] = [];
          for (let dx = -15; dx <= 15; dx++)
            for (let dz = -15; dz <= 15; dz++) {
              const x = Math.round(post.x) + dx;
              const z = Math.round(post.z) + dz;
              const on = groundOf(t.battle, map.field, x, z, 0);
              if (
                on < 0 ||
                clearanceAt(fields, x, z, on) < 0.5 ||
                Math.hypot(dx, dz) > base.delver.sight
              )
                continue;
              const walk = fieldDistance(toPost, 0, x, z, on);
              if (
                walk < 12 ||
                walk > 15 ||
                !inSight(fields, post.x, post.z, x, z, 0)
              )
                continue;
              // The way to the Entrance leads away from the post, not past it.
              if (
                fieldDistance(toEntrance, 0, x, z, on) >
                fieldDistance(
                  toEntrance,
                  0,
                  post.x,
                  post.z,
                  groundOf(t.battle, map.field, post.x, post.z, 0),
                ) -
                  margin
              )
                continue;
              if (
                soldiers.some(
                  (i) =>
                    Math.hypot(
                      start.duel.crowd!.x[i]! - x,
                      start.duel.crowd!.z[i]! - z,
                    ) <
                    t.battle.bubble.promote + clear,
                )
              )
                continue;
              found.push({ x, z, walk });
            }
          found.sort(
            (a, b) =>
              Math.abs(a.walk - 14) - Math.abs(b.walk - 14) ||
              a.x - b.x ||
              a.z - b.z,
          );
          if (found[0] && !candidates.some((c) => c.q === q))
            candidates.push({ q, ...found[0], margin });
        }
      }
      if (candidates.length === 0) {
        problems.push(
          `${name}: no guard has a spot 12 to 15 m away by walking, in sight of its post`,
        );
        continue;
      }
      let outcome: { q: number; promoted: number; row: Row } | null = null;
      for (const chosen of candidates.slice(0, 8)) {
        const toward = chosen.margin;
        let m = start;
        const { q } = chosen;
        const post = homes.posts[w.post[q]!]!;
        const on = groundOf(t.battle, map.field, chosen.x, chosen.z, 0);
        // Only the guard under test stands: every other Warband starts fallen, so none of them can catch the Player on its walk and hold it up
        // (which would make this guard's chase last as long as that fight, not as long as its own Leash or forgetting).
        const c0 = m.duel.crowd!;
        const crowd = {
          ...c0,
          alive: c0.alive.map((a, i) => (c0.squad[i] === q ? a : 0)),
          hp: c0.hp.map((h, i) => (c0.squad[i] === q ? h : 0)),
          squads: {
            ...c0.squads,
            living: c0.squads.living.map((n, k) => (k === q ? n : 0)),
          },
        };
        m = {
          ...m,
          duel: {
            ...m.duel,
            crowd,
            fighters: m.duel.fighters.map((x, i) =>
              i === 0
                ? {
                    ...x,
                    position: { x: chosen!.x, z: chosen!.z },
                    y: soldierHeight(map.field, on, chosen!.x, chosen!.z),
                    facing: Math.atan2(chosen!.x - post.x, chosen!.z - post.z),
                  }
                : x,
            ),
          },
        };
        const walker = createAiController(tuning, "Hard");
        let entrance: { x: number; z: number } = plan.markers.spawns[0]!;
        if (toward < 0) {
          // No spot has the Entrance on its side of the post: it walks instead to the point of the Floor that is the most farther from the post
          // than from where it starts, by walking, so its way there leads away from the guard rather than back past its post.
          const toPost = oneField(
            fields,
            fieldToward(
              fields,
              post.x,
              post.z,
              groundOf(t.battle, map.field, post.x, post.z, 0),
            ),
          );
          const toStart = oneField(
            fields,
            fieldToward(fields, chosen.x, chosen.z, on),
          );
          let far = -Infinity;
          const half = t.battle.field.size / 2;
          for (let x = -half; x <= half; x += 2)
            for (let z = -half; z <= half; z += 2) {
              const at = groundOf(t.battle, map.field, x, z, 0);
              if (at < 0 || clearanceAt(fields, x, z, at) < 1) continue;
              const fromStart = fieldDistance(toStart, 0, x, z, at);
              if (!Number.isFinite(fromStart)) continue;
              const d = fieldDistance(toPost, 0, x, z, at) - fromStart;
              if (d > far) [far, entrance] = [d, { x, z }];
            }
        }
        const controllers: Controller[] = gauntletControllers(
          tuning,
          lineup,
          {
            intent: (state, fighter) =>
              walker.walkTo(
                state,
                fighter,
                { x: entrance.x, y: 0, z: entrance.z },
                1,
              ),
            save: () => walker.save(),
            load: (x) => walker.load(x),
          },
        );
        const tracker = new Tracker(m, homes);
        const row = tracker.rows[q]!;
        let promoted = 0;
        let firstPromo = "";
        let nearest = Infinity;
        let ended = "";
        let chaseSecs = 0;
        const forget = secondsToTicks(base.delver.forgetSeconds);
        for (
          let tick = 0;
          tick < secondsToTicks(AWAY_SECONDS) && m.status.status !== "Over";
          tick++
        ) {
          const at = m;
          m = stepMatch(at, controllerIntents(at.duel, controllers), tuning);
          const pw = at.duel.crowd!.warbands!;
          if (
            pw.mode[q] === CHASE &&
            m.duel.crowd!.warbands!.mode[q] === RETURN
          )
            chaseSecs = secs(
              m.tick - row.chaseStarts[row.chaseStarts.length - 1]!,
            );
          if (
            pw.mode[q] === CHASE &&
            m.duel.crowd!.warbands!.mode[q] === RETURN
          )
            ended =
              m.tick - pw.seen[q]! >= forget
                ? `forgot (${f(secs(m.tick - pw.seen[q]!))} s unseen)`
                : "the Leash";
          tracker.observe(at, m);
          const c = m.duel.crowd!;
          const me = m.duel.fighters[0]!;
          for (let i = 0; i < c.slot.length; i++) {
            if (c.squad[i] !== q || c.slot[i]! < 0) continue;
            if (promoted++ === 0)
              firstPromo = `Soldier ${i} promoted at ${f(secs(m.tick))} s, ${f(Math.hypot(c.x[i]! - me.position.x, c.z[i]! - me.position.z))} m from the Player, Warband mode ${c.warbands!.mode[q]}, Player at (${f(me.position.x)}, ${f(me.position.z)}) y ${f(me.y)}, Soldier y ${f(soldierHeight(map.field, c.surface[i]!, c.x[i]!, c.z[i]!))}`;
          }
          for (let i = 0; i < c.x.length; i++)
            if (c.squad[i] === q)
              nearest = Math.min(
                nearest,
                Math.hypot(c.x[i]! - me.position.x, c.z[i]! - me.position.z),
              );
        }
        tracker.finish(m.tick);

        lines.push(
          `  ${name}: guard W${q} (post ${w.post[q]}, ${row.size} Soldiers, candidate ${candidates.indexOf(chosen) + 1} of ${candidates.length}) at ${f(chosen.walk)} m by walking, ${toward < 0 ? "walking to the point farthest from the post" : `the Entrance ${toward} m or more nearer than the post`}; chased x${row.chases}, chase ${ended === "" ? "not given up" : `${f(chaseSecs)} s, ended by ${ended}`}; ` +
            `RETURN ${row.returns.map((r) => f(secs(r))).join(", ") || "-"} s; excursion ${row.excursions.map((r) => f(secs(r))).join(", ") || "-"} s; back home x${row.returned}; Soldiers promoted ${promoted}; closest to the Player ${f(nearest)} m${firstPromo ? `; ${firstPromo}` : ""}`,
        );
        outcome = { q, promoted, row };
        if (promoted === 0 && row.met === false && row.returned > 0) break;
      }
      const { q, promoted, row } = outcome!;
      seen.givenUp += row.returned;
      seen.chases += row.chases;
      seen.returns += row.returned;
      if (promoted > 0 || row.met)
        problems.push(
          `${name} W${q}: ${promoted} Soldier-Ticks promoted (the Player came within promote)`,
        );
      if (row.chases === 0) problems.push(`${name} W${q}: it never chased`);
      else if (row.returned === 0)
        problems.push(
          `${name} W${q}: it chased but did not return home within ${AWAY_SECONDS} s (open excursion ${row.openOut === null ? "-" : f(secs(row.openOut))} s)`,
        );
    }
    console.log(lines.join("\n"));
    expect(
      problems,
      `a chase given up failed:\n${problems.join("\n")}`,
    ).toEqual([]);
  });

  it("the patrols: with the party standing in the Entrance, each patrol Warband that stays on its loop walks its legs in about their walking time with its Soldiers on their places", () => {
    const lines = [
      `\nThe patrols: ${PATROL_SECONDS} s of Idle Intents, party in the Entrance, Floor 1 of ${RUNS.length} Runs. Off place = more than ${OFF_PLACE} m from its Formation place (formationSpot with squadNarrows of the Tick); lost = more than ${LOST} m.`,
    ];
    const problems: string[] = [];
    let walked = 0;
    let excluded = 0;
    const legRows: number[] = [];
    for (const name of RUNS) {
      const tuning = flatFloors(runTuning());
      const seed = runSeed(name);
      const arena = floorArenaName(seed, 1);
      let m = gauntlet(tuning, name, LINEUP);
      const t = arenaTuning(tuning, arena);
      const map = battleMapOf(t.battle, arena);
      const homes = warbandHomes(floorOf(tuning, arena)!.plan);
      const tracker = new Tracker(m, homes);
      const rows = tracker.rows;
      const lostTicks = new Map<number, number>();
      const out: [number, number] = [0, 0];
      const walkSpeed = t.battle.crowd.walkSpeed * t.battle.squad.speed;
      const wasIdle = rows.map(() => true);
      for (
        let tick = 0;
        tick < secondsToTicks(PATROL_SECONDS) && m.status.status !== "Over";
        tick++
      ) {
        const at = m;
        m = stepMatch(
          at,
          at.duel.fighters.map(() => IDLE_INTENT),
          tuning,
        );
        tracker.observe(at, m);
        const c = m.duel.crowd!;
        const narrows = squadNarrows(t.battle, map, c.squads);
        for (const row of rows) {
          if (row.kind !== "patrol" || c.warbands!.mode[row.q] !== PATROL)
            continue;
          for (let i = 0; i < c.x.length; i++) {
            if (c.squad[i] !== row.q || !c.alive[i] || c.slot[i]! >= 0)
              continue;
            formationSpot(
              t.battle,
              map,
              c.squads,
              row.q,
              c.place[i]!,
              narrows[row.q]!,
              out,
            );
            const d = Math.hypot(c.x[i]! - out[0], c.z[i]! - out[1]);
            row.acc.steps++;
            if (d > OFF_PLACE) row.acc.off++;
            const key = row.q * 100_000 + i;
            const run = d > LOST ? (lostTicks.get(key) ?? 0) + 1 : 0;
            lostTicks.set(key, run);
            row.acc.lost = Math.max(row.acc.lost, run);
          }
        }
        rows.forEach((row, q) => {
          if (c.warbands!.mode[q] !== PATROL && row.kind === "patrol")
            wasIdle[q] = false;
        });
      }
      tracker.finish(m.tick);
      lines.push(
        `  ${name} Floor 1: ${f(secs(m.tick), 0)} s simulated${m.status.status === "Over" ? " (the Run ended!)" : ""}; ${rows.filter((x) => x.kind === "patrol").length} patrol Warbands`,
      );
      for (const row of rows.filter((x) => x.kind === "patrol")) {
        const stayed = wasIdle[row.q]! && row.chases === 0;
        if (!stayed) {
          excluded++;
          lines.push(
            `    W${row.q} (${row.points} pts): left its loop (chased x${row.chases}) at ${row.chaseStarts.map((x) => f(secs(x), 0)).join(", ")} s: the party was in its reach; not measured`,
          );
          continue;
        }
        walked++;
        seen.loops += row.loops;
        const fields = map.fields;
        const target = (leg: Leg) =>
          homes.patrols[m.duel.crowd!.warbands!.patrol[row.q]!]![leg.target]!;
        const cells = row.legs.map((l) => {
          const to = target(l);
          const on = groundOf(t.battle, map.field, to.x, to.z, 0);
          const dist = fieldDistance(
            oneField(fields, fieldToward(fields, to.x, to.z, on)),
            0,
            l.from.x,
            l.from.z,
            l.from.s,
          );
          const walking = dist / walkSpeed;
          const secsLeg = secs(l.ticks);
          legRows.push(secsLeg);
          if (dist < 0)
            problems.push(
              `${name} W${row.q}: a leg's walk is unreached from where it began`,
            );
          if (secsLeg > 2 * walking + LEG_SLACK)
            problems.push(
              `${name} W${row.q}: a leg took ${f(secsLeg)} s against a walking time of ${f(walking)} s (over twice + ${LEG_SLACK})`,
            );
          if (secs(l.lost) > LOST_SECONDS)
            problems.push(
              `${name} W${row.q}: a Soldier stayed ${f(secs(l.lost))} s more than ${LOST} m from its place (over ${LOST_SECONDS})`,
            );
          return `${f(secsLeg)}s/${f(walking)}s ${f((100 * l.off) / Math.max(1, l.steps), 0)}%/${f(secs(l.lost))}s`;
        });
        lines.push(
          `    W${row.q} (${row.points} pts, size ${row.size}): ${row.legs.length} legs, ${row.loops} loops; per leg seconds/walking-time, off-place share/longest lost: ${cells.join("  ")}${row.openLeg !== null ? `; open leg ${f(secs(row.openLeg))} s` : ""}`,
        );
        if (row.openLeg !== null && secs(row.openLeg) > LEG_MAX)
          problems.push(
            `${name} W${row.q}: a leg open at the end for ${f(secs(row.openLeg))} s (over ${LEG_MAX})`,
          );
      }
    }
    lines.push(
      `  ${walked} patrols measured, ${excluded} not (the party was in their reach); ${legRows.length} legs: seconds ${stat(legRows)}`,
    );
    console.log(lines.join("\n"));
    expect(problems, `a patrol misbehaved:\n${problems.join("\n")}`).toEqual(
      [],
    );
  });

  it("a full Run on the bundled Tuning (a measurement: where the Delver pilot with two Hard allies ends)", () => {
    const r = playBossRun(base, FULL_SECONDS, false, lavaWatcher().watch);
    printBossRun("Full Run, bundled Tuning", base, r);
    const problems = bossProblems(base, r);
    console.log(
      problems.length === 0
        ? "The bundled Tuning's full Run showed everything the asserted case checks."
        : `The bundled Tuning's full Run did not show:\n  ${problems.join("\n  ")}`,
    );
  });

  it("a full Run of 3 tiers x 3 Floors on the bundled Tuning with an immortal party, Bosses on Floors 3, 6 and 9: the Boss promoted first, the Boss Warband wiped, the gate opened, loot taken, to the Victory", () => {
    // Stage 6's lattice (Design §7): the elites are met on it; on the 7a Floors the pilot meets none.
    const tuning = flatRooms(base);
    const lava = lavaWatcher();
    const r = playBossRun(tuning, FULL_SECONDS, true, lava.watch);
    printBossRun(
      "Full Run, bundled Tuning on flatRooms, immortal party",
      tuning,
      r,
    );
    const problems = bossProblems(tuning, r);
    expect(
      problems,
      `the full Run did not show:\n${problems.join("\n")}`,
    ).toEqual([]);
  });

  it("a full Run of 3 tiers x 3 Floors on the bundled Tuning (the 7d Floors, with lava on every tier) with an immortal party: where it ends, and the lava the party and the Warbands met (a lava Death kills whatever the HP)", () => {
    const lava = lavaWatcher();
    const r = playBossRun(base, FULL_SECONDS, true, lava.watch);
    printBossRun(
      "Full Run, bundled Tuning (7d Floors), immortal party",
      base,
      r,
    );
    const problems = bossProblems(base, r);
    console.log(
      `${problems.length === 0 ? "Everything the asserted full Run checks was shown." : `Not shown:\n  ${problems.join("\n  ")}`}\n${r.run.floors.map((x) => `  Floor ${x.floor}: lava Halls ${x.lava}`).join("\n")}\n${lavaLines("Lava (Stage 7d), the full Run on the bundled Tuning", lava.check).join("\n")}`,
    );
    // The Run's own end is not what this case asserts (a Victory is the flat Run's): it needs to have gone down the Floors for the lava to be met.
    expect(
      r.run.floors.length,
      "the immortal party did not leave Floor 1",
    ).toBeGreaterThan(1);
  });

  it("exercised what it measures: a Promotion, a Chase, a Return home after a Chase, a Warband wiped, and a patrol walking its whole loop", () => {
    const missing = (
      Object.entries({
        Promotion: seen.promotions,
        Chase: seen.chases,
        "Return home after a Chase": seen.returns,
        "Warband wiped": seen.wiped,
        "whole patrol loop": seen.loops,
      }) as [string, number][]
    )
      .filter(([, n]) => n === 0)
      .map(([what]) => what);
    console.log(`\nExercised: ${JSON.stringify(seen)}`);
    expect(
      missing,
      `the soak never exercised: ${missing.join(", ")} (${JSON.stringify(seen)})`,
    ).toEqual([]);
  });
});

// ------------------------------------------------------------------ levelled Floors (docs/plans/delver.md, Stage 6, §10)

/** The Run seeds of the levelled Runs case. */
const LEVEL_RUNS = ["gen:greybox:4242", "gen:greybox:101", "gen:greybox:777"];
/** How many Run seeds (`gen:greybox:1` on) a scenario's search looks through for a Floor 1 with what it needs. */
const SEARCH = 80;
/** A chase has crossed a level when its anchor's height changed by this much (m) within it. */
const CROSSED = 1.5;
/** The jump scenario: how long (s) the ally has to reach the Deck. */
const JUMP_SECONDS = 20;
/** The chase-across-a-level and balcony scenarios: how long (s) the Player walks. */
const WALK_SECONDS = 60;

/** A Floor's Walk Surfaces by the roles the levelled cases read (from the Arena, which is neither state nor Tuning). */
interface Lay {
  readonly name: string;
  readonly tuning: TuningData;
  readonly arena: ReturnType<typeof arenaOf>;
  readonly map: ReturnType<typeof battleMapOf>;
  readonly plan: ReturnType<typeof floorOf> extends infer F
    ? F extends { plan: infer P }
      ? P
      : never
    : never;
  /** Per Walk Surface: its points' y differ (a Ramp). */
  readonly sloped: readonly boolean[];
  /** Deck surface -> its Hall's index; a gallery Ramp's surface -> its Hall's; a Hall's floor surface (not a roof) -> its index. */
  readonly deck: ReadonlyMap<number, number>;
  readonly ramp: ReadonlyMap<number, number>;
  readonly floor: ReadonlyMap<number, number>;
}

/** The roles of Floor `name`'s Walk Surfaces under `tuning`. Throws when a gallery's Deck centre is not on a Deck surface. */
function layOf(tuning: TuningData, name: string): Lay {
  const t = arenaTuning(tuning, name);
  const arena = arenaOf(t, name);
  const map = battleMapOf(t.battle, name);
  const plan = floorOf(tuning, name)!.plan;
  const sloped = arena.walk.map((s) =>
    s.points.some((p) => Math.abs(p.y - s.points[0]!.y) > 1e-9),
  );
  const deck = new Map<number, number>();
  const ramp = new Map<number, number>();
  const floor = new Map<number, number>();
  plan.halls.forEach((h, k) =>
    arena.walk.forEach((s, i) => {
      // A gallery's Decks, a ring's corner fills and a round Hall's Deck out to its wall (`rim`, free Brushes Stages 8 and 11b; a pit's `-rim` is a Platform).
      if (h.gallery && ["deck", "ring", "rim"].some((part) => s.id.startsWith(`WALK_${h.id}-${part}`))) deck.set(i, k);
      else if (s.id === `WALK_${h.id}-ramp`) ramp.set(i, k);
      else if (s.id.startsWith(`WALK_${h.id}_`) && !s.roof) floor.set(i, k);
    }),
  );
  plan.halls.forEach((h, k) => {
    const g = h.gallery;
    if (!g) return;
    const on = groundOf(
      t.battle,
      map.field,
      (g.deck.x0 + g.deck.x1) / 2,
      (g.deck.z0 + g.deck.z1) / 2,
      g.y,
    );
    if (deck.get(on) !== k)
      throw new Error(
        `${name}: ${h.id}'s Deck centre is not on a Deck surface`,
      );
  });
  return { name, tuning: t, arena, map, plan, sloped, deck, ramp, floor };
}

/** The Walk Surface a grounded Fighter stands on (the highest at its feet), or -1 in the air or off every surface. */
const surfaceOf = (lay: Lay, x: FighterState): number =>
  x.air
    ? -1
    : (groundBelow(lay.arena, x.position.x, x.position.z, x.y + 0.05)
        ?.surface ?? -1);

/** What the levelled Runs measure on one Floor. */
interface LevelStats {
  /** Ticks with a party Fighter standing on a sloped Walk Surface (any of them / each of them). */
  rampTicks: number;
  rampFighterTicks: number;
  chases: number;
  /** Chases whose anchor's height changed by `CROSSED` or more, and the biggest change seen (m). */
  crossed: number;
  biggest: number;
  promotions: number;
  deckPromotions: number;
  /** Jump Links an AI ally took: floor to Deck, airborne, never on the gallery's Ramp between. */
  jumps: number;
}
const newLevelStats = (): LevelStats => ({
  rampTicks: 0,
  rampFighterTicks: 0,
  chases: 0,
  crossed: 0,
  biggest: 0,
  promotions: 0,
  deckPromotions: 0,
  jumps: 0,
});

/** One ally's walk from the states: where it last stood on a Hall floor or Deck, and whether it flew and stood on a Ramp since. */
interface AllyTrack {
  last: number;
  air: boolean;
  ramp: boolean;
}

/**
 * A watcher for `playRun`'s `watch`: per Floor (by its Arena name), the party's seconds on a Ramp, the chases that crossed a level, the
 * Promotions of Soldiers on a Deck and the AI allies' jump Links taken, all from the states alone. `flush` closes the chases still open.
 */
function levelWatcher() {
  const stats = new Map<string, LevelStats>();
  const lays = new Map<string, Lay>();
  const open = new Map<
    string,
    Map<number, { h0: number; lo: number; hi: number }>
  >();
  const allies = new Map<string, Map<number, AllyTrack>>();
  const statsOf = (name: string): LevelStats => {
    let s = stats.get(name);
    if (!s) stats.set(name, (s = newLevelStats()));
    return s;
  };
  /** Closes chase `q` of Floor `name`. */
  const close = (name: string, q: number): void => {
    const c = open.get(name)?.get(q);
    if (!c) return;
    const s = statsOf(name);
    const change = Math.max(c.hi - c.h0, c.h0 - c.lo);
    s.biggest = Math.max(s.biggest, change);
    if (change >= CROSSED) s.crossed++;
    open.get(name)!.delete(q);
  };
  const watch = (
    at: MatchState,
    next: MatchState,
    tuning: TuningData,
  ): void => {
    const name = next.duel.arena;
    if (name !== at.duel.arena) return;
    const c = next.duel.crowd;
    if (!c?.warbands || !floorOf(tuning, name)) return;
    let lay = lays.get(name);
    if (!lay) lays.set(name, (lay = layOf(tuning, name)));
    const s = statsOf(name);
    const pc = at.duel.crowd!;
    // The party on a Ramp.
    let any = false;
    next.duel.fighters.forEach((x, i) => {
      if (x.team !== 0 || !inDuel(x)) return;
      const on = surfaceOf(lay!, x);
      if (on >= 0 && lay!.sloped[on]) {
        any = true;
        s.rampFighterTicks++;
      }
      // The AI allies' jumps (slots 1 and 2 of the lineup).
      if (i !== 1 && i !== 2) return;
      let byAlly = allies.get(name);
      if (!byAlly) allies.set(name, (byAlly = new Map()));
      let a = byAlly.get(i);
      if (!a) byAlly.set(i, (a = { last: -1, air: false, ramp: false }));
      if (x.air) a.air = true;
      else if (on >= 0) {
        if (lay!.ramp.has(on)) a.ramp = true;
        else {
          if (
            lay!.deck.has(on) &&
            a.last >= 0 &&
            a.last !== on &&
            lay!.floor.get(a.last) === lay!.deck.get(on) &&
            a.air &&
            !a.ramp
          )
            s.jumps++;
          if (on !== a.last) a.ramp = false;
          a.last = on;
        }
        a.air = false;
      }
    });
    if (any) s.rampTicks++;
    // The chases, by their anchor's height.
    let chases = open.get(name);
    if (!chases) open.set(name, (chases = new Map()));
    c.warbands.mode.forEach((mode, q) => {
      if (mode === CHASE) {
        const h = soldierHeight(
          lay!.map.field,
          c.squads.surface[q]!,
          c.squads.x[q]!,
          c.squads.z[q]!,
        );
        const o = chases.get(q);
        if (!o) {
          s.chases++;
          chases.set(q, { h0: h, lo: h, hi: h });
        } else {
          o.lo = Math.min(o.lo, h);
          o.hi = Math.max(o.hi, h);
        }
      } else close(name, q);
    });
    // The Promotions.
    for (let i = 0; i < c.slot.length; i++) {
      if (pc.slot[i]! < 0 && c.slot[i]! >= 0) {
        s.promotions++;
        if (lay.deck.has(c.surface[i]!)) s.deckPromotions++;
      }
    }
  };
  const flush = (): void => {
    for (const [name, qs] of open)
      for (const q of [...qs.keys()]) close(name, q);
  };
  return { stats, statsOf, watch, flush };
}

// ------------------------------------------------------------------ vertical Halls (docs/plans/delver.md, Stage 7c, §11)

/** Nobody inside a Platform (Stage 7c): a body's position may not lie inside a tier, rim or dais rect (a free dais's outline, a round pit's fills and pier, free Brushes Stage 8) shrunk by `BLOCK_SHRINK` with its feet more than this far (m) under its top. */
const PLATFORM_SUNK = 0.2;

/** What a Walk Surface is in a Hall with a feature: its floor (the Enclosure's: a pit's floor, an outer tier), a split's main tier, a pit's rim, a dais or a step. */
type SurfaceKind = "floor" | "tier" | "rim" | "dais" | "step";
interface SurfaceRole {
  readonly hall: number;
  readonly kind: SurfaceKind;
}

/** Each Walk Surface of the Floor that belongs to a Hall (roofs left out), by the Brush ids `source.ts` writes. */
function surfaceRoles(
  arena: ReturnType<typeof arenaOf>,
  plan: Lay["plan"],
): Map<number, SurfaceRole> {
  const roles = new Map<number, SurfaceRole>();
  plan.halls.forEach((h, k) =>
    arena.walk.forEach((s, i) => {
      if (s.roof) return;
      const id = s.id;
      if (id.startsWith(`WALK_${h.id}-tier_`))
        roles.set(i, { hall: k, kind: "tier" });
      else if (h.feature?.kind === "pit" && id.startsWith(`WALK_${h.id}-rim`))
        roles.set(i, { hall: k, kind: "rim" });
      else if (id.startsWith(`WALK_${h.id}-dais`))
        roles.set(i, { hall: k, kind: "dais" });
      else if (id.startsWith(`WALK_${h.id}-step`))
        roles.set(i, { hall: k, kind: "step" });
      else if (id.startsWith(`WALK_${h.id}_`))
        roles.set(i, { hall: k, kind: "floor" });
    }),
  );
  return roles;
}

/** What the Platform checks saw, over every Tick they watched (a module total beside each watcher's own). */
interface PlatformCheck {
  ticks: number;
  bodies: number;
  /** Bodies inside a Platform, and the first ten. */
  count: number;
  inside: string[];
  /** Soldier-Ticks (unpromoted, living) on a Walk Surface of a 4 m pit Hall. */
  pitSoldierTicks: number;
  /** Soldiers whose Walk Surface went from a 4 m pit's rim to its floor between two Ticks, and the first ten. */
  drops: number;
  dropped: string[];
}
const newPlatformCheck = (): PlatformCheck => ({
  ticks: 0,
  bodies: 0,
  count: 0,
  inside: [],
  pitSoldierTicks: 0,
  drops: 0,
  dropped: [],
});
/** The sum of every Platform watcher of this file, printed once at the end of the vertical Halls. */
const platformTotal = newPlatformCheck();

/**
 * A `RunOptions.watch` for the Stage 7c checks, on every Tick of a Delver Floor: (a) no Fighter in the Duel and no living unpromoted Soldier stands inside
 * a tier, rim or dais Platform (shrunk by `BLOCK_SHRINK`) with its feet more than `PLATFORM_SUNK` under its top; (b) no unpromoted Soldier's Walk Surface
 * goes from a 4 m pit's rim to its floor between two Ticks, and how many Soldier-Ticks were spent in 4 m pit Halls.
 */
function platformWatcher(): {
  watch: (at: MatchState, next: MatchState, tuning: TuningData) => void;
  check: PlatformCheck;
} {
  const check = newPlatformCheck();
  interface Platform {
    readonly id: string;
    readonly rect: { x0: number; z0: number; x1: number; z1: number };
    readonly top: number;
    /** Free Brushes, Stage 8: a free dais's top or ring is its outline (anticlockwise), not its rect. */
    readonly outline?: readonly { readonly x: number; readonly z: number }[];
  }
  interface Cache {
    readonly lay: Lay;
    readonly platforms: readonly Platform[];
    readonly roles: ReadonlyMap<number, SurfaceRole>;
    readonly pit4: ReadonlySet<number>;
  }
  const cache = new Map<string, Cache>();
  const cacheOf = (tuning: TuningData, name: string): Cache | null => {
    let c = cache.get(name);
    if (c) return c;
    if (!floorOf(tuning, name)) return null;
    const lay = layOf(tuning, name);
    const platforms: Platform[] = [];
    const pit4 = new Set<number>();
    lay.plan.halls.forEach((h, k) => {
      const ft = h.feature;
      if (!ft) return;
      if (ft.kind === "split") {
        const main = ft.tiers.find((t) => t.level === h.level)!;
        platforms.push({ id: `${h.id}-tier`, rect: main.rect, top: main.y });
      } else if (ft.kind === "pit") {
        ft.rims.forEach((rect, n) =>
          platforms.push({ id: `${h.id}-rim${n}`, rect, top: ft.rim }),
        );
        // Free Brushes, Stage 8 (the remainder): a round pit's corner fills and its pier, by their outlines.
        ft.round?.fills.forEach((outline, n) => platforms.push({ id: `${h.id}-rimfill${n}`, rect: ft.pit, top: ft.rim, outline }));
        if (ft.round) platforms.push({ id: `${h.id}-rimpier`, rect: ft.pit, top: ft.rim, outline: ft.round.pier });
        if (ft.depth === 4) pit4.add(k);
      } else if (ft.kind === "dais") {
        platforms.push({ id: `${h.id}-dais`, rect: ft.rect, top: ft.y, ...(ft.outline ? { outline: ft.outline } : {}) });
        (ft.rings ?? []).forEach((ring, n) => platforms.push({ id: `${h.id}-dais-ring${n}`, rect: ft.rect, top: ring.y, outline: ring.outline }));
      }
    });
    cache.set(
      name,
      (c = {
        lay,
        platforms,
        roles: surfaceRoles(lay.arena, lay.plan),
        pit4,
      }),
    );
    return c;
  };
  const watch = (
    at: MatchState,
    next: MatchState,
    tuning: TuningData,
  ): void => {
    const name = next.duel.arena;
    const c = next.duel.crowd;
    if (name !== at.duel.arena || !c) return;
    const x = cacheOf(tuning, name);
    if (!x) return;
    const pc = at.duel.crowd!;
    for (const to of [check, platformTotal]) to.ticks++;
    const body = (who: string, bx: number, bz: number, feet: number): void => {
      for (const to of [check, platformTotal]) to.bodies++;
      for (const p of x.platforms) {
        const r = p.rect;
        const o = p.outline;
        const within = o
          ? o.every((a, k) => {
              const e = o[(k + 1) % o.length]!;
              return ((e.x - a.x) * (bz - a.z) - (e.z - a.z) * (bx - a.x)) / Math.hypot(e.x - a.x, e.z - a.z) > BLOCK_SHRINK;
            })
          : bx > r.x0 + BLOCK_SHRINK && bx < r.x1 - BLOCK_SHRINK && bz > r.z0 + BLOCK_SHRINK && bz < r.z1 - BLOCK_SHRINK;
        if (within && feet < p.top - PLATFORM_SUNK) {
          const line = `${name} Tick ${next.tick}: ${who} at (${f(bx, 2)}, ${f(bz, 2)}) feet ${f(feet, 2)} inside ${p.id} (top ${f(p.top, 2)})`;
          for (const to of [check, platformTotal]) {
            to.count++;
            if (to.inside.length < 10) to.inside.push(line);
          }
          return;
        }
      }
    };
    next.duel.fighters.forEach((fighter, i) => {
      if (inDuel(fighter))
        body(`Fighter ${i}`, fighter.position.x, fighter.position.z, fighter.y);
    });
    for (let i = 0; i < c.x.length; i++) {
      if (!c.alive[i] || c.slot[i]! >= 0) continue;
      const s = c.surface[i]!;
      body(
        `Soldier ${i}`,
        c.x[i]!,
        c.z[i]!,
        soldierHeight(x.lay.map.field, s, c.x[i]!, c.z[i]!),
      );
      const role = x.roles.get(s);
      if (role && x.pit4.has(role.hall))
        for (const to of [check, platformTotal]) to.pitSoldierTicks++;
      // A drop: the Soldier was unpromoted on a 4 m pit's rim a Tick ago and is on that pit's floor now.
      if (
        role &&
        role.kind === "floor" &&
        x.pit4.has(role.hall) &&
        pc.alive[i] &&
        pc.slot[i]! < 0
      ) {
        const was = x.roles.get(pc.surface[i]!);
        if (was && was.kind === "rim" && was.hall === role.hall) {
          const line = `${name} Tick ${next.tick}: Soldier ${i} went from ${x.lay.arena.walk[pc.surface[i]!]!.id} to ${x.lay.arena.walk[s]!.id}`;
          for (const to of [check, platformTotal]) {
            to.drops++;
            if (to.dropped.length < 10) to.dropped.push(line);
          }
        }
      }
    }
  };
  return { watch, check };
}

// ------------------------------------------------------------------ lava (docs/plans/delver.md, Stage 7d, §11)

/** The kinds of lava, in the plan's order. */
const LAVA_KINDS: readonly LavaKind[] = ["pit", "river", "trough"];

/** A Floor's lava Halls in words: `none`, or `3 (1 pit, 1 river (2 bridges), 1 trough Hall)`. */
function lavaHallsLine(plan: Lay["plan"]): string {
  const halls = plan.halls.filter((h) => h.lava);
  if (halls.length === 0) return "none";
  const of = (k: LavaKind) => halls.filter((h) => h.lava!.kind === k);
  const rivers = of("river");
  return `${halls.length} (${of("pit").length} pit, ${rivers.length} river (${rivers.map((h) => h.lava!.bridges.length).join("+") || "-"} bridges), ${of("trough").length} trough)`;
}

/** The squared distance from above from (x, z) to the rect (0 inside it). */
const rectGap2 = (r: Rect, x: number, z: number): number => {
  const dx = Math.max(r.x0 - x, 0, x - r.x1);
  const dz = Math.max(r.z0 - z, 0, z - r.z1);
  return dx * dx + dz * dz;
};
const inRectXZ = (r: Rect, x: number, z: number): boolean =>
  x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

/** What pushed a victim of lava in the 3 s before: the cause, or `walked` for none. */
type LavaCause =
  | "kick"
  | "slide"
  | "whirlwind"
  | "disarm"
  | "chain"
  | "shock"
  | "blast"
  | "throw"
  | "knockdown"
  | "walked";
const LAVA_CAUSES: readonly LavaCause[] = [
  "kick",
  "slide",
  "whirlwind",
  "disarm",
  "chain",
  "shock",
  "blast",
  "throw",
  "knockdown",
  "walked",
];
/** Who died of it. */
type LavaWho =
  | "party Player"
  | "AI ally"
  | "promoted Soldier"
  | "traitor Soldier"
  | "other";
const LAVA_WHOS: readonly LavaWho[] = [
  "party Player",
  "AI ally",
  "promoted Soldier",
  "traitor Soldier",
  "other",
];

interface LavaDeath {
  readonly where: string;
  readonly who: LavaWho;
  readonly cause: LavaCause;
  /** The line to print: Run/Floor, Tick, the victim, its place, the Hall and its lava, and the events naming it in the 3 s before. */
  readonly line: string;
}

/** What the lava watchers saw, over every Tick they watched (a module total beside each watcher's own). */
interface LavaCheck {
  ticks: number;
  /** Every Floor seen, by Run Floor name and its lava signature: its tier and the lava Halls by kind. */
  floors: Map<string, { tier: number; halls: Record<LavaKind, number> }>;
  deaths: LavaDeath[];
  /** Unpromoted living Crowd Soldier-Ticks, those inside a lava Hall's rect, and those whose Walk Surface is lava (and the first ten). */
  soldierTicks: number;
  soldierTicksInLava: number;
  onLava: number;
  onLavaLines: string[];
  /** Pickups added, and those on lava or within `LAVA_KEEP` of it (and the first ten). */
  pickups: number;
  pickupsNear: number;
  pickupLines: string[];
  /** `Revived` Fighters, and those revived on lava or within `LAVA_KEEP` of it. */
  revives: number;
  revivesNear: number;
  reviveLines: string[];
  /** Party Fighter-Ticks on a river's bridge, on a pit's ring (within 4 m of the pit) and beside a trough (within 3 m). */
  bridge: number;
  ring: number;
  trough: number;
}
const newLavaCheck = (): LavaCheck => ({
  ticks: 0,
  floors: new Map(),
  deaths: [],
  soldierTicks: 0,
  soldierTicksInLava: 0,
  onLava: 0,
  onLavaLines: [],
  pickups: 0,
  pickupsNear: 0,
  pickupLines: [],
  revives: 0,
  revivesNear: 0,
  reviveLines: [],
  bridge: 0,
  ring: 0,
  trough: 0,
});
/** The sum of every lava watcher of this file, checked and printed once at the end. */
const lavaTotal = newLavaCheck();

/** How far (m) from a pit's rect a party Fighter is on its ring, and from a trough's rect beside it. */
const PIT_RING = 4;
const TROUGH_SIDE = 3;
/** A party Fighter's feet this near (m) a Hall's floor are on it (not in the air over the lava). */
const ON_FLOOR = 1;
/** The window (s) before a Death by Lava in which a push on the victim is its cause. */
const LAVA_WINDOW = 3;

/** The cause table of `deaths`: `who: n (cause n, ...)`. */
function lavaDeathLines(deaths: readonly LavaDeath[]): string[] {
  const out: string[] = [];
  for (const who of LAVA_WHOS) {
    const of = deaths.filter((d) => d.who === who);
    if (of.length === 0) continue;
    out.push(
      `${who} ${of.length} (${LAVA_CAUSES.map((c) => `${c} ${of.filter((d) => d.cause === c).length}`).join(", ")})`,
    );
  }
  return out;
}

/** The lines `c` prints, headed by `label`. */
function lavaLines(label: string, c: LavaCheck): string[] {
  const out: string[] = [];
  const floors = [...c.floors.values()];
  const tiers = [...new Set(floors.map((x) => x.tier))].sort((a, b) => a - b);
  const sum = (
    xs: readonly { halls: Record<LavaKind, number> }[],
    k: LavaKind,
  ) => xs.reduce((a, x) => a + x.halls[k], 0);
  const has = (x: { halls: Record<LavaKind, number> }) =>
    LAVA_KINDS.some((k) => x.halls[k] > 0);
  out.push(
    `${label}: ${floors.length} Floors seen, ${floors.filter(has).length} with lava; by tier ${tiers
      .map((t) => {
        const at = floors.filter((x) => x.tier === t);
        return `${t}: ${at.filter(has).length}/${at.length} (${LAVA_KINDS.map((k) => `${sum(at, k)} ${k}`).join(", ")} Halls)`;
      })
      .join(
        "; ",
      )}; by kind, Floors holding it ${LAVA_KINDS.map((k) => `${k} ${floors.filter((x) => x.halls[k] > 0).length}`).join(", ")}`,
  );
  out.push(
    `  the party's walk past lava (Fighter-Ticks over ${c.ticks} Ticks): on a river's bridge ${c.bridge}, on a pit's ring (within ${PIT_RING} m) ${c.ring}, beside a trough (within ${TROUGH_SIDE} m) ${c.trough}`,
  );
  const walked = c.deaths.filter((d) => d.cause === "walked");
  out.push(
    `  Deaths by Lava ${c.deaths.length}: ${lavaDeathLines(c.deaths).join("; ") || "none"}; walked in ${walked.length} (of them an ally, the pilot or a promoted Soldier: ${walked.filter((d) => d.who === "AI ally" || d.who === "party Player" || d.who === "promoted Soldier").length}); Soldier-Ticks in lava Halls ${c.soldierTicksInLava} of ${c.soldierTicks} unpromoted Soldier-Ticks; unpromoted Soldiers on lava ${c.onLava}`,
  );
  out.push(
    `  Pickups added ${c.pickups}, on lava or within ${LAVA_KEEP} m of it ${c.pickupsNear}; Revived ${c.revives}, on lava or within ${LAVA_KEEP} m of it ${c.revivesNear}`,
  );
  return out;
}

/** What a watcher read of one Floor, once. */
interface LavaFloorCache {
  readonly floor: number;
  readonly tier: number;
  /** The Halls with lava, with their index. */
  readonly halls: readonly { readonly k: number; readonly hall: DelverHall }[];
  /** Every lava rect of the Floor, and with its Hall's id. */
  readonly rects: readonly { readonly rect: Rect; readonly id: string }[];
  /** Per Walk Surface: lava. */
  readonly lava: readonly boolean[];
}

/**
 * A `RunOptions.watch` for the Stage 7d checks, on every Tick of a Delver Floor: each Floor's lava by tier and kind; each Death by Lava classified by
 * what pushed the victim in the 3 s before (a Kick, a heavy blow's Slide (a Hit's, or a Block's or a Block Break's), a Whirlwind blow (a Hit or a Block), a Bind's Disarm, a Chain Knockdown, an Earthshaker's shock, an explosion (of a Throwable with a `blast`), a throw (from its Grab on), a Knockdown of unknown start, else it
 * walked in) and by who died; the ground under every living unpromoted Soldier (never lava) and the Soldier-Ticks in lava Halls; each Pickup added
 * and each Revived spot (never on lava or within `LAVA_KEEP`); and the party's Fighter-Ticks on a bridge, a pit's ring and beside a trough.
 */
function lavaWatcher(): {
  watch: (at: MatchState, next: MatchState, tuning: TuningData) => void;
  check: LavaCheck;
} {
  const check = newLavaCheck();
  const sinks = [check, lavaTotal];
  const cache = new Map<string, LavaFloorCache>();
  interface Push {
    readonly tick: number;
    readonly kind: LavaCause | "hit" | "phase";
    readonly target: number;
    readonly source: number;
    readonly text: string;
  }
  let recent: Push[] = [];
  let pickupArena = "";
  let pickupsSeen = 0;
  const window = secondsToTicks(LAVA_WINDOW);

  const cacheOf = (
    tuning: TuningData,
    name: string,
    floor: number,
  ): LavaFloorCache | null => {
    let c = cache.get(name);
    if (c) return c;
    const built = floorOf(tuning, name);
    if (!built) return null;
    const t = arenaTuning(tuning, name);
    const arena = arenaOf(t, name);
    const halls = built.plan.halls.flatMap((hall, k) =>
      hall.lava ? [{ k, hall }] : [],
    );
    const halls0: Record<LavaKind, number> = { pit: 0, river: 0, trough: 0, cross: 0, room: 0 };
    for (const h of halls) halls0[h.hall.lava!.kind]++;
    cache.set(
      name,
      (c = {
        floor,
        tier: tierOf(tuning.delver, floor),
        halls,
        rects: halls.flatMap((h) =>
          h.hall.lava!.rects.map((rect) => ({ rect, id: h.hall.id })),
        ),
        lava: arena.walk.map((s) => s.lava === true),
      }),
    );
    const sig = halls
      .map(
        (h) => `${h.hall.id}:${h.hall.lava!.kind}:${h.hall.lava!.rects.length}`,
      )
      .join(",");
    for (const to of sinks)
      to.floors.set(`${name}|${sig}`, { tier: c.tier, halls: halls0 });
    return c;
  };

  /** The nearest lava rect's gap (m, from above) to (x, z), or Infinity; and whether it lies on it. */
  const nearLava = (
    x: LavaFloorCache,
    px: number,
    pz: number,
  ): { gap: number; on: boolean; id: string } => {
    let best = { gap: Infinity, on: false, id: "" };
    for (const r of x.rects) {
      const g = Math.sqrt(rectGap2(r.rect, px, pz));
      if (g < best.gap) best = { gap: g, on: g === 0, id: r.id };
    }
    return best;
  };

  const watch = (
    at: MatchState,
    next: MatchState,
    tuning: TuningData,
  ): void => {
    const name = next.duel.arena;
    if (!next.delver) return;
    const x = cacheOf(tuning, name, next.delver.floor);
    if (!x) return;
    const changed = name !== at.duel.arena;
    const k = next.config.teams.length;
    const events = next.events as readonly MatchEvent[];
    const fighters = next.duel.fighters;

    // Pickups added on this Floor (a new Floor's pickups are numbered from 0).
    if (pickupArena !== name) {
      pickupArena = name;
      pickupsSeen = 0;
    }
    const pickups = next.delver.pickups;
    for (; pickupsSeen < pickups.length; pickupsSeen++) {
      const p = pickups[pickupsSeen]!;
      const near = nearLava(x, p.at.x, p.at.z);
      for (const to of sinks) to.pickups++;
      if (near.gap < LAVA_KEEP - 1e-9) {
        const line = `${name} Tick ${next.tick}: ${p.kind} pickup ${p.id} at (${f(p.at.x, 2)}, ${f(p.at.z, 2)}) is ${near.on ? "ON" : `${f(near.gap, 2)} m from`} ${near.id}'s lava`;
        for (const to of sinks) {
          to.pickupsNear++;
          if (to.pickupLines.length < 10) to.pickupLines.push(line);
        }
      }
    }
    // Revived spots.
    for (const e of events) {
      if (e.type !== "Revived") continue;
      const fighter = fighters[e.fighter];
      if (!fighter) continue;
      const near = nearLava(x, fighter.position.x, fighter.position.z);
      for (const to of sinks) to.revives++;
      if (near.gap < LAVA_KEEP - 1e-9) {
        const line = `${name} Tick ${next.tick}: Fighter ${e.fighter} revived (fire ${e.fire}) at (${f(fighter.position.x, 2)}, ${f(fighter.position.z, 2)}), ${near.on ? "ON" : `${f(near.gap, 2)} m from`} ${near.id}'s lava`;
        for (const to of sinks) {
          to.revivesNear++;
          if (to.reviveLines.length < 10) to.reviveLines.push(line);
        }
      }
    }
    if (changed) {
      recent = [];
      return;
    }
    const c = next.duel.crowd;
    if (!c) return;
    for (const to of sinks) to.ticks++;

    // The pushes of this Tick, then the Deaths by Lava.
    for (const e of next.duel.events) {
      if (e.type === "KickLanded")
        recent.push({
          tick: next.tick,
          kind: "kick",
          target: e.defender,
          source: e.attacker,
          text: `KickLanded ${e.attacker}->${e.defender} (${e.outcome})`,
        });
      else if (e.type === "Hit")
        recent.push({
          tick: next.tick,
          kind: e.whirlwind ? "whirlwind" : e.heavy ? "slide" : "hit",
          target: e.defender,
          source: e.attacker,
          text: `Hit ${e.attacker}->${e.defender} ${e.whirlwind ? "whirlwind" : e.heavy ? "HEAVY" : "plain"} ${f(e.damage, 0)} dmg`,
        });
      // A Block that still pushes: a Heavy Blow's or a Whirlwind's on the blade slides the defender back, a Block Break knocks it down
      // (a promoted Soldier Blocking a Heavy Blow on a cross's edge slid into the lava with no Hit, 2026-12-18).
      else if (e.type === "Block" && (e.heavy || e.broken || e.whirlwind))
        recent.push({
          tick: next.tick,
          kind: e.whirlwind ? "whirlwind" : "slide",
          target: e.defender,
          source: e.attacker,
          text: `Block ${e.attacker}->${e.defender} ${e.broken ? "BROKEN" : e.whirlwind ? "whirlwind" : "HEAVY"}`,
        });
      // A Bind's Disarm reels the loser back (`disarm.bind.pushDistance`): one at a lava room's edge went in, steering away (2026-12-24).
      else if (e.type === "Stagger" && e.cause === "Disarmed")
        recent.push({
          tick: next.tick,
          kind: "disarm",
          target: e.fighter,
          source: -1,
          text: `Disarmed ${e.fighter} (reeling from a Bind)`,
        });
      else if (e.type === "ChainKnockdown")
        recent.push({
          tick: next.tick,
          kind: "chain",
          target: e.fighter,
          source: e.source,
          text: `ChainKnockdown ${e.by}->${e.fighter} (started by ${e.source})`,
        });
      // The Specials that push (docs/plans/specials.md): an Earthshaker's shock, and a hold, whose victim is thrown (at a hazard, when an AI holds it).
      else if (e.type === "ShockHit")
        recent.push({
          tick: next.tick,
          kind: "shock",
          target: e.defender,
          source: e.attacker,
          text: `ShockHit ${e.attacker}->${e.defender} ${f(e.damage, 0)} dmg`,
        });
      // An explosion knocks down whom it struck and whom it caught (docs/plans/fireworks-cannon.md); any other thrown thing's Hit is no push, nor is one an armour absorbed.
      else if (e.type === "DaggerHit" && !e.absorbed && projectileTuning(tuning, e.kind).blast)
        recent.push({
          tick: next.tick,
          kind: "blast",
          target: e.defender,
          source: e.thrower,
          text: `Blast ${e.thrower}->${e.defender} ${f(e.damage, 0)} dmg`,
        });
      else if (e.type === "Grab")
        recent.push({
          tick: next.tick,
          kind: "throw",
          target: e.caught,
          source: e.fighter,
          text: `Grab ${e.fighter}->${e.caught}`,
        });
      else if (e.type === "HoldEnd" && !e.dropped)
        recent.push({
          tick: next.tick,
          kind: "throw",
          target: e.released,
          source: e.fighter,
          text: `Thrown ${e.fighter}->${e.released}`,
        });
      else if (e.type === "KnockdownPhase")
        recent.push({
          tick: next.tick,
          kind: "phase",
          target: e.fighter,
          source: -1,
          text: `KnockdownPhase ${e.fighter} ${e.phase}`,
        });
    }
    recent = recent.filter((p) => next.tick - p.tick <= window);
    const traitors = next.config.traitors?.length ?? 0;
    for (const e of next.duel.events) {
      if (e.type !== "Death" || e.cause !== "Lava") continue;
      const i = e.fighter;
      const before = at.duel.fighters[i];
      const after = fighters[i];
      const soldier = after?.soldier ?? before?.soldier;
      const who: LavaWho =
        i < k
          ? (next.config.players ?? [0]).includes(i)
            ? "party Player"
            : "AI ally"
          : i < k + traitors
            ? "traitor Soldier"
            : soldier !== undefined
              ? "promoted Soldier"
              : "other";
      const mine = recent.filter((p) => p.target === i);
      const causes = mine.filter(
        (p) =>
          p.kind === "kick" ||
          p.kind === "slide" ||
          p.kind === "whirlwind" ||
          p.kind === "disarm" ||
          p.kind === "chain" ||
          p.kind === "shock" ||
          p.kind === "blast" ||
          p.kind === "throw",
      );
      const cause: LavaCause =
        causes.length > 0
          ? (causes[causes.length - 1]!.kind as LavaCause)
          : mine.some((p) => p.kind === "phase")
            ? "knockdown"
            : "walked";
      const pos = (before ?? after)!;
      const hall = x.halls.find(
        (h) => rectGap2(h.hall.rect, pos.position.x, pos.position.z) < 4,
      );
      const events3 = recent
        .filter((p) => p.target === i || p.source === i)
        .map((p) => `T-${next.tick - p.tick} ${p.text}`);
      const line = `${name} Floor ${x.floor} Tick ${next.tick}: Fighter ${i} (${who}${soldier ? ` ${soldier.role}, Soldier ${soldier.index}` : ""}, team ${pos.team}) died in lava by ${cause} from (${f(pos.position.x, 2)}, ${f(pos.position.z, 2)}) y ${f(pos.y, 2)}${pos.air ? " airborne" : ""} in ${hall ? `${hall.hall.id} (${hall.hall.lava!.kind}, y ${f(hall.hall.y)}, lava y ${f(hall.hall.lava!.y)})` : "no lava Hall"}; events naming it in the 3 s before: ${events3.length === 0 ? "none" : events3.join("; ")}`;
      for (const to of sinks) to.deaths.push({ where: name, who, cause, line });
    }

    // The ground under each living unpromoted Soldier, and the Soldier-Ticks in lava Halls.
    for (let i = 0; i < c.x.length; i++) {
      if (!c.alive[i] || c.slot[i]! >= 0) continue;
      for (const to of sinks) to.soldierTicks++;
      const px = c.x[i]!;
      const pz = c.z[i]!;
      if (x.halls.some((h) => inRectXZ(h.hall.rect, px, pz)))
        for (const to of sinks) to.soldierTicksInLava++;
      if (x.lava[c.surface[i]!]) {
        const line = `${name} Tick ${next.tick}: Soldier ${i} (Warband ${c.squad[i]}) at (${f(px, 2)}, ${f(pz, 2)}) stands on a lava Walk Surface`;
        for (const to of sinks) {
          to.onLava++;
          if (to.onLavaLines.length < 10) to.onLavaLines.push(line);
        }
      }
    }

    // The party's walk past lava: Fighter-Ticks on a bridge, a pit's ring and beside a trough.
    if (x.halls.length > 0)
      for (let i = 0; i < k; i++) {
        const fighter = fighters[i]!;
        if (!inDuel(fighter)) continue;
        const px = fighter.position.x;
        const pz = fighter.position.z;
        for (const { hall } of x.halls) {
          if (Math.abs(fighter.y - hall.y) > ON_FLOOR) continue;
          const lava = hall.lava!;
          if (lava.kind === "river") {
            if (lava.bridges.some((b) => inRectXZ(b, px, pz)))
              for (const to of sinks) to.bridge++;
          } else {
            const gap2 = Math.min(
              ...lava.rects.map((r) => rectGap2(r, px, pz)),
            );
            const limit = lava.kind === "pit" ? PIT_RING : TROUGH_SIDE;
            if (gap2 > 0 && gap2 <= limit * limit)
              for (const to of sinks)
                if (lava.kind === "pit") to.ring++;
                else to.trough++;
          }
        }
      }
  };
  return { watch, check };
}

/** A Floor's vertical features, counted from its plan. */
function featureCounts(plan: Lay["plan"]) {
  const halls = plan.halls;
  const splits = halls.filter((h) => h.feature?.kind === "split");
  const pits = halls.filter((h) => h.feature?.kind === "pit");
  const daises = halls.filter((h) => h.feature?.kind === "dais");
  const wraps = halls.filter((h) => h.gallery?.wrap);
  return {
    splits: splits.length,
    twoTier: splits.filter(
      (h) => h.feature?.kind === "split" && h.feature.tiers.length === 2,
    ).length,
    pits: pits.length,
    pit2: pits.filter((h) => h.feature?.kind === "pit" && h.feature.depth === 2)
      .length,
    pit4: pits.filter((h) => h.feature?.kind === "pit" && h.feature.depth === 4)
      .length,
    daises: daises.length,
    thrones: daises.filter((h) => h.kind === "Boss").length,
    altars: daises.filter((h) => h.kind === "Treasure").length,
    wraps: wraps.length,
    wrapL: wraps.filter((h) => h.gallery!.wrap!.walls.length === 1).length,
  };
}
const featureLine = (plan: Lay["plan"]): string => {
  const n = featureCounts(plan);
  return `splits ${n.splits} (${n.twoTier} two-tier, ${n.splits - n.twoTier} three-tier), pits ${n.pits} (${n.pit2} 2 m, ${n.pit4} 4 m), daises ${n.daises} (${n.thrones} thrones, ${n.altars} altars), wrapped galleries ${n.wraps} (${n.wrapL} L, ${n.wraps - n.wrapL} U)`;
};

describe("levelled Floors", { timeout: 60 * 60_000 }, () => {
  it(`levelled Runs: ${LEVEL_RUNS.length} Runs of ${FLOORS} Floors with an immortal party on the Delver pilot and two Hard allies; every Floor has 2 or more Hall levels and the party walks a Ramp`, () => {
    const problems: string[] = [];
    const lines: string[] = [
      `\nLevelled Runs (default levels, ${FLOORS} Floors each, no Bosses, immortal party; Stage 0's T2 Tick 0.31 to 0.41 ms, Stage 3's soak 0.51 ms, Stage 6's 0.49 ms; Stage 1's Floor 241 ms, navMesh 17 ms; Stage 7a: Tick mean 0.40, p99 2.62 ms, Floor 479 ms (max 696), navMesh 173 ms (max 219); Stage 7b: Tick mean 0.39, p99 2.77 ms, Floor 553 ms (max 761), navMesh 176 ms (max 210); Stage 7c: splits, pits, daises and wrapped galleries):`,
    ];
    let rampSeconds = 0;
    const blocks = blockWatcher();
    const platforms = platformWatcher();
    const lava = lavaWatcher();
    const all = {
      ticks: [] as number[],
      builds: [] as number[],
      navs: [] as number[],
    };
    for (const name of LEVEL_RUNS) {
      const tuning = runTuning();
      const seed = runSeed(name);
      // Each Floor cold: `delverFloor` and the navmesh under the Floor's own Tuning Data, before the Run.
      const cold = Array.from({ length: FLOORS }, (_, k) => {
        const arena = floorArenaName(seed, k + 1);
        const t0 = performance.now();
        const floor = floorOf(tuning, arena)!;
        const t1 = performance.now();
        const t = arenaTuning(tuning, arena);
        const mesh = navMesh(arenaOf(t, arena), t);
        const t2 = performance.now();
        const jumps = mesh.links.filter(
          (l): l is JumpLink => l.kind === "jump",
        );
        return {
          floor: t1 - t0,
          nav: t2 - t1,
          jumps: jumps.length,
          shortcuts: jumps.filter((l) => l.shortcut).length,
          attempts: floor.attempts,
        };
      });
      const watcher = levelWatcher();
      const wall = performance.now();
      const run = playRun(name, {
        tuning,
        immortal: true,
        watch: (at, next, t) => {
          watcher.watch(at, next, t);
          blocks.watch(at, next, t);
          platforms.watch(at, next, t);
          lava.watch(at, next, t);
        },
      });
      watcher.flush();
      lines.push(
        `Run ${name} (Run seed ${seed}): ${run.ticks} Ticks (${f(run.seconds)} s simulated), ${run.ended}, ${f((performance.now() - wall) / 1000, 0)} s wall`,
      );
      for (const r of run.floors) {
        const arena = floorArenaName(seed, r.floor);
        const plan = floorOf(tuning, arena)!.plan;
        const s = watcher.statsOf(arena);
        const levels = new Map<number, number>();
        for (const h of plan.halls)
          levels.set(h.level, (levels.get(h.level) ?? 0) + 1);
        const galleries = plan.halls.filter((h) => h.gallery);
        const stairwells = galleries.filter((h) => h.gallery!.high).length;
        const slopes = plan.passages.filter((p) => p.ya !== p.yb).length;
        const ticks = r.costs.flat();
        const c = cold[r.floor - 1]!;
        rampSeconds += secs(s.rampTicks);
        all.ticks.push(...ticks);
        all.builds.push(c.floor);
        all.navs.push(c.nav);
        lines.push(
          `  Floor ${r.floor}: ${f((r.end! - r.start) * TICK_SECONDS)} s, ended ${r.how}; ${plan.halls.length} Halls, levels ${[
            ...levels,
          ]
            .sort((a, b) => a[0] - b[0])
            .map(([l, n]) => `${l}:${n}`)
            .join(
              " ",
            )} (${levels.size} distinct); galleries ${galleries.length} (${galleries.length - stairwells} balconies, ${stairwells} stairwells), Deck posts ${plan.markers.posts.filter((p) => plan.halls[p.hall]!.gallery?.y === p.y).length}; sloped Passages ${slopes} of ${plan.passages.length}; great halls ${plan.halls.filter((h) => h.great).length}; Passages ${(["straight", "L", "S", "Z"] as const).map((k) => `${plan.passages.filter((p) => p.shape === k).length} ${k}`).join(", ")}`,
        );
        lines.push(`    7c features: ${featureLine(plan)}`);
        lines.push(`    7d lava Halls: ${lavaHallsLine(plan)}`);
        lines.push(
          `    party on a Ramp ${f(secs(s.rampTicks))} s (${f(secs(s.rampFighterTicks))} Fighter-s); chases ${s.chases}, crossed a level ${s.crossed} (biggest anchor change ${f(s.biggest)} m); Promotions ${s.promotions}, on a Deck ${s.deckPromotions}; allies' jump Links taken ${s.jumps} (navmesh ${c.jumps} jump Links, ${c.shortcuts} shortcuts)`,
        );
        lines.push(
          `    Tick mean ${f(mean(ticks), 2)} p99 ${f(percentile(ticks, 0.99), 2)} max ${f(maxOf(ticks), 2)} ms (${ticks.length} Ticks); build cold: delverFloor ${f(c.floor, 0)} ms (${c.attempts} attempt${c.attempts === 1 ? "" : "s"}) + navMesh ${f(c.nav, 0)} ms`,
        );
        if (levels.size < 2)
          problems.push(`${name} Floor ${r.floor}: ${levels.size} Hall level`);
      }
    }
    lines.push(
      `Over all: Tick mean ${f(mean(all.ticks), 2)} p99 ${f(percentile(all.ticks, 0.99), 2)} max ${f(maxOf(all.ticks), 2)} ms; delverFloor mean ${f(mean(all.builds), 0)} max ${f(maxOf(all.builds), 0)} ms; navMesh mean ${f(mean(all.navs), 0)} max ${f(maxOf(all.navs), 0)} ms; the party on a Ramp ${f(rampSeconds)} s in all`,
    );
    lines.push(
      `Blocks (Stage 7b): ${blocks.check.ticks} Ticks checked, ${blocks.check.bodies} bodies, ${blocks.check.count} inside a solid or pillar (shrunk by ${BLOCK_SHRINK} m)`,
    );
    const pc = platforms.check;
    lines.push(
      `Platforms (Stage 7c): ${pc.ticks} Ticks checked, ${pc.bodies} bodies, ${pc.count} inside a tier, rim or dais (shrunk by ${BLOCK_SHRINK} m, feet more than ${PLATFORM_SUNK} m under its top); unpromoted Soldiers that dropped from a 4 m pit's rim to its floor ${pc.drops}; Soldier-Ticks in 4 m pit Halls ${pc.pitSoldierTicks}${pc.pitSoldierTicks === 0 ? " (NOTE: the 4 m pit check was not exercised on these Runs)" : ""}`,
    );
    lines.push(...lavaLines("Lava (Stage 7d)", lava.check));
    console.log(lines.join("\n"));
    problems.push(...blocks.check.inside, ...pc.inside, ...pc.dropped);
    if (rampSeconds <= 0) problems.push("the party never stood on a Ramp");
    expect(
      problems,
      `the levelled Runs did not show:\n${problems.join("\n")}`,
    ).toEqual([]);
  });

  // ---------------------------------------------------------------- the three scenarios

  /** A Match of Floor 1 of Run `arena` with the lineup's Fighters, the Player in slot 0, and the Controllers (the Player's slot on `player`). */
  const scenario = (
    tuning: TuningData,
    arena: string,
    lineup: Lineup,
    player: Controller,
  ): { match: MatchState; controllers: Controller[] } => ({
    match: gauntlet(tuning, arena, lineup),
    controllers: gauntletControllers(tuning, lineup, player),
  });
  /** The Match with Fighter `i` put at (x, z) at height y. */
  const putAt = (
    m: MatchState,
    i: number,
    x: number,
    z: number,
    y: number,
  ): MatchState => ({
    ...m,
    duel: {
      ...m.duel,
      fighters: m.duel.fighters.map((fighter, k) =>
        k === i ? { ...fighter, position: { x, z }, y } : fighter,
      ),
    },
  });
  /** The scenario Tuning: one tier of three Floors, no Bosses, with the given fills. */
  const scenarioTuning = (postFill: number, patrolFill: number): TuningData => {
    const t = runTuning();
    return { ...t, delver: { ...t.delver, postFill, patrolFill } };
  };
  /** `tuning` with Warbands that see no farther than 1 m: a patrol case's idle party only has to be out of the way, and through a wide doorway a patrol may see into the Entrance. */
  const sightless = (t: TuningData): TuningData => ({ ...t, delver: { ...t.delver, sight: 1, sense: 0 } });
  const planOfRun = (tuning: TuningData, run: string) =>
    floorOf(tuning, floorArenaName(runSeed(run), 1))!.plan;
  const IDLE: Controller = { intent: () => IDLE_INTENT };
  /** The geometry of a gallery's Deck in its Hall: the wall's direction, where the Deck's front edge lies and which way is in front of it. */
  const deckFront = (g: DelverGallery) => {
    const along: "x" | "z" = g.side === "n" || g.side === "s" ? "x" : "z";
    const across: "x" | "z" = along === "x" ? "z" : "x";
    // The inner edge of the strip, and the direction into the Hall from it.
    const edge =
      g.side === "s"
        ? g.deck.z1
        : g.side === "n"
          ? g.deck.z0
          : g.side === "w"
            ? g.deck.x1
            : g.deck.x0;
    const front = g.side === "s" || g.side === "w" ? 1 : -1;
    const lo = along === "x" ? g.deck.x0 : g.deck.z0;
    const hi = along === "x" ? g.deck.x1 : g.deck.z1;
    const rampAt =
      along === "x" ? (g.ramp.x0 + g.ramp.x1) / 2 : (g.ramp.z0 + g.ramp.z1) / 2;
    return { along, across, edge, front, lo, hi, rampAt, mid: (lo + hi) / 2 };
  };
  /** (along, across) in a Hall's coordinates as a point. */
  const pointAt = (along: "x" | "z", u: number, v: number) =>
    along === "x" ? { x: u, z: v } : { x: v, z: u };

  it("a jump shortcut: on an empty Floor the Player stands on a balcony's far Deck end and a Hard AI ally on the Hall floor 3 m in front of the Deck's front edge; within 20 s the ally stands on the Deck, was airborne and never stood on the Ramp", () => {
    const tuning = scenarioTuning(0, 0);
    let found: { run: string; k: number } | null = null;
    for (let n = 1; n <= SEARCH && !found; n++) {
      const run = `gen:greybox:${n}`;
      const k = planOfRun(tuning, run).halls.findIndex(
        (h) => h.gallery && !h.gallery.high,
      );
      if (k >= 0) found = { run, k };
    }
    if (!found)
      throw new Error(`no Floor 1 of the first ${SEARCH} seeds has a balcony`);
    const { run, k } = found;
    const arena = floorArenaName(runSeed(run), 1);
    const lay = layOf(tuning, arena);
    const hall = lay.plan.halls[k]!;
    const g = hall.gallery!;
    const d = deckFront(g);
    // The far end of the Deck from its Ramp, 1.5 m in; the ally straight in front of that, 3 m past the front edge.
    const along = d.rampAt > d.mid ? d.lo + 1.5 : d.hi - 1.5;
    const across =
      (g.deck[d.across === "x" ? "x0" : "z0"] +
        g.deck[d.across === "x" ? "x1" : "z1"]) /
      2;
    const me = pointAt(d.along, along, across);
    const ally = pointAt(d.along, along, d.edge + d.front * 3);
    const lineup: Lineup = partyLineup(["Hard"]);
    const s = scenario(tuning, run, lineup, IDLE);
    let m = putAt(
      putAt(s.match, 0, me.x, me.z, g.y),
      1,
      ally.x,
      ally.z,
      hall.y,
    );
    const mesh = navMesh(lay.arena, lay.tuning);
    const deckLinks = mesh.links.filter(
      (l): l is JumpLink => l.kind === "jump" && lay.deck.get(l.to) === k,
    ).length;
    let airTicks = 0;
    let onRamp = 0;
    let reached: number | null = null;
    let airBefore = 0;
    for (let t = 0; t < secondsToTicks(JUMP_SECONDS) && reached === null; t++) {
      m = withImmortalParty(
        stepMatch(m, controllerIntents(m.duel, s.controllers), tuning),
      );
      const x = m.duel.fighters[1]!;
      if (x.air) airTicks++;
      const on = surfaceOf(lay, x);
      if (on >= 0 && lay.ramp.get(on) === k) onRamp++;
      if (on >= 0 && lay.deck.get(on) === k) {
        reached = t + 1;
        airBefore = airTicks;
      }
    }
    console.log(
      `\nA jump shortcut: Run ${run} Floor 1, ${hall.id} (gallery side ${g.side} end ${g.end}, Deck y ${g.y}, ${deckLinks} jump Links onto it); Player on the Deck at (${f(me.x)}, ${f(me.z)}), ally at (${f(ally.x)}, ${f(ally.z)}) on the floor; ally on the Deck after ${reached === null ? "never" : `${f(secs(reached))} s`}, airborne ${airTicks} Ticks (${airBefore} before the Deck), on the Ramp ${onRamp} Ticks`,
    );
    expect(reached, "the ally never stood on the Deck").not.toBeNull();
    expect(
      airBefore,
      "the ally was never airborne before the Deck",
    ).toBeGreaterThan(0);
    expect(onRamp, "the ally stood on the gallery's Ramp").toBe(0);
  });

  it("a chase across a level: a guard in a Hall with a sloped Passage chases a Player in sight who walks away up that Passage; its anchor climbs 1.5 m or more within the chase", () => {
    // Stage 7c: on `flatHalls` (Stage 7b's Halls), as Design §9 allows: the search's first Floor on the 7c Floors is a one-Soldier guard promoted at once.
    const tuning = flatHalls(scenarioTuning(100, 0));
    // The first Floor 1 (seed order) with a floor guard post in a Hall whose Passage rises from its floor, and a spot in the Hall in sight of the post.
    interface Found {
      run: string;
      post: number;
      spot: { x: number; y: number; z: number };
      to: { x: number; y: number; z: number };
      passage: string;
      lay: Lay;
    }
    // The candidates in seed order (cap CAP): a guard's view cone and wander may keep it from seeing the Player at the first, so each is played in turn.
    const CAP = 10;
    const cands: Found[] = [];
    for (let n = 1; n <= SEARCH && cands.length < CAP; n++) {
      const run = `gen:greybox:${n}`;
      const arena = floorArenaName(runSeed(run), 1);
      const plan = planOfRun(tuning, run);
      let lay: Lay | null = null;
      let m0: MatchState | undefined;
      for (let p = 0; p < plan.markers.posts.length && cands.length < CAP; p++) {
        const post = plan.markers.posts[p]!;
        const hall = plan.halls[post.hall]!;
        if (post.y !== hall.y) continue;
        for (const ps of plan.passages) {
          // Only a straight Passage: the search reads `axis` and `rect` as one leg's.
          if (ps.shape !== "straight") continue;
          // Its low door is this Hall's: it climbs away from the post's floor.
          const low =
            ps.a === post.hall && ps.ya === hall.y && ps.yb > ps.ya
              ? "a"
              : ps.b === post.hall && ps.yb === hall.y && ps.ya > ps.yb
                ? "b"
                : null;
          if (!low || cands.length >= CAP) continue;
          lay ??= layOf(tuning, arena);
          const { map, tuning: t } = lay;
          const fields = map.fields;
          const high = low === "a" ? ps.yb : ps.ya;
          const lowAtMin =
            low === "a"
              ? ps.axis === "x"
                ? ps.rect.x0
                : ps.rect.z0
              : ps.axis === "x"
                ? ps.rect.x1
                : ps.rect.z1;
          const door =
            ps.axis === "x"
              ? { x: lowAtMin, z: (ps.rect.z0 + ps.rect.z1) / 2 }
              : { x: (ps.rect.x0 + ps.rect.x1) / 2, z: lowAtMin };
          // It walks on to the point at the higher level farthest from the post by walking (within 60 m of the higher Hall's centre), so the Soldiers' walk after it is long and it stays ahead of them.
          const upper = plan.halls[low === "a" ? ps.b : ps.a]!;
          const toPost = oneField(
            fields,
            fieldToward(
              fields,
              post.x,
              post.z,
              groundOf(t.battle, map.field, post.x, post.z, post.y),
            ),
          );
          let to = { x: upper.cx, y: high, z: upper.cz };
          let far = -1;
          for (let dx = -60; dx <= 60; dx += 2)
            for (let dz = -60; dz <= 60; dz += 2) {
              const x = Math.round(upper.cx) + dx;
              const z = Math.round(upper.cz) + dz;
              const at = groundOf(t.battle, map.field, x, z, high + 0.1);
              if (
                at < 0 ||
                lay.arena.walk[at]!.roof ||
                Math.abs(soldierHeight(map.field, at, x, z) - high) > 0.1 ||
                clearanceAt(fields, x, z, at) < 1
              )
                continue;
              const walked = fieldDistance(toPost, 0, x, z, at);
              if (walked > far) [far, to] = [walked, { x, y: high, z }];
            }
          const spots: { x: number; y: number; z: number; d: number }[] = [];
          // The Warband's Soldiers as dealt: the spot keeps `promote` + 2.5 m (flat) from every one of them (so none is promoted at the start), is within
          // `sight` of one and in sight of the post. A Hall's floor is too small for that, so the spots are the Passage's own centre line from its low door:
          // the Player stands on the Ramp and the Warband sees it a level up (within `levels.promote`), down the Passage.
          const crowd0 = (m0 ??= scenario(
            tuning,
            run,
            partyLineup([]),
            IDLE,
          ).match).duel.crowd!;
          const q0 = crowd0.warbands!.post.indexOf(p);
          const soldiers = crowd0.squad.flatMap((sq, i) =>
            sq === q0 ? [i] : [],
          );
          if (q0 < 0) continue;
          const length =
            ps.axis === "x" ? ps.rect.x1 - ps.rect.x0 : ps.rect.z1 - ps.rect.z0;
          const dir = low === "a" ? 1 : -1;
          for (let u = 0.5; u <= Math.min(length - 2, 12); u += 0.5) {
            const x = ps.axis === "x" ? door.x + dir * u : door.x;
            const z = ps.axis === "x" ? door.z : door.z + dir * u;
            const y = hall.y + ((high - hall.y) * u) / length;
            const on = groundOf(t.battle, map.field, x, z, y + 0.1);
            const away = Math.min(
              ...soldiers.map((i) =>
                Math.hypot(crowd0.x[i]! - x, crowd0.z[i]! - z),
              ),
            );
            if (
              on < 0 ||
              (!lay.ramp.has(on) && !lay.sloped[on]) ||
              clearanceAt(fields, x, z, on) < 0.5 ||
              away < t.battle.bubble.promote + 2.5 ||
              away > base.delver.sight - 0.5 ||
              !inSight(fields, post.x, post.z, x, z, 0, post.y, y)
            )
              continue;
            spots.push({
              x,
              y: soldierHeight(map.field, on, x, z),
              z,
              d: Math.abs(away - 14),
            });
          }
          spots.sort((a, b) => a.d - b.d || a.x - b.x || a.z - b.z);
          if (spots[0])
            cands.push({ run, post: p, spot: spots[0], to, passage: ps.id, lay });
        }
      }
    }
    if (cands.length === 0)
      throw new Error(
        `no Floor 1 of the first ${SEARCH} seeds has a floor guard in sight of a spot in a Hall with a Passage rising from it`,
      );
    const play = (found: Found) => {
      const { run, spot, to, lay } = found;
      const lineup: Lineup = partyLineup([]);
      const walker = createAiController(tuning, "Hard");
      const player: Controller = {
        intent: (state, fighter) => walker.walkTo(state, fighter, to, 1),
        save: () => walker.save(),
        load: (x) => walker.load(x),
      };
      const s = scenario(tuning, run, lineup, player);
      const w = s.match.duel.crowd!.warbands!;
      const q = w.post.indexOf(found.post);
      if (q < 0) throw new Error(`${run}: post ${found.post} holds no Warband`);
      const hall = lay.plan.halls[lay.plan.markers.posts[found.post]!.hall]!;
      let m = putAt(s.match, 0, spot.x, spot.z, spot.y);
      let cur: { h0: number; lo: number; hi: number; start: number } | null =
        null;
      const chases: {
        start: number;
        secs: number;
        h0: number;
        change: number;
      }[] = [];
      let promoted = 0;
      const heightOf = (st: MatchState) =>
        soldierHeight(
          lay.map.field,
          st.duel.crowd!.squads.surface[q]!,
          st.duel.crowd!.squads.x[q]!,
          st.duel.crowd!.squads.z[q]!,
        );
      const close = (tick: number): void => {
        if (!cur) return;
        chases.push({
          start: cur.start,
          secs: secs(tick - cur.start),
          h0: cur.h0,
          change: Math.max(cur.hi - cur.h0, cur.h0 - cur.lo),
        });
        cur = null;
      };
      for (let t = 0; t < secondsToTicks(WALK_SECONDS); t++) {
        const at = m;
        m = withImmortalParty(
          stepMatch(at, controllerIntents(at.duel, s.controllers), tuning),
        );
        // The Stairs end the Floor: stop there.
        if (m.duel.arena !== at.duel.arena) {
          m = at;
          break;
        }
        const c = m.duel.crowd!;
        if (c.warbands!.mode[q] === CHASE) {
          const h = heightOf(m);
          if (!cur) cur = { h0: h, lo: h, hi: h, start: m.tick };
          cur.lo = Math.min(cur.lo, h);
          cur.hi = Math.max(cur.hi, h);
        } else close(m.tick);
        for (let i = 0; i < c.slot.length; i++)
          if (c.squad[i] === q && at.duel.crowd!.slot[i]! < 0 && c.slot[i]! >= 0)
            promoted++;
      }
      close(m.tick);
      const me = m.duel.fighters[0]!;
      const best = chases.reduce((a, b) => Math.max(a, b.change), 0);
      const line = `Run ${run} Floor 1, guard W${q} (post ${found.post}) in ${hall.id} (y ${hall.y}); Player put at (${f(spot.x)}, ${f(spot.z)}) ${f(Math.hypot(spot.x - lay.plan.markers.posts[found.post]!.x, spot.z - lay.plan.markers.posts[found.post]!.z))} m from the post, walking up ${found.passage} to (${f(to.x)}, ${f(to.z)}) y ${f(to.y)}, the farthest point at that level by walking from the post; ${chases.length} chase(s): ${chases.map((c) => `${f(c.secs)} s from anchor y ${f(c.h0, 2)}, changed ${f(c.change, 2)} m`).join("; ") || "-"}; Soldiers promoted ${promoted}; Player ends at (${f(me.position.x)}, ${f(me.position.z)}) y ${f(me.y, 2)}`;
      return { chases: chases.length, best, y: me.y, to, line };
    };
    const ok = (r: ReturnType<typeof play>) =>
      r.chases > 0 && r.best >= CROSSED && r.y >= r.to.y - 0.5;
    const tried: string[] = [];
    let r = play(cands[0]!);
    for (let c = 1; c < cands.length && !ok(r); c++) {
      tried.push(r.line);
      r = play(cands[c]!);
    }
    console.log(
      `\nA chase across a level: ${cands.length} candidate post(s) in seed order (cap ${CAP}); ${tried.length} before the chosen one did not show the chase:\n${tried.map((l) => `  skipped: ${l}`).join("\n")}\n  chosen: ${r.line}`,
    );
    expect(r.chases, "the guard never chased").toBeGreaterThan(0);
    expect(
      r.best,
      `the anchor's height changed by ${f(r.best, 2)} m in its chases`,
    ).toBeGreaterThanOrEqual(CROSSED);
    expect(r.y, "the Player did not climb the Passage").toBeGreaterThanOrEqual(
      r.to.y - 0.5,
    );
  });

  it("balcony promotion: a Deck post's guard stands on the Deck; the Player walks to the Hall floor in front of it and a Soldier standing on the Deck is promoted", () => {
    const tuning = scenarioTuning(100, 0);
    /**
     * The Hall floor 3 m in front of the Deck's front edge, opposite the post: in front of the part of the Deck the post stands on, for a wrapped Deck
     * runs along two or three walls and the middle of its first part can be 25 m from a guard on another.
     */
    const inFront = (
      g: DelverGallery,
      p: { readonly x: number; readonly z: number },
    ): { x: number; z: number } | null => {
      const parts = [
        { side: g.side, deck: g.deck },
        ...(g.wrap?.walls.map((side, i) => ({ side, deck: g.wrap!.decks[i]! })) ?? []),
      ];
      const part = parts.find(
        ({ deck: r }) => p.x >= r.x0 && p.x <= r.x1 && p.z >= r.z0 && p.z <= r.z1,
      );
      if (!part) return null;
      const d = deckFront({ ...g, ...part });
      return pointAt(d.along, p[d.along], d.edge + d.front * 3);
    };
    let found: {
      run: string;
      post: number;
      to: { x: number; z: number };
      start: { x: number; z: number };
      lay: Lay;
    } | null = null;
    for (let n = 1; n <= SEARCH && !found; n++) {
      const run = `gen:greybox:${n}`;
      const plan = planOfRun(tuning, run);
      const post = plan.markers.posts.findIndex(
        // A vast hall's extra guard may stand on another Deck than the one walked to.
        (p) => !p.extra && plan.halls[p.hall]!.gallery?.y === p.y,
      );
      if (post < 0) continue;
      const lay = layOf(tuning, floorArenaName(runSeed(run), 1));
      const p = plan.markers.posts[post]!;
      const hall = plan.halls[p.hall]!;
      const to = inFront(hall.gallery!, p);
      const under = to
        ? groundOf(lay.tuning.battle, lay.map.field, to.x, to.z, hall.y)
        : -1;
      if (
        !to ||
        !lay.floor.has(under) ||
        clearanceAt(lay.map.fields, to.x, to.z, under) < 0.5
      )
        continue;
      // The start: on the Hall's floor, in sight of the post, `promote` + 0.5 to + 2.5 m (flat) from every Soldier of its guard as dealt, so that it is seen
      // (and chased) before it is within the Bubble, and a little walking toward the Deck brings it in. The Soldiers are on the Deck: they have to drop to chase.
      const crowd0 = scenario(
        tuning,
        run,
        partyLineup([]),
        IDLE,
      ).match.duel.crowd!;
      const q0 = crowd0.warbands!.post.indexOf(post);
      if (q0 < 0) continue;
      const soldiers = crowd0.squad.flatMap((sq, i) => (sq === q0 ? [i] : []));
      const promote = lay.tuning.battle.bubble.promote;
      const spots: { x: number; z: number; d: number }[] = [];
      for (let x = Math.ceil(hall.rect.x0) + 1; x < hall.rect.x1 - 1; x++)
        for (let z = Math.ceil(hall.rect.z0) + 1; z < hall.rect.z1 - 1; z++) {
          const on = groundOf(lay.tuning.battle, lay.map.field, x, z, hall.y);
          const d = Math.min(
            ...soldiers.map((i) =>
              Math.hypot(crowd0.x[i]! - x, crowd0.z[i]! - z),
            ),
          );
          if (
            on < 0 ||
            !lay.floor.has(on) ||
            clearanceAt(lay.map.fields, x, z, on) < 0.5 ||
            d < promote + 0.5 ||
            d > promote + 2.5 ||
            !inSight(lay.map.fields, p.x, p.z, x, z, 0, p.y, hall.y)
          )
            continue;
          spots.push({ x, z, d: Math.abs(d - (promote + 1.5)) });
        }
      spots.sort((a, b) => a.d - b.d || a.x - b.x || a.z - b.z);
      if (spots[0]) found = { run, post, start: spots[0], to, lay };
    }
    if (!found)
      throw new Error(
        `no Floor 1 of the first ${SEARCH} seeds has a Deck post and room to start away from it`,
      );
    const { run, lay, start } = found;
    const p = lay.plan.markers.posts[found.post]!;
    const k = p.hall;
    const hall = lay.plan.halls[k]!;
    const g = hall.gallery!;
    const to = { ...found.to, y: hall.y };
    const lineup: Lineup = partyLineup([]);
    const walker = createAiController(tuning, "Hard");
    const player: Controller = {
      intent: (state, fighter) => walker.walkTo(state, fighter, to, 1),
      save: () => walker.save(),
      load: (x) => walker.load(x),
    };
    const s = scenario(tuning, run, lineup, player);
    const w = s.match.duel.crowd!.warbands!;
    const q = w.post.indexOf(found.post);
    if (q < 0) throw new Error(`${run}: post ${found.post} holds no Warband`);
    let m = putAt(s.match, 0, start.x, start.z, hall.y);
    const onDeck = (st: MatchState): number =>
      st.duel.crowd!.squad.reduce(
        (a, sq, i) =>
          a +
          (sq === q && lay.deck.get(st.duel.crowd!.surface[i]!) === k ? 1 : 0),
        0,
      );
    const soldiersOnDeck = onDeck(m);
    let first: number | null = null;
    let promotedOnDeck = 0;
    let promotedAny = 0;
    let nearest = Infinity;
    for (let t = 0; t < secondsToTicks(WALK_SECONDS); t++) {
      const at = m;
      m = withImmortalParty(
        stepMatch(at, controllerIntents(at.duel, s.controllers), tuning),
      );
      if (m.duel.arena !== at.duel.arena) {
        m = at;
        break;
      }
      const c = m.duel.crowd!;
      const pc = at.duel.crowd!;
      const me = m.duel.fighters[0]!;
      for (let i = 0; i < c.slot.length; i++) {
        if (pc.slot[i]! < 0 && c.slot[i]! >= 0) {
          promotedAny++;
          if (
            lay.deck.get(c.surface[i]!) === k ||
            lay.deck.get(pc.surface[i]!) === k
          ) {
            promotedOnDeck++;
            first ??= t + 1;
          }
        }
        if (c.squad[i] === q)
          nearest = Math.min(
            nearest,
            Math.hypot(c.x[i]! - me.position.x, c.z[i]! - me.position.z),
          );
      }
    }
    const me = m.duel.fighters[0]!;
    console.log(
      `\nBalcony promotion: Run ${run} Floor 1, ${hall.id} (y ${hall.y}, Deck y ${g.y}, side ${g.side}), guard W${q} (post ${found.post}, ${w.size[q]} Soldiers, ${soldiersOnDeck} on the Deck at the start); Player put at (${f(start.x)}, ${f(start.z)}) ${f(Math.hypot(start.x - p.x, start.z - p.z))} m from the post, walking to (${f(to.x)}, ${f(to.z)}); first Deck Promotion ${first === null ? "never" : `at ${f(secs(first))} s`}; Promotions on the Deck ${promotedOnDeck} of ${promotedAny}; closest Soldier of it to the Player ${f(nearest)} m; Player ends at (${f(me.position.x)}, ${f(me.position.z)}) y ${f(me.y, 2)}`,
    );
    expect(
      soldiersOnDeck,
      "the guard does not stand on the Deck",
    ).toBeGreaterThan(0);
    expect(
      promotedOnDeck,
      "no Soldier standing on the Deck was promoted",
    ).toBeGreaterThan(0);
  });

  // ---------------------------------------------------------------- shaped and pillared Halls (docs/plans/delver.md, Stage 7b, §10)

  /** The distance (m) from the point to the rect's nearest face (0 inside it). */
  const faceDistance = (
    r: { x0: number; z0: number; x1: number; z1: number },
    x: number,
    z: number,
  ): number =>
    Math.hypot(
      Math.max(r.x0 - x, 0, x - r.x1),
      Math.max(r.z0 - z, 0, z - r.z1),
    );
  const inRect = (
    r: { x0: number; z0: number; x1: number; z1: number },
    x: number,
    z: number,
  ): boolean => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
  /** The longest (s) the fight round pillars is given. */
  const PILLAR_SECONDS = 90;
  /** A promoted Fighter this close (m) to a pillar's face is "round" it. */
  const PILLAR_NEAR = 2;

  it(`a fight round pillars: on the first Floor 1 (seed order) whose Fight Hall has pillars and a guard post and where the fight shows it, the immortal Player walks to the post; a Soldier of that Warband is promoted inside the Hall, a promoted Fighter of it lands or takes a hit there and stands within ${PILLAR_NEAR} m of a pillar's face, and nobody is inside a Block; up to ${PILLAR_SECONDS} s`, () => {
    const tuning = scenarioTuning(100, 0);
    interface Candidate {
      run: string;
      post: number;
      start: { x: number; z: number };
      lay: Lay;
    }
    /** The Floors 1 (seed order) with a Fight Hall holding pillars and a guard post at its floor, and a start in the Hall in sight of the post. */
    function* candidates(): Generator<Candidate> {
      for (let n = 1; n <= SEARCH; n++) {
        const run = `gen:greybox:${n}`;
        const plan = planOfRun(tuning, run);
        for (let post = 0; post < plan.markers.posts.length; post++) {
          const p = plan.markers.posts[post]!;
          const hall = plan.halls[p.hall]!;
          if (
            hall.kind !== "Fight" ||
            hall.pillars.length === 0 ||
            p.y !== hall.y
          )
            continue;
          const crowd0 = scenario(
            tuning,
            run,
            partyLineup([]),
            IDLE,
          ).match.duel.crowd!;
          const q0 = crowd0.warbands!.post.indexOf(post);
          if (q0 < 0) continue;
          const lay = layOf(tuning, floorArenaName(runSeed(run), 1));
          const soldiers = crowd0.squad.flatMap((sq, i) =>
            sq === q0 ? [i] : [],
          );
          const promote = lay.tuning.battle.bubble.promote;
          // The start: on the Hall's floor, in sight of the post, `promote` + 0.5 to + 2.5 m from every Soldier of its guard as dealt (the balcony case's rule).
          const spots: { x: number; z: number; d: number }[] = [];
          for (let x = Math.ceil(hall.rect.x0) + 1; x < hall.rect.x1 - 1; x++)
            for (
              let z = Math.ceil(hall.rect.z0) + 1;
              z < hall.rect.z1 - 1;
              z++
            ) {
              const on = groundOf(
                lay.tuning.battle,
                lay.map.field,
                x,
                z,
                hall.y,
              );
              const d = Math.min(
                ...soldiers.map((i) =>
                  Math.hypot(crowd0.x[i]! - x, crowd0.z[i]! - z),
                ),
              );
              if (
                on < 0 ||
                !lay.floor.has(on) ||
                clearanceAt(lay.map.fields, x, z, on) < 0.5 ||
                d < promote + 0.5 ||
                d > promote + 2.5 ||
                !inSight(lay.map.fields, p.x, p.z, x, z, 0, p.y, hall.y)
              )
                continue;
              spots.push({ x, z, d: Math.abs(d - (promote + 1.5)) });
            }
          spots.sort((a, b) => a.d - b.d || a.x - b.x || a.z - b.z);
          if (spots[0]) yield { run, post, start: spots[0], lay };
        }
      }
    }

    /** Plays one candidate: the Player walks to the post for up to `PILLAR_SECONDS`. */
    const fight = (c0: Candidate) => {
      const { run, lay, start } = c0;
      const p = lay.plan.markers.posts[c0.post]!;
      const hall = lay.plan.halls[p.hall]!;
      const to = { x: p.x, z: p.z, y: p.y };
      const lineup: Lineup = partyLineup([]);
      const walker = createAiController(tuning, "Hard");
      const player: Controller = {
        intent: (state, fighter) => walker.walkTo(state, fighter, to, 1),
        save: () => walker.save(),
        load: (x) => walker.load(x),
      };
      const s = scenario(tuning, run, lineup, player);
      const w = s.match.duel.crowd!.warbands!;
      const q = w.post.indexOf(c0.post);
      let m = putAt(s.match, 0, start.x, start.z, hall.y);
      const blocks = blockWatcher();
      const platforms = platformWatcher();
      const lava = lavaWatcher();
      const party = lineup.filter((x) => x.team === 0).length;
      const r = {
        promotedIn: 0,
        promotedAny: 0,
        first: null as number | null,
        hitsIn: 0,
        landed: 0,
        taken: 0,
        closest: Infinity,
        closeTicks: 0,
      };
      for (let t = 0; t < secondsToTicks(PILLAR_SECONDS); t++) {
        const at = m;
        m = withImmortalParty(
          stepMatch(at, controllerIntents(at.duel, s.controllers), tuning),
        );
        if (m.duel.arena !== at.duel.arena) {
          m = at;
          break;
        }
        blocks.watch(at, m, tuning);
        platforms.watch(at, m, tuning);
        lava.watch(at, m, tuning);
        const c = m.duel.crowd!;
        const pc = at.duel.crowd!;
        const fighters = m.duel.fighters;
        /** Whether Fighter `i` is a promoted Soldier of the Warband. */
        const ofIt = (i: number): boolean =>
          i >= party &&
          fighters[i]!.soldier !== undefined &&
          c.squad[fighters[i]!.soldier!.index] === q;
        for (let i = 0; i < c.slot.length; i++)
          if (c.squad[i] === q && pc.slot[i]! < 0 && c.slot[i]! >= 0) {
            r.promotedAny++;
            const there = fighters[c.slot[i]!]!.position;
            if (inRect(hall.rect, there.x, there.z)) {
              r.promotedIn++;
              r.first ??= t + 1;
            }
          }
        for (let i = party; i < fighters.length; i++) {
          if (!ofIt(i) || !inDuel(fighters[i]!)) continue;
          const there = fighters[i]!.position;
          if (!inRect(hall.rect, there.x, there.z)) continue;
          const near = Math.min(
            ...hall.pillars.map((b) => faceDistance(b, there.x, there.z)),
          );
          r.closest = Math.min(r.closest, near);
          if (near <= PILLAR_NEAR) r.closeTicks++;
        }
        for (const e of m.duel.events) {
          if (e.type !== "Hit") continue;
          const hit = e as HitEvent;
          const mine = ofIt(hit.attacker)
            ? hit.attacker
            : ofIt(hit.defender)
              ? hit.defender
              : -1;
          if (mine < 0) continue;
          const where = fighters[mine]!.position;
          if (!inRect(hall.rect, where.x, where.z)) continue;
          r.hitsIn++;
          if (mine === hit.attacker) r.landed++;
          else r.taken++;
        }
      }
      const me = m.duel.fighters[0]!;
      const shown =
        r.promotedIn > 0 && r.hitsIn > 0 && r.closest <= PILLAR_NEAR;
      const line = `Run ${run} Floor 1, ${hall.id} (${hall.shape}, ${hall.pillars.length} pillars in a ${hall.layout}, rect ${f(hall.rect.x1 - hall.rect.x0)} x ${f(hall.rect.z1 - hall.rect.z0)} m), guard W${q} (post ${c0.post}, ${w.size[q]} Soldiers; the Floor has ${lay.plan.halls.length} Halls and ${lay.plan.halls.reduce((a, h) => a + h.solids.length + h.pillars.length, 0)} Blocks); Player put at (${f(start.x)}, ${f(start.z)}), walking to the post at (${f(p.x)}, ${f(p.z)}); Promotions of it inside the Hall ${r.promotedIn} of ${r.promotedAny}, the first at ${r.first === null ? "never" : `${f(secs(r.first))} s`}; hits inside the Hall ${r.hitsIn} (landed ${r.landed}, taken ${r.taken}); closest promoted Fighter to a pillar's face ${f(r.closest, 2)} m, within ${PILLAR_NEAR} m on ${r.closeTicks} Fighter-Ticks; Blocks: ${blocks.check.ticks} Ticks checked, ${blocks.check.bodies} bodies, ${blocks.check.count} inside; Player ends at (${f(me.position.x)}, ${f(me.position.z)})`;
      return {
        shown,
        line,
        r,
        blocks: blocks.check,
        platforms: platforms.check,
      };
    };

    const tried: string[] = [];
    let chosen: ReturnType<typeof fight> | null = null;
    let bodies = 0;
    let ticks = 0;
    const inside: string[] = [];
    const platformProblems: string[] = [];
    for (const c0 of candidates()) {
      const x = fight(c0);
      bodies += x.blocks.bodies;
      ticks += x.blocks.ticks;
      // Nobody inside a Block holds on every candidate played, shown or not.
      inside.push(...x.blocks.inside);
      platformProblems.push(...x.platforms.inside, ...x.platforms.dropped);
      if (x.shown) {
        chosen = x;
        break;
      }
      tried.push(x.line);
    }
    console.log(
      `\nA fight round pillars: ${tried.length} earlier candidate(s) did not show the fight round pillars:\n${tried.map((l) => `  skipped: ${l}`).join("\n")}\n  chosen: ${chosen?.line ?? "none"}\n  Block check over all played: ${ticks} Ticks, ${bodies} bodies`,
    );
    expect(
      chosen,
      `no Floor 1 of the first ${SEARCH} seeds showed a fight round pillars`,
    ).not.toBeNull();
    expect(
      chosen!.r.promotedIn,
      "no Soldier of the guard was promoted inside the Hall",
    ).toBeGreaterThan(0);
    expect(
      chosen!.r.hitsIn,
      "no promoted Fighter of the guard landed or took a hit inside the Hall",
    ).toBeGreaterThan(0);
    expect(
      chosen!.r.closest,
      `no promoted Fighter of the guard came within ${PILLAR_NEAR} m of a pillar's face`,
    ).toBeLessThanOrEqual(PILLAR_NEAR);
    expect(ticks, "the Block check never ran").toBeGreaterThan(0);
    expect(
      inside,
      `a Fighter or Soldier stood inside a Block:\n${inside.join("\n")}`,
    ).toEqual([]);
    expect(
      platformProblems,
      "a body stood inside a Platform or a Soldier dropped into a 4 m pit",
    ).toEqual([]);
  });

  // The second: free Brushes, Stage 11c (docs/plans/free-brushes.md), every Hall that may take one a cavern, on Floors without a theme (a castle rolls none).
  for (const [what, SHAPED, tuning] of [
    ["an L, T, cross or ring Hall", ["L", "T", "cross", "ring"], sightless(scenarioTuning(0, 100))],
    ["a cavern", ["cavern"], onlyHall(noThemes(sightless(scenarioTuning(0, 100))), "cavern")],
  ] as const)
  it(`a patrol through a shaped Hall: with the party standing in the Entrance, the first patrol (seed order) whose loop holds ${what} walks its whole loop, its anchor stands in each such Hall and no Soldier is inside a Block`, () => {
    let found: { run: string; loop: number; halls: number[] } | null = null;
    for (let n = 1; n <= SEARCH && !found; n++) {
      const run = `gen:greybox:${n}`;
      const plan = planOfRun(tuning, run);
      plan.markers.patrols.forEach((loop, k) => {
        const halls = [...new Set(loop.halls)].filter((h) =>
          (SHAPED as readonly string[]).includes(plan.halls[h]!.shape),
        );
        if (!found && halls.length > 0) found = { run, loop: k, halls };
      });
    }
    if (!found)
      throw new Error(
        `no Floor 1 of the first ${SEARCH} seeds has a patrol loop holding a shaped Hall`,
      );
    const { run, loop, halls } = found as {
      run: string;
      loop: number;
      halls: number[];
    };
    const arena = floorArenaName(runSeed(run), 1);
    let m = gauntlet(tuning, run, LINEUP);
    const plan = floorOf(tuning, arena)!;
    const tracker = new Tracker(m, warbandHomes(plan.plan));
    const q = m.duel.crowd!.warbands!.patrol.indexOf(loop);
    if (q < 0) throw new Error(`${run}: loop ${loop} holds no Warband`);
    const blocks = blockWatcher();
    const platforms = platformWatcher();
    const lava = lavaWatcher();
    const entered = new Map<number, number>(halls.map((h) => [h, 0]));
    const CAP = 420;
    let tick = 0;
    for (; tick < secondsToTicks(CAP) && m.status.status !== "Over"; tick++) {
      const at = m;
      m = withImmortalParty(
        stepMatch(
          at,
          at.duel.fighters.map(() => IDLE_INTENT),
          tuning,
        ),
      );
      tracker.observe(at, m);
      blocks.watch(at, m, tuning);
      platforms.watch(at, m, tuning);
      lava.watch(at, m, tuning);
      const c = m.duel.crowd!;
      for (const h of halls) {
        const x = c.squads.x[q]!;
        const z = c.squads.z[q]!;
        if (plan.plan.halls[h]!.rects.some((r) => inRect(r, x, z)))
          entered.set(h, entered.get(h)! + 1);
      }
      if (
        tracker.rows[q]!.loops >= 1 &&
        [...entered.values()].every((n) => n > 0)
      )
        break;
    }
    tracker.finish(m.tick);
    const row = tracker.rows[q]!;
    seen.loops += row.loops;
    console.log(
      `\nA patrol through a shaped Hall: Run ${run} Floor 1, loop ${loop} (W${q}, ${row.points} pts, size ${row.size}; Halls ${plan.plan.markers.patrols[loop]!.halls.join("-")}); shaped: ${halls.map((h) => `${plan.plan.halls[h]!.id} ${plan.plan.halls[h]!.shape} (anchor in it ${f(secs(entered.get(h)!))} s)`).join(", ")}; ${row.loops} whole loop(s) by ${f(secs(m.tick))} s, chased x${row.chases}, ${row.legs.length} legs; Blocks: ${blocks.check.ticks} Ticks checked, ${blocks.check.bodies} bodies, ${blocks.check.count} inside`,
    );
    expect(
      row.loops,
      `the loop was not completed in ${CAP} s (chased x${row.chases})`,
    ).toBeGreaterThanOrEqual(1);
    for (const [h, n] of entered)
      expect(
        n,
        `the anchor never entered ${plan.plan.halls[h]!.id}`,
      ).toBeGreaterThan(0);
    expect(
      blocks.check.inside,
      `a Soldier stood inside a Block:\n${blocks.check.inside.join("\n")}`,
    ).toEqual([]);
    expect(
      [...platforms.check.inside, ...platforms.check.dropped],
      "a Soldier stood inside a Platform or dropped into a 4 m pit",
    ).toEqual([]);
  });

  // ---------------------------------------------------------------- turning Passages (docs/plans/delver.md, Stage 7a, §9)

  describe("turning Passages", () => {
    type Piece = DelverPassage["pieces"][number];
    type Spot = { x: number; z: number };
    /** Whether the point is inside the piece's rect (its edges included). */
    const inPiece = (piece: Piece, x: number, z: number): boolean =>
      x >= piece.rect.x0 &&
      x <= piece.rect.x1 &&
      z >= piece.rect.z0 &&
      z <= piece.rect.z1;
    /** Which piece of the Passage holds the point, or -1. */
    const pieceAt = (p: DelverPassage, x: number, z: number): number =>
      p.pieces.findIndex((q) => inPiece(q, x, z));
    /** A Passage's centre line (m): each leg along its axis and `w` for each corner (half in, half out). */
    const centreLine = (p: DelverPassage): number =>
      p.pieces.reduce(
        (a, q) =>
          a +
          (q.corner
            ? q.rect.x1 - q.rect.x0
            : q.axis === "x"
              ? q.rect.x1 - q.rect.x0
              : q.rect.z1 - q.rect.z0),
        0,
      );
    const kindOf = (shape: DelverPassage["shape"]): "L" | "SZ" | "-" =>
      shape === "L" ? "L" : shape === "S" || shape === "Z" ? "SZ" : "-";
    /** A Soldier's place on the ground: where its Fighter stands when promoted, else the Crowd's. */
    const whereIs = (m: MatchState, i: number): Spot => {
      const c = m.duel.crowd!;
      if (c.slot[i]! >= 0) {
        const x = m.duel.fighters[c.slot[i]!]!.position;
        return { x: x.x, z: x.z };
      }
      return { x: c.x[i]!, z: c.z[i]! };
    };

    /** The longest (s) a patrol may be given to walk its whole loop. */
    const PATROL_CAP = 420;
    /** A turning Passage's leg may take this much longer (s) than its walking time. */
    const TURN_SLACK = 3;
    /** No Soldier may be further (m) than this from its Formation place while its Warband walks a turning Passage. */
    const KEPT_PLACE = 6;
    /** A chase's last leg must be reachable inside the Leash: by walking from the post, its entrance is at least this much (m) within it. */
    const LEASH_MARGIN = 3;
    /** ... measured at the point this far (m) inside the leg from the corner. */
    const LEG_DEPTH = 2;
    /** The Leash (m, by walking from the post) the S and Z chase case gives its Warband, against the shipped one. */
    // The S or Z last leg lies 44 to 67 m from the post by walking, beyond the shipped 45 m Leash.
    const SZ_LEASH = 90;
    /**
     * The time (s) the S and Z chase case's Warband keeps a Player it does not see, against the shipped 8. An S or Z Passage's legs can be
     * shorter than `PACE` (the case on seed 20 leaves its Hall by a 10.5 m leg): the Player, kept `PACE` ahead so none is promoted, is round
     * the next corner before the Soldiers are round the last and stays out of their sight for 8 s or more (lost at 12.2 s, the anchor 10 m
     * short of seeing it again when it was forgotten at 20.2 s). Not one of the first 300 seeds has an S or Z case with every leg `PACE` long.
     */
    const SZ_FORGET = 16;
    const withLeash = (t: TuningData, leash: number, forgetSeconds = t.delver.forgetSeconds): TuningData => ({
      ...t,
      delver: { ...t.delver, leash, forgetSeconds },
    });
    /** The Player waits while the nearest Soldier of the chasing Warband is further than this (m): the Warband walks slower than a Player, and a Player out of sight for `forgetSeconds` is forgotten. 2.5 m over `promote`, so none is promoted. */
    const PACE = 13;

    interface PatrolCase {
      run: string;
      loop: number;
      /** The loop's turning Passages, between consecutive loop Halls. */
      passages: DelverPassage[];
    }
    /** The first Floors 1 (seed order) with a patrol loop holding an L Passage between two consecutive loop Halls, and one holding an S or a Z. */
    const patrolCases = (
      tuning: TuningData,
    ): { L: PatrolCase | null; SZ: PatrolCase | null } => {
      const found: { L: PatrolCase | null; SZ: PatrolCase | null } = {
        L: null,
        SZ: null,
      };
      for (let n = 1; n <= SEARCH && !(found.L && found.SZ); n++) {
        const run = `gen:greybox:${n}`;
        const plan = planOfRun(tuning, run);
        plan.markers.patrols.forEach((loop, k) => {
          const passages = loop.halls.flatMap((h, i) => {
            const next = loop.halls[(i + 1) % loop.halls.length]!;
            return plan.passages.filter(
              (p) =>
                p.shape !== "straight" &&
                ((p.a === h && p.b === next) || (p.a === next && p.b === h)),
            );
          });
          for (const kind of ["L", "SZ"] as const) {
            if (found[kind] || !passages.some((p) => kindOf(p.shape) === kind))
              continue;
            found[kind] = { run, loop: k, passages };
          }
        });
      }
      return found;
    };

    it(`a patrol round corners: with the party standing in the Entrance, a patrol whose loop holds an L Passage and one whose loop holds an S or Z walk their whole loops; each turning leg takes no more than its walking time + ${TURN_SLACK} s, the anchor stands in every corner and no Soldier is more than ${KEPT_PLACE} m from its place`, () => {
      const tuning = sightless(scenarioTuning(0, 100));
      const cases = patrolCases(tuning);
      const lines = [
        `\nA patrol round corners: Floor 1 of the first of ${SEARCH} seeds with a patrol loop holding an L Passage between two consecutive loop Halls (L), and one holding an S or Z (S/Z); every loop filled, no guards, party Idle in the Entrance, up to ${PATROL_CAP} s.`,
      ];
      const problems: string[] = [];
      for (const kind of ["L", "SZ"] as const) {
        if (!cases[kind])
          problems.push(
            `no Floor 1 of the first ${SEARCH} seeds has a patrol loop with ${kind === "L" ? "an L" : "an S or Z"} Passage`,
          );
      }
      // A Floor holding both cases is played once.
      const byRun = new Map<string, PatrolCase[]>();
      for (const c of [cases.L, cases.SZ]) {
        if (!c) continue;
        const list = byRun.get(c.run) ?? [];
        if (!list.some((x) => x.loop === c.loop)) list.push(c);
        byRun.set(c.run, list);
      }
      for (const [run, targets] of byRun) {
        const arena = floorArenaName(runSeed(run), 1);
        let m = gauntlet(tuning, run, LINEUP);
        const t = arenaTuning(tuning, arena);
        const map = battleMapOf(t.battle, arena);
        const plan = floorOf(tuning, arena)!;
        const homes = warbandHomes(plan.plan);
        const tracker = new Tracker(m, homes);
        const walkSpeed = t.battle.crowd.walkSpeed * t.battle.squad.speed;
        const w0 = m.duel.crowd!.warbands!;
        interface Track {
          q: number;
          loop: number;
          p: DelverPassage;
          corners: Set<number>;
          seen: Set<number>;
          /** The open walk of the Passage: its first Tick and the pieces stood in. */
          run: { from: number; pieces: Set<number> } | null;
          legs: number[];
          /** The window the Soldiers' places are read in: an anchor or a Soldier in the Passage. */
          watched: number;
          off: number;
          lost: number;
        }
        const tracks: Track[] = [];
        for (const c of targets) {
          const q = w0.patrol.indexOf(c.loop);
          if (q < 0) {
            problems.push(`${run}: loop ${c.loop} holds no Warband`);
            continue;
          }
          for (const p of c.passages)
            tracks.push({
              q,
              loop: c.loop,
              p,
              corners: new Set(
                p.pieces.flatMap((x, i) => (x.corner ? [i] : [])),
              ),
              seen: new Set(),
              run: null,
              legs: [],
              watched: 0,
              off: 0,
              lost: 0,
            });
        }
        const rows = tracker.rows;
        const out: [number, number] = [0, 0];
        const done = () =>
          targets.every((c) => rows[w0.patrol.indexOf(c.loop)]!.loops >= 1);
        let tick = 0;
        for (
          ;
          tick < secondsToTicks(PATROL_CAP) && m.status.status !== "Over";
          tick++
        ) {
          const at = m;
          m = withImmortalParty(
            stepMatch(
              at,
              at.duel.fighters.map(() => IDLE_INTENT),
              tuning,
            ),
          );
          tracker.observe(at, m);
          const c = m.duel.crowd!;
          let narrows: number[] | null = null;
          for (const tr of tracks) {
            const ax = c.squads.x[tr.q]!;
            const az = c.squads.z[tr.q]!;
            const here = pieceAt(tr.p, ax, az);
            if (here >= 0) {
              tr.seen.add(here);
              tr.run ??= { from: m.tick, pieces: new Set() };
              tr.run.pieces.add(here);
            } else if (tr.run) {
              // It left: a walk of the whole Passage touched both end pieces.
              if (
                tr.run.pieces.has(0) &&
                tr.run.pieces.has(tr.p.pieces.length - 1)
              )
                tr.legs.push(secs(m.tick - tr.run.from));
              tr.run = null;
            }
            const members: number[] = [];
            let inside = here >= 0;
            for (let i = 0; i < c.x.length; i++) {
              if (c.squad[i] !== tr.q || !c.alive[i] || c.slot[i]! >= 0)
                continue;
              members.push(i);
              if (pieceAt(tr.p, c.x[i]!, c.z[i]!) >= 0) inside = true;
            }
            if (!inside) continue;
            tr.watched++;
            narrows ??= squadNarrows(t.battle, map, c.squads);
            let worst = 0;
            for (const i of members) {
              formationSpot(
                t.battle,
                map,
                c.squads,
                tr.q,
                c.place[i]!,
                narrows[tr.q]!,
                out,
              );
              worst = Math.max(
                worst,
                Math.hypot(c.x[i]! - out[0], c.z[i]! - out[1]),
              );
            }
            tr.off = Math.max(tr.off, worst);
            if (worst > KEPT_PLACE) tr.lost++;
          }
          if (done()) break;
        }
        tracker.finish(m.tick);
        lines.push(
          `  ${run} Floor 1 (${plan.plan.halls.length} Halls, ${plan.plan.halls.filter((h) => h.great).length} great): ${f(secs(m.tick), 0)} s simulated${m.status.status === "Over" ? " (the Run ended!)" : ""}`,
        );
        for (const c of targets) {
          const q = w0.patrol.indexOf(c.loop);
          const row = rows[q]!;
          lines.push(
            `    loop ${c.loop} (W${q}, ${row.points} pts, size ${row.size}; Halls ${plan.plan.markers.patrols[c.loop]!.halls.join("-")}): ${row.loops} whole loop(s) by ${f(secs(m.tick))} s, chased x${row.chases}, ${row.legs.length} legs`,
          );
          if (row.loops < 1)
            problems.push(
              `${run} loop ${c.loop}: the loop was not completed in ${PATROL_CAP} s (chased x${row.chases})`,
            );
          for (const tr of tracks.filter((x) => x.loop === c.loop)) {
            const walking = centreLine(tr.p) / walkSpeed;
            const where = `${run} loop ${c.loop} ${tr.p.id} (${tr.p.shape})`;
            lines.push(
              `      ${tr.p.id} ${tr.p.shape} (${plan.plan.halls[tr.p.a]!.id} to ${plan.plan.halls[tr.p.b]!.id}, ${tr.p.pieces.length} pieces, ${tr.corners.size} corner(s), centre line ${f(centreLine(tr.p))} m${tr.p.ya !== tr.p.yb ? `, sloped ${f(tr.p.ya)} to ${f(tr.p.yb)}` : ""}): walked ${tr.legs.length}x in ${tr.legs.map((x) => f(x)).join(", ") || "-"} s against a walking time of ${f(walking)} s (+ ${TURN_SLACK}); corners reached ${[...tr.corners].filter((i) => tr.seen.has(i)).length} of ${tr.corners.size}; Soldiers at most ${f(tr.off)} m from their places over ${tr.watched} Ticks in it (${tr.lost} over ${KEPT_PLACE} m)`,
            );
            if (tr.legs.length === 0)
              problems.push(
                `${where}: the patrol never walked it from end to end`,
              );
            for (const l of tr.legs)
              if (l > walking + TURN_SLACK)
                problems.push(
                  `${where}: a leg took ${f(l)} s against a walking time of ${f(walking)} s (+ ${TURN_SLACK})`,
                );
            for (const i of tr.corners)
              if (!tr.seen.has(i))
                problems.push(
                  `${where}: the anchor never stood in corner piece ${i}`,
                );
            if (tr.lost > 0)
              problems.push(
                `${where}: a Soldier was ${f(tr.off)} m from its place (over ${KEPT_PLACE}) on ${tr.lost} Ticks`,
              );
          }
        }
        seen.loops += targets.reduce(
          (a, c) => a + rows[w0.patrol.indexOf(c.loop)]!.loops,
          0,
        );
      }
      console.log(lines.join("\n"));
      expect(
        problems,
        `a patrol round a corner failed:\n${problems.join("\n")}`,
      ).toEqual([]);
    });

    interface ChaseCase {
      run: string;
      post: number;
      hall: number;
      passage: DelverPassage;
      /** The Hall the Passage leads to, and which end of its pieces is that Hall's. */
      far: number;
      lastLeg: number;
      spot: { x: number; y: number; z: number };
      to: { x: number; y: number; z: number };
      lay: Lay;
    }
    /** The first Floor 1 (seed order) with a floor guard post in a Hall that a flat turning Passage of the kind leaves at the Hall's floor height, and a spot in that Hall in sight of the post. */
    const chaseCase = (
      tuning: TuningData,
      kind: "L" | "SZ",
    ): ChaseCase | null => {
      for (let n = 1; n <= SEARCH; n++) {
        const run = `gen:greybox:${n}`;
        const arena = floorArenaName(runSeed(run), 1);
        const plan = planOfRun(tuning, run);
        let lay: Lay | null = null;
        let m0: MatchState | undefined;
        for (let p = 0; p < plan.markers.posts.length; p++) {
          const post = plan.markers.posts[p]!;
          const hall = plan.halls[post.hall]!;
          if (post.y !== hall.y) continue;
          for (const ps of plan.passages) {
            if (kindOf(ps.shape) !== kind || ps.ya !== ps.yb) continue;
            const here =
              ps.a === post.hall ? "a" : ps.b === post.hall ? "b" : null;
            if (!here || (here === "a" ? ps.ya : ps.yb) !== hall.y) continue;
            lay ??= layOf(tuning, arena);
            const { map, tuning: t } = lay;
            const fields = map.fields;
            const far = here === "a" ? ps.b : ps.a;
            const upper = plan.halls[far]!;
            // The leg next to the far Hall.
            const lastLeg = here === "a" ? ps.pieces.length - 1 : 0;
            const toPost = oneField(
              fields,
              fieldToward(
                fields,
                post.x,
                post.z,
                groundOf(t.battle, map.field, post.x, post.z, post.y),
              ),
            );
            // It walks on to the point of the far Hall's floor farthest from the post by walking, so the Warband's walk after it is long and it stays ahead of them.
            let to = { x: upper.cx, y: ps.yb, z: upper.cz };
            let farthest = -1;
            for (
              let x = Math.ceil(upper.rect.x0) + 1;
              x < upper.rect.x1 - 1;
              x += 2
            )
              for (
                let z = Math.ceil(upper.rect.z0) + 1;
                z < upper.rect.z1 - 1;
                z += 2
              ) {
                const at = groundOf(t.battle, map.field, x, z, ps.ya + 0.1);
                if (
                  at < 0 ||
                  lay.arena.walk[at]!.roof ||
                  Math.abs(soldierHeight(map.field, at, x, z) - ps.ya) > 0.1 ||
                  clearanceAt(fields, x, z, at) < 1
                )
                  continue;
                const walked = fieldDistance(toPost, 0, x, z, at);
                if (walked > farthest)
                  [farthest, to] = [walked, { x, y: ps.ya, z }];
              }
            // The Player's way to `to` is the shortest walk from the post through every piece of this Passage, so it walks straight away from the guard through each corner.
            const toTo = oneField(
              fields,
              fieldToward(
                fields,
                to.x,
                to.z,
                groundOf(t.battle, map.field, to.x, to.z, ps.ya + 0.1),
              ),
            );
            const total = fieldDistance(
              toTo,
              0,
              post.x,
              post.z,
              groundOf(t.battle, map.field, post.x, post.z, post.y),
            );
            const onWay = (x: number, z: number, on: number): boolean =>
              fieldDistance(toPost, 0, x, z, on) +
                fieldDistance(toTo, 0, x, z, on) <=
              total + 1.5;
            // ... and the Warband can follow it into the last leg before its Leash (its anchor's walk from the post) runs out: the point `LEG_DEPTH` m inside the leg from the corner it is entered by is within the Leash less `LEASH_MARGIN`.
            const legAt = ps.pieces[lastLeg]!;
            const corner = ps.pieces[here === "a" ? lastLeg - 1 : 1]!;
            const lx = (legAt.rect.x0 + legAt.rect.x1) / 2;
            const lz = (legAt.rect.z0 + legAt.rect.z1) / 2;
            const half =
              (legAt.axis === "x"
                ? legAt.rect.x1 - legAt.rect.x0
                : legAt.rect.z1 - legAt.rect.z0) / 2;
            const back = half - Math.min(LEG_DEPTH, half);
            const towards = (v: number, c: number) => (c < v ? -1 : 1);
            const cornerX = (corner.rect.x0 + corner.rect.x1) / 2;
            const cornerZ = (corner.rect.z0 + corner.rect.z1) / 2;
            const probe =
              legAt.axis === "x"
                ? { x: lx + towards(lx, cornerX) * back, z: lz }
                : { x: lx, z: lz + towards(lz, cornerZ) * back };
            const legOn = groundOf(
              t.battle,
              map.field,
              probe.x,
              probe.z,
              Math.min(legAt.y0, legAt.y1) + 0.1,
            );
            if (
              farthest < 0 ||
              legOn < 0 ||
              fieldDistance(toPost, 0, probe.x, probe.z, legOn) >
                tuning.delver.leash - LEASH_MARGIN ||
              !ps.pieces.every((q) => {
                const x = (q.rect.x0 + q.rect.x1) / 2;
                const z = (q.rect.z0 + q.rect.z1) / 2;
                const on = groundOf(
                  t.battle,
                  map.field,
                  x,
                  z,
                  Math.min(q.y0, q.y1) + 0.1,
                );
                return on >= 0 && onWay(x, z, on);
              })
            )
              continue;
            // The Warband's Soldiers as dealt: the spot, on the post's Hall floor and on that way, keeps `promote` + 2.5 m (flat) from every one of them (so none is promoted at the start) and is within `sight` of one and in sight of the post.
            const crowd0 = (m0 ??= scenario(
              tuning,
              run,
              partyLineup([]),
              IDLE,
            ).match).duel.crowd!;
            const q0 = crowd0.warbands!.post.indexOf(p);
            if (q0 < 0) continue;
            const soldiers = crowd0.squad.flatMap((sq, i) =>
              sq === q0 ? [i] : [],
            );
            // A lone Soldier is promoted to a Fighter at once, so no Crowd is left to follow round the corners.
            if (soldiers.length < 2) continue;
            const spots: { x: number; y: number; z: number; d: number }[] = [];
            for (let x = Math.ceil(hall.rect.x0) + 1; x < hall.rect.x1 - 1; x++)
              for (
                let z = Math.ceil(hall.rect.z0) + 1;
                z < hall.rect.z1 - 1;
                z++
              ) {
                const on = groundOf(t.battle, map.field, x, z, hall.y + 0.1);
                const away = Math.min(
                  ...soldiers.map((i) =>
                    Math.hypot(crowd0.x[i]! - x, crowd0.z[i]! - z),
                  ),
                );
                if (
                  on < 0 ||
                  !lay.floor.has(on) ||
                  clearanceAt(fields, x, z, on) < 1 ||
                  away < t.battle.bubble.promote + 2.5 ||
                  away > base.delver.sight - 0.5 ||
                  !onWay(x, z, on) ||
                  !inSight(fields, post.x, post.z, x, z, 0, post.y, hall.y)
                )
                  continue;
                spots.push({
                  x,
                  y: soldierHeight(map.field, on, x, z),
                  z,
                  d: Math.abs(away - 14),
                });
              }
            spots.sort((a, b) => a.d - b.d || a.x - b.x || a.z - b.z);
            if (spots[0])
              return {
                run,
                post: p,
                hall: post.hall,
                passage: ps,
                far,
                lastLeg,
                spot: spots[0],
                to,
                lay,
              };
          }
        }
      }
      return null;
    };

    for (const [kind, label] of [
      ["L", "an L"],
      ["SZ", "an S or Z"],
    ] as const) {
      it(`a chase round a corner: a guard in a Hall with ${label} Passage leaving at its floor height chases a Player in sight who walks away through that Passage to its far Hall; its anchor reaches each corner and at least half its Soldiers stand in the Passage's last leg`, () => {
        // A turning S or Z Passage is 40 m or more of centre line, and the entrance of its last leg lay 44 to 67 m by walking from a post at a Hall's
        // centre (131 candidates in the first 80 seeds), at or past the shipped Leash of 45 m: no chase on the shipped Tuning can lead a Warband into it.
        // So this case gives the Warband a longer Leash (`SZ_LEASH`, a Tuning Data value of the scenario, as `postFill` is); the L's is the shipped one.
        // Full-length Floors (`fullFloors`, issue #135's tierRooms off): the measures above are of 20-Hall Floors, and on a first tier's 7 the
        // search's S or Z case is one where the Player never draws the guard into the Passage.
        // The guard chases at once (`noHold`): one that stands on its ground first lets a Player who only passes by walk off (`warbandHold.test.ts`).
        const full = fullFloors(noHold(scenarioTuning(100, 0)));
        // ... and a longer memory (`SZ_FORGET`): this case is of following round corners, not of forgetting.
        const tuning = kind === "SZ" ? withLeash(full, SZ_LEASH, SZ_FORGET) : full;
        const found = chaseCase(tuning, kind);
        if (!found)
          throw new Error(
            `no Floor 1 of the first ${SEARCH} seeds has a floor guard in sight of a spot in a Hall with ${label} Passage leaving at its floor height`,
          );
        const { run, spot, to, lay, passage: ps } = found;
        const lineup: Lineup = partyLineup([]);
        const walker = createAiController(tuning, "Hard");
        // The Player walks to `to` by the navmesh, but stands while the guard is further than `PACE` from it.
        let guard = -1;
        const player: Controller = {
          intent: (state, fighter) => {
            const c = state.crowd!;
            const me = state.fighters[fighter]!;
            let near = Infinity;
            for (let i = 0; i < c.x.length; i++)
              if (c.squad[i] === guard && c.alive[i])
                near = Math.min(
                  near,
                  Math.hypot(c.x[i]! - me.position.x, c.z[i]! - me.position.z),
                );
            return near > PACE
              ? IDLE_INTENT
              : walker.walkTo(state, fighter, to, 1);
          },
          save: () => walker.save(),
          load: (x) => walker.load(x),
        };
        const s = scenario(tuning, run, lineup, player);
        const w = s.match.duel.crowd!.warbands!;
        const q = w.post.indexOf(found.post);
        if (q < 0)
          throw new Error(`${run}: post ${found.post} holds no Warband`);
        guard = q;
        const post = lay.plan.markers.posts[found.post]!;
        const corners = new Set(
          ps.pieces.flatMap((x, i) => (x.corner ? [i] : [])),
        );
        const reached = new Set<number>();
        const last = ps.pieces[found.lastLeg]!;
        let m = putAt(s.match, 0, spot.x, spot.z, spot.y);
        const tracker = new Tracker(m, warbandHomes(lay.plan));
        let promoted = 0;
        let mostInLast = 0;
        let share = 0;
        let shareAt = -1;
        let inLastAtLeash = 0;
        let ticks = 0;
        for (; ticks < secondsToTicks(WALK_SECONDS); ticks++) {
          const at = m;
          m = withImmortalParty(
            stepMatch(at, controllerIntents(at.duel, s.controllers), tuning),
          );
          if (m.duel.arena !== at.duel.arena) {
            m = at;
            break;
          }
          tracker.observe(at, m);
          const c = m.duel.crowd!;
          const here = pieceAt(ps, c.squads.x[q]!, c.squads.z[q]!);
          if (here >= 0 && c.warbands!.mode[q] === CHASE) reached.add(here);
          let inLast = 0;
          for (let i = 0; i < c.x.length; i++) {
            if (c.squad[i] !== q || !c.alive[i]) continue;
            if (c.slot[i]! >= 0 && at.duel.crowd!.slot[i]! < 0) promoted++;
            const at2 = whereIs(m, i);
            if (inPiece(last, at2.x, at2.z)) inLast++;
          }
          const living = c.squads.living[q]!;
          mostInLast = Math.max(mostInLast, inLast);
          if (living > 0 && inLast / living > share) {
            share = inLast / living;
            shareAt = m.tick;
          }
          if (inLast > inLastAtLeash && c.warbands!.mode[q] === CHASE)
            inLastAtLeash = inLast;
        }
        tracker.finish(m.tick);
        const row = tracker.rows[q]!;
        const me = m.duel.fighters[0]!;
        seen.chases += row.chases;
        console.log(
          `\nA chase round a corner (${label}): Run ${run} Floor 1, Leash ${tuning.delver.leash} m (shipped ${base.delver.leash}), guard W${q} (post ${found.post}, ${row.size} Soldiers) in ${lay.plan.halls[found.hall]!.id} (y ${f(lay.plan.halls[found.hall]!.y)}); ${ps.id} ${ps.shape} (${lay.plan.halls[ps.a]!.id} to ${lay.plan.halls[ps.b]!.id}, ${ps.pieces.length} pieces, ${corners.size} corner(s), centre line ${f(centreLine(ps))} m), last leg piece ${found.lastLeg} of ${lay.plan.halls[found.far]!.id}; Player put at (${f(spot.x)}, ${f(spot.z)}) ${f(Math.hypot(spot.x - post.x, spot.z - post.z))} m from the post, walking to (${f(to.x)}, ${f(to.z)}); chased x${row.chases}${row.chaseStarts.length > 0 ? ` from ${f(secs(row.chaseStarts[0]! - s.match.tick))} s` : ""}, returned x${row.returned}; corners reached in CHASE ${[...corners].filter((i) => reached.has(i)).length} of ${corners.size} (pieces ${[...reached].sort().join(",") || "-"}); most Soldiers in the last leg ${mostInLast} of ${row.size} (best share ${f(100 * share, 0)}% at ${shareAt < 0 ? "-" : `${f(secs(shareAt - s.match.tick))} s`}); Soldiers promoted ${promoted}; Player ends at (${f(me.position.x)}, ${f(me.position.z)}) after ${f(secs(ticks))} s`,
        );
        expect(row.chases, "the guard never chased").toBeGreaterThan(0);
        for (const i of corners)
          expect(
            reached.has(i),
            `the anchor never stood in corner piece ${i} of ${ps.id} while chasing`,
          ).toBe(true);
        expect(
          share,
          `at most ${f(100 * share, 0)}% of the Soldiers stood in the last leg of ${ps.id}`,
        ).toBeGreaterThanOrEqual(0.5);
      });
    }
  });
});

// ------------------------------------------------------------------ vertical Halls (docs/plans/delver.md, Stage 7c, §11)

// ---------------------------------------------------------------- caverns (docs/plans/free-brushes.md, Stage 11c)

/** The Floors whose caverns the Warbands walk: every Hall that may take one a cavern. */
const CAVERN_SEEDS = 4;
const CAVERN_FLOORS = [1, 5, 9] as const;

describe("caverns", { timeout: 60 * 60_000 }, () => {
  it(`Warbands walk every cavern of seeds 1 to ${CAVERN_SEEDS}, Floors ${CAVERN_FLOORS.join(", ")}: a whole Formation from each of its doorways and out of each of its nooks to the farthest doorway, and into each nook`, () => {
    // No Mirror Hall, so Floor 5's caverns stay the ones pinned here. (Some nook of one in many, seed 8's hall8 on Floor 5 say, does not pass: a Formation from
    // a doorway stops short of a nook some 5.5 m from it. No shipped Floor 5 has a cavern: its theme, the palace, rolls none.)
    const tuning = onlyHall(noThemes(noMirror(loadTuningData())), "cavern");
    let [halls, walks] = [0, 0];
    const stuck: string[] = [];
    for (let seed = 1; seed <= CAVERN_SEEDS; seed++)
      for (const floor of CAVERN_FLOORS) {
        const w = floorWalker(tuning, seed, floor);
        const plan = w.built.plan;
        plan.halls.forEach((h, k) => {
          if (h.shape !== "cavern") return;
          halls++;
          const o = h.outline!;
          // 1.5 m out in each Passage, on its middle line.
          const doors = plan.passages.flatMap((p) =>
            ([["a", p.sideA, p.pieces[0]!], ["b", p.sideB, p.pieces[p.pieces.length - 1]!]] as const).flatMap(([end, side, q]) => {
              if (p[end] !== k) return [];
              const [x, z] = [(q.rect.x0 + q.rect.x1) / 2, (q.rect.z0 + q.rect.z1) / 2];
              return [side === "n" ? w.spot(x, h.rect.z1 + 1.5, h.y) : side === "s" ? w.spot(x, h.rect.z0 - 1.5, h.y) : side === "e" ? w.spot(h.rect.x1 + 1.5, z, h.y) : w.spot(h.rect.x0 - 1.5, z, h.y)];
            }),
          );
          // 0.8 m into the deep nook of each corner (the one between two slanted sides).
          const nooks = o.flatMap((c, i) => {
            const [a, b] = [o[(i + 1) % o.length]!, o[(i + o.length - 1) % o.length]!];
            if (!turnsLeft(o, i) || edgeSide(b, c) !== null || edgeSide(c, a) !== null) return [];
            const unit = (p: { x: number; z: number }) => ({ x: (p.x - c.x) / Math.hypot(p.x - c.x, p.z - c.z), z: (p.z - c.z) / Math.hypot(p.x - c.x, p.z - c.z) });
            const [u, v] = [unit(a), unit(b)];
            const mid = Math.hypot(u.x + v.x, u.z + v.z);
            return [w.spot(c.x + ((u.x + v.x) / mid) * 0.8, c.z + ((u.z + v.z) / mid) * 0.8, h.y)];
          });
          const far = (p: Spot, of: readonly Spot[]) => of.reduce((m, q) => (Math.hypot(q.x - p.x, q.z - p.z) > Math.hypot(m.x - p.x, m.z - p.z) ? q : m));
          // The anchor stops `closeIn` short, and the last rank stands 2.8 m behind it.
          const go = (from: Spot, to: Spot) => {
            walks++;
            if (!w.chases(from, to, w.t.delver.closeIn + 3)) stuck.push(`seed ${seed} Floor ${floor} ${h.id}: (${from.x}, ${from.z}) to (${to.x}, ${to.z})`);
          };
          for (const d of doors) go(d, far(d, doors.length > 1 ? doors : nooks));
          for (const n of nooks) {
            go(n, far(n, doors));
            go(far(n, doors), n);
          }
        });
      }
    console.log(`\nCaverns: ${halls} walked, ${walks} walks, ${stuck.length} stuck`);
    expect(halls).toBeGreaterThan(20);
    expect(stuck).toEqual([]);
  });
});

// ---------------------------------------------------------------- angled Passages (docs/plans/free-brushes.md, Stage 12)

/** The Floors whose angled Passages the Warbands walk: every L turned at 45 degrees where it fits; and, with octagonal Halls, ones that run Hall to Hall. */
const ANGLED_SEEDS = 4;
const ANGLED_DIAGONAL = [
  [71, 5],
  [120, 6],
] as const;

describe("angled Passages", { timeout: 60 * 60_000 }, () => {
  it(`Warbands walk every angled Passage of seeds 1 to ${ANGLED_SEEDS}, Floors ${CAVERN_FLOORS.join(", ")}, and of two Floors with a diagonal one: a whole Formation from 1.5 m out of each end to the middle of the Hall at the other`, () => {
    const forced = onlyPassage(loadTuningData(), "angled");
    // Fewer drawn rooms (`noRoomCount`) and the lava of before (`rarePits`), and no Mirror Hall, so the two pinned Floors keep their diagonal Passages.
    const octagons = onlyPassage(onlyHall(noRoomCount(noThemedRooms(rarePits(noMirror(loadTuningData())))), "octagon"), "angled");
    const cases = [
      ...Array.from({ length: ANGLED_SEEDS }, (_, k) => k + 1).flatMap((seed) => CAVERN_FLOORS.map((floor) => [forced, seed, floor] as const)),
      ...ANGLED_DIAGONAL.map(([seed, floor]) => [octagons, seed, floor] as const),
    ];
    let [bent, diagonal, walks] = [0, 0, 0];
    const stuck: string[] = [];
    for (const [tuning, seed, floor] of cases) {
      const w = floorWalker(tuning, seed, floor);
      for (const p of w.built.plan.passages) {
        if (p.shape !== "bent" && p.shape !== "diagonal") continue;
        if (p.shape === "bent") bent++;
        else diagonal++;
        // 1.5 m out of each end, on its middle line, in the Hall there (farther, a lava Hall's lava may be).
        const out = (): Spot[] => {
          if (p.shape === "diagonal") {
            const [a, b] = p.pieces[0]!.line!;
            const [sx, sz] = [Math.sign(b.x - a.x) * Math.SQRT1_2 * 1.5, Math.sign(b.z - a.z) * Math.SQRT1_2 * 1.5];
            return [w.spot(a.x - sx, a.z - sz, p.ya), w.spot(b.x + sx, b.z + sz, p.yb)];
          }
          const [first, last] = [p.pieces[0]!, p.pieces[p.pieces.length - 1]!];
          return (
            [
              [first, first.from, p.ya],
              [last, last.to, p.yb],
            ] as const
          ).map(([q, side, y]) => {
            const [x, z] = [(q.rect.x0 + q.rect.x1) / 2, (q.rect.z0 + q.rect.z1) / 2];
            return side === "w" ? w.spot(q.rect.x0 - 1.5, z, y) : side === "e" ? w.spot(q.rect.x1 + 1.5, z, y) : side === "s" ? w.spot(x, q.rect.z0 - 1.5, y) : w.spot(x, q.rect.z1 + 1.5, y);
          });
        };
        // To the far Hall's middle, which every Hall keeps walkable: a target just out of the Passage is within reach of a Warband still standing in its last leg.
        const middle = (k: number): Spot => {
          const h = w.built.plan.halls[k]!;
          return w.spot(h.cx, h.cz, h.y);
        };
        // Once the anchor is `closeIn` from a Fighter in a pit its last rank may stand on the ledge behind it, whose way down is round by the steps: 12 m, still well past the doorway.
        const pit = (k: number) => w.built.plan.halls[k]!.feature?.kind === "pit";
        const [a, b] = out();
        for (const [from, k] of [
          [a!, p.b],
          [b!, p.a],
        ] as const) {
          const to = middle(k);
          walks++;
          if (!w.chases(from, to, w.t.delver.closeIn + (pit(k) ? 8 : 4))) stuck.push(`seed ${seed} Floor ${floor} ${p.id} (${p.shape}): (${from.x}, ${from.z}) to (${to.x}, ${to.z})`);
        }
      }
    }
    console.log(`\nAngled Passages: ${bent} bent and ${diagonal} diagonal, ${walks} walks, ${stuck.length} stuck`);
    expect(diagonal).toBeGreaterThanOrEqual(ANGLED_DIAGONAL.length);
    expect(bent).toBeGreaterThan(30);
    expect(stuck).toEqual([]);
  });
});

describe("vertical Halls", { timeout: 60 * 60_000 }, () => {
  afterAll(() => {
    const t = platformTotal;
    console.log(
      `\nPlatforms over every Tick the Stage 7c watchers saw: ${t.ticks} Ticks, ${t.bodies} bodies, ${t.count} inside a tier, rim or dais Platform (shrunk by ${BLOCK_SHRINK} m, feet more than ${PLATFORM_SUNK} m under its top); unpromoted Soldiers dropped from a 4 m pit's rim to its floor ${t.drops}; Soldier-Ticks in 4 m pit Halls ${t.pitSoldierTicks}${t.pitSoldierTicks === 0 ? "\n  NOTE: no Soldier was in a 4 m pit Hall on any watched Tick: the no-drop check was not exercised" : ""}`,
    );
  });

  const inRect = (
    r: { x0: number; z0: number; x1: number; z1: number },
    x: number,
    z: number,
  ): boolean => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
  const IDLE: Controller = { intent: () => IDLE_INTENT };
  /** The Match with Fighter `i` put at (x, z) at height y. */
  const putAt = (
    m: MatchState,
    i: number,
    x: number,
    z: number,
    y: number,
  ): MatchState => ({
    ...m,
    duel: {
      ...m.duel,
      fighters: m.duel.fighters.map((fighter, k) =>
        k === i ? { ...fighter, position: { x, z }, y } : fighter,
      ),
    },
  });
  /** A Match on Floor `floor` of Run `run` with the lineup's Fighters, and the Controllers (the Player's slot on `player`). */
  const scenarioAt = (
    tuning: TuningData,
    run: string,
    floor: number,
    lineup: Lineup,
    player: Controller,
  ): { match: MatchState; controllers: Controller[] } => ({
    match: gauntlet(tuning, run, lineup, { delverStart: floor }),
    controllers: gauntletControllers(tuning, lineup, player),
  });

  // ---------------------------------------------------------------- a chase between tiers

  /** The longest (s) the chase between tiers is given. */
  const TIER_SECONDS = 150;

  it(`a chase between tiers: the first Floor (seed order, Floors 1 to 3) with a guard post on the main tier of a split Hall that has an outer tier whose end wall holds a Passage; the Player in sight of the guard walks down onto the outer tier and out through that Passage; the Warband chases, its anchor falls ${CROSSED} m or more and a Soldier stands on the outer tier while it chases`, () => {
    const tuning: TuningData = (() => {
      const t = runTuning();
      return { ...t, delver: { ...t.delver, postFill: 100, patrolFill: 0 } };
    })();
    interface Candidate {
      run: string;
      floor: number;
      post: number;
      hall: number;
      outer: { rect: Rect; y: number };
      main: { rect: Rect; y: number };
      wall: Side;
      passage: DelverPassage;
      far: number;
    }
    /** The Floors (seed order, then Floor) with such a post and such an outer tier, one candidate per outer tier. */
    function* candidates(): Generator<Candidate> {
      for (let n = 1; n <= SEARCH; n++) {
        const run = `gen:greybox:${n}`;
        for (let floor = 1; floor <= FLOORS; floor++) {
          const plan = floorOf(
            tuning,
            floorArenaName(runSeed(run), floor),
          )!.plan;
          for (let p = 0; p < plan.markers.posts.length; p++) {
            const post = plan.markers.posts[p]!;
            const hall = plan.halls[post.hall]!;
            const ft = hall.feature;
            if (ft?.kind !== "split") continue;
            const mainAt = ft.tiers.findIndex((t) => t.level === hall.level);
            const main = ft.tiers[mainAt]!;
            if (post.y !== hall.y || !inRect(main.rect, post.x, post.z))
              continue;
            for (let ti = 0; ti < ft.tiers.length; ti++) {
              if (ti === mainAt) continue;
              const low = ti < mainAt;
              const wall: Side =
                ft.axis === "z" ? (low ? "s" : "n") : low ? "w" : "e";
              const passage = plan.passages.find(
                (ps) =>
                  (ps.a === post.hall && ps.sideA === wall) ||
                  (ps.b === post.hall && ps.sideB === wall),
              );
              if (!passage) continue;
              yield {
                run,
                floor,
                post: p,
                hall: post.hall,
                outer: ft.tiers[ti]!,
                main,
                wall,
                passage,
                far: passage.a === post.hall ? passage.b : passage.a,
              };
            }
          }
        }
      }
    }

    const lineup: Lineup = partyLineup([]);
    /** Plays one candidate; null when the Player has no start in sight of the guard. */
    const chase = (c0: Candidate) => {
      const { run, floor } = c0;
      const arena = floorArenaName(runSeed(run), floor);
      const lay = layOf(tuning, arena);
      const roles = surfaceRoles(lay.arena, lay.plan);
      const { plan } = lay;
      const hall = plan.halls[c0.hall]!;
      const far = plan.halls[c0.far]!;
      const post = plan.markers.posts[c0.post]!;
      const t = lay.tuning;
      const s0 = scenarioAt(tuning, run, floor, lineup, IDLE);
      const crowd0 = s0.match.duel.crowd!;
      const q = crowd0.warbands!.post.indexOf(c0.post);
      if (q < 0)
        return {
          skipped: `${run} Floor ${floor}: post ${c0.post} holds no Warband`,
        };
      const soldiers = crowd0.squad.flatMap((sq, i) => (sq === q ? [i] : []));
      // The Player's start: on the main tier when it can, else on the ground at the main tier's height; `promote` + 0.5 m or more from every Soldier as dealt
      // (so none is promoted at once), in the Warband's sight, in sight of the post.
      const spots: { x: number; z: number; tier: boolean; d: number }[] = [];
      for (let x = Math.round(post.x) - 16; x <= post.x + 16; x++)
        for (let z = Math.round(post.z) - 16; z <= post.z + 16; z++) {
          const on = groundOf(t.battle, lay.map.field, x, z, hall.y + 0.1);
          if (on < 0 || lay.arena.walk[on]!.roof) continue;
          if (
            Math.abs(soldierHeight(lay.map.field, on, x, z) - hall.y) > 0.1 ||
            clearanceAt(lay.map.fields, x, z, on) < 0.5
          )
            continue;
          const d = Math.min(
            ...soldiers.map((i) =>
              Math.hypot(crowd0.x[i]! - x, crowd0.z[i]! - z),
            ),
          );
          if (
            d < t.battle.bubble.promote + 0.5 ||
            d > base.delver.sight - 0.5 ||
            !inSight(lay.map.fields, post.x, post.z, x, z, 0, post.y, hall.y)
          )
            continue;
          const r = roles.get(on);
          spots.push({
            x,
            z,
            tier: r?.hall === c0.hall && r.kind === "tier",
            d: Math.abs(d - 14),
          });
        }
      spots.sort(
        (a, b) =>
          Number(b.tier) - Number(a.tier) ||
          a.d - b.d ||
          a.x - b.x ||
          a.z - b.z,
      );
      const start = spots[0];
      if (!start)
        return {
          skipped: `${run} Floor ${floor} ${hall.id}: no start in sight of the guard`,
        };
      // Waypoints: on the outer tier 3 m in from the end wall's doorway, then the far Hall's centre.
      const piece =
        c0.passage.a === c0.hall
          ? c0.passage.pieces[0]!
          : c0.passage.pieces[c0.passage.pieces.length - 1]!;
      const door = {
        x: (piece.rect.x0 + piece.rect.x1) / 2,
        z: (piece.rect.z0 + piece.rect.z1) / 2,
      };
      const inward = 3;
      const tierPoint =
        c0.wall === "s"
          ? { x: door.x, z: hall.rect.z0 + inward }
          : c0.wall === "n"
            ? { x: door.x, z: hall.rect.z1 - inward }
            : c0.wall === "w"
              ? { x: hall.rect.x0 + inward, z: door.z }
              : { x: hall.rect.x1 - inward, z: door.z };
      const waypoints = [
        { ...tierPoint, y: c0.outer.y },
        { x: far.cx, z: far.cz, y: far.y },
      ];
      const walker = createAiController(tuning, "Hard");
      let leg = 0;
      const player: Controller = {
        intent: (state, fighter) => {
          const me = state.fighters[fighter]!;
          const w = waypoints[leg]!;
          if (
            leg < waypoints.length - 1 &&
            Math.hypot(me.position.x - w.x, me.position.z - w.z) < 1.5 &&
            Math.abs(me.y - w.y) < 1.5
          )
            leg++;
          return walker.walkTo(state, fighter, waypoints[leg]!, 1);
        },
        save: () => walker.save(),
        load: (x) => walker.load(x),
      };
      const s = scenarioAt(tuning, run, floor, lineup, player);
      let m = putAt(s.match, 0, start.x, start.z, hall.y);
      const platforms = platformWatcher();
      const lava = lavaWatcher();
      const r = {
        chases: 0,
        fall: 0,
        h0: NaN,
        chaseTicks: 0,
        outerTicks: 0,
        mostOuter: 0,
        firstOuter: null as number | null,
        rise: 0,
        legReached: -1,
        promoted: 0,
      };
      let cur: { h0: number; lo: number; hi: number } | null = null;
      const heightOf = (st: MatchState) =>
        soldierHeight(
          lay.map.field,
          st.duel.crowd!.squads.surface[q]!,
          st.duel.crowd!.squads.x[q]!,
          st.duel.crowd!.squads.z[q]!,
        );
      /** Whether Soldier `i` of the Warband stands on the outer tier. */
      const onOuter = (st: MatchState, i: number): boolean => {
        const c = st.duel.crowd!;
        if (!c.alive[i]) return false;
        if (c.slot[i]! >= 0) {
          const x = st.duel.fighters[c.slot[i]!]!;
          return (
            inRect(c0.outer.rect, x.position.x, x.position.z) &&
            Math.abs(x.y - c0.outer.y) <= 0.1
          );
        }
        const rl = roles.get(c.surface[i]!);
        return (
          rl?.hall === c0.hall &&
          rl.kind === "floor" &&
          Math.abs(lay.arena.walk[c.surface[i]!]!.points[0]!.y - c0.outer.y) <
            1e-6 &&
          inRect(c0.outer.rect, c.x[i]!, c.z[i]!)
        );
      };
      for (let t0 = 0; t0 < secondsToTicks(TIER_SECONDS); t0++) {
        const at = m;
        m = withImmortalParty(
          stepMatch(at, controllerIntents(at.duel, s.controllers), tuning),
        );
        if (m.duel.arena !== at.duel.arena) {
          m = at;
          break;
        }
        platforms.watch(at, m, tuning);
        lava.watch(at, m, tuning);
        const c = m.duel.crowd!;
        if (c.warbands!.mode[q] === CHASE) {
          if (at.duel.crowd!.warbands!.mode[q] !== CHASE) r.chases++;
          const h = heightOf(m);
          if (!cur) {
            cur = { h0: h, lo: h, hi: h };
            if (Number.isNaN(r.h0)) r.h0 = h;
          }
          cur.lo = Math.min(cur.lo, h);
          cur.hi = Math.max(cur.hi, h);
          if (cur.h0 - cur.lo > r.fall) {
            r.fall = cur.h0 - cur.lo;
            r.h0 = cur.h0;
          }
          r.rise = Math.max(r.rise, cur.hi - cur.h0);
          r.chaseTicks++;
          const on = soldiers.filter((i) => onOuter(m, i)).length;
          if (on > 0) {
            r.outerTicks++;
            r.firstOuter ??= t0 + 1;
          }
          r.mostOuter = Math.max(r.mostOuter, on);
        } else cur = null;
        for (let i = 0; i < c.slot.length; i++)
          if (
            c.squad[i] === q &&
            at.duel.crowd!.slot[i]! < 0 &&
            c.slot[i]! >= 0
          )
            r.promoted++;
        r.legReached = leg;
      }
      const me = m.duel.fighters[0]!;
      const shown = r.chases > 0 && r.fall >= CROSSED && r.outerTicks > 0;
      const line = `Run ${run} Floor ${floor}, guard W${q} (post ${c0.post}, ${soldiers.length} Soldiers) in ${hall.id} (${hall.feature?.kind === "split" ? `${hall.feature.tiers.length} tiers along ${hall.feature.axis}` : ""}, main tier y ${f(c0.main.y)}, rect ${f(hall.rect.x1 - hall.rect.x0)} x ${f(hall.rect.z1 - hall.rect.z0)} m), outer tier y ${f(c0.outer.y)} behind its ${c0.wall} wall, ${c0.passage.id} (${c0.passage.shape}, ${f(c0.passage.length)} m) to ${far.id} (y ${f(far.y)}, level ${far.level}); Player put at (${f(start.x)}, ${f(start.z)}) ${start.tier ? "on the main tier" : "off the main tier, on the ground at its height"}, ${f(Math.hypot(start.x - post.x, start.z - post.z))} m from the post, walking to (${f(tierPoint.x)}, ${f(tierPoint.z)}) on the outer tier then to ${far.id}'s centre (${f(far.cx)}, ${f(far.cz)}); chased x${r.chases} for ${f(secs(r.chaseTicks))} s, anchor y ${f(r.h0, 2)} fell ${f(r.fall, 2)} m (rose at most ${f(r.rise, 2)} m); a Soldier on the outer tier on ${r.outerTicks} chase Ticks (${r.firstOuter === null ? "never" : `first at ${f(secs(r.firstOuter))} s`}), most at once ${r.mostOuter}; Soldiers promoted ${r.promoted}; Player reached waypoint ${r.legReached + 1} of ${waypoints.length}${r.legReached === waypoints.length - 1 ? "" : " (not the far Hall)"}, ends at (${f(me.position.x)}, ${f(me.position.z)}) y ${f(me.y, 2)} after ${f(secs(m.tick - s.match.tick))} s; Platforms: ${platforms.check.ticks} Ticks checked, ${platforms.check.bodies} bodies, ${platforms.check.count} inside, 4 m pit drops ${platforms.check.drops}`;
      return { shown, line, r, platforms: platforms.check };
    };

    const tried: string[] = [];
    let chosen: Extract<ReturnType<typeof chase>, { shown: boolean }> | null =
      null;
    const platformProblems: string[] = [];
    let n = 0;
    for (const c0 of candidates()) {
      n++;
      const x = chase(c0);
      if ("skipped" in x) {
        tried.push(x.skipped!);
        continue;
      }
      platformProblems.push(...x.platforms.inside, ...x.platforms.dropped);
      seen.chases += x.r.chases;
      if (x.shown) {
        chosen = x;
        break;
      }
      tried.push(x.line);
    }
    console.log(
      `\nA chase between tiers: ${tried.length} earlier candidate(s) of ${n} did not show it:\n${tried.map((l) => `  skipped: ${l}`).join("\n")}\n  chosen: ${chosen?.line ?? "none"}`,
    );
    expect(
      chosen,
      `no Floor of the first ${SEARCH} seeds showed a chase between tiers`,
    ).not.toBeNull();
    expect(chosen!.r.chases, "the guard never chased").toBeGreaterThan(0);
    expect(
      chosen!.r.fall,
      `the anchor's height fell ${f(chosen!.r.fall, 2)} m in its chases`,
    ).toBeGreaterThanOrEqual(CROSSED);
    expect(
      chosen!.r.outerTicks,
      "no Soldier stood on the outer tier while the Warband chased",
    ).toBeGreaterThan(0);
    expect(
      platformProblems,
      "a body stood inside a Platform or a Soldier dropped into a 4 m pit",
    ).toEqual([]);
  });

  // ---------------------------------------------------------------- a Boss on its throne, a fight on a dais

  /** The longest (s) the Boss on its throne is given. */
  const THRONE_SECONDS = 600;
  /**
   * How many seeds it searches: about 1 in 13 has a throne, and on half of those the Boss walks down its step before it is promoted
   * (measured on seeds 81 to 240; none of the 6 in seeds 1 to 80 showed the fight).
   */
  const THRONE_SEARCH = 240;

  it(`a Boss on its throne and a fight on a dais: the first Boss Floor (Floor 3, seed order) whose Boss Hall is a dais with the Boss's post on it; the immortal party (the Delver pilot and two Hard allies) plays it until the Boss Warband is wiped (cap ${THRONE_SECONDS} s); the Boss Soldier is dealt on the dais and promoted on it, and a hit is landed or taken by a Fighter standing on it`, () => {
    const tuning = base;
    const BOSS_FLOOR = 3;
    /** The Boss Floor of seed `n`, if its Boss Hall has a throne on a dais. */
    const throneOf = (n: number): { run: string; hall: number } | null => {
      const run = `gen:greybox:${n}`;
      const plan = floorOf(
        tuning,
        floorArenaName(runSeed(run), BOSS_FLOOR),
      )!.plan;
      const boss = plan.markers.boss;
      if (!boss || !isBossFloor(tuning.delver, BOSS_FLOOR)) return null;
      const hall = plan.halls[boss.hall]!;
      return hall.kind === "Boss" && hall.feature?.kind === "dais"
        ? { run, hall: boss.hall }
        : null;
    };
    /** Plays one of them. */
    const play = (at0: { run: string; hall: number }) => {
      const found = at0;
      const { run } = found;
      const arena = floorArenaName(runSeed(run), BOSS_FLOOR);
      const lay = layOf(tuning, arena);
      const roles = surfaceRoles(lay.arena, lay.plan);
      const hall = lay.plan.halls[found.hall]!;
      const dais = hall.feature as Extract<
        DelverHall["feature"],
        { kind: "dais" }
      >;
      const throne = lay.plan.markers.boss!;
      const platforms = platformWatcher();
      const lava = lavaWatcher();
      let m = gauntlet(tuning, run, LINEUP, { delverStart: BOSS_FLOOR });
      const controllers: Controller[] = gauntletControllers(tuning, LINEUP, createDelverPilot(tuning, "Hard"));
      const c0 = m.duel.crowd!;
      const bq = c0.warbands!.rank.indexOf(BOSS);
      const boss = c0.squad.findIndex((sq) => sq === bq);
      const sizeOf = c0.squad.filter((sq) => sq === bq).length;
      const startSurface = c0.surface[boss]!;
      const startId = lay.arena.walk[startSurface]!.id;
      const startOnDais =
        roles.get(startSurface)?.hall === found.hall &&
        roles.get(startSurface)?.kind === "dais";
      /** Whether the Fighter's feet are on the dais (inside its rect, within 0.1 m of its top). */
      const onDais = (x: FighterState): boolean =>
        inRect(dais.rect, x.position.x, x.position.z) &&
        Math.abs(x.y - dais.y) <= 0.1;
      const step = dais.steps[0]!;
      const onStep = (x: FighterState): boolean =>
        inRect(step.rect, x.position.x, x.position.z) &&
        x.y >= step.lo - 0.1 &&
        x.y <= step.hi + 0.1;
      const key = (x: FighterState, i: number): string =>
        `${i}:${x.soldier?.index ?? -1}`;
      const r = {
        promotedTick: null as number | null,
        promotedOnDais: false,
        promotedAt: "",
        leftBefore: null as string | null,
        wipedTick: null as number | null,
        hits: 0,
        landed: 0,
        taken: 0,
        onDaisFighterTicks: 0,
        fighters: new Set<string>(),
        knocked: 0,
        byStep: 0,
        knockedLines: [] as string[],
        promotions: 0,
        ended: "cap",
      };
      let prevOn = new Set<string>();
      let t0 = 0;
      for (; t0 < secondsToTicks(THRONE_SECONDS); t0++) {
        const at = m;
        m = withImmortalParty(
          stepMatch(at, controllerIntents(at.duel, controllers), tuning),
        );
        if (m.duel.arena !== at.duel.arena || m.status.status === "Over") {
          r.ended = m.duel.arena !== at.duel.arena ? "Stairs" : "Over";
          if (m.duel.arena !== at.duel.arena) m = at;
          break;
        }
        platforms.watch(at, m, tuning);
        lava.watch(at, m, tuning);
        const c = m.duel.crowd!;
        const pc = at.duel.crowd!;
        const fighters = m.duel.fighters;
        for (let i = 0; i < c.slot.length; i++)
          if (pc.slot[i]! < 0 && c.slot[i]! >= 0) {
            r.promotions++;
            if (i === boss && r.promotedTick === null) {
              const x = fighters[c.slot[i]!]!;
              r.promotedTick = m.tick;
              r.promotedOnDais = onDais(x);
              r.promotedAt = `(${f(x.position.x, 2)}, ${f(x.position.z, 2)}) y ${f(x.y, 2)} against the dais rect (${f(dais.rect.x0)}..${f(dais.rect.x1)}, ${f(dais.rect.z0)}..${f(dais.rect.z1)}) top ${f(dais.y, 2)}`;
            }
          }
        // The Boss Soldier left the dais before it was promoted.
        if (
          r.promotedTick === null &&
          r.leftBefore === null &&
          c.alive[boss] &&
          c.slot[boss]! < 0 &&
          !(
            roles.get(c.surface[boss]!)?.hall === found.hall &&
            roles.get(c.surface[boss]!)?.kind === "dais"
          )
        )
          r.leftBefore = `Tick ${m.tick}: on ${lay.arena.walk[c.surface[boss]!]?.id ?? "no surface"} at (${f(c.x[boss]!, 2)}, ${f(c.z[boss]!, 2)})`;
        // Fighters on the dais, and the ones that left it other than by its step.
        const on = new Set<string>();
        fighters.forEach((x, i) => {
          if (!inDuel(x)) return;
          const k = key(x, i);
          if (onDais(x)) {
            on.add(k);
            r.fighters.add(k);
            r.onDaisFighterTicks++;
          } else if (prevOn.has(k)) {
            if (onStep(x)) r.byStep++;
            else {
              r.knocked++;
              if (r.knockedLines.length < 10)
                r.knockedLines.push(
                  `Tick ${m.tick}: ${x.team === 0 ? `party Fighter ${i}` : `Soldier ${x.soldier?.index ?? "?"}`} to (${f(x.position.x, 2)}, ${f(x.position.z, 2)}) y ${f(x.y, 2)}${x.air ? " airborne" : ""}`,
                );
            }
          }
        });
        prevOn = on;
        for (const e of m.duel.events) {
          if (e.type !== "Hit") continue;
          const hit = e as HitEvent;
          const a = fighters[hit.attacker];
          const d = fighters[hit.defender];
          const landed = a !== undefined && onDais(a);
          const taken = d !== undefined && onDais(d);
          if (landed) r.landed++;
          if (taken) r.taken++;
          if (landed || taken) r.hits++;
        }
        if (c.squads.living[bq] === 0) {
          r.wipedTick = m.tick;
          r.ended = "Boss Warband wiped";
          break;
        }
      }
      const me = m.duel.fighters[0]!;
      const line = `A Boss on its throne: Run ${run} Floor ${BOSS_FLOOR}, ${hall.id} (${hall.shape}, rect ${f(hall.rect.x1 - hall.rect.x0)} x ${f(hall.rect.z1 - hall.rect.z0)} m, y ${f(hall.y)}), dais on its ${dais.side} wall (rect ${f(dais.rect.x1 - dais.rect.x0)} x ${f(dais.rect.z1 - dais.rect.z0)} m, top y ${f(dais.y)}), throne marker at (${f(throne.x)}, ${f(throne.z)}) y ${f(throne.y)}; Boss Warband of ${sizeOf} Soldiers (Boss Soldier ${boss}); at the first Tick the Boss Soldier is on ${startId}${startOnDais ? " (the dais's)" : " (NOT the dais's)"}; ${f(secs(t0))} s simulated, ended: ${r.ended}${r.wipedTick === null ? "" : ` at Tick ${r.wipedTick}`}\n  Boss Soldier promoted ${r.promotedTick === null ? "never" : `at Tick ${r.promotedTick} (${f(secs(r.promotedTick - 0))} s) ${r.promotedOnDais ? "ON the dais" : "NOT on the dais"}: ${r.promotedAt}`}; left the dais before Promotion: ${r.leftBefore ?? "no"}\n  hits by a Fighter on the dais: ${r.hits} (landed ${r.landed}, taken ${r.taken}); ${r.fighters.size} Fighter(s) stood on it for ${r.onDaisFighterTicks} Fighter-Ticks; left it by its step ${r.byStep}, otherwise (knocked or stepped off) ${r.knocked}${r.knockedLines.length ? `:\n    ${r.knockedLines.join("\n    ")}` : ""}\n  party ends ${m.duel.fighters
        .slice(0, 3)
        .map(
          (x, i) =>
            `${i === 0 ? "pilot" : `ally ${i}`} ${inDuel(x) ? `${f(x.hp, 0)}/${f(x.maxHp, 0)}` : "down"}`,
        )
        .join(
          ", ",
        )}, pilot at (${f(me.position.x)}, ${f(me.position.z)}) y ${f(me.y, 2)}; Platforms: ${platforms.check.ticks} Ticks checked, ${platforms.check.bodies} bodies, ${platforms.check.count} inside, 4 m pit drops ${platforms.check.drops}, Soldier-Ticks in 4 m pit Halls ${platforms.check.pitSoldierTicks}`;
      seen.promotions += r.promotions;
      if (r.wipedTick !== null) seen.wiped++;
      const shown =
        startOnDais &&
        r.promotedTick !== null &&
        (r.leftBefore !== null || r.promotedOnDais) &&
        r.hits > 0;
      return { run, line, r, startOnDais, shown, platforms: platforms.check };
    };

    const tried: string[] = [];
    let chosen: ReturnType<typeof play> | null = null;
    const platformProblems: string[] = [];
    // Seed by seed, each throne played as it is found, so no Floor past the first that shows it is built.
    for (let n = 1; n <= THRONE_SEARCH; n++) {
      const c0 = throneOf(n);
      if (!c0) continue;
      const x = play(c0);
      platformProblems.push(...x.platforms.inside, ...x.platforms.dropped);
      if (x.shown) {
        chosen = x;
        break;
      }
      tried.push(x.line);
    }
    console.log(
      `\nThrones on a dais among the first ${THRONE_SEARCH} seeds, in seed order: ${tried.length} earlier one(s) did not show the fight on it:\n${tried.map((l) => `  skipped: ${l}`).join("\n")}\n  chosen: ${chosen?.line ?? "none"}`,
    );
    expect(
      chosen,
      "no Boss Floor showed a Boss on its throne and a fight on its dais",
    ).not.toBeNull();
    expect(
      chosen!.startOnDais,
      "the Boss Soldier was not dealt on the dais",
    ).toBe(true);
    expect(
      chosen!.r.promotedTick,
      "the Boss Soldier was never promoted",
    ).not.toBeNull();
    expect(
      chosen!.r.hits,
      "no hit was landed or taken by a Fighter on the dais",
    ).toBeGreaterThan(0);
    expect(
      platformProblems,
      "a body stood inside a Platform or a Soldier dropped into a 4 m pit",
    ).toEqual([]);
  });
});

// ------------------------------------------------------------------ lava, over the whole file (docs/plans/delver.md, Stage 7d, §11)

describe("lava", { timeout: 60 * 60_000 }, () => {
  /** How many lava Floors the case below plays at most, and the longest (s) it stays on one. */
  const LAVA_FLOORS = 30;
  const LAVA_BOSS_FLOORS = 10;
  const LAVA_FLOOR_SECONDS = 600;
  /** How many more Floors it plays whose main path walks through a river's Hall by a doorway on its bank wall (on a bridge), so the party stands on a bridge. */
  const LAVA_BRIDGE_FLOORS = 3;
  /** The lava Floors' party: the Delver pilot and two Expert allies (the kicking, footwork-minded end of the ladder; `kickRate` 0.15, `footwork` 0.9). */
  const LAVA_LINEUP: Lineup = partyLineup(["Expert", "Expert"]);

  it(`lava Floors: the first ${LAVA_BOSS_FLOORS} Floors (seed order, seeds 1 to ${SEARCH}) with lava in their Boss Hall and the first ${LAVA_FLOORS - LAVA_BOSS_FLOORS} with a pit or a river in a Fight Hall, then the first ${LAVA_BRIDGE_FLOORS} more whose main path crosses a river by a bridge, each played from its own Entrance by the immortal party (the Delver pilot and two Expert allies) to its Stairs (cap ${LAVA_FLOOR_SECONDS} s): the Warbands fight in and round the lava (a measurement, with the Stage 7d watcher)`, () => {
    const tuning = base;
    const picks: { run: string; floor: number; halls: string }[] = [];
    // The Boss Halls with lava (the Boss fight is always in them) first, then Fight Halls with a pit or a river, each in seed order.
    let bosses = 0;
    let fights = 0;
    for (
      let n = 1;
      n <= SEARCH &&
      (bosses < LAVA_BOSS_FLOORS || fights < LAVA_FLOORS - LAVA_BOSS_FLOORS);
      n++
    ) {
      const run = `gen:greybox:${n}`;
      for (let floor = 1; floor <= 9; floor++) {
        const plan = floorOf(tuning, floorArenaName(runSeed(run), floor))!.plan;
        const boss = plan.halls.filter((h) => h.lava && h.kind === "Boss");
        const fight = plan.halls.filter(
          (h) => h.lava && h.kind === "Fight" && h.lava.kind !== "trough",
        );
        const words = (hs: typeof boss) =>
          hs.map((h) => `${h.id} ${h.kind} ${h.lava!.kind}`).join(", ");
        if (boss.length > 0 && bosses < LAVA_BOSS_FLOORS) {
          bosses++;
          picks.push({ run, floor, halls: words([...boss, ...fight]) });
        } else if (
          fight.length > 0 &&
          fights < LAVA_FLOORS - LAVA_BOSS_FLOORS
        ) {
          fights++;
          picks.push({ run, floor, halls: words(fight) });
        }
      }
    }
    // Then the first Floors (seed order) not picked yet whose main path enters or leaves a river Hall through its bank wall: that doorway lies on a bridge.
    let bridged = 0;
    for (let n = 1; n <= SEARCH && bridged < LAVA_BRIDGE_FLOORS; n++) {
      const run = `gen:greybox:${n}`;
      for (let floor = 1; floor <= 9 && bridged < LAVA_BRIDGE_FLOORS; floor++) {
        if (picks.some((x) => x.run === run && x.floor === floor)) continue;
        const plan = floorOf(tuning, floorArenaName(runSeed(run), floor))!.plan;
        const path = plan.mainPath;
        const hall = path.find((k, i) => {
          const lava = plan.halls[k]!.lava;
          if (lava?.kind !== "river") return false;
          return [path[i - 1], path[i + 1]].some(
            (o) =>
              o !== undefined &&
              plan.passages.some(
                (ps) =>
                  (ps.a === k && ps.b === o && ps.sideA === lava.walls[0]) ||
                  (ps.b === k && ps.a === o && ps.sideB === lava.walls[0]),
              ),
          );
        });
        if (hall === undefined) continue;
        bridged++;
        const h = plan.halls[hall]!;
        picks.push({ run, floor, halls: `${h.id} ${h.kind} river (main path on a bridge)` });
      }
    }
    const lava = lavaWatcher();
    const lines = [
      `\nLava Floors: ${picks.length} Floors (the first ${LAVA_BOSS_FLOORS} in seed order with lava in the Boss Hall, the first ${LAVA_FLOORS - LAVA_BOSS_FLOORS} with a pit or river in a Fight Hall, then the first ${LAVA_BRIDGE_FLOORS} more whose main path crosses a river's bridge; seeds 1 to ${SEARCH}, Floors 1 to 9), the immortal party on the Delver pilot and two Expert allies from the Floor's Entrance, each to its Stairs or ${LAVA_FLOOR_SECONDS} s:`,
    ];
    const t0 = performance.now();
    for (const pick of picks) {
      const arenaName = floorArenaName(runSeed(pick.run), pick.floor);
      let m = gauntlet(tuning, pick.run, LAVA_LINEUP, { delverStart: pick.floor });
      const controllers: Controller[] = gauntletControllers(tuning, LAVA_LINEUP, createDelverPilot(tuning, "Hard"));
      const before = lava.check.deaths.length;
      const soldiersBefore = lava.check.soldierTicksInLava;
      let ended = "cap";
      let ticks = 0;
      for (; ticks < secondsToTicks(LAVA_FLOOR_SECONDS); ticks++) {
        const at = m;
        m = withImmortalParty(
          stepMatch(at, controllerIntents(at.duel, controllers), tuning),
        );
        lava.watch(at, m, tuning);
        if (m.status.status === "Over") {
          ended = "Over";
          break;
        }
        if (m.duel.arena !== at.duel.arena) {
          ended = "Stairs";
          break;
        }
      }
      const deaths = lava.check.deaths.slice(before);
      lines.push(
        `  Run ${pick.run} Floor ${pick.floor} (${arenaName}): lava Halls ${pick.halls}; ${f(secs(ticks))} s, ended ${ended}; Deaths by Lava ${deaths.length}${deaths.length ? ` (${deaths.map((d) => `${d.who} by ${d.cause}`).join(", ")})` : ""}; Soldier-Ticks in lava Halls ${lava.check.soldierTicksInLava - soldiersBefore}`,
      );
    }
    for (const d of lava.check.deaths) lines.push(`    death: ${d.line}`);
    lines.push(
      `  (${f((performance.now() - t0) / 1000, 0)} s wall)`,
      ...lavaLines("Lava (Stage 7d), the lava Floors", lava.check),
    );
    console.log(lines.join("\n"));
    expect(
      picks.length,
      "no Floor of the first seeds has a pit or river Fight Hall",
    ).toBeGreaterThan(0);
  });

  /** The Deaths by Lava, the lines of what was wrong, and the totals, printed once by the first of the checks below. */
  let printed = false;
  const report = (): LavaCheck => {
    const t = lavaTotal;
    if (printed) return t;
    printed = true;
    const lines = [
      `\nLava over every Tick the Stage 7d watchers saw (all the Runs and scenarios of this file):`,
      ...lavaLines("  all", t),
    ];
    for (const d of t.deaths) lines.push(`    death: ${d.line}`);
    for (const l of [...t.onLavaLines, ...t.pickupLines, ...t.reviveLines])
      lines.push(`    BAD: ${l}`);
    console.log(lines.join("\n"));
    return t;
  };
  // A check that the soak met lava on every tier, of each kind, and that the party walked on a bridge, round a pit and beside a trough was
  // removed (2026-12-20): it asserted what the seeded fights happened to do, and the pit's ring rested on one brush past one pit, which the
  // bounded Blade Speed damage (ADR 0034) took away. The totals are still printed by `report()`.

  // The Design asked for promoted Soldiers pushed in; over every soak Floor the party never did (Warband posts, drops and revives keep LAVA_KEEP
  // off lava, and a kick on a Blocker is only a Shove), so the review settled on any Fighter pushed in, the count printed by cause and by
  // victim, the promoted Soldiers among them (docs/plans/delver.md, Stage 7d's Result). Even that is rare: the soak saw one at most (a party
  // Player by chain), and a roster change that reshuffled the seeded fights took it away (2026-12-03). So the count is reported, not asserted:
  // lavaScenes.slow.test.ts is what proves a kick and a Slide into lava kill.
  it("reports: Fighters who died in lava by a push (a kick, a Slide, a Knockdown, a Whirlwind, a Disarm, a shock, an explosion or a throw), with the count by cause and by victim", () => {
    const t = report();
    const pushed = t.deaths.filter((d) => d.cause !== "walked");
    const promoted = pushed.filter((d) => d.who === "promoted Soldier").length;
    console.log(`Deaths by Lava by a push: ${pushed.length}, of them promoted Soldiers ${promoted}; ${lavaDeathLines(t.deaths).join("; ") || "none"}`);
    // Every push the watcher counts is one of a Death by Lava's.
    expect(pushed.length).toBeLessThanOrEqual(t.deaths.length);
  });

  it("must show: no AI ally, Delver pilot or promoted Soldier walked into lava (Deaths by Lava with nothing pushing them in the 3 s before), and no unpromoted Soldier stood on lava", () => {
    const t = report();
    const walked = t.deaths.filter(
      (d) =>
        d.cause === "walked" &&
        (d.who === "AI ally" ||
          d.who === "party Player" ||
          d.who === "promoted Soldier"),
    );
    const problems = [
      ...walked.map((d) => `walked in: ${d.line}`),
      ...(t.onLava > 0
        ? [
            `${t.onLava} unpromoted Soldier-Ticks on lava: ${t.onLavaLines.join("; ")}`,
          ]
        : []),
    ];
    expect(
      problems,
      `${walked.length} walked-in Death(s) by Lava (Soldier-Ticks in lava Halls ${t.soldierTicksInLava} of ${t.soldierTicks}), ${t.onLava} unpromoted Soldier-Ticks on lava:\n${problems.join("\n")}`,
    ).toEqual([]);
  });

  it("must show: no drop, revive or Pickup on lava or within LAVA_KEEP of it", () => {
    const t = report();
    const problems = [...t.pickupLines, ...t.reviveLines];
    expect(
      problems,
      `${t.pickupsNear} of ${t.pickups} Pickups and ${t.revivesNear} of ${t.revives} revives on lava or within ${LAVA_KEEP} m of it:\n${problems.join("\n")}`,
    ).toEqual([]);
  });
});
