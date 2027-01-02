import * as DMath from '../detMath';
import { wrapAngle } from '../math';
import { secondsToTicks, type Direction, type FighterState, type Intent, type InventoryCombine, type InventoryPlace, type InventoryRef, type Sight, type SimState } from '../sim';
import type { Controller } from './controller';
import { getLookSensitivity } from './lookSensitivity';
import { inventoryKey } from './inventoryKeys';

export type LocalButton = 'attack' | 'block' | 'jump' | 'crouch' | 'kick' | 'throw' | 'sheathe' | 'special';

/** The key that Jumps. */
const JUMP_KEY = 'Space';

/** The key that throws a Throwing Knife. */
const THROW_KEY = 'KeyE';

/** The key that Kicks. */
const KICK_KEY = 'KeyF';

/** The key that does the Special (held, it coils a Whirlwind; let go armed, it Spins). */
const SPECIAL_KEY = 'KeyQ';

/**
 * The key that Sheathes the Weapon, or Draws it when Sheathed. Left Shift is also the modifier that, with a number key, only selects an
 * inventory item: holding it for that also toggles the Weapon (Right Shift selects without it).
 */
const SHEATHE_KEY = 'ShiftLeft';

/**
 * The keys held to crouch. Left Ctrl is safe to use because the page asks the browser to hand over Ctrl+W
 * (Keyboard Lock in fullscreen, an installed app) and, failing that, confirms before the tab closes (`bindLocalInput`).
 */
const CROUCH_KEYS: readonly string[] = ['KeyC', 'ControlLeft'];

/** Mouse travel (px) that counts as a Direction gesture; smaller movements add up until they reach it. */
export const GESTURE_PX = 6;

/** Camera turn per pixel of horizontal mouse movement, and tilt per pixel of vertical movement (radians). */
export const LOOK_RADIANS_PER_PX = 0.0025;

/** How far (radians) the camera may look up or down from level. */
export const MAX_LOOK_PITCH = 1.1;

/**
 * `face` is sent on a grid of this many steps per full turn, so the same aim
 * is always the exact same number (no float noise for Rollback to mispredict).
 */
export const FACE_STEPS = 4096;

/** The key that Feints a held Attack (an Attack Feint): into the latest mouse gesture's Direction, or the opposite one when that is the swing's own (`keyFeintDirection`). */
export const FEINT_KEY = 'KeyX';

/**
 * The Direction the Feint key Feints a held Attack in `swing` into, with the latest mouse gesture `gestured`, by a Weapon that
 * Attacks in `attacks` (every Direction when undefined): the gesture's, unless the Weapon would swing that the same as it
 * swings now (a Direction it lacks is swung as an Overhead), when it is the opposite one (`feintDirection`).
 */
export function keyFeintDirection(swing: Direction, gestured: Direction, attacks?: readonly Direction[]): Direction {
  const swungAs = (d: Direction) => (!attacks || attacks.includes(d) ? d : 'Overhead');
  return swungAs(gestured) === swungAs(swing) ? feintDirection(swing, attacks) : gestured;
}

/**
 * The Direction across from a held Attack in `direction`, by a Weapon that Attacks
 * in `attacks` (every Direction when undefined). A Direction the Weapon lacks is swung as an Overhead, and where the one
 * across is lacking it goes Left instead: a Flail's Overhead (it has no Thrust) Feints into a Left.
 */
export function feintDirection(direction: Direction, attacks?: readonly Direction[]): Direction {
  const has = (d: Direction) => !attacks || attacks.includes(d);
  const opposite = oppositeDirection(has(direction) ? direction : 'Overhead');
  return has(opposite) ? opposite : 'Left';
}

/** The Direction across from `direction`: Left and Right swap, so do Overhead and Thrust. */
export function oppositeDirection(direction: Direction): Direction {
  switch (direction) {
    case 'Left':
      return 'Right';
    case 'Right':
      return 'Left';
    case 'Overhead':
      return 'Thrust';
    case 'Thrust':
      return 'Overhead';
  }
}

/**
 * How long (seconds) a Wheel Attack waits for its Fighter to be able to start it (out of a Stagger, a Kick, a Block...)
 * before it is dropped, so a scroll made long ago never fires late. Release and Recovery do not count: a Wheel Attack
 * made then always follows the swing (as a Whiff Chain or a Chain).
 */
export const WHEEL_QUEUE_SECONDS = 0.5;

/**
 * How long (seconds) a Kick press that cannot start yet (its Fighter still in a swing's Recovery, a Block, a Stagger...) keeps being asked
 * for before it is dropped. Hit-stop does not count.
 */
export const KICK_QUEUE_SECONDS = 0.25;

/** What the Local Controller needs to see of its own Fighter to start a queued Wheel Attack or Kick at the right Tick. */
export type WheelView = Pick<FighterState, 'action'> & Partial<Pick<FighterState, 'weapon' | 'hitStop'>>;

const MOVE_KEYS: Readonly<Record<string, 'forward' | 'back' | 'left' | 'right'>> = {
  KeyW: 'forward',
  KeyS: 'back',
  KeyA: 'left',
  KeyD: 'right',
};

const TURN = 2 * Math.PI;

/** The Direction a mouse gesture asks for: the blade comes from the side the mouse moved to; up is Overhead, down is Thrust. */
export function gestureDirection(dx: number, dy: number): Direction {
  if (Math.abs(dx) > Math.abs(dy)) return dx < 0 ? 'Left' : 'Right';
  return dy < 0 ? 'Overhead' : 'Thrust';
}

/** Snap a pitch to the FACE_STEPS grid (same reason as `face`). */
function quantisePitch(pitch: number): number {
  return (Math.round((pitch * FACE_STEPS) / TURN) * TURN) / FACE_STEPS + 0;
}

/** A Sight on a fine grid (mm, and 1e-4 of a unit direction), so it is sent short and every peer reads the same numbers. */
function quantiseSight(sight: Sight): Sight {
  const q = (n: number, per: number) => Math.round(n * per) / per + 0;
  const at = (p: Sight['from'], per: number) => ({ x: q(p.x, per), y: q(p.y, per), z: q(p.z, per) });
  return { from: at(sight.from, 1000), dir: at(sight.dir, 10000) };
}

/** Snap a yaw to the FACE_STEPS grid, wrapped into (-pi, pi]. */
function quantiseYaw(yaw: number): number {
  const steps = Math.round((wrapAngle(yaw) * FACE_STEPS) / TURN);
  return wrapAngle((steps * TURN) / FACE_STEPS);
}

/**
 * The Local Controller: turns a human's raw mouse/key events into one Intent
 * per Tick. Pure state, no DOM: `bindLocalInput` feeds it browser events and
 * the game loop calls `sample()` once per Tick.
 *
 * - Direction: the most recent mouse gesture before attack/block is pressed
 *   (left/right/up/down = Left/Right/Overhead/Thrust); with no gesture since
 *   the last Action the last Direction is kept; Overhead before any gesture.
 * - The Direction is locked while attack is held: turning the camera during a
 *   held Wind-up is NOT a Feint. Feints are deliberate: X Feints a held Attack
 *   into the latest gesture's Direction, or the opposite one when that is the
 *   swing's own (Attack Feint, `keyFeint`);
 *   a touch swipe or a gamepad flick re-aims it at the new gesture (`feint`);
 *   right mouse during a Wind-up blocks in the latest gesture's Direction
 *   (Block Feint).
 * - Left mouse held = Wind-up, let go = Release; right mouse = Block; WASD
 *   walks relative to the camera; horizontal mouse turns the camera, and the
 *   camera yaw is sent as `face`; vertical mouse tilts it up and down, sent as
 *   `pitch` (the Fighter leans its torso with it). Space Jumps: one press is
 *   one Jump (sent on one Tick), and holding it boosts that Jump higher (sent as `jumpHeld` on every Tick it is held).
 *   Space pressed with S held (and not W) asks for a Backflip (sent as `backflip` with the Jump),
 *   with A or D alone held for a Cartwheel to that side (`cartwheel`). S held (and not W) is sent as `back` on
 *   every Tick it is held: an Attack started then, with an enemy behind, is a Rear Stab.
 *   C held crouches (sent on every Tick it is held). A or D held (not both), or S held (and not W), is sent as `roll`: knocked down and lying, the Fighter makes a Recovery Roll that way. F Kicks: one press is one Kick (sent on one Tick), however long it is held. E throws a dagger: a press starts one Throw,
 *   and holding E holds its Wind-up (sent as `throwHeld` on every Tick it is held), let go = the dagger leaves the hand.
 *   Q does the Special (sent as `special` on every Tick it is held): held it coils a Whirlwind to the side of the last horizontal gesture, letting go once armed Spins, letting go sooner cancels.
 *   Left Shift Sheathes the Weapon, or Draws it when Sheathed: one press is one toggle (sent on one Tick), however long it is held.
 *   Mouse wheel up queues a quick Overhead Attack and wheel down a quick Thrust (a Wheel Attack, `wheel`).
 *   1 and 2 wield the main and secondary Weapon, 3, 4 and 5 use the belt's Consumables, once each (`inventoryKeys.ts`); a drag on the inventory screen moves an item (`inventoryPlace`).
 */
export class LocalController implements Controller {
  private readonly held = { attack: false, block: false, jump: false, crouch: false, kick: false, throw: false, sheathe: false, special: false };
  /** Pressed since the last sample: a click shorter than a Tick still reaches the Simulation for one Tick. */
  private readonly pressed = { attack: false, block: false, jump: false, crouch: false, kick: false, throw: false, sheathe: false, special: false };
  private readonly moving = { forward: false, back: false, left: false, right: false };
  /** The Direction of the most recent mouse gesture (what the next press will use). */
  private gestured: Direction = 'Overhead';
  /** The side of the most recent Left or Right gesture ('Right' before any): the side a Whirlwind coils to, since it has no Overhead or Thrust. */
  private horizontal: 'Left' | 'Right' = 'Right';
  /** Mouse travel since the last gesture or press. */
  private travel = { x: 0, y: 0 };
  /** The Direction sent in Intents, fixed when a button is pressed. */
  private latched: Direction = 'Overhead';
  private yawRadians = 0;
  private pitchRadians = 0;
  /** The player's view (`watchSight`). */
  private sightOf: (() => Sight | null) | null = null;
  /** The Directions a Weapon Attacks in, by its name (`watchWeapons`); undefined for every Direction. */
  private attacksOf: ((weapon: string) => readonly Direction[] | undefined) | null = null;
  /** The Weapon the local Fighter wielded at the last sample, if it was given. */
  private weaponSeen: string | undefined;
  /** The inventory keys pressed since the last sample (`inventoryKeys.ts`), and the inventory screen's last drag. */
  private wieldAsked: number | undefined;
  /** The AI ally the last asked `wield` and `buy` are for (docs/plans/ally-inventory.md); undefined: the Player's own Fighter. */
  private wieldForAsked: number | undefined;
  private buyForAsked: number | undefined;
  /** The Troop a fallen Player in a Battle asked to come back as (`askTroop`), sent on the next Tick's Intent. */
  private troopAsked: number | undefined;
  /** The Soldier a watching Delver traitor asked to take over next (`askSoldier`), sent on the next Tick's Intent. */
  private soldierAsked: number | undefined;
  /** An Upgrade the inventory screen's Buy asked for (docs/plans/delver-xp.md), sent on one Tick. */
  private buyAsked: number | undefined;
  private placeAsked: InventoryPlace | undefined;
  private combineAsked: InventoryCombine | undefined;
  private useAsked: InventoryRef | undefined;
  /** The Wheel Attack waiting to start, and the Ticks it may still wait (`WHEEL_QUEUE_SECONDS`). */
  private wheelQueued: { readonly direction: Direction; ticksLeft: number } | null = null;
  /** The Direction of the Wheel Attack whose Wind-up is playing (attack is let go so it Releases at once), or null. */
  private wheelFiring: Direction | null = null;
  /** The last sample held attack for the queued Wheel Attack from outside a Wind-up: a Wind-up now is that Attack starting. */
  private wheelPressed = false;
  /** Ticks a pressed Kick that has not started yet is still asked for (`KICK_QUEUE_SECONDS`). */
  private kickTicksLeft = 0;
  /** Whether the last sample saw its Fighter in a Kick: one seen now and not then is the queued press starting. */
  private wasKicking = false;

  /** The camera yaw (radians, 0 looks along +z, same convention as Fighter facing). */
  get yaw(): number {
    return this.yawRadians;
  }

  /** The camera pitch (radians from level, + looks up), within MAX_LOOK_PITCH. */
  get pitch(): number {
    return this.pitchRadians;
  }

  /** Point the camera (and so the Fighter's aim) at `yaw`, looking level, e.g. the Fighter's facing when a Duel starts. */
  setYaw(yaw: number): void {
    this.yawRadians = wrapAngle(yaw);
    this.pitchRadians = 0;
  }

  /** Relative mouse movement in screen pixels (+x right, +y down). */
  mouseMove(dx: number, dy: number): void {
    const sensitivity = getLookSensitivity();
    this.look(dx * sensitivity, dy * sensitivity);
    this.travel.x += dx;
    this.travel.y += dy;
    if (DMath.hypot(this.travel.x, this.travel.y) < GESTURE_PX) return;
    this.gestured = gestureDirection(this.travel.x, this.travel.y);
    if (this.gestured === 'Left' || this.gestured === 'Right') this.horizontal = this.gestured;
    this.travel = { x: 0, y: 0 };
  }

  /** Turn the camera by `dx` and tilt it by `dy` screen pixels without making a Direction gesture (a touch drag on the screen). */
  look(dx: number, dy = 0): void {
    // Moving right turns right, i.e. towards -x at yaw 0: yaw decreases.
    this.yawRadians = wrapAngle(this.yawRadians - dx * LOOK_RADIANS_PER_PX);
    // Moving up (-y) looks up.
    this.pitchRadians = Math.min(MAX_LOOK_PITCH, Math.max(-MAX_LOOK_PITCH, this.pitchRadians - dy * LOOK_RADIANS_PER_PX));
  }

  /** A Direction gesture made some other way than the mouse (a swipe on a touch pad): the next press uses it. */
  aim(direction: Direction): void {
    this.gestured = direction;
    if (direction === 'Left' || direction === 'Right') this.horizontal = direction;
    this.travel = { x: 0, y: 0 };
  }

  /**
   * A mouse wheel notch: up (`'Overhead'`) or down (`'Thrust'`) queues a Wheel Attack in that Direction, a quick
   * Attack (its Wind-up plays to the held pose and Releases at once) that starts as soon as the Fighter can Attack:
   * at once when Idle, as a Whiff Chain or Chain from a swing's Release or Recovery, or once a Stagger, Kick, Block
   * and the like are over, if that is within `WHEEL_QUEUE_SECONDS`. A newer notch replaces one still waiting. It
   * ignores the aim of mouse gestures and leaves it as it was. Ignored while left mouse is held.
   */
  wheel(direction: Direction): void {
    if (this.held.attack) return;
    this.wheelQueued = { direction, ticksLeft: secondsToTicks(WHEEL_QUEUE_SECONDS) };
  }

  buttonDown(button: LocalButton): void {
    if (this.held[button]) return;
    // Left mouse takes over from any Wheel Attack.
    if (button === 'attack') this.wheelQueued = this.wheelFiring = null;
    // The latest press wins: a Kick still waiting gives way to another Action.
    if (button === 'attack' || button === 'block' || button === 'throw' || button === 'special' || button === 'sheathe') this.kickTicksLeft = 0;
    this.held[button] = true;
    this.pressed[button] = true;
    // A Whirlwind coils to the last horizontal gesture's side, unless attack or block is held (their Direction stays); it leaves the gesture travel alone.
    if (button === 'special') {
      if (!this.held.attack && !this.held.block) this.latched = this.horizontal;
      return;
    }
    if (button === 'jump' || button === 'crouch' || button === 'kick' || button === 'throw' || button === 'sheathe') return;
    this.latched = this.gestured;
    this.travel = { x: 0, y: 0 };
  }

  buttonUp(button: LocalButton): void {
    this.held[button] = false;
  }

  /** A key went down (`KeyboardEvent.code`). Unknown keys are ignored. */
  keyDown(code: string): void {
    const move = MOVE_KEYS[code];
    if (move) this.moving[move] = true;
    else if (code === FEINT_KEY) this.keyFeint();
    else if (code === JUMP_KEY) this.buttonDown('jump');
    else if (CROUCH_KEYS.includes(code)) this.buttonDown('crouch');
    else if (code === KICK_KEY) this.buttonDown('kick');
    else if (code === THROW_KEY) this.buttonDown('throw');
    else if (code === SPECIAL_KEY) this.buttonDown('special');
    else if (code === SHEATHE_KEY) this.buttonDown('sheathe');
    else this.inventoryKey(code);
  }

  /** 1 and 2 wield a Weapon slot, 3, 4 and 5 use a belt slot (one Intent, however long it is held). */
  private inventoryKey(code: string): void {
    const key = inventoryKey(code);
    if (key?.wield !== undefined) [this.wieldAsked, this.wieldForAsked] = [key.wield, undefined];
    if (key?.use !== undefined) this.useAsked = key.use;
  }

  /** A right-click on a Weapon in AI ally `ally`'s Weapon slot `slot` on the inventory screen: it takes that one in hand (`Intent.wieldFor`), asked on one Tick. */
  allyWield(slot: number, ally: number): void {
    [this.wieldAsked, this.wieldForAsked] = [slot, ally];
  }

  /** A right-click on a Consumable on the inventory screen: its use (`Intent.use`), asked on one Tick. */
  inventoryUse(ref: InventoryRef): void {
    this.useAsked = ref;
  }

  /** A drag on the inventory screen: the item moved, dropped or destroyed (`Intent.place`), asked on one Tick. */
  inventoryPlace(place: InventoryPlace): void {
    this.placeAsked = place;
  }

  /** The inventory screen's Combine: the Items in two slots combined into one a Grade higher (`Intent.combine`), asked on one Tick. */
  inventoryCombine(combine: InventoryCombine): void {
    this.combineAsked = combine;
  }

  /** A click or tap on the Upgrades tab's Buy: one rank of Upgrade `upgrade` (its index), asked on one Tick (`Intent.buy`; no key sends it): the Player's own, or AI ally `ally`'s. */
  buyClick(upgrade: number, ally?: number): void {
    [this.buyAsked, this.buyForAsked] = [upgrade, ally];
  }

  /** In a Battle, choose the Troop to come back as after a fall (an index into `battle.troops`, or -1 for whichever ally is nearest): asked on one Tick. */
  askTroop(troop: number): void {
    this.troopAsked = troop;
  }

  /** In a Delver Run, a watching traitor chooses the very Soldier (a Crowd index, or -1 for none) it takes over next: asked on one Tick (`Intent.soldier`). */
  askSoldier(soldier: number): void {
    this.soldierAsked = soldier;
  }

  keyUp(code: string): void {
    const move = MOVE_KEYS[code];
    if (move) this.moving[move] = false;
    else if (code === JUMP_KEY) this.buttonUp('jump');
    else if (CROUCH_KEYS.includes(code)) this.buttonUp('crouch');
    else if (code === KICK_KEY) this.buttonUp('kick');
    else if (code === THROW_KEY) this.buttonUp('throw');
    else if (code === SPECIAL_KEY) this.buttonUp('special');
    else if (code === SHEATHE_KEY) this.buttonUp('sheathe');
  }

  /**
   * The deliberate Attack Feint gesture: while attack is held, re-aim it at
   * the most recent mouse gesture. The Simulation treats a changed Direction
   * during a held Wind-up as a Feint.
   */
  feint(): void {
    if (this.held.attack) this.latched = this.gestured;
  }

  /**
   * The Feint key (X): while attack is held, Feint into the most recent mouse gesture's Direction; when that is the one
   * the Attack already swings in (nothing to Feint into), into the opposite one instead (Left and Right swap, so do
   * Overhead and Thrust; a Flail's Overhead, with no Thrust, goes Left). `watchWeapons` says what a Weapon lacks.
   */
  keyFeint(): void {
    if (!this.held.attack) return;
    const attacks = this.weaponSeen === undefined ? undefined : this.attacksOf?.(this.weaponSeen);
    this.latched = keyFeintDirection(this.latched, this.gestured, attacks);
  }

  /** How to look up the Directions a Weapon Attacks in by its name (Tuning Data `attacks`), so the Feint key knows a Flail has no Thrust. */
  watchWeapons(attacksOf: ((weapon: string) => readonly Direction[] | undefined) | null): void {
    this.attacksOf = attacksOf;
  }

  /** Let go of every button and key (the window lost focus). */
  releaseAll(): void {
    this.held.attack = this.held.block = this.held.jump = this.held.crouch = this.held.kick = this.held.throw = this.held.sheathe = this.held.special = false;
    this.moving.forward = this.moving.back = this.moving.left = this.moving.right = false;
    this.wieldAsked = this.wieldForAsked = this.placeAsked = this.combineAsked = this.useAsked = this.troopAsked = this.soldierAsked = this.buyAsked = this.buyForAsked = undefined;
    this.wheelQueued = this.wheelFiring = null;
    this.wheelPressed = false;
    this.kickTicksLeft = 0;
  }

  /**
   * The Intent for the coming Tick. Call exactly once per Tick, with the local Fighter as it is now (before this
   * Intent is stepped), so a queued Wheel Attack starts at the right Tick; without it a Wheel Attack is a one-Tick
   * press, which starts an Attack only from Idle, and so is a Kick (`kickIntent`).
   */
  sample(self?: WheelView): Intent {
    this.weaponSeen = self?.weapon;
    const buttons = this.sampleButtons();
    const intent = this.kickIntent(buttons.kick === true, self) ? { ...buttons, kick: true } : buttons;
    const wheel = this.wheelIntent(self);
    const aimed = this.aimed(intent, self);
    return wheel ? { ...aimed, ...wheel } : aimed;
  }

  /**
   * Where the player's view looks through the crosshair (the camera's eye and its forward direction), or null when there is no view. The
   * screen that places the camera gives it once (`watchSight`); a Throw is thrown at what this line meets.
   */
  watchSight(sight: (() => Sight | null) | null): void {
    this.sightOf = sight;
  }

  /** `intent` with the player's sight added while a Throw is pressed, held or winding up, or the Special pressed or its cast or charged wave under way, so what is thrown goes where the crosshair is. */
  private aimed(intent: Intent, self: WheelView | undefined): Intent {
    const throwing = intent.throw === true || intent.throwHeld === true || (self?.action.kind === 'Throw' && self.action.phase === 'Wind-up') || (intent.special === true && self?.action.kind !== 'Whirlwind') || self?.action.kind === 'Cast' || (self?.action.kind === 'Attack' && self.action.wave !== undefined && self.action.phase === 'Wind-up');
    const sight = throwing ? this.sightOf?.() : null;
    return sight ? { ...intent, sight: quantiseSight(sight) } : intent;
  }

  /**
   * Whether to ask for a Kick this Tick: on the Tick it is `pressed`, then on until its Fighter is seen starting it or `KICK_QUEUE_SECONDS`
   * are over, so a press made a moment before the Fighter is free still Kicks. Asking is harmless meanwhile: a Kick only starts from Idle.
   */
  private kickIntent(pressed: boolean, self: WheelView | undefined): boolean {
    const kicking = self?.action.kind === 'Kick';
    if (!self || (kicking && !this.wasKicking)) this.kickTicksLeft = 0;
    this.wasKicking = kicking;
    if (pressed) {
      if (self) this.kickTicksLeft = secondsToTicks(KICK_QUEUE_SECONDS);
      return true;
    }
    if (this.kickTicksLeft <= 0) return false;
    if (!self?.hitStop) this.kickTicksLeft--;
    return true;
  }

  /**
   * The attack and Direction a Wheel Attack asks for this Tick, or null when none is under way. Holding attack in
   * its Direction starts it from Idle (and from a Fall), Whiff Chains or Chains it from a swing's Release or Recovery,
   * and starts it the Tick a Stagger or the like ends; once its Wind-up is seen, attack is let go so it Releases as
   * soon as the Wind-up reaches its held pose. Attack is never held in someone else's Wind-up (that would hold or Feint it).
   */
  private wheelIntent(self: WheelView | undefined): Pick<Intent, 'attack' | 'direction'> | null {
    const action = self?.action;
    const swing = action?.kind === 'Attack' || action?.kind === 'Punch' ? action : undefined;
    const inWindUp = swing?.phase === 'Wind-up';
    if (this.wheelFiring) {
      const direction = this.wheelFiring;
      if (inWindUp) return { attack: false, direction };
      this.wheelFiring = null;
    }
    const queued = this.wheelQueued;
    if (!queued) return null;
    if (!self) {
      this.wheelQueued = null;
      return { attack: true, direction: queued.direction };
    }
    if (inWindUp) {
      if (this.wheelPressed) {
        // The Wind-up our hold started: let it go so it Releases at once.
        this.wheelPressed = false;
        this.wheelQueued = null;
        this.wheelFiring = queued.direction;
        return { attack: false, direction: queued.direction };
      }
      // Someone else's Wind-up (a left click): let it Release, and wait.
      return this.wheelWait(queued, false, false);
    }
    const following = swing !== undefined && !inWindUp;
    const idle = action?.kind === 'Idle' || action?.kind === 'Fall';
    return this.wheelWait(queued, following || idle, true);
  }

  /**
   * Wait on the queued Wheel Attack, holding attack for it if `hold`; time it out unless the Fighter is on its way
   * to starting it (`starting`: Idle, or in a swing's Release or Recovery).
   */
  private wheelWait(queued: { readonly direction: Direction; ticksLeft: number }, starting: boolean, hold: boolean): Pick<Intent, 'attack' | 'direction'> | null {
    this.wheelPressed = false;
    if (!starting && --queued.ticksLeft < 0) {
      this.wheelQueued = null;
      return null;
    }
    if (!hold) return null;
    this.wheelPressed = true;
    return { attack: true, direction: queued.direction };
  }

  private sampleButtons(): Intent {
    const attack = this.held.attack || this.pressed.attack;
    const block = this.held.block || this.pressed.block;
    const jump = this.pressed.jump;
    const jumpHeld = this.held.jump;
    // Jump pressed with back held (and not forward) asks for a Backflip; the Simulation Jumps instead where it cannot flip.
    const backflip = jump && this.moving.back && !this.moving.forward;
    // Back held (and not forward): an Attack that starts with an enemy behind is a Rear Stab; the Simulation decides whether one is.
    const back = this.moving.back && !this.moving.forward;
    // Left or right held alone asks for a Cartwheel to that side (`move`'s); with forward held too it is a running Jump.
    const cartwheel = jump && this.moving.left !== this.moving.right && this.moving.forward === this.moving.back;
    const kick = this.pressed.kick;
    const throwing = this.pressed.throw;
    const throwHeld = this.held.throw;
    const sheathe = this.pressed.sheathe;
    const special = this.held.special || this.pressed.special;
    const wield = this.wieldAsked;
    const wieldFor = this.wieldForAsked;
    const buyFor = this.buyForAsked;
    const place = this.placeAsked;
    const combine = this.combineAsked;
    const use = this.useAsked;
    const troop = this.troopAsked;
    const soldier = this.soldierAsked;
    const buy = this.buyAsked;
    this.wieldAsked = this.wieldForAsked = this.placeAsked = this.combineAsked = this.useAsked = this.troopAsked = this.soldierAsked = this.buyAsked = this.buyForAsked = undefined;
    this.pressed.attack = false;
    this.pressed.block = false;
    this.pressed.jump = false;
    this.pressed.crouch = false;
    this.pressed.kick = false;
    this.pressed.throw = false;
    this.pressed.sheathe = false;
    this.pressed.special = false;
    // A held Block follows the latest gesture: the Simulation only lets it re-aim shortly after it was raised (`block.correctionWindow`).
    if (block && !attack) this.latched = this.gestured;
    // A held Q with nothing else held keeps the horizontal side, so a Whirlwind that starts once a Block is let go still coils Left or Right.
    if (special && !attack && !block) this.latched = this.horizontal;
    const crouch = this.held.crouch;
    // Left or right held (not both), or back (and not forward), asks a knocked-down Fighter for a Recovery Roll that way; the Simulation reads the way from `move`.
    const roll = this.moving.left !== this.moving.right || (this.moving.back && !this.moving.forward);
    const face = quantiseYaw(this.yawRadians);
    const intent: Intent = { move: this.move(face), direction: this.latched, attack, block, face, pitch: quantisePitch(this.pitchRadians) };
    return { ...intent, ...(jump && { jump }), ...(backflip && { backflip }), ...(back && { back }), ...(cartwheel && { cartwheel }), ...(jumpHeld && { jumpHeld }), ...(crouch && { crouch }), ...(roll && { roll }), ...(kick && { kick }), ...(throwing && { throw: throwing }), ...(throwHeld && { throwHeld }), ...(sheathe && { sheathe }), ...(special && { special }), ...(wield !== undefined && { wield }), ...(wield !== undefined && wieldFor !== undefined && { wieldFor }), ...(place && { place }), ...(combine && { combine }), ...(use && { use }), ...(buy !== undefined && { buy }), ...(buy !== undefined && buyFor !== undefined && { buyFor }), ...(troop !== undefined && { troop }), ...(soldier !== undefined && { soldier }) };
  }

  intent(state?: SimState, fighter?: number): Intent {
    return this.sample(state && fighter !== undefined ? state.fighters[fighter] : undefined);
  }

  /** World-space walk direction for the held WASD keys, relative to the aim `yaw`. */
  private move(yaw: number): { x: number; z: number } {
    const fwd = Number(this.moving.forward) - Number(this.moving.back);
    const right = Number(this.moving.right) - Number(this.moving.left);
    if (fwd === 0 && right === 0) return { x: 0, z: 0 };
    // forward = (sin f, cos f); right = (-cos f, sin f)
    const sin = DMath.sin(yaw);
    const cos = DMath.cos(yaw);
    const x = fwd * sin - right * cos;
    const z = fwd * cos + right * sin;
    const len = DMath.hypot(x, z);
    return { x: x / len + 0, z: z / len + 0 };
  }
}
