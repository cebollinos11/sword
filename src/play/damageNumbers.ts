/**
 * Damage Numbers: the damage a Fighter takes floats up over where it landed, red when it is the local Player's Fighter that
 * was hurt and gold for anyone else. Render only: it listens to each Tick's events (like `CameraShake`) and never touches the
 * Simulation. Every blow that deals damage counts (Hit, Dagger Hit, Kick, Chain Knockdown, a hurting Landing); one dealing
 * none (a Block, a teammate) shows nothing. A Heavy Blow's number ends in "!". A Tick is read once however often rollback re-simulates it; `seek` when the loop jumps.
 * A Delver Run's kills float "+N XP" over the fallen the same way (`XpGained`, docs/plans/delver-xp.md), green, whether damage numbers are on or not.
 * An item combined (`ItemCombined`) floats its new Grade over its Player ("+4!", in the Grade's colour), or "Shattered" when both were lost, the same way.
 */
import type { ItemCombinedEvent, MatchEvent, SimEvent, SimState } from '../sim';
import { damageNumbersEnabled } from '../render/damageNumbers';
import { gradeBadge, gradeCss } from '../render/gradeColours';

type Point = { readonly x: number; readonly y: number; readonly z: number };

/** Seconds a number floats, metres it rises meanwhile, and the most on screen at once. */
const LIFE = 1;
const RISE = 0.9;
const MAX_LIVE = 24;
/** Seconds an XP float lasts: longer, to be read. */
const XP_LIFE = 1.6;

export const DAMAGE_NUMBERS_CSS = `
.damage-numbers { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
.damage-number { position: absolute; left: 0; top: 0; font-family: var(--font-body); font-size: 2.6rem; line-height: 1; color: #ffd24a; text-shadow: var(--px) var(--px) 0 #000, calc(var(--px) * -1) var(--px) 0 #000; will-change: transform, opacity; }
.damage-number.mine { color: #ff4a3d; }
.damage-number.xp { font-size: 2rem; color: #8df07a; }
.damage-number.forge { font-size: 2rem; color: #fff; }
.damage-number.forge.failed { color: #b0a8c0; }
.damage-number.forge.graded { color: var(--grade-colour); }
.damage-number.forge.enchanted { color: #c79bff; }
`;

export interface DamageNumber {
  readonly point: Point;
  readonly amount: number;
  /** The hurt Fighter is the local Player's. */
  readonly mine: boolean;
  /** Present (true) only for a Heavy Blow's Hit: its number is drawn with a "!" ("26!"). */
  readonly heavy?: true;
}

/** The numbers this Tick's events call for, in event order: damage above zero only. */
export function damageNumbersFor(events: readonly SimEvent[], fighters: SimState['fighters'], me: number): DamageNumber[] {
  const out: DamageNumber[] = [];
  const add = (fighter: number, amount: number, point: Point | undefined, heavy = false): void => {
    if (!(amount > 0)) return;
    const f = fighters[fighter];
    const at = point ?? (f && { x: f.position.x, y: f.y + (f.size?.height ?? 1.8) * 0.8, z: f.position.z });
    if (at) out.push({ point: at, amount, mine: fighter === me, ...(heavy && { heavy }) });
  };
  for (const e of events) {
    if (e.type === 'Hit') add(e.defender, e.damage, e.point, e.heavy);
    else if (e.type === 'KickLanded' || e.type === 'PunchLanded' || e.type === 'ShockHit' || e.type === 'Slam' || e.type === 'WallSlam') add(e.defender, e.damage, e.point);
    else if (e.type === 'DaggerHit') add(e.defender, e.damage, e.point);
    else if (e.type === 'SoldierHit' && e.damage > 0) out.push({ point: e.point, amount: e.damage, mine: false });
    else if (e.type === 'ChainKnockdown') add(e.fighter, e.damage, e.point);
    else if (e.type === 'Land') add(e.fighter, e.damage, undefined);
  }
  return out;
}

/** A Damage Number's text: the damage rounded (at least 1), with a "!" after a Heavy Blow's. */
export function damageText(n: Pick<DamageNumber, 'amount' | 'heavy'>): string {
  return `${Math.max(1, Math.round(n.amount))}${n.heavy ? '!' : ''}`;
}

/** Metres over where the fallen lay (`XpGained.at`, on the ground) that its "+N XP" starts. */
const XP_HEIGHT = 1.6;

/** The "+N XP" floats this Tick's Match events call for, in event order (`XpGained` above zero). */
export function xpNumbersFor(events: readonly MatchEvent[]): { readonly point: Point; readonly text: string }[] {
  return events.flatMap((e) => (e.type === 'XpGained' && e.amount > 0 ? [{ point: { x: e.at.x, y: e.at.y + XP_HEIGHT, z: e.at.z }, text: `+${Math.round(e.amount)} XP` }] : []));
}

/** Metres over a combining Player's feet (`ItemCombined.at`) that its float starts. */
const FORGE_HEIGHT = 2;

/** A combine's float: where, what it says, its classes, and its colour (`--grade-colour`, with the class `graded`) when it has one. */
export interface ForgeFloat {
  readonly point: Point;
  readonly text: string;
  readonly className: string;
  readonly colour?: string;
}

/** The float one combine calls for (`ItemCombined`): the new Grade ("+4!", in its colour), "Enchanted!", "Raised!", or "Shattered" when both items were lost. */
export function forgeFloat(e: ItemCombinedEvent): ForgeFloat {
  const point = { x: e.at.x, y: e.at.y + FORGE_HEIGHT, z: e.at.z };
  if (!e.result) return { point, text: 'Shattered', className: 'damage-number forge failed' };
  if (e.enchant) return { point, text: e.socket !== undefined ? 'Raised!' : 'Enchanted!', className: 'damage-number forge enchanted' };
  const colour = gradeCss(e.result.grade);
  return { point, text: `${gradeBadge(e.result.grade) ?? 'Made'}!`, className: `damage-number forge${colour ? ' graded' : ''}`, ...(colour && { colour }) };
}

/** The floats this Tick's combines call for (`ItemCombined`), in event order (`forgeFloat`). */
export function forgeFloatsFor(events: readonly MatchEvent[]): ForgeFloat[] {
  return events.flatMap((e) => (e.type === 'ItemCombined' ? [forgeFloat(e)] : []));
}

interface Live {
  readonly el: HTMLElement;
  readonly point: Point;
  age: number;
  /** An XP float: shown even with damage numbers off. */
  readonly xp?: boolean;
}

export class DamageNumbers {
  readonly root = document.createElement('div');
  private live: Live[] = [];
  private lastTick = -Infinity;

  constructor(container: HTMLElement) {
    this.root.className = 'damage-numbers';
    container.append(this.root);
  }

  /** After each Tick's step: spawns that Tick's numbers (once per Tick), and its "+N XP" from the Match's `events`. */
  onTick(tick: number, duel: Pick<SimState, 'events' | 'fighters'>, me: number, events: readonly MatchEvent[] = []): void {
    if (tick <= this.lastTick) return;
    this.lastTick = tick;
    for (const n of xpNumbersFor(events)) this.spawn('damage-number xp', n.text, n.point, true);
    for (const n of forgeFloatsFor(events)) this.spawn(n.className, n.text, n.point, true, n.colour);
    if (damageNumbersEnabled()) for (const n of damageNumbersFor(duel.events, duel.fighters, me)) this.spawn(n.mine ? 'damage-number mine' : 'damage-number', damageText(n), n.point);
    while (this.live.length > MAX_LIVE) this.live.shift()!.el.remove();
  }

  /**
   * Floats a combine's result now (`forgeFloat`): the inventory screen holds back the local Player's own until its forge shows the result, so the float
   * does not tell it first (`InventoryScreen.holdsForge`).
   */
  forge(e: ItemCombinedEvent): void {
    const n = forgeFloat(e);
    this.spawn(n.className, n.text, n.point, true, n.colour);
  }

  private spawn(className: string, text: string, point: Point, xp = false, colour?: string): void {
    const el = document.createElement('div');
    el.className = className;
    if (colour) el.style.setProperty('--grade-colour', colour);
    el.textContent = text;
    el.hidden = true;
    this.root.append(el);
    this.live.push({ el, point, age: 0, ...(xp && { xp }) });
  }

  /** The loop jumped (a new Match, a Final Blow Shot): drop what floats and read from `tick` on. */
  seek(tick: number): void {
    this.lastTick = tick;
    this.clear();
  }

  /** Each frame, `seconds` of play (0 while paused): ages and places the numbers; `project` is `Renderer.toScreen`. */
  update(seconds: number, project: (p: Point) => { x: number; y: number } | null): void {
    const show = damageNumbersEnabled();
    this.live = this.live.filter((n) => {
      n.age += seconds;
      if (n.age >= (n.xp ? XP_LIFE : LIFE) || (!show && !n.xp)) {
        n.el.remove();
        return false;
      }
      const t = n.age / (n.xp ? XP_LIFE : LIFE);
      const at = project({ x: n.point.x, y: n.point.y + RISE * (1 - (1 - t) * (1 - t)), z: n.point.z });
      n.el.hidden = !at;
      if (at) {
        n.el.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px) translate(-50%, -100%)`;
        n.el.style.opacity = String(t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4);
      }
      return true;
    });
  }

  clear(): void {
    for (const n of this.live) n.el.remove();
    this.live = [];
  }

  dispose(): void {
    this.root.remove();
  }
}
