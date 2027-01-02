/**
 * When an AI drinks a potion that makes it a giant (docs/plans/forms.md): an AI ally, a Reflection and a promoted Soldier whose Troop carries one
 * (`FighterState.potion`). A potion that makes it smaller it never drinks. It reads the state alone, so it has no memory and a Rollback needs nothing more.
 */
import * as DMath from '../detMath';
import { arenaOf, bornSize, canTransform, consumableOf, formByName, grownSize, headroom, grows, inDuel, wallCrossing, type FighterState, type InventoryRef, type SimState } from '../sim';
import { arenaTuning, floorDoors, floorOf, shutDoors } from '../sim/delver';
import { isGiant, sizedTuning, type ArenaGeometry, type TuningData } from '../tuning';

/** An enemy this near (m, flat) and no more than this far above or below is one to grow for: a giant goes through no doorway, so it grows where the fight is. */
export const GROW_NEAR = 5;
const GROW_LEVEL = 1.2;
/** What an inventory's potion, which might serve better later, is worth: this many enemies near, one with this many times its own max HP or a giant, or its own HP down to this share. */
export const GROW_FOES = 2;
const GROW_TOUGH = 1.5;
const GROW_HURT = 0.5;

/** Whether no Wall and no shut Door stands between `a` and `b` at chest height. */
const clear = (arena: Pick<ArenaGeometry, 'walls' | 'doors'>, a: FighterState, b: FighterState): boolean => wallCrossing({ ...a.position, y: a.y + 1 }, { ...b.position, y: b.y + 1 }, arena) === null;

/** The slot of the growing potion `f` holds: its inventory's, the belt's first, or the one it carries from its Troop (any slot names that). Null for none. */
function held(tuning: Pick<TuningData, 'consumables' | 'forms'>, f: FighterState): { readonly ref: InventoryRef; readonly name: string } | null {
  if (!f.inventory) return f.potion !== undefined && grows(tuning, f.potion) ? { ref: { kind: 'belt', slot: 0 }, name: f.potion } : null;
  for (const kind of ['belt', 'bag'] as const) {
    const slot = f.inventory[kind].findIndex((item) => item !== null && grows(tuning, item.name));
    if (slot >= 0) return { ref: { kind, slot }, name: f.inventory[kind][slot]!.name };
  }
  return null;
}

/**
 * The potion Fighter `fighter` drinks now to become a giant, or null: it holds one, stands free and Idle with no Form and no giant's body yet and room over its
 * head for one, and an enemy is near with no Wall between. A Soldier drinks its Troop's for any enemy; whoever has an inventory keeps its own for a fight worth it.
 */
export function growthAsked(tuning: TuningData, state: SimState, fighter: number): InventoryRef | null {
  const self = state.fighters[fighter]!;
  if (!inDuel(self) || self.hp <= 0 || self.form || isGiant(self.size) || self.action.kind !== 'Idle' || self.air || !canTransform(self)) return null;
  const potion = held(tuning, self);
  if (!potion) return null;
  const near = state.fighters.filter((o) => o.team !== self.team && inDuel(o) && o.hp > 0 && Math.abs(o.y - self.y) < GROW_LEVEL && DMath.hypot(o.position.x - self.position.x, o.position.z - self.position.z) <= GROW_NEAR);
  if (near.length === 0) return null;
  const arena = arenaOf(arenaTuning(tuning, state.arena), state.arena);
  const plan = floorOf(tuning, state.arena)?.plan;
  const shut = plan ? shutDoors(floorDoors(plan, tuning.delver.doors), state.delver?.doors) : [];
  const between = { walls: arena.walls, doors: shut };
  const foes = near.filter((o) => clear(between, self, o));
  const worth = foes.length >= GROW_FOES || self.hp <= GROW_HURT * self.maxHp || foes.some((o) => isGiant(o.size) || o.maxHp >= GROW_TOUGH * self.maxHp);
  if (foes.length === 0 || (self.inventory && !worth)) return null;
  const grown = grownSize(bornSize(self), formByName(tuning, consumableOf(tuning, potion.name)!.form!));
  return headroom(arena, self.position, self.y, sizedTuning(tuning, grown)) ? potion.ref : null;
}
