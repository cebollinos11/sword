/**
 * The forge: what the inventory screen shows over its panel (80% of it) from the press of Combine (or Enchant) to the result (docs/plans/item-grades.md, "Hammer
 * strikes"). The two items fly together, then take three hammer strikes the Player times: a ring closes on the anvil, and a press while it is inside the
 * gold band lands the strike (`judgeStrike`). Every strike must land: the first press off its time loses what was staked. With no press at all the ring
 * closes to nothing (`ringGone`) and the round starts over from the first strike: the three must land in one round. Each round is announced first. Either way the outcome goes
 * out once (`onStruck`, the Intent's `combine.missed`), and the Simulation's `ItemCombined` comes back for the reveal: the cracks seal in gold (kintsugi)
 * and the new item bursts out in its Grade's colour, or they split and the items shatter. Only then do the result's sound and float play
 * (`ForgeEffects.forged`). The strikes are judged here, on the Player's own screen and clock, so no latency or Rollback moves them.
 *
 * DOM (for scripts): `.inv-forge` in `.inv-forge-box` over the panel (`.inv-panel.forging`), `.striking` while the Player strikes (and `.readying` while a round is announced) with `data-strike` the one due (0 to 2),
 * `.forge-item` the two items, `.forge-ring-in` the closing ring and `.forge-band` its band, `.forge-cracks`, `.forge-words` its text (`.forge-title` and
 * `.forge-sub`); `.made` or `.lost` on `.inv-forge` once it is revealed.
 */
import type { ItemCombinedEvent } from '../sim';
import type { Grade } from '../tuning';
import type { SoundCue } from '../audio';
import { gradeBadge, gradeCss } from '../render/gradeColours';
import { gradeBadgeEl } from './gradeLook';
import { itemLabel, type CombineOutcome, type ItemView } from './inventoryView';
import { itemName } from './loot';

/** A hammer strike: when it is due (ms from its round's start), how long before that its ring appears, and how hard it is (0 to 1). */
export interface Strike {
  readonly at: number;
  readonly lead: number;
  readonly power: number;
}

/** A round's three strikes, after the time its announcement takes (`round`): each ring quicker than the last and each appearing only once the strike before it is over. */
export const STRIKES: readonly Strike[] = [
  { at: 2100, lead: 900, power: 0.35 },
  { at: 3000, lead: 650, power: 0.65 },
  { at: 3750, lead: 500, power: 1 },
];

/** The rest of the forge's beats, in ms. */
export const FORGE_TIMING = {
  /** The two items flying together. */
  gather: 320,
  /** From the last strike landed, or one missed, to the earliest reveal. */
  landed: 450,
  missed: 650,
  /** How long past that it waits for a result before giving up (the Simulation refused the combine: the Fighter was hit, say). */
  wait: 1500,
  /** How long the result shows. */
  made: 1300,
  lost: 1400,
};

/** A frame longer than this (a hitch, or the page hidden) holds the strikes' clock instead of running past a ring nobody saw. */
const LONGEST_FRAME = 200;

/**
 * What a press `ms` after the round's start does to `strike`, with a window of `windowMs` centred on it: null (its ring has not appeared: no press),
 * `early` or `late` (missed), or `hit`.
 */
export function judgeStrike(strike: Strike, ms: number, windowMs: number): 'early' | 'hit' | 'late' | null {
  if (ms < strike.at - strike.lead) return null;
  const off = ms - strike.at;
  return Math.abs(off) <= windowMs / 2 ? 'hit' : off < 0 ? 'early' : 'late';
}

/** The band's middle radius and the ring's as it appears, in the ring's SVG units. */
const BAND_RADIUS = 28;
const RING_RADIUS = 60;
/** The ring's radius `ms` after the round's start: closing evenly from `RING_RADIUS` to `BAND_RADIUS` at the strike, and on past it. */
export const ringRadius = (strike: Strike, ms: number): number => Math.max(1, BAND_RADIUS + ((RING_RADIUS - BAND_RADIUS) * (strike.at - ms)) / strike.lead);
/** When, in ms after the round's start, `strike`'s ring has closed to nothing: until then a press is too late, after it the round starts over. */
export const ringGone = (strike: Strike): number => strike.at + (strike.lead * BAND_RADIUS) / (RING_RADIUS - BAND_RADIUS);
/** The band's width: every radius the ring has inside the window. */
export const bandWidth = (strike: Strike, windowMs: number): number => ((RING_RADIUS - BAND_RADIUS) * windowMs) / strike.lead;

/** The colour a reveal shines in: the made item's Grade, an enchantment's violet, or none (both lost). */
export function forgeColour(e: ItemCombinedEvent): string | null {
  if (!e.result) return null;
  if (e.enchant) return ENCHANT_COLOUR;
  return gradeCss(e.result.grade) ?? '#ffffff';
}

const ENCHANT_COLOUR = '#c79bff';
/** The forge's heat while it builds: the same for every result, so it tells nothing. */
const HEAT_COLOUR = '#ffb347';

/** The Grade from which a made item gets the big finish (rays and a jolt): the old Legendary's. */
export const BIG_FINISH_GRADE = 3;

/** The reveal's words: the title (the made Grade, "+4!"; "Enchanted!", "Raised!", "Shattered") and what was made ("Longsword +4"), or what was lost. */
export function forgeWords(e: ItemCombinedEvent): { readonly title: string; readonly sub: string } {
  if (!e.result) return { title: 'Shattered', sub: e.socket !== undefined ? 'The Weapon and all its Relics are lost' : e.enchant ? 'The Weapon and the Relic are lost' : 'Both items are lost' };
  if (e.socket !== undefined) {
    const relic = e.result.enchants?.[e.socket];
    if (relic) return { title: 'Raised!', sub: itemName(relic) };
  }
  return { title: e.enchant ? 'Enchanted!' : `${gradeBadge(e.result.grade) ?? 'Made'}!`, sub: itemLabel(e.result.name, e.result.grade, e.result.enchants?.length ?? 0) };
}

/** What the forge does outside itself: plays a sound (its strikes), and shows a result everywhere else (its sound and float). */
export interface ForgeEffects {
  cue(cue: SoundCue): void;
  forged(e: ItemCombinedEvent): void;
}

/** The cracks, in two stages (after the second strike, then the third), on a 100 × 100 box over the items. */
const CRACKS: readonly (readonly string[])[] = [
  ['M50 6 L45 28 L56 42 L47 60', 'M45 28 L28 34 L18 30'],
  ['M47 60 L57 78 L51 96', 'M56 42 L75 49 L90 44', 'M47 60 L27 71 L14 84', 'M57 78 L72 88'],
];

/** How an item breaks: three shards' outlines (`clip-path`). */
const SHARDS: readonly string[] = [
  'polygon(0 0, 55% 0, 45% 45%, 0 60%)',
  'polygon(55% 0, 100% 0, 100% 55%, 50% 62%, 45% 45%)',
  'polygon(0 60%, 45% 45%, 50% 62%, 100% 55%, 100% 100%, 0 100%)',
];

export const FORGE_CSS = `
.inv-forge-box { position: absolute; box-sizing: border-box; overflow: hidden; z-index: 2; color: #fff; background: #120c08; border: calc(var(--px) * 2) solid #6a4a20;
  box-shadow: 0 0 0 calc(var(--px) * 2) #000; font: 1.3rem/1.15 var(--font-body); user-select: none; }
.inv-forge { position: relative; width: 100%; height: 100%; --heat: 0; --forge-colour: ${HEAT_COLOUR}; }
/* A point the forge is drawn round, at its own small size, scaled up to fill the box. */
.forge-anvil { position: absolute; left: 50%; top: 42%; width: 0; height: 0; transform: scale(var(--forge-scale, 1)); }
.forge-timing { position: absolute; left: 50%; top: 50%; width: 7.2rem; height: 7.2rem; margin: -3.6rem 0 0 -3.6rem; overflow: visible; pointer-events: none; z-index: 1; }
.inv-forge:not(.striking) .forge-timing:not(.off) { display: none; }
.forge-timing circle { fill: none; }
.forge-band { stroke: #ffd56a; stroke-opacity: 0.45; }
.forge-ring-in { stroke: #fff; stroke-width: 2.4; filter: drop-shadow(0 0 2px #000); }
.forge-timing.off .forge-ring-in { stroke: #ff5a3d; }
.forge-heat { position: absolute; left: 50%; top: 50%; width: 7rem; height: 7rem; margin: -3.5rem 0 0 -3.5rem; border-radius: 50%; pointer-events: none;
  background: radial-gradient(circle, var(--forge-colour) 0%, transparent 62%); opacity: calc(var(--heat) * 0.75); transition: opacity 180ms, background 120ms; }
.inv-forge.holding .forge-heat { animation: forge-breathe 0.5s ease-in-out infinite alternate; }
.forge-item { position: absolute; left: 50%; top: 50%; width: 2.6rem; height: 2.6rem; margin: -1.3rem 0 0 -1.3rem; filter: drop-shadow(0 0 0.25rem #000); }
.forge-item .inv-icon { width: 100%; height: 100%; }
.inv-forge.holding .forge-item { animation: forge-tremble 90ms linear infinite; }
.forge-cracks { position: absolute; left: 50%; top: 50%; width: 3.4rem; height: 3.4rem; margin: -1.7rem 0 0 -1.7rem; overflow: visible; pointer-events: none; }
.forge-cracks path { fill: none; stroke: #fff3c4; stroke-width: 3.2; stroke-linecap: round; stroke-linejoin: round; stroke-dasharray: 1; stroke-dashoffset: 1;
  filter: drop-shadow(0 0 2px ${HEAT_COLOUR}); transition: stroke-dashoffset 160ms ease-out, stroke 200ms, stroke-width 200ms; }
.forge-cracks path.on { stroke-dashoffset: 0; }
.inv-forge.made .forge-cracks path { stroke: #ffd56a; stroke-width: 4.5; filter: drop-shadow(0 0 3px #ffd56a); }
.inv-forge.lost .forge-cracks path { stroke: #ff5a3d; stroke-width: 6; }
.forge-flash { position: absolute; left: 50%; top: 50%; width: 8rem; height: 8rem; margin: -4rem 0 0 -4rem; border-radius: 50%; pointer-events: none;
  background: radial-gradient(circle, #fff 0%, #fff8 22%, transparent 60%); opacity: 0; }
.forge-flash.go { animation: forge-flash 220ms ease-out; }
.forge-flash.big { animation: forge-flash 520ms ease-out; }
.forge-spark { position: absolute; left: 50%; top: 50%; width: 0.3rem; height: 0.3rem; margin: -0.15rem 0 0 -0.15rem; pointer-events: none; background: var(--spark, #ffe08a);
  box-shadow: 0 0 0.3rem var(--spark, #ffb347); }
.forge-ring { position: absolute; left: 50%; top: 50%; width: 3rem; height: 3rem; margin: -1.5rem 0 0 -1.5rem; border: 0.25rem solid var(--forge-colour); border-radius: 50%;
  pointer-events: none; animation: forge-ring 650ms ease-out forwards; }
.forge-rays { position: absolute; left: 50%; top: 50%; width: 12rem; height: 12rem; margin: -6rem 0 0 -6rem; pointer-events: none; border-radius: 50%;
  background: repeating-conic-gradient(from 0deg, var(--forge-colour) 0deg 6deg, transparent 6deg 24deg);
  -webkit-mask: radial-gradient(circle, #000 10%, transparent 68%); mask: radial-gradient(circle, #000 10%, transparent 68%); animation: forge-rays 1.3s ease-out forwards; }
.forge-result { position: absolute; left: 50%; top: 50%; width: 3rem; height: 3rem; margin: -1.5rem 0 0 -1.5rem; filter: drop-shadow(0 0 0.5rem var(--forge-colour));
  animation: forge-pop 480ms cubic-bezier(0.2, 1.6, 0.4, 1) both; }
.forge-result .inv-icon { width: 100%; height: 100%; }
.forge-shard { position: absolute; left: 50%; top: 50%; width: 2.6rem; height: 2.6rem; margin: -1.3rem 0 0 -1.3rem; pointer-events: none; filter: grayscale(0.6) brightness(0.8); }
.forge-shard .inv-icon { width: 100%; height: 100%; }
.forge-smoke { position: absolute; left: 50%; top: 50%; width: 1.6rem; height: 1.6rem; margin: -0.8rem 0 0 -0.8rem; border-radius: 50%; pointer-events: none;
  background: radial-gradient(circle, #8a8496 0%, transparent 70%); }
.forge-words { position: absolute; left: 1rem; right: 1rem; top: 84%; display: flex; flex-direction: column; align-items: center; gap: 0.2rem; text-align: center; transform: translateY(-30%); }
.forge-title { font-size: 2.2rem; color: #ffd9a0; }
.forge-sub { font-size: 1.3rem; color: var(--muted); }
.inv-forge.striking .forge-sub { color: #ffe2a8; }
.inv-forge.readying .forge-title { font-size: 2.8rem; color: #ffd56a; animation: forge-title 420ms cubic-bezier(0.2, 1.6, 0.4, 1) both; }
.inv-forge.made .forge-title, .inv-forge.lost .forge-title { font-size: 2.8rem; animation: forge-title 420ms cubic-bezier(0.2, 1.6, 0.4, 1) both; }
.inv-forge.made .forge-title { color: var(--forge-colour); text-shadow: 0 0 0.5rem var(--forge-colour), var(--px) var(--px) 0 #000; }
.inv-forge.made .forge-sub { color: #fff; }
.inv-forge.lost .forge-title { color: #b0a8c0; }
.inv-panel.forging .inv-slot, .inv-panel.forging .inv-bin, .inv-panel.forging .inv-sheet, .inv-panel.forging .inv-section, .inv-panel.forging .inv-zone-head, .inv-panel.forging .inv-equip, .inv-panel.forging .inv-who, .inv-panel.forging .inv-help, .inv-panel.forging .inv-tabs {
  opacity: 0.4; transition: opacity 300ms; }
.inv-panel.forging .inv-slot.staged, .inv-panel.forging .inv-combine { opacity: 0.15; }
.forge-jolt { animation: forge-jolt 380ms ease-out; }
@keyframes forge-flash { from { opacity: 0.85; } to { opacity: 0; } }
@keyframes forge-breathe { from { opacity: calc(var(--heat) * 0.5); } to { opacity: calc(var(--heat) * 0.95); } }
@keyframes forge-tremble { 0%, 100% { transform: translate(0, 0); } 25% { transform: translate(0.06rem, -0.05rem); } 50% { transform: translate(-0.05rem, 0.06rem); } 75% { transform: translate(0.05rem, 0.05rem); } }
@keyframes forge-ring { from { transform: scale(0.3); opacity: 1; } to { transform: scale(3); opacity: 0; } }
@keyframes forge-rays { 0% { opacity: 0; transform: rotate(0deg) scale(0.4); } 25% { opacity: 0.8; } 100% { opacity: 0; transform: rotate(50deg) scale(1.1); } }
@keyframes forge-pop { from { transform: scale(0.2); opacity: 0; } to { transform: scale(1); opacity: 1; } }
@keyframes forge-title { from { transform: scale(0.5); opacity: 0; } to { transform: scale(1); opacity: 1; } }
@keyframes forge-jolt { 0%, 100% { transform: translate(0, 0); } 15% { transform: translate(-0.35rem, 0.15rem); } 35% { transform: translate(0.3rem, -0.15rem); } 55% { transform: translate(-0.2rem, 0.1rem); } 75% { transform: translate(0.1rem, 0); } }
@media (prefers-reduced-motion: reduce) {
  .inv-forge.readying .forge-title, .inv-forge.holding .forge-item, .inv-forge.holding .forge-heat, .forge-jolt, .forge-rays { animation: none; }
}
`;

const el = (className: string, text?: string): HTMLElement => {
  const node = document.createElement('div');
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/** An item's icon in a box of `className`. */
function iconBox(className: string, item: Pick<ItemView, 'icon'>, grade: Grade = 1): HTMLElement {
  const box = el(className);
  const icon = document.createElement('span');
  icon.className = 'inv-icon';
  icon.innerHTML = item.icon;
  box.append(icon);
  // Its Grade's "+N" badge in the corner (none at Grade 1).
  const badge = gradeBadgeEl(grade);
  if (badge) box.append(badge);
  return box;
}

/** `node.animate`, where there is one (not in a test's DOM). */
function animate(node: Element, frames: Keyframe[], options: KeyframeAnimationOptions): void {
  if (typeof node.animate === 'function') node.animate(frames, options);
}

/** Replays a CSS animation by class `name` on `node`. */
function replay(node: HTMLElement, name: string): void {
  node.classList.remove(name);
  void node.offsetWidth;
  node.classList.add(name);
}

/** What the forge was given: the two items, from where they flew (their Combine slots, on screen), and what pressing made of them. */
export interface ForgeInput {
  readonly items: readonly [ItemView, ItemView];
  /** The Combine slots' rects as the button was pressed, and the box's: the items fly from there. */
  readonly from: readonly [DOMRect | null, DOMRect | null];
  readonly outcome: CombineOutcome;
  readonly reducedMotion: boolean;
}

/** How a forge ended: with the item made (where the screen marks it new), lost, or given up waiting. */
export type ForgeEnd = { readonly kind: 'made'; readonly outcome: CombineOutcome; readonly colour: string } | { readonly kind: 'lost' } | { readonly kind: 'cold' };

export class ForgeShow {
  readonly root = el('inv-forge');
  /** The result, once the Simulation's event came (`take`). */
  private result: ItemCombinedEvent | null = null;
  private revealed = false;
  private ended = false;
  private readonly timers: ReturnType<typeof setTimeout>[] = [];
  /** The strike due (an index into `STRIKES`), while the Player strikes. */
  private due = 0;
  /** How much the anvil is scaled up (`fit`): a distance on screen is this many times one drawn in it. */
  private scale = 1;
  private strikingNow = false;
  /** When the round began, on `performance.now`'s clock (an event's `timeStamp` is on it too), and the last frame drawn. */
  private started = 0;
  private lastFrame = 0;
  private frame = 0;
  /** The earliest reveal, once the strikes are over. */
  private revealAt = Infinity;
  private readonly timingSvg: SVGSVGElement;
  private readonly band: SVGCircleElement;
  private readonly ring: SVGCircleElement;
  private readonly anvil = el('forge-anvil');
  private readonly heat = el('forge-heat');
  private readonly flash = el('forge-flash');
  private readonly title: HTMLElement;
  private readonly sub: HTMLElement;
  private readonly cracks: SVGSVGElement;
  private readonly items: HTMLElement[];

  /** `onStruck`: the strikes are over, all landed or one `missed` (once, and never when the forge goes cold first). `onEnd`: the show is over, and the inventory may be drawn again. */
  constructor(
    private readonly input: ForgeInput,
    private readonly effects: ForgeEffects,
    private readonly onStruck: (missed: boolean) => void,
    private readonly onEnd: (end: ForgeEnd) => void,
  ) {
    const { outcome } = input;
    this.items = input.items.map((item) => iconBox('forge-item', item, item.grade));
    this.cracks = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.cracks.setAttribute('class', 'forge-cracks');
    this.cracks.setAttribute('viewBox', '0 0 100 100');
    CRACKS.forEach((stage, k) =>
      stage.forEach((d) => {
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', d);
        path.setAttribute('pathLength', '1');
        path.dataset.stage = String(k);
        this.cracks.append(path);
      }),
    );
    this.timingSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.timingSvg.setAttribute('class', 'forge-timing');
    this.timingSvg.setAttribute('viewBox', '-60 -60 120 120');
    this.band = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    this.band.setAttribute('class', 'forge-band');
    this.band.setAttribute('r', String(BAND_RADIUS));
    this.ring = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    this.ring.setAttribute('class', 'forge-ring-in');
    this.timingSvg.append(this.band, this.ring);
    this.anvil.append(this.heat, ...this.items, this.cracks, this.flash, this.timingSvg);
    this.title = el('forge-title', outcome.verb === 'Enchant' ? 'Enchanting…' : outcome.verb === 'Raise' ? 'Raising…' : 'Forging…');
    this.sub = el('forge-sub');
    const words = el('forge-words');
    words.append(this.title, this.sub);
    this.root.append(this.anvil, words);
  }

  /** Starts the show, once `root` is in the page (the items fly from where their Combine slots were). */
  start(): void {
    this.fit();
    this.gather();
    this.lastFrame = performance.now();
    this.strikingNow = true;
    this.root.classList.add('striking');
    this.round(`Land ${STRIKES.length} strikes in a row`);
    this.draw();
  }

  /** Whether the Player is still striking: nothing has been sent, and the items are not yet lost or made. */
  get striking(): boolean {
    return this.strikingNow && !this.ended;
  }

  /** Whether the show is still waiting for its result. */
  get waiting(): boolean {
    return !this.ended && this.result === null;
  }

  /** The Player pressed, at `time` on `performance.now`'s clock (an event's `timeStamp`). */
  press(time: number): void {
    if (!this.striking) return;
    const strike = STRIKES[this.due]!;
    const verdict = judgeStrike(strike, time - this.started, this.input.outcome.windowMs);
    if (verdict === null) return;
    if (verdict !== 'hit') return this.miss(verdict);
    this.strike(strike.power, this.due);
    this.due++;
    if (this.due < STRIKES.length) this.ready();
    else {
      this.struck(false, FORGE_TIMING.landed);
      this.hold();
    }
  }

  /** The Simulation would no longer combine the two (the Fighter was hit, or an item moved): the forge goes cold and nothing is lost. */
  interrupt(): void {
    if (!this.striking) return;
    this.strikingNow = false;
    this.root.classList.remove('striking', 'readying');
    this.cold();
  }

  /** The Simulation's result came: kept until the reveal (now, if its time has passed). */
  take(e: ItemCombinedEvent): void {
    if (this.ended || this.result) return;
    this.result = e;
    if (performance.now() >= this.revealAt) this.reveal();
  }

  /**
   * The screen closed: the result, if known and not yet shown, plays its sound and float now; nothing more is drawn. Walking away after the first strike
   * is a miss (else a bad start could be taken back); before it, nothing is lost.
   */
  stop(): void {
    if (this.ended) return;
    const left = this.strikingNow && this.due > 0;
    this.ended = true;
    this.clear();
    if (left) this.onStruck(true);
    if (this.result && !this.revealed) this.effects.forged(this.result);
  }

  /** A round of strikes begins, from the first, announced with `why` until its first ring appears: the items as they were, uncracked and cold. */
  private round(why: string): void {
    this.due = 0;
    this.started = performance.now();
    this.ready();
    this.root.classList.add('readying');
    this.title.textContent = 'Get ready!';
    this.sub.textContent = why;
    this.root.style.setProperty('--heat', '0');
    for (const path of this.cracks.querySelectorAll('path')) path.classList.remove('on');
  }

  /** The strike due, named, its band as wide as its window. */
  private ready(): void {
    this.root.dataset.strike = String(this.due);
    this.title.textContent = `Strike ${this.due + 1} of ${STRIKES.length}`;
    this.sub.textContent = 'Click or Space as the ring meets the gold band';
    this.band.setAttribute('stroke-width', String(bandWidth(STRIKES[this.due]!, this.input.outcome.windowMs)));
  }

  /** Every frame while the Player strikes: the ring where the clock says, or, closed to nothing with no press, a new round. */
  private draw(): void {
    if (!this.striking) return;
    const now = performance.now();
    if (now - this.lastFrame > LONGEST_FRAME) this.started += now - this.lastFrame;
    this.lastFrame = now;
    if (now - this.started >= ringGone(STRIKES[this.due]!)) {
      const lost = this.due > 0;
      this.effects.cue({ sound: 'ForgeRestart', lost });
      this.round(lost ? 'You let a ring by: all the strikes again' : `Land ${STRIKES.length} strikes in a row`);
    }
    const strike = STRIKES[this.due]!;
    const ms = now - this.started;
    // The first ring appears: the announcement gives way to the strike.
    if (ms >= strike.at - strike.lead && this.root.classList.contains('readying')) {
      this.root.classList.remove('readying');
      this.ready();
    }
    this.ring.style.visibility = ms < strike.at - strike.lead ? 'hidden' : 'visible';
    this.ring.setAttribute('r', String(ringRadius(strike, ms)));
    this.frame = requestAnimationFrame(() => this.draw());
  }

  /** A strike off its time: the ring stays, red, where it was; what was staked is lost. */
  private miss(why: 'early' | 'late'): void {
    this.effects.cue({ sound: 'ForgeStrike', power: 0 });
    this.timingSvg.classList.add('off');
    this.title.textContent = why === 'early' ? 'Too early!' : 'Too late!';
    this.sub.textContent = '';
    this.struck(true, FORGE_TIMING.missed);
  }

  /** The strikes are over: the outcome goes out, and the result is shown in `pause` ms at the earliest. */
  private struck(missed: boolean, pause: number): void {
    this.strikingNow = false;
    this.root.classList.remove('striking', 'readying');
    this.revealAt = performance.now() + pause;
    this.at(pause, () => this.tryReveal());
    this.at(pause + FORGE_TIMING.wait, () => {
      if (!this.revealed) this.cold();
    });
    this.onStruck(missed);
  }

  private at(ms: number, act: () => void): void {
    this.timers.push(setTimeout(() => {
      if (!this.ended) act();
    }, ms));
  }

  private clear(): void {
    if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.frame);
    for (const t of this.timers) clearTimeout(t);
    this.timers.length = 0;
  }

  /** The forge scaled up to fill its box: a ring as it appears takes most of the room above the words. */
  private fit(): void {
    const { width, height } = this.root.getBoundingClientRect();
    const ring = 7.6 * parseFloat(getComputedStyle(document.documentElement).fontSize);
    this.scale = Math.max(0.5, Math.min(width, height * 0.8) / ring);
    this.root.style.setProperty('--forge-scale', String(this.scale));
  }

  /** The two items fly from their Combine slots to the anvil, side by side and overlapping. */
  private gather(): void {
    const centre = this.anvil.getBoundingClientRect();
    const cx = centre.left + centre.width / 2;
    const cy = centre.top + centre.height / 2;
    this.items.forEach((item, k) => {
      const side = k === 0 ? -1 : 1;
      const rest = `translate(${side * 0.45}rem, 0) rotate(${side * 8}deg)`;
      item.style.transform = rest;
      const from = this.input.from[k];
      if (!from || this.input.reducedMotion) return;
      const dx = (from.left + from.width / 2 - cx) / this.scale;
      const dy = (from.top + from.height / 2 - cy) / this.scale;
      animate(item, [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: `translate(${dx * 0.3}px, ${dy * 0.3 - 10}px) rotate(${side * -10}deg)`, offset: 0.6 }, { transform: rest }], {
        duration: FORGE_TIMING.gather,
        easing: 'cubic-bezier(0.5, 0, 0.75, 0)',
      });
    });
  }

  /** A hammer strike: its sound, a flash, sparks, the box jolted, the heat higher, and cracks after the first. */
  private strike(power: number, k: number): void {
    this.effects.cue({ sound: 'ForgeStrike', power });
    this.root.style.setProperty('--heat', String(0.25 + 0.75 * power));
    if (!this.input.reducedMotion) replay(this.flash, 'go');
    this.sparks(Math.round(5 + 9 * power), HEAT_COLOUR, 1.4 + 1.6 * power);
    const box = this.root.parentElement ?? this.root;
    const a = 1 + 3 * power;
    animate(box, [{ transform: 'translate(0, 0)' }, { transform: `translate(${-a}px, ${a * 0.6}px)` }, { transform: `translate(${a * 0.7}px, ${-a * 0.4}px)` }, { transform: 'translate(0, 0)' }], { duration: 140 + 80 * power });
    // The items flinch under the hammer.
    for (const item of this.items) {
      const rest = item.style.transform;
      animate(item, [{ transform: `${rest} scale(1, ${1 - 0.18 * power})` }, { transform: rest }], { duration: 160, easing: 'ease-out' });
    }
    // The cracks spread with the last strikes.
    const stage = k - (STRIKES.length - CRACKS.length);
    for (const path of this.cracks.querySelectorAll<SVGPathElement>('path')) if (Number(path.dataset.stage) <= stage) path.classList.add('on');
  }

  /** The breath before the reveal: all still but a tremble, the heat pulsing. */
  private hold(): void {
    this.root.classList.add('holding');
    this.title.textContent = '…';
    this.sub.textContent = `→ ${this.input.outcome.label}`;
  }

  private tryReveal(): void {
    if (this.result) this.reveal();
  }

  /** The result shown: made (the cracks sealed in gold, the new item bursting out) or lost (the items shattering). */
  private reveal(): void {
    const e = this.result;
    if (!e || this.revealed || this.ended) return;
    this.revealed = true;
    this.clear();
    this.root.classList.remove('holding');
    this.timingSvg.classList.remove('off');
    this.effects.forged(e);
    const words = forgeWords(e);
    this.title.textContent = words.title;
    this.sub.textContent = words.sub;
    const colour = forgeColour(e);
    if (colour) this.made(e, colour);
    else this.lost();
  }

  private made(e: ItemCombinedEvent, colour: string): void {
    this.root.style.setProperty('--forge-colour', colour);
    this.root.style.setProperty('--heat', '1');
    this.root.classList.add('made');
    replay(this.flash, 'big');
    // The weapon enchanted, or the item a Grade higher: either way, the first's icon (a Weapon's, when enchanting).
    const shown = e.enchant ? this.input.items.find((i) => i.kind === 'weapon') ?? this.input.items[0] : this.input.items[0];
    const result = iconBox('forge-result', shown, e.result?.grade ?? 1);
    const ring = el('forge-ring');
    this.anvil.append(ring, result);
    if (e.result && e.result.grade >= BIG_FINISH_GRADE && !e.enchant) {
      this.anvil.prepend(el('forge-rays'));
      this.jolt();
    }
    for (const item of this.items) animate(item, [{ opacity: 1 }, { opacity: 0, transform: `${item.style.transform} scale(0.4)` }], { duration: 200, fill: 'forwards' });
    animate(this.cracks, [{ opacity: 1 }, { opacity: 1, offset: 0.5 }, { opacity: 0 }], { duration: 700, fill: 'forwards' });
    this.sparks(22, colour, 4);
    this.at(FORGE_TIMING.made, () => this.end({ kind: 'made', outcome: this.input.outcome, colour }));
  }

  private lost(): void {
    this.root.classList.add('lost');
    this.root.style.setProperty('--heat', '0');
    this.jolt();
    // A beat for the cracks to split red, then the items fly apart in shards, and smoke.
    this.timers.push(setTimeout(() => {
      if (this.ended) return;
      for (const [k, item] of this.items.entries()) {
        const view = this.input.items[k]!;
        const rest = item.style.transform;
        item.style.visibility = 'hidden';
        SHARDS.forEach((clip, s) => {
          const shard = iconBox('forge-shard', view);
          shard.style.clipPath = clip;
          shard.style.transform = rest;
          this.anvil.append(shard);
          const dx = (k === 0 ? -1 : 1) * (12 + s * 9 + Math.random() * 10);
          const up = -(10 + Math.random() * 14);
          const spin = (Math.random() - 0.5) * 140;
          animate(shard, [{ transform: rest, opacity: 1 }, { transform: `${rest} translate(${dx * 0.6}px, ${up}px) rotate(${spin * 0.5}deg)`, opacity: 1, offset: 0.35 }, { transform: `${rest} translate(${dx}px, 46px) rotate(${spin}deg)`, opacity: 0 }], {
            duration: 750 + s * 60,
            easing: 'cubic-bezier(0.3, 0, 0.7, 1)',
            fill: 'forwards',
          });
        });
      }
      animate(this.cracks, [{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' });
      for (let i = 0; i < 4; i++) {
        const smoke = el('forge-smoke');
        this.anvil.append(smoke);
        const dx = (Math.random() - 0.5) * 40;
        animate(smoke, [{ transform: 'scale(0.4)', opacity: 0.8 }, { transform: `translate(${dx}px, -26px) scale(${2.4 + Math.random()})`, opacity: 0 }], { duration: 900 + i * 120, easing: 'ease-out', fill: 'forwards' });
      }
      this.sparks(8, '#9a92a8', 2);
    }, 140));
    this.at(FORGE_TIMING.lost, () => this.end({ kind: 'lost' }));
  }

  /** No result came (the Simulation refused the combine): the forge goes cold, the items untouched. */
  private cold(): void {
    this.clear();
    this.root.classList.remove('holding');
    this.timingSvg.classList.remove('off');
    this.root.style.setProperty('--heat', '0');
    this.title.textContent = 'The forge went cold';
    this.sub.textContent = 'Nothing was combined';
    this.at(900, () => this.end({ kind: 'cold' }));
  }

  /** The whole forge jolted (an item of the top Grade made, or both lost). */
  private jolt(): void {
    const box = this.root.parentElement;
    if (box && !this.input.reducedMotion) replay(box, 'forge-jolt');
  }

  /** `n` sparks flying out of the anvil in `colour`, up to `reach` rem away. */
  private sparks(n: number, colour: string, reach: number): void {
    if (this.input.reducedMotion) return;
    for (let i = 0; i < n; i++) {
      const spark = el('forge-spark');
      spark.style.setProperty('--spark', colour);
      this.anvil.append(spark);
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.6;
      const dist = (0.5 + Math.random() * 0.5) * reach * 16;
      const x = Math.cos(angle) * dist;
      const y = Math.sin(angle) * dist;
      const duration = 300 + Math.random() * 300;
      animate(spark, [{ transform: 'translate(0, 0) scale(1)', opacity: 1 }, { transform: `translate(${x}px, ${y + dist * 0.35}px) scale(0.3)`, opacity: 0 }], { duration, easing: 'cubic-bezier(0.1, 0.7, 0.4, 1)', fill: 'forwards' });
      setTimeout(() => spark.remove(), duration + 50);
    }
  }

  private end(end: ForgeEnd): void {
    if (this.ended) return;
    this.ended = true;
    this.clear();
    this.onEnd(end);
  }
}
