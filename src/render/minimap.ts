/**
 * The Battle's minimap (docs/plans/big-battle.md, Stage 5): a top-down map of the Battlefield in a corner, render only.
 * Each living Soldier is a dot in its army's colour (a full Fighter at its Fighter's place), a routed army's dimmed, and
 * the Player is an arrow pointing the way their Fighter faces. The map is turned so the Player's army stands at the
 * bottom and the enemy at the top, as the Player first sees them: for Team 0, up is +z and +x is to the left (the way the
 * third-person camera shows it, looking along +z); for Team 1, turned half a turn (the camera looks along -z).
 *
 * Stage 2b of docs/plans/battle-objectives.md adds the Objectives (a ring in the Owner's colour, filled toward whoever is
 * winning it, with its letter) and each living Squad as a small arrow at its anchor, pointing the way it faces; the Player's own
 * army's Squads also draw a thin line to the Objective they are ordered to.
 *
 * Online (Stage 7), every other Player in the Battle has an arrow too, in their army's colour with a white outline
 * (`playerMarkers`): a Player who took over a Soldier looks like every other Soldier on the field, and not on the map.
 */
import { ATTACK, companionSlot, inDuel, presentPlayers, RESPAWN, traitorOf, type MapObjective, type MatchConfig, type SimState } from '../sim';
import type { BattleTuning } from '../tuning';
import { objectiveLetter } from './objectiveMarks';
import { pitMapColour } from './themeLook';
import { delverDoorStubs, delverMapMarks, markLabel, type DelverMapStatus } from './delverMapMarks';
import { paintKeyGlyph } from './keyGlyph';
import { ALLY, ENEMY, fillPolygon, INK, INK_FADED, ME, paintArrow, paintPlan, paintSlantStub, paintStub, paintText, paperSheet, type PixelRect } from './parchment';
import { isRevealed } from '../sim/delver/reveal';
import { lavaShapesOf, type FloorPlan } from '../sim/delver/plan';
import { isFree } from '../map/source';
import type { FighterState } from '../sim';

/** How many metres a Delver minimap shows from its centre (the local Fighter) to its edge. */
export const DELVER_MINIMAP_RADIUS = 24;
/** How many CSS pixels a Delver minimap's pixel is drawn as: the game's own pixel (`--px`). */
export const DELVER_MINIMAP_PIXEL = 2;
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
  if (config.format !== 'Gauntlet') return [];
  // A traitor (`me` in a traitor's slot, docs/plans/delver.md, Stage 8a) marks the whole party, Players and AI allies; nobody marks a traitor.
  // (The Companion, docs/plans/prisoner.md, is one of the AI allies, `f.team` 0 while it holds the slot.)
  const party = traitorOf(config, me) >= 0 ? [...config.teams.map((_, k) => k), companionSlot(config)] : presentPlayers(config, duel.delver?.away);
  return party.flatMap((k) => {
    const f = duel.fighters[k];
    return k === me || !f || f.team !== 0 || !inDuel(f) || f.death !== undefined ? [] : [{ fighter: k, team: f.team, position: { x: f.position.x, y: f.y, z: f.position.z }, facing: f.facing, hp: hpShare(f) }];
  });
}

const css = (colour: number): string => `#${colour.toString(16).padStart(6, '0')}`;

/** The minimap: a canvas the caller places, redrawn from a Battle's state each frame. */
export class Minimap {
  readonly canvas = document.createElement('canvas');
  private readonly ctx: CanvasRenderingContext2D;

  /** `px`: the map's side in CSS pixels. */
  constructor(
    private readonly battle: BattleTuning,
    private readonly px = 180,
  ) {
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = this.canvas.height = Math.round(px * ratio);
    this.canvas.style.width = this.canvas.style.height = `${px}px`;
    this.ctx = this.canvas.getContext('2d')!;
    this.ctx.scale(ratio, ratio);
  }

  /** Draw the map's `sites` (its Objectives), `state`'s armies and Squads, the other Players' arrows and Fighter `me` (the Player's slot) as a white arrow while it stands. */
  draw(state: SimState, me: number, sites: readonly MapObjective[] = []): void {
    const { ctx, px } = this;
    const crowd = state.crowd;
    const size = this.battle.field.size;
    ctx.clearRect(0, 0, px, px);
    ctx.fillStyle = 'rgba(28, 40, 22, 0.78)';
    ctx.fillRect(0, 0, px, px);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.strokeRect(0.5, 0.5, px - 1, px - 1);
    if (!crowd) return;
    const turned = state.fighters[me]?.team === 1;
    const dot = Math.max(1.5, px / 110);
    for (let k = 0; k < sites.length; k++) this.objective(sites[k]!, crowd.objectives.owner[k]!, crowd.objectives.progress[k]!, size, turned);
    for (const team of [0, 1]) {
      ctx.fillStyle = css(this.battle.soldier.colours[team]!);
      ctx.globalAlpha = crowd.rout?.team === team ? 0.45 : 1;
      for (let s = 0; s < crowd.x.length; s++) {
        if (!crowd.alive[s] || crowd.team[s] !== team) continue;
        const k = crowd.slot[s]!;
        const f = k >= 0 ? state.fighters[k] : undefined;
        const at = minimapPoint(f ? f.position.x : crowd.x[s]!, f ? f.position.z : crowd.z[s]!, size, px, turned);
        ctx.fillRect(at.x - dot / 2, at.y - dot / 2, dot, dot);
      }
    }
    ctx.globalAlpha = 1;
    this.squads(state, me, sites, size, turned);
    for (const m of playerMarkers(state, me)) this.arrow(minimapPoint(m.position.x, m.position.z, size, px, turned), minimapHeading(m.facing, turned), css(this.battle.soldier.colours[m.team]!), '#fff', 0.8);
    const f = state.fighters[me];
    if (!f || !inDuel(f)) return;
    this.arrow(minimapPoint(f.position.x, f.position.z, size, px, turned), minimapHeading(f.facing, turned), '#fff', '#000', 1);
  }

  /**
   * A Delver Run's minimap (docs/plans/delver.md, Stage 5), a pixel-art plan inked on parchment (issue #162, `parchment.ts`): the revealed Halls
   * (each as its `rects`, so no solid or pillar is drawn, or as its `outline`, washed by its kind) and Passages of `plan` as floor shapes (an unexplored doorway of a
   * revealed Hall as a stub dithering away, `delverDoorStubs`) in a window of DELVER_MINIMAP_RADIUS metres round Fighter `me` (turned as the
   * Battle's: up is +z, +x to the left), then the promoted enemies in the window, the revealed Halls' markers written as names (`markLabel`), the
   * party's arrows and `me`'s, big and red. Unrevealed space is bare paper. It is painted at one map pixel to `DELVER_MINIMAP_PIXEL` CSS pixels.
   */
  drawDelver(plan: FloorPlan, revealed: readonly number[], fighters: readonly FighterState[], me: number, status: DelverMapStatus): void {
    const n = Math.round(this.px / DELVER_MINIMAP_PIXEL);
    if (this.canvas.width !== n) {
      // A Delver minimap is pixel art: a small canvas shown scaled up, unsmoothed.
      this.canvas.width = this.canvas.height = n;
      this.canvas.style.imageRendering = 'pixelated';
    }
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(paperSheet(n), 0, 0);
    const f = fighters[me];
    // Without a living Fighter to follow, the map rests on the Entrance Hall.
    const home = plan.halls[plan.entrance]!;
    const centre = f && inDuel(f) ? { x: f.position.x, z: f.position.z } : { x: home.cx, z: home.cz };
    const scale = n / (2 * DELVER_MINIMAP_RADIUS);
    const at = (x: number, z: number) => ({ x: n / 2 - (x - centre.x) * scale, y: n / 2 - (z - centre.z) * scale });
    const box = (rect: FloorPlan['halls'][number]['rect']): PixelRect => {
      const a = at(rect.x1, rect.z1);
      const b = at(rect.x0, rect.z0);
      return { x0: a.x, y0: a.y, x1: b.x, y1: b.y };
    };
    // The plan stays inside the paper's frame.
    ctx.save();
    ctx.beginPath();
    ctx.rect(4, 4, n - 8, n - 8);
    ctx.clip();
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
    ctx.restore();
  }

  /** An Objective: a faint disc, a ring in the Owner's colour (grey for none), an arc inside it filled toward the Team winning it, and its letter. */
  private objective(site: MapObjective, owner: number, progress: number, size: number, turned: boolean): void {
    const { ctx, px } = this;
    const at = minimapPoint(site.x, site.z, size, px, turned);
    const r = (site.radius / size) * px;
    const colour = (team: number) => (team >= 0 ? css(this.battle.soldier.colours[team]!) : '#d8d2c4');
    ctx.beginPath();
    ctx.arc(at.x, at.y, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = colour(owner);
    ctx.stroke();
    if (progress !== 0) {
      ctx.beginPath();
      ctx.arc(at.x, at.y, r * 0.7, -Math.PI / 2, -Math.PI / 2 + Math.min(1, Math.abs(progress)) * Math.PI * 2);
      ctx.lineWidth = 2;
      ctx.strokeStyle = colour(progress > 0 ? 0 : 1);
      ctx.stroke();
    }
    ctx.font = `bold ${Math.max(8, px / 16)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    ctx.fillText(objectiveLetter(site), at.x, at.y + 0.5);
  }

  /** Each living Squad as an arrow at its anchor, in its army's colour; its own army's with a line to the Objective it is sent to. */
  private squads(state: SimState, me: number, sites: readonly MapObjective[], size: number, turned: boolean): void {
    const { ctx, px } = this;
    const s = state.crowd!.squads;
    const mine = state.fighters[me]?.team ?? 0;
    const routed = state.crowd!.rout?.team;
    for (let q = 0; q < s.team.length; q++) {
      if (s.living[q] === 0 || routed === s.team[q]) continue;
      const at = minimapPoint(s.x[q]!, s.z[q]!, size, px, turned);
      const colour = css(this.battle.soldier.colours[s.team[q]!]!);
      const target = s.target[q]!;
      if (s.team[q] === mine && !s.fall[q] && s.order[q]! !== RESPAWN && target < sites.length) {
        const to = minimapPoint(sites[target]!.x, sites[target]!.z, size, px, turned);
        ctx.beginPath();
        ctx.moveTo(at.x, at.y);
        ctx.lineTo(to.x, to.y);
        ctx.lineWidth = 0.75;
        ctx.strokeStyle = s.order[q] === ATTACK ? 'rgba(255, 90, 70, 0.45)' : 'rgba(110, 230, 120, 0.45)';
        ctx.stroke();
      }
      this.arrow(at, minimapHeading(s.heading[q]!, turned), s.fall[q] ? 'rgba(255, 255, 255, 0.5)' : colour, 'rgba(0, 0, 0, 0.8)', 0.5);
    }
  }

  /** An arrow at `at` pointing along `d`, `scale` of the Player's own size. */
  private arrow(at: { x: number; y: number }, d: { x: number; y: number }, fill: string, outline: string, scale: number): void {
    const { ctx, px } = this;
    const r = Math.max(5, px / 28) * scale;
    ctx.beginPath();
    ctx.moveTo(at.x + d.x * r, at.y + d.y * r);
    ctx.lineTo(at.x - d.x * r * 0.6 - d.y * r * 0.55, at.y - d.y * r * 0.6 + d.x * r * 0.55);
    ctx.lineTo(at.x - d.x * r * 0.25, at.y - d.y * r * 0.25);
    ctx.lineTo(at.x - d.x * r * 0.6 + d.y * r * 0.55, at.y - d.y * r * 0.6 - d.x * r * 0.55);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.strokeStyle = outline;
    ctx.lineWidth = 1.5;
    ctx.fill();
    ctx.stroke();
  }
}

