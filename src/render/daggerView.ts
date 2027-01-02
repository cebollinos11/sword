import * as THREE from 'three';
import { castOf, fighterPose, fuseOf, groundBelow, placeOn, roundIn, sinceBeat, throwTimings, TICK_SECONDS, wallCrossing, type DaggerState, type FighterState, type LodgedState, type SimState, type SkeletonPose, type Vec3 } from '../sim';
import { projectileTuning, type ArenaGeometry, type ProjectileLook, type TuningData } from '../tuning';
import { ACE, CARD_LENGTH, cardAt, cardMesh, cardSpin, fannedCard, orientCard, placeFanned } from './cards';
import { CARD_COLOUR } from './effectColours';
import type { FireworkEffects } from './fireworks';
import { bladeSteel } from './steel';
import { ROPE_SAG, RopeLine } from './ropeLine';
import { Ribbon, ribbonMaterial, type RibbonStyle } from './swingTrail';
import {
  bodyFrame,
  CANNON_FUSE,
  CANNON_LIFT,
  CANNON_LIT,
  CANNON_MUZZLE,
  cannonHold,
  cannonMesh,
  DAGGER_BLADE as BLADE,
  fumaFlightBank,
  fumaFlightNormal,
  fumaTilt,
  fumaSpin,
  fumaWindUpSpin,
  heldFuma,
  heldSpear,
  orientAlong,
  orientFuma,
  SPEAR_BUTT,
  spearEmbed,
  spearInBody,
  stuckCentre,
  throwableMesh,
  FUMA_REACH,
  HOOK_RING,
  whirledHook,
  type FumaTilt,
  type SpearEmbed,
  type ThrowableMaterials,
  BOULDER_RADIUS,
  boulderHeld,
  boulderLift,
  boulderTurn,
} from './throwableLooks';

/** How what flies is drawn here: every look but a wave's (`waveView.ts`). */
export type DrawnLook = Exclude<ProjectileLook, 'crescent'>;

/** How long (s) a dagger that stuck in a Wall or the floor stays drawn there. Render-only: the Simulation has already dropped it. */
export const STUCK_SECONDS = 2;
/** How long (s) a Fuma lodged in a Wall or the floor stays there: long enough to see where it ended up. */
export const FUMA_STUCK_SECONDS = 6;
/** The last this many seconds of a stuck Throwable's stay, it shrinks away rather than vanishing. */
const STUCK_FADE_SECONDS = 0.3;

/**
 * A Throwable that ran out of Ticks in mid-air (the Simulation drops it, its kind's `maxTicks`) is drawn falling on, render-only: its speed
 * across bleeds away at this rate (per second) as gravity pulls it down, and a Fuma's spin winds down at this rate, until it lodges in the
 * first Wall or floor it meets.
 */
const SPENT_DRAG = 1.6;
const SPENT_GRAVITY = 14;
const SPENT_SPIN_DRAG = 0.8;

/** The ribbon a dagger in flight leaves, swept by its spinning blade: longer-lived than a swing's, as a dagger is small and fast. */
const TRAIL_STYLE: RibbonStyle = { life: 0.22, tipAlpha: 0.6, innerAlpha: 0.2, colour: new THREE.Color(0xf4f8ff) };
/** A Spear's: a thin streak off its butt. A Fuma's: a flat wake as wide as the star, fainter. */
const TRAIL_STYLES: Readonly<Record<DrawnLook, RibbonStyle>> = {
  dagger: TRAIL_STYLE,
  spear: { life: 0.18, tipAlpha: 0.45, innerAlpha: 0.45, colour: new THREE.Color(0xf4f8ff) },
  hook: { life: 0.1, tipAlpha: 0.3, innerAlpha: 0.3, colour: new THREE.Color(0xf4f8ff) },
  fuma: { life: 0.16, tipAlpha: 0.22, innerAlpha: 0.22, colour: new THREE.Color(0xf4f8ff) },
  // (Its sparks and smoke: `fireworks.ts`.)
  rocket: { life: 0.3, tipAlpha: 0.9, innerAlpha: 0.9, colour: new THREE.Color(0xffc050) },
  // (A faint streak of grit.)
  boulder: { life: 0.22, tipAlpha: 0.16, innerAlpha: 0.16, colour: new THREE.Color(0xb8b0a4) },
  // A cast's (a Royal Flush): a thin bright line behind it (its light: `castView.ts`).
  card: { life: 0.3, tipAlpha: 0.7, innerAlpha: 0.7, colour: new THREE.Color(CARD_COLOUR) },
};

/** Over how many Ticks a rocket settles from the line of its cannon's bore onto its flight. */
const BORE_TICKS = 10;

/** A Blocked dagger flies off (render-only, the Simulation has already dropped it): this fast back, sideways and up (m/s, min and max). */
const DEFLECT_BACK = [1.5, 3.5] as const;
const DEFLECT_SIDE = 3.5;
const DEFLECT_UP = [3, 5.5] as const;
/** How fast (turns per second, min and max) a Blocked dagger tumbles as it flies off. */
const DEFLECT_SPIN = [3, 6] as const;
const GRAVITY = 9.8;
/** How long (s) a Blocked dagger may fly before it is dropped, if it never lands (over an Abyss). */
const DEFLECT_MAX_SECONDS = 3;
/** How much of its speed a Blocked dagger keeps, bounced back off a Wall. */
const WALL_BOUNCE = 0.35;

/**
 * Where a dagger's centre of mass sits (m along its blade from where blade meets handle): its steel blade outweighs the wooden
 * handle. A dagger in flight turns about this point, as a thrown one does.
 */
export const CENTRE_OF_MASS = 0.05;

/** Where a dagger that Hit a Fighter sits on it, in the Fighter's own frame (x right of its facing, z ahead), so it moves and turns with the body. */
export interface Embed {
  readonly defender: number;
  /** Offset from the Fighter's feet, rotated by minus its facing. */
  readonly local: { x: number; y: number; z: number };
}

/** The `DaggerHit` point as an offset in the defender's frame. */
export function embedAt(defender: number, point: Vec3, fighter: Pick<FighterState, 'position' | 'y' | 'facing'>): Embed {
  const dx = point.x - fighter.position.x;
  const dz = point.z - fighter.position.z;
  const c = Math.cos(fighter.facing);
  const s = Math.sin(fighter.facing);
  return { defender, local: { x: dx * c - dz * s, y: point.y - fighter.y, z: dx * s + dz * c } };
}

/** The same offset back in the world, for the Fighter as it stands now. */
export function embedPosition(e: Embed, fighter: Pick<FighterState, 'position' | 'y' | 'facing'>): Vec3 {
  const c = Math.cos(fighter.facing);
  const s = Math.sin(fighter.facing);
  return { x: fighter.position.x + e.local.x * c + e.local.z * s, y: fighter.y + e.local.y, z: fighter.position.z - e.local.x * s + e.local.z * c };
}

const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
/** From angle `a` toward `b` (radians) the short way round, by `t`. */
const lerpAngle = (a: number, b: number, t: number): number => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

const FORWARD = new THREE.Vector3(0, 0, 1);
const spin = new THREE.Quaternion();
const SIDE = new THREE.Vector3(1, 0, 0);
const UP = new THREE.Vector3(0, 1, 0);

/** How fast (turns per second) a dagger in flight spins end over end, as a dagger thrown by its point does. Render-only. */
export const SPIN_TURNS_PER_SECOND = 2.5;

/**
 * How far (radians) a dagger `ticks` (and `alpha` of one more) into its flight has turned end over end about its side, from leaving
 * the hand handle first (pi): the tip goes back, up and over toward the front, as an overhand throw spins it.
 */
export const spinAngle = (ticks: number, alpha = 0): number => Math.PI + 2 * Math.PI * SPIN_TURNS_PER_SECOND * (ticks + alpha) * TICK_SECONDS;

/** How far (m) past the wrist, along the forearm, the point sits in the hand: the blade lies along the fingers, the handle sticks out past them. */
const PINCH = 0.03;

/**
 * A dagger held by its point in the left hand of `pose`: its tip a little past the wrist and the blade pointing back down the forearm,
 * so the handle stands out beyond the fingers. `origin` is where the mesh's blade meets its handle; `tip` the way its point faces.
 */
export function heldDagger(pose: SkeletonPose): { origin: Vec3; tip: Vec3 } {
  const { leftHand: h, leftElbow: e } = pose.joints;
  const fx = h.x - e.x;
  const fy = h.y - e.y;
  const fz = h.z - e.z;
  const len = Math.hypot(fx, fy, fz) || 1;
  const out = { x: fx / len, y: fy / len, z: fz / len };
  const reach = PINCH + BLADE;
  return { origin: { x: h.x + out.x * reach, y: h.y + out.y * reach, z: h.z + out.z * reach }, tip: { x: -out.x, y: -out.y, z: -out.z } };
}

/** Whether Fighter `f` has its Throwable in its hand to show: it is winding up a Throw (from Release on, it is in flight). */
export const holdsDagger = (f: FighterState): boolean => !f.death && f.action.kind === 'Throw' && f.action.phase === 'Wind-up';

/** Ticks after a round of a cast's shots that the hand has the next one's fanned out, back across the chest. */
const REFILL = 6;
/** How many of a cast's shots Fighter `f` has fanned out in its hand: all of them until its moment, and again before each later round, else 0. */
export function heldShots(f: FighterState, tuning: TuningData): number {
  if (f.death || f.action.kind !== 'Cast') return 0;
  const { shots } = castOf(f.action, tuning);
  const next = roundIn(f, tuning);
  if (!shots || next === null || next === 0 || (f.action.phase === 'Recovery' && next > shots.roundTicks! - REFILL)) return 0;
  return shots.count;
}

/**
 * The velocity a dagger Blocked while flying at `incoming` flies off with: knocked back the way it came, up, and randomly to one side
 * (`random` gives numbers in [0, 1)). Render-only, so it need not match between peers.
 */
export function deflectVelocity(incoming: Vec3, random: () => number): Vec3 {
  const flat = Math.hypot(incoming.x, incoming.z);
  const angle = random() * 2 * Math.PI;
  // Back along where it came from; any way at all for a dagger that fell straight down.
  const bx = flat > 1e-6 ? -incoming.x / flat : Math.sin(angle);
  const bz = flat > 1e-6 ? -incoming.z / flat : Math.cos(angle);
  const back = DEFLECT_BACK[0] + (DEFLECT_BACK[1] - DEFLECT_BACK[0]) * random();
  const side = (random() * 2 - 1) * DEFLECT_SIDE;
  const up = DEFLECT_UP[0] + (DEFLECT_UP[1] - DEFLECT_UP[0]) * random();
  return { x: bx * back + bz * side, y: up, z: bz * back - bx * side };
}

/**
 * The numbers a Block's deflection is drawn from, in [0, 1): seeded by the Block (its Tick, thrower and defender, and which of the Tick's it is, the first being 0), so the same Block
 * flies off the same way however often it is drawn (a scrub, a replay). Render-only: a small integer hash, not the Simulation's RNG.
 */
export function deflectRandom(tick: number, thrower: number, defender: number, nth = 0): () => number {
  let s = (Math.imul(tick + 1, 0x9e3779b1) ^ Math.imul(thrower + 1, 0x85ebca6b) ^ Math.imul(defender + 1, 0xc2b2ae35) ^ Math.imul(nth, 0x27d4eb2f)) >>> 0;
  return () => {
    // mulberry32
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Place a dagger mesh, already turned, so its centre of mass is at `centre`. */
export function placeByCentre(mesh: THREE.Object3D, centre: { x: number; y: number; z: number }): void {
  mesh.position.set(0, 0, -CENTRE_OF_MASS).applyQuaternion(mesh.quaternion).add(new THREE.Vector3(centre.x, centre.y, centre.z));
}

/** Place a Throwable's mesh, already turned, at the Simulation's point: a dagger's centre of mass, a Spear's grip, a Fuma's ring. */
function placeAt(look: DrawnLook, mesh: THREE.Object3D, centre: Vec3): void {
  if (look === 'dagger') placeByCentre(mesh, centre);
  else mesh.position.set(centre.x, centre.y, centre.z);
}

/**
 * The ribbon edge a Throwable's mesh sweeps: a dagger's from where its blade meets the handle out to its tip; a Spear's a short upright
 * edge at its butt, a rocket's a level one at its tail; a Fuma's across its width, and a card's a thin one through its middle, level and square to its flight (`velocity`).
 */
function trailEdge(look: DrawnLook, mesh: THREE.Object3D, velocity?: Vec3): { inner: Vec3; tip: Vec3 } {
  const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyQuaternion(mesh.quaternion).add(mesh.position);
  if (look === 'spear') return { inner: at(0, -0.025, -SPEAR_BUTT), tip: at(0, 0.025, -SPEAR_BUTT) };
  if (look === 'rocket') return { inner: at(-0.045, 0, -0.18), tip: at(0.045, 0, -0.18) };
  if (look === 'hook') return { inner: at(-0.03, 0, 0), tip: at(0.03, 0, 0) };
  if (look === 'fuma' || look === 'card' || look === 'boulder') {
    const flat = velocity ? Math.hypot(velocity.x, velocity.z) : 0;
    const side = flat > 1e-6 ? { x: velocity!.z / flat, z: -velocity!.x / flat } : { x: 1, z: 0 };
    const r = look === 'card' ? 0.022 : look === 'boulder' ? BOULDER_RADIUS * 0.67 : FUMA_REACH * 0.8;
    const p = mesh.position;
    return { inner: { x: p.x - side.x * r, y: p.y, z: p.z - side.z * r }, tip: { x: p.x + side.x * r, y: p.y, z: p.z + side.z * r } };
  }
  return { inner: mesh.position.clone(), tip: at(0, 0, BLADE) };
}

/** A Blocked dagger tumbling away under gravity until it lands (then it lies there for `STUCK_SECONDS`). */
interface Deflected {
  readonly look: DrawnLook;
  readonly mesh: THREE.Group;
  readonly trail: Ribbon;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  readonly axis: THREE.Vector3;
  /** Radians per second about `axis`. */
  readonly spin: number;
  /** Seconds since it was Blocked. */
  age: number;
}

/** A Throwable that ran out of Ticks in mid-air, falling on until it lodges (render-only). */
interface Spent {
  readonly look: DrawnLook;
  readonly mesh: THREE.Group;
  readonly trail: Ribbon;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  /** Its spin (radians, as `fumaSpin`, `cardSpin` or `spinAngle`) and how fast it turns (radians per second). */
  spin: number;
  spinRate: number;
  age: number;
}

/** How a stuck card counts down (render-only): over how many Ticks each beat's flash dies away, and from how many Ticks before it goes off it swells, and by how much. */
const FLASH_TICKS = 9;
const SWELL_TICKS = 24;
const SWELL = 0.5;
/** Its flash's colour, how wide (m) it glows about it, and in a Wall or floor, how far (radians) it is rolled about its edge, so its face shows. */
const FLASH = 0xff3010;
const GLOW = 0.8;
const ROLL = 1;
/** In a body or a shield it lies nearly flat, its face out: how far its top leans in, and how far (m) its middle stands off. */
const LEANS_IN = 0.35;
const STANDS_OFF = 0.05;
/** A soft round light, fading to nothing at its edge; made once and shared. */
let halo: THREE.DataTexture | undefined;
function haloTexture(): THREE.DataTexture {
  if (halo) return halo;
  const n = 32;
  const data = new Uint8Array(n * n * 4);
  for (let k = 0; k < n * n; k++) {
    const r = Math.hypot((k % n) - (n - 1) / 2, Math.floor(k / n) - (n - 1) / 2) / (n / 2);
    data.set([255, 255, 255, Math.round(255 * Math.max(0, 1 - r) ** 2)], k * 4);
  }
  halo = new THREE.DataTexture(data, n, n);
  halo.magFilter = halo.minFilter = THREE.LinearFilter;
  halo.needsUpdate = true;
  return halo;
}

/** Turn a card stuck in a body or a shield, the way in being `into`: its face out, its top up and cut in. */
function plaster(mesh: THREE.Object3D, into: THREE.Vector3): void {
  const face = into.clone().negate().addScaledVector(UP, LEANS_IN).normalize();
  const top = UP.clone().addScaledVector(face, -face.y);
  if (top.lengthSq() < 1e-6) top.set(0, 0, 1).addScaledVector(face, -face.z);
  top.normalize();
  mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(face, top), face, top));
}

/** How brightly (0 to 1) a card `left` Ticks from going off flashes: on each beat of its countdown (`sinceBeat`), as it beeps. */
export const flashOf = (left: number): number => Math.max(0, 1 - sinceBeat(Math.max(0, left)) / FLASH_TICKS);

/** Which dagger it is across Ticks: no two share an owner, a throw start and a place in it. */
const key = (d: DaggerState): string => `${d.owner}:${d.thrownAt}:${d.shot ?? ''}`;

/**
 * Draws the Throwing Knives: one held by its point in the left hand of each Fighter winding up a Throw, so its opponent can see it
 * coming; those in flight as small blades along their velocity, spinning end over end and interpolated between Ticks like the
 * Fighters, each leaving a fading trail like a swing's; each one that stuck at its `DaggerStuck` point for `STUCK_SECONDS`; and each
 * one Blocked tumbling away from its `DaggerBlocked` point, trailing, until it lands and lies there for `STUCK_SECONDS`. A Fireworks Cannon stays on
 * its thrower's shoulder for the whole Throw; its rocket never sticks nor tumbles, but blows up (`fireworks.ts`). It only
 * reads the Simulation.
 */
export class DaggerViews {
  private readonly root = new THREE.Group();
  private readonly materials: ThrowableMaterials = { steel: bladeSteel(), fittings: new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }) };
  /** Who throws what: each kind's look, from the Tuning Data last drawn with (without it, every one is a dagger). */
  private tuning: TuningData | undefined;
  /** A Fuma's flight also keeps how it left the hand banked (`fumaTilt`), to level out from. */
  private readonly flying = new Map<string, { look: DrawnLook; mesh: THREE.Group; tilt?: FumaTilt; drawnAt?: Vec3 }>();
  /** What burns and sparks round a Fireworks Cannon and its rocket (none: nothing does). */
  fireworks: FireworkEffects | null = null;
  /** The Fighters whose cannon went off since the last draw: a burst at its muzzle, once it is placed. */
  private readonly fired = new Set<number>();
  /** The way each Fighter's held Fuma last faced (world), for the bank it leaves the hand with. */
  private readonly heldNormals: (Vec3 | undefined)[] = [];
  /** Each dagger's trail, by its key: a dagger that stops flying leaves its trail to fade, then it goes. */
  private readonly trails = new Map<string, Ribbon>();
  private readonly trailMaterial = ribbonMaterial();
  private readonly deflected: Deflected[] = [];
  /** Trails of Blocked daggers that have landed, fading out. */
  private readonly fading: Ribbon[] = [];
  /** Effect time, seconds, for the trails. */
  private clock = 0;
  /** Called when a Blocked dagger lands, with where, for its clatter. */
  onClatter: ((point: Vec3, look: DrawnLook) => void) | null = null;
  /** Called when a Throwable that ran out of Ticks lodges where it fell (render-only), with where and its look, for its sound and sparks. */
  onLodge: ((point: Vec3, look: DrawnLook) => void) | null = null;
  private readonly stuck: { mesh: THREE.Group; left: number }[] = [];
  private readonly spent: Spent[] = [];
  /** The cards stuck and counting down (`SimState.lodged`), by their key, each with a paint of its own to flash. */
  private readonly lodged = new Map<string, { mesh: THREE.Group; paint: THREE.MeshLambertMaterial; glow: THREE.Sprite }>();
  /** Daggers sticking out of a Fighter for as long as its Slow lasts (render-only, from `DaggerHit` and `slow`). */
  private readonly embedded: { embed: Embed; mesh: THREE.Group }[] = [];
  /** Spears in a Fighter for as long as it lies down (until it starts to rise), or dead (render-only, from a Spear's `DaggerHit`). */
  private readonly spears: { embed: SpearEmbed; mesh: THREE.Group }[] = [];
  /** The Throwable in each Fighter's hand, by Fighter index (made on first use and again for another look, hidden when it holds none). */
  private readonly held: ({ look: DrawnLook; mesh: THREE.Group; loaded?: THREE.Group } | undefined)[] = [];
  /** The cards fanned out in each Fighter's hand (`heldShots`), as `held`. */
  private readonly fans: THREE.Group[][] = [];
  /** The rope each Fighter has a hook on, and the hook in whom it caught, by Fighter index (made on first use, hidden when there is none). */
  private readonly ropes: ({ line: RopeLine; caught: THREE.Group } | undefined)[] = [];
  private lastTick = -Infinity;

  constructor(scene: THREE.Scene) {
    scene.add(this.root);
  }

  /**
   * Draw the daggers between Tick `prev` and Tick `curr` (`alpha` in [0, 1]); `seconds` is the time since the last draw, for the stuck
   * ones' fade. `poses` are the Fighters' poses as drawn this frame, for the daggers in their hands (none for a Fighter not drawn).
   * `arena` is what a Blocked dagger flies off into: it lands on its Walk Surfaces and bounces off its Walls (without one, it falls
   * until it is dropped). `tuning` tells the kinds apart (docs/plans/throwables.md): without it, every Throwable is drawn as a dagger.
   */
  update(
    prev: SimState,
    curr: SimState,
    alpha: number,
    seconds: number,
    poses: readonly (SkeletonPose | undefined)[],
    arena?: ArenaGeometry,
    tuning?: TuningData,
  ): void {
    this.tuning = tuning;
    const dt = Math.min(0.1, Math.max(0, seconds));
    this.clock += dt;
    if (curr.tick < this.lastTick) this.clear();
    if (curr.tick !== this.lastTick) {
      // Each new Tick's `DaggerStuck` events plant a dagger once, however many frames draw that Tick.
      let blocked = 0;
      if (curr.tick > this.lastTick) for (const e of curr.events) {
        if (e.type === 'DaggerThrown' && this.lookOf(e.kind) === 'rocket') this.fired.add(e.thrower);
        // (A wave is no Throwable: `waveView.ts` draws it, and `impacts.ts` what it cuts.)
        if ((e.type === 'DaggerHit' || e.type === 'DaggerBlocked') && this.isWave(e.kind)) continue;
        // (What sticks and goes off later is drawn from the state: `drawLodged`.)
        const fused = 'kind' in e && this.fuse(e.kind) !== undefined;
        if (fused && (e.type === 'DaggerStuck' || e.type === 'DaggerHit' || (e.type === 'DaggerBlocked' && e.lodged))) continue;
        if (e.type === 'DaggerStuck') this.plant(this.lookOf(e.kind), e.point, e.direction);
        else if (e.type === 'DaggerHit') this.hit(this.lookOf(e.kind), e.defender, e.point, this.incoming(prev, curr, e.thrower, e.defender, e.point), curr);
        else if (e.type === 'DaggerBlocked') this.deflect(this.lookOf(e.kind), e.point, this.incoming(prev, curr, e.thrower, e.defender, e.point), deflectRandom(curr.tick, e.thrower, e.defender, blocked++), fused ? ACE : undefined);
      }
      this.lastTick = curr.tick;
    }

    const before = new Map(prev.daggers.map((d) => [key(d), d]));
    const seen = new Set<string>();
    for (const d of curr.daggers) {
      if (d.wave) continue;
      const k = key(d);
      seen.add(k);
      const look = this.lookOf(d.kind);
      let flight = this.flying.get(k);
      if (!flight) {
        const held = look === 'fuma' ? this.heldNormals[d.owner] : undefined;
        flight = { look, mesh: this.meshOf(look, this.fuse(d.kind) === undefined ? d.shot : ACE), ...(held && { tilt: fumaTilt(held, d.velocity) }) };
        this.flying.set(k, flight);
        this.root.add(flight.mesh);
      }
      const { mesh } = flight;
      const was = before.get(k);
      const from = was?.position ?? d.position;
      const a = was ? alpha : 1;
      // Its way between the Ticks, so a Spear pitches down smoothly along its arc.
      const v = was ? lerp(was.velocity, d.velocity, a) : d.velocity;
      if (look === 'dagger') {
        mesh.quaternion.setFromUnitVectors(FORWARD, new THREE.Vector3(d.velocity.x, d.velocity.y, d.velocity.z).normalize());
        mesh.quaternion.multiply(spin.setFromAxisAngle(SIDE, spinAngle(d.ticks, a - 1)));
      } else if (look === 'card') orientCard(mesh, v, cardSpin(d.ticks, a - 1));
      else if (look === 'spear' || look === 'hook' || look === 'rocket') orientAlong(mesh, v);
      else if (look === 'boulder') {
        // End over end along its way.
        mesh.quaternion.setFromAxisAngle(UP, Math.atan2(v.x, v.z)).multiply(spin.setFromEuler(boulderTurn((d.ticks + a - 1) * TICK_SECONDS)));
      }
      else {
        const tilt = flight.tilt;
        orientFuma(mesh, v, fumaSpin(d.ticks, a - 1), tilt && fumaFlightNormal(v, fumaFlightBank((d.ticks + a - 1) * TICK_SECONDS, tilt.bank), tilt));
      }
      // The Simulation's Throwable is a point: a dagger's centre of mass, which the blade spins about; a Spear's grip; a Fuma's ring.
      placeAt(look, mesh, lerp(from, d.position, a));
      if (look === 'boulder') mesh.position.y += boulderLift((d.ticks + a - 1) * TICK_SECONDS);
      if (look === 'rocket') {
        // Out of its bore, a little over the hand the Simulation launches it from.
        mesh.position.y += CANNON_LIFT * Math.max(0, 1 - (d.ticks + a - 1) / BORE_TICKS);
        const tail = trailEdge(look, mesh).inner;
        this.fireworks?.trail(flight.drawnAt ?? tail, tail);
        flight.drawnAt = tail;
      }
      let trail = this.trails.get(k);
      if (!trail) {
        trail = new Ribbon(this.trailMaterial, TRAIL_STYLES[look]);
        this.trails.set(k, trail);
        this.root.add(trail.mesh);
      }
      trail.update(trailEdge(look, mesh, v), this.clock);
    }
    for (const [k, { look, mesh }] of this.flying) {
      if (seen.has(k)) continue;
      this.flying.delete(k);
      const was = before.get(k);
      const trail = this.trails.get(k);
      if (was && trail && this.ranOut(was, curr)) {
        // Out of Ticks in mid-air: it falls on (its mesh and trail with it) until it lodges, rather than vanishing.
        this.trails.delete(k);
        const rate = look === 'fuma' ? fumaSpin(1) : look === 'dagger' ? spinAngle(1) - spinAngle(0) : look === 'card' ? cardSpin(1) : 0;
        this.spent.push({
          look,
          mesh,
          trail,
          position: new THREE.Vector3(was.position.x, was.position.y, was.position.z),
          velocity: new THREE.Vector3(was.velocity.x, was.velocity.y, was.velocity.z),
          spin: look === 'fuma' ? fumaSpin(was.ticks) : look === 'card' ? cardSpin(was.ticks) : spinAngle(was.ticks),
          spinRate: rate / TICK_SECONDS,
          age: 0,
        });
        continue;
      }
      this.root.remove(mesh);
    }
    for (const [k, trail] of this.trails) {
      if (seen.has(k)) continue;
      trail.update(null, this.clock);
      if (!trail.empty) continue;
      this.dropTrail(trail);
      this.trails.delete(k);
    }
    this.flyDeflected(dt, arena);
    this.flySpent(dt, arena);

    for (let i = 0; i < Math.max(this.held.length, curr.fighters.length); i++) {
      const f = curr.fighters[i];
      const pose = poses[i];
      const cannon = f !== undefined && !f.death && f.action.kind === 'Throw' && this.lookOf(f.throwable) === 'rocket';
      const holding = f !== undefined && pose !== undefined && (cannon || holdsDagger(f));
      let hand = this.held[i];
      this.fan(i, pose, f && tuning && pose ? heldShots(f, tuning) : 0);
      if (!holding) {
        if (hand) hand.mesh.visible = false;
        continue;
      }
      const look = this.lookOf(f.throwable);
      if (hand?.look !== look) {
        if (hand) this.root.remove(hand.mesh);
        hand = { look, ...(look === 'rocket' ? cannonMesh(this.materials) : { mesh: this.meshOf(look, ACE) }) };
        this.held[i] = hand;
        this.root.add(hand.mesh);
      }
      const { mesh } = hand;
      mesh.visible = true;
      if (look === 'dagger') {
        const { origin, tip } = heldDagger(pose);
        mesh.position.set(origin.x, origin.y, origin.z);
        mesh.quaternion.setFromUnitVectors(FORWARD, new THREE.Vector3(tip.x, tip.y, tip.z));
      } else if (look === 'spear') {
        const g = prev.fighters[i] ?? f;
        const { centre, tip } = heldSpear(pose, lerpAngle(g.facing, f.facing, alpha), g.pitch + (f.pitch - g.pitch) * alpha);
        orientAlong(mesh, tip);
        mesh.position.set(centre.x, centre.y, centre.z);
      } else if (look === 'hook') {
        const g = prev.fighters[i] ?? f;
        const { centre, way } = whirledHook(pose, lerpAngle(g.facing, f.facing, alpha), f.action.kind === 'Throw' ? curr.tick - 1 - f.action.startTick : 0, alpha);
        orientAlong(mesh, way);
        mesh.position.set(centre.x, centre.y, centre.z);
      } else if (look === 'card') placeFanned(mesh, fannedCard(pose, 0, 1));
      else if (look === 'rocket') this.shoulder(hand, pose, prev.fighters[i] ?? f, f, i, alpha, dt);
      else if (look === 'boulder') {
        const g = prev.fighters[i] ?? f;
        const { leftHand } = pose.joints;
        const size = f.action.kind === 'Throw' ? boulderHeld((curr.tick - 1 - f.action.startTick + alpha) * TICK_SECONDS) : 0;
        mesh.visible = size > 0;
        mesh.scale.setScalar(Math.max(0.01, size));
        mesh.quaternion.setFromAxisAngle(UP, lerpAngle(g.facing, f.facing, alpha)).multiply(spin.setFromEuler(boulderTurn(0)));
        mesh.position.set(leftHand.x, leftHand.y + boulderLift(0) * size, leftHand.z);
      } else {
        const { centre, toward, normal } = heldFuma(pose);
        // Spinning up in the hand through the Wind-up, so its opponent sees the whirl coming.
        const spinUp = f.action.kind === 'Throw' ? fumaWindUpSpin(curr.tick - 1 - f.action.startTick, alpha) : 0;
        orientFuma(mesh, toward, spinUp, normal);
        this.heldNormals[i] = normal;
        mesh.position.set(centre.x, centre.y, centre.z);
      }
    }

    this.fired.clear();
    this.drawRopes(curr, poses);
    this.drawLodged(prev, curr, alpha, poses);

    for (let i = this.embedded.length - 1; i >= 0; i--) {
      const { embed, mesh } = this.embedded[i]!;
      const was = prev.fighters[embed.defender];
      const now = curr.fighters[embed.defender];
      // Gone with the Slow (or the Duel): only the newest dagger in a Fighter stays while the Slow is refreshed.
      if (!now?.slow || this.embedded.some((o, j) => j > i && o.embed.defender === embed.defender)) {
        this.root.remove(mesh);
        this.embedded.splice(i, 1);
        continue;
      }
      const at = embedPosition(embed, now);
      const from = was ? embedPosition(embed, was) : at;
      mesh.position.set(from.x + (at.x - from.x) * alpha, from.y + (at.y - from.y) * alpha, from.z + (at.z - from.z) * alpha);
      // The tip points into the body: from the surface toward the Fighter's axis, in the Fighter's frame.
      const inward = new THREE.Vector3(now.position.x - at.x, 0, now.position.z - at.z);
      if (inward.lengthSq() > 1e-6) mesh.quaternion.setFromUnitVectors(FORWARD, inward.normalize());
    }

    for (let i = this.spears.length - 1; i >= 0; i--) {
      const { embed, mesh } = this.spears[i]!;
      const now = curr.fighters[embed.defender];
      const pose = poses[embed.defender];
      // Pulled out as it starts to get up (or with the Duel); a fallen Fighter keeps it.
      if (!now || (!now.death && (now.action.kind !== 'Knockdown' || now.action.phase === 'Rising'))) {
        this.root.remove(mesh);
        this.spears.splice(i, 1);
        continue;
      }
      mesh.visible = pose !== undefined;
      if (!pose) continue;
      const { centre, way } = spearInBody(embed, pose);
      orientAlong(mesh, way);
      mesh.position.set(centre.x, centre.y, centre.z);
    }

    for (let i = this.stuck.length - 1; i >= 0; i--) {
      const s = this.stuck[i]!;
      s.left -= Math.min(0.1, Math.max(0, seconds));
      if (s.left <= 0) {
        this.root.remove(s.mesh);
        this.stuck.splice(i, 1);
      } else if (s.left < STUCK_FADE_SECONDS) s.mesh.scale.setScalar(s.left / STUCK_FADE_SECONDS);
    }
  }

  /**
   * Whether flight `was` (last Tick's) dropped out of `curr` for running out of Ticks in mid-air: at its kind's `maxTicks`, with no `DaggerStuck`
   * where it was nor a `DaggerBlocked` of its thrower's this Tick (those draw themselves).
   */
  private ranOut(was: DaggerState, curr: SimState): boolean {
    // A rocket goes off wherever it ends, and a boulder shatters.
    if (this.lookOf(was.kind) === 'rocket' || this.lookOf(was.kind) === 'boulder' || this.fuse(was.kind) !== undefined) return false;
    // A hook drops at the end of its rope, or as its thrower lets go of it, wherever that is.
    if (this.lookOf(was.kind) === 'hook') return !curr.events.some((e) => (e.type === 'DaggerHit' || e.type === 'DaggerBlocked' || e.type === 'SoldierHit' ? e.thrower === was.owner : e.type === 'DaggerStuck' && e.kind === was.kind));
    const max = was.kind !== undefined && this.tuning && (was.kind in this.tuning.throwables || was.kind in this.tuning.projectiles) ? projectileTuning(this.tuning, was.kind).maxTicks : undefined;
    if (max === undefined || was.ticks + 1 < max) return false;
    const reach = Math.hypot(was.velocity.x, was.velocity.y, was.velocity.z) * TICK_SECONDS + 0.5;
    return !curr.events.some(
      (e) =>
        (e.type === 'DaggerBlocked' && e.thrower === was.owner) ||
        (e.type === 'DaggerStuck' && Math.hypot(e.point.x - was.position.x, e.point.y - was.position.y, e.point.z - was.position.z) <= reach),
    );
  }

  /** Move each spent Throwable on by `dt` seconds: it slows, falls and winds down, and lodges in the first Wall or floor it meets. */
  private flySpent(dt: number, arena: ArenaGeometry | undefined): void {
    for (let i = this.spent.length - 1; i >= 0; i--) {
      const f = this.spent[i]!;
      f.age += dt;
      if (f.age > DEFLECT_MAX_SECONDS || !arena) {
        this.root.remove(f.mesh);
        this.fading.push(f.trail);
        this.spent.splice(i, 1);
        continue;
      }
      const keep = Math.exp(-SPENT_DRAG * dt);
      f.velocity.set(f.velocity.x * keep, f.velocity.y - SPENT_GRAVITY * dt, f.velocity.z * keep);
      f.spin += f.spinRate * dt;
      f.spinRate *= Math.exp(-SPENT_SPIN_DRAG * dt);
      const next = f.position.clone().addScaledVector(f.velocity, dt);
      const wall = wallCrossing(f.position, next, arena);
      const ground = wall ? null : groundBelow(arena, next.x, next.z, f.position.y);
      const at = wall ? wall.point : ground && next.y <= ground.y ? { x: next.x, y: ground.y, z: next.z } : null;
      if (at) {
        this.root.remove(f.mesh);
        f.trail.update(null, this.clock);
        this.fading.push(f.trail);
        this.spent.splice(i, 1);
        this.plant(f.look, at, f.velocity);
        this.onLodge?.(at, f.look);
        continue;
      }
      f.position.copy(next);
      const v = { x: f.velocity.x, y: f.velocity.y, z: f.velocity.z };
      if (f.look === 'dagger') {
        f.mesh.quaternion.setFromUnitVectors(FORWARD, f.velocity.clone().normalize());
        f.mesh.quaternion.multiply(spin.setFromAxisAngle(SIDE, f.spin));
      } else if (f.look === 'spear' || f.look === 'hook') orientAlong(f.mesh, v);
      else if (f.look === 'card') orientCard(f.mesh, v, f.spin);
      else orientFuma(f.mesh, v, f.spin);
      placeAt(f.look, f.mesh, next);
      f.trail.update(trailEdge(f.look, f.mesh, v), this.clock);
    }
  }

  /** The velocity `thrower`'s dagger had when `defender` Blocked it: from its last Tick in flight, or else straight from thrower to defender. */
  private incoming(prev: SimState, curr: SimState, thrower: number, defender: number, point: Vec3): Vec3 {
    // Of several gone at once (a cast's), the one that was nearest to where it struck.
    const off = (d: DaggerState) => Math.hypot(d.position.x - point.x, d.position.y - point.y, d.position.z - point.z);
    const flying = prev.daggers.filter((d) => d.owner === thrower && !curr.daggers.some((c) => key(c) === key(d))).sort((a, b) => off(b) - off(a));
    const d = flying[flying.length - 1];
    if (d) return d.velocity;
    const from = curr.fighters[thrower]?.position;
    const to = curr.fighters[defender]?.position;
    return from && to ? { x: to.x - from.x, y: 0, z: to.z - from.z } : { x: 0, y: 0, z: 1 };
  }

  /** The look of a Throwable of `kind` (absent: a dagger). */
  private lookOf(kind: string | undefined): DrawnLook {
    const look = kind === undefined || !this.tuning ? 'dagger' : projectileTuning(this.tuning, kind).look;
    return look === 'crescent' ? 'dagger' : look;
  }

  /** How many Ticks one of `kind` stays stuck before it goes off; undefined for all that do not. */
  private fuse(kind: string | undefined): number | undefined {
    return this.tuning && fuseOf(kind, this.tuning);
  }

  /** The cards stuck in bodies, shields, Walls and floors, each flashing as it counts down, faster and faster, and swelling at the last. */
  private drawLodged(prev: SimState, curr: SimState, alpha: number, poses: readonly (SkeletonPose | undefined)[]): void {
    const seen = new Set<string>();
    for (const l of curr.lodged ?? []) {
      const fuse = this.fuse(l.dagger.kind);
      if (fuse === undefined) continue;
      const k = key(l.dagger);
      seen.add(k);
      let card = this.lodged.get(k);
      if (!card) {
        const paint = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, emissive: FLASH, emissiveIntensity: 0 });
        const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTexture(), color: FLASH, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
        card = { mesh: cardMesh(ACE, paint), paint, glow };
        this.lodged.set(k, card);
        this.root.add(card.mesh, glow);
      }
      const { at, into } = this.lodgedAt(l, prev, curr, alpha, poses);
      const left = l.since + fuse - (curr.tick - 1 + alpha);
      const flash = flashOf(left);
      card.paint.emissiveIntensity = flash;
      if (l.on) plaster(card.mesh, into);
      else card.mesh.quaternion.setFromUnitVectors(FORWARD, into).multiply(spin.setFromAxisAngle(FORWARD, ROLL));
      // In a Wall or floor its top edge is in, and most of it stands out.
      card.mesh.position.copy(at).addScaledVector(into, l.on ? -STANDS_OFF : -CARD_LENGTH * 0.3);
      card.mesh.scale.setScalar(1 + SWELL * Math.max(0, 1 - left / SWELL_TICKS));
      card.glow.position.copy(card.mesh.position);
      card.glow.scale.setScalar(GLOW * (0.6 + 0.4 * flash));
      card.glow.material.opacity = 0.9 * flash;
      card.glow.visible = flash > 0;
    }
    for (const [k, card] of this.lodged) if (!seen.has(k)) this.dropLodged(k, card);
  }

  /** Where the edge of the stuck card `l` goes in, and which way (unit), as its bearer is drawn. */
  private lodgedAt({ dagger, on, since }: LodgedState, prev: SimState, curr: SimState, alpha: number, poses: readonly (SkeletonPose | undefined)[]): { at: THREE.Vector3; into: THREE.Vector3 } {
    const { x, y, z } = dagger.velocity;
    const way = new THREE.Vector3(x, y, z).normalize();
    const vec = (v: Vec3) => new THREE.Vector3(v.x, v.y, v.z);
    const f = on?.fighter === undefined ? undefined : curr.fighters[on.fighter];
    const joints = on?.fighter === undefined ? undefined : poses[on.fighter]?.joints;
    if (on && f && joints && this.tuning && (on.joint || on.shield !== undefined)) {
      const facing = lerpAngle((prev.fighters[on.fighter!] ?? f).facing, f.facing, alpha);
      const spot = (offset: Vec3) => vec(placeOn({ ...on, offset }, { ...f, facing }, joints, this.tuning!));
      const at = spot(on.offset);
      const into = (on.joint ? vec(joints[on.joint]) : spot({ ...on.offset, z: on.offset.z - 1 })).sub(at);
      return { at, into: into.lengthSq() > 1e-4 ? into.normalize() : way };
    }
    const was = since === curr.tick ? undefined : prev.lodged?.find((p) => key(p.dagger) === key(dagger))?.dagger.position;
    const at = vec(was ? lerp(was, dagger.position, alpha) : dagger.position);
    // (The Simulation's point is a little off the Wall or floor it is in.)
    return { at: on ? at : at.addScaledVector(way, CARD_LENGTH * 0.6), into: way };
  }

  private dropLodged(k: string, { mesh, paint, glow }: { mesh: THREE.Group; paint: THREE.Material; glow: THREE.Sprite }): void {
    this.root.remove(mesh, glow);
    paint.dispose();
    glow.material.dispose();
    this.lodged.delete(k);
  }

  private isWave(kind: string | undefined): boolean {
    return kind !== undefined && this.tuning !== undefined && projectileTuning(this.tuning, kind).arc !== undefined;
  }

  /** (`card`: which one of the hand it is, for a card.) */
  private meshOf(look: DrawnLook, card = 0): THREE.Group {
    if (look === 'card') return cardMesh(card, this.materials.fittings);
    return throwableMesh(look, this.materials);
  }

  /** Fighter `i`'s cannon in its left hand and on its shoulder, between `g` and `f`: aimed, its fuse spitting, kicking as it goes off. */
  private shoulder(hand: { mesh: THREE.Group; loaded?: THREE.Group }, pose: SkeletonPose, g: FighterState, f: FighterState, i: number, alpha: number, dt: number): void {
    const { mesh, loaded } = hand;
    if (f.action.kind !== 'Throw' || !this.tuning) return;
    const { windUpEnd, end } = throwTimings(this.tuning, f);
    const tick = f.motion.tick - 1 + alpha;
    const { pitch, scale } = cannonHold(tick * TICK_SECONDS, (tick - windUpEnd) * TICK_SECONDS, (end - tick) * TICK_SECONDS, g.pitch + (f.pitch - g.pitch) * alpha);
    const { x, y, z } = pose.joints.leftHand;
    mesh.position.set(x, y, z);
    mesh.quaternion.setFromEuler(new THREE.Euler(-pitch, lerpAngle(g.facing, f.facing, alpha), 0, 'YXZ'));
    mesh.scale.setScalar(scale);
    const winding = f.action.phase === 'Wind-up';
    if (loaded) loaded.visible = winding;
    const at = (p: Vec3): Vec3 => new THREE.Vector3(p.x, p.y, p.z).multiplyScalar(scale).applyQuaternion(mesh.quaternion).add(mesh.position);
    if (winding && tick * TICK_SECONDS > CANNON_LIT) this.fireworks?.fuse(at(CANNON_FUSE), dt);
    if (this.fired.has(i)) this.fireworks?.muzzle(at({ x: 0, y: CANNON_FUSE.y / 2, z: CANNON_MUZZLE }), new THREE.Vector3(0, 0, 1).applyQuaternion(mesh.quaternion));
  }

  /** The rope from the left hand of each Fighter whirling, flying or hauling on a hook to that hook, and the hook itself in the body it caught. */
  private drawRopes(curr: SimState, poses: readonly (SkeletonPose | undefined)[]): void {
    curr.fighters.forEach((f, i) => {
      const hand = poses[i]?.joints.leftHand;
      const a = f.action;
      const hook = hand && !f.death && a.kind === 'Throw' && this.lookOf(f.throwable) === 'hook' ? this.hookOf(f, i, curr, poses, hand) : undefined;
      let rope = this.ropes[i];
      if (!hand || !hook) {
        if (rope) rope.line.mesh.visible = rope.caught.visible = false;
        return;
      }
      if (!rope) {
        rope = this.ropes[i] = { line: new RopeLine(), caught: this.meshOf('hook') };
        this.root.add(rope.line.mesh, rope.caught);
      }
      const hauling = a.kind === 'Throw' && a.rope?.with !== undefined;
      rope.caught.visible = hauling;
      if (hauling) {
        rope.caught.position.copy(hook.position);
        rope.caught.quaternion.copy(hook.quaternion);
      }
      const end = new THREE.Vector3(0, 0, -HOOK_RING).applyQuaternion(hook.quaternion).add(hook.position);
      // Slack behind a hook in flight, taut on a body.
      rope.line.mesh.visible = true;
      rope.line.stretch(new THREE.Vector3(hand.x, hand.y, hand.z), end, hauling || holdsDagger(f) ? 0 : ROPE_SAG);
    });
  }

  /** Where the hook of Fighter `i` (`f`) is drawn this frame: whirling in its hand, in flight, or fast in the chest of whom it caught, its claws in from the thrower's side. */
  private hookOf(f: FighterState, i: number, curr: SimState, poses: readonly (SkeletonPose | undefined)[], hand: Vec3): { position: THREE.Vector3; quaternion: THREE.Quaternion } | undefined {
    if (holdsDagger(f)) return this.held[i]?.mesh;
    const caught = f.action.kind === 'Throw' ? f.action.rope?.with : undefined;
    if (caught === undefined) {
      const d = curr.daggers.find((o) => o.owner === i && this.lookOf(o.kind) === 'hook');
      return d && this.flying.get(key(d))?.mesh;
    }
    const chest = poses[caught]?.joints.chest;
    if (!chest) return undefined;
    const way = new THREE.Vector3(chest.x - hand.x, chest.y - hand.y, chest.z - hand.z).normalize();
    const position = new THREE.Vector3(chest.x, chest.y, chest.z).addScaledVector(way, -0.2);
    return { position, quaternion: new THREE.Quaternion().setFromUnitVectors(FORWARD, way) };
  }

  /** Shows `n` cards fanned out in the hand of Fighter `i`. */
  private fan(i: number, pose: SkeletonPose | undefined, n: number): void {
    const fan = (this.fans[i] ??= []);
    fan.forEach((mesh, k) => (mesh.visible = k < n));
    if (!pose) return;
    for (let k = 0; k < n; k++) {
      let mesh = fan[k];
      if (!mesh) {
        mesh = fan[k] = this.meshOf('card', k);
        this.root.add(mesh);
      }
      placeFanned(mesh, fannedCard(pose, k, n));
    }
  }

  /** A Throwable of `look` Hit `defender` at `point`, flying `incoming`: a dagger or a card stays in it while the Slow lasts, a Spear while it is down; a Fuma cuts on through (a hook: `drawRopes`). */
  private hit(look: DrawnLook, defender: number, point: Vec3, incoming: Vec3, curr: SimState): void {
    const fighter = curr.fighters[defender];
    if (!fighter) return;
    if (look === 'dagger' || look === 'card') return this.embed(embedAt(defender, point, fighter), this.meshOf(look, cardAt(point)));
    if (look !== 'spear' || !this.tuning) return;
    // Placed on the body as the Simulation posed it on the Tick of the Hit, so every frame drawing that Tick places it alike.
    const frame = bodyFrame(fighterPose(fighter, this.tuning));
    const mesh = this.meshOf('spear');
    this.root.add(mesh);
    this.spears.push({ embed: spearEmbed(defender, point, incoming, frame), mesh });
  }

  private deflect(look: DrawnLook, point: Vec3, incoming: Vec3, random: () => number, card = cardAt(point)): void {
    if (look === 'rocket' || look === 'boulder') return;
    const mesh = this.meshOf(look, card);
    const velocity = deflectVelocity(incoming, random);
    const axis = new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5);
    if (axis.lengthSq() < 1e-6) axis.set(1, 0, 0);
    const turns = DEFLECT_SPIN[0] + (DEFLECT_SPIN[1] - DEFLECT_SPIN[0]) * random();
    mesh.quaternion.setFromUnitVectors(FORWARD, new THREE.Vector3(incoming.x, incoming.y, incoming.z).normalize());
    placeAt(look, mesh, point);
    const trail = new Ribbon(this.trailMaterial, TRAIL_STYLES[look]);
    this.root.add(mesh, trail.mesh);
    this.deflected.push({
      look,
      mesh,
      trail,
      position: new THREE.Vector3(point.x, point.y, point.z),
      velocity: new THREE.Vector3(velocity.x, velocity.y, velocity.z),
      axis: axis.normalize(),
      // A long Spear tumbles slower than a little dagger.
      spin: 2 * Math.PI * turns * (look === 'spear' ? 0.35 : 1) * (random() < 0.5 ? -1 : 1),
      age: 0,
    });
  }

  /** Move each Blocked dagger on by `dt` seconds: it tumbles, falls, bounces off Walls, and lies down where it lands. */
  private flyDeflected(dt: number, arena: ArenaGeometry | undefined): void {
    for (let i = this.deflected.length - 1; i >= 0; i--) {
      const f = this.deflected[i]!;
      f.age += dt;
      if (f.age > DEFLECT_MAX_SECONDS) {
        this.root.remove(f.mesh);
        this.dropTrail(f.trail);
        this.deflected.splice(i, 1);
        continue;
      }
      f.velocity.y -= GRAVITY * dt;
      const next = f.position.clone().addScaledVector(f.velocity, dt);
      if (arena && wallCrossing(f.position, next, arena)) {
        // Knocked back off the Wall, where it was.
        f.velocity.set(-f.velocity.x * WALL_BOUNCE, f.velocity.y, -f.velocity.z * WALL_BOUNCE);
        next.copy(f.position);
      }
      const ground = arena ? groundBelow(arena, next.x, next.z, f.position.y) : null;
      f.mesh.quaternion.premultiply(spin.setFromAxisAngle(f.axis, f.spin * dt));
      if (ground && next.y <= ground.y && f.velocity.y < 0) {
        // Landed: it lies flat on the floor, then fades like a stuck one.
        const lying = new THREE.Vector3(f.velocity.x, 0, f.velocity.z);
        if (lying.lengthSq() < 1e-6) lying.set(1, 0, 0);
        if (f.look === 'fuma') orientFuma(f.mesh, lying, 0);
        else f.mesh.quaternion.setFromUnitVectors(FORWARD, lying.normalize());
        placeAt(f.look, f.mesh, { x: next.x, y: ground.y + (f.look === 'dagger' || f.look === 'card' ? 0.015 : 0.025), z: next.z });
        f.trail.update(null, this.clock);
        this.stuck.push({ mesh: f.mesh, left: STUCK_SECONDS });
        this.fading.push(f.trail);
        this.deflected.splice(i, 1);
        this.onClatter?.({ x: next.x, y: ground.y, z: next.z }, f.look);
        continue;
      }
      f.position.copy(next);
      placeAt(f.look, f.mesh, next);
      f.trail.update(trailEdge(f.look, f.mesh, f.velocity), this.clock);
    }
    for (let i = this.fading.length - 1; i >= 0; i--) {
      const trail = this.fading[i]!;
      trail.update(null, this.clock);
      if (!trail.empty) continue;
      this.dropTrail(trail);
      this.fading.splice(i, 1);
    }
  }

  private dropTrail(trail: Ribbon): void {
    this.root.remove(trail.mesh);
    trail.dispose();
  }

  private plant(look: DrawnLook, point: Vec3, direction: Vec3): void {
    if (look === 'rocket' || look === 'boulder') return;
    const mesh = this.meshOf(look, cardAt(point));
    const dir = new THREE.Vector3(direction.x, direction.y, direction.z).normalize();
    if (look === 'dagger') {
      // Its tip is in the surface: back the mesh off so only the handle and some blade show.
      mesh.position.set(point.x, point.y, point.z).addScaledVector(dir, BLADE * 0.4);
      mesh.quaternion.setFromUnitVectors(FORWARD, dir);
    } else if (look === 'card') {
      // Its top edge cut in, most of it standing out, aslant.
      mesh.position.set(point.x, point.y, point.z).addScaledVector(dir, -CARD_LENGTH * 0.3);
      orientCard(mesh, dir, 0);
    } else {
      // A Spear's head, or a Fuma's leading blade, is driven in; the rest stands out along its flight.
      if (look === 'spear' || look === 'hook') orientAlong(mesh, dir);
      else orientFuma(mesh, dir, 0);
      const c = stuckCentre(look, point, dir);
      mesh.position.set(c.x, c.y, c.z);
    }
    this.root.add(mesh);
    this.stuck.push({ mesh, left: look === 'fuma' ? FUMA_STUCK_SECONDS : STUCK_SECONDS });
  }

  private embed(embed: Embed, mesh: THREE.Group): void {
    this.root.add(mesh);
    this.embedded.push({ embed, mesh });
  }

  private clear(): void {
    for (const e of this.embedded.splice(0)) this.root.remove(e.mesh);
    for (const e of this.spears.splice(0)) this.root.remove(e.mesh);
    for (const { mesh } of this.flying.values()) this.root.remove(mesh);
    this.flying.clear();
    this.fired.clear();
    for (const [k, card] of this.lodged) this.dropLodged(k, card);
    for (const s of this.stuck.splice(0)) this.root.remove(s.mesh);
    for (const f of this.spent.splice(0)) {
      this.root.remove(f.mesh);
      this.dropTrail(f.trail);
    }
    for (const trail of this.trails.values()) this.dropTrail(trail);
    this.trails.clear();
    for (const f of this.deflected.splice(0)) {
      this.root.remove(f.mesh);
      this.dropTrail(f.trail);
    }
    for (const trail of this.fading.splice(0)) this.dropTrail(trail);
    // Sparse: only Fighters that have held a dagger have one.
    for (const hand of this.held) if (hand) hand.mesh.visible = false;
    for (const rope of this.ropes) if (rope) rope.line.mesh.visible = rope.caught.visible = false;
  }
}
