/**
 * An AI's Skill: its difficulty preset with every optional part filled in, scaled by its Style and its Quirks.
 */
import { AI_QUIRK_KEYS, AI_STYLE_KEYS, type AiDifficulty, type AiQuirk, type AiStyle, quirkByName, styleParts, type TuningData } from '../../tuning';
import type { Skill } from './types';

/** Look up a difficulty preset by name in Tuning Data. */
export function aiDifficulty(tuning: TuningData, name: string): AiDifficulty {
  const d = tuning.ai.difficulties[name];
  if (!d) throw new Error(`Unknown AI difficulty "${name}" (have: ${Object.keys(tuning.ai.difficulties).join(', ')})`);
  return d;
}

/** Look up a Style by name in Tuning Data. */
export function aiStyle(tuning: TuningData, name: string): AiStyle {
  const s = tuning.ai.styles[name];
  if (!s) throw new Error(`Unknown AI Style "${name}" (have: ${Object.keys(tuning.ai.styles).join(', ')})`);
  return s;
}

/** The Quirk (Tuning Data `ai.quirks`) named `name`; throws naming the known ones for a Quirk Tuning Data lacks. */
export function aiQuirk(tuning: TuningData, name: string): AiQuirk {
  const q = quirkByName(tuning, name);
  if (!q) throw new Error(`Unknown AI Quirk "${name}" (have: ${Object.keys(tuning.ai.quirks).join(', ') || 'none'})`);
  return q;
}

/**
 * `skill` with Quirks' `ai` parts (and `sight`: the last one naming it) applied, in order, after its Style (so a Quirk always wins): a number sets the setting; `{ mul?, min }`
 * adjusts a chance as a Style entry does (`clamp(max(min, v × mul), 0, 1)`); on `jumpNav`, `{ min }` gives `max(min, jumpNav)`. With no
 * Quirk (or none with an `ai` part) it is `skill` itself.
 */
export function quirkSkill(skill: Skill, quirks: readonly AiQuirk[]): Skill {
  if (!quirks.some((q) => q.ai || q.sight !== undefined)) return skill;
  const out: { -readonly [K in keyof Skill]: Skill[K] } = { ...skill };
  for (const q of quirks) {
    if (q.sight !== undefined) out.sight = q.sight;
    if (!q.ai) continue;
    for (const k of AI_QUIRK_KEYS) {
      const entry = q.ai[k];
      if (entry === undefined) continue;
      if (typeof entry === 'number') out[k] = entry;
      else if (k === 'jumpNav') out.jumpNav = Math.max(entry.min, out.jumpNav);
      else {
        const { mul, min } = styleParts(entry);
        out[k] = Math.min(1, Math.max(0, min, out[k] * mul));
      }
    }
  }
  return out;
}

/**
 * The Skill an AI Controller plays: the preset scaled by its Style (`skillOf`), then its Quirks (`quirkSkill`), then, walking, `jumpNav` -1
 * (last, so a Quirk such as Hopper never gives a walk-only AI its jumps back).
 */
export function controllerSkill(tuning: TuningData, d: AiDifficulty, style: AiStyle | undefined, quirks: readonly AiQuirk[], walk: boolean): Skill {
  const skill = quirkSkill(skillOf(tuning, d, style), quirks);
  return walk ? { ...skill, jumpNav: -1 } : skill;
}

/**
 * A preset with its optional parts filled in (the global `ai.aggression`/`ai.kickRate`, always punishing, and nothing
 * else), and then scaled by `style`: each chance it names multiplied, raised to the entry's `min` if below it, and clamped
 * to 0..1 (`clamp(max(min, v × mul), 0, 1)`; a plain multiplier has `min` 0, which is today's `clamp(v × mul, 0, 1)` bit for
 * bit). A Style never touches Reaction Time, the mistake rate or `jumpNav` (not Style keys). With no Style it is the preset.
 */
export function skillOf(tuning: TuningData, d: AiDifficulty, style: AiStyle = {}): Skill {
  const skill: { -readonly [K in keyof Skill]: Skill[K] } = {
    aggression: tuning.ai.aggression,
    kickRate: tuning.ai.kickRate,
    throwRate: tuning.ai.throwRate,
    footwork: 0,
    pressure: 0,
    caution: 0,
    punish: 1,
    chainRate: 0,
    preempt: 0,
    jumpAttackRate: 0,
    duckRate: 0,
    chamberRate: 0,
    disarmRate: 0,
    landingPunish: 0,
    jumpEscapeRate: 0,
    jumpNav: -1,
    lowSwingRead: 0,
    holdBreak: 0,
    whiffCheck: 0,
    punishFits: 0,
    teamwork: 0,
    rhythm: 0,
    reactionJitter: 0,
    humanMistakes: 0,
    idleLife: 0,
    jumpStep: 0,
    pressAhead: 0,
    spinHold: 0,
    spinRespect: 0,
    whirlwindRate: 0,
    primeRate: 0,
    whirlwindRead: 0,
    specialRate: 0,
    specialRead: 0,
    leapSides: 0,
    whirlwindAlone: 0,
    throwStanding: 0,
    kite: 0,
    gangUp: 0,
    closeFootwork: 0,
    rollRate: 0,
    shieldFlank: 0,
    cartwheelRate: 0,
    cartwheelAttackRate: 0,
    cartwheelSolo: 0,
    keepInView: 0,
    kickBrace: 0,
    legSweepRate: 0,
    headKeep: 0,
    stompRate: 0,
    rearStabRate: 0,
    defendRate: 1,
    startRest: 0.5,
    ...d,
  };
  for (const k of AI_STYLE_KEYS) {
    const entry = style[k];
    if (entry === undefined) continue;
    const { mul, min } = styleParts(entry);
    skill[k] = Math.min(1, Math.max(0, min, skill[k] * mul));
  }
  return skill;
}
