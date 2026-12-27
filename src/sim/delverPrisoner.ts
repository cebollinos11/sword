/**
 * A Delver Run's Prisoner and Companion (docs/plans/prisoner.md, Stage 3). A Prisoner Hall's cage holds a Prisoner: a Troop of the Floor's tier
 * (`prisonerTroop`, a pure pick of the Run seed and the Floor, so no state says who sits in the cage), drawn only, no Fighter. When the cage's guard
 * Warband (`prisonerWarband`) is wiped, the cage acts once (`RunState.cage`): with no Companion alive the Prisoner steps out at the cage's exit as
 * the **Companion**, a Team 0 Fighter in the Companion slot (`companionSlot`, past the party's and the traitors', which no Promotion takes), of its
 * Troop's Body, Weapon, Mods and Quirks with COMPANION_HP max HP and the Size of that HP (`companionFighter`); with one alive the cage stays shut
 * and drops one item per present Player at its exit instead (`cageDrops`). The Companion goes down the Stairs with the party, heals at a fire as a
 * Player does, and is never revived: once it falls it is gone (`RunState.companion` cleared), and a later cage may free another. Pure.
 */
import { fieldedIn, type ArenaGeometry, type TuningData } from '../tuning';
import { arenaOf } from './arena';
import { floorTroops, tierOf, troopMods, troopSize } from './delver/troops';
import type { DelverPrisoner, FloorPlan } from './delver/plan';
import { dropSpots } from './delverLoot';
import { inDuel } from './duel';
import type { MatchConfig } from './match';
import { setMods, storedMods, withThrowable } from './mods';
import { presentPlayers } from './party';
import { pickItemAt, type Pickup } from './pickups';
import { disarmed } from './pose';
import { withWeaponSpecial } from './special';
import { runPick } from './runPick';
import type { Placement } from './skeleton';
import type { FighterState } from './state';
import { standingFighter } from './step';

/** The Companion as the Run keeps it (`RunState.companion`, mirrored on `SimDelver.companion`), present while it lives. Its HP is its Fighter's own. */
export interface CompanionState {
  /** Its Troop: an index into the Floor Troops (`floorTroops(delver).troops`, a Floor's `battle.troops`), its Prefab's Expert Variant. */
  readonly troop: number;
}

/** What a Floor's cage did, once (`RunState.cage`): `Opened` freed its Prisoner as the Companion; `Kept` dropped loot instead (a Companion was alive). Absent until then. */
export type CageState = 'Opened' | 'Kept';

/** A Companion's max HP, whatever its Troop's (docs/plans/prisoner.md, Decisions): its Troop's own `maxHp` Mod, Relics and `delver.tierHp` do not change it. */
export const COMPANION_HP = 100;

/** The AI difficulty whose Variant a Prisoner plays (docs/plans/prisoner.md, Claude's calls): the Expert one, whatever the tier. */
export const PRISONER_DIFFICULTY = 'Expert';

/** `runPick`'s salt and slot for the Prisoner's Prefab: apart from every other pick of (seed, Floor). */
const PICK_SALT = 0x7150;
const PICK_SLOT = 0;

/** The Pool slot of a Run's Companion: right after the party's and the traitors' (`traitorSlot`). Kept for it all Run, out of every Bubble. */
export const companionSlot = (config: Pick<MatchConfig, 'teams' | 'traitors'>): number => config.teams.length + (config.traitors?.length ?? 0);

/**
 * The Prisoner of Floor `floor` of the Run of `seed` (docs/plans/prisoner.md): one of the rare Prefabs the Floor's tier may field (`fieldedIn`, in
 * `delver.troops` order; of all it fields when none is rare), picked by `runPick`, as its Variant of PRISONER_DIFFICULTY (absent: its last non-Boss Variant). An index into the Floor
 * Troops (`floorTroops(delver).troops`). Every peer picks the same with nothing sent. Pure.
 */
export function prisonerTroop(tuning: Pick<TuningData, 'delver'>, seed: number, floor: number): number {
  const { delver } = tuning;
  const tier = tierOf(delver, floor);
  const fielded = delver.troops.flatMap((p, i) => (fieldedIn(p, tier) ? [i] : []));
  const rares = fielded.filter((i) => delver.troops[i]!.rarity === 'rare');
  const prefabs = rares.length > 0 ? rares : fielded;
  const prefab = prefabs[runPick(seed, floor, PICK_SLOT, PICK_SALT, prefabs.length)]!;
  const variants = delver.troops[prefab]!.variants;
  let variant = variants.findIndex((v) => !v.boss && v.difficulty === PRISONER_DIFFICULTY);
  if (variant < 0) for (let v = 0; v < variants.length; v++) if (!variants[v]!.boss) variant = v;
  return floorTroops(delver).plain[prefab]![variant]!;
}

/**
 * The Companion's Fighter of Troop `troop` (`prisonerTroop`'s index), standing at `at` on Team 0: its Troop's Weapon and that one's Special (none for an `unarmed` one), its Troop's Mods (`troopMods`:
 * the Variant's, its Relics' and its Quirks' `body` parts) but for max HP, its Troop's Throwable, COMPANION_HP max HP, `hp` HP (default full, at most the max) and its Troop's
 * Size (`troopSize`). `tuning` is the Floor's (`arenaTuning`). Pure.
 */
export function companionFighter(tuning: TuningData, arena: string, troop: number, at: Placement, hp = COMPANION_HP): FighterState {
  const t = floorTroops(tuning.delver).troops[troop]!;
  const stood = standingFighter(tuning, arenaOf(tuning, arena), at, t.weapon, 0, troopSize(t));
  const made = t.unarmed ? disarmed(stood, tuning) : withWeaponSpecial(stood, t.special, tuning);
  // Its Troop's Throwable, if not the Throwing Daggers (docs/plans/throwables.md, Stage 5).
  const fresh = t.throwable ? withThrowable(made, t.throwable, tuning) : made;
  const armed = setMods({ ...fresh, hp: COMPANION_HP }, storedMods({ ...troopMods(tuning, t), maxHp: 0 }), COMPANION_HP);
  return { ...armed, hp: Math.min(armed.maxHp, hp) };
}

/** Whether the Companion's Fighter `f` still fights: in the Duel, not fallen. */
export const companionStands = (f: FighterState | undefined): boolean => f !== undefined && inDuel(f) && f.death === undefined;

/** The facing (radians; 0 faces +z) out of a cage against wall `wall`: away from that wall. */
export function cageFacing(wall: DelverPrisoner['wall']): number {
  return wall === 'n' ? Math.PI : wall === 's' ? 0 : wall === 'e' ? -Math.PI / 2 : Math.PI / 2;
}

/** Where a freed Prisoner steps out of cage `pr`: its exit, facing away from the cage's wall. */
export const cageExit = (pr: DelverPrisoner): Placement => ({ position: { x: pr.exit.x, z: pr.exit.z }, y: pr.exit.y, facing: cageFacing(pr.wall) });

/** The pick slot of a Player's item from a cage (`cageDrops`): negative, so apart from every `lootSlot` (never negative). */
const cageSlot = (player: number): number => -1 - player;

/**
 * What a cage drops when it stays shut (docs/plans/prisoner.md: a Companion was alive): for each present Player (`presentPlayers`, ascending)
 * one item picked by `pickItemAt` at an elite's Grade roll (one tier deeper), owned by that Player, every Player's on the same spot (`dropSpots` at the cage's exit),
 * ids from `firstId` on. `tuning` is the Floor's. Pure.
 */
export function cageDrops(
  tuning: TuningData,
  config: Pick<MatchConfig, 'teams' | 'humans' | 'players'>,
  { plan, arena, pr, seed, floor, firstId, away }: { plan: FloorPlan; arena: ArenaGeometry; pr: DelverPrisoner; seed: number; floor: number; firstId: number; away?: readonly number[] },
): Pickup[] {
  const players = presentPlayers(config, away);
  if (players.length === 0) return [];
  const [at] = dropSpots(plan, arena, tuning.battle.levels, pr.exit.x, pr.exit.z, pr.exit.y, 1);
  const source = { tier: tierOf(tuning.delver, floor), rank: 'Elite' } as const;
  return players.map((player, k) => ({ id: firstId + k, owner: player, ...pickItemAt(tuning, seed, floor, cageSlot(player), [], source), at: at!, taken: false }));
}
