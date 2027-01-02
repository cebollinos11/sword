import type { KitName } from './delverLook';
import * as THREE from 'three';
import type { CameraCollider } from './cameraCollider';
import { reflectionAt, arenaOf, fighterPose, swingingBlade, type Layout, type MatchEvent, type Pickup, type SimState, type Vec3 } from '../sim';
import { sizedTuning, weaponByName, type TroopTuning, type TuningData } from '../tuning';
import { BlobShadows } from './blobShadow';
import { closeCameraFade, inHoldWith, PARTNER_FADE } from './closeCamera';
import { forcedBody, isBloodless, isBody, randomBody, type Body } from './bodyModel';
import { DaggerViews, type DrawnLook } from './daggerView';
import { DelverMarks, type DelverMarksView } from './delverMarks';
import { wieldedStyles } from './enchantGlow';
import { LostWeaponMark } from './lostWeaponMark';
import { PickupFlights } from './pickupFlights';
import { pickupIconHeight, PickupMarks } from './pickupMarks';
import { ITEM_HEIGHT, type PickupView } from './pickupView';
import { WhiteOuts } from './whiteOut';
import { drawnPose, fighterColours, FighterView, type DrawnPose } from './fighterView';
import { FlailSwing } from './flailSwing';
import { HeadLooks } from './headLook';
import { BodySways } from './bodySway';
import { goreEnabled } from './gore';
import { ImpactEffects } from './impacts';
import { wieldedGrade } from './gradeColours';
import { Stage } from './stage';
import { SwingTrails } from './swingTrail';
import { WhirlwindEffects } from './whirlwindView';
import { effectTrail, EffectViews } from './effectView';
import { ShaderWarmUp } from './warmUp';
import { arenaTuning } from '../sim/delver';
import { shutDoors } from '../sim/delver/doors';
import { ViewCones } from './viewCones';
import { FootstepRings } from './footstepRings';
import { RestoreEffects } from './restoreEffects';

/** The Tuning Data a Match on Arena `name` is played with (it holds the Arena), and the Arena's Layout if it is generated. */
export type ArenaWorld = (name: string) => { readonly tuning: TuningData; readonly layout?: Layout };

/** Each held Pool slot's Soldier, by slot, for a Crowd's `slot` list: cached per list, which the Simulation replaces (never edits) when it changes, so a frame between Ticks costs nothing. */
const heldCache = new WeakMap<readonly number[], Map<number, number>>();
function heldSoldiers(slot: readonly number[]): Map<number, number> {
  let held = heldCache.get(slot);
  if (!held) {
    held = new Map();
    for (let s = 0; s < slot.length; s++) if (slot[s]! >= 0) held.set(slot[s]!, s);
    heldCache.set(slot, held);
  }
  return held;
}

/**
 * Every Fighter's colour in `state`. A Battle's Fighters wear their Team's soldier colour (`soldierColours`); a Delver Run's keep
 * the Duel's colours for the party (Team 0, shaded by place) and a promoted Soldier of the Warbands wears Team 1's soldier colour,
 * as its impostor does; a Reflection (docs/plans/mirror.md) wears its original's very shade; any other state has the Duel's.
 */
export function drawColours(state: Pick<SimState, 'crowd' | 'delver' | 'fighters'>, soldierColours: readonly number[], troops?: readonly Pick<TroopTuning, 'tint'>[]): number[] {
  if (!state.crowd) return fighterColours(state.fighters.map((f) => f.team));
  if (!state.delver) return state.fighters.map((f) => soldierColours[f.team] ?? 0xffffff);
  const duel = fighterColours(state.fighters.map((f) => f.team));
  // On a Floor, a Pool slot holding a Soldier (promoted, or a traitor's) wears its Troop's tint, as its impostor does (docs/plans/delver-troops.md).
  const crowd = state.crowd;
  const held = troops ? heldSoldiers(crowd.slot) : undefined;
  return state.fighters.map((f, i) => {
    if (f.team === 0) return duel[i]!;
    const original = reflectionAt(state.delver?.mirror, i);
    if (original) return duel[original.of]!;
    const s = held?.get(i);
    const tint = s === undefined ? undefined : troops?.[crowd.troop[s] ?? 0]?.tint;
    return tint ?? soldierColours[f.team] ?? 0xffffff;
  });
}

/**
 * Three.js view of the Simulation. Reads Simulation state, interpolates the
 * solved Skeletons between the previous and current Tick (or draws a fallen
 * Fighter's Death Ragdoll), and never writes back. A Benched Fighter (a Run's
 * Team 1 slot its Hall leaves empty) is not drawn at all: no model, no shadow,
 * no dagger in hand, no trail. A Run's Floor also draws its Stairs and fires (`DelverMarks`).
 *
 * In a Battle (docs/plans/big-battle.md) every Fighter wears its Team's soldier colour (`battle.soldier.colours`), and a
 * Fighter Pool slot can be faded (`setFades`): a slot just freed keeps drawing the pose it last showed while it fades out.
 */
export class Renderer {
  private readonly stage: Stage;
  /** Each Fighter's view, its colour and Body, and whether that Body was a player's choice (rather than random). */
  private readonly views: ({ view: FighterView; colour: number; body: Body; chosen: boolean } | undefined)[] = [];
  /** One Body for everyone, when the page URL asks for it. */
  private readonly forced = forcedBody();
  /** The Fighter the local player drives (-1: none, e.g. behind the menu) and the Body they chose. */
  private player: { fighter: number; body: Body } = { fighter: -1, body: 'female' };
  /** The Fighter seen from inside its head (`setFirstPerson`): its body is not drawn, only its Weapon. -1: none. */
  private firstPerson = -1;
  /** The Bodies the other players chose, by Fighter (undefined: none, so a random one). */
  private others: readonly (string | undefined)[] = [];
  private lastDraw = performance.now();
  /** The Arena last drawn. */
  private arena = '';
  /** Hit and Block bursts: the game loop feeds it each new Tick's events, like audio. */
  readonly impacts: ImpactEffects;
  private readonly daggers: DaggerViews;
  private readonly shadows = new BlobShadows();
  private readonly trails: SwingTrails;
  private readonly whirls: WhirlwindEffects;
  private readonly effects: EffectViews;
  private readonly delverMarks = new DelverMarks();
  /** The Warband Soldiers' view cones on a Delver Floor (a developer view; the game loop feeds and hides it). */
  readonly viewCones = new ViewCones();
  /** The footsteps the audio played, as rings on the ground (a dev view, `?dev=1`, Show Footsteps). */
  readonly footstepRings = new FootstepRings();
  /** The glow and rising motes of a Fighter healed, and the pillar of light of one revived (the game loop feeds it each new Match Tick's events). */
  readonly restores = new RestoreEffects();
  private delver: DelverMarksView | null = null;
  private readonly pickupMarks: PickupMarks;
  private pickups: readonly PickupView[] = [];
  /** The items flying from where they lay into the Fighters that took them (`takePickups`). */
  private readonly pickupFlights: PickupFlights;
  /** The mark on the local Player's own Lost Weapon (docs/plans/disarm.md). */
  private readonly lostMark: LostWeaponMark;
  /** Each Fighter's share of its model to show (`setFades`); null: all of every one. */
  private fades: ((fighter: number) => number) | null = null;
  /** The pose each Fighter was last drawn in, held for a slot fading out once it is no longer drawn. */
  private readonly lastPoses: (DrawnPose | undefined)[] = [];
  /** Each Fighter's flail ball swinging on its chain with the Fighter's inertia (drawing only). */
  private readonly swings: FlailSwing[] = [];
  /** Each Fighter's head turning toward the enemy it faces (drawing only). */
  private readonly heads = new HeadLooks();
  /** Each Fighter's body leaning, breathing and jolted on top of its Motions (drawing only). */
  private readonly sways = new BodySways();
  /** How white each Fighter changing Size is drawn (docs/plans/forms.md). */
  private readonly whiteOuts = new WhiteOuts();
  /** Compiles ahead what the scene may come to draw (`warmUp`); null until first asked. */
  private warm: ShaderWarmUp | null = null;
  /** Scratch for `toScreen`. */
  private readonly projected = new THREE.Vector3();

  /**
   * `world` gives, for each Arena name a Match is played on, the Tuning Data holding it and its Layout (a Random Map's
   * Generated Arena is drawn from its Kit's model); by default every Arena is one of `tuning`'s own.
   */
  constructor(
    container: HTMLElement,
    private readonly tuning: TuningData,
    private readonly world: ArenaWorld = () => ({ tuning }),
  ) {
    this.stage = new Stage(container, tuning);
    this.resized.observe(this.stage.canvas);
    for (const e of ['resize', 'scroll']) window.addEventListener(e, this.forgetRect, true);
    this.pickupMarks = new PickupMarks(tuning);
    this.pickupFlights = new PickupFlights(tuning);
    this.lostMark = new LostWeaponMark(tuning.disarm.reach);
    this.impacts = new ImpactEffects(this.stage.scene, tuning);
    this.daggers = new DaggerViews(this.stage.scene);
    // A Throwable that ran out of Ticks falls on and lodges where it lands (render-only): a Fuma showers sparks there, as one the Simulation stuck does.
    this.daggers.onLodge = (point, look) => {
      if (look === 'fuma') this.impacts.spark({ kind: 'Spark', point, strength: 1 });
      this.lodgeSound?.(point, look, this.arena);
    };
    this.trails = new SwingTrails(this.stage.scene);
    this.whirls = new WhirlwindEffects(this.stage.scene);
    this.effects = new EffectViews(this.stage.scene);
    this.impacts.effects = this.effects;
    this.impacts.onFlash = this.impacts.fireworks.onFlash = (flash) => this.stage.flash(flash);
    this.daggers.fireworks = this.impacts.fireworks;
    this.impacts.sways = this.sways;
    this.impacts.bloodless = (i) => isBloodless(this.bodyOf(i));
    this.stage.scene.add(this.shadows.root);
    this.stage.scene.add(this.delverMarks.root);
    this.stage.scene.add(this.pickupMarks.root);
    this.stage.scene.add(this.pickupFlights.root);
    this.stage.scene.add(this.lostMark.root);
    this.stage.scene.add(this.viewCones.root);
    this.stage.scene.add(this.footstepRings.root);
    this.stage.scene.add(this.restores.root);
  }

  /** Where the canvas is in the page, read once and again only when it may have moved (`forgetRect`): each read after the HUD wrote to the page lays the whole page out. */
  private canvasRect: DOMRect | null = null;
  private readonly forgetRect = (): void => void (this.canvasRect = null);
  private readonly resized = new ResizeObserver(this.forgetRect);

  /**
   * Where the point (Arena metres) was drawn on screen in the last frame, in CSS px from the canvas's top left, or null
   * when it is behind the camera (or off to the side by more than the screen): for labels the HUD floats over the Arena.
   */
  toScreen(p: { readonly x: number; readonly y: number; readonly z: number }): { x: number; y: number } | null {
    const v = this.projected.set(p.x, p.y, p.z).project(this.stage.camera);
    if (v.z > 1 || Math.abs(v.x) > 1.2 || Math.abs(v.y) > 1.2) return null;
    const rect = (this.canvasRect ??= this.stage.canvas.getBoundingClientRect());
    return { x: rect.left + ((v.x + 1) / 2) * rect.width, y: rect.top + ((1 - v.y) / 2) * rect.height };
  }

  /**
   * Called when a Blocked Throwing Knife, flying off, lands at `point` on Arena `arena` (render-only, so its clatter comes from
   * here, not the Simulation's events).
   */
  set onDaggerClatter(play: ((point: Vec3, look: DrawnLook, arena: string) => void) | null) {
    this.daggers.onClatter = play && ((point, look) => play(point, look, this.arena));
  }

  private lodgeSound: ((point: Vec3, look: DrawnLook, arena: string) => void) | null = null;

  /**
   * Called when a Throwable that ran out of Ticks in mid-air, falling on, lodges at `point` in a Wall or the floor of Arena `arena` (render-only, like
   * a clatter), with its look.
   */
  set onThrowableLodge(play: ((point: Vec3, look: DrawnLook, arena: string) => void) | null) {
    this.lodgeSound = play;
  }

  /** Called when a Hit's blood spray first strikes the floor or a Wall of Arena `arena`, at `point`, `strength` 0..1 (render-only, like a clatter). */
  set onSplatter(play: ((point: Vec3, strength: number, arena: string) => void) | null) {
    this.impacts.onSplatter = play && ((point, strength) => play(point, strength, this.arena));
  }

  /** The game camera (the game loop places it, e.g. behind the local Fighter). */
  get camera(): THREE.PerspectiveCamera {
    return this.stage.camera;
  }

  /** Widen (or, negative, narrow) the game camera's view by `degrees`, until told otherwise. */
  shiftFov(degrees: number): void {
    this.stage.shiftFov(degrees);
  }

  get canvas(): HTMLCanvasElement {
    return this.stage.canvas;
  }

  /** Take the canvas out of the page and let go of the WebGL context (see `Stage.dispose`). */
  dispose(): void {
    this.resized.disconnect();
    for (const e of ['resize', 'scroll']) window.removeEventListener(e, this.forgetRect, true);
    this.whirls.dispose();
    this.effects.dispose();
    this.impacts.dispose();
    this.pickupFlights.dispose();
    this.lostMark.dispose();
    this.warm?.dispose();
    this.stage.dispose();
  }

  /** The WebGL renderer drawing it (e.g. to bake a Battle's impostor atlas with). */
  get gl(): THREE.WebGLRenderer {
    return this.stage.renderer;
  }

  /** The scene, for a view drawn alongside the Fighters (a Battle's Crowd). */
  get scene(): THREE.Scene {
    return this.stage.scene;
  }

  /**
   * From the next frame on, how much of each Fighter's model shows (0 to 1, dithered between), or null for all of each.
   * A Benched Fighter with a share above 0 is drawn in the pose it last showed (a Battle's slot fading out after its Demotion).
   */
  setFades(fades: ((fighter: number) => number) | null): void {
    this.fades = fades;
  }

  /**
   * Compile now, behind a loading screen, the shaders Arena `arena` (by default the one last drawn) may come to need (`ShaderWarmUp`): its model once
   * loaded, every kind of Body whole and dithered in, blood, flesh and the impact effects, so none is compiled mid-play; and wait for the
   * models of the Fighters already drawn. Resolves once
   * they are ready, and never rejects: a warm-up that fails is logged, and the shaders then compile as they are first drawn.
   * From then on each new Arena drawn (a Run's next Floor) is warmed the same way as it is first drawn.
   */
  async warmUp(arena: string = this.arena): Promise<void> {
    const warm = (this.warm ??= new ShaderWarmUp(this.tuning));
    // Shown now if it is not yet (a Battle draws nothing until its impostors are baked): its model and lights are what is compiled for.
    this.showArena(arena, false);
    try {
      await this.stage.ready();
      // The Fighters already drawn (a Duel's, behind its bar) with their models in, so their textures are uploaded with the scene's.
      // Only theirs: the warm-up itself needs no model loaded (`ShaderWarmUp`).
      await Promise.all(this.views.map((slot) => slot?.view.ready));
      await warm.compile(this.stage.renderer, this.stage.scene, this.stage.camera);
    } catch (e) {
      console.error('Shader warm-up failed', e);
    }
  }

  /**
   * Build Arena `name`'s drawn model ahead, without drawing it (`Stage.prepare`: a Delver Floor's, the rest are built as they are first
   * drawn), so the frame that first draws it only takes it from the cache. A Run's next Floor, while the screen between Floors is dark.
   */
  prepareArena(name: string): void {
    this.stage.prepare(name, this.world(name).tuning);
  }

  /** Resolves once the Arena last drawn is in (its model loaded), at once for one drawn without a model. */
  ready(): Promise<void> {
    return this.stage.ready();
  }

  /** The kit the drawn Delver Floor or Duel room is lit as; null in any other Arena. */
  get kit(): KitName | null {
    return this.stage.kit;
  }

  /** Draw the Arena's collision geometry over a see-through model (a developer view), or not. */
  setColliders(on: boolean): void {
    this.stage.setColliders(on);
  }

  /** How the pickups lying on the Floor are drawn (`pickupViews`) from the next frame on; the hidden ones are skipped (none: none drawn). */
  setPickups(views: readonly PickupView[]): void {
    this.pickups = views;
  }

  /**
   * A new Tick's takes (`ItemTaken` events): each item's icon flies from where it was last drawn lying (`setPickups`; else over its spot in
   * `pickups`, the Run's) into the chest of the Fighter that took it, for every Player to see who took what.
   */
  takePickups(events: readonly MatchEvent[], pickups: readonly Pickup[]): void {
    for (const e of events) {
      if (e.type !== 'ItemTaken') continue;
      const view = this.pickups.find((v) => v.id === e.id);
      const at = view?.at ?? pickups[e.id]?.at;
      if (!at) continue;
      const from = { x: at.x, y: at.y + (view ? pickupIconHeight(view) : ITEM_HEIGHT), z: at.z };
      const to = this.chestOf(e.fighter) ?? { x: from.x, y: from.y + 0.6, z: from.z };
      this.pickupFlights.launch(e.id, e.item.name, e.item.grade, from, e.fighter, to);
    }
  }

  /** Fighter `i`'s chest as it was last drawn, or undefined when it has not been. */
  private chestOf(i: number): Vec3 | undefined {
    return this.lastPoses[i]?.joints.chest;
  }

  /** A Delver Run's Floor marks (Stairs, fires and their rings) from the next frame on; null outside a Delver Run. */
  setDelver(view: DelverMarksView | null): void {
    this.delver = view;
    // A Door standing shut stops the camera, as it stops bodies.
    this.stage.collider.doors = view?.doors ? shutDoors(view.doors.plan, view.doors.state) : [];
  }

  /** Keeps the camera inside the Arena last drawn. */
  get collider(): CameraCollider {
    return this.stage.collider;
  }

  /**
   * The local player drives Fighter `fighter` (-1: none) and wears `body`; the others wear what
   * their players chose (see setChosenBodies), or a random model (unless the page URL forces one Body on everyone). Takes effect at once.
   */
  setPlayer(fighter: number, body: Body): void {
    this.player = { fighter, body };
  }

  /** Fighter `fighter` is seen from inside its head (-1: none): from the next frame on its body is hidden and only its Weapon drawn. */
  setFirstPerson(fighter: number): void {
    this.firstPerson = fighter;
  }

  /**
   * Where Fighter `i`'s head is drawn a share `alpha` of the way from Tick `prev` to Tick `curr` (its centre), for the first-person
   * camera; null if it is not standing in the Duel (fallen, Benched, or not in it).
   */
  headOf(prev: SimState, curr: SimState, i: number, alpha: number): Vec3 | null {
    const f = curr.fighters[i];
    if (!f || f.death || f.benched) return null;
    const { tuning } = this.world(curr.arena);
    const b = fighterPose(f, tuning).joints.head;
    const g = prev.fighters[i];
    const a = g && !g.death ? fighterPose(g, tuning).joints.head : b;
    return { x: a.x + (b.x - a.x) * alpha, y: a.y + (b.y - a.y) * alpha, z: a.z + (b.z - a.z) * alpha };
  }

  /** The Body Fighter `i` is drawn as now (it gives the Fighter its Voice); undefined before it is first drawn. */
  bodyOf(i: number): Body | undefined {
    return this.forced ?? this.views[i]?.body;
  }

  /** The Bodies the other players chose, by Fighter; a Fighter with none (an AI) wears a random one. Takes effect at once. */
  setChosenBodies(byFighter: readonly (string | undefined)[]): void {
    this.others = byFighter;
  }

  /** A new Match: every Fighter no player chose a Body for is dressed afresh in a random model. */
  recast(): void {
    for (const slot of this.views) if (slot) this.drop(slot.view);
    this.views.length = 0;
    // Sparse (only Fighters that drew a flail have one); the next Match makes them afresh.
    this.swings.length = 0;
    this.heads.reset();
    this.sways.reset();
  }

  /** Take a Fighter's view out of the scene and free what it made (its materials, and the pieces of a cut Body). */
  private drop(view: FighterView): void {
    this.stage.scene.remove(view.root);
    view.dispose();
  }

  /**
   * Put Arena `name` on the Stage (nothing changes if it is already there) and return its world. A new Arena after a warm-up
   * (a Run's next Floor, a Random Map's next Duel) is warmed too, in the background, unless `rewarm` is off (`warmUp` itself):
   * a shader is compiled for the lights it is lit by.
   */
  private showArena(name: string, rewarm = true): ReturnType<ArenaWorld> {
    const world = this.world(name);
    const fresh = name !== this.arena;
    if (fresh) this.pickupFlights.clear();
    this.arena = name;
    this.stage.setArena(name, world.tuning, world.layout);
    if (fresh && rewarm && this.warm) void this.warmUp();
    return world;
  }

  /**
   * Draw a frame between Tick `prev` and Tick `curr`; `alpha` in [0, 1]. Each Fighter wears its team's colour.
   * `timeScale` slows the effects that run on wall time (sparks, spinning daggers) to match a slowed-down replay.
   */
  render(prev: SimState, curr: SimState, alpha: number, timeScale = 1): void {
    const world = this.showArena(curr.arena);
    const colours = drawColours(curr, world.tuning.battle.soldier.colours, world.tuning.battle.troops);
    const now = performance.now();
    const seconds = ((now - this.lastDraw) / 1000) * timeScale;
    const tick = prev.tick + (curr.tick - prev.tick) * alpha;
    // Blood & gore off: a fallen body drops whole.
    const dismember = goreEnabled();
    const arena = arenaOf(arenaTuning(world.tuning, curr.arena), curr.arena);
    this.sways.step(prev, curr, alpha, world.tuning);
    const solved = curr.fighters.map((f, i): DrawnPose | undefined => {
      if (f.benched) return undefined;
      const pose = drawnPose(prev, curr, i, alpha, world.tuning, dismember, (p) => this.sways.apply(i, prev, curr, p, world.tuning.sway));
      if (!pose.flail) {
        this.swings[i]?.reset();
        return pose;
      }
      const swing = (this.swings[i] ??= new FlailSwing());
      return { ...pose, flail: swing.step(pose.flail, weaponByName(sizedTuning(world.tuning, f.size), f.weapon), seconds, tick) };
    });
    const looks = this.heads.step(curr, solved, arena, seconds, tick);
    const poses = solved.map((p, i) => p && { ...p, look: looks[i]! });
    curr.fighters.forEach((f, i) => {
      let slot = this.views[i];
      const fade = this.fades ? this.fades(i) : 1;
      const pose = poses[i] ?? (fade > 0 ? this.lastPoses[i] : undefined);
      // The player's own body fades as the camera (placed before this frame is drawn) comes close, so the view never shows its inside;
      // its Weapon stays, as in first person.
      const bodyFade = pose && i === this.player.fighter && i !== this.firstPerson ? closeCameraFade(this.stage.camera.position, pose, f.size?.height ?? 1) : 1;
      // So does the whole of one it has in a hold, or has flung, as it goes past the camera, and of one that holds it.
      const partnerFade = pose && inHoldWith(curr.fighters, i, this.player.fighter) ? closeCameraFade(this.stage.camera.position, pose, (f.size?.height ?? 1) * PARTNER_FADE) : 1;
      if (poses[i]) this.lastPoses[i] = poses[i];
      if (!pose || fade <= 0) {
        if (slot) slot.view.root.visible = false;
        return;
      }
      const other = this.others[i];
      // A Reflection (docs/plans/mirror.md) is drawn in the very Body its original is, an AI ally's random one too.
      const original = reflectionAt(curr.delver?.mirror, i);
      const picked = i === this.player.fighter ? this.player.body : ((original && this.views[original.of]?.body) ?? (other !== undefined && isBody(other) ? other : undefined));
      const chosen = picked !== undefined;
      // A fallen Fighter keeps the Body it fell in (a Run's Companion's Troop is no longer named once it falls).
      const body = this.forced ?? picked ?? (slot && (!slot.chosen || f.death) ? slot.body : randomBody());
      // A slot fading out keeps the view it was drawn with.
      if (!slot || (poses[i] && (slot.colour !== colours[i] || slot.body !== body))) {
        // First sight of this Fighter, a new Match put another team in its slot, or it changed Body.
        if (slot) this.drop(slot.view);
        slot = { view: new FighterView(colours[i]!, this.tuning, body), colour: colours[i]!, body, chosen };
        this.views[i] = slot;
        this.stage.scene.add(slot.view.root);
      }
      slot.view.root.visible = true;
      slot.view.bodyVisible = i !== this.firstPerson && bodyFade > 0;
      slot.view.setFade(fade * partnerFade, bodyFade);
      slot.view.setBlood(this.impacts.blades.marksOf(i));
      slot.view.setWounds(this.impacts.bodies.marksOf(i));
      slot.view.setGrade(wieldedGrade(f));
      slot.view.setEnchants(wieldedStyles(f, this.tuning), now / 1000);
      slot.view.update(pose, weaponByName(sizedTuning(this.tuning, f.size), f.weapon), f.size, pose.pieces);
      slot.view.setWhiteOut(this.whiteOuts.step(i, f, tick, world.tuning));
      slot.view.setStrike(this.impacts.strikes.lookOf(i, tick, now / 1000));
    });
    // A smaller Match than the last one: hide the Fighters it does not have.
    for (let i = curr.fighters.length; i < this.views.length; i++) if (this.views[i]) this.views[i]!.view.root.visible = false;
    this.delverMarks.update(curr.delver ? this.delver : null, this.stage.glow);
    // A body in pieces casts its shadow from the piece with the pelvis.
    this.shadows.update(poses.map((p) => p?.pieces?.poses[0] ?? p), arena);
    this.delverMarks.animate(seconds);
    this.stage.shadeDoors(this.delverMarks.doorLeaves);
    this.pickupMarks.update(this.pickups, seconds);
    this.pickupFlights.update(seconds, (i) => (poses[i] ? this.chestOf(i) : undefined));
    const mine = curr.fighters[this.player.fighter];
    this.lostMark.update(mine && mine.hp > 0 ? poses[this.player.fighter]?.lost : undefined, seconds);
    this.impacts.fireworks.arena = arena;
    this.daggers.update(prev, curr, alpha, seconds, poses, arena, world.tuning);
    this.impacts.drip(poses, seconds);
    this.impacts.update(seconds);
    this.stage.fadeFlash(seconds);
    this.restores.update(seconds);
    // A flail's trail follows its drawn ball (on the simulated one through Release, so it traces what hits).
    // A dual Weapon's trail and whirl follow the sword that swings.
    const swung = (i: number) => (curr.fighters[i] ? swingingBlade(poses[i]!, curr.fighters[i]!) : poses[i]!.blade);
    this.trails.update(prev, curr, poses.map((p, i) => p && (p.flail ? { ...p.blade, tip: p.flail.ball } : swung(i))), seconds, (i) => effectTrail(curr, i, world.tuning));
    // A Fighter hidden or faded out (a Battle's slot drawn as its impostor) shows no whirl either.
    this.whirls.update(prev, curr, alpha, poses.map((p, i) => ((this.fades ? this.fades(i) : 1) > 0 && p ? swung(i) : undefined)), world.tuning);
    this.effects.update(prev, curr, alpha, poses.map((p, i) => ((this.fades ? this.fades(i) : 1) > 0 ? p : undefined)), world.tuning, this.firstPerson, arena);
    this.lastDraw = now;
    this.stage.draw();
  }
}
