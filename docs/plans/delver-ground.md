# The fight and the ground

Date: 2026-12-23. Status: built (`DELVER_VERSION` 40). Items 1 to 3 of `docs/plans/delver-feature-audit.md`, by the user's word ("Do 1, 2 and 3"). The audit found that fights happen in the middle of a Hall while its feature stands along the wall, and that the feature is hard to see.

## 1. Warbands take the ground (`delver.floor.posts`)
85% (`percent`) of the guard posts whose Hall offers a ground move onto it, picked by weight. The kinds:
- **brink**: on the upper tier, or by a pit's rim, with the drop near.
- **bank**: behind a river's bridge or by a pool.
- **high**: on a gallery's Deck, over the way in.
- **hidden**: round a corner, out of sight of the likeliest doorway.

About a third of all posts move; a plain Hall offers nothing, and Lava Bridges, drawn rooms and Uphills keep the centre. The Soldiers' places come in from an edge. `planner/posts.ts`; the judge checks each ground.

**They hold it** (`posts.hold`). A guard Warband on such a ground that notices the party forms a line on its post, facing it, and throws what it has. It lets go when a party Fighter comes within 6.5 m (`distance`), when 8 s (`seconds`) pass, or when it is hurt. After a close release it fights near its ground for 8 s more (`leash` 9 m, `leashSeconds`), then chases as any Warband. From a height it sees the party below by its ordinary sight and cone (`docs/plans/delver.md`, "Eyes to shoulders"), and is promoted up to 6 m above them (`down`). Patrols, centre posts and the Boss are as they were.

## 2. Edges come to the fight (`delver.floor.edges`)
- **Lava nearer** in Fight and Empty Halls: 4 m from the centre (`dry`), not 6. The other kinds keep 6 m.
- **Wider**: rivers and troughs 4 or 6 m (`wide`), narrower where the Hall is too small.
- **Lava 1.5 m down** (`lavaDepth`), not 4, drawn rooms too (their files still say −4; the depth is applied as they are placed).
- **Splits 4 m high** (`deepSplit`, by tier): their steps turn a corner on a landing at 2 m. A Hall 21 m wide or more, with a tier at least 8 m deep.

Soldiers were kept out of lava by its depth: they drop up to 3 m. On a Floor they now never step onto deadly ground at any depth (`levels.offDeadly`, `src/sim/levels.ts`). Battle maps are unchanged.

## 3. Light the features (`src/render/`)
- **Braziers** (`delverBraziers.ts`) at bridge ends, pit corners, gallery ends, split edges, landings and both sides of a dais. Drawn only: no body stops at one. Drawn rooms get none.
- **A baked glow** a Hall (`delverGlow.ts`), through no Wall: lava lights its whole Hall. Flames did too at first; the user, having played it, wanted the far end of a room or a corridor left dark again, so they no longer do, and the point lights at the nearest flames are back to 11 in all.
- **The haze** of the crypt is back to 8 to 34 m (12 to 60 m was tried with the flames' glow).
- **Shadows** (`torchShade.ts`, added later): Walls, pillars and Doors stop the light of the flames and lava that follow the camera. No shadow pass: each light has a row of a small texture saying how far it gets each way round, rewritten only when it moves to another flame or a Door turns. Rails, furniture, Decks and Fighters cast none. The torches went from 7 to 12.5 (later 9) and the lantern from 3 to 2 (later 1.5), so that the shadows read.
- **Halos** (`flameHalos.ts`): a soft glow round every flame, near or far, one draw call, lighting nothing. A far torch looks lit and the far end stays dark.
- **Cool shadows**: the crypt's room lights and the lantern went from brown to blue-grey, as bright as before, so the flames' warm light stands out.
- **Fighters** (`fighterLight.ts`): a faint cool edge, and the baked glow on their bodies.
- **Flashes** (`combatFlash.ts`): one light, always there and dark between flashes, for a Block, a Chamber, armour, a wave, a slam or a shell. Walls stop it. The brightest flash has it.
- **Tone mapping** (`toneMap.ts`): light past half brightness is eased down in its own colour, with a one-step dither against bands. What is darker is untouched.
- **How dark** (`KIT_LIGHTS`, `delverLook.ts`): every kit is to look dark and mysterious. Torches are 9 and the lantern 1.5, and a kit of paler stone has its own share of those: the palace, whose pale tiles had it twice as bright as the castle, has small golden pools with indigo between; the frozen keep's lamps are a little lower. Compare kits by the mean brightness of the same views on a Floor of each.
- **Settings** (`lightSettings.ts`): Torch Shadows, Torch Halos, Cool Shadows, Fighter Glow, Combat Flashes and Tone Mapping, in the Options and the in-game menu, all on by default, each from the next frame. With Torch Shadows off, the torches and the lantern are back at 7 and 3.
- **Light panel** (temporary: `lightPanel.ts`, `lightValues.ts`, and their few lines in `game.ts` and `menu.ts`): O in a Delve, or Options. Turns all of `DELVER_LOOK` and `KIT_LIGHTS` live, and exports the changes as text to be put in `delverLook.ts` as the defaults.
- **To taste**: `src/render/delverLook.ts` holds `torchGlow`, `lavaGlow`, `torchLight`, `lantern`, `halo`, `rim`, `hazeNear` and `hazeFar`, and the page's address may set them (`?torchGlow=0.3&hazeFar=45`).

## The AI, found on the way
- The Map Editor's AI check did not keep from lava as the AI does on a Floor, so it told of falls that a Run would not have. It does now.
- An AI walking a route could stand for good by a gap along lava, or while lining up a jump whose run-up lies on the Walk Surface before. Both fixed (`ai/safety.ts`, `ai/jumping.ts`).

Without `posts` and `edges` no pick is made, and a Floor is that of version 39.

## Result
The audit's sampling again (AI party, Floors 4, 5, 7 and 8, seeds 4242, 101, 777, 31337). The seeds are the same but the Floors are not, so small differences are noise.

| Enemies within 4 m of the party | Audit | Now | Target |
|---|---|---|---|
| near lava | 2.4% | 5.4% | |
| near a drop | 5.9% | 7.1% | |
| near either | 8% | 12.5% | 33% |
| within 6 m of the Hall's centre | 52% | 42% | |
| 0.8 m or more above or below | 0.5% | 0.3% | 10% |
| near an edge, in Halls with a river | 7.5% | 21% | |
| near an edge, in Halls with a gallery | 4% | 15.5% | |
| killed by the room | 0 of 237 | 2 of 205 | 1 in 10 |

**Better, and well short of the targets.** What holds it back:
- **Height**: Fighters a level apart cannot trade blows, so a fight always ends on one level. Only throwers can use height, and few Warbands have them.
- **Deaths by the room**: posts keep 2.5 m from lava and a Knockdown slides 1.5 m. The AI party also seldom Kicks a foe on purpose toward an edge.
- **Few moved Warbands met**: about a third of the posts move, and patrols and chases fight anywhere.

Checked: the AI walk on over 100 Floors. Known: on seed 107, Floor 7 the AI sticks at a 20 cm gap by the lava of the drawn room `fault` (older than this).
