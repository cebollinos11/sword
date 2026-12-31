/**
 * Building a planned Floor (docs/plans/delver.md, Stage 1): its Map Source compiled, its Battlefield made and its destination fields
 * built at the Floor's own cell. Pure, and rebuilt from (Run seed, Floor) on every peer; the Battlefield and the fields are caches
 * derived from the plan, never stored in the Simulation.
 */
import { compileMap } from '../../map/compile';
import type { MapSource } from '../../map/source';
import type { BattleMapTuning, BattleTuning, TuningData } from '../../tuning';
import { battlefieldOf, type Battlefield } from '../battlefield';
import { destinationFields, type DestinationFields } from '../destinations';
import type { FloorPlan } from './plan';
import { floorSource } from './source';
import { floorTroops } from './troops';

/** A Floor, built. */
export interface BuiltFloor {
  readonly plan: FloorPlan;
  readonly source: MapSource;
  readonly map: BattleMapTuning;
  /** The Battle Tuning the Floor runs under: the Battles' with the Floor's map and the Floor's flow cell. */
  readonly battle: BattleTuning;
  readonly field: Battlefield;
  readonly fields: DestinationFields;
}

/**
 * A Floor's Battle Tuning: the Battles' with the destination fields' cell at `delver.flowCell` (2 m, so every 3 m Passage holds a
 * node) and the Floor's map the only one. Everything that reads `crowd.flowCell` (the fields, `distanceTo`, the Crowd's density grid)
 * then runs at the Floor's cell; the Battles' own Tuning is never touched. Its Bubbles' Attack Slots are `delver.attackSlots` (one entry
 * per number of Bubbles in use) and none for allies: a Floor's Soldiers are all enemies of the party (docs/plans/delver.md, Stage 3). Its Soldiers step onto no lava
 * (`levels.offDeadly`), which may lie less than their drop under the floor (`delver.floor.edges.lavaDepth`). Its `troops` are `floorTroops` (the Delver's Prefabs' Variants, then the elite ones), never the Battles'.
 */
export function delverBattle(tuning: Pick<TuningData, 'battle' | 'delver'>, map: BattleMapTuning): BattleTuning {
  const { battle, delver } = tuning;
  const slots = { enemies: delver.attackSlots[0]!, allies: 0, engaged: battle.slots.engaged, shared: delver.attackSlots.slice(1).map((enemies) => ({ enemies, allies: 0 })) };
  return { ...battle, levels: { ...battle.levels, offDeadly: true }, crowd: { ...battle.crowd, flowCell: delver.flowCell }, slots, troops: floorTroops(delver).troops, maps: { [map.name]: map } };
}

/** `buildFloor` of a source other than the plan's own (the judge's tests mutate it). Throws MapCompileError. */
export function buildFromSource(tuning: Pick<TuningData, 'battle' | 'delver'>, plan: FloorPlan, source: MapSource): BuiltFloor {
  // compileMap only needs the Battle's field, deploy, squad and levels, which the Floor's Tuning shares with the Battles'.
  const { map } = compileMap(source, tuning.battle);
  const battle = delverBattle(tuning, map);
  const field = battlefieldOf(battle, `battle:${map.name}`)!;
  const fields = destinationFields(battle, field);
  return { plan, source, map, battle, field, fields };
}

/** The Floor's source compiled (its parse and walk check included), its Battlefield and its destination fields. Throws MapCompileError. */
export function buildFloor(tuning: Pick<TuningData, 'battle' | 'delver'>, plan: FloorPlan): BuiltFloor {
  return buildFromSource(tuning, plan, floorSource(plan, tuning.battle.field.size));
}
