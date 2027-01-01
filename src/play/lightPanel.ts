/**
 * TEMPORARY (to be taken out once the Delve's light is settled, with `lightValues.ts`): a panel of sliders and colours for how a Delver Floor is lit,
 * turned as you play, with an Export button that gives the changes as text. O opens it in a Match and frees the mouse; a click on the game takes the
 * mouse back and leaves the panel up. Also "Light Panel" in the Options and the in-game menu, for touch.
 */
import type { KitName } from '../render/delverLook';
import { button, h, hex } from './dom';
import { changes, controlsOf, defaultOf, exported, recall, remember, resetValues, setValue, valueOf, type Control, type Group } from './lightValues';

export const LIGHT_PANEL_KEY = 'KeyO';

const KIT_NAMES: Record<KitName, string> = { plain: 'this room', castle: 'Castle', palace: 'Palace', frostkeep: 'Frozen keep' };

const CSS = `
.light-panel { position: fixed; top: 8px; left: 8px; z-index: 50; box-sizing: border-box; width: min(290px, calc(100vw - 16px)); max-height: min(calc(100% - 16px), 640px); display: flex; flex-direction: column;
  background: #10131af0; color: #e8e8ee; font: 12px/1.3 system-ui, sans-serif; border: 1px solid #556; border-radius: 6px; pointer-events: auto; touch-action: pan-y; cursor: default; }
.light-panel[hidden] { display: none; }
.light-panel button { font: inherit; color: inherit; background: #2c3344; border: 1px solid #556; border-radius: 4px; padding: 5px 9px; cursor: pointer; }
.light-panel .lp-bar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 7px 8px; }
.light-panel .lp-fold { flex: 1; text-align: left; font-weight: 600; }
.light-panel.folded { width: auto; }
.light-panel.folded > :not(.lp-bar), .light-panel.folded .lp-note, .light-panel.folded .lp-fold ~ button { display: none; }
.light-panel .lp-body { overflow-y: auto; padding: 0 8px 6px; min-height: 0; }
.light-panel h4 { margin: 8px 0 3px; font-size: 12px; color: #ffcf70; }
.light-panel .lp-row { display: grid; grid-template-columns: 104px 1fr 40px 22px; gap: 5px; align-items: center; min-height: 25px; }
.light-panel .lp-row input { width: 100%; min-width: 0; margin: 0; }
.light-panel .lp-row input[type=color] { height: 21px; padding: 0; border: 1px solid #556; background: none; }
.light-panel .lp-row output { text-align: right; font-variant-numeric: tabular-nums; font-size: 11px; }
.light-panel .lp-row button { padding: 1px 4px; visibility: hidden; }
.light-panel .lp-row.changed { color: #8fe0a0; }
.light-panel .lp-row.changed button { visibility: visible; }
.light-panel .lp-out { display: block; box-sizing: border-box; width: calc(100% - 16px); margin: 0 8px 8px; height: 90px; font: 11px/1.35 ui-monospace, monospace; background: #000; color: #cfe; border: 1px solid #556; user-select: text; -webkit-user-select: text; }
.light-panel .lp-out[hidden] { display: none; }
.light-panel .lp-note { color: #aab; }`;

export class LightPanel {
  private readonly root = h('div', 'light-panel');
  private readonly body = h('div', 'lp-body');
  private readonly out = h('textarea', 'lp-out');
  private readonly export = button('', 'Export', () => void this.hand());
  private readonly pause = h('input');
  /** Folds it down to its bar, so what is under it can be seen and touched. */
  private readonly fold = button('lp-fold', 'Light ▾', () => {
    const folded = this.root.classList.toggle('folded');
    this.fold.textContent = folded ? 'Light ▸' : 'Light ▾';
  });
  private kit: KitName | null = null;
  private up = false;

  /** `touch`: there is no mouse to free, so the fight is not paused for it unless asked. */
  constructor(parent: HTMLElement, touch: boolean) {
    recall();
    const style = h('style', '', CSS);
    this.pause.type = 'checkbox';
    this.pause.checked = !touch;
    this.out.readOnly = true;
    this.out.hidden = true;
    const pausing = h('label', '', null, this.pause, touch ? ' Pause the fight' : ' Pause while the mouse is free');
    const reset = button('', 'Reset all', () => {
      resetValues();
      this.changed();
      this.fill();
    });
    this.root.append(style, h('div', 'lp-bar', null, this.fold, this.export, reset, button('', '✕', () => (this.open = false))), h('div', 'lp-bar lp-note', null, pausing, touch ? null : h('span', '', 'O: free the mouse. Click the game: play on.')), this.body, this.out);
    this.root.hidden = true;
    // Nothing done here is the game's: no blow, no look, no key.
    for (const type of ['pointerdown', 'mousedown', 'touchstart', 'wheel', 'contextmenu'] as const) this.root.addEventListener(type, (e) => e.stopPropagation());
    this.root.addEventListener('change', (e) => (e.target as HTMLElement).blur());
    parent.append(this.root);
  }

  /** Whether the player has it up (it shows on a Delver Floor or in a Duel room only). */
  get open(): boolean {
    return this.up;
  }

  set open(on: boolean) {
    this.up = on;
    this.out.hidden = true;
    this.show();
  }

  /** Whether it is on screen with the mouse free to use it: the mouse then does not turn the Fighter. */
  get inHand(): boolean {
    return !this.root.hidden && !document.pointerLockElement;
  }

  /** Whether the fight waits for it. */
  get paused(): boolean {
    return this.inHand && this.pause.checked && !this.root.classList.contains('folded');
  }

  /** Each frame: the kit drawn now, or null where there is none. */
  update(kit: KitName | null): void {
    if (kit === this.kit) return;
    this.kit = kit;
    this.fill();
    this.show();
  }

  private show(): void {
    this.root.hidden = !this.up || this.kit === null;
  }

  private fill(): void {
    if (!this.kit) return;
    const at = this.body.scrollTop;
    const rows = (group: Group) => controlsOf(group).map((c) => this.row(group, c));
    this.body.replaceChildren(h('h4', '', 'All dungeons'), ...rows('all'), h('h4', '', `Only ${KIT_NAMES[this.kit]}`), ...rows(this.kit));
    this.body.scrollTop = at;
  }

  private row(group: Group, { key, label, range }: Control): HTMLElement {
    const input = h('input');
    const value = h('output');
    input.type = range ? 'range' : 'color';
    input.setAttribute('aria-label', label);
    if (range) [input.min, input.max, input.step] = range.map(String) as [string, string, string];
    const row = h('div', 'lp-row', null, h('span', '', label), input, value, button('', '↺', () => turn(defaultOf(group, key))));
    const draw = () => {
      const now = valueOf(group, key);
      input.value = range ? String(now) : hex(now);
      value.textContent = range ? String(now) : '';
      row.classList.toggle('changed', now !== defaultOf(group, key));
    };
    const turn = (v: number) => {
      setValue(group, key, v);
      draw();
      this.changed();
    };
    input.addEventListener('input', () => turn(range ? Number(input.value) : parseInt(input.value.slice(1), 16)));
    draw();
    return row;
  }

  private changed(): void {
    remember();
    if (!this.out.hidden) this.out.value = exported();
  }

  /** Give the changes: shown, and on the clipboard where the browser lets it. */
  private async hand(): Promise<void> {
    this.out.value = exported();
    this.out.hidden = false;
    this.out.select();
    let done = `Copied (${changes().length})`;
    try {
      await navigator.clipboard.writeText(this.out.value);
    } catch {
      done = 'Copy the text below';
    }
    this.export.textContent = done;
    setTimeout(() => (this.export.textContent = 'Export'), 2500);
  }
}
