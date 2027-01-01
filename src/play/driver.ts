/**
 * Match drivers: the part of the game loop that turns the local player's
 * Intent into Match Ticks. The game loop (Local Controller, camera, HUD,
 * audio) only talks to a MatchDriver, so Player vs AI (`playerVsAi`, steps
 * the Match locally) and Player vs Player (#23: wrap the Rollback session,
 * which already has this shape) plug into the same loop.
 */
import { MIRROR_ZONE_DEEP, MIRROR_ZONE_GAP } from '../sim/delver/dims';
import { glassOf } from '../sim/delverMirror';
import { arenaOf, cageExit, canBeDisarmed, createMatch, deadlyGround, disarmFighter, groundBelow, inDuel, soldierSize, surfaceHeight, type Intent, type MatchOptions, type MatchState, type SimEvent } from '../sim';
import { arenaTuning, floorOf } from '../sim/delver';
import { isGiant, type Size, type TuningData } from '../tuning';
import type { Activity, Ping } from '../net';
import { checkLineup, createDelverPilot, createTraitorPilot, lineupAis, lineupMatch, playerFighter, poolControllers, prepareAi, stepMatchWith, type Controller, type Lineup } from '../controllers';

export interface MatchDriver {
  /** The Fighter the local player drives (-1 until known, e.g. while a guest connects). */
  readonly localFighter: number;
  /** Who fights (null until known, e.g. while a guest connects). */
  readonly lineup: Lineup | null;
  /** The Match to render (null until it exists, e.g. while a peer connects). May be predicted. */
  readonly state: MatchState | null;
  /** Feed the local Intent for the next Match Tick. `advanced` is false when no Tick was simulated (stalled, connecting). */
  tick(localIntent: Intent): { advanced: boolean };
  /** Set once the Match cannot go on (opponent gone, Tuning Data mismatch): the message to show the player. */
  readonly failure?: string | null;
  /** A status line while there is nothing to play yet (e.g. connecting to the opponent). */
  readonly waiting?: string | null;
  /** Round-trip time, split into network and CPU (online only: a guest's to the host, the host's to its slowest guest; null until measured). */
  readonly ping?: Ping | null;
  /** Tell the other Players what this one does on its inventory screen (null: it is closed); online only. */
  setActivity?(activity: Activity | null): void;
  /** What the Player driving `fighter` does on its inventory screen, or null; online only. */
  activityOf?(fighter: number): Activity | null;
  /** The oldest notice for the HUD not yet shown (online: a Player left and the AI took over), or null. */
  takeNotice?(): string | null;
  /** Dev mode only (`devDisarmKey`): strike the local Player's own Weapon, or its nearest enemy's, away with the next Tick. A Match stepped here only, never an online one. */
  strikeWeapon?(whose: 'own' | 'enemy'): void;
  /** Dev mode only (`devRageKey`): fill the local Player's Rage with the next Tick. A Match stepped here only, never an online one. */
  fillRage?(): void;
  /** The loop is done with this driver (Match over or abandoned): release its connection. */
  close?(): void;
}

/** A Player vs AI Match: who fights (Player 0 and AI Fighters on two teams), the player's Weapon, and the Match options. */
export interface PlayerVsAiOptions extends MatchOptions {
  readonly lineup: Lineup;
  /** The player's Weapon (a Tuning Data Weapon name). */
  readonly weapon: string;
  /** Dev mode only (`devAutopilot`): in a Run, the player's Fighter on the Delver pilot, the local Intents ignored. */
  readonly autopilot?: boolean;
  /** Dev mode only (`devImmortal`): every living Team 0 Fighter is set back to its max HP after each Tick (a playtest harness; no rule or Tuning changes). */
  readonly immortal?: boolean;
  /** Dev mode only (`devRunXp`): a Run starts with this much XP earned (a playtest harness, applied once to the start state). */
  readonly xp?: number;
  /** Dev mode only (`devRunXp`): the player's Fighter starts by the start Floor's first Rest fire, when it has one. */
  readonly atFire?: boolean;
  /** Dev mode only (`devRunXp`, docs/plans/prisoner.md): the player's Fighter starts in front of the start Floor's cage, facing it, when it has one. */
  readonly atCage?: boolean;
  readonly atMirror?: boolean;
  /** Dev mode only (`devRunXp`, docs/plans/delver-giants.md): the player's Fighter starts GIANT_VIEW m in front of the start Floor's giant, facing it, when it has one. */
  readonly atGiant?: boolean;
}

/** How far (m) from the giant `atGiant` stands the player. */
const GIANT_VIEW = 8;

/** `match` (a Delver Run's start) with `xp` XP earned and Fighter `me` by the Floor's first fire, or in front of its cage, its magic mirror or its giant, as asked. Playtest only. */
export function withRunStart(tuning: TuningData, match: MatchState, me: number, xp: number | undefined, atFire: boolean | undefined, atCage?: boolean, atGiant?: boolean, atMirror?: boolean): MatchState {
  let m = match;
  if (m.delver && xp !== undefined) m = { ...m, delver: { ...m.delver, xp } };
  const fire = atFire && m.delver ? floorOf(tuning, m.duel.arena)?.plan.markers.fires[0] : undefined;
  if (fire) m = { ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === me ? { ...f, position: { x: fire.x + 1.5, z: fire.z }, y: fire.y } : f)) } };
  const cage = atCage && m.delver ? floorOf(tuning, m.duel.arena)?.plan.markers.prisoners?.[0] : undefined;
  if (cage) {
    // A metre past the cage's exit, facing the cage.
    const out = cageExit(cage);
    const at = { x: out.position.x + Math.sin(out.facing), z: out.position.z + Math.cos(out.facing) };
    m = { ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === me ? { ...f, position: at, y: cage.exit.y, facing: out.facing + Math.PI } : f)) } };
  }
  const mirror = atMirror && m.delver ? floorOf(tuning, m.duel.arena)?.plan.markers.mirror : undefined;
  if (mirror) {
    // The whole party a step short of its zone, facing it.
    const { at, out, along } = glassOf(mirror);
    const party = m.config.teams.length;
    const away = MIRROR_ZONE_GAP + MIRROR_ZONE_DEEP + 0.6;
    const stand = (i: number) => ({ x: at.x + out.x * away + along.x * 1.2 * (i - (party - 1) / 2), z: at.z + out.z * away + along.z * 1.2 * (i - (party - 1) / 2) });
    m = { ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i < party ? { ...f, position: stand(i), y: mirror.y, facing: Math.atan2(-out.x, -out.z) } : f)) } };
  }
  const crowd = atGiant && m.delver ? m.duel.crowd : undefined;
  const giant = crowd ? crowd.sizeHeight.findIndex((_, i) => isGiant(soldierSize(crowd, i))) : -1;
  if (crowd && giant >= 0) {
    // GIANT_VIEW in front of it, else a way round it, else nearer: the first with floor (it may face lava or a drop).
    const arena = arenaOf(arenaTuning(tuning, m.duel.arena), m.duel.arena);
    const [x, z, facing] = [crowd.x[giant]!, crowd.z[giant]!, crowd.heading[giant]!];
    const y = surfaceHeight(arena, crowd.surface[giant]!, x, z);
    for (let k = 0; k < 8 * (GIANT_VIEW - 2); k++) {
      const way = facing + ((k % 8) * Math.PI) / 4;
      const d = GIANT_VIEW - Math.floor(k / 8);
      const at = { x: x + Math.sin(way) * d, z: z + Math.cos(way) * d };
      const ground = groundBelow(arena, at.x, at.z, y + tuning.fall.stepUp);
      if (!ground || Math.abs(ground.y - y) > tuning.fall.stepUp || deadlyGround(arena, at.x, at.z, ground.y)) continue;
      m = { ...m, duel: { ...m.duel, fighters: m.duel.fighters.map((f, i) => (i === me ? { ...f, position: at, y: ground.y, facing: way + Math.PI } : f)) } };
      break;
    }
  }
  return m;
}

/** `match` with every living Team 0 Fighter of its Duel at its max HP (the fallen and the Soldiers untouched). Playtest only. */
export function withImmortalParty(match: MatchState): MatchState {
  const fighters = match.duel.fighters;
  if (!fighters.some((f) => f.team === 0 && f.death === undefined && f.hp < f.maxHp && inDuel(f))) return match;
  return { ...match, duel: { ...match.duel, fighters: fighters.map((f) => (f.team === 0 && f.death === undefined && f.hp < f.maxHp && inDuel(f) ? { ...f, hp: f.maxHp } : f)) } };
}

/**
 * `match` with the Weapon of Fighter `me`, or of the nearest enemy that has its own in hand, struck away as a blow does (`disarmFighter`), its
 * event with the Tick's own so the effects play. The same Match when there is none to strike. Playtest only.
 */
export function withDisarm(tuning: TuningData, match: MatchState, me: number, whose: 'own' | 'enemy'): MatchState {
  const { duel } = match;
  const self = duel.fighters[me];
  if (!self) return match;
  let target = whose === 'own' ? me : -1;
  if (whose === 'enemy') {
    let nearest = Infinity;
    duel.fighters.forEach((f, i) => {
      const d = Math.hypot(f.position.x - self.position.x, f.position.z - self.position.z);
      if (f.team !== self.team && canBeDisarmed(f) && d < nearest) [target, nearest] = [i, d];
    });
  }
  if (target < 0 || !canBeDisarmed(duel.fighters[target]!)) return match;
  const t = arenaTuning(tuning, duel.arena);
  const events: SimEvent[] = [];
  const struck = disarmFighter(duel.fighters, target, me, duel.tick, arenaOf(t, duel.arena), t, (e) => events.push(e));
  return { ...match, duel: { ...duel, fighters: duel.fighters.map((f, i) => (i === target ? struck : f)), events: [...duel.events, ...events] } };
}

/** `match` with Fighter `me`'s Rage full; the same Match when it has no meter. Playtest only. */
export function withFullRage(tuning: TuningData, match: MatchState, me: number): MatchState {
  const { duel } = match;
  if (!duel.fighters[me]?.rage) return match;
  return { ...match, duel: { ...duel, fighters: duel.fighters.map((f, i) => (i === me ? { ...f, rage: { ...f.rage!, points: tuning.rage.max } } : f)) } };
}

/**
 * A Player vs AI Match stepped locally: the player drives their slot of the Lineup, an AI Controller every other (in a
 * Gauntlet, the party's Ally AIs and the Pool AIs, `lineupAis`). Throws on an invalid Lineup.
 */
export function playerVsAi(tuning: TuningData, options: PlayerVsAiOptions): MatchDriver {
  const { lineup, weapon, autopilot, immortal, xp, atFire, atCage, atGiant, atMirror, ...matchOptions } = options;
  const format = matchOptions.format ?? 'Duels';
  checkLineup(tuning, lineup, 1, format);
  const me = playerFighter(lineup, 0);
  // A Run's traitor (the player on Team 1, docs/plans/delver.md, Stage 8a) drives its own Pool slot past the party's: Lineup index = Fighter
  // index, as in a Rollback session. `lineupAis` gives that slot a Pool AI, so the player's Controller replaces it there.
  const traitor = format === 'Gauntlet' && lineup[me]!.team === 1;
  const match = withRunStart(tuning, createMatch(tuning, lineupMatch(tuning, lineup, [weapon], matchOptions)), me, xp, atFire, atCage, atGiant, atMirror);
  prepareAi(tuning, match.duel);
  const pilot = autopilot && format === 'Gauntlet' ? (traitor ? createTraitorPilot(tuning, 'Hard') : createDelverPilot(tuning, 'Hard')) : undefined;
  return steppedHere(tuning, match, me, lineup, (local) => lineupAis(tuning, lineup, format, matchOptions).map((ai, i) => (i === me ? (pilot ?? local) : ai ?? local)), immortal ? withImmortalParty : undefined);
}

/**
 * A Match stepped here, from `match`: `controllersOf` gives every Fighter's Controller, the local Player's (Fighter `me`, or its slot) `local`: the Local Controller's
 * Intent, sampled by the game loop and handed to `tick`. `after`: done to each Tick's Match (playtest only).
 */
function steppedHere(tuning: TuningData, match: MatchState, me: number, lineup: Lineup, controllersOf: (local: Controller) => Controller[], after?: (match: MatchState) => MatchState): MatchDriver {
  let pending: Intent | null = null;
  /** The Weapon the dev key strikes away with the next Tick, whose events are then heard and seen as any Tick's. */
  let strike: 'own' | 'enemy' | null = null;
  let rage = false;
  const controllers = controllersOf({ intent: () => pending! });
  return {
    localFighter: me,
    lineup,
    get state() {
      return match;
    },
    tick(localIntent) {
      pending = localIntent;
      match = stepMatchWith(match, controllers, tuning);
      if (after) match = after(match);
      if (strike) match = withDisarm(tuning, match, me, strike);
      if (rage) match = withFullRage(tuning, match, me);
      rage = false;
      strike = null;
      return { advanced: true };
    },
    strikeWeapon(whose) {
      strike = whose;
    },
    fillRage() {
      rage = true;
    },
  };
}

/** A Battle's Player: their Weapon (kept until their Fighter falls), their Team (default 0), the Battle's seed (its armies, and the open field's hills) and its Battlefield (default the open field of the seed). */
export interface PlayerInBattleOptions {
  readonly weapon: string;
  readonly seed: number;
  readonly arena?: string;
  readonly team?: 0 | 1;
  /** The Player's Size (default: the standard body), kept through every Soldier they take over. */
  readonly size?: Size;
  /** Dev mode and tests: the Player's slot on this Controller (e.g. a Battle autopilot), the local Intents ignored. */
  readonly pilot?: Controller;
}

/**
 * A Battle stepped locally (docs/plans/big-battle.md, Stage 5): the local player drives the Fighter Pool's slot 0 (their own
 * Fighter, then each Soldier they take over), a Pool AI every other slot.
 */
export function playerInBattle(tuning: TuningData, options: PlayerInBattleOptions): MatchDriver {
  const team = options.team ?? 0;
  const match = createMatch(tuning, { format: 'Battle', bestOf: 1, seed: options.seed, ...(options.arena ? { arena: options.arena } : {}), teams: [team], metered: [0], weapons: [options.weapon], ...(options.size ? { sizes: [options.size] } : {}) });
  const lineup: Lineup = [{ team, pilot: { kind: 'Player', player: 0 }, ...(options.size ? { size: options.size } : {}) }];
  return steppedHere(tuning, match, 0, lineup, (local) => poolControllers(tuning, [options.pilot ?? local]));
}
