import { itemName } from './loot';
import { beforeMirror, mirrorBlocked, companionSlot, poiseLeft, poiseOf, slotSizes, descendTicks, fireAt, gateOpen, inDuel, inStairs, presentPlayers, PRISONER_DIFFICULTY, runPlayers, secondsToTicks, stairsBlocked, stairsCounters, TICK_SECONDS, traitorOf, upgradeRank, xpSpent, type FighterState, type Item, type MatchState, type SimEvent } from '../sim';
import { arenaTuning, floorOf, floorTroops } from '../sim/delver';
import { BOSS } from '../sim/warband';
import { isBossFloor, tierOf } from '../sim/delver/troops';
import { throwableTuning, type DelverTuning, type ThrowableLook, type TuningData } from '../tuning';
import type { Lineup } from '../controllers';
import type { Ping } from '../net';
import { fighterColours } from '../render/fighterView';
import { Minimap } from '../render/minimap';
import { pickupLabels, type PickupView } from '../render/pickupView';
import { setGrade } from './gradeLook';
import { delverMapStatus, viewReveal } from './floorMap';
import { FloorMapView } from './floorMapView';
import { iconSpan } from './dom';
import { itemIcon, specialIcon, upgradeIcon, weaponIcon } from './icons';
import { ammoWords, BELT_KEY_LABELS, itemLabel, itemSpecial, hpLeftWords, pickupInfoLines, TRAIT_LINE } from './inventoryView';
import { daggerCapacity, playerName, type RunBuild } from './runBuilds';
import { disarmedLine, showLine } from './disarmedLine';
import { ChargeRing } from './chargeRing';
import { FormBar } from './formBar';
import { RageBar } from './rageBar';
import { runTime, statsText } from './statsText';
import { BattlePanel, battleSites, battleStatusLine } from './battleHud';
import { ensurePlayStyles } from './styles';

export { runTime, statsText } from './statsText';

/** What the HUD needs to know about whose eyes it shows the Match through. */
export interface HudView {
  /** The local player's Fighter (-1 while unknown: then team 0 is shown on the left). */
  readonly localFighter: number;
  /** Who fights, for the labels (null while unknown). */
  readonly lineup: Lineup | null;
  /** Round-trip time, split into network and CPU (a guest's to the host, the host's to its slowest guest); null offline or until measured. */
  readonly ping?: Ping | null;
  /** Each Player's name (index = Player number), from the Lobby. */
  readonly names?: readonly string[] | null;
  /** The Tuning Data the Match is played with, when not the HUD's own (a Run with knobs: its enemies' difficulties). */
  readonly tuning?: TuningData;
  /** How the pickups are drawn this frame (`pickupViews`): the one labelled shows its name. Absent: none. */
  readonly pickups?: readonly PickupView[];
  /** Where a point of the Arena is drawn on screen (CSS px from the top left), or null when it is behind the camera: for the pickup labels. */
  readonly project?: (p: { readonly x: number; readonly y: number; readonly z: number }) => { readonly x: number; readonly y: number } | null;
  /** The party's other Players carry name tags whose line shows their HP (an online Delver Run): they get no HP bar (`hudBarFighters`). */
  readonly tagged?: boolean;
}

/** What the results screen shows at a Run's end. */
export interface RunResult {
  readonly victory: boolean;
  readonly floors: number;
  /** The Bosses beaten (`RunEnd.bosses`) of `bossTotal` (the tiers with a Boss); absent in a Run whose Tuning has no Boss: no Bosses part is shown. */
  readonly bosses?: number;
  readonly bossTotal?: number;
  /** The Floor the party reached (1-based; the last Floor's, in a Victory): "Floors reached". */
  readonly reached: number;
  /** The Warbands beaten (`RunEnd.warbands`). */
  readonly warbands: number;
  /** Run time, seconds (from `run.startTick` to the Tick it ended). */
  readonly seconds: number;
  readonly seed: number;
  /** Each Player's build at the Run's end (`runBuilds`), under the numbers; absent or empty: none shown. */
  readonly builds?: readonly RunBuild[];
  /** Each Player's stats (`RunState.stats`), a table under the numbers; absent or empty: none shown. */
  readonly players?: readonly PlayerResult[];
  /** A Delver Run's traitors (docs/plans/delver.md, Stage 8a): each one's name, deaths and Player kills, a table under the Players'; absent or empty: none shown. */
  readonly traitors?: readonly TraitorResult[];
}

/** What the results screen shows, whatever the Match: its verdict and its rows, then a Run's tables and builds (`runResultsView`, `battleResultRows`). */
export interface ResultsView {
  readonly victory: boolean;
  readonly rows: readonly (readonly [string, string])[];
  readonly tables?: readonly ResultTable[];
  readonly builds?: readonly RunBuild[];
}

/** A Run's end on the results screen: Floors reached, Warbands and Bosses beaten, the Run time and the Run seed (to replay or share), each Player's stats and build. */
export function runResultsView(r: RunResult): ResultsView {
  return {
    victory: r.victory,
    rows: [
      ['Floors reached', `${r.reached} / ${r.floors}`],
      ['Warbands beaten', String(r.warbands)],
      ...(r.bosses === undefined || r.bossTotal === undefined ? [] : [['Bosses', `${r.bosses} / ${r.bossTotal}`] as const]),
      ['Run time', runTime(r.seconds)],
      ['Run seed', String(r.seed)],
    ],
    tables: resultTables(r),
    ...(r.builds && { builds: r.builds }),
  };
}

/** One Player's line in a Delver Run's results table. */
export interface PlayerResult {
  readonly name: string;
  readonly kills: number;
  readonly bosses: number;
  readonly revived: number;
  readonly friendlyHits: number;
}

/** One traitor's line on a Delver Run's results screen. */
export interface TraitorResult {
  readonly name: string;
  readonly kills: number;
  readonly deaths: number;
}

/** Each Player's stats so far (`RunState.stats`), in Player order, named by `nameOf`; empty outside a Delver Run. */
export function playerResults(match: MatchState, nameOf: (fighter: number) => string): PlayerResult[] {
  const stats = match.delver?.stats;
  if (!stats) return [];
  return [...runPlayers(match.config)]
    .sort((a, b) => a - b)
    .flatMap((i) => (stats[i] ? [{ name: nameOf(i), ...stats[i]! }] : []));
}

/** A results table as a `<table>` (`hud-results-table`). */
function tableEl(t: ResultTable): HTMLTableElement {
  const table = document.createElement('table');
  table.className = 'hud-results-table';
  const head = table.createTHead().insertRow();
  for (const h of t.head) head.append(Object.assign(document.createElement('th'), { textContent: h }));
  const body = table.createTBody();
  for (const [name, ...counts] of t.rows) {
    const row = body.insertRow();
    row.insertCell().textContent = name;
    for (const n of counts) row.insertCell().textContent = String(n);
  }
  return table;
}

/** The results tables (`resultTables`): a head row of column names, then one row per name. */
export interface ResultTable {
  readonly head: readonly string[];
  readonly rows: readonly (readonly [string, ...number[]])[];
}

/** A Run's results tables: the Players' (Enemies killed, Bosses killed, Times revived, Friendly hits), then the traitors' (Deaths, Player kills); a table with no rows is left out. */
export function resultTables(r: Pick<RunResult, 'players' | 'traitors'>): ResultTable[] {
  const out: ResultTable[] = [];
  if (r.players?.length) out.push({ head: ['', 'Enemies killed', 'Bosses killed', 'Times revived', 'Friendly hits'], rows: r.players.map((p) => [p.name, p.kills, p.bosses, p.revived, p.friendlyHits] as const) });
  if (r.traitors?.length) out.push({ head: ['Traitor', 'Deaths', 'Player kills'], rows: r.traitors.map((t) => [t.name, t.deaths, t.kills] as const) });
  return out;
}

/**
 * What a watching traitor reads (docs/plans/delver.md, Stage 8a): the seconds until it takes over a Soldier, or that it is looking for one;
 * null for anyone else, and for a traitor whose Fighter is in the Duel (or who left). Render only.
 */
export function traitorWatchLine(match: MatchState, me: number): string | null {
  const j = traitorOf(match.config, me);
  const record = j >= 0 ? match.delver?.traitors?.[j] : undefined;
  const f = match.duel.fighters[me];
  if (!record || record.away || !f || (inDuel(f) && !f.death) || match.status.status === 'Over') return null;
  const seconds = Math.ceil((record.next - match.duel.tick) * TICK_SECONDS);
  return seconds > 0 ? `Taking over a Soldier in ${seconds} s` : 'Looking for a Soldier out of sight…';
}

/**
 * The HP a bar shows: rounded up, so a Fighter still standing never reads 0. Rounded to a millionth first, so a max HP
 * scaled by depth (100 × 1.1 = 110.00000000000001) reads 110, not 111.
 */
export function hpText(hp: number): string {
  return String(Math.ceil(Math.round(Math.max(0, hp) * 1e6) / 1e6));
}

/**
 * A Delver Run's line under the top of the screen: `Floor 2 of tier 1 (2 / 9)`, and `Boss Floor` after it on a Boss Floor (the last of a tier
 * that has a Boss), then the local Player's XP balance when given (`xpBalance`, docs/plans/delver-xp.md). `floor` is 1-based, the Floors of a tier `delver.floorsPerTier`.
 */
export function delverScore(delver: DelverTuning, floor: number, floors: number, xp?: number): string {
  const inTier = ((floor - 1) % delver.floorsPerTier) + 1;
  const line = `Floor ${inTier} of tier ${tierOf(delver, floor)} (${floor} / ${floors})`;
  const boss = isBossFloor(delver, floor) ? `${line} · Boss Floor` : line;
  return xp === undefined ? boss : `${boss} · ${Math.floor(xp)} XP`;
}

/**
 * Player Fighter `me`'s XP balance in a Delver Run (docs/plans/delver-xp.md): the party's XP (`RunState.xp`) less what it spent on Upgrades (`xpSpent`).
 * Undefined outside a Run, for a Fighter with no inventory (a traitor's) and for an AI ally, which earns and spends nothing.
 */
export function xpBalance(match: MatchState, tuning: Pick<TuningData, 'upgrades'>, me: number): number | undefined {
  const inv = match.duel.fighters[me]?.inventory;
  return match.delver && inv && runPlayers(match.config).includes(me) ? Math.max(0, match.delver.xp - xpSpent(tuning, inv)) : undefined;
}

/**
 * Whether the HUD hints "I: spend XP": Player Fighter `me` is present, the Run Exploring, it stands at one of the Floor's fires (`fireAt`) and its
 * balance covers the next rank of some Upgrade not maxed. Not whether a buy would be accepted this Tick (it may be mid-Attack): the tab says that.
 */
export function canSpendXp(match: MatchState, tuning: TuningData, me: number): boolean {
  const run = match.delver;
  const f = match.duel.fighters[me];
  const inv = f?.inventory;
  if (!run || !f || !inv || run.phase !== 'Exploring' || !presentPlayers(match.config, run.away).includes(me)) return false;
  const plan = floorOf(tuning, match.duel.arena)?.plan;
  if (!plan || fireAt(plan, f, tuning.delver.fireRadius) < 0) return false;
  const balance = run.xp - xpSpent(tuning, inv);
  return tuning.upgrades.upgrades.some((u, k) => {
    const rank = upgradeRank(inv, k);
    return rank < u.costs.length && balance >= u.costs[rank]!;
  });
}

/** A results Build's XP line: what the party earned and what this Player left unspent. */
export const buildXpLine = (earned: number, left: number): string => `${Math.floor(earned)} XP earned · ${Math.floor(left)} unspent`;

/** The hint shown under the Floor line while `canSpendXp`. */
export const SPEND_XP_HINT = 'I: spend XP';

/** A Run's Bosses part of its results, "Bosses b / B", or none (a Tuning without a Boss). */
const bossesPart = (r: RunResult): string[] => (r.bosses === undefined || r.bossTotal === undefined ? [] : [`Bosses ${r.bosses} / ${r.bossTotal}`]);

/**
 * Why the Stairs do not count while the local Fighter `me` stands in their zone (docs/plans/delver.md, "Stairs: no cheese"): the gate shut (its Boss standing, its mirror not beaten, or its Exit Key not brought),
 * enemies on the party (`stairsBlocked`), or how many of the living party (`stairsCounters`) stand in it. null when `me` is not in the zone, the
 * Run is not Exploring, or nothing keeps them. Pure; render only.
 */
export function stairsHint(tuning: TuningData, match: MatchState, me: number): string | null {
  const run = match.delver;
  const crowd = match.duel.crowd;
  const self = match.duel.fighters[me];
  if (!run || !crowd || run.phase !== 'Exploring' || match.status.status !== 'InProgress' || !self || self.team !== 0 || !inDuel(self)) return null;
  const floor = floorOf(tuning, match.arena);
  if (!floor || !inStairs(floor.plan, self)) return null;
  if (!gateOpen(floor.plan, crowd, run.unlocked)) {
    // Shut: the mirror is not beaten (docs/plans/mirror.md), the Boss still stands, or its Exit Key (docs/plans/keys.md) is not with the party in the zone yet.
    if (floor.plan.markers.mirror && run.mirror?.phase !== 'Beaten') return 'The gate is sealed: break the magic mirror';
    const boss = crowd.warbands?.rank.indexOf(BOSS) ?? -1;
    return boss >= 0 && !run.wiped.includes(boss) ? 'The gate is sealed: beat the Boss' : 'Locked: the exit key is needed';
  }
  if (stairsBlocked(floor.plan, crowd, match.duel.fighters, arenaTuning(tuning, match.arena).battle, tuning.delver.stairsClear)) return 'Enemies near: the Stairs wait';
  const counting = stairsCounters(match.config, match.duel.fighters, run.away);
  const there = counting.filter((i) => inStairs(floor.plan, match.duel.fighters[i]!)).length;
  return there < counting.length ? `Waiting for the party (${there} / ${counting.length})` : null;
}

/**
 * What the local Fighter `me` is told in the Mirror Hall (docs/plans/mirror.md), or null: before the whole mirror, what it waits for (enemies near, or how
 * many of the living party stand in its zone); locked in with the Reflections, how many are left. Pure; render only.
 */
export function mirrorHint(tuning: TuningData, match: MatchState, me: number): string | null {
  const run = match.delver;
  const self = match.duel.fighters[me];
  if (!run || !match.duel.crowd || run.phase !== 'Exploring' || match.status.status !== 'InProgress' || !self) return null;
  const phase = run.mirror?.phase ?? 'Whole';
  if (phase === 'Burst') {
    const left = (run.mirror!.reflections ?? []).filter(({ slot }) => !match.duel.fighters[slot]!.death).length;
    return `The door is locked: ${left} ${left === 1 ? 'reflection' : 'reflections'} left`;
  }
  if (phase !== 'Whole' || self.team !== 0 || !inDuel(self)) return null;
  const plan = floorOf(tuning, match.arena)?.plan;
  const mirror = plan?.markers.mirror;
  if (!plan || !mirror || !beforeMirror(mirror, self)) return null;
  if (mirrorBlocked(plan, mirror, match.duel.crowd, match.duel.fighters)) return 'Enemies near: the mirror waits';
  const counting = stairsCounters(match.config, match.duel.fighters, run.away);
  const there = counting.filter((i) => beforeMirror(mirror, match.duel.fighters[i]!)).length;
  return there < counting.length ? `Waiting for the party (${there} / ${counting.length})` : 'The mirror stirs…';
}

/** A Run's end in one line (the Lobby's note after it): verdict, Floor reached, Warbands and Bosses beaten, time and seed. */
export function runResultLine(r: RunResult): string {
  return [r.victory ? 'Victory' : 'Defeat', `Floor ${r.reached} / ${r.floors}`, `Warbands ${r.warbands}`, ...bossesPart(r), runTime(r.seconds), `Run seed ${r.seed}`].join(' · ');
}

/**
 * How dark the screen is for the fade between Floors, 0 to 1: rising over `dungeon.fadeSeconds` once the Stairs are taken (`nextDuelTick` less
 * `descendTicks`), fully dark from the fade's last Tick through `delver.descendSeconds` (the Run's stats show), then falling over as long as the next Floor starts. 0 in Duels and on the Floor a Run starts on.
 */
export function floorFade(match: MatchState, tuning: TuningData): number {
  const first = match.delver?.startTick;
  if (first === undefined) return 0;
  const ticks = Math.max(1, secondsToTicks(tuning.dungeon.fadeSeconds));
  if (match.nextDuelTick !== null) return Math.min(1, Math.max(0, (descendTicks(tuning) - (match.nextDuelTick - match.tick) + 1) / ticks));
  // The Run's first Floor (Floor 1, or a dev start's deeper one) began on the Run's start Tick: no fade before it.
  if (match.tick - match.duel.tick <= first) return 0;
  return Math.max(0, 1 - match.duel.tick / ticks);
}

/** A Fighter's short HUD label: "You", the other human Player by name, an AI by difficulty, or an AI fighting as a Delver Troop by its Variant ("Ork (Skilled)"). */
export function fighterLabel(lineup: Lineup | null, fighter: number, me: number, names: readonly string[] | null | undefined): string {
  if (fighter === me) return 'You';
  const slot = lineup?.[fighter];
  const pilot = slot?.pilot;
  if (!pilot) return '';
  if (slot.troop) return slot.troop.variant;
  return pilot.kind === 'Player' ? (names?.[pilot.player] ?? `Player ${pilot.player + 1}`) : `${pilot.difficulty} AI`;
}

/** The Companion's bar's label (docs/plans/prisoner.md): an AI ally's, of its Troop's difficulty (its Expert Variant's, once it has fallen). */
function companionLabel(match: MatchState, tuning: TuningData): string {
  const c = match.delver?.companion;
  return `${(c && floorTroops(tuning.delver).troops[c.troop]?.difficulty) || PRISONER_DIFFICULTY} AI`;
}

/** The Team whose bars the HUD shows on the left for Fighter `me`: its Team; a Delver traitor's (docs/plans/delver.md, Stage 8a) is Team 1's. */
export function hudTeam(match: MatchState, me: number): number {
  const team = match.config.teams[me];
  if (team !== undefined) return team;
  return traitorOf(match.config, me) >= 0 ? (match.duel.fighters[me]?.team ?? 1) : 0;
}

/**
 * The Fighters with an HP bar for Fighter `me`, `me` first, then in Fighter order; none Benched: the Teams' slots, a Run's Companion
 * (docs/plans/prisoner.md) while its slot holds it, and a Delver traitor's own slot while it holds a Soldier (its Soldier's HP, its Throwables under it).
 * `tagged` (an online Delver Run): the party's other present Players have none, their name tags' line shows their HP; a party member (not a
 * traitor) still sees the AI allies' bars, as they carry no tag. In a Battle, `me` alone, whether it stands or has fallen: the other Players carry tags.
 */
export function hudBarFighters(match: MatchState, me: number, tagged = false): number[] {
  const { teams } = match.config;
  if (match.config.format === 'Battle') return match.duel.fighters[me] ? [me] : [];
  const fighters = match.duel.fighters;
  const companion = match.delver ? companionSlot(match.config) : -1;
  const withCompanion = companion >= 0 && fighters[companion]?.team === 0 && !fighters[companion]!.benched;
  const traitor = traitorOf(match.config, me) >= 0 && fighters[me] !== undefined;
  const untagged = (i: number): boolean => !tagged || !match.delver || traitorOf(match.config, me) >= 0 || i === me || !presentPlayers(match.config, match.delver.away).includes(i);
  return [...teams.map((_, i) => i), ...(withCompanion ? [companion] : []), ...(traitor ? [me] : [])]
    .filter((i) => !fighters[i]?.benched && untagged(i))
    .sort((a, b) => Number(b === me) - Number(a === me) || a - b);
}

const css = (colour: number): string => `#${colour.toString(16).padStart(6, '0')}`;

/** The look of a Throwable of `kind` (absent: Throwing Knives); an unknown kind is drawn as a dagger. */
export function throwableLook(tuning: Pick<TuningData, 'dagger' | 'throwables'>, kind: string | undefined): ThrowableLook {
  return kind === undefined || !(kind in tuning.throwables) ? 'dagger' : throwableTuning(tuning, kind).look;
}

/**
 * How many kill dots the HUD shows beside the Throwable pips of a Fighter carrying `kind`: in a Delve (`delve`), the kills that give one back
 * (`delveKills`); none where every kill does (1, or outside a Delve). An unknown kind shows none.
 */
export function killDots(tuning: Pick<TuningData, 'dagger' | 'throwables'>, kind: string | undefined, delve: boolean): number {
  if (!delve || (kind !== undefined && !(kind in tuning.throwables))) return 0;
  const need = throwableTuning(tuning, kind).delveKills;
  return need > 1 ? need : 0;
}

/** One item worn on the belt, as the HUD's belt bar shows it: its quick-use key ('' for a slot with none), name, Grade and icon. */
export interface BeltItem {
  readonly key: string;
  readonly name: string;
  readonly grade: Item['grade'];
  readonly icon: string;
  /** A part-drunk potion's HP left (docs/plans/potion-tiers.md); absent while full. */
  readonly hp?: number;
}

/**
 * The items on Fighter `me`'s belt, in slot order (empty slots and slots past the belt's size left out), each with the key that uses it
 * (`BELT_KEY_LABELS`, the Local Controller's `BELT_KEYS`). Empty for a Fighter with no inventory. Pure, render only.
 */
export function beltItems(match: MatchState, tuning: TuningData, me: number): BeltItem[] {
  const inv = match.duel.fighters[me]?.inventory;
  if (!inv) return [];
  const size = slotSizes(tuning, inv).belt;
  const out: BeltItem[] = [];
  inv.belt.slice(0, size).forEach((it, k) => {
    if (it) out.push({ key: BELT_KEY_LABELS[k] ?? '', name: itemName(it), grade: it.grade, icon: itemIcon(tuning, it.name), ...(it.hp === undefined ? {} : { hp: it.hp }) });
  });
  return out;
}

/**
 * The local Fighter's Poise as the HUD shows it (docs/plans/poise.md): `max` points of armour, `left` of them now, and `refill`, the part (0 to 1)
 * of `fighter.poise.resetSeconds` gone by since the last Hit it soaked while some is spent (null when it is full). Null without armour or the rule.
 * `tick` is the Duel's Tick (`match.duel.tick`), the one a soaked Hit is stamped with.
 */
export interface PoiseGauge {
  readonly max: number;
  readonly left: number;
  readonly refill: number | null;
}

export function poiseGauge(f: Pick<FighterState, 'mods' | 'poise'> | undefined, tick: number, tuning: Pick<TuningData, 'fighter'>): PoiseGauge | null {
  const rule = tuning.fighter.poise;
  const max = f ? poiseOf(f) : 0;
  if (!f || max === 0 || !rule) return null;
  const left = poiseLeft(f, tick, tuning);
  const reset = secondsToTicks(rule.resetSeconds);
  const refill = f.poise && left < max ? Math.min(1, Math.max(0, (tick - f.poise.tick) / reset)) : null;
  return { max, left, refill };
}

/** Whether Fighter `me`'s armour broke among `events` (the last Tick's): the HUD's pips flash. */
export const poiseBroke = (events: readonly SimEvent[], me: number): boolean => events.some((e) => e.type === 'Poise' && e.fighter === me && e.broken);

/** The class of one HUD pip of a Throwable drawn as `look`: a dagger's blade, a Spear's long shaft, a Fuma's star, a hook's claws, a firework rocket. */
export const throwablePipClass = (look: ThrowableLook): string => (look === 'dagger' ? 'hud-dagger' : `hud-dagger ${look}`);

/** How long (ms) the HP bar takes to fill after a takeover. */
const REFILL_MS = 700;

/**
 * The in-match HUD: an HP bar per Fighter, the round score and a centre dot
 * crosshair (purely visual; a cross while a Throw is wound up or held, a ring filling round it while a move is held until it is ready: `ChargeRing`), nothing else (story 19): no Duel counter, and deliberately no Direction indicator
 * (Directions are read from poses). Your team stands on the left (you first),
 * the enemy team on the right, each bar in its Fighter's colour with a short
 * label, filled to its own max HP; the score reads your team's Duels first (in a
 * Run, the Floor and its tier). A Benched Fighter has no bar. A short transient banner
 * announces Duels (or Floors) and the Match result; a Run ends on a results screen.
 * In a Run the screen fades to black between Floors. In a Battle, the armies stand where the score does (`BattlePanel`), the Player's status
 * under their HP bar, and the corner minimap and the big map show the Battlefield. It is the one HUD of every Format.
 */
export class Hud {
  readonly root = document.createElement('div');
  private readonly top = document.createElement('div');
  private readonly sides = [document.createElement('div'), document.createElement('div')];
  private readonly score = document.createElement('div');
  /** Under the Floor line: "I: spend XP" at a fire while the local Player can afford an Upgrade (`canSpendXp`). */
  private readonly hint = document.createElement('div');
  private readonly stats = document.createElement('div');
  /** A developer view's line under the stats (the footsteps' readout); hidden when there is none. */
  private readonly devLine = document.createElement('div');
  private frames = 0;
  private statsAt = 0;
  private fps = 0;
  private readonly banner = document.createElement('div');
  private readonly crosshair = document.createElement('div');
  private readonly charge = new ChargeRing();
  private readonly menu = document.createElement('button');
  private readonly results = document.createElement('div');
  /** A Run's pickup labels (one element per pickup seen, reused). */
  private readonly pickupLayer = document.createElement('div');
  /** The pickup labels, pooled: each one's box, name and info lines, and what it last showed (`kind|name|grade`), to redraw only on change. */
  private pickupTags: { readonly tag: HTMLElement; readonly name: HTMLElement; readonly info: HTMLElement; key: string }[] = [];
  /** The Floor map screen (`M`, or the map button on touch) and that button. */
  readonly map = new FloorMapView();
  private readonly mapButton = document.createElement('button');
  private readonly fade = document.createElement('div');
  /** The card on the dark screen between Floors: the Floor cleared, the Run's stats so far and a bar to the next Floor. */
  private readonly descent = document.createElement('div');
  private readonly descentBody = document.createElement('div');
  private readonly descentFill = document.createElement('div');
  private descentKey = '';
  /** The minimap in a corner: a Delver Run's (revealed Halls only) or a Battle's; hidden in a Match of Duels. */
  private readonly cornerMap = document.createElement('div');
  /** Under the Floor line: why the Stairs do not count while the local Fighter stands in them (`stairsHint`); hidden otherwise. */
  private readonly stairs = document.createElement('div');
  /** Over the middle of the screen: the local Fighter's Weapon is lost (`disarmedLine`); hidden otherwise. */
  private readonly disarmed = document.createElement('div');
  /** The bottom left: the items worn on the belt, each with its quick-use key (`beltItems`); hidden when the belt is empty. */
  private readonly belt = document.createElement('div');
  private beltKey = '';
  private readonly minimap = new Minimap();
  private readonly battle = new BattlePanel();
  /** A Battle: the Player's status under their HP bar (`battleStatusLine`); null outside one. */
  private statusLine: HTMLElement | null = null;
  /** When (performance.now) the Player's HP bar began filling after a takeover (`refill`); NaN when it is not. */
  private refillAt = Number.NaN;
  private bars: { fighter: number; box: HTMLElement; fill: HTMLElement; value: HTMLElement }[] = [];
  /** The local Player's dagger icons (one per dagger the Fighter starts a Duel with, its `mods.daggers` counted; rebuilt when that changes) and Slow tag; empty/null until built. */
  private daggerIcons: HTMLElement[] = [];
  /** In a Delve, the dots beside them: one per kill that gives one back (`killDots`), lit for the kills made toward it; shown only while one is spent. */
  private killRow: HTMLElement | null = null;
  private killIcons: HTMLElement[] = [];
  /** The local Fighter's count last drawn (null: just built), so a pip that comes back pulses. */
  private shownDaggers: number | null = null;
  private slowTag: HTMLElement | null = null;
  /** The local Player's Poise row (docs/plans/poise.md): a pip per point of armour and the refill bar; null without armour. */
  private poiseRow: HTMLElement | null = null;
  private poisePips: HTMLElement[] = [];
  private poiseFill: HTMLElement | null = null;
  /** The Duel Tick of the last break flashed, so a frame that steps no Tick does not flash it again. */
  private poiseFlashTick = -1;
  /** The local Player's Rage and Special, at the bottom centre. */
  private readonly rage = new RageBar();
  private readonly form = new FormBar();
  /** What the bars were built for; they are rebuilt when it changes. */
  private built = '';
  /** The Tuning Data the Match is played with (`HudView.tuning`), for the labels; null: the HUD's own. */
  private matchTuning: TuningData | null = null;
  private bannerUntil = 0;

  /** `onMenu`: the player clicked the menu button (the in-game menu; Esc does the same). */
  constructor(
    container: HTMLElement,
    private readonly tuning: TuningData,
    onMenu: () => void,
    private readonly onMap: () => void = () => undefined,
  ) {
    ensurePlayStyles();
    this.root.className = 'hud';
    this.top.className = 'hud-top';
    const centre = document.createElement('div');
    centre.className = 'hud-centre';
    this.score.className = 'hud-score';
    this.menu.type = 'button';
    this.menu.className = 'hud-menu';
    this.menu.textContent = '☰';
    this.menu.title = 'Menu (Esc)';
    this.menu.setAttribute('aria-label', 'Menu');
    this.menu.addEventListener('click', onMenu);
    this.mapButton.type = 'button';
    this.mapButton.id = 'hud-map-button';
    this.mapButton.className = 'hud-map';
    this.mapButton.textContent = '🗺';
    this.mapButton.title = 'Map (M)';
    this.mapButton.setAttribute('aria-label', 'Map');
    this.mapButton.hidden = true;
    this.mapButton.addEventListener('click', onMap);
    this.map.onClose = onMap;
    this.hint.className = 'hud-hint';
    this.hint.textContent = SPEND_XP_HINT;
    this.hint.hidden = true;
    this.stairs.className = 'hud-stairs';
    this.stairs.hidden = true;
    this.disarmed.className = 'hud-disarmed';
    this.disarmed.hidden = true;
    centre.append(this.score, this.battle.root, this.hint, this.stairs);
    this.sides.forEach((side, i) => (side.className = `hud-team hud-side-${i}`));
    this.top.append(this.sides[0]!, centre, this.sides[1]!);
    this.banner.className = 'hud-banner';
    this.stats.className = 'hud-stats';
    this.devLine.className = 'hud-dev';
    this.devLine.hidden = true;
    this.crosshair.className = 'hud-crosshair';
    // A cross of four arms around the centre, shown in place of the dot while a Throw is wound up or held (`aiming`).
    for (const arm of ['l', 'r', 'u', 'd']) {
      const i = document.createElement('i');
      i.className = arm;
      this.crosshair.append(i);
    }
    const bars = [document.createElement('div'), document.createElement('div')];
    bars.forEach((bar, i) => (bar.className = `hud-letterbox hud-letterbox-${i}`));
    this.results.className = 'hud-results';
    this.results.hidden = true;
    this.pickupLayer.className = 'hud-doors';
    this.fade.className = 'hud-fade';
    this.descent.className = 'hud-descent';
    this.descent.hidden = true;
    const track = document.createElement('div');
    track.className = 'hud-descent-track';
    this.descentFill.className = 'hud-descent-fill';
    track.append(this.descentFill);
    this.descent.append(this.descentBody, track);
    this.cornerMap.className = 'hud-minimap';
    this.cornerMap.hidden = true;
    this.cornerMap.append(this.minimap.canvas);
    this.belt.className = 'hud-belt';
    this.belt.hidden = true;
    // The fade between Floors goes over the letterbox, the HP bars and the crosshair (the next Floor's
    // banner, the menu button and the results screen stay over it).
    this.root.append(this.pickupLayer, ...bars, this.top, this.cornerMap, this.belt, this.rage.root, this.form.root, this.stats, this.devLine, this.disarmed, this.crosshair, this.charge.root, this.map.el, this.fade, this.descent, this.banner, this.menu, this.mapButton, this.results);
    this.root.hidden = true;
    container.append(this.root);
  }

  show(): void {
    this.built = '';
    this.refillAt = Number.NaN;
    this.results.hidden = true;
    this.root.hidden = false;
  }

  /** Open the Floor map as its button does (a Delver traitor's line under its cards), unless it is open. */
  openMap(): void {
    if (!this.map.open) this.onMap();
  }

  /** Close the Floor map as its button does (the mouse locked again), if it is open. */
  closeMap(): void {
    if (this.map.open) this.onMap();
  }

  /** Show the big map (a Run's Floor, a Battle's field), or hide it. Returns whether it is open. */
  setMapOpen(open: boolean): boolean {
    this.map.setOpen(open);
    return this.map.open;
  }

  hide(): void {
    this.map.setOpen(false);
    this.root.hidden = true;
    this.results.hidden = true;
  }

  /**
   * The results screen at a Run's or a Battle's end: Victory or Defeat, then `r`'s rows, tables and builds. `note`: what comes next (the host's
   * Restart or the Lobby), under it.
   */
  showResults(r: ResultsView, note?: string): void {
    const line = (k: string, v: string) => {
      const row = document.createElement('div');
      row.className = 'hud-results-row';
      const a = document.createElement('span');
      a.textContent = k;
      const b = document.createElement('b');
      b.textContent = v;
      row.append(a, b);
      return row;
    };
    const title = document.createElement('div');
    title.className = `hud-results-title ${r.victory ? 'victory' : 'defeat'}`;
    title.textContent = r.victory ? 'Victory' : 'Defeat';
    this.results.replaceChildren(title, ...r.rows.map(([k, v]) => line(k, v)));
    for (const t of r.tables ?? []) this.results.append(tableEl(t));
    if (r.builds?.length) this.results.append(...this.buildRows(r.builds));
    if (note) {
      const next = document.createElement('p');
      next.className = 'hud-results-note';
      next.textContent = note;
      this.results.append(next);
    }
    this.banner.classList.remove('visible');
    this.bannerUntil = 0;
    this.results.hidden = false;
  }

  /** The results screen's builds: per Player the Weapon wielded and the Relics equipped (icon and name), the Relics carried smaller. */
  private buildRows(builds: readonly RunBuild[]): HTMLElement[] {
    const tuning = this.matchTuning ?? this.tuning;
    const item = (svg: string, it: Item, small = false) => {
      const { grade } = it;
      const el = document.createElement('span');
      el.className = `hud-build-item${small ? ' carried' : ''}`;
      setGrade(el, grade);
      const icon = document.createElement('i');
      icon.innerHTML = svg;
      el.append(icon, itemName(it));
      return el;
    };
    const relic = (it: Item, small = false) => item(itemIcon(tuning, it.name), it, small);
    return builds.map((b) => {
      const box = document.createElement('div');
      box.className = 'hud-build';
      const who = document.createElement('div');
      who.className = 'hud-build-who';
      who.textContent = builds.length > 1 ? b.name : 'Build';
      const row = document.createElement('div');
      row.className = 'hud-build-row';
      row.append(...(b.weapon ? [item(weaponIcon(b.weapon.name), b.weapon)] : []), ...(b.throwable ? [relic(b.throwable)] : []), ...b.equipped.map((n) => relic(n)));
      box.append(who, row);
      if (b.carried.length) {
        const carried = document.createElement('div');
        carried.className = 'hud-build-row';
        carried.append(...b.carried.map((n) => relic(n, true)));
        box.append(carried);
      }
      if (b.upgrades?.length) {
        const upgrades = document.createElement('div');
        upgrades.className = 'hud-build-row hud-build-upgrades';
        upgrades.append(
          ...b.upgrades.map((u) => {
            const el = document.createElement('span');
            el.className = 'hud-build-item upgrade';
            const icon = document.createElement('i');
            icon.innerHTML = upgradeIcon(u.name);
            el.append(icon, `${u.name} ${u.rank} / ${u.max}`);
            return el;
          }),
        );
        box.append(upgrades);
      }
      if (b.xpEarned !== undefined) {
        const xp = document.createElement('div');
        xp.className = 'hud-build-xp';
        xp.textContent = buildXpLine(b.xpEarned, b.xpLeft ?? 0);
        box.append(xp);
      }
      return box;
    });
  }

  /** The Player took over a Soldier in a Battle: fill the HP bar from empty, glowing, so the fresh HP shows. */
  refill(): void {
    this.refillAt = performance.now();
  }

  /** The share of the Player's HP the bar shows while it refills (`refill`), 1 once it has. */
  private refilled(): number {
    const t = (performance.now() - this.refillAt) / REFILL_MS;
    if (t >= 1) this.refillAt = Number.NaN;
    return Number.isNaN(this.refillAt) ? 1 : 1 - (1 - Math.max(0, t)) ** 3;
  }

  /** Letterbox the view and hide the bars and crosshair (the Final Blow Shot), or show them again. */
  cinematic(on: boolean): void {
    this.root.classList.toggle('hud-cinematic', on);
  }

  /** Show a message in the middle of the screen for `seconds` (wall clock, cosmetic only), with `flash` under it, flashing 3 times then held. */
  announce(text: string, seconds = 2, flash?: string): void {
    this.banner.textContent = text;
    if (flash) {
      const line = document.createElement('div');
      line.className = 'hud-banner-flash';
      line.textContent = flash;
      this.banner.append(line);
    }
    this.banner.classList.add('visible');
    this.bannerUntil = performance.now() + seconds * 1000;
  }

  update(match: MatchState, view: HudView): void {
    this.matchTuning = view.tuning ?? null;
    const teams = match.config.teams;
    const me = view.localFighter;
    const myTeam = hudTeam(match, me);
    // Who is Benched changes the bars and labels.
    const benched = match.duel.fighters.map((f) => Boolean(f.benched));
    const kind = throwableLook(this.matchTuning ?? this.tuning, match.duel.fighters[me]?.throwable);
    const dots = match.duel.fighters[me]?.noThrowable ? 0 : killDots(this.matchTuning ?? this.tuning, match.duel.fighters[me]?.throwable, Boolean(match.delver));
    const tagged = Boolean(view.tagged);
    const key = JSON.stringify([teams, me, view.lineup, view.names, benched, tagged, match.delver?.away, daggerCapacity(this.matchTuning ?? this.tuning, match.duel.fighters[me]), kind, dots, poiseGauge(match.duel.fighters[me], 0, this.matchTuning ?? this.tuning)?.max ?? 0]);
    if (key !== this.built) this.build(match, me, myTeam, view.lineup, view.names, key, tagged);

    for (const bar of this.bars) {
      const f = match.duel.fighters[bar.fighter];
      const refilling = bar.fighter === me && !Number.isNaN(this.refillAt);
      const hp = f && inDuel(f) ? Math.max(0, f.hp) * (refilling ? this.refilled() : 1) : 0;
      const max = f?.maxHp ?? this.tuning.fighter.maxHp;
      bar.fill.style.width = `${Math.min(100, (100 * hp) / max)}%`;
      bar.value.textContent = hpText(hp);
      bar.fill.parentElement!.classList.toggle('refill', refilling);
      bar.box.classList.toggle('fallen', Boolean(f?.death));
    }
    const mine = match.duel.fighters[me];
    const held = mine?.daggers ?? 0;
    this.daggerIcons.forEach((icon, i) => {
      icon.classList.toggle('spent', i >= held);
      // A pip that has just come back pulses once (restarted by a reflow if it was already pulsing).
      if (this.shownDaggers !== null && i >= this.shownDaggers && i < held) {
        icon.classList.remove('gained');
        void icon.offsetWidth;
        icon.classList.add('gained');
      }
    });
    this.shownDaggers = held;
    this.killRow?.classList.toggle('visible', held < this.daggerIcons.length);
    this.killIcons.forEach((dot, i) => dot.classList.toggle('lit', i < (mine?.throwKills ?? 0)));
    this.slowTag?.classList.toggle('visible', Boolean(mine?.slow));
    this.crosshair.classList.toggle('aiming', (mine?.action.kind === 'Throw' || mine?.action.kind === 'Cast') && mine.action.phase === 'Wind-up');
    this.charge.update(mine, this.matchTuning ?? this.tuning);
    this.updatePoise(match, me);
    this.rage.update(mine, this.matchTuning ?? this.tuning, match.duel.tick);
    this.form.update(mine, this.matchTuning ?? this.tuning, match.duel.tick);
    const tuning = this.matchTuning ?? this.tuning;
    const battle = match.config.format === 'Battle';
    this.battle.update(battle ? match : null, tuning.battle, myTeam);
    if (this.statusLine) this.statusLine.textContent = battleStatusLine(match.duel, me, tuning.battle);
    this.score.hidden = battle;
    this.score.textContent = match.delver ? delverScore(tuning.delver, match.delver.floor, match.delver.floors, xpBalance(match, tuning, me)) : `${match.score[myTeam] ?? 0} – ${match.score[1 - myTeam] ?? 0}`;
    this.hint.hidden = match.status.status === 'Over' || !canSpendXp(match, tuning, me);
    this.mapButton.hidden = !match.delver && !battle;
    const hint = match.delver ? (stairsHint(tuning, match, me) ?? mirrorHint(tuning, match, me)) : null;
    this.stairs.hidden = hint === null;
    if (hint !== null && this.stairs.textContent !== hint) this.stairs.textContent = hint;
    showLine(this.disarmed, disarmedLine(match, me));
    this.map.setMe(me);
    this.map.update(match, tuning);
    this.updateCornerMap(match, me, tuning);
    this.updateBelt(match, me, tuning);
    this.updatePickups(match, view);
    const fade = floorFade(match, tuning);
    this.fade.style.opacity = String(fade);
    this.updateDescent(match, view, tuning, fade);
    this.frames++;
    const now = performance.now();
    if (now - this.statsAt >= 500) {
      this.fps = Math.round((this.frames * 1000) / (now - this.statsAt));
      this.frames = 0;
      this.statsAt = now;
      this.stats.textContent = statsText(this.fps, view.ping);
    }
    if (this.bannerUntil && performance.now() > this.bannerUntil) {
      this.banner.classList.remove('visible');
      this.bannerUntil = 0;
    }
  }

  /** A developer view's line of text under the stats (null: none). */
  setDevLine(text: string | null): void {
    this.devLine.hidden = text === null;
    if (text !== null && this.devLine.textContent !== text) this.devLine.textContent = text;
  }

  /**
   * The card between Floors (docs/plans/delver.md, Run stats): while the party descends, "Floor N cleared", each Player's stats so far and a bar
   * filling until the next Floor starts, as opaque as the fade. Hidden otherwise.
   */
  private updateDescent(match: MatchState, view: HudView, tuning: TuningData, fade: number): void {
    const run = match.delver;
    const on = run?.phase === 'Descending' && match.nextDuelTick !== null && match.status.status !== 'Over';
    this.descent.hidden = !on;
    if (!on) return;
    const players = playerResults(match, (f) => playerName(view.lineup, view.names, f));
    const key = JSON.stringify([run.floor, players]);
    if (key !== this.descentKey) {
      this.descentKey = key;
      const title = document.createElement('div');
      title.className = 'hud-results-title victory';
      title.textContent = `Floor ${run.floor} cleared`;
      const next = document.createElement('div');
      next.className = 'hud-descent-next';
      next.textContent = `Descending to Floor ${run.floor + 1} of ${run.floors}…`;
      this.descentBody.replaceChildren(title, ...resultTables({ players }).map(tableEl), next);
    }
    const total = descendTicks(tuning);
    this.descentFill.style.width = `${Math.round(100 * Math.min(1, Math.max(0, 1 - (match.nextDuelTick! - match.tick) / total)))}%`;
    this.descent.style.opacity = String(fade);
  }

  /** The belt bar in the bottom left (`beltItems`): an icon per item worn on the belt, its quick-use key on it; rebuilt only when it changes. */
  private updateBelt(match: MatchState, me: number, tuning: TuningData): void {
    const items = match.status.status === 'Over' ? [] : beltItems(match, tuning, me);
    this.belt.hidden = items.length === 0;
    const key = items.map((b) => `${b.key}|${b.name}|${b.grade}|${b.hp ?? ''}`).join('\n');
    if (key === this.beltKey) return;
    this.beltKey = key;
    this.belt.replaceChildren(
      ...items.map((b) => {
        const slot = document.createElement('div');
        slot.className = 'hud-belt-slot';
        setGrade(slot, b.grade);
        slot.title = b.key ? `${b.name} (${b.key})` : b.name;
        const icon = document.createElement('i');
        icon.innerHTML = b.icon;
        slot.append(icon);
        if (b.key) {
          const k = document.createElement('span');
          k.className = 'hud-belt-key';
          k.textContent = b.key;
          slot.append(k);
        }
        // A part-drunk potion's HP left; a full one shows none.
        if (b.hp !== undefined) {
          const left = document.createElement('span');
          left.className = 'hud-belt-hp';
          left.textContent = String(b.hp);
          slot.append(left);
        }
        return slot;
      }),
    );
  }

  /** The minimap in its corner: a Battle's field, or a Delver Run's Floor (drawn from the Reveal). */
  private updateCornerMap(match: MatchState, me: number, tuning: TuningData): void {
    const battle = match.config.format === 'Battle';
    this.cornerMap.hidden = !(match.delver || battle) || match.status.status === 'Over';
    if (this.cornerMap.hidden) return;
    if (battle) return this.minimap.drawBattle(tuning.battle, match.duel, me, battleSites(tuning.battle, match.arena));
    const plan = floorOf(tuning, match.duel.arena)?.plan;
    if (!plan) return;
    this.minimap.drawDelver(plan, viewReveal(match, plan, me), match.duel.fighters, me, delverMapStatus(match, plan));
  }

  /** A Run's labels over the pickups the local Player sees: the one aimed at (or the nearest) shows the item's name, what it is and what it does. */
  private updatePickups(match: MatchState, view: HudView): void {
    const marks = view.project && match.status.status !== 'Over' ? pickupLabels(view.pickups ?? []) : [];
    while (this.pickupTags.length < marks.length) {
      const tag = document.createElement('div');
      tag.className = 'hud-door hud-pickup';
      const name = document.createElement('div');
      name.className = 'hud-pickup-name';
      const info = document.createElement('div');
      info.className = 'hud-pickup-info';
      tag.append(name, info);
      this.pickupLayer.append(tag);
      this.pickupTags.push({ tag, name, info, key: '' });
    }
    const tuning = this.matchTuning ?? this.tuning;
    this.pickupTags.forEach((slot, i) => {
      const { tag } = slot;
      const mark = marks[i];
      const at = mark && view.project!(mark.at);
      tag.hidden = !at;
      if (!mark || !at) return;
      const key = `${mark.kind}|${mark.text}|${mark.grade}|${(mark.enchants ?? []).map((e) => `${e.name}:${e.grade}`).join(',')}|${mark.special ?? ''}|${mark.hp ?? ''}|${mark.ammo ?? ''}`;
      if (slot.key !== key) {
        slot.key = key;
        slot.name.textContent = itemLabel(mark.text, mark.grade, mark.enchants?.length ?? 0);
        const special = itemSpecial(tuning, mark.kind, mark.text, mark.special);
        slot.info.replaceChildren(
          ...[...pickupInfoLines(tuning, mark.kind, mark.text, mark.grade, mark.enchants, mark.special), ...(mark.hp === undefined ? [] : [hpLeftWords(tuning, { name: mark.text, grade: mark.grade, hp: mark.hp })]), ...(mark.ammo === undefined ? [] : [ammoWords(tuning, mark.text, mark.ammo)])].map((line, i) => {
            const el = document.createElement('div');
            el.textContent = line;
            // A Weapon's special move: its icon before the words.
            if (special !== undefined && i === TRAIT_LINE) {
              const words = document.createElement('span');
              words.textContent = line;
              el.className = 'special-line';
              el.replaceChildren(iconSpan('special-icon', specialIcon(special)), words);
            }
            return el;
          }),
        );
      }
      tag.classList.toggle('relic', mark.kind === 'relic');
      setGrade(tag, mark.grade);
      tag.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px) translate(-50%, -100%)`;
    });
  }

  /** The Poise pips: lit for each point left, the refill bar filling over `resetSeconds` once one is spent, a flash when the armour breaks. */
  private updatePoise(match: MatchState, me: number): void {
    if (!this.poiseRow || !this.poiseFill) return;
    const gauge = poiseGauge(match.duel.fighters[me], match.duel.tick, this.matchTuning ?? this.tuning);
    if (!gauge) return;
    this.poisePips.forEach((pip, i) => pip.classList.toggle('spent', i >= gauge.left));
    this.poiseRow.classList.toggle('refilling', gauge.refill !== null);
    this.poiseFill.style.width = `${Math.round((gauge.refill ?? 0) * 100)}%`;
    if (match.duel.tick !== this.poiseFlashTick && poiseBroke(match.duel.events, me)) {
      this.poiseFlashTick = match.duel.tick;
      this.poiseRow.classList.remove('broken');
      void this.poiseRow.offsetWidth;
      this.poiseRow.classList.add('broken');
    }
  }

  /** The local Player's Poise row under the Throwables: a shield pip per point of armour (`max`), then the refill bar. */
  private buildPoise(max: number): HTMLElement {
    const row = document.createElement('div');
    row.className = 'hud-poise';
    row.title = 'Poise: Hits your armour soaks before you Stagger';
    row.addEventListener('animationend', () => row.classList.remove('broken'));
    for (let i = 0; i < max; i++) {
      const pip = document.createElement('span');
      pip.className = 'hud-poise-pip';
      this.poisePips.push(pip);
      row.append(pip);
    }
    const track = document.createElement('span');
    track.className = 'hud-poise-track';
    const fill = document.createElement('span');
    fill.className = 'hud-poise-fill';
    track.append(fill);
    row.append(track);
    this.poiseRow = row;
    this.poiseFill = fill;
    return row;
  }

  /**
   * The local Player's row under their HP bar: a small icon per Throwable, drawn as its kind, then (in a Delve) a dot per kill that gives
   * one back (`dots`), and a tag shown while a dagger Hit slows them.
   */
  private buildDaggers(count: number, look: ThrowableLook, dots: number): HTMLElement {
    const row = document.createElement('div');
    row.className = 'hud-daggers';
    for (let i = 0; i < count; i++) {
      const icon = document.createElement('span');
      icon.className = throwablePipClass(look);
      icon.addEventListener('animationend', () => icon.classList.remove('gained'));
      this.daggerIcons.push(icon);
      row.append(icon);
    }
    if (dots > 0) {
      const kills = document.createElement('span');
      kills.className = 'hud-kills';
      for (let i = 0; i < dots; i++) {
        const dot = document.createElement('span');
        dot.className = 'hud-kill';
        this.killIcons.push(dot);
        kills.append(dot);
      }
      this.killRow = kills;
      row.append(kills);
    }
    const slow = document.createElement('span');
    slow.className = 'hud-slow';
    slow.textContent = 'Slowed';
    this.slowTag = slow;
    row.append(slow);
    return row;
  }

  private build(match: MatchState, me: number, myTeam: number, lineup: Lineup | null, names: readonly string[] | null | undefined, key: string, tagged: boolean): void {
    this.built = key;
    const teams = match.config.teams;
    // A Run's Companion (docs/plans/prisoner.md) has a bar as any AI ally while its slot holds it (standing or fallen).
    const companion = match.delver ? companionSlot(match.config) : -1;
    const teamOf = (i: number): number => teams[i] ?? match.duel.fighters[i]?.team ?? 1;
    const order = hudBarFighters(match, me, tagged);
    const colours = fighterColours(order.some((i) => i >= teams.length) ? match.duel.fighters.map((f, i) => teams[i] ?? f.team) : teams);
    this.daggerIcons = [];
    this.killRow = null;
    this.killIcons = [];
    this.shownDaggers = null;
    this.slowTag = null;
    this.poiseRow = null;
    this.poisePips = [];
    this.poiseFill = null;
    this.statusLine = null;
    this.bars = order.map((fighter) => {
      const box = document.createElement('div');
      box.className = 'hud-fighter';
      if (fighter === me) box.classList.add('hud-you');
      const name = document.createElement('div');
      name.className = 'hud-label';
      name.textContent = fighter === companion ? companionLabel(match, this.matchTuning ?? this.tuning) : fighterLabel(lineup, fighter, me, names);
      const bar = document.createElement('div');
      bar.className = 'hud-bar';
      const fill = document.createElement('div');
      fill.className = 'hud-fill';
      fill.style.background = css(colours[fighter]!);
      const value = document.createElement('span');
      value.className = 'hud-hp';
      bar.append(fill, value);
      box.append(name, bar);
      if (fighter === me) {
        const mine = match.duel.fighters[me];
        const t = this.matchTuning ?? this.tuning;
        box.append(this.buildDaggers(daggerCapacity(t, mine), throwableLook(t, mine?.throwable), mine?.noThrowable ? 0 : killDots(t, mine?.throwable, Boolean(match.delver))));
        const poise = poiseGauge(mine, 0, t);
        if (poise) box.append(this.buildPoise(poise.max));
        if (match.config.format === 'Battle') {
          this.statusLine = document.createElement('div');
          this.statusLine.className = 'hud-status';
          box.append(this.statusLine);
        }
      }
      return { fighter, box, fill, value };
    });
    this.sides.forEach((side, s) => side.replaceChildren(...this.bars.filter((b) => (teamOf(b.fighter) === myTeam) === (s === 0)).map((b) => b.box)));
  }
}
