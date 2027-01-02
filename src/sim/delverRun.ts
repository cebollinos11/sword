/**
 * A Delver Run (docs/plans/delver.md, Stage 2): the Gauntlet Format's Run on generated Floors, one Duel a Floor. Team 0 spawns at the
 * Floor's Entrance and the Floor is `floorArenaName(runSeed(config.arena), floor)`, built from that name alone (`floorOf`), so every peer
 * deals the same Floor with nothing sent. `floorDuel` makes a Floor's Duel (Team 0's HP, Inventory and Mods carried, the fallen revived, then
 * the Fighter Pool's unbound slots and the Floor's Crowd of Warbands), `enterFloor` the Run's state on it, and `stepDelver` steps it: the fade
 * to the next Floor, the Bubbles, the Duel and the Crowd under the Floor's Tuning Data (`arenaTuning`), and a wipe of Team 0, a Defeat. This
 * file imports `match.ts` for types only.
 */
import * as DMath from '../detMath';
import type { DelverTuning, TuningData } from '../tuning';
import { arenaOf } from './arena';
import type { SimEvent } from './events';
import { secondsToTicks } from './constants';
import { crowdFighters } from './battle';
import { killerOf } from './events';
import { withRage } from './rage';
import { soldierHeight } from './battlefield';
import { stepBubbles, unboundSlot, type BossHold } from './bubble';
import { treasurePickups, warbandDrops } from './delverLoot';
import { stepCrowd, type CrowdState } from './crowd';
import { battleMapOf } from './destinations';
import { arenaTuning, floorOf, runFloorArena } from './delver/world';
import { deployWarbands, prisonerWarband, warbandHomes } from './delver/warbands';
import { isBossFloor, tierOf } from './delver/troops';
import { floorDoors, SHUT_DOOR, shutDoors, stepDoors, type DoorState } from './delver/doors';
import { emptyReveal, fullReveal, revealPlace, withReveal } from './delver/reveal';
import { BOSS, CHASE, PLAIN, soldierUnaware, warbandBrain } from './warband';
import { LAVA_KEEP, lavaDry, type FloorPlan, type PassagePiece } from './delver/plan';
import { onPiece, pullIn } from './delver/geometry';
import type { Rect } from '../map/source';
import { runSeed } from './dungeon';
import { inDuel } from './duel';
import { bornSize } from './form';
import { canTransform, takeForm } from './transform';
import { stairsCounters, stairsTicksNeeded, presentPlayers, runPlayers, standsWithin, ZONE_HEIGHT } from './party';
import { canChangeInventory, canUseConsumable, consumableHp, consumableOf, consumableSeconds, holdInventory, keepConsumable, spendConsumable, startingInventory, STARTING_CONSUMABLE, upgradeRank, useCombine, moveItems, withStartingRelics, wieldedWeapon, xpSpent } from './inventory';
import type { Intent } from './intent';
import type { MatchConfig, MatchEvent, MatchState } from './match';
import { daggerCapacity, NO_MODS, setMods } from './mods';
import { placeDrop, takePickups, type Pickup } from './pickups';
import type { Placement } from './skeleton';
import type { FighterState, SimDelver, DelverPhase, SimState } from './state';
import { createInitialState, standingFighter, step } from './step';
import { countTraitorKills, freshTraitors, heldSoldiers, reservedSlots, stepTraitors, traitorOf, traitorsOnFloor, type TraitorState } from './delverTraitors';
import { cageDrops, cageExit, companionFighter, companionSlot, companionStands, prisonerTroop, type CageState, type CompanionState } from './delverPrisoner';
import { aiTakeKeys, atCage, dropFallenKeys, keyHolderAt, keyPickup, spendKey } from './delverKeys';
import { CELL_KEY, EXIT_KEY, gradeOneItem } from './inventory';
import { mirrorDoor, mirrorLocks, reflectionAt, stepMirror, type MirrorState } from './delverMirror';
import { dropAll, manageAllies, managesAlly } from './allyItems';
import { dropSpots } from './delverLoot';

/** One fire of the current Floor (`plan.markers.fires` order): whether its revive is spent (only by reviving someone), and which Fighters took its heal (the Players', the AI allies', the Companion's). */
export interface RestUse {
  readonly revived: boolean;
  /** Fighter indices, ascending. */
  readonly healed: readonly number[];
}

/** The Ticks from taking the Stairs to the next Floor's start: the fade to black (`dungeon.fadeSeconds`, at least 1 Tick), then `delver.descendSeconds` dark while the Run's stats show. */
export const descendTicks = (tuning: Pick<TuningData, 'dungeon' | 'delver'>): number => Math.max(1, secondsToTicks(tuning.dungeon.fadeSeconds)) + secondsToTicks(tuning.delver.descendSeconds);

/** One party Fighter's numbers over the whole Run, for the results screen (docs/plans/delver.md, Run stats). */
export interface RunStats {
  /** Enemy Fighters (Soldiers, traitors) that fell to its blow (`killerOf`: a Hit, Kick, Throwing Knife or the Chain Knockdown it started), and Soldiers in the Crowd its Throwable killed. */
  readonly kills: number;
  /** Of those, Bosses (a Boss Warband's Boss Soldier). */
  readonly bosses: number;
  /** Times it was brought back from a fall: by a fire, a beaten Boss, a Resurrection Stone or the Stairs. */
  readonly revived: number;
  /** Its blows (Hits and Kicks) that landed on a teammate. */
  readonly friendlyHits: number;
}

/** A party Fighter's stats at the Run's start. */
export const NO_STATS: RunStats = { kills: 0, bosses: 0, revived: 0, friendlyHits: 0 };

/** A Run's progress (`MatchState.delver`, docs/plans/delver.md). */
export interface RunState {
  /** The Floor (1-based). */
  readonly floor: number;
  /** `delver.tiers × delver.floorsPerTier`, fixed at the start. */
  readonly floors: number;
  readonly phase: DelverPhase;
  /** Ticks in a row every counted Fighter stood in the Stairs zone; 0 when one is out; kept while Descending. */
  readonly stairsTicks: number;
  /** One per fire of the Floor. */
  readonly restUsed: readonly RestUse[];
  /** The Warbands (Squad indices of the Floor's Crowd) whose wipe was seen on this Floor, ascending; `[]` on each new Floor. */
  readonly wiped: readonly number[];
  /** The Warbands wiped on the Floors before this one (`RunEnd.warbands` counts them with `wiped`); 0 on Floor 1. */
  readonly beaten: number;
  /** The items lying on the Floor: its Treasure Halls' pedestals from its start, a wiped Warband's drops and inventory drops; only the new Floor's pedestals on each new Floor. */
  readonly pickups: readonly Pickup[];
  /** The Floor's Reveal (`delver/reveal.ts`): 32-bit words, bit h Hall h and bit `halls.length + p` Passage p, set once a present Player's living Fighter has stood inside it. Plain numbers, hashed as they are; nothing in the Simulation reads it. */
  readonly revealed: readonly number[];
  /** The Match Tick the Run started on. */
  readonly startTick: number;
  /** The Players an AI Takeover has taken (ascending; `takeOverFighter`): from then on AI allies of the Run, counted at no Stairs, fire, pickup or Reveal (`presentPlayers`); absent while nobody has left. Mirrored on `SimDelver.away`. */
  readonly away?: readonly number[];
  /** The traitors' records (docs/plans/delver.md, Stage 8a), one per `config.traitors`; absent with none. Mirrored on `SimDelver.traitors` (the same array). */
  readonly traitors?: readonly TraitorState[];
  /** One per party Fighter (`config.teams` order): its kills, Boss kills, revives and friendly hits over the whole Run (`countStats`). Nothing in the Simulation reads it. */
  readonly stats: readonly RunStats[];
  /** The XP the party earned over the whole Run (docs/plans/delver-xp.md): one number, as every Player earns the same (`killXp`). A Player's balance is this less what it spent. */
  readonly xp: number;
  /**
   * The Companion (docs/plans/prisoner.md, Stage 3): a freed Prisoner, a Team 0 Fighter in `companionSlot`, present while it lives (set on the Tick a
   * cage frees it, cleared on the Tick its Fighter falls, carried down the Stairs). Mirrored on `SimDelver.companion` (the same object).
   */
  readonly companion?: CompanionState;
  /** What this Floor's Prisoner Hall's cage did once the Cell Key opened it (`CageState`); absent until then, and on each new Floor. */
  readonly cage?: CageState;
  /**
   * Whether this Boss or mirror Floor's Stairs were unlocked with the Exit Key (docs/plans/keys.md); absent while they are shut, on each new Floor and on every
   * Floor with no gate (its Stairs need no Key). Mirrored on `SimDelver.unlocked`.
   */
  readonly unlocked?: true;
  /**
   * The Floor's Doors (docs/plans/doors.md), one state each in `floorDoors` order.
   * Absent on a Floor with none. Mirrored on `SimDelver.doors` (the same array).
   */
  readonly doors?: readonly DoorState[];
  /** The Floor's magic mirror (docs/plans/mirror.md); absent while it is whole with nobody before it, and on each new Floor. Mirrored on `SimDelver.mirror` (the same object). */
  readonly mirror?: MirrorState;
}

/** One kill's XP (`killXp`): what it earned and where the fallen Fighter lay. */
export interface XpGain {
  readonly amount: number;
  readonly at: { readonly x: number; readonly y: number; readonly z: number };
}

/** One Tick of a Floor, as `killXp` reads it. */
export interface KillTick {
  /** The Floor (1-based); its tier scales the XP. */
  readonly floor: number;
  /** The Tick's Simulation events. */
  readonly events: readonly SimEvent[];
  /** The Pool before the step. */
  readonly before: readonly FighterState[];
  /** The Pool after it: where the fallen lie. */
  readonly after: readonly FighterState[];
  readonly crowd: CrowdState;
  /** The Boss Soldier's Crowd index, or -1. */
  readonly boss: number;
  readonly traitors: readonly TraitorState[] | undefined;
  /** The Floor's magic mirror: its Reflections (docs/plans/mirror.md) earn as an elite's Soldiers do. */
  readonly mirror?: MirrorState;
}

/**
 * The XP this Tick's kills earn the party (docs/plans/delver-xp.md, How it works 2), one entry per kill in event order: each Death of a Fighter not on
 * Team 0 (in `before`, the Pool before the step) whose `killerOf` is a Team 0 Fighter earns `xp.kill[rank] × xp.tier[tier]`. The rank is `Boss` for the
 * Boss Soldier (Crowd index `boss`), else its Warband's: `Elite` for an elite Warband's and the Boss Warband's other Soldiers, `Plain` for the rest (and for a
 * Fighter of no Warband). A traitor's Fighter is its Soldier's (`traitors`, its record's Warband). The tier is Floor `floor`'s. `at` is where the fallen lies in
 * `after`. A Soldier a Team 0 Fighter's Throwable killed in the Crowd (`SoldierHit.killed`) earns alike, by its own rank, lying where it stood. Pure.
 */
export function killXp(
  tuning: Pick<TuningData, 'upgrades' | 'delver'>,
  config: Pick<MatchConfig, 'teams' | 'traitors'>,
  { floor, events, before, after, crowd, boss, traitors, mirror }: KillTick,
): XpGain[] {
  const out: XpGain[] = [];
  const { kill, tier } = tuning.upgrades.xp;
  const factor = tier[tierOf(tuning.delver, floor) - 1] ?? 1;
  const rankOf = (soldier: number, band: number) => (boss >= 0 && soldier === boss ? 'Boss' : band >= 0 && crowd.warbands && crowd.warbands.rank[band] !== PLAIN ? 'Elite' : 'Plain');
  for (const e of events) {
    if (e.type === 'SoldierHit') {
      if (!e.killed || before[e.thrower]?.team !== 0 || crowd.team[e.soldier] === 0) continue;
      const amount = kill[rankOf(e.soldier, crowd.squad[e.soldier] ?? -1)] * factor;
      if (amount > 0) out.push({ amount, at: { x: crowd.x[e.soldier]!, y: e.ground, z: crowd.z[e.soldier]! } });
      continue;
    }
    if (e.type !== 'Death') continue;
    const f = before[e.fighter];
    if (!f || f.team === 0) continue;
    const by = killerOf(events, e.fighter);
    if (by < 0 || before[by]?.team !== 0) continue;
    const j = traitorOf(config, e.fighter);
    const record = j >= 0 ? traitors?.[j] : undefined;
    const soldier = record ? record.soldier : (f.soldier?.index ?? -1);
    const band = record ? record.warband : soldier >= 0 ? (crowd.squad[soldier] ?? -1) : -1;
    const amount = kill[reflectionAt(mirror, e.fighter) ? 'Elite' : rankOf(soldier, band)] * factor;
    if (amount <= 0) continue;
    const lay = after[e.fighter] ?? f;
    out.push({ amount, at: { x: lay.position.x, y: lay.y, z: lay.position.z } });
  }
  return out;
}

/**
 * The party's stats with this Tick counted: each Death of an enemy Fighter (not on Team 0) to a party Fighter's blow is its kill, and a Boss kill too when
 * the fallen Fighter was bound (in `before`, the Pool before the step) to `boss`, the Boss Soldier; each enemy Soldier a party Fighter's Throwable killed in
 * the Crowd (`SoldierHit.killed`, `soldierTeams` the Crowd's `team`) likewise, a Boss kill when it is `boss`; each Hit or Kick of a party Fighter that landed on
 * another Team 0 Fighter (only a Team 0 Fighter counts anything) is a friendly hit; each `Revived` of a party Fighter is a revive. `stats` itself when nothing counts. Pure.
 */
export function countStats(stats: readonly RunStats[], sim: readonly SimEvent[], match: readonly MatchEvent[], before: readonly FighterState[], boss: number, soldierTeams: readonly number[] = []): readonly RunStats[] {
  let out: RunStats[] | null = null;
  const add = (i: number, key: keyof RunStats) => {
    if (i < 0 || i >= stats.length || before[i]?.team !== 0) return;
    out ??= stats.slice();
    out[i] = { ...out[i]!, [key]: out[i]![key] + 1 };
  };
  for (const e of sim) {
    if (e.type === 'Death') {
      const f = before[e.fighter];
      if (!f || f.team === 0) continue;
      const by = killerOf(sim, e.fighter);
      add(by, 'kills');
      if (boss >= 0 && f.soldier?.index === boss) add(by, 'bosses');
    } else if (e.type === 'SoldierHit') {
      if (!e.killed || soldierTeams[e.soldier] === 0) continue;
      add(e.thrower, 'kills');
      if (boss >= 0 && e.soldier === boss) add(e.thrower, 'bosses');
    } else if ((e.type === 'Hit' || e.type === 'KickLanded') && e.attacker !== e.defender && before[e.defender]?.team === 0) add(e.attacker, 'friendlyHits');
  }
  for (const e of match) if (e.type === 'Revived') add(e.fighter, 'revived');
  return out ?? stats;
}

/**
 * Why Player Fighter `i` may not buy a rank of Upgrade `k` now (docs/plans/delver-xp.md, How it works 4), or null when it may: `phase` the Run is not Exploring;
 * `player` it is not a present Player's (an AI ally, an away Player, a traitor); `upgrade` no such Upgrade; `rage` it only fills a Rage meter (Fury) and
 * the one it is for has none (an AI ally); `busy` it may not change its inventory (fighting, in the
 * air or fallen: `canChangeInventory`); `fire` it stands within `delver.fireRadius` of none of the Floor's fires; `maxed` the Upgrade is at its max rank; `xp` its
 * balance (the Run's XP less `xpSpent`) is short of the next rank's cost. For an AI ally `who` (docs/plans/ally-inventory.md), the rank, the slots and `busy` are the
 * ally's, the XP the Player's, either may stand at the fire, and `ally` says it is not one the Player may manage now (`managesAlly`: it, or the Player, has fallen). Checked in that order. Pure: the inventory screen greys its Buy buttons by it.
 */
export type BuyRefusal = 'phase' | 'player' | 'ally' | 'upgrade' | 'rage' | 'busy' | 'fire' | 'maxed' | 'xp';
export function buyRefusal(
  tuning: Pick<TuningData, 'upgrades' | 'delver'>,
  config: Pick<MatchConfig, 'teams' | 'humans' | 'players'>,
  run: Pick<RunState, 'phase' | 'away' | 'xp'>,
  plan: FloorPlan,
  fighters: readonly FighterState[],
  i: number,
  k: number,
  who = i,
): BuyRefusal | null {
  if (run.phase !== 'Exploring') return 'phase';
  const payer = fighters[i];
  if (!payer?.inventory || !presentPlayers(config, run.away).includes(i)) return 'player';
  if (who !== i && !managesAlly(config, fighters, i, who, run.away)) return 'ally';
  const f = fighters[who]!;
  const held = f.inventory!;
  const upgrade = Number.isInteger(k) ? tuning.upgrades.upgrades[k] : undefined;
  if (!upgrade) return 'upgrade';
  if (upgrade.effect === 'rageGain' && f.rage === undefined) return 'rage';
  if (!canChangeInventory(f)) return 'busy';
  if (fireAt(plan, f, tuning.delver.fireRadius) < 0 && fireAt(plan, payer, tuning.delver.fireRadius) < 0) return 'fire';
  const rank = upgradeRank(held, k);
  if (rank >= upgrade.costs.length) return 'maxed';
  if (run.xp - xpSpent(tuning, payer.inventory) < upgrade.costs[rank]!) return 'xp';
  return null;
}

/**
 * Fighter `f` (holding an inventory) after buying one more rank of Upgrade `k`: the rank raised through `holdInventory`, the one Mods seam, so max HP, Throwing
 * Daggers and slots follow at once; then HP raised by the max HP gained (Vigour heals what it adds). Nothing is checked: `buyRefusal` is the caller's. Pure.
 */
export function buyUpgrade(f: FighterState, k: number, tuning: TuningData): FighterState {
  const inv = f.inventory!;
  const ranks = tuning.upgrades.upgrades.map((_, n) => upgradeRank(inv, n) + (n === k ? 1 : 0));
  const held = holdInventory(f, { ...inv, upgrades: ranks }, tuning);
  const gained = held.maxHp - f.maxHp;
  return gained > 0 ? { ...held, hp: Math.min(held.maxHp, held.hp + gained) } : held;
}

/** The facing (radians; 0 faces +z) into a Passage on each side of a Hall, in the order the Entrance's first doorway is looked for. */
const SIDE_FACING = [
  ['n', 0],
  ['e', Math.PI / 2],
  ['s', Math.PI],
  ['w', -Math.PI / 2],
] as const;

/** The facing of the Floor's Entrance Hall's first doorway (n, e, s, w): the way Team 0 looks as the Floor starts. */
function entranceFacing(plan: FloorPlan): number {
  const { doors } = plan.halls[plan.entrance]!;
  for (const [side, facing] of SIDE_FACING) if ((doors[side] ?? 0) > 0) return facing;
  return 0;
}

/** `f` with a full count of the Throwable it carries (`daggerCapacity`), as a fresh Fighter has of the Throwing Knives. */
const refilled = (f: FighterState, tuning: TuningData): FighterState => ({ ...f, daggers: Math.max(0, daggerCapacity(tuning, f)) });

/**
 * A Delver Run's Duel on Floor `floor`: the party (`config.teams`, all Team 0) in slots 0 to k - 1, the k-th at the Entrance's k-th spawn facing
 * into its Passage, then the Fighter Pool's other slots unbound (`bubble.poolSize` in all), and the Floor's Crowd of Warbands deployed at its posts
 * and loops (`deployWarbands`, sized by the party, `config.teams`: its Players and AI allies). Team 0 keeps its HP, Inventory and Mods from `previous` (the Floor before; null for the first:
 * full HP, each holding `startingInventory`, a Player its potion and the dev `relics` too), a fallen Fighter back at `dungeon.revive` of its max HP: taking the Stairs
 * revives the fallen, and nobody is healed. Pure.
 */
export function floorDuel(tuning: TuningData, config: MatchConfig, floor: number, previous: SimState | null, rng: SimState['rng'], relics: readonly string[] = []): SimState {
  const arena = runFloorArena(config, floor);
  const t = arenaTuning(tuning, arena);
  const floorBuilt = floorOf(tuning, arena)!;
  const { plan } = floorBuilt;
  const { spawns } = plan.markers;
  const facing = entranceFacing(plan);
  const placements = config.teams.map((_, k): Placement => {
    const spawn = spawns[k]!;
    return { position: { x: spawn.x, z: spawn.z }, y: spawn.y, facing };
  });
  const players = runPlayers(config);
  // Tuning Data may hold no Consumables at all: then nobody starts with one.
  const starting = [...(consumableOf(tuning, STARTING_CONSUMABLE) ? [STARTING_CONSUMABLE] : []), ...relics];
  const inventories = config.teams.map((_, i) => {
    const held = previous?.fighters[i]?.inventory;
    // An AI ally starts with its Weapon alone, a Player with its potion too.
    return held ?? withStartingRelics(startingInventory(config.weapons[i]!), players.includes(i) ? starting : [], tuning);
  });
  const weapons = config.weapons.map((w, i) => wieldedWeapon(inventories[i]!) ?? previous?.fighters[i]?.weapon ?? w);
  const base = createInitialState(t, 0, placements, weapons, config.teams, arena, config.sizes);
  const { revive } = tuning.dungeon;
  const fighters = base.fighters.map((f, i) => {
    const before = previous?.fighters[i];
    // A new Floor refills the equipped Throwable's count (docs/plans/throwables.md, Stage 5).
    const armed = refilled(holdInventory(f, inventories[i]!, tuning), tuning);
    if (!before) return { ...armed, hp: armed.maxHp };
    return { ...armed, hp: inDuel(before) ? Math.min(armed.maxHp, before.hp) : revive * armed.maxHp };
  });
  const away = previous?.delver?.away;
  const pool = t.battle.bubble.poolSize - fighters.length;
  const unbound = unboundSlot(t, arena);
  const crowd = deployWarbands(t, plan, floorBuilt.field, runSeed(config.arena), floor, config.teams.filter((team) => team === 0).length);
  // The Players' Rage comes down with them, cut to `rage.floorKeeps` of it (a traitor's waits in its slot).
  const all = [...withRage([...fighters, ...new Array<FighterState>(pool).fill(unbound)], config.metered, previous?.fighters ?? null, tuning.rage.floorKeeps)];
  // The Companion (docs/plans/prisoner.md) comes down with the party, at the next spawn the party leaves free (else the Entrance's centre), its HP carried.
  const companion = previous?.delver?.companion;
  const slot = companionSlot(config);
  if (companion && companionStands(previous.fighters[slot])) {
    const k = config.teams.length;
    const spot = spawns[k] ?? { x: spawns.reduce((a, p) => a + p.x, 0) / spawns.length, y: spawns[0]!.y, z: spawns.reduce((a, p) => a + p.z, 0) / spawns.length };
    all[slot] = companionFighter(t, arena, companion.troop, { position: { x: spot.x, z: spot.z }, y: spot.y, facing }, previous.fighters[slot]!.hp, previous.fighters[slot]!.inventory);
  }
  return { ...base, rng, fighters: all, crowd, delver: { floor, phase: 'Exploring', pickups: [], ...(away === undefined ? {} : { away }), ...(companion && all[slot] !== unbound ? { companion } : {}) } };
}

/**
 * The Run on entering Floor `floor` (`plan` its plan): Exploring, nothing counted, one unspent fire per fire of the Floor, no Warband wiped, and
 * `pickups` lying (the Floor's pedestals, `treasurePickups`; whatever lay on the Floor before is gone).
 */
export function enterFloor(run: Pick<RunState, 'floors' | 'startTick' | 'away' | 'beaten' | 'traitors' | 'stats' | 'xp' | 'companion'>, floor: number, plan: FloorPlan, pickups: readonly Pickup[]): RunState {
  return {
    floor,
    floors: run.floors,
    phase: 'Exploring',
    stairsTicks: 0,
    restUsed: plan.markers.fires.map(() => ({ revived: false, healed: [] })),
    wiped: [],
    beaten: run.beaten,
    pickups,
    revealed: withReveal(emptyReveal(plan), plan.entrance),
    startTick: run.startTick,
    ...(run.away === undefined ? {} : { away: run.away }),
    ...(run.traitors === undefined ? {} : { traitors: run.traitors }),
    stats: run.stats,
    xp: run.xp,
    ...(run.companion === undefined ? {} : { companion: run.companion }),
  };
}

/** Whether the Fighter stands in the plan's Stairs zone: inside its rect, edges included, y within (the zone's `y` - 0.5, its `y` + ZONE_HEIGHT). */
export function inStairs(plan: FloorPlan, f: Pick<FighterState, 'position' | 'y'>): boolean {
  const { zone, y } = plan.markers.stairs;
  const { x0, x1, z0, z1 } = zone;
  const { x, z } = f.position;
  return f.y > y - 0.5 && f.y < y + ZONE_HEIGHT && x >= x0 && x <= x1 && z >= z0 && z <= z1;
}

/** The index of the first fire (`plan.markers.fires` order) the Fighter stands within `radius` of (at the fire's own height), or -1. */
export function fireAt(plan: FloorPlan, f: Pick<FighterState, 'position' | 'y'>, radius: number): number {
  return plan.markers.fires.findIndex((fire) => standsWithin({ x: fire.x, y: fire.y, z: fire.z }, radius, f));
}

/** `Revived.fire` when a beaten Boss brought the fallen back, and when a Resurrection Stone did. */
export const BOSS_REVIVE = -1;
export const STONE_REVIVE = -2;

/** How far (m) inside the Hall rect or Passage piece its user stands in a Resurrection Stone keeps the Fighters it brings back. */
export const REVIVE_MARGIN = 0.6;

/** Where the j-th Fighter a fire revives stands round it (m): the corners of a 3 m square, so none lands on another. */
const REVIVE_DX = [-1.5, 1.5, -1.5, 1.5];
const REVIVE_DZ = [-1.5, -1.5, 1.5, 1.5];

/**
 * `duel` with every fallen party Fighter (Team 0, one of the first `party` slots, `death` set: never the Companion) back on its feet round `point` (the corners of REVIVE_DX and REVIVE_DZ by its rank j among
 * those revived, standing, facing as it did; `fit` moves each spot, a Resurrection Stone's into its user's place) at `hpShare` of its max HP, keeping
 * its weapon and Inventory, with `Revived { fighter, fire }`. A fire revives at `dungeon.restRevive`, a beaten Boss (BOSS_REVIVE) in full, a Resurrection Stone
 * (STONE_REVIVE) at `dungeon.revive`. Pure.
 */
function reviveFallen(
  duel: SimState,
  party: number,
  t: TuningData,
  arena: ReturnType<typeof arenaOf>,
  point: { readonly x: number; readonly y: number; readonly z: number },
  hpShare: number,
  fire: number,
  events: MatchEvent[],
  fit: (at: { readonly x: number; readonly z: number }) => { readonly x: number; readonly z: number } = (at) => at,
): SimState {
  let j = 0;
  return {
    ...duel,
    fighters: duel.fighters.map((f, i): FighterState => {
      if (i >= party || f.team !== 0 || f.death === undefined) return f;
      const at = fit({ x: point.x + REVIVE_DX[j % 4]!, z: point.z + REVIVE_DZ[j % 4]! });
      j++;
      const weapon = (f.inventory && wieldedWeapon(f.inventory)) ?? f.weapon;
      const fresh = standingFighter(t, arena, { position: at, y: point.y, facing: f.facing }, weapon, 0, bornSize(f));
      const armed = f.inventory ? refilled(holdInventory(fresh, f.inventory, t), t) : setMods(fresh, NO_MODS, t.fighter.maxHp);
      events.push({ type: 'Revived', fighter: i, fire });
      return { ...armed, hp: hpShare * armed.maxHp, ...(f.rage ? { rage: f.rage } : {}) };
    }),
  };
}

/** Whether a party Fighter (Team 0, one of the first `party` slots: not the Companion, who is never revived) has fallen. */
const partyFallen = (fighters: readonly FighterState[], party: number): boolean => fighters.some((f, i) => i < party && f.team === 0 && f.death !== undefined);

/** The Hall rect or Passage piece of `plan` that holds (x, z), the index of its Hall (-1 for a Passage piece) and (free Brushes, Stage 12) an angled piece's outline, or undefined (a doorway's seam, a solid). Halls first, as the Reveal finds a place. */
function placeRect(plan: FloorPlan, x: number, z: number): { readonly rect: Rect; readonly hall: number; readonly outline?: PassagePiece['outline'] } | undefined {
  const holds = (r: Rect) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
  // Free Brushes, Stage 12: an angled piece first: its floor may run through the cut corner of a shaped Hall's rect.
  for (const pass of plan.passages) for (const piece of pass.pieces) if (piece.outline && onPiece(piece, x, z)) return { rect: piece.rect, hall: -1, outline: piece.outline };
  for (const [k, hall] of plan.halls.entries()) for (const r of hall.rects) if (holds(r)) return { rect: r, hall: k };
  for (const pass of plan.passages) for (const piece of pass.pieces) if (!piece.outline && holds(piece.rect)) return { rect: piece.rect, hall: -1 };
  return undefined;
}

/**
 * Where a Resurrection Stone used at (x, z) may bring a Fighter back: a spot moved into the user's Hall rect or Passage piece, `REVIVE_MARGIN` from its edges; in a Hall with
 * lava, into the rect of its floor at least `LAVA_KEEP` from the lava (`lavaDry`) nearest the spot (the first on a tie) instead; and in a free Hall (free Brushes, Stage 11a),
 * whose rect's corners lie outside its Walls, in off its outline too.
 */
export function reviveFit(plan: FloorPlan, x: number, z: number): (at: { readonly x: number; readonly z: number }) => { readonly x: number; readonly z: number } {
  const placed = placeRect(plan, x, z);
  const hall = placed && placed.hall >= 0 ? plan.halls[placed.hall]! : undefined;
  // Not `math.ts`'s clamp: a range narrower than nothing gives its middle.
  const clamp = (v: number, lo: number, hi: number) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));
  const dry = hall?.lava ? lavaDry(hall, LAVA_KEEP) : null;
  const gap2 = (b: Rect, px: number, pz: number) => (px - Math.min(b.x1, Math.max(b.x0, px))) ** 2 + (pz - Math.min(b.z1, Math.max(b.z0, pz))) ** 2;
  return (at) => {
    let r: Rect | undefined = placed?.rect;
    if (dry && dry.length > 0) {
      r = dry[0]!;
      for (const e of dry) if (gap2(e, at.x, at.z) < gap2(r, at.x, at.z)) r = e;
    }
    if (!r) return at;
    const p = { x: clamp(at.x, r.x0 + REVIVE_MARGIN, r.x1 - REVIVE_MARGIN), z: clamp(at.z, r.z0 + REVIVE_MARGIN, r.z1 - REVIVE_MARGIN) };
    const outline = hall?.outline ?? placed?.outline;
    return outline ? pullIn(outline, p.x, p.z, REVIVE_MARGIN) : p;
  };
}

/** `duel` with Fighter `i`, a promoted Soldier, having drunk the potion of a Form its Troop carries (`FighterState.potion`), if it may: its Soldier has no other. */
function drinkCarried(duel: SimState, i: number, t: TuningData, events: MatchEvent[]): SimState {
  const { potion, ...f } = duel.fighters[i]!;
  const consumable = consumableOf(t, potion!);
  if (!consumable?.form || !inDuel(f) || f.hp <= 0 || !canTransform(f)) return duel;
  const item = gradeOneItem(consumable.name);
  const grown = takeForm(f, consumable.form, consumableSeconds(consumable, item.grade), duel.tick, t);
  events.push({ type: 'ItemUsed', fighter: i, item, effect: consumable.effect });
  const { crowd } = duel;
  const fighters = duel.fighters.map((g, k) => (k === i ? grown : g));
  return { ...duel, fighters, ...(crowd && f.soldier ? { crowd: { ...crowd, drunk: [...(crowd.drunk ?? []), f.soldier.index] } } : {}) };
}

/**
 * The Consumables used this Tick (docs/plans/delver.md, Stage 10): each Fighter with an inventory whose Intent has `use`, in index order, that still fights
 * and lives (`canUseConsumable`: in any Action, in the air too), uses the Consumable in that belt or bag slot: its effect at once, the item gone from the slot (but a potion with HP left),
 * and `ItemUsed`. A Player's `use` that names an AI ally's slot (`InventoryRef.of`) is that ally's use (`managesAlly`). A use that would do nothing is refused and keeps the item: a Health Potion at full HP, a Map on a Floor all revealed, a Resurrection Stone
 * with no Team 0 Fighter fallen. `heal` drinks what its user is missing (rounded up to whole HP), up to what the potion holds (`consumableHp`): the rest stays in the slot, at
 * its HP left (docs/plans/potion-tiers.md); `revealFloor` reveals the whole Floor for the party (`fullReveal`);
 * `transform` gives its user its Form (`transform.ts`; refused in a Knockdown, a Bind or a hold; a promoted Soldier with no inventory drinks the one its Troop carries, `drinkCarried`);
 * `reviveFallen` brings every fallen Team 0 Fighter back round its user at `dungeon.revive` of max HP, each kept inside its user's Hall rect or Passage
 * piece (REVIVE_MARGIN from the edges); in a Hall with lava, inside the rect of the Hall's floor at least `LAVA_KEEP` from its lava (`lavaDry`) nearest the spot (the first on a tie) instead, so no one rises on or beside lava. Pure; the same Duel and Run when nothing is used.
 */
export function useConsumables(
  duel: SimState,
  config: Pick<MatchConfig, 'teams' | 'humans' | 'players'>,
  run: RunState,
  intents: readonly Intent[],
  t: TuningData,
  plan: FloorPlan,
  arena: ReturnType<typeof arenaOf>,
  events: MatchEvent[],
): { readonly duel: SimState; readonly run: RunState } {
  let next = run;
  const party = config.teams.length;
  for (let by = 0; by < duel.fighters.length; by++) {
    const ref = intents[by]?.use;
    // An ally's (docs/plans/ally-inventory.md): the ally is its user, as if it had asked.
    if (ref?.of !== undefined && !managesAlly(config, duel.fighters, by, ref.of, run.away)) continue;
    const i = ref?.of ?? by;
    const f = duel.fighters[i]!;
    if (ref !== undefined && f.potion !== undefined && !f.inventory) duel = drinkCarried(duel, i, t, events);
    if (ref === undefined || !f.inventory || !canUseConsumable(f)) continue;
    const spent = spendConsumable(f.inventory, ref, t);
    if (!spent) continue;
    const consumable = consumableOf(t, spent.item.name)!;
    const { effect } = consumable;
    const full = effect === 'revealFloor' ? fullReveal(plan) : null;
    if (effect === 'heal' && f.hp >= f.maxHp) continue;
    if (full && full.every((w, k) => w === (next.revealed[k] ?? 0))) continue;
    if (effect === 'reviveFallen' && !partyFallen(duel.fighters, party)) continue;
    if (effect === 'transform' && !canTransform(f)) continue;
    // A heal drinks only what is missing, in whole HP (a Fighter's HP is fractional, a potion's `hp` never), so no sliver of a potion is left; one with HP left stays in its slot.
    const drink = effect === 'heal' ? Math.min(Math.ceil(f.maxHp - f.hp), consumableHp(t, spent.item)) : 0;
    const left = effect === 'heal' ? consumableHp(t, spent.item) - drink : 0;
    const kept = effect === 'heal' && left > 0 ? keepConsumable(spent.inventory, ref, { ...spent.item, hp: left }) : spent.inventory;
    const held = holdInventory(f, kept, t);
    duel = { ...duel, fighters: duel.fighters.map((g, k) => (k === i ? (effect === 'heal' ? { ...held, hp: Math.min(held.maxHp, f.hp + drink) } : effect === 'transform' ? takeForm(held, consumable.form!, consumableSeconds(consumable, spent.item.grade), duel.tick, t) : held) : g)) };
    events.push({ type: 'ItemUsed', fighter: i, item: spent.item, effect });
    if (full) next = { ...next, revealed: full };
    if (effect === 'reviveFallen') {
      const fit = reviveFit(plan, f.position.x, f.position.z);
      duel = reviveFallen(duel, party, t, arena, { x: f.position.x, y: f.y, z: f.position.z }, t.dungeon.revive, STONE_REVIVE, events, fit);
    }
  }
  return { duel, run: next };
}

/** The Run mirrored for the Controllers (`SimState.delver`): the pickups are the very array the Run holds. */
function mirrored(run: RunState): SimDelver {
  return {
    floor: run.floor,
    phase: run.phase,
    pickups: run.pickups,
    ...(run.away === undefined ? {} : { away: run.away }),
    ...(run.traitors === undefined ? {} : { traitors: run.traitors }),
    ...(run.companion === undefined ? {} : { companion: run.companion }),
    ...(run.unlocked === undefined ? {} : { unlocked: run.unlocked }),
    ...(run.doors === undefined ? {} : { doors: run.doors }),
    ...(run.mirror === undefined ? {} : { mirror: run.mirror }),
  };
}

/** `duel` with the Run's mirror (`SimState.delver`) set to `run`'s, as the Floor's entry leaves it. */
export function withMirror(duel: SimState, run: RunState): SimState {
  return { ...duel, delver: mirrored(run) };
}

/** The Run on entering Floor `floor` with its Duel: the plan's pedestals for each present Player, and the Duel's mirror set. */
function startFloor(tuning: TuningData, config: MatchConfig, run: Pick<RunState, 'floors' | 'startTick' | 'away' | 'beaten' | 'traitors' | 'stats' | 'xp' | 'companion'>, floor: number, duel: SimState): { run: RunState; duel: SimState } {
  const plan = floorOf(tuning, duel.arena)!.plan;
  // The traitors watch their current delay on each new Floor: their Soldiers went with the old one.
  const traitors = run.traitors ? traitorsOnFloor(tuning, run.traitors) : undefined;
  const doors = floorDoors(plan, tuning.delver.doors);
  const start = enterFloor({ ...run, ...(traitors ? { traitors } : {}) }, floor, plan, treasurePickups(arenaTuning(tuning, duel.arena), config, plan, runSeed(config.arena), floor, run.away));
  // Every Door starts shut.
  const entered = doors.length > 0 ? { ...start, doors: doors.map(() => SHUT_DOOR) } : start;
  return { run: entered, duel: withMirror(duel, entered) };
}

/** The Floor's Run and Duel at its start, for `createMatch` (Floor 1, or the dev `delverStart` Floor; nobody away). */
export function firstFloor(tuning: TuningData, config: MatchConfig, floors: number, duel: SimState, floor = 1): { run: RunState; duel: SimState } {
  const traitors = freshTraitors(tuning, config);
  return startFloor(tuning, config, { floors, startTick: 0, beaten: 0, ...(traitors ? { traitors } : {}), stats: config.teams.map(() => NO_STATS), xp: 0 }, floor, duel);
}

/**
 * Whether enemies keep the Floor's Stairs from counting (docs/plans/delver.md, Stage 2): a Warband with a Soldier alive CHASES a party Fighter, or an
 * aware enemy Fighter in play (a promoted Soldier of an alerted Warband, or a traitor's; never an Unaware one) stands within `delver.stairsClear` of
 * the zone's centre, flat, and less than `battle.levels.height` above or below it. The party cannot take the Stairs to slip a fight. Pure.
 */
export function stairsBlocked(plan: FloorPlan, crowd: CrowdState, fighters: readonly FighterState[], battle: TuningData['battle'], clear: number): boolean {
  const w = crowd.warbands;
  if (w && w.mode.includes(CHASE)) {
    // A chasing Warband with a Soldier alive (the Crowd's own count, as the wipe reads it).
    for (let s = 0; s < crowd.squad.length; s++) if (crowd.alive[s] === 1 && w.mode[crowd.squad[s]!] === CHASE) return true;
  }
  if (clear <= 0) return false;
  const { zone, y } = plan.markers.stairs;
  const cx = (zone.x0 + zone.x1) / 2;
  const cz = (zone.z0 + zone.z1) / 2;
  return fighters.some(
    (f) =>
      f.team === 1 &&
      inDuel(f) &&
      !(f.soldier !== undefined && soldierUnaware(crowd, battle, f.soldier.index)) &&
      Math.abs(f.y - y) < battle.levels.height &&
      DMath.hypot(f.position.x - cx, f.position.z - cz) <= clear,
  );
}

/** The Boss Warband's index (Squad of the Floor's Crowd), or -1 on a Floor with none. */
function bossWarband(crowd: CrowdState): number {
  return crowd.warbands?.rank.indexOf(BOSS) ?? -1;
}

/** Whether the Floor `plan` has a gate round its Stairs: a Boss Floor (its Stairs Hall is the Boss Hall), or one with a magic mirror (docs/plans/mirror.md). */
export const gated = (plan: FloorPlan): boolean => plan.halls[plan.stairs]?.kind === 'Boss' || plan.markers.mirror !== undefined;

/**
 * Whether the Stairs of the Floor count (docs/plans/delver.md, Stage 4; docs/plans/keys.md): always on a Floor with no gate (`gated`); else only once the
 * Exit Key, which the Boss Warband or the last Reflection dropped, has unlocked them (`RunState.unlocked`), or when a Boss Floor has no Boss Warband. A rule of the Run, not geometry: the Arena never changes, and render draws the gate from this.
 */
export function gateOpen(plan: FloorPlan, crowd: CrowdState, unlocked: boolean | undefined): boolean {
  if (!gated(plan) || unlocked === true) return true;
  return plan.markers.mirror === undefined && bossWarband(crowd) < 0;
}

/** The Bosses beaten when `run` ends: the Boss Floors before its Floor, plus the current Floor's when its Boss Warband is in `wiped`. Pure. */
export function bossesBeaten(delver: DelverTuning, run: Pick<RunState, 'floor' | 'wiped'>, crowd: CrowdState): number {
  let n = 0;
  for (let f = 1; f < run.floor; f++) if (isBossFloor(delver, f)) n++;
  const q = bossWarband(crowd);
  return n + (isBossFloor(delver, run.floor) && q >= 0 && run.wiped.includes(q) ? 1 : 0);
}

/**
 * The Bubbles' Boss rule for a Floor (docs/plans/delver.md, Stage 4), or undefined when the Floor has no Boss Warband: `soldier` is the lowest Crowd
 * index whose Squad is the Warband of rank BOSS, and `hold` is whether some present Player's Fighter (in the Duel, hp above 0) stands inside the Boss
 * Hall's `rect` (edges included, flat) while that Hall is the Boss Hall. Pure: derived each Tick, never state.
 */
export function bossHold(plan: FloorPlan, crowd: CrowdState, fighters: readonly FighterState[], config: Pick<MatchConfig, 'teams' | 'humans' | 'players'>, away?: readonly number[]): BossHold | undefined {
  const q = bossWarband(crowd);
  if (q < 0) return undefined;
  const hall = plan.halls[plan.stairs]!;
  const { x0, x1, z0, z1 } = hall.rect;
  const hold =
    hall.kind === 'Boss' &&
    presentPlayers(config, away).some((i) => {
      const f = fighters[i]!;
      return inDuel(f) && f.hp > 0 && f.position.x >= x0 && f.position.x <= x1 && f.position.z >= z0 && f.position.z <= z1;
    });
  return { soldier: crowd.squad.indexOf(q), hold };
}

/**
 * One Tick of a Delver Run in progress (the Delver branch of `stepMatch`): once the fade is over, the next Floor's Duel; else the Floor's Duel
 * stepped under the Floor's Tuning Data, and a wipe of Team 0 is a Defeat in any phase.
 */
export function stepDelver(match: MatchState, run: RunState, intents: readonly Intent[], tuning: TuningData, tick: number): MatchState {
  if (match.nextDuelTick !== null && tick >= match.nextDuelTick) return nextFloor(match, run, tuning, tick);

  // Fully dark between Floors (`delver.descendSeconds`, the Run's stats on screen): the Floor stands still, so nobody is struck unseen.
  if (match.nextDuelTick !== null && match.nextDuelTick - tick < secondsToTicks(tuning.delver.descendSeconds)) {
    // (Its last Tick's events are not this Tick's: they go, so nothing plays them again.)
    return { ...match, tick, events: [], duel: match.duel.events.length > 0 ? { ...match.duel, events: [] } : match.duel };
  }

  const s = floorStep(match, run, intents, tuning, tick);
  if (s.duel.duel.status === 'Over') return defeat(s);
  if (s.next.phase === 'Exploring') explore(s);

  // This Tick's revives (fires, a beaten Boss, a Resurrection Stone).
  const { events } = s;
  let { duel, next } = s;
  const stats = countStats(next.stats, [], events, duel.fighters, -1);
  if (stats !== next.stats) next = { ...next, stats };
  // The Controllers see the Floor's phase and who has left.
  const view = mirrored(next);
  if (duel.delver?.phase !== view.phase || duel.delver?.away?.join() !== view.away?.join() || duel.delver?.pickups !== view.pickups || duel.delver?.traitors !== view.traitors || duel.delver?.companion !== view.companion || duel.delver?.unlocked !== view.unlocked || duel.delver?.doors !== view.doors || duel.delver?.mirror !== view.mirror) duel = { ...duel, delver: view };
  return { ...match, tick, score: s.score, duel, nextDuelTick: s.nextDuelTick, status: s.status, events, delver: next };
}

/** The fade is over: the next Floor (its Arena warmed ahead by the game, so this Tick only reads it). */
function nextFloor(match: MatchState, run: RunState, tuning: TuningData, tick: number): MatchState {
  const { config } = match;
  const events: MatchEvent[] = [];
  const floor = run.floor + 1;
  const duel = floorDuel(tuning, config, floor, match.duel, match.duel.rng);
  const duelNumber = match.duelNumber + 1;
  events.push({ type: 'DuelStart', duelNumber });
  // Taking the Stairs brought the fallen back (`floorDuel`): each a revive.
  const stats = run.stats.map((s, i) => (match.duel.fighters[i] && !inDuel(match.duel.fighters[i]!) ? { ...s, revived: s.revived + 1 } : s));
  // The Companion came down if its Fighter stood (`floorDuel`); a fallen one was cleared on the Tick it fell.
  const { companion: _companion, ...rest } = run;
  const companion = run.companion && companionStands(duel.fighters[companionSlot(config)]) ? { companion: run.companion } : {};
  const started = startFloor(tuning, config, { ...rest, ...companion, beaten: run.beaten + run.wiped.length, stats }, floor, duel);
  return { ...match, tick, arena: duel.arena, duelNumber, duel: started.duel, nextDuelTick: null, events, delver: started.run };
}

/**
 * A Floor's Tick in `stepDelver`, as its phases leave it: the Duel and the Run so far (`duel`, `next`), the Match's score, status and next Duel,
 * and the Tick's events. Made once a Tick (`floorStep`); nothing in it outlives the Tick.
 */
interface DelverStep {
  readonly match: MatchState;
  /** The Run as the Tick found it. */
  readonly run: RunState;
  readonly intents: readonly Intent[];
  readonly tuning: TuningData;
  readonly config: MatchConfig;
  readonly tick: number;
  readonly events: MatchEvent[];
  duel: SimState;
  next: RunState;
  score: MatchState['score'];
  nextDuelTick: MatchState['nextDuelTick'];
  status: MatchState['status'];
}

/**
 * The Floor as a Battle steps: the Bubbles promote and demote (every party Fighter has one), the Fighters' Duel, then the Crowd under its Warband
 * brain. No kill count and no Tickets: a Floor has neither.
 */
function floorStep(match: MatchState, run: RunState, intents: readonly Intent[], tuning: TuningData, tick: number): DelverStep {
  const { config } = match;
  const events: MatchEvent[] = [];
  const t0 = arenaTuning(tuning, match.duel.arena);
  const k = config.teams.length;
  // The traitors first (docs/plans/delver.md, Stage 8a): a fallen one's Soldier dies, a watching one whose wait is over takes over a Soldier.
  let start = match.duel;
  let traitors = run.traitors;
  if (traitors) ({ duel: start, records: traitors } = stepTraitors(start, traitors, config, t0, runSeed(config.arena), run.floor, intents));
  // The Companion's slot is kept for it all Run (docs/plans/prisoner.md), as the traitors' are. With the whole party down it has the one Bubble,
  // so the enemies on it still promote and it can fight its way to the Stairs (else a chase it cannot fight keeps them shut for ever).
  // While the party is locked in with the magic mirror (docs/plans/mirror.md) nobody is promoted: every slot is.
  const reserved = mirrorLocks(run.mirror) ? start.fighters.map((_, i) => i) : [...reservedSlots(config, traitors), companionSlot(config)];
  const lone = run.companion ? companionSlot(config) : -1;
  const bubbled = stepBubbles(start, k, start.tick + 1, t0, intents, bossHold(floorOf(tuning, start.arena)!.plan, start.crowd!, start.fighters, config, run.away), reserved, lone);
  // The Doors as the last Tick left them: those shut are Walls to bodies, blades, Throwables and the Warbands' eyes.
  const { plan } = floorOf(tuning, start.arena)!;
  const doors = floorDoors(plan, tuning.delver.doors);
  const shut = shutDoors(doors, run.doors);
  let duel = step(bubbled, intents, t0, shut);
  if (traitors) traitors = countTraitorKills(traitors, duel.events, config);
  const bossBand = bossWarband(bubbled.crowd!);
  const bossIndex = bossBand >= 0 ? bubbled.crowd!.squad.indexOf(bossBand) : -1;
  const counted = countStats(run.stats, duel.events, [], bubbled.fighters, bossIndex, bubbled.crowd!.team);
  // The kills' XP, shared by the party (docs/plans/delver-xp.md).
  let xp = run.xp;
  for (const gain of killXp(tuning, config, { floor: run.floor, events: duel.events, before: bubbled.fighters, after: duel.fighters, crowd: bubbled.crowd!, boss: bossIndex, traitors, mirror: run.mirror })) {
    xp += gain.amount;
    events.push({ type: 'XpGained', amount: gain.amount, total: xp, at: gain.at });
  }
  const map = battleMapOf(t0.battle, duel.arena);
  const homes = warbandHomes(plan);
  duel = { ...duel, crowd: stepCrowd(duel.crowd!, duel.tick, t0.battle, crowdFighters(duel, bubbled, k, () => false, map.field.layered, tuning.fighter.crouchDepth), map, warbandBrain(homes, tuning.delver, shut)) };
  const { score, nextDuelTick, status } = match;
  let next: RunState = traitors === run.traitors && counted === run.stats && xp === run.xp ? run : { ...run, ...(traitors ? { traitors } : {}), stats: counted, xp };
  if (run.doors) {
    const { crowd, fighters } = duel;
    const moved = stepDoors(doors, run.doors, tuning.delver.doors!, {
      fighters,
      intents,
      people: [...presentPlayers(config, run.away), ...reservedSlots(config, traitors)],
      crowd: crowd!,
      radius: t0.fighter.radius,
      level: t0.battle.levels.height,
      soldierY: (i) => soldierHeight(map.field, crowd!.surface[i]!, crowd!.x[i]!, crowd!.z[i]!),
      ...(mirrorLocks(run.mirror) ? { locked: mirrorDoor(plan, tuning) } : {}),
    });
    if (moved !== run.doors) next = { ...next, doors: moved };
    moved.forEach(({ ticks: n }, d) => {
      const was = run.doors![d]!.ticks;
      if ((n < 0 && was === 0) || (n === 0 && was > 0)) {
        const { a, b, bottom } = doors[d]!.wall;
        events.push({ type: 'DoorMoved', opens: n < 0, at: { x: (a.x + b.x) / 2, y: bottom, z: (a.z + b.z) / 2 } });
      }
    });
  }
  // A Companion that fell is gone for the Run (docs/plans/prisoner.md): never revived.
  if (next.companion && !companionStands(duel.fighters[companionSlot(config)])) {
    const { companion: _gone, ...left } = next;
    next = left;
  }
  return { match, run, intents, tuning, config, tick, events, duel, next, score, nextDuelTick, status };
}

/** Team 0 is wiped out (a Floor's Duel ends on nothing else): a Defeat, in any phase. */
function defeat(s: DelverStep): MatchState {
  const { match, run, next, tuning, tick, events } = s;
  let { duel } = s;
  events.push({ type: 'RunEnd', winner: 1, floors: run.floors, bosses: bossesBeaten(tuning.delver, run, duel.crowd!), warbands: run.beaten + run.wiped.length });
  // (The traitors' last kills are kept, mirrored as ever.)
  if (next !== run) duel = { ...duel, delver: mirrored(next) };
  return { ...match, tick, duel, nextDuelTick: null, status: { status: 'Over', winner: 1, tick }, events, ...(next !== run ? { delver: next } : {}) };
}

/** The Floor an Exploring Tick plays on: its plan, field and Tuning Data, and its Arena. */
interface ExploredFloor {
  readonly floor: NonNullable<ReturnType<typeof floorOf>>;
  readonly plan: FloorPlan;
  readonly t: TuningData;
  readonly arena: ReturnType<typeof arenaOf>;
}

/** An Exploring Tick after the Floor's step, in order: the Reveal, the Warbands wiped, the fallen's Keys and a fallen Companion's gear, the cage, the magic mirror, the items, the Stairs' lock, the fires, the Stairs. */
function explore(s: DelverStep): void {
  const floor = floorOf(s.tuning, s.duel.arena)!;
  const { plan } = floor;
  revealAround(s, plan);
  const t = arenaTuning(s.tuning, s.duel.arena);
  const at: ExploredFloor = { floor, plan, t, arena: arenaOf(t, s.duel.arena) };
  wipeWarbands(s, at);
  dropKeys(s, at);
  dropFallenGear(s, at);
  openCage(s, at);
  breakMirror(s, at);
  useItems(s, at);
  unlockStairs(s, at);
  restAtFires(s, at);
  climbStairs(s, plan, t);
}

/** The Reveal: the place each present Player's living Fighter stands in is revealed for the party (AI allies, the away and the fallen reveal nothing). */
function revealAround(s: DelverStep, plan: FloorPlan): void {
  let revealed = s.next.revealed;
  for (const i of presentPlayers(s.config, s.next.away)) {
    const f = s.duel.fighters[i]!;
    if (inDuel(f) && f.hp > 0) revealed = withReveal(revealed, revealPlace(plan, f.position.x, f.position.z));
  }
  if (revealed !== s.next.revealed) s.next = { ...s.next, revealed };
}

/**
 * A Warband wiped: no Soldier of its Squad is alive now. Its drops lie where its last Soldier fell (the lowest-index one alive before this Tick, else its
 * lowest), for each present Player, from the next free id, and the Warband is `wiped`. The Boss Warband also drops the Exit Key, and the Prisoner Hall's
 * guard Warband the Cell Key while its cage is shut (docs/plans/keys.md), on the spot after its items', whether or not a Player is present. Before the
 * Tick's taking, so a Player on the spot takes it this Tick.
 */
function wipeWarbands(s: DelverStep, { floor, plan, t, arena }: ExploredFloor): void {
  const { config, events } = s;
  const crowd = s.duel.crowd!;
  const before = s.match.duel.crowd!;
  // One pass over the Crowd: each Squad's living Soldiers, its lowest index and its lowest index alive before the Tick (-1 for none).
  const warbands = crowd.warbands!.rank.length;
  const living = new Array<number>(warbands).fill(0);
  const lowest = new Array<number>(warbands).fill(-1);
  const lowestBefore = new Array<number>(warbands).fill(-1);
  // A Soldier a traitor holds alive is still its Warband's: a Warband is never wiped while a traitor is one of it.
  const held = heldSoldiers(s.next.traitors, crowd);
  for (let i = 0; i < crowd.squad.length; i++) {
    const q = crowd.squad[i]! >= 0 ? crowd.squad[i]! : (held.get(i) ?? -1);
    if (q < 0 || q >= warbands) continue;
    if (lowest[q]! < 0) lowest[q] = i;
    if (crowd.alive[i] === 1) living[q]!++;
    if (lowestBefore[q]! < 0 && before.alive[i] === 1) lowestBefore[q] = i;
  }
  for (let q = 0; q < warbands; q++) {
    if (s.next.wiped.includes(q)) continue;
    if (lowest[q]! < 0 || living[q]! > 0) continue;
    const last = lowestBefore[q]! >= 0 ? lowestBefore[q]! : lowest[q]!;
    // Where it fell, at the height its Soldier stood on the surface it died on (the stepped Crowd's, as its x and z are): the drops lie on the ground near that.
    const fall = { x: crowd.x[last]!, y: soldierHeight(floor.field, crowd.surface[last]!, crowd.x[last]!, crowd.z[last]!), z: crowd.z[last]! };
    const drops = warbandDrops(t, config, { plan, arena, crowd, q, fall, seed: runSeed(config.arena), floor: s.next.floor, firstId: s.next.pickups.length, away: s.next.away });
    // Its Key (docs/plans/keys.md): the Boss's Exit Key, the cage guards' Cell Key (none once the cage has opened, by a Key carried from a Floor before).
    const boss = crowd.warbands!.rank[q] === BOSS;
    const key = boss ? EXIT_KEY : q === prisonerWarband(plan, crowd) && s.next.cage === undefined ? CELL_KEY : undefined;
    const keyDrop = key === undefined ? [] : [keyPickup(s.next.pickups.length + drops.length, key, dropSpots(plan, arena, t.battle.levels, fall.x, fall.z, fall.y, drops.length + 1)[drops.length]!, q)];
    s.next = { ...s.next, wiped: [...s.next.wiped, q].sort((a, b) => a - b), pickups: [...s.next.pickups, ...drops, ...keyDrop] };
    events.push({ type: 'WarbandWiped', warband: q, rank: crowd.warbands!.rank[q]!, at: { x: fall.x, y: fall.y, z: fall.z } });
    // The Boss Warband wiped, after its drops: the Exit Key lies, and using it heals the party and brings the fallen back (`unlockStairs`).
    if (boss) events.push({ type: 'BossBeaten', floor: s.next.floor });
  }
}

/** The Keys of every Team 0 Fighter that fell lie where it fell (`dropFallenKeys`), after the wipes' drops and before the Tick's taking. */
function dropKeys(s: DelverStep, { plan, t, arena }: ExploredFloor): void {
  const dropped = dropFallenKeys(s.duel.fighters, s.next.pickups, plan, arena, t, s.events);
  if (dropped.pickups === s.next.pickups) return;
  s.duel = { ...s.duel, fighters: dropped.fighters };
  s.next = { ...s.next, pickups: dropped.pickups };
}

/**
 * A Companion that fell leaves all it held where it fell (docs/plans/ally-inventory.md), for any Player: it is never revived. After its Keys, before the
 * Tick's taking. (One that falls as the party takes the Stairs leaves it behind.) Any other fallen Fighter keeps its inventory.
 */
function dropFallenGear(s: DelverStep, { plan, t, arena }: ExploredFloor): void {
  const slot = companionSlot(s.config);
  const f = s.duel.fighters[slot];
  if (!f || f.team !== 0 || f.death === undefined) return;
  const laid = dropAll(f, s.next.pickups.length, plan, arena, t);
  if (!laid) return;
  s.duel = { ...s.duel, fighters: s.duel.fighters.map((g, i) => (i === slot ? laid.fighter : g)) };
  s.next = { ...s.next, pickups: [...s.next.pickups, ...laid.pickups] };
  for (const { kind, item, at } of laid.pickups) s.events.push({ type: 'ItemDropped', fighter: slot, kind, item, at });
}

/**
 * The Exit Key unlocks a Boss or mirror Floor's Stairs (docs/plans/keys.md): while they are shut, the lowest-index standing Team 0 Fighter holding it that stands in
 * the Stairs zone spends it, `KeyUsed`, and the Run is `unlocked`. Every Boss, the last one too, and the mirror then heals the party in full and brings the fallen back
 * at the Stairs (what its wipe did before Keys); the Run is won on the last Floor's Stairs.
 */
function unlockStairs(s: DelverStep, { plan, t, arena }: ExploredFloor): void {
  if (s.next.unlocked || gateOpen(plan, s.duel.crowd!, false)) return;
  const i = keyHolderAt(s.duel.fighters, EXIT_KEY, (f) => inStairs(plan, f));
  if (i < 0) return;
  const { config, events } = s;
  const stairsAt = { x: (plan.markers.stairs.zone.x0 + plan.markers.stairs.zone.x1) / 2, y: plan.markers.stairs.y, z: (plan.markers.stairs.zone.z0 + plan.markers.stairs.zone.z1) / 2 };
  const f = s.duel.fighters[i]!;
  s.duel = { ...s.duel, fighters: s.duel.fighters.map((g, n) => (n === i ? spendKey(g, EXIT_KEY) : g)) };
  s.next = { ...s.next, unlocked: true };
  events.push({ type: 'KeyUsed', fighter: i, key: EXIT_KEY, at: { x: f.position.x, y: f.y, z: f.position.z } });
  s.duel = {
    ...s.duel,
    fighters: s.duel.fighters.map((g, n): FighterState => {
      if (g.team !== 0 || g.death !== undefined || !inDuel(g) || g.hp >= g.maxHp) return g;
      events.push({ type: 'Rested', fighter: n, healed: g.maxHp - g.hp });
      return { ...g, hp: g.maxHp };
    }),
  };
  s.duel = reviveFallen(s.duel, config.teams.length, t, arena, stairsAt, 1, BOSS_REVIVE, events);
}

/**
 * The Prisoner Hall's cage (docs/plans/prisoner.md, Stage 3; docs/plans/keys.md), once a Floor (`RunState.cage`), when the lowest-index standing Team 0
 * Fighter holding the Cell Key that stands at its exit (`atCage`) spends the Key (`KeyUsed`): with no Companion alive, the Prisoner (`prisonerTroop`) steps out at the cage's exit as the Companion, in its slot, and
 * `PrisonerFreed`; with one, the cage stays shut and drops one item per present Player at its exit (`cageDrops`), and `PrisonerKept`. Its guards need
 * not be wiped: a Cell Key carried from a Floor before opens it too. After the wipe's drops, before the Tick's taking.
 */
function openCage(s: DelverStep, { plan, t, arena }: ExploredFloor): void {
  const pr = plan.markers.prisoners?.[0];
  if (!pr || s.next.cage !== undefined) return;
  const holder = keyHolderAt(s.duel.fighters, CELL_KEY, (f) => atCage(pr.exit, f));
  if (holder < 0) return;
  const { config, events } = s;
  const user = s.duel.fighters[holder]!;
  s.duel = { ...s.duel, fighters: s.duel.fighters.map((g, n) => (n === holder ? spendKey(g, CELL_KEY) : g)) };
  events.push({ type: 'KeyUsed', fighter: holder, key: CELL_KEY, at: { x: user.position.x, y: user.y, z: user.position.z } });
  const slot = companionSlot(config);
  const seed = runSeed(config.arena);
  const at = { x: pr.exit.x, y: pr.exit.y, z: pr.exit.z };
  if (s.next.companion && companionStands(s.duel.fighters[slot])) {
    const drops = cageDrops(t, config, { plan, arena, pr, seed, floor: s.next.floor, firstId: s.next.pickups.length, away: s.next.away });
    s.next = { ...s.next, cage: 'Kept', pickups: [...s.next.pickups, ...drops] };
    events.push({ type: 'PrisonerKept', items: drops.length, at });
    return;
  }
  const troop = prisonerTroop(t, seed, s.next.floor);
  const companion: CompanionState = { troop };
  s.duel = { ...s.duel, fighters: s.duel.fighters.map((f, i) => (i === slot ? companionFighter(t, s.duel.arena, troop, cageExit(pr)) : f)) };
  s.next = { ...s.next, cage: 'Opened', companion };
  events.push({ type: 'PrisonerFreed', fighter: slot, troop, at });
}

/** The magic mirror (docs/plans/mirror.md): the party before it, its cracking, the Reflections and what they drop (`stepMirror`). */
function breakMirror(s: DelverStep, { plan, t }: ExploredFloor): void {
  const { mirror, doors, pickups, away } = s.next;
  const at = { duel: s.duel, mirror, doors, pickups };
  const now = stepMirror(at, s.match.duel.fighters, { tuning: t, config: s.config, plan, away, events: s.events });
  if (now === at) return;
  s.duel = now.duel;
  const { mirror: _was, ...run } = s.next;
  s.next = { ...run, pickups: now.pickups, ...(now.doors ? { doors: now.doors } : {}), ...(now.mirror ? { mirror: now.mirror } : {}) };
}

/** The party's items: the Inventory's wields, moves, drops and destroys, the combines, the Upgrades bought, the Consumables used, then the pickups taken. */
function useItems(s: DelverStep, { plan, t, arena }: ExploredFloor): void {
  const { intents, tuning, config, events } = s;
  // The Inventory: a Player's Fighter changes what it holds anywhere on the Floor, in a fight too (refused mid-Action); what it drops is the pickups'.
  s.duel = {
    ...s.duel,
    fighters: moveItems(s.duel.fighters, intents, t, (i, { fighter: f, dropped, destroyed }) => {
      if (destroyed) events.push({ type: 'ItemDestroyed', fighter: i, ...destroyed });
      if (dropped) {
        const drop = { fighter: i, ...dropped, at: { x: f.position.x, y: f.y, z: f.position.z } };
        s.next = placeDrop(s.next, drop);
        events.push({ type: 'ItemDropped', ...drop });
      }
    }),
  };
  // The Players' moves in and out of their AI allies' inventories.
  s.duel = {
    ...s.duel,
    fighters: manageAllies(s.duel.fighters, intents, config, t, s.next.away, ({ fighter, dropped, destroyed }) => {
      if (destroyed) events.push({ type: 'ItemDestroyed', fighter, ...destroyed });
      if (dropped) {
        const f = s.duel.fighters[fighter]!;
        const drop = { fighter, ...dropped, at: { x: f.position.x, y: f.y, z: f.position.z } };
        s.next = placeDrop(s.next, drop);
        events.push({ type: 'ItemDropped', ...drop });
      }
    }),
  };
  // The combines: two Items of the same name become one at the higher Grade + 1, a Weapon and a Relic enchant the Weapon or raise its socket; or, the
  // Player having missed a hammer strike (`missed`, judged on its own screen; docs/plans/item-grades.md, "Hammer strikes"), what was staked is lost.
  // Nothing is drawn.
  s.duel = {
    ...s.duel,
    fighters: s.duel.fighters.map((f, i) => {
      const combine = intents[i]?.combine;
      if (!f.inventory || !combine) return f;
      const used = useCombine(f, combine, t);
      if (used.poured) events.push({ type: 'PotionPoured', fighter: i, item: used.poured.result, hp: used.poured.hp });
      if (!used.combined) return used.fighter;
      const at = { x: f.position.x, y: f.y, z: f.position.z };
      events.push({ type: 'ItemCombined', fighter: i, ...used.combined, at });
      // Relics a two-Weapon combine could not fit in the Weapon or the bag: shared pickups at the Fighter's feet, as for a drop, in order.
      for (const item of used.combined.dropped ?? []) {
        const drop = { fighter: i, kind: 'relic' as const, item, at };
        s.next = placeDrop(s.next, drop);
        events.push({ type: 'ItemDropped', ...drop });
      }
      return used.fighter;
    }),
  };
  // The Upgrades (docs/plans/delver-xp.md): each `buy` at a fire, in Fighter order, after the equips and drops and before the Consumables.
  for (let i = 0; i < s.duel.fighters.length; i++) {
    const k = intents[i]?.buy;
    // Its own, or an AI ally's (`buyFor`), whose rank its XP pays for.
    const who = intents[i]?.buyFor ?? i;
    if (k === undefined || buyRefusal(tuning, config, s.next, plan, s.duel.fighters, i, k, who) !== null) continue;
    const f = s.duel.fighters[who]!;
    const rank = upgradeRank(f.inventory!, k);
    const cost = tuning.upgrades.upgrades[k]!.costs[rank]!;
    const bought = buyUpgrade(f, k, t);
    const paid = (g: FighterState): FighterState => (who === i ? g : { ...g, inventory: { ...g.inventory!, gifted: (g.inventory!.gifted ?? 0) + cost } });
    s.duel = { ...s.duel, fighters: s.duel.fighters.map((g, n) => (n === who ? bought : n === i ? paid(g) : g)) };
    events.push({ type: 'UpgradeBought', fighter: i, upgrade: k, rank: rank + 1, cost, ...(who === i ? {} : { of: who }) });
  }
  // The Consumables: each `use` acts at once, in Fighter order, after the equips and drops.
  ({ duel: s.duel, run: s.next } = useConsumables(s.duel, config, s.next, intents, t, plan, arena, events));
  const took = takePickups(s.next.pickups, s.duel.fighters, config, t, s.next.away);
  if (took.taken.length > 0 || took.pickups.some((p, k) => p !== s.next.pickups[k])) {
    s.next = { ...s.next, pickups: took.pickups };
    s.duel = { ...s.duel, fighters: took.fighters };
    for (const x of took.taken) events.push({ type: 'ItemTaken', ...x });
  }
  // With no Player standing, the party's AI Fighters take the Exit Key (docs/plans/keys.md), so the Run can go on.
  const ai = aiTakeKeys(s.next.pickups, s.duel.fighters, config, events, s.next.away);
  if (ai.pickups !== s.next.pickups) {
    s.next = { ...s.next, pickups: ai.pickups };
    s.duel = { ...s.duel, fighters: ai.fighters };
  }
}

/**
 * The fires, in plan order: the first Player to arrive while a Team 0 Fighter has fallen revives every fallen one at `restRevive` (once per fire; a Player
 * passing with nobody fallen spends nothing), then each Player at it heals once, and while one is, each AI ally and the Companion within twice the radius
 * heals once too. A Player it revived has had this fire's heal.
 */
function restAtFires(s: DelverStep, { plan, t, arena }: ExploredFloor): void {
  const { tuning, config, events } = s;
  const { fireRadius } = tuning.delver;
  plan.markers.fires.forEach((fire, k) => {
    const point = { x: fire.x, y: fire.y, z: fire.z };
    const present = (i: number) => {
      const f = s.duel.fighters[i]!;
      return inDuel(f) && f.hp > 0 && standsWithin(point, fireRadius, f);
    };
    const use = s.next.restUsed[k]!;
    let revived = use.revived;
    let backNow: number[] = [];
    const party = config.teams.length;
    if (!revived && partyFallen(s.duel.fighters, party) && presentPlayers(config, s.next.away).some(present)) {
      revived = true;
      const fallen = s.duel.fighters.map((f, i) => (i < party && f.team === 0 && f.death !== undefined ? i : -1)).filter((i) => i >= 0);
      s.duel = reviveFallen(s.duel, party, t, arena, point, tuning.dungeon.restRevive, k, events);
      backNow = fallen.filter((i) => !use.healed.includes(i));
    }
    // The Players at it, each once; and while one is, the party's AI allies (a taken-over Player's among them) and the Companion (docs/plans/prisoner.md)
    // near it, each once: within twice the radius, as an ally follows its Player at a step and would stand just outside the fire's.
    const players = presentPlayers(config, s.next.away);
    const near = (i: number) => {
      const f = s.duel.fighters[i]!;
      return inDuel(f) && f.hp > 0 && standsWithin(point, 2 * fireRadius, f);
    };
    const allies = players.some(present)
      ? [...s.duel.fighters.flatMap((f, i) => (i < party && f.team === 0 && !players.includes(i) ? [i] : [])), ...(s.next.companion ? [companionSlot(config)] : [])].filter(near)
      : [];
    const healing = [...players.filter(present), ...allies].filter((i) => !use.healed.includes(i) && !backNow.includes(i)).sort((a, b) => a - b);
    if (healing.length > 0) {
      s.duel = {
        ...s.duel,
        fighters: s.duel.fighters.map((f, i): FighterState => {
          if (!healing.includes(i)) return f;
          const hp = Math.min(f.maxHp, f.hp + tuning.dungeon.restHeal * f.maxHp);
          events.push({ type: 'Rested', fighter: i, healed: hp - f.hp });
          return { ...f, hp };
        }),
      };
    }
    if (revived !== use.revived || healing.length > 0) {
      s.next = {
        ...s.next,
        restUsed: s.next.restUsed.map((u, n) => (n === k ? { revived, healed: [...u.healed, ...healing, ...backNow].sort((a, b) => a - b) } : u)),
      };
    }
  });
}

/**
 * The Stairs: on a Boss or mirror Floor only once the Exit Key has unlocked them (`gateOpen`), and never while enemies are on the party (`stairsBlocked`), they count while every
 * Fighter whose standing counts (`stairsCounters`: the whole living party) is in the zone; at `stairsSeconds` the party takes them.
 */
function climbStairs(s: DelverStep, plan: FloorPlan, t: TuningData): void {
  const { tuning, config, tick, events } = s;
  const counting = stairsCounters(config, s.duel.fighters, s.next.away);
  const fighters = s.duel.fighters;
  const open = gateOpen(plan, s.duel.crowd!, s.next.unlocked) && !stairsBlocked(plan, s.duel.crowd!, fighters, t.battle, tuning.delver.stairsClear);
  const stairsTicks = open && counting.length > 0 && counting.every((i) => inStairs(plan, fighters[i]!)) ? s.next.stairsTicks + 1 : 0;
  s.next = { ...s.next, stairsTicks };
  if (stairsTicks < stairsTicksNeeded(tuning)) return;
  if (s.next.floor === s.next.floors) {
    // The last Stairs (of a last Floor that is no Boss Floor, or whose Boss is down): the Run is won.
    winRun(s);
  } else {
    s.next = { ...s.next, phase: 'Descending' };
    s.nextDuelTick = tick + descendTicks(tuning);
    s.score = s.score.map((v, i) => (i === 0 ? v + 1 : v));
    events.push({ type: 'StairsTaken', floor: s.next.floor });
  }
}

/** The Run is won: its Duel ends as a Duel's end would leave it. */
function winRun(s: DelverStep): void {
  const { tick, next } = s;
  s.status = { status: 'Over', winner: 0, tick };
  s.duel = { ...s.duel, duel: { status: 'Over', winner: 0, tick: s.duel.tick }, events: [...s.duel.events, { type: 'DuelEnd', winner: 0 }] };
  s.score = s.score.map((v, i) => (i === 0 ? v + 1 : v));
  s.events.push({ type: 'RunEnd', winner: 0, floors: next.floors, bosses: bossesBeaten(s.tuning.delver, next, s.duel.crowd!), warbands: next.beaten + next.wiped.length });
  s.nextDuelTick = null;
}
