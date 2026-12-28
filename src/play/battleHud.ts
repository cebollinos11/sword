/**
 * What the HUD (`hud.ts`) shows of a Battle (docs/plans/big-battle.md, Stage 5; docs/plans/battle-objectives.md, Stage 2b), over what it shows of
 * every Match: each army's Tickets (and, under them, its Soldiers against the Rout threshold) and what the Player's army is doing
 * ("your army is attacking B") in the top centre (`BattlePanel`), the Player's status under their HP bar (`battleStatusLine`), the
 * choice of Troop while they lie fallen (`troopCards`) and the results. Render only: it reads the Match state each frame.
 */
import {
  battlefieldOf,
  canChooseTroop,
  crowdAlive,
  inDuel,
  owned,
  RESPAWN,
  secondsToTicks,
  TICK_SECONDS,
  type BattlePlayer,
  type CrowdState,
  type MapObjective,
  type MatchState,
  type SimState,
  takeoverTroops,
} from '../sim';
import { startingTickets, type BattleTuning } from '../tuning';
import { runTime } from './statsText';
import type { TroopCard } from './troopChoice';
import { objectiveLetter } from '../render/objectiveMarks';

/** One army's strength: its Tickets (and their share of the start), Soldiers living (and their share of the army), and whether it has routed. */
export interface ArmyStrength {
  readonly tickets: number;
  readonly ticketShare: number;
  readonly alive: number;
  readonly share: number;
  readonly routed: boolean;
}

/** Each army's strength, [Team 0, Team 1]. */
export function armyStrengths(crowd: CrowdState, battle: BattleTuning): [ArmyStrength, ArmyStrength] {
  const alive = crowdAlive(crowd);
  const start = startingTickets(battle);
  const of = (team: 0 | 1): ArmyStrength => {
    const tickets = Math.ceil(crowd.tickets[team]!);
    return { tickets, ticketShare: Math.min(1, tickets / start), alive: alive[team], share: alive[team] / battle.armySize, routed: crowd.rout?.team === team };
  };
  return [of(0), of(1)];
}

/** What an Objective is called to Team `team`: its letter, or, for a Home Objective, whose it is. */
export function objectiveName(site: MapObjective, team: number): string {
  return objectiveLetter(site) === 'H' ? (site.owner === team ? 'your Home' : 'the enemy Home') : site.id;
}

/**
 * What Team `team`'s army is doing, for the HUD's line (flavour only): the Objective most of its Squads are sent to, as "attacking B" or
 * "defending your Home", then the next most, if any; "regrouping" when none is on its way. Squads that are empty, falling back or
 * awaiting Orders count for nothing. A tie goes to the lower Objective. It attacks what it does not own and defends what it does.
 */
export function armyPlan(crowd: CrowdState, sites: readonly MapObjective[], team: number): string {
  const s = crowd.squads;
  const sent = sites.map(() => 0);
  for (let q = 0; q < s.team.length; q++) {
    if (s.team[q] !== team || s.living[q] === 0 || s.fall[q] || s.order[q] === RESPAWN || s.target[q]! >= sites.length) continue;
    sent[s.target[q]!]!++;
  }
  const ranked = sent.flatMap((n, k) => (n > 0 ? [k] : [])).sort((a, b) => sent[b]! - sent[a]! || a - b);
  if (ranked.length === 0) return 'regrouping';
  const phrase = (k: number) => `${crowd.objectives.owner[k] === team ? 'defending' : 'attacking'} ${objectiveName(sites[k]!, team)}`;
  return ranked.length === 1 ? phrase(ranked[0]!) : `${phrase(ranked[0]!)} and ${phrase(ranked[1]!)}`;
}

/** Where the Player stands: fighting (their own Fighter or a Soldier), fallen (about to take over an ally), or out (their army has no Soldier left). */
export type PlayerStatus = 'Fighting' | 'Fallen' | 'Out';

export function playerStatus(state: SimState, me: number): PlayerStatus {
  const f = state.fighters[me];
  if (!f || inDuel(f)) return 'Fighting';
  const crowd = state.crowd;
  return crowd && crowdAlive(crowd)[f.team as 0 | 1] > 0 ? 'Fallen' : 'Out';
}

/** Where a fallen Player is in coming back: watching where they fell, or flying to the Soldier they will take over. */
export type TakeoverPhase = 'Watch' | 'Fly';

/**
 * Fallen Player `me`'s way back, `alpha` of the way from this Tick to the next: how long (s) until they take over an ally
 * (`battle.takeover.seconds` after the fall), which phase they are in (watching until `takeover.pickSeconds`, then flying to the
 * Soldier), and how far through that phase (0 to 1). Null unless they lie fallen and still play. Read from the state (the
 * Simulation decides).
 */
export function takeoverCountdown(state: SimState, me: number, battle: BattleTuning, alpha = 0): { seconds: number; phase: TakeoverPhase; progress: number } | null {
  const f = state.fighters[me];
  const record = state.crowd?.players[me];
  if (!f?.death || !record || record.away || playerStatus(state, me) !== 'Fallen') return null;
  const take = secondsToTicks(battle.takeover.seconds);
  const pick = Math.min(take, secondsToTicks(battle.takeover.pickSeconds));
  const since = Math.min(take, state.tick + alpha - f.death.tick);
  const seconds = (take - since) * TICK_SECONDS;
  if (since < pick) return { seconds, phase: 'Watch', progress: pick > 0 ? since / pick : 1 };
  return { seconds, phase: 'Fly', progress: take > pick ? (since - pick) / (take - pick) : 1 };
}

/**
 * The Troop choice a key asks for while a fallen Player chooses (Intent `troop`): Digit1 to the number of Troops (at most 9) pick a Troop
 * (its index in `battle.troops`), Digit0 whichever ally is nearest a spawn (-1); undefined for any other key.
 */
export function troopKey(code: string, troops: number): number | undefined {
  const m = /^(?:Digit|Numpad)([0-9])$/.exec(code);
  if (!m) return undefined;
  const n = Number(m[1]);
  if (n === 0) return -1;
  return n <= Math.min(9, troops) ? n - 1 : undefined;
}

/** The Troop choice fallen Player `me` sees (the Troops, then "Nearest"), or null while it cannot choose (`canChooseTroop`). */
export function troopCards(state: SimState, me: number, battle: BattleTuning): TroopCard[] | null {
  if (!canChooseTroop(state, me, battle) || playerStatus(state, me) !== 'Fallen') return null;
  const chosen = state.crowd!.players[me]!.troop ?? -1;
  const left = takeoverTroops(state, me, battle);
  const cards: TroopCard[] = battle.troops.slice(0, 9).map((t, k) => ({ key: String(k + 1), troop: k, name: t.name, left: left[k] ?? 0, chosen: chosen === k }));
  cards.push({ key: '0', troop: -1, name: 'Nearest', left: left.reduce((a, b) => a + b, 0), chosen: chosen < 0 });
  return cards;
}

/** The Player's record in a Battle (none outside one). */
export function playerRecord(state: SimState, me: number): BattlePlayer | null {
  return state.crowd?.players[me] ?? null;
}

/** A finished Battle as the results screen tells it. */
export interface BattleResult {
  readonly victory: boolean;
  /** The winning army: 0 yellow, 1 blue. */
  readonly winner: number;
  readonly kills: number;
  readonly taken: number;
  /** Each army's Soldiers left standing. */
  readonly left: readonly [number, number];
  /** Each army's Tickets left, and the Objectives each holds at the end. */
  readonly tickets: readonly [number, number];
  readonly held: readonly [number, number];
  readonly seconds: number;
}

/** The result of a Battle that is over, from Fighter `me`'s side, or null while it goes on. */
export function battleResult(match: MatchState, me: number): BattleResult | null {
  if (match.status.status !== 'Over' || !match.duel.crowd) return null;
  const team = match.config.teams[me] ?? 0;
  const record = playerRecord(match.duel, me);
  return {
    victory: match.status.winner === team,
    winner: match.status.winner,
    kills: record?.kills ?? 0,
    taken: record?.taken ?? 0,
    left: crowdAlive(match.duel.crowd),
    tickets: [Math.ceil(match.duel.crowd.tickets[0]!), Math.ceil(match.duel.crowd.tickets[1]!)],
    held: [owned(match.duel.crowd.objectives, 0), owned(match.duel.crowd.objectives, 1)],
    seconds: match.status.tick * TICK_SECONDS,
  };
}

export const ARMY_NAMES = ['yellow', 'blue'] as const;

/**
 * What each Player has (a name, a Body), by Fighter slot: a Battle's Lineup names only its Players, so slot k is Lineup entry k, whose
 * Player number says which of the Lobby's `perPlayer` entries it is. The Lobby's Lineup orders the Fighters Team by Team, so a Player's
 * number and slot differ whenever Team 1's Player sits before Team 0's in the Members' order (the host on Team 2, say).
 */
export function playersBySlot<T>(lineup: readonly { readonly pilot: { readonly kind: string; readonly player?: number } }[], perPlayer: readonly T[]): (T | undefined)[] {
  return lineup.map((slot) => (slot.pilot.kind === 'Player' ? perPlayer[slot.pilot.player!] : undefined));
}

/** One line for the Lobby after a Battle. */
export function battleResultLine(r: BattleResult): string {
  return `${r.victory ? 'Victory' : 'Defeat'}: the ${ARMY_NAMES[r.winner]} army won · ${r.tickets[0]} v ${r.tickets[1]} Tickets · ${r.kills} ${r.kills === 1 ? 'kill' : 'kills'} · ${r.taken} ${r.taken === 1 ? 'soldier' : 'soldiers'} taken over`;
}

/** The rows of the results screen for a Battle (`Hud.showResults`). */
export function battleResultRows(r: BattleResult): (readonly [string, string])[] {
  const both = ([yellow, blue]: readonly [number, number]) => `${yellow} yellow · ${blue} blue`;
  return [
    ['Winner', `the ${ARMY_NAMES[r.winner]} army`],
    ['Your kills', String(r.kills)],
    ['Soldiers taken over', String(r.taken)],
    ['Tickets left', both(r.tickets)],
    ['Objectives held', both(r.held)],
    ['Left standing', both(r.left)],
    ['Battle time', runTime(r.seconds)],
  ];
}

/** The line under the Player's HP bar: who they fight as and their kills, or that they have fallen or are out. */
export function battleStatusLine(state: SimState, me: number, battle: BattleTuning): string {
  const status = playerStatus(state, me);
  if (status === 'Out') return 'Out: your army has no soldiers left';
  if (status === 'Fallen') {
    const countdown = takeoverCountdown(state, me, battle);
    return countdown ? `Fallen: back in the fight in ${Math.ceil(countdown.seconds)} s` : 'Fallen: taking over a soldier…';
  }
  const record = playerRecord(state, me);
  const kills = `${record?.kills ?? 0} ${record?.kills === 1 ? 'kill' : 'kills'}`;
  return record && record.soldier >= 0 ? `Fighting as a soldier · ${kills}` : kills;
}

let sites: { readonly battle: BattleTuning; readonly arena: string; readonly objectives: readonly MapObjective[] } | null = null;

/** The Objectives of Battlefield `arena`, found once while it is played (a Battlefield never changes). */
export function battleSites(battle: BattleTuning, arena: string): readonly MapObjective[] {
  if (sites?.battle !== battle || sites.arena !== arena) sites = { battle, arena, objectives: battlefieldOf(battle, arena)?.objectives ?? [] };
  return sites.objectives;
}

export const BATTLE_HUD_CSS = `
.battle-armies { width: min(26rem, 44vw); display: flex; flex-direction: column; gap: 0.3rem; }
.battle-armies[hidden] { display: none; }
.battle-army { position: relative; height: 1.3rem; background: #0d0a14; border: calc(var(--px) * 2) solid #000; box-shadow: 0 0 0 var(--px) #f3e6c8; overflow: hidden; }
.battle-army-fill { position: absolute; inset: 0 auto 0 0; background: var(--army); background-image: repeating-linear-gradient(90deg, transparent 0 calc(var(--px) * 5), #0006 calc(var(--px) * 5) calc(var(--px) * 6)); transition: width 200ms steps(4, end); }
.battle-army.routed .battle-army-fill { opacity: 0.45; }
.battle-army-men { position: absolute; inset: auto 0 0 0; height: calc(var(--px) * 2); background: #0008; }
.battle-army-men-fill { position: absolute; inset: 0 auto 0 0; background: #fffc; transition: width 200ms steps(4, end); }
.battle-army-rout { position: absolute; top: -2px; bottom: -2px; width: var(--px); background: #fff; }
.battle-army-label { position: absolute; inset: 0; padding: 0 0.4rem; font-size: 1.1rem; line-height: 1.2rem; white-space: nowrap; text-shadow: var(--px) var(--px) 0 #000; display: flex; justify-content: space-between; font-variant-numeric: tabular-nums; }
.battle-plan { font-size: 1.1rem; }
.hud-status { flex: 0 0 100%; box-sizing: border-box; padding-left: 5rem; margin-top: calc(var(--px) * 2); font-size: 1.05rem; line-height: 1.1; text-shadow: var(--px) var(--px) 0 #000; }
@media (max-width: 640px) { .battle-armies { width: 100%; } .battle-army-label { padding: 0 0.2rem; font-size: 1rem; } .battle-army-count i { display: none; } .hud-status { padding-left: 0; } }
`;

/** Each army's Tickets and Soldiers, and what the Player's army is doing: the HUD's top centre in a Battle. */
export class BattlePanel {
  readonly root = document.createElement('div');
  private readonly armies: { bar: HTMLElement; fill: HTMLElement; men: HTMLElement; label: HTMLElement; tickets: HTMLElement; soldiers: HTMLElement }[] = [];
  private readonly plan = document.createElement('div');

  constructor() {
    this.root.className = 'battle-armies';
    this.root.hidden = true;
    const box = (name: string, tag = 'div') => Object.assign(document.createElement(tag), { className: name });
    for (let team = 0; team < 2; team++) {
      const bar = box('battle-army');
      const fill = box('battle-army-fill');
      // Under the Tickets, a thin strip of the army's Soldiers; its mark is the Rout threshold, which bites only once the Tickets are gone.
      const strip = box('battle-army-men');
      const men = box('battle-army-men-fill');
      const rout = box('battle-army-rout');
      rout.title = 'Rout: an army with no Tickets left breaks when its Soldiers fall below this';
      strip.append(men, rout);
      const text = box('battle-army-label');
      const label = box('', 'span');
      const count = box('battle-army-count', 'span');
      const tickets = box('', 'span');
      const soldiers = box('', 'i');
      soldiers.style.fontStyle = 'normal';
      count.append(tickets, soldiers);
      text.append(label, count);
      bar.append(fill, strip, text);
      this.root.append(bar);
      this.armies.push({ bar, fill, men, label, tickets, soldiers });
    }
    this.plan.className = 'battle-plan';
    this.root.append(this.plan);
  }

  /** Redraw from a Battle's `match`, seen from `myTeam`'s side; hidden for null. */
  update(match: MatchState | null, battle: BattleTuning, myTeam: number): void {
    const crowd = match?.duel.crowd;
    this.root.hidden = !crowd;
    if (!crowd) return;
    armyStrengths(crowd, battle).forEach((a, team) => {
      const row = this.armies[team]!;
      row.bar.style.setProperty('--army', `#${battle.soldier.colours[team]!.toString(16).padStart(6, '0')}`);
      row.bar.querySelector<HTMLElement>('.battle-army-rout')!.style.left = `${battle.rout.threshold * 100}%`;
      row.fill.style.width = `${(a.ticketShare * 100).toFixed(1)}%`;
      row.men.style.width = `${(a.share * 100).toFixed(1)}%`;
      row.bar.classList.toggle('routed', a.routed);
      row.label.textContent = `${team === myTeam ? 'Your army' : 'Enemy'}${a.routed ? ' · routed' : a.tickets <= 0 ? ' · last men' : ''}`;
      row.tickets.textContent = String(a.tickets);
      // (Left out on a narrow screen.)
      row.soldiers.textContent = ` ${a.tickets === 1 ? 'Ticket' : 'Tickets'} · ${a.alive} soldiers`;
    });
    this.plan.textContent = crowd.rout ? '' : `Your army is ${armyPlan(crowd, battleSites(battle, match.arena), myTeam)}`;
  }
}
