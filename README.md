# sword
Sword dueling game

## Controls

### Keyboard and mouse

| Input | Does |
|---|---|
| Mouse | Aim the camera; the last way you moved picks the Direction (up = Overhead, down = Thrust) |
| Hold left mouse | Wind up an Attack; let go to swing |
| Mouse wheel up / down | Quick Overhead / Thrust Attack, queued to follow your current swing |
| Right mouse | Block in the Direction you last moved |
| W A S D | Walk |
| Space | Jump |
| C (hold) | Crouch |
| F | Kick |
| E (hold) | Throw a dagger: hold to draw it back, let go to throw |
| Left Shift | Sheathe your Weapon to run, or Draw it again |
| Q | The Special of your Weapon (hold it to coil the Quarterstaff's Whirlwind) |
| X | Feint, during a Wind-up, into the Direction you last moved (or the opposite one, if that is the one you swing in) |
| Esc | Menu (frees the mouse) |

While Sheathed, Attack throws a Punch: a Left with the left fist, a Right with the right, an Overhead or a Thrust with the other one
from the last. Nothing Blocks a Punch, but it never interrupts who it hits. Block Draws the Weapon first.

### Touch

- Drag the left thumb to walk; drag anywhere else to turn the camera.
- Attack and Block pads: swipe left, right, up (Overhead) or down (Thrust) to wind up in that Direction, and lift to
  swing. A tap repeats the last Direction; swipe a new way while holding to Feint.
- Jump, Throw and Sheathe pads: tap. The Sheathe pad reads Draw while you are Sheathed; tap it again to Draw.
- ☰ opens the menu.

### Gamepad (DualShock / Xbox, Standard mapping)

| Input | Does |
|---|---|
| Left stick | Walk |
| Right stick | Look; a hard flick aims Attack/Block Direction (and Feints a held Attack) |
| R2 | Attack (hold = Wind-up, release = swing) |
| L2 | Block |
| ✕ / A | Jump |
| □ / X | Kick |
| ○ / B | Throw (hold) |
| △ / Y | Sheathe / Draw |
| L1 / LB | Feint |
| R1 / RB | Special: the Whirlwind (hold to coil), with the Arming Sword the Primed Blade (press to switch on or off), with the Longsword the Crescent Wave (press to switch on or off: your next left or right swing sends a wave of light flying, high, or low if you crouch), or with the Twin Swords, the Dagger, the Sword and Shield and the Flail an effect that runs for some seconds from the press, or with the Sledge Hammer the Earthshaker (press: a slam that knocks down everyone standing near), with the Rapier the Flèche (press: a dash through everyone in front, which no Block stops), with the Halberd Hook and Fling (press: hook the enemy in front and heave them over your head), or with your Weapon away the Suplex (press: grab, carry, press again to throw), once you have the Rage for it |
| L3 | Crouch |
| D-pad | Aim Direction |
| Options / Start | Pause menu |

Use the keyboard for inventory (`I`) and the Floor map (`M`).

## Tests

| Command | Runs | About |
|---|---|---|
| `npm test` | the fast tier (everything but `*.slow.test.ts`); what CI runs before deploying | ~10 min on 4 cores |
| `npm run test:slow` | whole-Battle, soak and Rollback-budget tests, then the timing budgets on their own; CI runs it nightly (the Nightly slow tests workflow) | ~30 min on CI |
| `npm run test:all` | both | |

A test that plays a whole Battle or a long soak belongs in its own `*.slow.test.ts` file, one scenario per file, so the workers can run the files side by side (Vitest parallelises per file, not per test). Shared set-up goes in a plain module beside it (see `src/net/battleHarness.ts`).
