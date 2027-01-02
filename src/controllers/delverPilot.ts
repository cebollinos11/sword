/**
 * The Delver pilot: a Player's Fighter on an AI for tests and the dev `?autopilot` on a Delver Run (docs/plans/delver.md, Stage 2). On a
 * Floor it walks to the Rest fires nearest first, one after another (keeping to the one it chose), then into the Stairs zone, so the Run takes the party down (on a Boss Floor
 * whose gate is shut, to the Boss's post first: Stage 7c's throne stands away from the Stairs zone; on a Floor with a magic mirror, to break that first). While
 * the Run is Descending, or its Fighter has fallen, it stands. A promoted enemy near (`promotedNear`) it fights with its AI before it walks its
 * route: it does not go round Warbands, it walks through, and fights those the Bubble promotes beside it. Its route done, while a chasing Warband
 * keeps the Stairs from counting (`stairsBlocked`: an ally fights it away from the zone) it goes to the nearest promoted enemy and joins in,
 * rather than wait in the zone for a fight it never sees.
 *
 * Before its fires it walks to the nearest pickup it sees and has room for (a wiped Warband's drop, a pedestal, a Key), its fight rule still first: so
 * on a Boss Floor it takes the Exit Key the Boss drops and carries it into the Stairs zone, which unlocks them (docs/plans/keys.md).
 *
 * Its memory (the Floor, which fires it has reached and what it is on its way to) is plain data in `save`, with its AI's, so Rollback and the Editor sandbox
 * give the same Intents again.
 */
import * as DMath from '../detMath';
import { addItem, IDLE_INTENT, inDuel, isKey, pickupVisibleTo, slotSizes, type Dropped, type FighterState, type Intent, type Inventory, type SimState } from '../sim';
import { floorOf } from '../sim/delver';
import { BOSS, CHASE } from '../sim/warband';
import type { TuningData } from '../tuning';
import { aiDifficulty, createAiController, type AiController } from './ai';
import { mirrorSpot, promotedNear } from './allyAi';
import type { Controller } from './controller';

/** How near (m, on the ground) the pilot must come for a fire to count as reached. */
export const FIRE_REACH = 1;
/** Where it stops short of a fire (m): inside `FIRE_REACH`, so walking to a fire always reaches it. */
const FIRE_STOP = 0.5;
/** Where it stops short of a pickup (m): inside `PICKUP_RADIUS`, so walking to one always takes it. */
const PICKUP_STOP = 0.2;
/** Where it stops in the Stairs zone (m from its centre). */
const STAIRS_STOP = 0.3;

/** Whether `inventory` has room for `item`: `addItem`'s own rule. */
const hasRoom = (inventory: Inventory, item: Dropped, sizes: TuningData['dungeon']['inventory']): boolean => addItem(inventory, item, sizes) !== null;

/** Whether the Floor's Boss Warband (rank BOSS) has a Soldier alive: until it is wiped the Boss Floor's gate stays shut. */
function bossLives(state: SimState): boolean {
  const c = state.crowd;
  const q = c?.warbands?.rank.indexOf(BOSS) ?? -1;
  // (A Boss guard a traitor plays is still of the Boss Warband, docs/plans/delver.md, Stage 8a.)
  return q >= 0 && (c!.squad.some((s, i) => s === q && c!.alive[i] === 1) || (state.delver?.traitors ?? []).some((r) => r.warband === q && r.soldier >= 0 && c!.alive[r.soldier] === 1));
}

/**
 * While a Warband with a Soldier alive CHASES (it keeps the Stairs from counting, `stairsBlocked`), the promoted enemy nearest `self` (flat): a
 * Team 1 Fighter in play. Null when no Warband chases, or none of the chase is promoted yet (it comes to the party then).
 */
function chaseToJoin(state: SimState, self: FighterState): FighterState | null {
  const c = state.crowd;
  const w = c?.warbands;
  if (!c || !w || !c.squad.some((q, i) => c.alive[i] === 1 && q >= 0 && w.mode[q] === CHASE)) return null;
  let best: FighterState | null = null;
  let bestD = Infinity;
  for (const o of state.fighters) {
    if (o.team !== 1 || !inDuel(o)) continue;
    const d = DMath.hypot(o.position.x - self.position.x, o.position.z - self.position.z);
    if (d < bestD) [best, bestD] = [o, d];
  }
  return best;
}

/**
 * The pilot's memory: the Floor it is on, the fires (plan order) it has reached, and the pickup (id) or fire it is on its way to (-1: none). It keeps
 * to that one until it is done with it, or a fight takes it elsewhere: "the nearest" is a straight line, so choosing again every Tick, two about as far off whose
 * ways lead opposite ways had it turn on the spot for ever.
 */
interface PilotMemory {
  floor: number;
  reached: number[];
  loot: number;
  fire: number;
}

/** Its memory as it comes to Floor `floor`. */
const freshMemory = (floor: number): PilotMemory => ({ floor, reached: [], loot: -1, fire: -1 });

class DelverPilot implements Controller {
  private memory: PilotMemory = freshMemory(0);

  constructor(
    private readonly tuning: TuningData,
    private readonly ai: AiController,
  ) {}

  intent(state: SimState, fighter: number): Intent {
    const run = state.delver;
    const self = state.fighters[fighter]!;
    if (!run || run.phase === 'Descending' || !inDuel(self)) return IDLE_INTENT;
    if (this.memory.floor !== run.floor) this.memory = freshMemory(run.floor);
    const { markers } = floorOf(this.tuning, state.arena)!.plan;
    const dist = (p: { readonly x: number; readonly z: number }): number => DMath.hypot(p.x - self.position.x, p.z - self.position.z);
    // A fire it fights at counts as reached, so this comes before it turns to a promoted enemy near.
    markers.fires.forEach((fire, k) => {
      if (!this.memory.reached.includes(k) && dist(fire) <= FIRE_REACH) this.memory.reached.push(k);
    });
    if (promotedNear(this.tuning, state, fighter)) {
      this.memory.loot = this.memory.fire = -1;
      return this.ai.intent(state, fighter);
    }
    // Loot it sees (its own and shared ones) and has room for comes before its fires: the nearest in a straight line, the lower id on a tie.
    const inventory = self.inventory;
    const wanted = inventory ? run.pickups.filter((p) => pickupVisibleTo(p, fighter) && hasRoom(inventory, p, slotSizes(this.tuning, inventory))) : [];
    let loot = wanted.find((p) => p.id === this.memory.loot);
    if (!loot) for (const p of wanted) if (!loot || dist(p.at) < dist(loot.at)) loot = p;
    this.memory.loot = loot?.id ?? -1;
    if (loot) this.memory.fire = -1;
    if (loot) return this.ai.walkTo(state, fighter, { x: loot.at.x, y: loot.at.y, z: loot.at.z }, PICKUP_STOP);
    // A Key lying that its full bag has no room for (docs/plans/keys.md): it destroys a bag item that is no Key to make room, and goes on.
    const key = inventory && run.pickups.find((p) => p.kind === 'key' && pickupVisibleTo(p, fighter));
    const spare = inventory && key ? inventory.bag.findIndex((s) => s !== null && !isKey(s.name)) : -1;
    if (spare >= 0) return { ...IDLE_INTENT, place: { from: { kind: 'bag', slot: spare }, to: 'destroy' } };
    let target = this.memory.reached.includes(this.memory.fire) ? -1 : this.memory.fire;
    if (target < 0)
      markers.fires.forEach((fire, k) => {
        if (!this.memory.reached.includes(k) && (target < 0 || dist(fire) < dist(markers.fires[target]!))) target = k;
      });
    this.memory.fire = target;
    if (target >= 0) {
      const fire = markers.fires[target]!;
      return this.ai.walkTo(state, fighter, { x: fire.x, y: fire.y, z: fire.z }, FIRE_STOP);
    }
    // On a Boss Floor while its gate is shut, it goes up to the Boss's post (a throne may stand beyond a Warband's sight of the Stairs zone), so the two meet.
    if (markers.boss && bossLives(state)) return this.ai.walkTo(state, fighter, { x: markers.boss.x, y: markers.boss.y, z: markers.boss.z }, STAIRS_STOP);
    // The magic mirror keeps the Stairs shut (docs/plans/mirror.md): it breaks it and fights the Reflections. Not while a chase keeps the mirror whole.
    const mirror = chaseToJoin(state, self) ? null : mirrorSpot(this.tuning, state, fighter);
    if (mirror) return this.ai.walkTo(state, fighter, mirror.at, mirror.stop);
    // The Stairs shut by a chase elsewhere (an ally holding it off): it goes to that fight (`promotedNear` takes over from 10 m) rather than wait.
    const foe = chaseToJoin(state, self);
    if (foe) return this.ai.walkTo(state, fighter, { x: foe.position.x, y: foe.y, z: foe.position.z }, FIRE_STOP);
    const { zone, y } = markers.stairs;
    return this.ai.walkTo(state, fighter, { x: (zone.x0 + zone.x1) / 2, y, z: (zone.z0 + zone.z1) / 2 }, STAIRS_STOP);
  }

  save(): unknown {
    return { ...this.memory, reached: [...this.memory.reached], ai: this.ai.save() };
  }

  load(saved: unknown): void {
    const { floor, reached, loot = -1, fire = -1, ai } = saved as PilotMemory & { ai: unknown };
    this.memory = { floor, reached: [...reached], loot, fire };
    this.ai.load(ai);
  }
}

/** How a Delver pilot is made (`createDelverPilot`). */
export interface DelverPilotOptions {
  /**
   * It walks: its routes take no jump Link (its AI's `jumpNav` −1), only Ramps and drops, which reach every Walk Surface of a Floor (the judge's
   * walk check). For a pilot played through an Input Delay (online, docs/plans/delver.md, Stage 8): its Jump, timed at the takeoff, is played Ticks
   * later from beyond it, falls short of the Deck it was for, and it walks back and tries again for ever.
   */
  readonly walk?: boolean;
}

/**
 * A Delver pilot at `difficulty` (default Hard): fires nearest first, then the Stairs. It stops 0.5 m short of a fire (it counts as
 * reached within 1 m, `FIRE_REACH`), so a fire is always reached; the Stairs it walks to the zone's centre, 0.3 m.
 */
export function createDelverPilot(tuning: TuningData, difficulty = 'Hard', options: DelverPilotOptions = {}): Controller {
  return new DelverPilot(tuning, createAiController(tuning, aiDifficulty(tuning, difficulty), undefined, { walk: options.walk === true, wary: true }));
}
