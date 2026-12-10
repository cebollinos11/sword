/**
 * The Floor Map screen (docs/plans/delver.md, Stage 5), drawn in the DOM from `delverMapLayout`: one pixel-art canvas of the revealed Halls and
 * Passages inked on parchment (issue #162), the special Halls' names and the party's arrows. Render only; it reads the Match and changes nothing in it.
 */
import type { MatchState } from '../sim';
import type { TuningData } from '../tuning';
import { floorOf } from '../sim/delver';
import { delverMapFrame, delverMapLayout, delverMapStatus, viewReveal, type DelverMapLayout } from './floorMap';
import { pickMapSoldier, spreadMapSoldiers, traitorMapSoldiers, type MapSoldier } from './traitorMap';
import { LAVA_MAP_COLOUR } from '../render/delverLava';
import { markLabel } from '../render/delverMapMarks';
import { ALLY, INK, INK_FADED, ME, paintArrow, paintPlan, paintStub, paintText, paperSheet } from '../render/parchment';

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
.floor-map-board.picking { cursor: crosshair; }
.hud-map { pointer-events: auto; position: absolute; left: calc(50% + 2rem); bottom: max(0.8rem, env(safe-area-inset-bottom)); width: 2.4rem; height: 2.4rem; font-size: 1.4rem; color: #fff; background: var(--panel-2); border: calc(var(--px) * 2) solid #000; box-shadow: inset var(--px) var(--px) 0 var(--line-2); cursor: pointer; opacity: 0.85; }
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
  /** A watching traitor's Soldiers (`traitorMapSoldiers`), drawn over the map on their own canvas, and what they were drawn for. */
  private soldiers: MapSoldier[] = [];
  private readonly soldierLayer = document.createElement('canvas');
  private soldiersDrawn = '';
  /** The Soldier the pointer is over on the board (its line replaces the hint); -1: none. */
  private hovered = -1;
  /** The Soldier last clicked, until the Match holds it (so it shows chosen at once); undefined: none pending. */
  private clicked: number | undefined;
  /** A watching traitor clicked one of its Soldiers on the map: choose it to take over next (Intent `soldier`). */
  onSoldier: (soldier: number) => void = () => undefined;

  constructor() {
    this.el.id = 'floor-map';
    this.el.className = 'floor-map';
    this.el.hidden = true;
    this.title.className = 'floor-map-title';
    this.board.className = 'floor-map-board';
    this.hint.className = 'floor-map-hint';
    this.hint.textContent = CLOSE_HINT;
    this.soldierLayer.width = this.soldierLayer.height = DELVER_MAP_PIXELS;
    this.el.append(this.title, this.board, this.hint);
    this.el.addEventListener('click', (e) => {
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

  /** Redraw from the Match if it is open and what it shows changed. Outside a Run there is no map. */
  update(match: MatchState, tuning: TuningData): void {
    if (this.el.hidden) return;
    if (match.delver) this.updateDelver(match, tuning);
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
    const hint = !picking ? CLOSE_HINT : over ? `${over.name} · ${over.maxHp} HP${over.state === 'chosen' ? ' · chosen' : ''}` : PICK_HINT;
    if (this.hint.textContent !== hint) this.hint.textContent = hint;
    if (picking && this.soldierLayer.parentElement !== this.board) this.board.append(this.soldierLayer);
    this.soldierLayer.hidden = !picking;
    const key = JSON.stringify(this.soldiers.map((m) => [m.soldier, Math.round(m.bx * DELVER_MAP_PIXELS), Math.round(m.by * DELVER_MAP_PIXELS), m.state]));
    if (key === this.soldiersDrawn) return;
    this.soldiersDrawn = key;
    paintSoldiers(this.soldierLayer, this.soldiers);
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
    this.board.replaceChildren(drawDelverMap(layout, tier), ...(this.soldierLayer.parentElement === this.board ? [this.soldierLayer] : []));
  }

}

/** How many pixels the Floor Map's board is painted at, before it is scaled up to the screen. */
export const DELVER_MAP_PIXELS = 240;

const CLOSE_HINT = 'M or tap to close';
const PICK_HINT = 'Click a red enemy to take it over next · M or tap outside to close';
/** How near (a share of the board's side) a click must land to a Soldier's dot to pick it (the nearest within it). */
const PICK_RADIUS = 0.03;
/** The spacing (a share of the board's side) of the grid a group of close Soldiers' dots is spread into: a dot's side and its outline, and a pixel clear. */
const SPREAD_GAP = 9 / DELVER_MAP_PIXELS;
/** A Soldier's dot by its state: fill, outline and half its side (board pixels). */
const SOLDIER_DOT: Readonly<Record<MapSoldier['state'], { fill: string; half: number }>> = {
  free: { fill: '#d8352a', half: 2 },
  chosen: { fill: '#e8c547', half: 2 },
  seen: { fill: '#9a7a52', half: 1 },
  lost: { fill: '#9a7a52', half: 2 },
};

/** A watching traitor's Soldiers painted on `canvas` (cleared first): square ink-ringed dots, the chosen one last, ringed in gold. */
function paintSoldiers(canvas: HTMLCanvasElement, soldiers: readonly MapSoldier[]): void {
  const g = canvas.getContext('2d');
  if (!g) return;
  const n = canvas.width;
  g.clearRect(0, 0, n, canvas.height);
  const order = { seen: 0, lost: 1, free: 2, chosen: 3 } as const;
  for (const m of [...soldiers].sort((a, b) => order[a.state] - order[b.state])) {
    const { fill, half } = SOLDIER_DOT[m.state];
    const x = Math.round(m.bx * n);
    const y = Math.round(m.by * n);
    g.fillStyle = INK;
    g.fillRect(x - half - 1, y - half - 1, 2 * half + 3, 2 * half + 3);
    g.fillStyle = fill;
    g.fillRect(x - half, y - half, 2 * half + 1, 2 * half + 1);
    if (m.state === 'chosen' || m.state === 'lost') {
      // A ring round it, just outside its outline (within a spread grid's spacing, so it hides no neighbour).
      g.strokeStyle = fill;
      g.lineWidth = 1;
      g.strokeRect(x - half - 1.5, y - half - 1.5, 2 * half + 4, 2 * half + 4);
    }
  }
}

/**
 * A Delver Floor's layout painted as pixel art on parchment (`parchment.ts`), DELVER_MAP_PIXELS square: the unexplored doorways' stubs, the
 * Passages and Halls in ink, a revealed Hall's lava in orange, the special Halls' names (`markLabel`), then the party's arrows, big, the local one red and last.
 */
function drawDelverMap(layout: DelverMapLayout, tier: number): HTMLCanvasElement {
  const n = DELVER_MAP_PIXELS;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  canvas.dataset.tier = String(tier);
  const g = canvas.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  g.drawImage(paperSheet(n), 0, 0);
  const px = (r: { x0: number; y0: number; x1: number; y1: number }) => ({ x0: r.x0 * n, y0: r.y0 * n, x1: r.x1 * n, y1: r.y1 * n });
  paintPlan(
    g,
    layout.rects.filter((r) => !r.hall).map(px),
    layout.rects.filter((r) => r.hall).map((r) => ({ ...px(r), ...(r.kind === undefined ? {} : { kind: r.kind }) })),
  );
  // The revealed Halls' lava, orange over their floor (inside the Hall's outline).
  g.fillStyle = LAVA_MAP_COLOUR;
  for (const r of layout.lava) {
    const q = px(r);
    const x = Math.round(Math.min(q.x0, q.x1));
    const y = Math.round(Math.min(q.y0, q.y1));
    g.fillRect(x, y, Math.max(1, Math.round(Math.max(q.x0, q.x1)) - x), Math.max(1, Math.round(Math.max(q.y0, q.y1)) - y));
  }
  // Over the plan, so each opens its Hall's outline.
  for (const d of layout.doors) paintStub(g, px(d), d.edge);
  for (const m of layout.marks) {
    const { text, faded } = markLabel(m);
    paintText(g, text, m.bx * n, m.by * n, 2, faded ? INK_FADED : INK, true);
  }
  if (layout.rects.length === 0) paintText(g, 'Nothing explored yet', n / 2, n / 2, 2, INK_FADED);
  for (const a of [...layout.arrows].sort((p, q) => Number(p.me) - Number(q.me))) paintArrow(g, a.bx * n, a.by * n, a.dx, a.dy, a.me ? 10 : 7.5, a.me ? ME : ALLY, INK);
  return canvas;
}
