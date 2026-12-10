/**
 * The choice of what a Player comes back as, drawn as a row of cards over the HUD (render only): a fallen Player in a Battle chooses its Troop
 * (`troopCards`, `battleHud.ts`), a watching Delver traitor the enemy type it takes over next (`traitorCards`, `traitorChoice.ts`). Each card
 * shows a picture of the Soldier (its impostor's, `portraitImage`: its Body and Weapon say what it is), its name and its key (a number key picks
 * it; a click or tap too), dimmed when none of it is left. The card for whichever is to hand shows a question mark.
 */

import type { ThrowableLook } from '../tuning';
import { throwableIcon } from './icons';

/**
 * One card of the choice: its key, the value it asks for (Intent `troop`), its name, how many are left (none: dimmed), whether it is the one
 * chosen, and its picture (a data URL; absent: none yet, or the card for whichever is to hand).
 */
export interface TroopCard {
  readonly key: string;
  readonly troop: number;
  readonly name: string;
  readonly left: number;
  readonly chosen: boolean;
  readonly image?: string;
  /** The Throwable the Soldier it gives carries, by its look, and its max HP (a traitor's cards; absent: not shown). */
  readonly throwable?: ThrowableLook;
  readonly maxHp?: number;
}

/**
 * The card a key picks from `cards` (`Digit1` to `Digit9` or the Numpad's: the card with that key, `0` the "any" card), or undefined for any
 * other key or none such.
 */
export function cardKey(code: string, cards: readonly TroopCard[]): TroopCard | undefined {
  const m = /^(?:Digit|Numpad)([0-9])$/.exec(code);
  return m ? cards.find((c) => c.key === m[1]) : undefined;
}

export const TROOP_CHOICE_CSS = `
.battle-troops { position: absolute; left: 50%; bottom: 5.5rem; transform: translateX(-50%); display: flex; flex-direction: column; align-items: center; gap: 0.4rem; pointer-events: auto; text-shadow: var(--px) var(--px) 0 #000; }
.battle-troops[hidden] { display: none; }
.battle-troops-title { font-size: 1.3rem; }
.battle-troops-row { display: flex; flex-wrap: wrap; justify-content: center; gap: 0.4rem; max-width: calc(100vw - 2rem); }
.battle-troop { position: relative; width: 6.5rem; padding: 0.3rem 0.3rem 0.25rem; background: var(--panel); border: calc(var(--px) * 2) solid #000; color: inherit; font: inherit; cursor: pointer; display: flex; flex-direction: column; align-items: center; gap: 0.15rem; box-shadow: inset var(--px) var(--px) 0 var(--line); }
.battle-troop-pic { width: 100%; height: 7rem; display: flex; align-items: flex-end; justify-content: center; background: radial-gradient(ellipse at 50% 85%, #ffffff14, transparent 70%); }
.battle-troop-pic img { max-width: 100%; max-height: 100%; image-rendering: pixelated; }
.battle-troop-pic.any { align-items: center; font-family: var(--font-display); font-size: 3rem; opacity: 0.7; }
.battle-troop-key { position: absolute; top: 0.15rem; left: 0.35rem; font-size: 1.2rem; }
.battle-troop b { font-size: 1.2rem; font-weight: 400; text-align: center; line-height: 1.05; }
.battle-troop-stats { display: flex; align-items: center; justify-content: center; gap: 0.35rem; font-size: 1rem; line-height: 1; }
.battle-troop-throwable { display: inline-flex; width: 1.3rem; height: 1.3rem; }
.battle-troop-throwable svg { width: 100%; height: 100%; }
.battle-troop-hp { color: #e86a5a; }
.battle-troops-pick { display: flex; align-items: center; gap: 0.5rem; font-size: 1.1rem; }
.battle-troops-pick[hidden] { display: none; }
.battle-troops-pick button { background: var(--panel); border: calc(var(--px) * 2) solid #000; color: inherit; font: inherit; cursor: pointer; padding: 0.1rem 0.5rem; box-shadow: inset var(--px) var(--px) 0 var(--line); }
.battle-troops-pick-label { min-width: 14rem; text-align: center; }
.battle-troops-pick.chosen .battle-troops-pick-label { color: #e8c547; }
.battle-troops-pick.seen .battle-troops-pick-label { color: #e86a5a; }
.battle-troop.chosen { border-color: #e8c547; box-shadow: inset var(--px) var(--px) 0 #e8c547; }
.battle-troop.chosen .battle-troop-key { color: #e8c547; }
.battle-troop.none { opacity: 0.45; }
@media (max-width: 640px) { .battle-troops { top: 6rem; bottom: auto; width: calc(100vw - 2rem); } .battle-troop { width: auto; flex: 1 1 22%; } .battle-troop-pic { height: 4.5rem; } }
`;

/** The cards, under a title, hidden while there is no choice to make; rebuilt only when they change. */
export class TroopChoice {
  readonly root = document.createElement('div');
  private readonly row = document.createElement('div');
  private drawn = '';
  /** A card was clicked or tapped: the value it asks for. */
  onPick: (troop: number) => void = () => {};
  /** The picker's ◀ or ▶ was clicked or tapped: -1 or 1. */
  onStep: (step: -1 | 1) => void = () => {};
  /** The picker under the cards (a Delver traitor's choice of the very Soldier): ◀, its line, ▶; hidden until `drawPick`. */
  private readonly pick = document.createElement('div');
  private readonly pickLabel = document.createElement('span');

  constructor(title: string) {
    this.root.className = 'battle-troops';
    this.root.hidden = true;
    const head = document.createElement('div');
    head.className = 'battle-troops-title';
    head.textContent = title;
    this.row.className = 'battle-troops-row';
    this.pick.className = 'battle-troops-pick';
    this.pick.hidden = true;
    this.pickLabel.className = 'battle-troops-pick-label';
    const arrow = (text: string, step: -1 | 1) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = text;
      b.addEventListener('click', () => this.onStep(step));
      return b;
    };
    this.pick.append(arrow('◀ Q', -1), this.pickLabel, arrow('E ▶', 1));
    this.root.append(head, this.row, this.pick);
  }

  /** Show the picker's line (null: hide it), marked as a Soldier chosen (`chosen`) or one the party sees (`seen`). */
  drawPick(line: string | null, state: 'none' | 'chosen' | 'seen' = 'none'): void {
    this.pick.hidden = line === null;
    if (line === null) return;
    if (this.pickLabel.textContent !== line) this.pickLabel.textContent = line;
    this.pick.classList.toggle('chosen', state === 'chosen');
    this.pick.classList.toggle('seen', state === 'seen');
  }

  /** Show `cards` (hidden for null). */
  draw(cards: readonly TroopCard[] | null): void {
    const drawn = cards ? cards.map((c) => `${c.key}|${c.troop}|${c.name}|${c.left > 0 ? 1 : 0}|${c.chosen ? 1 : 0}|${c.image?.length ?? 0}|${c.throwable ?? ''}|${c.maxHp ?? ''}`).join() : '';
    if (drawn === this.drawn) return;
    this.drawn = drawn;
    this.root.hidden = !cards;
    if (!cards) return;
    this.row.replaceChildren(
      ...cards.map((c) => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = `battle-troop${c.chosen ? ' chosen' : ''}${c.left === 0 ? ' none' : ''}`;
        card.title = c.name;
        const pic = document.createElement('div');
        pic.className = `battle-troop-pic${c.troop < 0 ? ' any' : ''}`;
        if (c.image) {
          const img = document.createElement('img');
          img.src = c.image;
          img.alt = c.name;
          pic.append(img);
        } else if (c.troop < 0) pic.textContent = '?';
        const key = document.createElement('span');
        key.className = 'battle-troop-key';
        key.textContent = c.key;
        const name = document.createElement('b');
        name.textContent = c.name;
        card.append(pic, key, name);
        if (c.throwable !== undefined || c.maxHp !== undefined) {
          const stats = document.createElement('span');
          stats.className = 'battle-troop-stats';
          if (c.throwable !== undefined) {
            const icon = document.createElement('span');
            icon.className = 'battle-troop-throwable';
            icon.title = c.throwable;
            icon.innerHTML = throwableIcon(c.throwable);
            stats.append(icon);
          }
          if (c.maxHp !== undefined) {
            const hp = document.createElement('span');
            hp.className = 'battle-troop-hp';
            hp.textContent = `${Math.ceil(c.maxHp - 1e-6)} HP`;
            stats.append(hp);
          }
          card.append(stats);
        }
        card.addEventListener('click', () => this.onPick(c.troop));
        return card;
      }),
    );
  }
}
