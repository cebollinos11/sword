/**
 * Combat resolution for one Tick, after every Fighter has moved and been
 * re-solved:
 *   1. findContacts: each live Blade Sweep (last Tick's blade → this Tick's)
 *      is tested against every other Fighter's Hit Zones, and against its
 *      whole Weapon (pommel or butt to tip), and its shield if it bears one, when it Blocks that Attack by rule,
 *      so a Block lands where the blades meet (or the blade meets the shield) rather than when the Attack
 *      reaches the body; likewise against a Fighter with a pending Chamber of
 *      it (`src/sim/chamber.ts`), which lands there as the Chamber. A Hit behind the attacker's Head deals less damage.
 *      An Arena Wall (a pillar, a wall, a rail) the sweep reaches first stops
 *      it there: nothing behind the Wall is hit.
 *   2. resolveContacts: every contact is resolved against the same
 *      pre-resolution state, so two Attacks landing on one Tick both count.
 *   3. resolveContact: a Block, a Chamber (the attacker Staggers, cause Chambered), a hit that Staggers the victim (or, in the air or
 *      from a Heavy Blow, knocks it down and pushes it), or a blade stopped by a Wall, which makes the attacker recoil.
 */
import * as DMath from '../detMath';
import { wallCrossing } from './ground';
import { shieldFrame } from './shield';
import { hasShield, isGiant, isHeavyBlow, isHeavyHit, projectileTuning, sizedTuning, spinUpSpeed, throwableTuning, weaponByName, type ArenaGeometry, type CastDash, type CastShock, type HitZone, type ProjectileTuning, type TuningData, type WeaponTuning } from '../tuning';
import { secondsToTicks, TICK_SECONDS } from './constants';
import { canBeStruck, inDuel } from './duel';
import { LODGE_TICKS } from './actions/attack';
import { chamberHolds } from './chamber';
import { attackSweepLive, blocksAttack, impactDirection, kickSweepLive, knockdown, parries, punchSweepLive, roughlyFaces, stagger, startBlockImpact, whirlwindSweepLive } from './actions';
import type { Emit } from './events';
import { hitZoneCapsules, type HitCapsule } from './hitZones';
import { IDLE_INTENT, mirrorDirection, type Direction, type Intent } from './intent';
import { bareMods } from './inventory';
import { daggerCapacity, fighterTuning, kickPushOf, knockdownTakenOf, modsOf, type StoredMods } from './mods';
import { armoured, spendPoise } from './poise';
import { createRng, nextFloat } from './rng';
import { followMotion, playbackTargets, upperBody } from './motion';
import { fighterPose, withPose } from './pose';
import { startSlide } from './slide';
import { effectOn, specialShare } from './special';
import type { Airborne, AttackAction, DaggerState, FighterState, Hand, Slow, StaggerCause, WhirlwindAction } from './state';
import type { BladeTransform } from './skeleton';
import { apart, bladeSamples, boxOf, boxOfCapsules, closestSegmentSegment, sweepContact, type Box, type Capsule } from './sweep';
import { kindOf, sweptLines, type DaggerSweep } from './dagger';
import { add, cross, lerp, length, normalize, scale, sub, type Vec3 } from './vec';
import { catchOnHook } from './hook';
import { absorbs, wound } from './wound';

/**
 * A live Blade Sweep touching another Fighter this Tick: a Hit Zone, or (only
 * when the Attack is Blocked by rule, or Chambered by that Fighter) the defender's blade.
 * `blocked` is the Block rule's verdict (ADR 0002), `chambered` the Chamber rule's;
 * the geometry only decides when it lands.
 */
export type BladeContact = {
  readonly attacker: number;
  readonly defender: number;
  readonly direction: Direction;
  readonly point: Vec3;
  readonly bladeSpeed: number;
  /** The Spin-up's multiplier already in `bladeSpeed` (a Flail's charged Attack; absent: 1), so damage can bound the swing's own speed and keep the Spin-up's on top. */
  readonly spin?: number;
  /** Whether the contact point is on the attacker's Head (see `onHead`). */
  readonly onHead: boolean;
  /** The blade at the moment of contact (last Tick's blade to this Tick's, at the contact's `s`), and the unit direction the contact point was moving. */
  readonly blade: { readonly hilt: Vec3; readonly tip: Vec3 };
  readonly travel: Vec3;
  /** Present (true) only for a Whirlwind's blade: the Spin's turn it belongs to is `turn`, and `bladeSpeed` is the Weapon's reference speed. */
  readonly whirlwind?: true;
  readonly turn?: number;
} & (
  | { readonly blocked: true; readonly chambered?: undefined }
  | { readonly blocked: false; readonly chambered: true }
  | { readonly blocked: false; readonly chambered?: undefined; readonly zone: HitZone }
);

/**
 * A Kick's leg sweep touching another Fighter's Hit Zone this Tick (ADR 0007). It ignores Blocks and
 * Weapons; what it does is decided later, by the defender's Intent.
 */
export interface KickContact {
  readonly kick: true;
  readonly attacker: number;
  readonly defender: number;
  readonly zone: HitZone;
  readonly point: Vec3;
}

/** A live Blade Sweep reaching an Arena Wall before any Fighter this Tick: the blade stops there and the attacker recoils. */
export interface WallContact {
  readonly wall: true;
  readonly attacker: number;
  readonly direction: Direction;
  readonly point: Vec3;
  readonly bladeSpeed: number;
}

/** A Punch's fist reaching an enemy's Hit Zone this Tick (ADR 0036). It ignores Blocks and Weapons. */
export interface PunchContact {
  readonly punch: true;
  readonly attacker: number;
  readonly defender: number;
  readonly zone: HitZone;
  readonly point: Vec3;
}

export type Contact = BladeContact | KickContact | PunchContact | WallContact;

/**
 * The capsule a Blocking (or Chambering) defender's Weapon presents to the Blade Sweep: all of it, from the pommel or
 * butt (`gripLength` behind the main hand) to the tip, so a blow can meet a shaft between the hands
 * (radius: Tuning Data `block.bladeRadius`).
 */
function weaponCapsule(f: FighterState, tuning: TuningData, blade = f.blade): Capsule {
  const { hilt, tip } = blade;
  const axis = normalize(sub(tip, hilt));
  return { a: sub(hilt, scale(axis, weaponByName(sizedTuning(tuning, f.size), f.weapon).gripLength)), b: tip, radius: tuning.block.bladeRadius };
}

/** Every capsule a Blocking (or Chambering) defender's Weapon presents: a dual Weapon's (the Twin Swords') two swords, either Weapon's one. */
function weaponCapsules(f: FighterState, tuning: TuningData): Capsule[] {
  return f.offBlade ? [weaponCapsule(f, tuning), weaponCapsule(f, tuning, f.offBlade)] : [weaponCapsule(f, tuning)];
}

/**
 * The capsules a Blocking shield-bearer's shield presents to the Blade Sweep (ADR 0031): parallel chords along the forearm across the whole
 * disc, each as thick as the shield and as close as their thickness, so a blade crossing the face anywhere meets one. Empty without a shield.
 */
function shieldCapsules(f: FighterState, tuning: TuningData): Capsule[] {
  const shield = hasShield(sizedTuning(tuning, f.size), f.weapon);
  if (!shield) return [];
  const { centre, normal, up, radius } = shieldFrame(fighterPose(f, tuning).joints, shield);
  const r = shield.thickness / 2;
  const side = normalize(cross(normal, up));
  const n = Math.ceil(radius / r);
  const spacing = (2 * radius) / n;
  const chords: Capsule[] = [];
  for (let k = 0; k < n; k++) {
    const o = -radius + spacing * (k + 0.5);
    const mid = add(centre, scale(side, o));
    const half = scale(up, Math.sqrt(Math.max(0, radius * radius - o * o)));
    chords.push({ a: sub(mid, half), b: add(mid, half), radius: r });
  }
  return chords;
}

/** Whether a point `along` the blade (0 at the main hand, 1 at the tip) lies on the Weapon's Head (within `head` of the tip). */
export function onHead(weapon: WeaponTuning, along: number): boolean {
  return (1 - along) * weapon.length <= weapon.head + 1e-9;
}

/**
 * Damage = Weapon damage × speed factor × Spin-up × Hit Zone multiplier, × the Weapon's `shaftDamage` for a Hit behind the Head
 * (`head` false). The speed factor is the swing's own Blade Speed over the Weapon's reference speed (`bladeSpeed` without its
 * `spin`), held within Tuning Data `fighter.speedDamage` (ADR 0034), so a slow contact or a Thrust still deals most of the
 * Weapon's damage; a Flail's Spin-up multiplies on top of it.
 */
export function hitDamage(tuning: TuningData, weapon: WeaponTuning, zone: HitZone, bladeSpeed: number, head = true, spin = 1): number {
  return weapon.damage * speedFactor(tuning, bladeSpeed / (weapon.speed * spin)) * spin * tuning.hitZones[zone].multiplier * (head ? 1 : weapon.shaftDamage);
}

/** A swing's speed ratio (Blade Speed over the Weapon's reference speed), held within `fighter.speedDamage` (as it is where that is absent). */
export function speedFactor(tuning: TuningData, ratio: number): number {
  const bound = tuning.fighter.speedDamage;
  return bound ? Math.min(bound.max, Math.max(bound.min, ratio)) : ratio;
}

/**
 * The Hit Zone capsules a blade or anything thrown meets on a Fighter (one in Knockdown lies flat, so its zones are `fighter.lyingHitFactor` times as thick), with
 * the box around their axes (every joint of its Skeleton) and the thickest one's radius, for `apart`.
 */
interface BodyZones {
  readonly tuning: TuningData;
  readonly zones: readonly HitCapsule[];
  readonly box: Box;
  readonly maxRadius: number;
}

function bodyOf(f: FighterState, tuning: TuningData): BodyZones {
  const known = bodyZones.get(f);
  if (known && known.tuning === tuning) return known;
  const own = sizedTuning(tuning, f.size);
  const zones = hitZoneCapsules(fighterPose(f, tuning), own, f.action.kind === 'Knockdown' ? own.fighter.lyingHitFactor : 1);
  let maxRadius = 0;
  for (const z of zones) maxRadius = Math.max(maxRadius, z.radius);
  const body = { tuning, zones, box: boxOfCapsules(zones), maxRadius };
  bodyZones.set(f, body);
  return body;
}

/** Each Fighter's Hit Zone capsules, by the state object they were built from: a cache like `fighterPose`'s, so every Attack on a Tick shares them. */
const bodyZones = new WeakMap<FighterState, BodyZones>();

/**
 * The first point the Blade Sweep from `from` to `to` meets an Arena Wall, or null: a blade already through a
 * Wall at last Tick's pose meets it at once (s = 0, no room to swing); otherwise the earliest crossing of any
 * sampled point's path. `s` is when in the Tick, as `SweepContact.s`.
 */
function wallContact(from: BladeTransform, to: BladeTransform, arena: ArenaGeometry, samples: number): { s: number; point: Vec3; bladeSpeed: number } | null {
  if (arena.walls.length === 0) return null;
  const speedAt = (u: number) => length(sub(lerp(to.hilt, to.tip, u), lerp(from.hilt, from.tip, u))) / TICK_SECONDS;
  const through = wallCrossing(from.hilt, from.tip, arena);
  if (through) return { s: 0, point: through.point, bladeSpeed: speedAt(through.t) };
  let best: { s: number; point: Vec3; bladeSpeed: number } | null = null;
  for (let i = 0; i < samples; i++) {
    const u = i / (samples - 1);
    const c = wallCrossing(lerp(from.hilt, from.tip, u), lerp(to.hilt, to.tip, u), arena);
    if (c && (!best || c.t < best.s)) best = { s: c.t, point: c.point, bladeSpeed: speedAt(u) };
  }
  return best;
}

export function findContacts(prev: readonly FighterState[], next: readonly FighterState[], arena: ArenaGeometry, tuning: TuningData): Contact[] {
  const contacts: Contact[] = [];
  next.forEach((attacker, i) => {
    const before = prev[i];
    if (before && inDuel(attacker) && kickSweepLive(before.action, attacker.action)) findKickContacts(before, attacker, i, next, tuning, contacts);
    if (before && inDuel(attacker) && punchSweepLive(before.action, attacker.action)) findPunchContact(before, attacker, attacker.action.hand, i, next, arena, tuning, contacts);
    if (!before || !inDuel(attacker)) return;
    // A Whirlwind's blade (never Chambered, never stopped by a Wall) is swept like an Attack's, against whoever it has not met in this turn.
    const whirl = whirlwindSweepLive(before.action, attacker.action) ? attacker.action : null;
    if (!whirl && !attackSweepLive(before.action, attacker.action)) return;
    const swing = whirl ? undefined : (attacker.action as AttackAction);
    const direction: Direction = whirl ? whirl.direction : swing!.direction;
    const chamberedBy = swing?.chamberedBy;
    const charge = swing?.charge;
    const turn = before.action.kind === 'Whirlwind' ? before.action.turn : 0;
    const metNow = whirl?.met?.turn === turn ? whirl.met.fighters : [];
    const weapon = weaponByName(sizedTuning(tuning, attacker.size), attacker.weapon);
    // The Spin-up scales the Blade Speed here, where every contact's is produced, so damage, the Heavy Blow, Block Impact and the
    // events all see the same speed (ADR 0026). A Weapon without one carries no charge and keeps the swept speed as it is.
    const spin = charge === undefined ? 1 : spinUpSpeed(weapon, charge);
    const samples = bladeSamples(weapon.length);
    const found: { s: number; contact: BladeContact }[] = [];
    const sweepBox = boxOf(before.blade.hilt, before.blade.tip, attacker.blade.hilt, attacker.blade.tip);
    next.forEach((defender, j) => {
      if (j === i || !canBeStruck(defender) || metNow.includes(j)) return;
      const body = bodyOf(defender, tuning);
      const zones: readonly Capsule[] = body.zones;
      const guarded = blocksAttack(defender, attacker, direction, tuning);
      const chambered = !guarded && (chamberedBy?.includes(j) ?? false) && chamberHolds(defender, direction);
      // A Player's Primed Blade meets what nothing else stops, as a Block would.
      const blocked = guarded || (!chambered && parries(defender, attacker, tuning));
      // A body the whole sweep stays clear of cannot be touched (exact: `apart`); its Weapon, where it counts, is tested below.
      if (!blocked && !chambered && apart(sweepBox, body.box, body.maxRadius)) return;
      // Whichever the sweep reaches first lands: a Blocking (or Chambering) blade stops the Attack where the blades meet, a Blocking shield where it meets the shield.
      const guards = blocked ? [...weaponCapsules(defender, tuning), ...shieldCapsules(defender, tuning)] : chambered ? weaponCapsules(defender, tuning) : [];
      const c = sweepContact(before.blade, attacker.blade, guards.length > 0 ? [...guards, ...zones] : zones, samples, sweepBox);
      if (!c) return;
      const blade = { hilt: lerp(before.blade.hilt, attacker.blade.hilt, c.s), tip: lerp(before.blade.tip, attacker.blade.tip, c.s) };
      // A contact point that did not move this Tick (the blade already in the body) is taken to travel the way the edge faces.
      const travel = normalize(sub(lerp(attacker.blade.hilt, attacker.blade.tip, c.along), lerp(before.blade.hilt, before.blade.tip, c.along)), attacker.blade.edge);
      const at = { attacker: i, defender: j, direction, point: c.point, bladeSpeed: whirl ? weapon.speed : c.bladeSpeed * spin, ...(spin === 1 ? {} : { spin }), onHead: onHead(weapon, c.along), blade, travel, ...(whirl ? { whirlwind: true as const, turn } : {}) };
      const contact: BladeContact = blocked
        ? { ...at, blocked }
        : chambered
          ? { ...at, blocked, chambered }
          : { ...at, blocked, zone: (c.capsule as HitCapsule).zone };
      found.push({ s: c.s, contact });
    });
    // A Whirlwind's blade passes through Walls (ADR 0029): only the Fighters it met count.
    if (whirl) {
      contacts.push(...found.map((f) => f.contact));
      return;
    }
    // A Wall the blade reaches before any Fighter stops it there; one it reaches after a Fighter does not matter (the Attack has landed).
    const wall = wallContact(before.blade, attacker.blade, arena, samples);
    if (wall && found.every((f) => f.s > wall.s)) contacts.push({ wall: true, attacker: i, direction, point: wall.point, bladeSpeed: wall.bladeSpeed * spin });
    else contacts.push(...found.filter((f) => !wall || f.s <= wall.s).map((f) => f.contact));
  });
  return contacts;
}

/** Whether the blade of a Whirlwind, `before` last Tick and `spinner` now, sweeps through the body of `f` (`src/sim/duck.ts`). */
export function standsInWhirl(before: FighterState, spinner: FighterState, f: FighterState, tuning: TuningData): boolean {
  if (!whirlwindSweepLive(before.action, spinner.action)) return false;
  const body = bodyOf(f, tuning);
  const box = boxOf(before.blade.hilt, before.blade.tip, spinner.blade.hilt, spinner.blade.tip);
  if (apart(box, body.box, body.maxRadius)) return false;
  return sweepContact(before.blade, spinner.blade, body.zones, bladeSamples(weaponByName(sizedTuning(tuning, spinner.size), spinner.weapon).length), box) !== null;
}

/** Whether what flew `sweep` this Tick went through the body of `f` (`src/sim/duck.ts`). */
export function standsInSweep(sweep: DaggerSweep, f: FighterState, tuning: TuningData): boolean {
  const body = bodyOf(f, tuning);
  const { radius } = kindOf(sweep.dagger, tuning);
  return sweptLines(sweep).some(({ from, to }) => !apart(boxOf(from, to, from, to), body.box, body.maxRadius + radius) && body.zones.some((z) => closestSegmentSegment(from, to, z.a, z.b).distance <= z.radius + radius));
}

/** The radius of the thickest Hit Zone (at its Tuning Data radius). */
function thickestZone(tuning: TuningData): number {
  const z = tuning.hitZones;
  return Math.max(z.head.radius, z.torso.radius, z.limbs.radius, z.legs.radius);
}

/**
 * The first Hit Zone the kicking leg's sweep (last Tick's knee-toe segment to this Tick's, padded by
 * `kick.legRadius`) reaches on any other living Fighter. A Kick lands once, so only the earliest contact counts.
 */
function findKickContacts(before: FighterState, kicker: FighterState, i: number, next: readonly FighterState[], tuning: TuningData, out: Contact[]): void {
  const leg = (l: FighterState['kickLeg']) => ({ hilt: l.knee, tip: l.toe, edge: l.toe });
  const samples = bladeSamples(length(sub(kicker.kickLeg.toe, kicker.kickLeg.knee)));
  let best: { contact: KickContact; travelled: number } | null = null;
  const sweepBox = boxOf(before.kickLeg.knee, before.kickLeg.toe, kicker.kickLeg.knee, kicker.kickLeg.toe);
  next.forEach((defender, j) => {
    if (j === i || !canBeStruck(defender)) return;
    const own = sizedTuning(tuning, defender.size);
    // A body the whole sweep stays clear of cannot be touched (exact: `apart`). Its capsules run between the same joints as `bodyOf`'s, so that box bounds them.
    if (apart(sweepBox, bodyOf(defender, tuning).box, thickestZone(own) + tuning.kick.legRadius)) return;
    const zones = hitZoneCapsules(fighterPose(defender, tuning), own).map((z) => ({ ...z, radius: z.radius + tuning.kick.legRadius }));
    const c = sweepContact(leg(before.kickLeg), leg(kicker.kickLeg), zones, samples, sweepBox);
    if (!c) return;
    const travelled = length(sub(c.point, before.kickLeg.toe));
    if (best && travelled >= best.travelled) return;
    best = { travelled, contact: { kick: true, attacker: i, defender: j, zone: (c.capsule as HitCapsule).zone, point: c.point } };
  });
  const found = best as { contact: KickContact } | null;
  if (found) out.push(found.contact);
}

/**
 * The first Hit Zone the punching fist's path (last Tick's hand to this Tick's, `punch.fistRadius` thick) reaches on any enemy; it passes
 * its teammates by. A Punch lands once, so only the earliest contact counts, and never through a Wall between the shoulder and it.
 */
function findPunchContact(before: FighterState, puncher: FighterState, hand: Hand, i: number, next: readonly FighterState[], arena: ArenaGeometry, tuning: TuningData, out: Contact[]): void {
  const joint = hand === 'left' ? 'leftHand' : 'rightHand';
  const { joints } = fighterPose(puncher, tuning);
  const from = fighterPose(before, tuning).joints[joint];
  const to = joints[joint];
  const { fistRadius } = tuning.punch;
  const path = boxOf(from, to, from, to);
  let best: { s: number; depth: number; contact: PunchContact } | null = null;
  next.forEach((defender, j) => {
    if (j === i || !canBeStruck(defender) || defender.team === puncher.team) return;
    const body = bodyOf(defender, tuning);
    if (apart(path, body.box, body.maxRadius + fistRadius)) return;
    for (const z of body.zones) {
      const radius = z.radius + fistRadius;
      const { s, distance } = closestSegmentSegment(from, to, z.a, z.b);
      if (distance > radius) continue;
      const depth = radius - distance;
      if (best && (s > best.s || (s === best.s && depth <= best.depth))) continue;
      best = { s, depth, contact: { punch: true, attacker: i, defender: j, zone: z.zone, point: lerp(from, to, s) } };
    }
  });
  const found = best as { contact: PunchContact } | null;
  if (found && !wallCrossing(joints[hand === 'left' ? 'leftShoulder' : 'rightShoulder'], found.contact.point, arena)) out.push(found.contact);
}

/** A thrown Throwable's path this Tick reaching a living Fighter's Hit Zone (ADR 0008): `sweep` indexes `advanceDaggers`' sweeps. */
export interface DaggerContact {
  readonly sweep: number;
  readonly defender: number;
  readonly zone: HitZone;
  readonly point: Vec3;
}

/**
 * Where each Throwable's path reaches a living Fighter this Tick, by its kind (docs/plans/throwables.md). One that does not pierce stops at
 * the first it reaches: the earliest point along the segment, so it never passes through one Fighter into another. One that pierces (the
 * Fuma) reaches every Fighter along its path it has not cut before, each at its earliest point, in order along the path. Each passes through
 * its thrower (a wave by any of its lines: `sweptLines`), and through the thrower's teammates unless its kind has `friendlyFire`; each ignores Weapons. Hit Zones are padded by its kind's `radius`.
 */
export function findDaggerContacts(sweeps: readonly DaggerSweep[], fighters: readonly FighterState[], tuning: TuningData): DaggerContact[] {
  if (sweeps.length === 0) return [];
  const zones = fighters.map((f) => (!canBeStruck(f) || f.hp <= 0 ? null : bodyOf(f, tuning)));
  const out: DaggerContact[] = [];
  sweeps.forEach((sweep, k) => {
    const d = sweep.dagger;
    const kind = kindOf(d, tuning);
    const found: { s: number; contact: DaggerContact }[] = [];
    const lines = sweptLines(sweep);
    fighters.forEach((f, j) => {
      const body = zones[j];
      if (!body || j === d.owner || (f.team === d.team && !kind.friendlyFire) || (kind.pierces && d.struck?.includes(j))) return;
      let best: { s: number; depth: number; contact: DaggerContact } | null = null;
      for (const { from, to } of lines) {
        // (Most of a wave's lines pass clear of any one body.)
        if (sweep.lines && apart(boxOf(from, to, from, to), body.box, body.maxRadius + kind.radius)) continue;
        for (const z of body.zones) {
          const radius = z.radius + kind.radius;
          const { s, distance } = closestSegmentSegment(from, to, z.a, z.b);
          if (distance > radius) continue;
          const depth = radius - distance;
          if (best && (s > best.s || (s === best.s && depth <= best.depth))) continue;
          best = { s, depth, contact: { sweep: k, defender: j, zone: z.zone, point: lerp(from, to, s) } };
        }
      }
      const hit = best as { s: number; depth: number; contact: DaggerContact } | null;
      if (!hit) return;
      // Not piercing, only the earliest Fighter counts (a tie keeps the one met first, as the zones did).
      if (!kind.pierces) {
        if (found.length === 0 || hit.s < found[0]!.s) found[0] = hit;
        return;
      }
      found.push(hit);
    });
    // In order along the path (stable: a tie keeps Fighter order).
    found.sort((p, q) => p.s - q.s);
    for (const f of found) out.push(f.contact);
  });
  return out;
}

/**
 * The reward for a kill, given when a Hit took `victim` from above zero HP to zero: only the Hit that causes the Death rewards,
 * and a killer already at zero HP (or one who is not in the Duel) gets nothing. `out[killer]` heals by its `mods.healOnKill`
 * (never above its max HP) and gets one of its Throwables back (never above its full count, `daggerCapacity`). In a Delve (`delve`)
 * it takes its kind's `delveKills` kills to get one back: each kill short of that counts toward it (`throwKills`), and a kill while the
 * count is full counts for nothing. `mods` are the ones the blow was dealt by (the killer's own; a Punch's leave its Weapon's out).
 */
export function rewardKill(out: FighterState[], killer: number, hpBefore: number, hpAfter: number, tuning: TuningData, delve: boolean, mods?: StoredMods): void {
  const k = out[killer]!;
  if (hpBefore <= 0 || hpAfter > 0 || k.hp <= 0) return;
  const m = mods ?? modsOf(k);
  const hp = Math.min(k.maxHp, k.hp + m.healOnKill);
  // With an empty Throwable slot there is nothing to give back.
  const full = k.noThrowable === true || k.daggers >= daggerCapacity(tuning, k);
  const need = delve ? throwableTuning(tuning, k.throwable).delveKills : 1;
  const kills = full ? (k.throwKills ?? 0) : (k.throwKills ?? 0) + 1;
  const back = kills >= need;
  const daggers = back ? k.daggers + 1 : k.daggers;
  const throwKills = back ? 0 : kills;
  if (hp === k.hp && daggers === k.daggers && throwKills === (k.throwKills ?? 0)) return;
  const { throwKills: _old, ...rest } = k;
  out[killer] = { ...rest, hp, daggers, ...(throwKills > 0 ? { throwKills } : {}) };
}

/** The unit direction along the ground a Throwable flying `velocity` pushes its victim (away from its thrower if it falls straight down). */
function flightAlong(velocity: Vec3, thrower: FighterState, defender: FighterState): [number, number] {
  const flat = DMath.hypot(velocity.x, velocity.z);
  if (flat > 0) return [velocity.x / flat, velocity.z / flat];
  const { dx, dz } = awayFrom(thrower, defender);
  return [dx, dz];
}

/**
 * What a Hit of `kind` on a Hit Zone does before its victim's own armour: a Throwable's times the Zone's multiplier and its thrower's `daggerDamage`. A wave is
 * the swing's (its thrower's `damage`), and does the same wherever it lands: which Zone it met is only its victim's height.
 * What a Special sent (one of `projectiles`) does its thrower's `specialShare` of it.
 */
export function flightDamage(name: string | undefined, zone: HitZone, thrower: FighterState, tuning: TuningData): number {
  const kind = projectileTuning(tuning, name);
  const { damage, daggerDamage } = modsOf(thrower);
  const share = name !== undefined && name in tuning.projectiles ? specialShare(thrower, tuning) : 1;
  return kind.damage * share * (kind.arc ? damage : tuning.hitZones[zone].multiplier * daggerDamage);
}

/**
 * Apply this Tick's Throwable contacts, all judged against the pre-resolution `fighters` (who was Blocking), each by its kind's rules
 * (docs/plans/throwables.md). Blocked by rule (ADR 0008): the defender is in a Block, roughly faces the thrower, and raised that Block on
 * or after the Tick it left the hand (`tick - age >= thrownAt`; of a cast's rounds, the first: `castAt`), and, for a kind only a shield Blocks (`shieldOnly`), bears a shield;
 * (one up already stops a wave, a swing's blow, as it would the swing) nothing else happens but a Block Impact (the kind's `blockImpact` share), and the Throwable stops there. Otherwise a Hit: damage x Hit
 * Zone multiplier, then by `onHit`: `slow`, a Stagger (not for a Fighter lying in Knockdown; in the air, a Knockdown and a push along its
 * flight instead: `hitInAir`) and the Slow, restarted if it was already on; `hook`, a Knockdown dragged to the thrower (`catchOnHook`); `knockdown`, a Knockdown pushed along its flight (`knockdownSlide`),
 * on the ground or in the air (one already down is pushed again); `stagger`, as `slow` without the Slow. One that does not pierce is spent
 * by its Hit; one that pierces flies on and remembers the Fighter (`struck`). A Hit on the thrower's teammate (a `friendlyFire` kind's)
 * wounds it as any Hit, but a kill of one rewards nothing.
 * Of a kind thrown several at once, only so many (`perVictim`) of one throw wound the same Fighter or are Blocked by it: the rest stop at its body.
 * Returns the Fighters, the sweeps whose Throwable is spent (with where along its path it stopped, `stopAt`), and for each piercing one that
 * flies on the Fighters it cut this Tick (for each still flying of a throw with a `perVictim`, whom the others of it met). `direct`: for each that explodes and was
 * not Blocked, whom it struck; its explosion (`resolveBlasts`) then does the rest. One that goes off later (`blast.fuse`) only wounds, and lodges in whom it struck, or in
 * the shield that Blocked it (`lodged`); any other Block turns it aside for good.
 */
export function resolveDaggers(
  fighters: readonly FighterState[],
  contacts: readonly DaggerContact[],
  sweeps: readonly DaggerSweep[],
  tick: number,
  tuning: TuningData,
  emit: Emit,
  delve = false,
  seed = 0,
): { fighters: FighterState[]; spent: Set<number>; stopAt: Map<number, Vec3>; struck: Map<number, number[]>; direct: Map<number, number>; lodged: Map<number, { readonly fighter: number; readonly point: Vec3; readonly shield: boolean }> } {
  const out = fighters.slice();
  const spent = new Set<number>();
  const stopAt = new Map<number, Vec3>();
  const direct = new Map<number, number>();
  const lodged = new Map<number, { fighter: number; point: Vec3; shield: boolean }>();
  const struck = new Map<number, number[]>();
  const note = (sweep: number, defender: number) => struck.set(sweep, [...(struck.get(sweep) ?? []), defender]);
  for (const c of contacts) {
    // A piercing one Blocked by a shield earlier along its path this Tick goes no further.
    if (spent.has(c.sweep)) continue;
    const { dagger: d } = sweeps[c.sweep]!;
    const kind = kindOf(d, tuning);
    const tagged = d.kind === undefined ? {} : { kind: d.kind };
    const thrower = fighters[d.owner]!;
    const defender = fighters[c.defender]!;
    const guard = defender.action;
    if (kind.perVictim !== undefined) {
      const met = [...(d.struck ?? []), ...(struck.get(c.sweep) ?? [])].filter((j) => j === c.defender).length;
      if (met >= kind.perVictim) {
        spent.add(c.sweep);
        stopAt.set(c.sweep, c.point);
        continue;
      }
      // Every other one of the same throw remembers it, those that reach the Fighter this very Tick too.
      sweeps.forEach(({ dagger: o }, k) => {
        if (k !== c.sweep && o.owner === d.owner && o.thrownAt === d.thrownAt && o.kind === d.kind) note(k, c.defender);
      });
    }
    if (guard.kind === 'Block' && !d.unblockable && roughlyFaces(defender, thrower, tuning) && (kind.arc !== undefined || tick - guard.age >= (d.castAt ?? d.thrownAt)) && (!kind.shieldOnly || hasShield(tuning, defender.weapon))) {
      spent.add(c.sweep);
      stopAt.set(c.sweep, c.point);
      const sticks = kind.blast?.fuse !== undefined && hasShield(tuning, defender.weapon) !== undefined;
      if (sticks) lodged.set(c.sweep, { fighter: c.defender, point: c.point, shield: true });
      emit({ type: 'DaggerBlocked', ...tagged, thrower: d.owner, defender: c.defender, point: c.point, ...(sticks && { lodged: true as const }) });
      const impact = startBlockImpact(thrower, defender, guard.direction, kind.speed, tuning);
      out[c.defender] = { ...out[c.defender]!, blockImpact: { ...impact, strength: impact.strength * kind.blockImpact } };
      continue;
    }
    if (kind.pierces) note(c.sweep, c.defender);
    else {
      spent.add(c.sweep);
      stopAt.set(c.sweep, c.point);
    }
    if (kind.blast && kind.blast.fuse === undefined) {
      // Struck by what explodes: thrown out from where it blew up, its armour's Poise no help, as in the rest of the blast (`src/sim/blast.ts`).
      direct.set(c.sweep, c.defender);
      caughtInBlast(fighters, out, d, c.defender, c.point, c.point, c.zone, tuning, emit, delve, seed);
      continue;
    }
    const absorbed = absorbs(defender, tuning);
    const damage = absorbed ? 0 : flightDamage(d.kind, c.zone, thrower, tuning) * modsOf(defender).damageTaken;
    emit({ type: 'DaggerHit', ...tagged, thrower: d.owner, defender: c.defender, zone: c.zone, point: c.point, damage, travel: d.velocity, ...(absorbed && { absorbed }) });
    if (kind.blast) {
      // It stays in whoever it struck, wounded but free to act: what it does besides comes later (`src/sim/lodged.ts`).
      lodged.set(c.sweep, { fighter: c.defender, point: c.point, shield: false });
      if (absorbed) continue;
      const hurt = out[c.defender]!;
      out[c.defender] = wound(hurt, damage, tuning);
      if (defender.team !== thrower.team) rewardKill(out, d.owner, hurt.hp, out[c.defender]!.hp, tuning, delve);
      continue;
    }
    // An invulnerable one stops it as any body does, and feels nothing: no Slow, Stagger or Knockdown.
    if (absorbed) continue;
    const hurt = out[c.defender]!;
    const cut = wound(hurt, damage, tuning);
    const hurtNow = kind.onHit === 'slow' ? { ...cut, slow: slowBy(kind, cut.slow, tuning) } : cut;
    if (defender.team !== thrower.team) rewardKill(out, d.owner, hurt.hp, hurtNow.hp, tuning, delve);
    // An armoured Fighter's Poise may soak it (`spendPoise`; a Throwable that knocks down spends as a Heavy Blow): wounded (and Slowed), but
    // neither Staggered nor knocked down.
    const poised = soakable(hurtNow, damage) ? spendPoise(hurtNow, c.defender, kind.onHit === 'knockdown' || kind.onHit === 'hook', c.point, tick, tuning, emit) : { fighter: hurtNow, soaked: false };
    const wounded = poised.fighter;
    // A Block that faces a wave does not stop it, but holds: it cuts, and the blade that sent it still meets the Block.
    const holds = kind.arc !== undefined && guard.kind === 'Block' && !hurt.air && roughlyFaces(defender, thrower, tuning);
    if (poised.soaked || holds) {
      out[c.defender] = wounded;
      continue;
    }
    // A Spear's Hit, or any wounding Hit in the air, would knock it down: a Buckler Rim may keep it on its feet, Staggered as by any Hit.
    const fells = kind.onHit === 'knockdown' || kind.onHit === 'hook' || (wounded.air !== undefined && damage > 0);
    if (fells && hurt.action.kind !== 'Knockdown' && resists(wounded, c.defender, seed)) {
      emit({ type: 'KnockdownResisted', fighter: c.defender, point: c.point });
      out[c.defender] = staggerFighter(wounded, c.defender, 'Hit', tuning, emit);
      continue;
    }
    if (kind.onHit === 'hook') {
      const [dx, dz] = flightAlong(d.velocity, thrower, defender);
      catchOnHook(out, d.owner, c.defender, pushDown(wounded, dx, dz, 0, 1, d.owner, tuning), c.point, emit);
      continue;
    }
    out[c.defender] =
      kind.onHit === 'knockdown'
        ? pushDown(wounded, ...flightAlong(d.velocity, thrower, defender), kind.knockdownSlide, kind.knockdownSlideTicks, d.owner, tuning)
        : (hitInAir(wounded, damage, d.velocity.x, d.velocity.z, d.owner, tuning) ?? (hurt.action.kind === 'Knockdown' ? wounded : staggerFighter(wounded, c.defender, 'Hit', tuning, emit, undefined, kind.arc?.staggerPace)));
  }
  return { fighters: out, spent, stopAt, struck, direct, lodged };
}

/** What strikes a Fighter and explodes counts as having gone off this far (m) before the point it met. */
const BLAST_BEFORE = 0.8;

/**
 * The explosion of `d` at `centre` does its part to Fighter `i`, met at `point`: `zone` where what blew up struck it directly (the kind's `damage`, by the Hit Zone),
 * or null for one merely caught in the blast (`blast.damage`). It is knocked down away from `centre` (`knockdownSlide`), on the ground or in the air, lying down already or
 * not. Poise does not soak it, as it does not a shock's; a Buckler Rim may keep its feet (it Staggers); an invulnerable one feels nothing. The thrower and its
 * teammates are caught like anyone, but a kill of one rewards nothing.
 */
export function caughtInBlast(before: readonly FighterState[], out: FighterState[], d: DaggerState, i: number, centre: Vec3, point: Vec3, zone: HitZone | null, tuning: TuningData, emit: Emit, delve: boolean, seed: number): void {
  const kind = kindOf(d, tuning);
  const thrower = before[d.owner]!;
  const defender = before[i]!;
  // Whom it struck is thrown on along the flight: it blew up on the side it came from, though the point it met may lie past the body's middle (a hand, a far leg).
  const [ax, az] = flightAlong(d.velocity, thrower, defender);
  const short = zone === null ? 0 : BLAST_BEFORE;
  const [x, z] = [defender.position.x - centre.x + ax * short, defender.position.z - centre.z + az * short];
  const flat = DMath.hypot(x, z);
  // Blown up on its very axis (over its head, at its feet): on along the flight.
  const [dx, dz] = flat > 1e-3 ? [x / flat, z / flat] : [ax, az];
  const absorbed = absorbs(defender, tuning);
  const mods = modsOf(thrower);
  const damage = absorbed ? 0 : (zone === null ? kind.blast!.damage * mods.daggerDamage : flightDamage(d.kind, zone, thrower, tuning)) * modsOf(defender).damageTaken;
  const travel = zone === null ? { x: dx * kind.speed, y: 0, z: dz * kind.speed } : d.velocity;
  emit({ type: 'DaggerHit', ...(d.kind === undefined ? {} : { kind: d.kind }), thrower: d.owner, defender: i, zone: zone ?? 'torso', point, damage, travel, ...(zone === null && { splash: true as const }), ...(absorbed && { absorbed }) });
  if (absorbed) return;
  const hurt = out[i]!;
  const wounded = wound(hurt, damage, tuning);
  if (defender.team !== thrower.team) rewardKill(out, d.owner, hurt.hp, wounded.hp, tuning, delve);
  if (hurt.action.kind !== 'Knockdown' && resists(wounded, i, seed)) {
    emit({ type: 'KnockdownResisted', fighter: i, point });
    out[i] = staggerFighter(wounded, i, 'Hit', tuning, emit);
    return;
  }
  out[i] = pushDown(wounded, dx, dz, kind.knockdownSlide, kind.knockdownSlideTicks, d.owner, tuning);
}

/**
 * The Slow a Hit of `kind` leaves on a Fighter that has `was` (absent: none): the kind's own (`ProjectileTuning.slow`), or a Throwing Knife's. It starts afresh;
 * but a weaker one never frees a Fighter of the stronger it is under.
 */
function slowBy(kind: ProjectileTuning, was: Slow | undefined, tuning: TuningData): Slow {
  const slow: Slow = kind.slow ? { ticks: kind.slow.ticks, factor: kind.slow.factor } : { ticks: tuning.dagger.slowTicks };
  return was && slowShare(was, tuning) < slowShare(slow, tuning) ? was : slow;
}

/** The share of its speed a Fighter keeps under `slow`. */
export const slowShare = (slow: Slow, tuning: Pick<TuningData, 'dagger'>): number => slow.factor ?? tuning.dagger.slowFactor;

/**
 * Apply this Tick's contacts. Each Attack lands at most once. Every contact is
 * judged against the pre-resolution `fighters` (who was Blocking, which Attacks
 * were live), so two Attacks landing on the same Tick are a Trade: both hit,
 * both victims take damage and Stagger (an armoured one may soak it: `src/sim/poise.ts`). `tick` is this Tick, for Poise.
 */
export function resolveContacts(
  fighters: readonly FighterState[],
  contacts: readonly Contact[],
  intents: readonly Intent[],
  tuning: TuningData,
  emit: Emit,
  tick: number,
  delve = false,
  seed = 0,
): FighterState[] {
  const out = fighters.slice();
  const drawn: Drawn[] = [];
  for (const c of contacts) {
    if ('kick' in c) resolveKick(fighters, out, c, intents[c.defender] ?? IDLE_INTENT, tuning, emit, delve, seed);
    else if ('punch' in c) resolvePunch(fighters, out, c, tuning, emit, delve);
    else if ('wall' in c) resolveWall(out, c, tuning, emit);
    else resolveContact(fighters, out, c, tuning, emit, tick, delve, seed, drawn);
  }
  healByDrawn(out, drawn, emit);
  return out;
}

/** The HP an effect's `lifeSteal` draws from a Hit: `amount` of what it really took from Fighter `from`. */
interface Drawn {
  readonly by: number;
  readonly from: number;
  readonly amount: number;
  readonly point: Vec3;
}

/** What Fighter `by`'s Hit, which took `taken` HP, draws by its effect. */
function draw(drawn: Drawn[], attacker: FighterState, c: BladeContact, taken: number, tuning: TuningData): void {
  const share = effectOn(attacker, tuning)?.lifeSteal ?? 0;
  if (share * taken > 0) drawn.push({ by: c.attacker, from: c.defender, amount: share * taken, point: c.point });
}

/** Heals by what the Tick's Hits drew, up to max HP: after every blow has landed, so a Trade comes out the same whoever is judged first. The felled stay felled. */
function healByDrawn(out: FighterState[], drawn: readonly Drawn[], emit: Emit): void {
  for (const { by, from, amount: most, point } of drawn) {
    const f = out[by]!;
    const amount = f.hp > 0 ? Math.min(most, f.maxHp - f.hp) : 0;
    if (amount <= 0) continue;
    out[by] = { ...f, hp: f.hp + amount };
    emit({ type: 'LifeSteal', fighter: by, from, amount, point });
  }
}

/**
 * Put a Fighter into Stagger, interrupting its Action (and re-solving its blade for the new Motion). `from` (a blade Hit
 * only) is the side the blow came from, from the Fighter's own view, and `pace` how much faster than usual it was swung.
 */
export function staggerFighter(f: FighterState, index: number, cause: StaggerCause, standard: TuningData, emit: Emit, from?: Direction, pace?: number): FighterState {
  const tuning = fighterTuning(standard, f);
  // A blocked attacker keeps the upper body it was blocked in (the Recoil holds it) rather than recoiling through its Motion.
  const hold = cause === 'Blocked' ? upperBody(playbackTargets(tuning, f.weapon, f.motion)) : undefined;
  const { action, motion } = stagger(tuning, f.weapon, cause, hold, from, pace);
  emit({ type: 'Stagger', fighter: index, cause });
  const staggered = { ...f, action, motion: followMotion(tuning, f.weapon, f.motion, motion) };
  return withPose(staggered, tuning);
}

/**
 * Knock a Fighter down (ADR 0007): a Knockdown interrupts its Action, its Block Impact is dropped, a Jump's boost
 * left is lost, and its pose is re-solved lying.
 */
function knockDown(f: FighterState, standard: TuningData): FighterState {
  const tuning = fighterTuning(standard, f);
  const { blockImpact: _impact, air, ...rest } = f;
  const { action, motion } = knockdown();
  let flight: Airborne | undefined;
  if (air) {
    const { boost: _boost, ...kept } = air;
    flight = kept;
  }
  const down = { ...rest, ...(flight ? { air: flight } : {}), action, motion: followMotion(tuning, f.weapon, f.motion, motion) };
  return withPose(down, tuning);
}

/**
 * Whether Fighter `index` (`f`, as the blow left it) keeps its feet against a blow that would knock it down this Tick: by the chance its
 * `knockdownTaken` Mod gives it (Buckler Rim's; without one, never). A Fighter the blow felled (HP 0) is never steadied. The roll is drawn from the
 * Tick's seed (the Simulation's own generator, `state.rng`) and the Fighter's index, so every peer rolls the same, and a Fighter met by two such
 * blows in one Tick rolls once for both. Never rolls for a Fighter without the Mod, so a Duel without Buckler Rims plays as it always did.
 */
export function resists(f: FighterState, index: number, seed: number): boolean {
  const chance = knockdownTakenOf(f);
  if (chance >= 1 || f.hp <= 0) return false;
  return chance <= 0 || nextFloat(createRng((seed ^ Math.imul(index + 1, 0x9e3779b9)) >>> 0))[0] >= chance;
}

/** An airborne Fighter pushed along (dx, dz) (any length; none at all pushes nothing): its velocity gains `distance` spread over `ticks`, as the mean speed of that Slide. */
export function pushInAir(f: FighterState, dx: number, dz: number, distance: number, ticks: number): FighterState {
  const d = DMath.hypot(dx, dz);
  if (!f.air || d === 0) return f;
  const speed = distance / (ticks * TICK_SECONDS);
  return { ...f, air: { ...f.air, vx: f.air.vx + (dx / d) * speed, vz: f.air.vz + (dz / d) * speed } };
}

/**
 * A blade or dagger Hit that did `damage` to `wounded` while it is airborne: it is knocked down (unless it already is)
 * and pushed along (dx, dz) as hard as a Kick's Knockdown pushes. Null when it is on the ground or took no damage (a teammate's
 * Hit), so the Hit Staggers as usual.
 */
function hitInAir(wounded: FighterState, damage: number, dx: number, dz: number, by: number, tuning: TuningData): FighterState | null {
  if (!wounded.air || damage <= 0) return null;
  return pushDown(wounded, dx, dz, tuning.kick.knockdownSlide, tuning.kick.knockdownSlideTicks, by, tuning);
}

/**
 * Push `f` along (dx, dz) and knock it down, unless it already is (then it is only pushed again). Fighter `by` started the push:
 * while it lasts, `f` knocks down whoever else it runs into (a Chain Knockdown, `resolveChainKnockdowns`).
 */
function pushDown(f: FighterState, dx: number, dz: number, distance: number, ticks: number, by: number, tuning: TuningData): FighterState {
  const pushed = { ...push(dropChain(f), dx, dz, distance, ticks), knockedBy: by };
  return pushed.action.kind === 'Knockdown' ? pushed : knockDown(pushed, tuning);
}

/** Push `f` along the unit direction (dx, dz): a Slide on the ground; in the air, a change of velocity at the Slide's mean speed. */
function push(f: FighterState, dx: number, dz: number, distance: number, ticks: number): FighterState {
  return f.air ? pushInAir(f, dx, dz, distance, ticks) : { ...f, slide: startSlide(dx, dz, distance, ticks) };
}

/** The unit direction along the ground from `attacker` to `defender` (the attacker's facing when they stand on one spot). */
function awayFrom(attacker: FighterState, defender: FighterState): { dx: number; dz: number } {
  const dx = defender.position.x - attacker.position.x;
  const dz = defender.position.z - attacker.position.z;
  const d = DMath.hypot(dx, dz);
  return d > 0 ? { dx: dx / d, dz: dz / d } : { dx: DMath.sin(attacker.facing), dz: DMath.cos(attacker.facing) };
}

/**
 * One contact. Chambered (`src/sim/chamber.ts`): no damage, the attacker Staggers (cause Chambered), and the
 * chamberer's Attack carries on. Blocked (by rule, ADR 0002): no damage, the attacker recoils
 * into Stagger and the defender's sword hand absorbs the blow (Block Impact); a Heavy Blow also pushes the defender
 * back (its Weapon's `heavyBlow.blockSlide`, times a shield's `shield.heavyBlockSlide`), the Block holding, unless the Block Impact reaches the defender's Weapon's `blockImpact.breakAt`:
 * the Block Break knocks the defender down (`breakSlide`) instead. Otherwise a hit: the defender takes damage and Staggers,
 * or, in the air, is knocked down and pushed away from the attacker (`hitInAir`). A Heavy Blow knocks it down
 * wherever it is and pushes it away (`heavyBlow.knockdownSlide`); the Quarterstaff's only when a side swing lands on the legs (`heavyBlow.legSweep`).
 * A hit on a teammate Staggers it all the same but deals no damage (and is never a Heavy Blow). The damage is scaled by the Fighters'
 * `mods` (`src/sim/mods.ts`, which writes down the order and that nothing is rounded), and a Hit that fells its victim heals its attacker (`healOnKill`) and gives it a Throwing Knife back (`rewardKill`).
 * An armoured defender (a `poise` Mod) on the ground and standing may soak the Hit (`spendPoise`): it takes the damage but neither Staggers
 * nor, from a Heavy Blow, is knocked down; a teammate's blade never Staggers it. An invulnerable one (`absorbs`) is Hit for nothing: the blade lands, and
 * that is all; its Block never breaks.
 * A giant's blade (`giantBlow`) is a Heavy Blow every time, whatever its Weapon, and throws its enemy far; every Block it meets breaks (a shield's too), the blocker thrown
 * down unhurt.
 * With `fighter.cleave` on, a Hit that fells its victim does not land the Attack: the blade sweeps on and can hit the next Fighter.
 */
function resolveContact(before: readonly FighterState[], out: FighterState[], c: BladeContact, tuning: TuningData, emit: Emit, tick: number, delve: boolean, seed: number, drawn: Drawn[]): void {
  if (c.whirlwind) {
    resolveWhirlwindContact(before, out, c, tuning, emit, tick, delve, seed, drawn);
    return;
  }
  const attacker = before[c.attacker]!;
  const defender = before[c.defender]!;
  const action = attacker.action as AttackAction;
  if (action.landed) return;
  const weapon = weaponByName(sizedTuning(tuning, attacker.size), attacker.weapon);
  // A giant's blade throws whoever it meets, through any Block.
  const giant = giantBlow(attacker, tuning);
  const { dx, dz } = awayFrom(attacker, defender);
  if (c.chambered) {
    emit({ type: 'Chamber', chamberer: c.defender, attacker: c.attacker, direction: c.direction, point: c.point });
    // A Trade may have Staggered the attacker already this Tick; leave that be.
    if (out[c.attacker]!.action.kind !== 'Stagger') out[c.attacker] = staggerFighter(out[c.attacker]!, c.attacker, 'Chambered', tuning, emit);
    return;
  }
  if (c.blocked) {
    const heavy = giant !== null || isHeavyBlow(weapon, c.bladeSpeed, c.onHead);
    // The same Block Impact the defender's hand would take; a Weapon with a Block Break (`blockImpact.breakAt`) gives way when it reaches the bar.
    const impact = startBlockImpact(attacker, defender, impactDirection(defender, c.direction, tuning), c.bladeSpeed, tuning);
    const { breakAt, breakSlide, breakSlideTicks } = weaponByName(tuning, defender.weapon).blockImpact;
    // A Buckler Rim may hold a Block that would break: it holds as any other Block.
    const breaks = (giant !== null || (breakAt > 0 && impact.strength >= breakAt)) && !absorbs(defender, tuning);
    const steadied = breaks && resists(out[c.defender]!, c.defender, seed);
    const broken = breaks && !steadied;
    emit({ type: 'Block', attacker: c.attacker, defender: c.defender, direction: c.direction, point: c.point, bladeSpeed: c.bladeSpeed, heavy, ...(broken ? { broken } : {}) });
    if (steadied) emit({ type: 'KnockdownResisted', fighter: c.defender, point: c.point });
    out[c.attacker] = staggerFighter(planted(out[c.attacker]!, attacker, tuning), c.attacker, 'Blocked', tuning, emit);
    if (broken) {
      // The Block still stopped the blade (no damage, the attacker recoils), but the defender is knocked down, away from the attacker; its hand has no Block Impact left to ring.
      out[c.defender] = giant ? pushDown(out[c.defender]!, dx, dz, giant.blocked, giant.ticks, c.attacker, tuning) : pushDown(out[c.defender]!, dx, dz, breakSlide, breakSlideTicks, c.attacker, tuning);
      return;
    }
    // The blow still lands on the blade: the defender's hand gives and bounces back (Block Impact). Its first Tick moves nothing, so the blade stands.
    const guarded = { ...out[c.defender]!, blockImpact: impact, ...riposteFrom(defender, tick, tuning) };
    // A shield is pushed back further (`shield.heavyBlockSlide`), over the same Ticks.
    const slide = giant?.blocked ?? weapon.heavyBlow.blockSlide * (hasShield(tuning, defender.weapon)?.heavyBlockSlide ?? 1);
    out[c.defender] = heavy ? push(guarded, dx, dz, slide, giant?.ticks ?? weapon.heavyBlow.blockSlideTicks) : guarded;
    return;
  }
  const absorbed = absorbs(defender, tuning);
  const blow = attacker.team === defender.team || absorbed ? 0 : hitDamage(tuning, weapon, c.zone, c.bladeSpeed, c.onHead, c.spin);
  const heavy = blow > 0 && (giant !== null || isHeavyHit(weapon, c.bladeSpeed, c.onHead, c.direction, c.zone));
  const { damage: dealt, heavyDamage } = modsOf(attacker);
  const damage = blow * dealt * (heavy ? heavyDamage : 1) * modsOf(defender).damageTaken;
  const current = out[c.attacker]!;
  const hurt = out[c.defender]!;
  // Cleave (`fighter.cleave`): a Hit that fells an enemy leaves the Attack un-landed and unlodged, so its blade sweeps on through and can
  // hit another Fighter; the felled one, dead from this Tick, is never met again.
  const cleaves = tuning.fighter.cleave === true && damage > 0 && hurt.hp > 0 && hurt.hp - damage <= 0;
  // A Trade: the attacker may already be Staggered by the other hit this Tick; leave that be.
  if (current.action.kind === 'Attack' && !cleaves) out[c.attacker] = { ...planted(current, attacker, tuning), action: { ...current.action, landed: true, ...(effectOn(current, tuning)?.noRecovery ? {} : { lodge: LODGE_TICKS }) } };
  const { attacker: a, defender: d, direction, zone, point, bladeSpeed, onHead: head, blade, travel } = c;
  emit({ type: 'Hit', attacker: a, defender: d, direction, zone, point, bladeSpeed, head, heavy, damage, blade, travel, ...(absorbed && { absorbed }) });
  const hurtNow = wound(hurt, damage, tuning);
  draw(drawn, attacker, c, hurt.hp - hurtNow.hp, tuning);
  rewardKill(out, c.attacker, hurt.hp, hurtNow.hp, tuning, delve);
  if (absorbed || (attacker.team === defender.team && armoured(hurt, tuning))) {
    // Nothing Staggers an invulnerable Fighter. Nor a teammate's blade an armoured one, and it spends none of its Poise.
    out[c.defender] = hurtNow;
    return;
  }
  const poised = soakable(hurtNow, damage) ? spendPoise(hurtNow, c.defender, heavy, c.point, tick, tuning, emit) : { fighter: hurtNow, soaked: false };
  const wounded = poised.fighter;
  if (poised.soaked) {
    out[c.defender] = wounded;
    return;
  }
  // A Heavy Blow, or a wounding Hit in the air, would knock it down: a Buckler Rim may keep it on its feet, Staggered as by any Hit.
  if ((heavy || (wounded.air !== undefined && damage > 0)) && hurt.action.kind !== 'Knockdown' && resists(wounded, c.defender, seed)) {
    emit({ type: 'KnockdownResisted', fighter: c.defender, point: c.point });
    out[c.defender] = staggerFighter(wounded, c.defender, 'Hit', tuning, emit, mirrorDirection(direction));
    return;
  }
  if (heavy) {
    out[c.defender] = pushDown(wounded, dx, dz, giant?.hit ?? weapon.heavyBlow.knockdownSlide, giant?.ticks ?? weapon.heavyBlow.knockdownSlideTicks, c.attacker, tuning);
    return;
  }
  const away = hitInAir(wounded, damage, dx, dz, c.attacker, tuning);
  // A Fighter lying down is wounded but not Staggered: it stays down until its Get-up is done.
  // The blow arrives on the defender's side mirrored from the attacker's (a Left swing lands on its right).
  const pace = attacker.action.kind === 'Attack' ? attacker.action.pace : undefined;
  out[c.defender] = away ?? (hurt.action.kind === 'Knockdown' ? wounded : staggerFighter(wounded, c.defender, 'Hit', tuning, emit, mirrorDirection(direction), pace));
}

/** How far (m) the blade of `f` throws whom it Hits and whom it meets a Block of, and over how many Ticks, if `f` is a giant (`tuning.giant`); null for anyone else. */
function giantBlow(f: FighterState, tuning: TuningData): { readonly hit: number; readonly blocked: number; readonly ticks: number } | null {
  if (!isGiant(f.size)) return null;
  const { hitSlide, blockedSlide, slideTicks } = tuning.giant;
  const tall = f.size!.height;
  return { hit: hitSlide * tall, blocked: blockedSlide * tall, ticks: slideTicks };
}

/** `f`, whose Attack met someone: a lunge's Slide ends against the body or Block it met, rather than pushing it on (a push it took this Tick stays), as a Kick's does. `was` is it before this Tick's blows. */
function planted(f: FighterState, was: FighterState, tuning: TuningData): FighterState {
  if (!f.slide || f.slide !== was.slide || was.action.kind !== 'Attack' || was.action.direction !== 'Thrust' || !weaponByName(tuning, was.weapon).lunge) return f;
  const { slide: _spent, ...rest } = f;
  return rest;
}

/** What a Block that stops a blade on Tick `tick` earns `f`: a Riposte to make, with a Weapon that has one (`WeaponTuning.riposte`). */
function riposteFrom(f: FighterState, tick: number, tuning: TuningData): Pick<FighterState, 'riposte'> {
  const { riposte } = weaponByName(tuning, f.weapon);
  return riposte && f.action.kind === 'Block' ? { riposte: tick + secondsToTicks(riposte.seconds) } : {};
}

/**
 * Whether a Hit that did `damage` to `wounded` meets its Poise (`spendPoise`): one that wounds a Fighter standing on the ground and still
 * alive. A Hit in the air or on a Fighter lying down, and a felling one, land as they always did.
 */
function soakable(wounded: FighterState, damage: number): boolean {
  return damage > 0 && wounded.hp > 0 && !wounded.air && wounded.action.kind !== 'Knockdown';
}

/** `f` without the chain it carries: a Fighter lying down and pushed by a short push knocks nobody else down. */
function dropChain(f: FighterState): FighterState {
  const { knockedBy: _chain, bowled: _bowled, ...rest } = f;
  return rest;
}

/**
 * A Whirlwind's blade meets a Fighter (ADR 0029). Blocked (the Block rule, as for a swing in the Whirlwind's Direction): no damage, the Block
 * Impact at the Weapon's reference speed (a Block Break as usual), else the defender is pushed back `whirlwind.blockSlide`; the spinner is not
 * Staggered. A teammate: no damage, a Stagger (not in Knockdown) and a push aside, off the heading's line, `whirlwind.allySlide`. An enemy: a
 * Hit's damage (times `whirlwind.damageFactor`, the Hit Zone and the `mods` as ever) and a Knockdown pushed `whirlwind.knockdownSlide` away (a Fighter
 * already down is pushed again, its Knockdown not restarted); never a Heavy Blow, and the blade is not lodged. Every outcome adds the defender
 * to the spinner's hit set for that turn.
 */
function resolveWhirlwindContact(before: readonly FighterState[], out: FighterState[], c: BladeContact, tuning: TuningData, emit: Emit, tick: number, delve: boolean, seed: number, drawn: Drawn[]): void {
  const attacker = before[c.attacker]!;
  const defender = before[c.defender]!;
  if (attacker.action.kind !== 'Whirlwind') return;
  const absorbed = absorbs(defender, tuning);
  const { whirlwind } = tuning;
  const weapon = weaponByName(sizedTuning(tuning, attacker.size), attacker.weapon);
  const { dx, dz } = awayFrom(attacker, defender);
  const { attacker: a, defender: d, direction, point, bladeSpeed, blade, travel } = c;
  if (c.blocked) {
    const impact = startBlockImpact(attacker, defender, impactDirection(defender, direction, tuning), bladeSpeed, tuning);
    const { breakAt, breakSlide, breakSlideTicks } = weaponByName(tuning, defender.weapon).blockImpact;
    const breaks = breakAt > 0 && impact.strength >= breakAt && !absorbed;
    const steadied = breaks && resists(out[d]!, d, seed);
    const broken = breaks && !steadied;
    emit({ type: 'Block', attacker: a, defender: d, direction, point, bladeSpeed, heavy: false, ...(broken ? { broken } : {}), whirlwind: true });
    if (steadied) emit({ type: 'KnockdownResisted', fighter: d, point });
    out[d] = broken
      ? pushDown(out[d]!, dx, dz, breakSlide, breakSlideTicks, a, tuning)
      : push({ ...dropChain(out[d]!), blockImpact: impact, ...riposteFrom(defender, tick, tuning) }, dx, dz, whirlwind.blockSlide, whirlwind.blockSlideTicks);
  } else if (c.chambered) {
    return;
  } else if (attacker.team === defender.team) {
    const { zone, onHead: head } = c;
    emit({ type: 'Hit', attacker: a, defender: d, direction, zone, point, bladeSpeed, head, heavy: false, damage: 0, blade, travel, whirlwind: true, ...(absorbed && { absorbed }) });
    // Aside: perpendicular to the heading, on the side the ally stands (exactly on the line: the heading turned +90 degrees of yaw).
    const heading = attacker.action.heading ?? attacker.facing;
    const hx = DMath.sin(heading);
    const hz = DMath.cos(heading);
    const side = hz * (defender.position.x - attacker.position.x) - hx * (defender.position.z - attacker.position.z) < 0 ? -1 : 1;
    const pushed = push(dropChain(out[d]!), side * hz, -side * hx, whirlwind.allySlide, whirlwind.allySlideTicks);
    // An armoured or invulnerable ally is pushed aside but not Staggered (Poise: a teammate's blade never Staggers it).
    out[d] = pushed.action.kind === 'Knockdown' || absorbed || armoured(pushed, tuning) ? pushed : staggerFighter(pushed, d, 'Hit', tuning, emit, mirrorDirection(direction));
  } else {
    const { zone, onHead: head } = c;
    const m = modsOf(attacker);
    const damage = absorbed ? 0 : hitDamage(tuning, weapon, zone, bladeSpeed, head) * whirlwind.damageFactor * specialShare(attacker, tuning) * m.damage * modsOf(defender).damageTaken;
    emit({ type: 'Hit', attacker: a, defender: d, direction, zone, point, bladeSpeed, head, heavy: false, damage, blade, travel, whirlwind: true, ...(absorbed && { absorbed }) });
    const hurt = out[d]!;
    const wounded = wound(hurt, damage, tuning);
    draw(drawn, attacker, c, hurt.hp - wounded.hp, tuning);
    rewardKill(out, a, hurt.hp, wounded.hp, tuning, delve);
    if (absorbed) out[d] = wounded;
    else if (hurt.action.kind !== 'Knockdown' && resists(wounded, d, seed)) {
      emit({ type: 'KnockdownResisted', fighter: d, point });
      out[d] = staggerFighter(wounded, d, 'Hit', tuning, emit, mirrorDirection(direction));
    } else out[d] = pushDown(wounded, dx, dz, whirlwind.knockdownSlide, whirlwind.knockdownSlideTicks, a, tuning);
  }
  // A Trade may have Staggered the spinner already this Tick: then there is no Whirlwind left to note it in.
  const spinner = out[a]!;
  if (spinner.action.kind !== 'Whirlwind') return;
  const turn = c.turn!;
  const old = spinner.action.met?.turn === turn ? spinner.action.met.fighters : [];
  const action: WhirlwindAction = { ...spinner.action, met: { turn, fighters: [...old, d] } };
  out[a] = { ...spinner, action };
}

/**
 * A blade stopped by a Wall: the attacker recoils as from a Block (Stagger, cause Blocked), unless a Trade this
 * Tick has Staggered it already.
 */
function resolveWall(out: FighterState[], c: WallContact, tuning: TuningData, emit: Emit): void {
  const { attacker, direction, point, bladeSpeed } = c;
  emit({ type: 'WallStrike', attacker, direction, point, bladeSpeed });
  if (out[attacker]!.action.kind === 'Attack') out[attacker] = staggerFighter(out[attacker]!, attacker, 'Blocked', tuning, emit);
}

/**
 * A Kick connects (ADR 0007). The outcome is ruled by the defender's movement Intent on this Tick: any
 * movement input is a Knockdown (more damage, a long Slide), none a Shove (little damage, a short Slide,
 * and the defender's Action is untouched, with one exception: a Shove on a Fighter in a Whirlwind's Spin
 * Staggers it, ending the Spin, as a Hit would; on its Wind-up or Recovery it leaves the Action alone). A shield-bearer is knocked down
 * moving or not: the shield's cost, and the Kick its counter (docs/plans/sword-and-shield.md). A teammate is pushed all the same but takes no damage. The
 * push goes along the ground from kicker to defender. An invulnerable defender (`absorbs`) keeps its feet, its HP and its Action, and is pushed as far as it
 * would have been: a Kick is the answer to it, at the edge of the lava. A Stomp (`KickAction.stomp`) on a Fighter lying down deals `kick.stompDamage` and
 * pushes nobody. A Kick lands once: the kicker's Action is marked `landed`, and its step forward ends.
 */
function resolveKick(before: readonly FighterState[], out: FighterState[], c: KickContact, defenderIntent: Intent, tuning: TuningData, emit: Emit, delve: boolean, seed: number): void {
  const attacker = before[c.attacker]!;
  const defender = before[c.defender]!;
  if (attacker.action.kind !== 'Kick' || attacker.action.landed) return;
  // A Trade with a blade may have Staggered the kicker already; the Kick still landed, but there is no Action left to mark.
  const kicker = out[c.attacker]!;
  if (kicker.action.kind === 'Kick') {
    // Its step forward ends against the body it met, rather than pushing it on past the Kick's own Slide (a push it took this Tick stays).
    const { slide, ...planted } = kicker;
    out[c.attacker] = { ...planted, ...(slide && slide !== attacker.slide ? { slide } : {}), action: { ...kicker.action, landed: true } };
  }

  const { x: mx, z: mz } = defenderIntent.move;
  // An enemy in the air is knocked down whatever it does, and so is a shield-bearer standing still; a defender already in Knockdown is only Shoved: nobody is knocked down twice. Nor is a giant ever: no man's foot topples it.
  const knocked = !isGiant(defender.size) && (mx !== 0 || mz !== 0 || (defender.air !== undefined && attacker.team !== defender.team) || (hasShield(tuning, defender.weapon) !== undefined && !defender.lost)) && defender.action.kind !== 'Knockdown';
  const absorbed = absorbs(defender, tuning);
  const { kick } = tuning;
  // A Stomp on one lying down only hurts it: no push, and its Knockdown (and any chain it carries) runs on. On anyone else it is a Kick like any other.
  if (attacker.action.stomp && defender.action.kind === 'Knockdown') {
    const damage = attacker.team === defender.team || absorbed ? 0 : kick.stompDamage * modsOf(attacker).kickDamage * modsOf(defender).damageTaken;
    const hurt = out[c.defender]!;
    const wounded = wound(hurt, damage, tuning);
    out[c.defender] = wounded;
    rewardKill(out, c.attacker, hurt.hp, wounded.hp, tuning, delve);
    emit({ type: 'KickLanded', attacker: c.attacker, defender: c.defender, outcome: 'Stomp', zone: c.zone, point: c.point, damage, ...(absorbed && { absorbed }) });
    return;
  }
  const fells = knocked && !absorbed;
  const damage = attacker.team === defender.team || absorbed ? 0 : (knocked ? kick.knockdownDamage : kick.shoveDamage) * modsOf(attacker).kickDamage * modsOf(defender).damageTaken;
  // Steel Boots' `kickPush` lengthens the Slide over the same Ticks (a faster push); a Chain Knockdown it starts slides as ever.
  const distance = (knocked ? kick.knockdownSlide : kick.shoveSlide) * kickPushOf(attacker);
  const ticks = knocked ? kick.knockdownSlideTicks : kick.shoveSlideTicks;

  const { dx, dz } = awayFrom(attacker, defender);
  const hurt = out[c.defender]!;
  // A Buckler Rim may keep it on its feet: the Knockdown's damage, but no push and its Action untouched (as a Shove's).
  const steadied = fells && resists(wound(hurt, damage, tuning), c.defender, seed);
  const pushed = steadied ? hurt : push(hurt, dx, dz, distance, ticks);
  const wounded = wound(pushed, damage, tuning);
  rewardKill(out, c.attacker, hurt.hp, wounded.hp, tuning, delve);
  emit({ type: 'KickLanded', attacker: c.attacker, defender: c.defender, outcome: steadied ? 'Resisted' : fells ? 'Knockdown' : 'Shove', zone: c.zone, point: c.point, damage, ...(absorbed && { absorbed }) });
  if (steadied) emit({ type: 'KnockdownResisted', fighter: c.defender, point: c.point });
  // A Shove never touches the defender's Action. A Knockdown interrupts it: the defender falls (its Block Impact is dropped, and its pose re-solved lying).
  // A Shove's short push knocks nobody else down: a Fighter lying down and Shoved stops carrying any chain it was in.
  if (!fells || steadied) {
    const { knockedBy: _chain, bowled: _bowled, ...shoved } = wounded;
    // Judged on the state this Tick has made, not the one it began with: a Knockdown that landed earlier this Tick is not turned into a Stagger.
    const spinning = !absorbed && shoved.action.kind === 'Whirlwind' && shoved.action.phase === 'Spin';
    out[c.defender] = spinning ? staggerFighter(shoved, c.defender, 'Hit', tuning, emit) : shoved;
    return;
  }
  out[c.defender] = knockDown({ ...dropChain(wounded), knockedBy: c.attacker }, tuning);
}

/**
 * A Punch connects (ADR 0036): `punch.damage` × the Hit Zone multiplier, by both Fighters' `mods` (the puncher's without what its put-away
 * Weapon gives: `bareMods`), and nothing else. The defender's Action, whatever it is, plays on: no Stagger, Knockdown, push or Hit-stop.
 */
function resolvePunch(before: readonly FighterState[], out: FighterState[], c: PunchContact, tuning: TuningData, emit: Emit, delve: boolean): void {
  const attacker = before[c.attacker]!;
  const defender = before[c.defender]!;
  // A Trade may have Staggered the puncher already; the Punch still landed, but there is no Action left to mark.
  const puncher = out[c.attacker]!;
  if (puncher.action.kind === 'Punch') out[c.attacker] = { ...puncher, action: { ...puncher.action, landed: true } };
  const mods = bareMods(tuning, attacker);
  const absorbed = absorbs(defender, tuning);
  const damage = absorbed ? 0 : tuning.punch.damage * tuning.hitZones[c.zone].multiplier * mods.damage * modsOf(defender).damageTaken;
  const hurt = out[c.defender]!;
  const wounded = wound(hurt, damage, tuning);
  out[c.defender] = wounded;
  rewardKill(out, c.attacker, hurt.hp, wounded.hp, tuning, delve, mods);
  emit({ type: 'PunchLanded', attacker: c.attacker, defender: c.defender, zone: c.zone, point: c.point, damage, ...(absorbed && { absorbed }) });
}

/**
 * A cast's dash (`src/sim/dash.ts`) runs Fighter `d`, an enemy of its wielder `a` in its way, through at `point`, both as this Tick's blows met them (`before`):
 * its damage, by both Fighters' `mods`, and a Stagger (in the air, a Knockdown, as from any Hit). No Block stops it and Poise does not soak it, as a shock; an
 * invulnerable one (`absorbs`) stands as if nothing had been.
 */
export function runThrough(before: readonly FighterState[], out: FighterState[], a: number, d: number, dash: CastDash, speed: number, point: Vec3, tuning: TuningData, emit: Emit, delve: boolean, seed: number): void {
  const attacker = before[a]!;
  const defender = before[d]!;
  const absorbed = absorbs(defender, tuning);
  const damage = absorbed ? 0 : dash.damage * specialShare(attacker, tuning) * modsOf(attacker).damage * modsOf(defender).damageTaken;
  const travel = { x: DMath.sin(attacker.facing), y: 0, z: DMath.cos(attacker.facing) };
  emit({ type: 'Hit', attacker: a, defender: d, direction: 'Thrust', zone: 'torso', point, bladeSpeed: speed, head: true, heavy: false, damage, blade: { hilt: attacker.blade.hilt, tip: attacker.blade.tip }, travel, dash: true, ...(absorbed && { absorbed }) });
  if (absorbed) return;
  const hurt = out[d]!;
  const wounded = wound(hurt, damage, tuning);
  rewardKill(out, a, hurt.hp, wounded.hp, tuning, delve);
  if (hurt.action.kind === 'Knockdown') {
    out[d] = wounded;
    return;
  }
  const away = wounded.air && !resists(wounded, d, seed) ? hitInAir(wounded, damage, travel.x, travel.z, a, tuning) : null;
  out[d] = away ?? staggerFighter(wounded, d, 'Hit', tuning, emit, 'Thrust');
}

/**
 * A cast's shock (`src/sim/shock.ts`) fells Fighter `d`, an enemy of its wielder `a` that it reached, both as this Tick's blows met them (`before`): its
 * damage, by both Fighters' `mods`, and a Knockdown thrown away from the wielder. As for a Whirlwind's blow, Poise does not soak it and a Buckler Rim may
 * keep its feet (it Staggers); no Block helps, a shield's neither. An invulnerable one (`absorbs`) stands as if nothing had been.
 */
export function felledByShock(before: readonly FighterState[], out: FighterState[], a: number, d: number, shock: Pick<CastShock, 'damage' | 'slide' | 'slideTicks'>, tuning: TuningData, emit: Emit, delve: boolean, seed: number, share = specialShare(before[a]!, tuning)): void {
  const attacker = before[a]!;
  const defender = before[d]!;
  const absorbed = absorbs(defender, tuning);
  const damage = absorbed ? 0 : shock.damage * share * modsOf(attacker).damage * modsOf(defender).damageTaken;
  const point = { x: defender.position.x, y: defender.y, z: defender.position.z };
  emit({ type: 'ShockHit', attacker: a, defender: d, point, damage, ...(absorbed && { absorbed }) });
  if (absorbed) return;
  const hurt = out[d]!;
  const wounded = wound(hurt, damage, tuning);
  rewardKill(out, a, hurt.hp, wounded.hp, tuning, delve);
  if (hurt.action.kind !== 'Knockdown' && resists(wounded, d, seed)) {
    emit({ type: 'KnockdownResisted', fighter: d, point });
    out[d] = staggerFighter(wounded, d, 'Hit', tuning, emit);
    return;
  }
  const { dx, dz } = awayFrom(attacker, defender);
  out[d] = pushDown(wounded, dx, dz, shock.slide, shock.slideTicks, a, tuning);
}

/** How much further apart than touching (m) two bodies may stand and still count as meeting for a Chain Knockdown: body collision leaves them just touching. */
const CHAIN_TOUCH = 0.05;

/**
 * Chain Knockdowns, after every other contact this Tick: a Fighter in Knockdown that was being pushed this Tick (its Slide, or its flight)
 * by a Knockdown's blow (`knockedBy`) and meets another body, moving toward it, knocks that Fighter down too, as hard as a Kick's Knockdown:
 * its damage (by the `mods` of the Fighter whose blow started the chain, and none to that Fighter's teammates) and its long Slide (in the
 * air, as much speed added to its flight), away from the body that struck it. The Fighter knocked down carries the chain on in turn, so
 * a chain runs through a crowd like dominoes; it never knocks down the Fighter that started it, nor anyone already down. Bodies meet as
 * body collision sees them (heights overlapping, the circles touching). Carriers are judged against this Tick's Fighters in index order,
 * so the outcome never depends on anything but the state.
 */
export function resolveChainKnockdowns(before: readonly FighterState[], fighters: readonly FighterState[], standard: TuningData, emit: Emit, delve = false, seed = 0): FighterState[] {
  const out = fighters.slice();
  fighters.forEach((carrier, i) => {
    const source = carrier.knockedBy;
    const was = before[i]!;
    if (source === undefined || !inDuel(carrier) || carrier.action.kind !== 'Knockdown') return;
    const push = was.slide ?? was.air;
    if (!push || (push.vx === 0 && push.vz === 0)) return;
    const own = sizedTuning(standard, carrier.size).fighter;
    for (let j = 0; j < out.length; j++) {
      const target = out[j]!;
      if (j === i || j === source || !canBeStruck(target) || target.action.kind === 'Knockdown') continue;
      const other = sizedTuning(standard, target.size).fighter;
      // Bodies at different heights pass over each other, as body collision has it.
      if (Math.abs(carrier.y - target.y) >= (carrier.y < target.y ? own.height : other.height)) continue;
      const dx = target.position.x - carrier.position.x;
      const dz = target.position.z - carrier.position.z;
      if (DMath.hypot(dx, dz) > own.radius + other.radius + CHAIN_TOUCH) continue;
      // Only a body the push drives into: one beside or behind a sliding body is not struck.
      if (dx * push.vx + dz * push.vz <= 0) continue;
      const starter = fighters[source]!;
      const absorbed = absorbs(target, standard);
      const damage = starter.team === target.team || absorbed ? 0 : standard.kick.knockdownDamage * modsOf(starter).kickDamage * modsOf(target).damageTaken;
      const { dx: ax, dz: az } = awayFrom(carrier, target);
      const point = { x: carrier.position.x + dx / 2, y: target.y + other.height / 2, z: carrier.position.z + dz / 2 };
      emit({ type: 'ChainKnockdown', fighter: j, by: i, source, point, damage, ...(carrier.bowled && { thrown: true as const }), ...(absorbed && { absorbed }) });
      if (absorbed) {
        // It stands like a post: the chain stops at it, as at a Buckler Rim that held.
        out[i] = dropChain(out[i]!);
        return;
      }
      const wounded = wound(target, damage, standard);
      rewardKill(out, source, target.hp, wounded.hp, standard, delve);
      if (resists(wounded, j, seed)) {
        // A Buckler Rim kept it on its feet: wounded, not pushed, and the chain stops at it (its carrier knocks nobody else down).
        emit({ type: 'KnockdownResisted', fighter: j, point });
        out[j] = wounded;
        out[i] = dropChain(out[i]!);
        return;
      }
      out[j] = { ...pushDown(wounded, ax, az, standard.kick.knockdownSlide, standard.kick.knockdownSlideTicks, source, standard), ...(carrier.bowled && { bowled: true as const }) };
    }
  });
  return out;
}
