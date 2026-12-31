# 0039 — A hold moves its victim by the Holder's pose, and either end alone is no hold

## Status

Accepted. Extends ADR 0027 (Chain Knockdown) and ADR 0035 (a push stops at the first Wall), and follows the Bind's two linked Actions (docs/plans/disarm.md).

## Context

Hook and Fling and the Suplex catch a Fighter, lift it, carry it and throw it (docs/plans/specials.md, Stage 4). Until now a Fighter's position was its own business: its walk, its flight, a push. Now one Fighter's body goes where another's hands are, for up to four seconds, through Walls' and ceilings' reach, with a third party free to strike either; and the two live in a state that is hashed, rolled back and sent to peers, where one half of a pair may be all that is left.

## Decision

- **Two Actions of one kind, each naming the other.** `HoldAction` is the Holder's (`phase`, `with`) or the Held's (`with`). There is no third object that owns the pair. The Holder has the only clock; the held one's playhead is copied from it every Tick, so the two cannot drift apart.
- **The Holder's solved pose places the body.** After everyone has moved and been posed (`placeHeld`), the held one's belly is put between the Holder's hands, or on its Weapon's Head. Nothing about its place is stored but the place itself. So a new hold, Weapon, Size or Motion needs no offsets: animate the hands and the body goes along.
- **Always somewhere it could be let go.** The place is found from the Holder's own feet outwards (`placeFor`): as far as the first Wall or shut Door, under any ceiling, over ground. The Holder stands somewhere sound, so there always is one, and every way out of a hold starts from a sound place. Against a Wall or under a low roof the body gives way, not the Wall: then it is drawn nearer than the hands.
- **Held is out of the fight.** `canBeStruck` is false: no blade, Kick, Punch, Throwable, shock or falling body touches it, it bumps into nobody and it is no cover. A blade at the two meets the Holder. So a friend's blow frees it and never wounds it, and what a Holder does with a body on its shoulders is only what it does to that body.
- **A link ends in one place.** `resolveHolds` runs after a Tick's blows, Disarms and Deaths and asks one thing of each pair: is the Holder still holding this one, alive and unwounded by this Tick? If not, the victim is dropped: upright, unhurt, free, on the nearest ground beside the Holder that kills nobody. Nothing that can end a Holder's Action has to know about holds. No Tick ends with half a pair, and peers refuse a state that has one.
- **Caught last, all at once.** A Tick's catches are judged after its blows, from one state: whoever was struck out of its reach catches nobody, and the order of the Fighters decides nothing. Two that reach for each other both miss.
- **A thrown body is a pushed one.** It leaves in a Knockdown in the air with `knockedBy` its thrower, so Chain Knockdown, Walls, ledges and deadly ground are the rules there were. All that is new is `thrown`: who, for how much, and from what height. The Landing pays it, once, as a blow of the thrower's (`Slam`), with the fall in it counted from the thrower's own ground, not from over its head.

## Consequences

- The Simulation's outcome depends on the hold Motions' hand positions, as a blade's Hit already depends on its swing's (ADR 0001, 0007): editing one changes where a body is let go, so peers must have the same (the Tuning Data hash sees to it).
- A held Fighter can do nothing at all. The answer to a hold is before it (its Wind-up is made to be seen) or its friends'; alone, it is at most 3 s and a throw.
- A Soldier a fallen Player would take over is passed over while it is in a hold or in the air from one: its slot is named by another.
- Being struck in the hold, struggling free, or using the body as a shield would each need `canBeStruck` to say more than yes or no.
