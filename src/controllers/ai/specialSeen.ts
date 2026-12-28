/**
 * What it sees of the enemies' Specials (Reaction Time ago) and makes of them (docs/plans/specials.md, Stage 5): whether it reads a use at all (`readSpecials`,
 * rolled once per use at `specialRead`), how it then fights one with an effect running (`answerTo`, by `specialTable.ts`: the parts of the AI that swing,
 * Block and step ask it), whom that leaves worth fighting, and how long one is committed for (`committedFor`). What it does as a cast or a hold comes at it
 * is `specialAnswer.ts`'s.
 */
import { type Action, castOf, castTimings, type FighterState, holdOf, holdTimings, type SimState } from '../../sim';
import type { Enemy, Observation, Sighting } from './types';
import { type AiContext, chance, inSight } from './context';
import { type Answer, answerFor } from './specialTable';

/** An enemy with a friend of its own in its hold it goes for from this far (m). */
const RESCUE = 6;

/** Is this visible Action one that reaches out to catch someone, or stands open after a miss? */
export const reaching = (a: Action): a is Extract<Action, { role: 'Holder' }> => a.kind === 'Hold' && a.role === 'Holder' && a.with === undefined;

/** The Special `o` is seen in the middle of or to have switched on, by name, or null. */
const usedBy = (o: Sighting): string | null => (o.action.kind === 'Cast' || (o.action.kind === 'Hold' && o.action.role === 'Holder') ? o.action.name : o.action.kind === 'Attack' && o.action.wave ? o.action.wave.name : (o.special?.name ?? null));

/** The Special that sent the wave Fighter `i` has in the air, by name, or null: it is still in use until that is gone. */
function waveOf(ctx: AiContext, state: SimState, i: number): string | null {
  const wave = state.daggers.find((d) => d.owner === i && d.wave);
  return wave ? (Object.values(ctx.tuning.specials.specials).find((s) => s.kind === 'wave' && s.projectile === wave.kind)?.name ?? null) : null;
}

/**
 * Which of the enemies' Specials it reads (`specialRead` × `defendRate`, rolled once for each use as it first sees it: `SpecialRead`, kept until it is seen
 * to be over), and for one switched on, how that is answered this Tick (`ctx.answers`). An enemy it does not see (`inSight`) it reads nothing of. Draws
 * nothing, and keeps nothing, with none in use or without `specialRead`.
 */
export function readSpecials(ctx: AiContext, state: SimState, self: FighterState, seen: Observation, enemies: readonly Enemy[]): void {
  ctx.answers = null;
  if (ctx.skill.specialRead <= 0) return;
  if (ctx.memory.specialReads.length > 0) {
    ctx.memory.specialReads = ctx.memory.specialReads.filter((r) => {
      const o = seen.fighters[r.fighter];
      return o !== undefined && !o.fallen && (usedBy(o) === r.name || waveOf(ctx, state, r.fighter) === r.name);
    });
  }
  for (const { o, i } of enemies) {
    const name = usedBy(o);
    if (name === null) continue;
    let known = ctx.memory.specialReads.find((r) => r.fighter === i);
    if (!known) {
      if (!inSight(ctx, self, o)) continue;
      known = { fighter: i, name, read: chance(ctx, ctx.skill.specialRead) && chance(ctx, ctx.skill.defendRate) };
      ctx.memory.specialReads = [...ctx.memory.specialReads, known].sort((x, y) => x.fighter - y.fighter);
    }
    const special = ctx.tuning.specials.specials[name];
    const answer = known.read && special && (o.special?.name === name || special.kind === 'wave') ? answerFor(special) : null;
    if (answer) (ctx.answers ??= new Map()).set(o, answer);
  }
}

/** Whether it has read the Special enemy `i` is in the middle of. */
export const reads = (ctx: AiContext, i: number): boolean => ctx.memory.specialReads.some((r) => r.fighter === i && r.read);

/** How it fights `o`, whose effect it has read; null: as any other. */
export const answerTo = (ctx: AiContext, o: Sighting): Answer | null => ctx.answers?.get(o) ?? null;

/** Whether it keeps out of the reach of `o`: through its effect, until its last second, seen to flicker, when it comes back for it. */
export const keepsBack = (ctx: AiContext, o: Sighting): boolean => answerTo(ctx, o)?.back === true && !o.special?.fading;

/**
 * Whom it may take for its focus, of `enemies`: one that has a friend of its own in its hold, near enough to free it; else those it does not waste its blows
 * on (an Aegis) only if there is no other within RESCUE.
 */
export function worthFighting(ctx: AiContext, enemies: readonly Enemy[]): readonly Enemy[] {
  if (ctx.skill.specialRead <= 0 || ctx.memory.specialReads.length === 0) return enemies;
  const holder = enemies.filter(({ o, i, flat, level }) => level && flat <= RESCUE && o.action.kind === 'Hold' && !reaching(o.action) && reads(ctx, i));
  if (holder.length > 0) return holder;
  const open = enemies.filter(({ o }) => !answerTo(ctx, o)?.spare);
  return open.some(({ flat, level }) => level && flat <= RESCUE) ? open : enemies;
}

/** Ticks `o`, seen in the Recovery of a cast or a hold, or with someone in its hold, has left before it can act again; null: it is in neither. */
export function committedFor(ctx: AiContext, o: Sighting): number | null {
  const a = o.action;
  if (a.kind === 'Cast') return a.phase === 'Recovery' ? castTimings(ctx.tuning, o.weapon, castOf(a, ctx.tuning)).end - o.motionTick : null;
  if (a.kind !== 'Hold' || a.role !== 'Holder' || a.phase === 'Charge' || a.phase === 'Wind-up' || a.phase === 'Release') return null;
  const special = holdOf(a, ctx.tuning);
  const t = holdTimings(ctx.tuning, o.weapon, special);
  if (a.phase === 'Lift') return t.liftEnd - o.motionTick + t.carry + t.throwEnd;
  if (a.phase === 'Carry') return Math.max(0, t.carry - (a.carried ?? 0)) + t.throwEnd;
  // After a miss it is still in the reach's Motion, after a throw in the throw's: it takes the sooner end of the two that its pose allows.
  return Math.min(...[t.missEnd, t.throwEnd].filter((end) => end > o.motionTick), t.missEnd + t.throwEnd) - o.motionTick;
}
