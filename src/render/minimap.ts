/**
 * The top-down maps of a Match in play, render only: a Delver Run's corner minimap (`Minimap.drawDelver`) and a Battle's (`paintBattleMap`, for
 * the corner and for the big map). Both are the same pixel art, inked on parchment (`parchment.ts`), the local Player a big red arrow.
 *
 * A Battle's map shows the whole Battlefield (docs/plans/big-battle.md, Stage 5): each living Soldier a dot in its army's ink (a full Fighter at
 * its Fighter's place), a routed army's dimmed. It is turned so the Player's army stands at the bottom and the enemy at the top, as the Player
 * first sees them: for Team 0, up is +z and +x is to the left (the way the third-person camera shows it, looking along +z); for Team 1, turned
 * half a turn (the camera looks along -z). Over the Soldiers, the Objectives (Stage 2b of docs/plans/battle-objectives.md: a ring in the Owner's
 * ink, a second one inside it filled toward whoever is winning it, and its letter) and each living Squad as a small arrow at its anchor, pointing the way
 * it faces, the Player's own army's with a dotted line to the Objective they are ordered to. Online (Stage 7), every other Player has an arrow too
 * (`playerMarkers`): a Player who took over a Soldier looks like every other Soldier on the field, and not on the map.
 */
import { mirrorLocks, companionSlot, inDuel, presentPlayers, RESPAWN, traitorOf, type MapObjective, type MatchConfig, type SimState } from '../sim';
import type { BattleTuning } from '../tuning';
import { objectiveLetter } from './objectiveMarks';
import { pitMapColour } from './themeLook';
import { delverDoorStubs, delverMapMarks, markLabel, type DelverMapStatus } from './delverMapMarks';
import { paintKeyGlyph } from './keyGlyph';
import { ALLY, ENEMY, fillPolygon, INK, INK_FADED, ME, PAPER, paintArrow, paintPlan, paintSlantStub, paintStub, paintText, paperSheet, type PixelRect } from './parchment';
import { isRevealed } from '../sim/delver/reveal';
import { lavaShapesOf, type FloorPlan } from '../sim/delver/plan';
import { isFree } from '../map/source';
import type { FighterState } from '../sim';

/** How many metres a Delver minimap shows from its centre (the local Fighter) to its edge. */
export const DELVER_MINIMAP_RADIUS = 24;
/** How many CSS pixels a minimap's pixel is drawn as: the game's own pixel (`--px`). */
export const MINIMAP_PIXEL = 2;
/** The minimap's edge a world side lands on (up is +z, +x to the left): the edge a doorway's stub fades away from. */
const STUB_EDGE = { n: 'top', s: 'bottom', e: 'left', w: 'right' } as const;

/**
 * Where world (x, z) lies on a map `px` pixels square of a field `size` metres square: pixels from the map's top-left.
 * `turned`: the map half a turn round (for a Player of Team 1, whose army starts at +z).
 */
export function minimapPoint(x: number, z: number, size: number, px: number, turned = false): { x: number; y: number } {
  return turned ? { x: (0.5 + x / size) * px, y: (0.5 + z / size) * px } : { x: (0.5 - x / size) * px, y: (0.5 - z / size) * px };
}

/** The way a Fighter facing `yaw` points on the map, as a unit vector in map pixels (y down). */
export function minimapHeading(yaw: number, turned = false): { x: number; y: number } {
  return turned ? { x: Math.sin(yaw), y: Math.cos(yaw) } : { x: -Math.sin(yaw), y: -Math.cos(yaw) };
}

/** A Fighter's HP as a share of its max HP, 0 to 1. */
const hpShare = (f: { readonly hp: number; readonly maxHp: number }): number => (f.maxHp > 0 ? Math.min(1, Math.max(0, f.hp / f.maxHp)) : 0);

/** A Player other than the local one, still fighting: what the minimap and the name tags mark. */
export interface PlayerMarker {
  readonly fighter: number;
  readonly team: number;
  readonly position: { readonly x: number; readonly y: number; readonly z: number };
  readonly facing: number;
  /** Its HP as a share of its max HP (0 to 1): the name tag's line. */
  readonly hp: number;
}

/**
 * The Players besides Fighter `me` that are marked: those whose Fighter (their own, or the Soldier they took over, which
 * takes their slot) stands in the Battle. Not the one who has fallen and waits to take over, and not one who left: its
 * Fighter is an AI's now, a Fighter of its army like any other, and the HUD has already said it left.
 */
export function playerMarkers(state: SimState, me: number): PlayerMarker[] {
  const out: PlayerMarker[] = [];
  state.crowd?.players.forEach((record, k) => {
    const f = state.fighters[k];
    if (k === me || record.away || !f || !inDuel(f)) return;
    out.push({ fighter: k, team: f.team, position: { x: f.position.x, y: f.y, z: f.position.z }, facing: f.facing, hp: hpShare(f) });
  });
  return out;
}

/**
 * A Delver Run's Players besides Fighter `me` that are marked (docs/plans/delver.md, Stage 8): the present ones (`presentPlayers`, so not one
 * who left: its Fighter is an AI ally's now) whose Fighter stands on the Floor and has not fallen, in slot order. The name tags and the
 * Floor's maps read it; in any other Match it is empty.
 */
export function partyMarkers(config: Pick<MatchConfig, 'format' | 'teams' | 'humans' | 'players' | 'traitors'>, duel: SimState, me: number): PlayerMarker[] {
  // From the glass's first crack to the last Reflection's fall (docs/plans/mirror.md) nobody is marked: who is the copy is for the party to find out.
  if (config.format !== 'Gauntlet' || mirrorLocks(duel.delver?.mirror)) return [];
  // A traitor (`me` in a traitor's slot, docs/plans/delver.md, Stage 8a) marks the whole party, Players and AI allies; nobody marks a traitor.
  // (The Companion, docs/plans/prisoner.md, is one of the AI allies, `f.team` 0 while it holds the slot.)
  const party = traitorOf(config, me) >= 0 ? [...config.teams.map((_, k) => k), companionSlot(config)] : presentPlayers(config, duel.delver?.away);
  return party.flatMap((k) => {
    const f = duel.fighters[k];
    return k === me || !f || f.team !== 0 || !inDuel(f) || f.death !== undefined ? [] : [{ fighter: k, team: f.team, position: { x: f.position.x, y: f.y, z: f.position.z }, facing: f.facing, hp: hpShare(f) }];
  });
}

const css = (colour: number): string => `#${colour.toString(16).padStart(6, '0')}`;

/** `colour` as an ink that reads on parchment: an army's own colour, darkened. */
export function armyInk(colour: number): string {
  return css([16, 8, 0].reduce((ink, shift) => ink | (Math.round(((colour >> shift) & 0xff) * 0.62) << shift), 0));
}

/** The pixels of a ring round (cx, cy), `r` pixels out, over the first `share` of a turn (from the top, clockwise), in the current fill style. */
function paintRing(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, width: number, share = 1): void {
  const steps = Math.max(8, Math.ceil(r * 8));
  for (let k = 0; k < Math.round(steps * share); k++) {
    const a = (k / steps) * Math.PI * 2;
    g.fillRect(Math.round(cx + Math.sin(a) * r - width / 2), Math.round(cy - Math.cos(a) * r - width / 2), width, width);
  }
}

/** A dotted line, a dot every `gap` pixels, in the current fill style. */
function paintDots(g: CanvasRenderingContext2D, a: { x: number; y: number }, b: { x: number; y: number }, gap: number): void {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  for (let d = gap; d < length; d += gap) g.fillRect(Math.round(a.x + ((b.x - a.x) * d) / length), Math.round(a.y + ((b.y - a.y) * d) / length), 1, 1);
}

/** Paint the whole canvas of `g` (square pixel art) as a Battle's map (see the top of this file): `state`'s armies and Players over the map's `sites`, for Fighter `me`. */
export function paintBattleMap(g: CanvasRenderingContext2D, battle: BattleTuning, state: SimState, me: number, sites: readonly MapObjective[]): void {
  const n = g.canvas.width;
  // One pixel of the corner minimap: what is drawn on a bigger map grows with it.
  const unit = n / CORNER_PIXELS;
  g.imageSmoothingEnabled = false;
  g.drawImage(paperSheet(n), 0, 0);
  const crowd = state.crowd;
  if (!crowd) return;
  const mine = state.fighters[me]?.team ?? 0;
  const turned = mine === 1;
  const at = (x: number, z: number) => minimapPoint(x, z, battle.field.size, n, turned);
  const ink = battle.soldier.colours.map(armyInk);
  const arrow = (p: { readonly position: { readonly x: number; readonly z: number }; readonly facing: number }, r: number, fill: string, outline = INK) => {
    const { x, y } = at(p.position.x, p.position.z);
    const d = minimapHeading(p.facing, turned);
    paintArrow(g, x, y, d.x, d.y, r * Math.sqrt(unit), fill, outline);
  };
  // The orders of the Player's own army's Squads, under everything.
  const s = crowd.squads;
  g.fillStyle = INK_FADED;
  for (let q = 0; q < s.team.length; q++) {
    const site = sites[s.target[q]!];
    if (s.team[q] === mine && s.living[q] !== 0 && !s.fall[q] && s.order[q] !== RESPAWN && site && crowd.rout?.team !== mine) paintDots(g, at(s.x[q]!, s.z[q]!), at(site.x, site.z), 3);
  }
  const dot = Math.max(1, Math.round(n / 110));
  for (const team of [0, 1]) {
    g.fillStyle = ink[team]!;
    g.globalAlpha = crowd.rout?.team === team ? 0.45 : 1;
    for (let k = 0; k < crowd.x.length; k++) {
      if (!crowd.alive[k] || crowd.team[k] !== team) continue;
      const f = crowd.slot[k]! >= 0 ? state.fighters[crowd.slot[k]!] : undefined;
      const p = at(f ? f.position.x : crowd.x[k]!, f ? f.position.z : crowd.z[k]!);
      g.fillRect(Math.round(p.x - dot / 2), Math.round(p.y - dot / 2), dot, dot);
    }
  }
  g.globalAlpha = 1;
  sites.forEach((site, k) => {
    const p = at(site.x, site.z);
    const r = (site.radius / battle.field.size) * n;
    const owner = crowd.objectives.owner[k]!;
    const progress = crowd.objectives.progress[k]!;
    g.fillStyle = owner >= 0 ? ink[owner]! : INK_FADED;
    paintRing(g, p.x, p.y, r, Math.round(unit));
    if (progress !== 0) {
      g.fillStyle = ink[progress > 0 ? 0 : 1]!;
      paintRing(g, p.x, p.y, r - 2 * unit, Math.round(unit), Math.min(1, Math.abs(progress)));
    }
    paintText(g, objectiveLetter(site), p.x, p.y, Math.max(1, Math.floor(unit)), INK, true);
  });
  for (let q = 0; q < s.team.length; q++) {
    if (s.living[q] === 0 || crowd.rout?.team === s.team[q]) continue;
    arrow({ position: { x: s.x[q]!, z: s.z[q]! }, facing: s.heading[q]! }, 2.5, s.fall[q] ? PAPER : ink[s.team[q]!]!);
  }
  for (const m of playerMarkers(state, me)) arrow(m, 4.5, m.team === mine ? ALLY : ENEMY);
  const f = state.fighters[me];
  if (f && inDuel(f)) arrow(f, 6, ME);
}

/** A corner minimap's side in CSS pixels, and in its own (each drawn as `MINIMAP_PIXEL` CSS pixels). */
const CORNER = 150;
const CORNER_PIXELS = CORNER / MINIMAP_PIXEL;

/** The minimap: a canvas the caller places (pixel art: a small one, shown scaled up unsmoothed), redrawn from the Match's state each frame. */
export class Minimap {
  readonly canvas = document.createElement('canvas');
  private readonly ctx: CanvasRenderingContext2D;
  /** The plan last painted (`drawDelver`), with nobody on it, and what it was painted for. */
  private readonly plan = document.createElement('canvas');
  private planned: { readonly plan: FloorPlan; readonly revealed: readonly number[]; readonly x: number; readonly z: number } | null = null;

  constructor() {
    this.plan.width = this.plan.height = CORNER_PIXELS;
    this.canvas.width = this.canvas.height = CORNER_PIXELS;
    this.canvas.style.width = this.canvas.style.height = `${CORNER}px`;
    this.canvas.style.imageRendering = 'pixelated';
    this.ctx = this.canvas.getContext('2d')!;
  }

  /** Draw a Battle's map: `paintBattleMap`. */
  drawBattle(battle: BattleTuning, state: SimState, me: number, sites: readonly MapObjective[]): void {
    paintBattleMap(this.ctx, battle, state, me, sites);
  }

  /**
   * A Delver Run's minimap (docs/plans/delver.md, Stage 5), a pixel-art plan inked on parchment (issue #162, `parchment.ts`): the revealed Halls
   * (each as its `rects`, so no solid or pillar is drawn, or as its `outline`, washed by its kind) and Passages of `plan` as floor shapes (an unexplored doorway of a
   * revealed Hall as a stub dithering away, `delverDoorStubs`) in a window of DELVER_MINIMAP_RADIUS metres round Fighter `me` (turned as the
   * Battle's: up is +z, +x to the left), then the promoted enemies in the window, the revealed Halls' markers written as names (`markLabel`), the
   * party's arrows and `me`'s, big and red. Unrevealed space is bare paper. It is painted at one map pixel to `MINIMAP_PIXEL` CSS pixels.
   * The window moves a quarter of a map pixel at a time, and the paper and the plan, most of the work, are painted again only when it has moved.
   */
  drawDelver(plan: FloorPlan, revealed: readonly number[], fighters: readonly FighterState[], me: number, status: DelverMapStatus): void {
    const { ctx } = this;
    const n = this.canvas.width;
    const f = fighters[me];
    // Without a living Fighter to follow, the map rests on the Entrance Hall.
    const home = plan.halls[plan.entrance]!;
    const scale = n / (2 * DELVER_MINIMAP_RADIUS);
    const snap = (v: number) => Math.round(v * scale * 4) / (scale * 4);
    const centre = f && inDuel(f) ? { x: snap(f.position.x), z: snap(f.position.z) } : { x: home.cx, z: home.cz };
    const at = (x: number, z: number) => ({ x: n / 2 - (x - centre.x) * scale, y: n / 2 - (z - centre.z) * scale });
    const box = (rect: FloorPlan['halls'][number]['rect']): PixelRect => {
      const a = at(rect.x1, rect.z1);
      const b = at(rect.x0, rect.z0);
      return { x0: a.x, y0: a.y, x1: b.x, y1: b.y };
    };
    // The plan, and all on it, stays inside the paper's frame.
    const framed = (paint: () => void): void => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(4, 4, n - 8, n - 8);
      ctx.clip();
      paint();
      ctx.restore();
    };
    ctx.imageSmoothingEnabled = false;
    const was = this.planned;
    if (was && was.plan === plan && was.x === centre.x && was.z === centre.z && was.revealed.length === revealed.length && was.revealed.every((v, i) => v === revealed[i])) {
      ctx.drawImage(this.plan, 0, 0);
    } else {
      ctx.drawImage(paperSheet(n), 0, 0);
      framed(() => this.paintFloor(plan, revealed, at, box, scale));
      this.plan.getContext('2d')!.drawImage(this.canvas, 0, 0);
      this.planned = { plan, revealed: [...revealed], ...centre };
    }
    framed(() => this.paintMarks(plan, revealed, fighters, me, status, at));
  }

  /** The revealed Halls and Passages of `plan`, their lava and the stubs of the ways on. */
  private paintFloor(plan: FloorPlan, revealed: readonly number[], at: (x: number, z: number) => { x: number; y: number }, box: (rect: FloorPlan['halls'][number]['rect']) => PixelRect, scale: number): void {
    const { ctx } = this;
    paintPlan(
      ctx,
      plan.passages.flatMap((p, i) =>
        isRevealed(revealed, plan.halls.length + i) ? p.pieces.map((piece) => (piece.outline ? { ...box(piece.rect), outline: piece.outline.map((c) => at(c.x, c.z)) } : box(piece.rect))) : [],
      ),
      plan.halls.flatMap((h, i) => {
        if (!isRevealed(revealed, i)) return [];
        // A polygon Hall (free Brushes, Stage 10) by its outline.
        if (h.outline) return [{ ...box(h.rect), kind: h.kind, outline: h.outline.map((p) => at(p.x, p.z)) }];
        return h.rects.map((rect) => ({ ...box(rect), kind: h.kind }));
      }),
    );
    // The revealed Halls' lava, orange over their floor (Stage 7d), or a castle's spiked pits, dark, or a frozen keep's black water, cold blue.
    ctx.fillStyle = pitMapColour(plan.theme);
    for (const h of plan.halls.filter((_, i) => isRevealed(revealed, i))) {
      // A free pool (a drawn room's, free Brushes Stage 5; a rolled Hall's free pit, river or trough, Stage 7) by its outline, not its bounds.
      if ((h.feature?.kind === 'room' && h.feature.brushes.some((b) => b.kind === 'hazard' && isFree(b))) || h.lava?.outlines?.some((o) => o.length > 0)) {
        for (const ps of lavaShapesOf(h)) fillPolygon(ctx, ps.map((p) => at(p.x, p.z)));
        continue;
      }
      for (const r of h.lava?.rects ?? []) {
        const q = box(r);
        const x = Math.round(Math.min(q.x0, q.x1));
        const y = Math.round(Math.min(q.y0, q.y1));
        ctx.fillRect(x, y, Math.max(1, Math.round(Math.max(q.x0, q.x1)) - x), Math.max(1, Math.round(Math.max(q.y0, q.y1)) - y));
      }
    }
    // Over the plan, so each opens its Hall's outline. On the minimap +z is up and +x left, so a stub against its Hall on side n fades downward
    // from its top, on e rightward from its left.
    for (const d of delverDoorStubs(plan, revealed)) {
      if (d.slant) paintSlantStub(ctx, at(d.slant.from.x, d.slant.from.z), at(d.slant.to.x, d.slant.to.z), d.slant.half * scale);
      else paintStub(ctx, box(d.rect), STUB_EDGE[d.toward]);
    }
  }

  /** What moves or changes on the plan: the enemies, the markers and the arrows. */
  private paintMarks(plan: FloorPlan, revealed: readonly number[], fighters: readonly FighterState[], me: number, status: DelverMapStatus, at: (x: number, z: number) => { x: number; y: number }): void {
    const { ctx } = this;
    const f = fighters[me];
    ctx.fillStyle = ENEMY;
    fighters.forEach((e, i) => {
      if (e.team === 0 || i === me || !inDuel(e)) return;
      const p = at(e.position.x, e.position.z);
      ctx.fillRect(Math.round(p.x) - 1, Math.round(p.y) - 1, 2, 2);
    });
    for (const m of delverMapMarks(plan, revealed, status, me)) {
      const p = at(m.x, m.z);
      if (m.type === 'key') {
        paintKeyGlyph(ctx, p.x, p.y, 1, m.key);
        continue;
      }
      const { text, faded } = markLabel(m);
      paintText(ctx, text, p.x, p.y, 1, faded ? INK_FADED : INK);
    }
    // The party's arrows, and a traitor's own (`me` on Team 1, docs/plans/delver.md, Stage 8a) big and red, over everything.
    fighters.forEach((a, i) => {
      if (a.team !== 0 || i === me || !inDuel(a) || a.hp <= 0) return;
      const p = at(a.position.x, a.position.z);
      const d = minimapHeading(a.facing);
      paintArrow(ctx, p.x, p.y, d.x, d.y, 5.5, ALLY, INK);
    });
    if (f && inDuel(f) && f.hp > 0) {
      const p = at(f.position.x, f.position.z);
      const d = minimapHeading(f.facing);
      paintArrow(ctx, p.x, p.y, d.x, d.y, 7, ME, INK);
    }
  }
}
