/**
 * The choice of what a Player comes back as, drawn as a row of cards over the HUD (render only): a fallen Player in a Battle chooses its Troop
 * (`troopCards`, `battleHud.ts`), a watching Delver traitor the enemy type it takes over next (`traitorCards`, `traitorChoice.ts`). Each card
 * has its key (a number key picks it), its name, its Weapon and how many are left; a click or tap picks it too.
 */

/** One card of the choice: its key, the value it asks for (Intent `troop`), its name and Weapon, how many are left, and whether it is the one chosen. */
export interface TroopCard {
  readonly key: string;
  readonly troop: number;
  readonly name: string;
  readonly weapon: string;
  readonly left: number;
  readonly chosen: boolean;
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
.battle-troop { min-width: 6.5rem; padding: 0.3rem 0.6rem; background: var(--panel); border: calc(var(--px) * 2) solid #000; color: inherit; font: inherit; text-align: left; cursor: pointer; display: flex; flex-direction: column; gap: 0.1rem; box-shadow: inset var(--px) var(--px) 0 var(--line); }
.battle-troop b { font-size: 1.3rem; font-weight: 400; }
.battle-troop span { font-size: 1.1rem; opacity: 0.8; }
.battle-troop.chosen { border-color: #e8c547; box-shadow: inset var(--px) var(--px) 0 #e8c547; }
.battle-troop.none { opacity: 0.45; }
@media (max-width: 640px) { .battle-troops { top: 6rem; bottom: auto; width: calc(100vw - 2rem); } .battle-troop { min-width: 0; flex: 1 1 28%; padding: 0.3rem 0.45rem; } }
`;

/** The cards, under a title, hidden while there is no choice to make; rebuilt only when they change. */
export class TroopChoice {
  readonly root = document.createElement('div');
  private readonly row = document.createElement('div');
  private drawn = '';
  /** A card was clicked or tapped: the value it asks for. */
  onPick: (troop: number) => void = () => {};

  constructor(title: string) {
    this.root.className = 'battle-troops';
    this.root.hidden = true;
    const head = document.createElement('div');
    head.className = 'battle-troops-title';
    head.textContent = title;
    this.row.className = 'battle-troops-row';
    this.root.append(head, this.row);
  }

  /** Show `cards` (hidden for null). */
  draw(cards: readonly TroopCard[] | null): void {
    const drawn = cards ? cards.map((c) => `${c.troop}|${c.name}|${c.left}|${c.chosen ? 1 : 0}`).join() : '';
    if (drawn === this.drawn) return;
    this.drawn = drawn;
    this.root.hidden = !cards;
    if (!cards) return;
    this.row.replaceChildren(
      ...cards.map((c) => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = `battle-troop${c.chosen ? ' chosen' : ''}${c.left === 0 ? ' none' : ''}`;
        const name = document.createElement('b');
        name.textContent = `${c.key} · ${c.name}`;
        const weapon = document.createElement('span');
        weapon.textContent = c.weapon;
        const left = document.createElement('span');
        left.textContent = c.left === 0 ? 'none left' : `${c.left} left`;
        card.append(name, weapon, left);
        card.addEventListener('click', () => this.onPick(c.troop));
        return card;
      }),
    );
  }
}
