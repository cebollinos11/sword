---
name: body-model-painted
description: "Make or change a painted Body model (the art style every Fighter shares: rich painted materials, 4,000 to 6,500 triangles, two oversized signature features) as a Python script of parametric surfaces and one painted atlas, judge it on contact sheets, and wire it into the game. This is the reference; for the whole job of making a character, start with make_model_opus56."
---

A **Body** is render-only: a skinned mesh whose 15 bones are put on the solved Skeleton's joints every frame. Each is one script, `art/build_<name>.py`, over the toolkit `art/painted_body.py`. `art/build_templar.py`, `art/build_vampiress.py`, `art/build_goblin.py` and `art/build_wizard.py` are finished examples: read the one nearest to yours first. This page is the rest of what you need; do not go through the game's code. The way from an idea to a finished character in the game (the concept, the reviews, the scripts for them, the checks) is the `make_model_opus56` skill.

## The style: rich, but organised

- **Painted, worn, storybook-dark.** Every surface has material: folds, strands, wrinkles, scuffs, stitching, dents, mud up from the ground, dark at the seams. Never a flat colour, never chibi, never realistic.
- **Two oversized signature features** (headgear, shoulders, hands, collar, cloak, tail...), pushed about 30% past what feels right. They must read in **solid black, 60 pixels tall**.
- **Big, medium, small.** One or two big calm shapes, a few medium ones that cross or interrupt them, and small detail gathered at the points that matter (face, buckle, trim) with quiet areas between. Even detail everywhere reads as noise.
- **Break the symmetry**: one shoulder, a strap across, a lean, a tear, a patch, something hung from the belt.
- **Trim**: embroidered or tooled bands (`runes`, `vine`, `knot`, or your own) along the main edges, as on the Wizard's cloak. It is what ties the cast together.
- **Muted earthy palette** of 3 or 4 colours, plus the Team colour, plus one small bright accent (brass, a gem, the eyes). Strong light/dark contrast between neighbouring big shapes, so it reads across a dim dungeon. Hue in the shadows, not black.
- **A character, not a costume**: decide the attitude and put it in the face (brows, eyelids, mouth, scars), the slope of the shoulders and the clothes. The face must hold up in the head close-up: modelled brow, sockets, nose, cheeks, lips, chin, with painted eyes.
- Tapered, curved, swelling lines; no plain cylinders, boxes or half-domes left showing. Curve the outline of every long shape, flare the ends.

## The contract

- `python art/build_<name>.py` with `--save` writes `art/<name>.blend` and `public/models/<name>.glb`. The `<name>_old` files are the first model of that character: do not open, copy or rework them. `<name>_psx` is the same character in the PS1 style (below): its concept, shapes, proportions and weights work in every pose, so keep the design and rebuild it with rich shapes and paint, not just texture on the low-poly mesh.
- **4,000 to 6,500 triangles.** One 1024px atlas (`Model(name)`, never `ps1=True`), .glb about 1 to 1.3 MB.
- Faces **-Y**, its **left on +X**, up +Z, metres, **T-pose**. Author the left side; `mirror=True` makes the right one.
- Joints: pelvis z 1.02, chest 1.52, head joint 1.73, shoulders x 0.20, elbows 0.50, wrists 0.78, hips x 0.10, knees z 0.54, ankles 0.06, toes 0.14 ahead. The arms lie along z 1.52. Bones: `hips spine head` and `upperArm forearm hand thigh shin foot` with `_L`/`_R`.
- **Hits are judged on the Skeleton**: the head stays round (0, 0, 1.73) and the limbs and trunk round their bones. A head may be bigger; hats, horns, ears, tails and capes may stick out; nothing that looks like a head, arm or leg may be anywhere else.
- **Team colour**: pieces with `team=True` are multiplied by it in the game. Paint them only in greys around `TEAM`, `TEAM_DARK`, `TEAM_LIGHT`, on average light. It must be a **large** area that reads from the front **and** from behind, and look right in any colour, red and blue above all (the Wizard's hat stayed grey because red hat + white beard = Santa).
- **Hands** close round a grip along Y through `GRIP` (x 0.81, z 1.52): use `M.hands(paint, size=...)`, which swells them round that grip.
- **At most 1.84 m tall in the T-pose, everything included** (hats, horns, ears, hair, collars, flames; the user's rule: the old Templar's height), and close to it (1.79 to 1.84), so everyone stands equally tall before the game's own Sizes and the player's crosshair stays clear. The crown of a bare head is about 1.80, so make headgear big by going **wide, back and down**, never up. The preview reports it.

## The toolkit (`from painted_body import *`; read its docstrings)

```python
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *
import body_common as bc
M = Model('goblin')
M.add('belt', fn, us, vs, (w, h), paint, weights, closed=True, mirror=False, team=False, axis=None, ao=1.0, bump=1.0)
...
result = M.finish()
```

A piece is a surface `fn(u, v, fine) -> points` over the unit square: sampled at `us` x `vs` (a count of segments, or a list of values, crowded where the shape bends) for the mesh, and at every texel with `fine=True` for the texture. So put big shapes in always, and creases, strands and wrinkles only `if fine`: they are baked as light and shadow for nothing. Triangles are about 2 x us x vs, twice that mirrored. `(w, h)` is its share of the atlas in texels; everything is scaled to fit together (`atlas_scale` in the report: under about 0.8, ask for less where nobody looks). Give the face and the big front and back shapes the most.

- `paint(u, v, P, N)` returns a `Paint` (or its `.c`): `Paint(u.shape, 0xrrggbb)`, then `.put(mask, colour, alpha)` and `.mul(factor)`. Masks from `u`, `v`, the point `P` or the normal `N`.
- Surfaces: `tube(path, radii, ref)` (limbs, locks, horns, tails, straps, fingers), `slab` (buckles, pouches, plates), `patch(rows of control points)` (mantles, collars, pauldrons, flaps, wings), `ring` + `profile` (robes, trunks, hats, helmets: see the Wizard's robe and hat), `skull(rows, relief)` + `face_angle` (heads), `displaced(fn, d)` (relief along the normal of any of them).
- Maths: `sm` (smoothstep), `gauss`, `noise(P, lumps per metre)`, `fbm`, `noise2`.
- Materials: `cloth`, `leather`, `metal` (painted sheen: everything is drawn matte), `skin`, `fur`, `hair`, `strands`, `scales`, `dirt`; trims `runes`, `vine`, `knot`, `stitches`; `paint_eyes`.
- Ready pieces: `M.hands`, `M.feet` (width, length, curled toes), `M.lock` (a lock of hair).
- Weights: `robe_weights` (long coats, skirts), `bc.trunk_weights`, `bc.drape_weights`, `mantle_weights`, `arm_weights` (sleeves, bare arms), `wrist_weights`, `bc.leg_weights`, `bc.foot_weights`, `falling(lo, hi)` (hair and beards from head to chest), `bc.rigid('head')`, `bc.blend(a, b, t)`.

If the toolkit lacks something, write it in your own script and say so in your report.

## Judging it

`python art/preview_body.py <name> --fast` (seconds) builds it and draws one contact sheet, in poses taken from the real game: Read the PNG it prints. Without `--fast` it bakes the ambient occlusion (about 30 s): do that before you decide on colours, and at the end. `--size 0.7` draws it at a Troop's Size, `--weapon "Halberd"` in that Weapon's stance, `--zoom` gives four big pictures, `--view "windup Left,30,1.2,1.4"` one big picture of a pose from an angle (height shown, height looked at). `--lineup wizard <others> <name>:0.7 --scratch` puts it beside the others, in colour and in black.

Work big to small: first the silhouette (black pictures only, plain colours), then the main shapes in every pose, then the face, then paint. Look hard at each sheet and list what is wrong before you fix it. Done when:

- in solid black it is this character and no other, and the signature features read;
- the face is alive in the close-up, and not blackened by a hat's or hood's shadow (`ao=0.3` on the head);
- nothing pokes through, tears or balloons in any pose, crouch and across included, seen from the front and from behind;
- the Team colour is plain to see from the front and behind, in red and in blue, and the crosshair is clear;
- beside the Wizard it looks made by the same hand: as rich, as worn, as solid.

## Gotchas

- **Cloth over cloth**: give both layers the **same weights** and at least 0.012 of gap (more over the thighs), or the under one pokes through in a stride. Same for a sleeve under a mantle or pauldron when the arm drops. Where the under layer cannot be seen, leave it out.
- **Legs under a skirt or coat** push through when the thigh lifts: end the leg tube just above the hem (the Wizard has no thighs at all), or give the cloth about 0.85 thigh weight there. A closed robe must not be cut between the legs.
- **Shoulders**: the arm hangs down most of the time, so a T-pose sleeve or pauldron turns 70° or more. Weight a pauldron mostly to the upper arm (0.8 to 0.9) and start it inside the neck line; keep the chest piece wide enough under it that no gap opens.
- Every point of a **straight-out-in-T-pose** arm hangs from the shoulder in play: long cuffs, tassels and fur on the forearm fall "down" in the T-pose (-Z), and end up pointing at the ground or back at the body.
- Anything hanging in front of the hips swings with a thigh: weight tassets, tabards and pouches to `bc.drape_weights` like the coat they lie on, not to `hips` alone.
- **Big heads**: raise the chin rather than lower it (the chin of a 0.16 radius head already meets the collar), keep the neck inside, and keep a head's own beard, ears and hat on `head`; what lies on the chest too uses `falling`.
- **Open sheets** (`closed=False`: cloaks, collars, flaps) need `axis=lambda P: np.array([x, y, z])`, a point on their inner side, or they are lit inside out. They are drawn from both sides with the same paint.
- A piece that ends in an open ring shows the hole: sink it into its neighbour, or taper the last ring to nothing.
- The pose sheets twist the trunk up to 60° against the hips (the Skeleton's hips do not turn): blend `hips` to `spine` over z 1.00 to 1.25, not at one ring.
- `fine` detail must not move the outline, only the shading: keep it under about 0.01.
- Paint by `P` for things that must line up across pieces, by `u, v` for things that must follow one. Mirrored pieces share their paint, so nothing written or one-sided on them.
- Thin tips (hair, horns, spikes, rags) end in a point: a last radius of 0.001.
- **Women** must read clearly as women: a narrow jaw and small chin, full lips, large eyes with dark lashes, thin arched brows, a slim neck, a waist. Soft relief on the brow and nose; the first Vampiress's strong brow and jaw looked male.
- Do not leave a big plain area of Team colour: folds, a band of trim, wear and dirt at the hem.

## Wiring it in (the main session, not a subagent)

1. `python art/build_<name>.py --save`; check the triangle count and that the .glb holds one `*_Skirt` material (`preview_body.py <name> --shipped`).
2. `src/render/bodyModel.ts`: `BODY_MODELS`, the label, and no `MODEL_FILES` entry of its own. Its Voice and Footsteps in `data/audio.json` (`voices.bodies`, `steps.footing.bodies`). The Body entry in `CONTEXT.md`.
3. Dev server (`npm run dev`), open `/sword/#/thumbs/bodies/<name>`: it draws the menu picture into `public/thumbs/bodies/`. Tall or wide ones need a framing in `BODY_SHOTS` (`src/thumbs/index.ts`).
4. `npx tsc --noEmit`, `npx vitest run src/render src/audio`, then a look at it in a Match: `/sword/?body=<name>`.

`tools/body-poses/gen.mjs` remakes the preview's poses (`art/poses.json`) if the motions change.

## The PS1 versions (`<name>_psx`)

Each character also exists in a plain PlayStation 1 style: about 1,200 triangles, a 256px atlas (`Model(name, ps1=True)`), nearly flat colours, `M.mitts` for hands, no materials, trims or painted eyes. They are only there to be picked. The guide to that style is this page as it was in commit 007c964 (`git show 007c964:.claude/skills/body-model-painted/SKILL.md`).
