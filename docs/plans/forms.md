# Forms: the Embiggening and Shrinking Potions

A **Form** turns a Fighter into something else for a while. There are two, each given by a potion that is a rare find in a Run: the Giant (Embiggening Potion) and the Tiny (Shrinking Potion).

## The Giant

Twice your own height and thickness for 20 seconds, and 5 more for each Grade of the potion over the first.

- **From its Size alone**, as any giant (`docs/plans/delver-giants.md`): every hit knocks down and throws, every Block of it breaks, the Kick is the
  Stomp, nobody can hold or hook it, and it plants its feet and turns slowly as it swings. Doorways are too low for it: it stays in the room until it is over.
- **Gains**: +25% damage, 30% less damage taken, 5 more Poise (whole again as it is drunk), and the Hurl as its Special, in place of its Weapon's or the bare hands'.
- **Pays**: a Wind-up half as long again, 80% of its walk, and no Recovery Roll, Cartwheel or Backflip. It still Jumps and Ducks.
- Also from its Size: no Kick knocks it down, and its fall, when something else does, shakes the camera of everyone near.
- It carries no more Throwables than before, unlike a born giant.
- A short Player is made at least 1.7 times a man, so the potion always makes a giant.

## The Tiny

Half your own height and thickness, for as long as the Giant lasts.

- **Gains**: 40% faster walk, and a body half as tall and narrower to hit. It keeps its own Kick, Special and every evasion.
- **Pays**: its reach, half a man's with the same Weapon, and nothing else: damage, HP, Wind-up and Poise are its own.

## The rules

- Growing and changing back take half a second each. The effects and the Special come and go at once.
- Under a lintel or a low ceiling it waits to grow until there is room. Its time runs on.
- It is refused, and kept, in a Knockdown, a Bind or a hold.
- Another of the same starts the time again and does not add to it. Another Form takes its place.
- A swing under way keeps the Wind-up it began with, when a Form begins and when it ends.
- A new body (a new Floor, a revive) has none. A fallen Fighter lies as big as it fell.
- As it changes, either way, it turns flat white in an instant, Weapon and all, changes shape as that silhouette, and fades back to its own colours over
  half a second (`src/render/whiteOut.ts`; render only).
- The HUD counts it down over the Rage bar and flickers for the last 3 seconds.

## The AI and the Giant

- **Who drinks**: an AI ally, a Reflection (docs/plans/mirror.md) and the **Wizard**, a rare Troop that carries one Embiggening Potion. None drinks a Shrinking Potion on its own; a Player may still have an ally drink one.
- **When** (`src/controllers/growth.ts`): it stands Idle, with room overhead, and an enemy within 5 m with no Wall or shut Door between. The Wizard drinks for any enemy. An ally or a Reflection
  keeps its potion for a fight worth it: two enemies near, a giant or one with 1.5 times its own max HP, or its own HP at half or less.
- **How it fights**: as the giants do (`ai.quirks.Giant` on top of its own way) for as long as it is one: no Jumps, Ducks or rolls, and the Stomp.
- A Troop carries one by its Variant's `potion` (`data/delver.json`). Each Soldier drinks its own once (`CrowdState.drunk`), and is never put back in the Crowd while it is changed.
  A freed Wizard (the Companion) has one on its belt.
- **Balance**: 16 Duels of an Expert AI (100 HP) against the Wizard (80 HP): it won 9 with the potion and 10 without, over 42 s and 32 s, and took 81 and 75 damage.

## Adding one

Two entries of data, no code: the Form in `data/forms.json` (`effects` are a Relic's, `src/tuning/relics.ts`; `special` and `minHeight` may be left out)
and the Consumable that gives it in `data/consumables.json` (`"effect": "transform"`). Then its icon in `src/play/iconArt.ts`, its name `potion-...`.
A body may be as small as 0.35 (`MIN_BODY`), the shortest Player at half its Size.

## Where it lives

- `src/tuning/forms.ts`, `src/tuning/consumables.ts` (`transform`, `lootWeight`).
- `src/sim/form.ts`: what the Form a Fighter has means (`formOn`, `formSize`, `formedMods`, `bornSize`). `src/sim/transform.ts`: giving, stepping and ending it.
- `FighterState.form`, `AttackAction.windUp`; protocol 118.
- `src/play/formBar.ts`: the countdown.

## To try

`npm run dev`, then `/sword/?dev=1&relics=Embiggening Potion,Shrinking Potion&immortal=1`, Fight, and press the belt key of its slot (4 or 5). `&giant=1&atGiant=1&delverStart=7` puts a giant in front of you.
