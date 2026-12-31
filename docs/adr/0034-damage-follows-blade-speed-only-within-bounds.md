# 0034 — Damage follows Blade Speed only within bounds

## Status

Proposed (being play-tested). Amends ADR 0026 on how the Spin-up reaches damage.

## Context

A Hit dealt `weapon.damage × (Blade Speed / reference speed) × Hit Zone × shaft × Mods`, the speed ratio unbounded. Players read a Weapon's `damage` on its card as what a Hit deals, but AI-vs-AI measurement showed the median Hit dealt 11% (Halberd) to 81% (Flail) of it, and one Weapon's Hits ranged over 10× from blow to blow. A Thrust's tip is slow by nature, so a Thrust dealt 16 to 36% of the number for most Weapons ("my sword says 20, a stab did 3"). The variation was physical but unreadable.

## Decision

- The swing's speed ratio (Blade Speed over the Weapon's reference speed, before any Spin-up) is held within Tuning Data `fighter.speedDamage` (`min` 0.75, `max` 1) for damage only. A slow contact or a Thrust deals three quarters of the Weapon's damage, and nothing deals more than all of it.
- The Flail's Spin-up multiplies on top of the bounded factor (`BladeContact.spin`), so whirling still pays off and a tap still costs.
- The Heavy Blow, Block Impact, Dismemberment, sound and the events keep the full Blade Speed: swings still feel physical.
- Without `fighter.speedDamage`, damage is unbounded as before.

## Consequences

- Every Weapon's `damage` was rescaled to keep its total swing damage in AI-vs-AI Duels (`src/controllers/damageCalibration.measure.test.ts`: every swing Hit scored under both rules): Arming Sword 30→22, Dagger 30→29, Flail 45 (kept), Halberd 50→26, Longsword 40→28, Quarterstaff 30→20, Sledge Hammer 40→26, Sword and Shield 26→18, Twin Swords 30→22. Duel lengths and mean damage per Hit stayed within a few percent, Weapon by Weapon.
- A Whirlwind Hit is at the reference speed (factor 1), so it lost its share of the cut: `whirlwind.damageFactor` 0.5→0.7, the mean of the Weapons' rescale. (1 since 2026-12-29: Specials are meant to kill an average enemy.)
- Delver troops whose Style lands more slow contacts than their Weapon's average gained damage under the bound. Their `mods.damage` was trimmed to match (90 Duels each): Bruiser and Uruk 0.6→0.53, Tin Man 0.46, Croc 0.45, Flagellant 0.47 (default 0.5), and the Warden Boss 0.93.
- A Weapon's card number is now what a clean torso Hit deals, and the worst Hit to the same zone deals three quarters of it.
