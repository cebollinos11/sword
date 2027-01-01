/**
 * The magic mirror with its AIs (docs/plans/mirror.md): an AI ally joins its Player before it, the Reflections fight as Experts, drink and use Specials,
 * the party gets its Weapons, and what the rest of the game reads of it: a resync's check, the music, the HUD's line and the Bodies.
 */
import { describe, expect, it } from 'vitest';
import { matchMood } from '../audio/musicState';
import { parseNetMessage, readNetMessage } from '../net/messages';
import { floorBodies } from '../play/floorBodies';
import { mirrorHint } from '../play/hud';
import { partyMarkers } from '../render/minimap';
import { drawColours } from '../render/renderer';
import { beforeMirror, IDLE_INTENT, type MatchState } from '../sim';
import { floorOf } from '../sim/delver';
import { onlyPrisoner } from '../sim/delver/plan';
import { noStairsGuard } from '../sim/delver/flat.testdata';
import { loadTuningData, type TuningData } from '../tuning';
import { PoolAi } from './poolAi';
import { editFighter, gauntlet, gauntletControllers, partyLineup } from './testFixtures';
import { stepMatch } from '../sim';

const tuning = loadTuningData();
const LINEUP = partyLineup(['Expert']);
const ALLIES = partyLineup(['Hard', 'Hard']);
const planOf = (m: MatchState) => floorOf(tuning, m.arena)!.plan;
/** The Fighters Player 0 would see tagged, were both the party's Fighters Players. */
const tagged = (m: MatchState) => partyMarkers({ ...m.config, humans: 2, players: [0, 1] }, m.duel, 0).map((p) => p.fighter);
const mirrorOf = (m: MatchState) => m.delver!.mirror;

/** Floor 5, the Player in the mirror's zone and its AI ally by the doorway's side of the Hall. */
function start(): MatchState {
  const m = gauntlet(tuning, 'gen:greybox:3', LINEUP, { delverStart: 5 });
  const { zone, y, hall } = planOf(m).markers.mirror!;
  const { cx, cz } = planOf(m).halls[hall]!;
  const mid = { x: (zone.x0 + zone.x1) / 2, z: (zone.z0 + zone.z1) / 2 };
  return editFighter(editFighter(m, 0, (f) => ({ ...f, y, position: mid })), 1, (f) => ({ ...f, y, position: { x: 2 * cx - mid.x, z: 2 * cz - mid.z } }));
}

/** `m` played by its Controllers, the Player standing still, until `done` or for `ticks`. */
function play(m: MatchState, ticks: number, done: (m: MatchState) => boolean, each: (m: MatchState) => MatchState = (x) => x) {
  const ais = gauntletControllers(tuning, LINEUP, { intent: () => IDLE_INTENT });
  const seen: { used: number; events: string[] } = { used: 0, events: [] };
  for (let k = 0; k < ticks && !done(m); k++) {
    m = each(stepMatch(m, m.duel.fighters.map((_, i) => ais[i]?.intent(m.duel, i) ?? IDLE_INTENT), tuning));
    seen.events.push(...m.events.map((e) => e.type));
    for (const e of m.events) if (e.type === 'ItemUsed' && mirrorOf(m)?.reflections?.some((r) => r.slot === e.fighter)) seen.used++;
  }
  return { m, ais, seen };
}

describe('the magic mirror, with its AIs', () => {
  it('has the AI ally walk in, breaks, is fought, and gives the Player its Weapon', () => {
    let m = start();
    expect(mirrorHint(tuning, m, 0)).toBe('Waiting for the party (1 / 2)');
    expect(matchMood(m, tuning)).toBe('mirror');
    expect(tagged(m)).toEqual([1]);
    ({ m } = play(m, 900, (x) => mirrorOf(x)?.phase === 'Cracking'));
    expect(mirrorOf(m)?.phase).toBe('Cracking');
    expect(matchMood(m, tuning)).toBeNull();
    ({ m } = play(m, 900, (x) => mirrorOf(x)?.phase === 'Burst'));
    expect(mirrorOf(m)?.phase).toBe('Burst');
    expect(beforeMirror(planOf(m).markers.mirror!, m.duel.fighters[1]!)).toBe(true);
    expect(matchMood(m, tuning)).toBe('mirrorFight');
    expect(mirrorHint(tuning, m, 0)).toBe('The door is locked: 2 reflections left');
    const bodies = floorBodies(m.duel, 2, ['knight', undefined], () => 'soldier');
    const mine = mirrorOf(m)!.reflections!.find((r) => r.of === 0)!.slot;
    expect(bodies[mine]).toBe('knight');
    // Each in its original's very colour, and no name tag over the party to tell them apart by.
    const colours = drawColours(m.duel, tuning.battle.soldier.colours);
    for (const { slot, of } of mirrorOf(m)!.reflections!) expect(colours[slot]).toBe(colours[of]);
    expect(colours[0]).not.toBe(colours[1]);
    expect(tagged(m)).toEqual([]);
    // Hurt ones drink (a Player holds potions from the start); the party stays up.
    m = editFighter(m, mine, (f) => ({ ...f, hp: 30 }));
    const was = m.delver!.pickups.length;
    const drunk = play(m, 60 * 20, (x) => mirrorOf(x)!.reflections!.some((r) => x.events.some((e) => e.type === 'ItemUsed' && e.fighter === r.slot)));
    expect(drunk.seen.used).toBeGreaterThan(0);
    // Then each falls to the next blow.
    const end = play(drunk.m, 60 * 90, (x) => mirrorOf(x)?.phase === 'Beaten', (x) => {
      for (const { slot } of mirrorOf(x)?.reflections ?? []) x = editFighter(x, slot, (f) => (f.death ? f : { ...f, hp: 1, inventory: { ...f.inventory!, belt: [] } }));
      for (const i of [0, 1]) x = editFighter(x, i, (f) => (f.death ? f : { ...f, hp: f.maxHp }));
      return x;
    });
    expect(mirrorOf(end.m)?.phase).toBe('Beaten');
    expect(end.seen.events).toContain('MirrorBeaten');
    expect(matchMood(end.m, tuning)).toBe('calm');
    expect(tagged(end.m)).toEqual([1]);
    const mineNow = end.m.delver!.pickups.slice(was).filter((p) => p.owner === 0 && p.kind === 'weapon');
    expect(mineNow).toHaveLength(1);
    expect(end.m.delver!.xp).toBeGreaterThan(0);
  }, 120_000);

  it('with every Player fallen, sends the allies from the Entrance to break it, fight, fetch the Exit Key, and take the Stairs (seeds 3, 4 and 5)', () => {
    // Nobody else on the Floor: only the way is asked about.
    const empty: TuningData = noStairsGuard({ ...tuning, delver: { ...tuning.delver, postFill: 0, patrolFill: 0 } });
    for (const seed of [3, 4, 5]) {
      let m = gauntlet(empty, `gen:greybox:${seed}`, ALLIES, { delverStart: 5 });
      m = editFighter(m, 0, (f) => ({ ...f, hp: 0, death: { tick: 0, cause: 'Fall', blow: null } }));
      const ais = gauntletControllers(empty, ALLIES, { intent: () => IDLE_INTENT });
      const seen: string[] = [];
      for (let k = 0; k < 60 * 240 && !seen.includes('StairsTaken'); k++) {
        m = stepMatch(m, m.duel.fighters.map((_, i) => ais[i]?.intent(m.duel, i) ?? IDLE_INTENT), empty);
        seen.push(...m.events.map((e) => e.type));
        for (const { slot } of mirrorOf(m)?.reflections ?? []) m = editFighter(m, slot, (f) => (f.death ? f : { ...f, hp: Math.min(f.hp, 1) }));
        for (const i of [1, 2]) m = editFighter(m, i, (f) => (f.death ? f : { ...f, hp: f.maxHp }));
      }
      const wanted = ['MirrorCracked', 'MirrorBurst', 'MirrorBeaten', 'ItemTaken', 'KeyUsed', 'Revived', 'StairsTaken'];
      expect(seen.filter((e) => wanted.includes(e)), `seed ${seed}`).toEqual(wanted);
    }
  }, 120_000);

  it('is played by an Expert whose memory saves and loads as a Soldier\'s does', () => {
    const { m, ais } = play(start(), 900, (x) => (mirrorOf(x)?.ticks ?? 0) > 20 && mirrorOf(x)?.phase === 'Burst');
    const { slot } = mirrorOf(m)!.reflections![0]!;
    const saved = ais[slot]!.save!() as { difficulty: string; style: string };
    expect(saved).toMatchObject({ difficulty: 'Expert', style: 'Balanced' });
    const other = new PoolAi(tuning);
    other.load(JSON.parse(JSON.stringify(saved)));
    for (const wakes of [m, stepMatch(m, m.duel.fighters.map(() => IDLE_INTENT), tuning)]) expect(other.intent(wakes.duel, slot)).toEqual(ais[slot]!.intent(wakes.duel, slot));
  }, 60_000);

  it("is carried by a resync, and refused malformed or unlike its Duel's", () => {
    const { m } = play(start(), 900, (x) => mirrorOf(x)?.phase === 'Burst');
    // (A dev start's Floor never goes over the net: the Run walked there.)
    const { delverStart: _dev, ...config } = m.config;
    const resync = (state: object) => ({ type: 'resync', tick: 40, state: { ...state, config }, ai: [], streams: [{ player: 0, from: 38, intents: [IDLE_INTENT, IDLE_INTENT, IDLE_INTENT] }] });
    const with_ = (mirror: unknown, both = true) => resync({ ...m, delver: { ...m.delver, mirror }, duel: both ? { ...m.duel, delver: { ...m.duel.delver, mirror } } : m.duel });
    const good = mirrorOf(m)!;
    const read = (x: unknown) => parseNetMessage(JSON.parse(JSON.stringify(x)));
    expect(() => readNetMessage(JSON.parse(JSON.stringify(with_(good))))).not.toThrow();
    for (const bad of [{ ...good, phase: 'Foggy' }, { ...good, since: undefined }, { ...good, reflections: [{ slot: 4 }] }, { ...good, reflections: [good.reflections![0], good.reflections![0]] }, { phase: 'Whole', ticks: 1, since: 3 }, { ...good, extra: 1 }, { ...good, reflections: [{ slot: 1, of: 0 }] }, { ...good, reflections: [{ slot: 40, of: 0 }] }, { phase: 'Cracking', ticks: 4 }])
      expect(read(with_(bad)), JSON.stringify(bad)).toBeNull();
    expect(read(with_({ ...good, ticks: good.ticks + 1 }, false))).toBeNull();
  }, 60_000);

  it('gives way to a Prisoner Hall when the editor or a playtest asks for one', () => {
    expect(onlyPrisoner(tuning).delver.floor.mirror).toBeUndefined();
  });
});
