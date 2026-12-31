/**
 * Starting an Action from Idle: the starters, tried in order. Apart from the state machine (`index.ts`) so a handler that can hand over to
 * a new Action (the Fall's Landing) can start one without loading the machine that loads it.
 */
import type { Intent } from '../intent';
import type { FighterState } from '../state';
import { startAttack } from './attack';
import { startBlock } from './block';
import { startCast } from './cast';
import { startHold } from './hold';
import { startKick } from './kick';
import { startPunch } from './punch';
import { startSheathe } from './sheathe';
import { startThrow } from './throw';
import type { ActionContext, ActionStarter, ActionUpdate } from './types';
import { startWave } from './wave';
import { startWhirlwind } from './whirlwind';

/** What Idle can turn into, tried in order; the first that accepts the Intent wins. Sheathe comes first: while Sheathed, block Draws. */
const STARTERS: readonly ActionStarter[] = [startSheathe, startKick, startWhirlwind, startWave, startCast, startHold, startThrow, startPunch, startAttack, startBlock];

export function startAction(f: FighterState, intent: Intent, ctx: ActionContext): ActionUpdate | null {
  // Nothing starts in the air unless the Fighter jumped there: one that walked or was pushed off the ground waits to Fall or land.
  if (f.air && !f.air.jumped) return null;
  for (const start of STARTERS) {
    const started = start(f, intent, ctx);
    if (started) return started;
  }
  return null;
}
