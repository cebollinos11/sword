/**
 * The Ally AI: the Controller of a Run's Team 0 AI slot (docs/plans/delver.md). On a Floor it fights a promoted enemy near it with its own
 * AI, else follows the nearest living Player, so the party goes on together. Once a living Player stands in the Stairs zone, or with no Player
 * alive, it walks into the Stairs zone: the whole living party must stand there to take them (`stairsCounters`). With no Player alive on a Floor with a magic mirror,
 * it goes and breaks it first and fights the Reflections (`mirrorSpot`, docs/plans/mirror.md), for the Exit Key they drop. With no Player alive and a Boss or mirror Floor's Stairs
 * locked, the party's AI Fighter nearest the Exit Key lying fetches it first (`keyFetcher`, docs/plans/keys.md), and carries it into the zone. A Player an AI Takeover has taken (`SimDelver.away`)
 * is no Player to it: not followed. It Sheathes to run while no enemy is near, and Draws as one comes near. Hurt, it drinks a potion it holds (`potionAsked`);
 * with a Player fallen for `STONE_WAIT_SECONDS`, it uses a Resurrection Stone it holds (`stoneAsked`); in a fight worth it, it drinks a potion that makes it a giant (`growthAsked`);
 * everything else it holds is the Players' to change (docs/plans/ally-inventory.md).
 *
 * It decides from the state alone, and walks with its AI's own navmesh routing (`AiController.walkTo`), so its memory
 * is its AI's memory and Rollback needs nothing more.
 */
import * as DMath from '../detMath';
import { beforeMirror, canUseConsumable, consumableOf, EXIT_KEY, gateOpen, holdsKey, IDLE_INTENT, inDuel, inStairs, secondsToTicks, type FighterState, type Intent, type InventoryRef, type SimState, weaponless } from '../sim';
import { floorOf, floorTroops } from '../sim/delver';
import { DEFAULT_STYLE, type ConsumableEffect, type TuningData } from '../tuning';
import { growthAsked } from './growth';
import { createAiController, type AiController } from './ai';
import type { Controller } from './controller';

/** How near (m, across the ground) an Ally AI following a Player stops. */
export const FOLLOW_DISTANCE = 1.5;

/**
 * Whether a promoted enemy (a Team 1 Fighter in play bound to a Soldier, or on a Floor any Team 1 Fighter in play: a traitor's too) stands within `bubble.promote` of Fighter `fighter` flat and less than
 * `battle.levels.height` above or below it: on a Floor, the Ally AI and the Delver pilot then fight it with their AI instead of following or walking
 * their route. Reads the state alone.
 */
export function promotedNear(tuning: TuningData, state: SimState, fighter: number): boolean {
  const self = state.fighters[fighter]!;
  const { promote } = tuning.battle.bubble;
  const { height } = tuning.battle.levels;
  return state.fighters.some(
    // (On a Floor a traitor's Fighter counts too, docs/plans/delver.md, Stage 8a: unbound, but an enemy Fighter all the same.)
    (o) => o.team === 1 && (o.soldier !== undefined || state.delver !== undefined) && inDuel(o) && Math.abs(o.y - self.y) < height && DMath.hypot(o.position.x - self.position.x, o.position.z - self.position.z) <= promote,
  );
}

/** How near (m, flat) an enemy makes a Sheathed Ally AI on a Floor Draw: a little past `bubble.promote`, so it is drawn before the fight. */
export const DRAW_DISTANCE = 12;
/** How far (m, flat) every enemy must be before an Ally AI on a Floor Sheathes, to run: further than it Draws, so it does not flicker. */
export const SHEATHE_DISTANCE = 16;

/**
 * The nearest living enemy to Fighter `fighter` (m, flat): a Team 1 Fighter in play or a living Soldier of the Crowd's Team 1 (a promoted
 * one is counted by its Fighter). A Fighter more than `battle.levels.height` above or below is not counted. Reads the state alone.
 */
export function nearestEnemy(tuning: TuningData, state: SimState, fighter: number): number {
  const self = state.fighters[fighter]!;
  const { height } = tuning.battle.levels;
  let best = Infinity;
  for (const o of state.fighters) {
    if (o.team !== 1 || !inDuel(o) || Math.abs(o.y - self.y) >= height) continue;
    best = Math.min(best, DMath.hypot(o.position.x - self.position.x, o.position.z - self.position.z));
  }
  const c = state.crowd;
  if (c)
    for (let i = 0; i < c.alive.length; i++) {
      if (c.alive[i] !== 1 || c.team[i] !== 1 || c.slot[i]! >= 0) continue;
      best = Math.min(best, DMath.hypot(c.x[i]! - self.position.x, c.z[i]! - self.position.z));
    }
  return best;
}

/** Where it stops short of a Key it fetches (m): inside `PICKUP_RADIUS`, so walking to one always takes it. */
const KEY_STOP = 0.2;

/**
 * With no Player alive (`players` less `away`, in the Duel), the Exit Key lying untaken on a Boss or mirror Floor whose Stairs are locked, and none of the party
 * holding one: the key and the party's AI Fighter that fetches it, the standing Team 0 Fighter that is no present Player nearest it (flat; the lower
 * index on a tie). Null otherwise. Reads the state alone, so every ally agrees on one fetcher.
 */
export function keyFetcher(tuning: TuningData, state: SimState, players: readonly number[]): { readonly fighter: number; readonly at: { readonly x: number; readonly y: number; readonly z: number } } | null {
  const run = state.delver;
  const crowd = state.crowd;
  if (!run || !crowd || run.phase !== 'Exploring') return null;
  const away = run.away ?? [];
  const present = players.filter((i) => !away.includes(i));
  if (present.some((i) => state.fighters[i] !== undefined && inDuel(state.fighters[i]!))) return null;
  const { plan } = floorOf(tuning, state.arena)!;
  if (gateOpen(plan, crowd, run.unlocked) || state.fighters.some((f) => f.team === 0 && inDuel(f) && holdsKey(f, EXIT_KEY))) return null;
  const key = run.pickups.find((p) => !p.taken && p.kind === 'key' && p.item.name === EXIT_KEY && p.owner === null);
  if (!key) return null;
  let best = -1;
  let bestD = Infinity;
  state.fighters.forEach((f, i) => {
    if (f.team !== 0 || present.includes(i) || !inDuel(f) || f.hp <= 0) return;
    const d = DMath.hypot(f.position.x - key.at.x, f.position.z - key.at.z);
    if (d < bestD) [best, bestD] = [i, d];
  });
  return best < 0 ? null : { fighter: best, at: key.at };
}

/** A place to walk to, and how near (m) it to stop. */
interface Spot {
  readonly at: { readonly x: number; readonly y: number; readonly z: number };
  readonly stop: number;
}

/**
 * Where Fighter `fighter` goes for the magic mirror (docs/plans/mirror.md), or null on a Floor with none or with it beaten: its own quarter of the zone
 * before it while it is whole or cracking, by `fighter`'s rank among the living party; then the nearest Reflection standing. Reads the state alone.
 */
export function mirrorSpot(tuning: TuningData, state: SimState, fighter: number): Spot | null {
  const glass = floorOf(tuning, state.arena)!.plan.markers.mirror;
  const mirror = state.delver!.mirror;
  const phase = mirror?.phase ?? 'Whole';
  if (!glass || phase === 'Beaten') return null;
  if (phase === 'Burst') {
    const { x, z } = state.fighters[fighter]!.position;
    const far = (f: FighterState): number => DMath.hypot(f.position.x - x, f.position.z - z);
    const foe = mirror!.reflections!.map((r) => state.fighters[r.slot]!).filter(inDuel).sort((a, b) => far(a) - far(b))[0];
    return foe ? { at: { ...foe.position, y: foe.y }, stop: FOLLOW_DISTANCE } : null;
  }
  const { x0, x1, z0, z1 } = glass.zone;
  const spot = allyRank(state, fighter) % 4;
  const [u, w] = [spot % 2 === 0 ? 0.25 : 0.75, spot < 2 ? 0.3 : 0.7];
  return { at: { x: x0 + (x1 - x0) * u, y: glass.y, z: z0 + (z1 - z0) * w }, stop: 0.3 };
}

/** At or under this share of its max HP an AI ally drinks. */
export const DRINK_AT = 0.5;

/**
 * The slot of the potion (a `heal` Consumable) AI ally `f` drinks now, or null: it may use one, its HP is at or under `DRINK_AT` of its max, and it holds
 * one; the belt's first, then the bag's, in slot order. Its other Consumables it leaves
 * for the Players to use, but a Resurrection Stone (`stoneAsked`) and a potion that makes it a giant (`growthAsked`).
 */
export function potionAsked(tuning: Pick<TuningData, 'consumables'>, f: FighterState): InventoryRef | null {
  if (!canUseConsumable(f) || f.hp > DRINK_AT * f.maxHp) return null;
  return consumableHeld(tuning, f, 'heal');
}

/** The first slot, the belt's then the bag's, in which `f` holds a Consumable with `effect`, or null. */
function consumableHeld(tuning: Pick<TuningData, 'consumables'>, f: FighterState, effect: ConsumableEffect): InventoryRef | null {
  for (const kind of ['belt', 'bag'] as const) {
    const slot = f.inventory![kind].findIndex((item) => item !== null && consumableOf(tuning, item.name)?.effect === effect);
    if (slot >= 0) return { kind, slot };
  }
  return null;
}

/** How long (s) a Player lies fallen before an AI ally uses its Resurrection Stone: time for another Player, or a fire, to bring them back first. */
export const STONE_WAIT_SECONDS = 5;

/**
 * The slot of the Resurrection Stone (a `reviveFallen` Consumable) AI ally `fighter` uses now, or null: it may use one, it holds one, and one of `players`
 * (less those away, who are AI allies themselves) has lain fallen for `STONE_WAIT_SECONDS`. A fallen AI ally alone is not worth one. Of two allies asking
 * in one Tick the lower's is used: with nobody fallen any more, the other's is refused and kept (`useConsumables`). Reads the state alone.
 */
export function stoneAsked(tuning: Pick<TuningData, 'consumables'>, state: SimState, fighter: number, players: readonly number[]): InventoryRef | null {
  const self = state.fighters[fighter]!;
  if (!canUseConsumable(self)) return null;
  const away = state.delver?.away ?? [];
  const waited = players.some((i) => {
    const f = state.fighters[i];
    return !away.includes(i) && f?.team === 0 && f.death !== undefined && state.tick - f.death.tick >= secondsToTicks(STONE_WAIT_SECONDS);
  });
  return waited ? consumableHeld(tuning, self, 'reviveFallen') : null;
}

/** Where the j-th living Team 0 Fighter stands from the Stairs zone's centre (m) when no Player lives. */
const STAIRS_DX = [-1, 1, -1, 1];
const STAIRS_DZ = [-1, -1, 1, 1];

/** How many living Team 0 Fighters come before Fighter `fighter`. */
function allyRank(state: SimState, fighter: number): number {
  let rank = 0;
  for (let i = 0; i < fighter; i++) if (state.fighters[i]!.team === 0 && inDuel(state.fighters[i]!)) rank++;
  return rank;
}

class AllyAi implements Controller {
  constructor(
    private readonly tuning: TuningData,
    private readonly ai: AiController,
    /** The Fighters the human Players drive (less, at a Tick, those the state says are away). */
    private readonly players: readonly number[],
  ) {}

  intent(state: SimState, fighter: number): Intent {
    // Only a Run's Floor gives an Ally AI more to do than its AI (a Duel's, outside one).
    return state.delver ? this.onFloor(state, fighter) : this.ai.intent(state, fighter);
  }

  /**
   * On a Delver Run's Floor, while Exploring and in play: a promoted enemy near (`promotedNear`) and it is its AI (it fights). Else it follows the
   * nearest living Player still in the Run, or (none lives) walks to its own spot in the Stairs zone so the Run takes the party down. While
   * Descending, or fallen, it is its AI (it stands). Its Weapon follows the enemies (`sheatheToggle`): Sheathed to run with none near, drawn
   * once one comes near.
   */
  private onFloor(state: SimState, fighter: number): Intent {
    const use = state.delver!.phase === 'Exploring' ? (potionAsked(this.tuning, state.fighters[fighter]!) ?? stoneAsked(this.tuning, state, fighter, this.players) ?? growthAsked(this.tuning, state, fighter)) : null;
    const asked = this.floorIntent(state, fighter);
    const intent = use ? { ...asked, use } : asked;
    return this.sheatheToggle(state, fighter) ? { ...intent, sheathe: true, attack: false, block: false } : intent;
  }

  /**
   * Whether it presses sheathe this Tick, on a Floor while Exploring and Idle: to Sheathe with no enemy within `SHEATHE_DISTANCE`, or to Draw
   * with one within `DRAW_DISTANCE` (or a promoted enemy near). From the state alone: a press only ever starts the Action the state lacks.
   */
  private sheatheToggle(state: SimState, fighter: number): boolean {
    const self = state.fighters[fighter]!;
    if (state.delver!.phase === 'Descending' || !inDuel(self) || self.action.kind !== 'Idle') return false;
    const near = nearestEnemy(this.tuning, state, fighter);
    if (weaponless(self)) return false;
    if (self.sheathed) return near <= DRAW_DISTANCE || promotedNear(this.tuning, state, fighter);
    return near > SHEATHE_DISTANCE && !promotedNear(this.tuning, state, fighter);
  }

  private floorIntent(state: SimState, fighter: number): Intent {
    const self = state.fighters[fighter]!;
    const run = state.delver!;
    if (run.phase === 'Descending' || !inDuel(self) || promotedNear(this.tuning, state, fighter)) return this.ai.intent(state, fighter);
    const away = run.away ?? [];
    const living = this.players.filter((i) => !away.includes(i) && state.fighters[i] !== undefined && inDuel(state.fighters[i]!));
    const nearest = living
      .map((i) => {
        const p = state.fighters[i]!;
        return { p, i, d: DMath.hypot3(p.position.x - self.position.x, p.y - self.y, p.position.z - self.position.z) };
      })
      .sort((a, b) => a.d - b.d || a.i - b.i)[0];
    const { plan } = floorOf(this.tuning, state.arena)!;
    // A Player waits in the Stairs zone: it joins them there, as the Stairs count only with the whole living party in it.
    const waiting = living.some((i) => inStairs(plan, state.fighters[i]!));
    // Likewise a Player waiting before the whole magic mirror (docs/plans/mirror.md): each to its own spot in the zone.
    const glass = plan.markers.mirror;
    // With no Player alive the party's AIs go to it by themselves: the Stairs are locked until its Reflections drop the Exit Key.
    const joins = glass && (run.mirror?.phase ?? 'Whole') === 'Whole' && living.some((i) => beforeMirror(glass, state.fighters[i]!));
    const mirror = joins || living.length === 0 ? mirrorSpot(this.tuning, state, fighter) : null;
    if (mirror) return this.ai.walkTo(state, fighter, mirror.at, mirror.stop);
    if (nearest && !waiting) return this.ai.walkTo(state, fighter, { x: nearest.p.position.x, y: nearest.p.y, z: nearest.p.position.z }, FOLLOW_DISTANCE);
    // No Player alive and the Stairs locked: the one nearest the Exit Key fetches it (docs/plans/keys.md); the rest go on to the zone.
    const fetch = keyFetcher(this.tuning, state, this.players);
    if (fetch && fetch.fighter === fighter) return this.ai.walkTo(state, fighter, { x: fetch.at.x, y: fetch.at.y, z: fetch.at.z }, KEY_STOP);
    const { zone, y } = plan.markers.stairs;
    // Its rank among the living Team 0 Fighters picks the spot, so the party stands in the zone's four quarters rather than on one point.
    const r = allyRank(state, fighter) % 4;
    return this.ai.walkTo(state, fighter, { x: (zone.x0 + zone.x1) / 2 + STAIRS_DX[r]!, y, z: (zone.z0 + zone.z1) / 2 + STAIRS_DZ[r]! }, 0.3);
  }

  save(): unknown {
    return this.ai.save();
  }

  load(saved: unknown): void {
    this.ai.load(saved);
  }
}

/**
 * An Ally AI for a Run's Team 0 AI slot: the AI at `difficulty` playing `style` (with `quirks`, `ai.quirks` names), walking with the party once its Hall is
 * cleared. `players` are the Fighters the human Players drive (`lineupMatch`'s `players`).
 */
export function createAllyAi(tuning: TuningData, difficulty: string, style: string, players: readonly number[], quirks: readonly string[] = []): Controller {
  return new AllyAi(tuning, createAiController(tuning, difficulty, style, { quirks, wary: true }), players);
}

/** A Companion AI's memory: the Troop its Ally AI plays (`SimDelver.companion.troop`) and that AI's memory, or null while there is no Companion in its slot. */
type CompanionAiMemory = { readonly troop: number; readonly memory: unknown } | null;

/**
 * The Companion's Controller (docs/plans/prisoner.md, Stage 4): the Ally AI of a Run's Companion slot (`companionSlot`). While the Run has a
 * Companion (`SimDelver.companion`) standing in its slot, an Ally AI of its Troop's difficulty, Style and Quirks (the Prisoner's Expert Variant,
 * `floorTroops(delver).troops`) drives it, following the party's Players; with none it asks for nothing. Its AI starts from fresh memory on the
 * Tick a Companion comes into the slot (freed, or carried to a new Floor's state after a fresh Controller), so it is built from `companion.troop`
 * alone and every peer builds the same (ADR 0005); its memory is that Troop and its AI's, so a Rollback needs nothing more.
 */
class CompanionAi implements Controller {
  /** The Troop its AI plays, or -1 while there is no Companion. */
  private troop = -1;
  /** One Ally AI per Troop, made the first time a Companion of it comes, with its memory as fresh as when it was made. */
  private readonly allies = new Map<number, { readonly ai: Controller; readonly fresh: unknown }>();

  constructor(
    private readonly tuning: TuningData,
    private readonly players: readonly number[],
  ) {}

  /** The Ally AI of Troop `troop`, its memory fresh. */
  private fresh(troop: number): Controller {
    this.troop = troop;
    const made = this.allies.get(troop);
    if (made) {
      made.ai.load?.(made.fresh);
      return made.ai;
    }
    const t = floorTroops(this.tuning.delver).troops[troop]!;
    const ai = createAllyAi(this.tuning, t.difficulty, t.style ?? DEFAULT_STYLE, this.players, t.quirks ?? []);
    this.allies.set(troop, { ai, fresh: ai.save?.() });
    return ai;
  }

  intent(state: SimState, fighter: number): Intent {
    const companion = state.delver?.companion;
    const f = state.fighters[fighter];
    if (!companion || !f || f.team !== 0 || !inDuel(f)) {
      this.troop = -1;
      return IDLE_INTENT;
    }
    const ai = this.troop === companion.troop ? this.allies.get(this.troop)!.ai : this.fresh(companion.troop);
    return ai.intent(state, fighter);
  }

  save(): CompanionAiMemory {
    return this.troop < 0 ? null : { troop: this.troop, memory: this.allies.get(this.troop)!.ai.save?.() };
  }

  load(saved: unknown): void {
    const m = saved as CompanionAiMemory;
    if (!m) {
      this.troop = -1;
      return;
    }
    this.fresh(m.troop).load?.(m.memory);
  }
}

/** The Controller of a Run's Companion slot (`CompanionAi`). `players` are the Fighters the human Players drive (`lineupMatch`'s `players`). */
export function createCompanionAi(tuning: TuningData, players: readonly number[]): Controller {
  return new CompanionAi(tuning, players);
}
