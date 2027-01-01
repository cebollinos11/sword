import type { HitZone } from '../tuning';
import type { Direction } from './intent';
import type { AttackPhase, DeathCause, Hand, HoldPhase, KnockdownPhase, StaggerCause, Vec2, WhirlwindPhase, WaveState } from './state';
import type { Vec3 } from './vec';

/**
 * Present (true) on a blow an invulnerable Fighter took (`absorbs`): it did nothing to it (a Kick or a Whirlwind's touch may still have pushed it), and its
 * `damage` is 0. A teammate's harmless touch has 0 damage as well, without this.
 */
export type Absorbed = true;

/** A Fighter's Attack entered a phase (Wind-up on press, Release = the swing sound, Recovery). */
export interface AttackPhaseEvent {
  readonly type: 'AttackPhase';
  readonly fighter: number;
  readonly direction: Direction;
  readonly phase: AttackPhase;
}

/** A Fighter's Kick entered a phase (Wind-up on press, Release = the leg snapping out, Recovery). */
export interface KickPhaseEvent {
  readonly type: 'KickPhase';
  readonly fighter: number;
  readonly phase: AttackPhase;
}

/** A Fighter's Punch entered a phase (Wind-up on press, Release = the fist thrown, Recovery). */
export interface PunchPhaseEvent {
  readonly type: 'PunchPhase';
  readonly fighter: number;
  readonly hand: Hand;
  readonly phase: AttackPhase;
}

/** A Fighter's Whirlwind entered a phase (Wind-up on press, Spin, Recovery), or was let go before it armed (`Cancelled`). */
export interface WhirlwindPhaseEvent {
  readonly type: 'WhirlwindPhase';
  readonly fighter: number;
  readonly phase: WhirlwindPhase | 'Cancelled';
}

/** A Fighter's cast (a Special of kind `cast`, by name) entered a phase: the Wind-up on the press, the Release, and the Recovery at its moment (`src/sim/actions/cast.ts`). */
export interface CastPhaseEvent {
  readonly type: 'CastPhase';
  readonly fighter: number;
  readonly name: string;
  readonly phase: AttackPhase;
}

/** A cast shook the ground at `from`, its wielder's feet (`src/sim/shock.ts`), or where its foot came down (`src/sim/groundStomp.ts`; a giant's Kick too, by the Stomp's name): once, whoever it fells. Each it reached has a `ShockHit` after it. */
export interface ShockwaveEvent {
  readonly type: 'Shockwave';
  readonly fighter: number;
  readonly name: string;
  readonly from: Vec3;
  /** How wide (m) it runs: a Stomp's, which grows with its wielder. Absent: as its cast's `shock` says. */
  readonly radius?: number;
}

/** A cast's shock reached an enemy standing on the ground: its damage and a Knockdown (or a Stagger, for one that kept its feet: `KnockdownResistedEvent`). */
export interface ShockHitEvent {
  readonly type: 'ShockHit';
  readonly attacker: number;
  readonly defender: number;
  /** World-space point: the ground under the defender. */
  readonly point: Vec3;
  readonly damage: number;
  readonly absorbed?: Absorbed;
}

/** A Holder's hold (a Special of kind `hold`, by name) entered a phase: the Wind-up on the press, a Recovery as it missed or let go of whom it threw. */
export interface HoldPhaseEvent {
  readonly type: 'HoldPhase';
  readonly fighter: number;
  readonly name: string;
  readonly phase: HoldPhase;
}

/** A hold caught Fighter `caught` (`src/sim/hold.ts`): from here on `fighter` holds it. */
export interface GrabEvent {
  readonly type: 'Grab';
  readonly fighter: number;
  readonly caught: number;
  readonly name: string;
  /** World-space point it is caught at. */
  readonly point: Vec3;
}

/** Fighter `fighter` ducked a Special of Fighter `by`'s: it went over it crouched, and would have met it standing (`src/sim/duck.ts`). Of a Whirlwind, once a turn. */
export interface DuckedEvent {
  readonly type: 'Ducked';
  readonly fighter: number;
  readonly by: number;
  /** World-space point: just over its back. */
  readonly point: Vec3;
}

/** A Holder let go of `released`: it threw it, or (`dropped`) its hold was broken and the other is free, unhurt. */
export interface HoldEndEvent {
  readonly type: 'HoldEnd';
  readonly fighter: number;
  readonly released: number;
  readonly dropped: boolean;
}

/** A thrown Fighter landed, or fell out of the Arena: what the throw and the fall together did to it (its `Land` says no damage). It is a blow of `attacker`'s, who threw it. */
export interface SlamEvent {
  readonly type: 'Slam';
  readonly attacker: number;
  readonly defender: number;
  /** World-space point: the ground it landed on. */
  readonly point: Vec3;
  readonly damage: number;
  readonly absorbed?: Absorbed;
}

/** A knocked-down Fighter was driven into a Wall (`src/sim/wallSlam.ts`): a blow of `attacker`'s, who started the push (`damage` 0: a teammate). */
export interface WallSlamEvent {
  readonly type: 'WallSlam';
  readonly attacker: number;
  readonly defender: number;
  /** World-space point: where its body met the Wall. */
  readonly point: Vec3;
  /** Out of the Wall, along the ground (unit). */
  readonly normal: Vec2;
  readonly damage: number;
  /** It was thrown by a hold, or bowled over by one that was (`FighterState.bowled`). */
  readonly thrown?: true;
  readonly absorbed?: Absorbed;
}

/** A Fighter's Whirlwind Wind-up has been held long enough: letting go now Spins. Raised once, on the Tick it arms. */
export interface WhirlwindArmedEvent {
  readonly type: 'WhirlwindArmed';
  readonly fighter: number;
}

/** A Fighter's Knockdown moved on to a later phase: Down (the body hits the floor), Roll (a Recovery Roll) or Rising (the Get-up). It begins Falling with a KickLanded. */
export interface KnockdownPhaseEvent {
  readonly type: 'KnockdownPhase';
  readonly fighter: number;
  readonly phase: Exclude<KnockdownPhase, 'Falling'>;
}

/** A Fighter fell (its Death): its HP reached zero, from a Hit or a Fall, or it came to stand in Lava, Water or an Abyss (a Fall). */
export interface DeathEvent {
  readonly type: 'Death';
  readonly fighter: number;
  readonly cause: DeathCause;
}

/** A Blade Sweep connected with a Hit Zone and dealt damage (none to a teammate). */
export interface HitEvent {
  readonly type: 'Hit';
  readonly attacker: number;
  readonly defender: number;
  readonly direction: Direction;
  readonly zone: HitZone;
  /** World-space contact point. */
  readonly point: Vec3;
  /** Blade Speed at the contact point, m/s (world space, so footwork counts). */
  readonly bladeSpeed: number;
  /** Whether the Weapon's Head landed (full damage); false for a Hit from the shaft behind it (× `shaftDamage`). */
  readonly head: boolean;
  /** A Heavy Blow on an enemy (the Weapon's `heavyBlow`): it knocks the defender down and pushes it away. */
  readonly heavy: boolean;
  readonly damage: number;
  /** The blade (main hand to tip) at the moment of contact: last Tick's blade moved to this Tick's as far as the contact's moment in the Tick. Set on every Hit the Simulation emits. */
  readonly blade?: { readonly hilt: Vec3; readonly tip: Vec3 };
  /** Unit direction the contact point of the blade was moving. Set on every Hit the Simulation emits. */
  readonly travel?: Vec3;
  /** Present (true) only for a Whirlwind's blow: half damage (none to a teammate), a Knockdown, never a Heavy Blow. */
  readonly whirlwind?: true;
  /** Present (true) only for a cast's dash running its victim through (`src/sim/dash.ts`): its own damage, a Stagger, and it goes on past. */
  readonly dash?: true;
  readonly absorbed?: Absorbed;
}

/**
 * A Kick's leg sweep connected: a Knockdown (the victim moved, or bears a shield)
 * a Stomp (a Kick brought down on one already down) or a Shove (it gave no movement input, or was already down). Teammates take no damage.
 */
export interface KickLandedEvent {
  readonly type: 'KickLanded';
  readonly attacker: number;
  readonly defender: number;
  /** `Resisted`: it would have been a Knockdown, but the defender kept its feet (`KnockdownResistedEvent`): the Knockdown's damage, no push. */
  readonly outcome: 'Shove' | 'Knockdown' | 'Resisted' | 'Stomp';
  readonly zone: HitZone;
  /** World-space contact point. */
  readonly point: Vec3;
  readonly damage: number;
  readonly absorbed?: Absorbed;
}

/** A Punch's fist connected with an enemy: damage only, its Action untouched. */
export interface PunchLandedEvent {
  readonly type: 'PunchLanded';
  readonly attacker: number;
  readonly defender: number;
  readonly zone: HitZone;
  /** World-space contact point. */
  readonly point: Vec3;
  readonly damage: number;
  readonly absorbed?: Absorbed;
}

/**
 * A Chain Knockdown: Fighter `by`, knocked down and still pushed (its Slide, or its flight), ran into Fighter `fighter` and knocked it
 * down too, as hard as a Kick's Knockdown. `source` is the Fighter whose blow started the chain (it is never knocked down by its own chain);
 * the damage is a Kick's Knockdown's, by `source`'s mods, and none to `source`'s teammates.
 */
export interface ChainKnockdownEvent {
  readonly type: 'ChainKnockdown';
  readonly fighter: number;
  readonly by: number;
  readonly source: number;
  /** World-space point where the two bodies met (between them, at the height of the struck Fighter's waist). */
  readonly point: Vec3;
  readonly damage: number;
  /** The pushed body (`by`) was thrown by a hold, or bowled over by one that was (`FighterState.bowled`). */
  readonly thrown?: true;
  /** The pushed body ran into an invulnerable Fighter: that one stands, and the chain stops at it. */
  readonly absorbed?: Absorbed;
}

/**
 * A blow that would have knocked Fighter `fighter` down did not: it kept its feet, by the chance its `knockdownTaken` Mod gave it (Buckler Rim's). It
 * follows the blow's own event (a Hit, a Block, a Kick, a Chain Knockdown or a Throwable's Hit) on the same Tick. The blow's damage is still dealt;
 * there is no Knockdown and no push. A blade or Throwable Hit Staggers it as any Hit; a Block Break's Block holds; a Kick, a Chain Knockdown and a
 * Block Break leave its Action alone (a Chain stops at it: its carrier knocks nobody else down).
 */
export interface KnockdownResistedEvent {
  readonly type: 'KnockdownResisted';
  readonly fighter: number;
  /** World-space point of the blow. */
  readonly point: Vec3;
}

/** A Throw entered Release: the Throwable left the thrower's hand and its count dropped by one. */
export interface DaggerThrownEvent {
  readonly type: 'DaggerThrown';
  readonly thrower: number;
  /** The Throwable's kind (Tuning Data `throwables`); absent for a Throwing Knife. */
  readonly kind?: string;
  /** Present for a cast's shots: how many left the hand at once. They are `projectiles`, so no count dropped. */
  readonly shots?: number;
  /** Present when it threw its thrower back as it left (`ThrowableTuning.kickback`: the Fireworks Cannon's). */
  readonly kickback?: true;
}

/** A Fighter began to charge a wave's swing, has held it long enough to send one (`Armed`), or let go too soon (`src/sim/wave.ts`). */
export interface WaveChargeEvent {
  readonly type: 'WaveCharge';
  readonly fighter: number;
  readonly phase: 'Charging' | 'Armed' | 'Cancelled';
}

/** A charged swing let its wave go (`src/sim/wave.ts`): its Special, spent. */
export interface WaveSentEvent {
  readonly type: 'WaveSent';
  readonly fighter: number;
  /** The Special, by name, and what it sent (Tuning Data `projectiles`). */
  readonly name: string;
  readonly kind: string;
  readonly swing: 'Left' | 'Right';
  /** Sent by a crouched swing, from low down: to be jumped, not Ducked. */
  readonly low: boolean;
}

/** A Wall, a shut Door or the ground stopped a wave flying along `direction` at `point` (`ended`), or cut a side of it off there while the rest flies on. (One that ran out of Ticks just fades.) */
export interface WaveBrokenEvent {
  readonly type: 'WaveBroken';
  readonly kind: string;
  readonly point: Vec3;
  readonly direction: Vec3;
  readonly ended: boolean;
  /** How many Ticks it had flown, and the wave it was. */
  readonly ticks: number;
  readonly wave: WaveState;
}

/** A thrown hook caught Fighter `caught` (`src/sim/hook.ts`), beside its `DaggerHit`: from here on `fighter` drags it in. */
export interface HookedEvent {
  readonly type: 'Hooked';
  readonly fighter: number;
  readonly caught: number;
  readonly point: Vec3;
}

/** A hook's drag is over: Fighter `released` lies at `fighter`'s feet, or (`dropped`) a blow on `fighter`, or a Wall in the way, left it where it was. */
export interface HookEndEvent {
  readonly type: 'HookEnd';
  readonly fighter: number;
  readonly released: number;
  readonly dropped: boolean;
}

/** A thrown Throwable stuck in a Wall or Walk Surface at `point` (one that ran out of Ticks just drops out). */
export interface DaggerStuckEvent {
  readonly type: 'DaggerStuck';
  /** The Throwable's kind (Tuning Data `throwables`); absent for a Throwing Knife. */
  readonly kind?: string;
  readonly point: Vec3;
  /** The unit direction it was flying in (for drawing it stuck). */
  readonly direction: Vec3;
}

/**
 * A Throwable with a `blast` (the Fireworks Cannon's rocket) blew up at `point` (`src/sim/blast.ts`): on a Fighter, a shield, a Soldier, a Wall or the ground, or in
 * mid-air out of Ticks. Whom it struck has a `DaggerHit` (or `SoldierHit`) of its own; everyone else it caught, one
 * with `splash`.
 */
export interface BlastEvent {
  readonly type: 'Blast';
  readonly kind: string;
  readonly thrower: number;
  readonly point: Vec3;
}

/** A thrown Throwable bounced off a Wall or Walk Surface at `point` (its kind's `bounces`), flying on along `direction`. */
export interface DaggerBouncedEvent {
  readonly type: 'DaggerBounced';
  /** The Throwable's kind (Tuning Data `throwables`); absent for a Throwing Knife (which never bounces). */
  readonly kind?: string;
  readonly point: Vec3;
  /** The unit direction it flies away in. */
  readonly direction: Vec3;
}

/**
 * A thrown Throwable Hit a Fighter (not a teammate, but for a Fuma's `friendlyFire`): damage, and by its kind's `onHit` a Stagger (unless it lay
 * in Knockdown) and a Slow (a dagger's), a Knockdown (a Spear's) or a Stagger alone (a Fuma's).
 */
export interface DaggerHitEvent {
  readonly type: 'DaggerHit';
  /** The Throwable's kind (Tuning Data `throwables`); absent for a Throwing Knife. */
  readonly kind?: string;
  readonly thrower: number;
  readonly defender: number;
  readonly zone: HitZone;
  /** World-space contact point. */
  readonly point: Vec3;
  readonly damage: number;
  /** The dagger's velocity at contact (the struck body's flash shudders along it); of a `splash`, away from the explosion. */
  readonly travel?: Vec3;
  /** Present (true) for a Fighter caught in an explosion (`Blast`), not struck by what blew up. It may be the thrower itself. */
  readonly splash?: true;
  readonly absorbed?: Absorbed;
}

/**
 * A thrown Throwable Hit a Soldier still in the Crowd (an impostor; `resolveSoldierHits`): damage only, and `killed` when it took the Soldier's
 * last HP, a kill like a Fighter's Death.
 */
export interface SoldierHitEvent {
  readonly type: 'SoldierHit';
  /** The Throwable's kind (Tuning Data `throwables`); absent for a Throwing Knife. */
  readonly kind?: string;
  readonly thrower: number;
  /** The Soldier's index in the Crowd. */
  readonly soldier: number;
  readonly zone: HitZone;
  /** World-space contact point. */
  readonly point: Vec3;
  readonly damage: number;
  /** The Throwable's velocity at contact. */
  readonly travel: Vec3;
  /** The height of the ground the Soldier stood on. */
  readonly ground: number;
  /** Present when the Hit killed the Soldier. */
  readonly killed?: true;
  /** Present (true) for one caught in an explosion (`Blast`). */
  readonly splash?: true;
}

/** A thrown Throwable reached a Fighter who Blocked it by rule (raised after the throw began, roughly facing the thrower; a shield, for a kind only a shield Blocks): it stops there, nothing else happens. */
export interface DaggerBlockedEvent {
  readonly type: 'DaggerBlocked';
  /** The Throwable's kind (Tuning Data `throwables`); absent for a Throwing Knife. */
  readonly kind?: string;
  readonly thrower: number;
  readonly defender: number;
  readonly point: Vec3;
  /** Present when it stuck in the shield that stopped it, to go off there (`src/sim/lodged.ts`). */
  readonly lodged?: true;
}

/** An Attack's Blade Sweep reached a defender who Blocked it by rule: no damage, the attacker Staggers. */
export interface BlockEvent {
  readonly type: 'Block';
  readonly attacker: number;
  readonly defender: number;
  readonly direction: Direction;
  /** World-space point where the Blade Sweep met the defender's blade (or body). */
  readonly point: Vec3;
  /** Blade Speed at the contact point, m/s. */
  readonly bladeSpeed: number;
  /** A Heavy Blow (the attacker's Weapon's `heavyBlow`): the Block holds, but the defender is pushed back. */
  readonly heavy: boolean;
  /** Present (true) only for a Block Break: the Block Impact reached the defender's Weapon's `blockImpact.breakAt`, so the defender is knocked down. */
  readonly broken?: true;
  /** Present (true) only for a Whirlwind's blade being Blocked: the defender is pushed back and the spinner is not Staggered. */
  readonly whirlwind?: true;
}

/** An Attack's Blade Sweep reached an Arena Wall (a pillar, a wall, a rail) before any Fighter: the blade stops and the attacker recoils. */
export interface WallStrikeEvent {
  readonly type: 'WallStrike';
  readonly attacker: number;
  readonly direction: Direction;
  /** World-space point where the blade met the Wall. */
  readonly point: Vec3;
  /** Blade Speed at the contact point, m/s. */
  readonly bladeSpeed: number;
}

/**
 * `chamberer` countered `attacker`'s Attack (in `direction`) by attacking into it, in the
 * mirrored Direction, inside the Chamber window, and the Attack's Blade Sweep then reached it: the incoming Attack is
 * cancelled (`attacker` Staggers, cause Chambered) and the chamberer's own Attack continues.
 */
export interface ChamberEvent {
  readonly type: 'Chamber';
  readonly chamberer: number;
  readonly attacker: number;
  readonly direction: Direction;
  /** World-space point where the Blade Sweep reached the chamberer (its Weapon, or its body). */
  readonly point: Vec3;
}

/** A Fighter's Action was interrupted by a Stagger (hit, or its Attack was Blocked). */
export interface StaggerEvent {
  readonly type: 'Stagger';
  readonly fighter: number;
  readonly cause: StaggerCause;
}

/**
 * A Fighter cancelled its Attack's Wind-up (a Feint) into another Action:
 * a fresh Attack in a different Direction, or a Block. The new Action's own
 * events (e.g. the new Wind-up's AttackPhase) follow in the same Tick.
 */
export interface FeintEvent {
  readonly type: 'Feint';
  readonly fighter: number;
  /** Direction of the cancelled Attack. */
  readonly from: Direction;
  readonly into: { readonly kind: 'Attack' | 'Block'; readonly direction: Direction };
}

/**
 * How a footfall was taken (docs/plans/footsteps.md): `run` on the Gait's run, else `crouch` when the Fighter is crouched past half
 * (`CROUCHED`), else `walk`. Decided by the Gait, so whatever reads a step (the audio now) never guesses it again from speeds.
 */
export type StepPace = 'crouch' | 'walk' | 'run';

/** A Fighter's foot landed at the end of a step (the Gait). */
export interface StepEvent {
  readonly type: 'Step';
  readonly fighter: number;
  readonly foot: 'left' | 'right';
  /** World ground position where the foot landed. */
  readonly position: { readonly x: number; readonly z: number };
  readonly pace: StepPace;
  /** How far (m, over the ground) the foot moved from where it last stood: short for a turn in place or a shuffle. */
  readonly stride: number;
}

/** A Fighter jumped (it leaves the ground this Tick). */
export interface JumpEvent {
  readonly type: 'Jump';
  readonly fighter: number;
}

/**
 * A Fighter landed: `height` is how far (m) it dropped from the top of its arc. A drop
 * beyond `fall.safeHeight` deals `damage` and Staggers it (cause `Landed`).
 */
export interface LandEvent {
  readonly type: 'Land';
  readonly fighter: number;
  readonly height: number;
  readonly damage: number;
}

/** A Sheathe reached its swap: the Weapon went into its slot and the Fighter is Sheathed (steel sliding into the scabbard). */
export interface SheathedEvent {
  readonly type: 'Sheathed';
  readonly fighter: number;
}

/** A Fighter's Weapon was struck from its hand (`src/sim/disarm.ts`): it flies to `at` and lies there. */
export interface DisarmedEvent {
  readonly type: 'Disarmed';
  readonly fighter: number;
  /** Who struck it away. */
  readonly by: number;
  /** World-space point where the blow met the Weapon. */
  readonly point: Vec3;
  /** Where on the ground it will lie. */
  readonly at: Vec3;
  /** Present when a Primed Blade did it (`src/sim/primed.ts`): its Special, spent. */
  readonly primed?: true;
  /** Present when it was torn away at the end of a Bind (`src/sim/bind.ts`), rather than struck away at once. */
  readonly wrenched?: true;
}

/** A Primed Blade or an early Chamber locked onto the blade it met (`src/sim/bind.ts`): Fighter `fighter` begins to wrench it from Fighter `caught`'s hand. */
export interface BindEvent {
  readonly type: 'Bind';
  readonly fighter: number;
  readonly caught: number;
  /** World-space point where the blades met. */
  readonly point: Vec3;
}

/** A Fighter's Primed Blade was switched on or off (`src/sim/primed.ts`), or went off with its Weapon. Spent it says `Disarmed` instead. */
export interface PrimedEvent {
  readonly type: 'Primed';
  readonly fighter: number;
  readonly on: boolean;
}

/** A Fighter's timed effect (a Special of kind `effect`, by name) began, or is over (`src/sim/effect.ts`): run out, or gone with its Weapon or its Fighter. */
export interface EffectEvent {
  readonly type: 'Effect';
  readonly fighter: number;
  readonly name: string;
  readonly on: boolean;
}

/** A Fighter's Form (`src/sim/form.ts`) is over: it changes back from now on. (What gives it one says so: `ItemUsed`.) */
export interface FormEvent {
  readonly type: 'Form';
  readonly fighter: number;
  readonly name: string;
  readonly on: false;
}

/** A Fighter's Hit healed it by an effect's `lifeSteal`: `amount` HP drawn from Fighter `from`, where the blade met it. */
export interface LifeStealEvent {
  readonly type: 'LifeSteal';
  readonly fighter: number;
  readonly from: number;
  readonly amount: number;
  /** World-space contact point. */
  readonly point: Vec3;
}

/** A Disarmed Fighter has its Weapon again: it took it up (in hand), or it came back by itself (`returned`: in its slot, to be Drawn). */
export interface WeaponRecoveredEvent {
  readonly type: 'WeaponRecovered';
  readonly fighter: number;
  readonly returned: boolean;
}

/** A Draw reached its swap: the Weapon left its slot and is back in the hand (steel sliding out). */
export interface DrawnEvent {
  readonly type: 'Drawn';
  readonly fighter: number;
}

/** The Duel ended this Tick. `winner` is a team (0 or 1), or null for a draw. */
export interface DuelEndEvent {
  readonly type: 'DuelEnd';
  readonly winner: number | null;
}

/**
 * An armoured Fighter's Poise took a Hit (`src/sim/poise.ts`), right after that Hit's `Hit` or `DaggerHit`: soaked (`broken` false, `left`
 * points of its `max` remain, and it carries on), or broken (`left` 0: the Hit Staggers or knocks it down as usual, and its Poise stays empty until `fighter.poise.resetSeconds` pass).
 */
export interface PoiseEvent {
  readonly type: 'Poise';
  readonly fighter: number;
  /** World-space point of the Hit it took (where its armour sparks). */
  readonly point: Vec3;
  readonly left: number;
  readonly max: number;
  readonly broken: boolean;
}

/** A Player asked for its Special without the Rage it costs (`src/sim/rage.ts`), once per press: nothing starts. */
export interface RageDeniedEvent {
  readonly type: 'RageDenied';
  readonly fighter: number;
}

/** A Player's Rage reached the cost of its Special (`charges` times over): it can be used now. */
export interface RageReadyEvent {
  readonly type: 'RageReady';
  readonly fighter: number;
  readonly charges: number;
}

/**
 * Everything observable that happened during one Tick, in order. Add new
 * members to this union; consumers switch on `type`.
 */
export type SimEvent = HookedEvent | HookEndEvent | AttackPhaseEvent | CastPhaseEvent | HoldPhaseEvent | GrabEvent | DuckedEvent | HoldEndEvent | SlamEvent | WallSlamEvent | ShockwaveEvent | ShockHitEvent | BindEvent | EffectEvent | FormEvent | LifeStealEvent | KickPhaseEvent | PunchPhaseEvent | WhirlwindPhaseEvent | WhirlwindArmedEvent | KnockdownPhaseEvent | DeathEvent | HitEvent | KickLandedEvent | PunchLandedEvent | ChainKnockdownEvent | KnockdownResistedEvent | DaggerThrownEvent | WaveChargeEvent | WaveSentEvent | WaveBrokenEvent | BlastEvent | DaggerStuckEvent | DaggerBouncedEvent | DaggerHitEvent | SoldierHitEvent | DaggerBlockedEvent | BlockEvent | WallStrikeEvent | ChamberEvent | StaggerEvent | PoiseEvent | RageDeniedEvent | RageReadyEvent | FeintEvent | StepEvent | JumpEvent | LandEvent | SheathedEvent | DrawnEvent | DisarmedEvent | PrimedEvent | WeaponRecoveredEvent | DuelEndEvent;

/** The blow this Tick that last struck Fighter `fighter` (a Hit, Kick, Punch, Throwing Knife, a cast's shock, a throw's Landing, a Wall Slam, or a Chain Knockdown) and whose it was: a Chain Knockdown's is the Fighter's whose blow started it. */
export function lastBlow(events: readonly SimEvent[], fighter: number): { readonly by: number; readonly blow: SimEvent } | null {
  let last: { by: number; blow: SimEvent } | null = null;
  for (const b of events) {
    if ((b.type === 'Hit' || b.type === 'KickLanded' || b.type === 'PunchLanded' || b.type === 'ShockHit' || b.type === 'Slam' || b.type === 'WallSlam') && b.defender === fighter) last = { by: b.attacker, blow: b };
    else if (b.type === 'ChainKnockdown' && b.fighter === fighter) last = { by: b.source, blow: b };
    else if (b.type === 'DaggerHit' && b.defender === fighter) last = { by: b.thrower, blow: b };
  }
  return last;
}

/** The Fighter whose blow this Tick last struck Fighter `fighter` (`lastBlow`), or -1. */
export const killerOf = (events: readonly SimEvent[], fighter: number): number => lastBlow(events, fighter)?.by ?? -1;

/** Whether this Tick's `events` did damage to Fighter `i` (armour may soak it without a Stagger). */
export const hurt = (events: readonly SimEvent[], i: number): boolean =>
  events.some((e) =>
    e.type === 'ChainKnockdown' ? e.fighter === i && e.damage > 0 : (e.type === 'Hit' || e.type === 'DaggerHit' || e.type === 'PunchLanded' || e.type === 'KickLanded' || e.type === 'ShockHit') && e.defender === i && e.damage > 0,
  );

/** Collects the events of one Tick. */
export type Emit = (event: SimEvent) => void;
