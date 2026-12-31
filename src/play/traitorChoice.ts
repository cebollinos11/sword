/**
 * What a watching Delver traitor sees of its next takeover (render only; the Simulation decides, `stepTraitors`): until its next Soldier is locked in
 * (`delver.traitor.lockSeconds` before the takeover) a row of cards for the enemy types its Floor fields, and "Any" (`traitorCards`), picked by a
 * number key or a click (Intent `troop`), and the very Soldier, clicked on the Floor Map (Intent `soldier`, `traitorMapSoldiers`); then that Soldier is marked (`TakeoverMark`) and the camera flies to it and orbits it, turned with the mouse,
 * until the traitor takes it over.
 */
import * as THREE from 'three';
import { battlefieldOf, canChooseTraitorPrefab, inDuel, runSeed, secondsToTicks, soldierHeight, soldierPrefab, traitorOf, traitorPrefabCounts, traitorPrefabPicks, traitorTarget, troopOf, type MatchState, type SimState, type Vec3 } from '../sim';
import { arenaTuning, floorLooks } from '../sim/delver';
import type { TuningData } from '../tuning';
import { placeOrbitCamera } from '../render/thirdPersonCamera';
import type { CameraCollider } from '../render/cameraCollider';
import { flightCamera, TakeoverMark } from '../render/takeoverView';
import { throwableLook } from './hud';
import { traitorPickStatus, traitorSoldierPick, type MapTypeChip } from './traitorMap';
import type { FloorMapView } from './floorMapView';
import { cardKey, TroopChoice, type TroopCard } from './troopChoice';

/**
 * The enemy types watching traitor `me` may choose from now, each with how many of it it could take over and the Throwable and max HP of the
 * Soldier of it it would take now (`traitorPrefabPicks`): the Prefabs with a Soldier it could take left on its Floor (and the one it chose,
 * whatever is left of it), in Prefab order, keys 1 to 9, then "Any" on 0. Null while it cannot choose (`canChooseTraitorPrefab`) or is no traitor.
 */
export function traitorCards(match: MatchState, me: number, tuning: TuningData): TroopCard[] | null {
  const j = traitorOf(match.config, me);
  const run = match.delver;
  if (j < 0 || !run || match.status.status === 'Over' || !canChooseTraitorPrefab(match.duel, match.config, j)) return null;
  const floor = arenaTuning(tuning, match.duel.arena);
  const seed = runSeed(match.config.arena);
  const counts = traitorPrefabCounts(floor, match.duel);
  const chosen = run.traitors?.[j]?.prefab ?? -1;
  // A Floor's Prefabs need not all be placed on it (a short Floor has few Warbands), and the dead are gone: only those it could take now.
  const prefabs = floorLooks(floor.delver, seed, run.floor).filter((p) => (counts[p] ?? 0) > 0 || p === chosen);
  const picks = traitorPrefabPicks(floor, match.duel, match.config.teams.length);
  const crowd = match.duel.crowd;
  const cards: TroopCard[] = prefabs.slice(0, 9).map((p, i) => {
    const prefab = floor.delver.troops[p]!;
    const s = picks[p] ?? -1;
    const soldier = s >= 0 && crowd ? troopOf(floor.battle, crowd, s) : null;
    const stats = soldier ? { ...(soldier.noThrowable ? {} : { throwable: throwableLook(floor, soldier.throwable) }), maxHp: crowd!.maxHp?.[s] ?? soldier.hp } : {};
    return { key: String(i + 1), troop: p, name: prefab.name, left: counts[p] ?? 0, chosen: chosen === p, ...stats };
  });
  cards.push({ key: '0', troop: -1, name: 'Any', left: counts.reduce((a, b) => a + b, 0), chosen: chosen < 0 || !cards.some((c) => c.chosen) });
  return cards;
}

/** The line under the cards for `pick` (`traitorSoldierPick`): how to pick a Soldier on the map, or the one chosen, its type and max HP. */
export function soldierPickLine(match: MatchState, tuning: TuningData, pick: NonNullable<ReturnType<typeof traitorSoldierPick>>): string {
  const n = pick.list.length;
  if (pick.chosen < 0) return n > 0 ? `🗺 Pick a Soldier on the map (M) · ${n} out of sight` : 'No Soldier out of sight';
  const floor = arenaTuning(tuning, match.duel.arena);
  const crowd = match.duel.crowd!;
  const name = floor.delver.troops[soldierPrefab(floor.battle, crowd, pick.chosen)]?.name ?? 'Soldier';
  if (pick.seen) return `🗺 ${name} chosen, but seen: any ${name} instead (M)`;
  const hp = Math.ceil((crowd.maxHp?.[pick.chosen] ?? troopOf(floor.battle, crowd, pick.chosen).hp) - 1e-6);
  return `🗺 Chosen: ${name} · ${hp} HP (M)`;
}

/**
 * How far watching traitor `me` is through the time from its next Soldier's lock-in to its takeover (`progress`, 0 to 1, `alpha` of the way to the
 * next Tick), and the Soldier: null before the lock-in, once it holds a Soldier, or when none is to be had.
 */
export function traitorLockIn(match: MatchState, me: number, tuning: TuningData, alpha = 0): { readonly soldier: number; readonly progress: number } | null {
  const j = traitorOf(match.config, me);
  const record = j >= 0 ? match.delver?.traitors?.[j] : undefined;
  if (!record || record.target === undefined || match.status.status === 'Over') return null;
  const floor = arenaTuning(tuning, match.duel.arena);
  const soldier = traitorTarget(match.duel, match.config, floor, runSeed(match.config.arena), match.delver!.floor, j);
  if (soldier < 0) return null;
  const lock = Math.max(1, secondsToTicks(floor.delver.traitor.lockSeconds));
  return { soldier, progress: Math.min(1, Math.max(0, 1 - (record.next - (match.duel.tick + alpha)) / lock)) };
}

/** Where Soldier `s` of `duel`'s Crowd stands, `alpha` of the way from `before`: its promoted Fighter's feet, else its own on its Walk Surface. */
function soldierFeet(tuning: TuningData, before: SimState, duel: SimState, s: number, alpha: number): Vec3 {
  const crowd = duel.crowd!;
  const l = (a: number, b: number) => a + (b - a) * alpha;
  const k = crowd.slot[s]!;
  const f = k >= 0 ? duel.fighters[k] : undefined;
  if (f && inDuel(f)) {
    const g = before.fighters[k]?.soldier?.index === s ? before.fighters[k]! : f;
    return { x: l(g.position.x, f.position.x), y: l(g.y, f.y), z: l(g.position.z, f.position.z) };
  }
  const was = before.crowd && before.crowd.x.length === crowd.x.length ? before.crowd : crowd;
  const x = l(was.x[s]!, crowd.x[s]!);
  const z = l(was.z[s]!, crowd.z[s]!);
  const field = battlefieldOf(arenaTuning(tuning, duel.arena).battle, duel.arena);
  return { x, y: field ? soldierHeight(field, crowd.surface[s]!, x, z) : 0, z };
}

/** Type card `c` as a chip on the map, with its type's Troop Rarity (none for Any). */
function mapChip(c: TroopCard, tuning: TuningData, match: MatchState): MapTypeChip {
  const rarity = c.troop >= 0 ? (arenaTuning(tuning, match.duel.arena).delver.troops[c.troop]?.rarity ?? 'common') : undefined;
  return { key: c.key, troop: c.troop, name: c.name, left: c.left, chosen: c.chosen, ...(rarity ? { rarity } : {}) };
}

/** A watching traitor's choice and the view of its next takeover, for the Delver screen (`DuelScreen`). */
export class TraitorChoice {
  private readonly cards = new TroopChoice('Come back as…');
  /** The cards' own HUD layer (the HUD's theme: its font and colours). */
  private readonly layer = document.createElement('div');
  private readonly mark = new TakeoverMark();
  /** The cards last drawn, for a number key. */
  private shown: TroopCard[] | null = null;
  /** Whether it was choosing on the frame before (once its fall has been shown): the map opens as that begins and closes as it ends. */
  private choosing = false;
  /** The flight to the locked-in Soldier: where the camera set off from and how long it has flown; null when not flying. */
  private flight: { soldier: number; from: THREE.Vector3; fromQuat: THREE.Quaternion; elapsed: number; done: boolean } | null = null;
  private time = 0;

  constructor(
    container: HTMLElement,
    private readonly scene: THREE.Scene,
    /** Asks for the enemy type (Intent `troop`). */
    private readonly ask: (troop: number) => void,
    /** A picture of an enemy of a Prefab (its impostor's), or undefined while there is none yet. */
    private readonly portrait: (prefab: number) => string | undefined = () => undefined,
    /**
     * The Floor Map, where the very Soldier is picked: opened as each choosing begins (and by the line under the cards), closed as it ends
     * (the Soldier locked in: the camera flies there), and shown the status line and type chips meanwhile.
     */
    private readonly mapUi: { open(): void; close(): void; readonly map: Pick<FloorMapView, 'setPicking' | 'onType' | 'open'> } = { open: () => {}, close: () => {}, map: { setPicking: () => {}, onType: () => {}, open: false } },
  ) {
    this.layer.className = 'hud';
    this.layer.append(this.cards.root);
    container.append(this.layer);
    this.cards.onPick = ask;
    this.cards.onOpenMap = () => mapUi.open();
    mapUi.map.onType = ask;
    scene.add(this.mark.root);
  }

  /** A key pressed: a number key while the cards are up picks one. Returns whether it did. */
  key(code: string): boolean {
    const card = this.shown ? cardKey(code, this.shown) : undefined;
    if (card) this.ask(card.troop);
    return card !== undefined;
  }

  /**
   * Draw the frame for traitor `me` (anyone else: nothing): the cards while it may choose; once its next Soldier is locked in, the mark on it and
   * the camera flown to it and orbiting it (`yaw`). While its fall is shown (`falling`, the Fall Shot) the cards
   * and the map, which would cover it, wait (the number keys and M work all the same). Returns whether it placed the camera.
   */
  update(tuning: TuningData, before: SimState, curr: MatchState, me: number, alpha: number, seconds: number, camera: THREE.PerspectiveCamera, yaw: number, collider?: CameraCollider, falling = false): boolean {
    this.time += seconds;
    this.shown = traitorCards(curr, me, tuning);
    // A choosing begins: the map opens to pick on (closed by M it stays closed until the next). It ends (locked in): the map closes, so the
    // flight to the Soldier and the countdown show.
    const choosing = this.shown !== null && !falling;
    if (choosing !== this.choosing) {
      this.choosing = choosing;
      if (choosing) this.mapUi.open();
      else this.mapUi.close();
    }
    const status = this.shown ? traitorPickStatus(curr, me, tuning) : null;
    this.mapUi.map.setPicking(status === null || !this.shown ? null : { status, types: this.shown.map((c) => mapChip(c, tuning, curr)) });
    // (The map open: its own type chips stand in for the cards, which would cover it.)
    const cards = falling || this.mapUi.map.open ? null : this.shown;
    this.cards.draw(cards && cards.map((c) => (c.troop < 0 ? c : { ...c, image: this.portrait(c.troop) })));
    const pick = traitorSoldierPick(curr, me, tuning);
    this.cards.drawPick(cards && pick && soldierPickLine(curr, tuning, pick), !pick || pick.chosen < 0 ? 'none' : pick.seen ? 'seen' : 'chosen');
    const lock = traitorLockIn(curr, me, tuning, alpha);
    if (!lock) {
      this.mark.hide();
      this.flight = null;
      return false;
    }
    const feet = soldierFeet(tuning, before, curr.duel, lock.soldier, alpha);
    this.mark.show(feet, tuning.battle.soldier.colours[1] ?? 0xffffff, lock.progress, this.time);
    // A new Soldier locked in (or picked again): fly from wherever the camera is.
    if (this.flight?.soldier !== lock.soldier) this.flight = { soldier: lock.soldier, from: camera.position.clone(), fromQuat: camera.quaternion.clone(), elapsed: 0, done: false };
    placeOrbitCamera(camera, tuning.camera, feet, yaw, collider);
    if (!this.flight.done) {
      const to = camera.position.clone();
      const toQuat = camera.quaternion.clone();
      this.flight.done = flightCamera(this.flight.from, this.flight.fromQuat, to, toQuat, this.flight.elapsed, camera);
      this.flight.elapsed += seconds;
    }
    return true;
  }

  /** Show none of it (the Final Blow Shot). */
  hide(): void {
    this.shown = null;
    this.mapUi.map.setPicking(null);
    // (A map opened to pick on gives way to the Shot; a choosing after it opens it again.)
    if (this.choosing) this.mapUi.close();
    this.choosing = false;
    this.cards.draw(null);
    this.mark.hide();
  }

  dispose(): void {
    this.mapUi.map.setPicking(null);
    this.mapUi.map.onType = () => {};
    this.layer.remove();
    this.scene.remove(this.mark.root);
    this.mark.dispose();
  }
}

