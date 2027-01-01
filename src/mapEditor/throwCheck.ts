/**
 * The AI check's throw check (docs/plans/throwables.md, Stage 5): whether the Troops a Floor fields that carry a Throwable other than the
 * Throwing Knives (the Cutthroat's and the Hamster's Fuma, the Spears of the Halberdier and the Warden, the hooks of the Pirate Queen and the Wraith Lord, the Jester's cannon, the aces of the Fortune Teller and the Duelists) throw it there. For each such Prefab the Floor fields
 * (its hardest plain Variant, and the tier's Boss on a Boss Floor), one Fighter of the Troop, played by its own AI (difficulty, Style and
 * Quirks), stands at one of the AI's points (the start, a Hall centre, a marker) against a target standing still at another, the pair on one
 * level and nearest `THROW_RANGE` apart, on the Floor's own draft (its Walls and levels). It is stepped until it throws, or for `THROW_SECONDS`; the target is healed each Tick, so
 * the Duel never ends. The AI rolls each throw, so this is tried `THROW_TRIES` times, seeds 1 up, and counts the tries it threw in. A measure:
 * deterministic (fixed seeds, no clock), never written into a game.
 */
import { createAiController, type Controller } from '../controllers';
import { createInitialState, IDLE_INTENT, secondsToTicks, step, TICK_SECONDS, withThrowable, type NavPoint, type SimState } from '../sim';
import { floorPrefabs, floorTroops, isBossFloor, tierOf } from '../sim/delver';
import { ordinaryVariant, type ArenaGeometry, type TroopTuning, type TuningData } from '../tuning';
import type { NavIssue, NavTarget } from './navProbe';

/** How long (s of Simulation) a Troop has to throw in a try, and how many tries (seeds 1 to this) it has. */
export const THROW_SECONDS = 15;
export const THROW_TRIES = 5;
/** The distance (m) wanted between the thrower and its target, and how far off it the target spot may be. */
export const THROW_RANGE = 7;
const RANGE_SLACK = 3;
/** Heights within this (m) are one level: the target stands on the thrower's. */
const LEVEL = 0.5;
/** The Arena name the check registers its draft under. */
const ARENA = 'throwcheck:draft';

/** One Troop's throw check. */
export interface ThrowCheck {
  /** Its Troop's name (its Variant's). */
  readonly troop: string;
  readonly throwable: string;
  /** Where it and its target stood (null: no two points at the range on one level, so it was not checked). */
  readonly spot: { readonly from: NavTarget; readonly to: NavTarget } | null;
  /** Per try, the seconds until its first throw left the hand, or null when it never threw in that try. Empty when not checked. */
  readonly tries: readonly (number | null)[];
}

/**
 * The Troops of Floor `floor` of `seed` that carry a Throwable other than the Throwing Knives, to check: the hardest plain Variant (its last)
 * of each Prefab the Floor fields, then, on a Boss Floor, the tier's Boss. Indices into `floorTroops(delver).troops`, each once.
 */
export function floorThrowers(tuning: Pick<TuningData, 'delver'>, seed: number, floor: number): number[] {
  const { delver } = tuning;
  const ft = floorTroops(delver);
  const out: number[] = [];
  const add = (prefab: number, variant: number) => {
    const k = ft.plain[prefab]?.[variant];
    if (k !== undefined && ft.troops[k]?.throwable && !out.includes(k)) out.push(k);
  };
  for (const p of floorPrefabs(delver, seed, floor)) {
    const variants = delver.troops[p]!.variants;
    let last = -1;
    variants.forEach((v, k) => {
      if (ordinaryVariant(v)) last = k;
    });
    if (last >= 0) add(p, last);
  }
  const boss = delver.warbands[tierOf(delver, floor) - 1]?.boss;
  if (boss && isBossFloor(delver, floor)) add(boss.prefab, boss.variant);
  return out;
}

/** The two points (the start and the targets) on one level nearest `THROW_RANGE` (± RANGE_SLACK) apart, the first pair on a tie; null when none is. */
function throwSpot(start: NavTarget, targets: readonly NavTarget[]): ThrowCheck['spot'] {
  const points = [start, ...targets];
  let best: ThrowCheck['spot'] = null;
  let off = RANGE_SLACK;
  for (let i = 0; i < points.length; i++)
    for (let j = i + 1; j < points.length; j++) {
      const [a, b] = [points[i]!, points[j]!];
      if (Math.abs(a.y - b.y) > LEVEL) continue;
      const d = Math.abs(Math.hypot(a.x - b.x, a.z - b.z) - THROW_RANGE);
      if (d < off || (d <= off && best === null)) [best, off] = [{ from: a, to: b }, d];
    }
  return best;
}

/** One Troop's check: its Fighter (Team 1) at `start`, the still target (Team 0) at `target`. */
function checkTroop(tuning: TuningData, troop: TroopTuning, { from: start, to: target }: NonNullable<ThrowCheck['spot']>, seed: number): number | null {
  // Both face +z: the AI turns to its target itself (no trig in the Map Editor's pure part), and the target's facing does not matter.
  const placements = [
    { position: { x: target.x, z: target.z }, y: target.y, facing: 0 },
    { position: { x: start.x, z: start.z }, y: start.y, facing: 0 },
  ];
  const s = createInitialState(tuning, seed, placements, ['Arming Sword', troop.weapon], [0, 1], ARENA);
  let state: SimState = { ...s, fighters: s.fighters.map((f, i) => (i === 1 && troop.throwable ? withThrowable(f, troop.throwable, tuning) : f)) };
  const ai: Controller = createAiController(tuning, troop.difficulty, troop.style, { quirks: troop.quirks ?? [] });
  const still: Controller = { intent: () => IDLE_INTENT };
  for (let t = 1; t <= secondsToTicks(THROW_SECONDS); t++) {
    // The target never falls, so the Duel goes on.
    state = { ...state, fighters: state.fighters.map((f, i) => (i === 0 ? { ...f, hp: f.maxHp } : f)) };
    state = step(state, [still.intent(state, 0), ai.intent(state, 1)], tuning);
    if (state.events.some((e) => e.type === 'DaggerThrown' && e.thrower === 1)) return t * TICK_SECONDS;
  }
  return null;
}

/** The throw check of every Troop of `troops` (indices into `floorTroops(tuning.delver).troops`) on the draft `arena`, from `start` (the Floor's start). */
export function throwChecks(base: TuningData, arena: ArenaGeometry, start: NavTarget, targets: readonly NavTarget[], troops: readonly number[]): ThrowCheck[] {
  const tuning: TuningData = { ...base, arenas: { ...base.arenas, [ARENA]: { ...arena, name: ARENA } } };
  const all = floorTroops(base.delver).troops;
  const spot = throwSpot(start, targets);
  return troops.map((k) => {
    const troop = all[k]!;
    const tries = spot ? Array.from({ length: THROW_TRIES }, (_, k) => checkTroop(tuning, troop, spot, k + 1)) : [];
    return { troop: troop.name, throwable: troop.throwable!, spot, tries };
  });
}

/** What the throw check found: a Troop that never threw (a warning), one with no spot to try (a note), each that threw (a note). */
export function throwIssues(checks: readonly ThrowCheck[], start: NavPoint): NavIssue[] {
  return checks.map((c): NavIssue => {
    if (!c.spot) return { severity: 'note', message: `Throw check: no two points ${THROW_RANGE} m apart on one level, so ${c.troop} (${c.throwable}) was not checked.`, at: { x: start.x, z: start.z }, y: start.y };
    const { from, to } = c.spot;
    const at = { x: from.x, z: from.z };
    const threw = c.tries.filter((t): t is number => t !== null);
    if (threw.length === 0)
      return { severity: 'warning', message: `Throw check: ${c.troop} carries a ${c.throwable} and did not throw it in ${c.tries.length} tries of ${THROW_SECONDS} s, from ${from.label} at a still target at ${to.label}.`, at, y: from.y };
    const first = Math.min(...threw);
    return { severity: 'note', message: `Throw check: ${c.troop} threw its ${c.throwable} in ${threw.length} of ${c.tries.length} tries (the soonest after ${first.toFixed(1)} s), from ${from.label} at ${to.label}.`, at, y: from.y };
  });
}
