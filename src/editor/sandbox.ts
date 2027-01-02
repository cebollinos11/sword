/**
 * The Editor's Duel sandbox (/sword/#/editor/sandbox): a scripted two-Fighter
 * Duel run through the real Simulation, with play/pause, step-one-Tick,
 * scrubbing, slow motion and overlays (Hit Zones, Blade Sweep, Action/phase).
 * A dropdown picks the script (`SCRIPTS`): the Exchange (attacks, Blocks, Trade),
 * Movement, the Rear Stab (yellow stabs blue behind it), a Kill (yellow swings at blue until it falls, to see the Death Ragdoll and Dismemberment; Direction
 * and distance in the "Kill" folder), the Spin-up (a flail's whirl in each Direction), the Whirlwind (Q: Right, a low Left, a spinning Jump, a steered Spin), the Recovery Roll (kicked down, rolling right, left, then back), an AI vs AI Match (two AI Controllers, difficulty and Style per Fighter
 * and seed in the "AI vs AI" folder), a Hold (yellow Suplexes blue, or does the hold its Weapon has: Blocked in vain, then carried and thrown), or Player vs AI (you play yellow with the
 * Local Controller and the game's third-person camera; "Player vs AI" folder).
 * Throw (yellow throws its Throwable at blue: standing, walking, Blocking, then aside into the floor) and Throw at a line (yellow
 * throws once at three in a line, for a Fuma cutting through them all).
 * The "Weapons" folder picks each Fighter's Weapon and Throwable for every scripted Duel. In dev (`?dev=1`), the "Generated Arena"
 * folder (the Arena Lab, arenaLab.ts) generates an Arena from a seed and fights every script in it instead of the circle.
 *
 * The run is stepped through a `SandboxSession` (sandboxSession.ts), which
 * keeps every Tick as a snapshot plus the Controllers' memory. Scripts are
 * computed up front so the scrub slider has a fixed range; scrubbing picks a
 * stored Tick, and resuming from there re-simulates (Controllers restored) and
 * checks each Tick against the stored one, shown as "determinism" in State.
 * Player vs AI is live instead: playback extends the frontier, the scrub
 * slider grows with it, and playing on after a scrub back retakes from that
 * Tick (the AI restored; the first different Intent of yours starts a branch).
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Pane } from 'tweakpane';
import {
  arenaOf,
  attack, attackTimings, castTimings,
  createInitialState,
  createMatch,
  duelPlacements,
  fighterPose,
  hitZoneCapsules,
  hold,
  TICK_SECONDS,
  trackLength,
  DEFAULT_GEN_PARAMS,
  wait,
  walk,
  type Direction,
  type BladeTransform,
  type HitCapsule,
  type HitEvent,
  type Intent,
  type MatchState,
  type SimState,
  type Track,
  swingingBlade,
  specialOf,
  throwTimings,
  withThrowable,
  type FighterState,
  type Placement,
} from '../sim';
import { clampSize, DEFAULT_STYLE, MAX_SIZE, MIN_SIZE, RANDOM_PICK, SIZE_STEP, sizedTuning, throwableNames, THROWING_KNIVES, weaponByName, type HitZone, type Size, type TuningData } from '../tuning';
import { HeadLooks } from '../render/headLook';
import { BodySways } from '../render/bodySway';
import { drawnPose, FighterView, teamColour } from '../render/fighterView';
import { DaggerViews } from '../render/daggerView';
import { cameraSight } from '../render/sight';
import { canThrow } from '../sim/actions/throw';
import { defaultBody, isBloodless } from '../render/bodyModel';
import { ImpactEffects } from '../render/impacts';
import { CameraShake } from '../render/cameraShake';
import { FovShift } from '../render/fovShift';
import { Stage } from '../render/stage';
import { WhirlwindEffects } from '../render/whirlwindView';
import { MARK_TICKS } from '../render/castView';
import { EffectViews } from '../render/effectView';
import { BladeSweepTrail } from './trail';
import { createBrowserAudio } from '../audio';
import { createAiController, LocalController, lineupStyle, scriptedController, TEST_OPPONENTS, type Controller } from '../controllers';
import { bindLocalInput } from '../play/input';
import { followHeight, placeThirdPersonCamera } from '../render/thirdPersonCamera';
import {
  createSandboxSession,
  duelSandbox,
  liveScrubMax,
  matchSandbox,
  playerVsAiSession,
  type Sandbox,
  type SandboxSession,
} from './sandboxSession';
import { ActionLabels, describeAction } from './actionLabels';
import { EditorSession } from './session';
import { addTuningPanels } from './tuningPanel';
import { recordingSandbox, recordReplay } from './replay';
import { addReplayPanel } from './replayPanel';
import { describeReport, frameArena, labArena, withArena, type LabArena } from './arenaLab';
import { saveJsonFile } from './save';
import { devMode } from '../devMode';

/** What the sandbox plays: a session to scrub through, the Duel at each Tick, plus the Match around it for an AI vs AI run. */
interface SandboxRun {
  readonly session: SandboxSession<unknown>;
  /** Playback stops at this Tick (the precomputed length, or a live run's cap). */
  readonly ticks: number;
  readonly duel: (tick: number) => SimState;
  readonly match?: (tick: number) => MatchState;
  /** A live run (Player vs AI): driven by this Local Controller as Fighter 0, not precomputed. */
  readonly local?: LocalController;
  /** The Intents fed to the Simulation for every computed Tick (for golden replays). */
  readonly intents: () => Intent[][];
}

/**
 * Step a run up front (until `ticks` or its end) and rewind it to Tick 0.
 * (Player vs AI is live instead: see playerVsAiMatch.)
 */
function precompute<S extends object>(sandbox: Sandbox<S>, initial: S, controllers: readonly Controller[], ticks: number): SandboxRun {
  const recorder = recordingSandbox(sandbox);
  const session = createSandboxSession(recorder, initial, controllers);
  while (!session.over && session.frontier < ticks) session.advance();
  session.seek(0);
  return { session, ticks: session.frontier, duel: (t) => sandbox.duel(session.history[t]!), intents: () => recorder.intentsOf(session.history) };
}

/** Each Fighter's Weapon in every script (the Tweakpane "Weapons" folder edits these; blank = the default Weapon). */
const weaponPicks = { red: '', blue: '' };
const pickedWeapons = (): string[] => [weaponPicks.red, weaponPicks.blue];

/** Each Fighter's Throwable in every scripted Duel (the "Weapons" folder edits these too). */
const throwablePicks = { red: THROWING_KNIVES, blue: THROWING_KNIVES };

/** The most Fighters a script puts in the sandbox (Throw at a line: yellow and three). */
const MAX_FIGHTERS = 4;

/** Give yellow (Fighter 0) its picked Throwable and every other Fighter blue's. */
function withThrowables(s: SimState, tuning: TuningData): SimState {
  return { ...s, fighters: s.fighters.map((f) => withThrowable(f, f.team === 0 ? throwablePicks.red : throwablePicks.blue, tuning)) };
}

/** Each Fighter's build in every script (the "Sizes" folder edits these; 1 is the standard body). */
const sizePicks = { redHeight: 1, redThick: 1, blueHeight: 1, blueThick: 1 };
const pickedSizes = (): Size[] => [clampSize({ height: sizePicks.redHeight, thick: sizePicks.redThick }), clampSize({ height: sizePicks.blueHeight, thick: sizePicks.blueThick })];

/** Two scripted Tracks facing each other `distance` apart (like `runDuel`, but through a session). */
function scripted(tuning: TuningData, distance: number, a: Track, b: Track, ticks: number): SandboxRun {
  const initial = withThrowables(createInitialState(tuning, 1, duelPlacements(distance), pickedWeapons(), undefined, undefined, pickedSizes()), tuning);
  return precompute(duelSandbox(tuning), initial, [scriptedController(a), scriptedController(b)], ticks);
}

/** Settings of the AI vs AI Match (the Tweakpane folder edits these). */
const aiMatch = { red: 'Hard', redStyle: DEFAULT_STYLE, blue: 'Normal', blueStyle: DEFAULT_STYLE, seed: 1, bestOf: 3 };
/** Stop an AI vs AI Match that never ends (e.g. two perfect AIs) after this many Ticks. */
const AI_MATCH_MAX_TICKS = 60 * 60 * 5;

const block = (direction: Direction, ticks: number): Track => hold(ticks, { block: true, direction });

/**
 * The scripted Duel (Ticks with today's Tuning Data). Fighter 0 swings Overheads, Fighter 1:
 *  - Blocks Overhead: Fighter 0's Attack is Blocked and Fighter 0 Staggers (55);
 *  - Blocks Left: the wrong Direction, so the Attack lands and Fighter 1 Staggers (157);
 *  - swings back at the same moment: a Trade, both hit and Stagger (275);
 *  - shows the Right, Thrust and Overhead Block Motions; the Overhead one Blocks again (455);
 *  - is hit during its own Wind-up, which is interrupted; Fighter 0 wins (537).
 */
function scriptedDuel(tuning: TuningData): SandboxRun {
  const swing = attack('Overhead');
  const a: Track = [...wait(20), ...swing, ...wait(101), ...swing, ...wait(117), ...swing, ...wait(179), ...swing, ...wait(81), ...swing];
  const b: Track = [
    ...block('Overhead', 105),
    ...wait(5),
    ...block('Left', 100),
    ...wait(30),
    ...swing,
    ...wait(89),
    ...block('Right', 35),
    ...wait(5),
    ...block('Thrust', 35),
    ...wait(5),
    ...block('Overhead', 80),
    ...wait(20),
    ...attack('Overhead', 40),
  ];
  return scripted(tuning, 1.3, a, b, 660);
}

/**
 * Movement and collision: both Fighters walk in and collide, Fighter 0 shoves Fighter 1 back,
 * backs off, both strafe, Fighter 0 steps into an Overhead (more Blade Speed than standing),
 * then Fighter 1 retreats to the Arena edge and Fighter 0 pins it there.
 */
function movementDuel(tuning: TuningData): SandboxRun {
  const forward = { x: 0, z: 1 };
  const back = { x: 0, z: -1 };
  const right = { x: 1, z: 0 };
  const a: Track = [
    ...walk(90, forward),
    ...walk(40, back),
    ...walk(40, right),
    ...walk(18, forward),
    ...attack('Overhead'),
    ...wait(29),
    ...walk(30, forward),
    ...wait(80),
    ...walk(260, forward),
  ];
  const b: Track = [...walk(50, back), ...wait(80), ...walk(40, right), ...wait(138), ...walk(260, forward)];
  return scripted(tuning, 3, a, b, 600);
}

/** Settings of the Kill script (the "Kill" folder edits these). */
const killPicks = { direction: 'Right' as Direction, distance: 1.1 };

/**
 * A kill, to see how a Death falls (and, for a cutting one, comes apart: Dismemberment): Fighter 0 swings
 * `killPicks.direction` from `killPicks.distance` at Fighter 1, standing still on its last HP, so the first Hit fells it.
 */
function killDuel(tuning: TuningData): SandboxRun {
  const a: Track = [...wait(20), ...attack(killPicks.direction)];
  const initial = withThrowables(createInitialState(tuning, 1, duelPlacements(killPicks.distance), pickedWeapons(), undefined, undefined, pickedSizes()), tuning);
  const lastHp = { ...initial, fighters: initial.fighters.map((f, i) => (i === 1 ? { ...f, hp: 1 } : f)) };
  return precompute(duelSandbox(tuning), lastHp, [scriptedController(a), scriptedController(wait(1))], a.length + 240);
}

/**
 * The Spin-up, to see a flail's whirl, Release, hang and Sheathe (docs/plans/flail.md, Stage 3; pick the Flail for yellow in
 * "Weapons"): yellow, 2.2 m from blue, holds each Direction's Wind-up past full charge (130 Ticks: no charge on its first Ticks,
 * half after 45, full after 90) and lets go. Blue Blocks the Overhead (a Heavy Blow pushes it back out of reach); yellow then
 * spins a Left, Blocks, stands, Sheathes, Draws and spins a Right. (The Kill script shows a flail's Hit.)
 */
function spinUpDuel(tuning: TuningData): SandboxRun {
  const spin = (direction: Direction): Track => hold(130, { attack: true, direction });
  const a: Track = [
    ...wait(30),
    ...spin('Overhead'),
    ...wait(150),
    ...spin('Left'),
    ...wait(120),
    ...block('Left', 60),
    ...wait(60),
    ...hold(1, { sheathe: true }),
    ...wait(120),
    ...hold(1, { sheathe: true }),
    ...wait(90),
    ...spin('Right'),
    ...wait(200),
  ];
  const b: Track = [...wait(100), ...block('Overhead', 120)];
  return scripted(tuning, 2.2, a, b, trackLength(a));
}

/**
 * Punches (ADR 0036; any Weapon): yellow, 0.95 m from blue (who Blocks from Tick 100, in vain), Sheathes, then throws a Left, a Right, and
 * two Overheads (each the other fist from the last), and Draws by pressing Block.
 */
function punchDuel(tuning: TuningData): SandboxRun {
  const punch = (direction: Direction): Track => [...attack(direction), ...wait(60)];
  const a: Track = [...hold(1, { sheathe: true }), ...wait(120), ...punch('Left'), ...punch('Right'), ...punch('Overhead'), ...punch('Overhead'), ...block('Overhead', 90)];
  return scripted(tuning, 0.95, a, [...wait(100), ...block('Overhead', 260)], trackLength(a));
}

/**
 * The Whirlwind, to watch its hold, Spin and Recovery (docs/plans/whirlwind.md, Stages 1-2; any Weapon with it for its Special): yellow, 3.0 m
 * from blue (who stands Idle throughout), holds Q 75 Ticks (armed at 60) and lets go, four times over:
 *  - a Right Whirlwind (Spin 90 Ticks, then 30 Ticks of Recovery);
 *  - a Left one held crouched from the release through the Spin: a low Whirlwind;
 *  - a Right one with a Jump pressed 30 Ticks into the Spin and held 30 Ticks: a spinning Jump;
 *  - a Right one steered 90° to the left of its starting facing during the Spin, to show the steer arc.
 */
function whirlwindDuel(tuning: TuningData): SandboxRun {
  const gust = (direction: Direction): Track => hold(75, { special: true, direction });
  const a: Track = [
    ...wait(30),
    ...gust('Right'),
    ...wait(150),
    ...gust('Left'),
    ...hold(90, { crouch: true }),
    ...wait(150),
    ...gust('Right'),
    ...wait(30),
    ...hold(1, { jump: true, jumpHeld: true }),
    ...hold(29, { jumpHeld: true }),
    ...wait(200),
    ...gust('Right'),
    ...hold(90, { face: Math.PI / 2 }), // +π/2 is 90° to the left of the starting facing (+z)
    ...wait(150),
  ];
  return scripted(tuning, 3, a, wait(1), trackLength(a));
}

/**
 * The Backflip, to see the somersault, its Landing and Recovery: yellow, 2.2 m from blue, Backflips (Jump with back held), stands,
 * Backflips again with attack and block pressed throughout (ignored), walks back in and Backflips a third time.
 */
function backflipDuel(tuning: TuningData): SandboxRun {
  const flip = hold(1, { jump: true, backflip: true, move: { x: 0, z: -1 } });
  const a: Track = [...wait(30), ...flip, ...wait(90), ...flip, ...hold(60, { attack: true, block: true }), ...wait(30), ...hold(90, { move: { x: 0, z: 1 } }), ...flip, ...wait(90)];
  return scripted(tuning, 2.2, a, wait(1), trackLength(a));
}

/** The Cartwheel: yellow, 2.2 m from blue, Cartwheels to its right (Jump with right alone held), stands, back to its left, then left again with attack and block pressed throughout (ignored). */
function cartwheelDuel(tuning: TuningData): SandboxRun {
  // Yellow faces +z, so its right is -x.
  const wheel = (x: number): Track => hold(1, { jump: true, cartwheel: true, move: { x, z: 0 } });
  const a: Track = [...wait(30), ...wheel(-1), ...wait(80), ...wheel(1), ...wait(80), ...wheel(1), ...hold(60, { attack: true, block: true }), ...wait(60)];
  return scripted(tuning, 2.2, a, wait(1), trackLength(a));
}

/**
 * The Rear Stab, to see the blade driven back past the hip: yellow, 1.3 m from blue (nearer with a Weapon that does not reach that far), turns its back on it, then presses attack with back
 * held (stepping back), stabbing blue behind it while still facing away. It stabs again, and blue meets that one with a Thrust Block.
 */
function rearStabDuel(tuning: TuningData): SandboxRun {
  const away = { face: Math.PI };
  // Yellow faces -z once turned, so stepping back toward blue is +z.
  const stab = hold(1, { ...away, attack: true, back: true, move: { x: 0, z: 1 } });
  const a: Track = [...hold(40, away), ...stab, ...hold(80, away), ...stab, ...hold(90, away)];
  const b: Track = [...wait(100), ...block('Thrust', 80), ...wait(40)];
  const reach = weaponByName(tuning, weaponPicks.red).length + (tuning.fighter.rearStab?.reach ?? 0) + tuning.fighter.radius;
  return scripted(tuning, Math.min(1.3, reach - 0.1), a, b, trackLength(a));
}

/**
 * The Recovery Roll: blue walks into yellow's Kick and is knocked down, then holds roll with right (Intent `roll`, `move` to its right) and
 * rolls away as soon as it lies with its push over, rising from the roll. It walks back in, is kicked down again and rolls to its left, then once more and rolls
 * straight back.
 */
function recoveryRollDuel(tuning: TuningData): SandboxRun {
  const kickNow = hold(1, { kick: true });
  const a: Track = [...wait(10), ...kickNow, ...wait(170), ...kickNow, ...wait(170), ...kickNow, ...wait(220)];
  const inward = hold(30, { move: { x: 0, z: -0.3 } });
  // Blue faces -z, so its right is +x and back is +z.
  const roll = (x: number, z = 0): Track => hold(70, { roll: true, move: { x, z } });
  const b: Track = [...inward, ...roll(1), ...wait(40), ...hold(38, { move: { x: -1, z: -0.65 } }), ...inward, ...roll(-1), ...wait(40), ...hold(38, { move: { x: 1, z: -0.65 } }), ...inward, ...roll(0, 1), ...wait(150)];
  return scripted(tuning, 1.1, a, b, trackLength(a));
}

/** The Bind (docs/plans/disarm.md): yellow, its Primed Blade on (pick it a Weapon that has it: the Arming Sword, or one given it in "Tuning Data", Weapons), Blocks blue's Left and wrenches its Weapon away. */
function bindDuel(tuning: TuningData): SandboxRun {
  const initial = createInitialState(tuning, 1, duelPlacements(1.5), pickedWeapons(), undefined, undefined, pickedSizes());
  const own = specialOf(initial.fighters[0]!, tuning);
  const start = { ...initial, fighters: initial.fighters.map((f, i) => (i === 0 && own?.kind === 'primed' ? { ...f, special: { name: own.name } } : f)) };
  return precompute(duelSandbox(tuning), start, [scriptedController([...block('Right', 85), ...wait(1)]), scriptedController([...wait(20), ...attack('Left'), ...wait(1)])], 260);
}

/**
 * A timed effect (docs/plans/specials.md), to see and hear it from its press to its end: yellow, its Weapon's Special an effect (Twin Swords, Dagger, Sword
 * and Shield, Flail, or any given one in "Tuning Data", Weapons), wounded, presses Q, stands, takes two of blue's Attacks standing, then holds a Left on
 * blue, who first Blocks it and then stands still, until the effect is over.
 */
function effectDuel(tuning: TuningData): SandboxRun {
  const initial = createInitialState(tuning, 1, duelPlacements(1.3), pickedWeapons(), undefined, undefined, pickedSizes());
  const start = { ...initial, fighters: initial.fighters.map((f, i) => (i === 0 ? { ...f, hp: f.maxHp * 0.8 } : f)) };
  const a: Track = [...wait(20), ...hold(2, { special: true }), ...wait(198), ...hold(200, { attack: true, direction: 'Left' }), ...wait(140)];
  const b: Track = [...wait(60), ...attack('Left'), ...wait(79), ...attack('Overhead'), ...wait(69), ...block('Right', 70), ...wait(1)];
  return precompute(duelSandbox(tuning), start, [scriptedController(a), scriptedController(b)], trackLength(a));
}

/**
 * A cast (docs/plans/specials.md): yellow, its Weapon's Special a cast (the Sledge Hammer, or any Weapon given one in "Tuning Data", Weapons), presses Q twice
 * among three blues. One before it Blocks, one to its left jumps as the first cast's moment comes, and the last, to its right, stands just beyond an Earthshaker.
 */
function castDuel(tuning: TuningData): SandboxRun {
  const placements: Placement[] = [{ position: { x: 0, z: 0 }, facing: 0 }, ...([[0, 2.6], [-2.4, 1.6], [2.6, 3.9]] as const).map(([x, z]) => ({ position: { x, z }, facing: Math.atan2(-x, -z) }))];
  const [yellow, blue] = pickedWeapons();
  const sizes = pickedSizes();
  const initial = createInitialState(tuning, 1, placements, [yellow!, blue!, blue!, blue!], [0, 1, 1, 1], undefined, [sizes[0], sizes[1], sizes[1], sizes[1]]);
  const own = specialOf(initial.fighters[0]!, tuning);
  const moment = own?.kind === 'cast' ? castTimings(tuning, yellow!, own).releaseEnd : 40;
  const a: Track = [...wait(20), ...hold(2, { special: true }), ...wait(248), ...hold(2, { special: true }), ...wait(200)];
  const jumps: Track = [...wait(20 + moment - 14), ...hold(3, { jump: true })];
  // Up before a slam, to no avail; against cards raised as they leave the hand, as any thrown thing is Blocked.
  const guards: Track = [...wait(20 + moment + (own?.kind === 'cast' && own.shots ? 1 : -6)), ...block('Right', 60), ...wait(1)];
  return precompute(duelSandbox(tuning), initial, [a, guards, jumps, wait(1)].map((t) => scriptedController(t)), trackLength(a));
}

/** The Rapier's thrusts (docs/plans/rapier.md): yellow, best given a Rapier, thrusts high, then low from further off (its lunge), then Blocks blue's Overhead and answers with a Riposte. */
function thrustsDuel(tuning: TuningData): SandboxRun {
  const a: Track = [...wait(20), ...attack('Overhead'), ...wait(99), ...attack('Thrust'), ...wait(119), ...block('Overhead', 60), ...wait(1), ...attack('Overhead', 3), ...wait(80)];
  const b: Track = [...wait(253), ...attack('Overhead')];
  return scripted(tuning, 1.9, a, b, trackLength(a));
}

/**
 * A hold (docs/plans/specials.md): yellow presses Q on the blue before it, who Blocks in vain, and throws it at the one its throw goes toward: before it, or behind.
 * The hold is its Weapon's Special (the Halberd's Hook and Fling, or any Weapon given one in "Tuning Data", Weapons), or else its bare hands' (the Suplex), its Weapon Sheathed. */
function holdDuel(tuning: TuningData): SandboxRun {
  const [yellow, blue] = pickedWeapons();
  const sizes = pickedSizes();
  const armed = specialOf({ weapon: yellow!, sheathed: false }, tuning)?.kind === 'hold';
  const special = specialOf({ weapon: yellow!, sheathed: !armed }, tuning);
  const hold1 = special?.kind === 'hold' ? special : undefined;
  const placements: Placement[] = [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: (hold1?.reach ?? 1.2) * 0.9 }, facing: Math.PI }, { position: { x: 0.2, z: (hold1?.throwForward ?? 5) < 0 ? -4.2 : 5.6 }, facing: Math.PI }];
  const initial = createInitialState(tuning, 1, placements, [yellow!, blue!, blue!], [0, 1, 1], undefined, [sizes[0], sizes[1], sizes[1]]);
  const start = armed ? initial : { ...initial, fighters: initial.fighters.map((f, i) => (i === 0 ? { ...f, sheathed: true } : f)) };
  const a: Track = [...wait(40), ...hold(2, { special: true }), ...wait(500)];
  return precompute(duelSandbox(tuning), start, [scriptedController(a), scriptedController([...wait(20), ...block('Overhead', 60), ...wait(1)]), scriptedController(wait(1))], trackLength(a));
}

/**
 * A wave (docs/plans/specials.md, Stage 6): yellow, its Weapon's Special a wave (the Longsword, or any Weapon given one in "Tuning Data", Weapons), charges a swing and
 * sends it at three blues in a line, then another, crouched. A third it lets go of too soon, and a fourth it sends down aside, into the floor. The middle blue Ducks the high one and Jumps the low one.
 */
function waveDuel(tuning: TuningData): SandboxRun {
  const placements: Placement[] = [{ position: { x: 0, z: 0 }, facing: 0 }, ...([[0.5, 3], [-0.4, 4.6], [0.2, 6.4]] as const).map(([x, z]) => ({ position: { x, z }, facing: Math.PI }))];
  const [yellow, blue] = pickedWeapons();
  const sizes = pickedSizes();
  const initial = createInitialState(tuning, 1, placements, [yellow!, blue!, blue!, blue!], [0, 1, 1, 1], undefined, [sizes[0], sizes[1], sizes[1], sizes[1]]);
  const down = { face: -0.9, pitch: -0.35 };
  const a: Track = [...wait(20), ...hold(80, { special: true }), ...wait(140), ...hold(80, { special: true, crouch: true }), ...hold(40, { crouch: true }), ...wait(120), ...hold(30, { special: true }), ...wait(60), ...hold(80, { special: true, ...down }), ...hold(120, down)];
  const [high, low] = [100, 320];
  const dodges: Track = [...wait(high), ...hold(50, { crouch: true }), ...wait(low + 7 - high - 50), ...hold(1, { jump: true }), ...wait(1)];
  return precompute(duelSandbox(tuning), initial, [a, wait(1), dodges, wait(1)].map((t) => scriptedController(t)), trackLength(a));
}

/** The Bind an early Chamber begins: yellow swings blue's Left back at it on the first Tick of its Release. */
function chamberBindDuel(tuning: TuningData): SandboxRun {
  const press = 20 + attackTimings(tuning, weaponPicks.blue, 'Left').windUpEnd + 1;
  return scripted(tuning, 1.4, [...wait(press), ...attack('Right')], [...wait(20), ...attack('Left')], 260);
}

/** How many Throwables yellow carries in the Throw scripts, whatever its kind's count: enough for every throw. */
const THROW_SCRIPT_COUNT = 9;

/** One Throw: press, let it go at once, then wait out the Motion (and `after` more Ticks), aimed `aim` (a facing and a pitch, turned to first) if given. */
function throwTrack(f: FighterState, tuning: TuningData, after: number, aim?: { face: number; pitch: number }): Track {
  const t = throwTimings(tuning, f);
  const turn: Track = aim ? hold(30, aim) : [];
  return [...turn, ...hold(1, { throw: true, ...aim }), ...hold(t.end + after, aim ?? {})];
}

/** Yellow's first Ticks: a Sheathe, waited out, if its Weapon leaves it no free hand to throw with. */
function readyToThrow(f: FighterState, tuning: TuningData): Track {
  return canThrow({ ...f, daggers: 1 }, tuning) ? wait(20) : [...hold(1, { sheathe: true }), ...wait(110)];
}

/**
 * Throw (docs/plans/throwables.md, Stage 2: pick each Throwable in "Weapons"): yellow, 7 m from blue, throws its Throwable four times:
 * at blue standing; at blue walking across (to its right); at blue Blocking (raised just after it leaves the hand, so a shield
 * stops a Spear or a Fuma, any Block a dagger); and, turned 50° aside, wide into the floor (or a Wall).
 */
function throwDuel(tuning: TuningData): SandboxRun {
  const initial = withThrowables(createInitialState(tuning, 1, duelPlacements(7), pickedWeapons(), undefined, undefined, pickedSizes()), tuning);
  const yellow = { ...initial.fighters[0]!, daggers: THROW_SCRIPT_COUNT };
  const start = { ...initial, fighters: [yellow, ...initial.fighters.slice(1)] };
  const t = throwTimings(tuning, yellow);
  const ready = readyToThrow(yellow, tuning);
  const gap = 200;
  const a: Track = [...ready, ...throwTrack(yellow, tuning, gap), ...throwTrack(yellow, tuning, gap), ...throwTrack(yellow, tuning, gap), ...throwTrack(yellow, tuning, gap, { face: -0.6, pitch: -0.45 })];
  // Each throw takes the press, the Motion and the gap; the third leaves the hand `windUpEnd` (and a Tick) after its press.
  const each = 1 + t.end + gap;
  const walkAt = trackLength(ready) + each - 10;
  const across = t.windUpEnd + 40;
  const blockAt = trackLength(ready) + 2 * each + t.windUpEnd + 3;
  const b: Track = [
    ...wait(walkAt),
    ...hold(across, { move: { x: 1, z: 0 } }),
    ...wait(60),
    ...hold(across, { move: { x: -1, z: 0 } }),
    ...wait(blockAt - walkAt - 2 * across - 60),
    ...block('Overhead', 80),
  ];
  return precompute(duelSandbox(tuning), start, [scriptedController(a), scriptedController(b)], trackLength(a));
}

/** Charged hook: yellow throws a Grappling Hook twice at blue 7 m off, who Blocks it anew each time: let go at once (Blocked), then held until it burns (`tether.chargeSeconds`), which no Block stops. */
function chargedHookDuel(tuning: TuningData): SandboxRun {
  const initial = createInitialState(tuning, 1, duelPlacements(7), pickedWeapons(), undefined, undefined, pickedSizes());
  const yellow = { ...withThrowable(initial.fighters[0]!, 'Grappling Hook', tuning), daggers: 2 };
  const { windUpEnd } = throwTimings(tuning, yellow);
  const ready = readyToThrow(yellow, tuning);
  const held = windUpEnd + 90;
  const gap = 160;
  const a: Track = [...ready, ...hold(1, { throw: true }), ...wait(windUpEnd + gap), ...hold(1, { throw: true, throwHeld: true }), ...hold(held, { throwHeld: true }), ...wait(300)];
  const first = trackLength(ready) + 1 + windUpEnd;
  const b: Track = [...wait(first + 4), ...block('Overhead', 60), ...wait(gap - 60 + 1 + held), ...block('Overhead', 60)];
  return precompute(duelSandbox(tuning), { ...initial, fighters: [yellow, ...initial.fighters.slice(1)] }, [scriptedController(a), scriptedController(b)], trackLength(a));
}

/** Throw at a line: yellow throws once at three blues standing in a line 4, 5.5 and 7 m ahead (a Fuma cuts through all three; anything else stops at the first). */
function throwLineDuel(tuning: TuningData): SandboxRun {
  const placements: Placement[] = [{ position: { x: 0, z: -3.5 }, facing: 0 }, ...[0.5, 2, 3.5].map((z) => ({ position: { x: 0, z }, facing: Math.PI }))];
  const sizes = pickedSizes();
  const weapons = pickedWeapons();
  const initial = withThrowables(createInitialState(tuning, 1, placements, [weapons[0]!, weapons[1]!, weapons[1]!, weapons[1]!], [0, 1, 1, 1], undefined, [sizes[0], sizes[1], sizes[1], sizes[1]]), tuning);
  const yellow = initial.fighters[0]!;
  const a: Track = [...readyToThrow(yellow, tuning), ...throwTrack(yellow, tuning, 240)];
  return precompute(duelSandbox(tuning), initial, [scriptedController(a), ...[1, 2, 3].map(() => scriptedController(wait(1)))], trackLength(a));
}

/**
 * AI vs AI: a best-of-N Match between two AI Controllers. The scrub index is
 * the Match Tick; the Duel shown at each is `match.duel` (each new Duel restarts
 * its own Tick), and events are tagged with the Match Tick. The AI Controllers'
 * memory (their generator lives outside SimState) is saved with every Tick, so
 * resuming after a scrub plays the same Match again.
 */
function aiVsAiMatch(tuning: TuningData): SandboxRun {
  const style = (s: string, fighter: number) => lineupStyle(tuning, s, aiMatch.seed, fighter);
  const controllers = [createAiController(tuning, aiMatch.red, style(aiMatch.redStyle, 0)), createAiController(tuning, aiMatch.blue, style(aiMatch.blueStyle, 1))];
  const start = createMatch(tuning, { bestOf: aiMatch.bestOf, seed: aiMatch.seed, weapons: pickedWeapons(), sizes: pickedSizes(), arena: tuning.arena.editor });
  const run = precompute(matchSandbox(tuning), start, controllers, AI_MATCH_MAX_TICKS);
  return { ...run, match: (t) => run.session.history[t] as MatchState };
}

/** Settings of the Player vs AI Match (the Tweakpane folder edits these). */
const playerMatch = { ai: 'Normal', style: DEFAULT_STYLE, seed: 1, bestOf: 3 };
/** A live run keeps every Tick; stop playback after this many (30 minutes). */
const PLAYER_MATCH_MAX_TICKS = 60 * 60 * 30;
const PLAYER_VS_AI = 'Player vs AI';

/** Settings of the Arena Lab (the "Generated Arena" folder edits these). */
const lab = { kit: 'greybox', seed: 1, ...DEFAULT_GEN_PARAMS, use: true, colliders: true, report: '(press Generate)' };
/** The largest seed Random seed picks. */
const LAB_MAX_SEED = 999_999;

/**
 * Player vs AI: you are yellow (Fighter 0, the Local Controller fed by mouse and
 * keys), the AI (or a test opponent: Dummy, Wall) is blue. Live: nothing is precomputed, playing extends the run.
 */
function playerVsAiMatch(tuning: TuningData, local: LocalController): SandboxRun {
  local.releaseAll();
  local.setYaw(0); // Fighter 0 starts facing +z
  const recorder = recordingSandbox(matchSandbox(tuning));
  const options = { opponent: playerMatch.ai, style: playerMatch.style, bestOf: playerMatch.bestOf, seed: playerMatch.seed, weapons: pickedWeapons(), sizes: pickedSizes() };
  const session = playerVsAiSession(tuning, local, options, recorder);
  return {
    session,
    ticks: PLAYER_MATCH_MAX_TICKS,
    intents: () => recorder.intentsOf(session.history),
    duel: (t) => session.history[t]!.duel,
    match: (t) => session.history[t]!,
    local,
  };
}

const SCRIPTS: Record<string, (tuning: TuningData, local: LocalController) => SandboxRun> = {
  Exchange: scriptedDuel,
  Movement: movementDuel,
  Kill: killDuel,
  'Spin-up': spinUpDuel,
  Punch: punchDuel,
  Whirlwind: whirlwindDuel,
  Bind: bindDuel,
  Effect: effectDuel,
  Cast: castDuel,
  Thrusts: thrustsDuel,
  Hold: holdDuel,
  Wave: waveDuel,
  'Bind (early Chamber)': chamberBindDuel,
  Backflip: backflipDuel,
  'Rear Stab': rearStabDuel,
  Cartwheel: cartwheelDuel,
  'Recovery Roll': recoveryRollDuel,
  Throw: throwDuel,
  'Throw at a line': throwLineDuel,
  'Charged hook': chargedHookDuel,
  'AI vs AI Match': aiVsAiMatch,
  [PLAYER_VS_AI]: playerVsAiMatch,
};
type ScriptName = keyof typeof SCRIPTS;

function describeMatch(m: MatchState, live: boolean): string {
  const score = `score ${m.score.join('–')}`;
  const red = live ? 'you (yellow)' : 'yellow';
  if (m.status.status === 'Over') return `Match over: ${m.status.winner === 0 ? red : 'blue'} wins · ${score}`;
  return `Duel ${m.duelNumber} of best of ${m.config.bestOf} · ${score}`;
}

const TRAIL_TICKS = 45;
const ZONE_COLOURS: Record<HitZone, number> = { head: 0xffd60a, torso: 0x30d158, limbs: 0x64d2ff, legs: 0xbf5af2 };

/** Is the Blade Sweep from Tick t-1 to Tick t live? (Release, entering or leaving it.) */
function sweepLive(run: SandboxRun, fighter: number, t: number): boolean {
  const prev = t > 0 ? run.duel(t - 1).fighters[fighter]?.action : undefined;
  const curr = run.duel(t).fighters[fighter]?.action;
  if (!prev || curr?.kind !== 'Attack') return false;
  return curr.phase === 'Release' || (prev.kind === 'Attack' && prev.phase === 'Release');
}

/** Translucent capsules for the Hit Zones of one Fighter. */
class HitZoneOverlay {
  readonly root = new THREE.Group();
  private readonly meshes: THREE.Mesh[] = [];
  private readonly cylinder = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true);
  private readonly sphere = new THREE.SphereGeometry(1, 12, 8);
  private readonly materials = Object.fromEntries(
    (Object.keys(ZONE_COLOURS) as HitZone[]).map((z) => [
      z,
      new THREE.MeshBasicMaterial({ color: ZONE_COLOURS[z], transparent: true, opacity: 0.22, depthWrite: false }),
    ]),
  ) as Record<HitZone, THREE.MeshBasicMaterial>;

  update(capsules: readonly HitCapsule[]): void {
    let n = 0;
    const next = (geom: THREE.BufferGeometry, zone: HitZone) => {
      let m = this.meshes[n];
      if (!m) {
        m = new THREE.Mesh(geom, this.materials[zone]);
        this.meshes[n] = m;
        this.root.add(m);
      }
      m.geometry = geom;
      m.material = this.materials[zone];
      m.visible = true;
      n++;
      return m;
    };
    const up = new THREE.Vector3(0, 1, 0);
    for (const c of capsules) {
      const a = new THREE.Vector3(c.a.x, c.a.y, c.a.z);
      const b = new THREE.Vector3(c.b.x, c.b.y, c.b.z);
      const len = a.distanceTo(b);
      for (const p of len > 1e-6 ? [a, b] : [a]) {
        const s = next(this.sphere, c.zone);
        s.position.copy(p);
        s.scale.setScalar(c.radius);
        s.quaternion.identity();
      }
      if (len > 1e-6) {
        const cyl = next(this.cylinder, c.zone);
        cyl.position.copy(a).add(b).multiplyScalar(0.5);
        cyl.scale.set(c.radius, len, c.radius);
        cyl.quaternion.setFromUnitVectors(up, b.clone().sub(a).divideScalar(len));
      }
    }
    for (let i = n; i < this.meshes.length; i++) this.meshes[i]!.visible = false;
  }
}

export function startSandbox(container: HTMLElement, loaded: TuningData): void {
  /** Live Tuning Data: the tuning panels edit it through the session, and every edit re-runs the script. */
  const session = new EditorSession(loaded);
  let tuning = session.tuning;
  weaponPicks.red ||= session.weaponNames()[0]!;
  weaponPicks.blue ||= session.weaponNames()[0]!;
  const stage = new Stage(container, tuning);
  stage.camera.position.set(3.6, 2.2, 0);
  const controls = new OrbitControls(stage.camera, stage.canvas);
  controls.target.set(0, 1.1, 0);
  controls.update();

  /** The Arena Lab's Generated Arena, if one has been generated. */
  let generated: LabArena | null = null;
  /** The generated Arena's Tuning Data copy, made again once the live Tuning Data is edited (it is cached: the navmesh is built per copy). */
  let labTuning: { base: TuningData; tuning: TuningData } | null = null;
  const fightingGenerated = () => lab.use && generated !== null;
  /** Point `tuning` (and the Stage) at the generated Arena when it is in use, otherwise at the live Tuning Data's own. */
  const applyArena = () => {
    if (fightingGenerated()) {
      if (labTuning?.base !== session.tuning) labTuning = { base: session.tuning, tuning: withArena(session.tuning, generated!.arena) };
      tuning = labTuning.tuning;
    } else tuning = session.tuning;
    // The Layout too, so the Stage draws the Arena from its Kit's model.
    stage.setArena(tuning.arena.editor, tuning, fightingGenerated() ? generated!.layout : undefined);
  };
  /** The orbit camera over the generated Arena's whole footprint, or close in on the circle's middle. */
  const frameOrbit = () => {
    if (fightingGenerated()) {
      const { target, position } = frameArena(generated!.arena, stage.camera.fov);
      stage.camera.position.set(position.x, position.y, position.z);
      controls.target.set(target.x, target.y, target.z);
    } else {
      stage.camera.position.set(3.6, 2.2, 0);
      controls.target.set(0, 1.1, 0);
    }
  };

  /** Player vs AI: the human's Controller, fed by mouse/keys on the canvas only while a live run is shown. */
  const local = new LocalController();
  local.watchSight(cameraSight(stage.camera));
  local.watchWeapons((weapon) => tuning.weapons[weapon]?.attacks);
  const input = bindLocalInput(local, stage.canvas);

  const script: { name: ScriptName } = { name: 'Exchange' };
  let run: SandboxRun = SCRIPTS[script.name]!(tuning, local);
  const lastTick = () => run.ticks;
  /** The scrub slider's upper end: the whole run, or for a live run the frontier rounded up (the slider grows as you play). */
  const scrubMax = () => (run.local ? liveScrubMax(run.session.frontier) : run.ticks);
  /** Live run: point the aim (camera) along the local Fighter's facing at Tick t, e.g. after a scrub or at a Duel start. */
  const aimAt = (t: number) => {
    const f = run.duel(t).fighters[0];
    if (run.local && f) run.local.setYaw(f.facing);
  };

  const slots = Array.from({ length: MAX_FIGHTERS }, (_, i) => i);
  const views = slots.map((i) => new FighterView(i === 0 ? teamColour(0, 0) : teamColour(1, i - 1), tuning));
  const heads = new HeadLooks();
  const sways = new BodySways();
  const trails = slots.map(() => new BladeSweepTrail());
  const whirls = new WhirlwindEffects(stage.scene);
  const effects = new EffectViews(stage.scene);
  const daggers = new DaggerViews(stage.scene);
  const zones = slots.map(() => new HitZoneOverlay());
  const hitMarker = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff2d55 }));
  stage.scene.add(...views.map((v) => v.root), ...trails.map((t) => t.root), ...zones.map((z) => z.root), hitMarker);
  const labels = new ActionLabels(stage.camera, stage.canvas, MAX_FIGHTERS);

  const ui = {
    playing: true,
    speed: 0.5,
    tick: 0,
    hitZones: true,
    bladeSweep: true,
    actionPhase: true,
    fighter0: '',
    fighter1: '',
    match: '',
    determinism: '',
    events: '',
  };
  const pane = new Pane({ title: 'Duel sandbox' });
  const paneBox = pane.element.parentElement!;
  paneBox.style.width = '360px';
  paneBox.style.maxHeight = 'calc(100vh - 16px)';
  paneBox.style.overflowY = 'auto';
  pane.addButton({ title: '← Motion Editor' }).on('click', () => (location.hash = '#/editor'));
  /** Move the session's cursor to the Tick shown in the UI (after a scrub). */
  const syncCursor = () => {
    const t = Math.max(0, Math.min(ui.tick, run.session.frontier));
    if (t !== run.session.cursor) {
      run.session.seek(t);
      aimAt(t);
    }
    ui.tick = t;
  };
  /**
   * Play one Tick from the cursor: re-simulated through the session (Controllers restored after a scrub).
   * In a live run the Local Controller is sampled here, so playing on from a scrubbed-back Tick retakes it.
   */
  const advance = (): boolean => {
    syncCursor();
    if (run.session.over || run.session.cursor >= lastTick()) return false;
    run.session.advance();
    ui.tick = run.session.cursor;
    if (run.match?.(ui.tick).events.some((e) => e.type === 'DuelStart')) aimAt(ui.tick);
    hear(ui.tick);
    return true;
  };
  pane.addBinding(ui, 'playing');
  // Sounds and impact effects play for Ticks reached by playing or stepping; scrubbing and restarting are silent.
  const audio = createBrowserAudio();
  const impacts = new ImpactEffects(stage.scene, tuning);
  impacts.effects = effects;
  daggers.fireworks = impacts.fireworks;
  impacts.sways = sways;
  // Every Fighter here wears the default Body.
  impacts.bloodless = () => isBloodless(defaultBody());
  // Only a live run's third-person camera shakes, on your Fighter (yellow); the orbit camera stays still.
  const shake = new CameraShake();
  // ...and only its view narrows and widens.
  const fovShift = new FovShift();
  let heard = ui.tick;
  const hear = (t: number) => {
    audio.onTick(t, run.duel(t).events, run.duel(t), tuning);
    impacts.onTick(t, run.duel(t), tuning);
    shake.onTick(t, run.duel(t).events, 0, run.duel(t).fighters[0]?.position, run.duel(t).fighters, session.tuning);
    heard = t;
  };
  pane.addBinding(audio, 'muted', { label: 'mute sound' });
  pane.addBinding(ui, 'speed', { min: 0.05, max: 2, step: 0.05, label: 'speed (slow-mo)' });
  /** The scrub slider's range is fixed at creation, so it is rebuilt in place when the script length changes. */
  let scrubBuiltMax = scrubMax();
  const addScrub = (index?: number) => {
    scrubBuiltMax = scrubMax();
    const b = pane.addBinding(ui, 'tick', { min: 0, max: scrubBuiltMax, step: 1, label: 'Tick (scrub)', index });
    b.on('change', () => {
      accumulator = 0;
      syncCursor();
    });
    return b;
  };
  let scrub = addScrub();
  pane.addButton({ title: 'Step one Tick' }).on('click', () => {
    ui.playing = false;
    advance();
    accumulator = 0;
    pane.refresh();
  });
  pane.addButton({ title: 'Step back one Tick' }).on('click', () => {
    ui.playing = false;
    syncCursor();
    run.session.stepBack();
    ui.tick = run.session.cursor;
    aimAt(ui.tick);
    accumulator = 0;
    pane.refresh();
  });
  pane.addButton({ title: 'Restart' }).on('click', () => {
    ui.tick = 0;
    syncCursor();
    accumulator = 0;
    pane.refresh();
  });
  let switchingScript = false;
  const rebuildScrub = () => {
    const index = pane.children.indexOf(scrub);
    scrub.dispose();
    scrub = addScrub(index);
  };
  const rerun = () => {
    const wasLive = !!run.local;
    applyArena();
    run = SCRIPTS[script.name]!(tuning, local);
    ui.tick = 0;
    accumulator = 0;
    rebuildScrub();
    if (!!run.local !== wasLive) {
      // Playing yourself defaults to real time; watching defaults to slow motion and the orbit camera.
      ui.speed = run.local ? 1 : 0.5;
      if (!run.local) {
        if (document.pointerLockElement) document.exitPointerLock();
        frameOrbit();
      }
    }
  };
  pane
    .addBinding(script, 'name', { label: 'script', options: Object.fromEntries(Object.keys(SCRIPTS).map((k) => [k, k])) })
    .on('change', () => {
      if (!switchingScript) rerun();
    });
  pane.addButton({ title: 'Re-run script (live Tuning Data)' }).on('click', rerun);
  const weapons = pane.addFolder({ title: 'Weapons', expanded: true });
  const weaponOptions = Object.fromEntries(session.weaponNames().map((n) => [n, n]));
  weapons.addBinding(weaponPicks, 'red', { label: 'yellow', options: weaponOptions }).on('change', rerun);
  weapons.addBinding(weaponPicks, 'blue', { label: 'blue', options: weaponOptions }).on('change', rerun);
  const throwableOptions = Object.fromEntries(throwableNames(tuning).map((n) => [n, n]));
  weapons.addBinding(throwablePicks, 'red', { label: 'yellow throws', options: throwableOptions }).on('change', rerun);
  weapons.addBinding(throwablePicks, 'blue', { label: 'blue throws', options: throwableOptions }).on('change', rerun);
  const sizes = pane.addFolder({ title: 'Sizes', expanded: false });
  const range = { min: MIN_SIZE, max: MAX_SIZE, step: SIZE_STEP };
  for (const key of ['redHeight', 'redThick', 'blueHeight', 'blueThick'] as const) sizes.addBinding(sizePicks, key, { ...range, label: key.replace(/([A-Z])/g, ' $1').toLowerCase() }).on('change', rerun);
  const kill = pane.addFolder({ title: 'Kill', expanded: false });
  const rerunKill = () => switchTo('Kill');
  kill.addBinding(killPicks, 'direction', { options: { Overhead: 'Overhead', Left: 'Left', Right: 'Right', Thrust: 'Thrust' } }).on('change', rerunKill);
  kill.addBinding(killPicks, 'distance', { min: 0.6, max: 2.4, step: 0.05 }).on('change', rerunKill);
  const ai = pane.addFolder({ title: 'AI vs AI', expanded: true });
  const difficulties = Object.fromEntries(Object.keys(tuning.ai.difficulties).map((k) => [k, k]));
  /** Changing an AI setting switches to (and re-runs) the AI vs AI Match. */
  const switchTo = (name: ScriptName) => {
    script.name = name;
    switchingScript = true; // refresh() may fire the script binding's 'change'; re-run once, below
    pane.refresh();
    switchingScript = false;
    rerun();
  };
  const rerunAi = () => switchTo('AI vs AI Match');
  /** Every Style, and Random (picked from the seed). */
  const styles = { ...Object.fromEntries(Object.keys(tuning.ai.styles).map((k) => [k, k])), Random: RANDOM_PICK };
  ai.addBinding(aiMatch, 'red', { label: 'yellow AI', options: difficulties }).on('change', rerunAi);
  ai.addBinding(aiMatch, 'redStyle', { label: 'yellow Style', options: styles }).on('change', rerunAi);
  ai.addBinding(aiMatch, 'blue', { label: 'blue AI', options: difficulties }).on('change', rerunAi);
  ai.addBinding(aiMatch, 'blueStyle', { label: 'blue Style', options: styles }).on('change', rerunAi);
  ai.addBinding(aiMatch, 'seed', { min: 1, max: 9999, step: 1 }).on('change', rerunAi);
  ai.addBinding(aiMatch, 'bestOf', { label: 'best of', options: { 1: 1, 3: 3, 5: 5 } }).on('change', rerunAi);
  /** Changing a Player vs AI setting starts a new Player vs AI Match. */
  const vs = pane.addFolder({ title: 'Player vs AI', expanded: false });
  const rerunPlayer = () => switchTo(PLAYER_VS_AI);
  const opponents = { ...difficulties, ...Object.fromEntries(TEST_OPPONENTS.map((k) => [`${k} (test)`, k])) };
  vs.addBinding(playerMatch, 'ai', { label: 'AI', options: opponents }).on('change', rerunPlayer);
  vs.addBinding(playerMatch, 'style', { label: 'Style', options: styles }).on('change', rerunPlayer);
  vs.addBinding(playerMatch, 'seed', { min: 1, max: 9999, step: 1 }).on('change', rerunPlayer);
  vs.addBinding(playerMatch, 'bestOf', { label: 'best of', options: { 1: 1, 3: 3, 5: 5 } }).on('change', rerunPlayer);
  vs.addButton({ title: 'Play (new Match)' }).on('click', () => {
    rerunPlayer();
    ui.playing = true;
  });
  const help = {
    text: 'You are yellow. Click the view to lock the mouse, Esc frees it.\nLeft/right mouse: attack/block. Mouse: aim + Direction.\nWASD walk · X Feint · E throw a dagger · Space pause/play (try the Runner (test) opponent).',
  };
  vs.addBinding(help, 'text', { readonly: true, label: 'controls', multiline: true, rows: 3 });

  /** The Arena Lab: generate an Arena from a seed, look it over with its jump Links, and fight or watch Hard AIs on it. */
  function addArenaLab(): void {
    const folder = pane.addFolder({ title: 'Generated Arena', expanded: true });
    const generate = () => {
      const { seed, cols, rows, levels, voidDensity, coverDensity, minOpenFloor } = lab;
      generated = labArena(seed, { cols, rows, levels, voidDensity, coverDensity, minOpenFloor }, session.tuning, lab.kit);
      labTuning = { base: session.tuning, tuning: generated.tuning };
      lab.report = describeReport(generated);
      lab.use = true;
      lab.colliders = true;
      stage.setColliders(true);
      rerun();
      if (!run.local) frameOrbit();
      pane.refresh();
    };
    folder.addBinding(lab, 'kit', { label: 'Kit', options: Object.fromEntries(Object.keys(session.tuning.kits).map((k) => [k, k])) }).on('change', generate);
    folder.addBinding(lab, 'seed', { min: 1, max: LAB_MAX_SEED, step: 1 });
    folder.addBinding(lab, 'cols', { min: 3, max: 12, step: 1 });
    folder.addBinding(lab, 'rows', { min: 3, max: 12, step: 1 });
    folder.addBinding(lab, 'levels', { min: 1, max: 3, step: 1 });
    folder.addBinding(lab, 'voidDensity', { label: 'void density', min: 0, max: 0.5, step: 0.01 });
    folder.addBinding(lab, 'coverDensity', { label: 'cover density', min: 0, max: 0.5, step: 0.01 });
    folder.addBinding(lab, 'minOpenFloor', { label: 'min open floor', min: 0, max: 1, step: 0.05 });
    folder.addButton({ title: 'Generate' }).on('click', generate);
    folder.addButton({ title: 'Reroll (seed + 1)' }).on('click', () => {
      lab.seed = Math.min(LAB_MAX_SEED, lab.seed + 1);
      generate();
    });
    folder.addButton({ title: 'Random seed' }).on('click', () => {
      // The one place outside the Simulation Math.random is allowed: picking a seed. The Arena still comes from the seed alone.
      lab.seed = 1 + Math.floor(Math.random() * LAB_MAX_SEED);
      generate();
    });
    folder.addBinding(lab, 'use', { label: 'use generated Arena' }).on('change', () => {
      rerun();
      if (!run.local) frameOrbit();
    });
    folder.addBinding(lab, 'colliders', { label: 'colliders + jump Links' }).on('change', () => stage.setColliders(lab.colliders));
    folder.addBinding(lab, 'report', { readonly: true, label: 'report', multiline: true, rows: 6 });
    /** Fight on the generated Arena (generating it first if there is none yet). */
    const onGenerated = (start: () => void) => {
      if (!generated) generate();
      lab.use = true;
      start();
      ui.playing = true;
      pane.refresh();
    };
    folder.addButton({ title: 'Play vs Hard' }).on('click', () =>
      onGenerated(() => {
        playerMatch.ai = 'Hard';
        switchTo(PLAYER_VS_AI);
      }),
    );
    folder.addButton({ title: 'Watch Hard vs Hard' }).on('click', () =>
      onGenerated(() => {
        aiMatch.red = aiMatch.blue = 'Hard';
        switchTo('AI vs AI Match');
        frameOrbit();
      }),
    );
    folder.addButton({ title: 'Save Arena JSON' }).on('click', () => {
      if (!generated) return;
      const { arena } = generated;
      // Named after the seed it was generated from (gen:greybox:<seed>), which the seed box may have moved on from.
      const file = `gen-${arena.name.split(':').pop()}.json`;
      void saveJsonFile(file, `${JSON.stringify(arena, null, 2)}
`).then(
        (result) => (lab.report = `${describeReport(generated!)}
saved ${file} (${result})`),
        (e: unknown) => console.error('Saving the Arena failed', e),
      );
    });
  }
  if (import.meta.env.DEV || devMode()) addArenaLab();
  // Re-running applies the generated Arena (if in use) to the edited Tuning Data, so an edit keeps you where you are.
  addTuningPanels(pane, session, () => {
    const tick = ui.tick;
    rerun();
    ui.tick = Math.min(tick, lastTick());
    syncCursor();
  });
  addReplayPanel(pane, {
    record: () => recordReplay(tuning, run.session.history as readonly (SimState | MatchState)[], run.intents()),
    tuning: () => tuning,
  });
  const overlays = pane.addFolder({ title: 'Overlays' });
  overlays.addBinding(ui, 'hitZones', { label: 'Hit Zones' });
  overlays.addBinding(ui, 'bladeSweep', { label: 'Blade Sweep' });
  overlays.addBinding(ui, 'actionPhase', { label: 'Action/phase' });
  const status = pane.addFolder({ title: 'State' });
  status.addBinding(ui, 'fighter0', { readonly: true, label: 'yellow', multiline: true, rows: 2 });
  status.addBinding(ui, 'fighter1', { readonly: true, label: 'blue', multiline: true, rows: 2 });
  status.addBinding(ui, 'match', { readonly: true, label: 'match' });
  status.addBinding(ui, 'determinism', { readonly: true, label: 'determinism' });
  status.addBinding(ui, 'events', { readonly: true, label: 'events', multiline: true, rows: 6 });

  // Space pauses/resumes (with the mouse locked to the view, the pane can't be clicked).
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || e.repeat || (e.target instanceof HTMLElement && e.target.closest('input, textarea, select, button'))) return;
    e.preventDefault();
    ui.playing = !ui.playing;
    accumulator = 0;
  });

  let accumulator = 0;
  let last = performance.now();
  let drawn = last;
  function frame(now: number): void {
    if (ui.playing) accumulator += Math.min((now - last) / 1000, 0.25) * ui.speed;
    audio.setSpeed(ui.speed);
    last = now;
    while (accumulator >= TICK_SECONDS) {
      accumulator -= TICK_SECONDS;
      if (!advance()) {
        ui.playing = false;
        accumulator = 0;
      }
    }
    if (ui.tick !== heard) {
      audio.seek(ui.tick);
      impacts.seek(ui.tick);
      // What an effect leaves for a while (a shock's wave and cracks) is laid again from the Ticks before, so a scrubbed Tick looks as it did played.
      for (let t = Math.max(0, ui.tick - MARK_TICKS + 1); t <= ui.tick; t++) effects.onTick(run.duel(t), tuning);
      shake.seek(ui.tick);
      heard = ui.tick;
    }
    const t = ui.tick;
    const curr = run.duel(t);
    // Interpolate toward the next Tick only when it is already computed and in the same Duel.
    const ahead = t < run.session.frontier ? run.duel(t + 1) : curr;
    let from = curr;
    let to = ahead.tick === curr.tick + 1 ? ahead : curr;
    const alpha = ui.playing ? accumulator / TICK_SECONDS : 0;
    if (run.local && to === curr && ui.playing && t > 0) {
      // Playing live at the frontier: the next Tick does not exist yet, so draw one Tick behind (like the game loop).
      const prev = run.duel(t - 1);
      if (curr.tick === prev.tick + 1) from = prev;
      to = curr;
    }

    // A live run is seen through the game's third-person camera on your Fighter; scripted runs use the orbit camera.
    input.enabled = !!run.local;
    controls.enabled = !run.local;
    const seconds = ui.playing ? ((now - drawn) / 1000) * ui.speed : 0;
    stage.shiftFov(run.local ? fovShift.update(seconds, to.fighters[0], tuning, session.tuning.camera) : fovShift.reset());
    if (run.local) {
      const f = to.fighters[0]!;
      const g = from.fighters[0]!;
      const l = (u: number, v: number) => u + (v - u) * alpha;
      const at = { x: l(g.position.x, f.position.x), y: l(followHeight(from.fighters, 0), followHeight(to.fighters, 0)), z: l(g.position.z, f.position.z) };
      placeThirdPersonCamera(stage.camera, session.tuning.camera, at, run.local.yaw, run.local.pitch, stage.collider);
      shake.apply(stage.camera, session.tuning.camera.shake);
    } else controls.update();

    // Its strengths are read live, as the camera's are.
    sways.step(from, to, alpha, tuning);
    const solved = curr.fighters.map((_, i) => drawnPose(from, to, i, alpha, tuning, true, (p) => sways.apply(i, from, to, p, session.tuning.sway)));
    const looks = heads.step(to, solved, arenaOf(tuning, to.arena), seconds, from.tick + (to.tick - from.tick) * alpha);
    const poses = solved.map((p, i) => ({ ...p, look: looks[i]! }));
    // A script with fewer Fighters than the last: hide the rest.
    slots.forEach((i) => {
      const here = i < curr.fighters.length;
      views[i]!.root.visible = here;
      if (!here) zones[i]!.root.visible = trails[i]!.root.visible = false;
    });
    curr.fighters.forEach((f, i) => {
      const pose = poses[i]!;
      views[i]!.setBlood(impacts.blades.marksOf(i));
      views[i]!.setWounds(impacts.bodies.marksOf(i));
      views[i]!.update(pose, weaponByName(sizedTuning(tuning, f.size), f.weapon), f.size, pose.pieces);
      // A fallen Fighter has no Hit Zones left to show: its body is the Death Ragdoll.
      zones[i]!.root.visible = ui.hitZones && !f.death;
      if (ui.hitZones && !f.death) zones[i]!.update(hitZoneCapsules(fighterPose(f, tuning), tuning, f.action.kind === 'Knockdown' ? tuning.fighter.lyingHitFactor : 1));
      trails[i]!.root.visible = ui.bladeSweep;
      if (ui.bladeSweep) {
        // The trail stays within the current Duel (a new Duel restarts its Tick at 0).
        const first = Math.max(0, t - TRAIL_TICKS, t - curr.tick);
        const blades: BladeTransform[] = [];
        for (let k = first; k <= t; k++) blades.push(run.duel(k).fighters[i]!.blade);
        trails[i]!.set(blades, (k) => first + k > t - curr.tick && sweepLive(run, i, first + k));
      }
    });

    const hp = (i: number) => curr.fighters[i]!.hp.toFixed(1);
    labels.update(curr, ui.actionPhase);
    const d = run.session.divergence;
    ui.determinism = d === null ? 'ok (resume re-simulates and matches)' : `DIVERGED at Tick ${d}`;
    const m = run.match?.(t);
    ui.match = m ? describeMatch(m, !!run.local) : '(scripted Duel)';
    if (run.local) ui.match += ` · recorded to Tick ${run.session.frontier}`;
    ui.fighter0 = `HP ${hp(0)}\n${describeAction(curr.fighters[0]!.action)}`;
    ui.fighter1 = `HP ${hp(1)}\n${describeAction(curr.fighters[1]!.action)}`;
    const recent = run.session.recentEvents(t, 6);
    ui.events = recent
      .map((e) => {
        if (e.type === 'Hit') return `${e.tick} Hit ${e.attacker}→${e.defender} ${e.zone} ${e.bladeSpeed.toFixed(1)} m/s −${e.damage.toFixed(1)}`;
        if (e.type === 'AttackPhase') return `${e.tick} F${e.fighter} ${e.phase}`;
        if (e.type === 'WhirlwindPhase') return `${e.tick} F${e.fighter} Whirlwind ${e.phase}`;
        if (e.type === 'WhirlwindArmed') return `${e.tick} F${e.fighter} Whirlwind armed`;
        if (e.type === 'CastPhase') return `${e.tick} F${e.fighter} ${e.name} ${e.phase}`;
        if (e.type === 'HoldPhase') return `${e.tick} F${e.fighter} ${e.name} ${e.phase}`;
        if (e.type === 'Grab') return `${e.tick} F${e.fighter} catches F${e.caught}`;
        if (e.type === 'HoldEnd') return `${e.tick} F${e.fighter} ${e.dropped ? 'drops' : 'throws'} F${e.released}`;
        if (e.type === 'Hooked') return `${e.tick} F${e.fighter} hooks F${e.caught}`;
        if (e.type === 'HookEnd') return `${e.tick} F${e.fighter} ${e.dropped ? 'loses' : 'has hauled in'} F${e.released}`;
        if (e.type === 'WallSlam') return `${e.tick} Wall Slam F${e.defender} (F${e.attacker}'s) −${e.damage.toFixed(1)}`;
        if (e.type === 'Slam') return `${e.tick} Throw ${e.attacker}→${e.defender} lands −${e.damage.toFixed(1)}`;
        if (e.type === 'Shockwave') return `${e.tick} F${e.fighter} shakes the ground`;
        if (e.type === 'ShockHit') return `${e.tick} Shock ${e.attacker}→${e.defender} −${e.damage.toFixed(1)}`;
        if (e.type === 'KickPhase') return `${e.tick} F${e.fighter} Kick ${e.phase}`;
        if (e.type === 'PunchPhase') return `${e.tick} F${e.fighter} Punch ${e.hand} ${e.phase}`;
        if (e.type === 'PunchLanded') return `${e.tick} Punch ${e.attacker}→${e.defender} ${e.zone} −${e.damage.toFixed(1)}`;
        if (e.type === 'KnockdownPhase') return `${e.tick} F${e.fighter} Knockdown ${e.phase}`;
        if (e.type === 'Death') return `${e.tick} F${e.fighter} falls (${e.cause})`;
        if (e.type === 'KickLanded') return `${e.tick} Kick ${e.attacker}→${e.defender} ${e.outcome} ${e.zone} −${e.damage.toFixed(1)}`;
        if (e.type === 'Ducked') return `${e.tick} F${e.fighter} ducks F${e.by}'s Special`;
        if (e.type === 'KnockdownResisted') return `${e.tick} F${e.fighter} keeps its feet (Knockdown resisted)`;
        if (e.type === 'ChainKnockdown') return `${e.tick} Chain F${e.by}→F${e.fighter} Knockdown (from F${e.source}) −${e.damage.toFixed(1)}`;
        if (e.type === 'Block') return `${e.tick} Block ${e.defender} stops ${e.attacker} (${e.direction})`;
        if (e.type === 'WallStrike') return `${e.tick} F${e.attacker}'s ${e.direction} strikes a wall`;
        if (e.type === 'Stagger') return `${e.tick} F${e.fighter} Stagger (${e.cause})`;
        if (e.type === 'Disarmed') return `${e.tick} F${e.by} Disarms F${e.fighter}`;
        if (e.type === 'WeaponRecovered') return `${e.tick} F${e.fighter} has its Weapon back${e.returned ? ' (by itself)' : ''}`;
        if (e.type === 'Chamber') return `${e.tick} Chamber: F${e.chamberer} cancels F${e.attacker} (${e.direction})`;
        if (e.type === 'Feint') return `${e.tick} F${e.fighter} Feint ${e.from} → ${e.into.kind} ${e.into.direction}`;
        if (e.type === 'Jump') return `${e.tick} F${e.fighter} Jump`;
        if (e.type === 'DaggerThrown') return `${e.tick} F${e.thrower} throws ${e.shots === undefined ? 'a dagger' : `${e.shots} at once`}`;
        if (e.type === 'DaggerStuck') return `${e.tick} dagger sticks at (${e.point.x.toFixed(1)}, ${e.point.y.toFixed(1)}, ${e.point.z.toFixed(1)})`;
        if (e.type === 'DaggerBounced') return `${e.tick} dagger bounces at (${e.point.x.toFixed(1)}, ${e.point.y.toFixed(1)}, ${e.point.z.toFixed(1)})`;
        if (e.type === 'DaggerHit') return `${e.tick} dagger ${e.thrower}→${e.defender} ${e.zone} −${e.damage.toFixed(1)}`;
        if (e.type === 'DaggerBlocked') return `${e.tick} Block ${e.defender} stops F${e.thrower}'s dagger`;
        if (e.type === 'Blast') return `${e.tick} F${e.thrower}'s ${e.kind} explodes at (${e.point.x.toFixed(1)}, ${e.point.y.toFixed(1)}, ${e.point.z.toFixed(1)})`;
        if (e.type === 'SoldierHit') return `${e.tick} dagger ${e.thrower}→Soldier ${e.soldier} ${e.zone} −${e.damage.toFixed(1)}${e.killed ? ' (killed)' : ''}`;
        if (e.type === 'Land') return `${e.tick} F${e.fighter} Land ${e.height.toFixed(2)} m${e.damage > 0 ? ` −${e.damage.toFixed(1)}` : ''}`;
        if (e.type === 'Sheathed') return `${e.tick} F${e.fighter} Sheathed`;
        if (e.type === 'Drawn') return `${e.tick} F${e.fighter} Drawn`;
        if (e.type === 'Poise') return `${e.tick} F${e.fighter} Poise ${e.broken ? 'broken' : `soaks (${e.left}/${e.max} left)`}`;
        if (e.type === 'Bind') return `${e.tick} F${e.fighter} Binds F${e.caught}`;
        if (e.type === 'Primed') return `${e.tick} F${e.fighter} Primed Blade ${e.on ? 'on' : 'off'}`;
        if (e.type === 'WaveCharge') return `${e.tick} F${e.fighter} wave ${e.phase}`;
        if (e.type === 'WaveSent') return `${e.tick} F${e.fighter} sends a ${e.low ? 'low' : 'high'} ${e.name} (${e.swing})`;
        if (e.type === 'WaveBroken') return `${e.tick} wave ${e.ended ? 'ends' : 'loses a side'} at (${e.point.x.toFixed(1)}, ${e.point.y.toFixed(1)}, ${e.point.z.toFixed(1)})`;
        if (e.type === 'Effect') return `${e.tick} F${e.fighter} ${e.name} ${e.on ? 'on' : 'off'}`;
        if (e.type === 'Form') return `${e.tick} F${e.fighter} ${e.name} Form over`;
        if (e.type === 'LifeSteal') return `${e.tick} F${e.fighter} drew ${e.amount.toFixed(1)} HP from F${e.from}`;
        if (e.type === 'RageDenied') return `${e.tick} F${e.fighter} has too little Rage`;
        if (e.type === 'RageReady') return `${e.tick} F${e.fighter} has the Rage for its Special (×${e.charges})`;
        return `${e.tick} Duel over: ${e.winner === null ? 'draw' : `F${e.winner} wins`}`;
      })
      .join('\n');
    let lastHit: HitEvent | undefined;
    for (let k = t; k >= 0 && k > t - 40 && !lastHit; k--) lastHit = run.duel(k).events.find((e): e is HitEvent => e.type === 'Hit');
    hitMarker.visible = !!lastHit;
    if (lastHit) hitMarker.position.set(lastHit.point.x, lastHit.point.y, lastHit.point.z);

    if (scrubMax() !== scrubBuiltMax) rebuildScrub(); // a live run outgrew (or a branch shrank) the slider
    pane.refresh();
    whirls.update(from, to, alpha, poses.map((p, i) => swingingBlade(p, to.fighters[i]!)), tuning);
    effects.update(from, to, alpha, poses, tuning, -1, arenaOf(tuning, to.arena));
    impacts.fireworks.arena = arenaOf(tuning, to.arena);
    daggers.update(from, to, alpha, seconds, poses, arenaOf(tuning, to.arena), tuning);
    // Bloody blades and the stumps of a body in pieces drip, as in the game.
    impacts.drip(poses, seconds);
    impacts.update(seconds);
    shake.update(seconds);
    drawn = now;
    stage.draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
