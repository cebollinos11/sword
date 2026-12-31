import type { Vec2 } from './state';
import type { Vec3 } from './vec';

/**
 * A Player's line of sight: the eye of the camera they look through, and the unit direction through its crosshair (the screen's centre).
 * A Throw aims at what this line meets first (`sightTarget`), so the throwable lands under the crosshair whatever the camera's offset.
 */
export interface Sight {
  readonly from: Vec3;
  readonly dir: Vec3;
}

/** The four attack/block Directions. */
export const DIRECTIONS = ['Overhead', 'Left', 'Right', 'Thrust'] as const;
export type Direction = (typeof DIRECTIONS)[number];

/**
 * The Direction that meets an Attack in `d` head-on: Left and Right swap, since a
 * swing from the attacker's right arrives on the defender's left. Blocks and
 * Chambers must be in the mirrored Direction of the Attack they stop.
 */
export const mirrorDirection = (d: Direction): Direction => (d === 'Left' ? 'Right' : d === 'Right' ? 'Left' : d);

/**
 * What a Controller asks its Fighter to do on one Tick. The only thing that
 * crosses the Controller–Fighter boundary (and the only thing sent between peers).
 */
export interface Intent {
  /** Desired walk direction on the ground plane; length is clamped to 1. */
  readonly move: Vec2;
  /** The Direction an Attack (or Block) started on this Tick uses. Changing it while a Wind-up is held is a Feint. */
  readonly direction: Direction;
  /** Attack button held. Pressing starts an Attack (while Sheathed, a Punch); holding holds the Wind-up; letting go Releases. */
  readonly attack: boolean;
  /** Block button held. Pressing (from Idle, or during a Wind-up as a Feint) raises a Block in `direction`; letting go drops it. */
  readonly block: boolean;
  /**
   * The yaw (radians, 0 faces +z, same convention as FighterState.facing) the
   * Fighter should turn toward, or null to keep its facing. The Fighter turns
   * the shorter way round at `fighter.turnSpeed`, so turning takes time. The
   * Local Controller fills this from the mouse/camera; the AI aims it at its
   * opponent. Movement never turns a Fighter: only this does.
   */
  readonly face: number | null;
  /**
   * Where the Fighter looks up (+) or down (-), radians from level; absent keeps
   * its pitch. It tilts toward this at `fighter.turnSpeed`, within
   * `fighter.lookPitchMax`, and leans its torso and hips with it; its hands and
   * Weapon swing up or down about the chest, so blows and thrusts land higher or lower. The Local Controller fills it from the camera.
   */
  readonly pitch?: number;
  /**
   * Jump pressed this Tick (absent = not pressed). A Fighter standing on the ground,
   * Idle, Blocking or Attacking, leaps up at `fall.jumpSpeed` until it lands (an Idle one Falls; it can Attack or Block in the air).
   */
  readonly jump?: boolean;
  /**
   * Jump button held this Tick (absent = let go). Held from the start of a Jump past `fall.jumpBoostDelay`, it keeps pushing the Fighter up
   * at `fall.jumpBoost` for up to `fall.jumpBoostTime`; letting go ends the boost for that Jump. It never starts a Jump: only `jump` does.
   */
  readonly jumpHeld?: boolean;
  /**
   * Back held as Jump was pressed this Tick (absent = not): sent with `jump` by a Player's Controller. A Fighter that could start a
   * Backflip (Idle, standing on the ground, not crouched past half) does one instead of the Jump; any other Jumps as usual.
   */
  readonly backflip?: boolean;
  /**
   * Back held this Tick (S, and not W; absent = not): sent by a Player's Controller. An Attack that starts while it is held, with an enemy
   * behind the Fighter (`rearEnemy`), is a Rear Stab; with none, it is an ordinary Attack. A held value, like `crouch`. A Skilled or Expert AI sends it too (`ai/rear.ts`).
   */
  readonly back?: boolean;
  /**
   * Left or right alone held as Jump was pressed this Tick (absent = not): sent with `jump`. A Fighter that could start a Cartwheel (Idle or
   * winding up an Attack, standing on the ground, not crouched past half) does one, to the side `move` leans to from its facing, instead of the Jump; any other Jumps as usual.
   */
  readonly cartwheel?: boolean;
  /**
   * Crouch held this Tick (absent = standing). The Fighter's `crouch` amount moves toward 1 while it is held and back to 0 when let go, at
   * `fighter.crouchSpeed`. It is not an Action: a Fighter can crouch while Attacking, Blocking or in the air, and Attack or Block while crouched.
   */
  readonly crouch?: boolean;
  /**
   * A sideways walk (left or right, not only forward or back) held this Tick (absent = not). A knocked-down Fighter lying on the ground, its push
   * over, makes a Recovery Roll to the side `move` leans to from its facing; anywhere else it does nothing. A Player's Controller sends it while
   * a left or right key is held; the AI when it means to roll. A held value, like `crouch`.
   */
  readonly roll?: boolean;
  /**
   * Kick pressed this Tick (absent = not pressed). An Idle Fighter that is not crouched, on the ground or in a Jump, starts a Kick:
   * a committed Action that cannot be cancelled (it can only turn). Held down, it does not repeat.
   */
  readonly kick?: boolean;
  /**
   * Special button held this Tick (absent = not held; it is not in `IDLE_INTENT`). A held value, like `attack`; what it does is up to the Special the
   * Fighter has (`specialOf`). The Whirlwind: pressing it Idle with the Weapon drawn starts the coiled Wind-up, holding it carries the Wind-up on
   * (armed after `whirlwind.armSeconds`), and letting go armed Spins, letting go sooner cancels; `direction` picks the side it coils to (Left or
   * Right). The Primed Blade: each press switches it on or off. The Crescent Wave: held, it winds up and holds a Right Attack, and letting go armed
   * (after its `chargeSeconds`) sends the wave; letting go sooner cancels.
   */
  readonly special?: boolean;
  /**
   * Throw pressed this Tick (absent = not pressed). An Idle Fighter with a dagger left, on the ground or in a Jump, starts a Throw: the dagger
   * leaves the off hand in Release. It can still walk and turn while throwing but is committed otherwise. Held down, it does not repeat.
   */
  readonly throw?: boolean;
  /**
   * Throw button held this Tick (absent = let go). It holds a Throw's Wind-up at its held pose, for up to `dagger.maxHoldTicks`; letting go
   * (or running out of hold) Releases the dagger. It never starts a Throw: only `throw` does.
   */
  readonly throwHeld?: boolean;
  /**
   * Where the Player looks (absent = nowhere in particular): sent by a Player's Controller while a Throw or a Crescent Wave's charge is pressed, held
   * or under way; the wave is aimed as a Throw is. A Throw
   * keeps the latest one and throws at what it meets (`sightTarget`); a Throw with none (an AI's) flies along the Fighter's facing and pitch.
   */
  readonly sight?: Sight;
  /**
   * Sheathe pressed this Tick (absent = not pressed). An Idle Fighter, on the ground, on the run or in a Jump, starts a Sheathe if its Weapon is
   * drawn and a Draw if it is Sheathed: a committed Action (it can still walk, turn and crouch). Held down, it does not repeat.
   */
  readonly sheathe?: boolean;
  /**
   * Wield the Weapon in this Weapon slot (absent = nothing; 0 the main, 1 the secondary). Acted on only in a Run while Exploring, by a Player's Fighter that is
   * Idle on the ground; refused when the slot is empty or already wielded (`useInventory`, `src/sim/inventory.ts`).
   */
  readonly wield?: number;
  /**
   * The AI ally (a Fighter index) this Tick's `wield` is for, in place of the Player's own Fighter (absent; docs/plans/ally-inventory.md): it takes the
   * Weapon in that slot of its own in hand. Refused for any Fighter that is no `managedAllies`.
   */
  readonly wieldFor?: number;
  /**
   * Move an inventory item (absent = nothing): from a slot to another (swapped with what it holds), or out to be dropped (a shared pickup at the Fighter's
   * feet) or destroyed (for `upgrades.xp.destroy` XP). Acted on after `wield`, with the same conditions, except that a move inside the bag (or from it to
   * destroy) is never refused for the Fighter being busy; refused when an item would not fit its slot (`placeItem`).
   */
  readonly place?: InventoryPlace;
  /**
   * Use the Consumable in this belt or bag slot (absent = nothing; docs/plans/delver.md, Stage 10): its effect at once, and it is gone. Acted on in a Run
   * while Exploring, after `wield` and `place`, by a Player's Fighter that still fights and lives, in any Action and in the air; refused when the slot is
   * neither the belt's nor the bag's, holds no Consumable, or its use would do nothing (`useConsumables`, `spendConsumable`).
   */
  readonly use?: InventoryRef;
  /**
   * Buy one rank of the Upgrade at this index of `upgrades.upgrades` (absent = nothing; docs/plans/delver-xp.md). Sent only from the inventory screen's
   * Upgrades tab. Acted on in a Run while Exploring, after `wield` and `place` and before `use`, by a present Player's Fighter that may change its inventory
   * (`canChangeInventory`) and stands at one of the Floor's fires; refused when the Upgrade is maxed or the Player's XP does not cover it (`buyUpgrade`).
   */
  readonly buy?: number;
  /** The AI ally (a Fighter index) whose rank this Tick's `buy` raises, in place of the Player's own (absent), for the Player's own XP: either of them may stand at the fire. */
  readonly buyFor?: number;
  /**
   * Combine the two Items of the same name in these slots, at any Grades, into one at the higher Grade + 1 (absent = nothing; docs/plans/item-grades.md):
   * a Weapon, Relic or Throwable, equipped or not (a failure that loses the Weapon in hand wields the other Weapon slot's, or leaves the Fighter its fists). Acted on in a Run while Exploring, after `wield` and `place` and before `buy`, by a Player's Fighter that may change
   * its inventory (`canChangeInventory`, `combineRefusal`, `combineItems`); it loses both when the Player `missed` a hammer strike in the forge
   * (docs/plans/item-grades.md, "Hammer strikes"). A Weapon and a Relic instead enchant the Weapon with the Relic (docs/plans/delver.md, "Enchanting
   * Weapons"; `isEnchant`), up to `enchantCap` of its Grade; or, when the Weapon holds a Relic of
   * that name, raise it in its socket (`raisedSocket`), a miss losing the whole Weapon. Two enchanted Weapons' Relics that do not fit overflow to the
   * bag, then the floor (docs/plans/item-grades.md, Stage 3).
   */
  readonly combine?: InventoryCombine;
  /**
   * In a Battle, the Troop (an index into `battle.troops`) a fallen Player chooses to come back as, or -1 for whichever ally is nearest a spawn
   * (absent = no change). Acted on only while the Player's Fighter lies fallen, before `battle.takeover.pickSeconds` (`stepBubbles`); the choice is
   * kept for later falls. An index with no Troop is ignored. In a Delver Run, a traitor's choice of the enemy type it comes back as: a Prefab (an
   * index into `delver.troops`), or -1 for any; acted on only while it watches, before its next Soldier is locked in (`stepTraitors`), and kept
   * for later falls and Floors.
   */
  readonly troop?: number;
  /**
   * In a Delver Run, the very Soldier (a Crowd index) a watching traitor chooses to take over next, or -1 to clear it (absent = no change): acted
   * on, after `troop`, only before its next Soldier is locked in, and only for a living non-Boss Warband Soldier (`stepTraitors`); its type
   * becomes the traitor's `troop` choice. Taken over only while it is out of the party's sight and reach.
   */
  readonly soldier?: number;
}

/** The slots of an inventory (`Inventory`): the Weapon slots, the Relic slots, the Throwable slot (one, slot 0), the belt and the bag. */
export type SlotArea = 'weapon' | 'relic' | 'throwable' | 'belt' | 'bag';

/** A slot of an inventory, by area and index: the Player's own, or an AI ally's (`of`). */
export interface InventoryRef {
  readonly kind: SlotArea;
  readonly slot: number;
  /** Whose slot, a Fighter index: an AI ally's the Player manages (docs/plans/ally-inventory.md; Intent `place` and `use` only). Absent: the Player's own. */
  readonly of?: number;
}

/** Where an item placed goes: a slot, or out of the inventory (`drop`: to the floor; `destroy`: gone, for XP). */
export type InventoryTarget = InventoryRef | 'drop' | 'destroy';

/** An inventory move (Intent `place`): the item in `from` to `to`. */
export interface InventoryPlace {
  readonly from: InventoryRef;
  readonly to: InventoryTarget;
}

/** An inventory combine (Intent `combine`): the two slots whose identical Items become one. The new Item goes to `a`, or to whichever of the two is equipped. */
export interface InventoryCombine {
  readonly a: InventoryRef;
  readonly b: InventoryRef;
  /** The Player missed a hammer strike (judged on its own screen, `ForgeShow`): what was staked is lost. Absent: every strike landed. */
  readonly missed?: boolean;
  /** Two Weapons of different Specials (`specialChoice`): the slot whose Special the Weapon made keeps. Absent: the main one's. */
  readonly special?: 'a' | 'b';
}

export const IDLE_INTENT: Intent = Object.freeze({
  move: Object.freeze({ x: 0, z: 0 }),
  direction: 'Overhead',
  attack: false,
  block: false,
  face: null,
  kick: false,
  throw: false,
  sheathe: false,
});
