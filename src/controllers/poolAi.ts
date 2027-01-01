/**
 * The Pool AI: the Controller of one Fighter Pool slot of a Battle (docs/plans/big-battle.md, Stage 3). The slot keeps it
 * for the whole Battle, while the Bubbles decide which Soldier, if any, stands there (`FighterState.soldier`). Each
 * Promotion starts a soldier's AI (its Troop's difficulty, `battle.troops`, with its Troop's Style when it has one, as a Boss's, else the Battle-only `battle.soldier.style`, and its Troop's Quirks) from fresh memory on the slot's first Tick bound to that Soldier, as an AI Takeover
 * starts one at its Tick, so every peer's AI decides alike; a Demotion drops it. An unbound slot asks for nothing.
 *
 * An `Unaware` Soldier (a Delver Floor's, docs/plans/delver.md Stage 3, "Stealth") is not driven by its AI: it walks to its place in its
 * Warband's Formation (`unawareStep`) and fights no one.
 *
 * One whose Warband has noticed the party but stands on its ground (`warbandStands`) keeps its place too, its AI on guard there (`AiController.guard`).
 *
 * Its memory is the binding it plays for (the Soldier and its Promotion Tick) and that AI's memory, so a Rollback across
 * a Promotion or a Demotion re-simulates the same Intents.
 */
import { battleMapOf, IDLE_INTENT, inDuel, reflectionAt, reflectionsWake, troopOf, unawareStep, warbandStands, type Intent, type InventoryRef, type SimState, type SoldierBinding } from '../sim';
import { arenaTuning } from '../sim/delver';
import { potionAsked } from './allyAi';
import type { TuningData } from '../tuning';
import { growthAsked } from './growth';
import { createAiController, type AiController } from './ai';
import type { Controller } from './controller';

/** The difficulty a promoted Soldier plays by default (Elites are Later); Tuning Data `battle.troops` says which for each Troop, and `battle.soldier` the Battle-only Style. */
export const SOLDIER_DIFFICULTY = 'Beginner';

/**
 * A Pool AI's memory: the binding its AI plays for, at which difficulty, in which Style and with which Quirks (absent: none, so a memory
 * without Quirks is as it was), and that AI's memory, or null while its slot is unbound.
 */
type PoolAiMemory = { readonly bound: SoldierBinding; readonly difficulty: string; readonly style: string; readonly quirks?: readonly string[]; readonly memory: unknown } | null;

export class PoolAi implements Controller {
  private bound: SoldierBinding | null = null;
  /** The difficulty the bound Soldier's AI plays (its Troop's). */
  private difficulty = '';
  /** The Style the bound Soldier's AI plays: its Troop's name, or '' for the Battle's own. */
  private style = '';
  /** The Quirks the bound Soldier's AI plays (its Troop's, `ai.quirks` names; [] for none). */
  private quirks: readonly string[] = [];
  /** One AI per (difficulty, Style, Quirks), made the first time a Troop of it is bound, with its memory as fresh as when it was made: each Promotion starts from it. */
  private readonly ais = new Map<string, { readonly ai: AiController; readonly fresh: unknown }>();

  constructor(private readonly tuning: TuningData) {}

  /**
   * An AI of `difficulty`, Style name `style` ('' for the Battle's own, `battle.soldier.style`) and Quirks `quirks` from fresh memory (the
   * same Controller each time for that triple, its memory reset).
   */
  private freshAi(difficulty: string, style: string, quirks: readonly string[]): Controller {
    this.difficulty = difficulty;
    this.style = style;
    this.quirks = quirks;
    const key = this.key;
    const made = this.ais.get(key);
    if (made) {
      made.ai.load?.(made.fresh);
      return made.ai;
    }
    const ai = createAiController(this.tuning, difficulty, style === '' ? this.tuning.battle.soldier.style : style, { quirks });
    this.ais.set(key, { ai, fresh: ai.save?.() });
    return ai;
  }

  /** The bound AI's key in `ais`: its difficulty, Style and Quirks (none: the old (difficulty, Style) key). */
  private get key(): string {
    return [this.difficulty, this.style, ...this.quirks].join('\n');
  }

  private get ai(): AiController {
    return this.ais.get(this.key)!.ai;
  }

  intent(state: SimState, fighter: number): Intent {
    const b = state.fighters[fighter]?.soldier;
    if (!b && state.delver?.mirror) return this.reflection(state, fighter);
    if (!b) {
      this.bound = null;
      return IDLE_INTENT;
    }
    if (!this.bound || this.bound.index !== b.index || this.bound.since !== b.since) {
      this.bound = b;
      // A Floor's Crowd indexes the Floor's Troops (its Bosses' and elites' too): read them under the Floor's Tuning Data.
      const battle = arenaTuning(this.tuning, state.arena).battle;
      const troop = state.crowd ? troopOf(battle, state.crowd, b.index) : undefined;
      this.freshAi(troop?.difficulty ?? battle.soldier.difficulty, troop?.style ?? '', troop?.quirks ?? []);
    }
    // One whose Warband stands on its ground (`warbandStands`), aware of the party: it keeps its place too, but on guard, and throws.
    if (state.crowd && warbandStands(state.crowd, state.crowd.squad[b.index] ?? -1, state.tick + 1)) {
      const battle = arenaTuning(this.tuning, state.arena).battle;
      const f = state.fighters[fighter]!;
      return this.ai.guard(state, fighter, unawareStep(battle, battleMapOf(battle, state.arena), state.crowd, b.index, f.position.x, f.position.z, f.y));
    }
    // An Unaware Soldier (a Delver Floor's Warband that has not spotted the party) fights no one: it keeps its place in its Warband's
    // Formation. Its AI is held at fresh memory, so it starts fresh once its Warband is alerted (and a Rollback needs nothing more kept).
    if (b.role === 'Unaware' && state.crowd) {
      this.freshAi(this.difficulty, this.style, this.quirks);
      const battle = arenaTuning(this.tuning, state.arena).battle;
      const f = state.fighters[fighter]!;
      const step = unawareStep(battle, battleMapOf(battle, state.arena), state.crowd, b.index, f.position.x, f.position.z, f.y);
      return { ...IDLE_INTENT, move: { x: step.x, z: step.z }, face: step.face };
    }
    return this.drinking(state, fighter, this.ai.intent(state, fighter), null);
  }

  /** `intent`, drinking potion `heal` (if any), else one that makes it a giant (docs/plans/forms.md) when the moment is right (`growthAsked`). */
  private drinking(state: SimState, fighter: number, intent: Intent, heal: InventoryRef | null): Intent {
    const use = heal ?? growthAsked(this.tuning, state, fighter);
    return use ? { ...intent, use } : intent;
  }

  /**
   * A Reflection's Intent (docs/plans/mirror.md), or none when the slot holds no standing one: the AI `mirror.difficulty` and `style` name, which drinks
   * its potions as an AI ally does (`potionAsked`, `growthAsked`), once it has woken. Its memory is a Soldier's, bound to its original and the Tick the mirror burst on.
   */
  private reflection(state: SimState, fighter: number): Intent {
    const mirror = state.delver!.mirror!;
    const r = reflectionAt(mirror, fighter);
    const rules = this.tuning.delver.floor.mirror;
    const f = state.fighters[fighter]!;
    if (!r || !rules || !inDuel(f)) {
      this.bound = null;
      return IDLE_INTENT;
    }
    const since = mirror.since ?? 0;
    if (!this.bound || this.bound.index !== r.of || this.bound.since !== since) {
      this.bound = { index: r.of, since, role: 'Attack' };
      this.freshAi(rules.difficulty, rules.style, []);
    }
    if (!reflectionsWake(mirror, rules)) return IDLE_INTENT;
    const intent = this.ai.intent(state, fighter);
    return this.drinking(state, fighter, intent, f.inventory ? potionAsked(this.tuning, f) : null);
  }

  save(): PoolAiMemory {
    return this.bound ? { bound: this.bound, difficulty: this.difficulty, style: this.style, ...(this.quirks.length > 0 ? { quirks: this.quirks } : {}), memory: this.ai.save?.() } : null;
  }

  load(saved: unknown): void {
    const m = saved as PoolAiMemory;
    this.bound = m?.bound ?? null;
    if (m) this.freshAi(m.difficulty, m.style, m.quirks ?? []).load?.(m.memory);
  }
}

/** A Pool AI for one slot of a Battle's Fighter Pool. */
export function createPoolAi(tuning: TuningData): Controller {
  return new PoolAi(tuning);
}

/**
 * The Controllers of a Battle's Fighter Pool of `poolSize` slots: `players[k]` drives slot k (the Players' Fighters, first),
 * and a Pool AI every other slot.
 */
export function poolControllers(tuning: TuningData, players: readonly Controller[], poolSize = tuning.battle.bubble.poolSize): Controller[] {
  return Array.from({ length: poolSize }, (_, k) => players[k] ?? createPoolAi(tuning));
}
