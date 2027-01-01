import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { createMatch, type MatchState } from '../sim';
import { lineupAis, lineupMatch, stepMatchWith, type Controller, type Lineup } from './index';

/** How an AI giant fights, and how an Expert AI fights one (docs/plans/delver-giants.md). */
const tuning = loadTuningData();

/** What happened over `seeds` Duels of an Expert against a giant, each at most `ticks` long. */
function duels(prefab: string, variant: string, seeds: number, ticks = 2400) {
  const n = { stomps: 0, stomped: 0, boulders: 0, grabs: 0, swings: 0, met: 0 };
  for (let seed = 1; seed <= seeds; seed++) {
    const lineup: Lineup = [
      { team: 0, pilot: { kind: 'AI', difficulty: 'Expert', style: 'Balanced' }, weapon: 'Arming Sword' },
      { team: 1, pilot: { kind: 'AI', difficulty: 'Skilled' }, troop: { prefab, variant, tier: 1 } },
    ];
    let m: MatchState = createMatch(tuning, lineupMatch(tuning, lineup, [], { bestOf: 1, distance: 6, seed, arena: tuning.arena.editor }));
    const ais = lineupAis(tuning, lineup, 'Duels', { seed }) as Controller[];
    for (let t = 0; t < ticks && m.status.status !== 'Over'; t++) {
      m = stepMatchWith(m, ais, tuning);
      for (const e of m.duel.events) {
        if (e.type === 'Shockwave') n.stomps++;
        if (e.type === 'ShockHit') n.stomped++;
        if (e.type === 'DaggerThrown' && e.thrower === 1) n.boulders++;
        if (e.type === 'Grab' && e.fighter === 1) n.grabs++;
        if (e.type === 'AttackPhase' && e.fighter === 1 && e.phase === 'Release') n.swings++;
        if ((e.type === 'Hit' || e.type === 'Block') && e.attacker === 1) n.met++;
      }
    }
  }
  return n;
}

describe('an AI giant against an Expert AI', () => {
  const ogre = duels('Ork Smasher', 'Ogre', 8);
  const iron = duels('Tin Man', 'Iron Giant', 4);

  it('uses what it has: its Stomp, its Boulder and its Hurl', () => {
    expect(ogre.stomps).toBeGreaterThan(5);
    expect(ogre.grabs).toBeGreaterThan(0);
    expect(iron.boulders).toBeGreaterThan(2);
  });

  it('is got out of the way of: most of its Stomps and half its swings meet nobody', () => {
    expect(ogre.stomped).toBeLessThan(ogre.stomps / 2);
    expect(ogre.met).toBeLessThan(ogre.swings / 2);
  });
});
