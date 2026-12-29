/**
 * Placeholder impact effects: a burst where a Hit connects, a Block or a Wall
 * stops a blow, or a Chamber turns one, cold sparks and a ring around the body where armour soaks one and steel shards where it breaks (Poise), a ring and a spray thrown the way a Kick drives, and puffs of floor dust when a Fighter jumps, lands, hits the floor or is pushed. Like audio, they live outside the Simulation and only listen to its
 * events (ADR 0001); which burst or puff each event makes is pure, so it is tested headlessly.
 */
import { arenaTheme, pitLook } from './themeLook';
import * as THREE from 'three';
import { bindPoint, soldierBody, type SimEvent, type SimState, type Vec3 } from '../sim';
import { arenaTuning } from '../sim/delver';
import { projectileTuning, weaponByName, type TuningData } from '../tuning';
import { BladeBlood, floorUnder } from './bladeBlood';
import { BodyBlood } from './bodyBlood';
import { BloodEffects, bloodSpurts, spikeSpurts, stumpGush, stumpPulses, stumpSpurts } from './blood';
import type { EffectViews } from './effectView';
import type { DrawnPose } from './fighterView';
import { isBloodless } from './bodyModel';
import { goreEnabled } from './gore';
import type { BodySways } from './bodySway';
import { FireworkEffects } from './fireworks';
import { Strikes } from './strike';

/**
 * A burst at a contact point (a Heavy Blow's Hit bursts bigger). `strength` is 0..1, from the Blade Speed at contact. `Soak` and `Break`
 * are armour's Poise soaking a Hit or breaking under one; a `Soak` also rings out around the body, centred on `ring`.
 */
export interface ImpactBurst {
  /** `Spark`: a Fuma Shuriken striking a Wall or the floor (bouncing off it, or at full strength lodging in it), or a Weapon struck from the hand (Disarmed). `Soak` and `Break`: armour's Poise soaking a Hit, and breaking. `Kick`: a Kick landing. `Grind`: blades scraping in a Bind. `Wave`: a wave (a Crescent Wave) cutting, Blocked or losing a side. `Shatter`: one breaking on a Wall or the ground. */
  readonly kind: 'Hit' | 'Heavy' | 'Block' | 'Chamber' | 'Spark' | 'Soak' | 'Break' | 'Kick' | 'Grind' | 'Ward' | 'Wave' | 'Shatter';
  readonly point: Vec3;
  readonly strength: number;
  /** Where a `Soak`'s or a `Ward`'s ring is centred: the struck Fighter's axis at the contact's height. */
  readonly ring?: Vec3;
  /** The way a `Kick` drives its victim (a unit vector along the floor): its spray flies that way, and its ring opens across it. */
  readonly push?: { readonly x: number; readonly z: number };
  /** A `Hit` or `Heavy` on a Body that never bleeds (`isBloodless`): pale chips instead of red bits. */
  readonly bloodless?: true;
}

/** Whether an event is a Hit by a Throwable that explodes (a `blast`), direct or by the explosion: it sheds sparks, not blood. */
export const explodes = (e: SimEvent, tuning: TuningData): boolean => (e.type === 'DaggerHit' || e.type === 'SoldierHit' || e.type === 'DaggerBlocked') && e.kind !== undefined && projectileTuning(tuning, e.kind).blast !== undefined;

/** Whether an event drew its blow on a Body that never bleeds. */
export type BloodlessHit = (e: SimEvent) => boolean;

/**
 * Which of a Tick's Hits landed on a Body that never bleeds: `fighter` tells for the Fighters, and a Soldier in the Crowd
 * is asked by its Troop's look (`soldierBody`).
 */
export function bloodlessHits(duel: Partial<Pick<SimState, 'arena' | 'crowd'>>, tuning: TuningData, fighter: (i: number) => boolean): BloodlessHit {
  return (e) => {
    if (e.type === 'Hit' || e.type === 'DaggerHit') return fighter(e.defender);
    if (e.type !== 'SoldierHit' || !duel.crowd) return false;
    // A Delver Floor's Troops are its own (the Bosses and elites too).
    const { battle } = duel.arena === undefined ? tuning : arenaTuning(tuning, duel.arena);
    return isBloodless(soldierBody(battle, duel.crowd, e.soldier));
  };
}

/** A Kick's burst by its outcome: a Knockdown at full strength, a Shove a light tap, one resisted (a Buckler Rim) between. */
const KICK_STRENGTH = { Knockdown: 1, Resisted: 0.75, Shove: 0.5, Stomp: 0.8 } as const;
/** A Punch bursts as a light Kick does. */
const PUNCH_STRENGTH = 0.4;
/** A Kick's ring: it opens from this radius (m) to `KICK_RING_TO` × its strength over `KICK_RING_LIFE` seconds, fading. */
const KICK_RING_FROM = 0.1;
const KICK_RING_TO = 0.85;
const KICK_RING_LIFE = 0.28;
const KICK_RING_COLOUR = 0xffe2b0;
/** How fast (m/s, at full strength) a Kick's spray is driven along its push, on top of its spread. */
const KICK_DRIVE = 3.2;
/** Its ring and flash travel along the push at this speed (m/s, at full strength), after the victim. */
const KICK_FOLLOW = 2.4;
/** A Kick bursts this far (m) in front of its victim's axis, on the body. */
const KICK_BODY = 0.22;
/** ...and this far (m) above the foot as it meets the body: the leg is still rising. */
const KICK_RISE = 0.2;
/** A Knockdown Kick drags its dust along its push at this speed (m/s). */
const KICK_DUST = 1.6;
/** ...and a Wall Slam's comes back off the Wall at this one. */
const WALL_DUST = 1.2;

/** The way a Kick by `attacker` drives `defender`: straight away from the kicker, or where it faces if the two stand on one spot. */
export function kickPush(duel: Pick<SimState, 'fighters'>, attacker: number, defender: number): { x: number; z: number } {
  const a = duel.fighters[attacker];
  const d = duel.fighters[defender];
  if (!a || !d) return { x: 0, z: 1 };
  const x = d.position.x - a.position.x;
  const z = d.position.z - a.position.z;
  const len = Math.hypot(x, z);
  return len < 1e-6 ? { x: Math.sin(a.facing), z: Math.cos(a.facing) } : { x: x / len, z: z / len };
}

/** A dagger Hit bursts at full strength at this much damage (a head Hit with repo Tuning Data: 5 x the head multiplier). */
const DAGGER_FULL_DAMAGE = 15;
/** A Blocked dagger sparks lightly. */
const DAGGER_BLOCK_STRENGTH = 0.4;
/** A Chamber carries no Blade Speed: it always bursts at full strength. */
const CHAMBER_STRENGTH = 1;
/** Armour soaking a Hit sparks lighter than breaking it, which bursts at full strength (Poise). */
const POISE_SOAK_STRENGTH = 0.6;
/** A Soak's ring: it grows from this radius (m) to `SOAK_RING_TO` over `SOAK_RING_LIFE` seconds, fading. */
const SOAK_RING_FROM = 0.25;
const SOAK_RING_TO = 0.85;
const SOAK_RING_LIFE = 0.32;
const SOAK_RING_COLOUR = 0x9cc8ff;
/** A Ward's ring (an invulnerable Fighter's absorbed blow): gold, and as much wider and longer. */
const WARD_RING_COLOUR = 0xffc23a;
const WARD_RING_SCALE = 1.7;

/** A Fuma bouncing off a Wall or the floor sparks this strongly; lodging in one, at full strength. */
export const FUMA_BOUNCE_SPARK = 0.75;
/** A Weapon struck from the hand sparks this strongly. */
export const DISARM_SPARK = 0.7;
/** Blades grinding in a Bind spark every so many Ticks. */
const BIND_SPARK_EVERY = 2;

/** The bursts triggered by one Tick's events, in event order (strength: Blade Speed over the attacker's Weapon's reference speed). */
export function impactBursts(duel: Pick<SimState, 'events' | 'fighters'>, tuning: TuningData, bloodless: BloodlessHit = () => false): ImpactBurst[] {
  const bursts: ImpactBurst[] = [];
  // Two blades grinding in a Bind shed sparks where they cross.
  for (const f of duel.fighters) {
    if (f.action.kind !== 'Bind' || f.action.role !== 'Wrench' || f.action.torn || f.hitStop || f.motion.tick % BIND_SPARK_EVERY !== 0) continue;
    const caught = duel.fighters[f.action.with];
    if (caught) bursts.push({ kind: 'Grind', point: bindPoint({ ...f, action: f.action }, caught, tuning), strength: 1 });
  }
  for (const e of duel.events) {
    if ('absorbed' in e && e.absorbed) {
      // An invulnerable Fighter: no blood, no thump, but gold sparks where the blow met its shell and a gold ring round it.
      const f = duel.fighters[e.type === 'ChainKnockdown' ? e.fighter : e.defender];
      bursts.push({ kind: 'Ward', point: e.point, strength: 1, ring: f ? { x: f.position.x, y: e.point.y, z: f.position.z } : e.point });
      continue;
    }
    if (e.type === 'DaggerBounced' || e.type === 'DaggerStuck') {
      // A Fuma's steel showers sparks off stone; a dagger or a Spear just goes in.
      if (e.kind !== undefined && projectileTuning(tuning, e.kind).look === 'fuma') {
        bursts.push({ kind: 'Spark', point: e.point, strength: e.type === 'DaggerStuck' ? 1 : FUMA_BOUNCE_SPARK });
      }
      continue;
    }
    if (e.type === 'Disarmed') {
      // A Weapon struck from the hand: a hot shower off its steel, over the blow's own burst.
      bursts.push({ kind: 'Spark', point: e.point, strength: e.wrenched ? 1 : DISARM_SPARK });
      // Wrenched away in a Bind: the flash of a Chamber over it.
      if (e.wrenched) bursts.push({ kind: 'Chamber', point: e.point, strength: 1 });
      continue;
    }
    if (e.type === 'WaveBroken') {
      bursts.push({ kind: e.ended ? 'Shatter' : 'Wave', point: e.point, strength: e.ended ? 1 : 0.6 });
      continue;
    }
    // Light where a wave cuts, over the blood, or is Blocked.
    if ((e.type === 'DaggerHit' || e.type === 'SoldierHit' || e.type === 'DaggerBlocked') && e.kind !== undefined && projectileTuning(tuning, e.kind).arc) bursts.push({ kind: 'Wave', point: e.point, strength: 0.85 });
    if (e.type === 'DaggerHit' || e.type === 'SoldierHit') {
      // (Caught in an explosion: the fireworks are burst enough.)
      if (explodes(e, tuning)) continue;
      bursts.push({ kind: 'Hit', point: e.point, strength: Math.min(1, Math.max(0.3, e.damage / DAGGER_FULL_DAMAGE)), ...(bloodless(e) ? { bloodless: true } : {}) });
      continue;
    }
    if (e.type === 'DaggerBlocked') {
      bursts.push({ kind: 'Block', point: e.point, strength: DAGGER_BLOCK_STRENGTH });
      continue;
    }
    if (e.type === 'Chamber') {
      bursts.push({ kind: 'Chamber', point: e.point, strength: CHAMBER_STRENGTH });
      continue;
    }
    if (e.type === 'KickLanded') {
      const push = kickPush(duel, e.attacker, e.defender);
      const [kicker, victim] = [duel.fighters[e.attacker], duel.fighters[e.defender]];
      // The leg often meets the body shin first, low and short of it: the burst belongs on the body, as high as the foot ends up.
      // A Stomp's is where the foot came down.
      const point = kicker && victim && e.outcome !== 'Stomp' ? { x: victim.position.x - push.x * KICK_BODY, y: Math.max(e.point.y, kicker.kickLeg.toe.y) + KICK_RISE, z: victim.position.z - push.z * KICK_BODY } : e.point;
      bursts.push({ kind: 'Kick', point, strength: KICK_STRENGTH[e.outcome], push });
      continue;
    }
    if (e.type === 'PunchLanded') {
      bursts.push({ kind: 'Kick', point: e.point, strength: PUNCH_STRENGTH, push: kickPush(duel, e.attacker, e.defender) });
      continue;
    }
    if (e.type === 'Poise') {
      // On top of the Hit's own burst: cold sparks and a ring around the body as armour soaks it, shards of steel as it breaks.
      if (e.broken) {
        bursts.push({ kind: 'Break', point: e.point, strength: 1 });
      } else {
        const f = duel.fighters[e.fighter];
        const ring = f ? { x: f.position.x, y: e.point.y, z: f.position.z } : e.point;
        bursts.push({ kind: 'Soak', point: e.point, strength: POISE_SOAK_STRENGTH, ring });
      }
      continue;
    }
    if (e.type !== 'Hit' && e.type !== 'Block' && e.type !== 'WallStrike') continue;
    const { speed } = weaponByName(tuning, duel.fighters[e.attacker]!.weapon);
    // A blade stopped by a Wall sparks off it like steel on steel.
    const kind = e.type !== 'Hit' ? 'Block' : e.heavy ? 'Heavy' : 'Hit';
    bursts.push({ kind, point: e.point, strength: e.type === 'Block' && e.broken ? 1 : Math.min(1, Math.max(0.3, e.bladeSpeed / speed)), ...(bloodless(e) ? { bloodless: true } : {}) });
  }
  return bursts;
}

/** A puff of floor dust kicked up at a Fighter's feet. `strength` is 0..1: how big and how many. */
export interface DustPuff {
  /** `Swap`: a Battle's Soldier swapping between its impostor and its full model (Promotion, Demotion), raised by the game, not from events. */
  readonly kind: 'Jump' | 'Land' | 'Down' | 'Shove' | 'Scuff' | 'Swap';
  readonly point: Vec3;
  readonly strength: number;
  /** The floor velocity (m/s) the dust is carried along: a running Jump's push-off, opposite the way the Fighter leaps, or a Knockdown Kick's push. */
  readonly kick?: { readonly x: number; readonly z: number };
}

/** A Land from a drop of this height (m) or more kicks up a full puff. */
const DUST_FULL_DROP = 2.5;
/** A Jump kicks its dust back at this share of the Fighter's take-off speed. */
const JUMP_KICK = 0.45;
/** A Slide scuffs the floor every this many Ticks. */
const SCUFF_EVERY = 3;

/** The dust puffs triggered by one Tick: a Jump, a Landing, a Fighter hitting the floor, a Shove or Knockdown, and a Slide's scuffing. */
export function dustPuffs(tick: number, duel: Pick<SimState, 'events' | 'fighters'>): DustPuff[] {
  const puffs: DustPuff[] = [];
  const feet = (i: number): Vec3 | null => {
    const f = duel.fighters[i];
    return f ? { x: f.position.x, y: f.y, z: f.position.z } : null;
  };
  for (const e of duel.events) {
    if (e.type === 'Jump') {
      // By the end of the take-off Tick the Fighter has already left the floor: the dust rises from where it pushed off.
      const f = duel.fighters[e.fighter];
      if (!f) continue;
      const point = { x: f.position.x, y: f.air?.launchY ?? f.y, z: f.position.z };
      const vx = f.air?.vx ?? 0;
      const vz = f.air?.vz ?? 0;
      const run = Math.hypot(vx, vz);
      // As big as a Knockdown's puff.
      puffs.push(run > 0.1 ? { kind: 'Jump', point, strength: 1, kick: { x: -vx * JUMP_KICK, z: -vz * JUMP_KICK } } : { kind: 'Jump', point, strength: 1 });
    } else if (e.type === 'Land') {
      const point = feet(e.fighter);
      if (point) puffs.push({ kind: 'Land', point, strength: Math.min(1, 0.3 + e.height / DUST_FULL_DROP) });
    } else if (e.type === 'KnockdownPhase' && e.phase === 'Down') {
      const point = feet(e.fighter);
      if (point) puffs.push({ kind: 'Down', point, strength: 1 });
    } else if (e.type === 'KickLanded') {
      const point = feet(e.defender);
      if (!point) continue;
      // One that knocks it down throws up a full puff, dragged along with it.
      const push = kickPush(duel, e.attacker, e.defender);
      puffs.push(e.outcome === 'Stomp' ? { kind: 'Down', point: { x: e.point.x, y: point.y, z: e.point.z }, strength: 0.8 } : e.outcome === 'Knockdown' ? { kind: 'Shove', point, strength: 1, kick: { x: push.x * KICK_DUST, z: push.z * KICK_DUST } } : { kind: 'Shove', point, strength: 0.6 });
    } else if (e.type === 'ShockHit') {
      // Struck off the ground itself: a full puff from under it, thrown away from the slam.
      const point = feet(e.defender);
      const push = kickPush(duel, e.attacker, e.defender);
      if (point && !e.absorbed) puffs.push({ kind: 'Shove', point, strength: 1, kick: { x: push.x * KICK_DUST, z: push.z * KICK_DUST } });
    } else if (e.type === 'Slam') {
      if (e.damage > 0 || e.absorbed) puffs.push({ kind: 'Shove', point: e.point, strength: 1 });
    } else if (e.type === 'WallSlam') {
      // Dust knocked off the Wall, blown back out of it.
      puffs.push({ kind: 'Shove', point: e.point, strength: 1, kick: { x: e.normal.x * WALL_DUST, z: e.normal.z * WALL_DUST } });
    } else if (e.type === 'WaveBroken') {
      // Dust blown off what it shattered on.
      if (e.ended) puffs.push({ kind: 'Down', point: e.point, strength: 1 });
    } else if (e.type === 'ChainKnockdown') {
      const point = feet(e.fighter);
      if (point) puffs.push({ kind: 'Shove', point, strength: 0.6 });
    }
  }
  if (tick % SCUFF_EVERY === 0) {
    for (const f of duel.fighters) {
      if (f.slide && !f.air && !f.death && !f.benched) puffs.push({ kind: 'Scuff', point: { x: f.position.x, y: f.y, z: f.position.z }, strength: 0.35 });
    }
  }
  return puffs;
}

interface Look {
  /** Particle colours, picked at random per particle. */
  readonly colours: readonly number[];
  readonly flashColour: number;
  readonly count: number;
  /** Particle speed at full strength, m/s. */
  readonly speed: number;
  /** Particle size: [width, length], metres. Long thin particles read as sparks. */
  readonly size: readonly [number, number];
  readonly life: number;
  readonly gravity: number;
  /** Flash radius at full strength, metres. */
  readonly flashRadius: number;
  readonly flashLife: number;
}

/** A Hit's or Heavy Blow's look with Blood & gore off (`goreEnabled`), or on a Body that never bleeds: its red bits are pale chips instead. */
const CLEAN_COLOURS = [0xf2ead8, 0xd8cbb0, 0xb0a48c];

const LOOKS: Record<ImpactBurst['kind'], Look> = {
  // Chunky red bits that fall.
  Hit: {
    colours: [0xff2a1a, 0xd01010, 0x8a0808],
    flashColour: 0xff7040,
    count: 18,
    speed: 2.6,
    size: [0.05, 0.05],
    life: 0.55,
    gravity: 9,
    flashRadius: 0.26,
    flashLife: 0.15,
  },
  // A Heavy Blow: twice the bits, flung harder, under a bigger, hotter flash.
  Heavy: {
    colours: [0xff4a2a, 0xff2a1a, 0xd01010, 0xffb070],
    flashColour: 0xffd0a0,
    count: 36,
    speed: 3.8,
    size: [0.065, 0.065],
    life: 0.7,
    gravity: 9,
    flashRadius: 0.5,
    flashLife: 0.22,
  },
  // Fast bright streaks off the steel.
  Block: {
    colours: [0xffffff, 0xfff2a0, 0xffd040, 0xffa020],
    flashColour: 0xfff8d0,
    count: 26,
    speed: 5.5,
    size: [0.014, 0.14],
    life: 0.42,
    gravity: 4,
    flashRadius: 0.36,
    flashLife: 0.13,
  },
  // Steel sliding along steel: more and longer streaks than a Block, flung harder, cold blue-white, under a wide flash.
  Chamber: {
    colours: [0xffffff, 0xd8ecff, 0x9cc8ff, 0xfff2a0],
    flashColour: 0xe0f0ff,
    count: 26,
    speed: 6,
    size: [0.014, 0.16],
    life: 0.38,
    gravity: 3,
    flashRadius: 0.4,
    flashLife: 0.14,
  },
  // Armour soaking a Hit (Poise): cold steel-blue sparks, matching the body's soak flash (the ring is drawn on top, `ring`).
  Soak: {
    colours: [0xffffff, 0xd8ecff, 0x9cc8ff, 0x6aa8ff],
    flashColour: 0xc8e0ff,
    count: 22,
    speed: 4.5,
    size: [0.014, 0.12],
    life: 0.4,
    gravity: 4,
    flashRadius: 0.36,
    flashLife: 0.13,
  },
  // Armour breaking (Poise): chunky grey plates of steel that fall hard, among bright sparks, under a wide white flash.
  Break: {
    colours: [0x9aa4b0, 0x6e7884, 0xc8d0da, 0xffffff],
    flashColour: 0xf0f6ff,
    count: 30,
    speed: 3.6,
    size: [0.07, 0.05],
    life: 0.8,
    gravity: 12,
    flashRadius: 0.55,
    flashLife: 0.18,
  },
  // A Kick landing: no steel and no blood, a thump of pale dust and warm streaks driven through the victim (its ring is drawn on top, `push`).
  Kick: {
    colours: [0xffffff, 0xffe2b0, 0xf0c070, 0xcdbb9c],
    flashColour: 0xfff0d0,
    count: 26,
    speed: 2.6,
    size: [0.024, 0.11],
    life: 0.42,
    gravity: 5,
    flashRadius: 0.42,
    flashLife: 0.15,
  },
  // A blow an invulnerable Fighter absorbs: a shower of gold off its shell (the ring is drawn on top, `ring`).
  Ward: {
    colours: [0xffffff, 0xfff0b0, 0xffd050, 0xffa818],
    flashColour: 0xffdc80,
    count: 34,
    speed: 4.6,
    size: [0.018, 0.13],
    life: 0.5,
    gravity: 2,
    flashRadius: 0.42,
    flashLife: 0.16,
  },
  // Light bursting off a wave: long rose and white streaks that hardly fall, under a wide flash.
  Wave: {
    colours: [0xffffff, 0xffd8f2, 0xff8fdc, 0xff4fc8],
    flashColour: 0xffb8ea,
    count: 40,
    speed: 6.5,
    size: [0.016, 0.17],
    life: 0.5,
    gravity: 1.5,
    flashRadius: 0.55,
    flashLife: 0.18,
  },
  // A whole wave shattering on stone: a storm of shards of light flung wide, falling, under a flash as wide as a body is tall.
  Shatter: {
    colours: [0xffffff, 0xffd8f2, 0xff8fdc, 0xff4fc8, 0xc03cff],
    flashColour: 0xffd0f2,
    count: 90,
    speed: 9.5,
    size: [0.028, 0.24],
    life: 0.85,
    gravity: 7,
    flashRadius: 1.15,
    flashLife: 0.24,
  },
  // Steel scraping on steel in a Bind: a few fine sparks a time and hardly a flash, so the blades still show.
  Grind: {
    colours: [0xffffff, 0xfff2a0, 0xffc040],
    flashColour: 0xfff0c0,
    count: 9,
    speed: 3.6,
    size: [0.01, 0.09],
    life: 0.22,
    gravity: 9,
    flashRadius: 0.07,
    flashLife: 0.06,
  },
  // A Fuma striking stone: a big, hot shower of long streaks, flung hard and arcing down, under a wide flash.
  Spark: {
    colours: [0xffffff, 0xfff2a0, 0xffd040, 0xffa020, 0xff7010],
    flashColour: 0xfff0c0,
    count: 56,
    speed: 8,
    size: [0.02, 0.2],
    life: 0.65,
    gravity: 7,
    flashRadius: 0.6,
    flashLife: 0.16,
  },
};

/** Dust is soft grey-tan puffs: they drift out along the floor, swell and fade. */
const DUST_COLOURS = [0xcdbb9c, 0xb8aa92, 0xa89f90];

const DUST_LOOKS: Record<DustPuff['kind'], { count: number; speed: number; radius: number; life: number }> = {
  Jump: { count: 12, speed: 1.9, radius: 0.26, life: 0.8 },
  Land: { count: 9, speed: 1.6, radius: 0.22, life: 0.65 },
  Down: { count: 12, speed: 1.9, radius: 0.26, life: 0.8 },
  Shove: { count: 7, speed: 1.4, radius: 0.2, life: 0.6 },
  Scuff: { count: 2, speed: 0.6, radius: 0.13, life: 0.45 },
  Swap: { count: 10, speed: 1.1, radius: 0.32, life: 0.75 },
};

interface Particle {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  readonly velocity: THREE.Vector3;
  born: number;
  life: number;
  gravity: number;
  /** A flash grows instead of flying; null for a particle. */
  flashRadius: number | null;
  /** A dust puff swells to this radius and slows as it drifts; null otherwise. */
  puffRadius: number | null;
  /** A ring grows in its own plane from the first radius to the second; null otherwise. */
  ringRadius: readonly [number, number] | null;
}

const FORWARD = new THREE.Vector3(0, 0, 1);
const UP = new THREE.Vector3(0, 1, 0);

/**
 * Draws impact bursts in a scene. Any loop that drives a Simulation calls
 * `onTick(tick, duel)` (the Duel state that Tick produced) after each step and `update(seconds)` before each
 * draw, with the time that passed (scaled by slow-motion, 0 while paused). As with SimAudio, each Tick bursts at most once (so rollback
 * re-simulation does not repeat a burst); call `seek(tick)` when the loop jumps.
 */
export class ImpactEffects {
  private readonly root = new THREE.Group();
  private readonly live: Particle[] = [];
  private readonly box = new THREE.BoxGeometry(1, 1, 1);
  private readonly sphere = new THREE.SphereGeometry(1, 8, 6);
  /** A thin flat ring of radius 1, lying on the floor's plane. */
  private readonly ringShape = new THREE.RingGeometry(0.9, 1, 40).rotateX(-Math.PI / 2);
  private readonly blood: BloodEffects;
  /** The blood on each Fighter's Weapon (the Renderer draws it on the Weapon). */
  readonly blades: BladeBlood;
  /** The blood on each Fighter's body (the Renderer draws it on the body). */
  readonly bodies: BodyBlood;
  /** Each Fighter's latest blow, for its body's flash and shudder (the Renderer draws them on the body). */
  readonly strikes = new Strikes();
  /** What draws the running effects, told of each Tick's heals as the strikes are (none: they are not drawn). */
  effects: EffectViews | null = null;
  /** The Fireworks Cannon's fuses, trails and shells. */
  readonly fireworks: FireworkEffects;
  /** The bodies' sway, told of each Tick's blows as the strikes are (none: no blow jolts it). */
  sways: BodySways | null = null;
  /** Whether Fighter `i`'s Body never bleeds (`isBloodless`): a Hit on it sheds and leaves no blood, and its stumps are dry. */
  bloodless: (i: number) => boolean = () => false;
  private lastTick = -Infinity;
  /** Each body in pieces' time since its Death as last drawn (`DrawnPose.since`), so its stumps gush for the time gone by since. */
  private readonly bled: (number | undefined)[] = [];
  /** The loop jumped since the last `drip`: a body first seen in pieces now was already fallen, and drips from now on. */
  private sought = true;
  /** Effect time, seconds. */
  private clock = 0;
  /** Blood & gore as last looked at (`washed`). */
  private gore = true;

  constructor(
    scene: THREE.Scene,
    private readonly tuning: TuningData,
  ) {
    scene.add(this.root);
    this.fireworks = new FireworkEffects(scene);
    this.blood = new BloodEffects(scene, tuning);
    this.blades = new BladeBlood(tuning);
    this.bodies = new BodyBlood(tuning);
  }

  /** `tuning`: the Tuning Data the Duel is played with, if not the one this was made with (the Editor's live edits), so the stumps bleed where they are drawn. */
  onTick(tick: number, duel: Pick<SimState, 'events' | 'fighters' | 'tick'> & Partial<Pick<SimState, 'arena' | 'crowd'>>, tuning: TuningData = this.tuning): void {
    if (tick <= this.lastTick) return;
    this.lastTick = tick;
    this.blood.setArena(duel.arena);
    this.blood.setTick(tick);
    const dry = bloodlessHits(duel, tuning, this.bloodless);
    if (this.washed()) {
      // Blood only comes of the Hits on Bodies that bleed.
      const bleeding = { ...duel, events: duel.events.filter((e) => !dry(e) && !explodes(e, tuning)) };
      for (const s of bloodSpurts(bleeding)) this.blood.spurt(s);
      if (duel.arena !== undefined && duel.events.some((e) => e.type === 'Death' && e.cause === 'Lava' && !this.bloodless(e.fighter)) && pitLook(arenaTheme(tuning, duel.arena)) === 'spikes') for (const s of spikeSpurts(duel)) this.blood.spurt(s);
      for (const s of stumpSpurts({ tick: duel.tick, fighters: duel.fighters.filter((_, i) => !this.bloodless(i)) }, tuning)) this.blood.spurt(s, false);
      this.blades.onTick(tick, bleeding);
      this.bodies.onTick(tick, bleeding, tuning);
    }
    for (const b of impactBursts(duel, this.tuning, dry)) this.burst(b);
    this.strikes.onTick(duel.tick, duel.events, tuning.fighter.hitStop, (attacker, defender) => kickPush(duel, attacker, defender));
    this.sways?.onTick(duel.events, (from, to) => kickPush(duel, from, to));
    this.effects?.onTick(duel);
    for (const e of duel.events) if (e.type === 'Blast') this.fireworks.blast(e.point);
    for (const d of dustPuffs(tick, duel)) this.puff(d);
  }

  /** The loop jumped to `tick`: clear what is flying (and, if it went back in time, the bloodstains laid after it); Ticks after it will burst. `wash`: every bloodstain goes too (a new Match). */
  seek(tick: number, wash = false): void {
    if (wash) this.blood.clear();
    this.blood.seek(tick);
    this.blades.seek(tick);
    this.bodies.seek(tick);
    this.strikes.seek();
    this.sways?.reset();
    this.effects?.seek();
    this.fireworks.clear();
    this.lastTick = tick;
    this.bled.length = 0;
    this.sought = true;
    for (const p of this.live.splice(0)) this.remove(p);
  }

  /** Called when a Hit's blood spray first strikes the floor or a Wall: where, and how strong (0..1). */
  set onSplatter(play: ((point: Vec3, strength: number) => void) | null) {
    this.blood.onSplatter = play;
  }

  /**
   * Bloody Weapons, as drawn this frame (`poses`, by Fighter), drip now and then over `seconds`; the stumps of a body in
   * pieces (Dismemberment) gush in pulses as it falls, for the Duel time gone by since it was last drawn (`stumpPulses`).
   */
  drip(poses: readonly (DrawnPose | undefined)[], seconds: number): void {
    if (!this.washed()) {
      this.bled.length = 0;
      return;
    }
    this.blades.drip(poses, seconds, (point, floorY) => this.blood.drip(point, floorY));
    poses.forEach((pose, i) => {
      const since = pose?.pieces ? pose.since : undefined;
      // First seen in pieces: from its Death, unless the loop just jumped there (then it gushes from now on).
      const before = this.bled[i] ?? (this.sought ? since : 0);
      this.bled[i] = since;
      if (since === undefined || before === undefined || this.bloodless(i)) return;
      const pulses = stumpPulses(before, since);
      if (pulses.length === 0) return;
      const floor = floorUnder(pose!);
      for (const t of pulses) for (const s of stumpGush(pose!, pose!.pieces!.stumps, t, floor)) this.blood.spurt(s, false);
    });
    this.sought = false;
  }

  /**
   * Whether blood is drawn (Blood & gore, `goreEnabled`). Turning it off washes away every stain and bloody Weapon and
   * body at once; blood shed while it is off is never drawn, even once it is back on.
   */
  private washed(): boolean {
    const on = goreEnabled();
    if (!on && this.gore) {
      this.blood.clear();
      this.blades.clear();
      this.bodies.clear();
    }
    this.gore = on;
    return on;
  }

  /** Advance the particles by `seconds`. */
  update(seconds: number): void {
    this.blood.update(seconds);
    this.fireworks.update(seconds);
    const dt = Math.min(0.1, Math.max(0, seconds));
    this.clock += dt;
    for (let i = this.live.length - 1; i >= 0; i--) {
      const p = this.live[i]!;
      const t = (this.clock - p.born) / p.life;
      if (t >= 1) {
        this.remove(p);
        this.live.splice(i, 1);
        continue;
      }
      if (p.flashRadius !== null) {
        p.mesh.position.addScaledVector(p.velocity, dt);
        p.mesh.scale.setScalar(p.flashRadius * (0.4 + 0.6 * t));
        p.mesh.material.opacity = 1 - t;
        continue;
      }
      if (p.ringRadius !== null) {
        const [from, to] = p.ringRadius;
        p.mesh.position.addScaledVector(p.velocity, dt);
        const ease = 1 - (1 - t) * (1 - t);
        p.mesh.scale.setScalar(from + (to - from) * ease);
        p.mesh.material.opacity = 0.9 * (1 - t);
        continue;
      }
      if (p.puffRadius !== null) {
        p.velocity.multiplyScalar(Math.max(0, 1 - 3 * dt));
        p.mesh.position.addScaledVector(p.velocity, dt);
        p.mesh.scale.setScalar(p.puffRadius * (0.35 + 0.65 * Math.sqrt(t)));
        p.mesh.material.opacity = 0.55 * (1 - t) * (1 - t);
        continue;
      }
      p.velocity.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.velocity, dt);
      if (p.velocity.lengthSq() > 1e-6) p.mesh.quaternion.setFromUnitVectors(FORWARD, p.velocity.clone().normalize());
      p.mesh.material.opacity = 1 - t * t;
    }
  }

  private burst({ kind, point, strength, ring, push, bloodless }: ImpactBurst): void {
    const look = LOOKS[kind];
    const at = new THREE.Vector3(point.x, point.y, point.z);
    const by = kind === 'Ward' ? WARD_RING_SCALE : 1;
    if (ring) this.ring(new THREE.Vector3(ring.x, ring.y, ring.z), kind === 'Ward' ? WARD_RING_COLOUR : SOAK_RING_COLOUR, SOAK_RING_LIFE * by, SOAK_RING_FROM * by, SOAK_RING_TO * by);
    const drive = push && new THREE.Vector3(push.x, 0, push.z);
    // Upright across the push, so it opens round the victim as seen from behind the kicker.
    if (drive) {
      const r = this.ring(at, KICK_RING_COLOUR, KICK_RING_LIFE, KICK_RING_FROM, KICK_RING_TO * strength);
      r.mesh.quaternion.setFromUnitVectors(UP, drive);
      r.velocity.copy(drive).multiplyScalar(KICK_FOLLOW * strength);
    }
    const flash = this.spawn(this.sphere, look.flashColour, at, look.flashLife, 0);
    flash.flashRadius = look.flashRadius * (0.6 + 0.4 * strength);
    if (drive) flash.velocity.copy(drive).multiplyScalar(KICK_FOLLOW * strength);
    const count = Math.round(look.count * (0.5 + 0.5 * strength));
    const colours = (kind === 'Hit' || kind === 'Heavy') && (bloodless || !goreEnabled()) ? CLEAN_COLOURS : look.colours;
    for (let k = 0; k < count; k++) {
      const colour = colours[Math.floor(Math.random() * colours.length)]!;
      const p = this.spawn(this.box, colour, at, look.life * (0.6 + 0.4 * Math.random()), look.gravity);
      p.velocity.randomDirection().multiplyScalar(look.speed * strength * (0.4 + 0.6 * Math.random()));
      if (drive) p.velocity.addScaledVector(drive, KICK_DRIVE * strength * (0.4 + 0.6 * Math.random()));
      p.mesh.scale.set(look.size[0], look.size[0], look.size[1]);
    }
  }

  /** A glowing ring opening from radius `from` to `to` (m) over `life` seconds, flat and still unless what it returns is turned or sent off. */
  private ring(at: THREE.Vector3, colour: number, life: number, from: number, to: number): Particle {
    const r = this.spawn(this.ringShape, colour, at, life, 0);
    r.mesh.material.side = THREE.DoubleSide;
    r.mesh.material.blending = THREE.AdditiveBlending;
    r.ringRadius = [from, to];
    r.mesh.scale.setScalar(from);
    return r;
  }

  /** Burst now (one no Tick's events report, e.g. a spent Fuma lodging where it fell, render-only). */
  spark(burst: ImpactBurst): void {
    this.burst(burst);
  }

  /** Raise a dust puff now (one no Tick's events report, e.g. a Battle's swap). */
  dust(puff: DustPuff): void {
    this.puff(puff);
  }

  private puff({ kind, point, strength, kick }: DustPuff): void {
    const look = DUST_LOOKS[kind];
    const count = Math.max(1, Math.round(look.count * (0.5 + 0.5 * strength)));
    for (let k = 0; k < count; k++) {
      const colour = DUST_COLOURS[Math.floor(Math.random() * DUST_COLOURS.length)]!;
      const angle = Math.random() * Math.PI * 2;
      const at = new THREE.Vector3(point.x + Math.cos(angle) * 0.15, point.y + 0.04, point.z + Math.sin(angle) * 0.15);
      const p = this.spawn(this.sphere, colour, at, look.life * (0.7 + 0.3 * Math.random()), 0);
      const speed = look.speed * strength * (0.4 + 0.6 * Math.random());
      p.velocity.set(Math.cos(angle) * speed + (kick?.x ?? 0), 0.25 + 0.35 * Math.random(), Math.sin(angle) * speed + (kick?.z ?? 0));
      p.puffRadius = look.radius * (0.6 + 0.4 * strength) * (0.7 + 0.5 * Math.random());
      p.mesh.scale.setScalar(p.puffRadius * 0.35);
    }
  }

  private spawn(geometry: THREE.BufferGeometry, colour: number, at: THREE.Vector3, life: number, gravity: number): Particle {
    const material = new THREE.MeshBasicMaterial({ color: colour, transparent: true, depthWrite: false });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(at);
    this.root.add(mesh);
    const p: Particle = { mesh, velocity: new THREE.Vector3(), born: this.clock, life, gravity, flashRadius: null, puffRadius: null, ringRadius: null };
    this.live.push(p);
    return p;
  }

  private remove(p: Particle): void {
    this.root.remove(p.mesh);
    p.mesh.material.dispose();
  }
}
