/**
 * What a watching Delver traitor sees of its next takeover (render only; the Simulation decides, `stepTraitors`): until its next Soldier is locked in
 * (`delver.traitor.lockSeconds` before the takeover) a row of cards for the enemy types its Floor fields, and "Any" (`traitorCards`), picked by a
 * number key or a click (Intent `troop`), and the very Soldier, stepped through with Q and E (Intent `soldier`: the camera flies to it); then that Soldier is marked (`TakeoverMark`) and the camera flies to it and orbits it, turned with the mouse,
 * until the traitor takes it over.
 */
import * as THREE from 'three';
import { battlefieldOf, canChooseTraitorPrefab, inDuel, runSeed, secondsToTicks, soldierHeight, soldierPrefab, traitorChoosable, traitorOf, traitorPrefabCounts, traitorPrefabPicks, traitorTarget, troopOf, type MatchState, type SimState, type Vec3 } from '../sim';
import { arenaTuning, floorLooks } from '../sim/delver';
import type { TuningData } from '../tuning';
import { placeOrbitCamera } from '../render/thirdPersonCamera';
import type { CameraCollider } from '../render/cameraCollider';
import { flightCamera, TakeoverMark } from '../render/takeoverView';
import { throwableLook } from './hud';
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
    const stats = s >= 0 && crowd ? { throwable: throwableLook(floor, troopOf(floor.battle, crowd, s).throwable), maxHp: crowd.maxHp?.[s] ?? troopOf(floor.battle, crowd, s).hp } : {};
    return { key: String(i + 1), troop: p, name: prefab.name, left: counts[p] ?? 0, chosen: chosen === p, ...stats };
  });
  cards.push({ key: '0', troop: -1, name: 'Any', left: counts.reduce((a, b) => a + b, 0), chosen: chosen < 0 || !cards.some((c) => c.chosen) });
  return cards;
}

/**
 * Watching traitor `me`'s choice of the very Soldier it takes over next (Intent `soldier`), while it may choose (`canChooseTraitorPrefab`): the
 * Soldiers it may choose (`traitorChoosable`: out of the party's sight and reach, nearest the party first), the one it chose (-1: none, or it
 * died), and whether that one is out of `list` (the party sees it or is too near: its type is taken instead). Null otherwise.
 */
export function traitorSoldierPick(match: MatchState, me: number, tuning: TuningData): { readonly list: number[]; readonly chosen: number; readonly seen: boolean } | null {
  const j = traitorOf(match.config, me);
  const run = match.delver;
  if (j < 0 || !run || !match.duel.crowd || match.status.status === 'Over' || !canChooseTraitorPrefab(match.duel, match.config, j)) return null;
  const floor = arenaTuning(tuning, match.duel.arena);
  const list = traitorChoosable(floor, match.duel, match.config.teams.length);
  const c = run.traitors?.[j]?.chosen;
  const chosen = c !== undefined && match.duel.crowd.alive[c] === 1 ? c : -1;
  return { list, chosen, seen: chosen >= 0 && !list.includes(chosen) };
}

/** The Soldier `step` (-1 back, 1 on) from `at` in `list`, wrapping round; from none (or one not in it), the first on, the last back; -1 for an empty list. */
export function stepSoldier(list: readonly number[], at: number, step: -1 | 1): number {
  if (list.length === 0) return -1;
  const i = list.indexOf(at);
  if (i < 0) return step > 0 ? list[0]! : list[list.length - 1]!;
  return list[(i + step + list.length) % list.length]!;
}

/** The picker's line for `pick` (`traitorSoldierPick`), naming the chosen Soldier's type and max HP. */
export function soldierPickLine(match: MatchState, tuning: TuningData, pick: NonNullable<ReturnType<typeof traitorSoldierPick>>): string {
  const n = pick.list.length;
  if (pick.chosen < 0) return n > 0 ? `Pick a Soldier (${n} out of sight)` : 'No Soldier out of sight';
  const floor = arenaTuning(tuning, match.duel.arena);
  const crowd = match.duel.crowd!;
  const name = floor.delver.troops[soldierPrefab(floor.battle, crowd, pick.chosen)]?.name ?? 'Soldier';
  if (pick.seen) return `${name}: seen, any ${name} instead`;
  const hp = Math.ceil((crowd.maxHp?.[pick.chosen] ?? troopOf(floor.battle, crowd, pick.chosen).hp) - 1e-6);
  return `${pick.list.indexOf(pick.chosen) + 1} / ${n} · ${name} · ${hp} HP`;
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

/** How far through a takeover (`TakeoverMark.show`'s progress) the mark on a Soldier chosen but not yet locked in is drawn: fully faded in, barely swelling. */
const CHOSEN_MARK = 0.25;

/** A watching traitor's choice and the view of its next takeover, for the Delver screen (`DuelScreen`). */
export class TraitorChoice {
  private readonly cards = new TroopChoice('Come back as…');
  /** The cards' own HUD layer (the HUD's theme: its font and colours). */
  private readonly layer = document.createElement('div');
  private readonly mark = new TakeoverMark();
  /** The cards last drawn, for a number key. */
  private shown: TroopCard[] | null = null;
  /** The Soldier choice last drawn (`traitorSoldierPick`), for Q and E. */
  private pick: ReturnType<typeof traitorSoldierPick> = null;
  /** The Soldier last asked for, until the Match has it (so a quick second press steps on from it); undefined: none pending. */
  private asked: number | undefined;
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
    /** Asks for the very Soldier (Intent `soldier`). */
    private readonly askSoldier: (soldier: number) => void = () => {},
  ) {
    this.layer.className = 'hud';
    this.layer.append(this.cards.root);
    container.append(this.layer);
    this.cards.onPick = (troop) => {
      this.asked = undefined;
      ask(troop);
    };
    this.cards.onStep = (step) => this.step(step);
    scene.add(this.mark.root);
  }

  /** A key pressed: a number key while the cards are up picks one; Q and E step through the Soldiers it may choose. Returns whether it did. */
  key(code: string): boolean {
    if (this.pick && (code === 'KeyQ' || code === 'KeyE')) {
      this.step(code === 'KeyQ' ? -1 : 1);
      return true;
    }
    const card = this.shown ? cardKey(code, this.shown) : undefined;
    if (card) {
      this.asked = undefined;
      this.ask(card.troop);
    }
    return card !== undefined;
  }

  /** Choose the Soldier `step` from the one chosen (or asked for and not yet chosen). */
  private step(step: -1 | 1): void {
    if (!this.pick) return;
    const s = stepSoldier(this.pick.list, this.asked ?? this.pick.chosen, step);
    if (s < 0) return;
    this.asked = s;
    this.askSoldier(s);
  }

  /**
   * Draw the frame for traitor `me` (anyone else: nothing): the cards while it may choose; once its next Soldier is locked in, the mark on it and
   * the camera flown to it and orbiting it (`yaw`). Returns whether it placed the camera.
   */
  update(tuning: TuningData, before: SimState, curr: MatchState, me: number, alpha: number, seconds: number, camera: THREE.PerspectiveCamera, yaw: number, collider?: CameraCollider): boolean {
    this.time += seconds;
    this.shown = traitorCards(curr, me, tuning);
    this.cards.draw(this.shown && this.shown.map((c) => (c.troop < 0 ? c : { ...c, image: this.portrait(c.troop) })));
    this.pick = traitorSoldierPick(curr, me, tuning);
    // The Match has the Soldier asked for (or it can no longer be): nothing pending.
    if (!this.pick || this.pick.chosen === this.asked || (this.asked !== undefined && !this.pick.list.includes(this.asked))) this.asked = undefined;
    this.cards.drawPick(this.pick && soldierPickLine(curr, tuning, this.pick), !this.pick || this.pick.chosen < 0 ? 'none' : this.pick.seen ? 'seen' : 'chosen');
    const lock = traitorLockIn(curr, me, tuning, alpha);
    // The Soldier locked in, else the one it chose (the camera on it while it chooses; the mark shown faint, not yet swelling).
    const focus = lock ? lock.soldier : this.pick && this.pick.chosen >= 0 && !this.pick.seen ? this.pick.chosen : -1;
    if (focus < 0) {
      this.mark.hide();
      this.flight = null;
      return false;
    }
    const feet = soldierFeet(tuning, before, curr.duel, focus, alpha);
    this.mark.show(feet, tuning.battle.soldier.colours[1] ?? 0xffffff, lock ? lock.progress : CHOSEN_MARK, this.time);
    // A new Soldier locked in or chosen (or picked again): fly from wherever the camera is.
    if (this.flight?.soldier !== focus) this.flight = { soldier: focus, from: camera.position.clone(), fromQuat: camera.quaternion.clone(), elapsed: 0, done: false };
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
    this.pick = null;
    this.cards.draw(null);
    this.mark.hide();
  }

  dispose(): void {
    this.layer.remove();
    this.scene.remove(this.mark.root);
    this.mark.dispose();
  }
}

