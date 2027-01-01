/**
 * What a Delver Run's screen adds to a Duel's (`DuelScreen`, kind 'floor'): the Floor's Crowd drawn as impostors (loaded on the
 * Run's first frame, behind a loading bar), the pedestals' crate tops and the Floor marks, the party's name tags (online) and the
 * party Fighter a fallen Player watches.
 */
import type { MirrorView } from '../render/magicMirror';
import type { DelverMirror } from '../sim/delver';
import type { DelverMirrorTuning } from '../tuning/delver';
import { secondsToTicks, type MirrorState } from '../sim';
import { prisonerTroop, runSeed, type CageState, type MatchState, type Pickup, type SimState } from '../sim';
import type { TuningData } from '../tuning';
import { arenaTuning, floorOf, floorTroops, type DelverPrisoner } from '../sim/delver';
import { defaultBody, type Body } from '../render/bodyModel';
import { teamColour } from '../render/fighterView';
import { prisonerFighter, type CageLook, type PrisonerFigure } from '../render/prisonerCage';
import { crateTop } from '../render/pickupView';
import { crateStacked } from '../render/mapProps';
import { floorDoors } from '../sim/delver/doors';
import { gateState, type DelverMarksView } from '../render/delverMarks';
import { partyMarkers } from '../render/minimap';
import { playersBySlot } from './battleHud';
import { LoadingBar, nextPaint, WARM_UP_DETAIL } from './loadingBar';
import { arenaToWarm, warmArena } from './arenaWorlds';
import { spectateTarget } from './spectateFollow';
import type { FloorCrowd } from './floorCrowd';
import type { Lineup } from '../controllers';
import type { MatchDriver } from './driver';
import type { Shell } from './screen';

/** How the magic mirror `mirror` looks in the Run's state `state` (docs/plans/mirror.md). */
export function mirrorLook(mirror: DelverMirror, state: MirrorState | undefined, rules: DelverMirrorTuning | undefined): MirrorView {
  const share = (phase: MirrorState['phase'], seconds: number | undefined) => (state?.phase === phase && seconds ? Math.min(1, state.ticks / secondsToTicks(seconds)) : 0);
  // (Its first Tick of cracking shows a crack already.)
  const crack = state?.phase === 'Cracking' ? 0.15 + 0.85 * share('Cracking', rules?.crackSeconds) : 0;
  return { mirror, stand: share('Whole', rules?.standSeconds), crack, burst: state?.phase === 'Burst' || state?.phase === 'Beaten' };
}

/** How a cage looks for what it did (`RunState.cage`): shut with its Prisoner until it acts. */
export const cageLook = (cage: CageState | undefined): CageLook => cage ?? 'Shut';

export class FloorScreen {
  /** The Run's Crowd drawn as impostors, made on the Run's first frame (null while its code loads). */
  private crowd: FloorCrowd | null = null;
  private loading = false;
  /** Behind the loading bar: the Floor is yet to be drawn (and so built) once, or it was and nothing is drawn until all is ready. Null: drawn as ever. */
  private hidden: 'unbuilt' | 'built' | null = null;
  /** The loading bar over the Run's first frames, while its Floor is built and its Soldiers' impostors bake; null once they are done. */
  private bar: LoadingBar | null = null;
  /** The Run's impostors are baked (or failed to): an offline Run waits for this before its first Tick. */
  settled = false;
  /** The Lineup the party's tags were last named from (a guest's arrives with the host's hello). */
  private taggedLineup: Lineup | null | undefined;
  /** The party Fighter a watching Delver Player's camera follows (`spectateTarget`), or -1. */
  private followed = -1;
  /** The Prisoner drawn in this Floor's cage (`prisoner`), made once per Floor (by Arena name). */
  private figure: { readonly arena: string; readonly figure: PrisonerFigure } | null = null;

  constructor(
    private readonly shell: Shell,
    private readonly tuning: TuningData,
    private readonly names: readonly string[] | null,
    driver: MatchDriver,
  ) {
    this.tagNames(driver);
  }

  /**
   * Draw the Run's Crowd for the frame about to be rendered (`alpha` of the way to the next Tick, of `duel`: the final-blow shot draws its own state). Its code loads on the Run's
   * first frame, behind a loading bar that stays up while the Floor is built (the first frame drawn) and the impostors bake. Returns false on that first
   * frame: draw nothing yet, so the bar paints before the heavy work starts. The next is drawn (it builds the Floor and the party), and then none until all
   * is ready: nobody sees them behind the bar, and each between two bakes would only make the load longer.
   */
  drawCrowd(match: MatchState, duel: SimState, alpha: number, seconds: number): boolean {
    if (!match.delver) return true;
    const { renderer } = this.shell;
    if (this.hidden === 'built') return false;
    if (this.hidden === 'unbuilt') {
      this.hidden = 'built';
      return true;
    }
    if (!this.crowd) {
      this.loading = true;
      this.hidden = 'unbuilt';
      const bar = new LoadingBar(this.shell.container, 'Entering the dungeon');
      bar.set(0.05, 'Building the Floor…');
      this.bar = bar;
      void import('./floorCrowd').then(({ FloorCrowd }) => {
        // (Left meanwhile.)
        if (!this.loading) return;
        const progress = (done: number, total: number) => bar.set(0.15 + 0.75 * (total === 0 ? 1 : done / total), done < total ? `Drawing the enemies ${done + 1} of ${total}…` : WARM_UP_DETAIL);
        const crowd = new FloorCrowd(renderer, this.tuning, match.config.teams.length, duel.arena, undefined, progress);
        this.crowd = crowd;
        // With the impostors in the scene, build the next Floor ahead (`warmArena`) and compile every shader the Run may come to draw
        // while the bar is still up: else the Floor's first Tick builds the next Floor (`DuelScreen.warmNextArena`, half a second of
        // generating and judging) just as the bar lifts, and the impostors, the first Soldier promoted and the first Hit's blood each
        // hitch as their shaders compile. The later `warmNextArena` then only reads the caches.
        void crowd.settled
          .then(() => (this.crowd === crowd ? this.buildNext(match, bar) : undefined))
          .then(() => (this.crowd === crowd ? renderer.warmUp() : undefined))
          .then(async () => {
            if (this.crowd !== crowd) return;
            // The first whole frames, still behind the bar: the first time a shader draws is slow too.
            this.hidden = null;
            await nextPaint();
            await nextPaint();
            if (this.crowd !== crowd) return;
            this.settled = true;
            if (this.bar === bar) this.bar = null;
            bar.finish();
          });
      });
      return false;
    }
    this.crowd.update(duel, alpha, seconds, renderer.camera);
    return true;
  }

  /** Bake ahead the looks of Floor `arena` (the one the party descends to) and of the Floor after it (`FloorCrowd.prepare`). */
  prepare(arena: string): Promise<void> {
    return this.crowd?.prepare(arena) ?? Promise.resolve();
  }

  /** Build the Run's next Floor (`arenaToWarm`: none on the last) now, behind `bar`, once the bar has painted that it is doing so. */
  private async buildNext(match: MatchState, bar: LoadingBar): Promise<void> {
    const next = arenaToWarm(match);
    if (next === null) return;
    bar.set(0.9, 'Building the next Floor…');
    await nextPaint();
    // (Left meanwhile.)
    if (!this.crowd) return;
    try {
      warmArena(this.shell.arenaWorld, this.tuning, next);
    } catch (e) {
      // Tried again on the Floor's first Tick, as before.
      console.error('Building the next Floor ahead failed', e);
    }
    bar.set(0.95, WARM_UP_DETAIL);
  }

  /**
   * The Floor's pedestal and cache items stand on its crate props (`pedestal<n>` in `plan.markers.pedestals` order, `cache<n>` in `plan.markers.caches`
   * order): the top of each one's stack. False outside a Run's state.
   */
  crateTops(match: MatchState): false | ((p: Pickup) => number) {
    const plan = match.delver && floorOf(this.tuning, match.arena)?.plan;
    if (!plan) return false;
    const at = (ms: readonly { x: number; z: number }[], p: Pickup) => ms.findIndex((m) => m.x === p.at.x && m.z === p.at.z);
    return (p) => crateTop(crateStacked(p.cache ? `cache${at(plan.markers.caches ?? [], p)}` : `pedestal${at(plan.markers.pedestals, p)}`));
  }

  /** What the Renderer draws the Floor marks from, or null outside a Run's state. */
  marks(match: MatchState, me: number): DelverMarksView | null {
    const run = match.delver;
    const plan = run && floorOf(this.tuning, match.arena)?.plan;
    if (!run || !plan) return null;
    const pr = plan.markers.prisoners?.[0];
    const cage = pr ? { prisoner: pr, look: cageLook(run.cage), figure: this.prisoner(match, pr) } : undefined;
    const glass = plan.markers.mirror;
    const mirror = glass && mirrorLook(glass, run.mirror, this.tuning.delver.floor.mirror);
    const doors = run.doors && { plan: floorDoors(plan, this.tuning.delver.doors), state: run.doors };
    return { plan, restUsed: run.restUsed, me, fireRadius: this.tuning.delver.fireRadius, gate: gateState(plan, match.duel.crowd, run.unlocked), ...(cage ? { cage } : {}), ...(mirror ? { mirror } : {}), ...(doors ? { doors } : {}) };
  }

  /**
   * The Prisoner of the Floor of `match` in cage `pr` (docs/plans/prisoner.md): its Troop (`prisonerTroop`, of the Run's seed and the Floor), drawn
   * in its Body and the colour it will wear as the Companion, slumped against the rear bars (`prisonerFighter`). Made once per Floor.
   */
  private prisoner(match: MatchState, pr: DelverPrisoner): PrisonerFigure {
    if (this.figure?.arena === match.arena) return this.figure.figure;
    const tuning = arenaTuning(this.tuning, match.arena);
    const troop = prisonerTroop(tuning, runSeed(match.config.arena), match.delver!.floor);
    const body = (floorTroops(tuning.delver).troops[troop]?.bodies[0] ?? defaultBody()) as Body;
    // The Companion's colour: Team 0's next shade after the party's (`drawColours`; the traitors' slots between are Team 1's).
    const figure = { fighter: prisonerFighter(tuning, match.arena, pr, troop), body, colour: teamColour(0, match.config.teams.length), tuning };
    this.figure = { arena: match.arena, figure };
    return figure;
  }

  /** A picture of an enemy of Prefab `prefab` (its impostor, in the enemies' colour), once its impostor is baked; undefined before. */
  portrait(prefab: number): string | undefined {
    return this.crowd?.portrait(prefab, this.tuning.battle.soldier.colours[1] ?? 0xffffff);
  }

  /** The party Fighter a watching Player's camera follows this frame (`spectating`: the local Fighter is out of the fight), or -1. */
  follow(spectating: boolean, curr: MatchState, me: number): number {
    this.followed = spectating && curr.delver ? spectateTarget(curr.config, curr.duel, me, this.followed) : -1;
    return this.followed;
  }

  /** Online, the party's other Players carry name tags on a Floor, with what they do on their inventory screen (offline there is nobody else to name); none during the Final Blow Shot. */
  tags(driver: MatchDriver, curr: MatchState, before: SimState, me: number, alpha: number, shot: boolean): void {
    const { partyTags, renderer } = this.shell;
    const tagged = driver.ping !== undefined && curr.delver !== undefined;
    partyTags.root.hidden = !tagged || shot;
    // A guest's session learns the Lineup from the host's hello, after the Match began: name the tags once it does.
    if (tagged && driver.lineup !== this.taggedLineup) this.tagNames(driver);
    if (tagged && !shot) partyTags.update(curr.duel, before, me, alpha, (p) => renderer.toScreen(p), partyMarkers(curr.config, curr.duel, me), (fighter) => driver.activityOf?.(fighter) ?? null);
  }

  /** Free the Crowd view and its loading bar (the Run is over, or restarted, or the player left). */
  leave(): void {
    this.crowd?.dispose();
    this.crowd = null;
    this.loading = false;
    this.hidden = null;
    this.settled = false;
    this.bar?.dispose();
    this.bar = null;
  }

  /** Name the party's tags by Fighter slot from the driver's Lineup. (A traitor tags the party's AI allies too, as `AI`.) */
  private tagNames(d: MatchDriver): void {
    this.taggedLineup = d.lineup;
    this.shell.partyTags.setNames(playersBySlot(d.lineup ?? [], this.names ?? []).map((n, k) => n ?? (d.lineup?.[k]?.team === 0 ? 'AI' : undefined)));
  }
}
