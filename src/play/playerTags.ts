/**
 * The Players' name tags in an online Battle (docs/plans/big-battle.md, Stage 7): a tag floating over each other Player's
 * Fighter in their army's colour, since a Player who took over a Soldier looks like every other soldier. Render only: it
 * reads the Match state each frame (`playerMarkers`, the same marks as the minimap's) and never moves anything. The local
 * Player has no tag, and neither has one who left (its Fighter is an AI's now) or one who has fallen and waits to take over.
 * An online Delver Run (docs/plans/delver.md, Stage 8) tags its party's other Players the same way, from `partyMarkers`.
 * The coloured line along a tag's bottom edge is its Fighter's HP, as a share of its max HP (the HUD shows no bar for a tagged ally).
 * Above the tag of a Player with their inventory screen open, a line says what they do there (`ACTIVITY_LABELS`), so the others know why they stand still.
 */
import { lerp } from '../math';
import type { SimState } from '../sim';
import type { Activity } from '../net';
import { playerMarkers, type PlayerMarker } from '../render/minimap';

/** Metres above a Fighter's feet that its tag floats. */
const TAG_HEIGHT = 2.35;

/** What a tag says of a Player on their inventory screen. */
export const ACTIVITY_LABELS: Readonly<Record<Activity, string>> = {
  Items: 'In inventory',
  Moving: 'Moving an item',
  Combining: 'Combining items',
  Upgrades: 'Choosing upgrades',
};

export const PLAYER_TAGS_CSS = `
.player-tags { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
.player-tag { position: absolute; left: 0; top: 0; padding: 0.05rem 0.4rem; font-size: 1.15rem; line-height: 1.1rem; white-space: nowrap; background: #0d0a14; color: #fff; border-bottom: calc(var(--px) * 2) solid #3a3346; font-family: var(--font-body); text-shadow: var(--px) var(--px) 0 #000; will-change: transform; }
.player-tag::after { content: ''; position: absolute; left: 0; bottom: calc(var(--px) * -2); height: calc(var(--px) * 2); width: calc(var(--hp, 1) * 100%); background: var(--army); }
.player-tag-doing { position: absolute; left: 50%; bottom: 100%; margin-bottom: 0.15rem; transform: translateX(-50%); padding: 0.05rem 0.35rem; font-size: 1rem; line-height: 1rem; color: var(--gold-2); background: #0d0a14c0; }
`;

const css = (colour: number): string => `#${colour.toString(16).padStart(6, '0')}`;

export class PlayerTags {
  readonly root = document.createElement('div');
  private readonly tags: { readonly tag: HTMLElement; readonly name: HTMLElement; readonly doing: HTMLElement }[] = [];

  constructor(
    container: HTMLElement,
    /** Each army's colour, by team. */
    private readonly colours: readonly number[],
    /** Each Player's name by their Fighter slot (a Player's slot is its number's place in the Lineup). */
    private names: readonly (string | undefined)[],
  ) {
    this.root.className = 'player-tags';
    container.append(this.root);
  }

  /** The names, by Fighter slot, for the next Match. */
  setNames(names: readonly (string | undefined)[]): void {
    this.names = names;
  }

  /**
   * `previous`: the Tick before `state`, `alpha` of the way between them (the tags move as the Fighters are drawn). `marks`: the Players
   * tagged (default a Battle's, `playerMarkers`). `activityOf`: what the Player driving a Fighter does on their inventory screen, or null.
   */
  update(state: SimState, previous: SimState, me: number, alpha: number, project: (p: { x: number; y: number; z: number }) => { x: number; y: number } | null, marks: readonly PlayerMarker[] = playerMarkers(state, me), activityOf: (fighter: number) => Activity | null = () => null): void {
    while (this.tags.length < marks.length) {
      const tag = document.createElement('div');
      tag.className = 'player-tag';
      const name = document.createElement('span');
      const doing = document.createElement('div');
      doing.className = 'player-tag-doing';
      tag.append(name, doing);
      this.root.append(tag);
      this.tags.push({ tag, name, doing });
    }
    this.tags.forEach(({ tag, name: label, doing }, i) => {
      const mark = marks[i];
      const was = mark && previous.fighters[mark.fighter];
      const at =
        mark &&
        project({
          x: was ? lerp(was.position.x, mark.position.x, alpha) : mark.position.x,
          y: (was ? lerp(was.y, mark.position.y, alpha) : mark.position.y) + TAG_HEIGHT,
          z: was ? lerp(was.position.z, mark.position.z, alpha) : mark.position.z,
        });
      tag.hidden = !at;
      if (!mark || !at) return;
      const name = this.names[mark.fighter] ?? `Player ${mark.fighter + 1}`;
      if (label.textContent !== name) label.textContent = name;
      const activity = activityOf(mark.fighter);
      const words = activity ? ACTIVITY_LABELS[activity] : '';
      doing.hidden = !activity;
      if (doing.textContent !== words) doing.textContent = words;
      tag.style.setProperty('--army', css(this.colours[mark.team]!));
      tag.style.setProperty('--hp', mark.hp.toFixed(3));
      tag.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px) translate(-50%, -100%)`;
    });
  }

  dispose(): void {
    this.root.remove();
  }
}
