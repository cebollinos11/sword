/**
 * What the Lobby's portrait of you does while you choose (docs: `portrait.ts`): it stands ready, walks a few steps forward, later the same
 * steps back, and swings its Weapon now and then, each time in the next Direction the Weapon attacks in. Plain Intents for the portrait's own
 * little Duel, so the walk and the swings are the game's. Render-only.
 */
import { IDLE_INTENT, type Direction, type Intent } from '../sim';

/** One round of the show (s). */
export const SHOW_SECONDS = 26;
/** The swings of a round: when the attack button goes down, and for how long (s). The first comes soon, to show off a Weapon just picked; the middle two follow on. */
const SWINGS: readonly { readonly at: number; readonly hold: number }[] = [
  { at: 1.5, hold: 0.45 },
  { at: 11, hold: 0.45 },
  { at: 11.75, hold: 0.7 },
  { at: 22, hold: 0.45 },
];
/** How hard it leans on the stick (0..1): a stroll, not a march. */
const STROLL = 0.75;
/** The walks of a round (s): forward, then back. Backwards is slower (`fighter.backwardWalkFactor`), so it takes longer over the same steps. */
const FORWARD = { from: 5, to: 8 };
const BACK_FROM = 15;

/**
 * The Intent `seconds` into the show, for a Fighter whose Weapon attacks in `directions`, facing `yaw` all the while.
 * `backward`: how fast it walks backwards against forwards (0..1). `lunge`: how far (m) its Thrust carries it, which it walks back too, at `walkSpeed` (m/s).
 */
export function showIntent(seconds: number, directions: readonly Direction[], yaw: number, backward: number, lunge = 0, walkSpeed = 1): Intent {
  const round = Math.floor(seconds / SHOW_SECONDS);
  const t = seconds - round * SHOW_SECONDS;
  const directionOf = (swing: number): Direction => directions[(round * SWINGS.length + swing) % directions.length]!;
  const lunged = (SWINGS.filter((_, i) => directionOf(i) === 'Thrust').length * lunge) / (walkSpeed * STROLL);
  const backTo = BACK_FROM + (FORWARD.to - FORWARD.from + lunged) / backward;
  const stroll = t >= FORWARD.from && t < FORWARD.to ? STROLL : t >= BACK_FROM && t < backTo ? -STROLL : 0;
  const swing = SWINGS.findIndex((s) => t >= s.at && t < s.at + s.hold);
  // Between swings the Direction stays the last one's, so letting go never reads as a Feint.
  const last = swing >= 0 ? swing : Math.max(0, SWINGS.filter((s) => t >= s.at).length - 1);
  return {
    ...IDLE_INTENT,
    face: yaw,
    move: { x: Math.sin(yaw) * stroll, z: Math.cos(yaw) * stroll },
    direction: directionOf(last),
    attack: swing >= 0,
  };
}
