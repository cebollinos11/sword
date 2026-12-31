import type { ArenaGeometry, TuningData } from '../../tuning';
import type { Emit } from '../events';
import type { Intent } from '../intent';
import type { Action, FighterState, MotionPlayback } from '../state';

/** What an Action handler gets besides the Fighter and its Intent. */
export interface ActionContext {
  /** Index of the Fighter being updated (for events). */
  readonly fighter: number;
  /** The Tick being produced (`SimState.tick` after this step): what an Action that must remember when it began records. */
  readonly tick: number;
  readonly tuning: TuningData;
  /** The ground the Fighter is over, its shut Doors as Walls. */
  readonly arena: ArenaGeometry;
  readonly emit: Emit;
  /** Whether an enemy stands behind the Fighter, close enough for a Rear Stab (`rearEnemy`); only worked out when its Intent asks for one. */
  readonly rearEnemy?: boolean;
  /** Every Fighter as last Tick left it (the Fighter itself among them). */
  readonly others: readonly FighterState[];
}

/** The result of one Tick of an Action: the (possibly new) Action and its Motion playhead. */
export interface ActionUpdate {
  readonly action: Action;
  readonly motion: MotionPlayback;
  /** Start a fresh Motion Blend this many Ticks long, even if the Motion carries on (absent: the usual rule, see followMotion). */
  readonly blendTicks?: number;
  /** Present on the Tick a Sheathe or Draw swaps the Weapon between hand and slot: the Fighter's new `sheathed`. */
  readonly sheathed?: boolean;
}

/** Advances a Fighter whose current Action is `A` by one Tick. Must be pure apart from `ctx.emit`. */
export type ActionHandler<A extends Action> = (f: FighterState & { readonly action: A }, intent: Intent, ctx: ActionContext) => ActionUpdate;

/**
 * Tries to start a new Action from an Intent (used by Idle, and later by
 * anything that can be cancelled). Returns null when the Intent doesn't ask for it.
 */
export type ActionStarter = (f: FighterState, intent: Intent, ctx: ActionContext) => ActionUpdate | null;

/** The Motion playhead one Tick later. */
export const advance = (m: MotionPlayback): MotionPlayback => ({ name: m.name, tick: m.tick + 1 });
