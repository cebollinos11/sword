/**
 * What a Delver Run's screen adds to a Duel's (`DuelScreen`, kind 'floor'): the Floor's Crowd drawn as impostors (loaded on the
 * Run's first frame, behind a loading bar), the pedestals' crate tops and the Floor marks, the party's name tags (online) and the
 * party Fighter a fallen Player watches.
 */
import type { MatchState, Pickup, SimState } from '../sim';
import type { TuningData } from '../tuning';
import { floorOf } from '../sim/delver';
import { crateTop } from '../render/pickupView';
import { crateStacked } from '../render/mapProps';
import { gateState, type DelverMarksView } from '../render/delverMarks';
import { partyMarkers } from '../render/minimap';
import { playersBySlot } from './battleHud';
import { LoadingBar, WARM_UP_DETAIL } from './loadingBar';
import { spectateTarget } from './spectateFollow';
import type { FloorCrowd } from './floorCrowd';
import type { Lineup } from '../controllers';
import type { MatchDriver } from './driver';
import type { Shell } from './screen';

export class FloorScreen {
  /** The Run's Crowd drawn as impostors, made on the Run's first frame (null while its code loads). */
  private crowd: FloorCrowd | null = null;
  private loading = false;
  /** The loading bar over the Run's first frames, while its Floor is built and its Soldiers' impostors bake; null once they are done. */
  private bar: LoadingBar | null = null;
  /** The Run's impostors are baked (or failed to): an offline Run waits for this before its first Tick. */
  settled = false;
  /** The Lineup the party's tags were last named from (a guest's arrives with the host's hello). */
  private taggedLineup: Lineup | null | undefined;
  /** The party Fighter a watching Delver Player's camera follows (`spectateTarget`), or -1. */
  private followed = -1;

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
   * frame: draw nothing yet, so the bar paints before the heavy work starts.
   */
  drawCrowd(match: MatchState, duel: SimState, alpha: number, seconds: number): boolean {
    if (!match.delver) return true;
    const { renderer } = this.shell;
    if (!this.crowd) {
      if (this.loading) return true;
      this.loading = true;
      const bar = new LoadingBar(this.shell.container, 'Entering the dungeon');
      bar.set(0.05, 'Building the Floor…');
      this.bar = bar;
      void import('./floorCrowd').then(({ FloorCrowd }) => {
        // (Left meanwhile.)
        if (!this.loading) return;
        const progress = (done: number, total: number) => bar.set(0.15 + 0.75 * (total === 0 ? 1 : done / total), done < total ? `Drawing the enemies ${done + 1} of ${total}…` : WARM_UP_DETAIL);
        const crowd = new FloorCrowd(renderer, this.tuning, match.config.teams.length, duel.arena, undefined, progress);
        this.crowd = crowd;
        // With the impostors in the scene, compile every shader the Run may come to draw while the bar is still up: else the
        // impostors as it lifts, the first Soldier promoted and the first Hit's blood each hitch as their shaders compile.
        void crowd.settled.then(() => (this.crowd === crowd ? renderer.warmUp() : undefined)).then(() => {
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

  /** The Floor's pedestal items stand on its crate props (`pedestal<n>`, in `plan.markers.pedestals` order): the top of each one's stack. False outside a Run's state. */
  crateTops(match: MatchState): false | ((p: Pickup) => number) {
    const plan = match.delver && floorOf(this.tuning, match.arena)?.plan;
    if (!plan) return false;
    return (p) => crateTop(crateStacked(`pedestal${plan.markers.pedestals.findIndex((m) => m.x === p.at.x && m.z === p.at.z)}`));
  }

  /** What the Renderer draws the Floor marks from, or null outside a Run's state. */
  marks(match: MatchState, me: number): DelverMarksView | null {
    const run = match.delver;
    const plan = run && floorOf(this.tuning, match.arena)?.plan;
    return run && plan ? { plan, restUsed: run.restUsed, me, fireRadius: this.tuning.delver.fireRadius, gate: gateState(plan, match.duel.crowd, run.wiped) } : null;
  }

  /** The party Fighter a watching Player's camera follows this frame (`spectating`: the local Fighter is out of the fight), or -1. */
  follow(spectating: boolean, curr: MatchState, me: number): number {
    this.followed = spectating && curr.delver ? spectateTarget(curr.config, curr.duel, me, this.followed) : -1;
    return this.followed;
  }

  /** Online, the party's other Players carry name tags on a Floor (offline there is nobody else to name); none during the Final Blow Shot. */
  tags(driver: MatchDriver, curr: MatchState, before: SimState, me: number, alpha: number, shot: boolean): void {
    const { partyTags, renderer } = this.shell;
    const tagged = driver.ping !== undefined && curr.delver !== undefined;
    partyTags.root.hidden = !tagged || shot;
    // A guest's session learns the Lineup from the host's hello, after the Match began: name the tags once it does.
    if (tagged && driver.lineup !== this.taggedLineup) this.tagNames(driver);
    if (tagged && !shot) partyTags.update(curr.duel, before, me, alpha, (p) => renderer.toScreen(p), partyMarkers(curr.config, curr.duel, me));
  }

  /** Free the Crowd view and its loading bar (the Run is over, or restarted, or the player left). */
  leave(): void {
    this.crowd?.dispose();
    this.crowd = null;
    this.loading = false;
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
