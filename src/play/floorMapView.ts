/**
 * The Floor Map screen (docs/plans/delver.md, Stage 5), drawn in the DOM from `delverMapLayout`: one pixel-art canvas of the revealed Halls and
 * Passages inked on parchment (issue #162), the special Halls' names and the party's arrows. In a Battle the same screen shows the Battlefield. Render only; it reads the Match and changes nothing in it.
 */
import type { MatchState } from '../sim';
import { TROOP_RARITIES, type TroopRarity, type TuningData } from '../tuning';
import { floorOf } from '../sim/delver';
import { delverMapFrame, delverMapLayout, delverMapStatus, viewReveal, type DelverMapLayout } from './floorMap';
import { pickMapSoldier, spreadMapSoldiers, traitorMapSoldiers, type MapPicking, type MapSoldier } from './traitorMap';
import { pitMapColour } from '../render/themeLook';
import type { ThemeName } from '../sim/delver/theme';
import { markLabel } from '../render/delverMapMarks';
import { paintKeyGlyph } from '../render/keyGlyph';
import { ALLY, fillPolygon, INK, INK_FADED, ME, paintArrow, paintPlan, paintSlantStub, paintStub, paintText, paperSheet } from '../render/parchment';
import { paintBattleMap } from '../render/minimap';
import { battleSites } from './battleHud';
import { cursor } from './cursors';

export const FLOOR_MAP_CSS = `
/* z-index: over the HUD's buttons (menu, map, Items), so a tap anywhere closes it. The board's margin keeps the nodes off the title and hint. */
.floor-map { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.5rem;
  background: #0d0a14ee; color: #fff; pointer-events: auto; z-index: 5; }
.floor-map[hidden] { display: none; }
.floor-map-title { font-family: var(--font-display); font-size: 0.9rem; font-weight: 700; text-transform: uppercase; text-shadow: var(--px) var(--px) 0 #000; }
.floor-map-title span { opacity: 0.7; font-weight: 400; margin-left: 0.6rem; }
.floor-map-board { position: relative; }
/* The board is pixel art (issue #162): a small canvas of DELVER_MAP_PIXELS square, shown scaled up, unsmoothed. */
.floor-map-board.delver { width: min(30rem, 88vw, 64vh); height: auto; aspect-ratio: 1; margin: 1.2rem 0; border: calc(var(--px) * 2) solid #000; box-shadow: 0 0 0 var(--px) #c09c64; }
.floor-map-board.delver canvas { position: absolute; inset: 0; width: 100%; height: 100%; image-rendering: pixelated; }
.floor-map-hint { font-size: 1.2rem; opacity: 0.7; }
.floor-map-board.picking { ${cursor('target')} }
.floor-map-status { font-size: 1.3rem; color: #e8c547; text-shadow: var(--px) var(--px) 0 #000; }
.floor-map-status[hidden], .floor-map-types[hidden] { display: none; }
.floor-map-types { display: flex; flex-wrap: wrap; justify-content: center; gap: 0.3rem; max-width: min(46rem, 94vw); }
.floor-map-type { display: inline-flex; align-items: center; gap: 0.3rem; background: var(--panel); border: calc(var(--px) * 2) solid #000; color: inherit; font: inherit; font-size: 1.05rem; ${cursor('click')} padding: 0.1rem 0.45rem; box-shadow: inset var(--px) var(--px) 0 var(--line); }
.floor-map-type b { font-weight: 400; opacity: 0.7; }
.floor-map-type.chosen { border-color: #e8c547; color: #e8c547; }
.floor-map-type.none { opacity: 0.45; }
.floor-map-legend { display: flex; flex-wrap: wrap; justify-content: center; gap: 0.3rem 1rem; font-size: 1.1rem; opacity: 0.85; }
.floor-map-legend[hidden] { display: none; }
.floor-map-legend span { display: inline-flex; align-items: center; gap: 0.2rem; }
.floor-map-dot { display: inline-block; box-sizing: border-box; border: 2px solid; }
.hud-map { pointer-events: auto; position: absolute; left: calc(50% + 2rem); bottom: max(0.8rem, env(safe-area-inset-bottom)); width: 2.4rem; height: 2.4rem; font-size: 1.4rem; color: #fff; background: var(--panel-2); border: calc(var(--px) * 2) solid #000; box-shadow: inset var(--px) var(--px) 0 var(--line-2); ${cursor('click')} opacity: 0.85; }
.hud-map[hidden] { display: none; }
@media (pointer: fine) { .hud-map { display: none; } }
`;


export class FloorMapView {
  readonly el = document.createElement('div');
  private readonly title = document.createElement('div');
  private readonly board = document.createElement('div');
  /** What the board was drawn for; it is redrawn when it changes. */
  private built = '';
  /** The local Player's Fighter (the white arrow of a Delver Run's map); -1 until `setMe`. */
  private me = -1;
  private readonly hint = document.createElement('div');
  /** What a watching traitor's dots mean (`soldierLegend`), shown while it picks. */
  private readonly legend = soldierLegend();
  /** A watching traitor's Soldiers (`traitorMapSoldiers`), drawn over the map on their own canvas, and what they were drawn for. */
  private soldiers: MapSoldier[] = [];
  private readonly soldierLayer = document.createElement('canvas');
  private soldiersDrawn = '';
  /** A Battle's field, painted anew each Tick it is open. */
  private readonly field = document.createElement('canvas');
  /** The Soldier the pointer is over on the board (its line replaces the hint); -1: none. */
  private hovered = -1;
  /** The Soldier last clicked, until the Match holds it (so it shows chosen at once); undefined: none pending. */
  private clicked: number | undefined;
  /** A watching traitor clicked one of its Soldiers on the map: choose it to take over next (Intent `soldier`). */
  onSoldier: (soldier: number) => void = () => undefined;
  /** A watching traitor clicked a type chip: choose that type (Intent `troop`; -1 for Any). */
  onType: (troop: number) => void = () => undefined;
  /** A watching traitor's status line and type chips (`setPicking`), and what the chips were built for. */
  private readonly status = document.createElement('div');
  private readonly types = document.createElement('div');
  private picking: MapPicking | null = null;
  private typesBuilt = '';

  constructor() {
    this.el.id = 'floor-map';
    this.el.className = 'floor-map';
    this.el.hidden = true;
    this.title.className = 'floor-map-title';
    this.board.className = 'floor-map-board';
    this.hint.className = 'floor-map-hint';
    this.hint.textContent = CLOSE_HINT;
    this.soldierLayer.width = this.soldierLayer.height = DELVER_MAP_PIXELS;
    this.legend.hidden = true;
    this.status.className = 'floor-map-status';
    this.status.hidden = true;
    this.types.className = 'floor-map-types';
    this.types.hidden = true;
    this.el.append(this.title, this.status, this.types, this.board, this.legend, this.hint);
    this.el.addEventListener('click', (e) => {
      // A type chip chooses a type (its own handler); never closes the map.
      if (this.types.contains(e.target as Node)) return;
      // A watching traitor's click on the board picks a Soldier; it never closes the map.
      if (this.soldiers.length > 0 && this.board.contains(e.target as Node)) return this.clickBoard(e);
      this.onClose();
    });
    this.board.addEventListener('pointermove', (e) => (this.hovered = this.soldierAt(e)));
    this.board.addEventListener('pointerleave', () => (this.hovered = -1));
  }

  get open(): boolean {
    return !this.el.hidden;
  }

  /** Called when the player taps the screen, so closing goes through the same path as the key. */
  onClose: () => void = () => undefined;

  setMe(fighter: number): void {
    this.me = fighter;
  }

  setOpen(open: boolean): void {
    this.el.hidden = !open;
  }

  /**
   * A watching traitor's choosing, while it may choose (null: none): the status line over the map (what it will take over, and when that is
   * locked in) and the type chips; a chosen type dims the other types' dots.
   */
  setPicking(picking: MapPicking | null): void {
    this.picking = picking;
    this.status.hidden = this.types.hidden = picking === null;
    if (!picking) return;
    if (this.status.textContent !== picking.status) this.status.textContent = picking.status;
    const key = JSON.stringify(picking.types);
    if (key === this.typesBuilt) return;
    this.typesBuilt = key;
    this.types.replaceChildren(
      ...picking.types.map((t) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = `floor-map-type${t.chosen ? ' chosen' : ''}${t.left === 0 ? ' none' : ''}`;
        const key = document.createElement('b');
        key.textContent = t.key;
        chip.append(key);
        if (t.rarity) {
          const dot = document.createElement('span');
          dot.className = 'floor-map-dot';
          dot.style.width = dot.style.height = '0.6rem';
          dot.style.background = RARITY_DOT[t.rarity];
          dot.style.borderColor = INK;
          chip.append(dot);
        }
        chip.append(t.name);
        chip.addEventListener('click', () => this.onType(t.troop));
        return chip;
      }),
    );
  }

  /** Redraw from the Match if it is open and what it shows changed. A Match of Duels has no map. */
  update(match: MatchState, tuning: TuningData): void {
    if (this.el.hidden) return;
    if (match.delver) this.updateDelver(match, tuning);
    else if (match.config.format === 'Battle') this.updateBattle(match, tuning);
    this.updateSoldiers(match, tuning);
  }

  /** A watching traitor's Soldiers over the map, while it may choose one: the clickable red, the chosen gold, the rest faint. */
  private updateSoldiers(match: MatchState, tuning: TuningData): void {
    const plan = match.delver ? floorOf(tuning, match.duel.arena)?.plan : undefined;
    const frame = plan ? delverMapFrame(plan, viewReveal(match, plan, this.me)) : null;
    const pick = frame ? traitorMapSoldiers(match, this.me, tuning, frame) : [];
    // The Match holds the Soldier clicked (or never will: it is gone, or the choosing is over): nothing pending.
    if (this.clicked !== undefined && !pick.some((m) => m.soldier === this.clicked && m.state === 'free')) this.clicked = undefined;
    // A Warband's Soldiers stand close: each group spread into a grid, so each has a dot of its own to click.
    this.soldiers = spreadMapSoldiers(frame && this.clicked !== undefined ? traitorMapSoldiers(match, this.me, tuning, frame, this.clicked) : pick, SPREAD_GAP);
    const picking = this.soldiers.length > 0;
    this.board.classList.toggle('picking', picking);
    const over = this.soldiers.find((m) => m.soldier === this.hovered);
    this.legend.hidden = !picking;
    const status = over?.state === 'chosen' ? ' · chosen' : over?.state === 'seen' || over?.state === 'lost' ? " · can't take now" : '';
    const hint = !picking ? CLOSE_HINT : over ? `${over.name} · ${over.rarity} · ${over.maxHp} HP${status}` : PICK_HINT;
    if (this.hint.textContent !== hint) this.hint.textContent = hint;
    if (picking && this.soldierLayer.parentElement !== this.board) this.board.append(this.soldierLayer);
    this.soldierLayer.hidden = !picking;
    const focus = this.picking?.types.find((t) => t.chosen)?.troop ?? -1;
    const key = JSON.stringify([focus, this.soldiers.map((m) => [m.soldier, Math.round(m.bx * DELVER_MAP_PIXELS), Math.round(m.by * DELVER_MAP_PIXELS), m.state, m.rarity, m.size])]);
    if (key === this.soldiersDrawn) return;
    this.soldiersDrawn = key;
    paintSoldiers(this.soldierLayer, this.soldiers, focus);
  }

  /** The clickable Soldier under the pointer of `e` on the board, or -1. */
  private soldierAt(e: MouseEvent): number {
    const r = this.board.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return -1;
    return pickMapSoldier(this.soldiers, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, PICK_RADIUS);
  }

  private clickBoard(e: MouseEvent): void {
    const s = this.soldierAt(e);
    if (s < 0) return;
    this.clicked = s;
    this.onSoldier(s);
  }

  /** A Battle's map: the whole Battlefield as the corner minimap shows it (`paintBattleMap`), bigger. */
  private updateBattle(match: MatchState, tuning: TuningData): void {
    const key = `battle ${match.arena} ${match.tick}`;
    if (key === this.built) return;
    this.built = key;
    this.title.replaceChildren('Battlefield');
    this.board.classList.add('delver');
    this.field.width = this.field.height = DELVER_MAP_PIXELS;
    paintBattleMap(this.field.getContext('2d')!, tuning.battle, match.duel, this.me, battleSites(tuning.battle, match.arena));
    if (this.field.parentElement !== this.board) this.board.replaceChildren(this.field);
  }

  /** A Delver Run's Floor Map: the revealed Halls and Passages, the markers of the revealed Halls and the party. */
  private updateDelver(match: MatchState, tuning: TuningData): void {
    const run = match.delver!;
    const plan = floorOf(tuning, match.duel.arena)?.plan;
    if (!plan) return;
    const layout = delverMapLayout(plan, viewReveal(match, plan, this.me), match.duel.fighters, this.me, delverMapStatus(match, plan));
    const key = JSON.stringify([match.config.arena, run.floor, run.floors, layout]);
    if (key === this.built) return;
    this.built = key;
    const tier = Math.ceil(run.floor / tuning.delver.floorsPerTier);
    this.title.replaceChildren(`Floor ${run.floor} / ${run.floors}`);
    this.board.classList.add('delver');
    this.board.replaceChildren(drawDelverMap(layout, tier, plan.theme), ...(this.soldierLayer.parentElement === this.board ? [this.soldierLayer] : []));
  }

}

/** How many pixels the Floor Map's board is painted at, before it is scaled up to the screen. */
export const DELVER_MAP_PIXELS = 240;

const CLOSE_HINT = 'M or tap to close';
const PICK_HINT = 'Click an enemy to take it over next · M or tap outside to close';
/** How near (a share of the board's side) a click must land to a Soldier's dot to pick it (the nearest within it). */
const PICK_RADIUS = 0.03;
/** The spacing (a share of the board's side) of the grid a group of close Soldiers' dots is spread into: the biggest dot, its outline and the chosen ring, and a pixel clear. */
const SPREAD_GAP = 11 / DELVER_MAP_PIXELS;
/** A Soldier's dot colour by its type's Troop Rarity: common the enemy's red, uncommon blue, rare purple (no green beside the red, no gold: the chosen ring's). */
export const RARITY_DOT: Readonly<Record<TroopRarity, string>> = { common: '#d8352a', uncommon: '#3f86e0', rare: '#a24fd6' };
/** Half a dot's side (board pixels) by its max HP's size (`hpSizes`): 3, 5 and 7 pixels across. */
const DOT_HALF = [1, 2, 3] as const;
/** The ring round the chosen Soldier's dot. */
const CHOSEN_RING = '#e8c547';
/** The legend's dots for size alone (no Troop Rarity): a light grey. */
const SIZE_SWATCH = '#c8c8c8';
/** The parchment a hollow dot (one it cannot take now) shows inside its outline. */
const HOLLOW = '#ead9b0';

/**
 * A watching traitor's Soldiers painted on `canvas` (cleared first): square ink-outlined dots, coloured by Troop Rarity and sized by max HP;
 * filled where it may take one, hollow (and faint) where it may not now, faint too when not of the type chosen (`focus`, -1: none); the chosen
 * one last, ringed in gold.
 */
function paintSoldiers(canvas: HTMLCanvasElement, soldiers: readonly MapSoldier[], focus = -1): void {
  const g = canvas.getContext('2d');
  if (!g) return;
  const n = canvas.width;
  g.clearRect(0, 0, n, canvas.height);
  const order = { seen: 0, lost: 1, free: 2, chosen: 3 } as const;
  for (const m of [...soldiers].sort((a, b) => order[a.state] - order[b.state])) {
    const half = DOT_HALF[m.size];
    const fill = RARITY_DOT[m.rarity];
    const hollow = m.state === 'seen' || m.state === 'lost';
    const x = Math.round(m.bx * n);
    const y = Math.round(m.by * n);
    // A type chosen (`focus`): the other types' dots faint, the chosen Soldier's never.
    const other = focus >= 0 && m.prefab !== focus && m.state !== 'chosen';
    g.globalAlpha = (hollow ? 0.7 : 1) * (other ? 0.35 : 1);
    g.fillStyle = INK;
    g.fillRect(x - half - 1, y - half - 1, 2 * half + 3, 2 * half + 3);
    g.fillStyle = fill;
    g.fillRect(x - half, y - half, 2 * half + 1, 2 * half + 1);
    // Hollow: its colour a pixel's outline, parchment within (a 3-pixel dot keeps a parchment pixel at its heart).
    if (hollow) {
      g.fillStyle = HOLLOW;
      const inner = Math.max(0, half - 1);
      g.fillRect(x - inner, y - inner, 2 * inner + 1, 2 * inner + 1);
    }
    if (m.state === 'chosen' || m.state === 'lost') {
      // A ring two pixels thick round it, just outside its outline (within a spread grid's spacing, so it hides no neighbour).
      g.strokeStyle = CHOSEN_RING;
      g.lineWidth = 2;
      g.strokeRect(x - half - 2, y - half - 2, 2 * half + 5, 2 * half + 5);
    }
    g.globalAlpha = 1;
  }
}

/** The legend under a watching traitor's map: a dot per Troop Rarity, then what size and a hollow dot say. */
function soldierLegend(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'floor-map-legend';
  const dot = (colour: string, hollow = false, px = 0.7, border = hollow ? colour : INK) => {
    const d = document.createElement('span');
    d.className = 'floor-map-dot';
    d.style.width = d.style.height = `${px}rem`;
    d.style.background = hollow ? HOLLOW : colour;
    d.style.borderColor = border;
    return d;
  };
  const item = (...parts: (HTMLElement | string)[]) => {
    const span = document.createElement('span');
    span.append(...parts);
    return span;
  };
  el.append(
    ...TROOP_RARITIES.map((r) => item(dot(RARITY_DOT[r]), ` ${r}`)),
    item(dot(SIZE_SWATCH, false, 0.45), dot(SIZE_SWATCH, false, 0.7), dot(SIZE_SWATCH, false, 0.95), ' more HP'),
    item(dot(RARITY_DOT.common, false, 0.75, CHOSEN_RING), ' chosen'),
    item(dot(RARITY_DOT.common, true), " can't take now"),
  );
  return el;
}

/**
 * A Delver Floor's layout painted as pixel art on parchment (`parchment.ts`), DELVER_MAP_PIXELS square: the unexplored doorways' stubs, the
 * Passages and Halls in ink, a revealed Hall's lava in orange (a castle's spiked pits dark, a frozen keep's black water cold blue, by `theme`), the special Halls' names (`markLabel`), then the party's arrows, big, the local one red and last.
 */
export function drawDelverMap(layout: DelverMapLayout, tier: number, theme?: ThemeName): HTMLCanvasElement {
  const n = DELVER_MAP_PIXELS;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  canvas.dataset.tier = String(tier);
  const g = canvas.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  g.drawImage(paperSheet(n), 0, 0);
  const px = (r: { x0: number; y0: number; x1: number; y1: number }) => ({ x0: r.x0 * n, y0: r.y0 * n, x1: r.x1 * n, y1: r.y1 * n });
  const shape = (r: DelverMapLayout['rects'][number]) => ({ ...px(r), ...(r.outline === undefined ? {} : { outline: r.outline.map((p) => ({ x: p.x * n, y: p.y * n })) }) });
  paintPlan(
    g,
    layout.rects.filter((r) => !r.hall).map(shape),
    layout.rects.filter((r) => r.hall).map((r) => ({ ...shape(r), ...(r.kind === undefined ? {} : { kind: r.kind }) })),
  );
  // The revealed Halls' lava, orange over their floor (inside the Hall's outline).
  g.fillStyle = pitMapColour(theme);
  for (const r of layout.lava) {
    if (r.points) {
      fillPolygon(g, r.points.map((p) => ({ x: p.x * n, y: p.y * n })));
      continue;
    }
    const q = px(r);
    const x = Math.round(Math.min(q.x0, q.x1));
    const y = Math.round(Math.min(q.y0, q.y1));
    g.fillRect(x, y, Math.max(1, Math.round(Math.max(q.x0, q.x1)) - x), Math.max(1, Math.round(Math.max(q.y0, q.y1)) - y));
  }
  // Over the plan, so each opens its Hall's outline.
  const dot = (p: { readonly x: number; readonly y: number }) => ({ x: p.x * n, y: p.y * n });
  for (const d of layout.doors) {
    if (d.slant) paintSlantStub(g, dot(d.slant.from), dot(d.slant.to), d.slant.half * n);
    else paintStub(g, px(d), d.edge);
  }
  for (const m of layout.marks) {
    if (m.type === 'key') {
      paintKeyGlyph(g, m.bx * n, m.by * n, 2, m.key);
      continue;
    }
    const { text, faded } = markLabel(m);
    paintText(g, text, m.bx * n, m.by * n, 2, faded ? INK_FADED : INK, true);
  }
  if (layout.rects.length === 0) paintText(g, 'Nothing explored yet', n / 2, n / 2, 2, INK_FADED);
  for (const a of [...layout.arrows].sort((p, q) => Number(p.me) - Number(q.me))) paintArrow(g, a.bx * n, a.by * n, a.dx, a.dy, a.me ? 10 : 7.5, a.me ? ME : ALLY, INK);
  return canvas;
}
