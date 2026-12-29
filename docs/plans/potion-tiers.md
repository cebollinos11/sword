# Potion tiers

Health Potions are no longer one-shot full heals. A potion is a container of HP, tiered by its Grade, and a drink takes only what
the user is missing.

## What it does

- `data/consumables.json`: the Health Potion's effect is `heal`, with `hpPerGrade: 100`. A potion of Grade `g` holds `100 × g` HP when full.
- Using one (belt key, right-click) heals its user by `min(missing HP, HP left in the potion)`. What is left stays in the same slot,
  carried as the Item's `hp`. A potion with nothing left is gone.
- A drink is counted in whole HP, rounded up: a Fighter's HP is fractional, a potion's never is, so no useless sliver is left.
- With its user at full HP a potion is refused and kept (as before).
- The belt bar, the inventory screen and a dropped potion's label show the HP left of a part-drunk one.
- A potion has its own loot weight, `dungeon.loot.weights.Potion` (0.8 of 8: one pick in ten); `Consumable` (1.2) is the Map's and the
  Stone's. A Warband's first item may still be a rare Soldier's own Weapon instead (`ownWeapon`), before any pick. A potion's Grade is
  rolled like any other item's (`rollGrade`) and does not change how often it drops.
- Map and Resurrection Stone roll a Grade too, as the rule now asks. Their effects do not read it yet.
- Each Player's Fighter starts a Run with a Grade 1 Health Potion in its first belt slot (`STARTING_CONSUMABLE`).

## Refilling

Two potions in the Combine slots are poured one into the other (`potionPour`), at any Grades: no hammer strikes, and it never fails. The
belt's one (else the first Combine slot's) is filled up to what its Grade holds; when it is full already, the other is. What does not
fit stays in the potion poured from; an emptied one is gone. No HP is lost and no Grade changes. With both full there is nothing to
pour, and the button says so. The Simulation takes it as the Intent's `combine` (its `missed` means nothing here) and tells of it by
`PotionPoured`.

## Where it lives

- `src/tuning/consumables.ts`: the `heal` effect and `hpPerGrade`.
- `src/sim/inventory.ts`: `Item.hp`, `consumableCapacity`, `consumableHp`, `keepConsumable`, `potionPour`, `STARTING_CONSUMABLE`.
- `src/sim/delverRun.ts` (`useConsumables`): the drink.
- `src/sim/pickups.ts`: a Consumable's Grade is rolled.
- `src/net/messages.ts`: protocol 97; an Item's optional `hp`; a Consumable's Grade is no longer checked against 1.

## Testing

Tuning, simulation and presentation tests cover the drink (partial, full, refused at full HP, the leftover staying in the slot),
the starting potion, and the Grade roll for Consumables.
