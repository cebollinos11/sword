---
name: make_model_opus56
description: "Make a new playable character model (a Body) in the game's detailed style, from an idea to a finished model in the game: the concept, building it in headless Blender, review sheets and corrections, wiring it in, the checks. Use when asked to make, add, redo or correct a character model, or several at once."
---

This is the whole job, as the cast of 19 was made. The style, the contract, the toolkit and the modelling gotchas are in the `body-model-painted` skill (`.claude/skills/body-model-painted/SKILL.md`): **read it first, it is binding**. This page does not repeat it.

`$SK` below is `.claude/skills/make_model_opus56/scripts`, `$W` a folder of your own outside the repo (the scratchpad), `$PY` the Python that `setup.sh` makes. Run everything from the repo's root.

## 1. Set up (a few minutes, once per machine)

```bash
$SK/setup.sh $W/venv        # Blender as a Python module; prints the $PY to use
$PY $SK/review.py wizard --out $W/wizard   # it works if this draws a sheet; look at it: this is the finish to match
```

No outside model generators, no downloaded models or textures: every Body is a script.

## 2. The concept, before any code

Write it down in a few lines, and show it to the user if they gave you only a name:

- **Who it is** in one phrase with an attitude ("the Winter King", "a walking furnace", "a hanged man's ghost"), not a costume.
- **Two oversized signature features** that no one else has. Look at the cast first: `$PY art/preview_body.py --lineup <all the main names> --per 10 --out $W/cast.png` (colour, and black). If its black shape is near somebody else's, change the concept now: it cannot be painted away later.
- **Where the Team colour goes**: one large garment that shows in front and behind.
- 3 or 4 muted colours, and one small bright accent.
- The Size and Weapon it is drawn with, if it is also a Troop (`data/`): judge it so too.

What the user has turned down, so do not add it: **shields worn on the body, and weapons stuck in or strapped to it** (they removed the Warrior's shoulder shield and the sword in the Snowman's back). The game draws the Weapon.

## 3. Build it, in 3 to 5 rounds

Start from the finished script nearest to yours, and copy its way of working, not its shapes:

| Yours has | Read |
|---|---|
| a woman's face, fur, a braid, plate | `art/build_female.py` |
| a woman's face, a hat, a short cape | `art/build_duelist.py` |
| a gown, scrolls and a pack on the back | `art/build_librarian.py` |
| a mask, antlers, a leaf cloak | `art/build_ranger.py` |
| a beard, a robe, a wide hat | `art/build_wizard.py` |
| full armour, a helmet | `art/build_templar.py` |
| a bare muscled body, tusks, plates, a banner | `art/build_uruk.py` |
| a muzzle, scales, a tail | `art/build_croc.py`, `art/build_snake.py` |
| a furry animal's face, lamellar armour | `art/build_hamster.py` |
| round metal, pipes, rivets, one big arm | `art/build_tinman.py` |
| balls, ice, a knitted scarf | `art/build_snowman.py` |
| no feet, rags, an empty hood, a see-through cage | `art/build_wraith.py` |

Redoing a character that has a `_psx` or detailed version: its sizes and weights already work in every pose, so begin from those numbers.

1. **Silhouette**: plain colours, `$PY art/preview_body.py <name> --fast --out $W/<name>/a.png`. Look only at the black pictures.
2. **Poses**: stride, crouch, arms up, across, from both sides. Suspicious spots: `--view "crouch,200,1.7,0.8"`.
3. **Face**: `--fast --zoom`.
4. **Paint**: without `--fast` (the baked shadows change the colours).
5. `$PY art/build_<name>.py --save`, then the review below.

Read every sheet and write down what is wrong before you change anything.

## 4. Review it

`$PY $SK/review.py <name> --out $W/<name>` draws the saved model as **one sheet**: every pose in red and blue, the black pictures, two close-ups of the face, and yellow from both sides. (`--size 1.1 --weapon Halberd` for a Troop.) It also prints `contract ok`, or what breaks it. Look for these; each one happened:

- **Something reads as an extra limb or head.** The Tin Man's bent, ribbed chimney looked like a third arm. Make it straight, plain and plainly not flesh.
- **A cloak swallows the shape.** The Snowman's hid his balls, and he was a bell in black. Hang it behind, narrower than the body.
- **A black square under the nose or lips**: relief that is too steep bakes to a hole. Gentler relief, small painted nostrils, a lower `bump` on the head.
- **Eyes hidden** by a brim, horn, collar or tusk from one side; a face blackened by its hat.
- **Fur that reads as feathers or stone**: short fine hairs in overlapping tufts, dark roots, pale tips (the pelt in `build_female.py`).
- **Team colour too dark**: paint it between `TEAM` and `TEAM_LIGHT`, or it turns black in a dim dungeon. Yellow shows it first.
- **A mask or beard sunk into the collar**: leave a gap or a shadow.
- **Slits and things poking through** in the crouch from behind. What hangs on the belt takes the skirt's weights.
- **A woman who does not read as one** at first glance.
- **Close to someone else**: put it in a `--lineup` with its nearest neighbours.

Fix and repeat until you would show it to the user without excuses. Note the small flaws you leave, and tell them.

**Taking a piece off again**: remove its paint too (straps, slits, shadows) and what was cut away to make room for it (the Warrior's pelt was short under her shield), and the words in the script's docstring.

## 5. Wire it in

As "Wiring it in" in `body-model-painted`, with these additions:

- A **new** character: add it to `BODY_MODELS` and `LABELS` (`src/render/bodyModel.ts`), before `invisible`; its Voice and Footsteps in `data/audio.json`; its name in `CONTEXT.md`'s Body entry. It needs no `_psx` version, but `bodyModel.test.ts` expects one of every main Body: leave the new name out there, as `invisible` is.
- Main Bodies are worn by AIs at random and **all load in the background**: each adds about 1.2 MB. (19 are 23.7 MB, about 14 s on 20 Mbit/s; the menu does not wait for them.)
- The menu picture: start the dev server (`npx vite --port 5199 --strictPort`), then `node $SK/thumb.cjs <name>`. It draws only that one. Then look at the picture.

## 6. Check it

- `node $SK/match.cjs <name> <other>,<other>,<other> --out $W/match.png`: a Match with you as `<name>` and the AIs as the others. Look at both pictures it writes; it must print `errors 0`. Do it once more with `<name>` among the others.
- `npx tsc --noEmit`, `npx vitest run src/render src/audio`. Before a pull request, the full suite: the fast project, and the slow one in shards with `--shard`, `src/sim/delver/delverGen.slow.test.ts` on its own (it has a speed limit that a busy machine breaks).
- Send the user a picture: the character alone, or a `--lineup` with a few others.
- One commit per character: its script, `.blend`, `.glb`, menu picture and wiring. Stop the dev server you started.

## Making several

Do two or three first, send a line-up and a Match picture, and **wait for the user's OK on the style** before the rest. Then a line-up after each batch.

If the user agrees to subagents: one per character, at most 3 at a time (4 cores). Each gets its concept, the example to read, and these rules:

- Read `body-model-painted` and sections 3 and 4 of this page.
- Write only `art/build_<name>.py` and what it outputs, scratch files in its own `$W/<name>/`; no shared files, no git, no subagents. One preview at a time.
- Finish with `--save` and `review.py`, both looked at, and report in under 100 words: triangles, height, the signature features, the flaws left.

Look at every sheet yourself and send corrections back to the same subagent. Wiring, menu pictures and commits stay with you, one character at a time.
