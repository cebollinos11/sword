/**
 * A Delver Run's magic mirror (docs/plans/mirror.md, ADR 0044). The Mirror Hall is a dead end with nobody in it. Once the whole living party has stood in
 * the zone before its mirror for `mirror.standSeconds`, with no enemy on them, its Door locks and the mirror cracks; `crackSeconds` later it bursts, and a
 * **Reflection** of each living party Fighter (the Players', the AI allies', the Companion's) steps out: a Team 1 Fighter with its Body, Size, Weapon,
 * Relics, Throwable, Upgrades and potions, at full HP. A Reflection is a Fighter from the first and no Soldier of the Crowd: it is never demoted to an
 * impostor, and while the Door is locked no Soldier is promoted. Each that falls drops the Weapon it held, as it was, for the Player it was a copy of.
 * With the last one down the Door opens and the Exit Key lies where it fell: the Stairs of a Floor with a mirror are locked until it is brought to them, as
 * a Boss Floor's are (docs/plans/keys.md). Once a Floor (`RunState.mirror`). Pure.
 */
import type { TuningData } from '../tuning';
import type { DelverMirrorTuning } from '../tuning/delver';
import { arenaOf } from './arena';
import { clearBubble, unboundSlot } from './bubble';
import { secondsToTicks } from './constants';
import type { CrowdState } from './crowd';
import { cageFacing, companionSlot } from './delverPrisoner';
import { keyPickup } from './delverKeys';
import { dropSpots } from './delverLoot';
import { traitorSlot } from './delverTraitors';
import { floorDoors, SHUT_DOOR, type DoorState } from './delver/doors';
import type { DelverMirror, FloorPlan } from './delver/plan';
import { inDuel } from './duel';
import { bornSize } from './form';
import { consumableOf, EXIT_KEY, grows, holdInventory, wieldedItem, type Inventory } from './inventory';
import type { MatchConfig, MatchEvent } from './match';
import { daggerCapacity } from './mods';
import { presentPlayers, stairsCounters, ZONE_HEIGHT } from './party';
import type { Pickup } from './pickups';
import type { Placement } from './skeleton';
import type { FighterState, SimState } from './state';
import { standingFighter } from './step';
import { CHASE } from './warband';

/** One Reflection: its Pool slot and the party Fighter it is a copy of. */
export interface Reflection {
  readonly slot: number;
  readonly of: number;
}

/**
 * The mirror of this Floor (`RunState.mirror`, mirrored on `SimDelver.mirror`); absent while it is whole and nobody stands before it.
 *  - `Whole`: the party has stood before it for `ticks`.
 *  - `Cracking`: for `ticks`; the Door is locked.
 *  - `Burst`: the Reflections fight; `ticks` since they stepped out, up to their waking. The Door is locked.
 *  - `Beaten`: every Reflection has fallen; the Door is open. `reflections` are those still lying.
 */
export interface MirrorState {
  readonly phase: 'Whole' | 'Cracking' | 'Burst' | 'Beaten';
  readonly ticks: number;
  /** The Duel Tick it burst on; absent before. */
  readonly since?: number;
  /** The Reflections in the Pool, standing or fallen, in the order they stepped out; absent before it bursts. */
  readonly reflections?: readonly Reflection[];
}

/** Whether the Mirror Hall's Door is locked and no Soldier may be promoted. */
export const mirrorLocks = (m: MirrorState | undefined): boolean => m?.phase === 'Cracking' || m?.phase === 'Burst';

/** The Reflection in Pool slot `slot`, or undefined. */
export const reflectionAt = (m: MirrorState | undefined, slot: number): Reflection | undefined => m?.reflections?.find((r) => r.slot === slot);

/** Whether the Reflections have woken: they stand still a moment, just out of the glass. */
export const reflectionsWake = (m: MirrorState, t: DelverMirrorTuning): boolean => m.ticks >= secondsToTicks(t.wakeSeconds);

/** The index among the Floor's Doors of the Mirror Hall's, or -1. */
export function mirrorDoor(plan: FloorPlan, tuning: Pick<TuningData, 'delver'>): number {
  const m = plan.markers.mirror;
  if (!m) return -1;
  return floorDoors(plan, tuning.delver.doors).findIndex((d) => plan.passages[d.passage]!.a === m.hall || plan.passages[d.passage]!.b === m.hall);
}

/** Whether Fighter `f` stands in the zone before mirror `m`. */
export function beforeMirror(m: DelverMirror, f: Pick<FighterState, 'position' | 'y'>): boolean {
  const { x, z } = f.position;
  return f.y > m.y - 0.5 && f.y < m.y + ZONE_HEIGHT && x >= m.zone.x0 && x <= m.zone.x1 && z >= m.zone.z0 && z <= m.zone.z1;
}

/** Whether enemies keep mirror `m` whole: a Warband with a Soldier alive chases the party, or an enemy Fighter or a Soldier stands in its Hall. */
export function mirrorBlocked(plan: FloorPlan, m: DelverMirror, crowd: CrowdState, fighters: readonly FighterState[]): boolean {
  const { x0, x1, z0, z1 } = plan.halls[m.hall]!.rect;
  const inHall = (x: number, z: number) => x >= x0 && x <= x1 && z >= z0 && z <= z1;
  for (let s = 0; s < crowd.alive.length; s++) {
    if (crowd.alive[s] !== 1) continue;
    if (crowd.squad[s]! >= 0 && crowd.warbands?.mode[crowd.squad[s]!] === CHASE) return true;
    if (crowd.slot[s]! < 0 && inHall(crowd.x[s]!, crowd.z[s]!)) return true;
  }
  return fighters.some((f) => f.team === 1 && inDuel(f) && inHall(f.position.x, f.position.z));
}

/**
 * What a Reflection of a Fighter holding `inv` holds: all it has on, its healing potions and those that make it a giant (docs/plans/forms.md). Its bag, and a belt's other Consumables (a Resurrection
 * Stone, a Map), are left out: it has no use for them.
 */
export function reflectedInventory(tuning: Pick<TuningData, 'consumables' | 'forms'>, inv: Inventory): Inventory {
  const belt = inv.belt.map((item) => (item && (consumableOf(tuning, item.name)?.effect === 'heal' || grows(tuning, item.name)) ? item : null));
  while (belt.length > 0 && belt[belt.length - 1] === null) belt.pop();
  return { ...inv, belt, bag: [] };
}

/** How far (m) before the glass the Reflections step out, and how far apart. */
const STEP_OUT = 0.8;
const APART = 1.3;

/** The Reflection of Fighter `f`, standing at `at`. `tuning` is the Floor's. */
function reflection(tuning: TuningData, arena: string, f: FighterState, at: Placement): FighterState {
  const stood = standingFighter(tuning, arenaOf(tuning, arena), at, f.weapon, 1, bornSize(f));
  const held = f.inventory ? holdInventory(stood, reflectedInventory(tuning, f.inventory), tuning) : { ...stood, maxHp: f.maxHp };
  return { ...held, hp: held.maxHp, daggers: Math.max(0, daggerCapacity(tuning, held)), ...(f.rage ? { rage: { points: f.rage.points } } : {}) };
}

/** What the mirror's Tick reads and changes of the Run's. */
export interface MirrorTick {
  readonly duel: SimState;
  readonly mirror: MirrorState | undefined;
  readonly doors: readonly DoorState[] | undefined;
  readonly pickups: readonly Pickup[];
}

/**
 * The mirror's Tick, after the Floor's step (docs/plans/mirror.md). `before` is the Pool before it (who fell this Tick), `tuning` the Floor's. The same `run` when nothing changed.
 */
export function stepMirror(
  run: MirrorTick,
  before: readonly FighterState[],
  { tuning, config, plan, away, events }: { tuning: TuningData; config: MatchConfig; plan: FloorPlan; away?: readonly number[]; events: MatchEvent[] },
): MirrorTick {
  const marker = plan.markers.mirror;
  const rules = tuning.delver.floor.mirror;
  if (!marker || !rules) return run;
  const { duel, mirror } = run;
  const phase = mirror?.phase ?? 'Whole';
  const glass = glassOf(marker);
  const door = mirrorDoor(plan, tuning);
  // The traitors' slots and the Companion's are never the mirror's.
  const kept = [...(config.traitors ?? []).map((_, j) => traitorSlot(config, j)), companionSlot(config)];

  if (phase === 'Whole') {
    // (With no Player alive the party's AIs break it alone: the Exit Key is the only way on.)
    const party = stairsCounters(config, duel.fighters, away);
    const ready = party.length > 0 && party.every((i) => beforeMirror(marker, duel.fighters[i]!)) && !mirrorBlocked(plan, marker, duel.crowd!, duel.fighters);
    if (!ready) return mirror ? { ...run, mirror: undefined } : run;
    const ticks = (mirror?.ticks ?? 0) + 1;
    if (ticks < secondsToTicks(rules.standSeconds)) return { ...run, mirror: { phase, ticks } };
    events.push({ type: 'MirrorCracked', at: glass.at });
    if (door >= 0 && run.doors && run.doors[door]!.ticks !== 0) events.push({ type: 'DoorMoved', opens: false, at: doorAt(plan, tuning, door) });
    return {
      ...run,
      // Every promoted Soldier (none is near) goes back to the Crowd: the Pool is the Reflections'.
      duel: clearBubble(duel, config.teams.length, tuning, kept),
      mirror: { phase: 'Cracking', ticks: 0 },
      doors: run.doors?.map((d, k) => (k === door ? SHUT_DOOR : d)),
    };
  }

  if (phase === 'Cracking') {
    const ticks = mirror!.ticks + 1;
    if (ticks < secondsToTicks(rules.crackSeconds)) return { ...run, mirror: { phase, ticks } };
    // Each steps out before its own original, as they stand across the glass.
    const across = (i: number) => duel.fighters[i]!.position.x * glass.along.x + duel.fighters[i]!.position.z * glass.along.z;
    const party = stairsCounters(config, duel.fighters, away).sort((a, b) => across(a) - across(b) || a - b);
    const free = duel.fighters.flatMap((f, k) => (k >= config.teams.length && f.benched && !f.soldier && !kept.includes(k) ? [k] : []));
    const reflections = party.slice(0, free.length).map((of, j): Reflection => ({ slot: free[j]!, of }));
    const fighters = duel.fighters.slice();
    reflections.forEach((r, j) => {
      const m = (j - (reflections.length - 1) / 2) * APART;
      const position = { x: glass.at.x + glass.out.x * STEP_OUT + glass.along.x * m, z: glass.at.z + glass.out.z * STEP_OUT + glass.along.z * m };
      fighters[r.slot] = reflection(tuning, duel.arena, duel.fighters[r.of]!, { position, y: marker.y, facing: cageFacing(marker.wall) });
    });
    events.push({ type: 'MirrorBurst', at: glass.at, reflections: reflections.length });
    return { ...run, duel: { ...duel, fighters }, mirror: { phase: 'Burst', ticks: 0, since: duel.tick, reflections } };
  }

  // Burst or Beaten: the fallen drop their Weapons and, in a while, go out; with none standing the Door opens.
  const reflections = mirror!.reflections ?? [];
  if (phase === 'Beaten' && reflections.length === 0) return run;
  let { pickups } = run;
  let fighters = duel.fighters;
  const corpse = secondsToTicks(tuning.battle.bubble.corpseSeconds);
  const players = presentPlayers(config, away);
  const left = reflections.filter(({ slot, of }) => {
    const f = fighters[slot]!;
    if (!f.death) return true;
    if (!before[slot]?.death) {
      const item = f.inventory && wieldedItem(f.inventory);
      if (item && players.includes(of)) {
        const [at] = dropSpots(plan, arenaOf(tuning, duel.arena), tuning.battle.levels, f.position.x, f.position.z, f.y, 1);
        pickups = [...pickups, { id: pickups.length, owner: of, kind: 'weapon', item, at: at!, taken: false }];
      }
    }
    if (duel.tick - f.death.tick < corpse) return true;
    fighters = fighters.map((g, k) => (k === slot ? unboundSlot(tuning, duel.arena) : g));
    return false;
  });
  const won = phase === 'Burst' && left.every(({ slot }) => fighters[slot]!.death !== undefined);
  const wake = secondsToTicks(rules.wakeSeconds);
  const ticks = phase === 'Burst' ? Math.min(wake, mirror!.ticks + 1) : mirror!.ticks;
  const same = !won && ticks === mirror!.ticks && left.length === reflections.length;
  if (same && pickups === run.pickups) return run;
  let { doors } = run;
  if (won) {
    events.push({ type: 'MirrorBeaten', at: glass.at });
    // The Exit Key, whether or not a Player lives: where the last to fall lies, beside its Weapon, or before the glass had none stepped out.
    const last = left.map(({ slot }) => fighters[slot]!).reduce<FighterState | null>((a, f) => (a && a.death!.tick >= f.death!.tick ? a : f), null);
    const fall = last ? { ...last.position, y: last.y } : { x: glass.at.x + glass.out.x * STEP_OUT, y: marker.y, z: glass.at.z + glass.out.z * STEP_OUT };
    const spots = dropSpots(plan, arenaOf(tuning, duel.arena), tuning.battle.levels, fall.x, fall.z, fall.y, 2);
    pickups = [...pickups, keyPickup(pickups.length, EXIT_KEY, spots[1] ?? spots[0]!)];
    if (door >= 0 && doors) {
      // It swings open by itself, as if the party had opened it from inside: it stands open.
      const opening = Math.max(1, secondsToTicks(tuning.delver.doors!.openSeconds));
      doors = doors.map((d, k): DoorState => (k === door ? { ticks: -opening, way: 1, party: true } : d));
      events.push({ type: 'DoorMoved', opens: true, at: doorAt(plan, tuning, door) });
    }
  }
  return {
    duel: fighters === duel.fighters ? duel : { ...duel, fighters },
    mirror: same ? mirror : { ...mirror!, phase: won ? 'Beaten' : phase, ticks, reflections: left.length === reflections.length ? reflections : left },
    doors,
    pickups,
  };
}

/** The middle of mirror `m`'s glass on the floor, the way out of it and the way along it. */
export function glassOf({ frame: r, wall, y }: DelverMirror): { at: { x: number; y: number; z: number }; out: { x: number; z: number }; along: { x: number; z: number } } {
  const [mx, mz] = [(r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2];
  return wall === 'n' ? { at: { x: mx, y, z: r.z0 }, out: { x: 0, z: -1 }, along: { x: 1, z: 0 } }
    : wall === 's' ? { at: { x: mx, y, z: r.z1 }, out: { x: 0, z: 1 }, along: { x: 1, z: 0 } }
    : wall === 'e' ? { at: { x: r.x0, y, z: mz }, out: { x: -1, z: 0 }, along: { x: 0, z: 1 } }
    : { at: { x: r.x1, y, z: mz }, out: { x: 1, z: 0 }, along: { x: 0, z: 1 } };
}

function doorAt(plan: FloorPlan, tuning: Pick<TuningData, 'delver'>, door: number): { x: number; y: number; z: number } {
  const { a, b, bottom } = floorDoors(plan, tuning.delver.doors)[door]!.wall;
  return { x: (a.x + b.x) / 2, y: bottom, z: (a.z + b.z) / 2 };
}
